import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { all, HOME, mountCard, power, state, words } from "./testing/home.mjs";
import "./energy-meters-card.js";
import { clearMeters } from "./lib/meters.js";

const KWH = { unit_of_measurement: "kWh" };
const refs = {
  grid: { bought_total: "sensor.in", sold_total: "sensor.out", phases: ["sensor.l1", "sensor.l2", "sensor.l3"], voltages: ["sensor.u1"] },
  green: { given_total: "sensor.given", phases: [], voltages: [] },
};
const home = ({ grid = 1355, green = -167, solar = 0, battery = 0, main = "grid", ...more } = {}) => ({
  ...HOME, "sensor.energy_grid_power": power(grid, "sensor.grid"), "sensor.energy_green_power": power(green, "sensor.green"), "sensor.energy_solar_power": power(solar, "sensor.pv"),
  "sensor.energy_battery_power": power(battery, "sensor.bat"), "sensor.energy_meters": state(main, refs),
  "sensor.energy_bought_today": state(4.1, KWH), "sensor.energy_sold_today": state(0.9, KWH), "sensor.energy_cost_today": state(2.42, { unit_of_measurement: "PLN" }),
  "sensor.energy_green_given_today": state(8, KWH), "sensor.in": state(12000.5, KWH), "sensor.out": state(3000, KWH), "sensor.given": state(5000, KWH),
  "sensor.l1": state(52, { unit_of_measurement: "W" }), "sensor.l2": state(-1.3, { unit_of_measurement: "kW" }), "sensor.l3": state("unavailable"), "sensor.u1": state(231, { unit_of_measurement: "V" }), ...more,
});
const tile = (card, kind) => words(all(card, `[data-meter=${kind}]`)[0]);
const active = (card) => all(card, "[data-active]").map((e) => e.dataset.meter);
const settle = () => new Promise((r) => setTimeout(r));
beforeEach(() => clearMeters());

test("each meter shows its power, its day and its own readings", () => {
  const card = mountCard("energy-meters-card", home());
  for (const t of ["1.4 kW", "buys for the home", "Bought today 4.1 kWh", "Sold today 0.9 kWh", "2.42", "Power W 52 −1,300 — 1,355", "Voltage V 231", "12,001 / 3,000 kWh"]) assert.ok(tile(card, "grid").includes(t), `${t} in ${tile(card, "grid")}`);
  for (const t of ["0 W", "the inverter takes 167 W", "Given today 8.0 kWh", "5,000 / — kWh"]) assert.ok(tile(card, "green").includes(t), `${t} in ${tile(card, "green")}`);
  assert.deepEqual(active(card), ["grid"]);
});

test("what the panels made stands above what the green meter gave; a home without that counter has no such row", () => {
  const card = mountCard("energy-meters-card", home({ "sensor.energy_solar_today": state(3.2, KWH) }));
  assert.match(tile(card, "green"), /Made by the panels today 3\.2 kWh Given today 8\.0 kWh/);
  assert.doesNotMatch(tile(mountCard("energy-meters-card", home({ "sensor.energy_solar_today": undefined })), "green"), /panels/);
});

test("what else a meter reads stands by phase as on its display; a missing reading is a dash", () => {
  const u = (v, unit) => state(v, { unit_of_measurement: unit }), three = (k) => [1, 2, 3].map((i) => `sensor.${k}${i}`);
  const grid = { ...refs.grid, currents: three("a"), apparent: three("va"), reactive: three("var"), factors: three("pf"), apparent_total: "sensor.va", reactive_total: "sensor.var", factor_total: "sensor.pf",
    frequency: "sensor.hz", demand_max: "sensor.dm", neutral_max: "sensor.nm", reactive_in_total: "sensor.ri", reactive_out_total: "sensor.ro" };
  const card = mountCard("energy-meters-card", home({ "sensor.energy_meters": state("grid", { ...refs, grid }), "sensor.a1": u(0.2, "A"), "sensor.a2": u(3, "A"), "sensor.va1": u(50, "VA"), "sensor.va2": u(0.6, "kVA"), "sensor.va3": u(0, "VA"),
    "sensor.var2": u(-400, "var"), "sensor.pf2": u(0.75, ""), "sensor.va": u(650, "VA"), "sensor.var": u(-410, "var"), "sensor.pf": u(0.8, ""), "sensor.hz": u(50.0101, "Hz"), "sensor.dm": u(-4000, "W"), "sensor.nm": u(17, "A"), "sensor.ri": u(800, "kvarh"), "sensor.ro": u(1200, "kvarh") }));
  for (const t of ["L1 L2 L3 All", "Current A 0.2 3.0 —", "Apparent power VA 50 600 0 650", "Reactive power var — −400 — −410", "Power factor — 0.75 — 0.80", "Frequency 50.01 Hz", "Greatest mean power −4,000 W", "Greatest neutral current 17.0 A", "Reactive: in / out 800 / 1,200 kvarh"]) assert.ok(tile(card, "grid").includes(t), `${t} in ${tile(card, "grid")}`);
  assert.doesNotMatch(tile(card, "green"), /L1|Hz/);
});

test("what the meters do, in words", () => {
  const cases = [
    [{ grid: -900, green: 1600, solar: 1900, main: "green" }, "sells what is left", "from the sun"],
    [{ grid: 90, green: 720, battery: 800, main: "green" }, "buys for the home", "from the battery"],
    [{ grid: 90, green: 800, battery: 400, solar: 400, main: "green" }, "buys for the home", "from the sun and the battery"],
    [{ grid: 1800, green: -1790, battery: -1700, main: "none" }, "buys for the inverter and the battery", "the inverter takes 1.8 kW"],
    [{ grid: 3, green: -4, main: "none" }, "at rest", "at rest"],
    [{ grid: -900, green: 890, solar: 1000, main: "none" }, "sells what is left", "all of it is sold"],
  ];
  for (const [given, grid, green] of cases) {
    const card = mountCard("energy-meters-card", home(given));
    assert.ok(tile(card, "grid").includes(grid), tile(card, "grid"));
    assert.ok(tile(card, "green").includes(green), tile(card, "green"));
    assert.deepEqual(active(card), given.main === "none" ? [] : [given.main]);
  }
});

test("a meter without a reading shows a dash, not zero, and none is active", () => {
  const card = mountCard("energy-meters-card", home({ main: "unknown", "sensor.energy_green_power": state("unavailable"), "sensor.energy_green_given_today": state("unavailable") }));
  assert.match(tile(card, "green"), /— W no reading Given today — kWh|—\s+no reading/);
  assert.deepEqual(active(card), []);
});

test("the day's share and the hours come from the statistics, the time before the installation too", async () => {
  const at = new Date(); at.setMinutes(0, 0, 0);
  const calls = [], row = (mean) => [{ start: at.getTime(), mean }];
  const callWS = async (m) => { calls.push(m); return { "sensor.grid": row(1000), "sensor.green": row(3000), "sensor.pv": row(1500), "sensor.bat": row(1500) }; };
  const card = mountCard("energy-meters-card", home(), { callWS });
  await settle();
  assert.equal(calls.length, 1);
  assert.match(words(card), /75 % green/);
  assert.match(tile(card, "green"), /from the sun 4\.0 kWh from the battery 4\.0 kWh/);
  assert.deepEqual(all(card, ".bar i").map((e) => e.dataset.source), ["grid", "solar", "battery"]);
});

test("a failed history leaves the readings", async () => {
  const card = mountCard("energy-meters-card", home(), { callWS: async () => { throw new Error("no"); } });
  await settle();
  assert.match(words(card), /1\.4 kW/);
  assert.doesNotMatch(words(card), /% green|NaN|undefined/);
});

test("without a second meter one line says so; it comes with the entities", () => {
  const card = mountCard("energy-meters-card", HOME);
  assert.equal(words(card), "No second meter is set up");
  card.hass = { ...card._hass, states: home() };
  assert.match(words(card), /Bought today/);
});

test("every language has the card's words", () => {
  for (const [language, word] of [["pl", "Co zasilało dom"], ["de", "Woher das Haus versorgt wurde"]]) assert.ok(words(mountCard("energy-meters-card", home(), { language })).includes(word));
});
