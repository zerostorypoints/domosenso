// Ambient's Air screen as it was before the tiles (06c1cd3e), kept whole as the screen's second view
// (pages/ambient-air.js steps to it with a sideways swipe) so the two designs can be compared on the
// wall: built to be read from across the room, and as full as the home's sensors make it.
//
// One or two rooms with CO₂ (a room per column): the CO₂ at hero size with its rising or falling
// arrow, its word, and its limit as text ("limit 800"; above it, "above 1200 for 45 min" from the
// history); its last 12 hours as a thick line with the raised and high limits dashed and the last
// value a dot; then a large tile for each other reading of the room (PM2.5, VOC, NOx, the air-quality
// score): its value, its unit small, its word and its 1 h arrow. No CO₂ at all: the tiles alone.
// Three rooms or more: the far overview's CO₂ block full screen (widgets/co2-bars.js, up to four
// rooms in the config's order), each room with its worst other reading as one line under it.
// The history is asked through history.js and air-data.js's airSeries: once per 5 minutes at most.
// A tap opens the Dashboard's Air page.
import { esc, value, numberOf, onResize, roomName } from "../widgets/base.js";
import { el, size, levelPaint, fadedFill } from "../widgets/chart.js";
import { stretches } from "../widgets/air-chart.js";
import { hourly, HOUR } from "../widgets/history.js";
import {
  airSources, hasReadings, entitiesOf, limitsFor, levelOf, scaleOf, airSeries,
  roomTiles, worstOf, trendOf, hourAgo, aboveSince, valueAt,
} from "../widgets/air-data.js";
import { sensorRooms } from "./ambient-cards.js";
import { sourcesOf } from "./air.js";

export const MAX_ROOMS = 4;
// Up to this many rooms with CO₂, each its own column with the hero, the trend and the tiles.
export const DETAIL_ROOMS = 2;
export const TREND_HOURS = 12;

const CSS = `
.asa { height: 100%; min-height: 0; cursor: pointer; container-type: size; }
.asa[data-mode="rooms"] { display: grid; grid-template-rows: minmax(0, 1fr); }
.asa[data-mode="detail"] { display: grid; gap: var(--gap); grid-template-columns: repeat(var(--n, 1), minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); }
.asa > * { min-width: 0; min-height: 0; }
/* A room's column is the size container: the hero value and the tiles' values follow its height and
   width, so a short WebView shrinks them instead of cutting them off. */
.asa-room { display: grid; gap: var(--gap); min-width: 0; min-height: 0; container-type: size; grid-template-rows: minmax(0, 1fr) auto;
  --hero: min(var(--v-scr-hero), 30cqh, 26cqw); --tile: min(var(--v-scr-tile), 11cqh); }
.asa[data-n="2"] .asa-room { --hero: min(var(--v-scr-hero), 19cqh, 21cqw); --tile: min(var(--v-scr-tile), 9cqh); }
.asa[data-layout="stack"] .asa-room { --hero: min(var(--v-scr-hero), 16cqh, 30cqw); }
.asa-room[data-tiles="0"] { grid-template-rows: minmax(0, 1fr); }
.asa-room[data-tiles="0"] .asa-tiles { display: none; }
.asa-hero { display: grid; gap: 10px 28px; min-width: 0; min-height: 0; overflow: hidden;
  padding: 18px 28px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card);
  grid-template-columns: auto minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); align-items: center; }
.asa-now { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.asa-now .n { font-size: var(--t-scr-name); line-height: 1.2; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.asa-now .vrow { display: flex; align-items: center; gap: 10px; font-size: var(--hero); }
.asa-now .v { font-size: var(--hero); font-weight: 250; letter-spacing: -0.045em; line-height: .95;
  font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--text); }
.asa-now .u { font-size: var(--t-scr-line); color: var(--muted); align-self: flex-end; margin-bottom: .4em; white-space: nowrap; }
/* The word and the limit on one line: "high  above 1200 for 25 min". */
.asa-now .asa-wl { display: flex; align-items: baseline; gap: 14px; min-width: 0; white-space: nowrap; }
.asa-now .w { flex: none; font-size: var(--t-scr-name); line-height: 1.2; color: var(--text); }
.asa-now .l { min-width: 0; font-size: var(--t-scr-line); line-height: 1.25; color: var(--muted); overflow: hidden; text-overflow: ellipsis; }
.asa-hero.high .v, .asa-hero.high .w, .asa-hero.high .l { color: var(--alert); }
svg.arr { flex: none; width: .42em; height: .42em; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; color: var(--muted); }
svg.arr[data-dir="down"] { transform: rotate(180deg); }
svg.arr:not([data-dir]) { visibility: hidden; }
svg.asa-trend { display: block; width: 100%; height: 100%; min-height: 0; overflow: visible; }
svg.asa-trend .ln { fill: none; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; }
svg.asa-trend .lim { stroke: var(--faint); stroke-width: 2.5; stroke-dasharray: 10 9; }
svg.asa-trend .lim.high { stroke: var(--alert); opacity: .75; }
svg.asa-trend text { font-family: var(--font); font-size: var(--t-scr-line); fill: var(--muted); }
svg.asa-trend text.high { fill: var(--alert); }
.asa-tiles { display: grid; gap: var(--gap); grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr)); min-width: 0; }
.asa-tile { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow: hidden; container-type: inline-size;
  padding: 12px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
.asa-tile .n, .asa-tile .w { font-size: var(--t-scr-line); line-height: 1.25; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.asa-tile .w { display: flex; align-items: center; gap: 8px; color: var(--text); }
.asa-tile .w svg.arr { width: .9em; height: .9em; }
.asa-tile b { display: flex; align-items: baseline; gap: 8px; min-width: 0; white-space: nowrap; }
.asa-tile .v { font-size: min(var(--tile), 36cqw); font-weight: 300; letter-spacing: -0.035em; line-height: 1.05; font-variant-numeric: tabular-nums; }
.asa-tile small { font-size: var(--t-scr-line); font-weight: 400; color: var(--muted); overflow: hidden; text-overflow: ellipsis; }
.asa-tile.high .v, .asa-tile.high .w { color: var(--alert); }
/* Portrait: the value above its trend. */
.asa[data-layout="stack"] .asa-hero { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); align-items: stretch; }
`;

const LEVEL_WORDS = { good: "ng.ambient.air_good", raised: "ng.ambient.air_raised", high: "ng.ambient.air_high_short" };
const SCORE_WORDS = { good: "ng.ambient.air_good", raised: "ng.ambient.air_screen.score_fair", high: "ng.ambient.air_screen.score_poor" };
const ARROW = '<svg class="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V4M5 11l7-7 7 7"/></svg>';

const wordOf = (ctx, t) => (t?.level ? ctx.t((t.kind === "score" ? SCORE_WORDS : LEVEL_WORDS)[t.level]) : "");
const nameOf = (ctx, kind) => ctx.t(`ng.ambient.reading_short.${kind}`);

// "45 min", "2 h", "2 h 10 min".
export function duration(ctx, minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h) return ctx.t("ng.ambient.air_screen.dur_min", { m });
  return m ? ctx.t("ng.ambient.air_screen.dur_h_min", { h, m }) : ctx.t("ng.ambient.air_screen.dur_h", { h });
}

// The hero's limit line: "limit 800" while under it; above it the limit passed (high or raised),
// with how long from the history when it has one.
export function limitLine(ctx, v, limits, points, end) {
  const lim = v != null && v > limits.high ? limits.high : v != null && v > limits.raised ? limits.raised : null;
  if (lim == null) return ctx.t("ng.ambient.limit", { value: value(limits.raised, 0) });
  const mins = aboveSince(points, lim, end);
  return mins == null ? ctx.t("ng.ambient.air_screen.above", { limit: value(lim, 0) })
    : ctx.t("ng.ambient.air_screen.above_for", { limit: value(lim, 0), duration: duration(ctx, mins) });
}

// A room's worst other reading as one line, "PM2.5 12 · raised"; "" without one.
export function worstLine(ctx, src, room, rooms) {
  const w = worstOf(roomTiles(ctx, src, room, rooms));
  if (!w) return { text: "", high: false };
  return { text: ctx.t("ng.ambient.air_screen.reading_line", { reading: nameOf(ctx, w.kind), value: value(w.value, w.digits), level: wordOf(ctx, w) }), high: w.level === "high" };
}

const setDir = (svg, dir) => { if (dir) svg.dataset.dir = dir; else delete svg.dataset.dir; };

// The trend: the points over the range as one thick line (unbroken stretches), the raised and the high
// limit dashed (the high one where it fits the scale), the latest value a dot.
function drawTrend(svg, ctx, points, v, limits, start, end) {
  svg.replaceChildren();
  const [W, H] = size(svg);
  if (!W || !H) return;
  const pts = [...(points ?? []).filter((p) => p.t >= start), ...(v == null ? [] : [{ t: end, v }])];
  const vals = pts.map((p) => p.v).filter((x) => x != null);
  if (!vals.length) return;
  const { lo, hi, showHigh } = scaleOf("co2", vals, limits);
  const R = 9, top = R + 2, bottom = H - R - 2, right = W - R - 2;
  const X = (t) => ((t - start) / (end - start)) * right;
  const Y = (x) => bottom - ((bottom - top) * (x - lo)) / (hi - lo || 1);
  const high = v != null && v > limits.high;
  const color = high ? "var(--alert)" : "var(--s3)";
  const label = H > 90;
  for (const [lim, cls] of [[limits.raised, "lim"], ...(showHigh ? [[limits.high, "lim high"]] : [])]) {
    if (lim <= lo || lim >= hi) continue;
    svg.append(el("line", { class: cls, x1: 0, x2: right, y1: Y(lim), y2: Y(lim) }));
    if (label) svg.append(el("text", { class: cls.includes("high") ? "high" : "", x: 0, y: Y(lim) - 8 }, value(lim, 0)));
  }
  const runs = stretches(pts, start, end, right / 2);
  const paint = levelPaint(svg, Y, { lo, hi, raised: limits.raised, high: limits.high, base: "var(--s3)" });
  const fill = fadedFill(svg, paint, [W, H]);
  for (const run of runs) {
    const d = run.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(" ");
    if (run.length > 1) svg.append(el("path", { d: `${d} L${X(run[run.length - 1].t).toFixed(1)} ${bottom + R} L${X(run[0].t).toFixed(1)} ${bottom + R}Z`, ...fill }));
    svg.append(el("path", { class: "ln", d, stroke: paint }));
  }
  const last = pts[pts.length - 1];
  if (last?.v != null) svg.append(el("circle", { cx: X(last.t), cy: Y(last.v), r: R, fill: color }));
}

const tileHtml = (ctx, t) => `<div class="asa-tile" data-kind="${esc(t.kind)}"><span class="n">${esc(nameOf(ctx, t.kind))}</span>`
  + `<b><span class="v"></span>${t.unit ? `<small>${esc(t.unit)}</small>` : ""}</b><span class="w"><span class="wt"></span>${ARROW}</span></div>`;

export const AIR_FLAT = {
  available: (ctx) => sensorRooms(ctx?.config).some((r) => r.co2) || hasReadings(sourcesOf(ctx?.config)),
  title: (ctx) => ctx.t("ng.rail.air"),
  mount(host, ctx, { widget }) {
    const config = ctx.config ?? {};
    const src = airSources(config);
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "asa";
    root.dataset.go = "air";
    host.append(style, root);
    const co2Rooms = src.rooms;
    const now = () => (ctx.now?.() ?? new Date()).getTime();

    // ---- Three rooms or more: the CO₂ block, each room's worst other reading under it ----
    if (co2Rooms.length > DETAIL_ROOMS) {
      root.dataset.mode = "rooms";
      const box = document.createElement("div");
      box.dataset.widget = "co2";
      root.append(box);
      const rooms = sensorRooms(config);
      const shownRooms = co2Rooms.slice(0, MAX_ROOMS);
      const co2 = widget("co2", box, { rooms, limits: config.air_limits ?? undefined, far: true, screen: true, max: MAX_ROOMS,
        lines: (c, r) => worstLine(c, src, String(r.id), shownRooms) });
      return {
        update(c) { ctx = c; co2.update?.(c); },
        destroy() { host.replaceChildren(); },
        entities: entitiesOf(src),
      };
    }

    // ---- One or two rooms (or none with CO₂): a column each ----
    root.dataset.mode = "detail";
    const cols = co2Rooms.length ? co2Rooms : [null];
    root.style.setProperty("--n", String(cols.length));
    root.innerHTML = cols.map((r) => `<section class="asa-room" data-room="${esc(r?.id ?? "")}">`
      + (r ? `<div class="asa-hero"><div class="asa-now"><span class="n">${esc(co2Rooms.length > 1 ? `${roomName(r)} · ${ctx.t("ng.air.co2")}` : ctx.t("ng.air.co2"))}</span>`
        + `<span class="vrow"><span class="v"></span><span class="u">ppm</span>${ARROW}</span><span class="asa-wl"><span class="w"></span><span class="l"></span></span></div>`
        + `<svg class="asa-trend" role="img"></svg></div>` : "")
      + `<div class="asa-tiles"></div></section>`).join("");
    const sections = [...root.querySelectorAll(".asa-room")];
    let series = cols.map(() => null), asked = cols.map(() => null);
    let rows = {}, askedRows = null, dead = false;
    const stops = [];

    function drawRoom(i) {
      const r = cols[i];
      if (!r) return;
      const sec = sections[i];
      const end = now();
      const limits = limitsFor(ctx, src, "co2");
      const v = numberOf(ctx.state(r.co2));
      drawTrend(sec.querySelector("svg.asa-trend"), ctx, series[i]?.points, v, limits, end - TREND_HOURS * HOUR, end);
    }

    function update(c) {
      ctx = c;
      const end = now();
      const portrait = ctx.size?.orientation === "portrait";
      root.dataset.layout = portrait ? "stack" : "row";
      root.dataset.n = String(cols.length);
      const limits = limitsFor(ctx, src, "co2");
      const ids = [];
      cols.forEach((r, i) => {
        const sec = sections[i];
        // The tiles: rebuilt only when the set of readings changes (a show helper turned off).
        const tiles = roomTiles(ctx, src, r?.id ?? null, co2Rooms);
        const box = sec.querySelector(".asa-tiles");
        const sig = tiles.map((t) => t.kind).join(",");
        if (box.dataset.sig !== sig) {
          box.dataset.sig = sig;
          box.innerHTML = tiles.map((t) => tileHtml(ctx, t)).join("");
        }
        const perRow = cols.length > 1 || portrait ? 2 : Math.max(1, tiles.length);
        box.style.setProperty("--cols", String(Math.min(perRow, Math.max(1, tiles.length))));
        sec.dataset.tiles = String(tiles.length);
        tiles.forEach((t, k) => {
          const tile = box.children[k];
          ids.push(t.entity);
          tile.classList.toggle("high", t.level === "high");
          tile.querySelector(".v").textContent = value(t.value, t.digits);
          tile.querySelector(".wt").textContent = wordOf(ctx, t);
          setDir(tile.querySelector("svg.arr"), trendOf(t.value, hourAgo(rows[t.entity], end), t.limits.raised));
        });
        if (!r) return;
        ids.push(r.co2);
        const v = numberOf(ctx.state(r.co2));
        const level = levelOf(v, limits);
        const hero = sec.querySelector(".asa-hero");
        hero.classList.toggle("high", level === "high");
        hero.querySelector(".v").textContent = value(v, 0);
        hero.querySelector(".w").textContent = level ? ctx.t(LEVEL_WORDS[level]) : "";
        hero.querySelector(".l").textContent = limitLine(ctx, v, limits, series[i]?.points, end);
        const before = series[i]?.points?.length ? valueAt(series[i].points, end - HOUR) : hourAgo(rows[r.co2], end);
        setDir(hero.querySelector("svg.arr"), trendOf(v, before, limits.raised));
        hero.querySelector("svg.asa-trend").setAttribute("aria-label", ctx.t("ng.ambient.air_screen.co2_trend", { hours: TREND_HOURS }));
        drawRoom(i);
        // Its 12 hours: the same promise for 5 minutes, so updates never ask the database again.
        const ask = airSeries(ctx.hass, r.co2, src.events, TREND_HOURS, end);
        if (ask !== asked[i]) {
          asked[i] = ask;
          ask.then((d) => { if (!dead && asked[i] === ask && d) { series[i] = d; update(ctx); } });
        }
      });
      // The other readings' hourly means, for their 1 h arrows (history.js: once per 5 minutes).
      const ask = hourly(ctx.hass, ids, end);
      if (ask !== askedRows) {
        askedRows = ask;
        ask.then((r) => { if (!dead && askedRows === ask) { rows = r; update(ctx); } });
      }
    }

    cols.forEach((r, i) => { if (r) stops.push(onResize(sections[i].querySelector("svg.asa-trend"), () => drawRoom(i))); });
    update(ctx);
    return {
      update,
      destroy() { dead = true; stops.forEach((s) => s()); host.replaceChildren(); },
      entities: entitiesOf(src),
    };
  },
};

