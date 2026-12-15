import { test } from "node:test";
import assert from "node:assert/strict";
import {
  POINT_CLASSES, SCHEMA_VERSION, supported, emptyPlan, candidates, autoPlace, tray, roomOf, roomLabel, homeRoom,
  movePoint, moveCorner, insertCorner, removeCorner, splitRoom, joinRooms, linkRoom, withPlan,
  extract, addPoint, addPoints, DERIVED_PLATFORMS, roomHint, trayGroups, candidateName, keysOf, joinPoint,
  separatePoint, registryLinks, pointCategory, presenceEntities, openSpaces, openRooms, closeRoom, facingWalls,
  setSeat, removeSeat,
} from "./plan.js";
import { joinPolygons, centroid, pointInPolygon } from "./geometry.js";

const sq = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

const hass = {
  areas: {
    living_room: { area_id: "living_room", name: "Living room", floor_id: "ground" },
    kitchen: { area_id: "kitchen", name: "Kitchen", floor_id: "ground" },
  },
  devices: {
    d_temp: { id: "d_temp", area_id: "living_room" },
    d_light: { id: "d_light", area_id: "kitchen" },
    d_moved: { id: "d_moved", area_id: "kitchen" },
  },
  entities: {
    "sensor.temp": { entity_id: "sensor.temp", device_id: "d_temp" },
    "sensor.hum": { entity_id: "sensor.hum", device_id: "d_temp" },
    "light.lamp": { entity_id: "light.lamp", device_id: "d_light" },
    "sensor.moved": { entity_id: "sensor.moved", device_id: "d_moved", area_id: "living_room" },
    "plant.monstera": { entity_id: "plant.monstera", device_id: null, area_id: null },
    "sensor.garage_co2": { entity_id: "sensor.garage_co2", device_id: null, area_id: "office" },
  },
  states: {
    "sensor.temp": { state: "21", attributes: { device_class: "temperature" } },
    "sensor.hum": { state: "40", attributes: { device_class: "humidity" } },
    "light.lamp": { state: "on", attributes: {} },
    "sensor.moved": { state: "1", attributes: { device_class: "illuminance" } },
    "plant.monstera": { state: "ok", attributes: {} },
    "sensor.garage_co2": { state: "500", attributes: { device_class: "carbon_dioxide" } },
  },
};

const doc = () => ({
  schema: 1,
  floors: [{
    floor_id: "ground",
    rooms: [
      { area_id: "living_room", polygon: sq(0, 0, 4, 4) },
      { area_id: "kitchen", polygon: sq(4, 0, 3, 4) },
    ],
    points: [],
  }],
});

test("constants", () => {
  assert.deepEqual(POINT_CLASSES, ["temperature", "humidity", "illuminance", "moisture", "carbon_dioxide", "pm25"]);
  assert.equal(SCHEMA_VERSION, 1);
});

test("supported rejects another major and non-documents", () => {
  assert.equal(supported({ schema: 1, floors: [] }), true);
  assert.equal(supported({ schema: 2 }), false);
  assert.equal(supported(null), false);
});

test("emptyPlan has one empty floor per id, null included", () => {
  assert.deepEqual(emptyPlan([null]), { schema: 1, floors: [{ floor_id: null, rooms: [], points: [] }] });
});

test("candidates: device with two point entities is one candidate", () => {
  const c = candidates(hass).find((x) => x.key === "d_temp");
  assert.deepEqual(c, { key: "d_temp", kind: "device", area_id: "living_room", entities: ["sensor.hum", "sensor.temp"],
    category: "climate", marker: "circle", roles: ["climate"] });
});

test("candidates: a light-only device is a light, with no readings to show (Amendment 5)", () => {
  assert.deepEqual(candidates(hass).find((x) => x.key === "d_light"),
    { key: "d_light", kind: "device", area_id: "kitchen", entities: [], category: "light", marker: "circle", roles: ["light"] });
});

test("candidates: plant without a device, and a device-less sensor", () => {
  const all = candidates(hass);
  assert.deepEqual(all.find((x) => x.key === "plant.monstera"),
    { key: "plant.monstera", kind: "entity", area_id: null, entities: ["plant.monstera"], category: "plants", marker: "circle", roles: ["plants"] });
  assert.equal(all.find((x) => x.key === "sensor.garage_co2").area_id, "office");
});

test("candidates: an entity's own area overrides its device's", () => {
  assert.equal(candidates(hass).find((x) => x.key === "d_moved").area_id, "living_room");
});

test("autoPlace puts a lone candidate 0.6 m below its room centroid, under the labels, not placed", () => {
  const lone = autoPlace(doc(), { ...hass, entities: { "sensor.temp": hass.entities["sensor.temp"] } }, "ground");
  const p = lone.floors[0].points[0];
  const [cx, cy] = centroid(sq(0, 0, 4, 4));
  assert.deepEqual([p.device_id, p.x, p.y, p.placed], ["d_temp", cx, cy + 0.6, false]);
  assert.equal("entity_id" in p, false);
});

test("autoPlace: a room under 2 m tall keeps its sensors at the centroid", () => {
  const d = doc();
  d.floors[0].rooms[0].polygon = sq(0, 0, 4, 1.5);
  const lone = autoPlace(d, { ...hass, entities: { "sensor.temp": hass.entities["sensor.temp"] } }, "ground");
  assert.deepEqual([lone.floors[0].points[0].x, lone.floors[0].points[0].y], [2, 0.75]);
});

test("autoPlace spreads two sensors of one room 0.6 m apart on a circle below the labels", () => {
  // d_temp (its device's area) and d_moved (its entity's own area) are both in living_room.
  const out = autoPlace(doc(), hass, "ground");
  const pts = out.floors[0].points.filter((x) => x.device_id === "d_moved" || x.device_id === "d_temp");
  const [cx, cy] = centroid(sq(0, 0, 4, 4));
  assert.deepEqual(pts.map((p) => [p.device_id, p.x, p.y, p.placed]).sort(), [
    ["d_moved", cx + 0.3, cy + 0.6, false],     // by key: d_moved first, at angle 0
    ["d_temp", cx - 0.3, cy + 0.6, false],
  ]);
  assert.ok(Math.abs(Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) - 0.6) < 1e-9);
});

test("autoPlace leaves candidates without a room in the tray and keeps placed points", () => {
  const d = doc();
  d.floors[0].points.push({ device_id: "d_temp", x: 1, y: 1, placed: true });
  const out = autoPlace(d, hass, "ground");
  assert.deepEqual(out.floors[0].points.filter((x) => x.device_id === "d_temp"), [{ device_id: "d_temp", x: 1, y: 1, placed: true }]);
  assert.equal(out.floors[0].points.some((x) => x.entity_id === "plant.monstera"), false);
  assert.deepEqual(tray(out, hass).map((x) => x.key).sort(), ["plant.monstera", "sensor.garage_co2"]);
  assert.equal(d.floors[0].points.length, 1, "input untouched");
});

test("roomOf and roomLabel", () => {
  assert.equal(roomOf(doc(), "ground", [5, 1]), "kitchen");
  assert.equal(roomOf(doc(), "ground", [20, 1]), null);
  assert.deepEqual(roomLabel({ area_id: "kitchen" }, hass), { text: "Kitchen", missing: false });
  assert.deepEqual(roomLabel({ area_id: "office" }, hass), { text: "office", missing: true });
});

// The home inputs' rooms, as a host passes them (option `rooms`; decision record of #219,
// agreement 11): a room's name in the dashboard's language wins over HA's area name; the area id
// stays the key; a name per language picks HA's language, else en.
test("roomLabel takes the home inputs' name for the room's area", () => {
  const rooms = [{ id: "cook", area: "kitchen", name: "Cooking corner" },
    { id: "work", area: "office", name: { en: "Study", de: "Arbeitszimmer" } }];
  assert.deepEqual(roomLabel({ area_id: "kitchen" }, hass, rooms), { text: "Cooking corner", missing: false });
  assert.deepEqual(roomLabel({ area_id: "office" }, { ...hass, language: "de" }, rooms), { text: "Arbeitszimmer", missing: false });
  assert.deepEqual(roomLabel({ area_id: "office" }, { ...hass, language: "pl" }, rooms), { text: "Study", missing: false });
  assert.deepEqual(roomLabel({ area_id: "hall" }, hass, rooms), roomLabel({ area_id: "hall" }, hass));
  assert.equal(homeRoom(rooms, "office").id, "work");
  assert.equal(homeRoom(rooms, "hall"), null);
  assert.equal(homeRoom([{ id: "hall", name: "Hall" }], "hall").id, "hall", "a room without area names its id");
});

test("movePoint sets placed and refuses an unknown key", () => {
  const d = autoPlace(doc(), hass, "ground");
  const out = movePoint(d, "ground", "d_temp", [2, 3]);
  const p = out.floors[0].points.find((x) => x.device_id === "d_temp");
  assert.deepEqual([p.x, p.y, p.placed], [2, 3, true]);
  assert.equal(movePoint(d, "ground", "nope", [0, 0]), null);
});

test("removeCorner refuses below 3, otherwise removes", () => {
  const tri = { schema: 1, floors: [{ floor_id: "g", rooms: [{ area_id: "a", polygon: [[0, 0], [1, 0], [0, 1]] }], points: [] }] };
  assert.equal(removeCorner(tri, "g", "a", 0), null);
  const out = removeCorner(doc(), "ground", "kitchen", 3);
  assert.equal(out.floors[0].rooms[1].polygon.length, 3);
});

test("insertCorner adds a corner after the edge index", () => {
  const out = insertCorner(doc(), "ground", "living_room", 0, [2, 0]);
  assert.deepEqual(out.floors[0].rooms[0].polygon[1], [2, 0]);
  assert.equal(out.floors[0].rooms[0].polygon.length, 5);
});

test("moveCorner moves a corner and refuses unknown room or index", () => {
  const out = moveCorner(doc(), "ground", "living_room", 0, [-1, -1]);
  assert.deepEqual(out.floors[0].rooms[0].polygon[0], [-1, -1]);
  assert.equal(moveCorner(doc(), "ground", "nope", 0, [0, 0]), null);
  assert.equal(moveCorner(doc(), "ground", "kitchen", 9, [0, 0]), null);
});

test("moveCorner drags the coincident corner of a neighbour so rooms stay joinable", () => {
  const d = doc();
  const out = moveCorner(d, "ground", "living_room", 1, [4, 0.5]);   // shared corner (4,0)
  const [a, b] = out.floors[0].rooms;
  assert.deepEqual(b.polygon[0], [4, 0.5]);
  assert.ok(joinPolygons(a.polygon, b.polygon));
  assert.equal(joinRooms(out, "ground", "living_room", "kitchen") !== null, true);
  assert.deepEqual(d.floors[0].rooms[1].polygon[0], [4, 0], "input untouched");
});

test("joinRooms keeps keepAreaId and drops the other; refuses non-adjacent rooms", () => {
  const out = joinRooms(doc(), "ground", "kitchen", "living_room");
  assert.deepEqual(out.floors[0].rooms.map((r) => r.area_id), ["kitchen"]);
  assert.equal(out.floors[0].rooms[0].polygon.length, 4);
  const far = doc();
  far.floors[0].rooms[1].polygon = sq(10, 10, 2, 2);
  assert.equal(joinRooms(far, "ground", "kitchen", "living_room"), null);
});

// SPEC-044: a wall material is kept at a point `at` on a room edge; floorplan_doc.py refuses a plan
// whose wall entry is on no edge, so every polygon edit keeps walls[] on the floor's edges.
const withWalls = (walls) => ({ ...doc(), floors: [{ ...doc().floors[0], walls }] });

test("joinRooms drops the wall material of the shared edge that is gone", () => {
  const d = withWalls([{ at: [4, 2], material: "glass" }, { at: [2, 0], material: "brick" }]);
  const out = joinRooms(d, "ground", "living_room", "kitchen");
  assert.deepEqual(out.floors[0].walls, [{ at: [2, 0], material: "brick" }]);
  const none = joinRooms(withWalls([{ at: [4, 2], material: "glass" }]), "ground", "living_room", "kitchen");
  assert.equal("walls" in none.floors[0], false, "no empty walls list");
});

test("moveCorner carries a wall on a moved edge along it and drops none", () => {
  const d = withWalls([{ at: [0, 2], material: "glass" }, { at: [5, 4], material: "brick" }]);
  const out = moveCorner(d, "ground", "living_room", 0, [-1, 0]);
  // The west edge (0,4)-(0,0) became (0,4)-(-1,0): the wall's point keeps its place along it.
  assert.deepEqual(out.floors[0].walls, [{ at: [-0.5, 2], material: "glass" }, { at: [5, 4], material: "brick" }]);
});

test("removeCorner, insertCorner and splitRoom keep walls[] on the floor's edges", () => {
  // The diagonal left by removing corner (4,4) of the living room is not where the wall was.
  const d = withWalls([{ at: [2, 4], material: "glass" }]);
  assert.equal("walls" in removeCorner(d, "ground", "living_room", 2).floors[0], false);
  const ins = insertCorner(withWalls([{ at: [2, 4], material: "glass" }]), "ground", "living_room", 2, [2, 5]);
  assert.equal("walls" in ins.floors[0], false);
  const split = splitRoom(withWalls([{ at: [2, 4], material: "glass" }]), "ground", "living_room", [2, -0.01], [2, 4.01], "office");
  assert.deepEqual(split.floors[0].walls, [{ at: [2, 4], material: "glass" }], "a split keeps every edge");
});

test("splitRoom keeps the area on one half and gives the other the new area", () => {
  const out = splitRoom(doc(), "ground", "living_room", [2, -0.01], [2, 4.01], "office");
  const ids = out.floors[0].rooms.map((r) => r.area_id);
  assert.deepEqual(ids.sort(), ["kitchen", "living_room", "office"]);
  assert.equal(splitRoom(doc(), "ground", "living_room", [2, -0.01], [2, 4.01], "kitchen"), null);
  assert.equal(splitRoom(doc(), "ground", "living_room", [1, 1], [2, 2], "office"), null);
});

test("linkRoom re-links a room to another area; refuses a taken one", () => {
  const out = linkRoom(doc(), "ground", "living_room", "office");
  assert.deepEqual(out.floors[0].rooms.map((r) => r.area_id), ["office", "kitchen"]);
  assert.equal(linkRoom(doc(), "ground", "living_room", "kitchen"), null);
});

test("withPlan replaces only the card's plan", () => {
  const cfg = {
    title: "Floor plan", extra: 1,
    views: [
      { path: "other", cards: [{ type: "markdown", content: "x" }] },
      { path: "plan", type: "panel", extra: 2, cards: [{ type: "custom:floorplan-card", plan: { schema: 1, floors: [] }, k: 3 }] },
    ],
  };
  const out = withPlan(cfg, doc());
  assert.deepEqual(out.views[1].cards[0].plan, doc());
  assert.equal(out.views[1].cards[0].k, 3);
  assert.equal(out.extra, 1);
  assert.deepEqual(out.views[0], cfg.views[0]);
  assert.deepEqual(cfg.views[1].cards[0].plan, { schema: 1, floors: [] }, "input untouched");
});

test("extract returns the card's plan from a dashboard config, or null", () => {
  const plan = doc();
  const config = { views: [{ cards: [{ type: "markdown" }, { type: "custom:floorplan-card", plan }] }] };
  assert.equal(extract(config), plan);
  assert.equal(extract({ views: [{ cards: [{ type: "custom:floorplan-card" }] }] }), null);
  assert.equal(extract({ views: [] }), null);
  assert.equal(extract(null), null);
});

test("addPoint puts a tray candidate on the floor as placed; refuses one already there", () => {
  const d = addPoint(doc(), "ground", { key: "d_temp", kind: "device" }, [1, 2]);
  assert.deepEqual(d.floors[0].points, [{ device_id: "d_temp", x: 1, y: 2, placed: true }]);
  const e = addPoint(d, "ground", { key: "plant.monstera", kind: "entity" }, [3, 1]);
  assert.deepEqual(e.floors[0].points[1], { entity_id: "plant.monstera", x: 3, y: 1, placed: true });
  assert.equal(addPoint(e, "ground", { key: "d_temp", kind: "device" }, [2, 2]), null);
  assert.equal(addPoint(e, "upstairs", { key: "d_light", kind: "device" }, [2, 2]), null);
});

test("edits round coordinates to a millimetre", () => {
  const d = doc();
  const decimals = (v) => (String(v).split(".")[1] || "").length;
  const coords = (out) => out.floors[0].rooms.flatMap((r) => r.polygon.flat())
    .concat(out.floors[0].points.flatMap((p) => [p.x, p.y]));
  const moved = movePoint(addPoint(d, "ground", { key: "d_temp", kind: "device" }, [1.23456, 2.00049]),
    "ground", "d_temp", [1.98765, 0.1234567]);
  assert.deepEqual([moved.floors[0].points[0].x, moved.floors[0].points[0].y], [1.988, 0.123]);
  const added = addPoint(d, "ground", { key: "d_temp", kind: "device" }, [1.23456, 2.00049]);
  assert.deepEqual([added.floors[0].points[0].x, added.floors[0].points[0].y], [1.235, 2]);
  const corner = moveCorner(d, "ground", "living_room", 2, [4.0001234, 4.3333333]);
  assert.deepEqual(corner.floors[0].rooms[0].polygon[2], [4, 4.333]);
  assert.deepEqual(corner.floors[0].rooms[1].polygon[3], [4, 4.333], "the shared corner moves to the same rounded spot");
  const inserted = insertCorner(d, "ground", "living_room", 0, [1.11111, 0.0000004]);
  assert.deepEqual(inserted.floors[0].rooms[0].polygon[1], [1.111, 0]);
  const split = splitRoom(d, "ground", "living_room", [1.33333, -0.01], [1.66666, 4.01], "office");
  assert.ok(coords(split).every((v) => decimals(v) <= 3), coords(split).join(" "));
  const placed = autoPlace({ ...d, floors: [{ ...d.floors[0], rooms: [{ area_id: "living_room", polygon: [[0, 0], [1, 0], [0, 1]] }] }] },
    hass, "ground");
  assert.ok(coords(placed).every((v) => decimals(v) <= 3), coords(placed).join(" "));
});

// ---- Task 9: a shorter, grouped tray ----------------------------------------------------------

const derivedHass = {
  ...hass,
  entities: {
    ...hass.entities,
    "sensor.temp_min_3h": { entity_id: "sensor.temp_min_3h", device_id: null, area_id: "living_room", platform: "statistics" },
    "sensor.feels_like": { entity_id: "sensor.feels_like", device_id: null, area_id: "living_room", platform: "template" },
    "sensor.temp": { ...hass.entities["sensor.temp"], platform: "zha" },
    "plant.monstera": { ...hass.entities["plant.monstera"], platform: "template" },
  },
  states: {
    ...hass.states,
    "sensor.temp_min_3h": { state: "20", attributes: { device_class: "temperature" } },
    "sensor.feels_like": { state: "22", attributes: { device_class: "temperature" } },
    "sensor.unregistered": { state: "30", attributes: { device_class: "humidity" } },
  },
};

test("DERIVED_PLATFORMS", () => {
  assert.deepEqual(DERIVED_PLATFORMS, ["template", "statistics", "min_max", "derivative", "integration",
    "utility_meter", "filter", "trend", "threshold", "compensation", "group"]);
});

test("candidates skip derived platforms, keep plant.* and entities without a registry entry", () => {
  const keys = candidates(derivedHass).map((c) => c.key);
  assert.ok(!keys.includes("sensor.temp_min_3h"), keys.join(" "));
  assert.ok(!keys.includes("sensor.feels_like"), keys.join(" "));
  assert.ok(keys.includes("plant.monstera"));
  assert.ok(keys.includes("sensor.unregistered"));
  assert.ok(keys.includes("d_temp"));
});

const plantHass = (attributes, language = "en") => ({
  ...hass,
  language,
  locale: { language },
  states: { ...hass.states, "plant.monstera": { state: "ok", attributes } },
});
const monstera = { key: "plant.monstera", kind: "entity", area_id: null, entities: ["plant.monstera"] };

test("roomHint: the candidate's area first", () => {
  assert.deepEqual(roomHint(hass, { key: "d_temp", kind: "device", area_id: "living_room", entities: ["sensor.temp"] }),
    { key: "living_room", name: "Living room" });
  assert.deepEqual(roomHint(hass, { key: "x", kind: "entity", area_id: "office", entities: ["x"] }),
    { key: "office", name: "office" }, "an area Home Assistant no longer lists keeps its id");
});

test("roomHint: a plant without an area by its domosenso_room, per language when given", () => {
  assert.deepEqual(roomHint(plantHass({ domosenso_room: "Living room" }), monstera),
    { key: "label:Living room", name: "Living room" });
  const rooms = { domosenso_room: "Living room", domosenso_rooms: { en: "Living room", de: "Wohnzimmer" } };
  assert.deepEqual(roomHint(plantHass(rooms, "de"), monstera), { key: "label:Wohnzimmer", name: "Wohnzimmer" });
  assert.deepEqual(roomHint(plantHass(rooms, "pl"), monstera), { key: "label:Living room", name: "Living room" },
    "a language missing from the map falls back to domosenso_room");
});

test("candidates: a plant without an area gets the area its room names, in any language", () => {
  const rooms = { domosenso_room: "Pokój dzienny", domosenso_rooms: { pl: "Pokój dzienny", en: "Living room", de: "Wohnzimmer" } };
  const h = plantHass(rooms, "pl");
  const find = (hs) => candidates(hs).find((c) => c.key === "plant.monstera");
  assert.equal(find(h).area_id, "living_room", "the English name matches the area Living room");
  assert.deepEqual(roomHint(h, find(h)), { key: "living_room", name: "Living room" }, "grouped under the area's own name");
  // Case, spaces and diacritics do not matter: "Hobbyraum" names the area "Hobby Raum".
  const hobby = { ...plantHass({ domosenso_rooms: { de: "Hobbyraum" } }, "pl"),
    areas: { ...hass.areas, hobby_room: { area_id: "hobby_room", name: "Hobby Raum" } } };
  assert.equal(find(hobby).area_id, "hobby_room");
  // A room that names no area leaves the plant without one: it waits in the tray under its label.
  const nowhere = plantHass({ domosenso_room: "Attic" }, "pl");
  assert.equal(find(nowhere).area_id, null);
});

test("roomHint: null without an area or a plant room", () => {
  assert.equal(roomHint(plantHass({}), monstera), null);
  assert.equal(roomHint(hass, { key: "sensor.x", kind: "entity", area_id: null, entities: ["sensor.x"] }), null);
});

test("trayGroups: the tray by room, groups and items by name, the group without a room last", () => {
  const h = {
    ...plantHass({ friendly_name: "Monstera" }),
    areas: { ...hass.areas, office: { area_id: "office", name: "Office" } },
    devices: { ...hass.devices, d_temp: { id: "d_temp", area_id: "living_room", name: "Thermometer" },
      d_moved: { id: "d_moved", area_id: "kitchen", name: "Light sensor" } },
    states: { ...plantHass({ friendly_name: "Monstera" }).states,
      "sensor.garage_co2": { state: "500", attributes: { device_class: "carbon_dioxide", friendly_name: "Air" } } },
  };
  const groups = trayGroups(doc(), h);
  assert.deepEqual(groups.map((g) => [g.key, g.name, g.items.map((c) => candidateName(h, c))]), [
    ["kitchen", "Kitchen", ["d_light"]],
    ["living_room", "Living room", ["Light sensor", "Thermometer"]],
    ["office", "Office", ["Air"]],
    ["none", null, ["Monstera"]],
  ]);
  const placed = doc();
  placed.floors[0].points.push({ device_id: "d_temp", x: 1, y: 1, placed: true });
  assert.deepEqual(trayGroups(placed, h)[1].items.map((c) => c.key), ["d_moved"], "placed candidates are not in it");
});

test("addPoints puts candidates round a point, not placed, and refuses ones already on the plan", () => {
  const cs = candidates(hass).filter((c) => c.area_id === "living_room");     // d_moved, d_temp
  const out = addPoints(doc(), "ground", cs, [2, 2]);
  assert.deepEqual(out.floors[0].points, [
    { device_id: "d_moved", x: 2.3, y: 2, placed: false },
    { device_id: "d_temp", x: 1.7, y: 2, placed: false },
  ]);
  const one = addPoints(doc(), "ground", cs.filter((c) => c.key === "d_moved"), [2, 2]);
  assert.deepEqual(one.floors[0].points, [{ device_id: "d_moved", x: 2, y: 2, placed: false }]);
  assert.equal(addPoints(out, "ground", cs, [1, 1]), null);
  assert.equal(addPoints(doc(), "ground", [], [1, 1]), null);
});

test("trayGroups: a plant's room and an area of the same name (case and accents aside) are one group", () => {
  const h = {
    ...plantHass({ friendly_name: "Monstera", domosenso_room: "LIVING ROÓM" }),
    devices: { ...hass.devices, d_temp: { id: "d_temp", area_id: "living_room", name: "Thermometer" } },
  };
  const g = trayGroups(doc(), h).find((x) => x.key === "living_room");
  assert.equal(g.name, "Living room");
  assert.ok(g.items.some((c) => c.key === "plant.monstera"), g.items.map((c) => c.key).join(" "));
  assert.ok(!trayGroups(doc(), h).some((x) => x.key.startsWith("label:")));
});

const oneRoom = (polygon) => ({ schema: 1, floors: [{ floor_id: "ground", rooms: [{ area_id: "living_room", polygon }], points: [] }] });

test("autoPlace keeps sensors inside an L-shaped room whose centroid and shifted centre lie outside it", () => {
  const hall = [[3, 0], [4, 0], [4, 5], [0, 5], [0, 4], [3, 4]];
  assert.equal(pointInPolygon(centroid(hall), hall), false, "the premise: the centroid is outside");
  const out = autoPlace(oneRoom(hall), hass, "ground");
  const pts = out.floors[0].points;
  assert.equal(pts.length, 2);                               // d_moved and d_temp
  for (const p of pts) assert.ok(pointInPolygon([p.x, p.y], hall), JSON.stringify(p));
  assert.ok(Math.abs(Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) - 0.6) < 1e-9, "still spread");
});

test("autoPlace puts a sensor whose spread point leaves the room on the centre instead", () => {
  const narrow = [[0, 0], [0.4, 0], [0.4, 3], [0, 3]];
  const pts = autoPlace(oneRoom(narrow), hass, "ground").floors[0].points;
  assert.deepEqual(pts.map((p) => [p.x, p.y]), [[0.2, 2.1], [0.2, 2.1]]);
});


// ---- Amendment 5, stage 2: one point per physical device, registry links --------------------

// An amplifier seen by three integrations, a bridge with two bulbs, all in the living room.
const stage2Hass = {
  ...hass,
  devices: {
    ...hass.devices,
    d_amp: { id: "d_amp", name: "Amplifier", area_id: "living_room" },
    d_amp_cast: { id: "d_amp_cast", name: "Amplifier (Cast)", area_id: "living_room" },
    d_bridge: { id: "d_bridge", name: "Bridge", area_id: "kitchen" },
    d_bulb1: { id: "d_bulb1", name: "Bulb 1", area_id: "living_room", via_device_id: "d_bridge" },
    d_bulb2: { id: "d_bulb2", name: "Bulb 2", area_id: "kitchen", via_device_id: "d_bridge" },
  },
  entities: {
    ...hass.entities,
    "media_player.amp": { entity_id: "media_player.amp", device_id: "d_amp" },
    "media_player.amp_cast": { entity_id: "media_player.amp_cast", device_id: "d_amp_cast" },
    "switch.bridge": { entity_id: "switch.bridge", device_id: "d_bridge" },
    "light.bulb1": { entity_id: "light.bulb1", device_id: "d_bulb1" },
    "light.bulb2": { entity_id: "light.bulb2", device_id: "d_bulb2" },
  },
  states: {
    ...hass.states,
    "media_player.amp": { state: "on", attributes: {} }, "media_player.amp_cast": { state: "off", attributes: {} },
    "switch.bridge": { state: "on", attributes: {} },
    "light.bulb1": { state: "on", attributes: {} }, "light.bulb2": { state: "off", attributes: {} },
  },
};
const withAmp = () => {
  const d = doc();
  d.floors[0].points.push({ device_id: "d_amp", x: 1, y: 1, placed: true });
  return d;
};

test("joinPoint makes another device the same point; it leaves the tray", () => {
  const cast = candidates(stage2Hass).find((c) => c.key === "d_amp_cast");
  const joined = joinPoint(withAmp(), "ground", "d_amp", cast);
  const amp = joined.floors[0].points.find((p) => p.device_id === "d_amp");
  assert.deepEqual(amp.also, ["d_amp_cast"]);
  assert.deepEqual(keysOf(amp), ["d_amp", "d_amp_cast"]);
  assert.ok(!tray(joined, stage2Hass).some((c) => c.key === "d_amp_cast"));
  assert.ok(!autoPlace(joined, stage2Hass, "ground").floors[0].points.some((p) => p.device_id === "d_amp_cast"),
    "a joined device is not placed again");
});

test("joinPoint refuses an entity, the point itself, and a device already on the plan", () => {
  const all = candidates(stage2Hass);
  const plant = all.find((c) => c.key === "plant.monstera");
  assert.equal(joinPoint(withAmp(), "ground", "d_amp", plant), null);
  assert.equal(joinPoint(withAmp(), "ground", "d_amp", all.find((c) => c.key === "d_amp")), null);
  const placed = withAmp();
  placed.floors[0].points.push({ device_id: "d_bridge", x: 2, y: 2, placed: true });
  assert.equal(joinPoint(placed, "ground", "d_amp", all.find((c) => c.key === "d_bridge")), null);
});

test("separatePoint takes a joined device out again; the last one drops `also`", () => {
  const cast = candidates(stage2Hass).find((c) => c.key === "d_amp_cast");
  const joined = joinPoint(withAmp(), "ground", "d_amp", cast);
  const back = separatePoint(joined, "ground", "d_amp", "d_amp_cast");
  assert.ok(!("also" in back.floors[0].points.find((p) => p.device_id === "d_amp")));
  assert.ok(tray(back, stage2Hass).some((c) => c.key === "d_amp_cast"));
  assert.equal(separatePoint(back, "ground", "d_amp", "d_amp_cast"), null);
});

test("registryLinks: via_device_id between points on the plan, a joined device counting for its point", () => {
  const d = doc();
  d.floors[0].points.push({ device_id: "d_bridge", x: 6, y: 1, placed: true },
    { device_id: "d_bulb1", x: 1, y: 1, placed: true }, { device_id: "d_amp", x: 2, y: 2, placed: true, also: ["d_bulb2"] });
  assert.deepEqual(registryLinks(stage2Hass, d.floors[0].points).map((l) => [l.from, l.to]).sort(),
    [["d_amp", "d_bridge"], ["d_bulb1", "d_bridge"]]);
});


// ---- roles: a radar wired to a Bluetooth proxy -------------------------------------------------

const radarHass = {
  ...hass,
  devices: { ...hass.devices, d_proxy: { id: "d_proxy", name: "Proxy", area_id: "living_room" },
    d_child: { id: "d_child", name: "Adapter", via_device_id: "d_proxy" } },
  entities: { ...hass.entities,
    "binary_sensor.proxy_presence": { entity_id: "binary_sensor.proxy_presence", device_id: "d_proxy", platform: "esphome", original_name: "Presence" },
    "binary_sensor.proxy_moving": { entity_id: "binary_sensor.proxy_moving", device_id: "d_proxy", platform: "esphome", original_name: "Moving target" },
    "light.proxy_led": { entity_id: "light.proxy_led", device_id: "d_proxy", platform: "esphome" },
    "sensor.proxy_distance": { entity_id: "sensor.proxy_distance", device_id: "d_proxy", platform: "esphome" } },
  states: { ...hass.states,
    "binary_sensor.proxy_presence": { state: "on", attributes: { device_class: "occupancy" } },
    "binary_sensor.proxy_moving": { state: "off", attributes: { device_class: "motion" } },
    "light.proxy_led": { state: "off", attributes: {} },
    "sensor.proxy_distance": { state: "62", attributes: { device_class: "distance" } } },
};

test("a proxy with a radar is a radio with a presence role; its LED does not make it a light", () => {
  const c = candidates(radarHass).find((x) => x.key === "d_proxy");
  assert.equal(c.category, "radio");
  assert.deepEqual(c.roles, ["radio", "security"]);
  const point = { device_id: "d_proxy", x: 1, y: 1, placed: true };
  assert.deepEqual(pointCategory(radarHass, point).roles, ["radio", "security"]);
  assert.deepEqual(pointCategory(radarHass, { ...point, category: "climate" }).roles, ["climate", "security"],
    "an override replaces the category and keeps the further roles");
  assert.deepEqual(presenceEntities(radarHass, point).sort(), ["binary_sensor.proxy_moving", "binary_sensor.proxy_presence"]);
});

// The frontend's entity registry (hass.entities) carries the display name as `name` and no
// `original_name`: a device's entity names are read from it there.
test("an ESPHome board with a Spectrum entity in the frontend registry is media", () => {
  const micHass = {
    ...hass,
    devices: { ...hass.devices, d_mic: { id: "d_mic", name: "Sound board", area_id: "living_room" } },
    entities: { ...hass.entities,
      "sensor.sound_board_spectrum": { entity_id: "sensor.sound_board_spectrum", device_id: "d_mic", platform: "esphome", name: "Spectrum" },
      "sensor.sound_board_level": { entity_id: "sensor.sound_board_level", device_id: "d_mic", platform: "esphome", name: "Level" } },
    states: { ...hass.states,
      "sensor.sound_board_spectrum": { state: "ok", attributes: {} },
      "sensor.sound_board_level": { state: "-60", attributes: {} } },
  };
  assert.equal(candidates(micHass).find((x) => x.key === "d_mic").category, "media");
});

// ---- open spaces (Amendment 7) ----------------------------------------------------------------

const threeRooms = () => {
  const d = doc();
  d.floors[0].rooms.push({ area_id: "hall", polygon: sq(0, 4.1, 5, 2) });
  return d;
};
const groupsOf = (d) => (d.floors[0].open_spaces || []).map((g) => [...g].sort()).sort();

test("openSpaces: only valid groups, unknown and repeated areas dropped", () => {
  const d = threeRooms();
  d.floors[0].open_spaces = [["living_room", "ghost"], ["kitchen", "hall", "kitchen"]];
  assert.deepEqual(openSpaces(d.floors[0]), [["kitchen", "hall"]]);
  assert.deepEqual(openSpaces(doc().floors[0]), []);
});

test("openRooms puts two rooms in one open space and merges groups; closeRoom takes one out", () => {
  let d = openRooms(threeRooms(), "ground", "living_room", "kitchen");
  assert.deepEqual(groupsOf(d), [["kitchen", "living_room"]]);
  d = openRooms(d, "ground", "hall", "kitchen");
  assert.deepEqual(groupsOf(d), [["hall", "kitchen", "living_room"]], "the hall joins their group");
  assert.equal(openRooms(d, "ground", "hall", "hall"), null);
  assert.equal(openRooms(d, "ground", "hall", "ghost"), null);
  d = closeRoom(d, "ground", "kitchen");
  assert.deepEqual(groupsOf(d), [["hall", "living_room"]]);
  d = closeRoom(d, "ground", "hall");
  assert.ok(!("open_spaces" in d.floors[0]), "a group of one goes, and with no group the key goes");
  assert.equal(closeRoom(d, "ground", "hall"), null, "not in an open space");
});

test("join, split and relink keep a room's open space", () => {
  let d = openRooms(threeRooms(), "ground", "living_room", "hall");
  const split = splitRoom(d, "ground", "living_room", [2, -0.01], [2, 4.01], "office");
  assert.deepEqual(groupsOf(split), [["hall", "living_room", "office"]]);
  const joined = joinRooms(d, "ground", "kitchen", "living_room");
  assert.deepEqual(groupsOf(joined), [["hall", "kitchen"]], "the joined room takes the dropped one's place");
  const linked = linkRoom(d, "ground", "living_room", "lounge");
  assert.deepEqual(groupsOf(linked), [["hall", "lounge"]]);
});

test("join, split and relink keep wifi.outdoor true to the rooms (SPEC-044 Amendment 1)", () => {
  const marked = (outdoor) => ({ ...doc(), wifi: { outdoor, defaults: { interior: "brick" } } });
  const dropped = joinRooms(marked(["living_room"]), "ground", "kitchen", "living_room");
  assert.deepEqual(dropped.wifi, { defaults: { interior: "brick" } }, "the dropped room's id goes; the key with it");
  assert.deepEqual(joinRooms(marked(["kitchen"]), "ground", "kitchen", "living_room").wifi.outdoor, ["kitchen"],
    "the kept room keeps its own flag");
  const bare = joinRooms({ ...doc(), wifi: { outdoor: ["living_room"] } }, "ground", "kitchen", "living_room");
  assert.ok(!("wifi" in bare), "nothing left in wifi");
  assert.deepEqual(linkRoom(marked(["living_room", "kitchen"]), "ground", "living_room", "office").wifi.outdoor, ["office", "kitchen"]);
  assert.deepEqual(splitRoom(marked(["living_room"]), "ground", "living_room", [2, -0.01], [2, 4.01], "office").wifi.outdoor,
    ["living_room", "office"], "both halves of an outdoor room are outdoors");
  assert.ok(!("wifi" in joinRooms(doc(), "ground", "kitchen", "living_room")), "a plan without wifi stays so");
});

test("facingWalls: the walls two rooms of a group show each other, within 0.3 m", () => {
  const d = openRooms(threeRooms(), "ground", "living_room", "hall");
  const walls = facingWalls(d.floors[0]);
  // The living room's bottom wall (y 4) and the hall's top wall (y 4.1), where they overlap: 0..4.
  assert.equal(walls.length, 2);
  for (const [a, b] of walls) {
    assert.ok(Math.abs(a[1] - b[1]) < 1e-9 && [4, 4.1].some((y) => Math.abs(a[1] - y) < 1e-9), JSON.stringify([a, b]));
    assert.ok(Math.abs(Math.abs(a[0] - b[0]) - 4) < 1e-9, "along the living room's 4 m");
  }
  assert.deepEqual(facingWalls(threeRooms().floors[0]), [], "no open space: none");
});

// ---- listening seats (SPEC-094) ----

const seatDoc = () => ({ schema: 1, floors: [{ floor_id: "g", points: [],
  rooms: [{ area_id: "a", polygon: sq(0, 0, 4, 4) }, { area_id: "b", polygon: sq(4, 0, 4, 4) }] }] });
const seats = (d) => d.floors[0].listening_seats;

test("setSeat puts a room's seat, moves it within the room, keeps other rooms' seats", () => {
  let d = setSeat(seatDoc(), "g", [1.23456, 2]);
  assert.deepEqual(seats(d), [{ x: 1.235, y: 2 }]);
  d = setSeat(d, "g", [5, 1]);
  d = setSeat(d, "g", [3, 3]);
  assert.deepEqual(seats(d), [{ x: 5, y: 1 }, { x: 3, y: 3 }]);
  assert.equal(setSeat(d, "g", [9, 9]), null);
});

test("removeSeat takes it away, the key with the last one", () => {
  const d = setSeat(seatDoc(), "g", [1, 1]);
  assert.equal("listening_seats" in removeSeat(d, "g", 0).floors[0], false);
  assert.equal(removeSeat(d, "g", 3), null);
});

test("a seat left outside every room by a reshape goes; of two rooms joined, the first seat stays", () => {
  let d = setSeat(setSeat(seatDoc(), "g", [3.8, 1]), "g", [5, 1]);
  const joined = joinRooms(d, "g", "a", "b");
  assert.deepEqual(seats(joined), [{ x: 3.8, y: 1 }]);
  d = moveCorner(setSeat(seatDoc(), "g", [3.8, 3.8]), "g", "a", 2, [3, 3]);
  assert.equal("listening_seats" in d.floors[0], false);
});
