import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hassOf, state } from "../testing/home.mjs";
import { clearDevices, clearMachines, joined, machinesOf, readDevices } from "./device-list.js";

const PREFS = {
  energy_sources: [
    { type: "grid", stat_energy_from: "sensor.grid_in", stat_energy_to: "sensor.grid_out" },
    { type: "grid", flow_from: [{ stat_energy_from: "sensor.night_in" }], flow_to: [{ stat_energy_to: "sensor.night_out" }] },
    { type: "solar", stat_energy_from: "sensor.pv" }, { type: "battery", stat_energy_from: "sensor.bat_out", stat_energy_to: "sensor.bat_in" },
    { type: "gas", stat_energy_from: "sensor.gas" }],
  device_consumption: [{ stat_consumption: "sensor.oven_energy", stat_rate: "sensor.oven_power", name: "Oven" },
    { stat_consumption: "sensor.lamp_energy", included_in_stat: "sensor.oven_energy" }, { stat_consumption: "supplier:pump" }],
};
const T = 1_780_000_000_000, MIN = 60_000;
// `answer`: the settings, or an error to throw; the messages sent are in hass.asked.
const hassWith = (answer, states = {}) => {
  const asked = [], hass = hassOf(states, "en", async (m) => { asked.push(m); if (answer instanceof Error) throw answer; return answer; });
  return Object.assign(hass, { asked });
};
const failure = (code) => Object.assign(new Error(code), { code });
beforeEach(() => { clearDevices(); clearMachines(); });

test("devices and the home's counters, in both shapes of a grid", async () => {
  const got = await readDevices(hassWith(PREFS, { "sensor.lamp_energy": state(1, { friendly_name: "Lamp" }) }));
  assert.deepEqual(got.home, { plus: ["sensor.grid_in", "sensor.night_in", "sensor.pv", "sensor.bat_out"], minus: ["sensor.grid_out", "sensor.night_out", "sensor.bat_in"], sleeps: ["sensor.pv"] });
  assert.deepEqual(got.devices, [
    { stat: "sensor.oven_energy", rate: "sensor.oven_power", name: "Oven", within: null },
    { stat: "sensor.lamp_energy", rate: null, name: "Lamp", within: "sensor.oven_energy" },
    { stat: "supplier:pump", rate: null, name: "supplier:pump", within: null }]);
});

// Without totals a battery is entered by direction; `from_grid` then means into the battery.
test("a battery entered by direction", async () => {
  const battery = { type: "battery", stat_energy_from_grid: "sensor.grid_bat", stat_energy_from_solar: "sensor.pv_bat", stat_energy_to_home: "sensor.bat_home", stat_energy_to_grid: "sensor.bat_grid" };
  const got = await readDevices(hassWith({ energy_sources: [PREFS.energy_sources[0], battery] }));
  assert.deepEqual([got.home.plus, got.home.minus], [["sensor.grid_in", "sensor.bat_home", "sensor.bat_grid"], ["sensor.grid_out", "sensor.grid_bat", "sensor.pv_bat"]]);
  clearDevices();
  const both = await readDevices(hassWith({ energy_sources: [PREFS.energy_sources[0], { ...battery, stat_energy_from: "sensor.bat_out", stat_energy_to: "sensor.bat_in" }] }));
  assert.deepEqual([both.home.plus, both.home.minus], [["sensor.grid_in", "sensor.bat_out"], ["sensor.grid_out", "sensor.bat_in"]]);
});

test("a home that never set up Energy has no devices; that is not a failure", async () => {
  assert.deepEqual(await readDevices(hassWith(failure("not_found"))), { devices: [], home: { plus: [], minus: [], sleeps: [] } });
});

test("settings that cannot be read give null and are asked for again after 30 seconds", async () => {
  const hass = hassWith(failure("unknown_error"));
  assert.equal(await readDevices(hass, T), null);
  await readDevices(hass, T + 29_000);
  assert.equal(hass.asked.length, 1);
  await readDevices(hass, T + 31_000);
  assert.equal(hass.asked.length, 2);
});

test("the settings are kept for five minutes", async () => {
  const hass = hassWith(PREFS);
  await readDevices(hass, T);
  await readDevices(hass, T + 4 * MIN);
  assert.deepEqual(hass.asked, [{ type: "energy/get_prefs" }]);
  await readDevices(hass, T + 6 * MIN);
  assert.equal(hass.asked.length, 2);
});

test("without the grid there is no total of the home", async () => {
  const got = await readDevices(hassWith({ ...PREFS, energy_sources: PREFS.energy_sources.slice(2) }));
  assert.deepEqual(got.home, { plus: [], minus: [], sleeps: [] });
  assert.equal(got.devices.length, 3);
});

const machine = (id, over = {}, value = "ready") => ({ [`sensor.appliances_${id}`]: state(value, { component: "appliances", id, kind: "washer", order: 0, label: null, readings: {}, ...over }) });
const inHome = (...parts) => hassOf(Object.assign({}, ...parts));
const D = (stat, over = {}) => ({ stat, rate: null, name: "Set", within: null, ...over });
const named = (m) => m.name ?? m.kind;

test("machines come from the sensors of appliances, in their order", () => {
  const hass = inHome(machine("b", { order: 1, kind: "dryer", readings: { energy: "sensor.b_kwh", power: "sensor.b_w" }, phase: "dry", since: "2026-06-18T10:00:00Z" }, "running"), machine("a", { label: "Big one" }), { "sensor.appliances_x": state(1) });
  const [a, b] = machinesOf(hass);
  assert.deepEqual([a.id, a.name, a.stat, a.rate, a.state, a.entity], ["a", "Big one", null, null, "ready", "sensor.appliances_a"]);
  assert.deepEqual([b.id, b.name, b.kind, b.stat, b.rate, b.phase, b.since], ["b", null, "dryer", "sensor.b_kwh", "sensor.b_w", "dry", "2026-06-18T10:00:00Z"]);
});
test("a machine whose sensor is away is still known, out of reach", () => {
  machinesOf(inHome(machine("a", { readings: { energy: "sensor.a_kwh" } }, "running")));
  const [a] = machinesOf(hassOf({ "sensor.appliances_a": state("unavailable") }));
  assert.deepEqual([a.id, a.stat, a.state], ["a", "sensor.a_kwh", "offline"]);
  assert.deepEqual(machinesOf(hassOf({})), []);
});
test("the settings and the machines are one list, each device once", () => {
  const list = machinesOf(inHome(machine("alone", { readings: { energy: "sensor.a_kwh", power: "sensor.a_w" } }), machine("both", { order: 1, label: "Mine", readings: { energy: "sensor.b_kwh", power: "sensor.b_w" } }),
    machine("byrate", { order: 2, readings: { energy: "sensor.other_kwh", power: "sensor.c_w" } }), machine("nometer", { order: 3 }), machine("second", { order: 4, readings: { energy: "sensor.a_kwh" } })));
  assert.deepEqual(joined([D("sensor.b_kwh", { within: "sensor.main" }), D("sensor.c_kwh", { rate: "sensor.c_w" }), D("sensor.circuit")], list, named), [
    { stat: "sensor.b_kwh", rate: "sensor.b_w", name: "Set", within: "sensor.main", machine: "both" },
    { stat: "sensor.c_kwh", rate: "sensor.c_w", name: "Set", within: null, machine: "byrate" },
    { stat: "sensor.circuit", rate: null, name: "Set", within: null, machine: null },
    { stat: "sensor.a_kwh", rate: "sensor.a_w", name: "washer", within: null, machine: "alone" }]);
});
test("two channels of one device stay two", () => {
  const list = machinesOf(inHome(machine("a", { readings: { energy: "sensor.plug_1" } })));
  assert.deepEqual(joined([D("sensor.plug_2")], list, named).map((d) => [d.stat, d.machine]), [["sensor.plug_2", null], ["sensor.plug_1", "a"]]);
});
