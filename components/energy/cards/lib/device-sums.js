// Where a period begins, and what each meter counted in it, from Home Assistant's long-term statistics.
import { FAIL_AGE, HOUR, MAX_AGE, sessionCache } from "./history.js";

let sessions = new WeakMap();
export const clearSums = () => { sessions = new WeakMap(); };

// How far before a period a meter is looked for: a solar counter that sleeps at night has no row at midnight, but it is not new.
const LOOK_BACK = 48 * HOUR;

const PARTS = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" };
const formats = new Map();
// The wall clock of a zone at a moment, written as if it were UTC.
function wall(ms, timeZone) {
  if (!formats.has(timeZone)) formats.set(timeZone, new Intl.DateTimeFormat("en-US", { ...PARTS, timeZone }));
  const p = Object.fromEntries(formats.get(timeZone).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// The first moment of today, of this week (Monday) or of this month in Home Assistant's time zone.
export function periodStart(period, now, timeZone) {
  const today = new Date(wall(now, timeZone)), back = period === "week" ? (today.getUTCDay() + 6) % 7 : period === "month" ? today.getUTCDate() - 1 : 0;
  const local = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - back);
  // The offset at that midnight, not at `now`: the clock may have changed in between. The second round
  // settles a guess that fell on the other side of the change.
  let ms = local;
  for (let i = 0; i < 2; i++) ms = local - (wall(ms, timeZone) - ms);
  return ms;
}

const FIVE = HOUR / 12;
const rowsOf = (answer, stat, step) => (Array.isArray(answer?.[stat]) ? answer[stat] : [])
  .map((r) => ({ t: typeof r.start === "number" ? r.start : Date.parse(r.start), kwh: r.change == null ? NaN : Number(r.change) }))
  .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.kwh)).map(({ t, kwh }) => ({ t, end: t + step, kwh }));

// Hours up to midnight, five minutes after it. A statistic without the latter (an external one) has today by the hour.
function joined(hours, five, midnight) {
  const rows = five.length ? [...hours.filter((r) => r.t < midnight), ...five] : hours;
  // After a silence of days Home Assistant may begin a sum again; the change is then less by all counted before.
  return rows.map((r, i) => (r.kwh < 0 && !(r.t - rows[i - 1]?.end <= HOUR) ? { ...r, kwh: 0 } : r));
}

// {start, end, rows: Map(stat -> [{t, end, kwh}])}, the rows from LOOK_BACK before the start; null when a read failed: half of a period is no sum.
export function readSums(hass, stats, period, now = Date.now()) {
  if (typeof hass?.callWS !== "function") return Promise.resolve(null);
  const zone = hass.config?.time_zone, start = periodStart(period, now, zone), midnight = periodStart("today", now, zone);
  const cache = sessionCache(sessions, hass, now), key = JSON.stringify([period, start, midnight, stats]), hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const ask = (rows, from, to) => hass.callWS({ type: "recorder/statistics_during_period", start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(),
    statistic_ids: stats, period: rows, types: ["change"], units: { energy: "kWh" } });
  const entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve()
    // Hourly rows come up to an hour late, so today is read in steps of five minutes.
    .then(() => Promise.all([ask("hour", start - LOOK_BACK, now), ask("5minute", midnight, now)]))
    .then(([hours, five]) => ({ start, end: now, rows: new Map(stats.map((s) => [s, joined(rowsOf(hours, s, HOUR), rowsOf(five, s, FIVE), midnight)])) }))
    .catch(() => { entry.failed = true; return null; });
  cache.set(key, entry);
  return entry.promise;
}

const within = (rows, from, to) => rows.filter((r) => r.t >= from && r.t < to);
// kWh between two moments; null without a row, which is not the same as 0.
export function sumIn(rows, from, to) {
  const counted = within(rows, from, to);
  return counted.length ? Math.max(0, counted.reduce((a, r) => a + r.kwh, 0)) : null;
}
// From when to when a meter counted in a period: {from, to}, null without a row in it. An hour at either end is
// no gap, nor is a beginning with rows before it: the first row after a silence holds all since the last one.
export function spanOf(rows, from, to) {
  const inside = within(rows, from, to);
  if (!inside.length) return null;
  const first = inside[0].t, last = inside.at(-1).end;
  return { from: first <= from + HOUR || rows[0].t < from ? from : first, to: last >= to - HOUR ? to : last };
}
