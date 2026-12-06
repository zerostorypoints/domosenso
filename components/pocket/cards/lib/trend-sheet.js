// The trend sheet's content (mockup rooms.html screen 3), shown by the shell's sheet (lib/sheet.js)
// for ctx.openSheet({kind: "trend", ...}): one reading of one area over 24 h, 7 d or 30 d.
//
//   trendSpec(ctx, area, reading) -> spec | null    what a page passes to ctx.openSheet for an
//       area's reading (lib/areas.js area; reading temperature, humidity, score, co2, pm2_5, voc,
//       nox): the entity, the title and the area's name, the comfort band and the level limits
//       (climate-air's helper ids, read at run time); null when the area names no entity for it
//   readingSpec(ctx, area, reading, entity) -> spec | null   the same for any entity measuring
//       that reading in the area (a sibling of another reading on the same sensor, lib/measurements.js)
//   READING_ORDER                     the readings in the Ramka's order
//   render(ctx, spec) -> HTMLElement,  update(el, ctx)   on the page contract (pages/index.js)
//
// spec = {kind: "trend", entity, title, subtitle?, reading?, digits?, timeline?, area?, range? (the period
//         shown first, 24h by default),
//         band?: {low?, high?},                   helper ids: the shaded comfort band (a missing
//                                                 side runs to the chart's edge)
//         level?: {kind: "range", low, high} | {kind: "rising" | "falling", fair, poor}}   helper ids
//
// The sheet shows the title and the area, the current value in its level's colour (good --ok,
// fair --warn, poor --bad; poor below a range --cold, above it --warm), the band and the span of
// the period in words, a 24 h / 7 d / 30 d switch and one SVG line (no chart library) over the
// band. Data from lib/history.js seriesOf: history for 24 h, statistics for 7 d and 30 d; while it
// loads, when it has no numbers or when the call fails, a line of text says so. render() builds
// everything once; what the data gives (its span, the timeline's share) is worked out once when it
// lands; update() patches the value and redraws the chart only when its data or band changed. A
// long series (a sensor that reports every second) is drawn from at most four points per drawing
// unit across (the first, lowest, highest and last of each), so the path stays short.
//
// timeline: true (an on/off or other non-numeric entity, lib/sensor-list.js) draws its states as a
// timeline instead of a line: one band across, a segment per state from history (lib/history.js
// statesOf; statistics hold numbers only, so 24 h and 7 d alone), "on" in the accent, any other
// state muted, unavailable or unknown left empty; the value is the state as Home Assistant words
// it, and the note how long it was on in the period.
//
// The sheet is the sensor's, not only the reading's: when the entity's device measures more than
// one thing (lib/measurements.js), the title is a drop-down of its measurements, the one the sheet
// was opened for chosen; a pick shows that measurement in the same sheet, on the same period.
//
// In a dashboard (Home Assistant's card helpers, lib/ha-chart.js) the chart itself is Home
// Assistant's own card, as on the Ramka: history-graph, or statistics-graph with the mean and its
// min / max for 7 d and 30 d of a sensor with statistics; one card per range, made when the range is
// first shown. The SVG line and timeline below are the fallback without the helpers (and what the
// tests draw); the value, the band and the span stay Pocket's either way.

import { level, numberOf } from "./level.js";
import { comfortOf } from "./areas.js";
import { RANGES, STATE_RANGES, seriesOf, statesOf } from "./history.js";
import { EVENT_RANGES, eventsOf, pairedHistory } from "./trend-events.js";
import { sensorValue } from "./sensors.js";
import { haChartConfig, haCharts, mountHaChart } from "./ha-chart.js";
import { measurementsOf } from "./measurements.js";
import { formatDate } from "./i18n.js";
import { el, setAttr, setText, number, temperature, percent } from "./page-kit.js";

export const RANGE_IDS = Object.keys(RANGES);
const DEFAULT_RANGE = "24h";
const W = 320;                 // the chart's drawing units; it stretches to the sheet's width
const H = 150;
const PAD = 0.08;              // room over and under the line, a share of the value span
const TICKS = [0, .25, .5, .75, 1];
const DIGITS = { temperature: 1, humidity: 0, score: 0, co2: 0, pm2_5: 0, voc: 0, nox: 0 };

const COMFORT = { temperature: ["temp_low", "temp_high"], humidity: ["humidity_low", "humidity_high"] };
const AIR = { score: "falling", co2: "rising", pm2_5: "rising", voc: "rising", nox: "rising" };
export const READING_ORDER = ["temperature", "humidity", "score", "co2", "pm2_5", "voc", "nox"];

export const TREND_STYLE = `
  .trend { padding-bottom: 4px; }
  .trend .row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
  .trend .title { font-size: 17px; font-weight: 600; }
  .trend .title[hidden], .trend .pick[hidden] { display: none; }
  /* The sensor's measurements: a native drop-down (the phone's own picker), dressed as the title. */
  .trend .pick { position: relative; display: inline-flex; align-items: center; min-width: 0; margin: -10px 0 -10px -4px; }
  .trend .pick select { appearance: none; -webkit-appearance: none; min-height: 44px; max-width: 100%; margin: 0;
                        padding: 0 30px 0 4px; border: 0; border-radius: 10px; background: none; color: var(--fg);
                        font: inherit; font-size: 17px; font-weight: 600; cursor: pointer; }
  .trend .pick select:focus-visible { outline: 2px solid var(--acc); outline-offset: -2px; }
  .trend .pick ha-icon { position: absolute; right: 4px; pointer-events: none; color: var(--mut); --mdc-icon-size: 20px; }
  .trend .where, .trend .note, .trend .axis { font-size: 12.5px; color: var(--mut); }
  .trend .where { text-align: right; overflow-wrap: anywhere; }
  .trend .now { margin-top: 6px; }
  .trend .big { font-size: 28px; font-weight: 600; letter-spacing: -.5px; }
  .trend .note { text-align: right; }
  .trend .big.muted { opacity: .55; }
  .trend .lv-good { color: var(--ok); }
  .trend .lv-fair { color: var(--warn); }
  .trend .lv-poor { color: var(--bad); }
  .trend .lv-cold { color: var(--cold); }
  .trend .lv-warm { color: var(--warm); }
  .trend .seg { display: flex; gap: 2px; margin: 12px 0; padding: 3px; border-radius: 12px; background: var(--chip); }
  .trend .seg button { flex: 1; min-width: 44px; min-height: 44px; margin: 0; padding: 0; border: 0; border-radius: 9px;
                       background: none; color: var(--fg); font: inherit; font-size: 13px; cursor: pointer; }
  .trend .seg button[aria-pressed="true"] { background: var(--card); font-weight: 600;
                                            box-shadow: 0 1px 3px rgba(0, 0, 0, .1); }
  .trend .seg button:focus-visible { outline: 2px solid var(--acc); outline-offset: -2px; }
  .trend .chart { position: relative; height: 170px; }
  .trend .chart[hidden], .trend .axis[hidden], .trend .ha-chart[hidden] { display: none; }
  /* Home Assistant's chart card, flat in the sheet: no card frame of its own. */
  .trend .ha-chart { min-height: 220px; margin: 0 -8px; --ha-card-background: transparent; --ha-card-border-width: 0;
                     --ha-card-box-shadow: none; --ha-card-border-radius: 0; }
  .trend svg { display: block; width: 100%; height: 100%; overflow: visible; }
  .trend svg[hidden], .trend .band[hidden], .trend .state[hidden] { display: none; }
  .trend .band { fill: var(--ok); opacity: .12; }
  .trend .line { fill: none; stroke: var(--acc); stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; }
  .trend .state { position: absolute; inset: 0; margin: 0; display: flex; align-items: center; justify-content: center;
                  font-size: 15px; color: var(--mut); text-align: center; }
  .trend .axis { display: flex; justify-content: space-between; margin-top: 6px; }
  .trend .event-axis[hidden] { display: none; }
  .trend .event-axis { position: absolute; inset: -.6em calc(100% + 6px) -.6em auto;
    display: flex; flex-direction: column; justify-content: space-between; color: var(--mut);
    font-size: 11.5px; text-align: right; font-variant-numeric: tabular-nums; }
  .trend .event-grid { stroke: var(--line); fill: none; }
  .trend.paired .chart, .trend.paired .event-track, .trend.paired .axis { margin-inline-start: 40px; }
  .trend .axis .middle { display: contents; }
  .trend [hidden].event-track, .trend [hidden].events { display: none; }
  .trend .event-overlay { position: absolute; inset: 0; pointer-events: none; }
  .trend .event-overlay ~ svg { position: relative; }
  .trend .event-overlay span, .trend .event-track span { position: absolute; inset-block: 0; }
  .trend .event-track { position: relative; height: 14px; overflow: hidden; border-radius: 4px; }
  .trend [data-state="open"] { background: color-mix(in srgb, var(--ok) 25%, transparent); border-top: 2px solid var(--ok); }
  .trend [data-state="closed"], .trend [data-state="idle"] { background: var(--chip); }
  .trend [data-state="preparing"] { background: var(--acc); }
  .trend [data-state="printing"] { background: var(--warn); }
  .trend [data-state="paused"] { background: light-dark(#7655a7, #b9a1e5); }
  .trend .event-track [data-state="paused"] { min-width: 2px; z-index: 1; }
  .trend [data-state="gap"] { background: repeating-linear-gradient(135deg, transparent 0 3px,
    color-mix(in srgb, var(--mut) 30%, transparent) 3px 4px); }
  .trend .event-title { margin: 10px 0 5px; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
  .trend .event-legend { display: grid; gap: 6px; list-style: none; margin: 10px 0 0; padding: 0; font-size: 12px; }
  .trend .event-legend li { display: grid; grid-template-columns: 10px auto 1fr; gap: 7px; align-items: baseline; }
  .trend .event-legend span[data-state] { width: 10px; height: 10px; border-radius: 2px; }
  .trend .event-times { color: var(--mut); text-align: right; }
  .trend .tl-on { fill: var(--acc); }
  .trend .tl-other { fill: var(--line); }
`;

export function trendSpec(ctx, area, reading) {
  if (!area) return null;
  return readingSpec(ctx, area, reading, AIR[reading] ? area.air?.[reading] : area.climate?.[reading]);
}

export function readingSpec(ctx, area, reading, entity) {
  if (!area || !entity) return null;
  const airKind = AIR[reading];
  const spec = {
    kind: "trend", entity, reading, area: area.id,
    title: ctx.t(`card.pocket.trend.reading.${reading}`),
    subtitle: area.outside ? ctx.t("card.pocket.area.outside") : area.name,
  };
  const thresholds = ctx.config?.thresholds;
  if (airKind) {
    const limits = thresholds?.air?.[reading];
    if (limits?.fair && limits?.poor) {
      spec.level = { kind: airKind, fair: limits.fair, poor: limits.poor };
      spec.band = airKind === "rising" ? { high: limits.fair } : { low: limits.fair };
    }
  } else {
    const comfort = comfortOf(thresholds, area);
    const [low, high] = COMFORT[reading] ?? [];
    if (comfort?.[low] && comfort?.[high]) {
      spec.level = { kind: "range", low: comfort[low], high: comfort[high] };
      spec.band = { low: comfort[low], high: comfort[high] };
    }
  }
  return spec;
}

export function render(ctx, spec) {
  const root = el("div", "trend");
  build(root, ctx, spec, spec.range);
  return root;
}

// The sheet's content for one spec, built into root; a pick of another measurement builds it again
// (the charts of the one before dropped), on the period shown when it has that period.
function build(root, ctx, spec, range) {
  for (const entry of Object.values(root._trend?.ha?.charts ?? {})) entry.chart.drop();
  const measurements = measurementsOf(ctx, spec);
  const events = spec.timeline ? null : eventsOf(ctx.config?.trend_events, spec.entity);
  const ranges = events ? Object.keys(EVENT_RANGES) : spec.timeline ? STATE_RANGES : RANGE_IDS;
  root.classList.toggle("paired", Boolean(events));
  root.innerHTML = `<style>${TREND_STYLE}</style>
    <div class="row"><span class="title"></span><label class="pick" hidden><select></select><ha-icon icon="mdi:chevron-down"></ha-icon></label><span class="where"></span></div>
    <div class="row now"><span class="big"></span><span class="note"></span></div>
    <div class="seg" role="group">${ranges.map((id) => `<button type="button" data-range="${id}"></button>`).join("")}</div>
    <div class="chart">
      ${events ? '<div class="event-overlay" aria-hidden="true"></div><div class="event-axis" aria-hidden="true" hidden></div>' : ""}
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true" hidden>
        <rect class="band" x="0" width="${W}" hidden></rect>
        ${events ? '<path class="event-grid" vector-effect="non-scaling-stroke"></path>' : ""}
        <path class="line" vector-effect="non-scaling-stroke"></path>
        <g class="timeline"></g>
      </svg>
      <p class="state" role="status"></p>
    </div>
    ${events?.display === "track" ? '<div class="event-title" hidden></div><div class="event-track" aria-hidden="true" hidden></div>' : ""}
    <div class="axis"><span class="from"></span>${events ? '<span class="middle"><span></span><span></span><span></span></span>' : ""}<span class="to"></span></div>
    ${events ? `<div class="events" hidden>${events.display === "bands" ? '<div class="event-title"></div>' : ""}<ul class="event-legend"></ul></div>` : ""}
    <div class="ha-chart" hidden></div>`;
  const parts = {
    spec, ctx, range: ranges.includes(range) ? range : events ? ranges[0] : DEFAULT_RANGE,
    data: {}, chartKey: null, measurements, events,
    eventOverlay: root.querySelector(".event-overlay"), eventTrack: root.querySelector(".event-track"),
    eventAxis: root.querySelector(".event-axis"), eventGrid: root.querySelector(".event-grid"),
    middleTicks: [...root.querySelectorAll(".middle > span")],
    eventPanel: root.querySelector(".events"), eventTitle: root.querySelector(".event-title"),
    eventLegend: root.querySelector(".event-legend"),
    title: root.querySelector(".title"), where: root.querySelector(".where"),
    pick: root.querySelector(".pick"), select: root.querySelector(".pick select"),
    big: root.querySelector(".big"), note: root.querySelector(".note"),
    seg: root.querySelector(".seg"), buttons: [...root.querySelectorAll(".seg button")],
    svg: root.querySelector("svg"), band: root.querySelector(".band"), line: root.querySelector(".line"),
    timeline: root.querySelector(".timeline"),
    state: root.querySelector(".state"), from: root.querySelector(".from"), to: root.querySelector(".to"),
  };
  for (const button of parts.buttons) {
    button.addEventListener("click", () => {
      if (parts.range === button.dataset.range) return;
      parts.range = button.dataset.range;
      load(root, parts);
      update(root, parts.ctx);
    });
  }
  if (!events && haCharts()) {
    parts.ha = { host: root.querySelector(".ha-chart"), charts: {} };
    root.querySelector(".chart").hidden = true;
    root.querySelector(".axis").hidden = true;
    parts.ha.host.hidden = false;
  }
  if (measurements.length) {
    parts.title.hidden = true;
    parts.pick.hidden = false;
    for (const m of measurements) {
      const option = document.createElement("option");
      option.value = m.entity;
      parts.select.append(option);
    }
    parts.select.value = spec.entity;
    parts.select.addEventListener("change", () => {
      const next = parts.measurements.find((m) => m.entity === parts.select.value);
      if (next && next.entity !== parts.spec.entity) build(root, parts.ctx, next.spec, parts.range);
    });
  }
  root._trend = parts;
  load(root, parts);
  update(root, ctx);
}

// Fetches the current range once per sheet; a switch back shows what was fetched, and tries again
// a range whose fetch failed (offline, an error) or found no websocket. An answer
// that lands after the sheet closed is dropped with it; one for a range the person has left is
// kept for a switch back, and the redraw shows the range that is current.
function load(root, parts) {
  const range = parts.range;
  if (parts.data[range] && parts.data[range].status !== "error") return;
  const hass = parts.ctx.hass;
  if (typeof hass?.callWS !== "function") {
    parts.data[range] = { status: "error" };
    return;
  }
  const now = Date.now();
  const start = now - (parts.events ? EVENT_RANGES[range] : RANGES[range].span);
  parts.data[range] = { status: "loading" };
  const entry = parts.data[range];
  const request = parts.events ? pairedHistory(hass, parts.spec.entity, parts.events, start, now)
    : (parts.spec.timeline ? statesOf : seriesOf)(hass, parts.spec.entity, range, now).then((points) => ({ points }));
  request.then(
    ({ points, intervals }) => Object.assign(entry, digest(parts.spec, points, start, now), { intervals }),
    () => Object.assign(entry, { status: "error" }))
    .then(() => { if (root.isConnected && root._trend === parts) update(root, parts.ctx); });
}

export function update(root, ctx) {
  const parts = root._trend;
  parts.ctx = ctx;
  const { spec } = parts;
  const { hass } = ctx;
  setText(parts.title, spec.title ?? "");
  if (parts.measurements.length) {
    setAttr(parts.select, "aria-label", ctx.t("card.pocket.trend.measurement"));
    [...parts.select.options].forEach((option, i) => setText(option, parts.measurements[i].label));
  }
  setText(parts.where, spec.subtitle ?? "");
  setAttr(parts.seg, "aria-label", ctx.t("card.pocket.trend.period"));
  for (const button of parts.buttons) {
    setText(button, ctx.t(`card.pocket.trend.range.${button.dataset.range}`));
    setAttr(button, "aria-pressed", String(button.dataset.range === parts.range));
  }

  syncHaChart(parts, ctx);
  if (spec.timeline) {
    updateTimeline(parts, ctx);
    return;
  }
  const value = numberOf(hass, spec.entity);
  const unit = hass?.states?.[spec.entity]?.attributes?.unit_of_measurement;
  const format = (v) => valueText(ctx, spec, v, unit);
  setText(parts.big, format(value));
  const name = ["big", levelClass(value, hass, spec.level), value == null && "muted"].filter(Boolean).join(" ");
  if (parts.big.className !== name) parts.big.className = name;

  const band = { low: numberOf(hass, spec.band?.low), high: numberOf(hass, spec.band?.high) };
  const data = parts.data[parts.range];
  const span = data?.status === "ready" ? data.span : null;
  const notes = [];
  if (band.low != null && band.high != null) {
    notes.push(ctx.t("card.pocket.trend.band", { low: format(band.low), high: format(band.high) }));
  } else if (band.low != null) notes.push(ctx.t("card.pocket.trend.band_low", { low: format(band.low) }));
  else if (band.high != null) notes.push(ctx.t("card.pocket.trend.band_high", { high: format(band.high) }));
  if (span) {
    notes.push(ctx.t("card.pocket.trend.span", { range: ctx.t(`card.pocket.trend.range.${parts.range}`),
      min: format(span.min), max: format(span.max) }));
  }
  setText(parts.note, notes.join(" · "));
  drawChart(parts, ctx, data, band);
  if (parts.events) drawEvents(parts, ctx, data);
}

function drawEvents(parts, ctx, data) {
  const intervals = data?.intervals;
  parts.eventPanel.hidden = !intervals;
  parts.eventOverlay.hidden = !intervals;
  if (parts.eventTrack) {
    parts.eventTrack.hidden = !intervals;
    parts.eventTitle.hidden = !intervals;
  }
  if (!intervals || parts.drawnEvents === data) return;
  parts.drawnEvents = data;
  setText(parts.eventTitle, parts.events.label);
  const target = parts.eventTrack ?? parts.eventOverlay;
  const bands = intervals.filter(({ state }) => parts.eventTrack || state !== "closed");
  target.replaceChildren(...bands.map(({ state, from, to }) => {
    const segment = el("span");
    segment.dataset.state = state;
    segment.style.left = `${Number((100 * timeFraction(from, data.start, data.end)).toFixed(4))}%`;
    segment.style.width = `${Number((100 * (to - from) / (data.end - data.start)).toFixed(4))}%`;
    return segment;
  }));
  const locale = { locale: { language: ctx.lang } };
  const time = (t, short) => formatDate(locale, new Date(t),
    { hour: "2-digit", minute: "2-digit", ...(short && { second: "2-digit" }) });
  parts.eventLegend.replaceChildren(...parts.events.states.map((state) => {
    const row = el("li");
    const swatch = el("span");
    swatch.dataset.state = state;
    swatch.setAttribute("aria-hidden", "true");
    const label = el("span");
    label.textContent = ctx.t(`card.pocket.trend.event.${state}`);
    const times = el("span", "event-times");
    times.textContent = intervals.filter((interval) => interval.state === state).map(({ from, to }) => {
      const short = to - from < 60 * 1000;
      const start = time(from, short);
      const end = time(to, short);
      return start === end ? start : `${start}–${end}`;
    }).join(" · ");
    row.append(swatch, label, times);
    return row;
  }));
}

// Home Assistant's chart for the range shown: made once per range, in its own box under the host,
// the others' boxes hidden; each is handed hass on every update.
function syncHaChart(parts, ctx) {
  const ha = parts.ha;
  if (!ha) return;
  if (!ha.charts[parts.range]) {
    const box = document.createElement("div");
    ha.host.append(box);
    const config = haChartConfig(parts.spec, parts.range, ctx.hass?.states?.[parts.spec.entity]);
    ha.charts[parts.range] = { box, chart: mountHaChart(box, config, ctx.hass), config };
  }
  for (const [range, entry] of Object.entries(ha.charts)) {
    entry.box.hidden = range !== parts.range;
    if (range === parts.range) entry.chart.update(ctx.hass);
  }
}

// A reading's value in words: temperature and humidity as everywhere in the pocket, anything else
// with its entity's unit.
function valueText(ctx, spec, value, unit) {
  if (value == null) return ctx.t("card.pocket.format.none");
  if (spec.reading === "temperature") return temperature(ctx, value);
  if (spec.reading === "humidity") return percent(ctx, value);
  const digits = spec.digits ?? DIGITS[spec.reading] ?? 1;
  const text = number(ctx, value, digits, { grouping: false });
  return unit ? ctx.t("card.pocket.trend.value", { value: text, unit }) : text;
}

function levelClass(value, hass, spec) {
  if (!spec) return null;
  const limits = spec.kind === "range"
    ? { low: numberOf(hass, spec.low), high: numberOf(hass, spec.high) }
    : { fair: numberOf(hass, spec.fair), poor: numberOf(hass, spec.poor) };
  const result = level(value, spec.kind, limits);
  if (!result) return null;
  if (result.side === "low") return "lv-cold";
  if (result.side === "high") return "lv-warm";
  return `lv-${result.level}`;
}

// What a landed answer gives, worked out once: the points in time order, the span of the numbers
// (a line) or the share of the period on and whether any state falls in it (a timeline).
function digest(spec, points, start, end) {
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const entry = { status: "ready", points: sorted, start, end };
  if (spec.timeline) {
    entry.share = onShare(sorted, start, end);
    entry.has = sorted.some((p) => p.s != null && p.t <= end);
  } else entry.span = spanOf(sorted);
  return entry;
}

// The lowest and the highest number, in one pass (a spread of a long array overflows the stack).
export function spanOf(points) {
  let min = Infinity;
  let max = -Infinity;
  for (const p of points ?? []) {
    if (p.v == null) continue;
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
  }
  return min <= max ? { min, max } : null;
}

// SVG elements have no `hidden` property in Safari (only HTML elements do): setting it there is a
// plain JS property and the `hidden` attribute stays, so the chart never shows. The attribute is
// toggled instead.
export function showSvg(node, shown) {
  node.toggleAttribute("hidden", !shown);
}

function drawChart(parts, ctx, data, band) {
  const status = data?.status ?? "loading";
  const has = status === "ready" && data.span;
  let message = "";
  if (status === "loading") message = ctx.t("card.pocket.trend.loading");
  else if (status === "error") message = ctx.t("card.pocket.trend.error");
  else if (!has) message = ctx.t("card.pocket.trend.empty");
  setText(parts.state, message);
  parts.state.hidden = !message;
  showSvg(parts.svg, has);
  const timeAvailable = has || !!data?.intervals;
  const dateOptions = parts.events || parts.range === "24h" ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" };
  const locale = { locale: { language: ctx.lang } };
  const axisTime = (fraction) => timeAvailable
    ? formatDate(locale, new Date(data.start + (data.end - data.start) * fraction), dateOptions) : "";
  setText(parts.from, axisTime(0));
  setText(parts.to, axisTime(1));
  parts.middleTicks.forEach((node, i) => setText(node, axisTime(TICKS[i + 1])));
  if (parts.eventAxis) parts.eventAxis.hidden = !has;
  if (!has) return;
  const key = JSON.stringify([parts.range, data.start, band.low, band.high]);
  if (key === parts.chartKey) return;
  parts.chartKey = key;
  const nonnegative = parts.events && ["co2", "pm2_5"].includes(parts.spec.reading);
  const chart = chartOf(data.points, band, data.start, data.end,
    { paired: Boolean(parts.events), floor: nonnegative ? 0 : -Infinity });
  setAttr(parts.line, "d", chart.path);
  showSvg(parts.band, !!chart.band);
  if (chart.band) {
    setAttr(parts.band, "y", String(chart.band.y));
    setAttr(parts.band, "height", String(chart.band.height));
  }
  if (parts.eventAxis) {
    const [lo, hi] = chart.scale;
    setAttr(parts.eventGrid, "d", TICKS.map((at) => `M0 ${at * H}H${W} M${at * W} 0V${H}`).join(" "));
    const digits = hi - lo < 4 ? 1 : 0;
    parts.eventAxis.replaceChildren(...TICKS.map((at) => {
      const label = el("span");
      setText(label, number(ctx, hi - at * (hi - lo), digits, { grouping: false }));
      return label;
    }));
  }
}

// The line and the band in drawing units: time across, value up; the value axis spans the points
// and the band's edges, with PAD over and under. An unknown value breaks the line. A paired plot
// carries the previous state up to that break so even a single reading has a visible duration.
// The last known state holds through the end of the chart. Longer series are thinned below.
export function chartOf(points, band, start, end, { paired = false, floor = -Infinity } = {}) {
  const edges = [band?.low, band?.high].filter((v) => v != null);
  const span = spanOf(points);
  let lo = Math.min(span?.min ?? Infinity, ...edges);
  let hi = Math.max(span?.max ?? -Infinity, ...edges);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * PAD;
  lo = Math.max(lo - pad, Math.min(floor, span?.min ?? floor, ...edges));
  hi += pad;
  const x = (t) => round(timeFraction(t, start, end) * W);
  const y = (v) => round(H - ((v - lo) / (hi - lo)) * H);
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const last = sorted[sorted.length - 1];
  if (last && last.v != null && last.t < end) sorted.push({ t: end, v: last.v });
  const series = sorted.length > MAX_POINTS ? thin(sorted, start, end) : sorted;
  let path = "";
  let previousY = null;
  for (const p of series) {
    if (p.v == null) {
      if (paired && previousY != null) path += `L${x(p.t)} ${previousY} `;
      previousY = null;
      continue;
    }
    const valueY = y(p.v);
    path += `${previousY == null ? "M" : "L"}${x(p.t)} ${valueY} `;
    previousY = valueY;
  }
  let shaded = null;
  if (edges.length) {
    const top = band.high != null ? y(band.high) : 0;
    const bottom = band.low != null ? y(band.low) : H;
    shaded = { y: top, height: round(Math.max(0, bottom - top)) };
  }
  return { path: path.trim(), band: shaded, scale: [lo, hi] };
}

const round = (n) => Math.round(n * 10) / 10;
const timeFraction = (t, start, end) => Math.min(1, Math.max(0, (t - start) / (end - start)));

const MAX_POINTS = 2 * W;      // below this the series is drawn as it is

// The points of a long series that a line W units wide can show: per unit across, the first, the
// lowest, the highest and the last number in time order; a gap (null) is kept, so the line still
// breaks there.
export function thin(series, start, end) {
  const out = [];
  let bucket = null;
  let first = null;
  let low = null;
  let high = null;
  let last = null;
  const close = () => {
    if (first) out.push(...[...new Set([first, low, high, last])].sort((a, b) => a.t - b.t));
    first = low = high = last = null;
  };
  for (const p of series) {
    if (p.v == null) {
      close();
      bucket = null;
      if (out.length && out[out.length - 1].v != null) out.push(p);
      continue;
    }
    const at = Math.min(W - 1, Math.max(0, Math.floor(((p.t - start) / (end - start)) * W)));
    if (at !== bucket) {
      close();
      bucket = at;
    }
    if (!first) first = low = high = p;
    if (p.v < low.v) low = p;
    if (p.v > high.v) high = p;
    last = p;
  }
  close();
  return out;
}

// ---- the timeline of a non-numeric entity ------------------------------------------------------

function updateTimeline(parts, ctx) {
  setText(parts.big, sensorValue(ctx.hass, parts.spec.entity, ctx.t));
  if (parts.big.className !== "big") parts.big.className = "big";
  const data = parts.data[parts.range];
  const ready = data?.status === "ready";
  const share = ready ? data.share : null;
  setText(parts.note, share == null ? "" : ctx.t("card.pocket.trend.on_share", {
    share: percent(ctx, share * 100), range: ctx.t(`card.pocket.trend.range.${parts.range}`) }));
  const status = data?.status ?? "loading";
  const has = ready && data.has;
  let message = "";
  if (status === "loading") message = ctx.t("card.pocket.trend.loading");
  else if (status === "error") message = ctx.t("card.pocket.trend.error");
  else if (!has) message = ctx.t("card.pocket.trend.empty");
  setText(parts.state, message);
  parts.state.hidden = !message;
  showSvg(parts.svg, has);
  showSvg(parts.band, false);
  const dateOptions = parts.range === "24h" ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" };
  const locale = { locale: { language: ctx.lang } };
  setText(parts.from, has ? formatDate(locale, new Date(data.start), dateOptions) : "");
  setText(parts.to, has ? formatDate(locale, new Date(data.end), dateOptions) : "");
  if (!has) return;
  const key = JSON.stringify(["timeline", parts.range, data.start]);
  if (key === parts.chartKey) return;
  parts.chartKey = key;
  const ns = "http://www.w3.org/2000/svg";
  parts.timeline.replaceChildren(...timelineOf(data.points, data.start, data.end).map((seg) => {
    const rect = document.createElementNS(ns, "rect");
    for (const [name, value] of Object.entries({ x: seg.x, width: seg.width, y: TIMELINE_Y, height: TIMELINE_H,
      class: seg.on ? "tl-on" : "tl-other", "data-state": seg.state })) rect.setAttribute(name, String(value));
    return rect;
  }));
}

const TIMELINE_H = 48;
const TIMELINE_Y = (H - TIMELINE_H) / 2;

// The segments of the states over [start, end] in drawing units: each state from its change to the
// next (the last until the end); unavailable, unknown and no state are gaps.
export function timelineOf(points, start, end) {
  const series = [...points].sort((a, b) => a.t - b.t);
  const x = (t) => round(Math.min(W, Math.max(0, ((t - start) / (end - start)) * W)));
  const out = [];
  series.forEach((p, i) => {
    const to = i + 1 < series.length ? series[i + 1].t : end;
    if (p.s == null || p.s === "unavailable" || p.s === "unknown" || to <= start) return;
    const x0 = x(p.t);
    const width = round(x(to) - x0);
    if (width > 0) out.push({ x: x0, width, state: p.s, on: p.s === "on" });
  });
  return out;
}

// How much of [start, end] the entity was "on", 0 to 1; null without an on/off state in it.
export function onShare(points, start, end) {
  const series = [...points].sort((a, b) => a.t - b.t);
  if (!series.some((p) => p.s === "on" || p.s === "off")) return null;
  let on = 0;
  series.forEach((p, i) => {
    const from = Math.max(start, p.t);
    const to = Math.min(end, i + 1 < series.length ? series[i + 1].t : end);
    if (p.s === "on" && to > from) on += to - from;
  });
  return on / (end - start);
}
