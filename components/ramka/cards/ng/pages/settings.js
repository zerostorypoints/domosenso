// Settings: this screen's own options, each a card of choices that write the screen's helpers
// through ctx.setOption (core/store.js). Where it hangs, when Ambient comes back, what happens
// when someone walks up, which devices Controls shows, whether Ambient turns through its screens,
// the theme and typeface, (the tablet screen) which frontend the screen opens, and the way out of the
// kiosk: Exit, a tap to exit_left (the Overview, with the sidebar), a long press to this dashboard with
// kiosk-mode off (?disable_km), as the classic Exit button.
//
// A write shows at once: ctx.setOption writes through the store, whose optimistic value stands in
// for the helper until its echo, and the app redraws the page with it.
import { esc } from "../widgets/base.js";
import { icon } from "../shell/icons.js";
import { fontStack, lookOf } from "../design/tokens.js";
import { hasPage, registerPage } from "../shell/pages.js";
import { sensorRooms } from "./ambient-cards.js";
import { overviewParts, PARTS } from "./ambient.js";
import { dashboardNow, namedStart, readDeviceScreen, readStart, writeDeviceScreen, writeStart } from "../core/device-screen.js";

import { weatherLabel, weatherViews } from "../widgets/weather.js";
import { musicChoice, musicIds } from "../widgets/music-data.js";

const MAX_HIDDEN = 255;           // the `hidden` helper's input_text max
const ROTATION_PAGES = ["overview", "climate", "air", "energy", "energy_installation", "energy_forecast", "plants", "photos", "plan", "calendar", "appliances"];
// Offered only to a home that has them: its plants, the floorplan component, the component appliances.
const NEEDS = { calendar: "calendar", plants: "plants", plan: "floorplan", energy: "energy_page", appliances: "appliances_page" };
// Views of the Energy page that are Ambient screens too, where the page has them: id -> their name.
const ENERGY_VIEWS = { energy_installation: "ng.energy.installation", energy_forecast: "ng.energy.forecast" };
const rotationPages = (ctx, c = ctx.config) => [...ROTATION_PAGES, ...weatherViews(c)].filter((p) =>
  ENERGY_VIEWS[p] ? hasPage(`ambient-${p}`, ctx) : !NEEDS[p] || !!c?.[NEEDS[p]]);
const rotationLabel = p => ENERGY_VIEWS[p] ?? weatherLabel(p) ?? (p === "overview" ? "ng.settings.turn.overview" : `ng.rail.${p}`);
export function toggled(ids, id) {
  return [...new Set(ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id])];
}
const ROTATION_S = 20;
const HOLD_MS = 600;              // a long press, as the classic Exit button's (tap-button-card)
const DEVICE_KEY = { light: "ng.settings.controls.device_light", cover: "ng.settings.controls.device_cover", player: "ng.settings.controls.device_player" };

const CSS = `
/* Two columns while a card is at least 420 px wide, else one (portrait): the segments' labels need it.
   The CSS lands in the app's shadow root, so the rules below stay inside .sets (the header has a .seg). */
.sets { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, max(420px, (100% - var(--gap)) / 2)), 1fr)); gap: var(--gap); align-content: start; height: 100%; overflow: auto; }
/* A row of buttons that cannot hold them (a long translation, a wider font) wraps inside its card. */
.sets .seg, .sets .fontrow { flex-wrap: wrap; }
.opt { padding: 18px 20px; border-radius: var(--r-grid); background: var(--surface); box-shadow: var(--shadow-card); min-width: 0; }
.head { display: flex; align-items: center; gap: 14px; }
.head .chip { width: 40px; height: 40px; border-radius: var(--r-ctl); background: var(--chip); color: var(--text); display: grid; place-items: center; flex: none; }
.head .title { font-size: var(--t-title); font-weight: 600; }
.head .sub { font-size: var(--t-sub); color: var(--muted); margin-top: 2px; }
svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.seg { display: flex; background: var(--seg-track); border-radius: var(--r-ctl); padding: 4px; }
.seg.wide { margin-top: 14px; }
.seg.wide button { flex: 1; }
.seg button { font: inherit; font-size: var(--t-ctl); color: var(--muted); background: none; border: 0; padding: 9px 16px; border-radius: 11px; cursor: pointer; white-space: nowrap; }
.seg button[aria-pressed="true"] { background: var(--seg-selected-bg); color: var(--seg-selected-fg); font-weight: 600; box-shadow: var(--shadow-ctl); }
.seg button:disabled { opacity: .45; cursor: default; }
.ckl { margin-top: 14px; display: flex; flex-wrap: wrap; gap: 8px; }
.ckl button { font: inherit; font-size: var(--t-ctl); color: var(--muted); border: 0; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 12px; background: var(--chip); }
.ckl button.on { background: var(--chip-chosen-bg); color: var(--chip-chosen-fg); box-shadow: inset 0 0 0 1px var(--chip-chosen-edge); }
.ckl button:disabled { opacity: .45; cursor: default; }
.ckl + .sub { margin-top: 12px; font-size: var(--t-sub); color: var(--muted); }
.ckl button.on::before { content: "\\2713"; }
.warn { margin-top: 10px; font-size: var(--t-sub); color: var(--alert); }
.segrow { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 10px; }
.segrow.preference { align-items: center; margin-top: 12px; grid-template-columns: minmax(0,1fr) minmax(0,2fr); }
.segrow.preference .seg { margin-top: 0; }
.segrow .seg button { padding-left: 8px; padding-right: 8px; }
.fontrow { display: flex; gap: 10px; margin-top: 10px; }
.fontrow button { flex: 1; border: 2px solid transparent; background: var(--chip); border-radius: var(--r-ctl); padding: 12px 14px; cursor: pointer; text-align: left; color: var(--text); font: inherit; }
.fontrow button[aria-pressed="true"] { border-color: var(--seg-selected-bg); }
.fontrow b { display: block; font-size: var(--t-sheet); font-weight: 300; letter-spacing: -0.02em; }
.fontrow span { font-size: var(--t-cap); color: var(--muted); }
`;

const roomName = (cfg) => {
  const s = cfg?.screen ?? {};
  const room = s.room && (cfg.rooms ?? []).find((r) => r.id === s.room);
  return room?.name || s.label || s.id || "";
};

// [value, label] buttons of one segment; `on` the pressed value.
const seg = (set, items, on, { disabled = false, cls = "wide" } = {}) =>
  `<div class="seg ${cls}" data-set="${set}">${items.map(([v, label]) =>
    `<button data-v="${esc(v)}" aria-pressed="${v === on}"${disabled ? " disabled" : ""}>${esc(label)}</button>`).join("")}</div>`;

const card = (ic, title, sub, body, attr = "") =>
  `<div class="card opt"${attr}><div class="head"><div class="chip">${icon(ic)}</div><div><div class="title">${esc(title)}</div><div class="sub">${esc(sub)}</div></div></div>${body}</div>`;

// How Exit leaves: a full load inside the WebView, pushState then reload, as tap-button-card does.
// location.assign would make the Companion app open the system browser, and kiosk-mode reads
// ?disable_km only on a load. An object, so a test can take the place of `go`.
export const NAV = {
  go(path, win = window) {
    win.history.pushState(null, "", path);
    win.location.reload();
  },
};
const exitLeft = (cfg) => cfg?.exit_left || "/lovelace/0";
const withoutKiosk = () => `${window.location.pathname}?disable_km`;

registerPage("settings", {
  title: (ctx) => ctx.t("ng.settings.title"),
  sentence: (ctx) => ctx.t("ng.settings.sub", { room: roomName(ctx.config) }),

  mount(host, ctx) {
    host.innerHTML = `<style>${CSS}</style><div class="sets"></div>`;
    const root = host.querySelector(".sets");
    let warn = false, rotationWarning = false;

    // A setting as the store reads it (its optimistic value included).
    const eff = (key) => ctx.settings[key];
    const write = (key, value) => ctx.setOption(key, value);

    function draw() {
      const t = ctx.t;
      const hand = eff("placement") === "hand";
      const place = eff("placement");
      // A local screen has no stand to be put back on; it returns after a minute instead.
      const local = !!ctx.config?.local;
      const back = local && eff("back") === "stand" ? "60" : String(eff("back") ?? "");
      const approach = eff("approach");
      const rotate = !!eff("rotate");
      const rotation = eff("rotation") ?? [];
      const hidden = eff("hidden") ?? [];
      const theme = eff("theme") || "dark";
      const font = eff("font") || "geist";
      const look = lookOf(eff("look"));
      const devices = ctx.config?.devices ?? [];
      // Two devices of one name (a room's light and its blinds) say what they are.
      const labelOf = (d) => {
        const name = d.label || d.entity;
        const twin = devices.some((o) => o !== d && (o.label || o.entity) === name);
        return twin && DEVICE_KEY[d.kind] ? t(DEVICE_KEY[d.kind], { name }) : name;
      };
      // The overview's parts: every one is listed; what this home or this screen has nothing for is greyed out.
      const overviewChips = () => {
        const can = overviewParts(ctx), left = eff("overview_hidden") ?? [];
        return `<div class="ckl">${PARTS.map((p) => { const on = can.includes(p) && !left.includes(p);
          return `<button data-part="${p}" aria-pressed="${on}" class="${on ? "on" : ""}"${can.includes(p) ? "" : " disabled"}>${esc(t(`ng.settings.overview.${p}`))}</button>`; }).join("")}</div>`
          + (can.length < PARTS.length ? `<div class="sub" data-part-hint>${esc(t("ng.settings.overview.missing"))}</div>` : "");
      };
      const hasFrontend = !!ctx.config?.helpers?.frontend && ctx.settings.frontend != null;
      const choice = (key, values, names = {}) => {
        const state = ctx.hass?.states?.[ctx.config?.helpers?.[key]]?.state;
        if (!values.includes(state)) return "";
        return `<div class="segrow preference"><span>${esc(t(`ng.settings.turn.${key}`))}</span>`
          + seg(key, values.map(v => [v, t(`ng.settings.turn.${names[v] ?? v}`)]), eff(key)) + "</div>";
      };
      const screens = rotation.filter((p) => rotationPages(ctx).includes(p)).map((p) => t(rotationLabel(p)));

      const captions = choice("photo_title", ["on", "off"])
        + choice("photo_date", ["on", "off"])
        + choice("photo_exif", ["off", "on"])
        + choice("photo_ink", ["light", "auto", "dark"])
        + choice("photo_vignette", ["standard", "subtle", "off"], {off:"no_shadow"})
        + choice("photo_shadow", ["standard", "subtle", "off"], {off:"no_shadow"});
      const cards = [
        ...(ctx.frame ? [card("controls", "Frame Pilot", t("ng.settings.frame"),
          `<div class="seg wide"><button data-frame-open>${esc(t("ng.settings.open_frame"))}</button></div>`)] : []),
        card("home", t("ng.settings.screen.title"), t("ng.settings.screen.sub"),
          seg("placement", ["far", "near", "hand"].map((v) => [v, t(`ng.settings.screen.${v}`)]), place)),
        card("ambient", t("ng.settings.back.title"), t(`ng.settings.back.${back === "off" ? "sub_off" : hand && !local ? "sub_hand" : "sub"}`),
          seg("back", [["off", t("ng.settings.back.off")], ["30", t("ng.settings.back.s30")], ["60", t("ng.settings.back.s60")], ["300", t("ng.settings.back.s300")], ...(local ? [] : [["stand", t("ng.settings.back.stand")]])], back)),
        // Walking up to it moves the home's shared screen, never a local one.
        ...(local ? [] : [card("status", t("ng.settings.approach.title"), t(hand ? "ng.settings.approach.sub_hand" : "ng.settings.approach.sub"),
          seg("approach", ["home", "controls", "stay"].map((v) => [v, t(`ng.settings.approach.${v}`)]), approach, { disabled: hand }))]),
        card("controls", t("ng.settings.controls.title"), t("ng.settings.controls.sub"),
          `<div class="ckl">${devices.map((d) =>
            `<button data-dev="${esc(d.entity)}" class="${hidden.includes(d.entity) ? "" : "on"}">${esc(labelOf(d))}</button>`).join("")}</div>`
          + (warn ? `<div class="warn" role="alert">${esc(t("ng.settings.controls.too_long"))}</div>` : "")),
        card("photos", t("ng.settings.turn.title"), rotate ? t("ng.settings.turn.sub_on", { screens: screens.join(", ") }) : t("ng.settings.turn.sub_off"),
          seg("rotate", [["off", t("ng.settings.turn.off")], ["on", t("ng.settings.turn.every", { seconds: ROTATION_S })]], rotate ? "on" : "off")
          + `<div class="ckl">${rotationPages(ctx).map((p) =>
            `<button data-rot="${p}" class="${rotation.includes(p) ? "on" : ""}">${esc(t(rotationLabel(p)))}</button>`).join("")}</div>`
          + (rotationWarning ? `<div class="warn" role="alert">${esc(t("ng.settings.turn.too_long"))}</div>` : "")
          + choice("photo_mode", ["separate", "interleaved"])),
        // What the overview shows; the list of the screens that turn does not matter to it.
        ...(ctx.hass?.states?.[ctx.config?.helpers?.overview_hidden] ? [card("home", t("ng.settings.overview.title"), t("ng.settings.overview.sub"),
          overviewChips())] : []),
        ...(captions ? [card("photos", t("ng.settings.turn.captions"), t("ng.settings.turn.caption_hint"), captions)] : []),
        card("sun", t("ng.settings.look.title"), t("ng.settings.look.sub"),
          `<div class="segrow">${seg("theme", [["dark", t("ng.settings.look.dark")], ["light", t("ng.settings.look.light")]], theme)}`
          + `${seg("look", ["sharp", "editorial", "warm"].map((v) => [v, t(`ng.settings.look.${v}`)]), look)}</div>`
          + `<div class="fontrow" data-set="font">${[["geist", "ng.settings.look.geist"], ["system", "ng.settings.look.system"], ["own", "ng.settings.look.own"]].map(([v, k]) =>
            `<button data-v="${v}" aria-pressed="${v === font}"><b style="font-family:${esc(fontStack(v))}">21:13 Aa</b><span>${esc(t(k))}</span></button>`).join("")}</div>`),
      ];
      // Only a home with the Energy page and its helper has something to choose.
      if (ctx.config?.energy_page && ctx.hass?.states?.[ctx.config?.helpers?.energy_details]) {
        cards.push(card("energy", t("ng.settings.energy.title"), t("ng.settings.energy.sub"),
          seg("energy_details", [["off", t("ng.settings.energy.off")], ["on", t("ng.settings.energy.on")]], eff("energy_details") ? "on" : "off")));
      }
      // How the music shares this screen's Ambient; until something is chosen here, as the home does.
      if (ctx.config?.media?.player && ctx.hass?.states?.[ctx.config?.helpers?.music_mode]) {
        const mode = musicChoice(ctx);
        cards.push(card("music", t("ng.settings.music.title"), t(`ng.settings.music.sub.${mode}`),
          seg("music_mode", ["takeover", "rotation", "off"].map((v) => [v, t(`ng.settings.music.${v}`)]), mode)));
      }
      // When the appliances come into Ambient by themselves, and how much they move.
      if (ctx.config?.appliances_page && ["appliances_mode", "appliances_motion"].every((k) => ctx.hass?.states?.[ctx.config?.helpers?.[k]])) {
        const mode = eff("appliances_mode"), turns = rotate && sensorRooms(ctx.config).length > 0;
        const row = (key, values) => `<div class="segrow preference"><span>${esc(t(`ng.settings.appliances.${key}`))}</span>`
          + `${seg(`appliances_${key}`, values.map((v) => [v, t(`ng.settings.appliances.${v}`)]), eff(`appliances_${key}`))}</div>`;
        cards.push(card("washer", t("ng.settings.appliances.title"), t(`ng.settings.appliances.sub_${mode}${mode === "active" && !turns ? "_swipe" : ""}`),
          row("mode", ["list", "active", "takeover"]) + row("motion", ["full", "calm", "still"])));
      }
      const lang = ctx.config?.lang || "en";
      const here = ctx.config?.screen?.id;
      const mine = readDeviceScreen(lang), named = namedStart(ctx.hass);
      if (here) {
        cards.push(card("home", t("ng.settings.device.title"), mine ? (named && named !== dashboardNow() ? t("ng.settings.device.profile") : t("ng.settings.device.current", { screen: mine })) : t("ng.settings.device.sub"),
          `<div class="seg wide" data-device>`
          + `<button data-dev-act="set" aria-pressed="${mine === here}">${esc(t("ng.settings.device.set"))}</button>`
          + `<button data-dev-act="forget"${mine ? "" : " disabled"}>${esc(t("ng.settings.device.forget"))}</button></div>`));
      }
      if (hasFrontend) {
        cards.push(card("settings", t("ng.settings.frontend.title"), "",
          seg("frontend", [["classic", t("ng.settings.frontend.classic")], ["ng", t("ng.settings.frontend.ng")]], eff("frontend") || "classic")));
      }
      cards.push(card("x", t("ng.settings.exit.title"), t("ng.settings.exit.sub"),
        `<div class="seg wide"><button data-exit>${esc(t("ng.settings.exit.button"))}</button></div>`));
      root.innerHTML = cards.join("");
    }

    // Exit's long press: held HOLD_MS goes without kiosk-mode; the click that ends it goes nowhere.
    let holdTimer = null;
    let held = false;
    const onDown = (e) => {
      if (!e.composedPath?.().some((n) => n?.nodeType === 1 && n.matches?.("[data-exit]"))) return;
      clearTimeout(holdTimer);
      held = false;
      holdTimer = setTimeout(() => { held = true; NAV.go(withoutKiosk()); }, HOLD_MS);
    };
    const onUp = () => clearTimeout(holdTimer);

    const onClick = (e) => {
      const path = e.composedPath?.() ?? [e.target];
      const hit = (sel) => path.find((n) => n?.nodeType === 1 && n.matches?.(sel));
      if (hit("[data-frame-open]")) { ctx.frame?.(); return; }
      if (hit("[data-exit]")) {
        if (held) held = false;
        else NAV.go(exitLeft(ctx.config));
        return;
      }
      const act = hit("[data-dev-act]");
      if (act) {
        if (!act.disabled) {
          const lang = ctx.config?.lang || "en";
          const on = act.dataset.devAct === "set";
          writeDeviceScreen(lang, on ? ctx.config?.screen?.id : null);
          if (!ctx.config?.preview && (on || readStart() === dashboardNow())) writeStart(on ? dashboardNow() : null);
          draw();
        }
        return;
      }
      const b = hit("[data-set] button[data-v]");
      if (b && !b.disabled) {
        const set = b.closest("[data-set]").dataset.set;
        const v = b.dataset.v;
        if (set === "rotate" || set === "energy_details") { if ((v === "on") !== !!eff(set)) write(set, v === "on"); }
        // The frontend takes effect on the screen's next load: the package's <prefix>_ng_frontend_switch
        // presses the reload button on every change, so a press here would be a second one.
        else if (v !== String(eff(set) ?? "")) write(set, v);
        warn = false;
        draw();
        return;
      }
      const dev = hit("[data-dev]");
      if (dev) {
        const id = dev.dataset.dev;
        const hidden = eff("hidden") ?? [];
        const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
        warn = next.join(",").length > MAX_HIDDEN;
        if (!warn) write("hidden", next);
        draw();
        return;
      }
      const part = hit("[data-part]");
      if (part?.disabled) return;
      if (part) {
        write("overview_hidden", toggled(eff("overview_hidden"), part.dataset.part));
        draw();
        return;
      }
      const rot = hit("[data-rot]");
      if (rot) {
        const id = rot.dataset.rot;
        const on = eff("rotation") ?? [];
        const next = toggled(on, id);
        rotationWarning = next.join(",").length > 255;
        if (!rotationWarning) write("rotation", next);
        warn = false;
        draw();
      }
    };
    host.addEventListener("click", onClick);
    host.addEventListener("pointerdown", onDown);
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) host.addEventListener(type, onUp);
    draw();

    return {
      update(c) { ctx = c; draw(); },
      destroy() {
        clearTimeout(holdTimer);
        host.removeEventListener("click", onClick);
        host.removeEventListener("pointerdown", onDown);
        for (const type of ["pointerup", "pointercancel", "pointerleave"]) host.removeEventListener(type, onUp);
        host.replaceChildren();
      },
      get entities() { const { mode, page } = musicIds(ctx.config); return [...Object.values(ctx.config?.helpers ?? {}), mode, page].filter(Boolean); },
    };
  },
});
