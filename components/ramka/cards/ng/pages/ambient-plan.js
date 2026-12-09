// Ambient's Plan screen (`ambient-plan`, the rotation's `plan`; design v15 F-A): the home's floor
// plan read from across the room. The plan is the floorplan component's own card (floorplan-card,
// the plan the home keeps in Home Assistant), hosted as Controls' Plan view hosts it: this screen
// draws no plan of its own. The card shows its rooms with their readings and the climate, light,
// plants, media and security layers at once, for looking only: no Edit, no zoom, no layer chips,
// no tooltips.
//
// Beside it, Ramka's own: "Needs doing" in words (a room's CO₂ past the high limit, a plant that
// needs something, a window or door of the Status page that is open; only what needs doing) and the
// Outside card. Registered only with `floorplan` in the config; without floorplan-card installed
// the plan's place says so (shell/hosted.js). A tap opens Controls.
import { registerPage } from "../shell/pages.js";
import { mountHosted } from "../shell/hosted.js";
import { esc, numberOf, limitsOf, co2Level } from "../widgets/base.js";
import * as sky from "../widgets/sky.js";
import { rowsOf as plantRowsOf } from "./plants.js";
import { plantName } from "../../lib/plants.js";

// What the hosted card shows: every layer the plan's state reads from, at once, for looking only.
export const LAYERS = ["climate", "light", "plants", "media", "security"];
const OPEN_CLASSES = new Set(["window", "door", "opening", "garage_door"]);

const CSS = `
.apl { position: relative; height: 100%; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(220px, 24%, 280px); gap: var(--gap); cursor: pointer;
  color: var(--text); font-family: var(--font); }
.apl[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.apl-map { position: relative; min-width: 0; min-height: 0; display: flex; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); overflow: hidden; }
.apl-map > * { flex: 1; min-width: 0; min-height: 0; }
.apl-map .hosted-empty { flex: none; margin: auto; font-size: var(--t-scr-line); color: var(--muted); }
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
};
const svgIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

// The hosted card's config: the home's floorplan-card config, for looking only, every layer at once.
export function planCardConfig(config) {
  const base = { ...(config?.floorplan?.config ?? {}) };
  delete base.layer_choice;
  return { ...base, type: base.type || "custom:floorplan-card", edit: false, zoom: false, chips: false, tap_tips: false, fill: false, layers: LAYERS };
}

// "Needs doing", in words, from Ramka's own sources: [{kind: high | plant | open, text}].
export function todoOf(ctx) {
  const cfg = ctx.config ?? {};
  const items = [];
  const limits = limitsOf(ctx, cfg.air_limits);
  for (const r of cfg.rooms ?? []) {
    if (!r.co2) continue;
    if (co2Level(numberOf(ctx.state(r.co2)), limits) === "high") items.push({ kind: "high", text: ctx.t("ng.ambient.plan.air_room", { room: r.name || r.id }) });
  }
  if (cfg.plants) {
    for (const { p, r } of plantRowsOf(ctx)) if (r.state === "need") items.push({ kind: "plant", text: ctx.t("ng.ambient.plan.water_plant", { name: plantName(ctx.hass, p, r.a) }) });
  }
  for (const it of cfg.status?.items ?? []) {
    if (!String(it.entity).startsWith("binary_sensor.")) continue;
    const s = ctx.state(it.entity);
    if (s.value === "on" && OPEN_CLASSES.has(s.attrs?.device_class)) items.push({ kind: "open", text: ctx.t("ng.ambient.plan.open", { name: it.name || s.attrs?.friendly_name || it.entity }) });
  }
  return items;
}

const statusIds = (cfg) => (cfg.status?.items ?? []).map((i) => i.entity).filter((id) => String(id).startsWith("binary_sensor."));

export const AMBIENT_PLAN = {
  available: (ctx) => !!ctx.config?.floorplan?.config?.type,
  title: (ctx) => ctx.t("ng.rail.plan"),
  // How long the plan waits for floorplan-card's element before it says the card is not installed.
  planWaitMs: 3000,
  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "apl";
    root.dataset.go = "controls";
    root.innerHTML = `<div class="apl-map"></div><div class="apl-side"><div class="apl-todo"></div><div class="apl-out"></div></div>`;
    host.append(style, root);
    const todo = root.querySelector(".apl-todo");
    const config = ctx.config ?? {};
    const card = planCardConfig(config);
    const hosted = mountHosted(root.querySelector(".apl-map"), card.type, card, ctx.hass, { empty: ctx.t("ng.controls.plan_missing"), wait: AMBIENT_PLAN.planWaitMs });
    const out = sky.mount(root.querySelector(".apl-out"), ctx, { far: true, weather: config.weather, outside: config.climate?.outside?.temperature });

    function draw() {
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      const items = todoOf(ctx);
      todo.innerHTML = `<h3>${esc(ctx.t("ng.ambient.plan.needs"))}</h3>` + (items.length
        ? items.slice(0, 4).map((x) => `<div class="it ${x.kind}">${svgIcon(x.kind)}<span>${esc(x.text)}</span></div>`).join("")
        : `<div class="calm">${esc(ctx.t("ng.ambient.plan.nothing"))}</div>`);
    }

    draw();
    return {
      update(c) { ctx = c; out.update(c); draw(); },
      // The hosted card gets every hass directly (as on Controls' Plan view).
      onHass(h) { hosted.update(h); },
      destroy() { hosted.destroy(); out.destroy(); host.replaceChildren(); },
      get entities() {
        const cfg = ctx.config ?? {};
        return [...(cfg.rooms ?? []).map((r) => r.co2), ...statusIds(cfg),
          ...(cfg.plants ? plantRowsOf(ctx).map((x) => x.p.entity) : []), ...(out.entities ?? [])].filter(Boolean);
      },
    };
  },
};

registerPage("ambient-plan", AMBIENT_PLAN);
