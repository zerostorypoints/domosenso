// Ambient's Plan screen (`ambient-plan`, the rotation's `plan`; design v15 F-A): the home's floor
// plan as the home's state, read from across the room. The plan is the floorplan component's (the
// `floorplan` dashboard's card config, as floorplan-card reads it); this screen only draws it.
//
// Each room of the plan (one floor: the one with the screen's room, else the first): its name, its
// temperature large; a warm glow by the level of a light that is on; a coral outline and the CO₂
// where the air is past the high limit; a note where the player plays; a drop where a plant needs
// something; a blue mark where a window or door is open. A room is matched by Home Assistant's area:
// the area of each entity (its own, else its device's) against the plan room's `area_id`, so Ramka's
// room ids need not equal the plan's. A plant without an area falls back to the area named as its
// room; a player without one plays in the screen's room. Beside the plan: "Needs doing" in words (only what needs doing)
// and the Outside card. Calm when all is well: grey plan, white numbers.
//
// Registered only with `floorplan` in the config; with no plan on the dashboard (or no room in it)
// the screen is skipped by the rotation after its first read. A tap opens Controls (the Plan view).
import { registerPage } from "../shell/pages.js";
import { esc, value, numberOf, limitsOf, co2Level } from "../widgets/base.js";
import { el, size } from "../widgets/chart.js";
import * as sky from "../widgets/sky.js";
import { rowsOf as plantRowsOf } from "./plants.js";
import { plantName, plantRoom } from "../../lib/plants.js";

const URL_PATH = "floorplan";
const CARD_TYPE = "custom:floorplan-card";
const PLAN_AGE = 30 * 60 * 1000;
const OPEN_CLASSES = new Set(["window", "door", "opening", "garage_door"]);

const CSS = `
.apl { position: relative; height: 100%; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(220px, 24%, 280px); gap: var(--gap); cursor: pointer;
  color: var(--text); font-family: var(--font); font-variant-numeric: tabular-nums; }
.apl[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.apl-map { position: relative; min-width: 0; min-height: 0; }
.apl-map svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.apl-map .rm { fill: color-mix(in oklab, var(--text) 3.5%, transparent); stroke: color-mix(in oklab, var(--text) 16%, transparent); stroke-width: 3; stroke-linejoin: round; }
.apl-map .rm.high { stroke: var(--alert); stroke-width: 4; }
.apl-map text { font-family: var(--font); fill: var(--text); }
.apl-map .nm { fill: var(--muted); }
.apl-map .co2 { fill: var(--alert); }
.apl-map .ic { color: var(--text); }
.apl-map .ic.plant { color: var(--tungsten); }
.apl-map .ic.open { color: var(--out); }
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
.apl[data-orient="portrait"] .apl-out { flex: 1; }
`;

const ICON = {
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  plant: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
  open: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h8"/>',
  high: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
};
const svgIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

// The plan of the floorplan dashboard's card config, or null (as floorplan-card's extract).
export function extractPlan(config) {
  for (const view of config?.views || []) {
    for (const card of view?.cards || []) {
      if (card?.type === CARD_TYPE) return card.plan && typeof card.plan === "object" ? card.plan : null;
    }
  }
  return null;
}

// The area of an entity: its own, else its device's (Home Assistant's registries on hass).
export function areaOf(hass, id) {
  const e = hass?.entities?.[id];
  if (!e) return null;
  return e.area_id || hass?.devices?.[e.device_id]?.area_id || null;
}

// The area whose name is `name` (case and spaces aside), or null: a plant's room label ("Living
// room") for a plant entity the registry places nowhere.
export function areaNamed(hass, name) {
  const want = String(name ?? "").trim().toLowerCase();
  if (!want) return null;
  for (const [id, a] of Object.entries(hass?.areas ?? {})) if (String(a?.name ?? "").trim().toLowerCase() === want) return id;
  return null;
}

// The floor to draw: the one with the screen's room (by area), else the first with rooms.
export function floorOf(plan, room) {
  const floors = (plan?.floors ?? []).filter((f) => (f.rooms ?? []).some((r) => Array.isArray(r.polygon) && r.polygon.length > 2));
  return floors.find((f) => f.rooms.some((r) => r.area_id && r.area_id === room)) ?? floors[0] ?? null;
}

// What each plan room shows, by area: {area: {t, co2, level, light, music, plants: [names], open}}.
export function statesByArea(ctx, now = new Date()) {
  const hass = ctx.hass, cfg = ctx.config ?? {};
  const out = {};
  const at = (area) => (out[area] ??= { t: null, co2: null, level: null, light: 0, music: false, plants: [], open: false });
  const limits = limitsOf(ctx, cfg.air_limits);
  for (const r of cfg.rooms ?? []) {
    const ta = r.temperature && areaOf(hass, r.temperature);
    if (ta && at(ta).t == null) at(ta).t = numberOf(ctx.state(r.temperature));
    const ca = r.co2 && areaOf(hass, r.co2);
    if (ca) { const v = numberOf(ctx.state(r.co2)); if (v != null) { at(ca).co2 = v; at(ca).level = co2Level(v, limits); } }
  }
  for (const l of cfg.lights ?? []) {
    const a = areaOf(hass, l.entity), s = ctx.state(l.entity);
    if (!a || s.value !== "on") continue;
    const b = Number(s.attrs?.brightness);
    at(a).light = Math.max(at(a).light, Number.isFinite(b) ? b / 255 : 1);
  }
  const player = cfg.media?.player;
  // A player the registry places nowhere plays in the screen's room (the Ramka's own player).
  if (player && ctx.state(player).value === "playing") { const a = areaOf(hass, player) || cfg.screen?.room; if (a) at(a).music = true; }
  if (cfg.plants) {
    for (const { p, r } of plantRowsOf(ctx)) {
      if (r.state !== "need") continue;
      const a = areaOf(hass, p.entity) || areaNamed(hass, plantRoom(hass, p));
      if (a) at(a).plants.push(plantName(hass, p, r.a));
    }
  }
  for (const it of cfg.status?.items ?? []) {
    if (!String(it.entity).startsWith("binary_sensor.")) continue;
    const s = ctx.state(it.entity);
    if (s.value !== "on" || !OPEN_CLASSES.has(s.attrs?.device_class)) continue;
    const a = areaOf(hass, it.entity);
    if (a) at(a).open = true;
  }
  return out;
}

// "Needs doing", in words: the air, the plants, the open windows; [{kind, text}].
export function todoOf(ctx, plan, states) {
  const name = (area) => areaName(ctx, area);
  const items = [];
  for (const room of plan ?? []) {
    const s = states[room.area_id];
    if (!s) continue;
    if (s.level === "high") items.push({ kind: "high", text: ctx.t("ng.ambient.plan.air_room", { room: name(room.area_id) }) });
  }
  for (const room of plan ?? []) for (const n of states[room.area_id]?.plants ?? []) items.push({ kind: "plant", text: ctx.t("ng.ambient.plan.water_plant", { name: n }) });
  for (const room of plan ?? []) if (states[room.area_id]?.open) items.push({ kind: "open", text: ctx.t("ng.ambient.plan.open", { room: name(room.area_id) }) });
  return items;
}

const areaName = (ctx, area) => ctx.hass?.areas?.[area]?.name || String(area ?? "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// The plan as last read, per config; null until read, false when there is none.
const PLAN = new WeakMap();
async function readPlan(ctx, config) {
  const hit = PLAN.get(config);
  const now = Date.now();
  if (hit && (hit.pending || now - hit.at < PLAN_AGE)) return hit.pending ?? hit.plan;
  if (typeof ctx.hass?.callWS !== "function") return null;
  const entry = { at: now, plan: hit?.plan ?? null, pending: null };
  entry.pending = ctx.hass.callWS({ type: "lovelace/config", url_path: URL_PATH }).then(
    (c) => extractPlan(c) ?? false, () => false,
  ).then((p) => { entry.plan = p; entry.pending = null; return p; });
  PLAN.set(config, entry);
  return entry.pending;
}

function bbox(poly) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

// The rooms drawn into the SVG (W × H pixels), fitted with a margin; one pass, no state.
export function drawPlan(svg, ctx, floor, states) {
  svg.replaceChildren();
  const [W, H] = size(svg);
  const rooms = (floor?.rooms ?? []).filter((r) => Array.isArray(r.polygon) && r.polygon.length > 2);
  if (!W || !H || !rooms.length) return false;
  const all = bbox(rooms.flatMap((r) => r.polygon));
  const pad = 4;
  const k = Math.min((W - 2 * pad) / (all.x1 - all.x0 || 1), (H - 2 * pad) / (all.y1 - all.y0 || 1));
  const ox = (W - k * (all.x1 - all.x0)) / 2, oy = (H - k * (all.y1 - all.y0)) / 2;
  const P = ([x, y]) => [ox + k * (x - all.x0), oy + k * (y - all.y0)];
  const defs = el("defs");
  const grad = el("radialGradient", { id: "apl-lamp", cx: ".5", cy: ".5", r: ".6" });
  grad.append(el("stop", { offset: "0", "stop-color": "var(--tungsten)", "stop-opacity": ".55" }), el("stop", { offset: "1", "stop-color": "var(--tungsten)", "stop-opacity": "0" }));
  defs.append(grad);
  svg.append(defs);
  rooms.forEach((room, i) => {
    const pts = room.polygon.map(P);
    const d = `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")}Z`;
    const b = bbox(pts), w = b.x1 - b.x0, h = b.y1 - b.y0, cx = b.x0 + w / 2, cy = b.y0 + h / 2;
    const s = states[room.area_id] ?? {};
    const g = el("g", { "data-area": room.area_id ?? "" });
    g.append(el("path", { class: "rm", d }));
    if (s.light > 0) {
      const clip = el("clipPath", { id: `apl-c${i}` });
      clip.append(el("path", { d }));
      defs.append(clip);
      const f = 0.6 + s.light * 0.6;
      g.append(el("ellipse", { cx: cx.toFixed(1), cy: cy.toFixed(1), rx: (w * 0.6 * f).toFixed(1), ry: (h * 0.6 * f).toFixed(1), fill: "url(#apl-lamp)", "clip-path": `url(#apl-c${i})`, class: "lamp" }));
    }
    if (s.level === "high") g.append(el("path", { class: "rm high", d, fill: "none" }));
    const small = Math.min(w, h) < 120;
    const name = el("text", { class: "nm", x: (b.x0 + 16).toFixed(1), y: (b.y0 + 32).toFixed(1), "font-size": small ? 18 : 22 }, areaName(ctx, room.area_id));
    g.append(name);
    if (s.t != null && w > 70 && h > 60) {
      const fs = Math.max(26, Math.min(64, h * 0.32, w / 4.2));
      g.append(el("text", { class: "t", x: cx.toFixed(1), y: (cy + fs * 0.35).toFixed(1), "text-anchor": "middle", "font-size": fs.toFixed(0), "font-weight": "250", "letter-spacing": "-1.5" }, `${value(s.t, 1)}°`));
      if (s.level === "high" && s.co2 != null && h > 110) g.append(el("text", { class: "co2", x: cx.toFixed(1), y: (cy + fs * 0.35 + 34).toFixed(1), "text-anchor": "middle", "font-size": 24 }, `CO₂ ${value(s.co2, 0)}`));
    }
    const icons = [s.music && "music", s.plants?.length && "plant", s.open && "open"].filter(Boolean);
    icons.forEach((kind, j) => {
      const x = b.x1 - 42 - j * 38, y = b.y0 + 12;
      const ic = el("g", { class: `ic ${kind}`, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(1.35)` });
      ic.innerHTML = `<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[kind]}</g>`;
      g.append(ic);
    });
    svg.append(g);
  });
  return true;
}

export const AMBIENT_PLAN = {
  available: (ctx) => !!ctx.config?.floorplan && PLAN.get(ctx.config)?.plan !== false,
  title: (ctx) => ctx.t("ng.rail.plan"),
  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "apl";
    root.dataset.go = "controls";
    root.innerHTML = `<div class="apl-map"><svg role="img"></svg></div><div class="apl-side"><div class="apl-todo"></div><div class="apl-out"></div></div>`;
    host.append(style, root);
    const svg = root.querySelector(".apl-map svg");
    const todo = root.querySelector(".apl-todo");
    const config = ctx.config ?? {};
    const out = sky.mount(root.querySelector(".apl-out"), ctx, { far: true, weather: config.weather, outside: config.climate?.outside?.temperature });
    let plan = PLAN.get(config)?.plan ?? null, alive = true, last = null;

    function draw() {
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      const floor = plan ? floorOf(plan, config.screen?.room) : null;
      const states = statesByArea(ctx);
      const key = JSON.stringify([floor ? 1 : 0, states, ctx.size?.w, ctx.size?.h]);
      if (key !== last) {
        last = key;
        if (floor) drawPlan(svg, ctx, floor, states);
        svg.setAttribute("aria-label", ctx.t("ng.rail.plan"));
      }
      const items = floor ? todoOf(ctx, floor.rooms, states) : [];
      todo.innerHTML = `<h3>${esc(ctx.t("ng.ambient.plan.needs"))}</h3>` + (items.length
        ? items.slice(0, 4).map((x) => `<div class="it ${x.kind}">${svgIcon(x.kind)}<span>${esc(x.text)}</span></div>`).join("")
        : `<div class="calm">${esc(ctx.t("ng.ambient.plan.nothing"))}</div>`);
    }

    readPlan(ctx, config).then((p) => { if (!alive) return; plan = p || null; last = null; draw(); });
    draw();
    return {
      update(c) { ctx = c; out.update(c); draw(); },
      destroy() { alive = false; out.destroy(); host.replaceChildren(); },
      get entities() {
        const cfg = ctx.config ?? {};
        return [...(cfg.rooms ?? []).flatMap((r) => [r.temperature, r.co2]), ...(cfg.lights ?? []).map((l) => l.entity), cfg.media?.player,
          ...(cfg.status?.items ?? []).map((i) => i.entity).filter((id) => String(id).startsWith("binary_sensor.")),
          ...(cfg.plants ? plantRowsOf(ctx).map((x) => x.p.entity) : []), ...(out.entities ?? [])].filter(Boolean);
      },
    };
  },
};

registerPage("ambient-plan", AMBIENT_PLAN);
