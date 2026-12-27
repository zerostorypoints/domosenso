// Plants (`plants`), as the v13 Dashboard's Plants: the plants that need something first, a page of
// `per_page` cards (six by default, three by two), each with the plant (its photo, else a drawing in
// its state's colour), its room, the action sentence, the soil moisture of the last days against
// the band where it wants water, and when it was watered or will need water. Above four plants
// list pages follow the cards (one row per plant with its three gauges), as on the classic card.
// Under them one dot per plant, those on the page on screen marked. Amber where a plant needs
// something, green when it is fine, grey with no reading; never coral. A plant in hydroculture
// is judged on light and temperature, without a moisture line (SPEC-048).
//
// What a plant needs is read by cards/lib/plants.js, the classic plants-card's logic. A swipe left
// or right steps the pages (`views`, `step`); in Ambient the pages turn every `page_s` seconds by
// themselves. The page writes no helper. A tap on a plant in the Dashboard opens its sheet: the
// three gauges with the good band and the age of each reading. Registered only with plants in the
// config (`plants`, a list or `discover` that finds at least one).
import { registerPage } from "../shell/pages.js";
import { registerSheet } from "../shell/sheets.js";
import { esc, value } from "../widgets/base.js";
import { el, size } from "../widgets/chart.js";
import {
  GAUGES, DAY, HOUR, plantsOf, plantRows, plantPages, pageRows, plantName, plantRoom, statisticIds, moistureRows, legacyHistory, gaugePos, objectId,
} from "../../lib/plants.js";

const CSS = `
.pl { height: 100%; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.pl-grid { flex: 1; display: grid; gap: var(--gap); min-height: 0; }
.pt { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 16px 18px; border: 0; text-align: left; font: inherit; color: var(--text);
  border-radius: var(--r-grid); background: var(--card); box-shadow: var(--shadow-card); cursor: pointer; --c: var(--good); }
.pt.need, .pr.need, .pl-dots i.need { --c: var(--tungsten); }
.pt.idle, .pr.idle { --c: var(--faint); }
.ph2 { display: flex; gap: 14px; align-items: center; min-width: 0; }
.pic { width: 76px; height: 76px; border-radius: var(--r-ctl); overflow: hidden; flex: none; display: grid; place-items: center; color: var(--c);
  background: color-mix(in oklab, var(--c) 14%, var(--chip)); }
.pt.idle .pic, .pr.idle .pic { background: var(--chip); }
.pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pic svg { width: 56px; height: 56px; }
.pn { min-width: 0; }
.pn b { display: block; font-size: var(--t-title); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pn .rmn { display: block; font-size: var(--t-sub); color: var(--muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pn .act { display: block; font-size: var(--t-body); margin-top: 8px; color: var(--good); overflow: hidden; text-overflow: ellipsis;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.pt.need .act, .pr.need .act { color: var(--tungsten); }
.pt.idle .act, .pr.idle .act { color: var(--muted); }
svg.ml { flex: 1; min-height: 0; width: 100%; margin-top: 14px; overflow: visible; display: block; }
svg.ml text { fill: var(--faint); font: var(--t-cap) var(--font); }
svg.ml text.v { font-size: var(--t-amb-pill); }
.hydro { flex: 1; display: grid; place-items: center; text-align: center; color: var(--muted); font-size: var(--t-sub); margin-top: 14px; }
.ft { display: flex; justify-content: space-between; gap: 12px; font-size: var(--t-cap); color: var(--faint); margin-top: 6px; }
.ft span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.pl-list { flex: 1; display: grid; gap: 8px; min-height: 0; padding: 14px 18px; border-radius: var(--r-grid); background: var(--card); box-shadow: var(--shadow-card); }
.pr, .pr-top { display: grid; grid-template-columns: minmax(0, 1.7fr) repeat(3, minmax(0, 1fr)) minmax(0, 1.2fr); gap: 18px; align-items: center; min-height: 0; }
.pr { border: 0; background: none; padding: 0; font: inherit; color: var(--text); text-align: left; cursor: pointer; border-top: 1px solid var(--line); }
.pr-top { font-size: var(--t-cap); color: var(--muted); }
.pr .ph2 .pic { width: 48px; height: 48px; border-radius: 12px; }
.pr .ph2 .pic svg { width: 36px; height: 36px; }
.pr .act { margin-top: 2px; font-size: var(--t-sub); }
.pr svg.ml { margin-top: 0; height: 40px; flex: none; }
.gbar { position: relative; display: block; height: 8px; border-radius: 4px; background: var(--chip); }
.gbar .band { position: absolute; top: 0; bottom: 0; border-radius: 4px; background: color-mix(in oklab, var(--good) 30%, transparent); }
.gbar .dot { position: absolute; top: 50%; width: 14px; height: 14px; border-radius: 50%; transform: translate(-50%, -50%); background: var(--good); }
.gbar .dot.off { background: var(--tungsten); }
.g.off { visibility: hidden; }
.pl [hidden] { display: none; }
.pl-dots { display: flex; justify-content: center; gap: 6px; min-height: 8px; }
.pl-dots i { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); opacity: .5; }
.pl-dots i.cur { opacity: 1; background: var(--text); }
.pl-dots i.need { opacity: 1; background: var(--tungsten); }
.pl-none { margin: auto; font-size: var(--t-title); color: var(--muted); }
`;

const SHEET_CSS = `
.pgs { display: grid; gap: 14px; }
.pgs .gl { display: grid; grid-template-columns: 120px minmax(0, 1fr) 150px; gap: 16px; align-items: center; font-size: var(--t-body); }
.pgs .gl span { color: var(--muted); }
.pgs .gl em { font-style: normal; text-align: right; font-variant-numeric: tabular-nums; }
.pgs .age { font-size: var(--t-sub); color: var(--muted); }
.gbar { position: relative; display: block; height: 10px; border-radius: 5px; background: var(--chip); }
.gbar .band { position: absolute; top: 0; bottom: 0; border-radius: 5px; background: color-mix(in oklab, var(--good) 30%, transparent); }
.gbar .dot { position: absolute; top: 50%; width: 16px; height: 16px; border-radius: 50%; transform: translate(-50%, -50%); background: var(--good); }
.gbar .dot.off { background: var(--tungsten); }
`;

// The plant drawing of the v13 prototype: a pot and two leaves in currentColor.
const PLANT = `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
<path d="M20 44h24l-3 14H23Z" fill="currentColor" opacity=".55" stroke="none"/><path d="M32 44V26" stroke-width="2.4"/>
<path d="M32 30c-10 0-16-6-16-14 9 0 16 5 16 14Z" fill="currentColor" stroke="none"/><path d="M32 34c8 0 14-5 14-12-8 0-14 4-14 12Z" fill="currentColor" opacity=".75" stroke="none"/></g></svg>`;

const PAGE_S = 10;
// After a failed read the same plants are asked again after this; otherwise every half hour, which
// is finer than a week's line needs (as the classic card).
const STATS_AGE = 30 * 60 * 1000;
const FAIL_AGE = 5 * 60 * 1000;

const plantsConfig = (ctx) => ctx?.config?.plants ?? null;
const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : new Date());
const trOf = (ctx) => (key, vars) => ctx.t(key, vars);
const daysOf = (cfg) => cfg?.days || 7;

// A number from the config: a literal, or the state of the entity it names.
function numberOf(ctx, v, fallback) {
  const n = typeof v === "string" ? parseFloat(ctx.hass?.states?.[v]?.state) : v;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// The tile's colour: amber where a plant needs something, grey without a reading, else green.
export const tone = (r) => (r.state === "need" ? "need" : r.rank === 4 ? "idle" : "good");

export function rowsOf(ctx) {
  const cfg = plantsConfig(ctx);
  if (!cfg || !ctx.hass) return [];
  return plantRows(ctx.hass, cfg, trOf(ctx), nowOf(ctx).getTime());
}
// A phone scrolls: all plants are one page there.
export const layoutOf = (ctx, rows = rowsOf(ctx)) => ctx.form === "phone" && ctx.ui !== "ambient" ? plantPages(rows.length, Math.max(1, rows.length), { list: false }) : plantPages(rows.length, numberOf(ctx, plantsConfig(ctx)?.per_page, 6), plantsConfig(ctx) ?? {});

export function available(ctx) {
  const cfg = plantsConfig(ctx);
  if (!cfg) return false;
  if (!cfg.discover) return (cfg.plants ?? []).some((p) => p?.entity);
  return plantsOf(ctx?.hass, cfg).length > 0;
}

// The page on screen per card config (no helper is written): swipes and Ambient's turn move it.
const PAGE = new WeakMap();
let LIVE = null;

// The statistics of the moisture sensors: cache each resolution separately.
const STATS = new Map();
export const clearPlantStats = () => STATS.clear();
export function plantStats(hass, ids, days, now = Date.now(), period = "hour") {
  if (!ids.length || typeof hass?.callWS !== "function") return Promise.resolve({});
  const key = `${[...ids].sort().join(",")}|${days}|${period}`;
  const hit = STATS.get(key);
  const age = period === "5minute" ? 5 * 60 * 1000 : STATS_AGE;
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : age)) return hit.promise;
  const entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({
    type: "recorder/statistics_during_period", period, types: ["mean"], statistic_ids: ids,
    start_time: new Date(now - days * DAY).toISOString(),
  })).then((r) => r ?? {}, () => { entry.failed = true; return {}; });
  STATS.set(key, entry);
  return entry.promise;
}

function sentence(ctx) {
  const rows = rowsOf(ctx);
  const need = rows.filter((x) => x.r.state === "need");
  if (!need.length) return ctx.t("ng.plants.sub_fine");
  const first = need[0];
  const name = plantName(ctx.hass, first.p, first.r.a);
  if (need.length > 1) return ctx.t("ng.plants.sub_many", { count: need.length, name });
  if (first.r.rank === 0) return ctx.t("ng.plants.sub_water", { name });
  return ctx.t("ng.plants.sub_one", { name, action: first.r.text });
}

// What the card says to do: the actions, else no reading, else all good.
function actionOf(ctx, r) {
  if (r.text && r.rank !== 4) return r.text;
  if (r.rank === 4) return ctx.t("ng.plants.no_reading");
  return ctx.t("ng.plants.all_good");
}
// The grey line under the chart: when it was watered or needs water, else the reading's age.
function metaOf(r) {
  if (r.rank === 4 && r.readings) return r.readings[r.hydro ? "brightness" : "moisture"]?.summary ?? "";
  return r.m?.text ?? "";
}

function picture(ctx, a) {
  const src = a.entity_picture;
  if (!src) return PLANT;
  const url = typeof ctx.hass?.hassUrl === "function" ? ctx.hass.hassUrl(src) : src;
  return `<img alt="" src="${esc(url)}">`;
}

// A smooth path through [x, y] points after a 9-hour moving mean: the sensor reports whole percents,
// and the raw steps read as noise at this size (as the classic card).
function smoothPath(pts) {
  const sm = pts.map((p, i) => {
    const w = pts.slice(Math.max(0, i - 4), i + 5);
    return [p[0], w.reduce((s, q) => s + q[1], 0) / w.length];
  });
  const f = (v) => v.toFixed(1);
  let d = `M${f(sm[0][0])} ${f(sm[0][1])}`;
  for (let i = 0; i < sm.length - 1; i++) {
    const p0 = sm[i - 1] || sm[i], p1 = sm[i], p2 = sm[i + 1], p3 = sm[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

// The moisture of the last days against the band under the watering threshold; the latest value
// as a dot with its number. `small` (a list row) leaves out the texts; `quiet` (Ambient, across the
// room) too, and draws a plant that is fine in the neutral curve colour, not green.
export function drawMoisture(svg, ctx, { p, r }, stats, { days, now, small = false, quiet = false, recent = false } = {}) {
  svg.replaceChildren();
  const [W, H] = size(svg);
  if (!W || r.hydro) return false;
  const rows = moistureRows(stats, ctx.hass, p).filter((x) => x.mean != null);
  if (rows.length < 2) return false;
  const pts = rows.map((x) => [Number(x.start), Number(x.mean)]).filter(([t, v]) =>
    Number.isFinite(v) && t <= now && t >= now - days * DAY - (recent ? 0 : HOUR));
  if (pts.length < 2) return false;
  const t1 = recent ? pts.at(-1)[0] : now, t0 = recent ? pts[0][0] : now - days * DAY;
  if (t0 >= t1) return false;
  const min = r.b.moisture.lo;
  const vals = pts.map((q) => q[1]);
  const lo = recent ? Math.max(0, Math.min(...vals, min) - 2) : 0;
  const hi = Math.max(...vals, min) + (recent ? 3 : 8);
  const top = small ? 2 : 18, bottom = small ? 2 : 4;
  const Y = (v) => H - bottom - ((H - top - bottom) * (Math.min(Math.max(v, lo), hi) - lo)) / (hi - lo);
  const X = (t) => Math.max(0, Math.min(W, ((t - t0) / (t1 - t0)) * W));
  const color = `var(--${tone(r) === "need" ? "tungsten" : tone(r) === "idle" ? "faint" : quiet ? "muted" : "good"})`;
  if (quiet) small = true;
  const yMin = Y(min);
  svg.append(el("rect", { class: "under", x: 0, y: yMin.toFixed(1), width: W, height: Math.max(0, H - yMin).toFixed(1), fill: "var(--chip)", opacity: 0.7, rx: 4 }));
  if (!small && H - yMin > 18) svg.append(el("text", { x: 8, y: H - 10 }, ctx.t("ng.plants.water_under", { min: value(min, 0) })));
  // A plant on a new sensor: the old sensor's line and the new one's are drawn apart.
  const segments = [[]];
  const stitched = legacyHistory(ctx.hass, p);
  pts.forEach(([t, v], i) => {
    if (i > 0 && (recent || stitched) && t - pts[i - 1][0] > (recent ? 10 * 60000 : HOUR)) segments.push([]);
    segments.at(-1).push([X(t), Y(v)]);
  });
  const d = segments.filter((s) => s.length).map((s) => (s.length > 1 ? smoothPath(s) : `M${s[0][0]} ${s[0][1]}`)).join(" ");
  svg.append(el("path", { class: "ln", d, fill: "none", stroke: color, "stroke-width": small ? 2 : 2.4, "stroke-linecap": "round" }));
  const [lx, ly] = segments.at(-1).at(-1);
  const last = Number.isFinite(r.v.moisture) ? r.v.moisture : pts.at(-1)[1];
  svg.append(el("circle", { cx: lx.toFixed(1), cy: ly.toFixed(1), r: small ? 3.5 : 4.5, fill: color }));
  if (!small) svg.append(el("text", { class: "v", x: (lx - 6).toFixed(1), y: (ly - 12).toFixed(1), "text-anchor": "end", style: `fill: ${color}` }, `${value(last, 0)} %`));
  return true;
}

function gaugeHtml(ctx, r, g) {
  const b = r.b[g.key], v = r.v[g.key];
  const lo = gaugePos(b, b.lo), hi = b.hi === Infinity ? 100 : gaugePos(b, b.hi);
  const ok = Number.isFinite(v);
  const inBand = ok && v >= b.lo && v <= b.hi;
  const dot = ok ? `<i class="dot${inBand ? "" : " off"}" style="left: ${gaugePos(b, v).toFixed(1)}%"></i>` : "";
  return `<span class="gbar"><i class="band" style="left: ${lo.toFixed(1)}%; width: ${(hi - lo).toFixed(1)}%"></i>${dot}</span>`;
}

export const PLANTS = {
  available,
  title: (ctx) => ctx.t("ng.rail.plants"),
  sentence,
  views: (ctx) => Math.max(1, layoutOf(ctx).pages),
  step(dir) { LIVE?.step(dir); },

  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "pl";
    root.innerHTML = `<div class="pl-grid"></div><div class="pl-list" hidden></div><div class="pl-dots" role="img"></div>`;
    host.append(style, root);
    const grid = root.querySelector(".pl-grid");
    const list = root.querySelector(".pl-list");
    const dots = root.querySelector(".pl-dots");
    const config = ctx.config ?? {};
    let stats = null, statsKey = null, rows = [], layout = null, shown = [], timer = null, turnEvery = null;

    function fetchStats() {
      const cfg = plantsConfig(ctx);
      const ids = statisticIds(ctx.hass, rows.map((x) => x.p));
      const key = ids.join(",");
      const now = nowOf(ctx).getTime();
      const asked = plantStats(ctx.hass, ids, daysOf(cfg), now);
      statsKey = key;
      asked.then((s) => { if (statsKey === key && s !== stats) { stats = s; drawCharts(); } });
    }

    function drawCharts() {
      const days = daysOf(plantsConfig(ctx));
      const now = nowOf(ctx).getTime();
      root.querySelectorAll("svg.ml").forEach((svg, i) => {
        const row = shown[i];
        if (row) drawMoisture(svg, ctx, row, stats, { days, now, small: svg.classList.contains("sm") });
      });
    }

    function draw() {
      const cfg = plantsConfig(ctx) ?? {};
      rows = rowsOf(ctx);
      layout = layoutOf(ctx, rows);
      if (!rows.length) {
        grid.innerHTML = `<div class="pl-none">${esc(ctx.t("card.plants.none"))}</div>`;
        list.hidden = true;
        dots.replaceChildren();
        shown = [];
        return;
      }
      let page = PAGE.get(config) ?? 0;
      if (page >= layout.pages || page < 0) { page = 0; PAGE.set(config, 0); }
      const at = pageRows(rows, page, layout);
      shown = at.shown;
      const days = daysOf(cfg);
      if (at.list) {
        grid.hidden = true;
        list.hidden = false;
        grid.replaceChildren();
        const head = [ctx.t("card.plants.list.plant"), ...GAUGES.map((g) => ctx.t(g.label)), ctx.t("card.plants.list.days", { count: days })];
        list.style.gridTemplateRows = `auto repeat(${layout.listRows}, minmax(0, 1fr))`;
        list.innerHTML = `<div class="pr-top">${head.map((h) => `<span>${esc(h)}</span>`).join("")}</div>` + shown.map(({ p, r }) => {
          const name = plantName(ctx.hass, p, r.a);
          return `<button class="pr ${tone(r)}" data-plant="${esc(p.entity)}" aria-label="${esc(name)}">
            <div class="ph2"><div class="pic">${picture(ctx, r.a)}</div><div class="pn"><b>${esc(name)}</b><span class="rmn">${esc(plantRoom(ctx.hass, p))}</span>
              <span class="act">${esc(r.text || (r.rank === 4 ? ctx.t("ng.plants.no_reading") : r.m.text))}</span></div></div>
            ${GAUGES.map((g) => `<span class="g${r.hydro && g.key !== "brightness" ? " off" : ""}">${gaugeHtml(ctx, r, g)}</span>`).join("")}
            <svg class="ml sm" aria-hidden="true"></svg></button>`;
        }).join("");
      } else {
        list.hidden = true;
        grid.hidden = false;
        list.replaceChildren();
        const n = shown.length;
        const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
        grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
        grid.style.gridTemplateRows = `repeat(${Math.ceil(n / cols)}, minmax(0, 1fr))`;
        grid.innerHTML = shown.map(({ p, r }) => {
          const name = plantName(ctx.hass, p, r.a);
          const chart = r.hydro ? `<div class="hydro">${esc(r.m.text)}</div>` : `<svg class="ml" role="img" aria-label="${esc(ctx.t("ng.plants.moisture_days", { count: days }))}"></svg>`;
          const left = r.hydro ? "" : ctx.t("ng.plants.moisture_days", { count: days });
          return `<button class="pt ${tone(r)}" data-plant="${esc(p.entity)}">
            <div class="ph2"><div class="pic">${picture(ctx, r.a)}</div><div class="pn"><b>${esc(name)}</b><span class="rmn">${esc(plantRoom(ctx.hass, p))}</span>
              <span class="act">${esc(actionOf(ctx, r))}</span></div></div>
            ${chart}<div class="ft"><span>${esc(left)}</span><span>${esc(r.hydro ? "" : metaOf(r))}</span></div></button>`;
        }).join("");
      }
      // One dot per plant in the order of the pages; those on screen marked, amber where one needs something.
      const on = new Set(shown.map((x) => x.p.entity));
      dots.hidden = layout.pages < 2;
      dots.setAttribute("aria-label", ctx.t("ng.plants.dots", { count: rows.length, page: page + 1, pages: layout.pages }));
      dots.innerHTML = layout.pages < 2 ? "" : rows.map((x) => `<i class="${[x.r.state === "need" ? "need" : "", on.has(x.p.entity) ? "cur" : ""].filter(Boolean).join(" ")}"></i>`).join("");
      const ids = statisticIds(ctx.hass, rows.map((x) => x.p)).join(",");
      if (ids !== statsKey || !stats) fetchStats();
      drawCharts();
    }

    function step(dir) {
      const pages = layoutOf(ctx).pages;
      if (pages < 2) return;
      PAGE.set(config, ((PAGE.get(config) ?? 0) + (dir < 0 ? -1 : 1) + pages) % pages);
      draw();
    }

    // In Ambient the pages turn by themselves every page_s seconds; in the Dashboard only a swipe turns them.
    function schedule() {
      const every = ctx.ui === "ambient" ? numberOf(ctx, plantsConfig(ctx)?.page_s, PAGE_S) * 1000 : null;
      if (every === turnEvery) return;
      clearInterval(timer);
      timer = null;
      turnEvery = every;
      if (every) timer = setInterval(() => step(1), every);
    }

    root.addEventListener("click", (e) => {
      if (ctx.ui !== "dashboard") return;
      const tile = e.target.closest?.("[data-plant]");
      if (!tile) return;
      SELECTED.set(config, tile.dataset.plant);
      ctx.openSheet?.("plants.plant");
    });

    const live = { step };
    LIVE = live;
    draw();
    schedule();

    return {
      update(c) { ctx = c; draw(); schedule(); },
      destroy() {
        clearInterval(timer);
        if (LIVE === live) LIVE = null;
        host.replaceChildren();
      },
      get entities() { return entitiesOf(ctx); },
    };
  },
};

// What the page reads: each plant, its watering sensors and reading status, and the page helpers.
export function entitiesOf(ctx) {
  const cfg = plantsConfig(ctx);
  if (!cfg) return [];
  const plants = plantsOf(ctx.hass, cfg);
  const ids = [cfg.per_page, cfg.page_s].filter((v) => typeof v === "string");
  for (const p of plants) {
    const id = objectId(p.entity);
    ids.push(p.entity, `sensor.${id}_last_watered`, `sensor.${id}_water_in_days`, `sensor.${id}_illuminance_max_24h`,
      ctx.hass?.states?.[p.entity]?.attributes?.domosenso_reading_status || `sensor.${id}_reading_status`);
  }
  return ids;
}

// The plant sheet: its three gauges with the good band, each reading's value and age, and the
// watering line.
const SELECTED = new WeakMap();

export function selectPlant(ctx, key) {
  const row = rowsOf(ctx).find(({p}) => p.entity === "plant." + key);
  if (!row) return false;
  SELECTED.set(ctx.config, row.p.entity);
  return true;
}
registerSheet("plants.plant", {
  title: (ctx) => {
    const row = rowsOf(ctx).find((x) => x.p.entity === SELECTED.get(ctx.config ?? {}));
    return row ? plantName(ctx.hass, row.p, row.r.a) : ctx.t("ng.rail.plants");
  },
  sub: (ctx) => {
    const row = rowsOf(ctx).find((x) => x.p.entity === SELECTED.get(ctx.config ?? {}));
    return row ? [plantRoom(ctx.hass, row.p), row.r.m?.text].filter(Boolean).join(" · ") : "";
  },
  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = SHEET_CSS;
    const box = document.createElement("div");
    box.className = "pgs";
    host.append(style, box);
    const draw = (c) => {
      ctx = c;
      const row = rowsOf(ctx).find((x) => x.p.entity === SELECTED.get(ctx.config ?? {}));
      if (!row) { box.replaceChildren(); return; }
      const { r } = row;
      const units = { brightness: "lx", conductivity: "µS/cm", moisture: "%" };
      box.innerHTML = GAUGES.filter((g) => !r.hydro || g.key === "brightness").map((g) => {
        const v = r.v[g.key];
        return `<div class="gl" data-k="${g.key}"><span>${esc(ctx.t(g.label))}</span>${gaugeHtml(ctx, r, g)}<em>${Number.isFinite(v) ? `${esc(value(v, 0))} ${units[g.key]}` : "—"}</em></div>`;
      }).join("") + (r.readings ? Object.values(r.readings).map((x) => `<div class="age">${esc(x.detail)}</div>`).join("") : "")
        + (r.text ? `<div class="gl"><span></span><b>${esc(r.text)}</b></div>` : "");
    };
    draw(ctx);
    return { update: draw, destroy() { host.replaceChildren(); }, entities: entitiesOf(ctx) };
  },
});

registerPage("plants", PLANTS);
