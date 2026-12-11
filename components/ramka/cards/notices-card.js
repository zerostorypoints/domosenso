// The home's notices on the classic Ramka (SPEC-080): one card draws every place where the hub's
// notices show. Rendered once, in the dashboard's first section; it takes no row (position: fixed).
//
//   - Pill: on the ambient pages (mode `ambient`) while a notice at attention `glance` is active and
//     none at `interrupt`: top left, one notice by its icon and short text, several as "N alerts".
//     A tap runs `keep` (the controls come up) and asks for the centre.
//   - Banner: on the ambient pages while a notice at attention `interrupt` is active, instead of the pill:
//     full width at the top (72 px), bordered in the notice's severity colour: its icon, title and body,
//     "+N" for the other active notices, Show {page} when this screen has the page, and OK. OK sends
//     `acknowledge` (the hub lowers the notice one level: it becomes the pill) and waits for the hub as a
//     centre line does (card.presses); Show runs `open`; a tap on the text or on "+N" acts as the pill.
//   - Button: on the controls (mode `controls`, not while `hide_when` holds, the plan): top right, a
//     bell and "Notices"; with the count of active notices in the alert colour, grey and without a
//     count when nothing needs attention. Compact (no text) beside the weather warnings button, while
//     the weather component's notices are not the hub's yet. A tap opens the centre.
//   - Centre: while it is open and the mode is `controls`, full screen: the hub's notices in three parts
//     (lib/notices-centre.js). Later (`snooze`), Dismiss (`dismiss`) and Show again (`restore`) go
//     through the hub's script; a pressed line's buttons wait for the hub (card.presses). Show {page}
//     runs `open` and closes; Details sends the window event `domosenso-ramka-sheet`
//     ({sheet: "warnings"}), weather-warnings-card opens its list, and the centre closes. It closes by
//     its Close button and when the mode leaves `controls`; opened from the pill, it waits up to 3 s for
//     the mode to reach `controls`. Every tap in it runs `keep`, at most once a second.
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
import {classicCtx, syncStrings, pillView, bannerView, buttonView, modeOf, pressesOf, pageLabel, watched, t} from './lib/notices-classic.js';
import {centreParts, hubMode, hubStrings, stringsNow, respond} from './lib/notices.js';
import {centreOf} from './lib/notices-centre.js';

const ALERT = '#ff6b5f';
// Opened from the pill, the centre waits this long for the mode to reach `controls`.
const WAIT_MS = 3000;
const GREY = 'var(--secondary-text-color,#9e9e9e)';
// The banner's border and icon by the notice's severity; any other severity: the alert colour.
const SEVERITY = {critical: ALERT, warning: '#ffb74d', info: '#64b5f6'};

const TOP_STYLE = `<style>
  button{font:inherit;cursor:pointer}
  .pill{pointer-events:auto;position:fixed;top:16px;left:16px;min-height:44px;max-width:calc(50vw - 32px);
    box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:8px 18px;border-radius:999px;
    background:rgba(0,0,0,.72);border:2px solid currentColor;color:${ALERT};
    font-size:22px;line-height:1.2;white-space:nowrap;overflow:hidden}
  .pill[hidden],.count[hidden]{display:none}
  .pill .text{overflow:hidden;text-overflow:ellipsis;color:var(--primary-text-color,#fff)}
  .banner{pointer-events:auto;position:fixed;top:0;left:0;right:0;min-height:72px;box-sizing:border-box;
    display:flex;align-items:center;gap:16px;padding:10px 20px;background:rgba(0,0,0,.86);
    border-bottom:3px solid currentColor;color:${ALERT}}
  .banner[hidden],.banner .said[hidden],.banner .body[hidden],.banner button[hidden]{display:none}
  .banner ha-icon{--mdc-icon-size:32px}
  .banner .text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;cursor:pointer;
    color:var(--primary-text-color,#fff)}
  .banner .title,.banner .body,.banner .said{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .banner .title{font-size:22px;font-weight:600}
  .banner .body{font-size:17px;color:var(--secondary-text-color,#9e9e9e)}
  .banner .said{font-size:17px;color:${ALERT}}
  .banner button{flex:none;min-height:44px;padding:0 18px;border-radius:999px;border:0;
    background:rgba(255,255,255,.14);color:var(--primary-text-color,#fff);font-size:18px;white-space:nowrap}
  .banner .more{padding:0 14px;background:transparent;border:2px solid currentColor;color:inherit;font-weight:600}
  .banner [data-respond]{min-width:88px;background:var(--primary-text-color,#fff);color:#000;font-weight:600}
  .banner button:disabled{opacity:.5;cursor:default}
  .count{min-width:26px;padding:0 6px;border-radius:13px;background:currentColor;box-sizing:border-box;
    text-align:center;color:#000;font-weight:600}
  ha-icon{--mdc-icon-size:26px;flex:none}
</style><button type="button" class="pill" hidden><ha-icon></ha-icon><span class="text"></span><span class="count" hidden></span></button>
<div class="banner" role="alert" hidden><ha-icon></ha-icon>
  <div class="text"><div class="title"></div><div class="body"></div><div class="said" role="status" hidden></div></div>
  <button type="button" class="more" hidden></button><button type="button" data-open hidden></button>
  <button type="button" data-respond="acknowledge"></button>
</div>`;

const OWN_STYLE = `<style>
  :host{position:fixed;top:14px;right:16px;z-index:6}
  button{font:inherit;cursor:pointer}
  .button{display:flex;align-items:center;gap:10px;height:44px;min-height:44px;padding:0 16px;border-radius:999px;
    background:rgba(0,0,0,.72);border:2px solid currentColor;color:${GREY};font-size:20px;white-space:nowrap}
  .button.alert{color:${ALERT}}
  .button.compact{padding:0 10px}
  .button.compact .label{display:none}
  .button[hidden],.count[hidden]{display:none}
  .label{color:var(--primary-text-color,#fff)}
  .count{min-width:26px;padding:0 6px;border-radius:13px;background:currentColor;box-sizing:border-box;
    text-align:center;color:#000;font-weight:600}
  ha-icon{--mdc-icon-size:26px;flex:none}
</style><button type="button" class="button" hidden><ha-icon icon="mdi:bell"></ha-icon><span class="label"></span><span class="count" hidden></span></button>`;

class NoticesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this._layer = null;
    this._centreLayer = null;
    this._centre = null;
    this._kept = -Infinity;
    // One stable callback: asked on every hass update while the strings load, it runs once.
    this._onStrings = () => this._render();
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
    });
  }
  // The shadow root of the top body layer (the pill); null before the card is on the page.
  get top() { return this._layer?.shadowRoot ?? null; }
  // The shadow root of the centre's body layer; null before the card is on the page.
  get centre() { return this._centreLayer?.shadowRoot ?? null; }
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
    if (!this._layer) {
      const layer = document.createElement('div');
      layer.setAttribute('data-ramka-notices', 'top');
      layer.setAttribute('data-own-tap', '');
      layer.setAttribute('data-own-swipe', '');
      Object.assign(layer.style, {position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: String(LAYERS.noticesTop)});
      layer.attachShadow({mode: 'open'});
      layer.shadowRoot.innerHTML = TOP_STYLE;
      layer.shadowRoot.querySelector('.pill').addEventListener('click', () => { this._keep(); this.openCentre(); });
      layer.shadowRoot.querySelector('.banner').addEventListener('click', (e) => this._onBanner(e));
      this._layer = layer;
    }
    if (!this._centreLayer) {
      const layer = document.createElement('div');
      layer.setAttribute('data-ramka-notices', 'centre');
      layer.setAttribute('data-own-tap', '');
      layer.setAttribute('data-own-swipe', '');
      Object.assign(layer.style, {position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: String(LAYERS.noticesCentre)});
      layer.attachShadow({mode: 'open'});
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
    document.body.append(this._layer, this._centreLayer);
    this._render();
  }
  disconnectedCallback() {
    this._layer?.remove();
    this._centreLayer?.remove();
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
      this._hass.callService(domain, name, {page});
    }
    this.closeCentre();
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
    this._hass.callService(domain, name, {});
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
      button.classList.toggle('compact', b.compact);
      const label = t(hass, 'card.notices.centre');
      button.querySelector('.label').textContent = label;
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

    const top = this.top;
    if (!top) return;
    this._renderBanner(top, ctx);
    const pill = top.querySelector('.pill');
    const p = hass ? pillView(ctx, hass, this._config) : null;
    pill.hidden = !p;
    if (!p) return;
    pill.querySelector('ha-icon').setAttribute('icon', p.icon);
    pill.querySelector('.text').textContent = p.text;
    const count = pill.querySelector('.count');
    // One notice says its own text; several say their count in the text already.
    count.hidden = true;
    count.textContent = '';
  }

  _renderBanner(top, ctx) {
    const hass = this._hass;
    const banner = top.querySelector('.banner');
    const v = hass ? bannerView(ctx, hass, this._config) : null;
    banner.hidden = !v;
    if (!v) return;
    const {item, more, page} = v;
    banner.style.color = SEVERITY[item.notice?.severity] ?? ALERT;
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
}

if (!customElements.get('notices-card')) customElements.define('notices-card', NoticesCard);
