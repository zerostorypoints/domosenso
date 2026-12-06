// Power meters for a wall tablet: one tile per meter, side by side, with the meter's name and its
// live draw in large type (and its mains voltage underneath, where the meter has one). A tap on a
// tile opens the Air page's full-screen history chart (lib/air-trend-dialog.js) on that meter's
// power for the last 24 hours, read from this Home Assistant's Recorder; the chart switches to any
// other meter's power or voltage and to the 4-hour, 7-day and 30-day ranges (the last two plot
// hourly means). Above the chart of a meter whose device has a meter in Home Assistant's Energy
// preferences: the energy of the visible range, and its cost when a price is known (`energy`, the
// home's energy section, names the price; SPEC-066). `trend_events` is the same list the
// Air tiles read: an item whose `measurement` is a meter's power entity draws its bands or its
// process track (a 3D printer's stages, say) under that meter's chart, and marks its tile.
//
//   type: custom:power-card
//   lang: en                                   # the chart's language; absent: Home Assistant's
//   mode_entity: input_select.ramka_mode       # the chart closes when this leaves ambient
//   meters:
//     - name: Hi-fi
//       entity: sensor.hifi_strip_power
//       voltage: sensor.hifi_strip_voltage     # optional
//     - name: Desk
//       entity: sensor.desk_power
//   trend_events: [...]                        # optional, as for air-card
//   energy: {price: sensor.electricity_price}  # optional, the home's energy section
//
// A meter whose state is not a number keeps its tile, with the common dash, so the row does not
// jump while a plug reconnects.

import { createT } from "./lib/i18n.js";
import { eventsOf, POWER_RANGES } from "./lib/air-trend-data.js";
import { openAirTrend } from "./lib/air-trend-dialog.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const t = createT({ en, de, pl });

class PowerCard extends HTMLElement {
  setConfig(config) {
    if (!Array.isArray(config.meters) || !config.meters.length) throw new Error("power-card: meters is required");
    for (const meter of config.meters) {
      if (!meter?.entity) throw new Error("power-card: every meter needs an entity");
    }
    this._config = config;
    this._pairs = new Map(config.meters.map(({ entity }) => [entity, eventsOf(config.trend_events, entity)]));
    if (this.shadowRoot) this._build();
  }

  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return { columns: 12, rows: 4, min_rows: 3 };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this.shadowRoot) this._build();
    this._update();
  }

  _locale() {
    return this._config.lang ? { language: this._config.lang } : this._hass;
  }

  _build() {
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    const meters = this._config.meters;
    root.innerHTML = `
      <style>
        :host { display: block; height: 100%; }
        ha-card { height: 100%; box-sizing: border-box; padding: 5cqh 2cqw; container-type: size;
                  display: grid; gap: 2cqw; overflow: hidden; }
        .meter { position: relative; display: flex; flex-direction: column; justify-content: center; align-items: center;
                 min-width: 0; border: 0; border-radius: 3cqh; padding: 0 1cqw; font: inherit; color: inherit;
                 background: var(--secondary-background-color); cursor: pointer; -webkit-tap-highlight-color: transparent; }
        .meter:active { filter: brightness(.94); }
        .meter:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -3px; }
        .name { font-size: 12cqh; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden;
                text-overflow: ellipsis; max-width: 100%; }
        .power { font-size: 30cqh; font-weight: 600; line-height: 1.1; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .voltage { font-size: 12cqh; color: var(--secondary-text-color); font-variant-numeric: tabular-nums; white-space: nowrap; }
        small { font-size: 0.45em; font-weight: 400; margin-left: 0.15em; }
        ha-icon { position: absolute; inset-block-start: 6px; inset-inline-end: 7px;
                  --mdc-icon-size: clamp(14px, 9cqh, 24px); color: var(--secondary-text-color); }
      </style>
      <ha-card>
        ${meters.map((meter, i) => `<button class="meter" data-i="${i}" type="button" aria-haspopup="dialog" data-own-tap>
          <span class="name"></span><span class="power"></span>${meter.voltage ? '<span class="voltage"></span>' : ""}
          ${this._pairs.get(meter.entity) ? '<ha-icon icon="mdi:layers-outline" aria-hidden="true"></ha-icon>' : ""}
        </button>`).join("")}
      </ha-card>`;
    root.querySelector("ha-card").style.gridTemplateColumns = `repeat(${meters.length}, 1fr)`;
    for (const trigger of root.querySelectorAll("button.meter")) {
      const meter = meters[Number(trigger.dataset.i)];
      trigger.querySelector(".name").textContent = meter.name ?? "";
      const pair = this._pairs.get(meter.entity);
      if (pair) {
        trigger.setAttribute("aria-description", pair.label);
        trigger.querySelector("ha-icon").title = pair.label;
      }
      let press;
      trigger.addEventListener("pointerdown", ({ clientX, clientY }) => { press = { clientX, clientY }; });
      trigger.addEventListener("click", (event) => {
        // A swipe can end on the same tile and still produce a mouse click.
        const dragged = event.detail && press && Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 12;
        press = null;
        if (!dragged) this._open(meter, trigger);
      });
    }
  }

  // The chart's readings: every meter's power first, in the order of the tiles, then the voltages.
  _readings() {
    const locale = this._locale();
    const meters = this._config.meters;
    return [
      ...meters.map((meter) => ({ name: meter.name, entity: meter.entity, unit: "W", digits: 0 })),
      ...meters.filter((meter) => meter.voltage).map((meter) => ({
        name: t(locale, "card.power.voltage", { name: meter.name ?? "" }), entity: meter.voltage, unit: "V", digits: 0,
      })),
    ];
  }

  _open(meter, trigger) {
    const readings = this._readings();
    openAirTrend({
      hass: this._hass, lang: this._config.lang, modeEntity: this._config.mode_entity,
      tile: readings.find((reading) => reading.entity === meter.entity), readings,
      pairs: this._pairs, trigger, t, period: "24h", ranges: POWER_RANGES, energy: this._config.energy,
    });
  }

  _num(id) {
    const v = parseFloat(this._hass.states[id]?.state);
    return Number.isFinite(v) ? v : null;
  }

  _update() {
    const none = t(this._hass, "card.common.noValue");
    this.shadowRoot.querySelectorAll("button.meter").forEach((tile, i) => {
      const meter = this._config.meters[i];
      const show = (selector, value, unit) => {
        const el = tile.querySelector(selector);
        if (!el) return;
        if (value == null) { el.textContent = none; return; }
        el.textContent = String(Math.round(value));
        const small = document.createElement("small");
        small.textContent = unit;
        el.append(small);
      };
      show(".power", this._num(meter.entity), "W");
      if (meter.voltage) show(".voltage", this._num(meter.voltage), "V");
    });
  }
}

customElements.define("power-card", PowerCard);
