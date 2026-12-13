// The tap and swipe gestures of the whole screen, optionally a target in the bottom-right corner
// that pauses and resumes the rotation (SPEC-026), and optionally invisible targets in the top
// corners as a way out of the kiosk dashboard. The Ramka's own dashboard passes no `left` or
// `right` since 0.13.0: its way out is the Exit button on the controls (tap-button-card's
// `navigate`), because the corners covered the floor plan's bar.
//
//   type: custom:corner-taps-card
//   left: /lovelace/0                       # optional: tap the top-left corner: the Overview
//   right: /dashboard-ramka/ramka?disable_km   # optional, top-right: this dashboard, kiosk-mode off
//   size: 72                                # px, square, default 72
//   padding: 8                              # px, optional: the sections view's outer padding
//                                           # and its gaps, all set to this (HA's own are 32 px
//                                           # at the sides, 24 px top and between rows)
//   floating_section: true                  # the containing section holds only floating overlays
//   tap:                                    # optional: a tap anywhere else on the screen
//     entity: input_select.ramka_mode
//     states: [ambient, controls]           # ... while this entity is in one of these states
//     script: script.ramka_show_controls   # ... runs this script (shows / keeps the controls)
//     shows: controls                       # optional: the state the script leads to. A tap made
//                                           # while the entity is in another state lays a clear
//                                           # shield over the screen, so the same touch cannot
//                                           # land on a card the new page draws under the finger;
//     shield_ms: 700                        # it lifts this long after the entity reaches `shows`
//                                           # (or after 3 s at the most)
//   swipe:                                  # optional: a swipe (80 px or more, under 1.5 s,
//     - conditions:                         # 1.5 times more along its direction than across)
//         - entity: input_select.ramka_mode   # anywhere; a list of rules, the first whose
//           states: [controls]              # conditions all hold wins (one rule may also be
//                                           # given on its own)
//       prevent_vertical_scroll: true       # keep the page still during a vertical swipe
//       up: script.ramka_swipe_up   # ... finger moved up: this script
//       down: script.ramka_swipe_down   # ... finger moved down: this one (each is optional)
//     - conditions: [{entity: input_select.ramka_mode, states: [ambient]}]
//       up: script.ramka_ambient_next
//       left: script.ramka_view_next    # ... finger moved to the left
//       right: script.ramka_view_prev   # ... finger moved to the right
//   pause:                                  # optional: a target in the bottom-right corner,
//     entity: input_boolean.ramka_paused    # there while the conditions hold; a tap runs `resume`
//     conditions: [{entity: input_select.ramka_mode, states: [ambient]}]   # while the entity is
//     pause: script.ramka_pause             # on (a play button shows then), else `pause`. Never
//     resume: script.ramka_resume           # a tap anywhere. Size: `size`.
//   reload: input_button.ramka_reload   # optional: a press reloads this page in place
//                                           # (after a deploy). The Companion app's
//                                           # command_webview would open a new hidden copy of
//                                           # the app instead, on every call.
//   reload_path: /ramka-start-en/wall       # optional: the press goes to this path first (pushState),
//                                           # then reloads: the screen's Ramka NG start page, which
//                                           # forwards to the frontend its select now holds
//   zone:                                   # optional (SPEC-083): the ambient top zone, while these
//     entity: input_select.ramka_mode       # hold on this dashboard: --ramka-zone-h (lib/ramka-zone.js)
//     states: [ambient]                     # on the page, the view's top padding grown by it, this
//                                           # card's section out of the grid, and the screen's quiet
//                                           # title drawn at the zone's top left
//
// The zone: the property and the view's mark change in one call (the hass update that switches the
// sections' visibility), so the padding and the screens' heights change in the same frame. The view's style
// reads the property for the padding; the mark only lets this card's section (the floating cards: the
// weather banner, the warnings, the notices, the timer) leave the grid, so its zero-height cards and their
// gaps no longer push the screen down. The title is one fixed element of the page body, under every other
// layer (z-index 7, LAYERS.zoneTitle).
//
// The targets are appended to document.body (fixed position, above everything); the card
// itself hides like a false conditional card, so the grid gives it no row. Navigation is a full
// page load inside the app's WebView (pushState + reload), which is what kiosk-mode needs to
// read ?disable_km.
//
// The document listeners and the corner targets exist once per page, not per card instance,
// and act only while the page is on the dashboard the card was first seen on. Home Assistant
// builds a new instance whenever it rebuilds the dashboard, and takes the hidden card out of
// the page while its connectedCallback is still running, so disconnectedCallback came first
// and the listeners added after it were never removed: each rebuild left one more listener
// (2026-10-16: every tap ran show_controls twice, and an orphan whose hass no longer updated
// sent the controls back to ambient). The handlers now work through the instance that
// Home Assistant still feeds with hass; an orphan gets no hass and drops out by itself.

import { ZONE_EVENT, ZONE_H, ZONE_TOP, ZONE_LEFT, ZONE_HALF, ZONE_HALF_SHARED, setZone, placeZone, reportLeftEnd, zoneOn, zoneCovered, zoneTitle,
  zoneLeftHeld } from "./lib/ramka-zone.js";

function cornerTapsPage() {
  return (window.__cornerTapsPage ??= { card: null, installed: false, base: null, els: [], pause: null });
}

// The sections view of the dashboard on screen, through Home Assistant's shadow roots; null before it exists.
function findView() {
  try {
    return document.querySelector("home-assistant").shadowRoot.querySelector("home-assistant-main").shadowRoot
      .querySelector("ha-panel-lovelace").shadowRoot.querySelector("hui-root").shadowRoot.querySelector("hui-sections-view");
  } catch (e) { return null; }
}

// The page is still on the dashboard the card was first seen on (the first two path segments).
function onBoard(page) {
  return page.base != null && window.location.pathname.split("/").slice(0, 2).join("/") === page.base;
}

// The zone's quiet title: the last one published, while the zone exists. When the weather banner shares the
// left half the title keeps room for it, and its right edge (where the banner starts) goes on the root.
function drawTitle(page) {
  const el = page.title;
  if (!el) return;
  // Hidden while the notice banner covers the zone (outside kiosk mode it would show below it).
  const text = zoneOn() && !zoneCovered() ? zoneTitle() : null;
  if (text !== page.titleText) {
    page.titleText = text;
    el.textContent = text ?? "";
  }
  el.style.display = text ? "block" : "none";
  el.style.maxWidth = zoneLeftHeld() ? ZONE_HALF_SHARED : ZONE_HALF;
  measureTitle(page);
}

// The title's right edge: read when the title, its maximum width or the zone's box changed, and by the
// ResizeObserver on the title when its width changes (the font arrives); never on a hass update.
function measureTitle(page, resized = false) {
  const el = page.title, style = document.documentElement.style;
  const box = ["x", "y", "w"].map((k) => style.getPropertyValue(`--ramka-zone-${k}`)).join();
  const key = `${page.titleText}|${el.style.maxWidth}|${box}`;
  if (key === page.titleKey && !resized) return;
  page.titleKey = key;
  reportLeftEnd(page, page.titleText && zoneOn() ? el.getBoundingClientRect().right : null);
}

// The page-level title element, made by the first instance with `zone`.
function ensureTitle(page) {
  if (page.title) return;
  const el = document.createElement("div");
  el.setAttribute("data-ramka-zone-title", "");
  Object.assign(el.style, {
    position: "fixed", top: ZONE_TOP, left: ZONE_LEFT, height: `${ZONE_H}px`, lineHeight: `${ZONE_H}px`, maxWidth: ZONE_HALF,
    zIndex: "7", pointerEvents: "none", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
    fontSize: "18px", color: "var(--secondary-text-color, #9e9e9e)", display: "none",
  });
  document.body.appendChild(el);
  page.title = el;
  window.addEventListener(ZONE_EVENT, () => drawTitle(page));
  if (typeof ResizeObserver === "function") new ResizeObserver(() => measureTitle(page, true)).observe(el);
}

// The view's box on the page (Home Assistant's header and a docked sidebar move it outside kiosk mode):
// measured when the zone turns on, when the view resizes and when the window does; never per hass update.
function placeView(page) {
  const view = page.view;
  if (!view || !zoneOn()) { placeZone(null); return; }
  const r = view.getBoundingClientRect();
  const pageW = document.documentElement.clientWidth || window.innerWidth;
  placeZone({ x: r.left, y: r.top + (window.scrollY || 0), w: r.width, r: pageW - r.right });
}

function watchView(page) {
  if (page.viewWatched === page.view) return;
  page.viewRO?.disconnect();
  page.viewWatched = page.view;
  if (!page.view) return;
  if (typeof ResizeObserver === "function") {
    page.viewRO = new ResizeObserver(() => placeView(page));
    page.viewRO.observe(page.view);
  }
  if (!page.resizeHooked) {
    page.resizeHooked = true;
    window.addEventListener("resize", () => placeView(page));
  }
}

// The play button: a dimmed circle with a triangle, small enough not to spoil a photo.
const PLAY = `<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
  <circle cx="20" cy="20" r="20" fill="rgba(0,0,0,0.45)"/><path d="M16 12v16l13-8z" fill="rgba(255,255,255,0.85)"/></svg>`;

class CornerTapsCard extends HTMLElement {
  setConfig(config) {
    this._config = { size: 72, ...config };
  }

  // Finds the sections view this card lives in and gives it one tight padding everywhere. The
  // view re-renders on navigation, so this runs on every connect and retries until the view
  // exists.
  _tighten() {
    const zone = !!this._config.zone;
    if (this._config.padding == null && !zone) return;
    const px = `${this._config.padding ?? 8}px`;
    let tries = 0;
    const apply = () => {
      const view = findView();
      if (!view || !view.shadowRoot) { if (tries++ < 20) setTimeout(apply, 250); return; }
      // The card on the page now, which may not be the instance that scheduled this retry.
      (cornerTapsPage().card ?? this)._syncZone();
      if (view.shadowRoot.querySelector("#ramka-tight")) return;
      const style = document.createElement("style");
      style.id = "ramka-tight";
      const tight = this._config.padding != null ? `.wrapper { padding: 0 ${px} !important; max-width: none !important; }
        .container { padding: ${zone ? `calc(${px} + var(--ramka-zone-h, 0px)) 0 ${px}` : `${px} 0`} !important; row-gap: ${px} !important; column-gap: ${px} !important; }
        .content { row-gap: ${px} !important; column-gap: ${px} !important; }
        .section.ramka-floating-section { position: absolute; inset: 0 0 auto; height: 0; }` : "";
      // Without `padding`, Home Assistant's own top padding stays in every other mode.
      const zoned = zone ? `${this._config.padding == null ? `:host([data-ramka-zone]) .container { padding-top: calc(${px} + var(--ramka-zone-h, 0px)) !important; }` : ""}
        :host([data-ramka-zone]) .section.ramka-gestures-section { position: absolute; inset: 0 0 auto; height: 0; }` : "";
      style.textContent = [tight, zoned].filter(Boolean).join("\n        ");
      view.shadowRoot.appendChild(style);
    };
    apply();
  }

  // The section this card lives in (outside its shadow boundary), or null.
  _section() {
    let node = this;
    while (node && node.localName !== "hui-section") {
      node = node.parentElement ?? node.getRootNode().host;
    }
    return node?.closest(".section") ?? null;
  }

  _floatSection() {
    this._section()?.classList.add("ramka-floating-section");
  }

  // The ambient top zone (lib/ramka-zone.js): on while `zone` holds on this dashboard. The property and the
  // view's mark change together, in the hass update that switches the screens.
  _syncZone() {
    const zone = this._config.zone;
    const page = cornerTapsPage();
    // A rebuilt card whose config lost `zone` takes the zone away.
    if (!zone) {
      if (page.card === this && setZone(false)) page.view?.removeAttribute("data-ramka-zone");
      return;
    }
    ensureTitle(page);
    const on = !!this._hass && onBoard(page) && this._holds(zone);
    const turned = setZone(on);
    // Found again only when Home Assistant has built a new view (navigation, a dashboard rebuild).
    let rebuilt = false;
    if (!page.view?.isConnected) { page.view = findView(); rebuilt = true; }
    page.view?.toggleAttribute("data-ramka-zone", on);
    watchView(page);
    if (on && (turned || rebuilt)) placeView(page);
    drawTitle(page);
  }

  getCardSize() {
    return 0;
  }

  getGridOptions() {
    return { columns: "full", rows: 1 };
  }

  set hass(hass) {
    this._hass = hass;
    cornerTapsPage().card = this;
    this._install();
    this._syncPause();
    this._maybeLiftShield();
    this._maybeReload();
    this._syncMusic();
    this._syncZone();
  }

  _syncMusic() {
    const page = cornerTapsPage();
    const active = window.location.pathname.split('/').slice(0, 2).join('/') === page.base;
    const config = active ? this._config.hifisync_music : null;
    if (page.music) {
      page.music.sync(config, this._hass);
      return;
    }
    if (!config || page.musicLoading) return;
    page.musicLoading = import('./lib/hifisync-music.js').then(({RamkaHiFiMusic}) => {
      page.music = new RamkaHiFiMusic();
      page.card?._syncMusic();
    }).catch(() => {}).finally(() => { page.musicLoading = null; });
  }

  // Once per page: the tap, swipe and corner handlers, each passing the event to the live
  // instance. The dashboard is the first two path segments ("/dashboard-ramka").
  _install() {
    const page = cornerTapsPage();
    if (page.installed) return;
    page.installed = true;
    page.base = window.location.pathname.split("/").slice(0, 2).join("/");
    const onBoard = () => window.location.pathname.split("/").slice(0, 2).join("/") === page.base;
    const live = (fn) => (ev) => { if (page.card && onBoard()) fn(page.card, ev); };
    const c = this._config;
    if (c.tap) document.addEventListener("click", live((card, ev) => card._onTap(ev)), true);
    if (c.swipe) {
      for (const [type, fn] of [
        ["touchstart", (card, ev) => card._onTouchStart(ev)], ["touchend", (card, ev) => card._onTouchEnd(ev)],
        ["touchcancel", (card) => { card._swipeStart = null; }],
        ["pointerdown", (card, ev) => card._onPointerDown(ev)], ["pointerup", (card, ev) => card._onPointerUp(ev)],
      ]) document.addEventListener(type, live(fn), { capture: true, passive: true });
      document.addEventListener("touchmove", live((card, ev) => card._onTouchMove(ev)), { capture: true, passive: false });
    }
    for (const side of ["left", "right"]) {
      if (!c[side]) continue;
      const el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      Object.assign(el.style, {
        position: "fixed", top: "0", [side]: "0", width: `${c.size}px`, height: `${c.size}px`,
        zIndex: "9999", background: "transparent", touchAction: "manipulation",
      });
      // Not location.assign: the Companion app treats that as an external link and opens the
      // system browser. pushState keeps it inside the WebView; the reload makes it a full load,
      // which kiosk-mode needs to read ?disable_km.
      el.addEventListener("click", () => {
        window.history.pushState(null, "", page.card._config[side]);
        window.location.reload();
      });
      document.body.appendChild(el);
      page.els.push(el);
    }
    if (c.pause) {
      const el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      Object.assign(el.style, {
        position: "fixed", bottom: "0", right: "0", width: `${c.size}px`, height: `${c.size}px`,
        zIndex: "9999", background: "transparent", touchAction: "manipulation", display: "none",
        alignItems: "center", justifyContent: "center",
      });
      el.innerHTML = PLAY;
      el.firstElementChild.style.visibility = "hidden";
      el.addEventListener("click", () => { if (page.card && onBoard()) page.card._onPause(); });
      document.body.appendChild(el);
      page.els.push(el);
      page.pause = el;
    }
    // Off this dashboard (navigation inside the app) the corners must not cover anything.
    const sync = () => {
      for (const el of page.els) el.style.display = onBoard() ? "block" : "none";
      if (page.card) {
        page.card._syncPause();
        page.card._syncMusic();
        page.card._syncZone();
      }
      // Home Assistant's header can appear or go with a navigation (kiosk mode by a URL parameter) and move
      // the view only vertically, which its ResizeObserver does not see; Home Assistant renders the change
      // after this event, so the next frame measures again.
      placeView(page);
      window.requestAnimationFrame(() => placeView(page));
    };
    window.addEventListener("location-changed", sync);
    window.addEventListener("popstate", sync);
  }

  // The reload button's state when this page loaded is the baseline (kept on window, so every
  // instance on the page shares it); a later, different state is a press. unknown and
  // unavailable never count, so a reconnect or a restart of Home Assistant reloads nothing.
  _maybeReload() {
    const id = this._config.reload;
    if (!id) return;
    const s = this._hass.states[id];
    const state = s ? s.state : undefined;
    if (!("__cornerTapsReloadSeen" in window)) {
      window.__cornerTapsReloadSeen = state;
      return;
    }
    if (!state || state === "unknown" || state === "unavailable" || state === window.__cornerTapsReloadSeen) return;
    window.__cornerTapsReloadSeen = state;
    if (this._config.reload_path) window.history.pushState(null, "", this._config.reload_path);
    window.location.reload();
  }

  // All of a rule's conditions hold: {entity, states} pairs, or the rule's own entity/states.
  _holds(rule) {
    if (!rule || !this._hass) return false;
    const conds = rule.conditions || [{ entity: rule.entity, states: rule.states }];
    return conds.every((c) => {
      const state = this._hass.states[c.entity];
      return state && (c.states || []).map(String).includes(state.state);
    });
  }

  // The pause target is there only while its conditions hold (the rotation shows), so it covers
  // nothing on the controls; the play button shows while paused.
  _syncPause() {
    const page = cornerTapsPage();
    const el = page.pause;
    const pause = this._config.pause;
    if (!el || !pause || !this._hass) return;
    const here = window.location.pathname.startsWith(page.base) && this._holds({ conditions: pause.conditions || [] });
    el.style.display = here ? "flex" : "none";
    el.firstElementChild.style.visibility = this._paused() ? "visible" : "hidden";
  }

  _paused() {
    const s = this._hass && this._hass.states[this._config.pause.entity];
    return !!s && s.state === "on";
  }

  _onPause() {
    const pause = this._config.pause;
    if (!pause || !this._hass) return;
    const script = this._paused() ? pause.resume : pause.pause;
    if (!script) return;
    const [domain, name] = script.split(".");
    this._hass.callService(domain, name, {});
  }

  _runWhen(rule, script) {
    if (!script || !this._holds(rule)) return false;
    const [domain, name] = script.split(".");
    this._hass.callService(domain, name, {});
    return true;
  }

  // A swipe: down and up within 1.5 s, 80 px or more apart along one axis and 1.5 times more
  // along it than across; vertical runs up / down, horizontal left / right. Touch events, not pointer events: in the Companion app's WebView a vertical drag
  // becomes a scroll gesture and ends in pointercancel, never pointerup (2026-10-15), while
  // touchend still arrives. Pointer events stay for a mouse; a touch that already counted
  // makes the pointer pair that follows it ignored.
  _swipeBegin(x, y, event) {
    const path = event.composedPath?.() || [];
    const scroller = document.scrollingElement;
    const nestedScroll = event.type === "touchstart" && this._swipeRule()?.prevent_vertical_scroll
      && path.some(node => node !== scroller && node.scrollHeight > node.clientHeight
        && /^(auto|scroll)$/.test(getComputedStyle(node).overflowY));
    this._swipeStart = { x, y, t: Date.now(),
      // Overlays and cards with their own gestures keep the entire interaction.
      overlay: nestedScroll || path.some(node => node.matches?.('ha-dialog, dialog, [role="dialog"], [data-ramka-hifisync], [data-own-swipe]')),
      interactive: path.some(node => node.matches?.('button,input,select,textarea,label,a[href],[role="button"],[data-own-gesture],[data-own-tap]')),
    };
  }

  _swipeRule() {
    const rules = Array.isArray(this._config.swipe) ? this._config.swipe : [this._config.swipe];
    return rules.find((rule) => this._holds(rule));
  }

  _swipeEnd(x, y) {
    const s = this._swipeStart;
    this._swipeStart = null;
    if (!s || s.overlay || Date.now() - s.t > 1500 || Date.now() - (this._swiped || 0) < 1000) return;
    const dx = x - s.x, dy = y - s.y;
    let dir;
    if (Math.abs(dy) >= 80 && Math.abs(dy) >= 1.5 * Math.abs(dx)) dir = dy < 0 ? "up" : "down";
    else if (Math.abs(dx) >= 80 && Math.abs(dx) >= 1.5 * Math.abs(dy)) dir = dx < 0 ? "left" : "right";
    else return;
    if ((dir === 'left' || dir === 'right') && !s.interactive
      && cornerTapsPage().music?.step(dir === 'left' ? 1 : -1)) {
      this._swiped = Date.now();
      return;
    }
    const rule = this._swipeRule();
    if (rule && this._runWhen(rule, rule[dir])) this._swiped = Date.now();
  }

  _onTouchStart(ev) {
    if (ev.touches?.length > 1) {
      this._swipeStart = null;
      return;
    }
    const t = ev.changedTouches && ev.changedTouches[0];
    if (t) this._swipeBegin(t.clientX, t.clientY, ev);
  }

  _onTouchMove(ev) {
    const start = this._swipeStart;
    const touch = ev.changedTouches?.[0];
    if (!ev.cancelable || !start || start.overlay || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dy) < 6 || Math.abs(dy) < 1.5 * Math.abs(dx)) return;
    const rule = this._swipeRule();
    if (!rule?.prevent_vertical_scroll || !rule[dy < 0 ? "up" : "down"]) return;
    if (!start.verticalSwipe) {
      // A brief hold before dragging gives the gesture to the browser on an overflowing page.
      // For a swipe, decide before native panning begins and keep that decision until release.
      const scroller = document.scrollingElement;
      if (Date.now() - start.t >= 300 && scroller?.scrollHeight > scroller?.clientHeight) {
        this._swipeStart = null;
        return;
      }
      start.verticalSwipe = true;
    }
    ev.preventDefault();
  }

  _onTouchEnd(ev) {
    const t = ev.changedTouches && ev.changedTouches[0];
    if (t) this._swipeEnd(t.clientX, t.clientY);
  }

  _onPointerDown(ev) {
    if (ev.pointerType !== "touch") this._swipeBegin(ev.clientX, ev.clientY, ev);
  }

  _onPointerUp(ev) {
    if (ev.pointerType !== "touch") this._swipeEnd(ev.clientX, ev.clientY);
  }

  // A tap (or click) anywhere on the page. Listened to on the document in the capture phase,
  // so taps inside other cards' shadow roots count too; the corner targets (and the play button
  // inside one) are left alone.
  _onTap(ev) {
    const tap = this._config.tap;
    if (!tap || !this._hass || cornerTapsPage().els.some((el) => el.contains(ev.target))) return;
    // An element marked data-own-tap handles its own taps (the floor plan's layer chips): a tap on it
    // is not a tap on the page. composedPath reaches into open shadow roots, where cards draw.
    if ((ev.composedPath?.() || []).some((n) => n.hasAttribute?.("data-own-tap"))) return;
    const now = Date.now();
    if (now - (this._lastTap || 0) < 1000 || now - (this._swiped || 0) < 1000) return;  // once a second; never right after a swipe
    this._lastTap = now;
    const state = this._hass.states[tap.entity];
    if (tap.shows && state && state.state !== tap.shows && this._holds(tap)) this._raiseShield();
    this._runWhen(tap, tap.script);
  }

  // A transparent layer over everything but the corner targets that swallows the rest of the
  // touch that opened the controls: on 2026-10-16 a tap on the ambient page went on to switch
  // whatever tile the controls drew under the finger. Lifted shield_ms after the entity
  // reports the target state, so the page has settled; 3 s at the most if it never does.
  _raiseShield() {
    if (this._shield) return;
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, { position: "fixed", inset: "0", zIndex: "9998", background: "transparent" });
    const swallow = (ev) => { ev.stopPropagation(); if (ev.cancelable) ev.preventDefault(); };
    for (const type of ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup", "click"]) {
      el.addEventListener(type, swallow, { capture: true, passive: false });
    }
    document.body.appendChild(el);
    this._shield = el;
    this._shieldMax = setTimeout(() => this._lowerShield(), 3000);
  }

  _maybeLiftShield() {
    const tap = this._config && this._config.tap;
    if (!this._shield || this._shieldLifting || !tap || !this._hass) return;
    const state = this._hass.states[tap.entity];
    if (!state || state.state !== tap.shows) return;
    this._shieldLifting = setTimeout(() => this._lowerShield(), tap.shield_ms ?? 700);
  }

  _lowerShield() {
    clearTimeout(this._shieldMax);
    clearTimeout(this._shieldLifting);
    this._shieldLifting = null;
    if (this._shield) this._shield.remove();
    this._shield = null;
  }

  connectedCallback() {
    // Hidden like a conditional card whose condition is false: the sections grid then drops
    // the wrapper entirely instead of keeping an empty row for it (and takes this element out
    // of the page; the listeners live in _install, not here).
    // With floating siblings, HA still keeps a grid row for their section.
    if (this._config.floating_section) this._floatSection();
    // In the zone the section floats too (the view's style), off it it keeps its row as before.
    if (this._config.zone) this._section()?.classList.add("ramka-gestures-section");
    this.hidden = true;
    this.dispatchEvent(new Event("card-visibility-changed", { bubbles: true, composed: true }));
    this._tighten();
  }

  disconnectedCallback() {
    this._lowerShield();
  }
}

customElements.define("corner-taps-card", CornerTapsCard);
