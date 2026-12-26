import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hassOf, state } from "../testing/home.mjs";
import { clearDevices, readDevices } from "./device-list.js";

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
beforeEach(() => clearDevices());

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
