// The home's notices on the classic Ramka (SPEC-083): one card draws every place where the hub's
// notices show. Rendered once, in the dashboard's first section; it takes no row (position: fixed).
//
//   - Pill: on the ambient pages (mode `ambient`) while a notice at attention `glance` is active and
//     none at `interrupt`: top right, one notice by its icon and short text, several as "N alerts";
//     outlined in the severity's colour (several: the highest; lib/notices-classic.js severityColour).
//     A tap runs `keep` (the controls come up) and asks for the centre.
//   - Banner: on the ambient pages while a notice at attention `interrupt` is active, instead of the pill:
//     full width at the top (72 px), opaque black, bordered in the notice's severity colour: its icon, title and body,
//     "+N" for the other active notices, Show {page} when this screen has the page, and OK. OK sends
//     `acknowledge` (the hub lowers the notice one level: it becomes the pill) and waits for the hub as a
//     centre line does (card.presses); Show runs `open`; a tap on the text or on "+N" acts as the pill.
//   - Button: on the controls (mode `controls`, not while `hide_when` holds, the plan): top right, 44 px,
//     the bell with the count of active notices as a badge, in the alert colour; grey and without a
//     count when nothing needs attention. Always this compact one, with or without the weather warnings
//     button beside it: a labelled button covered a header tile's text on a real controls view. Its
//     accessible name carries the label and the count. A tap opens the centre.
//   - Centre: while it is open and the mode is `controls`, full screen: the hub's notices in three parts
//     (lib/notices-centre.js). Later (`snooze`), Dismiss (`dismiss`) and Show again (`restore`) go
//     through the hub's script; a pressed line's buttons wait for the hub (card.presses). Show {page}
//     runs `open` and closes; Details sends the window event `domosenso-ramka-sheet`
//     ({sheet: "warnings"}), weather-warnings-card opens its list, and the centre closes. It closes by
//     its Close button and when the mode leaves `controls`; opened from the pill, it waits up to 3 s for
//     the mode to reach `controls`. Every tap in it runs `keep`, at most once a second.
//   - Full screen: in any mode while a notice at attention `alarm` is active, over everything (its own
//     body layer, data-ramka-notices="alarm", z-index LAYERS.noticesAlarm, above the timer and the
//     corners): a red flashing veil, the notice's title, body and start, "+N" for the other alarms,
//     Show {page} and Acknowledge; no Dismiss. Acknowledge sends `acknowledge` through card.presses
//     (the hub lowers it one level: it becomes the banner); Show sends the same, then runs `open`.
//     Sound: card.sound (TimerBrowserSound) plays runs of SOUND_SECONDS while the full screen shows and
//     the page is visible, and stops when it goes, when the page hides and when the card leaves. A
//     browser plays only after a touch: the page's first touch and any touch of the full screen unlock
//     it; until then the full screen says the sound is off.
//
// It draws only in hub mode (SPEC-078: the hub's state, a numeric kinds_index, the strings of the
// card's language loaded); otherwise nothing, and a home without the hub sees the Ramka as before.
// The pill and the banner live in a layer of the page body (data-ramka-notices="top", z-index LAYERS.noticesTop),
// above the music view and the weather banner, under the timer: inside Home Assistant's dashboard no
// z-index beats a body layer. The layer and the button carry data-own-tap and data-own-swipe, so corner-taps-card
// leaves its taps alone. The centre has its own body layer (data-ramka-notices="centre", z-index
// LAYERS.noticesCentre), over the pill and under the timer. Text from Home Assistant is written with
// textContent only.
//
// Home Assistant rebuilds a dashboard by building a new card, and may disconnect the old one before or
// after the new one connects; its card editor connects a preview card and removes it again. Exactly one
// connected card owns the layers: the last one that connected takes them (the one before falls
// silent), and when the owner leaves, the most recently connected card still on the page takes them
// back and redraws. A disconnecting card removes only the layers it still owns, its centre, its
// listeners and its timers. The cards of a page share their presses (one store): an Acknowledge on the
// old card keeps the new card's waiting for the same answer (PRESS_MS at most), so a second tap cannot
// lower an alarm twice. They share one sound too, closed when the last card that uses it leaves; a card
// that connects on a page already touched unlocks it at once (navigator.userActivation).
//
// A hub outage during an alarm: while the hub's entity is unavailable or unknown, an alarm that was on
// the full screen stays, with "data out of date" and its sound; Show is not offered, and Acknowledge
// sends nothing and hides it on this screen until the hub is back, when the hub's list decides again.
//
//   - type: custom:notices-card
//     notices: sensor.domosenso_notices
//     notices_respond: script.domosenso_notice_respond
//     notices_strings: /local/domosenso/notices/<lang>.json
//     surface: ramka                          # the receipt's surface
//     mode: input_select.ramka_mode           # which place shows
//     keep: script.ramka_show_controls        # opens the controls, restarts their hold timer
//     open: script.ramka_notice_open          # shows a notice's page
//     screens: sensor.ramka_screen            # the pages this screen has (attribute screens)
//     sheets: [warnings]                      # the sheets a line may open
//     hide_when:                              # optional: the button hides while all of these hold
//       - {entity: input_boolean.ramka_controls_plan, state: "on"}

import {LAYERS} from './lib/layers.js';
import {classicCtx, syncStrings, severityColour, SEVERITY_COLOURS, pillView, bannerView, alarmView, buttonView, modeOf, pressesOf, pressStore, pageLabel, watched, t, SOUND_SECONDS} from './lib/notices-classic.js';
import {centreParts, hubMode, hubOutage, hubStrings, stringsNow, respond} from './lib/notices.js';
import {centreOf, whenText} from './lib/notices-centre.js';
import {TimerBrowserSound} from './timer-browser-sound.js';
import {publishPill} from './lib/notice-pill.js';
import {ZONE_H, ZONE_TOP, ZONE_RIGHT, ZONE_HALF, coverZone} from './lib/ramka-zone.js';

// The alert colour (the button's, a failure's): critical's, from the one table.
const ALERT = SEVERITY_COLOURS.critical;
// Opened from the pill, the centre waits this long for the mode to reach `controls`.
const WAIT_MS = 3000;
const GREY = 'var(--secondary-text-color,#9e9e9e)';
// The pill's and the banner's text on their opaque black: pinned, whatever Home Assistant's theme.
const WHITE = '#fff', DIM = '#9e9e9e';
// The presses of every notices card on the page: a rebuilt dashboard's new card sees the old one's.
const PRESSES = pressStore();
// The property of a notices layer that names the card which created it.
const OWNER = Symbol('notices-card');
// The connected notices cards of the page, in the order they connected; the one that owns the layers.
const CARDS = [];
let owner = null;
// The page's sound, made when a card first needs it.
let pageSound = null;

// The pill in the right half of the ambient top zone (SPEC-083, 48 px): the zone's quiet title or the
// weather banner is in its left half. It shows on the ambient pages only, the notices button and the
// weather warnings button (also top right) on the controls only, so they never meet. At most half the
// screen wide less 32 px, as the left half's contents: they keep at least 32 px apart. A long text grows
// it leftwards and ends in an ellipsis. The visible pill (.face) is 40 px high, 4 px down; the button
// around it is transparent and the zone's full 48 px high, so the touch target does not shrink. It takes
// the zone's box (lib/ramka-zone.js): outside kiosk mode the view sits below Home Assistant's header and
// beside a docked sidebar; without the zone it falls back to the page's top right corner.
const TOP_STYLE = `<style>
  button{font:inherit;cursor:pointer}
  .pill{pointer-events:auto;position:fixed;top:${ZONE_TOP};right:${ZONE_RIGHT};height:${ZONE_H}px;max-width:${ZONE_HALF};box-sizing:border-box;display:flex;align-items:center;padding:4px 0;margin:0;border:0;background:transparent;color:${ALERT}}
  .pill .face{display:flex;align-items:center;gap:10px;height:40px;box-sizing:border-box;min-width:0;max-width:100%;padding:0 16px;border-radius:999px;background:#000;border:2px solid currentColor;font-size:20px;line-height:1.2;white-space:nowrap;overflow:hidden}
  .pill .face ha-icon{--mdc-icon-size:24px}
  .pill[hidden],.count[hidden]{display:none}
  .pill .text{overflow:hidden;text-overflow:ellipsis;color:${WHITE}}
  .banner{pointer-events:auto;position:fixed;top:0;left:0;right:0;min-height:72px;box-sizing:border-box;
    display:flex;align-items:center;gap:16px;padding:10px 20px;background:#000;
    border-bottom:3px solid currentColor;color:${ALERT}}
  .banner[hidden],.banner .said[hidden],.banner .body[hidden],.banner button[hidden]{display:none}
  .banner ha-icon{--mdc-icon-size:32px}
  .banner .text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;cursor:pointer;
    color:${WHITE}}
  .banner .title,.banner .body,.banner .said{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .banner .title{font-size:22px;font-weight:600}
  .banner .body{font-size:17px;color:${DIM}}
  .banner .said{font-size:17px;color:${ALERT}}
  .banner button{flex:none;min-height:44px;padding:0 18px;border-radius:999px;border:0;
    background:rgba(255,255,255,.14);color:${WHITE};font-size:18px;white-space:nowrap}
  .banner .more{padding:0 14px;background:transparent;border:2px solid currentColor;color:inherit;font-weight:600}
  .banner [data-respond]{min-width:88px;background:${WHITE};color:#000;font-weight:600}
  .banner button:disabled{opacity:.5;cursor:default}
  .count{min-width:26px;padding:0 6px;border-radius:13px;background:${ALERT};box-sizing:border-box;
    text-align:center;color:#000;font-weight:600}
  ha-icon{--mdc-icon-size:26px;flex:none}
</style><button type="button" class="pill" hidden><span class="face"><ha-icon></ha-icon><span class="text"></span><span class="count" hidden></span></span></button>
<div class="banner" role="alert" hidden><ha-icon></ha-icon>
  <div class="text"><div class="title"></div><div class="body"></div><div class="said" role="status" hidden></div></div>
  <button type="button" class="more" hidden></button><button type="button" data-open hidden></button>
  <button type="button" data-respond="acknowledge"></button>
</div>`;

// The timer alarm's veil (timer-status-card.js) in red, with its 500 ms dim flash.
const ALARM_STYLE = `<style>
  button{font:inherit;cursor:pointer;touch-action:manipulation}
  [hidden]{display:none!important}
  .stale{font-size:19px;font-weight:600;color:#fff}
  .veil{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;
    background:rgba(150,0,0,.78);animation:veil 1s steps(1,end) infinite}
  .alarm{box-sizing:border-box;width:min(640px,92vw);max-height:92vh;overflow-y:auto;padding:32px 36px;
    border-radius:24px;border:3px solid ${ALERT};background:#b00020;color:#fff;display:flex;flex-direction:column;
    align-items:center;gap:12px;text-align:center;animation:alarm 1s steps(1,end) infinite}
  @keyframes veil{50%{background:rgba(0,0,0,.78)}}
  @keyframes alarm{50%{background:#5c0010}}
  @media (prefers-reduced-motion:reduce){.veil,.alarm{animation:none}}
  .alarm ha-icon{--mdc-icon-size:60px}
  .title{font-size:44px;line-height:1.1;font-weight:700;overflow-wrap:anywhere}
  .body{font-size:22px;overflow-wrap:anywhere}
  .since,.more{font-size:19px;color:#ffd6d6}
  .sound-off,.said{font-size:19px;font-weight:600;color:#fff;background:rgba(0,0,0,.35);border-radius:12px;padding:8px 14px}
  .actions{display:flex;gap:14px;width:100%;margin-top:8px}
  .actions button{flex:1 1 0;min-height:72px;border-radius:14px;font-size:24px;padding:0 16px}
  [data-open]{border:2px solid #ffd6d6;background:transparent;color:#fff;font-weight:500}
  [data-respond]{flex:2 1 0;border:0;background:#fff;color:#8a0016;font-weight:700}
  button:disabled{opacity:.5;cursor:default}
</style><div class="veil" hidden><div class="alarm" role="alertdialog" aria-modal="true"><ha-icon icon="mdi:bell-ring"></ha-icon>
  <div class="title"></div><div class="body"></div><div class="since"></div><div class="stale" hidden></div><div class="more"></div>
  <div class="sound-off" role="status" hidden></div><div class="said" role="status" hidden></div>
  <div class="actions"><button type="button" data-open hidden></button><button type="button" data-respond="acknowledge"></button></div>
</div></div>`;

const OWN_STYLE = `<style>
  :host{position:fixed;top:14px;right:16px;z-index:6}
  button{font:inherit;cursor:pointer}
  .button{position:relative;display:flex;align-items:center;justify-content:center;box-sizing:border-box;
    width:44px;height:44px;min-height:44px;padding:0;border-radius:999px;
    background:rgba(0,0,0,.72);border:2px solid currentColor;color:${GREY}}
  .button:not(.alert) .count{color:inherit;background:#141414;border:1px solid currentColor}
  .button.alert{color:${ALERT}}
  .button[hidden],.count[hidden]{display:none}
  .count{position:absolute;top:-8px;right:-10px;min-width:26px;padding:0 6px;border-radius:13px;background:${ALERT};
    box-sizing:border-box;text-align:center;color:#000;font-size:15px;line-height:22px;font-weight:600}
  ha-icon{--mdc-icon-size:26px;flex:none}
</style><button type="button" class="button" hidden><ha-icon icon="mdi:bell"></ha-icon><span class="count" hidden></span></button>`;

class NoticesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this._layer = null;
    this._centreLayer = null;
    this._alarmLayer = null;
    this._centre = null;
    this._kept = -Infinity;
    // One stable callback: asked on every hass update while the strings load, it runs once. A card no
    // longer on the page does not draw (it draws when it connects again).
    this._onStrings = () => { if (this.isConnected) this._render(); };
    this._sound = null;
    // What the published pill box was measured for (icon and text); null: none published.
    this._pillKey = null;
    this._ringing = false;
    // The last alarm the full screen showed from the hub, kept through a hub outage; heldOff: its
    // Acknowledge was tapped during the outage.
    this._held = null;
    this._heldOff = false;
    this._alarmShown = null;
    this._soundOff = false;
    this._soundTimer = null;
    this._onUnlock = () => this._unlock();
    this._onVisibility = () => this._render();
    this.centreOpen = false;
    this._openedAt = 0;
    this._sawControls = false;
    this._seen = null;
    this.presses = pressesOf({
      send: (item, response) => {
        // Without the hub's script nothing can answer: said at once, not as a timeout.
        const script = this._config?.notices_respond;
        if (typeof script !== 'string' || !script.startsWith('script.')) return Promise.reject(new Error('no notices_respond'));
        return respond(classicCtx(this._hass, this._config ?? {}), item, response);
      },
      redraw: () => this._render(),
      store: PRESSES,
    });
  }
  // The shadow root of the top body layer (the pill); null before the card is on the page.
  get top() { return this._layer?.shadowRoot ?? null; }
  // The shadow root of the centre's body layer; null before the card is on the page.
  get centre() { return this._centreLayer?.shadowRoot ?? null; }
  // The shadow root of the full screen's body layer; null before the card is on the page.
  get alarm() { return this._alarmLayer?.shadowRoot ?? null; }
  // The full screen's sound: the page's TimerBrowserSound, unless a test or a host set its own before
  // the card connects.
  get sound() { return this._sound ?? (pageSound ??= new TimerBrowserSound()); }
  set sound(sound) { this._sound = sound; }
  setConfig(config) {
    this._config = {...config};
    this._seen = null;
    this._render();
  }
  // Home Assistant sets hass on any entity change, often several times a second. The card redraws only
  // when something it shows changed (watched(), the strings, compared by identity), so a pressed
  // button is not replaced under the finger; its own changes (presses, open, close) redraw themselves.
  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const ctx = classicCtx(hass, this._config);
    syncStrings(ctx, this._onStrings);
    const hub = hubMode(ctx);
    let closed = false;
    if (this.centreOpen) {
      // The hub is gone, the mode left the controls (their idle timeout, a swipe), or never came within WAIT_MS.
      if (!hub) closed = true;
      else if (modeOf(hass, this._config) === 'controls') this._sawControls = true;
      else if (this._sawControls || Date.now() - this._openedAt >= WAIT_MS) closed = true;
      if (closed) this.centreOpen = false;
    }
    const {url, version} = hubStrings(ctx);
    const seen = [...watched(hass, this._config), stringsNow(url, version)];
    const same = this._seen && this._seen.length === seen.length && seen.every((v, n) => v === this._seen[n]);
    if (same && !closed) return;
    this._seen = seen;
    // Outside hub mode the hub's answer cannot be seen: a pressed place keeps waiting.
    if (hub) {
      const {active, quiet, hidden} = centreParts(ctx);
      this.presses.sync([...active, ...quiet, ...hidden]);
    }
    this._render();
  }
  getCardSize() { return 0; }
  getGridOptions() { return {columns: 'full', rows: 0}; }
  connectedCallback() {
    this.setAttribute('data-own-tap', '');
    this.setAttribute('data-own-swipe', '');
    this.presses.attach();
    const at = CARDS.indexOf(this);
    if (at >= 0) CARDS.splice(at, 1);
    CARDS.push(this);
    // The page's first touch unlocks the sound; the listener goes after its first run.
    document.addEventListener('pointerdown', this._onUnlock, {capture: true, once: true});
    document.addEventListener('visibilitychange', this._onVisibility);
    this._take();
    // The page was touched already (a rebuilt dashboard, a moved card): the browser lets it play now.
    if (globalThis.navigator?.userActivation?.hasBeenActive) this._unlock();
  }
  disconnectedCallback() {
    document.removeEventListener('pointerdown', this._onUnlock, {capture: true});
    document.removeEventListener('visibilitychange', this._onVisibility);
    const at = CARDS.indexOf(this);
    if (at >= 0) CARDS.splice(at, 1);
    const owned = owner === this;
    this._yield();
    // The owner left: the most recently connected card still on the page takes the layers back.
    if (owned) [...CARDS].reverse().find((card) => card.isConnected)?._take();
    // Closed once no connected card uses it; a card moved in the page connects again before this runs.
    const sound = this.sound;
    queueMicrotask(() => {
      if (CARDS.some((card) => card.sound === sound)) return;
      try { sound?.close?.(); } catch (err) { console.error('notices: the sound did not close', err); }
    });
    this.presses.detach();
  }

  // This card takes the layers: the owner before it falls silent, layers left in the body by any other
  // card go, and its own are made (again) and drawn.
  _take() {
    if (owner && owner !== this) owner._yield();
    owner = this;
    for (const el of [...document.body.children]) {
      if (!el.hasAttribute('data-ramka-notices') || el[OWNER] === this) continue;
      el[OWNER]?._yield?.();
      el.remove();
    }
    if (!this._layer) {
      const layer = this._newLayer('top', LAYERS.noticesTop);
      layer.shadowRoot.innerHTML = TOP_STYLE;
      layer.shadowRoot.querySelector('.pill').addEventListener('click', () => { this._keep(); this.openCentre(); });
      layer.shadowRoot.querySelector('.banner').addEventListener('click', (e) => this._onBanner(e));
      this._layer = layer;
    }
    if (!this._centreLayer) {
      const layer = this._newLayer('centre', LAYERS.noticesCentre);
      this._centreLayer = layer;
      this._centre = centreOf(layer.shadowRoot, {
        ctx: () => (this._hass && this._config ? classicCtx(this._hass, this._config) : null),
        hass: () => this._hass,
        config: () => this._config ?? {},
        presses: this.presses,
        close: () => this.closeCentre(),
        keep: () => this._keep(),
        open: (page) => this._open(page),
        sheet: (name) => this._sheet(name),
      });
    }
    if (!this._alarmLayer) {
      const layer = this._newLayer('alarm', LAYERS.noticesAlarm);
      layer.shadowRoot.innerHTML = ALARM_STYLE;
      layer.shadowRoot.addEventListener('click', (e) => this._onAlarm(e));
      // Any touch of the full screen unlocks the sound.
      layer.shadowRoot.querySelector('.veil').addEventListener('pointerdown', this._onUnlock);
      this._alarmLayer = layer;
    }
    document.body.append(this._layer, this._centreLayer, this._alarmLayer);
    this._render();
  }

  // A notices layer of this card, in the page body, empty and letting taps through.
  _newLayer(name, z) {
    const layer = document.createElement('div');
    layer.setAttribute('data-ramka-notices', name);
    layer.setAttribute('data-own-tap', '');
    layer.setAttribute('data-own-swipe', '');
    Object.assign(layer.style, {position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: String(z)});
    layer.attachShadow({mode: 'open'});
    layer[OWNER] = this;
    return layer;
  }

  // The card gives up its layers (it left the page, or another card took them): the sound stops, its
  // timer goes, the centre stops listening, and the layers it still owns leave the body.
  _yield() {
    this._unobservePill();
    if (this._pillKey != null) { this._pillKey = null; publishPill(null); }
    coverZone(this, false);
    this._silence();
    this._soundOff = false;
    this._centre?.destroy();
    this._centre = null;
    for (const layer of [this._layer, this._centreLayer, this._alarmLayer]) if (layer?.[OWNER] === this) layer.remove();
    this._layer = this._centreLayer = this._alarmLayer = null;
    this._alarmShown = null;
    if (owner === this) owner = null;
  }

  openCentre() {
    this.centreOpen = true;
    this._openedAt = Date.now();
    this._sawControls = false;
    this._render();
  }

  closeCentre() {
    this.centreOpen = false;
    this._render();
  }

  // Show {page}: the package's script leaves the controls and shows the page.
  _open(page) {
    const script = this._config?.open;
    if (script && page && this._hass?.callService) {
      const [domain, name] = script.split('.');
      this._call(domain, name, {page});
    }
    this.closeCentre();
  }

  // A service call whose failure is logged, never left as an unhandled rejection.
  _call(domain, name, data) {
    try {
      Promise.resolve(this._hass.callService(domain, name, data)).catch((err) => console.warn(`notices: ${domain}.${name} failed`, err));
    } catch (err) { console.warn(`notices: ${domain}.${name} failed`, err); }
  }

  // Acknowledge sends `acknowledge` through card.presses; Show sends it too, then runs `open`; both
  // wait while that press does. During a hub outage Acknowledge only hides the full screen here.
  _onAlarm(e) {
    const target = e.target;
    const ack = target?.closest?.('[data-respond="acknowledge"]');
    const show = target?.closest?.('[data-open]');
    const v = this._alarmShown;
    if ((!ack && !show) || !v) return;
    if (v.outage) {
      if (ack) { this._heldOff = true; this._render(); }
      return;
    }
    if ((ack ?? show).disabled) return;
    this.presses.press(v.item, 'acknowledge');
    if (show) this._open(show.dataset.open);
  }

  // A touch, or a page touched before: the browser lets the audio context run; the full screen then
  // plays if it shows.
  async _unlock() {
    const sound = this.sound;
    try { await sound?.unlockAudioContext?.(); } catch (err) { console.warn('notices: the sound stays locked', err); }
    // The card that owns the full screen plays, if it shows (with the page's sound, that may be another card).
    const card = owner;
    if (card?.isConnected && card.sound === sound && !card._ringing) card._render();
  }

  // While the full screen shows on a visible page: one run of SOUND_SECONDS, again when it ends.
  _syncSound(shown) {
    if (!shown || !this._alarmLayer?.isConnected || document.visibilityState !== 'visible') { this._silence(); return; }
    if (this._ringing) return;
    let ok = false;
    try { ok = this.sound?.play(SOUND_SECONDS) === true; } catch (err) { console.warn('notices: the sound did not play', err); }
    this._ringing = ok;
    this._soundOff = !ok;
    clearTimeout(this._soundTimer);
    this._soundTimer = ok ? setTimeout(() => { this._soundTimer = null; this._ringing = false; this._render(); }, SOUND_SECONDS * 1000) : null;
  }

  _silence() {
    clearTimeout(this._soundTimer);
    this._soundTimer = null;
    if (this._ringing) {
      this._ringing = false;
      try { this.sound?.stop(); } catch (err) { console.warn('notices: the sound did not stop', err); }
    }
  }

  // OK sends `acknowledge` through card.presses; Show runs `open`; the text and "+N" act as the pill.
  _onBanner(e) {
    const target = e.target;
    const ok = target?.closest?.('[data-respond="acknowledge"]');
    const show = target?.closest?.('[data-open]');
    if (ok) {
      const v = this._hass && this._config ? bannerView(classicCtx(this._hass, this._config), this._hass, this._config) : null;
      if (!ok.disabled && v) this.presses.press(v.item, 'acknowledge');
    } else if (show) {
      this._open(show.dataset.open);
    } else if (target?.closest?.('.text, .more')) {
      this._keep();
      this.openCentre();
    }
  }

  // Details: the sheet's own card (weather-warnings-card for `warnings`) opens its list.
  _sheet(name) {
    window.dispatchEvent(new window.CustomEvent('domosenso-ramka-sheet', {detail: {sheet: name}}));
    this.closeCentre();
  }

  // Any tap counts as a touch of the controls: their hold timer restarts. At most once a second.
  _keep() {
    const script = this._config?.keep;
    if (!script || !this._hass?.callService) return;
    const now = Date.now();
    if (now - this._kept < 1000) return;
    this._kept = now;
    const [domain, name] = script.split('.');
    this._call(domain, name, {});
  }

  _build() {
    this.shadowRoot.innerHTML = OWN_STYLE;
    this.shadowRoot.querySelector('.button').addEventListener('click', () => { this._keep(); this.openCentre(); });
  }

  _render() {
    if (!this._config) return;
    if (!this.shadowRoot.querySelector('.button')) this._build();
    const hass = this._hass;
    const ctx = classicCtx(hass, this._config);

    const button = this.shadowRoot.querySelector('.button');
    const b = hass ? buttonView(ctx, hass, this._config) : null;
    button.hidden = !b;
    if (b) {
      button.classList.toggle('alert', b.alert);
      const label = t(hass, 'card.notices.centre');
      button.setAttribute('aria-label', b.count ? `${label} (${b.count})` : label);
      const count = button.querySelector('.count');
      count.hidden = !b.count;
      count.textContent = b.count ? String(b.count) : '';
    }

    const centre = this.centre;
    if (centre) {
      const shown = !!hass && this.centreOpen && modeOf(hass, this._config) === 'controls' && hubMode(ctx);
      centre.querySelector('.backdrop').hidden = !shown;
      if (shown) this._centre.update();
    }

    this._renderAlarm(ctx);

    const top = this.top;
    if (!top) return;
    this._renderBanner(top, ctx);
    const pill = top.querySelector('.pill');
    const p = hass ? pillView(ctx, hass, this._config) : null;
    pill.hidden = !p;
    if (!p) { this._publish(null); return; }
    // The outline and the icon in the severity's colour (several: the highest); the text stays white.
    pill.style.color = severityColour(p.severity);
    pill.querySelector('ha-icon').setAttribute('icon', p.icon);
    pill.querySelector('.text').textContent = p.text;
    const count = pill.querySelector('.count');
    // One notice says its own text; several say their count in the text already.
    count.hidden = true;
    count.textContent = '';
    this._publish(pill, `${p.icon}\n${p.text}`);
  }

  // The pill's box on the page (lib/notice-pill.js), for the HiFiSync view's header to keep its right label
  // clear of it: measured when the pill's text or visibility changes, not on every hass update, and again
  // when its box changes (the viewport turns or resizes: max-width is half of it; the web font arrives),
  // through a ResizeObserver that exists only while the pill shows.
  _publish(pill, key = null) {
    if (key === this._pillKey) return;
    this._pillKey = key;
    if (!pill) { this._unobservePill(); publishPill(null); return; }
    this._measurePill(pill);
    const RO = globalThis.ResizeObserver;
    if (!this._pillRO && typeof RO === 'function') {
      this._pillRO = new RO(() => { if (this._pillKey != null && pill.isConnected) this._measurePill(pill); });
      this._pillRO.observe(pill);
    }
  }

  _measurePill(pill) {
    const r = pill.getBoundingClientRect();
    publishPill({width: r.width, bottom: r.bottom});
  }

  _unobservePill() {
    this._pillRO?.disconnect();
    this._pillRO = null;
  }

  _renderBanner(top, ctx) {
    const hass = this._hass;
    const banner = top.querySelector('.banner');
    const v = hass ? bannerView(ctx, hass, this._config) : null;
    banner.hidden = !v;
    // The zone's title and the weather banner hide under it (lib/ramka-zone.js).
    coverZone(this, !!v);
    if (!v) return;
    const {item, more, page} = v;
    banner.style.color = severityColour(item.notice?.severity);
    const icon = banner.querySelector('ha-icon');
    if (item.icon) icon.setAttribute('icon', item.icon); else icon.removeAttribute('icon');
    banner.querySelector('.title').textContent = item.title || item.label || '';
    const body = banner.querySelector('.body');
    body.textContent = item.body || '';
    body.hidden = !item.body;
    const saidKey = this.presses.said(item.key);
    const said = banner.querySelector('.said');
    said.textContent = saidKey ? ctx.t(`card.notices.${saidKey}`) : '';
    said.hidden = !saidKey;
    const plus = banner.querySelector('.more');
    plus.hidden = !more;
    plus.textContent = more ? `+${more}` : '';
    const show = banner.querySelector('[data-open]');
    show.hidden = !page;
    show.dataset.open = page ?? '';
    show.textContent = page ? ctx.t('card.notices.open', {page: pageLabel(page, hass, this._config)}) : '';
    const ok = banner.querySelector('[data-respond="acknowledge"]');
    ok.textContent = ctx.t('card.notices.ok');
    ok.disabled = this.presses.busy(item.key);
  }

  _renderAlarm(ctx) {
    const hass = this._hass;
    const root = this.alarm;
    let v = hass ? alarmView(ctx, hass, this._config) : null;
    let outage = false;
    if (v) {
      this._held = v;
      this._heldOff = false;
    } else if (hass && hubOutage(ctx)) {
      // The hub is out: the alarm it last showed stays, unless Acknowledge hid it here.
      if (this._held && !this._heldOff) { v = this._held; outage = true; }
    } else {
      this._held = null;
      this._heldOff = false;
    }
    if (!root) v = null;
    this._alarmShown = v ? {item: v.item, outage} : null;
    if (root) {
      this._alarmLayer.style.pointerEvents = v ? 'auto' : 'none';
      root.querySelector('.veil').hidden = !v;
    }
    this._syncSound(!!v);
    if (!v) return;
    const {item, more} = v;
    const page = outage ? null : v.page;
    const $ = (sel) => root.querySelector(sel);
    const title = item.title || item.label || '';
    $('.title').textContent = title;
    $('.alarm').setAttribute('aria-label', title);
    $('.body').textContent = item.body || '';
    $('.body').hidden = !item.body;
    const since = whenText(hass, item.since);
    $('.since').textContent = since ? ctx.t('card.notices.since', {time: since}) : '';
    $('.since').hidden = !since;
    $('.stale').textContent = outage ? ctx.t('card.notices.stale') : '';
    $('.stale').hidden = !outage;
    $('.more').textContent = more ? `+${more}` : '';
    $('.more').hidden = !more;
    $('.sound-off').textContent = ctx.t('card.notices.sound_off');
    $('.sound-off').hidden = !this._soundOff;
    const saidKey = this.presses.said(item.key);
    $('.said').textContent = saidKey ? ctx.t(`card.notices.${saidKey}`) : '';
    $('.said').hidden = !saidKey;
    const show = $('[data-open]');
    show.hidden = !page;
    show.dataset.open = page ?? '';
    show.textContent = page ? ctx.t('card.notices.open', {page: pageLabel(page, hass, this._config)}) : '';
    const waits = !outage && this.presses.busy(item.key);
    show.disabled = waits;
    const ack = $('[data-respond="acknowledge"]');
    ack.textContent = ctx.t('card.notices.acknowledge');
    ack.disabled = waits;
  }
}

if (!customElements.get('notices-card')) customElements.define('notices-card', NoticesCard);
