// Status (`status`), as the v13 Dashboard's Status: the flat at a glance in large type, one tile per
// thing with its state and a sentence of since-when ("for 14 min", "since 19:02"); colour only for
// what is on or open (amber), coral for a door left open or a jammed lock. A running dishwasher or
// printer has its progress bar; a power reading its 24 hour mini line, or, when the
// component energy made it, its day in the colours of the home's sources (widgets/energy-tile.js); with
// `energy: true` its advice and its sources lead the page. The lights of the status
// list are one tile (how many are on, and which); it leads to Controls.
//
// The tiles come from the card config's `status` (the classic status-card's items: covers with
// their status labels, contacts, lights, power, locks, the dishwasher and the printer, `grouped`
// as sections), `mains` and `power_meters` (the classic mains-card and power-card), one tile per
// entity. A tap opens a sheet:
//   - a power reading: its power over 4 or 24 hours, 7 or 30 days (lib/air-trend-data.js, the
//     classic chart's reader), with its voltage on the right scale and the trend events that
//     explain a peak, the other power readings to switch to, and the energy and cost of the range
//     (lib/energy-cost.js) where the reading has a meter in Energy;
//   - the dishwasher: time left, ready at, progress, started, phase, draw, this run's energy and
//     cost, water, rinse aid; one button opens the NG panorama, history and monthly podium.
//     Classic and NG share the same Duty reads and actions;
//   - the printer: progress, stage, layer, time left and the job; its day-grouped print history
//     (cancelled jobs included) opens the classic dialog (lib/printer.js).
// Opening the page or a sheet switches nothing. Registered only with something to show.
import { registerPage } from "../shell/pages.js";
import { registerSheet } from "../shell/sheets.js";
import { icon } from "../shell/icons.js";
import { esc, value, onResize, shownDevices } from "../widgets/base.js";
import { el, size, path } from "../widgets/chart.js";
import { hourly } from "../widgets/history.js";
import { ADVICE, colourOf, countersOf, drawTile, isCounter, leadOf, mainNow, MAIN, powerOf, READS as ENERGY_READS, roleOf, rowsOf, tilesOf as energyTiles } from "../widgets/energy-tile.js";
import { formatDate, language } from "../../lib/i18n.js";
import { eventsOf, trendHistory, POWER_RANGES } from "../../lib/air-trend-data.js";
import { readDishwasherCycles, readDishwasherEntry, dishwasherRunCosts } from "../../lib/dishwasher-data.js";
import { panorama } from "../widgets/dishwasher.js";
import { openDishwasher } from "../../lib/dishwasher-dialog.js";
import { openPrinter, printerSources, printerStatus, stateWords } from "../../lib/printer.js";
import { formatCost, formatEnergy, meterForPower, meterRange, readMeters, readPrice } from "../../lib/energy-cost.js";

const CSS = `
.st { height: 100%; display: grid; gap: var(--gap); min-height: 0; }
.st-sec { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 8px; min-height: 0; min-width: 0; }
.st-sec > h2 { margin: 0 4px; font-size: var(--t-title); font-weight: 500; color: var(--muted); }
.st-grid { display: grid; gap: var(--gap); min-height: 0; min-width: 0; }
.stile { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 18px; border: 0; text-align: left; font: inherit;
  color: var(--text); border-radius: var(--r-grid); background: var(--card); box-shadow: var(--shadow-card); cursor: pointer; overflow: hidden; }
.stile .head { display: flex; align-items: center; gap: 12px; min-width: 0; padding-right: 24px; }
.stile .chip { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; flex: none; background: var(--chip); color: var(--muted); }
.stile .chip.on { color: var(--tungsten); background: color-mix(in oklab, var(--tungsten) 16%, var(--chip)); }
.stile .chip.bad { color: var(--alert); background: color-mix(in oklab, var(--alert) 16%, var(--chip)); }
.stile .title { font-size: var(--t-title); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.stile .sv { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.03em; margin-top: auto; font-variant-numeric: tabular-nums;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.1; }
.stile[data-kind="dish"] .sv:not(:has(small)) {
  font-size: clamp(17px, 10cqw, 34px); line-height: 1.35; white-space: normal; overflow-wrap: anywhere; }
.stile .sv small { font-size: var(--t-body); color: var(--muted); margin-left: 4px; letter-spacing: 0; }
.stile .sl { font-size: var(--t-sub); color: var(--muted); margin-top: 4px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.stile.on .sv { color: var(--tungsten); }
.stile.bad .sv, .stile.bad .sl { color: var(--alert); }
.stile .pg { height: 6px; border-radius: 3px; background: var(--chip); margin-top: 12px; overflow: hidden; flex: none; }
.stile .pg i { display: block; height: 100%; background: var(--tungsten); border-radius: 3px; }
.stile svg.mini { width: 100%; height: 34px; margin-top: 10px; overflow: visible; flex: none; display: block; }
/* The home's sources: a chip in the source's colour, the main source's band. */
.stile[data-verdict="now"] .chip { background: var(--good); color: var(--card-tone); }
.stile[data-verdict="wait"] .chip { background: var(--raised); color: var(--card-tone); }
.stile[data-flow][style] .chip { background: var(--flow); color: var(--card-tone); }
/* A chart of the flow fills the tile under its value; the line at its top is the scale. */
.stile[data-chart] .chip { width: 32px; height: 32px; border-radius: 10px; }
.stile[data-chart] .more { top: 22px; }
.stile[data-chart] .sv { margin-top: 4px; flex: none; }
.stile[data-chart] svg.mini { flex: 1 1 0; width: calc(100% + 36px); height: auto; min-height: 16px; margin: 4px -18px -10px; }
.stile svg.mini .sc { stroke: var(--faint); stroke-width: 1; stroke-dasharray: 3 4; }
.stile svg.mini .sc0 { stroke: var(--faint); stroke-width: 1; opacity: .5; }
.stile svg.mini .sct { fill: var(--muted); font-size: var(--t-sub); font-variant-numeric: tabular-nums; }
.stile .more { position: absolute; top: 26px; right: 18px; color: var(--faint); }
.stile svg.i { width: 20px; height: 20px; }
/* Grouped Status can have four rows. Size the label, reading and summary to the actual cell. */
.st-grid > [data-slot] { display: grid; min-width: 0; min-height: 0; container: status-cell / size; }
@container status-cell (height < 170px) {
  .stile { padding: clamp(8px, 9cqh, 14px) 14px; }
  .stile .head { gap: 8px; padding-right: 18px; }
  .stile .chip { width: 28px; height: 28px; border-radius: 9px; }
  .stile .title { font-size: min(var(--t-title), 16px); }
  .stile .more { top: calc(clamp(8px, 9cqh, 14px) + 4px); right: 12px; }
  .stile .sv { font-size: clamp(18px, min(22cqh, 10cqw), 32px); font-weight: 400; line-height: 1.35; }
  .stile .sl { font-size: min(var(--t-sub), 15px); margin-top: 2px; -webkit-line-clamp: 1; }
  .stile .pg { height: 4px; margin-top: 4px; }
  .stile svg.mini { height: 16cqh; margin-top: 4px; }
  .stile[data-chart] .chip { width: 24px; height: 24px; }
  .stile[data-chart] .more { top: calc(clamp(8px, 9cqh, 14px) + 2px); }
  .stile[data-chart] .sv { margin-top: 0; line-height: 1.15; }
  .stile[data-chart] svg.mini { height: auto; margin: 3px -14px -4px; width: calc(100% + 28px); }
}
/* The advice: a band of a fixed height (its tile is a size container), the sentence under its title. */
.stile[data-flow="advice"] { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 18px; align-content: center; align-items: center; padding: 8px 48px 8px 18px; }
.stile[data-flow="advice"] .head { display: contents; }
.stile[data-flow="advice"] .chip { grid-row: 1 / 3; width: 52px; height: 52px; border-radius: 15px; }
.stile[data-flow="advice"] .chip svg.i { width: 28px; height: 28px; }
.stile[data-flow="advice"] .title { font-size: var(--t-sub); color: var(--muted); }
.stile[data-flow="advice"] .sv { margin: 0; font-size: clamp(24px, 5cqw, 40px); font-weight: 300; line-height: 1.15; }
.stile[data-flow="advice"] .more { top: calc(50% - 10px); }
`;

const SHEET_CSS = `
.ss { display: flex; flex-direction: column; gap: 14px; min-height: 0; }
.ss .big { font-size: var(--v-l); font-weight: 300; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; line-height: 1.1; }
.ss .big small { font-size: var(--t-lead); color: var(--muted); margin-left: 8px; letter-spacing: 0; }
.ss .bar { height: 10px; border-radius: 5px; background: var(--chip); overflow: hidden; }
.ss .bar i { display: block; height: 100%; background: var(--tungsten); }
.ss .cells { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-top: 8px; }
.ss .cells span { display: block; font-size: var(--t-sub); color: var(--muted); }
.ss .cells b { display: block; font-size: var(--v-xs); font-weight: 400; margin-top: 4px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ss .note { font-size: var(--t-body); color: var(--muted); }
.ss .note.warn { color: var(--tungsten); }
.ss .acts { display: flex; gap: 10px; flex-wrap: wrap; }
.ss .acts .btn.main { background: var(--tungsten); color: var(--bg); }
.ss .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.ss .row .btn { padding: 9px 14px; }
.ss .row .btn[aria-pressed="true"] { background: var(--text); color: var(--bg); }
.ss .legend { display: flex; gap: 16px; font-size: var(--t-sub); color: var(--muted); margin-left: auto; }
.ss .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
.ss .energy { font-size: var(--t-body); color: var(--text); font-variant-numeric: tabular-nums; min-height: 1.3em; }
.ss svg.pch { display: block; width: 100%; height: 320px; overflow: visible; }
.ss svg text { fill: var(--faint); font: var(--t-cap) var(--font); }
.ss svg .grid { stroke: var(--line); stroke-width: 1; }
.ss svg .ln { fill: none; stroke-width: 2.4; stroke-linejoin: round; stroke-linecap: round; }
.ss svg .ev { fill: color-mix(in oklab, var(--s1) 16%, transparent); }
`;

// The tiles' line icons, as the v13 prototype draws them.
const ICONS = {
  dish: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 8h14"/><circle cx="12" cy="14" r="3.5"/><path d="M8 5.5h.01M11 5.5h.01"/>',
  printer: '<path d="M4 20h16M6 20V8l6-4 6 4v12"/><path d="M9 14h6M12 11v6"/>',
  door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M4 21h16"/><path d="M14 12h.01"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  awning: '<path d="M3 5h18l-2 6H5Z"/><path d="M5 11v2a2 2 0 0 0 4 0v-2M9 11v2a2 2 0 0 0 4 0v-2M13 11v2a2 2 0 0 0 4 0v-2M17 11v2a2 2 0 0 0 4 0v-2"/><path d="M4 5v16"/>',
  washer: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="13" r="4.5"/><path d="M7 6.5h.01M10 6.5h4"/>',
  dot: '<circle cx="12" cy="12" r="4"/>',
};
const own = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const CHEV = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

const DEFAULT_ACTIVE = ["on", "open", "opening", "closing", "unlocked", "unlocking", "playing"];
const RANGES = ["4h", "24h", "7d", "30d"];
const MAX_AGE = 5 * 60 * 1000;

const statusOf = (ctx) => ctx?.config?.status ?? {};
const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : new Date());
const raw = (ctx, id) => (id ? ctx.hass?.states?.[id] : undefined);
const stateOf = (ctx, id) => raw(ctx, id)?.state ?? "unavailable";
const domainOf = (id) => String(id ?? "").split(".")[0];
// The classic modules' translator (hass, key, vars) on the page's language.
const classicT = (ctx) => (_h, key, vars) => ctx.t(key, vars);

// ---- The tiles ------------------------------------------------------------------------------

// The tiles of a card config, one per entity: the status items in their order (the lights as one
// tile where the first one stands), then mains and the power meters not already among them.
export function tilesOf(config) {
  const status = config?.status ?? {};
  const tiles = [];
  const byEntity = new Map();
  let lights = null;
  for (const item of status.items ?? []) {
    if (!item?.entity) continue;
    let kind;
    if (item.dishwasher) kind = "dish";
    else if (item.printer) kind = "printer";
    else if (item.kind === "light") {
      if (!lights) { lights = { kind: "lights", items: [], group: item.group ?? null }; tiles.push(lights); }
      lights.items.push(item);
      continue;
    } else if (item.history) kind = "power";
    else kind = { lock: "lock", cover: "cover", binary_sensor: "contact" }[domainOf(item.entity)] ?? "state";
    if (byEntity.has(item.entity)) continue;
    const tile = { kind, name: item.name, entity: item.entity, item, group: item.group ?? null };
    tiles.push(tile);
    byEntity.set(item.entity, tile);
  }
  const power = (name, entity, voltage) => {
    if (!entity) return;
    const known = byEntity.get(entity);
    if (known) { if (voltage && !known.voltage) known.voltage = voltage; return; }
    const tile = { kind: "power", name, entity, voltage: voltage ?? null, item: { name, entity, decimals: 0, history: true }, group: null };
    tiles.push(tile);
    byEntity.set(entity, tile);
  };
  if (config?.mains?.power) power(null, config.mains.power, config.mains.voltage);
  for (const m of config?.power_meters ?? []) power(m.name, m.entity, m.voltage);
  tiles.forEach((t, i) => { t.id = `t${i}`; });
  return tiles;
}

const TILES = new WeakMap();
const tilesFor = (config) => {
  const key = config && typeof config === "object" ? config : {};
  if (!TILES.has(key)) TILES.set(key, tilesOf(key));
  return TILES.get(key);
};

export const available = (ctx) => tilesFor(ctx?.config).length > 0;

// A clock time; another day's with its weekday.
function clock(ctx, d, now) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "";
  const same = d.toDateString() === now.toDateString();
  return formatDate(ctx.hass, d, same ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", hour: "2-digit", minute: "2-digit" });
}
// A duration in minutes as "14 min" or "2 hr 5 min", in the page's language.
export function duration(ctx, minutes) {
  const m = Math.max(0, Math.round(minutes));
  const f = (n, unit) => new Intl.NumberFormat(language(ctx.hass), { style: "unit", unit }).format(n);
  const h = Math.floor(m / 60);
  if (!h) return f(m, "minute");
  return m % 60 ? `${f(h, "hour")} ${f(m % 60, "minute")}` : f(h, "hour");
}
const changedAt = (ctx, id) => { const s = raw(ctx, id); return s?.last_changed ? new Date(s.last_changed) : null; };
const since = (ctx, id, now) => { const d = changedAt(ctx, id); return d ? ctx.t("ng.status.since", { time: clock(ctx, d, now) }) : ""; };
const minutesSince = (ctx, id, now) => { const d = changedAt(ctx, id); return d ? (now.getTime() - d.getTime()) / 60000 : null; };

// The translated word for a state: the item's own label, else card.status.<state>, else the state.
function stateLabel(ctx, item, state) {
  const map = item?.states ?? {};
  const key = state === "on" && map[true] !== undefined ? true : state === "off" && map[false] !== undefined ? false : state;
  if (map[key] != null) return String(map[key]);
  const k = `card.status.${state}`;
  const text = ctx.t(k);
  return text === k ? state : text;
}

const MINUTES_PER = { min: 1, h: 60, s: 1 / 60 };
// A duration reading in minutes (min, h, s, or no unit), or null.
function minutesOf(reading) {
  const n = Number(reading?.state?.trim?.() || NaN);
  const factor = MINUTES_PER[reading?.attributes?.unit_of_measurement ?? "min"];
  return Number.isFinite(n) && n >= 0 && factor ? n * factor : null;
}
const percent = (ctx, p) => new Intl.NumberFormat(language(ctx.hass), { maximumFractionDigits: 0 }).format(p);

// A power reading as the tile shows it: W, or kW with two decimals from 1000 W.
export function powerText(ctx, id, digits = 0) {
  const s = raw(ctx, id);
  const n = Number(s?.state);
  if (!s || !Number.isFinite(n) || s.state === "") return { v: "—", unit: "" };
  const unit = s.attributes?.unit_of_measurement ?? "";
  if (unit === "W" && Math.abs(n) >= 1000) return { v: value(n / 1000, 2), unit: "kW" };
  return { v: value(n, digits), unit };
}

// The dishwasher's reading, as the classic tile reads it.
export function dishOf(ctx, config, read, now = nowOf(ctx)) {
  const hass = ctx.hass;
  const state = stateOf(ctx, config.entity);
  const running = state === (config.running_state || "in_use");
  const paused = state === "pause";
  const live = raw(ctx, config.claimable);
  const current = !running && !paused && live?.state === "on" && !live.attributes?.current_claimers?.length;
  const latest = read?.cycles[0];
  const remaining = running || paused ? minutesOf(raw(ctx, config.remaining)) : null;
  const elapsed = minutesOf(raw(ctx, config.duration));
  const progress = (running || paused) && remaining != null && elapsed != null && elapsed + remaining > 0
    ? Math.round((100 * elapsed) / (elapsed + remaining)) : null;
  const key = running ? "running" : paused ? "paused" : current ? "to_unload"
    : live?.state === "off" && ["claimed", "empty"].includes(latest?.status) ? "unloaded"
    : live?.state === "on" || state === "program_ended" ? "finished"
      : ["unavailable", "unknown"].includes(state) ? "unavailable" : "idle";
  const phaseReading = raw(ctx, config.phase);
  const phase = running || paused ? (["not_running", "finished"].includes(phaseReading?.state) ? null : stateWords(hass, phaseReading)) : null;
  const program = stateWords(hass, raw(ctx, config.program));
  const ready = remaining != null && running ? new Date(now.getTime() + remaining * 60000) : null;
  const rinse = config.rinse_aid ? ["on", "low", "empty"].includes(String(stateOf(ctx, config.rinse_aid)).toLowerCase()) : false;
  return { key, running, paused, needs: current, current, remaining, progress, phase, program, ready, rinse };
}

const leadingTiles = (ctx) => (ctx?.config?.energy_page ? energyTiles(ctx.hass) : []);
// "Mostly from the grid": the home's main source now, "" while it is not known.
const mainWords = (ctx) => { const main = mainNow(ctx); return main ? ctx.t(`ng.energy.now_from.${main}`) : ""; };
// The advice in one line: "Better wait until tomorrow, 08:00".
function adviceWords(ctx, now) {
  const lead = leadOf(ctx.state(ADVICE).attrs?.loads);
  const verdict = ["now", "wait", "any"].includes(lead?.verdict) ? lead.verdict : "unknown";
  if (verdict !== "wait") return { verdict, text: ctx.t(`ng.energy.advice.${verdict}`) };
  const start = new Date(lead.start ?? NaN);
  if (Number.isNaN(start.getTime())) return { verdict, text: ctx.t("ng.energy.advice.wait_open") };
  const time = formatDate(ctx.hass, start, { hour: "2-digit", minute: "2-digit" });
  const later = start >= new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { verdict, text: ctx.t("ng.energy.advice.wait", { time: later ? ctx.t("ng.energy.advice.tomorrow", { time }) : time }) };
}

// The face of a tile: {sv, unit, sl, tone, progress, more}.
export function faceOf(ctx, tile, { now = nowOf(ctx), dish = null } = {}) {
  const item = tile.item ?? {};
  const state = stateOf(ctx, tile.entity);
  switch (tile.kind) {
    case "lights": {
      const on = tile.items.filter((l) => stateOf(ctx, l.entity) === "on");
      return { sv: on.length ? ctx.t("ng.status.lights_on", { count: on.length }) : ctx.t("ng.status.lights_off"),
        sl: on.map((l) => l.name).join(", "), tone: on.length ? "on" : "" };
    }
    case "contact": {
      const open = state === "on" || state === "open";
      const mins = minutesSince(ctx, tile.entity, now);
      return { sv: stateLabel(ctx, item, state),
        sl: open ? (mins != null ? ctx.t("ng.status.for", { duration: duration(ctx, mins) }) : "") : since(ctx, tile.entity, now), tone: open ? "bad" : "" };
    }
    case "lock":
      return { sv: stateLabel(ctx, item, state), sl: since(ctx, tile.entity, now),
        tone: state === "jammed" ? "bad" : ["unlocked", "unlocking", "locking", "open"].includes(state) ? "on" : "" };
    case "cover":
      return { sv: stateLabel(ctx, item, state), sl: since(ctx, tile.entity, now), tone: ["open", "opening", "closing"].includes(state) ? "on" : "" };
    case "flow": {
      if (tile.role === "advice") { const a = adviceWords(ctx, now); return { sv: a.text, sl: "", tone: "", more: true, role: "advice", verdict: a.verdict }; }
      if (tile.role !== "main") { const p = powerOf(ctx, tile.role.slice(5)); return { sv: p.v, unit: p.unit, sl: "", tone: "", more: true, mini: true, role: tile.role }; }
      const source = mainNow(ctx);
      return { sv: source ? ctx.t(`ng.energy.source.${source}`) : "—", sl: "", note: source ? since(ctx, MAIN, now) : "", tone: "", more: true, mini: true, role: "main" };
    }
    case "power": {
      const role = roleOf(tile.entity);
      const p = powerText(ctx, tile.entity, isCounter(role) ? 1 : item.decimals ?? 0);
      const volt = tile.voltage ? powerText(ctx, tile.voltage, 0) : null;
      return { sv: p.v, unit: p.unit, sl: volt && volt.v !== "—" ? `${volt.v} ${volt.unit}`.trim() : "", tone: "", more: true, mini: true, chart: role };
    }
    case "printer": {
      const s = printerStatus(ctx.hass, item);
      const status = ctx.t(`card.printer.${s.key}`);
      const step = s.stage ?? (s.layer ? ctx.t("card.printer.layer", { current: s.layer[0], total: s.layer[1] }) : null);
      const active = s.key === "running" || s.key === "prepare" || s.key === "pause";
      if (s.key === "running" && s.progress != null) {
        return { sv: percent(ctx, s.progress), unit: "%", sl: [step ?? status, s.remaining ? ctx.t("ng.status.left", { time: s.remaining }) : null].filter(Boolean).join(", "),
          tone: "on", progress: s.progress, more: true };
      }
      return { sv: status, sl: active ? [step, s.remaining].filter(Boolean).join(", ") : since(ctx, tile.entity, now),
        tone: active ? "on" : "", progress: active ? s.progress : null, more: true };
    }
    case "dish": {
      const d = dish ?? dishOf(ctx, item.dishwasher, null, now);
      if (d.running && d.remaining != null) {
        const ready = d.ready ? ctx.t("ng.status.ready_at", { time: clock(ctx, d.ready, now) }) : "";
        return { sv: value(Math.ceil(d.remaining), 0), unit: ctx.t("ng.status.min_left"), sl: [ctx.t("card.dishwasher.running"), d.program, ready].filter(Boolean).join(", "),
          tone: "on", progress: d.progress, more: true };
      }
      const word = d.paused ? ctx.t("card.dishwasher.paused") : d.running ? ctx.t("card.dishwasher.running") : ctx.t(`card.dishwasher.${d.key}`);
      const sl = d.running || d.paused ? [d.phase, d.program].filter(Boolean).join(", ")
        : "";
      return { sv: word, sl, tone: d.running || d.needs ? "on" : "", progress: d.progress, more: true };
    }
    default: {
      const n = parseFloat(state);
      const numeric = Number.isFinite(n) && !/^(on|off|open|closed)$/.test(state) && item.decimals !== undefined;
      if (numeric) return { sv: value(n, item.decimals), unit: raw(ctx, tile.entity)?.attributes?.unit_of_measurement ?? "", sl: "", tone: "" };
      return { sv: stateLabel(ctx, item, state), sl: since(ctx, tile.entity, now), tone: (item.active ?? DEFAULT_ACTIVE).includes(state) ? "on" : "" };
    }
  }
}

const TILE_ICON = { flow: (tile) => (tile.role === "advice" ? own("washer") : icon("bolt")), lights: () => icon("bulb"), power: () => icon("bolt"), cover: () => own("awning"), contact: () => own("door"),
  lock: () => own("lock"), dish: () => own("dish"), printer: () => own("printer"), state: () => own("dot") };

export const tileIcon = tile => TILE_ICON[tile.kind](tile);
export function tileName(ctx, tile) {
  if (tile.kind === "lights") return ctx.t("ng.status.lights");
  if (tile.kind === "flow") return ctx.t(`ng.energy.tile.${tile.role}`);
  return tile.name ?? (tile.kind === "power" ? ctx.t("ng.status.mains") : "");
}

function tileHtml(ctx, tile, face) {
  const tone = face.tone ? ` ${face.tone}` : "";
  const go = tile.kind === "lights" ? ' data-go="controls"' : tile.kind === "flow" ? ' data-go="energy"' : "";
  const unit = face.unit ? `<small>${esc(face.unit)}</small>` : "";
  const mini = face.mini ? `<svg class="mini" viewBox="0 0 200 34" preserveAspectRatio="none" aria-hidden="true"${face.note ? ` data-note="${esc(face.note)}"` : ""}></svg>` : "";
  const bar = face.progress != null ? `<div class="pg"><i style="width: ${Math.max(0, Math.min(100, face.progress))}%"></i></div>` : "";
  const colour = face.role ? colourOf(ctx, face.role) : null;
  const flow = face.role ? ` data-flow="${face.role}"${colour ? ` style="--flow: ${colour}"` : ""}${face.verdict ? ` data-verdict="${face.verdict}"` : ""}` : "";
  const chart = face.chart ?? (face.mini ? face.role : null);
  return `<button class="stile${tone}" data-tile="${tile.id}" data-kind="${tile.kind}"${go}${flow}${chart ? ` data-chart="${chart}"` : ""}>
    <div class="head"><div class="chip${tone}">${TILE_ICON[tile.kind](tile)}</div><div class="title">${esc(tileName(ctx, tile))}</div></div>
    ${face.more ? `<span class="more">${CHEV}</span>` : ""}
    <div class="sv">${esc(face.sv)}${unit}</div>${mini}${face.sl ? `<div class="sl">${esc(face.sl)}</div>` : ""}${bar}</button>`;
}

// ---- The dishwasher's cycles (Duty), read as the classic card reads them ---------------------

const DISH = new WeakMap();
function dishState(config, ctx) {
  const h = ctx.hass;
  let state = DISH.get(config);
  if (!state || state.connection !== h?.connection || state.user !== h?.user?.id) {
    if (state) state.load = state.read = null;
    state = { connection:h?.connection, user:h?.user?.id };
    DISH.set(config,state);
  }
  const readable = [config.entity,config.cycles,config.claimable].every(id => {
    const value = raw(ctx,id)?.state;
    return value != null && value !== "unknown" && value !== "unavailable";
  });
  if (!readable) state.key = state.load = state.read = null;
  state.readable = readable;
  return state;
}
function releaseDuty(state, observer) {
  state[observer] = null;
  if (!state.onAmbient && !state.onRead && !state.onSheet && !state.read && !state.retryAt) state.key = state.load = null;
}
function loadDish(ctx, config) {
  const s = dishState(config, ctx);
  if (!s.readable) return Promise.reject(new Error("Duty unavailable"));
  const hass = ctx.hass;
  s.retryAt = null;
  const snapshot = async () => {
    const entry = await (s.read?.entry ?? readDishwasherEntry(hass, config));
    // HA can remove a source while the registry request is in flight.
    if (s.load !== load || !s.readable) return null;
    return { entry, cycles: await readDishwasherCycles(hass, entry) };
  };
  const load = snapshot().then((result) => {
    if (s.load !== load) return s.load;
    s.read = result;
    s.onRead?.(result);
    s.onSheet?.(result);
    s.onAmbient?.();
    return result;
  }, (error) => {
    if (s.load !== load) return s.load;
    s.read = null;
    // Retrying synchronously from the redraw would loop when HA rejects the read.
    s.retryAt = Date.now() + 30000;
    s.onAmbient?.();
    throw error;
  });
  s.load = load;
  return load;
}
// A new read when the cycles or the open claim changed.
function prefetchDish(ctx, config) {
  if (!config || typeof ctx.hass?.callWS !== "function" || !raw(ctx, config.cycles)) return;
  const s = dishState(config, ctx);
  if (!s.readable) return;
  const source = raw(ctx, config.cycles);
  const open = raw(ctx, config.claimable);
  const key = [source.state, source.last_updated, open?.state, open?.last_updated].join("|");
  if (key === s.key && (!s.retryAt || Date.now() < s.retryAt)) return;
  s.key = key;
  s.read = null;
  loadDish(ctx, config).catch(() => {
    if (s.key !== key) return;
    s.onSheet?.(null);
    s.onRead?.(null);
  });
}

// ---- The page -------------------------------------------------------------------------------

function sentence(ctx) {
  const now = nowOf(ctx);
  const tiles = tilesFor(ctx.config);
  const open = tiles.filter((t) => t.kind === "contact" && ["on", "open"].includes(stateOf(ctx, t.entity)))
    .map((t) => [t, minutesSince(ctx, t.entity, now) ?? 0]).sort((a, b) => b[1] - a[1]);
  if (open.length) return ctx.t("ng.status.sub_open", { name: open[0][0].name, duration: duration(ctx, open[0][1]) });
  const jammed = tiles.find((t) => t.kind === "lock" && stateOf(ctx, t.entity) === "jammed");
  if (jammed) return ctx.t("ng.status.sub_jammed", { name: jammed.name });
  const unlocked = tiles.find((t) => t.kind === "lock" && stateOf(ctx, t.entity) === "unlocked");
  if (unlocked) return ctx.t("ng.status.sub_unlocked", { name: unlocked.name, time: clock(ctx, changedAt(ctx, unlocked.entity), now) });
  const dishTile = tiles.find((t) => t.kind === "dish");
  if (dishTile) {
    const d = dishOf(ctx, dishTile.item.dishwasher, dishState(dishTile.item.dishwasher, ctx).read, now);
    if (d.current) return ctx.t("ng.status.sub_dish_who");
    if (d.running && d.ready) return ctx.t("ng.status.sub_dish_ready", { time: clock(ctx, d.ready, now) });
  }
  const printer = tiles.find((t) => t.kind === "printer");
  if (printer) {
    const s = printerStatus(ctx.hass, printer.item);
    if (s.key === "running" && s.remaining) return ctx.t("ng.status.sub_printing", { name: printer.name, time: s.remaining });
  }
  // Only the home's power on the page: "all closed" would speak of things it does not show.
  if (tiles.length && tiles.every((t) => t.kind === "power" && roleOf(t.entity))) return mainWords(ctx);
  return ctx.t("ng.status.sub_fine");
}

export function entitiesOf(ctx) {
  const ids = [];
  for (const t of tilesFor(ctx.config)) {
    if (t.kind === "lights") { ids.push(...t.items.map((l) => l.entity)); continue; }
    ids.push(t.entity, t.voltage);
    const d = t.item?.dishwasher;
    if (d) ids.push(d.entity, d.claimable, d.cycles, d.remaining, d.duration, d.phase, d.program, d.energy, d.water, d.power, d.rinse_aid);
    const p = t.item?.printer;
    if (p) ids.push(p.entity, p.remaining, p.progress, p.task, ...Object.values(printerSources(ctx.hass, t.item)));
  }
  if (ctx?.config?.energy_page) ids.push(...ENERGY_READS);
  return [...new Set(ids.filter(Boolean))];
}

// The page's selection per card config: the tile a sheet shows, the power chart's range.
const SEL = new WeakMap();
const selOf = (config) => {
  const key = config && typeof config === "object" ? config : {};
  if (!SEL.has(key)) SEL.set(key, { tile: null, range: "24h" });
  return SEL.get(key);
};

function drawMini(svg, rows) {
  svg.replaceChildren();
  const vals = (rows ?? []).map((r) => r.mean).filter((v) => v != null).slice(-24);
  if (vals.length < 2) return;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  svg.append(el("path", { d: path(vals, 0, 200, 3, 31, lo, hi === lo ? lo + 1 : hi), fill: "none", stroke: "var(--muted)", "stroke-width": 1.8, "vector-effect": "non-scaling-stroke" }));
}

// Ambient can only narrow the configured list. Missing state means no disclosure,
// while a readable unavailable state still belongs on the Status screen.
export function visibleStatusTiles(ctx) {
  const visible = items => shownDevices(ctx,items).filter(i => raw(ctx,i.entity));
  return tilesOf(ctx.config).flatMap(tile => {
    if (tile.kind !== "lights") return visible([tile]);
    const items = visible(tile.items);
    return items.length ? [{ ...tile, items }] : [];
  });
}

// Subscribe only while the wall surface can actually offer duty information.
// The machines that may need somebody, a part of Ambient's overview (`status`, SPEC-111): whether the home has one, and
// whether this screen shows them.
export const hasMachines = (config) => (config?.status?.items ?? []).some((i) => i?.dishwasher || i?.printer);
const machinesShown = (ctx) => !ctx.settings?.overview_hidden?.includes("status");

export function watchDuty(refresh) {
  let states = new Set();
  function retain(next) {
    for (const state of states) {
      if (next.has(state) || state.onAmbient !== refresh) continue;
      releaseDuty(state, "onAmbient");
    }
    states = next;
  }
  return { destroy: () => retain(new Set()), update(ctx) {
    const next = new Set();
    const tiles = machinesShown(ctx) ? visibleStatusTiles(ctx) : [];
    for (const tile of tiles) {
      if (tile.kind !== "dish") continue;
      const config = tile.item.dishwasher;
      const state = dishState(config,ctx);
      if (!state.readable) continue;
      next.add(state);
      state.onAmbient = refresh;
      prefetchDish(ctx,config);
    }
    retain(next);
  }};
}

export function machineReading(ctx, tile) {
  const d = tile.item?.dishwasher;
  if (!d) return null;
  return dishOf(ctx, d, ctx.state(d.cycles).available ? dishState(d, ctx).read : null);
}

// Whether somebody has already said who unloaded the load that began at `since`.
export function unloaded(ctx, d, read, since) {
  const live = raw(ctx, d.claimable), latest = read?.cycles[0], ended = Date.parse(latest?.finished_timestamp);
  if (live?.state === "on") return !!live.attributes?.current_claimers?.length;
  return dishOf(ctx, d, read).key === "unloaded" && !(since && ended < since.getTime());
}
export const dishUnloaded = (ctx, tile, since) => unloaded(ctx, tile.item.dishwasher, ctx.state(tile.item.dishwasher.cycles).available ? dishState(tile.item.dishwasher, ctx).read : null, since);

export function quickTargets(ctx) {
  if (!machinesShown(ctx)) return [];
  const byKind = new Map();
  for (const tile of visibleStatusTiles(ctx)) {
    const { kind, entity } = tile;
    if (!ctx.state(entity).available) continue;
    if (kind === "dish") {
      if (!dishState(tile.item.dishwasher, ctx).readable || !machineReading(ctx,tile)?.needs) continue;
    } else if (kind === "printer") {
      const key = printerStatus(ctx.hass,tile.item).key;
      if (!["running","pause","failed"].includes(key)) continue;
      if (key === "failed" && byKind.get(kind)?.failed !== true) {
        byKind.set(kind,{kind,entity,failed:true});
        continue;
      }
    } else continue;
    if (!byKind.has(kind)) byKind.set(kind,{kind,entity});
  }
  return [...byKind.values()].map(({kind,entity}) => ({kind,entity}));
}

export function resolveTarget(ctx, target) {
  if (!target || !machinesShown(ctx)) return null;
  const matches = t => t.kind === target.kind && t.entity === target.entity;
  if (target.quick && !quickTargets(ctx).some(matches)) return null;
  return visibleStatusTiles(ctx).find(t => matches(t) && ctx.state(t.entity).available) ?? null;
}

function openMachine(current, tile, trigger, onClose, closeLabel = "close_controls") {
  const ctx = current();
  if (ctx.ui !== "dashboard" || !ctx.state(tile.entity).available) return null;
  const config = tile.item.dishwasher;
  const dish = config && machineReading(ctx, tile);
  if (dish && !dish.running && !dish.paused && dishState(config, ctx).readable) {
    return openDishwasher({ panorama,
      getHass: () => current().hass, config, lang: statusOf(ctx).lang, t: classicT(ctx), trigger, closeLabel,
      load: () => loadDish(current(), config), energy: statusOf(ctx).energy, onClose,
    });
  }
  selOf(ctx.config).tile = tile.id;
  ctx.openSheet?.("status." + tile.kind);
  return null;
}

export const STATUS = {
  available,
  title: (ctx) => ctx.t("ng.rail.status"),
  sentence,

  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "st";
    host.append(style, root);
    const config = ctx.config ?? {};
    // The component's tiles lead; they come and go with its entities.
    let leading = leadingTiles(ctx);
    let tiles = [...leading, ...tilesFor(config)];
    const dishTile = tiles.find((t) => t.kind === "dish");
    const dishConfig = dishTile?.item.dishwasher ?? null;
    let claim = null;
    if (dishConfig) dishState(dishConfig, ctx).onRead = fresh => {
      draw();
      if (fresh) claim?.update(fresh);
      else claim?.unavailable();
    };
    const powerIds = tiles.filter((t) => t.kind === "power" && !roleOf(t.entity)).map((t) => t.entity);
    // The role a tile's chart is drawn as; the advice has no chart.
    const flowRole = (t) => (t.kind === "flow" ? (t.role === "advice" ? null : t.role) : t.kind === "power" ? roleOf(t.entity) : null);
    let flowTiles = tiles.filter(flowRole);
    let minis = {}, day = [], counters = {};

    function layout() {
      const status = statusOf(ctx);
      const columns = Math.max(1, Number(status.columns) || 4);
      const groups = new Map();
      if (status.grouped) for (const t of tiles) { const g = t.group ?? ""; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
      const gridOf = (list, cols) => {
        // The advice is a band over the full width: a sentence, not a value.
        const band = list.some((t) => t.role === "advice");
        const count = list.length - (band ? 1 : 0);
        const c = Math.min(cols, Math.max(1, count));
        const rows = `${band ? "96px " : ""}${count ? `repeat(${Math.ceil(count / c)}, minmax(0, 1fr))` : ""}`;
        return `<div class="st-grid" style="grid-template-columns: repeat(${c}, minmax(0, 1fr)); grid-template-rows: ${rows}">${
          list.map((t) => `<div data-slot="${t.id}"${t.role === "advice" ? ' style="grid-column: 1 / -1"' : ""}></div>`).join("")}</div>`;
      };
      if (groups.size) {
        const n = groups.size;
        root.style.gridTemplateColumns = `repeat(${Math.min(2, n)}, minmax(0, 1fr))`;
        root.style.gridTemplateRows = `repeat(${Math.ceil(n / 2)}, minmax(0, 1fr))`;
        root.innerHTML = [...groups].map(([name, list]) =>
          `<section class="st-sec">${name ? `<h2>${esc(name)}</h2>` : "<h2></h2>"}${gridOf(list, Math.min(columns, 2))}</section>`).join("");
      } else {
        root.style.gridTemplateColumns = "minmax(0, 1fr)";
        root.style.gridTemplateRows = "minmax(0, 1fr)";
        root.innerHTML = gridOf(tiles, columns);
      }
      shown.clear();
    }

    // Only a tile whose markup changed is rewritten (and its trend redrawn): a change to one entity patches one tile.
    const shown = new Map();
    function draw() {
      const now = nowOf(ctx);
      const dish = dishConfig ? dishOf(ctx, dishConfig, dishState(dishConfig, ctx).read, now) : null;
      for (const t of tiles) {
        const slot = root.querySelector(`[data-slot="${t.id}"]`);
        if (!slot) continue;
        const html = tileHtml(ctx, t, faceOf(ctx, t, { now, dish: t.kind === "dish" ? dish : null }));
        if (shown.get(t.id) === html && slot.firstChild) continue;
        shown.set(t.id, html);
        slot.innerHTML = html;
        const svg = slot.querySelector("svg.mini");
        if (svg) drawChart(svg, t);
      }
    }

    function drawChart(svg, t) {
      const role = flowRole(t);
      if (role) { svg.removeAttribute("viewBox"); drawTile(svg, role, { rows: day, counters, entity: t.entity, now: nowOf(ctx).getTime(), note: svg.dataset.note }); }
      else drawMini(svg, minis[t.entity]);
    }
    const drawFlow = () => { for (const t of flowTiles) { const svg = root.querySelector(`[data-tile="${t.id}"] svg.mini`); if (svg) drawChart(svg, t); } };
    const stopResize = onResize(root, drawFlow);

    function fetchMinis() {
      if (flowTiles.length) {
        const at = nowOf(ctx).getTime();
        const counts = flowTiles.some((t) => isCounter(flowRole(t)));
        Promise.all([rowsOf(ctx.hass, at), counts ? countersOf(ctx.hass, at) : counters]).then(([rows, energy]) => {
          if (rows === day && energy === counters) return;
          day = rows; counters = energy;
          drawFlow();
        });
      }
      if (!powerIds.length) return;
      hourly(ctx.hass, powerIds, nowOf(ctx).getTime()).then((rows) => {
        if (rows === minis) return;
        minis = rows;
        for (const t of tiles) {
          const svg = root.querySelector(`[data-tile="${t.id}"] svg.mini`);
          if (svg && !roleOf(t.entity)) drawChart(svg, t);
        }
      });
    }

    root.addEventListener("click", (e) => {
      if (ctx.ui !== "dashboard") return;
      const b = e.target.closest?.("[data-tile]");
      if (!b) return;
      const tile = tiles.find((t) => t.id === b.dataset.tile);
      const sheet = { power: "status.power", dish: "status.dish", printer: "status.printer" }[tile?.kind];
      if (!sheet || claim) return;
      if (tile.kind === "dish") {
        claim = openMachine(() => ctx, tile, b, () => { claim = null; }, "close");
        return;
      }
      selOf(config).tile = tile.id;
      ctx.openSheet?.(sheet);
    });

    layout();
    draw();
    fetchMinis();
    if (dishConfig) prefetchDish(ctx, dishConfig);
    // The since-times and the time left move with the clock, not only with a state.
    const timer = setInterval(() => { draw(); fetchMinis(); }, 60000);

    return {
      openTarget(target, latest) {
        ctx = latest;
        const current = resolveTarget(ctx, target);
        const tile = current && tiles.find(t => t.kind === current.kind && t.entity === current.entity);
        if (!tile || claim) return;
        const trigger = root.querySelector(`[data-tile="${tile.id}"]`);
        if (trigger) claim = openMachine(() => ctx, tile, trigger, () => { claim = null; });
      },
      update(c) {
        ctx = c;
        if (claim && !dishState(dishConfig, ctx).readable) claim.close(false);
        const next = leadingTiles(ctx);
        if (next.map((t) => t.id).join() !== leading.map((t) => t.id).join()) {
          leading = next;
          tiles = [...leading, ...tilesFor(config)];
          flowTiles = tiles.filter(flowRole);
          layout();
        }
        draw();
        fetchMinis();
        if (dishConfig) prefetchDish(ctx, dishConfig);
      },
      destroy() {
        claim?.close(false);
        stopResize();
        clearInterval(timer);
        if (dishConfig) releaseDuty(dishState(dishConfig, ctx), "onRead");
        host.replaceChildren();
      },
      get entities() { return entitiesOf(ctx); },
    };
  },
};

// ---- Sheets ---------------------------------------------------------------------------------

const selectedTile = (ctx) => {
  const id = selOf(ctx.config).tile;
  return tilesFor(ctx.config).find((t) => t.id === id) ?? null;
};
const sheetBox = (host) => {
  const style = document.createElement("style");
  style.textContent = SHEET_CSS;
  const box = document.createElement("div");
  box.className = "ss";
  host.append(style, box);
  return box;
};

// The power chart's series: the power with its trend events, and the voltage; at most one read per
// reading and range in five minutes.
const SERIES = new Map();
export const clearStatusSeries = () => SERIES.clear();
function series(hass, entity, pair, range, now) {
  if (!entity || typeof hass?.callWS !== "function") return Promise.resolve(null);
  const key = `${entity}|${range}|${(pair?.sources ?? []).join(",")}`;
  const hit = SERIES.get(key);
  if (hit && now - hit.at < (hit.failed ? 30000 : MAX_AGE)) return hit.promise;
  const entry = { at: now, failed: false, promise: null };
  const start = now - POWER_RANGES[range];
  entry.promise = Promise.resolve().then(() => trendHistory(hass, entity, pair, start, now))
    .then((r) => ({ ...r, start, end: now }), () => { entry.failed = true; return null; });
  SERIES.set(key, entry);
  return entry.promise;
}

const eventWord = (ctx, state) => { const k = `ng.status.events.${state}`; const w = ctx.t(k); return w === k ? state : w; };

// The power over the range (amber, with a soft fill), the voltage on the right scale (blue), and the
// trend events as bands with their label and time. Drawn in the SVG's pixel size.
export function drawPower(svg, ctx, { power, voltage, label, unit }) {
  svg.replaceChildren();
  const [W, H] = size(svg);
  if (!W || !power?.points?.length) return false;
  const { start, end } = power;
  const kw = unit === "W" && power.points.some((p) => p.v != null && p.v >= 1000);
  const scale = kw ? 1000 : 1;
  const pv = power.points.filter((p) => p.v != null).map((p) => p.v / scale);
  if (!pv.length) return false;
  const top = Math.max(...pv) * 1.15 || 1;
  const hasV = voltage?.points?.some((p) => p.v != null);
  const X0 = 50, X1 = W - (hasV ? 50 : 8), Y0 = 34, Y1 = H - 26;
  const X = (t) => X0 + ((X1 - X0) * (t - start)) / (end - start);
  const Y = (v) => Y1 - ((Y1 - Y0) * v) / top;
  for (const k of [1, 2, 3]) {
    const v = (top / 3.4) * k;
    svg.append(el("line", { x1: X0, x2: X1, y1: Y(v), y2: Y(v), class: "grid" }),
      el("text", { x: 0, y: Y(v) + 4 }, `${value(v, v < 10 ? 1 : 0)} ${kw ? "kW" : unit}`));
  }
  const span = end - start;
  for (let i = 0; i <= 4; i++) {
    const t = start + (span * i) / 4;
    const opts = span > 2 * 86400000 ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit" };
    svg.append(el("text", { x: X0 + ((X1 - X0) * i) / 4, y: H - 2, "text-anchor": i === 0 ? "start" : i === 4 ? "end" : "middle" },
      i === 4 ? ctx.t("ng.status.now") : formatDate(ctx.hass, new Date(t), opts)));
  }
  // Trend events: what explains a peak, the band and its label on the row above the chart.
  let row = 0;
  for (const iv of power.intervals ?? []) {
    if (["gap", "closed", "idle"].includes(iv.state)) continue;
    const x0 = X(Math.max(iv.from, start)), x1 = X(Math.min(iv.to, end));
    svg.append(el("rect", { class: "ev", x: x0.toFixed(1), y: Y0, width: Math.max(2, x1 - x0).toFixed(1), height: Y1 - Y0 }),
      el("line", { x1: x0, x2: x0, y1: Y0 - 22 + row * 14, y2: Y1, stroke: "var(--faint)", "stroke-dasharray": "2 4" }));
    const right = x0 > (X0 + X1) / 2;
    svg.append(el("text", { class: "ev-l", x: x0 + (right ? -6 : 6), y: Y0 - 12 + row * 14, "text-anchor": right ? "end" : "start" },
      `${label ? `${label} ` : ""}${eventWord(ctx, iv.state)} ${formatDate(ctx.hass, new Date(iv.from), { hour: "2-digit", minute: "2-digit" })}`));
    row = (row + 1) % 2;
  }
  if (hasV) {
    const vv = voltage.points.filter((p) => p.v != null).map((p) => p.v);
    const vlo = Math.min(...vv) - 2, vhi = Math.max(...vv) + 2;
    const YV = (v) => Y1 - ((Y1 - Y0) * (v - vlo)) / (vhi - vlo);
    for (const v of [vlo + 2, (vlo + vhi) / 2, vhi - 2]) svg.append(el("text", { x: X1 + 8, y: YV(v) + 4 }, `${value(v, 0)} V`));
    const d = voltage.points.filter((p) => p.v != null).map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${YV(p.v).toFixed(1)}`).join(" ");
    svg.append(el("path", { d, class: "ln", stroke: "var(--s1)", "stroke-width": 1.6, opacity: 0.8 }));
  }
  // The power as a step line: a reading holds until the next one.
  let d = "", prev = null;
  for (const p of power.points) {
    if (p.v == null) { prev = null; continue; }
    const x = Math.max(X0, X(p.t)).toFixed(1), y = Y(p.v / scale).toFixed(1);
    d += prev ? ` L${x} ${prev} L${x} ${y}` : ` M${x} ${y}`;
    prev = y;
  }
  if (prev != null) d += ` L${X1} ${prev}`;
  d = d.trim();
  svg.append(el("path", { d: `${d} L${X1} ${Y1} L${X0} ${Y1}Z`, fill: "var(--tungsten)", opacity: 0.12, class: "area" }),
    el("path", { d, class: "ln pw", stroke: "var(--tungsten)" }));
  return true;
}

registerSheet("status.power", {
  title: (ctx) => { const t = selectedTile(ctx); return t ? tileName(ctx, t) : ""; },
  sub: (ctx) => ctx.t(`ng.status.range_sub.${selOf(ctx.config).range}`),
  mount(host, ctx) {
    const box = sheetBox(host);
    const sel = selOf(ctx.config);
    const powers = tilesFor(ctx.config).filter((t) => t.kind === "power");
    box.innerHTML = `<div class="row"><span class="ranges row"></span><span class="legend"></span></div>
      <div class="row meters"></div><div class="energy"></div><svg class="pch" role="img"></svg>`;
    const svg = box.querySelector("svg.pch");
    let data = null, request = 0, energySources = null;

    const tile = () => selectedTile(ctx) ?? powers[0];
    function controls() {
      const t = tile();
      box.querySelector(".ranges").innerHTML = RANGES.map((r) => `<button class="btn" data-range="${r}" aria-pressed="${r === sel.range}">${esc(ctx.t(`ng.status.ranges.${r}`))}</button>`).join("");
      box.querySelector(".meters").innerHTML = powers.length > 1
        ? powers.map((p) => `<button class="btn" data-meter="${p.id}" aria-pressed="${p.id === t?.id}">${esc(tileName(ctx, p))}</button>`).join("") : "";
      box.querySelector(".legend").innerHTML = `<span><i style="background: var(--tungsten)"></i>${esc(ctx.t("ng.status.power"))}</span>`
        + (t?.voltage && POWER_RANGES[sel.range] <= 86400000 ? `<span><i style="background: var(--s1)"></i>${esc(ctx.t("ng.status.voltage"))}</span>` : "");
      const head = host.closest?.(".card")?.querySelector(".sh");
      if (head) {
        head.querySelector("b").textContent = t ? tileName(ctx, t) : "";
        head.querySelector("span").textContent = ctx.t(`ng.status.range_sub.${sel.range}`);
      }
    }
    const draw = () => {
      const t = tile();
      drawPower(svg, ctx, { ...(data ?? {}), label: data?.pair?.label ?? "", unit: raw(ctx, t?.entity)?.attributes?.unit_of_measurement ?? "W" });
    };

    async function showEnergy(t, start, end, mine) {
      const line = box.querySelector(".energy");
      line.textContent = "";
      if (typeof ctx.hass?.callWS !== "function") return;
      try {
        const hass = ctx.hass;
        energySources ??= readMeters(hass).then(async (meters) => ({ meters, price: meters?.length
          ? await readPrice(hass, statusOf(ctx).energy ?? ctx.config?.energy, hass.config?.currency) : null }));
        const { meters, price } = await energySources;
        const meter = meterForPower(hass, meters, t.entity);
        if (!meter) return;
        const result = await meterRange(hass, meter, price, start, end);
        if (!result || mine !== request) return;
        const energy = formatEnergy(hass, result.kwh);
        const cost = formatCost(hass, result.cost, result.currency);
        if (!energy) return;
        line.textContent = cost
          ? ctx.t("card.energy.range", { energy, cost: `${result.unpricedKwh > 0 ? "≈ " : ""}${cost}` })
          : `${ctx.t("card.energy.rangeEnergy", { energy })} · ${ctx.t("card.energy.noPrice")}`;
      } catch { /* no energy line when it cannot be read */ }
    }

    function load() {
      const t = tile();
      controls();
      if (!t) return;
      const mine = ++request;
      const now = nowOf(ctx).getTime();
      const pair = eventsOf(statusOf(ctx).trend_events, t.entity);
      const withV = t.voltage && POWER_RANGES[sel.range] <= 86400000;
      Promise.all([series(ctx.hass, t.entity, pair, sel.range, now), withV ? series(ctx.hass, t.voltage, null, sel.range, now) : null]).then(([p, v]) => {
        if (mine !== request) return;
        data = p ? { power: p, voltage: v, pair } : null;
        draw();
      });
      showEnergy(t, now - POWER_RANGES[sel.range], now, mine);
    }

    box.addEventListener("click", (e) => {
      const r = e.target.closest?.("[data-range]");
      const m = e.target.closest?.("[data-meter]");
      if (r && r.dataset.range !== sel.range) { sel.range = r.dataset.range; load(); }
      if (m && m.dataset.meter !== sel.tile) { sel.tile = m.dataset.meter; load(); }
    });
    const stop = onResize(svg, draw);
    load();
    return {
      update(c) { ctx = c; draw(); },
      destroy() { stop(); request += 1; host.replaceChildren(); },
      entities: [],
    };
  },
});

// The dishwasher sheet: the cycle on the v13 sheet, and the NG Duty dialog from its buttons.
registerSheet("status.dish", {
  title: (ctx) => ctx.t("card.dishwasher.title"),
  sub: (ctx) => {
    const t = tilesFor(ctx.config).find((x) => x.kind === "dish");
    return t ? stateWords(ctx.hass, raw(ctx, t.item.dishwasher.program)) ?? "" : "";
  },
  mount(host, ctx) {
    const box = sheetBox(host);
    const tile = tilesFor(ctx.config).find((x) => x.kind === "dish");
    const config = tile?.item.dishwasher;
    let dialog = null, cost = null, costFor = null;
    const hassRef = { hass: ctx.hass };

    function draw() {
      if (!config) { box.replaceChildren(); return; }
      const now = nowOf(ctx);
      const duty = dishState(config, ctx);
      const d = dishOf(ctx, config, duty.read, now);
      const reading = (id) => { const s = raw(ctx, id); if (!s || ["unknown", "unavailable"].includes(s.state)) return null; const u = s.attributes?.unit_of_measurement; return u ? `${s.state} ${u}` : s.state; };
      const big = d.running && d.remaining != null
        ? `${esc(value(Math.ceil(d.remaining), 0))}<small>${esc([ctx.t("ng.status.min_left"), d.ready ? ctx.t("ng.status.ready_at", { time: clock(ctx, d.ready, now) }) : ""].filter(Boolean).join(", "))}</small>`
        : esc(d.paused ? ctx.t("card.dishwasher.paused") : ctx.t(`card.dishwasher.${d.key}`));
      const started = d.running || d.paused ? clock(ctx, changedAt(ctx, config.entity), now) : "";
      const energy = reading(config.energy);
      const cells = [
        [ctx.t("ng.status.started"), started], [ctx.t("card.dishwasher.phase"), d.phase],
        [ctx.t("ng.status.draws"), reading(config.power)], [ctx.t("ng.status.this_run"), energy && cost && costFor === energy ? `${energy} · ${cost}` : energy],
        [ctx.t("card.dishwasher.water"), reading(config.water)],
      ].filter(([, v]) => v);
      box.innerHTML = `<div class="big">${big}</div>${d.progress != null ? `<div class="bar"><i style="width: ${d.progress}%"></i></div>` : ""}
        ${cells.length ? `<div class="cells">${cells.slice(0, 4).map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>` : ""}
        ${d.rinse ? `<div class="note warn">${esc(ctx.t("ng.status.rinse_low"))}</div>` : ""}
        ${duty.readable ? `<div class="acts"><button class="btn${d.needs ? " main" : ""}" data-duty>${esc(ctx.t(d.current ? "card.dishwasher.who" : "card.dishwasher.details"))}</button></div>` : ""}`;
      // The cost of this run's energy at the price now, when the home has a price.
      const energyConfig = statusOf(ctx).energy ?? ctx.config?.energy;
      if (energy && energyConfig && costFor !== energy && typeof ctx.hass?.callWS === "function") {
        costFor = energy;
        dishwasherRunCosts(ctx.hass, energyConfig, ctx.hass, [{ reading: energy, end: now.getTime() }])
          .then(([c]) => { if (c && costFor === energy) { cost = c; draw(); } }).catch(() => {});
      }
    }

    box.addEventListener("click", (e) => {
      const b = e.target.closest?.("[data-duty]");
      if (!b || !config || dialog || !dishState(config, ctx).readable) return;
      dialog = openDishwasher({ panorama,
        getHass: () => hassRef.hass, config, lang: statusOf(ctx).lang, t: classicT(ctx), trigger: b,
        load: () => loadDish({ hass: hassRef.hass }, config), energy: statusOf(ctx).energy,
        onClose: () => { dialog = null; },
      });
    });
    if (config) dishState(config, ctx).onSheet = (fresh) => {
      if (fresh) dialog?.update(fresh);
      else dialog?.unavailable();
      draw();
    };
    draw();
    return {
      update(c) {
        ctx = c;
        hassRef.hass = c.hass;
        if (dialog && !dishState(config, ctx).readable) dialog.close(false);
        draw();
      },
      destroy() { dialog?.close(false); dialog = null; if (config) releaseDuty(dishState(config, ctx), "onSheet"); host.replaceChildren(); },
      entities: config ? [config.entity, config.claimable, config.cycles, config.remaining, config.duration, config.phase, config.program, config.energy, config.water, config.power, config.rinse_aid].filter(Boolean) : [],
    };
  },
});

// The printer sheet: the job now, and the classic print history from its button.
registerSheet("status.printer", {
  title: (ctx) => { const t = selectedTile(ctx); return t?.kind === "printer" ? tileName(ctx, t) : ctx.t("card.printer.title"); },
  sub: (ctx) => {
    const t = tilesFor(ctx.config).find((x) => x.id === selOf(ctx.config).tile && x.kind === "printer") ?? tilesFor(ctx.config).find((x) => x.kind === "printer");
    return t ? ctx.t(`card.printer.${printerStatus(ctx.hass, t.item).key}`) : "";
  },
  mount(host, ctx) {
    const box = sheetBox(host);
    const tile = (() => { const t = selectedTile(ctx); return t?.kind === "printer" ? t : tilesFor(ctx.config).find((x) => x.kind === "printer"); })();
    const hassRef = { hass: ctx.hass };
    let dialog = null;
    function draw() {
      if (!tile) { box.replaceChildren(); return; }
      const s = printerStatus(ctx.hass, tile.item);
      const status = ctx.t(`card.printer.${s.key}`);
      const task = tile.item.printer?.task ? raw(ctx, tile.item.printer.task)?.state : null;
      const big = s.progress != null && s.key === "running" ? `${esc(percent(ctx, s.progress))}<small>%</small>` : esc(status);
      const cells = [
        [ctx.t("ng.status.stage"), s.stage], [ctx.t("ng.status.layer"), s.layer ? `${s.layer[0]} / ${s.layer[1]}` : null],
        [ctx.t("ng.status.time_left"), s.remaining], [ctx.t("ng.status.job"), task && !["unknown", "unavailable"].includes(task) ? task : null],
      ].filter(([, v]) => v);
      box.innerHTML = `<div class="big">${big}</div>${s.progress != null ? `<div class="bar"><i style="width: ${s.progress}%"></i></div>` : ""}
        ${cells.length ? `<div class="cells">${cells.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>` : ""}
        <div class="acts"><button class="btn" data-history>${esc(ctx.t("card.printer.history"))}</button></div>`;
    }
    box.addEventListener("click", (e) => {
      const b = e.target.closest?.("[data-history]");
      if (!b || !tile || dialog) return;
      dialog = openPrinter({ getHass: () => hassRef.hass, item: tile.item, lang: statusOf(ctx).lang, t: classicT(ctx), trigger: b,
        energy: statusOf(ctx).energy, onClose: () => { dialog = null; } });
    });
    draw();
    const p = tile?.item.printer ?? {};
    return {
      update(c) { ctx = c; hassRef.hass = c.hass; draw(); },
      destroy() { dialog?.close(false); dialog = null; host.replaceChildren(); },
      get entities() {
        return tile ? [tile.entity, p.remaining, p.progress, p.task, ...Object.values(printerSources(ctx.hass, tile.item))].filter(Boolean) : [];
      },
    };
  },
});

registerPage("status", STATUS);

// Controls uses the same selected tile, readings and duty timeline as Status.
// Keep a stable button while the machine advances or the modal holds focus.
export function mountMachine(host, ctx, tile) {
  const button = document.createElement("button");
  button.dataset.machine = tile.kind;
  host.append(button);
  const config = tile.item.dishwasher;
  const state = config && dishState(config, ctx);
  let dialog = null;

  function draw() {
    const d = config && dishOf(ctx, config, dishState(config, ctx).read);
    const face = faceOf(ctx, tile, { dish: d });
    const printer = !config && printerStatus(ctx.hass, tile.item);
    const details = printer?.layer
      ? [ctx.t("card.printer.layer", { current: printer.layer[0], total: printer.layer[1] }), printer.remaining]
      : [d?.running && d.remaining != null && d.phase, face.sl];
    button.disabled = !ctx.state(tile.entity).available;
    button.innerHTML = `<span>${TILE_ICON[tile.kind](tile)} ${esc(tileName(ctx, tile))}${CHEV}</span>
      <strong>${esc(face.sv)} ${esc(face.unit ?? "")}</strong>
      <small>${esc(details.filter(Boolean).join(" · "))}</small>
      ${face.progress == null ? "" : `<progress value="${face.progress}" max="100"></progress>`}`;
  }
  button.onclick = () => {
    if (button.disabled || dialog || ctx.ui !== "dashboard") return;
    dialog = openMachine(() => ctx, tile, button, () => { dialog = null; });
  };
  if (state) state.onRead = (fresh) => { draw(); if (fresh) dialog?.update(fresh); else dialog?.unavailable(); };
  const update = (c) => {
    ctx = c;
    if (dialog && !dishState(config, ctx).readable) dialog.close(false);
    if (config) prefetchDish(ctx, config);
    draw();
  };
  update(ctx);
  return { update, destroy() {
    dialog?.close(false);
    if (state) releaseDuty(state, "onRead");
    button.remove();
  } };
}
