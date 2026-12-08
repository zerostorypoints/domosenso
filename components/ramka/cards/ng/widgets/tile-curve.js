// The tiles of Ambient's own screens (v14 D: Climate, and Air in the same language): a soft tile
// with a corner glow, its name and a secondary value at the top, the value large, and the curve of
// the day along its foot with the day's low and high marked by a dot and their values. Shared so
// both screens are one product: the tile's CSS (by the screen's class prefix), the curve placed in
// the tile's box and the marks.
import { pathOf } from "./chart.js";
import { curvePoints } from "./climate-tint.js";

// The curve's box (viewBox 0 0 100 40, stretched over the tile's foot): the curve lies between y 11
// and 29, room for the high's label above and the low's below.
export const BOX = { w: 100, h: 40, y0: 11, y1: 29 };

export const MARKS = `<div class="mm" aria-hidden="true"><i class="pt mx" hidden></i><span class="lb mx" hidden></span><i class="pt mn" hidden></i><span class="lb mn" hidden></span></div>`;

// The anatomy every screen tile shares; `p` is the screen's class prefix (asc, asa): .p-tile the tile
// (a size container named tile), .p-in what it holds, and the root .p's data-level="dense" tightens
// the padding. --rsv is the height the value leaves to the rest: the padding, the name's line, and
// the secondary line when a narrow tile puts it under the name (--rsv-h) or more (--rsv-x).
export const tileCss = (p) => `
.${p}-tile { position: relative; min-width: 0; min-height: 0; overflow: hidden; border-radius: var(--r-grid);
  background: var(--card-bg); box-shadow: var(--shadow-card); container-type: size; container-name: tile; }
.${p}-in { position: absolute; inset: 0; display: flex; flex-direction: column; padding: var(--pad) calc(var(--pad) + 4px);
  --pad: 22px; --rsv-x: 0px; --rsv-h: 0px;
  --rsv: calc(2 * var(--pad) + 1.2 * var(--t-scr-name) + 10px + var(--rsv-x) + var(--rsv-h)); }
.${p}[data-level="dense"] .${p}-in { --pad: 16px; }
.${p}-tile .glow { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(85% 75% at 0% 0%, var(--glow), transparent 70%); }
.${p}-tile svg.crv { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: min(calc(var(--h-scr-curve) + 2.4 * var(--t-scr-mm)), 44cqh); pointer-events: none; }
.${p}-tile svg.crv .ln { fill: none; stroke-width: 2.5px; vector-effect: non-scaling-stroke; }
.${p}-tile .hd { position: relative; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; min-width: 0; }
.${p}-tile .n { font-size: max(var(--t-scr-min), min(var(--t-scr-name), 13cqw)); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.${p}-tile .h { flex: none; font-size: var(--t-scr-min); line-height: 1.25; color: var(--muted); white-space: nowrap; }
.${p}-tile .t { position: relative; margin-top: 10px; white-space: nowrap; font-weight: 250; letter-spacing: -0.05em; line-height: 1;
  font-size: max(var(--v-scr-min), min(var(--v-scr-temp), calc((100cqw - 2 * var(--pad) - 8px) / 2.5), calc(100cqh - var(--rsv)))); }
.${p}-tile .t .u { position: relative; top: -0.95em; font-size: .42em; margin-left: .04em; color: var(--muted); letter-spacing: 0; }
/* Today's low and high: a dot on the curve's lowest and highest point with its value, the high above and
   the low below, a label near an edge turned inwards. They share the curve's box (.mm lies over it). */
.${p}-tile .mm { position: absolute; left: 0; right: 0; bottom: 0; height: min(calc(var(--h-scr-curve) + 2.4 * var(--t-scr-mm)), 44cqh); pointer-events: none; }
.mm .pt { position: absolute; left: var(--x); top: var(--y); width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--text); box-shadow: 0 0 0 3px var(--card-tone); }
.mm .lb { position: absolute; left: var(--x); top: var(--y); font-size: var(--t-scr-mm); line-height: 1.2; color: var(--muted); white-space: nowrap; transform: translate(var(--tx, -50%), var(--ty)); }
.mm .lb.mx { --ty: calc(-100% - 9px); }
.mm .lb.mn { --ty: 9px; }
.mm .lb.l { --tx: -8px; }
.mm .lb.r { --tx: calc(-100% + 8px); }
.mm [hidden] { display: none; }
/* A short tile (a WebView under its bars, a dense grid): no curve; a very short one tightens its
   padding so the value keeps --v-scr-min. */
@container tile (max-height: 150px) { .${p}-tile svg.crv, .${p}-tile .mm { display: none; } }
@container tile (max-height: 130px) {
  .${p}-in { --pad: 12px; }
  .${p}-tile .t { margin-top: 4px; }
  .${p}-in { --rsv: calc(2 * var(--pad) + 1.2 * var(--t-scr-name) + 4px + var(--rsv-x) + var(--rsv-h)); }
}
/* "+N": the rooms the grid has no tile for. */
.${p}-more .${p}-in { justify-content: center; align-items: flex-start; }
.${p}-more .mv { font-size: max(var(--v-scr-min), min(var(--v-scr-temp), 30cqw, calc(100cqh - var(--rsv)))); font-weight: 250; letter-spacing: -0.04em; line-height: 1; }
.${p}-more .ml { font-size: var(--t-scr-min); color: var(--muted); margin-top: 8px; }
`;

// A day's [hours, value] points placed in the box, from the first point's hour to the last's, between
// `range(min, max)` ([lo, hi]; the values' own by default): {xy, d, Y (a value's y), lo, hi, ext}, ext
// the lowest and highest point {min, max: {x, y (percent of the box), v}}; null under two points.
export function placeCurve(pts, range = (a, b) => [a, b]) {
  if (!pts || pts.length < 2) return null;
  const vals = pts.map((p) => p[1]);
  const [lo, hi] = range(Math.min(...vals), Math.max(...vals));
  const xy = curvePoints(pts, { x0: 0, x1: BOX.w, y0: BOX.y0, y1: BOX.y1, lo, hi, h0: pts[0][0], h1: pts.at(-1)[0] });
  const Y = (v) => BOX.y1 - ((BOX.y1 - BOX.y0) * (v - lo)) / (hi - lo || 1);
  const at = (v) => { const i = vals.indexOf(v); return { x: xy[i][0], y: (xy[i][1] / BOX.h) * 100, v }; };
  return { xy, d: pathOf(xy), Y, lo, hi, ext: { min: at(Math.min(...vals)), max: at(Math.max(...vals)) } };
}

// The low and high on a tile's curve (`mm` its .mm): a dot and a value each, `format(v)` the label.
// A day whose low reads as its high (a flat day) shows the high only.
export function drawMarks(mm, ext, format) {
  for (const k of ["mx", "mn"]) {
    const m = k === "mx" ? ext?.max : ext?.min;
    const show = !!m && (k === "mx" || (ext.max.v > ext.min.v && format(ext.max.v) !== format(ext.min.v)));
    for (const e of mm.querySelectorAll(`.${k}`)) e.hidden = !show;
    if (!show) continue;
    const lb = mm.querySelector(`.lb.${k}`);
    lb.textContent = format(m.v);
    for (const e of mm.querySelectorAll(`.${k}`)) { e.style.setProperty("--x", `${m.x.toFixed(1)}%`); e.style.setProperty("--y", `${m.y.toFixed(1)}%`); }
    lb.classList.toggle("l", m.x < 14);
    lb.classList.toggle("r", m.x > 86);
  }
}
