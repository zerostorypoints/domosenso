// Ramka NG: the app shell, custom element `ramka-app` (SPEC-072). One card fills a screen's panel
// view and hosts every page. It owns the two modes, Ambient (no rail, the larger header, a tap
// anywhere opens the Dashboard) and Dashboard (the rail and the pages), the header, the attention
// pill (in hub mode the notices hub's, SPEC-078), toasts and sheets. Its state lives in the
// screen's helpers (core/store.js); pages register in shell/pages.js and appear once they exist.
//
// Re-render discipline: every mounted page, widget and sheet lists its `entities`; a new hass
// updates only those whose state objects changed. A new size, route or mode updates them all.
import { frameAvailable, screenTimers, signal, TIMER_CSS } from "./shell/timers.js";
import { makeContext } from "./core/context.js";
import { reviewPlant } from "./shell/centre.js";
import { hubStrings, loadStrings } from "./core/notices.js";
import { language } from "../lib/i18n.js";
import { createStore } from "./core/store.js";
import { tokenCss, fontFace, resolveLook } from "./design/tokens.js";
import { dashboardNow, readDeviceScreen, readStart, writeDeviceScreen, writeStart, SCREEN_ID } from "./core/device-screen.js";
import { WIDGETS } from "./widgets/index.js";
import { esc } from "./widgets/base.js";
import { checkCommands } from "./widgets/appliance-command.js";
import { measureAnew } from "./widgets/appliance.js";
import { pageOf, hasPage, watched } from "./shell/pages.js";
import { railHtml, RAIL_CSS } from "./shell/rail.js";
import { onDays } from "./widgets/cost.js";
import { headerHtml, timeText, HEADER_CSS, figureIn, aroundFigure } from "./shell/header.js";
import { morphElement } from "./widgets/morph.js";
import { attentionEntities, attentionItems, pillAction, markCompact, PILL_CSS } from "./shell/pill.js";
import { sheetOf, sheetHtml, SHEET_CSS } from "./shell/sheets.js";
import { createToasts, TOAST_CSS } from "./shell/toasts.js";
import { strip, unstrip, STRIP_CSS } from "./shell/strip.js";
import { ZOOM_CSS } from "./shell/zoom.js";
import { PHONE_CSS } from "./shell/phone.js";
import { dotsOf, MORE_CSS } from "./shell/more.js";
import { keepKeyboard } from "./widgets/device-sheet.js";
import { attachGestures } from "./shell/gestures.js";
import { pagerHtml, PAGER_CSS } from "./shell/pager.js";
// The pages register themselves on import.
import "./pages/ambient.js";
import "./pages/home.js";
import "./pages/air.js";
import "./pages/climate.js";
import "./pages/energy.js";
import { isTabletOff } from "./pages/appliances.js";
import "./pages/controls.js";
import "./pages/music.js";
import { selectPlant } from "./pages/plants.js";
import { resolveTarget } from "./pages/status.js";
import "./pages/settings.js";
import "./pages/photos.js";
import "./pages/calendar.js";
import "./pages/weather.js";
// The sheets that are no page's own register on import too.
import "./widgets/warnings-sheet.js";

// How long a window stays over Ambient after the last touch.
const SHEET_MS = 60000;
const APP_CSS = `
/* What Home Assistant leaves of the screen: under its bar and inside the safe areas, which its view pads. */
:host { display: block; height: var(--ramka-height, calc(100dvh - var(--kiosk-header-height, var(--header-height, 0px))
  - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))); }
* { box-sizing: border-box; }
/* Every page and widget lives in this shadow root: a [hidden] element stays hidden even where a rule gives it a display. */
[hidden] { display: none !important; }
.stage { position: relative; height: 100%; display: grid; grid-template-columns: 84px minmax(0, 1fr); overflow: hidden;
  background: var(--bg); color: var(--text); font-family: var(--font); -webkit-font-smoothing: antialiased; -webkit-tap-highlight-color: transparent; }
.stage[data-ui="ambient"] { grid-template-columns: minmax(0, 1fr); cursor: pointer; touch-action: none; }
.stage[data-ui="dashboard"] .body { touch-action: pan-y; }
.stage[data-ui="ambient"] .side { display: none; }
.side { min-height: 0; display: flex; }
.side .rail { flex: 1; }
/* The page's edges and the gap under the header, named so a screen that bleeds (pages/ambient-music.js,
   -photos) can keep its content where the page would put it. The edge is the mode's one inset
   (design/tokens.js) on both sides, the Dashboard's left from the rail: the header adds none, so the
   title and the clock stand on the content's outer edges on every page and screen. */
.stage { --page-top: 18px; --page-edge: var(--inset-dash); --page-gap: 12px; }
.stage[data-ui="ambient"] { --page-edge: var(--inset-amb); --page-gap: var(--gap-amb-below); }
.page { display: grid; grid-template-rows: 56px minmax(0, 1fr); gap: var(--page-gap); padding: var(--page-top) var(--page-edge) var(--page-edge); min-width: 0; min-height: 0; position: relative; }
.stage[data-ui="ambient"] .page { grid-template-rows: var(--h-amb-head) minmax(0, 1fr); }
.body { position: relative; min-width: 0; min-height: 0; }
/* A phone (core/context.js formOf): upright the menu lies at the bottom, on its side it stays at the left. */
.stage[data-form="phone"] { --page-top: 8px; --page-edge: 12px; }
.stage[data-form="phone"][data-ui="dashboard"] { --page-gap: 10px; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] { grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .side { grid-area: 2 / 1; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .toasts { bottom: 72px; }
/* An Ambient screen that bleeds (the photo, page.bleed) lies under the whole stage, the header a light
   overlay on it with a scrim at the top. */
.stage[data-bleed] .page, .stage[data-bleed] .body { position: static; }
.stage[data-bleed]::before { content: ""; position: absolute; z-index: 1; left: 0; right: 0; top: 0; height: 140px; pointer-events: none;
  background: var(--photo-scrim); }
.stage[data-photo-vignette="off"] { --photo-shade-opacity: 0; }
.stage[data-photo-vignette="subtle"] { --photo-shade-opacity: .5; }
.stage[data-bleed]:has(.aph)::before { opacity: var(--photo-shade-opacity, 1); }
.stage[data-bleed]:has(.aph[data-header-ink="dark"]) .top {
  --on-photo: var(--photo-dark); --cap-glow: var(--photo-halo);
  --photo-small-shadow: var(--photo-dark-shadow, var(--cap-glow));
}
.stage[data-photo-shadow="subtle"] { --photo-dark-shadow: var(--photo-halo-subtle); --photo-small-shadow: var(--cap-glow-subtle); --photo-small-drop: var(--cap-drop-subtle); }
.stage[data-photo-shadow="off"] { --photo-dark-shadow: none; --photo-small-shadow: none; --photo-small-drop: none; }
.stage[data-bleed]:has(.aph) .top { text-shadow: var(--photo-small-shadow, var(--cap-glow)); }
.stage[data-bleed]:has(.aph) .top .time { text-shadow: var(--cap-glow); }
.stage[data-bleed]:has(.aph) .top svg { filter: var(--photo-small-drop, var(--cap-drop)); }
.stage[data-bleed] .top svg { filter: var(--cap-drop); }
.stage[data-bleed] .top { position: relative; z-index: 2; text-shadow: var(--cap-glow); --text: var(--on-photo); --muted: var(--on-photo); --chip: var(--scrim); }
.view { height: 100%; min-height: 0; }
svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.notice { max-width: 640px; margin: 40px auto; padding: 24px 26px; border-radius: var(--r-card); background: var(--surface); box-shadow: var(--shadow-card);
  display: flex; flex-direction: column; gap: 10px; }
.notice b { font-size: var(--t-title); font-weight: 500; color: var(--alert); }
.notice span { font-size: var(--t-sub); color: var(--muted); overflow-wrap: anywhere; }
${TIMER_CSS}${RAIL_CSS}${HEADER_CSS}${PILL_CSS}${SHEET_CSS}${TOAST_CSS}${PAGER_CSS}${STRIP_CSS}${MORE_CSS}${ZOOM_CSS}${PHONE_CSS}`;

// The look (design/tokens.js): `?look=` on the page's address, for trying one on a screen, wins
// over the screen's look helper, which wins over the card config's optional `look`.
function pageLook() {
  try { return new URLSearchParams(globalThis.window?.location?.search ?? "").get("look"); } catch { return null; }
}

const FONT_BASE = new URL("fonts/", import.meta.url);
const DEFAULT_SIZE = { w: 1180, h: 820 };

// @font-face does not work inside a shadow root: the face goes into the document once.
function loadFont(font) {
  const css = fontFace(font, FONT_BASE);
  if (!css || typeof document === "undefined" || document.head.querySelector("style[data-ramka-ng-font]")) return;
  const style = document.createElement("style");
  style.dataset.ramkaNgFont = "";
  style.textContent = css;
  document.head.append(style);
}

// The dashboard says the language (/ramka-ng-pl), not the profile of whoever is signed in: the pages,
// the notices and every hosted card read it from hass, so they get one that carries it.
const LOCALIZED = new WeakMap();
function inLanguage(hass, lang) {
  if (!hass || !lang || (language(hass) === lang && language({ language: hass.language }) === lang)) return hass;
  const known = LOCALIZED.get(hass);
  if (known?.language === lang) return known;
  const own = { ...hass, language: lang, locale: { ...hass.locale, language: lang } };
  LOCALIZED.set(hass, own);
  return own;
}

class RamkaApp extends HTMLElement {
  constructor() {
    super();
    this._config = null;
    this._hass = null;
    this._store = null;
    this._size = { ...DEFAULT_SIZE };
    this._page = null;            // {id, handle}
    this._widgets = new Set();    // handles mounted through a page
    this._sheet = null;           // {id, handle}
    this._covers = new Set();     // what lies over the page, on a blur: "sheet", "timer"
    this._shown = {};             // what is on screen: ui, page, sub, missing, tokens
    this._items = [];
    this._tick = null;
    this._ro = null;
  }

  setConfig(config) {
    if (!config || typeof config !== "object" || !config.helpers) throw new Error("ramka-app: helpers are missing in the card config");
    this._teardown();
    if (!this._airSelection || this._config?.prefix !== config.prefix || this._config?.screen?.id !== config.screen?.id) this._airSelection = {};
    // Each mounted card owns its pager, selection and duty observers, even for a reused config.
    this._config = { ...config };
    if (config.status?.items) {
      this._config.status = { ...config.status, items: config.status.items.map(item =>
        item.dishwasher ? { ...item, dishwasher: { ...item.dishwasher } } : item) };
    }
    this._airIds = [...(config.rooms ?? []).map(r => r.co2),
      ...(config.air?.rooms ?? []).flatMap(r => [r.score?.entity, ...(r.tiles ?? []).map(t => t.entity)])].filter(Boolean);
    this._deviceChecked = false;
    this._frontendSeen = undefined;
    this._store = createStore(config);
    this._shown = {};
    this._hass = inLanguage(this._hass, config.lang);
    if (this._hass) this._render(null);
  }

  set hass(given) {
    const hass = inLanguage(given, this._config?.lang);
    const prev = this._hass;
    const sessionChanged = prev?.connection !== hass?.connection || prev?.user?.id !== hass?.user?.id;
    const mode = "input_select." + this._config?.prefix + "_mode";
    const powerChanged = this._config?.screen?.tablet &&
      (prev?.states?.[mode]?.state === "off") !== (hass?.states?.[mode]?.state === "off");
    if (sessionChanged || powerChanged) {
      this._shown.page = null;
      this._airSelection = {};
      this._resetAmbient();
    }
    const metadataChanged = this._airIds?.some(id => {
      const a = prev?.states?.[id]?.attributes, b = hass?.states?.[id]?.attributes;
      return a?.unit_of_measurement !== b?.unit_of_measurement || a?.device_class !== b?.device_class;
    });
    const refreshAir = sessionChanged || metadataChanged || prev?.entities !== hass?.entities || prev?.devices !== hass?.devices;
    if (refreshAir) {
      if (["air","ambient","home"].includes(this._shown.page)) this._shown.page = null;
    }
    this._hass = hass;
    checkCommands(hass);
    if (this._maybeLeave(hass)) return;
    this._maybeOpenDeviceScreen();
    this._maybeLoadNotices(hass);
    this._render(prev, { force: !!refreshAir });
  }

  // The notices strings of the card's language, again whenever the hub's kinds_index changes; drawn
  // once they arrive (core/notices.js: hub mode needs them).
  _maybeLoadNotices(hass) {
    const { url, version } = hubStrings({ config: this._config, hass, lang: language(hass) });
    const key = url ? `${url}\n${version}` : null;
    if (key === this._noticesKey) return;
    this._noticesKey = key;
    if (!key) return;
    loadStrings(url, version).then((strings) => {
      if (this._noticesKey !== key) return;
      // A failed load is asked for again at a later update (loadStrings fetches again after a minute).
      if (!strings) { this._noticesKey = null; return; }
      if (this._hass) this._render(this._hass, { force: true });
    });
  }

  // Leaving the screen for its start page (/ramka-start-<lang>/<screen>, config `start_path`), which
  // forwards to the frontend the screen's select now holds: on a press of the reload button (its state
  // when the page loaded is the baseline, kept on window like corner-taps-card's; unknown and
  // unavailable never count) or when the `frontend` select leaves `ng` (a change seen here, so a page
  // opened under classic, a preview, stays). pushState first: a bare reload would reload this view.
  _maybeLeave(hass) {
    if (this._leaving) return true;
    const real = (id) => { const v = id ? hass?.states?.[id]?.state : undefined; return v && v !== "unknown" && v !== "unavailable" ? v : undefined; };
    let leave = false;
    const rid = this._config?.reload;
    if (rid) {
      const v = real(rid);
      // The baseline is taken only once the button's state exists, so a first hass without states
      // cannot make the first real value look like a press.
      if (!("__ramkaAppReloadSeen" in window)) { if (hass?.states?.[rid]) window.__ramkaAppReloadSeen = hass.states[rid].state; }
      else if (v && v !== window.__ramkaAppReloadSeen) { window.__ramkaAppReloadSeen = v; leave = true; }
    }
    const f = real(this._config?.helpers?.frontend);
    if (f) {
      if (this._frontendSeen === "ng" && f !== "ng") leave = true;
      this._frontendSeen = f;
    }
    if (!leave || !this.isConnected) return false;
    this._leaving = true;
    if (this._config.start_path) window.history.pushState(null, "", this._config.start_path);
    window.location.reload();
    return true;
  }

  // iOS "Add to Home Screen" opens the default dashboard's first view, never this device's own. A
  // screen remembered on this device (settings, "This device") is opened once per load, in the same
  // dashboard; only when the config has a start_path (a screen of the NG dashboard exists) and the
  // id looks like a view path, so a stale id cannot strand the device on a missing view.
  _maybeOpenDeviceScreen() {
    if (this._deviceChecked || !this._config) return;
    this._deviceChecked = true;
    const id = readDeviceScreen(this._config.lang);
    if (!id) return;
    // An id that is no screen of this dashboard (renamed or removed) is forgotten, not followed.
    if (Array.isArray(this._config.screens) && !this._config.screens.includes(id)) {
      writeDeviceScreen(this._config.lang, null);
      if (!this._config.preview && readStart() === dashboardNow()) writeStart(null);
      return;
    }
    // Remembered before Ramka also set where Home Assistant starts: from now on it does.
    if (!this._config.preview && !readStart()) writeStart(dashboardNow());
    // ?screen=here: a desktop previews this screen although another is remembered.
    if (new URLSearchParams(window.location.search).get("screen") === "here") return;
    if (id === this._config.screen?.id || !this._config.start_path || !SCREEN_ID.test(id)) return;
    const dash = window.location.pathname.split("/").filter(Boolean)[0];
    if (!dash) return;
    window.history.replaceState(null, "", `/${dash}/${id}`);
    window.dispatchEvent(new window.CustomEvent("location-changed", { detail: { replace: true } }));
  }
  get hass() { return this._hass; }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  connectedCallback() {
    this._build();
    const r = this.getBoundingClientRect?.();
    if (r && r.width > 0 && r.height > 0) this._size = { w: Math.round(r.width), h: Math.round(r.height) };
    if (typeof ResizeObserver === "function" && !this._ro) {
      this._ro = new ResizeObserver((entries) => {
        const box = entries[entries.length - 1]?.contentRect;
        if (box && box.width > 0 && box.height > 0) this.resize(box.width, box.height);
      });
      this._ro.observe(this);
    }
    this._frameChanged = () => this._render(this._hass, { force: true });
    this._noDays = onDays(() => { if (this._hass) this._render(this._hass, { force: true }); });
    window.addEventListener("domosenso-frame-timer-host", this._frameChanged);
    this._frameBack = () => {
      if (!this._hass || this._shown.missing !== false || this.hidden || this.closest("[hidden]")) return;
      if (this._sheet) { this._closeSheet(); return; }
      if (this._shown.ui !== "dashboard") return;
      this._store.setUi(this._hass, "ambient");
      this._render(this._hass);
    };
    window.addEventListener("domosenso-frame-back", this._frameBack);
    this._startClock();
    this._render(null);
  }

  // Off the page nothing runs: the page (and Ambient's rotation timer) is unmounted, a sheet closed,
  // and what was on screen forgotten, so connectedCallback mounts afresh.
  disconnectedCallback() {
    this._stopBack();
    this._noDays?.();
    window.removeEventListener("domosenso-frame-timer-host", this._frameChanged);
    window.removeEventListener("domosenso-frame-back", this._frameBack);
    this._timers?.destroy();
    this._timers = null;
    clearTimeout(this._tick);
    this._tick = null;
    this._ro?.disconnect();
    this._ro = null;
    this._actsSize?.disconnect();
    this._acts = null;
    this._closeSheet(false);
    this._unmountPage();
    this._resetAmbient();
    this._el?.body.replaceChildren();
    this._shown = {};
  }

  // The host's size: every page and widget gets the new ctx.size (orientation follows).
  resize(w, h) {
    const size = { w: Math.round(w), h: Math.round(h) };
    if (size.w === this._size.w && size.h === this._size.h) return;
    this._size = size;
    this._chrome = null;          // the header is drawn and measured again (the pill may now fit, or not)
    this._render(this._hass, { force: true });
  }

  // A running thing shown bottom right ({key, icon, text, sub, ms} or {key, hide: true}).
  toast(t) {
    this._build();
    this._toasts.show(t);
  }

  _build() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style data-tokens></style><style data-app>${APP_CSS}</style>
      <div class="stage"><div class="side"></div>
        <section class="page"><header class="top"></header><div class="body"></div></section>
        <div class="pager" aria-hidden="true"></div><div class="toasts"></div><div class="sheet"></div></div>`;
    const $ = (s) => root.querySelector(s);
    this._el = { tokens: $("style[data-tokens]"), stage: $(".stage"), side: $(".side"), top: $(".top"), body: $(".body"), sheet: $(".sheet"), pager: $(".pager") };
    this._toasts = createToasts($(".toasts"));
    root.addEventListener("click", (e) => this._onClick(e));
    for (const ev of ["pointerdown", "ramka-touch"]) root.addEventListener(ev, () => { if (this._ctxNow) this._waitForAmbient(this._ctxNow.ui, this._ctxNow.settings, true); }, { passive: true });
    // A screen that stepped its own view (a swipe, a tap, its own timer): the pager follows.
    for (const ev of ["ramka-view", "ramka-pager"]) root.addEventListener(ev, () => this._drawPager());
    // So does the title, where a screen names its views (a room of the appliances).
    root.addEventListener("ramka-view", () => { if (this._chrome && this._ctxNow?.ui === "ambient" && this._page) this._drawChrome(this._ctxNow, pageOf(this._page.id)); });
    // One gesture listener per app; the gestures layer swallows the click that ends a swipe.
    this._detach = attachGestures(root, { onSwipe: (dir) => this._onSwipe(dir) });
  }

  _ctx(s, ui) {
    const ctx = makeContext({ hass: this._hass, airSelection: this._airSelection, config: this._config, navigate: (r) => this._go(r), openSheet: (id) => this._openSheet(id), size: this._size });
    // A keyboard on the screen takes height from the card: whoever types keeps the form they began in.
    if (this._form?.w === this._size.w && this._form.form !== ctx.form) {
      let typed = this.shadowRoot.activeElement;
      while (typed?.shadowRoot?.activeElement) typed = typed.shadowRoot.activeElement;
      if (typed?.matches("input, textarea")) ctx.form = this._form.form;
    }
    this._form = { form: ctx.form, w: this._size.w };
    // A phone is held, not hung: the shared choice of when Ambient comes back does not bind it, one made on it does.
    if (ctx.form === "phone" && this._config.local && !s.back_own) s = { ...s, back: "off" };
    return Object.assign(ctx, {
      frame: frameAvailable() && hasPage("settings", ctx) ? () => signal("open") : null,
      route: s.route, ui, settings: s,
      placement: s.placement || this._config.screen?.placement || "near",
      sheet: this._sheet?.id ?? null,
      covered: this._covers.size > 0,
      go: (r) => this._go(r),
      setUi: (u) => { this._store.setUi(this._hass, u); this._render(this._hass); },
      // A forced render: the page gets the store's optimistic value at once (Settings draws from it).
      setOption: (k, v) => { this._store.setOption(this._hass, k, v); this._render(this._hass, { force: true }); },
      toast: (t) => this.toast(t),
      // Home Assistant as it is at the moment of asking: a view's ctx is as old as the last change it lists.
      latest: () => this._hass,
      // A full render now (a fresh ctx, every page and widget updated, the header drawn): Ambient's rotation turns with it.
      refresh: () => this._render(this._hass, { force: true }),
    });
  }

  _render(prev, { force = false } = {}) {
    // A detached card mounts nothing (Home Assistant still hands hass to cards of hidden views).
    if (!this._hass || !this._config || !this.shadowRoot || !this.isConnected) return;
    const hass = this._hass;
    const s = this._store.read(hass);
    const missing = s.missing.length > 0;
    const ui = !missing && s.ui === "dashboard" ? "dashboard" : "ambient";
    const ctx = this._ctx(s, ui);
    this._ctxNow = ctx;
    this._waitForAmbient(ui, ctx.settings);
    this._watchMotion(ctx);
    const pageId = missing ? null : ui === "ambient" ? (hasPage("ambient") ? "ambient" : null)
      : hasPage(s.route.page, ctx) ? s.route.page : hasPage("home", ctx) ? "home" : null;
    const shown = this._shown;
    // Entities a page finds by itself: also one that has just come or gone.
    const found = prev && prev.states !== hass.states ? [...new Set([...watched(ctx, prev), ...watched(ctx, hass)])] : [];
    const changed = (ids) => !prev || (ids ?? []).some((id) => id && prev.states?.[id] !== hass.states?.[id]);

    // Tokens: theme, look, mode, placement and the font.
    const theme = s.theme === "light" ? "light" : "dark";
    const look = resolveLook(pageLook(), s.look, this._config.look);
    const tokens = tokenCss(theme, ui, ctx.placement, s.font || "geist", look);
    if (tokens !== shown.tokens) { this._el.tokens.textContent = tokens; shown.tokens = tokens; loadFont(s.font || "geist"); }
    const st = this._el.stage;
    st.dataset.ui = ui;
    st.dataset.place = ctx.placement;
    st.dataset.theme = theme;
    st.dataset.look = look;
    st.dataset.form = ctx.form;
    st.dataset.photoShadow = s.photo_shadow;
    st.dataset.photoVignette = s.photo_vignette;
    st.toggleAttribute("data-upright", ctx.size.orientation === "portrait");

    const modeChanged = ui !== shown.ui || missing !== shown.missing;
    const routeChanged = pageId !== shown.page || (s.route.sub ?? null) !== shown.sub;
    if (modeChanged || routeChanged || (this._sheet?.id === "more" && ctx.form !== "phone")) this._closeSheet(false);

    // The page: a new one is mounted; the same one updates by its entities, or all on a new size or sub.
    if (missing) {
      this._unmountPage();
      if (!shown.missing) {
        this._el.body.innerHTML = `<div class="notice" role="alert"><b>${esc(ctx.t("ng.empty.helpers_missing"))}</b><span>${esc(s.missing.join(", "))}</span></div>`;
      }
    } else if (pageId !== shown.page || shown.missing) {
      this._unmountPage();
      this._el.body.replaceChildren();
      if (pageId) this._mountPage(pageId, ctx);
    } else if (force || routeChanged) {
      this._updateAll(ctx);
    } else {
      // `onHass` is the page's optional hook for a hass it does not list entities for (a hosted card).
      this._page?.handle.onHass?.(hass);
      // HA can deliver the device registry after the first state snapshot.
      const registryChanged = prev?.entities !== hass.entities;
      const printerPage = pageId === "controls" || pageId === "status";
      if (this._page && ((printerPage && registryChanged) || changed(this._page.handle.entities) || (pageOf(pageId)?.watch && changed(found)))) this._page.handle.update?.(ctx);
      for (const w of this._widgets) if (changed(w.entities)) w.update?.(ctx);
      if (this._sheet && ((this._sheet.id === "status.printer" && registryChanged) || changed(this._sheet.handle.entities))) this._updateSheet(ctx);
    }

    // A screen that bleeds (Ambient's photo) takes the whole stage; asked after the page moved its step.
    st.toggleAttribute("data-bleed", !missing && ui === "ambient" && !!this._page && !!pageOf(this._page.id)?.bleed?.(ctx));

    // Header and rail: on a new mode, route or size, or when what they read changed.
    const own = [...attentionEntities(this._config), this._config.weather, ...Object.values(this._config.helpers)];
    if (force || modeChanged || routeChanged || changed(own) || changed(found) || changed(this._page?.handle.entities)) {
      this._items = missing ? [] : attentionItems(ctx);
      this._drawChrome(ctx, pageId ? pageOf(pageId) : null);
    }
    Object.assign(shown, { ui, missing, page: pageId, sub: s.route.sub ?? null });
    this._drawPager();
    if (missing || !pageId) {
      this._timers?.destroy();
      this._timers = null;
    } else {
      this._timers ??= screenTimers(st, open => { this._ambient?.pass?.hold("timer", open); this._coverBy("timer", open); });
      this._timers.update(ctx);
    }
  }

  // Ambient's pager (shell/pager.js): the screens and the views of the one on show, as the page says.
  _drawPager() {
    const ctx = this._ctxNow, el = this._el?.pager;
    if (!el) return;
    const page = ctx && this._shown.missing === false && ctx.ui === "ambient" && this._page ? pageOf(this._page.id) : null;
    let state = {};
    if (page) {
      // The views row only where the screen says which view is on show (the photo's caption has its own place).
      const views = page.views?.(ctx) ?? 1, at = page.view?.(ctx) ?? -1;
      state = { screens: page.screens?.(ctx) ?? null, views: views > 1 && at >= 0 ? { n: views, at } : null };
    }
    const html = pagerHtml(state);
    if (html !== el.innerHTML) el.innerHTML = html;
    this._el.stage.toggleAttribute("data-screens", !!state.screens && state.screens.n > 1);
  }

  _drawChrome(ctx, page) {
    const { dots, routineDots } = dotsOf(this._items);
    // Written only when the markup differs, so a tile's change on the page leaves the header and rail alone.
    const rail = ctx.ui === "dashboard" ? railHtml(ctx, { current: ctx.route.page, dots, routineDots }) : "";
    const top = headerHtml(ctx, { page, items: this._items, now: new Date() });
    if (rail !== this._chrome?.rail) this._el.side.innerHTML = rail;
    if (top !== this._chrome?.top) {
      const figure = figureIn(top), shown = this._el.top.querySelector(".fig");
      // Only the number is new: the focus, a press on it and the row beside it stay.
      if (figure && shown && this._chrome && aroundFigure(top) === aroundFigure(this._chrome.top)) morphElement(shown, figure);
      else this._el.top.innerHTML = top;
      markCompact(this._el.top);
    }
    const seg = this._el.top.querySelector(".seg");
    if (seg) { if (ctx.form === "phone") strip(seg, `${ctx.route.page}/${seg.querySelector('[aria-pressed="true"]')?.dataset.sub}`, this._el.top); else unstrip(seg); }
    // The width of what stands at the header's right on a phone, for a row that shares its line (widgets/appliance-rooms.js).
    const acts = this._el.top.querySelector(".acts");
    if (acts !== this._acts && typeof ResizeObserver === "function") {
      this._acts = acts;
      this._actsSize?.disconnect();
      this._actsSize = acts && new ResizeObserver(() => this._el.stage.style.setProperty("--acts", `${Math.ceil(acts.getBoundingClientRect().width)}px`));
      this._actsSize?.observe(acts);
    }
    this._chrome = { rail, top };
  }

  _mountPage(id, ctx) {
    const host = document.createElement("div");
    host.className = "view";
    this._el.body.append(host);
    const widget = (name, el, opts) => this._mountWidget(name, el, opts, ctx);
    const handle = pageOf(id).mount(host, ctx, { widget, session: this._ambient }) ?? {};
    this._page = { id, handle };
  }

  // A widget mounted for a page: tracked so it updates by its entities, destroyed with the page.
  _mountWidget(name, el, opts, ctx) {
    const mod = typeof name === "string" ? WIDGETS[name] : name;
    if (!mod?.mount) throw new Error(`ramka-app: no widget ${String(name)}`);
    const form = (c) => { if (c.form === "phone" && c.ui !== "ambient") el.dataset.form = "phone"; else delete el.dataset.form; };      // for the widget's own rules
    form(this._ctxNow ?? ctx);
    const inner = mod.mount(el, this._ctxNow ?? ctx, opts);
    const handle = {
      get entities() { return inner.entities; },
      update: (c) => { form(c); inner.update?.(c); },
      destroy: () => { this._widgets.delete(handle); inner.destroy?.(); },
    };
    this._widgets.add(handle);
    return handle;
  }

  _unmountPage() {
    for (const w of [...this._widgets]) w.destroy();
    this._widgets.clear();
    this._page?.handle.destroy?.();
    this._page = null;
  }

  _updateAll(ctx) {
    this._page?.handle.update?.(ctx);
    for (const w of this._widgets) w.update?.(ctx);
    this._updateSheet(ctx);
  }

  _updateSheet(ctx) {
    if (!this._sheet) return;
    const sheet = sheetOf(this._sheet.id);
    if (sheet?.sub) this._el.sheet.querySelector(".sh span").textContent = sheet.sub(ctx) ?? "";
    this._sheet.handle.update?.(ctx);
  }

  _resetAmbient() {
    this._pendingMachine = null;
    this._ambient?.batch?.destroy();
    this._ambient?.pass?.destroy();
    this._ambient = {};
  }

  _teardown() {
    this._stopBack();
    this._timers?.destroy();
    this._timers = null;
    this._closeSheet(false);
    this._unmountPage();
    this._resetAmbient();
    this._toasts?.clear();
    this._chrome = null;
    if (this._el) { this._el.body.replaceChildren(); this._el.side.replaceChildren(); this._el.top.replaceChildren(); }
  }

  // A local screen's way back to Ambient. The home's automation does it for a shared screen; here the
  // Dashboard shown, another page or a touch starts the time again.
  _waitForAmbient(ui, s, touched = false) {
    if (touched) this._waitSheet();
    if (!this._config?.local) return;
    // It has no stand to be put back on: that choice counts as a minute.
    const seconds = ui !== "dashboard" ? 0 : s.back === "stand" ? 60 : Number(s.back) || 0;
    const key = `${ui} ${s.route.page}/${s.route.sub ?? ""} ${seconds}`;
    if (key === this._backKey && !touched) return;
    this._stopBack();
    this._backKey = key;
    if (!(seconds > 0)) return;
    this._backTimer = setTimeout(() => {
      this._closeSheet(false);
      this._store.setUi(this._hass, "ambient");
      this._render(this._hass);
    }, seconds * 1000);
    this._backTimer?.unref?.();
  }
  // A window over Ambient closes by itself: nobody may be there to do it, and the screens stand still meanwhile.
  _waitSheet() {
    clearTimeout(this._sheetTimer);
    this._sheetTimer = this._sheet && this._ctxNow?.ui === "ambient" ? setTimeout(() => { if (this._ctxNow?.ui === "ambient") this._closeSheet(); }, SHEET_MS) : null;
    this._sheetTimer?.unref?.();
  }
  _stopBack() {
    clearTimeout(this._backTimer);
    this._backTimer = null;
    this._backKey = null;
  }

  _goMachine(target) {
    if (!hasPage("status",this._ctxNow) || !resolveTarget(this._ctxNow,target)) return;
    this._store.setUi(this._hass, "dashboard");
    this._go("status");
    const request = this._pendingMachine = { ...target };
    queueMicrotask(() => {
      if (this._pendingMachine !== request) return;
      this._pendingMachine = null;
      if (this._page?.id === "status" && !this._sheet) this._page.handle.openTarget(request,this._ctxNow);
    });
  }

  _go(route) {
    this._pendingMachine = null;
    if (!this._hass) return;
    if (this._sheet && this._shown.ui === "ambient") this._store.setUi(this._hass, "dashboard");
    this._closeSheet(false);
    this._store.go(this._hass, route);
    this._render(this._hass);
  }

  _openSheet(id) {
    if (id === "timers") { this._timers?.show(); return; }
    const sheet = sheetOf(id) ?? sheetOf("attn");
    const realId = sheetOf(id) ? id : "attn";
    this._closeSheet(false);
    const ctx = this._ctxNow;
    const el = this._el.sheet;
    el.innerHTML = sheetHtml(ctx, sheet);
    el.dataset.sheet = realId;
    el.classList.add("on");
    const handle = sheet.mount(el.querySelector(".sb"), ctx) ?? {};
    this._ambient?.pass?.hold("sheet", true);
    // A window with a keyboard rule of its own (the device's) has named its card by now.
    const card = el.querySelector(".card");
    // The others give the focus back to what opened them; the header may have been written anew meanwhile.
    const from = this.shadowRoot.activeElement, same = ["data-more", "data-centre", "data-attn"].find((a) => from?.hasAttribute(a));
    const end = card.hasAttribute("aria-label") ? null : keepKeyboard(card, this.shadowRoot, sheet.title?.(ctx) ?? "");
    const release = end && (() => { end(); return () => (from?.isConnected ? from : same && this.shadowRoot.querySelector(`[${same}]`))?.focus?.({ preventScroll: true }); });
    this._sheet = { id: realId, handle, release };
    this._waitSheet();
    if (this._ctxNow) this._ctxNow.sheet = realId;
    this._coverBy("sheet", true);
  }

  _closeSheet(render = true) {
    if (!this._sheet) return;
    this._sheet.handle.destroy?.();
    const refocus = this._sheet.release?.();
    this._sheet = null;
    this._waitSheet();
    this._ambient?.pass?.hold("sheet", false);
    const el = this._el.sheet;
    el.classList.remove("on");
    el.replaceChildren();
    delete el.dataset.sheet;
    if (this._ctxNow) this._ctxNow.sheet = null;
    this._coverBy("sheet", false);
    if (render) this._render(this._hass);
    refocus?.();
  }

  // Something came to lie over the page, or is gone. `onCover` is the page's optional hook for it: what moves there rests
  // meanwhile (the appliances), as the blur over it would be drawn anew with every frame.
  _coverBy(who, on) {
    if (this._covers.has(who) === on) return;
    if (on) this._covers.add(who); else this._covers.delete(who);
    if (!this._ctxNow) return;
    this._ctxNow.covered = this._covers.size > 0;
    this._page?.handle.onCover?.(this._ctxNow);
  }

  // Motion that slow drawing took from the machines (widgets/appliance.js) is given back when it is chosen anew, on whatever
  // page, and when the tablet wakes.
  _watchMotion(ctx) {
    if (!this._config.appliances_page) return;
    const was = this._motion, is = this._motion = { chosen: ctx.settings.appliances_motion, off: isTabletOff(ctx) };
    if (was && (was.chosen !== is.chosen || (was.off && !is.off))) measureAnew();
  }

  _startClock() {
    clearTimeout(this._tick);
    const now = new Date();
    this._tick = setTimeout(() => {
      const t = this.shadowRoot?.querySelector(".time");
      if (t && this._ctxNow) t.textContent = timeText(this._ctxNow, new Date());
      // A quiet sensor can expire without a HA change event.
      if (this._config?.air || this._config?.rooms?.some(r => r.co2)) this._render(this._hass, { force: true });
      this._startClock();
    }, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
  }

  // Ambient: up / down move to the next / previous screen of the rotation list, left / right step the
  // views of the screen on show. Dashboard: left / right step the page's views. A page with one view
  // ignores a step. A swipe never switches a device (it never clicks) and is ignored under a sheet.
  _onSwipe(dir) {
    if (this._el?.stage.querySelector(".timer-dialog[open], .amb dialog[open]")) return;
    if (!this._hass || this._shown.missing !== false || this._sheet) return;
    const ambient = this._shown.ui === "ambient";
    if (dir === "up" || dir === "down") {
      if (ambient) this._page?.handle.screen?.(dir === "up" ? 1 : -1);
      return;
    }
    if (ambient) { this._page?.handle.step?.(dir === "left" ? 1 : -1); return; }
    const page = this._shown.page ? pageOf(this._shown.page) : null;
    if ((page?.views?.(this._ctxNow) ?? 1) > 1) page.step?.(dir === "left" ? 1 : -1);
  }

  // What a pill tap may lead to on this screen: an available page, a registered sheet.
  _can() {
    return { page: (id) => hasPage(id, this._ctxNow), sheet: (id) => id === "attn" || !!sheetOf(id) };
  }

  _onClick(e) {
    const hass = this._hass;
    if (!hass || this._shown.missing || this._shown.missing === undefined) return;
    const path = e.composedPath().filter((n) => n?.nodeType === 1);
    const hit = (sel) => path.find((n) => n.matches(sel));

    // A window over Ambient has its own buttons, as on a page; a second quick tap on what lies under it does nothing.
    if (this._shown.ui === "ambient" && this._sheet && !path.includes(this._el.sheet)) return;
    if (this._shown.ui === "ambient" && !this._sheet) {
      if (hit("[data-rotation-pause]")) {
        this._page?.handle.pause?.();
        // The header is written anew; a key's press keeps the focus.
        if (e.detail === 0) this._el.top.querySelector("[data-rotation-pause]")?.focus();
        return;
      }
      if (this._page?.handle.tap?.(path)) return;
      const machine = hit("[data-machine-target]");
      if (machine) {
        this._goMachine({ kind:machine.dataset.kind, entity:machine.dataset.machineTarget, quick:machine.hasAttribute("data-quick") });
        return;
      }
      // Only the overview thumbnail can be enlarged. Full-screen photos already fill the stage.
      const thumbnail = hit('[data-widget="photo"]');
      if (thumbnail) { this._page.handle.enlarge(thumbnail); return; }
      if (hit("[data-close-photo]")) { this._page.handle.closePicture(); return; }
      if (hit(".amb dialog") && !hit("[data-go]")) return;
      // A tap anywhere opens the Dashboard's Home; a card its page, Controls the controls, the pill its item.
      let target = "home", sheet = null;
      if (hit("[data-tocontrols]")) target = hasPage("controls", this._ctxNow) ? "controls" : "home";
      else if (hit("[data-attn]")) { const a = pillAction(this._items, this._can()); if (a?.page) target = a.page; sheet = a?.sheet ?? null; }
      else { const g = hit("[data-go]"); if (g && hasPage(g.dataset.go, this._ctxNow)) target = g.dataset.sub ? { page: g.dataset.go, sub: g.dataset.sub } : g.dataset.go; }
      this._store.setUi(hass, "dashboard");
      this._go(target);
      if (sheet) this._openSheet(sheet);
      return;
    }

    if (path[0] === this._el.sheet || hit(".sheet .x")) { this._closeSheet(); return; }
    const el = hit("[data-attn], [data-centre], .rail [data-more], .rail [data-ambient], .pages [data-ambient], .rail [data-page], .pages [data-page], .seg > [data-sub], [data-open], [data-go]");
    if (!el) return;
    if (el.matches(".rail [data-more]")) {
      this._openSheet("more");
    } else if (el.matches("[data-centre]")) {
      this._openSheet("attn");
    } else if (el.matches("[data-attn]")) {
      const a = pillAction(this._items, this._can());
      if (a?.page) this._go(a.page);
      if (a?.sheet) this._openSheet(a.sheet);
    } else if (el.matches("[data-ambient]")) {
      this._closeSheet(false);
      this._store.setUi(hass, "ambient");
      this._render(hass);
    } else if (el.matches(".rail [data-page], .pages [data-page]")) {
      this._go(el.dataset.sub ? { page: el.dataset.page, sub: el.dataset.sub } : el.dataset.page);
    } else if (el.matches(".seg > [data-sub]")) {
      this._go({ page: this._shown.page, sub: el.dataset.sub });
    } else if (el.matches("[data-open]")) {
      // A line that leads to a page and its sheet (a weather notice: Climate, then the warnings).
      if (el.dataset.go && hasPage(el.dataset.go, this._ctxNow)) this._go(el.dataset.go);
      this._openSheet(el.dataset.open);
    } else if (hasPage(el.dataset.go, this._ctxNow)) {
      const detail = el.dataset.noticePlant && selectPlant(this._ctxNow, el.dataset.noticePlant);
      const row = detail && el.closest(".wl[data-key]");
      const ctx = this._ctxNow;
      this._go(el.dataset.sub ? { page: el.dataset.go, sub: el.dataset.sub } : el.dataset.go);
      if (detail) {
        this._openSheet("plants.plant");
        if (this._sheet?.id === "plants.plant" && row) void reviewPlant(ctx, row.dataset);
      }
    }
  }
}

if (!customElements.get("ramka-app")) customElements.define("ramka-app", RamkaApp);
