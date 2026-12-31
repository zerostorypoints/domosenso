// The tiles of Ambient's own screens (v14 D: Climate, and Air in the same language): a soft tile
// with a corner glow, its name and a secondary value at the top, the value large, and the curve of
// the day in a band along its foot with the day's low and high marked by a dot and their values.
// Shared so both screens are one product: the tile's CSS (by the screen's class prefix), the band,
// the curve placed in it and the marks.
//
// The curve never lies over the value: the band takes the space under it (at most the curve's own
// height, flush with the tile's foot), and what it shows follows its height in pixels: the curve
// with the low and high labelled; shorter, the curve and its dots; under MIN_CURVE nothing, the
// value and its status keep the tile. The value never shrinks for the curve.
import { pathsOf, size } from "./chart.js";
import { curvePoints } from "./climate-tint.js";

// The shortest band that still draws a curve (its dots), and the curve's least height between the
// labels' rooms when they are drawn.
export const MIN_CURVE = 28;
const MIN_LABELLED = 16;

export const MARKS = `<div class="mm"><i class="pt mx" hidden></i><span class="lb mx" hidden></span><i class="pt mn" hidden></i><span class="lb mn" hidden></span></div>`;
// The band at a tile's foot: the curve's SVG (its own content, `inner`) and the marks over it. It is
// the last child of the tile's .p-in.
export const bandHtml = (inner = "") => `<div class="band" aria-hidden="true"><svg class="crv" preserveAspectRatio="none">${inner}</svg>${MARKS}</div>`;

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
.${p}-tile .hd { position: relative; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; min-width: 0; }
.${p}-tile .n { font-size: max(var(--t-scr-min), min(var(--t-scr-name), 13cqw)); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.${p}-tile .h { flex: none; font-size: var(--t-scr-min); line-height: 1.25; color: var(--muted); white-space: nowrap; }
.${p}-tile .t { position: relative; flex: none; margin-top: 10px; margin-bottom: 4px; white-space: nowrap; font-weight: 250; letter-spacing: -0.05em; line-height: 1;
  font-size: max(var(--v-scr-min), min(var(--v-scr-temp), calc((100cqw - 2 * var(--pad) - 8px) / 2.5), calc(100cqh - var(--rsv)))); }
.${p}-tile .t .u { position: relative; top: -0.95em; font-size: .42em; margin-left: .04em; color: var(--muted); letter-spacing: 0; }
/* The band: the space under the value, at most the curve's height, flush with the tile's sides and
   foot (an auto margin above it takes what it leaves). Its SVG is drawn in its pixels; data-show
   (placeBand) says what it holds. */
.${p}-tile .band { position: relative; flex: 1 1 0; min-height: 0; max-height: min(calc(var(--h-scr-curve) + 2.4 * var(--t-scr-mm)), 44cqh);
  margin: auto calc(-1 * (var(--pad) + 4px)) calc(-1 * var(--pad)); font-size: var(--t-scr-mm); pointer-events: none; }
.${p}-tile .band svg.crv, .${p}-tile .band .mm { position: absolute; inset: 0; width: 100%; height: 100%; }
.${p}-tile svg.crv .ln { stroke-linecap: round; fill: none; stroke-width: 2.5px; vector-effect: non-scaling-stroke; }
.band:not([data-show="labels"]) .mm .lb { display: none; }
.band:not([data-show="labels"]):not([data-show="curve"]) > * { visibility: hidden; }
/* Today's low and high: a dot on the curve's lowest and highest point with its value, the high above and
   the low below, a label near an edge beside its dot on the inner side, so it is never cut by the tile's
   edge; a dot keeps inside the band; the band keeps room for them (placeBand). */
.mm .pt { position: absolute; left: clamp(7px, var(--x), calc(100% - 7px)); top: var(--y); width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--text); box-shadow: 0 0 0 3px var(--card-tone); }
.mm .lb { position: absolute; left: clamp(7px, var(--x), calc(100% - 7px)); top: var(--y); font-size: var(--t-scr-mm); line-height: 1.1; color: color-mix(in oklab, var(--text) 80%, transparent); white-space: nowrap; transform: translate(var(--tx, -50%), var(--ty)); }
.mm .lb.mx { --ty: calc(-100% - 8px); }
.mm .lb.mn { --ty: 8px; }
.mm .lb.l { --tx: 10px; }
.mm .lb.r { --tx: calc(-100% - 10px); }
.mm [hidden] { display: none; }
/* A very short tile tightens its padding so the value keeps --v-scr-min. */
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

// A day's [hours, value] points placed in a W × H box between y0 and y1, from the first point's hour to
// the last's, between `range(min, max)` ([lo, hi]; the values' own by default): {xy, d, Y (a value's
// y), lo, hi, W, H, ext}, ext the lowest and highest point {min, max: {x, y (percent of the box), v}};
// null under two points.
export function placeCurve(pts, range = (a, b) => [a, b], { W = 100, H = 40, y0 = 11, y1 = 29 } = {}) {
  if (!pts || pts.length < 2) return null;
  const vals = pts.map((p) => p[1]);
  const [lo, hi] = range(Math.min(...vals), Math.max(...vals));
  const xy = curvePoints(pts, { x0: 0, x1: W, y0, y1, lo, hi, h0: pts[0][0], h1: pts.at(-1)[0] });
  const Y = (v) => y1 - ((y1 - y0) * (v - lo)) / (hi - lo || 1);
  const at = (v) => { const i = vals.indexOf(v); return { x: (xy[i][0] / W) * 100, y: (xy[i][1] / H) * 100, v }; };
  return { xy, ...pathsOf(pts, xy, H), Y, lo, hi, W, H, ext: { min: at(Math.min(...vals)), max: at(Math.max(...vals)) } };
}

// The labels' size in a band (its font, --t-scr-mm), 22 px where it cannot be read.
const labelSize = (band) => parseFloat(globalThis.getComputedStyle?.(band)?.fontSize) || 22;

// Fits the day's curve to a band in its pixels and sets what the band shows (data-show): "labels"
// when the curve keeps MIN_LABELLED px between the rooms of the high's label above it and the low's
// below, "curve" (its dots, no labels) from MIN_CURVE px, else "none". Marks the low and high
// (`format(v)` their labels); returns placeCurve's answer in the band's pixels, or null (nothing to draw).
export function placeBand(band, pts, range, format) {
  const [W, H] = size(band.querySelector("svg.crv"));
  const room = 1.1 * labelSize(band) + 10;
  const show = !W || H < MIN_CURVE ? "none" : H >= 2 * room + MIN_LABELLED ? "labels" : "curve";
  band.dataset.show = show;
  const pad = show === "labels" ? room : 7;
  const c = show === "none" ? null : placeCurve(pts, range, { W, H, y0: pad, y1: H - pad });
  drawMarks(band.querySelector(".mm"), c?.ext, format);
  return c;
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
