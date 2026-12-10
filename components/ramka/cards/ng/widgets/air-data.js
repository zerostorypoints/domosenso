// The Air page's data: which readings the card config gives (air.rooms' tiles, rooms' CO₂, the
// limits of air.policy), their levels, and their history over 4 or 24 hours with the trend events
// (lib/air-trend-data.js), each series set asked at most once per 5 minutes.
//
// Sources (pages plan, Task 1): `rooms` [{id, name, co2}] (Home's rooms, in Home's order),
// `air.rooms` [{label, room, score?, tiles: [{name, entity, unit?, digits?, show?, levels}]}],
// `air.policy` {co2|pm2_5|voc|nox|score: [raised, high]} with each limit {entity, default} or a
// number, `air.trend_events` (the classic air card's), `air_limits` {raised, high} (input_number ids).
import { airHistory, eventsOf } from "../../lib/air-trend-data.js";
import { numberOf, roomName, CO2_SCALE } from "./base.js";
import { MAX_AGE, FAIL_AGE, HOUR } from "./history.js";

// The readings in the order of their tiles.
export const KINDS = ["co2", "pm2_5", "voc", "nox"];
export const NAME_KEYS = { co2: "ng.air.co2", pm2_5: "ng.air.pm2_5", voc: "ng.air.voc", nox: "ng.air.nox" };
const BY_NAME = { "CO₂": "co2", "PM2.5": "pm2_5", VOC: "voc", NOx: "nox" };
const UNITS = { co2: "ppm", pm2_5: "µg/m³" };
// The policy's defaults (templates/_air-policy.jinja) while the config names no limit at all.
const SCORE_DEFAULTS = [80, 60];
const DEFAULTS = { co2: [CO2_SCALE.raised, CO2_SCALE.high], pm2_5: [15, 35], voc: [150, 250], nox: [20, 150] };
// The chart's floor per reading: CO₂ never sits below outdoor air.
const FLOOR = { co2: CO2_SCALE.lo };

const entityOfLimit = (l) => (l && typeof l === "object" ? l.entity : null);

// A tile's reading: the policy entry whose raised limit its first level names, else its name.
function kindOf(tile, policy) {
  const ent = entityOfLimit(tile?.levels?.[0]?.[0]);
  if (ent) for (const [k, lims] of Object.entries(policy ?? {})) if (entityOfLimit(lims?.[0]) === ent) return k;
  return BY_NAME[tile?.name] ?? null;
}

// Everything the page reads from the config: the rooms with CO₂ (Home's order), the readings by kind
// (each [{entity, room, roomName, show, unit, digits}]), the limits by kind, the score, the events.
export function airSources(config = {}) {
  const air = config.air ?? {};
  const policy = air.policy ?? {};
  const rooms = (config.rooms ?? []).filter((r) => r?.co2).map((r) => ({ id: String(r.id ?? ""), name: roomName(r), co2: r.co2 }));
  const readings = Object.fromEntries(KINDS.map((k) => [k, []]));
  const shows = {};
  let score = null;
  const airRooms = Array.isArray(air.rooms) ? air.rooms : [];
  for (const ar of airRooms) {
    const tiles = Array.isArray(ar?.tiles) ? ar.tiles : [];
    // The air room's place among Home's rooms: the one with its CO₂ sensor, else its `room` id.
    const co2 = tiles.find((t) => kindOf(t, policy) === "co2")?.entity;
    const home = rooms.find((r) => co2 && r.co2 === co2) ?? (config.rooms ?? []).find((r) => ar?.room && r?.id === ar.room);
    const id = home ? String(home.id) : ar?.room ?? null;
    const name = home ? roomName(home) : ar?.label ?? null;
    for (const t of tiles) {
      const k = kindOf(t, policy);
      if (!k || !t?.entity) continue;
      if (t.show && !shows[k]) shows[k] = t.show;
      if (k === "co2") continue;   // CO₂ comes from Home's rooms, one per room
      readings[k].push({ entity: t.entity, room: id, roomName: name, show: t.show ?? null, unit: t.unit ?? UNITS[k] ?? "", digits: t.digits ?? 0 });
    }
    if (!score && ar?.score?.entity) {
      // The score's limits (higher is better): the policy's, else its first two levels', else 80/60.
      const lv = Array.isArray(ar.score.levels) ? ar.score.levels : [];
      const lims = Array.isArray(policy.score) && policy.score.length >= 2 ? policy.score
        : lv.length >= 2 && lv[0]?.[0] != null && lv[1]?.[0] != null ? [lv[0][0], lv[1][0]] : SCORE_DEFAULTS;
      score = { entity: ar.score.entity, show: ar.score.show ?? null, room: id, roomName: name,
        unit: ar.score.unit ?? "", digits: ar.score.digits ?? 0, limits: [lims[0], lims[1]] };
    }
  }
  readings.co2 = rooms.map((r) => ({ entity: r.co2, room: r.id, roomName: r.name, show: shows.co2 ?? null, unit: "ppm", digits: 0 }));
  const limits = {};
  for (const k of KINDS) {
    const p = policy[k];
    if (Array.isArray(p) && p.length >= 2) limits[k] = [p[0], p[1]];
    else if (k === "co2" && config.air_limits) limits[k] = [{ entity: config.air_limits.raised, default: DEFAULTS.co2[0] }, { entity: config.air_limits.high, default: DEFAULTS.co2[1] }];
    else limits[k] = DEFAULTS[k];
  }
  return { rooms, readings, limits, score, events: air.trend_events ?? null };
}

// At least one reading: the Air page exists only then.
export const hasReadings = (src) => KINDS.some((k) => src.readings[k].length > 0);

// Every entity the page reads: readings, their show helpers, the limits' helpers, the score.
export function entitiesOf(src) {
  const ids = [];
  for (const k of KINDS) {
    for (const r of src.readings[k]) ids.push(r.entity, r.show);
    for (const l of src.limits[k]) ids.push(entityOfLimit(l));
  }
  if (src.score) ids.push(src.score.entity, src.score.show, ...(src.score.limits ?? []).map(entityOfLimit));
  return [...new Set(ids.filter(Boolean))];
}

// A limit's number: the helper's value, its default while the helper has none, or the number itself.
function limitValue(ctx, l, fallback) {
  if (l == null) return fallback;
  if (typeof l === "number") return l;
  const v = l.entity ? numberOf(ctx.state(l.entity)) : null;
  return v ?? (Number.isFinite(Number(l.default)) ? Number(l.default) : fallback);
}
export function limitsFor(ctx, src, kind) {
  const [r, h] = src.limits[kind] ?? DEFAULTS[kind];
  return { raised: limitValue(ctx, r, DEFAULTS[kind][0]), high: limitValue(ctx, h, DEFAULTS[kind][1]) };
}

// Colour is state: only above the high limit is a reading "high" (coral); above raised it is named.
export const levelOf = (v, { raised, high }) => (v == null ? null : v > high ? "high" : v > raised ? "raised" : "good");

const shown = (ctx, r) => !r.show || ctx.state(r.show).value !== "off";

// The room the page opens on: the first room above its high limit (Home's order), else the screen's
// room, else the first room.
export function defaultRoom(ctx, src) {
  const lim = limitsFor(ctx, src, "co2");
  const high = src.rooms.find((r) => levelOf(numberOf(ctx.state(r.co2)), lim) === "high");
  const own = src.rooms.find((r) => r.id === ctx.config?.screen?.room);
  return (high ?? own ?? src.rooms[0])?.id ?? null;
}

// The tiles for the selected room, in KINDS order: per kind that room's sensor, else the first one;
// a kind whose show helper is off is left out. Each {kind, entity, room, roomName, unit, digits, value, level, limits}.
export function tilesOf(ctx, src, room) {
  const out = [];
  for (const kind of KINDS) {
    const list = src.readings[kind].filter((r) => shown(ctx, r));
    const r = list.find((x) => x.room === room) ?? list[0];
    if (!r) continue;
    const limits = limitsFor(ctx, src, kind);
    const value = numberOf(ctx.state(r.entity));
    out.push({ kind, ...r, value, limits, level: levelOf(value, limits) });
  }
  return out;
}

// The air-quality score as a tile like tilesOf's, or null (no score, or its show helper off). Higher
// is better: "good" at or above its first limit, "raised" (fair) down to its second, "high" (poor)
// below it; `limits` {raised: the fair limit, high: the poor one}.
export function scoreTile(ctx, src) {
  const s = src.score;
  if (!s || !shown(ctx, s)) return null;
  const [f, p] = s.limits ?? SCORE_DEFAULTS;
  const limits = { raised: limitValue(ctx, f, SCORE_DEFAULTS[0]), high: limitValue(ctx, p, SCORE_DEFAULTS[1]) };
  const value = numberOf(ctx.state(s.entity));
  const level = value == null ? null : value >= limits.raised ? "good" : value >= limits.high ? "raised" : "high";
  return { kind: "score", entity: s.entity, room: s.room, roomName: s.roomName, unit: s.unit, digits: s.digits, value, limits, level };
}

// The other readings (not CO₂) of one of the screen's rooms, in KINDS order, then its score: per kind
// the room's own sensor; a sensor of no room among `rooms` counts for the first of them, and with
// one room every sensor is its own.
export function roomTiles(ctx, src, room, rooms) {
  const ids = new Set(rooms.map((r) => r.id));
  const own = (x) => rooms.length <= 1 || x.room === room || (!ids.has(x.room) && room === rooms[0]?.id);
  const out = [];
  for (const kind of KINDS) {
    if (kind === "co2") continue;
    const r = src.readings[kind].find((x) => shown(ctx, x) && own(x));
    if (!r) continue;
    const limits = limitsFor(ctx, src, kind);
    const value = numberOf(ctx.state(r.entity));
    out.push({ kind, ...r, value, limits, level: levelOf(value, limits) });
  }
  const score = scoreTile(ctx, src);
  if (score && own(score)) out.push(score);
  return out;
}

const RANK = { high: 3, raised: 2, good: 1 };
// How far a tile is along its scale, 1 at its raised limit (the score: lower is worse).
const ratio = (t) => (t.value == null ? -1 : t.kind === "score" ? t.limits.raised / Math.max(t.value, 1e-9) : t.value / (t.limits.raised || 1));
// The worst of some tiles: the highest level, then the furthest past its raised limit; null for none.
export function worstOf(tiles) {
  const list = tiles.filter((t) => t.value != null);
  if (!list.length) return null;
  return list.reduce((w, t) => ((RANK[t.level] ?? 0) - (RANK[w.level] ?? 0) || ratio(t) - ratio(w)) > 0 ? t : w);
}

// A reading's direction over the last hour: "up" or "down" once it moved more than 5 % of its
// raised limit, else null (steady, or no value an hour ago).
export function trendOf(now, before, raised) {
  if (now == null || before == null) return null;
  const d = now - before;
  const step = Math.abs(raised) * 0.05 || 1;
  return d > step ? "up" : d < -step ? "down" : null;
}

// The value an hour ago from hourly means: the mean of the last hour that began at least an hour
// before `now`, or null.
export function hourAgo(rows, now) {
  let v = null;
  for (const r of rows ?? []) { if (r.t > now - HOUR) break; if (r.mean != null) v = r.mean; }
  return v;
}

// For how many minutes the latest points have stayed above the limit (since the first of the run
// above it), or null while the latest is not above.
export function aboveSince(points, limit, end) {
  if (!Array.isArray(points) || limit == null) return null;
  let since = null;
  for (let i = points.length - 1; i >= 0; i--) {
    const v = points[i].v;
    if (v == null) continue;
    if (!(v > limit)) break;
    since = points[i].t;
  }
  return since == null ? null : Math.max(1, Math.round((end - since) / 60000));
}

// The chart's value range: the floor (or below the data), the raised limit with room above, the
// high limit when it is near enough to be drawn (NOx's 150 over a 20 limit is not), the data.
export function scaleOf(kind, vals, { raised, high }) {
  const nums = vals.filter((v) => v != null && Number.isFinite(v));
  const dmin = nums.length ? Math.min(...nums) : raised;
  const dmax = nums.length ? Math.max(...nums) : raised;
  const lo = Math.min(FLOOR[kind] ?? 0, dmin);
  let hi = Math.max(dmax * 1.1, raised * 1.5);
  const showHigh = high <= hi * 2;
  if (showHigh) hi = Math.max(hi, high * 1.15);
  return { lo, hi, showHigh: showHigh && high < hi };
}

// Since when a room's CO₂ has been above the high limit, from its hourly means (the hours at the end
// above it in a row), or null.
export function highSince(rows, high) {
  if (!Array.isArray(rows) || !rows.length) return null;
  let since = null;
  for (let i = rows.length - 1; i >= 0 && rows[i].mean > high; i--) since = rows[i].t;
  return since;
}

// ---- History: one series set = a measurement with its event sources, over 4 or 24 hours ----

const cache = new Map();
export const clearAirSeries = () => cache.clear();

// {points: [{t, v}], intervals: [{state, from, to}], pair, start, end}; the same promise for the same
// set within 5 minutes (30 s after a failure), so neither updates nor redraws ask the database again.
export function airSeries(hass, entity, events, hours, now = Date.now()) {
  if (!entity || typeof hass?.callWS !== "function") return Promise.resolve(null);
  const pair = eventsOf(events, entity);
  const key = [entity, ...(pair?.sources ?? []).slice().sort()].join(",") + `|${hours}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const end = now;
  const start = now - hours * HOUR;
  const entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve()
    .then(() => airHistory(hass, entity, pair, start, end))
    .then((r) => ({ points: r.points, intervals: r.intervals, pair, start, end }))
    .catch(() => { entry.failed = true; return null; });
  cache.set(key, entry);
  return entry.promise;
}

// The value a step series held at time t (the last point at or before it), or null.
export function valueAt(points, t) {
  let v = null;
  for (const p of points) { if (p.t > t) break; if (p.v != null) v = p.v; }
  return v;
}

// The latest band of an "open" state (bands display) in the range, with the reading at its start
// and end: {from, to, before, after, minutes}; null without one.
export function lastOpening(data) {
  if (!data?.pair || data.pair.display !== "bands") return null;
  const open = data.intervals.filter((i) => i.state === "open");
  const last = open[open.length - 1];
  if (!last) return null;
  return { from: last.from, to: last.to, before: valueAt(data.points, last.from), after: valueAt(data.points, last.to),
    minutes: Math.max(1, Math.round((last.to - last.from) / 60000)), label: data.pair.label };
}
