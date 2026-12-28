import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { ASPECTS, deviceOf, historyPath } from "./device-aspects.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const machine = (over = {}, value = "ready") => ({ "sensor.appliances_m": st(value, { component: "appliances", id: "m", kind: "washer", order: 0, controls: {}, readings: {}, ...over }) });
const ctxOf = (states, entities = {}, config = { screen: { id: "wall" } }) => ({ hass: { states, entities }, config, lang: "en", t: (k) => k,
  state: (id) => ({ available: id in states && !["unavailable", "unknown"].includes(states[id].state), value: states[id]?.state, attrs: states[id]?.attributes ?? {} }) });
const has = (ctx, ref) => { const d = deviceOf(ctx, ref); return ASPECTS.filter((a) => a.there(ctx, d)).map((a) => a.id); };
const cls = (device_class, value = 1) => st(value, { device_class });
const on = (device_id, more = {}) => ({ device_id, ...more });

test("a machine with buttons or settings can be controlled; one without cannot", () => {
  assert.deepEqual(has(ctxOf(machine({ controls: { start: "button.s" } })), { machine: "m" }), ["control"]);
  assert.deepEqual(has(ctxOf(machine({ controls: { program: "select.p" } })), { machine: "m" }), ["control"]);
  assert.deepEqual(has(ctxOf(machine({ kind: "dishwasher" })), { machine: "m" }), []);
});
test("a machine's meters are those its inputs name", () => {
  const d = deviceOf(ctxOf(machine({ label: "Big", readings: { energy: "sensor.kwh", power: "sensor.w", voltage: "sensor.v", current: "sensor.a" } })), { machine: "m", name: "Other" });
  assert.deepEqual([d.key, d.name, d.stat, d.rate, d.voltage, d.current, d.machine.id], ["appliance.m", "Big", "sensor.kwh", "sensor.w", "sensor.v", "sensor.a", "m"]);
  const plug = deviceOf(ctxOf(machine()), { machine: "m", stat: "sensor.set_kwh", rate: "sensor.set_w" });
  assert.deepEqual([plug.stat, plug.rate], ["sensor.set_kwh", "sensor.set_w"], "a meter only the Energy settings know");
  const both = deviceOf(ctxOf(machine({ readings: { energy: "sensor.kwh" } })), { machine: "m", stat: "sensor.set_kwh" });
  assert.equal(both.stat, "sensor.set_kwh", "the counter that was tapped is the one shown");
});
const PLUG = { "sensor.kwh": cls("energy"), "sensor.w": cls("power"), "sensor.v": cls("voltage"), "sensor.a": cls("current"), "sensor.t": cls("temperature"), "sensor.chip": cls("temperature"), "sensor.far": cls("temperature"), "sensor.h": cls("humidity", "unavailable"), "sensor.hid": cls("humidity") };
const REG = { "sensor.kwh": on("p"), "sensor.w": on("p"), "sensor.v": on("p"), "sensor.a": on("p"), "sensor.t": on("p"), "sensor.chip": on("p", { entity_category: "diagnostic" }), "sensor.far": on("q"), "sensor.h": on("p"), "sensor.hid": on("p", { hidden: true }) };
test("a plain meter finds voltage and current beside it, only where its device has one counter", () => {
  const d = deviceOf(ctxOf(PLUG, REG), { stat: "sensor.kwh", rate: "sensor.w", name: "Heater" });
  assert.deepEqual([d.key, d.name, d.machine, d.voltage, d.current], ["meter.sensor.kwh", "Heater", null, "sensor.v", "sensor.a"]);
  const two = deviceOf(ctxOf({ ...PLUG, "sensor.kwh2": cls("energy") }, { ...REG, "sensor.kwh2": on("p") }), { stat: "sensor.kwh", rate: "sensor.w", name: "Heater" });
  assert.deepEqual([two.voltage, two.current], [null, null]);
  assert.deepEqual([deviceOf(ctxOf(PLUG), { stat: "sensor.kwh", name: "Heater" }).voltage], [null], "a registry that is not known");
});
test("what else it measures: its own readings and its device's, no diagnostics, nothing hidden or away", () => {
  const ctx = ctxOf({ ...PLUG, ...machine({ readings: { energy: "sensor.kwh", humidity: "sensor.far" } }) }, REG);
  assert.deepEqual(deviceOf(ctx, { machine: "m" }).others.map((o) => [o.role, o.entity]), [["humidity", "sensor.far"], ["temperature", "sensor.t"]]);
  assert.ok(has(ctx, { machine: "m" }).includes("measures"));
});
test("behind a virtual meter the plug's other measurements are still found (SPEC-115)", () => {
  const own = { "sensor.v_kwh": st(1, { device_class: "energy", component: "energy-meter", source: "sensor.kwh" }) };
  const ctx = ctxOf({ ...PLUG, ...own, ...machine({ readings: { energy: "sensor.v_kwh" } }) }, REG);
  assert.deepEqual(deviceOf(ctx, { machine: "m" }).others.map((o) => o.entity), ["sensor.t"]);
  assert.equal(deviceOf(ctx, { stat: "sensor.v_kwh", name: "Heater" }).voltage, "sensor.v");
});
test("without the card of energy the electricity is listed with the measurements", () => {
  const ctx = ctxOf({ ...machine({ readings: { power: "sensor.w" } }), "sensor.w": cls("power") });
  assert.deepEqual(deviceOf(ctx, { machine: "m" }).others.map((o) => o.role), []);
  assert.deepEqual(has(ctx, { machine: "m" }), ["measures"]);
});
test("a machine out of reach keeps what it is made of", () => {
  deviceOf(ctxOf(machine({ controls: { start: "button.s" }, readings: { energy: "sensor.kwh" } })), { machine: "m" });
  const d = deviceOf(ctxOf({ "sensor.appliances_m": st("unavailable") }), { machine: "m" });
  assert.deepEqual([d.machine.state, d.stat, d.machine.controls.start], ["offline", "sensor.kwh", "button.s"]);
});
test("no machine and no meter is no device", () => assert.equal(deviceOf(ctxOf({}), { machine: "gone" }), null));
test("Home Assistant's history of some entities, with the way back", () => {
  assert.equal(historyPath(["sensor.a", "sensor.b"]), "/history?entity_id=sensor.a%2Csensor.b&back=1");
});
