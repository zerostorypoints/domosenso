// The weather indicator (SPEC-056 amendment 1): dangerous weather, said from across the room. While
// the weather component's binary_sensor.weather_warning is on: the most severe official warning
// ("Orange warning: Thunderstorm · until 22:00 · +1", its type's icon, its level's colour), or
// without one the wind level ("Strong wind · 45 km/h SW"). The texts: lib/weather-warnings.js.
//
// It floats over the page (position: fixed, as timer-status-card) instead of taking a row: every
// Ramka screen's height is calc(100dvh - fixed px), so a row above them pushes the bottom of the
// screen (the clock's date and weather line) off the panel. On the page it draws in a layer of the
// page body, above the HiFiSync music view (z-index 9800 and 9801) and under the timer's layer
// (9900, whose alarm covers it): inside Home Assistant's dashboard no z-index beats a body layer,
// and the banner was hidden whenever HiFiSync showed its System or Room page (0.39.2). In a
// preview frame (screen-frame-card) it stays in the frame, whose transform holds its position. Top left: on the now-playing screen
// that is the artwork, never the title on the right. Over the ambient screens only: the controls
// have their warnings list (weather-warnings-card), and the Climate page says it in its weather
// widget (clock-weather-card's `warnings`), so the dashboard hides it there (`hide_when`).
//
// Off by default: a home sees nothing new until it chooses how (input_select
// <prefix>_weather_banner: off, icon, hide, always). On, it says its full text for a while
// (input_number <prefix>_weather_banner_s), then keeps only its icon (or goes, or stays) until what
// it is about changes: another warning type or level, another wind level.
//
//   - type: custom:weather-banner-card
//     mode: input_select.ramka_mode               # shown in these modes only
//     modes: [ambient]
//     hide_when:                                  # optional: hidden while all of these hold
//       - {entity: input_select.ramka_ambient, state: climate}
//       - {entity: binary_sensor.ramka_music_view, state: "off"}
//     awnings: binary_sensor.awnings_wind         # optional: while it is on, the awnings' own banner
//                                                 # shows instead ("Wind: awnings rolled in")
//     style: input_select.ramka_weather_banner    # optional; without it, or unknown: off
//     seconds: input_number.ramka_weather_banner_s  # optional; without it: 30
//     notices: sensor.domosenso_notices           # optional (SPEC-083): the notices hub; with it and the
//     notices_strings: /local/domosenso/notices/<lang>.json   # strings, the banner steps aside for the
//                                                 # notices card per family: hidden when the hub's strings
//                                                 # cover weather (replaced), else it stays (beside);
//                                                 # without the key: as always
//
// In the classic Ramka's ambient top zone (SPEC-083, lib/ramka-zone.js) the banner sits in the zone's left
// half, 4 px below its top and 40 px high, after the zone's quiet title (which keeps its least width free
// while the banner holds the half): the banner shows at least its icon, its text ending in an ellipsis; the
// notice banner (full width at the top) covers it. Without the zone it stays at
// 16 px, as before.
//
// Nothing is drawn while the warning is off, the mode is another one, or the entities do not exist
// (a home without the weather component).

import {weatherStatus, allHold, inModes, WARNING} from './lib/weather-warnings.js';
import {weatherPlace} from './lib/notices.js';
import {classicCtx, syncStrings} from './lib/notices-classic.js';
import {ZONE_EVENT, ZONE_TOP, ZONE_GAP, BANNER_MIN, TITLE_END, zoneOn, zoneCovered, holdZoneLeft} from './lib/ramka-zone.js';

// "legacy" without the hub key or outside hub mode; else the notices' place for the weather: "beside" or "replaced".
function placeOf(hass, config) {
  return config?.notices && hass ? weatherPlace(classicCtx(hass, config)) : 'legacy';
}

// The banner's top: 4 px in the ambient top zone (its left half), else 16 px, as before the zone.
export function bannerTop(hass, config = {}) {
  return zoneOn() ? 4 : 16;
}

export const STYLES = ['off', 'icon', 'hide', 'always'];
export const DEFAULT_SECONDS = 30;

// {text, icon, colour, key} or null: what the indicator says now, whatever its style.
export function weatherBanner(hass, config = {}, now = new Date()) {
  if (placeOf(hass, config) === 'replaced') return null;
  if (!inModes(hass, config, ['ambient'])) return null;
  if (config.hide_when && allHold(hass, config.hide_when)) return null;
  if (config.awnings && hass?.states?.[config.awnings]?.state === 'on') return null;
  return weatherStatus(hass, now);
}

// What the card does: the setting, or off while it is missing or unknown.
export function styleOf(hass, config = {}) {
  const value = config.style ? hass?.states?.[config.style]?.state : undefined;
  return STYLES.includes(value) ? value : 'off';
}

// When the indicator first said what it says now: one clock for every copy of the card (the preview's
// frames) and across reloads (the tablet's page reload after a deploy), kept per message key. The
// clock starts when the message appears and is forgotten only when the warning itself ends, not
// while the indicator is merely hidden (the Climate page, the controls, the awnings' banner).
const STORE = 'domosenso-weather-banner';
const memory = {key: null, since: 0};

function load() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORE) || 'null');
    if (saved && typeof saved.key === 'string' && Number.isFinite(saved.since)) Object.assign(memory, saved);
  } catch { /* no storage: the module's memory alone */ }
}

function save() {
  try { window.localStorage.setItem(STORE, JSON.stringify(memory)); } catch { /* as above */ }
}

// The start of the message `key` (null: the warning has ended; forget it).
export function sinceOf(key, now = Date.now()) {
  if (memory.key === null) load();
  if (key === null) {
    if (memory.key !== null) { memory.key = null; memory.since = 0; save(); }
    return null;
  }
  if (memory.key !== key) { memory.key = key; memory.since = now; save(); }
  return memory.since;
}

// For tests: start with nothing remembered.
export function forgetBanner() {
  memory.key = null;
  memory.since = 0;
  try { window.localStorage.removeItem(STORE); } catch { /* as above */ }
}

const LAYER_Z = '9850';

// Inside a screen-frame-card, through shadow roots: the preview's frames.
function inFrame(node) {
  for (let n = node.parentNode || node.host; n; n = n.parentNode || n.host) {
    if (n.localName === 'screen-frame-card') return true;
  }
  return false;
}

export function secondsOf(hass, config = {}) {
  const value = Number(config.seconds ? hass?.states?.[config.seconds]?.state : NaN);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_SECONDS;
}

class WeatherBannerCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this._root = this.shadowRoot;
    this._layer = null;
    this._timer = null;
    this._onStrings = () => { if (this.isConnected) this._render(); };
    this._onZone = () => { if (this.isConnected) this._render(); };
  }
  // Where the banner is drawn: the card's own shadow root in a preview frame, else its body layer's.
  get layer() { return this._root; }
  setConfig(config) {
    this._config = {...config};
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    if (this._config?.notices && hass) syncStrings(classicCtx(hass, this._config), this._onStrings);
    this._render();
  }
  getCardSize() { return 0; }
  getGridOptions() { return {columns: 'full', rows: 0}; }
  disconnectedCallback() {
    clearTimeout(this._timer);
    this._timer = null;
    this._layer?.remove();
    window.removeEventListener(ZONE_EVENT, this._onZone);
    holdZoneLeft(this, false);
  }
  connectedCallback() {
    const page = !inFrame(this);
    window.addEventListener(ZONE_EVENT, this._onZone);
    if (page && !this._layer) {
      this._layer = document.createElement('div');
      this._layer.setAttribute('data-ramka-weather', '');
      this._layer.style.zIndex = LAYER_Z;
      this._layer.attachShadow({mode: 'open'});
    }
    const root = page ? this._layer.shadowRoot : this.shadowRoot;
    if (page) document.body.append(this._layer);
    if (root !== this._root) {
      this._root.innerHTML = '';
      this._root = root;
    }
    this._render();
  }
  _render() {
    if (!this._root.querySelector('.banner')) {
      this._root.innerHTML = `<style>
        :host{position:fixed;top:16px;left:16px;z-index:5;pointer-events:none;max-width:calc(50vw - 32px)}
        .banner{display:flex;align-items:center;gap:10px;padding:8px 18px;border-radius:999px;
          background:rgba(0,0,0,.72);border:2px solid currentColor;color:var(--primary-text-color,#fff);
          font-size:22px;line-height:1.2;white-space:nowrap;overflow:hidden;
          transition:padding .4s ease}
        .banner[hidden]{display:none}
        .banner.compact{padding:8px}
        .banner.compact span{display:none}
        ha-icon{--mdc-icon-size:26px;flex:none}
        span{overflow:hidden;text-overflow:ellipsis}
        :host([data-zone]) .banner{height:40px;box-sizing:border-box;padding:0 16px;font-size:20px}
        :host([data-zone]) .banner.compact{padding:0 8px}
        :host([data-zone]){left:calc(var(${TITLE_END},var(--ramka-zone-x,0px)) + ${ZONE_GAP}px);min-width:${BANNER_MIN}px;box-sizing:border-box;
          max-width:calc(var(--ramka-zone-x,0px) + var(--ramka-zone-w,100vw) / 2 - var(${TITLE_END},var(--ramka-zone-x,0px)) - ${2 * ZONE_GAP}px)}
        :host([data-zone]) .banner{min-width:0}
      </style><div class="banner" hidden><ha-icon></ha-icon><span></span></div>`;
    }
    const banner = this._root.querySelector('.banner');
    // The layer's host in the page, the card's own in a preview frame.
    const host = this._root.host;
    const zone = host !== this && zoneOn();
    host.toggleAttribute('data-zone', zone);
    // Hidden while the notice banner covers the zone; it keeps its place in the left half meanwhile.
    host.style.visibility = zone && zoneCovered() ? 'hidden' : '';
    // In the zone: 4 px below the zone's top edge, after the zone's title (lib/ramka-zone.js).
    host.style.top = zone ? `calc(${ZONE_TOP} + ${bannerTop(this._hass, this._config)}px)` : `${bannerTop(this._hass, this._config)}px`;
    const style = styleOf(this._hass, this._config);
    const now = Date.now();
    // The message's clock follows the warning, whether or not this copy shows it now. Forgotten
    // only when the warning is off: not before this copy has its hass, nor while the sensor is
    // unavailable (a restart), or the next screen would say the full text again.
    const status = weatherStatus(this._hass);
    const ended = this._hass?.states?.[WARNING]?.state === 'off';
    const since = status ? sinceOf(status.key, now) : (ended ? sinceOf(null, now) : null);
    const shown = style === 'off' || !status ? null : weatherBanner(this._hass, this._config);
    if (!shown) {
      holdZoneLeft(this, false);
      banner.hidden = true;
      clearTimeout(this._timer);
      this._timer = null;
      return;
    }
    const left = since + secondsOf(this._hass, this._config) * 1000 - now;
    const full = style === 'always' || left > 0;
    banner.hidden = !full && style === 'hide';
    holdZoneLeft(this, zone && !banner.hidden);
    banner.classList.toggle('compact', !full);
    banner.querySelector('ha-icon').setAttribute('icon', shown.icon);
    banner.querySelector('span').textContent = shown.text;
    banner.style.color = shown.colour || 'var(--primary-text-color,#fff)';
    clearTimeout(this._timer);
    this._timer = full && style !== 'always' ? setTimeout(() => this._render(), left + 50) : null;
  }
}

if (!customElements.get('weather-banner-card')) customElements.define('weather-banner-card', WeatherBannerCard);
