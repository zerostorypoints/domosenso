import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hassOf, state } from "../testing/home.mjs";
import { clearDevices, clearMachines, joined, machineName, machinesOf, plugs, readDevices, virtualOf } from "./device-list.js";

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
const R = (stat, over = {}) => ({ stat, rate: null, name: "Set", within: null, apart: false, machine: null, also: [], meters: false, ...over });
test("the settings and the machines are one list, each device once, a machine under its own name", () => {
  const list = machinesOf(inHome(machine("alone", { readings: { energy: "sensor.a_kwh", power: "sensor.a_w" } }), machine("both", { order: 1, label: "Mine", readings: { energy: "sensor.b_kwh", power: "sensor.b_w" } }),
    machine("nometer", { order: 3, label: "Bare" }), machine("onlypower", { order: 4, kind: "dryer", readings: { power: "sensor.d_w" } })));
  assert.deepEqual(joined([D("sensor.b_kwh", { within: "sensor.main" }), D("sensor.circuit")], list, named), { rows: [
    R("sensor.b_kwh", { rate: "sensor.b_w", name: "Mine", within: "sensor.main", machine: "both" }), R("sensor.circuit"),
    R("sensor.a_kwh", { rate: "sensor.a_w", name: "washer", machine: "alone" }), R(null, { rate: "sensor.d_w", name: "dryer", apart: true, machine: "onlypower" })], unmetered: ["Bare"] });
});
test("two counters of one device are told, not chosen between", () => {
  const list = machinesOf(inHome(machine("byrate", { readings: { energy: "sensor.other_kwh", power: "sensor.c_w" } })));
  assert.deepEqual(joined([D("sensor.c_kwh", { rate: "sensor.c_w" })], list, named).rows, [R("sensor.c_kwh", { rate: "sensor.c_w", name: "washer", machine: "byrate", meters: true })]);
  // The machine names no counter: then there is only one.
  const bare = machinesOf(inHome(machine("byrate", { readings: { power: "sensor.c_w" } })));
  assert.equal(joined([D("sensor.c_kwh", { rate: "sensor.c_w" })], bare, named).rows[0].meters, false);
});
test("a second machine on the same counter, or the same power sensor, is named with the first", () => {
  const list = machinesOf(inHome(machine("a", { readings: { energy: "sensor.a_kwh" } }), machine("b", { order: 1, label: "Second", readings: { energy: "sensor.a_kwh" } }), machine("c", { order: 2, label: "Third", readings: { power: "sensor.w" } }), machine("d", { order: 3, label: "Fourth", readings: { power: "sensor.w" } })));
  assert.deepEqual(joined([], list, named).rows.map((r) => [r.name, r.also]), [["washer", ["Second"]], ["Third", ["Fourth"]]]);
});
test("the order of two machines on one power sensor decides nothing", () => {
  const a = { label: "A", readings: { power: "sensor.w" } }, b = { label: "B", readings: { power: "sensor.w", energy: "sensor.kwh" } };
  for (const [x, y] of [[0, 1], [1, 0]]) {
    const { rows, unmetered } = joined([], machinesOf(inHome(machine("a", { ...a, order: x }), machine("b", { ...b, order: y }))), named);
    assert.deepEqual([rows.map((r) => [r.name, r.stat, r.also]), unmetered], [[["B", "sensor.kwh", ["A"]]], []]);
  }
});
test("a plug known by its counter there and by its power here is one device; one of several circuits is not guessed", () => {
  const home = (more = {}) => ({ entities: Object.fromEntries(["sensor.p_kwh", "sensor.p_w", ...Object.keys(more)].map((id) => [id, { device_id: "plug" }])),
    states: { "sensor.p_kwh": state(1, { device_class: "energy" }), "sensor.p_w": state(1, { device_class: "power" }), ...more } });
  const list = machinesOf(inHome(machine("a", { readings: { power: "sensor.p_w" } }))), of = (hass) => joined([D("sensor.p_kwh")], list, named, plugs(hass));
  assert.deepEqual(of(home()), { rows: [R("sensor.p_kwh", { rate: "sensor.p_w", name: "washer", machine: "a" })], unmetered: [] });
  assert.deepEqual(of(home({ "sensor.p2_kwh": state(1, { device_class: "energy" }) })).rows.map((r) => [r.stat, r.machine]), [["sensor.p_kwh", null], [null, "a"]]);
  assert.equal(plugs({})("sensor.p_w"), null);
});
test("whether a machine works in runs: as its sensor says, and for an older sensor by what it has", () => {
  const of = (over) => machinesOf(inHome(machine("a", over)))[0].runs;
  assert.deepEqual([of({ runs: true }), of({ runs: false, since: null }), of({ since: null }), of({})], [true, false, true, false]);
});
test("a machine of an unknown kind is called by its id", () => {
  const ctx = { t: (key) => ({ "card.devices.machine.washer": "Washing machine" })[key] ?? key };
  assert.deepEqual([{ id: "w", kind: "washer", name: null }, { id: "robot", kind: "vacuum", name: null }, { id: "x", kind: "vacuum", name: "Rob" }].map((m) => machineName(ctx, m)), ["Washing machine", "robot", "Rob"]);
});
test("two channels of one device stay two", () => {
  const list = machinesOf(inHome(machine("a", { readings: { energy: "sensor.plug_1" } })));
  assert.deepEqual(joined([D("sensor.plug_2")], list, named).rows.map((d) => [d.stat, d.machine]), [["sensor.plug_2", null], ["sensor.plug_1", "a"]]);
});

// ---- SPEC-115: a device's virtual meter and what it reads are one device.
const virtual = (what, source, over = {}) => ({ [`sensor.energy_meter_device_washer_${what}`]: state(1, { component: "energy-meter", id: "washer", source, ...over }) });

test("a source is known by its virtual meter, also while that is away", () => {
  const states = { ...virtual("energy", "sensor.plug_kwh"), ...virtual("power", "sensor.plug_w") };
  const as = virtualOf(hassOf(states));
  assert.deepEqual(["sensor.plug_kwh", "sensor.plug_w", "sensor.other", null].map(as), ["sensor.energy_meter_device_washer_energy", "sensor.energy_meter_device_washer_power", "sensor.other", null]);
  assert.equal(virtualOf(hassOf({ "sensor.energy_meter_device_washer_power": state("unavailable", {}) }))("sensor.plug_w"), "sensor.energy_meter_device_washer_power");
});

test("without virtual meters every counter is its own", () => {
  assert.equal(virtualOf(hassOf({ "sensor.energy_meter_strip_energy": state(1, { component: "energy-meter", source: "sensor.plug_kwh" }), "sensor.energy_meter_device_x_energy": state(1, { source: "sensor.plug_kwh" }) }))("sensor.plug_kwh"), "sensor.plug_kwh");
});

test("a virtual meter belongs to the device of what it reads (SPEC-115)", () => {
  const cls = (device_class, more) => ({ state: "1", attributes: { device_class, ...more } });
  const hass = { entities: { "sensor.k": { device_id: "plug" }, "sensor.w": { device_id: "plug" } },
    states: { "sensor.k": cls("energy"), "sensor.w": cls("power"), "sensor.energy_meter_device_m_power": cls("power", { component: "energy-meter", source: "sensor.w" }) } };
  const { rows } = joined([{ stat: "sensor.k", name: "Plug" }], [{ id: "m", stat: null, rate: "sensor.energy_meter_device_m_power" }], (m) => m.id, plugs(hass));
  assert.deepEqual(rows.map((r) => [r.stat, r.rate, r.machine]), [["sensor.k", "sensor.energy_meter_device_m_power", "m"]]);
});

test("a battery is a device and stands apart, by the settings or by its own meter", () => {
  const list = machinesOf(inHome(machine("store", { kind: "battery", readings: { energy: "sensor.s_kwh", power: "sensor.s_w" } })));
  for (const settings of [[], [D("sensor.s_kwh")]]) assert.deepEqual(joined(settings, list, named).rows, [R("sensor.s_kwh", { rate: "sensor.s_w", name: "battery", apart: true, store: true, machine: "store" })]);
});
