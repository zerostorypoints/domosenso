import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { costIds, costOf, homeRate, ownRate, rateText, roomRate } from "./cost.js";

const NB = "\u00a0", DISH = "sensor.energy_meter_device_d_power", RATE = "sensor.energy_meter_device_d_cost_rate";
const st = (state, unit = "PLN/h", more = {}) => ({ state: String(state), attributes: { unit_of_measurement: unit, ...more } });
const ctxOf = (states, lang = "pl") => makeContext({ hass: { language: lang, states }, config: {}, size: { w: 1280, h: 800 } });
const machine = (power = DISH, more = {}) => ({ state: "running", readings: { power }, ...more });

test("a power and a counter have their cost beside them, where the home counts costs", () => {
  const hass = { states: { [RATE]: st(1), "sensor.energy_meter_device_d_cost": st(2, "PLN") } };
  assert.deepEqual([costOf(hass, DISH), costOf(hass, "sensor.energy_meter_device_d_energy"), costOf(hass, "sensor.plug_power"), costOf(hass, "sensor.energy_meter_device_x_power"), costOf(hass, null)], [RATE, "sensor.energy_meter_device_d_cost", null, null, null]);
});

test("a rate is in two decimals with the currency's sign, never less than nothing by rounding", () => {
  const says = (state, unit, lang) => rateText(ctxOf({ [RATE]: st(state, unit) }, lang), RATE);
  assert.deepEqual([says("2.149"), says("-0.001"), says("0.5", "CHF/h", "de"), says("0.5", "EUR/h", "en")], [`2,15${NB}zł/h`, `0,00${NB}zł/h`, `0,50${NB}Fr./h`, `0.50${NB}€/h`]);
  assert.deepEqual([says("unavailable"), says("unknown"), rateText(ctxOf({}), RATE)], ["—", "—", "—"]);
  assert.equal(rateText(ctxOf({ [RATE]: st(2, "PLN/h", { complete: false }) }), RATE), `~2,00${NB}zł/h`);
});

test("a device: its rate, a dash for one with a power only, nothing where the dash of its power says it all or costs are off", () => {
  const all = { [RATE]: st(2.15), [DISH]: st(1800, "W"), "sensor.plug_power": st(5, "W") };
  const of = (states, m) => ownRate(ctxOf(states), m);
  assert.equal(of(all, machine()), `2,15${NB}zł/h`);
  assert.equal(of(all, machine("sensor.plug_power")), "—");
  assert.deepEqual([of(all, machine(undefined, { readings: {} })), of(all, machine(DISH, { state: "offline" })), of({ ...all, [DISH]: st("unavailable", "W") }, machine()), of({ [DISH]: st(1800, "W") }, machine())], ["", "", "", ""]);
});

test("a room and the whole home: only where costs are counted, and one dash is enough", () => {
  const ROOM = "sensor.energy_meter_area_kitchen", power = { [`${ROOM}_power`]: st(1950, "W") }, both = { ...power, [`${ROOM}_cost_rate`]: st(2.33) };
  assert.equal(roomRate(ctxOf(both), `${ROOM}_power`), `2,33${NB}zł/h`);
  assert.equal(roomRate(ctxOf(power), `${ROOM}_power`), "");
  assert.equal(homeRate(ctxOf({ ...both, "sensor.energy_cost_rate": st(3.1) })), `3,10${NB}zł/h`);
  assert.deepEqual([homeRate(ctxOf(both)), homeRate(ctxOf({ ...power, "sensor.energy_cost_rate": st(3.1) }))], ["—", ""], "the home's own price without devices that have one says nothing here");
});

test("what a screen has to follow for them", () => {
  const hass = { states: { [RATE]: st(1) } };
  assert.deepEqual(costIds(hass, [machine(), machine("sensor.plug_power")]), [RATE]);
});
