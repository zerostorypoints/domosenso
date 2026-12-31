// The Air page's readings: one tile each for CO₂ (in the selected room), PM2.5, VOC index and NOx
// index, a value, a word and a 24 hour spark; the tile whose reading the chart shows is outlined
// (aria-pressed). Only a value above its high limit is coral. A tap picks the chart's reading.
//
//   opts: { src (air-data.js airSources), room: () => id, kind: () => kind, onSelect(kind), sparkIds,
//           now?: () => Date }
// Not a card itself: the page's grid holds the tiles, each a card.
import { attach, esc, value, onResize } from "./base.js";
import { el, timeCurve, size } from "./chart.js";
import { contact } from "./ventilation.js";
import { hourly, hourPoints } from "./history.js";
import { NAME_KEYS, tilesOf, entitiesOf } from "./air-data.js";

const CSS = `
:host { padding: 0; background: none; box-shadow: none; border-radius: 0; overflow: visible; }
.reads { display: grid; grid-template-columns: repeat(var(--n, 4), minmax(0, 1fr)); gap: var(--gap); height: 100%; min-height: 0; }
/* Rows: the label, the value and the word at their own height, the spark in what is left. A tile
   that is too short clips the spark at the bottom, never the label at the top (a flex column let the
   label, an overflow: hidden item, shrink, and a button centres what overflows it). */
.rd { display: grid; grid-template-rows: auto auto auto minmax(0, 1fr); align-content: start; justify-items: start; text-align: left; min-width: 0; min-height: 0; padding: 14px 18px 12px;
  border: 2px solid transparent; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card);
  color: var(--text); font: inherit; cursor: pointer; overflow: hidden; -webkit-tap-highlight-color: transparent; }
.rd[aria-pressed="true"] { border-color: var(--text); }
.rd .k { font-size: var(--t-ctl); line-height: 1.3; color: var(--muted); white-space: normal; text-wrap: balance; overflow-wrap: anywhere; overflow: hidden; max-width: 100%; max-height: 2.6em; }
.reads:has(.rd .k[data-source]) .k { min-height: 2.6em; }
.rd .v { font-size: var(--v-s); line-height: 1.15; font-weight: 300; letter-spacing: -0.03em; margin-top: 4px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rd .v small { font-size: var(--t-ctl); color: var(--muted); margin-left: 4px; letter-spacing: 0; }
.rd .w { font-size: var(--t-sub); line-height: 1.3; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.rd.high .v, .rd.high .w { color: var(--alert); }
.rd svg { display: block; width: 100%; height: 100%; align-self: end; min-height: 0; max-height: 30px; margin-top: 6px; overflow: visible; }
:host([data-form="phone"]) .reads { height: auto; grid-template-columns: repeat(auto-fit, minmax(min(46%, 140px), 1fr)); grid-auto-rows: minmax(136px, auto); }
:host([data-form="phone"]) .rd .k { max-height: none; }
:host([data-form="phone"]) .rd .w { white-space: normal; }
`;

const WORDS = { good: "ng.ambient.air_good", raised: "ng.ambient.air_raised", high: "ng.air.high" };
export function wordOf(ctx, t) {
  if (!t.level) return "";
  if (t.kind === "co2" && t.level === "high") {
    const item = contact(ctx, ctx.config?.air?.trend_events, t);
    if (!item || item.state === "closed") return ctx.t("ng.ambient.air_high");
  }
  return ctx.t(WORDS[t.level]);
}
export function nameOf(ctx, t, withRoom = true) {
  const name = ctx.t(NAME_KEYS[t.kind]);
  if (withRoom && t.named) return name + " · " + t.label;
  return withRoom && t.kind === "co2" && t.roomName ? ctx.t("ng.air.in_room", { reading: name, room: t.roomName }) : name;
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const src = opts.src;
  const now = () => opts.now?.() ?? new Date();
  let lastScope = null, rows = null, asked = null, tiles = [];
  body.innerHTML = `<div class="reads"></div>`;
  const grid = body.querySelector(".reads");

  grid.addEventListener("click", (e) => {
    const b = e.composedPath().find((n) => n?.dataset?.k);
    if (b) opts.onSelect?.(b.dataset.k);
  });

  function sparks() {
    for (const b of grid.querySelectorAll(".rd")) {
      const t = tiles.find((x) => x.kind === b.dataset.k);
      const svg = b.querySelector("svg");
      svg.replaceChildren();
      if (!t) continue;
      const points = hourPoints(rows?.[t.entity], t.value, now().getTime());
      const vals = points.map(p => p[1]);
      const [W, H] = size(svg);
      if (!W || vals.length < 2) continue;
      let lo = Math.min(...vals), hi = Math.max(...vals);
      if (hi === lo) hi = lo + 1;
      svg.append(el("path", { d: timeCurve(points, 0, W, 3, H - 3, lo, hi).d, fill: "none", stroke: t.level === "high" ? "var(--alert)" : "var(--muted)", "stroke-width": 1.8, "stroke-linecap": "round" }));
    }
  }

  function update(c) {
    ctx = c;
    tiles = opts.tiles?.() ?? tilesOf(ctx, src, opts.room?.());
    const kind = opts.kind?.();
    const keys = tiles.map((t) => t.kind).join(",");
    if (grid.dataset.keys !== keys) {
      grid.dataset.keys = keys;
      grid.style.setProperty("--n", String(Math.max(1, tiles.length)));
      grid.innerHTML = tiles.map((t) => `<button class="rd" type="button" data-k="${esc(t.kind)}" aria-pressed="false">`
        + `<span class="k"></span><span class="v"><span class="n"></span><small></small></span><span class="w"></span><svg aria-hidden="true"></svg></button>`).join("");
    }
    tiles.forEach((t, i) => {
      const b = grid.children[i];
      b.setAttribute("aria-pressed", String(t.kind === kind));
      b.classList.toggle("high", t.level === "high");
      b.querySelector(".k").textContent = nameOf(ctx, t);
      b.querySelector(".k").toggleAttribute("data-source", !!t.named);
      b.querySelector(".n").textContent = value(t.value, t.digits);
      b.querySelector("small").textContent = t.unit;
      b.querySelector(".w").textContent = wordOf(ctx, t);
    });
    const scope = opts.scope?.();
    if (scope !== lastScope) { rows = null; lastScope = scope; opts.onRows?.(null); }
    sparks();
    const ids = typeof opts.sparkIds === "function" ? opts.sparkIds() : opts.sparkIds ?? tiles.map(t => t.entity);
    const ask = hourly(ctx.hass, ids, now().getTime(), scope);
    if (ask !== asked) {
      asked = ask;
      ask.then((r) => { if (asked === ask && opts.scope?.() === scope) { rows = r; sparks(); opts.onRows?.(r); } });
    }
  }

  update(ctx);
  const stopResize = onResize(grid, sparks);
  return {
    update,
    destroy() { asked = null; stopResize(); body.remove(); },
    entities: entitiesOf(src),
  };
}
