// Ambient's Plan screen (`ambient-plan`, the rotation's `plan`; design 2026-12-10, far plan): the
// home's floor plan read from across the room. Ramka draws it itself from the floorplan component's
// plan (the plan the home keeps in Home Assistant), as a line plan: the rooms, straightened and
// fitted, drawn as thin walls on the page's ground (no fills, no rounded tiles: the owner found tiles
// cartoonish), each with its name top-left and one large temperature under it in the type of Climate
// and Air, and a corner glow that is its state: the temperature's tint, warm tungsten when a light is on, amber or coral when its CO₂
// is past a limit (the value takes that colour too, as on Air). An open window is a bar in --out on
// that window; a plant that needs something a drop, music playing a note, top right. A room too
// small for a name shows its glow and marks only. Rooms are matched to their sensors through Home
// Assistant's areas (widgets/plan-far.js). Controls' Plan view keeps the floorplan card itself.
//
// Beside it, Ramka's own: "Needs doing" in words (a room's CO₂ past the high limit, a plant that
// needs something, a window or door of the Status page that is open; only what needs doing) and the
// Outside card. Registered only with `floorplan` in the config. A tap opens Controls.
import { registerPage } from "../shell/pages.js";
import { esc, numberOf, limitsOf, co2Level, onResize } from "../widgets/base.js";
import * as sky from "../widgets/sky.js";
import { tint, levelTint } from "../widgets/climate-tint.js";
import { dominantAngle, straighten, fit, turnBy, roomStates, entitiesOf } from "../widgets/plan-far.js";
import { rowsOf as plantRowsOf } from "./plants.js";
import { plantName } from "../../lib/plants.js";

const OPEN_CLASSES = new Set(["window", "door", "opening", "garage_door"]);
const CARD_TYPE = "custom:floorplan-card";
const SCHEMA = 1;          // the plan schema this screen reads (floorplan lib/plan.js SCHEMA_VERSION)
// The type sizes when the tokens cannot be read (a test DOM): the far scale's (design/tokens.js).
export const SIZES = { name: 28, value: 84, min: 22 };
const EDGE = 4;            // px kept clear round the plan, so its outer walls are not cut

const CSS = `
.apl { position: relative; height: 100%; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(220px, 24%, 280px); gap: var(--gap); cursor: pointer;
  color: var(--text); font-family: var(--font); }
.apl[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.apl-map { position: relative; min-width: 0; min-height: 0; display: flex; overflow: hidden; }
.apl-map svg { flex: 1; width: 100%; height: 100%; min-width: 0; min-height: 0; display: block; overflow: visible; }
.apl-map .apl-none { position: absolute; inset: 0; display: grid; place-items: center; font-size: var(--t-scr-line); color: var(--muted); }
.apl-edge { fill: none; stroke: var(--muted); stroke-opacity: .55; stroke-width: 1.5px; stroke-linejoin: miter; }
.apl-name { fill: var(--text); font-family: var(--font); font-weight: 400; }
.apl-val { fill: var(--text); font-family: var(--font); font-weight: 250; letter-spacing: -0.05em; font-variant-numeric: tabular-nums; }
.apl-val.raised { fill: var(--raised); } .apl-val.high { fill: var(--alert); }
.apl-val .u { fill: var(--muted); letter-spacing: 0; }
.apl-open { stroke: var(--out); stroke-width: 8px; stroke-linecap: round; }
.apl-ic { fill: none; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.apl-ic.plant, .apl-ic.light { stroke: var(--tungsten); } .apl-ic.music { stroke: var(--text); }
.apl-side { display: flex; flex-direction: column; gap: var(--gap); min-height: 0; }
.apl[data-orient="portrait"] .apl-side { flex-direction: row; height: 200px; }
.apl-todo { flex: none; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); padding: 20px 22px; min-width: 0; }
.apl[data-orient="portrait"] .apl-todo { flex: 1; }
.apl-todo h3 { margin: 0; font-size: var(--t-scr-line); font-weight: 400; color: var(--muted); }
.apl-todo .it { display: flex; align-items: center; gap: 12px; font-size: var(--t-scr-line); line-height: 1.2; margin-top: 14px; }
.apl-todo .it svg { width: 1.3em; height: 1.3em; flex: none; }
.apl-todo .it.high { color: var(--alert); } .apl-todo .it.plant { color: var(--tungsten); } .apl-todo .it.open { color: var(--out); }
.apl-todo .calm { font-size: var(--t-scr-line); color: var(--faint); margin-top: 14px; }
.apl-out { flex: 1; min-height: 0; display: block; }
`;

const ICON = {
  plant: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
  open: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h8"/>',
  high: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  light: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
};
const svgIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

// The plan document given inline (`floorplan.config.plan`, the harness), or null.
export function planDocOf(config) {
  const plan = config?.floorplan?.config?.plan;
  return plan && typeof plan === "object" && plan.schema === SCHEMA && Array.isArray(plan.floors) ? plan : null;
}

// The plan of the `floorplan` dashboard, as floorplan-card reads it: the first floorplan card's
// `plan`. A plan read is kept for ten minutes, so Ambient's turns do not read it each time; null when
// there is none.
const PLAN_AGE = 10 * 60 * 1000;
let PLAN = null;
export const clearPlan = () => { PLAN = null; };
export function loadPlan(hass, now = Date.now()) {
  if (PLAN && now - PLAN.at < PLAN_AGE) return PLAN.promise;
  if (typeof hass?.callWS !== "function") return Promise.resolve(null);
  const promise = Promise.resolve().then(() => hass.callWS({ type: "lovelace/config", url_path: "floorplan" })).then((cfg) => {
    for (const view of cfg?.views ?? []) for (const card of view?.cards ?? []) {
      if (card?.type === CARD_TYPE) return planDocOf({ floorplan: { config: card } });
    }
    return null;
  }, () => null);
  const entry = { at: now, promise };
  PLAN = entry;
  // A failed or empty read is not kept (Home Assistant restarting, the plan not drawn yet): the next
  // mount reads again.
  promise.then((d) => { if (!d && PLAN === entry) PLAN = null; });
  return promise;
}

// The home's floor (`floorplan.config.floor`, else the first): its rooms, with an area or not (a room
// without one is drawn plain), and its windows.
function floorOf(doc, floorId) {
  const floors = doc?.floors ?? [];
  const floor = (floorId != null && floors.find((f) => f?.floor_id === floorId)) || floors[0];
  const rooms = (floor?.rooms ?? []).filter((r) => Array.isArray(r?.polygon) && r.polygon.length >= 3);
  const windows = (floor?.openings ?? []).filter((o) => o?.kind === "window" && Array.isArray(o.at) && o.at.every(Number.isFinite));
  return { rooms, windows };
}
const areasOf = (rooms) => rooms.map((r) => r.area_id).filter(Boolean);

// Whether a window with its own sensor is open (as floorplan's openingState): a binary sensor on, a
// cover open or opening; null when it has none or the sensor gives no answer.
function windowOpen(o, hass) {
  if (!o.entity) return null;
  const s = hass?.states?.[o.entity];
  if (o.entity.startsWith("binary_sensor.") && (s?.state === "on" || s?.state === "off")) return s.state === "on";
  if (o.entity.startsWith("cover.")) {
    const pos = Number(s?.attributes?.current_position);
    if (s?.state === "open" || s?.state === "opening" || (Number.isFinite(pos) && pos > 0)) return true;
    if (s?.state === "closed" || s?.state === "closing") return false;
  }
  return null;
}

// The edge of a polygon nearest a point: [a, b].
function nearestEdge(points, [x, y]) {
  let best = null;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    const d = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
    if (!best || d < best.d) best = { d, a, b };
  }
  return [best.a, best.b];
}
const longestEdge = (points) => points.map((a, i) => [a, points[(i + 1) % points.length]])
  .reduce((m, e) => (Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]) > Math.hypot(m[1][0] - m[0][0], m[1][1] - m[0][1]) ? e : m));

// A bar of `len` px along the edge a→b, centred on c.
function bar([a, b], [cx, cy], len) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, h = Math.min(len, l) / 2;
  const r = (v) => Math.round(v * 10) / 10;
  return `<line class="apl-open" x1="${r(cx - ux * h)}" y1="${r(cy - uy * h)}" x2="${r(cx + ux * h)}" y2="${r(cy + uy * h)}"/>`;
}

// A room's corner glow: CO₂ past a limit (as Air's tiles), else a light on (tungsten), else its
// temperature's tint (as Climate's tiles).
function glowOf(s) {
  if (s.co2) return levelTint(s.co2, 0.2);
  if (s.light) return "color-mix(in oklab, var(--tungsten) 24%, transparent)";
  return tint(s.temp ?? null, 0.16);
}

// The plan's SVG for w × h: each room's walls, its glow, its open windows, its name, value and marks.
// `sizes`: the type sizes in px (the page reads them from the tokens).
export function planSvg(doc, states, w, h, { floor = null, hass = null, sizes = SIZES } = {}) {
  const { rooms, windows } = floorOf(doc, floor);
  if (!rooms.length || w <= 0 || h <= 0) return "";
  const z = { ...SIZES, ...sizes };
  const angle = dominantAngle(rooms);
  const { rooms: placed, scale, project } = fit(straighten(rooms, angle), w, h, EDGE);
  const turn = turnBy(angle);
  const r1 = (v) => Math.round(v * 10) / 10;
  let defs = "", tiles = "", marks = "", labels = "";
  placed.forEach((room, i) => {
    const s = room.area_id ? states.get(room.area_id) ?? {} : {};
    const d = `M${room.points.map((p) => `${r1(p[0])},${r1(p[1])}`).join(" L")} Z`;
    const xs = room.points.map((p) => p[0]), ys = room.points.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const lb = room.labelBox;
    // The glow fades out in its own colour: SVG fades to "transparent" through black, a grey haze on a light ground.
    const glow = glowOf(s);
    // The glow from the label box's top-left corner, as Climate's tiles' from theirs (85 % × 75 %, gone at 70 %).
    defs += `<radialGradient id="apl-g${i}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${r1(lb.x)} ${r1(lb.y)}) scale(${r1(Math.max(1, 0.85 * bw))} ${r1(Math.max(1, 0.75 * bh))})">`
      + `<stop offset="0" style="stop-color: ${glow}"/><stop offset="0.7" style="stop-color: ${glow}; stop-opacity: 0"/></radialGradient>`;
    const cls = ["apl-rm", s.light && "light", s.co2].filter(Boolean).join(" ");
    tiles += `<g class="${cls}"${room.area_id ? ` data-area="${esc(room.area_id)}"` : ""}><path class="apl-tile" d="${d}" style="fill: url(#apl-g${i})"/>`
      + `<path class="apl-edge" d="${d}"/></g>`;
    if (!room.area_id) return;
    // A window with its own sensor shows by that sensor; one without, by the area's open sensors.
    const own = windows.filter((o) => (o.rooms ?? [o.room]).includes(room.area_id));
    const open = own.filter((o) => windowOpen(o, hass) ?? (o.entity ? false : s.open));
    const width = (o) => Math.max(40, (Number.isFinite(o.width) ? o.width : 1) * scale);
    marks += open.map((o) => { const c = project(turn(o.at)); return bar(nearestEdge(room.points, c), c, width(o)); }).join("");
    if (s.open && !own.length) { const e = longestEdge(room.points); marks += bar(e, [(e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2], 60); }
    // The type of tile-curve.js's tiles: the name top-left, the value under it; padding 22 (16 in a
    // smaller room: rooms are smaller than Climate's tiles), the name at most 13 % of the width, the
    // value at most what the width and the height under the name leave. A wide, low room (a kitchen
    // strip) puts its value on the name's line, right; a narrow one (a hall's arm) shows its value only.
    const pad = lb.w < 300 || lb.h < 200 ? 16 : 22;
    const name = Math.max(z.min, Math.min(z.name, 0.13 * lb.w));
    const chars = String(s.name ?? room.area_id).length;
    const nameW = 0.56 * name * chars;
    const stacked = Math.min(z.value, (lb.w - 2 * pad - 8) / 2.5, lb.h - (2 * pad + 1.2 * name + 6));
    // On one line the name may go down to the smallest type, to leave the value room.
    // (the name about 0.56 em a letter, the value about 1.6 × the name and 2.5 em wide).
    const nameIn = Math.max(z.min * 0.9, Math.min(name, 0.6 * (lb.h - 16), (lb.w - 2 * pad - 16) / (0.56 * chars + 4)));
    const inline = Math.min(z.value, lb.h - 16, (lb.w - 2 * pad - 0.56 * nameIn * chars - 16) / 2.5);
    const alone = Math.min(z.value, (lb.w - 20) / 2.5, lb.h - 20);
    const hasT = s.temp != null, least = z.min * 1.2;
    const wide = lb.w >= 2 * pad + Math.min(nameW, 4 * name);
    const layout = wide && hasT && inline > Math.max(stacked * 1.25, z.min * 1.1) && lb.h >= 1.2 * nameIn + 16 ? "inline"
      : wide && lb.h >= 2 * pad + 1.2 * name ? (hasT && stacked >= least ? "stacked" : "name")
      : hasT && alone >= least ? "alone" : "none";
    const named = layout === "stacked" || layout === "inline" || layout === "name";
    const marksOf = [s.plant && "plant", s.music && "music", s.light && s.co2 && "light"].filter(Boolean);
    const x0 = lb.x + pad + 4;
    const lvl = s.co2 ? ` ${s.co2}` : "";
    const val = (x, y, v, anchor = "") => `<text class="apl-val${lvl}" x="${r1(x)}" y="${r1(y)}"${anchor} style="font-size: ${r1(v)}px">`
      + `${esc(s.temp.toFixed(1))}<tspan class="u" dy="${r1(-0.4 * v)}" style="font-size: ${r1(0.42 * v)}px">°</tspan></text>`;
    const nm = layout === "inline" ? nameIn : name;
    if (named) labels += `<text class="apl-name" x="${r1(x0)}" y="${r1(layout === "inline" ? lb.y + lb.h / 2 + 0.36 * nm : lb.y + pad + 0.92 * nm)}" style="font-size: ${r1(nm)}px">${esc(s.name ?? room.area_id)}</text>`;
    if (layout === "stacked") labels += val(x0 - 2, lb.y + pad + 1.2 * name + 6 + 0.74 * stacked, stacked);
    if (layout === "inline") labels += val(lb.x + lb.w - pad - 0.2 * inline, lb.y + lb.h / 2 + 0.37 * inline, inline, ' text-anchor="end"');
    if (layout === "alone") labels += val(lb.x + lb.w / 2, lb.y + lb.h / 2 + 0.37 * alone, alone, ' text-anchor="middle"');
    // The marks: in the room's bottom-right corner (clear of a long name and of the value), or in the
    // middle of a small room; never bigger than it.
    const icon = Math.floor(Math.min(named ? name * 1.15 : 48, 0.4 * Math.min(lb.w, lb.h),
      (lb.w * 0.8 - 12 * Math.max(0, marksOf.length - 1)) / Math.max(1, marksOf.length)));
    // Where the row of marks starts: bottom right; before the value in a low room; under the value in
    // a narrow one; in the middle of a room with no text.
    const rowW = marksOf.length * icon + (marksOf.length - 1) * 10;
    const at = {
      stacked: [lb.x + lb.w - pad - rowW, lb.y + lb.h - pad - icon], name: [lb.x + lb.w - pad - rowW, lb.y + lb.h - pad - icon],
      inline: [lb.x + lb.w - pad - 2.4 * inline - 12 - rowW, lb.y + lb.h / 2 - icon / 2],
      alone: [lb.x + lb.w / 2 - rowW / 2, lb.y + lb.h / 2 + 0.45 * alone + 8],
      none: [lb.x + lb.w / 2 - rowW / 2, lb.y + lb.h / 2 - icon / 2],
    }[layout];
    if (icon >= 12) marksOf.forEach((k, j) => {
      labels += `<svg class="apl-ic ${k}" x="${r1(at[0] + j * (icon + 10))}" y="${r1(at[1])}" width="${icon}" height="${icon}" viewBox="0 0 24 24">${ICON[k]}</svg>`;
    });
  });
  return `<defs>${defs}</defs>${tiles}${marks}${labels}`;
}

// "Needs doing", in words, from Ramka's own sources: [{kind: high | open | plant, text}], the air
// first, then the windows, then the plants. One plant is named; several make one line ("Look after
// 3 plants"): the drops on the plan say where, and a home with many plants would fill the list.
export function todoOf(ctx) {
  const cfg = ctx.config ?? {};
  const items = [];
  const limits = limitsOf(ctx, cfg.air_limits);
  for (const r of cfg.rooms ?? []) {
    if (!r.co2) continue;
    if (co2Level(numberOf(ctx.state(r.co2)), limits) === "high") items.push({ kind: "high", text: ctx.t("ng.ambient.plan.air_room", { room: r.name || r.id }) });
  }
  for (const it of cfg.status?.items ?? []) {
    if (!String(it.entity).startsWith("binary_sensor.")) continue;
    const s = ctx.state(it.entity);
    if (s.value === "on" && OPEN_CLASSES.has(s.attrs?.device_class)) items.push({ kind: "open", text: ctx.t("ng.ambient.plan.open", { name: it.name || s.attrs?.friendly_name || it.entity }) });
  }
  const plants = cfg.plants ? plantRowsOf(ctx).filter((x) => x.r.state === "need") : [];
  if (plants.length === 1) items.push({ kind: "plant", text: ctx.t("ng.ambient.plan.water_plant", { name: plantName(ctx.hass, plants[0].p, plants[0].r.a) }) });
  else if (plants.length > 1) items.push({ kind: "plant", text: ctx.t("ng.ambient.plan.plants", { count: plants.length }) });
  return items;
}

// The type sizes from the tokens on screen (the far scale's), SIZES where one cannot be read.
function sizesOf(el) {
  const cs = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
  const px = (name, d) => { const v = parseFloat(cs?.getPropertyValue(name)); return Number.isFinite(v) ? v : d; };
  return { name: px("--t-scr-name", SIZES.name),
    value: px("--v-scr-temp", SIZES.value), min: px("--t-scr-min", SIZES.min) };
}

const statusIds = (cfg) => (cfg.status?.items ?? []).map((i) => i.entity).filter((id) => String(id).startsWith("binary_sensor."));
const plantNeedsOf = (ctx) => new Set(ctx.config?.plants ? plantRowsOf(ctx).filter((x) => x.r.state === "need").map((x) => x.p.entity) : []);

export const AMBIENT_PLAN = {
  available: (ctx) => !!ctx.config?.floorplan?.config?.type,
  title: (ctx) => ctx.t("ng.rail.plan"),
  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "apl";
    root.dataset.go = "controls";
    root.innerHTML = `<div class="apl-map"><svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true"></svg></div><div class="apl-side"><div class="apl-todo"></div><div class="apl-out"></div></div>`;
    host.append(style, root);
    const map = root.querySelector(".apl-map");
    const svg = map.querySelector("svg");
    const todo = root.querySelector(".apl-todo");
    const config = ctx.config ?? {};
    const out = sky.mount(root.querySelector(".apl-out"), ctx, { far: true, weather: config.weather, outside: config.climate?.outside?.temperature });
    // undefined: still loading; null: no plan.
    let doc = planDocOf(config) ?? undefined;
    let gone = false;
    const floorId = config.floorplan?.config?.floor ?? null;
    const plan = () => floorOf(doc, floorId);
    const areas = () => areasOf(plan().rooms);

    function drawPlan() {
      map.querySelector(".apl-none")?.remove();
      if (doc === undefined) { svg.innerHTML = ""; return; }
      const w = svg.clientWidth, h = svg.clientHeight;
      const body = doc ? planSvg(doc, roomStates(ctx, areas(), { plantNeeds: plantNeedsOf(ctx) }), w, h, { floor: floorId, hass: ctx.hass, sizes: sizesOf(root) }) : "";
      if (!body && (!doc || !plan().rooms.length)) {
        svg.innerHTML = "";
        map.insertAdjacentHTML("beforeend", `<div class="apl-none">${esc(ctx.t("ng.ambient.plan.no_plan"))}</div>`);
        return;
      }
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.innerHTML = body;
    }
    function draw() {
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      const items = todoOf(ctx);
      todo.innerHTML = `<h3>${esc(ctx.t("ng.ambient.plan.needs"))}</h3>` + (items.length
        ? items.slice(0, 4).map((x) => `<div class="it ${x.kind}">${svgIcon(x.kind)}<span>${esc(x.text)}</span></div>`).join("")
        : `<div class="calm">${esc(ctx.t("ng.ambient.plan.nothing"))}</div>`);
      drawPlan();
    }

    if (doc === undefined) loadPlan(ctx.hass).then((d) => { if (gone) return; doc = d; drawPlan(); });
    const unobserve = onResize(svg, drawPlan);
    draw();
    return {
      update(c) { ctx = c; out.update(c); draw(); },
      destroy() { gone = true; unobserve(); out.destroy(); host.replaceChildren(); },
      get entities() {
        const cfg = ctx.config ?? {};
        return [...(cfg.rooms ?? []).map((r) => r.co2), ...statusIds(cfg),
          ...(cfg.plants ? plantRowsOf(ctx).map((x) => x.p.entity) : []), ...(doc ? [...entitiesOf(ctx, areas()), ...plan().windows.map((o) => o.entity)] : []),
          ...(out.entities ?? [])].filter(Boolean);
      },
    };
  },
};

registerPage("ambient-plan", AMBIENT_PLAN);
