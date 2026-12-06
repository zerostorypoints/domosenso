// custom:pocket-app, the whole phone view: the shell around the pages. It sits alone in a
// `panel: true` view (Home Assistant's header stays above it) and draws
//   - the page of the current route (lib/router.js: #/, #/areas, #/area/<id>, #/climate, #/media,
//     #/power, #/plants, #/settings, #/floorplan), taken from pages/index.js, which also states the
//     page contract; the first version's #/rooms and #/room/<id> are replaced by their new hash;
//   - a bottom bar fixed to the bottom of the screen: Home, the person's chosen pages (their
//     settings, lib/settings.js, read once from Home Assistant; the home's defaults until then,
//     lib/router.js defaultBar) and
//     Settings, at most five;
//   - the colours of the person's Appearance (lib/theme.js): System follows the phone's
//     prefers-color-scheme, and a change of it repaints at once;
//   - a thin banner while Home Assistant is not connected (pages then get ctx.offline = true);
//   - a short toast above the bar when an action fails: a page or tile fires pocket-error with a
//     translation key (lib/report.js), the shell shows its text for TOAST_MS;
//   - snappy controls: one optimistic store (lib/optimistic.js) for every page; pages get hass
//     with the states their controls expect over the reported ones (ctx.hass) and the store
//     (ctx.optimistic); a send or a rollback redraws the page, each hass drops what it reports;
//   - one bottom sheet over the page and the bar (lib/sheet.js): a page opens it with
//     ctx.openSheet(spec), its content chosen by spec.kind (SHEETS: "trend", lib/trend-sheet.js;
//     "checks", "air", "lights", lib/detail-sheets.js; "forecast", lib/weather.js; "layers", the
//     floor plan's layer chips, lib/layer-sheet.js; "players", Media's player picker,
//     lib/player-sheet.js; "power", the meters behind the Power page's Now, pages/power-page.js), closed again with ctx.closeSheet(); the content is
//     updated with the page, and a new route closes it. Back closes it first. A route taken while a sheet is open takes the
//     place of the sheet's history entry, and a sheet's entry left behind (a reload, a return to
//     the dashboard) is cleared, so Back never stops at a sheet that is no longer there.
// Navigation sets location.hash: no reload, and the browser's back button returns.
//
//   type: custom:pocket-app
//   lang: en                 # the dashboard's language; Home Assistant's when missing; the
//                            # person's choice in Settings (lib/settings.js language) wins
//   rooms: [{id, name, area, type?, lights?, scenes?, climate?, air?, media?}]
//                            # the home inputs' defaults per HA area; the areas themselves are Home
//                            # Assistant's (lib/home-model.js), each with its type and main sensors
//                            # from the home store (lib/home-store.js), HA's area fields, these
//                            # defaults and the only candidate (SPEC-038)
//   outside: {temperature, humidity?, area?}   # optional; the defaults of its area: type outside
//   weather: weather.home    # optional
//   thresholds: {rooms: {<id>: {temp_low, temp_high, ...}}, outside: {...}, air: {<reading>: {fair, poor}}}
//   floorplan: true          # optional: the home has the floorplan component (its card, floorplan-card,
//                            # on the area pages and the floor plan view; the bar may offer the view)
//   plants: true             # optional: the home has the plants component; Plants is on the default bar
//   timers: [timer.x]        # optional: the timers Controls shows (pages/controls-page.js)
//   sound: {level, offset?, averages?}   # optional: the home has audio-sensor; Media's Sound tab
//                            # (lib/sound-panel.js, its card room-meter-card)

// The pages Home's Systems opens: off the bar, or opened from Systems, they get a way back to it.
import { SYSTEMS_PAGES } from "./lib/sections.js";
import { createT, language } from "./lib/i18n.js";
import { barTabs, defaultBar, legacyRoute, optionalPages, parseRoute, tabOf } from "./lib/router.js";
import { areasOf } from "./lib/areas.js";
import { readSettings, saveSettings, withDefaults } from "./lib/settings.js";
import { EMPTY, markPicked, saveArea, saveMedia, watchHome } from "./lib/home-store.js";
import { homeModel } from "./lib/home-model.js";
import { kindOf } from "./lib/kinds.js";
import { setText } from "./lib/page-kit.js";
import { applyTheme } from "./lib/theme.js";
import { createOptimistic } from "./lib/optimistic.js";
import { SHEET_STYLE, createSheet } from "./lib/sheet.js";
import * as trendSheet from "./lib/trend-sheet.js";
import { checks, air, lights, plants as plantsSheet, typedSheet } from "./lib/detail-sheets.js";
import { forecastSheet } from "./lib/weather.js";
import * as layerSheet from "./lib/layer-sheet.js";
import * as playerSheet from "./lib/player-sheet.js";
import * as sourceSheet from "./lib/source-sheet.js";
import * as sceneSheet from "./lib/scene-sheet.js";
import * as screenSheet from "./lib/screen-strip.js";
import * as trackSheet from "./lib/track-sheet.js";
import { powerSheet } from "./pages/power-page.js";
import { forgetPlan } from "./lib/plan-cache.js";
import { pages } from "./pages/index.js";
import { redirectAtStart } from "./lib/start.js";
import { resumeRoute } from "./lib/wifi-capture.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const translate = createT({ en, de, pl });

// Every Lovelace dashboard loads this module (a dashboard resource): on a device set to open the
// pocket at start (Settings → This device, lib/start.js), the app's first dashboard moves here.
try {
  redirectAtStart(window);
} catch {
  // never in the way of the dashboard that loads
}
const TOAST_MS = 3000;

// The sheets a page can open, by spec.kind; each on the page contract with the spec as well:
// render(ctx, spec) -> HTMLElement, update(el, ctx).
const SHEETS = { trend: trendSheet, checks, air, lights, forecast: forecastSheet, layers: layerSheet,
  players: playerSheet, power: powerSheet, sources: sourceSheet, scenes: sceneSheet, plants: plantsSheet,
  typed: typedSheet, screen: screenSheet, track: trackSheet };

const STYLE = `
  :host { display: block; }
  /* No horizontal scroll anywhere: nothing in the app is wider than the screen (clip, not hidden:
     no scroll container, so the page's vertical scroll and HA's pull-to-refresh stay HA's), and
     no sideways scroller inside it hands its overscroll on to the page. */
  .app { --bar: 64px; --safe: env(safe-area-inset-bottom, 0px);
         box-sizing: border-box; min-height: 100vh;
         /* The view sits under HA's header; dvh follows the phone's collapsing browser bars. */
         min-height: calc(100dvh - var(--kiosk-header-height, var(--header-height, 56px)) - env(safe-area-inset-top, 0px));
         overflow-x: clip; overscroll-behavior: none;
         background: var(--bg); color: var(--fg);
         font-family: -apple-system, "SF Pro Text", Roboto, system-ui, sans-serif; font-weight: 400;
         -webkit-font-smoothing: antialiased; }
  .app * { overscroll-behavior-x: none; }
  .offline { background: var(--warn); color: var(--on-warn); font-size: 12.5px; text-align: center;
             padding: 6px 16px; }
  .offline[hidden] { display: none; }
  /* Room under the page for the fixed bar and the phone's home indicator. A finger moves the page
     only up and down (pinch zoom stays); the pages' own sideways gestures handle themselves. */
  main { padding: 12px 16px calc(var(--bar) + var(--safe) + 16px); touch-action: pan-y pinch-zoom;
         padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
  .headless main { padding-top: max(12px, calc(env(safe-area-inset-top, 0px) + 4px)); }
  .ha-menu { position: absolute; left: -6px; top: 50%; transform: translateY(-50%); width: 44px; height: 44px;
             margin: 0; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--fg); cursor: pointer;
             display: flex; align-items: center; justify-content: center; --mdc-icon-size: 24px;
             -webkit-tap-highlight-color: transparent; }
  .ha-menu:focus-visible, .ha-back:focus-visible { outline: 2px solid var(--acc); outline-offset: -2px; }
  .ha-back { position: absolute; left: 34px; top: 50%; transform: translateY(-50%); width: 44px; height: 44px;
             margin: 0; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--acc); cursor: pointer;
             display: flex; align-items: center; justify-content: center; --mdc-icon-size: 30px;
             -webkit-tap-highlight-color: transparent; }
  /* The toast rides on the bar: absolute inside the fixed nav, just above its top edge. */
  .toast { position: absolute; left: 16px; right: 16px; bottom: calc(100% + 8px); box-sizing: border-box;
           padding: 12px 16px; border-radius: 14px; font-size: 16px; line-height: 1.3;
           background: var(--fg); color: var(--bg); box-shadow: 0 4px 16px rgba(0, 0, 0, .18); }
  /* Hidden visually, not display:none: the role=alert element must stay in the layout for screen
     readers to announce its text when it changes. */
  .toast:not(.show) { opacity: 0; pointer-events: none; }
  /* Fixed to the screen, not sticky in the card: a sticky bar drifted with iOS's rubber-band
     scroll and with sideways drags. It spans the card's own box (--bar-left, --bar-width:
     _placeBar measures it), so beside HA's sidebar (a phone in landscape, a wide screen) it starts
     where the sidebar ends; HA sets no variable for that width. Its background runs to the very
     bottom: the safe area is padding inside it, and the phone's side insets in landscape too. */
  nav { position: fixed; left: var(--bar-left, 0px); width: var(--bar-width, 100%); bottom: 0; z-index: 4;
        box-sizing: border-box; height: calc(var(--bar) + var(--safe)); padding-bottom: var(--safe);
        padding-left: env(safe-area-inset-left, 0px); padding-right: env(safe-area-inset-right, 0px);
        display: flex; justify-content: space-around; align-items: stretch;
        touch-action: none; overscroll-behavior: none;
        background: var(--card);
        background: color-mix(in srgb, var(--card) 92%, transparent);
        -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
        border-top: 1px solid var(--line); }
  .tab { flex: 1 1 0; min-width: 44px; min-height: 44px; margin: 0; padding: 6px 0 4px;
         border: 0; background: none; color: var(--mut); font: inherit; font-size: 11.5px;
         display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
         cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .tab ha-icon { --mdc-icon-size: 24px; }
  .tab.active { color: var(--acc); }
  .tab:focus-visible { outline: 2px solid var(--acc); outline-offset: -4px; border-radius: 12px; }
  /* A phone on its side has little height (under 480 px): the bar is 48 px, the icon beside its
     label, as iOS's compact tab bar and Android's 48 dp target; the page keeps the rest. */
  @media (orientation: landscape) and (max-height: 480px) {
    .app { --bar: 48px; }
    .tab { flex-direction: row; gap: 6px; padding: 0 4px; font-size: 12.5px; }
    .tab ha-icon { --mdc-icon-size: 22px; }
  }
${SHEET_STYLE}
`;

class PocketApp extends HTMLElement {
  constructor() {
    super();
    this._onHash = () => { this._trimTrail(); this._route(); };
    this._onScheme = () => this._paint();
    this._onPop = () => this._sheet?.onPopState();
    // Home Assistant's sidebar opens only from a menu button (the pocket's, or HA's own in its
    // header on a wide screen): the Companion app's swipe from the left edge also asks for it
    // (hass-toggle-menu), which on a phone fights the way back; on this dashboard it is ignored.
    this._onToggleMenu = (event) => {
      if (this._ownMenu) return;
      if (event.composedPath().some((node) => node?.localName === "ha-menu-button")) return;
      event.stopImmediatePropagation();
    };
    this._onResize = () => this._placeBar();
    this.toastMs = TOAST_MS;
    this._settings = withDefaults({});
    this._saveQueue = Promise.resolve();
    this._trail = [];   // the in-app steps of this page load, for the back arrows (_back)
    this._savesApplied = 0;
    // A failure or a silence after the page that sent it has gone: the toast still shows.
    this._optimistic = createOptimistic({ report: (_el, key) => this._showToast(key) });
    this._optimistic.onChange = () => this._route();
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("pocket-app: a config is required");
    this._config = { ...config, rooms: Array.isArray(config.rooms) ? config.rooms : [] };
    // Until the person's settings are read, the home's default bar (Plants with plants).
    if (!this._settingsRead) this._settings = withDefaults({}, defaultBar(this._config));
    if (this._root) {
      this._key = null;   // a new config (the editor, a reload of the dashboard) renders the page anew
      this._route();
    }
  }

  set hass(hass) {
    this._hass = hass;
    this._watchHome(hass);
    // Offline: the floor plan is read again after the reconnect (lib/plan-cache.js).
    if (hass?.connected === false) forgetPlan();
    this._optimistic.update(hass);
    if (!this._root) this._build();
    const retry = this._settingsRetry && hass?.connected !== false;
    if (!this._settingsAsked || retry) this._loadSettings(hass);
    this._refresh();
  }

  // Reads the settings once. A read that fails while Home Assistant is not connected is tried
  // again with the next hass that is. A read that lands after a save has been applied is older
  // than what the bar shows, and is dropped.
  _loadSettings(hass) {
    this._settingsAsked = true;
    this._settingsRetry = false;
    const saves = this._savesApplied;
    readSettings(hass, defaultBar(this._config)).then(
      (settings) => {
        this._settingsRead = true;
        if (this._savesApplied === saves) this._applySettings(settings);
      },
      () => { if (hass?.connected === false) this._settingsRetry = true; });
  }

  // Saves run one after another (each reads, merges and writes), so two saves never interleave
  // and lose a field; a failed save does not stop the next one.
  _saveSettings(patch) {
    const run = this._saveQueue.then(() => saveSettings(this._hass, patch, defaultBar(this._config))).then((settings) => {
      this._savesApplied += 1;
      this._settingsRead = true;
      return this._applySettings(settings);
    });
    this._saveQueue = run.catch(() => {});
    return run;
  }

  get hass() {
    return this._hass;
  }

  // The home store, watched from the first hass on (a new connection watches again), and the
  // area registry's sensor fields when the frontend's hass.areas does not carry them.
  _watchHome(hass) {
    if (!hass || this._homeConn === hass.connection) return;
    this._homeConn = hass.connection;
    this._stopHome?.();
    this._stopHome = watchHome(hass, (value) => {
      this._home = value;
      this._modelKey = null;
      if (this._root) this._refresh();
    });
  }

  _areaFields(hass) {
    if (!hass?.areas || this._fieldsFor === hass.areas) return;
    this._fieldsFor = hass.areas;
    const carries = Object.values(hass.areas).some((area) => "temperature_entity_id" in area);
    if (carries || typeof hass.callWS !== "function") return;
    hass.callWS({ type: "config/area_registry/list" }).then((list) => {
      this._fields = Object.fromEntries((list ?? []).map((a) => [a.area_id,
        { temperature_entity_id: a.temperature_entity_id ?? null, humidity_entity_id: a.humidity_entity_id ?? null }]));
      this._modelKey = null;
      if (this._root) this._refresh();
    }, () => {});
  }

  // The areas (lib/home-model.js), made again only when what they are made of changes: the
  // registries, the store, the config, the set of states (a new sensor's device class).
  _model() {
    const hass = this._hass;
    this._areaFields(hass);
    const key = [hass?.areas, hass?.floors, hass?.entities, hass?.devices, this._home, this._config, this._fields,
      Object.keys(hass?.states ?? {}).length];
    if (this._modelKey && key.every((part, i) => part === this._modelKey[i])) return this._modelValue;
    this._modelKey = key;
    this._modelValue = homeModel(hass, this._config, this._home ?? EMPTY, { areaFields: this._fields });
    // The pages build their layout from the areas once: a change of what an area has (another
    // main sensor, a type, a new area) builds the page again, under any open sheet.
    const shape = JSON.stringify(this._modelValue.rooms.map((r) => [r.id, r.name, r.type, r.checked, r.climate, r.air, r.indicators,
      r.lights, r.scenes]));
    if (this._modelShape !== undefined && shape !== this._modelShape) this._rebuildPage = true;
    this._modelShape = shape;
    this._recordPicks(this._modelValue.pending);
    return this._modelValue;
  }

  // The one-time automatic choices (SPEC-038 §3.5), recorded by an administrator's Pocket only, each
  // once per page load: climate into Home Assistant's own area fields, the others into the store.
  _recordPicks(pending) {
    const hass = this._hass;
    if (hass?.user?.is_admin !== true || !this._home || typeof hass.callWS !== "function") return;
    this._recorded ??= new Set();
    for (const item of pending) {
      const key = `${item.area}/${item.kind}`;
      if (this._recorded.has(key)) continue;
      this._recorded.add(key);
      const kind = kindOf(item.kind);
      const run = kind?.ha
        ? hass.callWS({ type: "config/area_registry/update", area_id: item.area,
          ...Object.fromEntries(Object.entries(kind.fields).map(([reading, field]) => [field, item.readings?.[reading] ?? null])) })
          .then(() => markPicked(hass, item.area, item.kind))
        : markPicked(hass, item.area, item.kind, item.choice);
      run.catch(() => {});
    }
  }

  // An area setting chosen in Pocket (an administrator): climate into Home Assistant's area fields
  // (and "none" into the store), every other kind and the type into the store.
  async _setArea(areaId, change) {
    const hass = this._hass;
    if (hass?.user?.is_admin !== true) throw new Error("pocket: only an administrator changes area settings");
    if (change.kind) {
      const kind = kindOf(change.kind);
      if (kind?.ha) {
        const readings = change.readings ?? {};
        const fields = Object.fromEntries(Object.entries(kind.fields).map(([reading, field]) => [field, readings[reading] ?? null]));
        // None: the mark first, so a failed second write never lets a later pick undo it; a choice:
        // HA's field first, then the mark goes.
        if (change.choice === null) {
          await saveArea(hass, areaId, { [kind.id]: "none" });
          await hass.callWS({ type: "config/area_registry/update", area_id: areaId, ...fields });
        } else {
          await hass.callWS({ type: "config/area_registry/update", area_id: areaId, ...fields });
          await saveArea(hass, areaId, { [kind.id]: undefined });
        }
        return;
      }
      const patch = { [kind.id]: change.choice === null ? "none" : change.choice };
      if (change.readings !== undefined) patch[`${kind.id}_readings`] = change.readings;
      await saveArea(hass, areaId, patch);
      return;
    }
    if ("type" in change) await saveArea(hass, areaId, { type: change.type ?? undefined });   // null: back to the default
    if ("checked" in change) await saveArea(hass, areaId, { checked: change.checked === true });
  }

  getCardSize() {
    return 12;
  }

  connectedCallback() {
    window.addEventListener("hass-toggle-menu", this._onToggleMenu, true);
    window.addEventListener("hashchange", this._onHash);
    window.addEventListener("resize", this._onResize);
    if (typeof ResizeObserver === "function") {
      this._resize ??= new ResizeObserver(this._onResize);
      this._resize.observe(this);
    }
    this._placeBar();
    window.addEventListener("popstate", this._onPop);
    this._scheme = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
    this._scheme?.addEventListener?.("change", this._onScheme);
    this._sheet?.clearStale();
    if (this._root) this._paint();
    if (this._root) this._route();   // the hash may have changed while the card was away
  }

  disconnectedCallback() {
    window.removeEventListener("hass-toggle-menu", this._onToggleMenu, true);
    window.removeEventListener("hashchange", this._onHash);
    window.removeEventListener("resize", this._onResize);
    this._resize?.disconnect();
    window.removeEventListener("popstate", this._onPop);
    this._sheet?.dismiss();
    this._scheme?.removeEventListener?.("change", this._onScheme);
  }

  // The fixed bar over the card's own box: left and width in the viewport (HA's sidebar, when it
  // stands beside the view, moves the box). An unmeasured box (0 wide) keeps the last values.
  _placeBar() {
    const box = this.getBoundingClientRect?.();
    if (!box || !(box.width > 0)) return;
    const left = `${Math.round(box.left)}px`;
    const width = `${Math.round(box.width)}px`;
    if (this.style.getPropertyValue("--bar-left") !== left) this.style.setProperty("--bar-left", left);
    if (this.style.getPropertyValue("--bar-width") !== width) this.style.setProperty("--bar-width", width);
    // Without HA's header above it (kiosk-mode hides it on a phone) the card starts at the top of
    // the screen: the page then keeps clear of the status bar and the notch itself.
    const headless = box.top + (window.scrollY || 0) < 8;
    this._app?.classList.toggle("headless", headless);
  }

  // The menu button left of a page's title (its first .top row): it opens Home Assistant's own
  // sidebar (the hass-toggle-menu event, as HA's header button does), so HA's menu is at hand
  // where kiosk-mode hides the header; elsewhere it is there too, for one behaviour everywhere.
  _addMenu(pageEl) {
    const top = pageEl?.querySelector?.(".top");
    if (!top || top.querySelector(":scope > .ha-menu")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ha-menu";
    button.innerHTML = `<ha-icon icon="mdi:menu"></ha-icon>`;
    button.setAttribute("aria-label", this._t("card.pocket.menu"));
    button.addEventListener("click", () => {
      this._ownMenu = true;
      try {
        this.dispatchEvent(new Event("hass-toggle-menu", { bubbles: true, composed: true }));
      } finally {
        this._ownMenu = false;
      }
    });
    // Inline: it wins over every page's own .top padding, whatever its selector.
    top.style.position = "relative";
    top.style.paddingLeft = "44px";
    top.prepend(button);
    // A page opened from Systems has a way back to it beside the menu button, on the bar or not;
    // one off the bar has it however it was reached (no tab to return by). A page with its own back
    // (an area, a floor plan from an area) has a routeId; Controls' status view is still Controls.
    const page = this._current?.page;
    const onBar = (this._barIds ?? "").split(" ").includes(page);
    const own = this._current?.id != null && page !== "controls";
    if (SYSTEMS_PAGES.includes(page) && !own && (this._fromSystems || !onBar)) {
      const back = document.createElement("button");
      back.type = "button";
      back.className = "ha-back";
      back.innerHTML = `<ha-icon icon="mdi:chevron-left"></ha-icon>`;
      back.setAttribute("aria-label", this._t("card.pocket.back_systems"));
      // Back through history when Systems is the entry under this page, so the phone's own back
      // and this arrow agree; else to Systems as a new entry.
      back.addEventListener("click", () => {
        if (this._fromSystems) window.history.back();
        else this._navigate("#/systems");
      });
      top.style.paddingLeft = "80px";
      top.prepend(back);
    }
  }

  // The language of every word: the person's choice in Settings, else the dashboard's
  // (config.lang), else Home Assistant's.
  _lang() {
    const chosen = this._settings?.language;
    if (chosen && chosen !== "auto") return chosen;
    return this._config?.lang || language(this._hass);
  }


  _t(key, vars) {
    return translate({ locale: { language: this._lang() } }, key, vars);
  }

  // The card config as the pages read it: the rooms are the home's areas (lib/home-model.js) and
  // the comfort ranges keyed by HA area; there is no Outside of the card's own any more.
  _areasConfig() {
    const model = this._model();
    if (this._areasFor === model) return this._areasValue;
    this._areasFor = model;
    const { outside, ...config } = this._config ?? {};
    // A Not assigned area is not in Pocket's views; Settings → Areas reads ctx.home.model, all of them.
    this._areasValue = { ...config, rooms: model.rooms.filter((room) => room.type !== "none"), thresholds: model.thresholds };
    return this._areasValue;
  }

  // The page contract's ctx (pages/index.js), built fresh for each render and update.
  _ctx() {
    return {
      hass: this._optimistic.view(this._hass),
      optimistic: this._optimistic,
      config: this._areasConfig(),
      home: { model: this._model(), admin: this._hass?.user?.is_admin === true, loaded: !!this._home,
        set: (areaId, change) => this._setArea(areaId, change),
        media: this._home?.media ?? {}, setMedia: (patch) => saveMedia(this._hass, patch) },
      t: (key, vars) => this._t(key, vars),
      navigate: (route, options) => this._navigate(route, options),
      back: (fallback) => this._back(fallback),
      lang: this._lang(),
      offline: this._hass?.connected === false,
      routeId: this._current?.id,
      routeItem: this._current?.item,
      settings: this._settings,
      saveSettings: (patch) => this._saveSettings(patch),
      openSheet: (spec, options) => this._openSheet(spec, options),
      closeSheet: () => { if (this._sheet?.isOpen) this._sheet.close(); },
    };
  }

  // The person's settings, read or just saved: the bar follows them.
  _applySettings(settings) {
    const lang = this._lang();
    this._settings = settings;
    // Another language: every page builds some words once, so the page is built anew.
    if (this._root && this._lang() !== lang) {
      this._paint();
      this._key = null;
      this._route();
      return settings;
    }
    if (this._root) {
      this._paint();
      this._renderBar();
      // The page shows them too (Settings): an update of the page in place, never a new one, so a
      // save does not rebuild the page under the finger.
      if (this.isConnected && this._page && this._pageEl) this._page.update(this._pageEl, this._ctx());
    }
    return settings;
  }

  _build() {
    this._root = this.attachShadow({ mode: "open" });
    this._root.innerHTML = `
      <style>${STYLE}</style>
      <div class="app">
        <div class="offline" role="status" hidden></div>
        <main></main>
        <nav>
          <div class="toast" role="alert"></div>
        </nav>
      </div>`;
    this._app = this._root.querySelector(".app");
    this._main = this._root.querySelector("main");
    this._banner = this._root.querySelector(".offline");
    this._toast = this._root.querySelector(".toast");
    this._nav = this._root.querySelector("nav");
    this._app.addEventListener("pocket-error", (e) => this._showToast(e.detail?.key));
    this._sheet = createSheet(this._app, { t: (key, vars) => this._t(key, vars) });
    this._sheet.clearStale();   // a reload while a sheet was open
    this._sheet.onRestore = (content) => this._updateSheet(content);
    this._tabs = [];
  }

  // A #/area/<id> whose id is none of the areas (lib/areas.js: the rooms and the Outside).
  // The page to show instead of a route to an area this home does not have: Areas for an area page,
  // Settings → Areas for an area's settings; null when the route is fine. Before the first hass,
  // no area is unknown yet.
  _unknownArea(route) {
    // Before the first hass, or while Home Assistant has given no areas yet, nothing is unknown.
    if (!this._hass || (this._hass.areas && !Object.keys(this._hass.areas).length && !this._config?.rooms?.length)) return null;
    const id = route.page === "area" ? route.id : route.page === "settings" && route.id === "areas" ? route.item : undefined;
    if (id === undefined) return null;
    const known = route.page === "area" ? areasOf(this._areasConfig()) : this._model().rooms;
    if (known.some((area) => area.id === id)) return null;
    return route.page === "area" ? "#/areas" : "#/settings/areas";
  }

  // options.replace: the route takes the place of the current history entry (area-to-area swipes,
  // so Back returns to Areas rather than through every area).
  _navigate(route, { replace = false, from = null } = {}) {
    route = legacyRoute(route) ?? route;
    // Where the page about to open was opened from: Systems gives it a back arrow (_addMenu).
    this._pendingFrom = from;
    route = this._unknownArea(parseRoute(route)) ?? route;
    // From an open sheet: the route takes the sheet's entry, so Back goes to the page under it.
    if (this._sheet?.ownsEntry()) replace = true;
    if (replace && window.location.hash !== route) {
      // The entry now shows another page: the trail's last step leads there instead (compared with
      // the hash before it is replaced, so a swipe or a route from a sheet keeps the way back).
      const before = window.location.hash;
      window.history.replaceState(window.history.state, "", route);
      const last = this._trail.at(-1);
      if (last && last.to === before) last.to = route;
      this._route();
      return;
    }
    if (window.location.hash !== route) this._trail.push({ from: window.location.hash, to: route });
    // Setting the hash fires hashchange later; routing now keeps the tap instant, and the later
    // event finds the page already in place (an update, not a new page).
    if (window.location.hash !== route) window.location.hash = route;
    this._route();
  }

  // The way a page's back arrow goes (ctx.back): to the page it was opened from inside Pocket, by the
  // history, as the phone's own Back would; a page opened from a link or a reload has no such page
  // and goes to `fallback` (its list, its parent). The trail is the in-app steps of this page load;
  // a hash change that is not its last step (the phone's Back, a link) trims it to the steps still
  // standing.
  _back(fallback) {
    const last = this._trail.at(-1);
    if (last && last.to === window.location.hash && last.from !== last.to) {
      this._trail.pop();
      window.history.back();
      return;
    }
    this._navigate(fallback);
  }

  _trimTrail() {
    while (this._trail.length && this._trail.at(-1).to !== window.location.hash) this._trail.pop();
  }

  // Shows the page of location.hash: a new element when the route changed, else an update.
  _route() {
    if (!this._root || !this._config) return;
    // A link of the first version (#/rooms, #/room/<id>): its new hash, in place of the old entry.
    const legacy = legacyRoute(window.location.hash);
    if (legacy) window.history.replaceState(window.history.state, "", legacy);
    // The Companion app returns from the iPhone Shortcut to the dashboard without a hash (its navigate drops
    // it, on the page already open or a new one): a Measure still waiting for its reading reopens the Wi-Fi
    // survey. A tap on Home (#/) is the person's choice and stays (SPEC-045 Amendment 1).
    if (this._config.wifi_survey && (window.location.hash === "" || window.location.hash === "#")) {
      let storage = null;
      try {
        storage = window.localStorage;
      } catch {
        // blocked storage: nothing waits
      }
      const resume = storage && resumeRoute(storage, Date.now());
      if (resume) window.history.replaceState(window.history.state, "", resume);
    }
    let route = parseRoute(window.location.hash);
    const instead = this._unknownArea(route);
    if (instead) {
      // An area this dashboard does not have (an old link, a removed room): Areas (or Settings →
      // Areas) instead, in place of the bad entry so back does not return to it. Pages never see an
      // unknown routeId.
      window.history.replaceState(window.history.state, "", instead);
      route = parseRoute(instead);
    }
    const key = `${route.page}/${route.id ?? ""}/${route.item ?? ""}`;
    // Opened from Systems, it keeps its way back while it stays the same page (a switch of its
    // own views is still that page); another page forgets it.
    if (route.page !== this._current?.page) this._fromSystems = this._pendingFrom === "systems";
    this._pendingFrom = null;
    this._current = route;
    if (key !== this._key) {
      this._key = key;
      this._rebuildPage = false;   // a new page is built anyway: a pending rebuild is done
      this._page = pages[route.page];
      this._pageEl = this._page.render(this._ctx());
      this._sheet.dismiss();
      this._main.replaceChildren(this._pageEl);
      this._renderBar();
      this._addMenu(this._pageEl);
      return;
    }
    if (this._barLang !== this._lang()) this._renderBar();
    const ctx = this._ctx();
    if (this._rebuildPage) {
      this._rebuildPage = false;
      this._pageEl = this._page.render(ctx);
      this._main.replaceChildren(this._pageEl);
      this._addMenu(this._pageEl);
      if (this._sheet.isOpen) this._updateSheet(this._sheet.content, ctx);
      return;
    }
    this._page.update(this._pageEl, ctx);
    if (this._sheet.isOpen) this._updateSheet(this._sheet.content, ctx);
  }

  // A page's ctx.openSheet(spec, {stack?}): the sheet of spec.kind, in place of any open one, or
  // with stack on top of it (Back returns to it). False for a kind the shell does not know.
  _openSheet(spec, { stack = false } = {}) {
    const kind = SHEETS[spec?.kind];
    if (!kind || !this._sheet) return false;
    const content = kind.render(this._ctx(), spec);
    content._sheetKind = kind;
    this._sheet.open(content, spec.title, { stack });
    return true;
  }

  // The shown sheet's content, patched by its own kind (a stacked sheet that comes back too).
  _updateSheet(content, ctx = this._ctx()) {
    content?._sheetKind?.update(content, ctx);
  }

  // The bar's buttons are rebuilt only when the person's choice of pages changes.
  _renderBar() {
    const tabs = barTabs(this._settings?.bar ?? defaultBar(this._config), { without: optionalPages(this._config) });
    const ids = tabs.map((tab) => tab.page).join(" ");
    if (ids !== this._barIds) {
      this._barIds = ids;
      this._tabs = tabs.map((tab) => {
        const button = document.createElement("button");
        button.className = "tab";
        button.type = "button";
        button.dataset.page = tab.page;
        button.innerHTML = `<ha-icon icon="${tab.icon}"></ha-icon><span class="label"></span>`;
        button.addEventListener("click", () => this._navigate(tab.route));
        return button;
      });
      this._nav.replaceChildren(this._toast, ...this._tabs);
    }
    const active = tabOf(this._current?.page, tabs.map((tab) => tab.page));
    this._barLang = this._lang();
    tabs.forEach((tab, i) => {
      const button = this._tabs[i];
      const label = this._t(`card.pocket.nav.${tab.page}`);
      button.querySelector(".label").textContent = label;
      button.setAttribute("aria-label", label);
      button.classList.toggle("active", tab.page === active);
      if (tab.page === active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  }

  _showToast(key) {
    if (!key) return;
    this._toast.textContent = this._t(key);
    this._toast.classList.add("show");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this._toast.classList.remove("show");
      this._toast.textContent = "";
    }, this.toastMs);
  }

  // The person's Appearance over the phone's scheme (read now: the card may be built before it is
  // connected) and Home Assistant's theme.
  _paint() {
    const scheme = this._scheme ?? window.matchMedia?.("(prefers-color-scheme: dark)");
    applyTheme(this._app, this._hass, { mode: this._settings?.theme, systemDark: scheme?.matches === true });
  }

  _refresh() {
    this._paint();
    const offline = this._hass?.connected === false;
    this._banner.hidden = !offline;
    setText(this._banner, offline ? this._t("card.pocket.offline") : "");
    this._app.classList.toggle("is-offline", offline);
    this._route();
  }
}

if (!customElements.get("pocket-app")) customElements.define("pocket-app", PocketApp);
