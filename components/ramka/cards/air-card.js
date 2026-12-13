// Air quality for a wall tablet, readable from across the room: one large tile for the
// overall score and a tile per reading, each coloured by where its value sits (good / fair /
// poor) with the word for it underneath. Sizes are shares of the card's own height (cqh), capped by
// its width (--u) so that in a window squarer than the tablet the type still fits the tiles; and
// with `height` the card takes its height from the screen rather than from grid rows.
//
//   type: custom:air-card
//   height: calc(100dvh - 280px)
//   title: Air · Dining room
//   zone_title: Dining room   # optional (SPEC-080): in the classic Ramka's ambient top zone this is the
//                             # screen's title and the title row goes; without the zone as before
//   score:                                       # optional: the big tile on the left
//     name: Air quality
//     entity: sensor.air_quality_score
//     unit: /100
//     higher_is_better: true
//     levels: [[80, good], [60, fair], [0, poor]]   # [from, label]: first that holds
//   tiles:
//     - name: CO₂
//       entity: sensor.air_carbon_dioxide
//       unit: ppm
//       levels: [[800, fine], [1200, ventilate soon], [null, ventilate]]   # [below, label]
//
// Levels run good → fair → poor. Their colours are named colours of the Ramka (lib/colours.js):
// `colors:` names an input_select per level whose state is the colour's id (the Air page's good,
// fair and poor colours); without one, or while its state is no colour id, green, amber and red.
//
//   colors: {good: input_select.ramka_air_color_good, fair: input_select.ramka_air_color_fair,
//            poor: input_select.ramka_air_color_poor}
//
// A level written as just its limit, `[800]`, takes the word for its position from
// card.air.level.good / .fair / .poor in the Home Assistant language (en, de, pl; anything else
// falls back to en); a label written out is shown as it is.
// A tile whose entity is missing or unavailable is left out, so a room's sensor can be listed
// before it is installed.
// A lone tile (a room with one reading, ramka 0.19.0) takes both rows, as large as the score.
//
// Live settings (Ramka's settings dashboard): `show:` on the score or a tile names an
// input_boolean; while it is `off` the tile is left out and the others share its room (any other
// state, unavailable included, shows it). A level's limit may be `{entity, default}` instead of a
// number: the entity's number, read on every update, or `default` while it is not a number.
//
//     show: input_boolean.ramka_air_co2
//     levels: [[{entity: input_number.ramka_air_co2_raised, default: 800}], [{entity: input_number.ramka_air_co2_high, default: 1200}], [null]]

import { createT } from "./lib/i18n.js";
import { watchZoneTitle } from "./lib/ramka-zone.js";
import { eventsOf } from "./lib/air-trend-data.js";
import { openAirTrend } from "./lib/air-trend-dialog.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const t = createT({ en, de, pl });

// The named colours carry this module's own ?v= (the deploy's hash of its version directory): /local/ is served
// with a 31-day cache, so an import without it can stay the old file after a deploy.
const { selectedColour } = await import(new URL("./lib/colours.js", import.meta.url).href + new URL(import.meta.url).search);

const LEVEL_KEYS = ["good", "fair", "poor"];
// The levels' colours without a select: the Air page's defaults (templates/package.yaml.j2).
const DEFAULT_COLOURS = { good: "green", fair: "amber", poor: "red" };

class AirCard extends HTMLElement {
  setConfig(config) {
    if (!config.tiles || !config.tiles.length) throw new Error("air-card: tiles is required");
    this._config = config;
    this._built = null;
    const readings = [...config.tiles, ...(config.score ? [config.score] : [])];
    this._pairs = new Map(readings.map(({ entity }) => [entity, eventsOf(config.trend_events, entity)]));
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: "full", rows: this._config.height ? "auto" : 6 };
  }

  // SPEC-080: in the classic Ramka's ambient top zone `zone_title` (the room) is the screen's title and the
  // card's own title row goes; without the zone the card is as before.
  connectedCallback() {
    this._zone?.start();
  }

  disconnectedCallback() {
    this._zone?.stop();
  }

  set hass(hass) {
    this._hass = hass;
    const shown = [this._scoreShown() ? "score" : "", ...this._shown().map((tile) => tile.entity)].join(",");
    if (shown !== this._built) this._build(shown);
    this._update();
  }

  _ok(id) {
    const s = id && this._hass.states[id];
    return !!s && !["unknown", "unavailable", ""].includes(s.state) && Number.isFinite(parseFloat(s.state));
  }

  _visible(tile) {
    return !tile.show || this._hass.states[tile.show]?.state !== "off";
  }

  _shown() {
    return this._config.tiles.filter((tile) => this._ok(tile.entity) && this._visible(tile));
  }

  _scoreShown() {
    const score = this._config.score;
    return !!score && this._ok(score.entity) && this._visible(score);
  }

  // A literal limit, or {entity, default}: the entity's number while it has one.
  _limit(limit) {
    if (limit === null || typeof limit !== "object") return limit;
    const v = parseFloat(this._hass.states[limit.entity]?.state);
    return Number.isFinite(v) ? v : limit.default;
  }

  _build(shown) {
    this._built = shown;
    const tiles = this._shown();
    const score = this._scoreShown() ? this._config.score : null;
    const cols = Math.max(1, Math.ceil(tiles.length / 2));
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    const tileMarkup = (tile, index, extra) => {
      const paired = this._pairs.get(tile.entity);
      return `<button class="tile${extra}" data-i="${index}" type="button" aria-haspopup="dialog" data-own-tap>
        <span class="name"></span><span class="value"></span><span class="label"></span>
        ${paired ? '<ha-icon icon="mdi:layers-outline" aria-hidden="true"></ha-icon>' : ""}
      </button>`;
    };
    root.innerHTML = `
      <style>
        :host { display: block; height: 100%; }
        ha-card { height: 100%; --u: min(1cqh, 0.41cqw); box-sizing: border-box; padding: 2cqh 1.5cqw; container-type: size;
                  display: grid; gap: 2cqh 1.5cqw; overflow: hidden;
                  grid-template-columns: ${score ? "1.3fr " : ""}repeat(${cols}, 1fr);
                  grid-template-rows: ${this._config.title ? "auto " : ""}1fr 1fr; }
        .title { grid-column: 1 / -1; font-size: calc(6 * var(--u)); color: var(--secondary-text-color); }
        .tile { display: flex; flex-direction: column; justify-content: center; align-items: center; min-width: 0;
                border-radius: calc(2 * var(--u)); background: var(--secondary-background-color); }
        button.tile { position: relative; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer;
                      -webkit-tap-highlight-color: transparent; }
        button.tile:active { filter: brightness(.94); }
        button.tile:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -3px; }
        button.tile ha-icon { position: absolute; inset-block-start: 7px; inset-inline-end: 8px;
          --mdc-icon-size: clamp(14px, 2.8cqh, 24px); color: var(--secondary-text-color); }
        .score, .single { grid-row: span 2; }
        .name { font-size: calc(6 * var(--u)); color: var(--secondary-text-color); white-space: nowrap; }
        .value { font-size: calc(15 * var(--u)); font-weight: 600; line-height: 1.1; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .score .value, .single .value { font-size: calc(30 * var(--u)); }
        .unit { font-size: 0.4em; font-weight: 400; margin-left: 0.15em; }
        .label { font-size: calc(5.5 * var(--u)); white-space: nowrap; }
        .score .label { font-size: calc(8 * var(--u)); }
        :host([data-zone]) .title { display: none; }
        :host([data-zone]) ha-card { grid-template-rows: 1fr 1fr; }
      </style>
      <ha-card>
        ${this._config.title ? `<div class="title"></div>` : ""}
        ${score ? tileMarkup(score, "score", " score") : ""}
        ${tiles.map((tile, i) => tileMarkup(tile, i, tiles.length === 1 ? " single" : "")).join("")}
      </ha-card>`;
    for (const trigger of root.querySelectorAll("button.tile")) {
      const tile = trigger.dataset.i === "score" ? score : tiles[Number(trigger.dataset.i)];
      const pair = this._pairs.get(tile.entity);
      if (pair) {
        trigger.setAttribute("aria-description", pair.label);
        trigger.querySelector("ha-icon").title = pair.label;
      }
      let press;
      trigger.addEventListener("pointerdown", ({ clientX, clientY }) => { press = { clientX, clientY }; });
      trigger.addEventListener("click", (event) => {
        // A page swipe can end on the same wide tile and still produce a mouse click.
        const dragged = event.detail && press && Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 12;
        press = null;
        if (dragged) return;
        openAirTrend({
          hass: this._hass, lang: this._config.lang, title: this._config.title,
          modeEntity: this._config.mode_entity, rotationHold: this._config.rotation_hold,
          tile, readings: [...(score ? [score] : []), ...tiles],
          pairs: this._pairs, trigger, t,
        });
      });
    }
    if (this._config.height) this.style.height = this._config.height;
    if (this._config.title) root.querySelector(".title").textContent = this._config.title;
    this._tiles = tiles;
    this._score = score;
    if (this._config.zone_title && !this._zone) {
      // The host is a block (`:host { display: block }`): its size goes to zero when the section hides.
      this._zone = watchZoneTitle(this, () => this._config.zone_title, () => this);
      if (this.isConnected) this._zone.start();
    }
  }

  // [limit, label] pairs; the colour is the pair's position: good, fair, poor.
  _level(tile, v) {
    const levels = tile.levels || [];
    const colors = LEVEL_KEYS.map((key) => `var(--${key})`);
    for (let i = 0; i < levels.length; i++) {
      const [raw, label] = levels[i];
      const limit = this._limit(raw);
      const holds = tile.higher_is_better ? v >= (limit ?? -Infinity) : limit == null || v < limit;
      const position = Math.min(i, 2);
      if (holds) return { label: label ?? t(this._hass, `card.air.level.${LEVEL_KEYS[position]}`), color: colors[position] };
    }
    return { label: "", color: "" };
  }

  _fill(el, tile) {
    const v = parseFloat(this._hass.states[tile.entity].state);
    const lv = this._level(tile, v);
    el.querySelector(".name").textContent = tile.name;
    const value = el.querySelector(".value");
    value.innerHTML = `${v.toFixed(tile.digits ?? 0)}<span class="unit"></span>`;
    value.querySelector(".unit").textContent = tile.unit || "";
    value.style.color = lv.color;
    const label = el.querySelector(".label");
    label.textContent = lv.label;
    label.style.color = lv.color;
  }

  _update() {
    const root = this.shadowRoot;
    // The three colours as variables on the host (above the shadow root's own rules), read live.
    for (const key of LEVEL_KEYS) {
      this.style.setProperty(`--${key}`, selectedColour(this._hass.states, this._config.colors?.[key], DEFAULT_COLOURS[key]));
    }
    if (this._score) this._fill(root.querySelector('[data-i="score"]'), this._score);
    this._tiles.forEach((tile, i) => this._fill(root.querySelector(`[data-i="${i}"]`), tile));
  }
}

customElements.define("air-card", AirCard);
