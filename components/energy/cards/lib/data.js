// What the energy cards share: which source feeds the home, now and over time.
//
// The readings are the component's own entities, already in one sign: a battery above zero gives, a
// grid above zero buys. The home takes the sun first, then the battery, and the grid gives the rest
// (the package's rule). What the grid sends into the battery and an inverter's own losses are
// therefore not counted as the home's use.
//
// The history is the Recorder's statistics of the same readings (5 minutes for a day, hours for a
// week), split row by row; one call per span at most every five minutes, shared by the cards. For the
// time before the component was installed the home's own sensors fill in, by the `source` and `sign`
// that each entity names.
import { amount } from "./level.js";
import { HOUR, MAX_AGE, FAIL_AGE, sessionCache } from "./history.js";
import { numberOf, themed, value } from "./base.js";

export const SOURCES = ["solar", "battery", "grid"];
// The three series tokens: a source keeps its colour everywhere.
export const COLOR = Object.fromEntries(Object.entries({ solar: "var(--s2)", battery: "var(--s3)", grid: "var(--s1)" }).map(([k, v]) => [k, themed(v)]));
const FIVE = HOUR / 12;

const POWERS = ["home", "solar", "battery", "grid"];
const COUNTERS = ["used", "solar", "bought", "sold"];
// {home, solar, battery, grid, battery_level: entity id or null, today: {used?, solar?, bought?, sold?},
// before: {entity id: {id, sign}}}, or null while the component's home power is not there.
export function flowOf(hass) {
  const states = hass?.states ?? {};
  const own = (id) => (states[id] ? id : null);
  if (!own("sensor.energy_home_power")) return null;
  const flow = Object.fromEntries(POWERS.map((k) => [k, own(`sensor.energy_${k}_power`)]));
  flow.battery_level = own("sensor.energy_battery_level");
  flow.today = Object.fromEntries(COUNTERS.map((k) => [k, own(`sensor.energy_${k}_today`)]).filter(([, id]) => id));
  flow.before = {};
  for (const id of [...POWERS.map((k) => flow[k]), flow.battery_level]) {
    const a = states[id]?.attributes;
    if (id && a?.source) flow.before[id] = { id: a.source, sign: a.sign === -1 ? -1 : 1 };
  }
  return flow;
}
export const powerIds = (flow) => [flow?.home, flow?.solar, flow?.battery].filter(Boolean);
// The sources this home has: a home without a battery shows no battery.
export const sourcesOf = (flow) => SOURCES.filter((s) => s === "grid" || flow?.[s]);

// The home's use split over its sources, in W. `battery` is positive while it gives.
export function split(home, solar, battery) {
  const load = Math.max(0, home);
  const sun = Math.min(load, Math.max(0, solar ?? 0));
  const bat = Math.min(load - sun, Math.max(0, battery ?? 0));
  return { home: load, solar: sun, battery: bat, grid: load - sun - bat };
}
// The source that gives the most, or null while the home uses nothing.
export function mainOf(row) {
  if (!row || !(row.home > 0)) return null;
  return SOURCES.reduce((best, s) => (row[s] > row[best] ? s : best), SOURCES[0]);
}

const watts = (ctx, id) => (id ? numberOf(ctx.state(id)) : null);
// The battery's power now: positive while it gives, negative while it charges.
export const batteryNow = (ctx) => watts(ctx, ctx.flow?.battery);
// The split now; null while a configured reading is missing, never a guess from the others.
export function splitNow(ctx) {
  const { flow } = ctx;
  const home = watts(ctx, flow?.home), solar = watts(ctx, flow?.solar), battery = batteryNow(ctx);
  if (home == null || (flow.solar && solar == null) || (flow.battery && battery == null)) return null;
  return split(home, solar, battery);
}

export const powerText = (w, ctx) => (w == null ? { v: "—", unit: "" }
  : Math.abs(w) >= 1000 ? { v: amount(ctx, w / 1000, 1), unit: "kW" } : { v: amount(ctx, w, 0), unit: "W" });

let sessions = new WeakMap();
export const clearFlow = () => { sessions = new WeakMap(); };
const NOTHING = Promise.resolve([]);
const millis = (v) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN);
const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// The Recorder's means of `ids` over the last `hours`: [[t, {id: value}]] in time order. `before` names, per
// id, the home's own sensor and its sign, which fill in for the time before the component was installed. `step`: hours or 5 minutes.
export async function means(hass, ids, before, hours, now, step = stepOf(hours)) {
  const old = ids.filter((id) => before[id]);
  const result = await hass.callWS({
    type: "recorder/statistics_during_period",
    start_time: new Date(Math.floor((now - hours * HOUR) / step) * step).toISOString(),
    end_time: new Date(now).toISOString(),
    statistic_ids: [...ids, ...old.map((id) => before[id].id)],
    period: step === HOUR ? "hour" : "5minute",
    types: ["mean"],
    units: { power: "W" },
  });
  const at = new Map();
  const read = (id, from, sign) => {
    for (const r of Array.isArray(result?.[from]) ? result[from] : []) {
      const t = millis(r.start), v = numeric(r.mean);
      if (!Number.isFinite(t) || v == null) continue;
      if (!at.has(t)) at.set(t, {});
      at.get(t)[id] ??= v * sign;
    }
  };
  for (const id of ids) read(id, id, 1);
  for (const id of old) read(id, before[id].id, before[id].sign);
  return [...at].sort((a, b) => a[0] - b[0]);
}

// [{t, home, solar, battery, grid, level, sun, gives, net}] in time order over the last `hours`: the
// split, then the readings themselves (the battery's level, the sun's power, the battery's while it
// gives, the grid's), null where not configured. A row missing a power the split needs is left out. `step` is the rows' length in ms.
export const stepOf = (hours) => (hours > 24 ? HOUR : FIVE);
export function flowHistory(hass, flow, hours, now = Date.now()) {
  if (!flow?.home || typeof hass?.callWS !== "function") return NOTHING;
  const cache = sessionCache(sessions, hass, now);
  const key = JSON.stringify([flow, hours]);
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const ids = [...powerIds(flow), ...[flow.battery_level, flow.grid].filter(Boolean)];
  const entry = { at: now, failed: false, promise: null };
  entry.promise = means(hass, ids, flow.before, hours, now).then((at) => {
    const need = powerIds(flow);
    return at.filter(([, r]) => need.every((id) => r[id] != null)).map(([t, r]) => ({
      t, ...split(r[flow.home], r[flow.solar], r[flow.battery] ?? null), level: r[flow.battery_level] ?? null,
      sun: r[flow.solar] ?? null, gives: r[flow.battery] ?? null, net: r[flow.grid] ?? null,
    }));
  }).catch(() => { entry.failed = true; return []; });
  cache.set(key, entry);
  return entry.promise;
}

// Rows averaged over `ms`: a day in quarter hours reads from across the room, 5 minutes do not.
export function buckets(rows, ms) {
  const out = [];
  let b = null;
  for (const r of rows) {
    const t = Math.floor(r.t / ms) * ms;
    if (b?.t !== t) { b = { t, rows: [] }; out.push(b); }
    b.rows.push(r);
  }
  const mean = (list, k) => { const vs = list.map((r) => r[k]).filter((v) => v != null); return vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : null; };
  return out.map(({ t, rows: list }) => ({ t, ...Object.fromEntries(["home", ...SOURCES, "level", "sun", "gives", "net"].map((k) => [k, mean(list, k)])) }));
}

// Since when the main source has been the main one: the start of the last run of rows with it;
// null while the last row still had another (it changed within minutes) or the run fills the rows.
export function since(rows, main, step = FIVE) {
  let i = rows.length;
  while (i > 0 && mainOf(rows[i - 1]) === main && (i === rows.length || rows[i].t - rows[i - 1].t <= 2 * step)) i -= 1;
  return i === rows.length || i === 0 ? null : rows[i].t;
}

// Today's use by source in kWh, from midnight.
export function todayBySource(rows, now, step = FIVE) {
  const d = new Date(now);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const sum = { solar: 0, battery: 0, grid: 0 };
  for (const r of rows) if (r.t >= midnight) for (const s of SOURCES) sum[s] += (r[s] * step) / HOUR / 1000;
  return sum;
}
