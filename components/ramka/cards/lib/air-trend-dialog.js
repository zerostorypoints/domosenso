import { formatDate, language } from "./i18n.js";
import { airHistory, airPlot, EVENT_RANGES, PLOT_HEIGHT, PLOT_WIDTH, timePosition } from "./air-trend-data.js";

const TICKS = [0, .25, .5, .75, 1];
const IDLE_MS = 45_000;

const MARKUP = `
  <style>
    dialog { box-sizing: border-box; width: min(840px, calc(100vw - 24px)); max-height: calc(100dvh - 24px);
      padding: 0; border: 1px solid var(--divider-color, #777); border-radius: 18px;
      color: var(--primary-text-color, #eee); background: var(--card-background-color, #242424);
      font: 16px var(--paper-font-body1_-_font-family, system-ui); }
    dialog::backdrop { background: rgb(0 0 0 / .66); }
    .body { padding: clamp(12px, 2vw, 24px); }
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
    .period { display: flex; gap: 8px; margin: 10px 0 14px; }
    .chart, .track, .time { margin-inline-start: 42px; }
    .chart { height: clamp(115px, 27dvh, 220px); position: relative; }
    .chart svg { display: block; position: relative; width: 100%; height: 100%; overflow: visible; }
    .chart svg[hidden] { display: none; }
    .chart-message { position: absolute; inset: 0; display: grid; place-content: center; margin: 0; text-align: center; }
    .chart-message[hidden], [hidden].track, [hidden].ticks, [hidden].events, [hidden].time { display: none; }
    .grid { stroke: var(--divider-color, #777); fill: none; opacity: .68; }
    .line { stroke: var(--primary-color, #42b9e5); stroke-width: 3; stroke-linecap: round; fill: none; }
    .ticks { position: absolute; inset: -.55em calc(100% + 7px) -.55em auto; display: flex; flex-direction: column;
      justify-content: space-between; font-size: 13px; text-align: right; }
    .bands { position: absolute; inset: 0; }
    .bands span, .track span { position: absolute; inset-block: 0; }
    .track { margin-top: 12px; height: 16px; position: relative; overflow: hidden; border-radius: 5px; }
    .time { position: relative; min-height: 1.3em; margin-top: 5px; font-size: 13px; }
    .time span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
    .time span:first-child { transform: none; }
    .time span:last-child { transform: translateX(-100%); }
    .events h3 { margin: 12px 0 7px; font-size: 16px; }
    ul { display: grid; gap: 4px 20px; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr));
      list-style: none; margin: 0; padding: 0; }
    li { display: grid; grid-template-columns: 12px auto 1fr; gap: 6px; align-items: baseline; font-size: 13px; }
    li span:first-child { width: 12px; height: 10px; border-radius: 2px; }
    li span:last-child { text-align: end; color: var(--secondary-text-color, inherit); }
    [data-state="open"] { background: rgb(30 187 126 / .28); border-top: 2px solid #1ebb7e; }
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
      <div class="period" role="group"></div>
      <div class="chart">
        <div class="bands" aria-hidden="true"></div><div class="ticks" aria-hidden="true" hidden></div>
        <svg viewBox="0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}" preserveAspectRatio="none" aria-hidden="true" hidden>
          <path class="grid" vector-effect="non-scaling-stroke"></path>
          <path class="line" vector-effect="non-scaling-stroke"></path>
        </svg>
        <p class="chart-message" role="status"></p>
      </div>
      <div class="track" aria-hidden="true" hidden></div>
      <div class="time" hidden></div>
      <section class="events" hidden><h3></h3><ul></ul></section>
    </div>
  </dialog>`;

function span(text, state) {
  const node = document.createElement("span");
  if (text) node.textContent = text;
  if (state) node.dataset.state = state;
  return node;
}

class RamkaAirTrend extends HTMLElement {
  disconnectedCallback() {
    clearTimeout(this._idleTimer);
    window.removeEventListener("location-changed", this._closeForNavigation);
    window.removeEventListener("popstate", this._closeForNavigation);
  }

  open({ hass, lang, tile, title, readings, pairs, trigger, t }) {
    this.toggleAttribute("data-own-tap", true);
    this.toggleAttribute("data-own-swipe", true);
    const theme = getComputedStyle(trigger);
    for (const name of ["--primary-text-color", "--secondary-text-color", "--primary-color",
      "--card-background-color", "--secondary-background-color", "--divider-color"]) {
      const value = theme.getPropertyValue(name);
      if (value) this.style.setProperty(name, value);
    }
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = MARKUP;
    const get = (selector) => root.querySelector(selector);
    const dialog = get("dialog");
    const locale = lang ? { language: lang } : hass;
    const label = (key, vars) => t(locale, `card.air.trend.${key}`, vars);
    const time = (timestamp, exact = false) => formatDate(locale, new Date(timestamp),
      { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(exact && { second: "2-digit" }) });
    const close = (restoreFocus = true) => {
      if (dialog.open) dialog.close?.();
      this.remove();
      if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    const renewIdle = () => {
      if (!this.isConnected) return;
      clearTimeout(this._idleTimer);
      this._idleTimer = setTimeout(close, IDLE_MS);
    };
    for (const type of ["click", "pointerdown", "keydown"]) dialog.addEventListener(type, renewIdle);
    get(".close").textContent = label("close");
    get(".close").addEventListener("click", () => close());
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
    get(".period").setAttribute("aria-label", label("period"));
    get(".readings").setAttribute("aria-label", label("measurements"));

    const draw = ({ points, intervals }, start, end, pair) => {
      const plot = airPlot(points, start, end);
      const svg = get("svg");
      const ticks = get(".ticks");
      svg.toggleAttribute("hidden", !plot);
      ticks.hidden = !plot;
      if (plot) {
        const format = new Intl.NumberFormat(language(locale), { maximumFractionDigits: plot.ceiling - plot.floor < 4 ? 1 : 0 });
        get(".line").setAttribute("d", plot.path);
        get(".grid").setAttribute("d", TICKS.map((f) => `M0 ${f * PLOT_HEIGHT}H${PLOT_WIDTH} M${f * PLOT_WIDTH} 0V${PLOT_HEIGHT}`).join(" "));
        ticks.replaceChildren(...TICKS.map((f) => span(format.format(plot.ceiling - f * (plot.ceiling - plot.floor)))));
      }
      get(".chart-message").hidden = Boolean(plot);
      get(".chart-message").textContent = plot ? "" : label("empty");
      get(".time").replaceChildren(...TICKS.map((f) => {
        const node = span(time(start + f * (end - start)));
        node.style.left = `${f * 100}%`;
        return node;
      }));
      get(".time").hidden = false;
      if (!pair) return;
      get(".events h3").textContent = pair.label;
      const track = get(".track");
      track.hidden = pair.display !== "track";
      const bands = pair.display === "track" ? intervals : intervals.filter(({ state }) => state !== "closed");
      const segment = ({ state, from, to }) => {
        const node = span("", state);
        node.style.left = `${100 * timePosition(from, start, end)}%`;
        node.style.width = `${100 * (to - from) / (end - start)}%`;
        return node;
      };
      (track.hidden ? get(".bands") : track).replaceChildren(...bands.map(segment));
      get("ul").replaceChildren(...pair.states.map((state) => {
        const row = document.createElement("li");
        const swatch = span("", state);
        swatch.setAttribute("aria-hidden", "true");
        const ranges = intervals.filter((entry) => entry.state === state).map(({ from, to }) => {
          const exact = to - from < 60000;
          const first = time(from, exact);
          const last = time(to, exact);
          return first === last ? first : `${first}–${last}`;
        });
        row.append(swatch, span(label(`state.${state}`)), span(ranges.join(" · ")));
        return row;
      }));
      get(".events").hidden = false;
    };

    let sequence = 0;
    let selected = tile;
    let period = "4h";
    const readingButtons = readings.map((reading) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.reading = reading.entity;
      const name = span(reading.name);
      name.className = "reading-name";
      const digits = reading.digits ?? 0;
      const format = new Intl.NumberFormat(language(locale), { minimumFractionDigits: digits, maximumFractionDigits: digits });
      const value = format.format(parseFloat(hass.states[reading.entity].state));
      const readingValue = span([value, reading.unit].filter(Boolean).join(" "));
      readingValue.className = "reading-value";
      button.append(name, readingValue);
      button.addEventListener("click", () => {
        if (selected === reading) return;
        selected = reading;
        load(period);
      });
      return button;
    });
    const buttons = Object.keys(EVENT_RANGES).map((range) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.hours = range.slice(0, -1);
      button.textContent = label("hours", { hours: button.dataset.hours });
      button.addEventListener("click", () => { if (button.getAttribute("aria-pressed") !== "true") load(range); });
      return button;
    });
    const load = async (range) => {
      period = range;
      const reading = selected;
      const pair = pairs.get(reading.entity);
      const request = ++sequence;
      get("h2").textContent = [reading.name, reading.unit, title].filter(Boolean).join(" · ");
      for (const button of readingButtons) button.setAttribute("aria-pressed", String(button.dataset.reading === reading.entity));
      for (const button of buttons) button.setAttribute("aria-pressed", String(`${button.dataset.hours}h` === range));
      get(".chart-message").hidden = false;
      get(".chart-message").textContent = label("loading");
      get("svg").setAttribute("hidden", "");
      get(".ticks").hidden = true;
      get(".bands").replaceChildren();
      get(".track").hidden = get(".events").hidden = get(".time").hidden = true;
      const end = Date.now();
      const start = end - EVENT_RANGES[range];
      try {
        const history = await airHistory(hass, reading.entity, pair, start, end);
        if (this.isConnected && request === sequence) draw(history, start, end, pair);
      } catch {
        if (this.isConnected && request === sequence) get(".chart-message").textContent = label("error");
      }
    };

    get(".readings").append(...readingButtons);
    get(".period").append(...buttons);
    this._closeForNavigation = () => close(false);
    window.addEventListener("location-changed", this._closeForNavigation);
    window.addEventListener("popstate", this._closeForNavigation);
    document.body.append(this);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    renewIdle();
    load("4h");
  }
}

customElements.define("ramka-air-trend", RamkaAirTrend);

export function openAirTrend(options) {
  if (!document.body.querySelector("ramka-air-trend")) document.createElement("ramka-air-trend").open(options);
}
