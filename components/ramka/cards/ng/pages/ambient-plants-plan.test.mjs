// Ambient's Plants and Plan screens (design v15 P-A and F-A): what each plant tile says, the
// floorplan card the Plan screen hosts, and what "Needs doing" lists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { answerOf, pagesOf, PER_PAGE } from "./ambient-plants.js";
import { planCardConfig, todoOf, LAYERS, AMBIENT_PLAN } from "./ambient-plan.js";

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

test("the plan is the floorplan component's own card, for looking only, every layer at once", () => {
  const card = planCardConfig(planCtx().config);
  assert.equal(card.type, "custom:floorplan-card");
  assert.deepEqual(card.layers, LAYERS);
  assert.deepEqual(LAYERS, ["climate", "light", "plants", "media", "security"]);
  assert.equal(card.layer_choice, undefined, "every layer at once, no chips");
  assert.deepEqual([card.edit, card.zoom, card.chips, card.tap_tips, card.fill], [false, false, false, false, false]);
  assert.equal(planCardConfig({ floorplan: { config: { type: "custom:floorplan-card", floor: "ground" } } }).floor, "ground", "the home's own options stay");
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
