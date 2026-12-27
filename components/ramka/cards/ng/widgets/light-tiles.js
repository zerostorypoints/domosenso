// Light (and blind) tiles: one tile per device the screen shows, its brightness as a bar along the
// bottom, a lit tile tinted tungsten. A tap on a tile calls one service: light.toggle, or cover.toggle
// for a blind; a tile whose device is not reachable is dashed and does nothing. Controls adds
// "All lights off" (the home's scene when it has one, else light.turn_off on the lights shown).
// Home (`compact`) puts the room's lights and blinds in three columns under "Lights and blinds".
//
//   opts: { items: [{entity, label, kind: "light" | "cover"}], title?, compact?: bool,
//           all_off?: scene id | true }
import { attach, esc, header, shownDevices, hiddenHelper, callService, CONTROL_CSS } from "./base.js";
import { morph } from "./morph.js";
import { icon } from "../shell/icons.js";

const CSS = `${CONTROL_CSS}
.ltiles { flex: 1; display: grid; grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: 10px; margin-top: 14px; min-height: 0; }
.lt { position: relative; overflow: hidden; border: 0; border-radius: 18px; background: var(--chip); text-align: left; padding: 14px 16px; cursor: pointer;
  display: flex; flex-direction: column; min-width: 0; min-height: 64px; }
.lt svg.i { width: 24px; height: 24px; color: var(--muted); position: relative; }
.lt b { font-size: var(--t-title); font-weight: 500; margin-top: auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; position: relative; }
.lt span { font-size: var(--t-sub); color: var(--muted); margin-top: 2px; position: relative; }
.lt .lvl { position: absolute; left: 0; bottom: 0; height: 4px; background: var(--tungsten); }
.lt.on { background: color-mix(in oklab, var(--tungsten) 18%, var(--chip)); }
.lt.on svg.i, .lt.on span { color: var(--tungsten); }
.lt.on::before { content: ""; position: absolute; right: -30px; top: -30px; width: 120px; height: 120px; border-radius: 50%;
  background: radial-gradient(circle, color-mix(in oklab, var(--tungsten) 40%, transparent), transparent 70%); }
.lt.na { background: transparent; border: 1.5px dashed var(--line); cursor: default; }
.lt.na b, .lt.na svg.i { color: var(--faint); }
.alloff { margin-top: 10px; }
:host([data-area="lights"]) { container-type:inline-size; }
:host([data-area="lights"]) .lt { line-height:1.2; }
:host([data-area="lights"]) .lt b { flex-shrink:0; }
@container (min-width: 560px) {
  .ltiles { grid-template-columns:repeat(3, minmax(0, 1fr)); }
  .lt { padding:10px 12px; }
}
@media (max-height: 660px) and (orientation: landscape), (max-height: 1150px) and (orientation: portrait) {
  .ltiles { margin-top: 8px; gap: 7px; }
  .lt { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-content: center;
    align-items: center; gap: 2px 6px; padding: 6px 9px; line-height: 1.15; }
  .lt span:not(.lvl) { grid-column: 2; margin: 0; }
  .lt b { margin: 0; }
  .lt b { font-size: var(--t-body); flex-shrink: 0; }
  .lt svg.i { width: 18px; height: 18px; }
  .alloff { margin-top: 8px; }
}
:host([data-form="phone"]) .ltiles { grid-template-columns: repeat(auto-fit, minmax(min(46%, 150px), 1fr)); grid-auto-rows: minmax(64px, auto); }
:host([data-form="phone"]) .lt b { white-space: normal; }
:host([data-form="phone"]) .alloff { min-height: 44px; }
`;

const GONE = new Set(["unknown", "unavailable"]);
const COVER_WORDS = { open: "ng.controls.cover_open", closed: "ng.controls.cover_closed", opening: "ng.controls.cover_opening", closing: "ng.controls.cover_closing" };

// A tile's state: on, the brightness in percent (lights), the word under the name.
export function tileState(ctx, d) {
  const s = ctx.state(d.entity);
  if (!s.available || GONE.has(s.value)) return { na: true, on: false, level: null, word: ctx.t("ng.controls.not_reachable") };
  if (d.kind === "cover") {
    const pos = Number(s.attrs.current_position);
    const partial = Number.isFinite(pos) && pos > 0 && pos < 100;
    const word = partial ? ctx.t("ng.controls.cover_position", { value: Math.round(pos) })
      : COVER_WORDS[s.value] ? ctx.t(COVER_WORDS[s.value]) : s.value;
    return { na: false, on: partial || s.value === "opening" || s.value === "closing", level: null, word };
  }
  const on = s.value === "on";
  const b = Number(s.attrs.brightness);
  const level = on && Number.isFinite(b) ? Math.max(1, Math.round((b / 255) * 100)) : null;
  return { na: false, on, level, word: !on ? ctx.t("ng.controls.off") : level == null ? ctx.t("ng.controls.on") : ctx.t("ng.controls.percent", { value: level }) };
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.style.setProperty("--cols", String(opts.compact ? 3 : 2));
  const items = (opts.items ?? []).map((d) => ({ ...d, kind: d.kind === "cover" ? "cover" : "light" }));

  function update(c) {
    ctx = c;
    const shown = shownDevices(ctx, items);
    const states = shown.map((d) => [d, tileState(ctx, d)]);
    const lights = shown.filter((d) => d.kind === "light");
    const on = states.filter(([, s]) => s.on).length;
    const title = opts.title ?? ctx.t(opts.compact ? "ng.home.devices" : "ng.controls.lights");
    const note = !shown.length ? "" : opts.compact
      ? (on ? ctx.t("ng.home.devices_on", { count: on }) : ctx.t("ng.home.devices_none_on"))
      : ctx.t("ng.controls.lights_on", { on, count: shown.length });
    const tiles = states.map(([d, s]) =>
      `<button class="lt${s.on ? " on" : ""}${s.na ? " na" : ""}" data-e="${esc(d.entity)}" data-k="${d.kind}"${s.na ? ' aria-disabled="true"' : ""}>`
      + `${s.level != null ? `<span class="lvl" style="width:${s.level}%"></span>` : ""}${icon(d.kind === "cover" ? "blinds" : "bulb")}`
      + `<b>${esc(d.label ?? d.entity)}</b><span>${esc(s.word)}</span></button>`).join("");
    const allOff = opts.all_off && lights.length
      ? `<button class="btn alloff" data-alloff>${icon("power")}${esc(ctx.t("ng.controls.all_off"))}</button>` : "";
    morph(body, header(title, note, false)
      + (shown.length ? `<div class="ltiles">${tiles}</div>${allOff}` : `<div class="empty">${esc(ctx.t("ng.empty.no_device"))}</div>`));
  }

  body.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-e], [data-alloff]");
    if (!el) return;
    e.stopPropagation();
    if (el.matches("[data-alloff]")) {
      const lights = shownDevices(ctx, items).filter((d) => d.kind === "light" && ctx.state(d.entity).available).map((d) => d.entity);
      const scene = typeof opts.all_off === "string" && ctx.hass?.states?.[opts.all_off];
      const all = lights.length && lights.length === items.filter(d => d.kind === "light").length;
      if (all && scene && scene.state !== "unavailable") callService(ctx, "scene.turn_on", { entity_id: opts.all_off });
      else if (lights.length) callService(ctx, "light.turn_off", { entity_id: lights });
      return;
    }
    if (el.getAttribute("aria-disabled") === "true") return;
    callService(ctx, el.dataset.k === "cover" ? "cover.toggle" : "light.toggle", { entity_id: el.dataset.e });
  });

  update(ctx);
  return { update, destroy() { body.remove(); }, get entities() { return [...items.map((d) => d.entity), typeof opts.all_off === "string" && opts.all_off, hiddenHelper(ctx)].filter(Boolean); } };
}
