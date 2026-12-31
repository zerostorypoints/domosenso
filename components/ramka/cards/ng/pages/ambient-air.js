// Ambient's Air screen (`ambient-air`, the rotation's `air`): built to be read from across the room,
// in the Climate screen's tile language (v14 D, widgets/tile-curve.js), so both read as one product.
//
// Every reading is a soft tile: its name and its status word at the top, the value large with its
// unit, and the curve of the day along the foot (the hourly statistics since midnight, as Climate's)
// with the day's low and high marked; the raised and high limits are thin lines across the curve
// where the day reaches them, and the curve turns amber above the raised limit and coral above the
// high one (chart.js levelPaint; the air-quality score the other way up). The hours where the curve
// itself is past a limit colour the whole area under it, coral past high, amber past raised (chart.js
// exceedFill), to be seen from across the room; the fill never disagrees with the line. The tile's
// corner glow is its status: the shared neutral when good, a faint amber when raised, a faint coral
// when high (climate-tint.js levelTint, the strength of Climate's temperature tint). Colour is
// state: only the value, the curve and its fill carry strong colour.
//
// One room with CO₂: CO₂ as a wide tile over the full width, the other readings (PM2.5, VOC, NOx,
// the air-quality score: whichever the config gives and shows) in a row of tiles under it (two by
// two in portrait). Several rooms: a tile per room for its CO₂, in Home's order, in Climate's grid
// (ambient-climate.js gridOf), then the other readings' row; more rooms than the grid holds: a last
// tile "+N". No CO₂ at all: the readings' tiles alone. A missing reading has no tile, and the last
// tile of a row takes the row's empty cells, so the grid has no holes. Each tile is a size container,
// so a short WebView or a dense grid shrinks the values instead of cutting them off; the curve keeps
// to the space under the value (its labels go first, then the curve: widgets/tile-curve.js). The
// history is asked through history.js: once per 5 minutes at most.
// A tap opens the Dashboard's Air page.
import { registerPage } from "../shell/pages.js";
import { esc, value, numberOf, roomName, onResize } from "../widgets/base.js";
import { el, levelPaint, fadedFill, exceedFill } from "../widgets/chart.js";
import { drawBands } from "../widgets/contact-bands.js";
import { HOUR, hourly } from "../widgets/history.js";
import { airSources, airMetadata, airScope, shown as isShown, hasReadings, entitiesOf, limitsFor, levelOf, roomTiles, worstOf } from "../widgets/air-data.js";
import { todayOf, tint, levelTint } from "../widgets/climate-tint.js";
import { tileCss, bandHtml, placeBand } from "../widgets/tile-curve.js";
import { gridOf as climateGrid, MAX_TILES } from "./ambient-climate.js";
import { sensorRooms } from "./ambient-cards.js";
import { sourcesOf } from "./air.js";

// The other readings' tiles: at most one row of them (landscape) beside the rooms.
export const MAX_READINGS = 4;
// With readings under them, the rooms keep two rows (4 × 2); more: 7 rooms and "+N".
export const MAX_ROOMS_WITH_READINGS = 8;

const CSS = `
.asa { position: relative; height: 100%; min-height: 0; cursor: pointer; color: var(--text); font-family: var(--font); font-variant-numeric: tabular-nums; }
.asa-grid { height: 100%; display: grid; gap: var(--gap); grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); grid-template-rows: var(--rows); }
${tileCss("asa")}
/* The value with its unit small on its baseline (ppm, µg/m³, /100); --fit is how many em the two take,
   so a long value shrinks to the tile's width. The main CO₂ (one room) is larger and ends where its
   curve begins (the tile's foot needs no padding), so the high's label stays clear of it. */
.asa-tile .t { font-size: max(var(--v-scr-min), min(var(--v-scr-temp), calc((100cqw - 2 * var(--pad) - 8px) / var(--fit, 2.5)), calc(100cqh - var(--rsv)))); }
.asa-main .t { font-size: max(var(--v-scr-min), min(var(--v-scr-hero), calc((100cqw - 2 * var(--pad) - 8px) / var(--fit, 2.5)),
  calc(100cqh - var(--rsv) + var(--pad) - min(calc(var(--h-scr-curve) + 2.4 * var(--t-scr-mm)), 44cqh)))); }
.asa-tile .t .u { top: 0; font-size: .3em; margin-left: .3em; }
.asa-tile .t .u:empty { display: none; }
/* Colour is state: the value amber when raised, coral when high; the small key names a band on the curve. */
.asa-tile[data-level="raised"] .t .v { color: var(--raised); }
.asa-tile[data-level="high"] .t .v { color: var(--alert); }
.asa-tile .h:empty { display: none; }
.asa-tile .h:not(:empty)::before { content:""; display:inline-block; width:.7em; height:.7em; background:var(--s1); opacity:.65; border-radius:2px; margin-right:.4em; }
@container tile (max-width: 610px) {
  .asa-tile .hd .h:not(:empty) { font-size:var(--t-cap); width:.7em; text-overflow:clip; }
}
@container tile (min-width: 320px) and (max-width: 610px) {
  .asa-main .hd .h:not(:empty) { width:auto; font-size:var(--t-cap); white-space:normal; overflow-wrap:anywhere; text-align:right; }
}
.asa-tile .h:not(:empty) { min-width: 0; max-width: 52%; color: var(--s1); overflow: hidden; text-overflow: ellipsis; }
/* A station without a friendly name can fall back to a long entity ID.
   Fit the label to its tile before wrapping, preserving the normal size for short names. */
.asa-room .n {
  font-size: clamp(var(--t-scr-min), calc((100cqw - 2 * var(--pad) - 8px) / var(--name-fit)), var(--t-scr-name));
  white-space: normal; overflow-wrap: anywhere;
}
@container tile (max-width: 290px) {
  .asa-tile .hd { flex: none; }
  .asa-tile .n { white-space: normal; overflow-wrap: anywhere; font-size: clamp(16px, 8cqw, var(--t-scr-name)); }
  .asa-tile .asa-in { --pad: 12px; }
}
/* Keep the producer legible with a longer localized score name. */
.asa-read[data-kind="score"] .n { font-size: clamp(14px, 6.4cqw, var(--t-scr-name)); }

.asa-tile svg.crv .lim { stroke: var(--faint); stroke-opacity: .7; stroke-width: 1px; vector-effect: non-scaling-stroke; }
/* A narrow, short tile: the value alone, no curve. */
@container tile (max-width: 290px) and (max-height: 160px) {
  .asa-tile .band { display: none; }
}
`;

const nameOf = (ctx, kind) => ctx.t(kind === "co2" ? "ng.air.co2" : `ng.ambient.reading_short.${kind}`);
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// The grid for n rooms with CO₂ and k other readings: one track of `cols` columns (the rooms' and
// the readings' column counts' least common multiple) and its rows; the rooms' columns and rows,
// the rooms shown and those behind "+N" (`more`); the readings' columns and rows; each tile's span;
// `level` dense from three rows of tiles across (five in portrait).
export function airGrid(n, k, orientation = "landscape") {
  const portrait = orientation === "portrait";
  let rooms = { cols: 0, rows: 0, shown: 0, more: 0 };
  if (n === 1) rooms = { cols: 1, rows: 1, shown: 1, more: 0 };
  else if (n > 1) {
    const cap = k ? MAX_ROOMS_WITH_READINGS : MAX_TILES;
    const g = climateGrid(Math.min(n, cap), orientation);
    const shown = n > cap ? cap - 1 : g.shown;
    rooms = { cols: g.cols, rows: g.rows, shown, more: n - shown };
  }
  const rcols = !k ? 0 : n ? (portrait ? Math.min(k, 2) : k) : portrait ? (k <= 2 ? 1 : 2) : k <= 3 ? k : 2;
  const reads = { cols: rcols, rows: rcols ? Math.ceil(k / rcols) : 0 };
  const cols = [rooms.cols, reads.cols].filter(Boolean).reduce((a, b) => (a * b) / gcd(a, b), 1);
  // The one room's CO₂ is the screen's main reading: its row a little taller than the readings'.
  const rows = [...Array(rooms.rows).fill(n === 1 && k ? "minmax(0, 1.4fr)" : "minmax(0, 1fr)"), ...Array(reads.rows).fill("minmax(0, 1fr)")];
  const level = rows.length >= (portrait ? 5 : 3) ? "dense" : "full";
  return { cols, rows, rooms, reads, level, roomSpan: rooms.cols ? cols / rooms.cols : 0, readSpan: reads.cols ? cols / reads.cols : 0 };
}

// The curve's value range: the day's own, at least a tenth of the raised limit wide, so a calm day
// draws a calm line; a limit inside it is drawn across the curve.
export function curveRange(min, max, { raised }) {
  const span = Math.abs(raised) * 0.1 || 1;
  if (max - min >= span) return [min, max];
  const mid = (min + max) / 2;
  return [mid - span / 2, mid + span / 2];
}

// How many em a value and its unit take at the value's size (the unit at .3 em), for --fit.
export function fitOf(text, unit) {
  const narrow = (text.match(/[.,:]/g) ?? []).length;
  const em = 0.56 * (text.length - narrow) + 0.3 * narrow + (unit ? 0.3 + 0.18 * unit.length : 0);
  return Math.max(2.5, Math.round(em * 100) / 100);
}

const tileHtml = (cls, kind, name, unit, span) => `<div class="asa-tile ${cls}" data-kind="${esc(kind)}"${span > 1 ? ` style="grid-column: span ${span}"` : ""}><i class="glow"></i>
  <div class="asa-in"><div class="hd"><span class="n" style="--name-fit:${fitOf(name)}">${esc(name)}</span><span class="h"></span></div>
  <div class="t"><span class="v"></span><span class="u">${esc(unit ?? "")}</span></div>${bandHtml()}</div></div>`;

// The readings under the rooms: one room (or none): its own; several: each room's, the worst kept
// when there are more than a row holds, in the rooms' order.
function readingsOf(ctx, src) {
  const rooms = src.rooms;
  const ids = new Set([...rooms.map(r => r.id), ...src.stations.map(s => s.room)]);
  const all = [...ids].flatMap(id => roomTiles(ctx, src, id));
  if (all.length <= MAX_READINGS) return all;
  const keep = new Set();
  const left = [...all];
  while (keep.size < MAX_READINGS) { const w = worstOf(left) ?? left[0]; keep.add(w); left.splice(left.indexOf(w), 1); }
  return all.filter((t) => keep.has(t));
}

export const AMBIENT_AIR = {
  available: (ctx) => sensorRooms(ctx?.config).some((r) => r.co2) || hasReadings(sourcesOf(ctx?.config)),
  title: (ctx) => ctx.t("ng.rail.air"),
  mount(host, ctx) {
    const config = ctx.config ?? {};
    const src = airSources(config, airMetadata(config, ctx.hass, ctx.airSelection));
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "asa";
    root.dataset.go = "air";
    const grid = document.createElement("div");
    grid.className = "asa-grid";
    root.append(grid);
    host.append(style, root);
    let rooms = src.rooms;
    const now = () => ctx.now?.() ?? new Date();
    let lastScope = null, sig = null, shape = null, reads = [], rows = {}, asked = null, dead = false;

    // The tiles, built again only when the readings shown or the orientation change.
    function build() {
      const orient = ctx.size?.orientation ?? "landscape";
      shape = airGrid(rooms.length, reads.length, orient);
      root.dataset.orient = orient;
      root.dataset.level = shape.level;
      root.dataset.mode = rooms.length > 1 ? "rooms" : rooms.length ? "main" : "readings";
      grid.style.setProperty("--cols", String(shape.cols));
      grid.style.setProperty("--rows", shape.rows.join(" "));
      const { rooms: g, reads: rg, roomSpan, readSpan } = shape;
      const roomCells = g.shown + (g.more ? 1 : 0);
      const roomFill = (i) => (i === roomCells - 1 ? roomSpan * (g.cols * g.rows - roomCells + 1) : roomSpan);
      const html = rooms.slice(0, g.shown).map((r, i) => tileHtml(rooms.length === 1 ? "asa-room asa-main" : "asa-room", "co2",
        src.readings.co2.find(c => c.entity === r.co2)?.named ? nameOf(ctx, "co2") + " · " + src.readings.co2.find(c => c.entity === r.co2).label : rooms.length === 1 ? nameOf(ctx, "co2") : roomName(r), "ppm", roomFill(i)));
      if (g.more) html.push(`<div class="asa-tile asa-more" style="grid-column: span ${roomFill(roomCells - 1)}"><div class="asa-in"><span class="mv">${esc(ctx.t("ng.ambient.more_rooms", { count: g.more }))}</span><span class="ml">${esc(ctx.t("ng.ambient.more_rooms_note"))}</span></div></div>`);
      // A reading's room is named when the readings come from more than one room.
      const named = new Set(reads.map((t) => t.room)).size > 1;
      reads.forEach((t, i) => {
        const span = i === reads.length - 1 ? readSpan * (rg.cols * rg.rows - reads.length + 1) : readSpan;
        html.push(tileHtml("asa-read", t.kind, t.caption ? nameOf(ctx, t.kind) + " · " + t.label : named && t.roomName ? `${nameOf(ctx, t.kind)} · ${t.roomName}` : nameOf(ctx, t.kind), t.unit, span));
      });
      grid.innerHTML = html.join("");
    }

    // One tile: its value, word, glow, the curve of the day with its limits, and its low and high.
    function drawTile(tile, t) {
      const text = value(t.value, t.digits);
      tile.dataset.level = t.level ?? "";
      tile.querySelector(".v").textContent = text;
      tile.style.setProperty("--glow", levelTint(t.level, 0.16));
      tile.style.setProperty("--fit", String(fitOf(text, t.unit)));
      const low = t.kind === "score";
      const time = now();
      const day = todayOf(rows[t.entity], t.value, time);
      // The fill follows the line (the hourly mean): an hour's brief spike that the line does not show
      // colours nothing, so no colour stands where the curve is under the limit.
      const ext = (day?.points ?? []).map((p) => p[1]);
      const svg = tile.querySelector("svg.crv");
      svg.replaceChildren();
      const c = placeBand(tile.querySelector(".band"), day?.points ?? [], (a, b) => curveRange(a, b, t.limits), (v) => value(v, t.digits));
      const first = day?.points[0]?.[0], last = day?.points.at(-1)?.[0];
      const midnight = time.getTime() - (day?.now ?? 0) * HOUR;
      drawBands(c && svg, tile.querySelector(".h"), ctx, src.events, t.entity,
        midnight + first * HOUR, midnight + last * HOUR, 1);
      if (!c) return;
      const paint = levelPaint(svg, c.Y, { lo: c.lo, hi: c.hi, raised: t.limits.raised, high: t.limits.high, base: tint(null), low });
      // The soft area under the line in the neutral; the hours past a limit as patches over it.
      svg.append(el("path", { class: "ar", d: c.area, ...fadedFill(svg, tint(null), [c.W, c.H], ".22") }),
        ...c.runs.flatMap(r => exceedFill(svg, r.xs, ext.slice(r.start, r.start + r.xs.length), r.d,
          { raised: t.limits.raised, high: t.limits.high, low }, [c.W, c.H])));
      for (const lim of [t.limits.raised, t.limits.high]) {
        if (lim > c.lo && lim < c.hi) svg.append(el("line", { class: "lim", x1: 0, x2: c.W, y1: c.Y(lim).toFixed(1), y2: c.Y(lim).toFixed(1) }));
      }
      svg.append(el("path", { class: "ln", d: c.d, stroke: paint }));
    }

    function update(c) {
      ctx = c;
      rooms = src.rooms.filter(r => isShown(ctx, src.readings.co2.find(c => c.entity === r.co2)));
      const scope = airScope(ctx, src);
      if (scope !== lastScope) { lastScope = scope; rows = {}; }
      reads = readingsOf(ctx, src);
      const next = [ctx.size?.orientation ?? "landscape", ...rooms.map(r => r.co2), ...reads.map((t) => t.entity)].join(",");
      if (next !== sig) { sig = next; build(); }
      const limits = limitsFor(ctx, src, "co2");
      const tiles = [...grid.querySelectorAll(".asa-room, .asa-read")];
      const shown = rooms.slice(0, shape.rooms.shown).map((r) => {
        const v = numberOf(ctx.state(r.co2));
        return { kind: "co2", entity: r.co2, value: v, digits: 0, unit: "ppm", limits, level: levelOf(v, limits) };
      });
      [...shown, ...reads].forEach((t, i) => drawTile(tiles[i], t));
      // The statistics, at most every 5 minutes (history.js keeps the answer); drawn when they arrive.
      const ask = hourly(ctx.hass, [...shown, ...reads].map((t) => t.entity), now().getTime(), scope);
      if (ask !== asked) {
        asked = ask;
        ask.then((res) => { if (!dead && asked === ask && scope === airScope(ctx, src)) { rows = res ?? {}; update(ctx); } });
      }
    }

    // The bands follow their tiles' sizes: the tiles are drawn again when the grid changes size.
    const stopResize = onResize(grid, () => { if (shape) update(ctx); });
    update(ctx);
    return {
      update,
      destroy() { dead = true; stopResize(); host.replaceChildren(); },
      entities: entitiesOf(src),
    };
  },
};

registerPage("ambient-air", AMBIENT_AIR);
