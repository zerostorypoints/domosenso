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
import { hourly } from "../widgets/history.js";
import { formatDate } from "../../lib/i18n.js";
import { airSources, hasReadings, entitiesOf, limitsFor, levelOf, tilesOf, defaultRoom, lastOpening, KINDS, NAME_KEYS } from "../widgets/air-data.js";
import * as readingsWidget from "../widgets/air-readings.js";
import * as chartWidget from "../widgets/air-chart.js";
import * as roomsWidget from "../widgets/air-rooms.js";
import { hoursHigh, forHours } from "../widgets/air-rooms.js";

const CSS = `
.air { display: grid; grid-template-columns: minmax(0, 1fr) 296px; gap: var(--gap); height: 100%; min-height: 0; }
.air-col { display: grid; grid-template-rows: 176px minmax(0, 1fr); gap: var(--gap); min-width: 0; min-height: 0; }
.air-col > *, .air > * { min-width: 0; min-height: 0; }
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

export const hoursOf = (ctx) => (ctx.route?.sub === "4h" ? 4 : 24);
const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : new Date());
const withUnit = (v, unit) => (unit ? `${v} ${unit}` : v);

export function sentence(ctx) {
  const src = sourcesOf(ctx.config);
  const co2 = limitsFor(ctx, src, "co2");
  const levels = src.rooms.map((r) => [r, levelOf(numberOf(ctx.state(r.co2)), co2)]);
  const high = levels.filter(([, l]) => l === "high").map(([r]) => r);
  if (high.length) {
    const room = high.map((r) => r.name).join(", ");
    const hours = high.length === 1 ? hoursHigh(ROWS.get(ctx.config ?? NO_CONFIG), high[0].co2, co2.high, nowOf(ctx).getTime()) : 0;
    return hours >= 1
      ? ctx.t("ng.air.sub_high_for", { room, limit: co2.high, duration: forHours(ctx, hours) })
      : ctx.t("ng.air.sub_high", { room, limit: co2.high });
  }
  for (const kind of KINDS.filter((k) => k !== "co2")) {
    for (const r of src.readings[kind]) {
      const limits = limitsFor(ctx, src, kind);
      if (levelOf(numberOf(ctx.state(r.entity)), limits) === "high") {
        return ctx.t("ng.air.sub_reading_high", { reading: ctx.t(NAME_KEYS[kind]), limit: withUnit(value(limits.high, r.digits), r.unit) });
      }
    }
  }
  const raised = levels.filter(([, l]) => l === "raised").map(([r]) => r.name);
  if (raised.length) return ctx.t("ng.air.sub_raised", { room: raised.join(", "), limit: co2.raised });
  return ctx.t("ng.air.sub_fine");
}

// The footnote: the limits of the reading on the chart, the latest trend event and what the reading
// did while it lasted, the air quality score.
export function footnote(ctx, src, reading, data) {
  if (!reading) return "";
  const limits = limitsFor(ctx, src, reading.kind);
  const parts = [ctx.t("ng.air.note_limits", { raised: value(limits.raised, reading.digits), high: withUnit(value(limits.high, reading.digits), reading.unit) })];
  const ev = data && data.reading === reading.entity ? lastOpening(data) : null;
  if (ev && ev.before != null && ev.after != null && ev.after < ev.before) {
    parts.push(ctx.t("ng.air.note_event", { label: ev.label, time: formatDate(ctx.hass, new Date(ev.from), { hour: "2-digit", minute: "2-digit" }),
      reading: ctx.t(NAME_KEYS[reading.kind]), from: value(ev.before, reading.digits), to: withUnit(value(ev.after, reading.digits), reading.unit), minutes: ev.minutes }));
  }
  const score = src.score && (!src.score.show || ctx.state(src.score.show).value !== "off") ? numberOf(ctx.state(src.score.entity)) : null;
  if (score != null) parts.push(ctx.t("ng.air.note_score", { score: value(score, 0) }));
  return parts.join(" ");
}

export const AIR = {
  title: (ctx) => ctx.t("ng.rail.air"),
  sentence,
  available: (ctx) => hasReadings(sourcesOf(ctx?.config)),
  switch: (ctx) => [{ sub: "24h", label: ctx.t("ng.air.range_24h") }, { sub: "4h", label: ctx.t("ng.air.range_4h") }],
  mount(host, ctx, { widget }) {
    const src = sourcesOf(ctx.config);
    const config = ctx.config ?? NO_CONFIG;
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "air";
    root.dataset.orient = ctx.size?.orientation ?? "landscape";
    root.innerHTML = `<div class="air-col"><div class="air-reads"></div><div class="air-chart"></div></div><div class="air-rooms"></div>`;
    host.append(style, root);

    const sel = { room: defaultRoom(ctx, src), kind: null, data: null };
    const tiles = () => tilesOf(ctx, src, sel.room);
    const reading = () => { const t = tiles(); return t.find((x) => x.kind === sel.kind) ?? t[0] ?? null; };
    sel.kind = reading()?.kind ?? null;
    const now = () => nowOf(ctx);
    // One hourly set for the sparks and the rooms' "high for an hour": every reading and every room.
    const sparkIds = [...new Set(KINDS.flatMap((k) => src.readings[k].map((r) => r.entity)))];
    const $ = (s) => root.querySelector(s);
    let readings = null, chart = null, rooms = null;
    const redraw = () => { readings?.update(ctx); chart?.update(ctx); rooms?.update(ctx); };

    readings = widget(readingsWidget, $(".air-reads"), {
      src, sparkIds, now, room: () => sel.room, kind: () => sel.kind,
      onSelect: (kind) => { if (kind !== sel.kind) { sel.kind = kind; redraw(); } },
      onRows: (rows) => { ROWS.set(config, rows); rooms?.update(ctx); },
    });
    chart = widget(chartWidget, $(".air-chart"), {
      src, now, reading, hours: () => hoursOf(ctx),
      onData: (d, r) => { sel.data = d ? { ...d, reading: r?.entity } : null; rooms?.update(ctx); },
    });
    rooms = widget(roomsWidget, $(".air-rooms"), {
      src, now, room: () => sel.room, rows: () => ROWS.get(config) ?? null,
      onSelect: (id) => { if (id !== sel.room || sel.kind !== "co2") { sel.room = id; sel.kind = "co2"; redraw(); } },
      note: () => footnote(ctx, src, reading(), sel.data),
    });
    // The first hourly read starts with the tiles; the rows also serve the header's sentence.
    hourly(ctx.hass, sparkIds, now().getTime()).then((r) => ROWS.set(config, r));

    return {
      update(c) { ctx = c; root.dataset.orient = c.size?.orientation ?? "landscape"; },
      // The app destroys the widgets it mounted before this.
      destroy() { host.replaceChildren(); },
      entities: entitiesOf(src),
    };
  },
};

registerPage("air", AIR);
