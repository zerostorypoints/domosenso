// The Status page's tiles of the component energy (SPEC-100), in the colours of its page. They draw
// its entities and their statistics; for the time before the component, those of the sensors it reads.
//
// Every chart covers the last 24 hours and says which source fed the home at each moment: the
// home's use is stacked by source, and the line of any other reading takes the colour of the main
// source of its time. With `energy: true` these lead the page: the advice, where there is one, as a
// band over the full width; the main source with its band; then what the home takes from the sun,
// the battery and the grid, each in its own colour. A tap opens the Energy page.
// A chart fills the tile under its value and names the value its top stands for: the day's highest
// (100 % for the battery's level), so each tile's scale is its own and is said.
import { el, size } from "./chart.js";
import { FAIL_AGE, HOUR, MAX_AGE, sessionCache } from "./history.js";
import { numberOf, value } from "./base.js";

export const SOURCES = ["solar", "battery", "grid"];
const COLOR = { solar: "var(--s2)", battery: "var(--s3)", grid: "var(--s1)" };
const FIVE = HOUR / 12;
const INSET = 18;      // the tile's padding: the chart runs to the tile's sides, its words do not
const NONE = "var(--muted)";

const E = (k) => `sensor.energy_${k}`;
export const ADVICE = E("advice"), MAIN = E("main_source");
export const fromOf = (source) => E(`home_from_${source}`);
const ROLES = { [E("home_power")]: "home", [E("solar_power")]: "solar", [E("battery_power")]: "battery", [E("battery_level")]: "battery_level", [E("grid_power")]: "grid",
  [E("used_today")]: "used", [E("solar_today")]: "sun_today", [E("bought_today")]: "bought", [E("sold_today")]: "sold" };
const COUNTERS = Object.keys(ROLES).filter((id) => id.endsWith("_today"));
const LEADING = { advice: ADVICE, main: MAIN, ...Object.fromEntries(SOURCES.map((s) => [`from_${s}`, fromOf(s)])) };
// The entities the leading tiles read.
export const READS = Object.values(LEADING);

// What a tile's entity is to the home's energy; null for any other reading, whose tile stays as it was.
export const roleOf = (entity) => ROLES[entity] ?? null;
export const isCounter = (role) => ["used", "sun_today", "bought", "sold"].includes(role);

// The leading tiles this home has: [{kind: "flow", role: "advice" | "main" | "from_<source>", id}].
export const tilesOf = (hass) => Object.entries(LEADING).filter(([, id]) => hass?.states?.[id])
  .map(([role]) => ({ kind: "flow", role, id: `f_${role}`, group: null }));
const sourceOf = (role) => (role?.startsWith("from_") ? role.slice(5) : null);

// The home's main source now; null while it is not known or the home uses nothing.
export function mainNow(ctx) {
  const s = ctx.state(MAIN);
  return s.available && SOURCES.includes(s.value) ? s.value : null;
}
// The colour of a leading tile's chip: its source's; the main source's now.
export function colourOf(ctx, role) {
  const source = sourceOf(role) ?? (role === "main" ? mainNow(ctx) : null);
  return source ? COLOR[source] : null;
}

// A power as {v, unit}: whole watts, kW with one decimal from 1000 W.
export function powerText(w) {
  if (w == null) return { v: "—", unit: "" };
  return Math.abs(w) >= 1000 ? { v: value(w / 1000, 1), unit: "kW" } : { v: value(w, 0), unit: "W" };
}
export const powerOf = (ctx, source) => powerText(numberOf(ctx.state(fromOf(source))));

// The load the advice's headline is about (as energy-advice-card): one that can start now, else the
// earliest wait, else any time.
export function leadOf(loads) {
  if (!Array.isArray(loads)) return null;
  const time = (l) => { const t = Date.parse(l.start ?? ""); return Number.isNaN(t) ? Infinity : t; };
  const waits = loads.filter((l) => l?.verdict === "wait").sort((a, b) => time(a) - time(b));
  return loads.find((l) => l?.verdict === "now") ?? waits[0] ?? loads.find((l) => l?.verdict === "any") ?? loads[0] ?? null;
}

let sessions = new WeakMap();
export const clearRows = () => { sessions = new WeakMap(); };
const millis = (v) => (typeof v === "number" ? v : Date.parse(v));
const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// One read of the last 24 hours' 5-minute statistics, shared for five minutes.
function statistics(hass, ids, type, units, now, shape) {
  const cache = sessionCache(sessions, hass, now);
  const key = JSON.stringify([type, ids]);
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({
    type: "recorder/statistics_during_period",
    start_time: new Date(Math.floor((now - 24 * HOUR) / FIVE) * FIVE).toISOString(),
    end_time: new Date(now).toISOString(),
    statistic_ids: ids, period: "5minute", types: [type], units,
  })).then((result) => shape(Object.fromEntries(ids.map((id) => [id, (Array.isArray(result?.[id]) ? result[id] : [])
    .map((r) => ({ t: millis(r.start), v: numeric(r[type]) })).filter((r) => Number.isFinite(r.t) && r.v != null).sort((a, b) => a.t - b.t)]))))
    .catch(() => { entry.failed = true; return shape({}); });
  cache.set(key, entry);
  return entry.promise;
}
const present = (hass, ids) => (typeof hass?.callWS === "function" ? ids.filter((id) => hass.states?.[id]) : []);
// What an entity's readings came from before the component was installed: {id, sign}, by its `source`
// and `sign`. Home Assistant keeps that history under the old name, so a new sensor starts with it.
function beforeOf(hass, ids) {
  const out = {};
  for (const id of ids) {
    const a = hass.states[id]?.attributes;
    if (a?.source) out[id] = { id: a.source, sign: a.sign === -1 ? -1 : 1 };
  }
  return out;
}
const withSources = (ids, before) => [...new Set([...ids, ...Object.values(before).map((b) => b.id)])];
// An entity's rows with the source's in the time before its own first one.
function joined(read, id, before) {
  const own = read[id] ?? [], b = before[id];
  if (!b) return own;
  const first = own[0]?.t ?? Infinity;
  return [...(read[b.id] ?? []).filter((r) => r.t < first).map((r) => ({ t: r.t, v: r.v * b.sign + 0 })), ...own];
}
const NO_ROWS = Promise.resolve([]), NO_COUNTERS = Promise.resolve({});

// The day: [{t, home, solar, battery, grid (what the home took from each), level, sun, gives, net}].
// A time without the home's use, or without one of the sources this home has, is left out.
const COLUMNS = { home: E("home_power"), solar: fromOf("solar"), battery: fromOf("battery"), grid: fromOf("grid"),
  level: E("battery_level"), sun: E("solar_power"), gives: E("battery_power"), net: E("grid_power") };
export function rowsOf(hass, now = Date.now()) {
  const ids = present(hass, Object.values(COLUMNS));
  if (!ids.includes(COLUMNS.home)) return NO_ROWS;
  const needed = SOURCES.filter((s) => ids.includes(fromOf(s)));
  const before = beforeOf(hass, ids);
  return statistics(hass, withSources(ids, before), "mean", { power: "W" }, now, (read) => {
    const at = new Map();
    for (const [column, id] of Object.entries(COLUMNS)) for (const { t, v } of joined(read, id, before)) {
      if (!at.has(t)) at.set(t, { t, home: null, solar: 0, battery: 0, grid: 0, level: null, sun: null, gives: null, net: null, seen: new Set() });
      const row = at.get(t);
      row[column] = v;
      row.seen.add(column);
    }
    // The split has no source of its own: before its first record it follows the package's rule, the sun
    // first, then the battery, and the grid gives the rest.
    for (const r of at.values()) {
      if (r.home == null || needed.some((s) => r.seen.has(s)) || (needed.includes("solar") && r.sun == null) || (needed.includes("battery") && r.gives == null)) continue;
      const home = Math.max(0, r.home);
      r.solar = needed.includes("solar") ? Math.min(home, Math.max(0, r.sun)) : 0;
      r.battery = needed.includes("battery") ? Math.min(home - r.solar, Math.max(0, r.gives)) : 0;
      r.grid = home - r.solar - r.battery;
      for (const s of needed) r.seen.add(s);
    }
    return [...at.values()].filter((r) => r.home != null && needed.every((s) => r.seen.has(s)))
      .map(({ seen, ...row }) => row).sort((a, b) => a.t - b.t);
  });
}
// The day's counters as they stood: {[id]: [{t, v}]} in kWh.
export function countersOf(hass, now = Date.now()) {
  const ids = present(hass, COUNTERS);
  if (!ids.length) return NO_COUNTERS;
  const before = beforeOf(hass, ids);
  return statistics(hass, withSources(ids, before), "state", { energy: "kWh" }, now, (read) => Object.fromEntries(ids.map((id) => [id, joined(read, id, before)])));
}

// The source that gave the home the most; null when it used nothing.
export function mainOf(row) {
  const best = SOURCES.reduce((a, s) => (row[s] > row[a] ? s : a));
  return row[best] > 0 ? best : null;
}
// Neighbouring rows with the same main source as one stretch; a gap in the rows ends a stretch.
function stretches(rows, step) {
  const out = [];
  for (const r of rows) {
    const source = mainOf(r);
    const last = out.at(-1);
    if (last && last.source === source && r.t - last.to < step) last.to = r.t + step;
    else out.push({ source, from: r.t, to: r.t + step });
  }
  return out.filter((s) => s.source);
}

const f = (v) => v.toFixed(1);

// What the top of a tile's chart stands for: the highest value, at least a floor that keeps a
// quiet day from looking busy; {top, label}.
export function scaleOf(role, values) {
  if (role === "battery_level") return { top: 100, label: "100 %" };
  const counter = isCounter(role);
  const top = values.reduce((m, v) => Math.max(m, v), counter ? 0.2 : 200);
  const p = counter ? { v: value(top, 1), unit: "kWh" } : powerText(top);
  return { top, label: `${p.v} ${p.unit}` };
}

// `note` the main tile's words (since when), in the place of the others' scale.
// `rows` rowsOf's day, `counters` countersOf's.
export function drawTile(svg, role, { rows = [], counters = {}, entity, now, note = "" }) {
  svg.replaceChildren();
  const [W, H] = size(svg);
  if (!W || H < 6) return;
  const start = now - 24 * HOUR;
  const X = (t) => (W * (Math.min(now, Math.max(start, t)) - start)) / (now - start);
  const day = rows.filter((r) => r.t + FIVE > start && r.t < now);

  if (role === "main") {
    for (const s of stretches(day, FIVE)) {
      const a = X(s.from), b = X(s.to);
      if (b > a) svg.append(el("rect", { x: f(a), y: 0, width: f(b - a), height: H, fill: COLOR[s.source], "data-main": s.source }));
    }
    if (note) svg.append(el("text", { x: W - INSET, y: -6, "text-anchor": "end", class: "sct" }, note));
    return;
  }

  const area = (points, low, high, attrs) => svg.append(el("path", {
    d: `M${points.map((p) => `${f(p.x)} ${f(high(p))}`).join(" L")} L${[...points].reverse().map((p) => `${f(p.x)} ${f(low(p))}`).join(" L")}Z`, ...attrs }));
  const base = H - 1.5;
  // The scale's line, and its value over the chart's right end, beside the tile's value.
  const room = 2;
  const scale = (label) => {
    svg.append(el("line", { x1: 0, x2: W, y1: base, y2: base, class: "sc0" }));
    svg.append(el("line", { x1: 0, x2: W, y1: room, y2: room, class: "sc" }), el("text", { x: W - INSET, y: -6, "text-anchor": "end", class: "sct" }, label));
  };

  if (role === "home") {
    if (!day.length) return;
    const { top, label } = scaleOf(role, day.map((r) => r.home));
    const Y = (v) => base - ((base - room) * v) / top;
    scale(label);
    for (const run of runs(day.map((r) => ({ ...r, x: X(r.t) })))) {
      const foot = run.map(() => 0);
      for (const s of SOURCES) {
        const pts = run.map((r, i) => ({ x: r.x, a: foot[i], b: foot[i] + r[s] }));
        if (run.some((r) => r[s] > 0)) area(pts, (p) => Y(p.a), (p) => Y(p.b), { fill: COLOR[s], "data-source": s });
        pts.forEach((p, i) => { foot[i] = p.b; });
      }
    }
    return;
  }

  const own = sourceOf(role);
  const mains = new Map(rows.map((r) => [r.t, mainOf(r)]));
  const key = own ?? { solar: "sun", battery: "gives", battery_level: "level", grid: "net" }[role];
  const values = isCounter(role) ? (counters[entity] ?? []).filter((r) => r.t + FIVE > start && r.t < now)
    : day.filter((r) => r[key] != null).map((r) => ({ t: r.t, v: r[key] }));
  if (!values.length) return;
  const { top, label } = scaleOf(role, values.map((r) => r.v));
  const Y = (v) => base - ((base - room) * Math.max(0, v)) / top;
  scale(label);
  const points = values.map((r) => ({ t: r.t, x: X(r.t), y: Y(r.v), c: own ? COLOR[own] : COLOR[mains.get(r.t)] ?? NONE }));
  for (const run of runs(points)) {
    // One piece per colour; each runs on to the next one's first point, so the line has no holes.
    for (let i = 0; i < run.length;) {
      let j = i;
      while (j + 1 < run.length && run[j + 1].c === run[i].c) j += 1;
      const piece = run.slice(i, Math.min(run.length, j + 2));
      if (piece.length > 1) {
        area(piece, () => base, (p) => p.y, { fill: run[i].c, "fill-opacity": 0.35 });
        svg.append(el("path", { d: `M${piece.map((p) => `${f(p.x)} ${f(p.y)}`).join(" L")}`, fill: "none", stroke: run[i].c, "stroke-width": 2.5, "stroke-linejoin": "round" }));
      }
      i = j + 1;
    }
  }
}

// Unbroken runs: a time without readings stays empty.
function runs(points) {
  const out = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last && p.t - last.at(-1).t <= 2 * FIVE) last.push(p); else out.push([p]);
  }
  return out;
}
