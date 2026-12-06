import { formatDate, language } from "./i18n.js";
import { airEventState, airPlot, EVENT_RANGES, PLOT_HEIGHT, PLOT_WIDTH, timePosition, trendHistory } from "./air-trend-data.js";
import { formatCost, formatEnergy, meterForPower, meterRange, readMeters, readPrice } from "./energy-cost.js";

const TICKS = [0, .25, .5, .75, 1];
const IDLE_MS = 45_000;
const DAY_MS = 24 * 3600 * 1000;
const HOLD_REFRESH_MS = 15_000;
// A close followed by a new chart must release the previous hold before starting another.
let rotationRequests = Promise.resolve();

function queueRotationRequest(request, onError = () => {}) {
  rotationRequests = rotationRequests.then(request).catch(onError);
}

const MARKUP = `
  <style>
    dialog { position: fixed; inset: 0; box-sizing: border-box; width: 100%; height: 100%;
      max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overscroll-behavior: contain;
      color: var(--primary-text-color, #eee); background: var(--card-background-color, #242424);
      font: 16px var(--paper-font-body1_-_font-family, system-ui); }
    dialog::backdrop { background-color: var(--primary-background-color, #151515); }
    .body { display: flex; flex-direction: column; box-sizing: border-box; min-height: 100%; padding: clamp(12px, 2vw, 24px); }
    .body > :not(.chart) { flex: none; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    h2 { margin: 0; font-size: clamp(20px, 3vw, 32px); }
    button { min-height: 44px; min-width: 44px; padding: 0 13px; border: 1px solid var(--divider-color, #777);
      border-radius: 8px; color: inherit; background: transparent; font: inherit; cursor: pointer; }
    button[aria-pressed="true"] { border-color: var(--primary-color, #42b9e5); background: var(--secondary-background-color, #444); }
    button:focus-visible { outline: 2px solid var(--primary-color, #42b9e5); outline-offset: 2px; }
    .readings { display: grid; grid-template-columns: repeat(auto-fit, minmax(116px, 1fr)); gap: 8px; margin-top: 14px; }
    .readings button { display: grid; gap: 3px; padding: 7px 9px; text-align: start; min-width: 0; }
    .reading-name { font-size: 13px; color: var(--secondary-text-color, inherit); }
    .reading-value { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .plot-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px;
      margin: 10px 0 14px; }
    .period, .track-key { display: flex; gap: 8px; align-items: center; }
    .track-key { flex-wrap: wrap; }
    .track-key[hidden] { display: none; }
    .track-name { font-weight: 600; }
    .track-state { color: var(--secondary-text-color, inherit); }
    .track-swatch { width: 12px; height: 12px; border-radius: 3px; border: 1px solid var(--divider-color, #777); }
    .range-energy { margin: -4px 0 12px; font-variant-numeric: tabular-nums; }
    .range-energy[hidden], .range-note[hidden] { display: none; }
    .range-note { display: block; font-size: 13px; color: var(--secondary-text-color, inherit); }
    .chart, .track, .time { margin-inline-start: 52px; }
    .chart { flex: 1; min-height: 115px; position: relative; }
    .chart svg { display: block; position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
    .chart svg[hidden] { display: none; }
    .chart-message { position: absolute; inset: 0; display: grid; place-content: center; margin: 0; text-align: center; pointer-events: none; }
    .chart-message[hidden], [hidden].track, [hidden].ticks, [hidden].time { display: none; }
    .grid { stroke: var(--divider-color, #777); fill: none; opacity: .68; }
    .line { stroke: var(--primary-color, #42b9e5); stroke-width: 3; stroke-linecap: round; fill: none; }
    .ticks { position: absolute; inset: -.55em calc(100% + 7px) -.55em auto; display: flex; flex-direction: column;
      justify-content: space-between; font-size: 13px; text-align: right; }
    .bands { position: absolute; inset: 0; }
    button.segment { position: absolute; inset-block: 0; min-width: 0; min-height: 0; padding: 0; border: 0; border-radius: 0; }
    .bands [data-state="closed"] { background: transparent; }
    .segment:focus-visible { outline-offset: -2px; }
    .track { margin-top: 12px; height: 16px; position: relative; overflow: hidden; border-radius: 5px; }
    .time { position: relative; min-height: 1.3em; margin-top: 5px; font-size: 13px; }
    .time.spans-days { min-height: 2.5em; }
    .time span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
    .time span:first-child { transform: none; }
    .time span:last-child { transform: translateX(-100%); }
    .time small { display: block; }
    .event-detail { position: absolute; z-index: 2; inset-inline-start: 8px; inset-block-end: 8px;
      width: fit-content; max-width: calc(100% - 16px); box-sizing: border-box; padding: 4px;
      border: 1px solid var(--divider-color, #777); border-radius: 8px; font-size: 13px;
      background: var(--card-background-color, #242424); }
    .event-detail:not([hidden]) { display: flex; gap: 8px; align-items: center; }
    .event-detail button { font-size: 18px; }
    .bands [data-state="open"] { background: rgb(30 187 126 / .28); border-top: 2px solid #1ebb7e; }
    [data-state="closed"], [data-state="idle"] { background: var(--secondary-background-color, #555); }
    [data-state="preparing"] { background: #2398c3; }
    [data-state="printing"] { background: #efa617; }
    [data-state="paused"] { background: #ac8bdf; }
    .track [data-state="paused"] { min-width: 2px; z-index: 1; }
    [data-state="gap"] { background: repeating-linear-gradient(135deg, transparent 0 4px, rgb(128 128 128 / .48) 4px 5px); }
  </style>
  <dialog aria-labelledby="air-trend-title">
    <div class="body">
      <header><h2 id="air-trend-title"></h2><button class="close" type="button" autofocus></button></header>
      <div class="readings" role="group"></div>
      <div class="plot-toolbar">
        <div class="period" role="group"></div>
        <div class="track-key" hidden>
          <span class="track-name"></span><span class="track-swatch" aria-hidden="true"></span><span class="track-state"></span>
        </div>
      </div>
      <div class="chart">
        <div class="bands" role="group" hidden></div><div class="ticks" aria-hidden="true" hidden></div>
        <svg viewBox="0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}" preserveAspectRatio="none" role="img" hidden>
          <path class="grid" vector-effect="non-scaling-stroke"></path>
          <path class="line" vector-effect="non-scaling-stroke"></path>
        </svg>
        <p class="chart-message" role="status"></p>
        <div class="event-detail" hidden>
          <button class="previous" type="button">‹</button><output></output><button class="next" type="button">›</button>
        </div>
      </div>
      <div class="track" role="group" hidden></div>
      <div class="time" hidden></div>
    </div>
  </dialog>`;

function span(text) {
  const node = document.createElement("span");
  node.textContent = text;
  return node;
}

class RamkaAirTrend extends HTMLElement {
  disconnectedCallback() {
    clearTimeout(this._idleTimer);
    this._releaseRotation?.();
    this._releaseConnection?.();
    this._entitySubscription?.then((unsubscribe) => unsubscribe()).catch(() => {});
    window.removeEventListener("location-changed", this._closeForNavigation);
    window.removeEventListener("popstate", this._closeForNavigation);
  }

  // `ranges` (a power meter's chart, SPEC-066): the range buttons, by default the air ranges.
  // `energy` (the home's energy section, may be null): passing it, even empty, asks for the
  // energy and cost of the visible range above the chart when a power reading has a meter.
  open(options) {
    const { hass, lang, tile, title, modeEntity, rotationHold, readings, pairs, trigger, t, period: initial = "4h" } = options;
    const ranges = options.ranges ?? EVENT_RANGES;
    const withEnergy = Object.hasOwn(options, "energy");
    this.toggleAttribute("data-own-tap", true);
    this.toggleAttribute("data-own-swipe", true);
    const theme = getComputedStyle(trigger);
    for (const name of ["--primary-text-color", "--secondary-text-color", "--primary-color",
      "--card-background-color", "--primary-background-color", "--secondary-background-color", "--divider-color"]) {
      const value = theme.getPropertyValue(name);
      if (value) this.style.setProperty(name, value);
    }
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = MARKUP;
    const get = (selector) => root.querySelector(selector);
    const dialog = get("dialog");
    const locale = lang ? { language: lang } : hass;
    const label = (key, vars) => t(locale, `card.air.trend.${key}`, vars);
    const timeZone = hass.locale?.time_zone === "server" ? hass.config?.time_zone : undefined;
    const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "shortOffset" });
    const date = (timestamp) => formatDate(locale, new Date(timestamp), { day: "numeric", month: "short", timeZone });
    const time = (timestamp, exact = false, showOffset = false) => formatDate(locale, new Date(timestamp), {
      hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone,
      ...(exact && { second: "2-digit" }), ...(showOffset && { timeZoneName: "shortOffset" }),
    });
    const zoneAt = (timestamp) => offset.formatToParts(timestamp).find(({ type }) => type === "timeZoneName")?.value;
    const close = (restoreFocus = true) => {
      if (dialog.open) dialog.close?.();
      this.remove();
      if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    const renewRotation = () => {
      if (!rotationHold || !hass.callService) return;
      const now = Date.now();
      if (this._holdRenewedAt != null && now - this._holdRenewedAt < HOLD_REFRESH_MS) return;
      const { start, timer, room } = rotationHold;
      if (this._holdRenewedAt == null) {
        this._releaseRotation = () => queueRotationRequest(() => hass.callService("timer", "cancel", { entity_id: timer }));
      }
      queueRotationRequest(() => hass.callService("script", start.slice("script.".length), room == null ? {} : { room }),
        () => close(false));
      this._holdRenewedAt = now;
    };
    const renewIdle = () => {
      if (!this.isConnected) return;
      clearTimeout(this._idleTimer);
      this._idleTimer = setTimeout(close, IDLE_MS);
      renewRotation();
    };
    for (const type of ["click", "pointerdown", "keydown"]) dialog.addEventListener(type, renewIdle);
    get(".close").textContent = label("close");
    get(".close").addEventListener("click", () => close());
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    get(".period").setAttribute("aria-label", label("period"));
    get(".readings").setAttribute("aria-label", label("measurements"));

    const eventDetail = get(".event-detail");
    const previousEvent = get(".previous");
    const nextEvent = get(".next");
    const eventText = get(".event-detail output");
    const trackKey = get(".track-key");
    const trackName = get(".track-name");
    const trackSwatch = get(".track-swatch");
    const trackState = get(".track-state");
    const trackSources = [...new Set([...pairs.values()].flatMap((pair) => pair?.display === "track" ? pair.sources : []))];
    const trackStates = new Map(trackSources.map((id) => [id, hass.states[id]?.state]));
    const updateTrackKey = (pair) => {
      trackKey.hidden = pair?.display !== "track";
      if (trackKey.hidden) return;
      const state = airEventState(pair, (id) => trackStates.get(id));
      trackName.textContent = pair.label;
      trackSwatch.dataset.state = state;
      trackState.textContent = label(`state.${state}`);
    };
    let eventLabels = [];
    let eventIndex = 0;
    const showEvent = (index) => {
      if (!eventLabels[index]) return;
      eventIndex = index;
      eventText.textContent = eventLabels[index];
      previousEvent.disabled = index === 0;
      nextEvent.disabled = index === eventLabels.length - 1;
      eventDetail.hidden = false;
    };
    previousEvent.setAttribute("aria-label", label("previous_event"));
    nextEvent.setAttribute("aria-label", label("next_event"));
    previousEvent.addEventListener("click", () => showEvent(eventIndex - 1));
    nextEvent.addEventListener("click", () => showEvent(eventIndex + 1));
    const draw = ({ points, intervals }, start, end, reading, pair) => {
      const plot = airPlot(points, start, end);
      const svg = get("svg");
      const ticks = get(".ticks");
      svg.toggleAttribute("hidden", !plot);
      ticks.hidden = !plot;
      if (plot) {
        const format = new Intl.NumberFormat(language(locale), { maximumFractionDigits: plot.ceiling - plot.floor < 4 ? 1 : 0 });
        const value = (n) => [format.format(n), reading.unit].filter(Boolean).join(" ");
        svg.setAttribute("aria-label", label(plot.hasGaps ? "range_with_gaps" : "range", {
          name: reading.name, min: value(plot.min), max: value(plot.max),
        }));
        get(".line").setAttribute("d", plot.path);
        get(".grid").setAttribute("d", TICKS.map((f) => `M0 ${f * PLOT_HEIGHT}H${PLOT_WIDTH} M${f * PLOT_WIDTH} 0V${PLOT_HEIGHT}`).join(" "));
        ticks.replaceChildren(...TICKS.map((f) => span(format.format(plot.ceiling - f * (plot.ceiling - plot.floor)))));
      }
      get(".chart-message").hidden = Boolean(plot);
      get(".chart-message").textContent = plot ? "" : label("empty");
      const times = get(".time");
      // Over several days (the 7- and 30-day power ranges) every tick is a date.
      const manyDays = end - start > 2 * DAY_MS;
      const spansDays = !manyDays && date(start) !== date(end);
      times.classList.toggle("spans-days", spansDays);
      times.replaceChildren(...TICKS.map((f) => {
        const timestamp = start + f * (end - start);
        const node = span(manyDays ? date(timestamp) : time(timestamp));
        if (spansDays && (f === 0 || f === 1)) {
          const day = document.createElement("small");
          day.textContent = date(timestamp);
          node.append(day);
        }
        node.style.left = `${f * 100}%`;
        return node;
      }));
      times.hidden = false;
      if (!pair) return;
      const isTrack = pair.display === "track";
      const timeline = get(isTrack ? ".track" : ".bands");
      timeline.setAttribute("aria-label", pair.label);
      timeline.hidden = !intervals.length;
      eventLabels = [];
      timeline.replaceChildren(...intervals.map(({ state, from, to }, index) => {
        const node = document.createElement("button");
        node.type = "button";
        node.className = "segment";
        node.dataset.state = state;
        node.style.left = `${100 * timePosition(from, start, end)}%`;
        node.style.width = `${100 * (to - from) / (end - start)}%`;
        const exact = to - from < 60000;
        const crossesDay = date(from) !== date(to);
        const changesZone = zoneAt(from) !== zoneAt(to);
        const stamp = (at) => [crossesDay && date(at), time(at, exact, changesZone)].filter(Boolean).join(" ");
        const first = stamp(from);
        const last = stamp(to);
        const range = first === last ? first : `${first}–${last}`;
        node.title = `${label(`state.${state}`)} · ${range}`;
        node.setAttribute("aria-label", node.title);
        eventLabels.push(`${pair.label} · ${node.title}`);
        const describe = () => showEvent(index);
        node.addEventListener("focus", describe);
        node.addEventListener("click", describe);
        return node;
      }));
    };

    let sequence = 0;
    let selected = tile;
    let period = Object.hasOwn(ranges, initial) ? initial : "4h";
    const readingButtons = readings.map((reading) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.reading = reading.entity;
      const name = span(reading.name);
      name.className = "reading-name";
      const digits = reading.digits ?? 0;
      const format = new Intl.NumberFormat(language(locale), { minimumFractionDigits: digits, maximumFractionDigits: digits });
      const number = parseFloat(hass.states[reading.entity]?.state);
      // A meter can be off the network while its history is still worth a look.
      const readingValue = span(Number.isFinite(number)
        ? [format.format(number), reading.unit].filter(Boolean).join(" ") : t(locale, "card.common.noValue"));
      readingValue.className = "reading-value";
      button.append(name, readingValue);
      button.addEventListener("click", () => {
        if (selected === reading) return;
        selected = reading;
        load(period);
      });
      return button;
    });
    const buttons = Object.keys(ranges).map((range) => {
      const button = document.createElement("button");
      button.type = "button";
      const count = range.slice(0, -1);
      if (range.endsWith("d")) {
        button.dataset.days = count;
        button.textContent = t(locale, "card.trend.days", { days: count });
      } else {
        button.dataset.hours = count;
        button.textContent = label("hours", { hours: count });
      }
      button.addEventListener("click", () => { if (button.getAttribute("aria-pressed") !== "true") load(range); });
      return [range, button];
    });

    // The meters and the price are read once per chart; the range's energy on every load.
    let rangeEnergy = null;
    let energySources = null;
    const isPower = (reading) => hass.states[reading.entity]?.attributes?.device_class === "power"
      || reading.unit === "W" || reading.unit === "kW";
    const showEnergy = async (reading, start, end, request) => {
      rangeEnergy?.setAttribute("hidden", "");
      // Without a device on the power entity Energy preferences stay unread (a power entity
      // without a device matches only through stat_rate, which this skips).
      if (!withEnergy || !isPower(reading) || !hass.entities?.[reading.entity]?.device_id) return;
      try {
        // A failed preferences read (null) is no meter here; it is asked again on the next chart.
        energySources ??= readMeters(hass).then(async (meters) => ({ meters, price: meters?.length
          ? await readPrice(hass, options.energy, hass.config?.currency) : null }));
        const { meters, price } = await energySources;
        const meter = meterForPower(hass, meters, reading.entity);
        if (!meter) return;
        const result = await meterRange(hass, meter, price, start, end);
        if (!result || !this.isConnected || request !== sequence) return;
        const energy = formatEnergy(locale, result.kwh);
        const cost = formatCost(locale, result.cost, result.currency);
        if (!energy) return;
        const text = cost
          ? t(locale, "card.energy.range", { energy, cost: `${result.unpricedKwh > 0 ? "\u2248 " : ""}${cost}` })
          : t(locale, "card.energy.rangeEnergy", { energy });
        if (!rangeEnergy) {
          rangeEnergy = document.createElement("p");
          rangeEnergy.className = "range-energy";
          const total = document.createElement("span");
          total.className = "range-total";
          const note = document.createElement("span");
          note.className = "range-note";
          rangeEnergy.append(total, note);
          get(".chart").before(rangeEnergy);
        }
        rangeEnergy.querySelector(".range-total").textContent = text;
        // A meter without any price (no home price entity, no single grid price): say so below.
        const note = rangeEnergy.querySelector(".range-note");
        note.textContent = price ? "" : t(locale, "card.energy.noPrice");
        note.hidden = Boolean(price);
        rangeEnergy.hidden = false;
      } catch {
        // No header when the energy cannot be read; the chart stays as it is.
      }
    };
    const load = async (range) => {
      period = range;
      const reading = selected;
      const pair = pairs.get(reading.entity);
      const request = ++sequence;
      get("h2").textContent = [reading.name, reading.unit, title].filter(Boolean).join(" · ");
      updateTrackKey(pair);
      for (const button of readingButtons) button.setAttribute("aria-pressed", String(button.dataset.reading === reading.entity));
      for (const [key, button] of buttons) button.setAttribute("aria-pressed", String(key === range));
      get(".chart-message").hidden = false;
      get(".chart-message").textContent = label("loading");
      get("svg").setAttribute("hidden", "");
      get(".ticks").hidden = true;
      get(".bands").replaceChildren();
      get(".bands").hidden = get(".track").hidden = get(".time").hidden = true;
      eventDetail.hidden = true;
      eventLabels = [];
      const end = Date.now();
      const start = end - ranges[range];
      showEnergy(reading, start, end, request);
      try {
        const history = await trendHistory(hass, reading.entity, pair, start, end);
        if (this.isConnected && request === sequence) draw(history, start, end, reading, pair);
      } catch {
        if (this.isConnected && request === sequence) get(".chart-message").textContent = label("error");
      }
    };

    get(".readings").append(...readingButtons);
    get(".period").append(...buttons.map(([, button]) => button));
    this._closeForNavigation = () => close(false);
    window.addEventListener("location-changed", this._closeForNavigation);
    window.addEventListener("popstate", this._closeForNavigation);
    document.body.append(this);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    const music = rotationHold?.music;
    const entityIds = [...new Set([modeEntity, music, ...trackSources].filter(Boolean))];
    const connection = hass.connection;
    if (entityIds.length && connection?.subscribeMessage) {
      const closeOnDisconnect = () => close(false);
      connection.addEventListener?.("disconnected", closeOnDisconnect);
      this._releaseConnection = () => connection.removeEventListener?.("disconnected", closeOnDisconnect);
      const subscription = connection.subscribeMessage(({ a, c, r }) => {
        const stateOf = (id) => a?.[id]?.s ?? c?.[id]?.["+"]?.s;
        const removed = (id) => r?.includes(id);
        const mode = stateOf(modeEntity);
        const musicState = stateOf(music);
        if ((modeEntity && ((mode != null && mode !== "ambient") || removed(modeEntity))) ||
            (music && ((musicState != null && musicState !== "off") || removed(music)))) {
          close(false);
          return;
        }
        for (const id of trackSources) {
          const current = stateOf(id);
          if (current != null) trackStates.set(id, current);
          else if (removed(id)) trackStates.delete(id);
        }
        updateTrackKey(pairs.get(selected.entity));
      }, { type: "subscribe_entities", entity_ids: entityIds });
      if (this.isConnected) {
        this._entitySubscription = subscription;
        subscription.catch(() => {});
      } else subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    }
    if (!this.isConnected) return;
    renewIdle();
    load(period);
  }
}

customElements.define("ramka-air-trend", RamkaAirTrend);

export function openAirTrend(options) {
  if (!document.body.querySelector("ramka-air-trend")) document.createElement("ramka-air-trend").open(options);
}
