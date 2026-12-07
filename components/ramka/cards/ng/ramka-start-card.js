// Ramka NG start card, custom element `ramka-start-card` (SPEC-070). A screen's start page
// (/ramka-start-<lang>/<screen>) holds only this card: it forwards the screen to today's Ramka or to
// Ramka NG as the screen's frontend select says, so the screen's address never changes.
//
//   type: custom:ramka-start-card
//   frontend: input_select.<prefix>_ng_<screen>_frontend | null   (only the tablet screen has one)
//   classic:  /<dashboard path>/ramka
//   ng:       /ramka-ng-<lang>/<screen>
//
// No select at all (`frontend: null`, every screen but the tablet's) goes to `ng`: such a screen has no
// classic Ramka. A select holding `ng` goes to `ng`; any other value or an unavailable select goes to
// `classic`. A select not in hass yet (states still arriving after a reload) is waited for, checked
// again on each hass, for up to 5 s; then the screen goes to `classic`. It navigates once per load, like Home Assistant's own navigate action
// (a history entry replaced and `location-changed`), so the back button does not return here.
import { createT, language } from "../lib/i18n.js";
import en from "../../translations/en.json" with { type: "json" };
import de from "../../translations/de.json" with { type: "json" };
import pl from "../../translations/pl.json" with { type: "json" };

const translate = createT({ en, de, pl });
export const WAIT_MS = 5000;

class RamkaStartCard extends HTMLElement {
  setConfig(config) {
    if (!config?.classic || !config?.ng) throw new Error("ramka-start-card: classic and ng paths are required");
    this._config = config;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this.shadowRoot) {
      const root = this.attachShadow({ mode: "open" });
      root.innerHTML = `<style>:host { display: block; padding: 24px; color: var(--secondary-text-color); font-family: var(--paper-font-body1_-_font-family, system-ui); }</style><span></span>`;
    }
    this.shadowRoot.querySelector("span").textContent = translate(hass, "ng.start.forwarding");
    if (this._went || !this._config) return;
    const { frontend, classic, ng } = this._config;
    if (!frontend) { this._go(ng); return; }
    const s = hass?.states?.[frontend];
    if (!s) {
      this._wait ??= setTimeout(() => this._go(classic), WAIT_MS);
      return;
    }
    this._go(s.state === "ng" ? ng : classic);
  }

  _go(to) {
    if (this._went) return;
    this._went = true;
    clearTimeout(this._wait);
    window.history.replaceState(null, "", to);
    window.dispatchEvent(new window.CustomEvent("location-changed", { detail: { replace: true } }));
  }

  disconnectedCallback() {
    clearTimeout(this._wait);
    this._wait = undefined;
  }
  get hass() { return this._hass; }

  getCardSize() { return 1; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}

if (!customElements.get("ramka-start-card")) customElements.define("ramka-start-card", RamkaStartCard);
