// The far plan (Ambient's Plan screen): the plan straightened and fitted into its tile, a label point
// inside each room, and each room's one state from Home Assistant's registries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dominantAngle, straighten, fit, labelPoint, inside } from "./plan-far.js";

const DEG = Math.PI / 180;
const rotate = (poly, a) => poly.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
const square = [[0, 0], [4, 0], [4, 4], [0, 4]];

test("the plan's dominant wall angle is found from its longest walls, folded into one quadrant", () => {
  const tilted = [{ polygon: rotate(square, 8 * DEG) }, { polygon: rotate([[5, 0], [9, 0], [9, 2], [5, 2]], 8 * DEG) }];
  assert.ok(Math.abs(dominantAngle(tilted) / DEG - 8) <= 0.5);
  assert.ok(Math.abs(dominantAngle([{ polygon: rotate(square, -30 * DEG) }]) / DEG + 30) <= 0.5);
  assert.equal(dominantAngle([]), 0);
});

test("straightened, a tilted room's walls run along the axes", () => {
  const [room] = straighten([{ area_id: "a", polygon: rotate(square, 8 * DEG) }], 8 * DEG);
  assert.equal(room.area_id, "a");
  for (let i = 0; i < 4; i++) {
    const [p, q] = [room.polygon[i], room.polygon[(i + 1) % 4]];
    assert.ok(Math.abs(p[0] - q[0]) < 1e-9 || Math.abs(p[1] - q[1]) < 1e-9, `edge ${i} is axis-aligned`);
  }
});

test("fit: one scale for the whole plan, centred in the box", () => {
  const rooms = [{ area_id: "a", polygon: [[0, 0], [10, 0], [10, 5], [0, 5]] }];
  const { rooms: [r], scale } = fit(rooms, 1000, 400, 20);
  assert.equal(scale, 72);
  const xs = r.points.map((p) => p[0]), ys = r.points.map((p) => p[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [140, 860, 20, 380]);
  assert.deepEqual([r.box.w, r.box.h], [720, 360]);
  assert.deepEqual(r.label, [500, 200]);
  const empty = fit([], 100, 100, 10);
  assert.deepEqual([empty.rooms, empty.scale], [[], 0]);
  assert.deepEqual(fit(rooms, 1000, 400, 20).project([10, 5]), [860, 380], "project places any plan point (an opening) the same way");
});

test("an L-shaped room's label point lies inside it", () => {
  const l = [[0, 0], [6, 0], [6, 1], [1, 1], [1, 6], [0, 6]];
  const p = labelPoint(l);
  assert.ok(inside(p, l), `label ${p} inside the L`);
  assert.deepEqual(labelPoint(square), [2, 2]);
});

// Room state: a demo home whose entities sit in areas through the registries.
import { roomStates, entitiesOf } from "./plan-far.js";
import { demoHass } from "./testing/demo.mjs";
import { makeContext } from "../core/context.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
function homeCtx(over = {}, { registries = true, config = {} } = {}) {
  const hass = demoHass({
    "sensor.lr_t": st("21.7", { device_class: "temperature" }), "sensor.lr_t2": st("25", { device_class: "temperature" }),
    "sensor.office_t": st("21.4", { device_class: "temperature" }), "sensor.office_co2": st("1300", { device_class: "carbon_dioxide" }),
    "light.lr": st("on"), "light.office": st("off"),
    "binary_sensor.bed_window": st("on", { device_class: "window" }), "binary_sensor.bed_motion": st("on", { device_class: "motion" }),
    "media_player.lr": st("playing"), "plant.basil": st("problem"), ...over,
  });
  if (registries) {
    hass.areas = { living_room: { area_id: "living_room", name: "Living room", temperature_entity_id: "sensor.lr_t" },
      office: { area_id: "office", name: "Office" }, bedroom: { area_id: "bedroom", name: "Bedroom" }, kitchen: { area_id: "kitchen", name: "Kitchen" } };
    hass.devices = { dev_office: { id: "dev_office", area_id: "office" } };
    hass.entities = {
      "sensor.lr_t": { entity_id: "sensor.lr_t", area_id: "living_room" }, "sensor.lr_t2": { entity_id: "sensor.lr_t2", area_id: "living_room" },
      "sensor.office_t": { entity_id: "sensor.office_t", device_id: "dev_office" }, "sensor.office_co2": { entity_id: "sensor.office_co2", device_id: "dev_office" },
      "light.lr": { entity_id: "light.lr", area_id: "living_room" }, "light.office": { entity_id: "light.office", device_id: "dev_office" },
      "binary_sensor.bed_window": { entity_id: "binary_sensor.bed_window", area_id: "bedroom" },
      "binary_sensor.bed_motion": { entity_id: "binary_sensor.bed_motion", area_id: "bedroom" },
      "media_player.lr": { entity_id: "media_player.lr", area_id: "living_room" }, "plant.basil": { entity_id: "plant.basil", area_id: "kitchen" },
    };
  }
  return makeContext({ hass, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });
}
const AREAS = ["living_room", "office", "bedroom", "kitchen", "gosia_s_office"];

test("each room's state, from the entities in its area (a device's area counts)", () => {
  const s = roomStates(homeCtx(), AREAS);
  assert.deepEqual(s.get("living_room"), { name: "Living room", temp: 21.7, light: true, co2: null, open: false, plant: false, music: true });
  assert.deepEqual(s.get("office"), { name: "Office", temp: 21.4, light: false, co2: "high", open: false, plant: false, music: false });
  assert.deepEqual(s.get("bedroom"), { name: "Bedroom", temp: null, light: false, co2: null, open: true, plant: false, music: false });
  assert.equal(s.get("kitchen").plant, true, "a plant in problem");
  assert.equal(s.get("gosia_s_office").name, "Gosia s office", "an area Home Assistant does not know: its id, readable");
});

test("the area's own temperature sensor wins; CO₂ past raised only is raised; nothing on is nothing", () => {
  assert.equal(roomStates(homeCtx(), AREAS).get("living_room").temp, 21.7, "not the warmer sensor at the amplifier");
  const calm = roomStates(homeCtx({ "sensor.office_co2": st("900", { device_class: "carbon_dioxide" }), "light.lr": st("off"),
    "binary_sensor.bed_window": st("off", { device_class: "window" }), "media_player.lr": st("paused"), "plant.basil": st("ok") }), AREAS);
  assert.equal(calm.get("office").co2, "raised");
  assert.deepEqual(["living_room", "bedroom", "kitchen"].map((a) => { const r = calm.get(a); return r.light || r.open || r.plant || r.music; }), [false, false, false]);
});

test("a Ramka plant that needs something counts in its area", () => {
  const config = { plants: { plants: [{ entity: "plant.basil" }] } };
  const need = roomStates(homeCtx({ "plant.basil": st("ok") }, { config }), AREAS, { plantNeeds: new Set(["plant.basil"]) });
  assert.equal(need.get("kitchen").plant, true);
});

test("without registries every room has its name from its id and no state", () => {
  const s = roomStates(homeCtx({}, { registries: false }), ["living_room"]);
  assert.deepEqual(s.get("living_room"), { name: "Living room", temp: null, light: false, co2: null, open: false, plant: false, music: false });
  assert.deepEqual(entitiesOf(homeCtx({}, { registries: false }), ["living_room"]), []);
});

test("entitiesOf lists what the plan reads, so the page re-draws when one changes", () => {
  const ids = entitiesOf(homeCtx(), AREAS);
  for (const id of ["sensor.lr_t", "sensor.office_co2", "light.lr", "binary_sensor.bed_window", "media_player.lr", "plant.basil"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("binary_sensor.bed_motion"), "a motion sensor is not read");
});

import { byArea } from "./plan-far.js";
test("the area index is built once per registry, not on every update", () => {
  const ctx = homeCtx();
  assert.equal(byArea(ctx.hass), byArea({ ...ctx.hass, states: {} }), "same registries, same index");
  assert.notEqual(byArea(ctx.hass), byArea({ ...ctx.hass, entities: { ...ctx.hass.entities } }), "a new registry, a new index");
});

import { labelBox, roundedPath } from "./plan-far.js";
test("a room's label box: the largest upright rectangle inside it, where the tile's name and value go", () => {
  assert.deepEqual(labelBox([[0, 0], [4, 0], [4, 3], [0, 3]]), { x: 0, y: 0, w: 4, h: 3 });
  const l = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]];
  const b = labelBox(l);
  assert.ok(inside([b.x + b.w / 2, b.y + b.h / 2], l), "its middle inside the L");
  assert.ok(b.w * b.h >= 11.9, `the L's top arm (12 m²), got ${b.w}×${b.h}`);
  assert.ok(b.y < 0.01 && b.h <= 2.2, "the arm (within a cell), not a box crossing the notch");
});

test("a rounded outline: each corner cut by at most r, never more than under half of its walls", () => {
  const d = roundedPath([[0, 0], [100, 0], [100, 50], [0, 50]], 10);
  assert.match(d, /^M10,0 L90,0 Q100,0 100,10 L100,40 Q100,50 90,50 L10,50 Q0,50 0,40 L0,10 Q0,0 10,0 Z$/);
  assert.match(roundedPath([[0, 0], [10, 0], [10, 10], [0, 10]], 30), /^M4\.5,0 /, "a short wall limits the radius");
});

import { inset } from "./plan-far.js";
test("inset: each wall moved in by d, so neighbouring rooms stand apart as tiles do", () => {
  const near = (a, b) => a.every((p, i) => Math.abs(p[0] - b[i][0]) < 1e-9 && Math.abs(p[1] - b[i][1]) < 1e-9);
  assert.ok(near(inset([[0, 0], [10, 0], [10, 10], [0, 10]], 1), [[1, 1], [9, 1], [9, 9], [1, 9]]));
  assert.ok(near(inset([[0, 10], [10, 10], [10, 0], [0, 0]], 1), [[1, 9], [9, 9], [9, 1], [1, 1]]), "either winding");
  const l = inset([[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]], 0.5);
  assert.ok(near(l, [[0.5, 0.5], [5.5, 0.5], [5.5, 1.5], [1.5, 1.5], [1.5, 5.5], [0.5, 5.5]]), "a concave corner moves out");
});
