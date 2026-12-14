// The Mood view's trace of energy (SPEC-086 Amendment 1): the playing track's energy from its first
// second to now, as one smoothed line in the right slot, the aura riding its end. A point's time is
// its position in the track (seconds), so a pause or a seek does not move it. The deck keeps the
// points per track (addPoint, mergePoints, pointsFromHistory); the view lays them out (traceLayout,
// tracePath, auraCentre). Coordinates are design px of the 1920 x 720 class; no DOM, no Home Assistant.

export const MAX_POINTS = 400;
/** The trace's slot: x 1040-1840, y 120-600. */
export const SLOT = { left: 1040, top: 120, width: 800, height: 480 };
/** Without a duration the last 6 minutes span the slot. */
export const WINDOW_MS = 6 * 60000;
/** Over 30 s of the track without a point (a quiet passage, the deck away): the line breaks. */
export const GAP_S = 30;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10;
const unknown = (e) => typeof e !== "number" || !Number.isFinite(e);

/** A reading at track position t (seconds into the track) as energy 0-1: sorted in, one per second
 * of the track (the newer reading wins), at most MAX_POINTS (the oldest dropped). No number, or a
 * position before the track: the same array back. */
export function addPoint(points, t, e) {
  if (unknown(e) || !Number.isFinite(t) || t < 0) return points;
  const sec = Math.floor(t);
  const out = points.filter((p) => Math.floor(p.t) !== sec);
  out.push({ t, e: clamp(e, 0, 1) });
  out.sort((a, b) => a.t - b.t);
  return out.length > MAX_POINTS ? out.slice(out.length - MAX_POINTS) : out;
}

/** The history read back merged into the live points: sorted, one per second (a live point wins). */
export function mergePoints(points, more) {
  let out = points;
  const seen = new Set(points.map((p) => Math.floor(p.t)));
  for (const p of more) if (!seen.has(Math.floor(p.t))) { out = addPoint(out, p.t, p.e); seen.add(Math.floor(p.t)); }
  return out;
}

/** Home Assistant's history/period answer for the energy sensor (%, minimal_response) as points in
 * track position, the track having started at wall time `startMs` (as known at the read): the state
 * at the start counts from 0; unknown and unavailable add none. */
export function pointsFromHistory(rows, startMs) {
  const list = Array.isArray(rows) && Array.isArray(rows[0]) ? rows[0] : [];
  let out = [];
  if (!Number.isFinite(startMs)) return out;
  for (const row of list) {
    const v = Number.parseFloat(row?.state), t = Date.parse(row?.last_changed ?? row?.last_updated);
    if (!Number.isFinite(v) || !Number.isFinite(t)) continue;
    out = addPoint(out, Math.max(0, (t - startMs) / 1000), v / 100);
  }
  return out;
}

/** The points' place in the slot (x 0-800, y 0-480, slot-relative): with a duration the track spans the
 * slot (points outside it dropped); without one the last 6 minutes do (from 0 while the track is
 * younger). A point after more than GAP_S of track without one starts a new piece of line (`gap`). */
export function traceLayout(points, { durationS = null } = {}) {
  if (!points.length) return [];
  const dur = Number(durationS) > 0 ? Number(durationS) : null;
  const last = points[points.length - 1].t;
  const from = dur ? 0 : Math.max(0, last - WINDOW_MS / 1000), span = dur ?? WINDOW_MS / 1000;
  const kept = points.filter((p) => p.t >= from && p.t <= from + span);
  return kept.map((p, i) => {
    const q = { x: r1((p.t - from) / span * SLOT.width), y: r1((1 - p.e) * SLOT.height) };
    if (i > 0 && p.t - kept[i - 1].t > GAP_S) q.gap = true;
    return q;
  });
}

/** A smooth curve through every point (Catmull-Rom as cubic Béziers), its controls kept between their
 * points across and in the slot up and down, so the line never leaves it or loops back; a gap starts a
 * new subpath, a lone point is a dot. SVG path data in slot coordinates. */
export function tracePath(xy) {
  const n = (v) => String(r1(v));
  const at = (p) => `${n(p.x)} ${n(p.y)}`;
  const runs = [];
  for (const p of xy) { if (!runs.length || p.gap) runs.push([]); runs[runs.length - 1].push(p); }
  return runs.map((run) => {
    if (run.length === 1) return `M${at(run[0])} L${at(run[0])}`;
    let d = `M${at(run[0])}`;
    for (let i = 0; i < run.length - 1; i++) {
      const p0 = run[i - 1] ?? run[i], p1 = run[i], p2 = run[i + 1], p3 = run[i + 2] ?? p2;
      const cx = (x) => clamp(x, p1.x, p2.x), cy = (y) => clamp(y, 0, SLOT.height);
      const c1 = { x: cx(p1.x + (p2.x - p0.x) / 6), y: cy(p1.y + (p2.y - p0.y) / 6) };
      const c2 = { x: cx(p2.x - (p3.x - p1.x) / 6), y: cy(p2.y - (p3.y - p1.y) / 6) };
      d += ` C${at(c1)} ${at(c2)} ${at(p2)}`;
    }
    return d;
  }).join(" ");
}

/** The aura's centre on the screen: exactly the line's end (the screen's edge clips it); without a
 * point the slot's left at the energy's height (unknown: the middle). */
export function auraCentre(xy, energy) {
  const end = xy[xy.length - 1];
  const e = unknown(energy) ? 0.5 : clamp(energy, 0, 1);
  return { x: r1(SLOT.left + (end ? end.x : 0)), y: r1(SLOT.top + (end ? end.y : (1 - e) * SLOT.height)) };
}

/** Seconds as m:ss; none: a dash. */
export function clock(s) {
  if (typeof s !== "number" || !Number.isFinite(s)) return "–";
  const v = Math.max(0, Math.floor(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
}
