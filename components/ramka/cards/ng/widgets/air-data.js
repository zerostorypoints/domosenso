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
import { HOUR, cachedRead, sessionOf } from "./history.js";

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

// HA exposes only part of the registry to a dashboard. Never infer an area from
// a generated layout ID. Keep the exact entity even when a registry ID exists.
const VALID_UNITS = { co2: ["ppm"], pm2_5: ["µg/m³", "μg/m³", "µg/m3", "μg/m3"], score: ["/100", "%"], voc: ["index"], nox: ["index"] };
const deviceClasses = { carbon_dioxide: "co2", pm25: "pm2_5", nitrogen_oxide: "nox", volatile_organic_compounds: "voc" };

// Retain only known identifiers within the current screen session. A detected
// replacement has no trustworthy history before its first observation.
const classMetric = cls => cls ? deviceClasses[cls] ?? "other" : undefined;
const observations = new WeakMap();
export function airMetadata(config, hass, screen, now = Date.now()) {
  if (screen && !observations.has(screen)) observations.set(screen, new Map());
  const observed = observations.get(screen);
  const metadata = {};
  function read(entity) {
    if (!entity) return;
    const e = hass?.entities?.[entity];
    const attrs = hass?.states?.[entity]?.attributes;
    const prev = observed?.get(entity);
    const identity = { device: e?.device_id, registry: e?.id, area: e?.area_id || hass?.devices?.[e?.device_id]?.area_id };
    const changed = Object.keys(identity).some(k => identity[k] && prev?.[k] && identity[k] !== prev[k]);
    const fromMs = changed ? now : prev?.fromMs;
    observed?.set(entity, { ...prev, ...Object.fromEntries(Object.entries(identity).filter(([,v]) => v)), fromMs });
    metadata[entity] = { fromMs, lostDevice: !!prev?.device && !identity.device, deviceId: e?.device_id, registryId: e?.id, entityArea: e?.area_id,
      deviceArea: hass?.devices?.[e?.device_id]?.area_id, unit: attrs?.unit_of_measurement,
      metric: classMetric(attrs?.device_class) };
  }
  for (const r of config?.rooms ?? []) read(r.co2);
  for (const g of config?.air?.rooms ?? []) {
    read(g.score?.entity);
    for (const t of g.tiles ?? []) read(t.entity);
  }
  return metadata;
}

export function airSources(config = {}, metadata = {}) {
  const air = config.air ?? {}, policy = air.policy ?? {};
  const home = config.rooms ?? [];
  const groups = [], seen = new Set();
  const limits = {};
  for (const k of KINDS) {
    const p = policy[k];
    if (Array.isArray(p) && p.length >= 2) limits[k] = [p[0], p[1]];
    else if (k === "co2" && config.air_limits) limits[k] = [{ entity: config.air_limits.raised, default: DEFAULTS.co2[0] }, { entity: config.air_limits.high, default: DEFAULTS.co2[1] }];
    else limits[k] = DEFAULTS[k];
  }
  function add(group, tiles) {
    const channels = [];
    for (const tile of tiles) {
      const kind = tile === group.score ? "score" : kindOf(tile, policy);
      if (!kind || !tile?.entity) continue;
      const entity = tile.entity, m = metadata[entity] ?? {};
      seen.add(entity);
      const area = m.entityArea || m.deviceArea;
      const misplaced = !!(group.room && area && group.room !== area);
      const room = misplaced ? null : group.room || area || null;
      const invalid = !!((m.metric && m.metric !== kind) || (m.unit && !VALID_UNITS[kind].includes(m.unit)));
      const { levels: lv = [] } = tile;
      const scoreLimits = policy.score ?? (lv[0]?.[0] != null && lv[1]?.[0] != null ? [lv[0][0], lv[1][0]] : SCORE_DEFAULTS);
      channels.push({ kind, entity, room, declaredRoom: group.room ?? null, misplaced, invalid, show: tile.show ?? null, unit: tile.unit ?? UNITS[kind] ?? "",
        digits: tile.digits ?? 0, limits: kind === "score" ? scoreLimits : limits[kind], fromMs: m.fromMs ?? null });
    }
    const devices = new Set(channels.map(c => metadata[c.entity]?.deviceId).filter(Boolean));
    // With partial registry evidence an unverified reading cannot inherit a producer's score.
    const isolate = devices.size > 0 || channels.some(c => metadata[c.entity]?.lostDevice);
    const parts = new Map();
    for (const c of channels) {
      const device = metadata[c.entity]?.deviceId;
      const part = JSON.stringify([c.room, c.misplaced, device || (isolate ? c.entity : null)]);
      if (!parts.has(part)) parts.set(part, []);
      parts.get(part).push(c);
    }
    for (const part of parts.values()) {
      const room = part[0].room, device = metadata[part[0].entity]?.deviceId;
      const conflict = !!group.station && devices.size > 1;
      const pairs = part.map(c => [c.kind, c.entity]).sort();
      const membership = pairs.map(([kind, id]) => [kind, id, metadata[id]?.registryId, metadata[id]?.fromMs]);
      groups.push({ room, device, explicit: group.station, label: group.label, channels: part, pairs, membership,
        conflict, misplaced: part[0].misplaced, split: parts.size > 1 });
    }
  }
  for (const g of Array.isArray(air.rooms) ? air.rooms : []) {
    if (g) add(g, [...(Array.isArray(g.tiles) ? g.tiles : []), ...(g.score?.entity ? [g.score] : [])]);
  }
  for (const r of home) if (r?.co2 && !seen.has(r.co2)) add({ room: r.id }, [{ name: "CO₂", entity: r.co2 }]);

  const readings = Object.fromEntries([...KINDS, "score"].map(k => [k, []]));
  const stations = [];
  for (const g of groups) {
    const { room, channels, device, misplaced } = g;
    const conflict = g.conflict || channels.some(c => groups.some(other =>
      other !== g && other.channels.some(x => x.entity === c.entity && x.room !== c.room)));
    const unique = device && groups.filter(other => other.device === device).length === 1;
    const key = g.explicit && !g.split ? g.explicit : unique ? "device:" + device : "group:" + JSON.stringify(g.pairs);
    const binding = JSON.stringify([key, room, device, g.membership, misplaced, conflict]);
    const roomLabel = home.find(r => room && r.id === room);
    const name = roomLabel ? roomName(roomLabel) : g.label || room;
    const label = g.label || name;
    const competing = groups.some(other => other !== g && other.room === room);
    const suffix = g.split ? g.pairs.map(([kind]) => ({ co2:"CO₂", pm2_5:"PM2.5", voc:"VOC", nox:"NOx", score:"/100" })[kind]).join(" + ") : g.explicit;
    const collision = competing && groups.some(o => o !== g && o.room === room && (o.label || name) === label);
    const caption = collision && suffix ? label + " · " + suffix : label;
    const captionOf = c => !caption ? c.entity : collision && !suffix ? caption + " · " + c.entity : caption;
    const station = { key, binding, label: caption, explicit: g.split ? null : g.explicit, room, channels, conflict, misplaced };
    stations.push(station);
    for (const c of channels) {
      const duplicate = competing && groups.some(o => o !== g && o.room === room && o.channels.some(x => x.kind === c.kind));
      Object.assign(c, { station: key, binding, label: captionOf(c), roomName: name, conflict,
        choice: station.explicit || "channel:" + c.entity,
        named: duplicate || !!g.label || !room, caption: duplicate || g.label ? captionOf(c) : null });
      readings[c.kind].push(c);
    }
  }
  for (const list of Object.values(readings)) {
    // Only the permitted channel itself is safe to use as a discriminator.
    const collisions = list.filter(c => list.some(o => o !== c && o.room === c.room && o.label === c.label));
    for (const c of collisions) c.caption = c.label += " · " + c.entity;
  }
  const order = new Map(home.map((r, i) => [r.co2, i]));
  readings.co2.sort((a,b) => (order.get(a.entity) ?? Infinity) - (order.get(b.entity) ?? Infinity));
  const rooms = readings.co2.filter(c => !c.conflict && !c.invalid).map(c => ({
    id: c.room, name: c.roomName || c.label, co2: c.entity, station: c.station, fromMs: c.fromMs }));
  const rank = s => rooms.findIndex(r => r.id === s.room);
  const index = s => rank(s) < 0 ? rooms.length : rank(s);
  stations.sort((a, b) => index(a) - index(b));
  return { rooms, stations, readings, limits, events: air.trend_events ?? null };
}

export function resolveAir(src, { room, station, kind }, allowed = () => true) {
  const result = (status, choices = [], channel = null) => ({ status, choices, channel });
  const matches = (src.readings[kind] ?? []).filter(c => c.room === room && (!station || c.station === station || c.choice === station));
  if (!matches.length) return result("absent");
  const permitted = matches.filter(c => allowed(c.entity));
  if (!permitted.length) return result("denied");
  if (permitted.some(c => c.invalid || c.conflict)) return result("conflict");
  if (permitted.length > 1) return result("choose", permitted.map(c => ({ station: c.choice, label: c.label })));
  return result("selected", [], permitted[0]);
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
  for (const score of src.readings.score) ids.push(score.entity, score.show, ...score.limits.map(entityOfLimit));
  for (const pair of src.events ?? []) ids.push(...(eventsOf(src.events, pair.measurement)?.sources ?? []));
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

// Legacy inputs without a switch remain visible. A configured switch must be on.
export function shown(ctx, r) {
  if (!r || r.invalid || r.conflict || (r.show && ctx.state(r.show).value !== "on")) return false;
  const states = ctx.hass?.states;
  if (!states) return true;
  const raw = states[r.entity]?.state;
  if (raw != null && raw !== "unknown" && raw !== "unavailable") {
    const n = Number(raw);
    if (!String(raw).trim() || !Number.isFinite(n) || n < 0 ||
        (r.kind === "co2" && n === 0) || (r.kind === "score" && n > 100)) return false;
  }
  const report = states[r.entity]?.last_reported ?? states[r.entity]?.last_updated;
  if (report != null) {
    const age = (ctx.now?.().getTime() ?? Date.now()) - Date.parse(report);
    if (!Number.isFinite(age) || age < 0 || age > 15 * 60000) return false;
  }
  const attrs = states[r.entity]?.attributes;
  const metric = classMetric(attrs?.device_class);
  return !!states[r.entity] && !attrs?.restored && (!metric || metric === r.kind)
    && (!attrs?.unit_of_measurement || VALID_UNITS[r.kind].includes(attrs.unit_of_measurement));
}

export function defaultRoom(ctx, src) {
  const lim = limitsFor(ctx, src, "co2");
  const visible = src.readings.co2.filter(c => shown(ctx, c));
  const high = visible.find(c => levelOf(numberOf(ctx.state(c.entity)), lim) === "high");
  const own = src.stations.find(s => s.room === ctx.config?.screen?.room && s.channels.some(c => shown(ctx,c)));
  return (high ?? own ?? visible[0] ?? src.stations.find(s => s.channels.some(c => shown(ctx,c))))?.room ?? null;
}

function tileFor(ctx, src, c) {
  const score = c.kind === "score";
  const limits = score ? { raised: limitValue(ctx, c.limits[0], SCORE_DEFAULTS[0]), high: limitValue(ctx, c.limits[1], SCORE_DEFAULTS[1]) }
    : limitsFor(ctx, src, c.kind);
  const value = numberOf(ctx.state(c.entity));
  const level = !score || value == null ? levelOf(value, limits) : value >= limits.raised ? "good" : value >= limits.high ? "raised" : "high";
  return { ...c, value, limits, level };
}

export function tilesOf(ctx, src, room, station = null) {
  const out = [];
  for (const kind of KINDS) {
    const { channel } = resolveAir(src, { room, station, kind }, id => src.readings[kind].some(c => c.entity === id && shown(ctx,c)));
    if (channel) out.push(tileFor(ctx, src, channel));
  }
  return out;
}

function scoreShown(ctx, src, score) {
  return shown(ctx, score) && KINDS.some(k => src.readings[k].some(c =>
    c.station === score.station && shown(ctx, c)));
}

export function scoreTile(ctx, src, station = null) {
  const scores = src.readings.score.filter(c => (!station || c.station === station) && scoreShown(ctx,src,c));
  return scores.length === 1 ? tileFor(ctx, src, scores[0]) : null;
}

export function roomTiles(ctx, src, room) {
  return [...KINDS.slice(1), "score"].flatMap(k => src.readings[k]
    .filter(c => c.room === room && (k === "score" ? scoreShown(ctx,src,c) : shown(ctx,c))).map(c => tileFor(ctx, src, c)));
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
    if (v == null || !(v > limit)) break;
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
  for (let i = rows.length - 1; i >= 0 && rows[i].mean > high; i--) {
    if (rows[i].beforeGap || (since != null && since - rows[i].t > HOUR)) break;
    since = rows[i].t;
  }
  return since;
}

// ---- History: one series set = a measurement with its event sources, over 4 or 24 hours ----

let sessions = new WeakMap();
export const clearAirSeries = () => { sessions = new WeakMap(); };

// A changed visible set invalidates late replies even after a hide → show cycle.
const scopes = new WeakMap();
let generation = 0;
export function airScope(ctx, src) {
  const configured = src.stations.flatMap(s => s.channels);
  const channels = configured.filter(c => shown(ctx, c));
  const eventIds = entitiesOf(src).filter(id => ctx.hass?.states?.[id]);
  const lost = configured.filter(c => ["unavailable","unknown"].includes(ctx.hass?.states?.[c.entity]?.state)).map(c => c.entity);
  const binding = JSON.stringify([channels.map(c => [c.entity, c.binding]), eventIds, lost]);
  const session = sessionOf(ctx.hass), user = ctx.hass?.user?.id;
  const owner = ctx.airSelection ?? src;
  const prev = scopes.get(owner);
  if (prev && prev.session === session && prev.user === user && prev.scope.binding === binding) return prev.scope;
  const starts = Object.fromEntries(channels.filter(c => c.fromMs != null).map(c => [c.entity, c.fromMs]));
  // Preserve the requested source range. Insert observed gaps even if
  // Recorder has not persisted them by the time the source recovers.
  const now = ctx.now?.().getTime() ?? Date.now();
  const same = prev?.session === session && prev?.user === user;
  const gaps = {}, outages = {};
  const bindings = Object.fromEntries(configured.map(c => [c.entity, c.binding]));
  for (const [id, source] of Object.entries(bindings)) {
    const intervals = same && prev.bindings[id] === source
      ? (prev.scope.outages[id] ?? []).filter(([, to]) => to == null || to >= now - 24 * HOUR) : [];
    const last = intervals.at(-1);
    const open = last && last[1] == null;
    if (lost.includes(id) && !open) {
      // The first observation can already be partway through an outage.
      const changed = Date.parse(ctx.hass.states[id].last_changed);
      intervals.push([Number.isFinite(changed) ? Math.min(changed, now) : now, null]);
    } else if (open && !lost.includes(id)) {
      // The page may have been away since the loss. The current reading
      // establishes an upper bound until Recorder supplies the first one.
      const state = ctx.hass.states?.[id];
      const changed = Date.parse(state?.last_changed);
      const back = changed > last[0] && Number.isFinite(Number(state.state)) ? Math.min(changed, now) : now;
      intervals[intervals.length - 1] = [last[0], back];
    }
    if (intervals.length) {
      outages[id] = intervals;
      gaps[id] = intervals.map(([from]) => from);
    }
  }
  const scope = { binding, starts, gaps, outages, epoch: ++generation };
  scopes.set(owner, { session, user, scope, bindings });
  return scope;
}

// {points: [{t, v}], intervals: [{state, from, to}], pair, start, end}; the same promise for the same
// set within 5 minutes (30 s after a failure), so neither updates nor redraws ask the database again.
export function airSeries(hass, entity, events, hours, now = Date.now(), scope = {}) {
  if (!entity || typeof hass?.callWS !== "function") return Promise.resolve(null);
  const overlay = eventsOf(events, entity);
  const pair = overlay && overlay.sources.every(id => !hass.states || hass.states[id]) ? overlay : null;
  const contact = pair?.display === "bands" && pair.sources.length === 1
    ? hass.states?.[pair.sources[0]] : null;
  const key = JSON.stringify([entity, pair, hours, scope, contact?.state, contact?.last_changed]);
  const end = now;
  const start = Math.max(now - hours * HOUR, scope.fromMs ?? 0);
  return cachedRead(sessions, hass, now, key, null, async entry => {
    const r = await airHistory(hass, entity, pair, start, end);
    // HA can notify the screen before Recorder persists the new contact state.
    // Use the normal short retry window until the latest transition arrives.
    const changed = Date.parse(contact?.last_changed);
    if (changed > start && (r.intervals.at(-1)?.from ?? 0) < changed - 2) entry.failed = true;
    const points = scope.fromMs == null ? [...r.points] : r.points.filter(p => p.t >= scope.fromMs);
    for (const t of scope.gaps ?? []) if (t >= start && t <= end) points.push({t, v:null});
    if (scope.gaps?.length) points.sort((a,b) => a.t - b.t);
    return { points, intervals:r.intervals, pair, start, end };
  });
}

export function bandLegend(ctx, pair) {
  const contact = pair.sources.length === 1 ? ctx.hass.states?.[pair.sources[0]] : null;
  return contact?.attributes?.device_class === "window"
    ? ctx.t("ng.air.legend_window")
    : ctx.t("ng.air.legend", { label: pair.label });
}

// The value a step series held at time t (the last point at or before it), or null.
export function valueAt(points, t) {
  let v = null;
  for (const p of points) { if (p.t > t) break; v = p.v; }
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

// Overview cards share the same scope, grants and helper rules as the Air page.
export function overviewAir(ctx, rooms) {
  const config = { ...ctx.config, rooms:ctx.config?.rooms ?? rooms };
  let entities, devices, src;
  function current(context) {
    const hass = context.hass;
    if (!src || entities !== hass?.entities || devices !== hass?.devices) {
      entities = hass?.entities;
      devices = hass?.devices;
      src = airSources(config, airMetadata(config, hass, context.airSelection));
    }
    return src;
  }
  function visible(context, room, kind = "co2") {
    const id = room?.[kind === "pm2_5" ? "pm25" : kind];
    const matches = current(context).readings[kind].filter(c => c.entity === id);
    const c = matches[0];
    // Generated layout keys can have positional suffixes. A declared room
    // verifies the source independently. A label cannot override HA placement.
    return matches.length === 1 && !c.misplaced && shown(context, c)
      && (!c.room || c.room === room.id || (!!c.declaredRoom && !room.temperature && !room.humidity));
  }
  function placed(context, room) {
    // Only an air-only slot may carry a generated suffix. Never use a
    // conflicting climate room as the location of that source.
    if (!visible(context, room)) return false;
    const source = current(context).readings.co2.find(c => c.entity === room.co2);
    if (!source?.room) return false;
    return source.room === room.id || (!!source.declaredRoom && !room.temperature && !room.humidity
      && room.id?.startsWith(source.room + "_") && /^(_[0-9]+)+$/.test(room.id.slice(source.room.length)));
  }
  function onPlan(context, area, id) {
    const channels = current(context).readings.co2;
    if (!channels.length) return shown(context, {entity:id, kind:"co2"});
    return channels.some(c => c.entity === id && c.room === area && !c.misplaced && shown(context,c));
  }
  function allowsFact(context, id, area) {
    const matches = current(context).readings.co2.filter(c => c.entity === id);
    const [c] = matches;
    return matches.length === 1 && !!c.room && (!area || area === c.room) &&
      !c.misplaced && shown(context, c) && context.state(id).available;
  }
  const switches = current(ctx).stations.flatMap(s => s.channels).map(c => c.show).filter(Boolean);
  return { visible, placed, onPlan, allowsFact, switches:[...new Set(switches)], scope:context => airScope(context, current(context)) };
}
