// The Mood view's trace of energy (SPEC-086 Amendment 1): the playing track's energy from its first
// second to now, as one smoothed line in the right slot, the aura riding its end. The deck keeps the
// points per track (addPoint, mergePoints, pointsFromHistory); the view lays them out (traceLayout,
// tracePath, auraCentre). Coordinates are design px of the 1920 x 720 class; no DOM, no Home Assistant.

export const MAX_POINTS = 400;
/** The trace's slot: x 1040-1840, y 120-600. */
export const SLOT = { left: 1040, top: 120, width: 800, height: 480 };
/** Without a duration the last 6 minutes span the slot. */
export const WINDOW_MS = 6 * 60000;
const SCREEN = { width: 1920, height: 720 };
const AURA_R = 180;   // the aura's 360 px slot, kept whole on the screen

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10;
const unknown = (e) => typeof e !== "number" || !Number.isFinite(e);

/** A reading at time t (ms) as energy 0-1: sorted in, one per second (the newer reading wins), at
 * most MAX_POINTS (the oldest dropped). No number: the same array back. */
export function addPoint(points, t, e) {
  if (unknown(e) || !Number.isFinite(t)) return points;
  const sec = Math.floor(t / 1000);
  const out = points.filter((p) => Math.floor(p.t / 1000) !== sec);
  out.push({ t, e: clamp(e, 0, 1) });
  out.sort((a, b) => a.t - b.t);
  return out.length > MAX_POINTS ? out.slice(out.length - MAX_POINTS) : out;
}

/** The history read back merged into the live points: sorted, one per second (a live point wins). */
export function mergePoints(points, more) {
  let out = points;
  const seen = new Set(points.map((p) => Math.floor(p.t / 1000)));
  for (const p of more) if (!seen.has(Math.floor(p.t / 1000))) { out = addPoint(out, p.t, p.e); seen.add(Math.floor(p.t / 1000)); }
  return out;
}

/** Home Assistant's history/period answer for the energy sensor (%, minimal_response) as points from
 * `startMs`: the state at the start counts from the start; unknown and unavailable add none. */
export function pointsFromHistory(rows, startMs) {
  const list = Array.isArray(rows) && Array.isArray(rows[0]) ? rows[0] : [];
  let out = [];
  for (const row of list) {
    const v = Number.parseFloat(row?.state), t = Date.parse(row?.last_changed ?? row?.last_updated);
    if (!Number.isFinite(v) || !Number.isFinite(t)) continue;
    out = addPoint(out, Math.max(t, Number.isFinite(startMs) ? startMs : t), v / 100);
  }
  return out;
}

/** The points' place in the slot (x 0-800, y 0-480, slot-relative): with a duration the track spans the
 * slot from its start; without one the last 6 minutes do (from the start while it is younger). */
export function traceLayout(points, { startMs = null, durationS = null } = {}) {
  if (!points.length) return [];
  const first = points[0].t, last = points[points.length - 1].t;
  const start = Number.isFinite(startMs) ? startMs : first;
  let from, span;
  if (Number(durationS) > 0) { from = start; span = Number(durationS) * 1000; }
  else { from = Math.max(start, last - WINDOW_MS); span = WINDOW_MS; }
  return points.filter((p) => Number(durationS) > 0 || p.t >= from).map((p) => ({
    x: r1(clamp((p.t - from) / span, 0, 1) * SLOT.width),
    y: r1((1 - p.e) * SLOT.height),
  }));
}

/** A smooth curve through every point (Catmull-Rom as cubic Béziers), its controls kept in the slot so
 * the line never leaves it; one point is a dot. SVG path data in slot coordinates. */
export function tracePath(xy) {
  if (!xy.length) return "";
  const n = (v) => String(r1(v));
  const at = (p) => `${n(p.x)} ${n(p.y)}`;
  if (xy.length === 1) return `M${at(xy[0])} L${at(xy[0])}`;
  const cy = (y) => clamp(y, 0, SLOT.height);
  let d = `M${at(xy[0])}`;
  for (let i = 0; i < xy.length - 1; i++) {
    const p0 = xy[i - 1] ?? xy[i], p1 = xy[i], p2 = xy[i + 1], p3 = xy[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: cy(p1.y + (p2.y - p0.y) / 6) };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: cy(p2.y - (p3.y - p1.y) / 6) };
    d += ` C${at(c1)} ${at(c2)} ${at(p2)}`;
  }
  return d;
}

/** The aura's centre on the screen: the line's end; without a point the slot's left at the energy's
 * height (unknown: the middle). Kept 180 px (its radius) inside the screen. */
export function auraCentre(xy, energy) {
  const end = xy[xy.length - 1];
  const e = unknown(energy) ? 0.5 : clamp(energy, 0, 1);
  const x = SLOT.left + (end ? end.x : 0), y = SLOT.top + (end ? end.y : (1 - e) * SLOT.height);
  return { x: r1(clamp(x, AURA_R, SCREEN.width - AURA_R)), y: r1(clamp(y, AURA_R, SCREEN.height - AURA_R)) };
}

/** Seconds as m:ss; none: a dash. */
export function clock(s) {
  if (typeof s !== "number" || !Number.isFinite(s)) return "–";
  const v = Math.max(0, Math.floor(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
}
