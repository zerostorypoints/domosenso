// Ambient's Plants and Plan screens (design v15 P-A and F-A): what each plant tile says, the
// far plan the Plan screen draws, and what "Needs doing" lists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { answerOf, pagesOf, PER_PAGE } from "./ambient-plants.js";
import { planDocOf, loadPlan, clearPlan, todoOf, AMBIENT_PLAN } from "./ambient-plan.js";
import { hostOf, tick } from "../widgets/testing/demo.mjs";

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

function planCtx(over = {}) {
  const config = {
    rooms: [{ id: "office", name: "Office", co2: "sensor.office_co2" }, { id: "living_room", name: "Living room", co2: "sensor.lr_co2" }, { id: "hall", name: "Hall" }],
    air_limits: {}, floorplan: { config: { type: "custom:floorplan-card", edit: true, layers: ["climate", "plants"], layer_choice: "one", fill: true } },
    status: { items: [{ name: "Bedroom window", entity: "binary_sensor.window" }, { name: "Hall motion", entity: "binary_sensor.motion" }, { name: "Lamp", entity: "light.lr" }] },
  };
  const hass = demoHass({
    "sensor.office_co2": st("640"), "sensor.lr_co2": st("1240"), "light.lr": st("on"),
    "binary_sensor.window": st("on", { device_class: "window" }), "binary_sensor.motion": st("on", { device_class: "motion" }), ...over,
  });
  return ctxOf(hass, config);
}

// A two-room plan: a lit living room with music, an office past the CO₂ high limit, a bedroom with an
// open window (on the plan) and a closet too small for a label.
const PLAN = { schema: 1, floors: [{ floor_id: null, points: [], rooms: [
  { area_id: "living_room", polygon: [[0, 0], [6, 0], [6, 5], [0, 5]] },
  { area_id: "office", polygon: [[6, 0], [10, 0], [10, 5], [6, 5]] },
  { area_id: "bedroom", polygon: [[0, 5], [6, 5], [6, 9], [0, 9]] },
  { area_id: "closet", polygon: [[6, 5], [6.6, 5], [6.6, 5.6], [6, 5.6]] },
  { polygon: [[20, 20], [21, 20], [21, 21]] },
], openings: [{ kind: "window", rooms: ["bedroom"], at: [3, 9], width: 1.4 }, { kind: "door", rooms: ["office", "living_room"], at: [6, 2], width: 0.8 }] }] };

function farCtx(over = {}, { plan = PLAN } = {}) {
  const hass = demoHass({
    "sensor.lr_t": st("21.7", { device_class: "temperature" }), "sensor.office_t": st("21.4", { device_class: "temperature" }),
    "sensor.office_co2": st("1300", { device_class: "carbon_dioxide" }), "light.lr": st("on"), "media_player.lr": st("playing"),
    "binary_sensor.bed_window": st("on", { device_class: "window" }), ...over,
  });
  hass.areas = { living_room: { area_id: "living_room", name: "Living room" }, office: { area_id: "office", name: "Office" }, bedroom: { area_id: "bedroom", name: "Bedroom" } };
  hass.devices = {};
  hass.entities = Object.fromEntries(Object.entries({ "sensor.lr_t": "living_room", "light.lr": "living_room", "media_player.lr": "living_room",
    "sensor.office_t": "office", "sensor.office_co2": "office", "binary_sensor.bed_window": "bedroom" }).map(([id, area_id]) => [id, { entity_id: id, area_id }]));
  return ctxOf(hass, { floorplan: { config: { type: "custom:floorplan-card", ...(plan ? { plan } : {}) } } });
}
function mountPlan(ctx) {
  const host = hostOf(840, 600);
  const handle = AMBIENT_PLAN.mount(host, ctx);
  return { host, handle };
}

test("the plan comes inline (the harness) or from the floorplan dashboard, read once", async () => {
  assert.equal(planDocOf(farCtx().config), PLAN);
  assert.equal(planDocOf({ floorplan: { config: { type: "custom:floorplan-card" } } }), null);
  clearPlan();
  const calls = [];
  const hass = { callWS: (req) => { calls.push(req); return Promise.resolve({ views: [{ cards: [{ type: "markdown" }, { type: "custom:floorplan-card", plan: PLAN }] }] }); } };
  assert.equal(await loadPlan(hass, 0), PLAN);
  assert.equal(await loadPlan(hass, 60_000), PLAN);
  assert.deepEqual(calls, [{ type: "lovelace/config", url_path: "floorplan" }], "read once within ten minutes");
  clearPlan();
  assert.equal(await loadPlan({ callWS: () => Promise.reject(new Error("no dashboard")) }, 0), null);
  clearPlan();
});

test("the far plan: a shape per room with an area, a name and a large value, state as colour only", () => {
  const { host, handle } = mountPlan(farCtx());
  const rooms = [...host.querySelectorAll("polygon.apl-room")];
  assert.deepEqual(rooms.map((r) => r.dataset.area), ["living_room", "office", "bedroom", "closet"], "a room without an area is left out");
  const cls = (a) => rooms.find((r) => r.dataset.area === a).getAttribute("class");
  assert.equal(cls("living_room"), "apl-room light");
  assert.equal(cls("office"), "apl-room high");
  assert.equal(cls("bedroom"), "apl-room");
  assert.deepEqual([...host.querySelectorAll(".apl-name")].map((n) => n.textContent), ["Living room", "Office", "Bedroom"], "the closet is too small for a name");
  assert.deepEqual([...host.querySelectorAll(".apl-val")].map((n) => n.textContent), ["21.7°", "21.4°"]);
  assert.match([...host.querySelectorAll(".apl-val")][1].getAttribute("style"), /--alert/, "the office's value in coral");
  assert.equal(host.querySelectorAll(".apl-open").length, 1, "the bedroom's window, not the office door");
  assert.equal(host.querySelectorAll(".apl-ic.music").length, 1);
  assert.equal(host.querySelectorAll(".apl-ic.plant").length, 0);
  const words = host.querySelector(".apl-map").textContent;
  for (const w of ["open", "high", "on", "playing"]) assert.ok(!new RegExp(`\\b${w}\\b`, "i").test(words), `no status word "${w}" on the plan`);
  for (const id of ["sensor.lr_t", "sensor.office_co2", "light.lr", "binary_sensor.bed_window", "media_player.lr"]) assert.ok(handle.entities.includes(id), id);
  handle.destroy();
});

test("the plan redraws with the state: the light goes off, the window closes", () => {
  const { host, handle } = mountPlan(farCtx());
  handle.update(farCtx({ "light.lr": st("off"), "binary_sensor.bed_window": st("off", { device_class: "window" }) }));
  assert.equal(host.querySelector('polygon[data-area="living_room"]').getAttribute("class"), "apl-room");
  assert.equal(host.querySelectorAll(".apl-open").length, 0);
  handle.destroy();
});

test("no plan in the floorplan dashboard: the place says so", async () => {
  clearPlan();
  const ctx = farCtx({}, { plan: null });
  ctx.hass.callWS = () => Promise.resolve({ views: [] });
  const { host, handle } = mountPlan(ctx);
  assert.equal(host.querySelector(".apl-none"), null, "nothing while it loads");
  await tick(); await tick();
  assert.equal(host.querySelector(".apl-none").textContent, "No floor plan yet");
  handle.destroy();
  clearPlan();
});

test("Needs doing lists only what needs doing, from Ramka's rooms, plants and status sensors", () => {
  assert.deepEqual(todoOf(planCtx()).map((x) => [x.kind, x.text]), [["high", "Air the Living room"], ["open", "Bedroom window is open"]]);
  const calm = planCtx({ "sensor.lr_co2": st("700"), "binary_sensor.window": st("off", { device_class: "window" }) });
  assert.deepEqual(todoOf(calm), [], "a motion sensor that is on never counts as open");
});

test("the Plan screen is there only with the floorplan component", () => {
  assert.equal(AMBIENT_PLAN.available(planCtx()), true);
  assert.equal(AMBIENT_PLAN.available(ctxOf(demoHass(), {})), false);
});
