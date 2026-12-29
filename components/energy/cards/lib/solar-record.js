// What the sun gave beside what was forecast (SPEC-114), from Home Assistant's own statistics of two counters of the day:
// what was made, and the forecast as it stood when the day began. Days, weeks and months are the viewer's local ones.
import { midnight } from "./forecast.js";
import { HOUR, MAX_AGE, sessionCache } from "./history.js";

export const MADE = "sensor.energy_solar_today";
export const TOLD = "sensor.energy_solar_forecast_so_far";
const BACK = 400;
const NOTHING = Promise.resolve([]);
// What a failed read gives. It is asked again after RETRY: a page long in the background has lost its connection for a moment when it is looked at.
export const FAILED = [];
export const RETRY = 5000;
// Home Assistant writes an hour some moments after its end; until then the answer without it is not kept for long.
const LATE = 10 * 60e3, SOON = 30e3;

let sessions = new WeakMap();
// [{t, made, told}] in time order; a value nobody counted is null. The same array until it is read again.
function read(hass, period, from, to, now) {
  if (typeof hass?.callWS !== "function" || !hass.states?.[MADE] || !(to > from)) return NOTHING;
  const cache = sessionCache(sessions, hass, now), key = `${period} ${from} ${to}`, hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? RETRY : hit.late ? SOON : MAX_AGE)) return hit.promise;
  const entry = { at: now, failed: false, late: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({ type: "recorder/statistics_during_period", start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(),
    statistic_ids: [MADE, TOLD], period, types: ["change"], units: { energy: "kWh" } })).then((r) => {
    const at = new Map();
    for (const [id, name] of [[MADE, "made"], [TOLD, "told"]]) for (const x of Array.isArray(r?.[id]) ? r[id] : []) {
      const t = typeof x.start === "number" ? x.start : Date.parse(x.start), v = Number(x.change);
      if (x.change == null || !Number.isFinite(t) || !Number.isFinite(v) || t < from || t >= to) continue;
      if (!at.has(t)) at.set(t, { t, made: null, told: null });
      at.get(t)[name] = Math.max(0, v);
    }
    const rows = [...at.values()].sort((a, b) => a.t - b.t);
    if (period === "hour") entry.late = now - to < LATE && !at.has(to - HOUR);
    // On the day a counter comes, the statistics count only from its first value: that day's forecast is a part, so none.
    const first = period === "day" ? rows.find((x) => x.told != null) : null;
    if (first && first.t > from) first.told = null;
    return rows;
  }).catch(() => { entry.failed = true; return FAILED; });
  cache.set(key, entry);
  return entry.promise;
}

// The days gone by, and a day's hours that have ended.
export const dayRecord = (hass, now) => read(hass, "day", midnight(now, -BACK), midnight(now), now);
export const hourRecord = (hass, date, now) => read(hass, "hour", date, Math.min(midnight(date, 1), Math.floor(now / HOUR) * HOUR), now);

// [24 of {made, told}] of a day's rows; the hour that comes twice in autumn adds up.
export function byHour(rows) {
  const out = Array.from({ length: 24 }, () => ({ made: null, told: null }));
  for (const r of rows) for (const k of ["made", "told"]) if (r[k] != null) { const hour = out[new Date(r.t).getHours()]; hour[k] = (hour[k] ?? 0) + r[k]; }
  return out;
}

// Every day known, as {date, made, told, ahead, live}: gone by with `made` and `told`, to come with `ahead`, the newest forecast.
// Today is to come while the sun has something left, with `live` what it made so far. A forecast kept as 0 is none.
export function daysOf(record, forecast, now, { made = null, told = null } = {}) {
  const today = midnight(now), days = new Map();
  for (const r of record) days.set(midnight(r.t), { date: midnight(r.t), made: r.made, told: r.told > 0 ? r.told : null, ahead: null, live: null });
  for (const f of forecast) if (f.date > today || (f.date === today && f.left >= 0.05)) days.set(f.date, { date: f.date, made: null, told: null, ahead: f.kwh, live: f.date === today ? made : null });
  if (!days.has(today) && made != null) days.set(today, { date: today, made, told: told > 0 ? told : null, ahead: null, live: made });
  return [...days.values()].sort((a, b) => a.date - b.date);
}

// The ISO week: its Monday, and its number, which is that of its Thursday.
export function weekOf(date) {
  const monday = midnight(date, -((new Date(date).getDay() + 6) % 7)), thursday = new Date(midnight(monday, 3));
  const first = new Date(thursday.getFullYear(), 0, 4).getTime();
  const start = midnight(first, -((new Date(first).getDay() + 6) % 7));
  return { monday, number: 1 + Math.round((monday - start) / (7 * 24 * HOUR)) };
}

// The weeks or months the days fall in, up to the running one, which is always there: [{date, last, days (every one of them), kwh, known, kind}].
// One that began before the days that are read would be a part that looks whole: it is left out.
// kind: null gone by, "ahead" with the rest forecast (a week the forecast covers), "so_far" without.
export function periodsOf(level, days, now) {
  const begin = (d) => (level === "week" ? weekOf(d).monday : new Date(new Date(d).getFullYear(), new Date(d).getMonth(), 1).getTime());
  const end = (d) => (level === "week" ? midnight(d, 7) : new Date(new Date(d).getFullYear(), new Date(d).getMonth() + 1, 1).getTime());
  const known = new Map(days.map((d) => [d.date, d])), current = begin(now), oldest = midnight(now, -BACK);
  return [...new Set([...days.map((d) => begin(d.date)), current])].filter((d) => d <= current && d >= oldest).sort((a, b) => a - b).map((date) => {
    const own = [];
    for (let d = date; d < end(date); d = midnight(d, 1)) own.push(known.get(d) ?? { date: d, made: null, told: null, ahead: null, live: null });
    const kind = date !== current || !own.some((d) => d.ahead != null || d.date > midnight(now)) ? null : level === "week" && own.at(-1).ahead != null ? "ahead" : "so_far";
    const kwh = own.reduce((sum, d) => sum + (d.made ?? (kind === "ahead" ? d.ahead : d.live) ?? 0), 0);
    return { date, last: own.at(-1).date, days: own, kwh, known: own.some((d) => (d.made ?? d.live ?? (kind === "ahead" ? d.ahead : null)) != null), kind };
  });
}

// Made and forecast over the parts that have both, or null: {made, told, first and last such part, count, of (the parts gone by),
// whole (all of them have a forecast), since (all from the first on have)}.
export function compare(parts) {
  const both = parts.filter((p) => p.made != null && p.told != null), told = both.reduce((sum, p) => sum + p.told, 0);
  if (!(told > 0)) return null;
  const gone = parts.filter((p) => p.made != null);
  return { made: both.reduce((sum, p) => sum + p.made, 0), told, first: both[0], last: both.at(-1), count: both.length, of: gone.length,
    whole: both.length === gone.length, since: gone.slice(gone.indexOf(both[0])).every((p) => p.told != null) };
}
