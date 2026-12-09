// Ambient's Plants and Plan screens (design v15 P-A and F-A): what each plant tile says, how the
// plan finds a room's state through Home Assistant's areas, and what "Needs doing" lists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { answerOf, pagesOf, PER_PAGE } from "./ambient-plants.js";
import { extractPlan, areaOf, areaNamed, floorOf, statesByArea, todoOf, AMBIENT_PLAN } from "./ambient-plan.js";

const ctxOf = (hass, config = {}) => makeContext({ hass, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });
const st = (state, attributes = {}) => ({ state: String(state), attributes });

test("a plant tile answers 'what now': water now, its need, today, tomorrow, in n days, all good, no reading", () => {
  const ctx = ctxOf(demoHass());
  assert.deepEqual(answerOf(ctx, { state: "need", rank: 0, text: "Water · More light" }), ["Water now", ""]);
  assert.deepEqual(answerOf(ctx, { state: "need", rank: 2, text: "More light · Fertilise" }), ["More light", ""], "the first need, never a list");
  assert.deepEqual(answerOf(ctx, { state: "neutral", rank: 3, m: { inDays: 0 } }), ["Water today", ""]);
  assert.deepEqual(answerOf(ctx, { state: "neutral", rank: 3, m: { inDays: 1 } }), ["Tomorrow", ""]);
  assert.deepEqual(answerOf(ctx, { state: "good", rank: 3, m: { inDays: 4 } }), ["in 4", "days"]);
  assert.deepEqual(answerOf(ctx, { state: "good", rank: 3, m: { inDays: null } }), ["All good", ""]);
  assert.deepEqual(answerOf(ctx, { state: "good", rank: 3, hydro: true, m: { inDays: 2 } }), ["All good", ""], "hydroculture has no watering day");
  assert.deepEqual(answerOf(ctx, { state: "neutral", rank: 4, m: {} }), ["No reading", ""]);
});

test("plants page by six", () => {
  assert.equal(PER_PAGE, 6);
  assert.deepEqual([0, 1, 6, 7, 12, 13].map(pagesOf), [1, 1, 1, 2, 2, 3]);
});

const PLAN = { floors: [
  { floor_id: "up", rooms: [{ area_id: "attic", polygon: [[0, 0], [4, 0], [4, 3], [0, 3]] }] },
  { floor_id: "ground", rooms: [{ area_id: "living_room", polygon: [[0, 0], [6, 0], [6, 4], [0, 4]] }, { area_id: "office", polygon: [[6, 0], [10, 0], [10, 4], [6, 4]] }, { area_id: "bare" }] },
] };

test("the plan is the floorplan dashboard's card plan; none without that card", () => {
  assert.equal(extractPlan({ views: [{ cards: [{ type: "markdown" }, { type: "custom:floorplan-card", plan: PLAN }] }] }), PLAN);
  assert.equal(extractPlan({ views: [{ cards: [{ type: "custom:floorplan-card" }] }] }), null);
  assert.equal(extractPlan({}), null);
});

test("the floor drawn is the one with the screen's room, else the first with drawable rooms", () => {
  assert.equal(floorOf(PLAN, "living_room").floor_id, "ground");
  assert.equal(floorOf(PLAN, "garage").floor_id, "up");
  assert.equal(floorOf({ floors: [{ rooms: [{ area_id: "x" }] }] }, "x"), null, "a room without a polygon is not drawn");
});

test("an entity's area is its own, else its device's", () => {
  const hass = { entities: { "sensor.a": { area_id: "office" }, "sensor.b": { device_id: "d1" }, "sensor.c": {} }, devices: { d1: { area_id: "living_room" } } };
  assert.equal(areaOf(hass, "sensor.a"), "office");
  assert.equal(areaOf(hass, "sensor.b"), "living_room");
  assert.equal(areaOf(hass, "sensor.c"), null);
  assert.equal(areaOf(hass, "sensor.none"), null);
});

function planCtx(over = {}) {
  const config = {
    rooms: [{ id: "lukasz_office", name: "Office", temperature: "sensor.office_t", co2: "sensor.office_co2" }, { id: "living_room", name: "Living room", temperature: "sensor.lr_t", co2: "sensor.lr_co2" }],
    air_limits: {}, lights: [{ entity: "light.lr", room: "living_room" }, { entity: "light.office", room: "office" }],
    media: { player: "media_player.tv" }, floorplan: { config: {} },
    status: { items: [{ entity: "binary_sensor.window" }, { entity: "binary_sensor.door" }, { entity: "light.lr" }] },
  };
  const hass = demoHass({
    "sensor.office_t": st("21.4"), "sensor.office_co2": st("640"), "sensor.lr_t": st("21.7"), "sensor.lr_co2": st("1240"),
    "light.lr": st("on", { brightness: 128 }), "light.office": st("off"), "media_player.tv": st("playing"),
    "binary_sensor.window": st("on", { device_class: "window" }), "binary_sensor.door": st("on", { device_class: "motion" }), ...over,
  });
  // Ramka's room id (lukasz_office) differs from the plan's area (office): the registry joins them.
  hass.entities = Object.fromEntries([["sensor.office_t", "office"], ["sensor.office_co2", "office"], ["sensor.lr_t", "living_room"], ["sensor.lr_co2", "living_room"],
    ["light.lr", "living_room"], ["light.office", "office"], ["media_player.tv", "living_room"], ["binary_sensor.window", "office"], ["binary_sensor.door", "office"]]
    .map(([id, area]) => [id, { area_id: area }]));
  hass.areas = { living_room: { name: "Living room" }, office: { name: "Office" } };
  return ctxOf(hass, config);
}

test("each plan room's state comes by area: temperature, CO₂ level, light level, music, an open window", () => {
  const s = statesByArea(planCtx());
  assert.equal(s.office.t, 21.4, "Ramka's lukasz_office lands on the plan's office");
  assert.equal(s.office.level, "good");
  assert.equal(s.office.light, 0, "an off light glows nothing");
  assert.equal(s.office.open, true, "a window sensor that is on");
  assert.equal(s.living_room.level, "high");
  assert.ok(Math.abs(s.living_room.light - 128 / 255) < 1e-9, "the glow by the light's level");
  assert.equal(s.living_room.music, true);
  assert.equal(s.living_room.open, false);
  const quiet = statesByArea(planCtx({ "media_player.tv": st("paused"), "binary_sensor.window": st("off", { device_class: "window" }) }));
  assert.equal(quiet.living_room.music, false);
  assert.equal(quiet.office.open, false, "a motion sensor never counts as open");
});

test("Needs doing lists only what needs doing, by room name; nothing when all is well", () => {
  const ctx = planCtx();
  const rooms = PLAN.floors[1].rooms;
  assert.deepEqual(todoOf(ctx, rooms, statesByArea(ctx)).map((x) => [x.kind, x.text]),
    [["high", "Air the Living room"], ["open", "Office: window open"]]);
  const calm = planCtx({ "sensor.lr_co2": st("700"), "binary_sensor.window": st("off", { device_class: "window" }) });
  assert.deepEqual(todoOf(calm, rooms, statesByArea(calm)), []);
});

test("the Plan screen is there only with the floorplan component", () => {
  assert.equal(AMBIENT_PLAN.available(planCtx()), true);
  assert.equal(AMBIENT_PLAN.available(ctxOf(demoHass(), {})), false);
});

test("a player without an area plays in the screen's room; a plant without one is placed by its room's name", () => {
  const ctx = planCtx();
  delete ctx.hass.entities["media_player.tv"];
  ctx.config.screen = { room: "living_room" };
  assert.equal(statesByArea(ctx).living_room.music, true);
  const hass = { areas: { living_room: { name: "Living room" }, office: { name: "Office" } } };
  assert.equal(areaNamed(hass, " living ROOM "), "living_room");
  assert.equal(areaNamed(hass, "Garage"), null);
  assert.equal(areaNamed(hass, ""), null);
});
