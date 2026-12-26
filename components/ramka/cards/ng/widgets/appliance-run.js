// The run of a machine with a meter (pages/appliances.js): its power since the start and what it has used, from
// the Recorder's history. One read a minute per machine; between two reads the last answer stands.
import { FAIL_AGE, sessionCache } from "./history.js";

const FRESH = 60 * 1000;
// More points than this say nothing more in a card: they are averaged by time.
const MOST = 240;
let sessions = new WeakMap();
export const clearRuns = () => { sessions = new WeakMap(); };

const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const KWH = { Wh: .001, kWh: 1, MWh: 1000 };

// Which time a machine's run takes, in ms; null where there is none to show.
export function runOf(m, now) {
  if (!m.since || !["running", "paused", "done", "error"].includes(m.state)) return null;
  const from = m.since.getTime(), to = m.state === "done" ? m.finished?.getTime() : now.getTime();
  return to > from ? { from, to } : null;
}

// A counter's rise over its rows: one that begins anew counts from there.
export function risen(rows) {
  let sum = 0, last = null;
  for (const { v } of rows) {
    if (v === null) continue;
    if (last !== null) sum += v >= last ? v - last : v;
    last = v;
  }
  return last === null ? null : sum;
}

// Rows [{t, v}] between two times, each value holding until the next; null is a time without a reading.
export function thinned(rows, { from, to }) {
  const inside = rows.map((r) => ({ t: Math.max(from, r.t), v: r.v })).filter((r) => r.t <= to);
  if (inside.length <= MOST) return inside;
  const step = (to - from) / MOST, out = [];
  for (let k = 0, i = 0; k < MOST; k++) {
    const a = from + k * step, b = a + step;
    let sum = 0, time = 0;
    while (i + 1 < inside.length && inside[i + 1].t <= a) i++;
    for (let j = i; j < inside.length && inside[j].t < b; j++) {
      const long = Math.min(b, inside[j + 1]?.t ?? to) - Math.max(a, inside[j].t);
      if (inside[j].v !== null && long > 0) { sum += inside[j].v * long; time += long; }
    }
    out.push({ t: a, v: time ? sum / time : null });
  }
  return out;
}

// {power: [{t, v}], used (kWh, or null)} of a run; null when it cannot be read.
export function readRun(hass, m, now) {
  const span = runOf(m, now), { power, energy } = m.readings;
  if (!span || (!power && !energy) || typeof hass?.callWS !== "function") return Promise.resolve(null);
  const at = now.getTime(), cache = sessionCache(sessions, hass, at), key = JSON.stringify([m.entity, span.from, m.state === "done" ? span.to : 0, power, energy]);
  const hit = cache.get(key);
  if (hit && at - hit.at < (hit.failed ? FAIL_AGE : FRESH)) return hit.promise;
  const entry = { at, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({
    type: "history/history_during_period", start_time: new Date(span.from).toISOString(), end_time: new Date(span.to).toISOString(),
    entity_ids: [power, energy].filter(Boolean), minimal_response: true, no_attributes: true, significant_changes_only: false,
  })).then((result) => {
    const rows = (id) => (Array.isArray(result?.[id]) ? result[id] : []).map((r) => ({ t: (r.lu ?? r.lc) * 1000, v: numeric(r.s) })).filter((r) => Number.isFinite(r.t));
    const factor = KWH[hass.states?.[energy]?.attributes?.unit_of_measurement], rise = factor ? risen(rows(energy)) : null;
    return { ...span, power: thinned(rows(power), span), used: rise === null ? null : rise * factor };
  }).catch(() => { entry.failed = true; return null; });
  cache.set(key, entry);
  return entry.promise;
}

// The run as two paths in a box of 100 x 100: {line, area, most, last}; null under two readings. A value holds until the
// next one, so the line goes in steps; a time without a reading is a gap.
export function drawRun(run) {
  const rows = run?.power ?? [], seen = rows.filter((r) => r.v !== null);
  if (seen.length < 2) return null;
  // Little power stays low: the noise of a machine at rest must not fill the card.
  const most = Math.max(...seen.map((r) => r.v)), top = Math.max(100, most);
  const X = (t) => +(((t - run.from) / (run.to - run.from)) * 100).toFixed(2), Y = (v) => +(100 - (Math.max(0, v) / top) * 100).toFixed(2);
  let line = "", area = "", open = null;
  rows.forEach((r, i) => {
    if (r.v === null) return;
    const x = X(r.t), y = Y(r.v), end = X(rows[i + 1]?.t ?? run.to), joins = open !== null;
    line += joins ? `V${y}H${end}` : `M${x},${y}H${end}`;
    area += joins ? `V${y}H${end}` : `M${x},100V${y}H${end}`;
    open = x;
    if (!rows[i + 1] || rows[i + 1].v === null) { area += "V100Z"; open = null; }
  });
  return { line, area, most, last: rows.at(-1).v === null ? null : Y(rows.at(-1).v) };
}
