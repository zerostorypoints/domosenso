// The Air page (`air`), as the v13 Dashboard's Air: the readings as tiles (CO₂ in the selected room,
// PM2.5, VOC index, NOx index) with their 24 hour sparks, the selected one outlined; under them the
// chart of that reading over 4 or 24 hours (the header's switch) with its limits and trend events;
// beside them the rooms' CO₂ in Home's order and the footnote. The sentence is the state of the air:
// a room above the CO₂ high limit (and for how long), another reading above its high limit, a room
// above the raised limit, or every room under its limits. Coral only above a high limit.
//
// Registered only with at least one air reading in the card config (`available`). Opening the page
// switches nothing; a tap on a tile or a room only changes what the page shows.
import { registerPage } from "../shell/pages.js";
import { numberOf, value } from "../widgets/base.js";
import { sessionOf } from "../widgets/history.js";
import { formatDate } from "../../lib/i18n.js";
import { airSources, airMetadata, airScope, shown, scoreTile, hasReadings, entitiesOf, limitsFor, levelOf, tilesOf, defaultRoom, lastOpening, KINDS, NAME_KEYS } from "../widgets/air-data.js";
import * as readingsWidget from "../widgets/air-readings.js";
import * as chartWidget from "../widgets/air-chart.js";
import * as roomsWidget from "../widgets/air-rooms.js";
import { hoursHigh, forHours } from "../widgets/air-rooms.js";

const CSS = `
.air { display: grid; grid-template-columns: minmax(0, 1fr) 296px; gap: var(--gap); height: 100%; min-height: 0; }
.air-col { display: grid; grid-template-rows: 176px minmax(0, 1fr); gap: var(--gap); min-width: 0; min-height: 0; }
.air-top { display: flex; gap: var(--gap); }
.air-top .air-reads { flex: 1; min-width: 0; }
.air-top .vent:not([hidden]) { display: flex; flex: 1.6; flex-direction: column; justify-content: center; gap: 6px;
  min-width: 0; background: var(--card-bg); box-shadow: var(--shadow-card); border-radius: var(--r-grid);
  padding: 12px 18px; font-size: var(--t-ctl); line-height: 1.35; color: var(--muted); overflow: auto; }
.air-top .vent strong { font-size: var(--t-body); font-weight: 500; color: var(--text); }
.air-top .vent strong::before { content: ""; display: inline-block; width: .55em; height: .55em; border-radius: 50%;
  margin-right: .55em; background: var(--muted); vertical-align: .08em; }
.air-top .vent[data-state="open"] strong::before { background: var(--tungsten); }
.air-top .vent .change:not(:empty) { font-size: var(--t-body); color: var(--text); font-variant-numeric: tabular-nums; }
.air-col > *, .air > * { min-width: 0; min-height: 0; }
.stage:has(.air[data-orient="portrait"]) .tl { flex-direction: column; gap: 2px; }
.stage:has(.air[data-orient="portrait"]) .tl > * { max-width: 100%; }
.stage:has(.air[data-orient="portrait"]) .tl h1 { font-size: var(--t-body); }
.stage:has(.air[data-orient="portrait"]) .tl p { font-size: var(--t-ctl); }
.air[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.air[data-orient="portrait"] .air-col { grid-template-rows: 176px minmax(0, 1fr); }
.air[data-orient="portrait"] > .air-rooms { min-height: auto; max-height: 46vh; }
`;

// One key for every config-less ctx (a `?? {}` would be a new object each time and never match).
const NO_CONFIG = {};
// The sources of a config, worked out once per config object.
const SOURCES = new WeakMap();
export function sourcesOf(config) {
  const key = config && typeof config === "object" ? config : NO_CONFIG;
  if (!SOURCES.has(key)) SOURCES.set(key, airSources(key));
  return SOURCES.get(key);
}
// The hourly means the page last got, per config: the sentence says how long a room has been high.
const ROWS = new WeakMap();
function rowsFor(ctx) {
  const last = ROWS.get(ctx.config);
  return last && last.session === sessionOf(ctx.hass) && last.user === ctx.hass?.user?.id ? last.rows : null;
}

export const hoursOf = (ctx) => (ctx.route?.sub === "4h" ? 4 : 24);
const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : new Date());
const withUnit = (v, unit) => (unit ? `${v} ${unit}` : v);

export function sentence(ctx) {
  const src = airSources(ctx.config, airMetadata(ctx.config, ctx.hass, ctx.airSelection));
  const co2 = limitsFor(ctx, src, "co2");
  const levels = src.rooms.filter(r => r.id && shown(ctx, src.readings.co2.find(c => c.entity === r.co2 && !c.misplaced))).map((r) => [r, levelOf(numberOf(ctx.state(r.co2)), co2)]);
  const high = levels.filter(([, l]) => l === "high").map(([r]) => r);
  if (high.length) {
    const room = high.map((r) => r.name).join(", ");
    const hours = high.length === 1 ? hoursHigh(rowsFor(ctx), high[0].co2, co2.high, nowOf(ctx).getTime(), high[0].fromMs) : 0;
    return hours >= 1
      ? ctx.t("ng.air.sub_high_for", { room, limit: co2.high, duration: forHours(ctx, hours) })
      : ctx.t("ng.air.sub_high", { room, limit: co2.high });
  }
  for (const kind of KINDS.filter((k) => k !== "co2")) {
    for (const r of src.readings[kind]) {
      if (!shown(ctx, r)) continue;
      const limits = limitsFor(ctx, src, kind);
      if (levelOf(numberOf(ctx.state(r.entity)), limits) === "high") {
        return ctx.t("ng.air.sub_reading_high", { reading: ctx.t(NAME_KEYS[kind]), limit: withUnit(value(limits.high, r.digits), r.unit) });
      }
    }
  }
  const raised = levels.filter(([, l]) => l === "raised").map(([r]) => r.name);
  if (raised.length) return ctx.t("ng.air.sub_raised", { room: raised.join(", "), limit: co2.raised });
  const complete = KINDS.flatMap(k => src.readings[k]).every(c =>
    !!c.room && !c.misplaced && shown(ctx, c) && numberOf(ctx.state(c.entity)) != null);
  if (!levels.length && KINDS.slice(1).some(k => src.readings[k].some(c =>
    shown(ctx,c) && numberOf(ctx.state(c.entity)) != null))) return ctx.t("ng.air.sensor_readings");
  if (!complete || !levels.length) return ctx.t("ng.air.no_current");
  return ctx.t("ng.air.sub_fine");
}

// The footnote: the limits of the reading on the chart, the latest trend event and what the reading
// did while it lasted, the air quality score.
export function footnote(ctx, src, reading, data) {
  if (!reading) return "";
  const limits = limitsFor(ctx, src, reading.kind);
  const parts = [ctx.t("ng.air.note_limits", { raised: value(limits.raised, reading.digits), high: withUnit(value(limits.high, reading.digits), reading.unit) })];
  const ev = data && data.reading === reading.entity ? lastOpening(data) : null;
  if (ev && ev.to < data.end && ev.before != null && ev.after != null && ev.after < ev.before) {
    parts.push(ctx.t("ng.air.note_event", { label: ev.label, time: formatDate(ctx.hass, new Date(ev.from), { hour: "2-digit", minute: "2-digit" }),
      reading: ctx.t(NAME_KEYS[reading.kind]), from: value(ev.before, reading.digits), to: withUnit(value(ev.after, reading.digits), reading.unit), minutes: ev.minutes }));
  }
  const score = scoreTile(ctx, src, reading.station)?.value;
  if (score != null) parts.push(ctx.t("ng.air.note_score", { score: value(score, 0) }));
  return parts.join(" ");
}

export const AIR = {
  title: (ctx) => ctx.t("ng.rail.air"),
  sentence,
  available: (ctx) => hasReadings(sourcesOf(ctx?.config)),
  switch: (ctx) => [{ sub: "24h", label: ctx.t("ng.air.range_24h") }, { sub: "4h", label: ctx.t("ng.air.range_4h") }],
  mount(host, ctx, { widget }) {
    const src = airSources(ctx.config, airMetadata(ctx.config, ctx.hass, ctx.airSelection));
    const config = ctx.config ?? NO_CONFIG;
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "air";
    root.dataset.orient = ctx.size?.orientation ?? "landscape";
    root.innerHTML = `<div class="air-col"><div class="air-top"><div class="air-reads"></div></div><div class="air-chart"></div></div><div class="air-rooms"></div>`;
    host.append(style, root);

    const sel = ctx.airSelection ?? {};
    let data = null;
    const selected = () => src.stations.find(s => s.key === sel.station && s.binding === sel.binding);
    const tiles = () => selected() ? tilesOf(ctx, src, sel.room, sel.station) : [];
    const reading = () => tiles().find(t => t.kind === sel.kind) ?? null;
    const choose = (room, station) => {
      const choices = src.stations.filter(s => s.room === room && s.channels.some(c => c.kind !== "score" && shown(ctx,c)));
      const target = station ? choices.find(s => s.key === station) : choices.length === 1 ? choices[0] : null;
      if (sel.station !== target?.key || sel.binding !== target?.binding) data = null;
      Object.assign(sel, { room, station: target?.key, binding: target?.binding });
      sel.kind = tiles()[0]?.kind ?? null;
    };
    if (!("room" in sel)) choose(defaultRoom(ctx, src));
    const note = () => {
      if (src.stations.some(s => s.conflict || s.misplaced || s.channels.some(c => c.invalid))) return ctx.t("ng.air.conflict");
      if (!selected()) return ctx.t("ng.air.choose");
      return footnote(ctx, src, reading(), data);
    };
    const now = () => nowOf(ctx);
    // One hourly set for the sparks and the rooms' "high for an hour": every reading and every room.
    const scope = () => airScope(ctx, src);
    const sparkIds = () => KINDS.flatMap(k => src.readings[k].filter(r => shown(ctx,r)).map(r => r.entity));
    const $ = (s) => root.querySelector(s);
    let readings = null, chart = null, rooms = null;
    const redraw = () => { readings?.update(ctx); chart?.update(ctx); rooms?.update(ctx); };

    readings = widget(readingsWidget, $(".air-reads"), {
      src, scope, sparkIds, tiles, now, room: () => sel.room, kind: () => sel.kind,
      onSelect: (kind) => { if (kind !== sel.kind) { sel.kind = kind; redraw(); } },
      onRows: (rows) => { ROWS.set(config, { session: sessionOf(ctx.hass), user: ctx.hass?.user?.id, rows }); rooms?.update(ctx); },
    });
    chart = widget(chartWidget, $(".air-chart"), {
      src, scope, now, reading, hours: () => hoursOf(ctx),
      onData: (d, r) => { data = d ? { ...d, reading: r?.entity } : null; rooms?.update(ctx); },
    });
    rooms = widget(roomsWidget, $(".air-rooms"), {
      src, now, room: () => sel.room, rows: () => rowsFor(ctx),
      selection: () => sel,
      onSelect: (room, station) => { choose(room, station); redraw(); },
      note, data: () => data, detailHost: () => tiles().length === 1 ? $(".air-top") : null,
    });

    return {
      update(c) { ctx = c; root.dataset.orient = c.size?.orientation ?? "landscape"; },
      // The app destroys the widgets it mounted before this.
      destroy() { host.replaceChildren(); },
      entities: entitiesOf(src),
    };
  },
};

registerPage("air", AIR);
