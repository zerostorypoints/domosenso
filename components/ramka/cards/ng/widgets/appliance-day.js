// What a device drew in the last 24 hours, as a quiet wave at the foot of its tile (widgets/appliance-stage.js): when it ran, about how
// long, and how much beside its other runs. It has no axis and no number: those stand in the tile. The Recorder's five-minute means, as
// half hours, one question for all devices of the screen, at most every five minutes.
import { pathOf } from "./chart.js";
import { FAIL_AGE, HOUR, MAX_AGE, sessionCache } from "./history.js";

export const DAY = 24 * HOUR;
const PART = HOUR / 2;
// In W: what fills the wave at least, so that a device that draws little stays low; and what is only standby, which is no wave.
const LOW = 100, STANDBY = 20;

let sessions = new WeakMap();
export const clearDays = () => { sessions = new WeakMap(); };

const millis = (v) => (typeof v === "number" ? v : Date.parse(v));

// Means of five minutes as means of half hours by the clock: [{t (the middle of what was measured), v (W)}].
export function halves(rows) {
  const by = new Map();
  for (const r of rows ?? []) {
    const t = millis(r.start) + PART / 12, v = r.mean === null ? NaN : Number(r.mean);
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    const k = Math.floor(t / PART), at = by.get(k) ?? { t: 0, v: 0, n: 0 };
    by.set(k, { t: at.t + t, v: at.v + Math.max(0, v), n: at.n + 1 });
  }
  return [...by].sort(([a], [b]) => a - b).map(([, { t, v, n }]) => ({ t: t / n, v: v / n }));
}

// {[id]: halves}; {} where it cannot be read. The same promise for as long as the answer is kept.
const NOTHING = Promise.resolve({});
export function readDays(hass, ids, now = Date.now()) {
  ids = [...new Set(ids.filter(Boolean))].sort();
  if (!ids.length || typeof hass?.callWS !== "function") return NOTHING;
  const cache = sessionCache(sessions, hass, now), key = ids.join(), hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({ type: "recorder/statistics_during_period", start_time: new Date(now - DAY).toISOString(), end_time: new Date(now).toISOString(),
    statistic_ids: ids, period: "5minute", types: ["mean"], units: { power: "W" } }))
    .then((got) => Object.fromEntries(ids.map((id) => [id, halves(Array.isArray(got?.[id]) ? got[id] : [])])))
    .catch(() => { entry.failed = true; return {}; });
  cache.set(key, entry);
  return entry.promise;
}

// The wave in a box of 100 x 100, its right edge is now: {line, area}, or null where it drew nothing but standby.
export function drawDay(day, now) {
  const from = now - DAY, points = (day ?? []).filter((p) => p.t >= from && p.t <= now);
  if (!points.length) return null;
  // The last mean holds until now; what it draws this moment is the tile's large number.
  const last = points.at(-1);
  if (now - last.t < PART) points.push({ t: now, v: last.v });
  const most = Math.max(...points.map((p) => p.v)), top = Math.max(LOW, most);
  if (most < STANDBY) return null;
  // By the root, as a long wash at 150 W would not be seen beside its heating at 2000 W. Standby lies under the edge: only what ran is drawn.
  const X = (t) => ((t - from) / DAY) * 100, Y = (v) => (v < STANDBY ? 104 : 96 - Math.sqrt(v / top) * 92);
  // A time without a reading is left open.
  const parts = [];
  for (const p of points) if (parts.length && p.t - parts.at(-1).at(-1).t <= PART * 2) parts.at(-1).push(p); else parts.push([p]);
  const drawn = parts.filter((part) => part.length > 1).map((part) => ({ d: pathOf(part.map((p) => [X(p.t), Y(p.v)])), a: X(part[0].t), b: X(part.at(-1).t) }));
  return drawn.length ? { line: drawn.map((p) => p.d).join(""), area: drawn.map(({ d, a, b }) => `${d}L${b.toFixed(1)} 104L${a.toFixed(1)} 104Z`).join("") } : null;
}
