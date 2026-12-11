// The home's notices on the classic Ramka (SPEC-080): one card draws every place where the hub's
// notices show. Rendered once, in the dashboard's first section; it takes no row (position: fixed).
//
//   - Pill: on the ambient pages (mode `ambient`) while a notice at attention `glance` is active and
//     none at `interrupt`: top left, one notice by its icon and short text, several as "N alerts".
//     A tap runs `keep` (the controls come up) and asks for the centre.
//   - Button: on the controls (mode `controls`, not while `hide_when` holds, the plan): top right, a
//     bell and "Notices"; with the count of active notices in the alert colour, grey and without a
//     count when nothing needs attention. Compact (no text) beside the weather warnings button, while
//     the weather component's notices are not the hub's yet. A tap opens the centre.
//
// It draws only in hub mode (SPEC-078: the hub's state, a numeric kinds_index, the strings of the
// card's language loaded); otherwise nothing, and a home without the hub sees the Ramka as before.
// The pill lives in a layer of the page body (data-ramka-notices="top", z-index LAYERS.noticesTop),
// above the music view and the weather banner, under the timer: inside Home Assistant's dashboard no
// z-index beats a body layer. The layer carries data-own-tap and data-own-swipe, so corner-taps-card
// leaves its taps alone. Text from Home Assistant is written with textContent only.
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
import {classicCtx, syncStrings, pillView, buttonView, t} from './lib/notices-classic.js';

const ALERT = '#ff6b5f';
const GREY = 'var(--secondary-text-color,#9e9e9e)';

const TOP_STYLE = `<style>
  button{font:inherit;cursor:pointer}
  .pill{pointer-events:auto;position:fixed;top:16px;left:16px;min-height:44px;max-width:calc(50vw - 32px);
    box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:8px 18px;border-radius:999px;
    background:rgba(0,0,0,.72);border:2px solid currentColor;color:${ALERT};
    font-size:22px;line-height:1.2;white-space:nowrap;overflow:hidden}
  .pill[hidden],.count[hidden]{display:none}
  .text{overflow:hidden;text-overflow:ellipsis;color:var(--primary-text-color,#fff)}
  .count{min-width:26px;padding:0 6px;border-radius:13px;background:currentColor;box-sizing:border-box;
    text-align:center;color:#000;font-weight:600}
  ha-icon{--mdc-icon-size:26px;flex:none}
</style><button type="button" class="pill" hidden><ha-icon></ha-icon><span class="text"></span><span class="count" hidden></span></button>`;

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
    this._kept = 0;
    this.centreOpen = false;
  }
  // The shadow root of the top body layer (the pill); null before the card is on the page.
  get top() { return this._layer?.shadowRoot ?? null; }
  setConfig(config) {
    this._config = {...config};
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    if (this._config) syncStrings(classicCtx(hass, this._config), () => this._render());
    this._render();
  }
  getCardSize() { return 0; }
  getGridOptions() { return {columns: 'full', rows: 0}; }
  connectedCallback() {
    this.setAttribute('data-own-tap', '');
    if (!this._layer) {
      const layer = document.createElement('div');
      layer.setAttribute('data-ramka-notices', 'top');
      layer.setAttribute('data-own-tap', '');
      layer.setAttribute('data-own-swipe', '');
      Object.assign(layer.style, {position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: String(LAYERS.noticesTop)});
      layer.attachShadow({mode: 'open'});
      layer.shadowRoot.innerHTML = TOP_STYLE;
      layer.shadowRoot.querySelector('.pill').addEventListener('click', () => { this._keep(); this.openCentre(); });
      this._layer = layer;
    }
    document.body.append(this._layer);
    this._render();
  }
  disconnectedCallback() {
    this._layer?.remove();
  }

  openCentre() {
    this.centreOpen = true;
    this._render();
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

    const top = this.top;
    if (!top) return;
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
}

if (!customElements.get('notices-card')) customElements.define('notices-card', NoticesCard);
