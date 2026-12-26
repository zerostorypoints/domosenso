// One power sensor since midnight, from the Recorder's history, and its line.
import { FAIL_AGE, MAX_AGE, sessionCache } from "./history.js";
import { periodStart } from "./device-sums.js";

export const WATTS = { W: 1, kW: 1000, MW: 1e6 };
let sessions = new WeakMap();
export const clearDays = () => { sessions = new WeakMap(); };

const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// {from, at, rows: [{t, v (W, or null without a reading)}]}, or null when it cannot be read.
export function readDay(hass, id, now = Date.now()) {
  if (typeof hass?.callWS !== "function") return Promise.resolve(null);
  const from = periodStart("today", now, hass.config?.time_zone), cache = sessionCache(sessions, hass, now), key = JSON.stringify([id, from]), hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const factor = WATTS[hass.states?.[id]?.attributes?.unit_of_measurement] ?? 1, entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({ type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date(now).toISOString(),
    entity_ids: [id], minimal_response: true, no_attributes: true, significant_changes_only: false }))
    .then((answer) => ({ from, at: now, rows: (Array.isArray(answer?.[id]) ? answer[id] : []).map((r) => { const v = numeric(r.s); return { t: Math.max(from, (r.lu ?? r.lc) * 1000), v: v == null ? null : v * factor }; }).filter((r) => Number.isFinite(r.t)) }))
    .catch(() => { entry.failed = true; return null; });
  cache.set(key, entry);
  return entry.promise;
}

// At most this many steps are drawn: of each the highest and the last value, so a short peak is not lost.
const STEPS = 500;
function thinned(rows, from, to) {
  if (rows.length <= 2 * STEPS) return rows;
  const step = (to - from) / STEPS, out = [];
  for (let i = 0; i < rows.length;) {
    const k = Math.floor((rows[i].t - from) / step), first = rows[i];
    let most = null, last = first;
    for (; i < rows.length && Math.floor((rows[i].t - from) / step) === k; i++) { last = rows[i]; if (last.v != null) most = Math.max(most ?? last.v, last.v); }
    if (most != null && most !== last.v) out.push({ t: first.t, v: most });
    out.push({ t: most != null && most !== last.v ? Math.max(first.t, from + (k + .5) * step) : first.t, v: last.v });
  }
  return out;
}

// Each value holds until the next, in a box of 100 x 100; {d, most (W, or null)}. Little power stays low.
export function powerPath(rows, from, to) {
  const seen = rows.filter((r) => r.v != null).map((r) => r.v);
  if (!seen.length || !(to > from)) return { d: "", most: null };
  const most = seen.reduce((a, b) => Math.max(a, b)), top = Math.max(100, most), all = thinned(rows, from, to);
  const X = (t) => +((100 * (t - from)) / (to - from)).toFixed(2), Y = (v) => +(100 - (100 * Math.max(0, v)) / top).toFixed(2);
  let d = "", drawn = false;
  all.forEach((r, i) => {
    if (r.v != null) d += `${drawn ? "" : `M${X(r.t)},${Y(r.v)}`}${drawn ? `V${Y(r.v)}` : ""}H${X(all[i + 1]?.t ?? to)}`;
    drawn = r.v != null;
  });
  return { d, most };
}

// Round clock times between midnight and now, none near either end: [{t, x (percent)}].
export function hoursOf(from, to) {
  const whole = to - from, step = [1, 2, 3, 6].map((h) => h * 3600e3).find((s) => whole / s <= 4.5) ?? 6 * 3600e3, out = [];
  for (let t = from + step; t < to; t += step) { const x = (100 * (t - from)) / whole; if (x > 12 && x < 86) out.push({ t, x }); }
  return out;
}
