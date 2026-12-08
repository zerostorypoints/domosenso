// Ambient's Climate screen (`ambient-climate`, the rotation's `climate`), v14 D and A: built to be
// read from across the room. A tap opens the Dashboard's Climate page.
//
// The overview (D): a tile per room in the config's order (its name, its humidity top right, the
// temperature large, and the
// curve of the day as a soft area along the foot, its low and high marked with a dot and their values), each with a restrained tint of its temperature
// (widgets/climate-tint.js: one cool → neutral → warm scale for every room). The outside is its own
// tile in its own column (on top in portrait), on the condition's sky (widgets/sky.js), with a room
// tile's anatomy: the value, the day's curve along the foot with its low and high marked
// (from the outside sensor's statistics), the condition and
// tomorrow. It shrinks as the rooms do (the labels first, then the curve). The outside is never a room.
//
// The grid shrinks with the rooms (gridOf): up to 6 rooms 3 × 2 (fewer columns for fewer rooms)
// with every detail; 7–8 rooms 4 × 2; 9–12 rooms 4 × 3, where the curve shrinks
// with the tile and goes when the tile is too short (the temperature never under --v-scr-min);
// more than 12: 11 rooms and a twelfth tile "+N", whose tap continues in the one-room view. Each tile
// is a size container, so a short WebView (1100 × 620) or a portrait screen shrinks the values
// instead of cutting them off. Portrait swaps columns and rows.
//
// Left and right (A): the screen's views are the overview and then each room (`views`, `step`):
// one room large (its name, the temperature, the humidity, today's range) beside today's curve as
// one calm thick line tinted along the scale, its low and high marked with their times, ending at
// now; dots for the room's place. A step (or the +N tap) tells Ambient (`ramka-view`), which
// restarts its rotation timer; Ambient mounts the screen afresh each time it shows it, so leaving
// it comes back to the overview.
import { registerPage } from "../shell/pages.js";
import { formatDate } from "../../lib/i18n.js";
import { esc, value, numberOf, roomName, onResize } from "../widgets/base.js";
import { el, size, pathOf } from "../widgets/chart.js";
import { isOutside, rangeText } from "../widgets/climate-data.js";
import { tint, todayOf, curvePoints } from "../widgets/climate-tint.js";
import { outsideNow, skyOf, skyCss } from "../widgets/sky.js";
import { hourly } from "../widgets/history.js";
import { watchForecast, tomorrowHigh } from "../widgets/forecast.js";
import { weatherIcon } from "../shell/icons.js";
import { sensorRooms } from "./ambient-cards.js";
import "./climate.js";

// More rooms than this: MAX_TILES - 1 tiles and "+N".
export const MAX_TILES = 12;

const CSS = `
.asc { position: relative; height: 100%; min-height: 0; cursor: pointer; color: var(--text); font-family: var(--font); font-variant-numeric: tabular-nums; }
.asc[data-view="overview"] .asc-one, .asc[data-view="room"] .asc-grid { display: none; }
.asc svg.i { width: 1em; height: 1em; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }

/* The overview: the rooms' columns, the outside's on the right over every row. */
.asc-grid { height: 100%; display: grid; gap: var(--gap);
  grid-template-columns: repeat(var(--cols), minmax(0, 1fr)) minmax(0, var(--outw));
  grid-template-rows: repeat(var(--rows), minmax(0, 1fr)); }
.asc-grid > .asc-out { grid-column: -2 / -1; grid-row: 1 / -1; }
.asc[data-orient="portrait"] .asc-grid { grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
  grid-template-rows: minmax(var(--outh), 0.62fr) repeat(var(--rows), minmax(0, 1fr)); }
.asc[data-orient="portrait"] .asc-grid > .asc-out { grid-column: 1 / -1; grid-row: 1; }

.asc-tile { position: relative; min-width: 0; min-height: 0; overflow: hidden; border-radius: var(--r-grid);
  background: var(--card-bg); box-shadow: var(--shadow-card); container-type: size; container-name: tile; }
/* What a tile holds lies in .asc-in; its sizes follow the tile (cq units) and what is shown. --rsv is
   the height the temperature leaves to the rest: the padding, the name's line, and
   the humidity's line when a narrow tile puts it under the name. */
.asc-in { position: absolute; inset: 0; display: flex; flex-direction: column; padding: var(--pad) calc(var(--pad) + 4px);
  --pad: 22px; --rsv-x: 0px; --rsv-h: 0px;
  --rsv: calc(2 * var(--pad) + 1.2 * var(--t-scr-name) + 10px + var(--rsv-x) + var(--rsv-h)); }
.asc[data-level="dense"] .asc-in { --pad: 16px; }
.asc-tile .glow { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(85% 75% at 0% 0%, var(--glow), transparent 70%); }
.asc-tile svg.crv { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: min(calc(var(--h-scr-curve) + 2.4 * var(--t-scr-mm)), 44cqh); pointer-events: none; }
.asc-tile svg.crv .ln { fill: none; stroke-width: 2.5px; vector-effect: non-scaling-stroke; }
.asc-tile .hd { position: relative; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; min-width: 0; }
.asc-tile .n { font-size: max(var(--t-scr-min), min(var(--t-scr-name), 13cqw)); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.asc-tile .h { flex: none; font-size: var(--t-scr-min); line-height: 1.25; color: var(--muted); white-space: nowrap; }
.asc-tile .t { position: relative; margin-top: 10px; white-space: nowrap; font-weight: 250; letter-spacing: -0.05em; line-height: 1;
  font-size: max(var(--v-scr-min), min(var(--v-scr-temp), calc((100cqw - 2 * var(--pad) - 8px) / 2.5), calc(100cqh - var(--rsv)))); }
.asc-tile .t .u, .asc-one .t .u { position: relative; top: -0.95em; font-size: .42em; margin-left: .04em; color: var(--muted); letter-spacing: 0; }
/* Today's low and high: a dot on the curve's lowest and highest point with its value, the high above and
   the low below, a label near an edge turned inwards. They share the curve's box (.mm lies over it). */
.asc-tile .mm { position: absolute; left: 0; right: 0; bottom: 0; height: min(calc(var(--h-scr-curve) + 2.4 * var(--t-scr-mm)), 44cqh); pointer-events: none; }
.mm .pt { position: absolute; left: var(--x); top: var(--y); width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--text); box-shadow: 0 0 0 3px var(--card-tone); }
.mm .lb { position: absolute; left: var(--x); top: var(--y); font-size: var(--t-scr-mm); line-height: 1.2; color: var(--muted); white-space: nowrap; transform: translate(var(--tx, -50%), var(--ty)); }
.mm .lb.mx { --ty: calc(-100% - 9px); }
.mm .lb.mn { --ty: 9px; }
.mm .lb.l { --tx: -8px; }
.mm .lb.r { --tx: calc(-100% + 8px); }
.mm [hidden] { display: none; }
/* A narrow tile: the humidity under the name. A short one: no curve. */
@container tile (max-width: 290px) {
  .asc-room .hd { flex-direction: column; align-items: flex-start; gap: 2px; }
  .asc-room .asc-in { --rsv-h: calc(1.25 * var(--t-scr-min) + 2px); }
}
/* Narrow and short (9–12 rooms on a short screen): the humidity at the foot, right, beside the temperature. */
@container tile (max-width: 290px) and (max-height: 160px) {
  .asc-room .hd { flex-direction: row; }
  .asc-room .h { position: absolute; right: calc(var(--pad) + 4px); bottom: var(--pad); }
  .asc-room .asc-in { --rsv-h: 0px; }
}
@container tile (max-height: 150px) { .asc-tile svg.crv, .asc-tile .mm { display: none; } }
/* A short tile (a WebView under its bars) drops the labels before the temperature shrinks; a very short
   one tightens its padding so the temperature keeps --v-scr-min. */
@container tile (max-height: 230px) {
  .asc-room .mm .lb, .asc-out .mm .lb { display: none; }
  .asc-room .asc-in { --rsv-x: 0px; }
}
@container tile (max-height: 130px) {
  .asc-in { --pad: 12px; }
  .asc-tile .t { margin-top: 4px; }
  .asc-in { --rsv: calc(2 * var(--pad) + 1.2 * var(--t-scr-name) + 4px + var(--rsv-x) + var(--rsv-h)); }
}

/* "+N": the rooms the grid has no tile for; a tap continues in the one-room view. */
.asc-more .asc-in { justify-content: center; align-items: flex-start; }
.asc-more .mv { font-size: max(var(--v-scr-min), min(var(--v-scr-temp), 30cqw, calc(100cqh - var(--rsv)))); font-weight: 250; letter-spacing: -0.04em; line-height: 1; }
.asc-more .ml { font-size: var(--t-scr-min); color: var(--muted); margin-top: 8px; }

/* The outside on its sky. Tall (the column): one block; wide (portrait's top row): the value on the
   left, the condition and the lines on the right. */
.asc-out { color: var(--on-sky); box-shadow: var(--shadow-card), var(--sky-edge); }
${skyCss('.asc-out[data-sky="&"]')}
.asc-out .o-a, .asc-out .o-b { display: contents; }
.asc-out .o-hd { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: var(--t-scr-name); line-height: 1.2; color: var(--on-sky-muted); }
.asc-out .o-hd svg.i { width: 1.5em; height: 1.5em; color: var(--on-sky); }
.asc-out .o-v { margin-top: 18px; white-space: nowrap; font-weight: 250; letter-spacing: -0.05em; line-height: 1;
  font-size: max(var(--v-scr-min), min(var(--v-scr-out), calc((100cqw - 2 * var(--pad) - 8px) / 2.6))); }
.asc-out .o-v .u { position: relative; top: -0.95em; font-size: .42em; margin-left: .04em; color: var(--on-sky-faint); letter-spacing: 0; }
.asc-out .o-c { margin-top: 26px; font-size: var(--t-scr-cond); line-height: 1.2; }
.asc-out .o-l { margin-top: 10px; font-size: var(--t-scr-line); line-height: 1.25; color: var(--on-sky-muted); }
.asc-out .o-l:empty, .asc-out .o-c:empty { display: none; }
/* The curve and its low and high on the sky, in the sky's light. */
.asc-out .mm .lb { color: var(--on-sky-muted); }
.asc-out .mm .pt { background: var(--on-sky); box-shadow: none; }
.asc-out svg.crv .ln { stroke: var(--on-sky-muted); }
.asc-out svg.crv stop { stop-color: var(--on-sky); }
.asc-out svg.crv stop:first-child { stop-opacity: .22; }
/* The wide outside (portrait's top row) holds its value at the foot, where the curve would lie: no curve. */
@container tile (min-aspect-ratio: 2 / 1) { .asc-out svg.crv, .asc-out .mm { display: none; } }
@container tile (min-aspect-ratio: 2 / 1) {
  .asc-out .asc-in { flex-direction: row; justify-content: space-between; align-items: stretch; gap: 24px; }
  .asc-out .o-a, .asc-out .o-b { display: flex; flex-direction: column; min-width: 0; }
  .asc-out .o-a { flex: 1 1 auto; }
  .asc-out .o-b { flex: none; justify-content: flex-end; text-align: right; }
  .asc-out .o-hd { justify-content: flex-start; }
  .asc-out .o-v { margin-top: auto; font-size: max(var(--v-scr-min), min(var(--v-scr-out), calc(100cqh - 2 * var(--pad) - 1.2 * var(--t-scr-name) - 14px), 24cqw)); }
  .asc-out .o-c { margin-top: 0; }
}

/* One room (A): the room on the left, today's curve on the right; the dots under both. */
.asc-one { height: 100%; display: grid; gap: 0 32px; grid-template-columns: minmax(0, 0.72fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.asc[data-orient="portrait"] .asc-one { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; gap: 24px; }
.asc-one .one-l { min-width: 0; padding-top: 6px; container-type: inline-size; }
.asc-one .n { font-size: var(--t-scr-room); line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.asc-one .t { font-size: min(var(--v-scr-solo), 40cqw); font-weight: 200; letter-spacing: -0.06em; line-height: .95; margin: 16px 0 22px; white-space: nowrap; }
.asc-one .m { font-size: var(--t-scr-line); line-height: 1.6; color: var(--muted); white-space: nowrap; }
.asc-one .m b { color: var(--text); font-weight: 500; }
.asc-one .m[hidden] { display: none; }
.asc-one svg.one-c { display: block; width: 100%; height: 100%; min-height: 0; overflow: visible; }
.asc-one svg text { font-family: var(--font); }
.asc-one .gl { stroke: var(--line); stroke-width: 1; }
.asc-one .dash { stroke: var(--faint); stroke-opacity: .5; stroke-width: 2; stroke-dasharray: 2 8; stroke-linecap: round; }
.asc-one .one-line { fill: none; stroke-width: 7px; stroke-linecap: round; stroke-linejoin: round; }
.asc-one .mk { fill: var(--bg); stroke-width: 4px; }
.asc-one .nowdot { fill: var(--text); stroke: var(--bg); stroke-width: 5px; }
.asc-one .mv { font-size: var(--t-scr-line); font-weight: 500; fill: var(--text); }
.asc-one .ml, .asc-one .hx { font-size: var(--t-scr-min); fill: var(--faint); }
.asc-one .hx.now { fill: var(--muted); }
.asc-one .one-dots { grid-column: 1 / -1; display: flex; justify-content: center; align-items: center; gap: 12px; padding: 12px 0 2px; }
.asc-one .one-dots i { width: 9px; height: 9px; border-radius: 50%; background: var(--faint); opacity: .5; }
.asc-one .one-dots i.cur { width: 28px; border-radius: 5px; background: var(--text); opacity: 1; }
`;

const climateOf = (ctx) => ctx.config?.climate ?? {};
// The rooms with a temperature, in the config's order, never the outside.
export const screenRooms = (ctx) =>
  sensorRooms(ctx.config).filter((r) => r.temperature && !isOutside(r, climateOf(ctx).outside));

// The grid for n rooms: columns and rows (landscape; portrait swaps them), the tiles shown, the
// rooms behind "+N", what each tile shows (full, wide, dense; the curve and its labels by height)
// and the outside's column (a share of a room's column) or row.
export function gridOf(n, orientation = "landscape") {
  const [cols, rows] = n <= 1 ? [1, 1] : n === 2 ? [2, 1] : n <= 4 ? [2, 2] : n <= 6 ? [3, 2] : n <= 8 ? [4, 2] : [4, 3];
  const shown = n > MAX_TILES ? MAX_TILES - 1 : n;
  const level = n <= 6 ? "full" : n <= 8 ? "wide" : "dense";
  const outw = cols <= 2 ? "0.85fr" : cols === 3 ? "1fr" : "1.3fr";
  const portrait = orientation === "portrait";
  return { cols: portrait ? rows : cols, rows: portrait ? cols : rows, shown, more: n - shown, level, outw };
}

const time = (ctx, d) => formatDate(ctx.hass, d, { hour: "2-digit", minute: "2-digit" });
const deg = (v) => `${esc(value(v, 1))}<span class="u">°</span>`;
// A translated line with its value in bold ("<b>39 %</b> humidity").
const bold = (text, v) => esc(text).replace(esc(v), `<b>${esc(v)}</b>`);

// The curve of the day along a tile's foot, and its low and high marks: a room's and the outside's.
const CURVE = `<svg class="crv" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient x1="0" y1="0" x2="0" y2="1"><stop offset="0"/><stop offset="1" stop-opacity="0"/></linearGradient></defs><path class="ar"/><path class="ln"/></svg>`;
const MARKS = `<div class="mm" aria-hidden="true"><i class="pt mx" hidden></i><span class="lb mx" hidden></span><i class="pt mn" hidden></i><span class="lb mn" hidden></span></div>`;

const tileHtml = (r) => `<div class="asc-tile asc-room"><i class="glow"></i>
  ${CURVE}${MARKS}
  <div class="asc-in"><div class="hd"><span class="n">${esc(roomName(r))}</span><span class="h"></span></div>
  <div class="t"><span class="v"></span><span class="u">°</span></div>
  </div></div>`;

// A curve's points as the area and the line of a tile's foot (viewBox 0 0 100 40, the curve between
// y 11 and 29: room for the low and high labels above and below); none under two points. Returns the
// day's lowest and highest point {min, max: {x, y (percent of the box), v}}, or null.
function drawCurve(svg, pts) {
  const [ar, ln] = svg.querySelectorAll("path");
  if (pts.length < 2) { ar.removeAttribute("d"); ln.removeAttribute("d"); return null; }
  const vals = pts.map((p) => p[1]);
  const lo = Math.min(...vals) - 0.4, hi = Math.max(...vals) + 0.3;
  const xy = curvePoints(pts, { x0: 0, x1: 100, y0: 11, y1: 29, lo, hi, h0: pts[0][0], h1: pts.at(-1)[0] });
  const d = pathOf(xy);
  ar.setAttribute("d", `${d} L100 40 L0 40Z`);
  ln.setAttribute("d", d);
  const at = (v) => { const i = vals.indexOf(v); return { x: xy[i][0], y: (xy[i][1] / 40) * 100, v }; };
  return { min: at(Math.min(...vals)), max: at(Math.max(...vals)) };
}

// The low and high on a tile's curve: a dot and a value each; a flat day shows the high only.
function drawMarks(tile, ext) {
  const mm = tile.querySelector(".mm");
  for (const k of ["mx", "mn"]) {
    const m = k === "mx" ? ext?.max : ext?.min;
    const show = !!m && (k === "mx" || ext.max.v > ext.min.v);
    for (const e of mm.querySelectorAll(`.${k}`)) e.hidden = !show;
    if (!show) continue;
    const lb = mm.querySelector(`.lb.${k}`);
    lb.textContent = `${value(m.v, 1)}°`;
    for (const e of mm.querySelectorAll(`.${k}`)) { e.style.setProperty("--x", `${m.x.toFixed(1)}%`); e.style.setProperty("--y", `${m.y.toFixed(1)}%`); }
    lb.classList.toggle("l", m.x < 14);
    lb.classList.toggle("r", m.x > 86);
  }
}

let gradients = 0;

// The mounted screen, for the page-level `views` and `step`.
let LIVE = null;

export const AMBIENT_CLIMATE = {
  available: (ctx) => screenRooms(ctx).length > 0,
  title: (ctx) => ctx.t("ng.rail.climate"),
  // The overview, then each room.
  views: (ctx) => screenRooms(ctx).length + 1,
  step(dir) { LIVE?.step(dir); },

  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "asc";
    root.dataset.go = "climate";
    root.dataset.view = "overview";
    host.append(style, root);
    const now = () => ctx.now?.() ?? new Date();
    const rooms = screenRooms(ctx);
    const outside = climateOf(ctx).outside?.temperature ?? null;
    const weather = ctx.config?.weather ?? null;
    let shape = null, rows = {}, asked = null, daily = null, view = 0;

    // ---- the overview ----
    const grid = document.createElement("div");
    grid.className = "asc-grid";
    const one = document.createElement("div");
    one.className = "asc-one";
    root.append(grid, one);

    function build() {
      shape = gridOf(rooms.length, ctx.size?.orientation);
      root.dataset.level = shape.level;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      grid.style.setProperty("--cols", String(shape.cols));
      grid.style.setProperty("--rows", String(shape.rows));
      grid.style.setProperty("--outw", shape.outw);
      grid.style.setProperty("--outh", "180px");
      const tiles = rooms.slice(0, shape.shown).map(tileHtml);
      if (shape.more) tiles.push(`<div class="asc-tile asc-more" data-more><div class="asc-in"><span class="mv">${esc(ctx.t("ng.ambient.more_rooms", { count: shape.more }))}</span><span class="ml">${esc(ctx.t("ng.ambient.more_rooms_note"))}</span></div></div>`);
      const out = outsideNow(ctx).has
        ? `<div class="asc-tile asc-out">${CURVE}${MARKS}<div class="asc-in"><div class="o-a"><div class="o-hd"><span class="o-n">${esc(ctx.t("ng.ambient.outside"))}</span><span data-icon></span></div><div class="o-v"></div></div>`
          + `<div class="o-b"><div class="o-c"></div><div class="o-l" data-tomorrow></div></div></div></div>`
        : "";
      grid.innerHTML = tiles.join("") + out;
      // The last tile takes the empty cells of its row, so no hole is left.
      const cells = [...grid.querySelectorAll(".asc-room, .asc-more")];
      const empty = shape.cols * shape.rows - cells.length;
      if (empty > 0 && cells.length) cells.at(-1).style.gridColumn = `span ${Math.min(shape.cols, empty + 1)}`;
      grid.querySelectorAll(".crv linearGradient").forEach((g) => { g.id = `asc-crv-${++gradients}`; g.closest("svg").querySelector("path.ar").setAttribute("fill", `url(#${g.id})`); });
      grid.querySelector("[data-more]")?.addEventListener("click", (e) => {
        e.stopPropagation();
        show(MAX_TILES);
        root.dispatchEvent(new Event("ramka-view", { bubbles: true, composed: true }));
      });
    }

    function drawTile(tileEl, r) {
      const t = numberOf(ctx.state(r.temperature));
      const h = r.humidity ? numberOf(ctx.state(r.humidity)) : null;
      tileEl.querySelector(".v").textContent = value(t, 1);
      tileEl.querySelector(".h").textContent = h == null ? "" : `${value(h, 0)} %`;
      tileEl.style.setProperty("--glow", tint(t, 0.16));
      const day = todayOf(rows[r.temperature], t, now());
      // The curve of the day: a soft area in the room's tint, its line a little stronger.
      const svg = tileEl.querySelector("svg.crv");
      const ext = drawCurve(svg, day?.points ?? []);
      drawMarks(tileEl, ext);
      if (!ext) return;
      const ln = svg.querySelector("path.ln");
      const stops = svg.querySelectorAll("stop");
      ln.style.stroke = tint(t, 0.7);
      stops[0].style.stopColor = tint(t);
      stops[0].style.stopOpacity = "0.22";
      stops[1].style.stopColor = tint(t);
    }

    function drawOutside() {
      const tile = grid.querySelector(".asc-out");
      if (!tile) return;
      const o = outsideNow(ctx);
      tile.dataset.sky = skyOf({ ...ctx, now }, o.state);
      tile.querySelector("[data-icon]").innerHTML = weatherIcon(o.state);
      tile.querySelector(".o-v").innerHTML = o.t == null ? "—" : deg(o.t);
      tile.querySelector(".o-c").textContent = o.condition;
      // Today: the outside sensor's statistics (the curve and its low and high).
      const day = outside && rows[outside]?.length ? todayOf(rows[outside], o.t, now()) : null;
      drawMarks(tile, drawCurve(tile.querySelector("svg.crv"), day?.points ?? []));
      const high = tomorrowHigh(daily, now());
      tile.querySelector("[data-tomorrow]").textContent = high == null ? "" : ctx.t("ng.ambient.tomorrow_line", { temp: `${value(high, 0)}°` });
    }

    function drawOverview() {
      const tiles = grid.querySelectorAll(".asc-room");
      rooms.slice(0, shape.shown).forEach((r, i) => drawTile(tiles[i], r));
      drawOutside();
    }

    // ---- one room ----
    one.innerHTML = `<div class="one-l"><div class="n"></div><div class="t"></div><div class="m hum"></div><div class="m today"></div></div>
      <svg class="one-c" role="img"></svg><div class="one-dots">${rooms.map(() => "<i></i>").join("")}</div>`;
    const chart = one.querySelector("svg.one-c");
    const stopResize = onResize(chart, () => { if (view) drawChart(); });

    function drawOne() {
      const r = rooms[view - 1];
      if (!r) return;
      const t = numberOf(ctx.state(r.temperature));
      const h = r.humidity ? numberOf(ctx.state(r.humidity)) : null;
      one.querySelector(".n").textContent = roomName(r);
      one.querySelector(".t").innerHTML = t == null ? "—" : deg(t);
      const hum = one.querySelector(".hum");
      hum.hidden = h == null;
      if (h != null) hum.innerHTML = bold(ctx.t("ng.ambient.humidity_line", { value: `${value(h, 0)} %` }), `${value(h, 0)} %`);
      const day = todayOf(rows[r.temperature], t, now());
      const today = one.querySelector(".today");
      today.hidden = !day;
      if (day) {
        const range = rangeText(ctx, day.lo, day.hi);
        today.innerHTML = bold(ctx.t("ng.ambient.today_range", { range }), range);
      }
      one.querySelectorAll(".one-dots i").forEach((d, i) => { d.className = i === view - 1 ? "cur" : ""; });
      drawChart();
    }

    // Today's curve: one thick line tinted along the scale (its low's tint to its high's), a soft
    // area under it, the low and the high marked with their values and times, a dot at now and a
    // dashed line on to the end of the day; the hours under it.
    function drawChart() {
      const r = rooms[view - 1];
      chart.replaceChildren();
      const [W, H] = size(chart);
      if (!r || !W) return;
      const t = numberOf(ctx.state(r.temperature));
      const day = todayOf(rows[r.temperature], t, now());
      chart.setAttribute("aria-label", ctx.t("ng.ambient.chart_today", { room: roomName(r) }));
      const X1 = W - 8, top = 76, bottom = Math.max(top + 40, H - 120), axis = H - 34;
      const x = (hh) => (hh / 24) * X1;
      for (const hh of [0, 6, 12, 18]) {
        chart.append(el("line", { x1: x(hh), x2: x(hh), y1: 24, y2: axis, class: "gl" }),
          el("text", { x: x(hh) + 4, y: H - 6, class: "hx" }, String(hh).padStart(2, "0")));
      }
      chart.append(el("text", { x: W, y: H - 6, "text-anchor": "end", class: "hx now" }, ctx.t("ng.ambient.now")));
      if (!day) return;
      const vals = day.points.map((p) => p[1]);
      let lo = Math.min(...vals), hi = Math.max(...vals);
      if (hi - lo < 0.5) { const mid = (hi + lo) / 2; lo = mid - 0.25; hi = mid + 0.25; }
      const pts = curvePoints(day.points, { x0: 0, x1: X1, y0: top, y1: bottom, lo, hi });
      const Y = (v) => bottom - ((bottom - top) * (v - lo)) / (hi - lo);
      const [nx, ny] = pts.at(-1);
      const gid = `asc-one-${++gradients}`;
      const defs = el("defs");
      const line = el("linearGradient", { id: `${gid}-l`, gradientUnits: "userSpaceOnUse", x1: 0, y1: Y(lo), x2: 0, y2: Y(hi) });
      line.append(el("stop", { offset: 0, style: `stop-color: ${tint(lo)}` }), el("stop", { offset: 1, style: `stop-color: ${tint(hi)}` }));
      const area = el("linearGradient", { id: `${gid}-a`, x1: 0, y1: 0, x2: 0, y2: 1 });
      area.append(el("stop", { offset: 0, style: `stop-color: ${tint(t)}; stop-opacity: .14` }), el("stop", { offset: 1, style: `stop-color: ${tint(t)}; stop-opacity: 0` }));
      defs.append(line, area);
      chart.append(defs, el("line", { x1: nx, x2: X1, y1: ny, y2: ny, class: "dash" }));
      if (pts.length > 1) {
        const d = pathOf(pts);
        chart.append(el("path", { d: `${d} L${nx.toFixed(1)} ${axis} L${pts[0][0].toFixed(1)} ${axis}Z`, fill: `url(#${gid}-a)` }),
          el("path", { d, class: "one-line", stroke: `url(#${gid}-l)` }));
      }
      // The marks: the low under its point, the high over it, each held inside the chart.
      const mark = (pt, v, at, below) => {
        const [mx, my] = curvePoints([pt], { x0: 0, x1: X1, y0: top, y1: bottom, lo, hi })[0];
        const lx = Math.max(48, Math.min(W - 48, mx));
        const label = ctx.t(below ? "ng.ambient.low_at" : "ng.ambient.high_at", { time: time(ctx, at) });
        chart.append(el("circle", { cx: mx, cy: my, r: 7, class: "mk", style: `stroke: ${tint(v)}` }));
        if (below) chart.append(el("text", { x: lx, y: my + 46, "text-anchor": "middle", class: "mv" }, `${value(v, 1)}°`), el("text", { x: lx, y: my + 74, "text-anchor": "middle", class: "ml" }, label));
        else chart.append(el("text", { x: lx, y: my - 52, "text-anchor": "middle", class: "ml" }, label), el("text", { x: lx, y: my - 24, "text-anchor": "middle", class: "mv" }, `${value(v, 1)}°`));
      };
      if (day.hi > day.lo) {
        mark(day.loPoint, day.lo, day.loAt, true);
        mark(day.hiPoint, day.hi, day.hiAt, false);
      }
      chart.append(el("circle", { cx: nx, cy: ny, r: 11, class: "nowdot" }));
    }

    // ---- views ----
    function show(v) {
      const n = rooms.length + 1;
      view = ((v % n) + n) % n;
      root.dataset.view = view ? "room" : "overview";
      if (view) drawOne();
    }
    const live = { step(dir) { show(view + dir); root.dispatchEvent(new Event("ramka-view", { bubbles: true, composed: true })); } };
    LIVE = live;

    const stopForecast = watchForecast(ctx.hass, weather, "daily", (f) => { daily = f; if (shape) drawOutside(); });

    function update(c) {
      ctx = c;
      if (!shape || (ctx.size?.orientation ?? "landscape") !== root.dataset.orient) build();
      drawOverview();
      if (view) drawOne();
      // The statistics, at most every 5 minutes (history.js keeps the answer); drawn when they arrive.
      const ask = hourly(ctx.hass, [...rooms.map((r) => r.temperature), outside], now().getTime());
      if (ask !== asked) {
        asked = ask;
        ask.then((res) => {
          if (asked !== ask) return;
          rows = res ?? {};
          drawOverview();
          if (view) drawOne();
        });
      }
    }

    update(ctx);
    return {
      update,
      destroy() { if (LIVE === live) LIVE = null; stopForecast(); stopResize(); host.replaceChildren(); },
      entities: [...rooms.flatMap((r) => [r.temperature, r.humidity]), outside, weather, "sun.sun"].filter(Boolean),
    };
  },
};

registerPage("ambient-climate", AMBIENT_CLIMATE);
