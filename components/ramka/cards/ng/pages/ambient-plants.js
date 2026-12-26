// Ambient's Plants screen (`ambient-plants`, the rotation's `plants`; design v15 P-A): built to be
// read from across the room, in the Climate and Air screens' tile language. One tile per plant,
// those that need something first: its photo (else the plant drawing), its name and room, and a
// large label that answers "what now": "Water now" or what it needs (amber), else when it wants water
// next ("in 4 days", "Tomorrow"), else "All good". Along the foot the soil moisture of the last
// day for one or two plants, otherwise seven days, against the watering band (plants.js drawMoisture, quiet: neutral when fine, amber when
// not), the moisture now in the corner. A plant that needs something gets a faint amber corner
// glow; nothing else carries colour. Hydroculture plants have no moisture line.
//
// Six tiles a page (two columns in portrait, up to three in landscape); more plants turn pages every
// `page_s` seconds and on a swipe left or right (`views`, `step`, `view`), the app's pager under the grid. The
// data is the Plants page's (cards/lib/plants.js through pages/plants.js); a tap opens Plants.
import { registerPage } from "../shell/pages.js";
import { esc, value } from "../widgets/base.js";
import { tileCss } from "../widgets/tile-curve.js";
import { plantName, plantRoom, statisticIds, moistureRows, DAY } from "../../lib/plants.js";
import { available, rowsOf, plantStats, drawMoisture, tone } from "./plants.js";

import { plantDwells } from "../core/ambient-pass.js";

export const plantTimes = ctx => plantDwells(rowsOf(ctx).length, numberOf(ctx, ctx.config?.plants?.page_s, PAGE_S) * 1000);
export const PER_PAGE = 6;
const PAGE_S = 10;
const DAYS = 7;

const CSS = `
${tileCss("asp")}
.asp { position: relative; height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 12px; cursor: pointer; color: var(--text); font-family: var(--font); font-variant-numeric: tabular-nums; }
.asp-grid { flex: 1; min-height: 0; display: grid; gap: var(--gap); }
.asp-tile.need { --glow: color-mix(in oklab, var(--tungsten) 16%, transparent); }
.asp-tile .hd { justify-content: flex-start; align-items: center; gap: 16px; }
.asp-tile .pic { width: max(48px, min(64px, 22cqw)); aspect-ratio: 1; border-radius: 50%; overflow: hidden; flex: none; display: grid; place-items: center;
  background: var(--chip); color: var(--muted); box-shadow: inset 0 0 0 1px var(--line); }
.asp-tile .pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.asp-tile .pic svg { width: 70%; height: 70%; }
.asp-tile .nm { min-width: 0; }
.asp-tile .nm .n { display: block; }
.asp-tile .nm .r { display: block; font-size: var(--t-scr-min); color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Reserve real space for moisture. A translated instruction can take a second line. */
.asp-tile .big { position: relative; flex: none; margin-top: clamp(6px, 4cqh, 14px); overflow-wrap: anywhere; line-height: 1.28;
  font-weight: 300; letter-spacing: -0.035em; font-size: clamp(20px, min(9.2cqw, 16cqh), 48px); }
.asp-tile .big small { font-size: .45em; letter-spacing: 0; color: var(--muted); margin-left: .25em; font-weight: 400; }
.asp-tile.need .big { color: var(--tungsten); }
.asp-tile.idle .big { color: var(--muted); }
.asp-tile .band { max-height: min(96px, 34cqh); }
.asp-tile .band svg.ml { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.asp-tile .pct { flex: none; align-self: flex-end; margin: 2px 0 4px; line-height: 1.15; font-size: var(--t-scr-min); color: var(--muted); }
@container tile (max-height: 235px) {
  .asp-in { --pad: 14px; }
  .asp-tile .pic { width: clamp(36px, 24cqh, 52px); }
  .asp-tile .hd { gap: 10px; }
  .asp-tile .nm .n { font-size: clamp(18px, 7cqw, 24px); }
}
.asp-tile.need .pct { color: var(--tungsten); }
.asp-tile .soil, .asp-tile .times { display: none; }
@container tile (min-height: 360px) and (min-width: 290px) {
  .asp-grid.focus .pic { width: min(36cqw, 31cqh); border-radius: var(--r-grid); }
  .asp-grid.focus .nm .n { font-size: var(--t-scr-room); }
  .asp-grid.focus .nm .r { color: var(--muted); }
  .asp-grid.focus .big { font-size: var(--v-scr-min); font-weight: 300; margin: 3cqh 0 0; }
  .asp-grid.focus .pct { display: flex; width: 100%; justify-content: space-between; align-items: baseline;
    font-size: var(--t-scr-room); color: var(--text); margin-top: auto; }
  .asp-grid.focus .ln { stroke-width: 2.8px; }
  .asp-grid.focus .soil { display: inline; font-size: var(--t-scr-min); color: var(--muted); }
  .asp-grid.focus .band { margin: 0 4px; flex: 0 1 25cqh; max-height: 25cqh; }
  .asp-grid.focus .times:not(:empty) { display: flex; justify-content: space-between; font-size: var(--t-scr-min); color: var(--muted); }
}
`;

// The plant drawing of the Plants page (a pot and two leaves) for a plant without a photo.
const PLANT = `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
<path d="M20 44h24l-3 14H23Z" fill="currentColor" opacity=".55" stroke="none"/><path d="M32 44V26" stroke-width="2.4"/>
<path d="M32 30c-10 0-16-6-16-14 9 0 16 5 16 14Z" fill="currentColor" stroke="none"/><path d="M32 34c8 0 14-5 14-12-8 0-14 4-14 12Z" fill="currentColor" opacity=".75" stroke="none"/></g></svg>`;

const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : new Date());
function numberOf(ctx, v, fallback) {
  const n = typeof v === "string" ? parseFloat(ctx.hass?.states?.[v]?.state) : v;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// The big line of a plant: [text, small unit or ""].
export function answerOf(ctx, r) {
  if (r.state === "need") return [r.rank === 0 ? ctx.t("ng.ambient.plants.water_now") : String(r.text).split(" · ")[0], ""];
  if (r.rank === 4) return [ctx.t("ng.plants.no_reading"), ""];
  const d = r.hydro ? null : r.m?.inDays;
  if (d === 0) return [ctx.t("ng.ambient.plants.today"), ""];
  if (d === 1) return [ctx.t("ng.ambient.plants.tomorrow"), ""];
  if (Number.isFinite(d) && d > 1) return [ctx.t("ng.ambient.plants.in_days", { count: d }), ctx.t("ng.ambient.plants.days")];
  return [ctx.t("ng.plants.all_good"), ""];
}

// The page on screen per card config; swipes and the timer move it.
const PAGE = new WeakMap();
let LIVE = null;
export const pagesOf = (n) => Math.max(1, Math.ceil(n / PER_PAGE));

export const AMBIENT_PLANTS = {
  available,
  title: (ctx) => ctx.t("ng.rail.plants"),
  views: (ctx) => pagesOf(rowsOf(ctx).length),
  step(dir) { LIVE?.step(dir); },
  view: (ctx) => PAGE.get(ctx.config ?? {}) ?? 0,
  mount(host, ctx, { pass } = {}) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "asp";
    root.dataset.go = "plants";
    root.innerHTML = `<div class="asp-grid"></div>`;
    host.append(style, root);
    const grid = root.querySelector(".asp-grid");
    const config = ctx.config ?? {};
    let stats = null, statsKey = null, shown = [], timer = null, every = null, drawn = null;

    let recent = false;
    function charts() {
      const now = nowOf(ctx).getTime();
      grid.querySelectorAll("svg.ml").forEach((svg) => {
        const row = shown.find((x) => x.p.entity === svg.dataset.plant);
        if (!row) return;
        const drawnLine = drawMoisture(svg, ctx, row, stats, { days: recent ? 1 : DAYS, now, quiet: true, recent });
        const times = svg.parentElement.nextElementSibling;
        if (!recent || !times) return;
        times.replaceChildren();
        if (!drawnLine) return;
        const samples = moistureRows(stats, ctx.hass, row.p).filter(x =>
          Number.isFinite(x.mean) && x.start >= now - DAY && x.start <= now);
        const clock = new Intl.DateTimeFormat(ctx.lang, { timeZone: ctx.hass.config?.time_zone,
          hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
        for (const point of [samples[0], samples.at(-1)]) {
          if (!point) continue;
          const label = document.createElement("span");
          label.textContent = clock.format(point.start) + " · " + value(point.mean, 0) + "%";
          times.append(label);
        }
      });
    }

    function draw() {
      const rows = rowsOf(ctx);
      const pages = pagesOf(rows.length);
      if (pass && ctx.settings?.rotate) PAGE.set(config, pass.snapshot().view);
      let page = PAGE.get(config) ?? 0;
      if (page >= pages) { page = 0; PAGE.set(config, 0); }
      shown = rows.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);
      const n = shown.length;
      recent = rows.length <= 2;
      grid.classList.toggle("focus", recent);
      const cols = n <= 1 ? 1 : n <= 4 || ctx.size?.orientation === "portrait" ? 2 : 3;
      const html = shown.map(({ p, r }) => {
        const [big, unit] = answerOf(ctx, r);
        const pic = r.a?.entity_picture
          ? `<img alt="" src="${esc(typeof ctx.hass?.hassUrl === "function" ? ctx.hass.hassUrl(r.a.entity_picture) : r.a.entity_picture)}">` : PLANT;
        const pct = !r.hydro && Number.isFinite(r.v?.moisture) ? `<div class="pct"><span class="soil">${esc(ctx.t("ng.plants.soil"))}</span>${esc(value(r.v.moisture, 0))} %</div>` : "";
        const band = r.hydro ? "" : `<div class="band" data-show="curve" aria-hidden="true"><svg class="ml" data-plant="${esc(p.entity)}"></svg></div><div class="times"></div>`;
        return `<div class="asp-tile ${tone(r)}" data-plant="${esc(p.entity)}"><div class="glow"></div><div class="asp-in">
          <div class="hd"><div class="pic">${pic}</div><div class="nm"><span class="n">${esc(plantName(ctx.hass, p, r.a))}</span><span class="r">${esc(plantRoom(ctx.hass, p))}</span></div></div>
          <div class="big">${esc(big)}${unit ? `<small>${esc(unit)}</small>` : ""}</div>${pct}${band}</div></div>`;
      }).join("");
      // Rebuilt only when what it shows changes: the charts keep their pixels otherwise.
      if (html !== drawn || grid.dataset.cols !== String(cols)) {
        drawn = html;
        grid.dataset.cols = String(cols);
        grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
        grid.style.gridTemplateRows = `repeat(${Math.max(1, Math.ceil(n / cols))}, minmax(0, 1fr))`;
        grid.innerHTML = html;
      }
      const ids = statisticIds(ctx.hass, rows.map((x) => x.p));
      const at = nowOf(ctx).getTime();
      const key = ids.join(",") + "|" + (recent ? Math.floor(at / 300000) : "week");
      if (key !== statsKey) {
        statsKey = key;
        plantStats(ctx.hass, ids, recent ? 1 : DAYS, at, recent ? "5minute" : "hour").then((s) => { if (statsKey === key) { stats = s; charts(); } });
      }
      charts();
    }

    function step(dir) {
      const pages = pagesOf(rowsOf(ctx).length);
      if (pages < 2) return;
      PAGE.set(config, ((PAGE.get(config) ?? 0) + (dir < 0 ? -1 : 1) + pages) % pages);
      draw();
      // The app's pager follows the page on show.
      root.dispatchEvent(new Event("ramka-pager", { bubbles: true, composed: true }));
    }

    function schedule() {
      if (pass && ctx.settings?.rotate) { clearInterval(timer); every = null; return; }
      const ms = numberOf(ctx, ctx.config?.plants?.page_s, PAGE_S) * 1000;
      if (ms === every) return;
      clearInterval(timer);
      every = ms;
      timer = setInterval(() => step(1), ms);
    }

    const live = { step };
    LIVE = live;
    draw();
    schedule();
    return {
      step,
      update(c) { ctx = c; draw(); schedule(); },
      destroy() { clearInterval(timer); if (LIVE === live) LIVE = null; host.replaceChildren(); },
      get entities() {
        return rowsOf(ctx).flatMap(({ p }) => {
          const id = p.entity.split(".")[1];
          return [p.entity, `sensor.${id}_water_in_days`, `sensor.${id}_last_watered`, `sensor.${id}_reading_status`];
        });
      },
    };
  },
};

registerPage("ambient-plants", AMBIENT_PLANTS);
