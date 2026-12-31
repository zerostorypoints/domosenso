// The temperature tint of the Climate screen and the overview (v14): one scale for every room,
// cool → neutral → warm on 18–24 °C, so tints compare between rooms. Colours are the tokens'
// (--temp-cool, --temp-neutral, --temp-warm, design/tokens.js TEMP_TINT), mixed in CSS; a room's
// tint is restrained (a corner glow, a soft area, a thin line). Also today's span of a room from
// the hourly statistics, and the points of its curve in a box.
import { hourPoints, HOUR } from "./history.js";

export const SCALE = { lo: 18, hi: 24 };

export const scalePos = (v) => Math.max(0, Math.min(1, (v - SCALE.lo) / (SCALE.hi - SCALE.lo)));
const pct = (f) => `${Math.round(f * 1000) / 10}%`;

// The tint of a temperature as a CSS colour; `alpha` below 1 fades it into transparent.
export function tint(v, alpha = 1) {
  if (v == null || !Number.isFinite(v)) return alpha >= 1 ? "var(--temp-neutral)" : `color-mix(in oklab, var(--temp-neutral) ${pct(alpha)}, transparent)`;
  const p = scalePos(v);
  const c = p < 0.5
    ? `color-mix(in oklab, var(--temp-neutral) ${pct(p / 0.5)}, var(--temp-cool))`
    : `color-mix(in oklab, var(--temp-warm) ${pct((p - 0.5) / 0.5)}, var(--temp-neutral))`;
  return alpha >= 1 ? c : `color-mix(in oklab, ${c} ${pct(alpha)}, transparent)`;
}

// The tint of a status (Ambient's Air screen, the same restraint): the scale's neutral when good (or
// unknown), --raised when raised, --alert when high; `alpha` as tint()'s.
const LEVEL_COLOURS = { raised: "var(--raised)", high: "var(--alert)" };
export function levelTint(level, alpha = 1) {
  const c = LEVEL_COLOURS[level] ?? "var(--temp-neutral)";
  return alpha >= 1 ? c : `color-mix(in oklab, ${c} ${pct(alpha)}, transparent)`;
}

// The whole scale as a gradient, and a range's segment painted with its slice of it.
export const SCALE_GRADIENT = "linear-gradient(90deg, var(--temp-cool), var(--temp-neutral), var(--temp-warm))";
export function segment(lo, hi) {
  const l = scalePos(lo) * 100;
  const w = Math.max(1, (scalePos(hi) - scalePos(lo)) * 100);
  const bp = w >= 100 ? 0 : (l / (100 - w)) * 100;
  const r = (x) => `${Math.round(x * 10) / 10}%`;
  return { left: r(l), width: r(w), size: r(10000 / w), position: `${r(bp)} 0` };
}

const hoursOf = (t, midnight) => (t - midnight) / HOUR;

// Today from a sensor's hourly statistics ({t, mean, min, max}) and its value now: the curve's
// points as [hours since midnight, value] (each hour's mean in its middle, the value now last) with
// each point's max and min (`highs`, `lows`),
// the low and the high (the hours' min and max, and now) with the time each was reached; null
// without anything.
export function todayOf(rows, v, now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const hours = (rows ?? []).filter((r) => r.t >= midnight && r.t < now.getTime());
  const nowH = hoursOf(now.getTime(), midnight);
  const points = hourPoints(hours, v, now.getTime()).map(([t, ...rest]) => [hoursOf(t, midnight), ...rest]);
  // Each point's hour max and min (the Air screen's exceedance), the mean where the hour has none.
  const highs = hours.map((r) => r.max ?? r.mean), lows = hours.map((r) => r.min ?? r.mean);
  if (v != null) { highs.push(v); lows.push(v); }
  if (!points.length) return null;
  // Each extreme with the point of the curve it belongs to (its hour's, or the value now).
  let lo = { v: Infinity }, hi = { v: -Infinity };
  hours.forEach((r, i) => {
    const a = r.min ?? r.mean, b = r.max ?? r.mean;
    if (a < lo.v) lo = { v: a, t: r.t, point: points[i] };
    if (b > hi.v) hi = { v: b, t: r.t, point: points[i] };
  });
  if (v != null && v < lo.v) lo = { v, t: now.getTime(), point: points.at(-1) };
  if (v != null && v > hi.v) hi = { v, t: now.getTime(), point: points.at(-1) };
  return { points, highs, lows, lo: lo.v, hi: hi.v, loAt: new Date(lo.t), hiAt: new Date(hi.t), loPoint: lo.point.slice(0, 2), hiPoint: hi.point.slice(0, 2), now: nowH };
}

// [hours, value] points placed in a box: h0..h1 across x0..x1, lo..hi from y1 up to y0.
export function curvePoints(points, { x0, x1, y0, y1, lo, hi, h0 = 0, h1 = 24 }) {
  const span = hi - lo || 1;
  return points.map(([h, v]) => [x0 + ((x1 - x0) * (h - h0)) / (h1 - h0 || 1), y1 - ((y1 - y0) * (v - lo)) / span]);
}
