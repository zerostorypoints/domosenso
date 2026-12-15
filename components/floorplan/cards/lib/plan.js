// The plan model of the floor plan card: pure functions over the plan document and Home Assistant's
// frontend registries. No DOM. Every edit returns a new document, or null when it is refused, so the
// card can ignore a refused gesture without checking state. Shapes mirror tools/domosenso_cli/floorplan_doc.py.

import { pointInPolygon, centroid, interiorPoint, splitPolygon, joinPolygons, snapToEdge } from "./geometry.js";
import { language } from "./i18n.js";
import { rolesOf, categoryById, FALLBACK } from "./categories.js";
import { DERIVED_PLATFORMS, CARD_TYPE, usable, scanForm, extract } from "./shared.js";

// What other components copy verbatim (lib/shared.js), part of this module's surface as before.
export { DERIVED_PLATFORMS, usable, scanForm, extract };

export const POINT_CLASSES = ["temperature", "humidity", "illuminance", "moisture", "carbon_dioxide", "pm25"];
export const SCHEMA_VERSION = 1;
const SPREAD_M = 0.3;   // m: the radius sensors put down together are spread on, so none hides another
const BELOW_M = 0.6;    // m: auto-placed sensors sit this far under the centroid, clear of the labels
const TALL_M = 2;       // m: ... in a room at least this tall; a lower one has no room for it
const SAME = 1e-9;   // joinPolygons compares corners with this absolute tolerance

// A millimetre, as floorplan_doc.py compares: finer values are drag noise, and a saved plan with
// them would read as changed on every `floorplan push`. The + 0 turns -0 into 0.
const mm = (v) => Math.round(v * 1000) / 1000 + 0;
const mmPt = ([x, y]) => [mm(x), mm(y)];

export function supported(doc) {
  return !!doc && typeof doc === "object" && doc.schema === SCHEMA_VERSION && Array.isArray(doc.floors);
}

export function emptyPlan(floorIds) {
  return { schema: SCHEMA_VERSION, floors: floorIds.map((floor_id) => ({ floor_id, rooms: [], points: [] })) };
}

const keyOf = (point) => point.device_id ?? point.entity_id;
// Every device or entity a point stands for: its own, and the devices joined to it as the same
// hardware (`also`, Amendment 5 stage 2).
export const keysOf = (point) => [keyOf(point), ...(point.also || [])];
const onPlan = (doc) => new Set(doc.floors.flatMap((f) => f.points.flatMap(keysOf)));
const floorIndex = (doc, floorId) => doc.floors.findIndex((f) => f.floor_id === floorId);
const sameXY = (p, q) => Math.abs(p[0] - q[0]) <= SAME && Math.abs(p[1] - q[1]) <= SAME;

// A new doc with the floor replaced by fn(floor); fn returns null to refuse. Wall materials (SPEC-044)
// whose point is no longer on a room edge go: floorplan_doc.py refuses a plan that keeps one.
export function editFloor(doc, floorId, fn) {
  const i = floorIndex(doc, floorId);
  if (i < 0) return null;
  const floor = fn(doc.floors[i]);
  if (!floor) return null;
  return { ...doc, floors: doc.floors.map((f, j) => (j === i ? pruneSeats(pruneWalls(floor)) : f)) };
}

// lib/openings.js SHARED_M and floorplan_doc.py _WALL_TOLERANCE: a wall's point this close to an edge is on it.
const WALL_M = 0.05;
const onSomeEdge = (floor, at) => floor.rooms.some((r) => snapToEdge(r.polygon, at, WALL_M));

function pruneWalls(floor) {
  if (!Array.isArray(floor.walls)) return floor;
  const walls = floor.walls.filter((w) => onSomeEdge(floor, w.at));
  if (walls.length === floor.walls.length) return floor;
  const { walls: _, ...rest } = floor;
  return walls.length ? { ...rest, walls } : rest;
}

// Listening seats (SPEC-094): one per room, standing in it. A seat a reshape left outside every room
// goes, and of two in one room (two rooms joined) the first stays.
function pruneSeats(floor) {
  if (!Array.isArray(floor.listening_seats)) return floor;
  const taken = new Set();
  const seats = floor.listening_seats.filter((s) => {
    const room = floor.rooms.find((r) => pointInPolygon([s.x, s.y], r.polygon));
    if (!room || taken.has(room.area_id)) return false;
    taken.add(room.area_id);
    return true;
  });
  if (seats.length === floor.listening_seats.length) return floor;
  const { listening_seats: _, ...rest } = floor;
  return seats.length ? { ...rest, listening_seats: seats } : rest;
}

function editRoom(doc, floorId, areaId, fn) {
  return editFloor(doc, floorId, (floor) => {
    const k = floor.rooms.findIndex((r) => r.area_id === areaId);
    if (k < 0) return null;
    const polygon = fn(floor.rooms[k].polygon);
    if (!polygon) return null;
    return { ...floor, rooms: floor.rooms.map((r, j) => (j === k ? { ...r, polygon } : r)) };
  });
}

// ---- candidates: what can be put on the plan --------------------------------------------------

function isPointEntity(hass, entityId) {
  if (entityId.startsWith("plant.")) return true;
  // Without a registry entry the platform is unknown: such an entity stays a candidate.
  if (DERIVED_PLATFORMS.includes(hass.entities?.[entityId]?.platform)) return false;
  const cls = hass.states?.[entityId]?.attributes?.device_class;
  return POINT_CLASSES.includes(cls);
}

// A reading template exposes the entity of the physical sensor it reads.
function plantReadingSource(hass, id) {
  return hass.states?.[id]?.attributes?.source_entity;
}

// Follow changes to a template's source independently of changes to its numeric reading.
export function plantSourceStamp(hass, plantIds) {
  return JSON.stringify(plantIds.map((id) => Object.entries(hass.states?.[id]?.attributes?.sensors || {})
    .map(([kind, sensor]) => [kind, sensor, plantReadingSource(hass, sensor)])));
}

export function registryDeviceEntities(entities) {
  const byDevice = new Map();
  for (const [id, reg] of Object.entries(entities)) {
    if (!reg.device_id) continue;
    if (!byDevice.has(reg.device_id)) byDevice.set(reg.device_id, []);
    byDevice.get(reg.device_id).push(id);
  }
  return byDevice;
}

export function plantProbeOwners(hass, plantIds, byDevice = registryDeviceEntities(hass.entities || {})) {
  const entities = hass.entities || {};
  const resolve = (id) => {
    if (typeof id !== "string" || !id.startsWith("sensor.")) return null;
    const source = plantReadingSource(hass, id);
    if (entities[id]?.device_id) return id;
    return typeof source === "string" && source.startsWith("sensor.") && entities[source]?.device_id ? source : null;
  };
  const owners = new Map();
  for (const plant of plantIds) {
    const sensors = hass.states?.[plant]?.attributes?.sensors;
    const soil = resolve(sensors?.moisture);
    const device = entities[soil]?.device_id;
    const point = entities[plant]?.device_id ?? plant;
    if (!device || point === device) continue;
    const readings = new Set(Object.values(sensors).map(resolve));
    if (![...readings].every((id) => entities[id]?.device_id === device)) continue;
    const independent = (byDevice.get(device) || []).some((id) => {
      if (readings.has(id) || !usable(hass, id, entities[id])) return false;
      if (id.startsWith("sensor.")) return isPointEntity(hass, id);
      if (id.startsWith("binary_sensor.")) return PRESENCE_CLASSES.includes(hass.states?.[id]?.attributes?.device_class);
      return true;
    });
    if (independent) continue;
    owners.set(device, owners.has(device) ? null : { plant, point });
  }
  return new Map([...owners].filter(([, owner]) => owner !== null));
}

// A saved automatic point adds nothing once the pot is represented. Keep deliberate placements,
// explicit network bindings, and points that still represent multiple devices.
export function hidePlantProbePlaceholders(floor, owners) {
  const represented = new Set(floor.points.flatMap(keysOf));
  const points = floor.points.filter((point) => {
    const owner = owners.get(point.device_id);
    return !owner || point.placed !== false || point.also?.length || point.mac
      || !(represented.has(owner.plant) || represented.has(owner.point));
  });
  return points.length === floor.points.length ? floor : { ...floor, points };
}

// What can be put on the plan (SPEC-028 Amendment 5): every enabled hardware device with a usable
// entity whose category is placeable, and an entity without a device when it is a plant or a point
// class. `entities` are the readings a marker shows (point classes and plants); a device whose
// entities a plant names as its `sensors` joins that plant instead of being a point of its own.
export function candidates(hass, entryDomains = {}) {
  const devices = hass.devices || {};
  const plantSensors = new Set(Object.keys(hass.states || {}).filter((id) => id.startsWith("plant."))
    .flatMap((id) => Object.values(hass.states[id].attributes?.sensors || {})));
  const children = new Map();
  for (const d of Object.values(devices)) {
    if (d.via_device_id && !d.disabled_by && d.entry_type !== "service") {
      children.set(d.via_device_id, (children.get(d.via_device_id) || 0) + 1);
    }
  }
  const byDevice = new Map();
  const loose = [];
  const ids = new Set([...Object.keys(hass.entities || {}), ...Object.keys(hass.states || {})]);
  for (const id of [...ids].sort()) {
    const reg = hass.entities?.[id] || {};
    if (!usable(hass, id, reg)) continue;
    if (reg.device_id) {
      if (!byDevice.has(reg.device_id)) byDevice.set(reg.device_id, []);
      byDevice.get(reg.device_id).push(id);
    } else if (isPointEntity(hass, id)) loose.push(id);
  }
  const out = [];
  for (const [key, own] of byDevice) {
    const device = devices[key];
    if (!device || device.disabled_by || device.entry_type === "service") continue;
    if (own.some((id) => plantSensors.has(id))) continue;
    const roles = rolesOf(scanForm(hass, own, device, (children.get(key) || 0) > 0, entryDomains));
    const cat = roles[0];
    if (!categoryById(cat.id)?.placeable) continue;
    // The entity's own area wins over its device's.
    const area = own.map((id) => hass.entities?.[id]?.area_id).find(Boolean) ?? device.area_id ?? null;
    out.push({ key, kind: "device", area_id: area, entities: own.filter((id) => isPointEntity(hass, id)),
      category: cat.id, marker: cat.marker, roles: roles.map((r) => r.id) });
  }
  for (const id of loose) {
    const roles = rolesOf(scanForm(hass, [id], null, false, entryDomains));
    const cat = roles[0];
    if (!categoryById(cat.id)?.placeable) continue;
    out.push({ key: id, kind: "entity", area_id: hass.entities?.[id]?.area_id ?? plantArea(hass, id), entities: [id],
      category: cat.id, marker: cat.marker, roles: roles.map((r) => r.id) });
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// The category a point shows: its override, else what its device or entity is (a point whose
// device is gone keeps the fallback).
// `byKey`: candidates by key, when the caller has them (a draw asks for every point).
export function pointCategory(hass, point, byKey = null) {
  const override = point.category && categoryById(point.category);
  const key = keyOf(point);
  const c = byKey ? byKey.get(key) : candidates(hass).find((x) => x.key === key);
  // An override replaces the category; the further roles (what the device also senses) stay.
  const further = (c?.roles || []).slice(1);
  if (override) {
    return { id: override.id, marker: c && c.category === override.id ? c.marker : override.marker,
      roles: [override.id, ...further.filter((r) => r !== override.id)] };
  }
  if (c) return { id: c.category, marker: c.marker, roles: c.roles };
  return { id: FALLBACK.id, marker: FALLBACK.marker, roles: [FALLBACK.id] };
}

// The presence and contact sensors of a point's devices (the classes the security category's rules
// name), for its tooltip: a radar on a proxy, a door contact.
const PRESENCE_CLASSES = ["motion", "occupancy", "presence", "door", "window", "opening"];
export function presenceEntities(hass, point) {
  const keys = new Set(keysOf(point));
  return Object.values(hass.entities || {})
    .filter((e) => keys.has(e.device_id) && e.entity_id.startsWith("binary_sensor.") && !e.entity_category && !e.hidden
      && PRESENCE_CLASSES.includes(hass.states?.[e.entity_id]?.attributes?.device_class))
    .map((e) => e.entity_id);
}

// A comparable form of a room name: no case, no spaces, no diacritics ("Hobby Raum" = "Hobbyraum").
const roomKey = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "").toLowerCase();

// The area a plant without one stands in: the HA area named like its room in any language the plants
// component gives (domosenso_room, domosenso_rooms), so the room is entered once, as the HA area.
function plantArea(hass, entityId) {
  if (!entityId.startsWith("plant.")) return null;
  const attrs = hass.states?.[entityId]?.attributes || {};
  const names = new Set([attrs.domosenso_room, ...Object.values(attrs.domosenso_rooms || {})]
    .filter(Boolean).map(roomKey));
  if (!names.size) return null;
  return Object.values(hass.areas || {}).find((a) => names.has(roomKey(a.name)))?.area_id ?? null;
}

// n points round `pt` on a circle of SPREAD_M, the first to the right; one point is `pt` itself.
function spread([x, y], n) {
  if (n === 1) return [mmPt([x, y])];
  return Array.from({ length: n }, (_, i) => mmPt([x + SPREAD_M * Math.cos((2 * Math.PI * i) / n),
    y + SPREAD_M * Math.sin((2 * Math.PI * i) / n)]));
}

const pointOf = (c, [x, y], placed) => (c.kind === "device"
  ? { device_id: c.key, x, y, placed }
  : { entity_id: c.key, x, y, placed });
const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

// The room's name and floor area are drawn at its centroid; sensors put there would cover them.
// In an L-shaped or other concave room the shifted point, or the centroid itself, can lie outside:
// then the centroid, else a point surely inside.
function underLabels(polygon) {
  const [x, y] = centroid(polygon);
  const ys = polygon.map((p) => p[1]);
  const below = [x, y + BELOW_M];
  if (Math.max(...ys) - Math.min(...ys) >= TALL_M && pointInPolygon(below, polygon)) return below;
  return pointInPolygon([x, y], polygon) ? [x, y] : interiorPoint(polygon);
}

// `cands`: candidates(hass), when the caller has them (the card keeps them per registry).
export function autoPlace(doc, hass, floorId, cands = candidates(hass)) {
  const floor = doc.floors[floorIndex(doc, floorId)];
  if (!floor) return doc;
  const placed = onPlan(doc);
  const perRoom = new Map();
  for (const c of cands) {
    if (placed.has(c.key)) continue;
    const room = floor.rooms.find((r) => r.area_id === c.area_id);
    if (!room) continue;
    if (!perRoom.has(room)) perRoom.set(room, []);
    perRoom.get(room).push(c);
  }
  const added = [];
  for (const [room, cs] of perRoom) {
    const sorted = [...cs].sort(byKey);
    const centre = underLabels(room.polygon);
    const at = spread(centre, sorted.length).map((p) => (pointInPolygon(p, room.polygon) ? p : mmPt(centre)));
    sorted.forEach((c, i) => added.push(pointOf(c, at[i], false)));
  }
  if (!added.length) return doc;
  return editFloor(doc, floorId, (f) => ({ ...f, points: [...f.points, ...added] }));
}

export function tray(doc, hass, cands = candidates(hass)) {
  const placed = onPlan(doc);
  return cands.filter((c) => !placed.has(c.key));
}

export function candidateName(hass, c) {
  if (c.kind === "device") {
    const dev = hass.devices?.[c.key];
    return dev?.name_by_user || dev?.name || c.key;
  }
  return hass.states?.[c.key]?.attributes?.friendly_name || c.key;
}

// A point's name, as the tray named it before it was placed.
export function pointName(hass, point) {
  return candidateName(hass, point.device_id ? { kind: "device", key: point.device_id } : { kind: "entity", key: point.entity_id });
}

// Which room a candidate belongs in, for grouping the tray: its area, else for a plant the room the
// plants component gives it (domosenso_room, or per language domosenso_rooms), else null.
export function roomHint(hass, candidate) {
  if (candidate.area_id) {
    return { key: candidate.area_id, name: hass.areas?.[candidate.area_id]?.name || candidate.area_id };
  }
  for (const id of candidate.entities) {
    if (!id.startsWith("plant.")) continue;
    const attrs = hass.states?.[id]?.attributes || {};
    const text = attrs.domosenso_rooms?.[language(hass)] || attrs.domosenso_room;
    if (text) return { key: `label:${text}`, name: String(text) };
  }
  return null;
}

// The tray as groups by room hint, by name; the group without a room ("none", name null) last.
export function trayGroups(doc, hass, cands = candidates(hass)) {
  const groups = new Map();
  for (const c of tray(doc, hass, cands)) {
    const hint = roomHint(hass, c) ?? { key: "none", name: null };
    if (!groups.has(hint.key)) groups.set(hint.key, { ...hint, items: [] });
    groups.get(hint.key).items.push(c);
  }
  const names = (a, b) => a.localeCompare(b, language(hass));
  // Inside a room, by category (their order), then by name.
  const rank = (c) => categoryById(c.category)?.order ?? Infinity;
  for (const g of groups.values()) {
    g.items.sort((a, b) => rank(a) - rank(b) || names(candidateName(hass, a), candidateName(hass, b)) || byKey(a, b));
  }
  return [...groups.values()].sort((a, b) => (a.name === null) - (b.name === null)
    || (a.name !== null && names(a.name, b.name)));
}

export function roomOf(doc, floorId, pt) {
  const floor = doc.floors[floorIndex(doc, floorId)];
  return floor?.rooms.find((r) => pointInPolygon(pt, r.polygon))?.area_id ?? null;
}

// The home inputs' room for an HA area (the card option `rooms`, as a host passes the home's
// rooms: {id, name, area?, climate?}; a room without `area` names its id): null when none.
export function homeRoom(rooms, areaId) {
  if (!Array.isArray(rooms) || !areaId) return null;
  return rooms.find((r) => r && (r.area ?? r.id) === areaId) ?? null;
}

// A name, or a name per language: HA's language, else en, else the only one.
function nameIn(name, hass) {
  if (typeof name === "string") return name;
  if (!name || typeof name !== "object") return null;
  const lang = hass?.locale?.language ?? hass?.language;
  const values = Object.values(name);
  return name[lang] ?? name.en ?? (values.length === 1 ? values[0] : null);
}

// A room's name: the home inputs' (decision record of #219, agreement 11), else HA's area name,
// else the area id (missing: true).
export function roomLabel(room, hass, rooms) {
  const own = nameIn(homeRoom(rooms, room.area_id)?.name, hass);
  if (own) return { text: own, missing: false };
  const name = hass.areas?.[room.area_id]?.name;
  return name ? { text: name, missing: false } : { text: room.area_id, missing: true };
}

// ---- edits -----------------------------------------------------------------------------------

// A tray candidate dropped on the plan: placed, since the user chose the spot.
export function addPoint(doc, floorId, candidate, pt) {
  const [x, y] = mmPt(pt);
  if (onPlan(doc).has(candidate.key)) return null;
  const point = pointOf(candidate, [x, y], true);
  return editFloor(doc, floorId, (floor) => ({ ...floor, points: [...floor.points, point] }));
}

// A tray group dropped on the plan: rough positions round the drop point, fine-tuned one by one.
export function addPoints(doc, floorId, cands, pt) {
  const placed = onPlan(doc);
  if (!cands.length || cands.some((c) => placed.has(c.key))) return null;
  const sorted = [...cands].sort(byKey);
  const at = spread(pt, sorted.length);
  const points = sorted.map((c, i) => pointOf(c, at[i], false));
  return editFloor(doc, floorId, (floor) => ({ ...floor, points: [...floor.points, ...points] }));
}

// Join a device to a point as the same hardware (an amplifier its own integration, Cast and DLNA
// each list). Only a device, onto a device point, and only one not on the plan yet.
export function joinPoint(doc, floorId, key, candidate) {
  if (candidate.kind !== "device" || onPlan(doc).has(candidate.key)) return null;
  return editFloor(doc, floorId, (floor) => {
    const k = floor.points.findIndex((p) => keyOf(p) === key);
    if (k < 0 || !floor.points[k].device_id) return null;
    const point = { ...floor.points[k], also: [...(floor.points[k].also || []), candidate.key] };
    return { ...floor, points: floor.points.map((p, j) => (j === k ? point : p)) };
  });
}

// Take a joined device off a point again: it goes back to the tray.
export function separatePoint(doc, floorId, key, deviceId) {
  return editFloor(doc, floorId, (floor) => {
    const k = floor.points.findIndex((p) => keyOf(p) === key);
    if (k < 0 || !(floor.points[k].also || []).includes(deviceId)) return null;
    const { also, ...rest } = floor.points[k];
    const left = also.filter((id) => id !== deviceId);
    const point = left.length ? { ...rest, also: left } : rest;
    return { ...floor, points: floor.points.map((p, j) => (j === k ? point : p)) };
  });
}

// The registry's links between points on the plan: a device and the one it reaches Home Assistant
// through (via_device_id: a bulb and its bridge, a sensor and its hub), each point once per pair.
export function registryLinks(hass, points) {
  const pointOfKey = new Map(points.flatMap((p) => keysOf(p).map((k) => [k, keyOf(p)])));
  const seen = new Set();
  const links = [];
  for (const [key, from] of pointOfKey) {
    const to = pointOfKey.get(hass.devices?.[key]?.via_device_id);
    const pair = `${from}\n${to}`;
    if (!to || to === from || seen.has(pair)) continue;
    seen.add(pair);
    links.push({ from, to });
  }
  return links;
}

// Override a point's category, or drop the override when `id` is what the point is anyway (`own`).
export function setPointCategory(doc, floorId, key, id, own) {
  return editFloor(doc, floorId, (floor) => {
    const k = floor.points.findIndex((p) => keyOf(p) === key);
    if (k < 0 || !categoryById(id)?.placeable) return null;
    const { category, ...rest } = floor.points[k];
    const point = id === own ? rest : { ...rest, category: id };
    return { ...floor, points: floor.points.map((p, j) => (j === k ? point : p)) };
  });
}

export function movePoint(doc, floorId, key, pt) {
  const [x, y] = mmPt(pt);
  return editFloor(doc, floorId, (floor) => {
    if (!floor.points.some((p) => keyOf(p) === key)) return null;
    return { ...floor, points: floor.points.map((p) => (keyOf(p) === key ? { ...p, x, y, placed: true } : p)) };
  });
}

// A corner shared with another room moves with it: joinPolygons only joins rooms whose corners are identical.
export function moveCorner(doc, floorId, areaId, index, to) {
  const pt = mmPt(to);
  return editFloor(doc, floorId, (floor) => {
    const room = floor.rooms.find((r) => r.area_id === areaId);
    const from = room?.polygon[index];
    if (!from) return null;
    const move = (p) => (sameXY(p, from) ? [pt[0], pt[1]] : p);
    const out = {
      ...floor,
      rooms: floor.rooms.map((r) => (r.area_id === areaId
        ? { ...r, polygon: r.polygon.map((p, i) => (i === index ? [pt[0], pt[1]] : p)) }
        : { ...r, polygon: r.polygon.map(move) })),
    };
    return floor.walls ? { ...out, walls: floor.walls.map((w) => carryWall(floor, w, from, pt)) } : out;
  });
}

// A wall material on an edge that ends in the moved corner keeps its place along that edge
// (the same fraction from the edge's fixed end); one on an unmoved edge stays where it is.
function carryWall(floor, wall, from, to) {
  let moved = null;
  for (const { polygon } of floor.rooms) {
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      if (!snapToEdge([a, b], wall.at, WALL_M)) continue;
      const fixed = sameXY(a, from) ? b : sameXY(b, from) ? a : null;
      if (!fixed) return wall;
      moved ??= { fixed, len: Math.hypot(from[0] - fixed[0], from[1] - fixed[1]) };
    }
  }
  if (!moved || moved.len < 1e-9) return wall;
  const { fixed, len } = moved;
  const t = Math.hypot(wall.at[0] - fixed[0], wall.at[1] - fixed[1]) / len;
  return { ...wall, at: mmPt([fixed[0] + t * (to[0] - fixed[0]), fixed[1] + t * (to[1] - fixed[1])]) };
}

// Inserts a corner between corner `edge` and the next one.
export function insertCorner(doc, floorId, areaId, edge, pt) {
  return editRoom(doc, floorId, areaId, (poly) => {
    if (!(edge >= 0 && edge < poly.length)) return null;
    return [...poly.slice(0, edge + 1), mmPt(pt), ...poly.slice(edge + 1)];
  });
}

export function removeCorner(doc, floorId, areaId, index) {
  return editRoom(doc, floorId, areaId, (poly) => {
    if (poly.length <= 3 || !(index >= 0 && index < poly.length)) return null;
    return poly.filter((_, i) => i !== index);
  });
}

// The first half keeps the area, the second becomes newAreaId (which must not have a room on this floor).
// ---- listening seats (SPEC-094): a point per room, `{x, y}` on the floor like the speakers --------

// The room's listening seat moved to `pt` (put there when it had none); null outside every room.
export function setSeat(doc, floorId, pt) {
  return editFloor(doc, floorId, (floor) => {
    const room = floor.rooms.find((r) => pointInPolygon(pt, r.polygon));
    if (!room) return null;
    const others = (floor.listening_seats || []).filter((s) => !pointInPolygon([s.x, s.y], room.polygon));
    return { ...floor, listening_seats: [...others, { x: mm(pt[0]), y: mm(pt[1]) }] };
  });
}

// The floor without its seat number `index`; null when there is none.
export function removeSeat(doc, floorId, index) {
  return editFloor(doc, floorId, (floor) => {
    const seats = floor.listening_seats || [];
    if (!seats[index]) return null;
    const { listening_seats: _, ...rest } = floor;
    const kept = seats.filter((_s, i) => i !== index);
    return kept.length ? { ...rest, listening_seats: kept } : rest;
  });
}

// ---- open spaces (Amendment 7): rooms open to each other without doors -------------------------

// A floor's open spaces that hold: areas that are rooms of the floor, each once, groups of two or more.
export function openSpaces(floor) {
  const rooms = new Set((floor?.rooms || []).map((r) => r.area_id));
  const seen = new Set();
  const out = [];
  for (const group of floor?.open_spaces || []) {
    const kept = [];
    for (const area of Array.isArray(group) ? group : []) {
      if (rooms.has(area) && !seen.has(area)) {
        seen.add(area);
        kept.push(area);
      }
    }
    if (kept.length >= 2) out.push(kept);
  }
  return out;
}

// The floor with its open spaces set to `groups` (groups of one dropped; no key when none is left).
function withGroups(floor, groups) {
  const kept = groups.filter((g) => g.length >= 2);
  const { open_spaces: _, ...rest } = floor;
  return kept.length ? { ...rest, open_spaces: kept } : rest;
}

// Groups with `fn(area)` applied to every area: an area id, or null to take it out.
const mapGroups = (floor, fn) => openSpaces(floor).map((g) => g.map(fn).filter(Boolean));

// Two rooms in one open space: a room already in one brings its group; two groups merge.
export function openRooms(doc, floorId, a, b) {
  return editFloor(doc, floorId, (floor) => {
    const rooms = new Set(floor.rooms.map((r) => r.area_id));
    if (a === b || !rooms.has(a) || !rooms.has(b)) return null;
    const groups = openSpaces(floor);
    const ga = groups.find((g) => g.includes(a)) ?? [a];
    const gb = groups.find((g) => g.includes(b)) ?? [b];
    if (ga === gb) return null;
    return withGroups(floor, [...groups.filter((g) => g !== ga && g !== gb), [...ga, ...gb]]);
  });
}

// The room out of its open space; null when it is in none.
export function closeRoom(doc, floorId, area) {
  return editFloor(doc, floorId, (floor) => {
    if (!openSpaces(floor).some((g) => g.includes(area))) return null;
    return withGroups(floor, mapGroups(floor, (x) => (x === area ? null : x)));
  });
}

// The walls two rooms of one open space show each other: parallel, within FACING_M, overlapping
// along their length. Each such wall's overlapping part, as [[x, y], [x, y]], once per room.
const FACING_M = 0.3;
export function facingWalls(floor) {
  const byArea = new Map((floor?.rooms || []).map((r) => [r.area_id, r.polygon]));
  const out = [];
  for (const group of openSpaces(floor)) {
    for (const a of group) {
      for (const b of group) {
        if (a === b) continue;
        const pa = byArea.get(a);
        const pb = byArea.get(b);
        pa.forEach((p, i) => {
          const q = pa[(i + 1) % pa.length];
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (len < 1e-9) return;
          const u = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
          let lo = Infinity;
          let hi = -Infinity;
          pb.forEach((r, j) => {
            const s = pb[(j + 1) % pb.length];
            const v = [s[0] - r[0], s[1] - r[1]];
            const vl = Math.hypot(...v);
            if (vl < 1e-9 || Math.abs(u[0] * v[1] - u[1] * v[0]) / vl > 1e-6) return;   // not parallel
            const off = (r[0] - p[0]) * -u[1] + (r[1] - p[1]) * u[0];
            if (Math.abs(off) > FACING_M) return;
            const t = [(r[0] - p[0]) * u[0] + (r[1] - p[1]) * u[1], (s[0] - p[0]) * u[0] + (s[1] - p[1]) * u[1]];
            const t0 = Math.max(0, Math.min(...t));
            const t1 = Math.min(len, Math.max(...t));
            if (t1 - t0 > 0.05) {
              lo = Math.min(lo, t0);
              hi = Math.max(hi, t1);
            }
          });
          if (hi > lo) out.push([[p[0] + u[0] * lo, p[1] + u[1] * lo], [p[0] + u[0] * hi, p[1] + u[1] * hi]]);
        });
      }
    }
  }
  return out;
}

// The plan (or null) with `fn(id)` applied to every id of `wifi.outdoor` (SPEC-044 Amendment 1): an id,
// a list of ids or null to take it out; each id once, and no key (no `wifi`) when nothing is left.
function withOutdoor(doc, fn) {
  if (!doc?.wifi?.outdoor) return doc;
  const list = [...new Set(doc.wifi.outdoor.flatMap((id) => [fn(id)].flat()).filter(Boolean))];
  const { outdoor: _, ...wifi } = doc.wifi;
  if (list.length) wifi.outdoor = list;
  const { wifi: __, ...rest } = doc;
  return Object.keys(wifi).length ? { ...rest, wifi } : rest;
}

// Both halves stay outdoors when the room was (and in its open space).
export function splitRoom(doc, floorId, areaId, a, b, newAreaId) {
  return withOutdoor(editFloor(doc, floorId, (floor) => {
    const k = floor.rooms.findIndex((r) => r.area_id === areaId);
    if (k < 0 || !newAreaId || floor.rooms.some((r) => r.area_id === newAreaId)) return null;
    // The chord's ends are snapped onto the walls, so they are rounded after the split; both halves
    // get the same rounded corner, which keeps them joinable.
    const halves = splitPolygon(floor.rooms[k].polygon, a, b)?.map((half) => half.map(mmPt));
    if (!halves) return null;
    const rooms = floor.rooms.map((r, j) => (j === k ? { ...r, polygon: halves[0] } : r));
    rooms.splice(k + 1, 0, { area_id: newAreaId, polygon: halves[1] });
    // Both halves stay in the room's open space.
    const groups = openSpaces(floor).map((g) => (g.includes(areaId) ? [...g, newAreaId] : g));
    return withGroups({ ...floor, rooms }, groups);
  }), (id) => (id === areaId ? [id, newAreaId] : id));
}

// The kept room keeps its own outdoor flag; the dropped room's goes.
export function joinRooms(doc, floorId, keepAreaId, dropAreaId) {
  return withOutdoor(editFloor(doc, floorId, (floor) => {
    const keep = floor.rooms.find((r) => r.area_id === keepAreaId);
    const drop = floor.rooms.find((r) => r.area_id === dropAreaId);
    if (!keep || !drop || keep === drop) return null;
    const polygon = joinPolygons(keep.polygon, drop.polygon);
    if (!polygon) return null;
    const rooms = floor.rooms.filter((r) => r !== drop).map((r) => (r === keep ? { ...r, polygon } : r));
    // The joined room is in both rooms' open spaces: they merge, the dropped room's place taken.
    const groups = openSpaces(floor);
    const touched = groups.filter((g) => g.includes(keepAreaId) || g.includes(dropAreaId));
    const merged = [...new Set(touched.flat().map((x) => (x === dropAreaId ? keepAreaId : x)))];
    return withGroups({ ...floor, rooms }, [...groups.filter((g) => !touched.includes(g)), merged]);
  }), (id) => (id === dropAreaId ? null : id));
}

export function linkRoom(doc, floorId, areaId, newAreaId) {
  return withOutdoor(editFloor(doc, floorId, (floor) => {
    if (!newAreaId || floor.rooms.some((r) => r.area_id === newAreaId)) return null;
    if (!floor.rooms.some((r) => r.area_id === areaId)) return null;
    const rooms = floor.rooms.map((r) => (r.area_id === areaId ? { ...r, area_id: newAreaId } : r));
    return withGroups({ ...floor, rooms }, mapGroups(floor, (x) => (x === areaId ? newAreaId : x)));
  }), (id) => (id === areaId ? newAreaId : id));
}

// The dashboard config with the card's plan replaced; every other key stays (floorplan_doc.dashboard_config).
export function withPlan(config, doc) {
  if (!Array.isArray(config.views)) return config;
  const swap = (card) => (card?.type === CARD_TYPE ? { ...card, plan: doc } : card);
  return {
    ...config,
    views: config.views.map((view) => (Array.isArray(view?.cards) ? { ...view, cards: view.cards.map(swap) } : view)),
  };
}

