// The three cards' element: configuration, language, and one draw per change of what the card reads.
// `define` registers a custom element from {parts of its behaviour}; the content is a module
// {mount(host, ctx) -> {update(ctx), destroy()}} on the element's own shadow root.
import en from "../../translations/en.json" with { type: "json" };
import de from "../../translations/de.json" with { type: "json" };
import pl from "../../translations/pl.json" with { type: "json" };
import { createT, language } from "./i18n.js";

const translate = createT({ en, de, pl });
const GONE = ["unavailable", "unknown"];

export function contextOf(hass, config) {
  return {
    hass, config, t: (key, vars) => translate(hass, key, vars),
    state(id) {
      const s = hass?.states?.[id];
      return { available: !!s && !GONE.includes(s.state), there: !!s, value: s?.state, attrs: s?.attributes ?? {}, changed: s?.last_changed };
    },
  };
}

// `reads`: the ids a card draws from; a view that learns of further ones while it is shown names them with
// its own `reads()`, and gets every hass, also one it need not draw, through `keep(ctx)`. `config(raw)` returns the checked config or throws.
export function define(name, { reads, content, config = (c) => c, size, description }) {
  class EnergyCard extends HTMLElement {
    setConfig(raw) {
      this._config = config({ ...(raw ?? {}) });
      this._unmount();
      this._draw();
    }

    set hass(hass) {
      const old = this._hass;
      this._hass = hass;
      if (old && this._view && language(old) === language(hass) && [...reads, ...(this._view.reads?.() ?? [])].every((id) => old.states?.[id] === hass.states?.[id])) {
        this._view.keep?.(contextOf(hass, this._config));
        return;
      }
      this._draw();
    }

    connectedCallback() { this._draw(); }
    disconnectedCallback() { this._unmount(); }

    _draw() {
      if (!this._config || !this._hass || !this.isConnected) return;
      const ctx = contextOf(this._hass, this._config);
      if (this._view) this._view.update(ctx);
      else this._view = content.mount(this, ctx);
    }
    _unmount() {
      this._view?.destroy();
      this._view = null;
    }

    getCardSize() { return size; }
    static getStubConfig() { return {}; }
  }
  if (!customElements.get(name)) customElements.define(name, EnergyCard);
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === name)) window.customCards.push({ type: name, name, description });
}
