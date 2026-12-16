// Read-only status of the flat for a wall tablet: a grid of entities with their state in
// large type, readable from the table. Each item names an entity, optional labels per state,
// and the state's colour: `on` states (lights on, covers open, locks unlocked) in the theme
// colour, the rest muted. Numeric states get their unit. State words follow the Home Assistant
// language (en, de, pl; anything else falls back to en) and come from card.status.<state>; a
// state without an entry shows as Home Assistant reports it.
//
//   type: custom:status-card
//   height: calc(100dvh - 16px)
//   columns: 4
//   items:
//     - name: Side awning
//       entity: cover.awning_side
//       icon: mdi:storefront-outline           # optional, else the entity's own icon
//       states: {open: Out, closed: In}         # optional, wins over the translated defaults
//       active: [open, opening, closing]        # states shown in colour
//     - name: Hi-fi
//       entity: sensor.hifi_mains_power
//       decimals: 0
//     - name: Living room
//       entity: light.living_room
//       kind: light                              # off: a crossed-out bulb, no text; on: a lit
//                                                # bulb, the brightness in % and a bar
//
// An item with `history: true` (the status power tiles, 0.29.0) is a button: a tap opens the Air page's
// full-screen chart (lib/air-trend-dialog.js) on that entity for the last 24 hours, with every other
// history item to switch to, the 4-hour, 7-day and 30-day ranges, and the energy and cost of the
// visible range where the entity has a meter in Energy preferences (`energy`, SPEC-066; matched by stat_rate or device). `trend_events` (the list the Air tiles read) draws a measurement's bands
// or process track under its chart and marks its tile; `mode_entity` closes the chart when the Ramka
// leaves ambient; `rotation_hold` keeps the status page on screen while the chart is open, as the
// Air tiles do (a script that holds it and the timer that ends the hold); `lang` the chart's language.

import { createT, language } from "./lib/i18n.js";
import { eventsOf, POWER_RANGES } from "./lib/air-trend-data.js";
import { openAirTrend } from "./lib/air-trend-dialog.js";
import { dishwasherSummary, pendingDishwasherCycles, readDishwasherCycles, readDishwasherEntry } from "./lib/dishwasher-data.js";
import { openDishwasher } from "./lib/dishwasher-dialog.js";
import { openPrinter, printerStatus, stateWords } from "./lib/printer.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const t = createT({ en, de, pl });

const DEFAULT_ACTIVE = ["on", "open", "opening", "closing", "unlocked", "unlocking", "playing"];

// The translated word for a state, or the state itself when the dictionary has none.
function stateLabel(hass, state) {
  const key = `card.status.${state}`;
  const text = t(hass, key);
  return text === key ? state : text;
}

function remainingTime(reading, locale) {
  const value = reading?.state?.trim();
  const minutes = Number(value);
  const unit = reading?.attributes?.unit_of_measurement;
  if (!value || !Number.isFinite(minutes) || minutes < 0 || (unit && unit !== "min")) return null;

  const rounded = Math.ceil(minutes);
  const hours = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  const format = (amount, unit) => new Intl.NumberFormat(locale, { style: "unit", unit }).format(amount);
  if (!hours) return format(remainder, "minute");
  return remainder ? `${format(hours, "hour")} ${format(remainder, "minute")}` : format(hours, "hour");
}

const MINUTES_PER = { min: 1, h: 60, s: 1 / 60 };

// A duration reading in minutes (min, h, s, or no unit), or null when it is not a number.
function minutesOf(reading) {
  const value = Number(reading?.state?.trim?.() || NaN);
  const factor = MINUTES_PER[reading?.attributes?.unit_of_measurement ?? "min"];
  return Number.isFinite(value) && value >= 0 && factor ? value * factor : null;
}

// A running cycle's share done, from its elapsed and remaining time; null without both.
// The appliance tiles' lines: the main reading (a percentage is set smaller), the stage or phase and
// the time. An empty line is hidden, and the whole text with it when every line is empty.
function liveText(tile, main, stage = null, time = null, number = false) {
  const lines = [[".print-status", main], [".print-stage", stage], [".print-time", time]];
  for (const [selector, text] of lines) {
    const line = tile.querySelector(selector);
    line.textContent = text ?? "";
    line.hidden = !text;
  }
  tile.querySelector(".print-status").classList.toggle("number", number);
  tile.querySelector(".state").hidden = lines.every(([, text]) => !text);
}

function cycleProgress(hass, config) {
  const elapsed = minutesOf(hass.states[config.duration]);
  const remaining = minutesOf(hass.states[config.remaining]);
  if (elapsed === null || remaining === null || elapsed + remaining <= 0) return null;
  return Math.round(100 * elapsed / (elapsed + remaining));
}

class StatusCard extends HTMLElement {
  setConfig(config) {
    if (!config.items || !config.items.length) throw new Error("status-card: items is required");
    const dishwashers = config.items.filter((item) => item.dishwasher);
    if (dishwashers.length > 1) throw new Error("status-card: at most one dishwasher per card");
    this._config = { columns: 4, ...config };
    this._history = this._config.items.filter((item) => item.history);
    this._pairs = new Map(this._history.map(({ entity }) => [entity, eventsOf(config.trend_events, entity)]));
    this._dishwasher = dishwashers[0]?.dishwasher;
    this._dishwasherRead = null;
    this._dishwasherKey = null;
    this._dishwasherLoad = null;
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    if (this._config.compact) return { columns: 12, rows: 1 };
    return { columns: "full", rows: this._config.height ? "auto" : 6 };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) this._build();
    this._update();
    this._prefetchDishwasher();
    if (this._config.mode_entity &&
      (hass.states[this._config.mode_entity]?.state !== (this._config.mode_state || "ambient") ||
        hass.states[this._config.rotation_hold?.music]?.state === "on")) {
      this._dishwasherDialog?.close(false);
      this._printerDialog?.close(false);
    }
  }

  disconnectedCallback() {
    this._dishwasherDialog?.close(false);
    this._printerDialog?.close(false);
  }

  _build() {
    this._built = true;
    const rows = Math.ceil(this._config.items.length / this._config.columns);
    const groups = new Map();
    if (this._config.grouped) this._config.items.forEach((item, i) => {
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(i);
    });
    const tile = (i) => {
      const item = this._config.items[i];
      const kind = item.dishwasher ? " dishwasher" : item.printer ? " printer" : "";
      const content = kind ? '<span class="print-status"></span><span class="print-stage" hidden></span><span class="print-time" hidden></span>' : "";
      const inner = `<ha-icon></ha-icon><div class="state">${content}</div><div class="bar"><div></div></div><div class="name"></div>`;
      if (!item.history && !kind) return `<div class="item" data-item="${i}">${inner}</div>`;
      const layers = this._pairs.get(item.entity) ? '<ha-icon class="layers" icon="mdi:layers-outline" aria-hidden="true"></ha-icon>' : "";
      return `<button class="item${kind}" type="button" aria-haspopup="dialog" data-own-tap data-item="${i}">${inner}${layers}</button>`;
    };
    const squareGroup = this._config.square_group;
    const splitColumns = Boolean(squareGroup && groups.has(squareGroup));
    const sections = [...groups].map(([name, items], index) => {
      const square = name === squareGroup && splitColumns;
      const columns = Math.min(this._config.columns, items.length, !square && items.length === 4 ? 2 : Infinity);
      return `
      <section class="status-group${square ? " square-group" : ""}" data-group-index="${index}"><div class="group-title"></div>
      <div class="group-items" style="--columns:${columns};--rows:${Math.ceil(items.length / columns)}">${items.map(tile).join("")}</div></section>`;
    });
    const markup = splitColumns ? [0, 1].slice(0, sections.length).map((column) =>
      `<div class="status-column">${sections.filter((_, index) => index % 2 === column).join("")}</div>`
    ).join("") : groups.size ? sections.join("") : this._config.items.map((_, i) => tile(i)).join("");
    const layout = groups.size ? (splitColumns ? "grouped grouped-columns" : "grouped") :
      this._config.compact ? "compact" : this._config.appliance_tile ? "appliance-tile" : "";
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        /* --u: a share of the card's height, capped by its width so that in a window squarer than
           the tablet the type still fits the tiles; 0.66 is the card's height to width there. */
        :host { display: block; height: 100%; }
        ha-card { height: 100%; --u: min(1cqh, 0.66cqw); box-sizing: border-box; padding: 2cqh 1.5cqw; container-type: size;
                  display: grid; grid-template-columns: repeat(${this._config.columns}, 1fr);
                  grid-template-rows: repeat(${rows}, 1fr); gap: 1.5cqh 1.5cqw; overflow: hidden; }
        .item { display: flex; flex-direction: column; justify-content: center; align-items: center;
                border-radius: calc(2 * var(--u)); background: var(--secondary-background-color); min-width: 0; gap: calc(0.6 * var(--u)); }
        .item ha-icon { --mdc-icon-size: calc(${Math.min(11, 30 / rows)} * var(--u)); color: var(--secondary-text-color); }
        .item.active ha-icon { color: var(--primary-color); }
        .name { font-size: calc(${Math.min(4.5, 14 / rows)} * var(--u)); color: var(--secondary-text-color); white-space: nowrap;
                overflow: hidden; text-overflow: ellipsis; max-width: 95%; }
        .state { font-size: calc(${Math.min(7, 22 / rows)} * var(--u)); font-weight: 600; line-height: 1.1; white-space: nowrap;
                 overflow: hidden; text-overflow: ellipsis; max-width: 95%; color: var(--secondary-text-color); }
        .item.active .state { color: var(--primary-color); }
        .item.numeric .state { color: var(--primary-text-color); }
        .bar { width: 60%; height: calc(1.2 * var(--u)); min-height: 4px; border-radius: calc(1 * var(--u)); margin-top: calc(0.4 * var(--u));
               background: var(--divider-color, rgba(128,128,128,0.35)); overflow: hidden; display: none; }
        .bar > div { height: 100%; width: 0; background: var(--primary-color); border-radius: calc(1 * var(--u)); }
        .item.lit .bar { display: block; }
        button.item { position: relative; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer;
                      -webkit-tap-highlight-color: transparent; }
        button.item:active { filter: brightness(.94); }
        button.item:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -3px; }
        .item.needs-action { box-shadow: inset 0 0 0 2px var(--warning-color, #c88624); }
        .item.needs-action:not(.active) ha-icon:not(.layers) { color: var(--warning-color, #c88624); }
        .item.needs-action:not(.active) .state { color: var(--primary-text-color); font-weight: 700; }
        .item.dishwasher .state { white-space: normal; text-align: center; font-size: calc(${Math.min(4, 15 / rows)} * var(--u)); }
        .item:is(.dishwasher, .printer) .state > span:not([hidden]) { display: block; }
        .item:is(.dishwasher, .printer) .print-status.number { font-size: .8em; }
        .item:is(.dishwasher, .printer) :is(.print-stage, .print-time) { font-size: .6em; font-weight: 500; line-height: 1.2;
            margin-top: .15em; color: var(--primary-text-color); }
        .item:is(.dishwasher, .printer) .print-time { color: var(--secondary-text-color); }
        .item.paused ha-icon:not(.layers), .item.paused .print-status { color: var(--warning-color, #c88624); }
        .item.paused .bar > div { background: var(--warning-color, #c88624); }
        ha-card.compact { padding: 0; }
        ha-card.grouped { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(${Math.max(1, Math.ceil(groups.size / 2))}, minmax(0, 1fr)); }
        ha-card.grouped-columns { grid-template-rows: minmax(0, 1fr); }
        .status-column { display: flex; flex-direction: column; gap: 1.5cqh; min-width: 0; min-height: 0; }
        .status-column:only-child { grid-column: 1 / -1; }
        .status-group { display: grid; grid-template-rows: auto minmax(0, 1fr); min-height: 0; min-width: 0; gap: calc(.6 * var(--u)); }
        .status-column > .status-group { flex: 1 1 0; }
        .group-title { font-size: clamp(12px, calc(3.1 * var(--u)), 23px); color: var(--primary-text-color); font-weight: 600; }
        .group-items { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
            grid-template-rows: repeat(var(--rows), minmax(0, 1fr)); gap: calc(.8 * var(--u)); }
        .status-column > .square-group { flex: none; grid-template-rows: auto auto; }
        .square-group .group-items { grid-template-columns: repeat(var(--columns), minmax(0, min(100%, 27cqh / var(--rows))));
            grid-template-rows: repeat(var(--rows), auto); justify-content: center; }
        .square-group .item { aspect-ratio: 1; }
        .grouped .item { min-height: 0; }
        .grouped .item ha-icon:not(.layers) { --mdc-icon-size: clamp(18px, calc(7 * var(--u)), 37px); }
        .grouped .name { font-size: clamp(11px, calc(3.1 * var(--u)), 19px); white-space: normal; text-align: center; }
        .grouped .state { font-size: clamp(11px, calc(3.6 * var(--u)), 25px); }
        .item.printer .state { white-space: normal; text-align: center; font-size: clamp(13px, calc(4 * var(--u)), 27px); }
        .grouped-columns .item:is(.dishwasher, .printer) { gap: clamp(4px, 1cqh, 9px); padding: 5px; }
        .grouped-columns .item:is(.dishwasher, .printer) ha-icon { --mdc-icon-size: clamp(24px, 6.8cqh, 52px); }
        .grouped-columns .item:is(.dishwasher, .printer) .name { order: 1; color: var(--primary-text-color); font-weight: 600; }
        .grouped-columns .item:is(.dishwasher, .printer) .state { order: 2; font-size: clamp(13px, calc(4 * var(--u)), 27px); }
        .grouped-columns .item:is(.dishwasher, .printer) .bar { order: 3; margin-top: 0; }
        ha-card.appliance-tile { padding: 0; gap: 0; }
        .appliance-tile .item { background: transparent; gap: 6px; padding: 7px; }
        .appliance-tile .item ha-icon { --mdc-icon-size: clamp(26px, 29cqw, 48px); }
        .appliance-tile .item .name { order: 1; font-size: clamp(14px, 11cqw, 19px); font-weight: 600; color: var(--primary-text-color); white-space: normal; text-align: center; }
        .appliance-tile .item .state { order: 2; font-size: clamp(12px, 9cqw, 17px); text-overflow: clip; }
        .appliance-tile .item .bar { order: 3; }
        .compact button.dishwasher { display: grid; grid-template-columns: 36px minmax(0, 1fr);
            grid-template-areas: "icon name" "icon state"; grid-template-rows: auto auto;
            align-content: center; justify-items: start; gap: 1px 12px; padding: 0 10px;
            border-radius: var(--ha-card-border-radius, 12px); background: var(--ha-card-background, var(--card-background-color));
            text-align: start; }
        .compact .dishwasher ha-icon { grid-area: icon; justify-self: center; --mdc-icon-size: 25px; }
        .compact .dishwasher .name { grid-area: name; font-size: 14px; font-weight: 600; color: var(--primary-text-color); }
        .compact .dishwasher .state { grid-area: state; text-align: start; font-size: 12px; }
        .compact .dishwasher .state > span:not([hidden]) { display: inline; font-size: inherit; margin: 0; }
        .compact .dishwasher .state > span:not([hidden]) ~ span:not([hidden])::before { content: " · "; }
        @media (prefers-reduced-motion: no-preference) {
          .item.dishwasher.active ha-icon:not(.layers) { animation: dishwasher-wash 5s ease-in-out infinite; }
          .item.printer.printing ha-icon { animation: printer-pass 4.8s ease-in-out infinite; }
          @keyframes dishwasher-wash {
            0%, 14%, 100% { transform: none; }
            5% { transform: translateY(-3px) rotate(-5deg); }
            9% { transform: translateY(-2px) rotate(5deg); }
          }
          @keyframes printer-pass {
            0%, 24%, 100% { transform: none; }
            8% { transform: translateX(4px); }
            16% { transform: translateX(-4px); }
          }
        }
        .item ha-icon.layers { position: absolute; inset-block-start: 7px; inset-inline-end: 8px;
                               --mdc-icon-size: clamp(14px, 2.8cqh, 24px); color: var(--secondary-text-color); }
      </style>
      <ha-card class="${layout}">${markup}</ha-card>`;
    if (this._config.height) this.style.height = this._config.height;
    const titles = [...groups.keys()];
    for (const section of root.querySelectorAll(".status-group")) {
      section.querySelector(".group-title").textContent = titles[Number(section.dataset.groupIndex)] ?? "";
    }
    this._items = [];
    for (const element of root.querySelectorAll(".item")) this._items[Number(element.dataset.item)] = element;
    this._items.forEach((el, i) => {
      const item = this._config.items[i];
      if (!item.history && !item.dishwasher && !item.printer) return;
      const pair = this._pairs.get(item.entity);
      if (pair) {
        el.setAttribute("aria-description", pair.label);
        el.querySelector(".layers").title = pair.label;
      }
      let press;
      el.addEventListener("pointerdown", ({ clientX, clientY }) => { press = { clientX, clientY }; });
      el.addEventListener("click", (event) => {
        // A page swipe can end on the same tile and still produce a mouse click.
        const dragged = event.detail && press && Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 12;
        press = null;
        if (!dragged) this._open(item, el);
      });
    });
  }

  _open(item, trigger) {
    if (item.dishwasher) {
      if (this._dishwasherDialog) return;
      this._dishwasherDialog = openDishwasher({
        getHass: () => this._hass, config: item.dishwasher, lang: this._config.lang, t, trigger,
        closeLabel: this._config.compact || this._config.mode_state === "controls" ? "close_controls" : "close",
        rotationHold: this._config.rotation_hold,
        initial: this._dishwasherRead, load: () => this._loadDishwasher(), energy: this._config.energy,
        onClose: () => { this._dishwasherDialog = null; },
      });
      return;
    }
    if (item.printer) {
      if (this._printerDialog) return;
      this._printerDialog = openPrinter({ getHass: () => this._hass, item, lang: this._config.lang, t, trigger,
        rotationHold: this._config.rotation_hold, energy: this._config.energy,
        onClose: () => { this._printerDialog = null; } });
      return;
    }
    const readings = this._history.map((entry) => ({
      name: entry.name, entity: entry.entity, digits: entry.decimals ?? 0,
      unit: this._hass.states[entry.entity]?.attributes?.unit_of_measurement ?? "",
    }));
    openAirTrend({
      hass: this._hass, lang: this._config.lang, modeEntity: this._config.mode_entity,
      rotationHold: this._config.rotation_hold, tile: readings.find((reading) => reading.entity === item.entity),
      readings, pairs: this._pairs, trigger, t, period: "24h", ranges: POWER_RANGES, energy: this._config.energy,
    });
  }

  _update() {
    this._config.items.forEach((item, i) => {
      const el = this._items[i];
      const s = this._hass.states[item.entity];
      const state = s ? s.state : "unavailable";
      el.querySelector(".name").textContent = item.name;
      const icon = el.querySelector("ha-icon:not(.layers)");
      if (item.printer) {
        const lang = this._config.lang ? { language: this._config.lang } : this._hass;
        const locale = language(lang);
        const { key, remaining, progress, stage, layer } = printerStatus(this._hass, item);
        const printing = key === "running";
        const status = t(lang, `card.printer.${key}`);
        const percent = progress === null ? "" : new Intl.NumberFormat(locale, { style: "percent" }).format(progress / 100);
        const description = percent ? t(lang, "card.printer.tile", { status, time: percent }) : status;
        const step = stage ?? (layer ? t(lang, "card.printer.layer", { current: layer[0], total: layer[1] }) : null);
        liveText(el, printing ? percent : status, step, printing ? remaining : [percent, remaining].filter(Boolean).join(" \u00b7 "),
          printing && Boolean(percent));
        icon.setAttribute("icon", item.icon || "mdi:printer-3d");
        if (printing) el.setAttribute("aria-label", [item.name, description, step, remaining].filter(Boolean).join(" \u00b7 "));
        else el.removeAttribute("aria-label");
        el.classList.toggle("active", printing || key === "prepare");
        el.classList.toggle("printing", printing);
        el.classList.toggle("paused", key === "pause");
        el.classList.toggle("lit", progress != null);
        el.querySelector(".bar > div").style.width = `${progress ?? 0}%`;
        return;
      }
      if (item.dishwasher) {
        const config = item.dishwasher;
        const lang = this._config.lang ? { language: this._config.lang } : this._hass;
        const running = state === (config.running_state || "in_use");
        const paused = state === "pause";
        const live = this._hass.states[config.claimable];
        const current = !running && live?.state === "on" && !live.attributes?.current_claimers?.length;
        const older = this._dishwasherRead &&
          pendingDishwasherCycles(this._hass, config, this._dishwasherRead.cycles).older.length > 0;
        const needsAction = Boolean(current || older);
        const time = running || paused ? remainingTime(this._hass.states[config.remaining], language(lang)) : null;
        const key = running ? (time ? "running_with_remaining" : "running") :
          current ? "who" : older ? "needs_history" :
            live?.state === "on" || state === "program_ended" ? "finished" :
              ["unavailable", "unknown"].includes(state) ? "unavailable" : "idle";
        const history = this._dishwasherRead?.cycles;
        const resolved = !needsAction && !running && !paused && live?.state === "off" && key !== "unavailable";
        const summary = resolved && (history?.[0]?.status === "empty"
          ? t(lang, "card.dishwasher.empty_cycle") : dishwasherSummary(this._hass, history, new Date()));
        const description = summary || t(lang, `card.dishwasher.${key}`, { time });
        const progress = running || paused ? cycleProgress(this._hass, config) : null;
        const percent = progress === null ? "" : new Intl.NumberFormat(language(lang), { style: "percent" }).format(progress / 100);
        const phaseReading = this._hass.states[config.phase];
        const phase = running || paused ? (["not_running", "finished"].includes(phaseReading?.state) ? null
          : stateWords(this._hass, phaseReading)) : null;
        if (paused) liveText(el, t(lang, "card.dishwasher.paused"), phase, [percent, time].filter(Boolean).join(" \u00b7 "));
        else if (running) liveText(el, percent, phase, time, Boolean(percent));
        else liveText(el, description);
        if (running) el.setAttribute("aria-label", `${item.name} · ${description}`);
        else el.removeAttribute("aria-label");
        if (running && older) el.setAttribute("aria-description", t(lang, "card.dishwasher.needs_history"));
        else el.removeAttribute("aria-description");
        el.classList.toggle("active", running);
        el.classList.toggle("paused", paused);
        el.classList.toggle("lit", progress !== null);
        el.querySelector(".bar > div").style.width = `${progress ?? 0}%`;
        el.classList.toggle("needs-action", needsAction);
        icon.setAttribute("icon", needsAction && !running ? "mdi:dishwasher-alert" : "mdi:dishwasher");
        return;
      }
      if (item.kind === "light") {
        // A light: crossed-out bulb when off, a lit bulb with the brightness when on.
        const on = state === "on";
        const pct = on ? Math.round(((s && s.attributes.brightness) || 255) / 255 * 100) : 0;
        icon.setAttribute("icon", on ? "mdi:lightbulb-on" : "mdi:lightbulb-off-outline");
        // Off: the crossed-out bulb says it all, no text (a label in `states` would still show).
        el.querySelector(".state").textContent = on ? `${pct} %` : (item.states && item.states["off"]) || (state === "off" ? "" : stateLabel(this._hass, state));
        el.querySelector(".bar > div").style.width = `${pct}%`;
        el.classList.toggle("active", on);
        el.classList.toggle("lit", on);
        el.classList.remove("numeric");
        return;
      }
      icon.setAttribute("icon", item.icon || (s && s.attributes.icon) || "mdi:circle-outline");
      const n = parseFloat(state);
      const numeric = Number.isFinite(n) && !/^(on|off|open|closed)$/.test(state) && item.decimals !== undefined;
      let text;
      if (numeric) {
        text = `${n.toFixed(item.decimals)} ${(s && s.attributes.unit_of_measurement) || ""}`.trim();
      } else {
        const map = item.states || {};
        const key = state === "on" && map[true] !== undefined ? true : state === "off" && map[false] !== undefined ? false : state;
        text = map[key] || stateLabel(this._hass, state);
      }
      el.querySelector(".state").textContent = text;
      const active = (item.active || DEFAULT_ACTIVE).includes(state);
      el.classList.toggle("active", active && !numeric);
      el.classList.toggle("numeric", numeric);
    });
  }

  _prefetchDishwasher() {
    const config = this._dishwasher;
    if (!config || !this._hass.callWS || !this._hass.states[config.cycles]) return;
    const source = this._hass.states[config.cycles];
    const open = this._hass.states[config.claimable];
    const key = [source.state, source.last_updated, open?.state, open?.last_updated].join("|");
    if (key === this._dishwasherKey) return;
    this._dishwasherKey = key;
    this._loadDishwasher().then((fresh) => {
      if (this._dishwasherRead === fresh) this._dishwasherDialog?.update(fresh);
    }).catch(() => {
      if (this._dishwasherKey !== key) return;
      this._dishwasherKey = null;
      this._dishwasherDialog?.unavailable();
    });
  }

  _loadDishwasher() {
    const snapshot = async () => {
      const entry = this._dishwasherRead?.entry ?? await readDishwasherEntry(this._hass, this._dishwasher);
      return { entry, cycles: await readDishwasherCycles(this._hass, entry) };
    };
    const load = snapshot().then((result) => {
      if (this._dishwasherLoad !== load) return this._dishwasherLoad ?? result;
      this._dishwasherRead = result;
      this._update();
      return result;
    }, (error) => {
      if (this._dishwasherLoad && this._dishwasherLoad !== load) return this._dishwasherLoad;
      throw error;
    });
    this._dishwasherLoad = load;
    return load;
  }
}

customElements.define("status-card", StatusCard);
