// Ramka NG start card, custom element `ramka-start-card` (SPEC-070). A screen's start page
// (/ramka-start-<lang>/<screen>) holds only this card: it forwards the screen to today's Ramka or to
// Ramka NG as the screen's frontend select says, so the screen's address never changes.
//
//   type: custom:ramka-start-card
//   frontend: input_select.<prefix>_ng_<screen>_frontend | null   (only the tablet screen has one)
//   classic:  /<dashboard path>/ramka
//   ng:       /ramka-ng-<lang>/<screen>
//
// The select holding `ng` goes to `ng`; anything else, an unavailable select, a missing one or none
// at all goes to `classic`. It navigates once per load, like Home Assistant's own navigate action
// (a history entry replaced and `location-changed`), so the back button does not return here.
import { createT, language } from "../lib/i18n.js";
import en from "../../translations/en.json" with { type: "json" };
import de from "../../translations/de.json" with { type: "json" };
import pl from "../../translations/pl.json" with { type: "json" };

const translate = createT({ en, de, pl });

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
    this._went = true;
    const { frontend, classic, ng } = this._config;
    const to = frontend && hass?.states?.[frontend]?.state === "ng" ? ng : classic;
    window.history.replaceState(null, "", to);
    window.dispatchEvent(new window.CustomEvent("location-changed", { detail: { replace: true } }));
  }
  get hass() { return this._hass; }

  getCardSize() { return 1; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}

if (!customElements.get("ramka-start-card")) customElements.define("ramka-start-card", RamkaStartCard);
