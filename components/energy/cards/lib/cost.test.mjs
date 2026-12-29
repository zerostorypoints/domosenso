import { test } from "node:test";
import assert from "node:assert/strict";
import { hassOf, state } from "../testing/home.mjs";
import { costOf, hasCosts, mixText, money, priceOf } from "./cost.js";

const st = (v, unit, more) => state(v, { unit_of_measurement: unit, component: "energy-meter", ...more });
const TV = "sensor.energy_meter_device_tv";
const hass = (states, lang = "pl") => hassOf(states, lang);
const ctx = (states = {}, lang = "pl") => { const h = hass(states, lang); return { hass: h, state: (id) => ({ there: !!h.states[id], available: !['unavailable', 'unknown', undefined].includes(h.states[id]?.state), value: h.states[id]?.state, attrs: h.states[id]?.attributes ?? {} }),
  t: (key, vars) => (vars ? `${key} ${Object.values(vars).join(" ")}` : key) }; };

test("the cost's own entity goes by the name of the counter or the power; none is made up", () => {
  const states = { [`${TV}_cost`]: st(1, "PLN"), [`${TV}_cost_rate`]: st(1, "PLN/h"), "sensor.energy_meter_area_den_cost": st(1, "PLN") };
  assert.equal(costOf(hass(states), `${TV}_energy`), `${TV}_cost`);
  assert.equal(costOf(hass(states), `${TV}_power`), `${TV}_cost_rate`);
  assert.equal(costOf(hass(states), "sensor.energy_meter_area_den_energy"), "sensor.energy_meter_area_den_cost");
  for (const id of ["sensor.energy_meter_area_den_power", "sensor.plug_power", null, undefined]) assert.equal(costOf(hass(states), id), null);
});
test("a home has costs once one thing has", () => {
  assert.equal(hasCosts(hass({ [`${TV}_power`]: st(1, "W") }), true), false);
  assert.equal(hasCosts(hass({ [`${TV}_cost_rate`]: st("unavailable", "PLN/h") }), true), true);
  assert.equal(hasCosts(hass({ [`${TV}_cost_rate`]: st(1, "PLN/h") }), false), false);
});
test("money in two decimals and the sign people write; never minus nothing", () => {
  assert.deepEqual(money(ctx(), 2.1424, "PLN/h"), { value: "2,14", unit: "zł/h" });
  assert.deepEqual(money(ctx(), -0.0001, "PLN"), { value: "0,00", unit: "zł" });
  assert.deepEqual(money(ctx({}, "en"), 0.5, "EUR"), { value: "0.50", unit: "€" });
  assert.deepEqual(money(ctx(), null, "PLN"), { value: "—", unit: "" });
});
const mixed = (price, mix) => ({ [`${TV}_cost_rate`]: st(1, "PLN/h", { supply: "isle" }), "sensor.energy_supply_isle_price": state(price, { unit_of_measurement: "PLN/kWh", mix }) });
test("what a kWh costs now, and where it comes from", () => {
  const say = (price, mix, more) => mixText(ctx({ ...mixed(price, mix), ...more }), `${TV}_cost_rate`).replaceAll("\u00a0", " ");
  assert.equal(say(0.357, { grid: 30, solar: 70, battery: 0 }), "card.device.price_mix 0,36 zł/kWh card.device.part.solar 70 %, card.device.part.grid 30 %");
  assert.equal(say(0, { grid: 0, solar: 100, battery: 0 }), "card.device.price_one 0,00 zł/kWh card.device.all.solar");
  const now = { "sensor.energy_price_now": state(1.19, { cheap_below: 0.7 }) };
  assert.equal(say(1.19, { grid: 100, solar: 0, battery: 0 }, now), "card.device.price_one 1,19 zł/kWh card.device.all.grid_dear");
  assert.equal(say(0.59, { grid: 100, solar: 0, battery: 0 }, { "sensor.energy_price_now": state(0.59, { cheap_below: 0.7 }) }), "card.device.price_one 0,59 zł/kWh card.device.all.grid_cheap");
  assert.equal(say(1.19, { grid: 100, solar: 0, battery: 0 }, { "sensor.energy_price_now": state(1.19, {}) }), "card.device.price_one 1,19 zł/kWh card.device.all.grid");
  assert.equal(say("unavailable", null), "");
  assert.equal(mixText(ctx({}), `${TV}_cost_rate`), "");
  assert.equal(priceOf(hass(mixed(1, {})), `${TV}_cost_rate`), "sensor.energy_supply_isle_price");
});

test("of a battery it says how much of it the sun had charged, once the home counts the sun", () => {
  const say = (mix, green, more = { [`${TV}_power_green`]: st(1, "W") }) => mixText(ctx({ ...mixed(0.28, mix), "sensor.energy_battery_content_price": state(0.28, { green }), ...more }), `${TV}_cost_rate`).replaceAll("\u00a0", " ");
  const all = { grid: 0, solar: 0, battery: 100 };
  assert.equal(say(all, 60.4), "card.device.price_one 0,28 zł/kWh card.device.all.battery_part 60 %");
  assert.equal(say(all, 100), "card.device.price_one 0,28 zł/kWh card.device.all.battery_sun");
  assert.equal(say(all, 0.2), "card.device.price_one 0,28 zł/kWh card.device.all.battery_grid");
  assert.equal(say({ grid: 40, solar: 0, battery: 60 }, 60), "card.device.price_mix 0,28 zł/kWh card.device.part.battery_part 60 % 60 %, card.device.part.grid 40 %");
  assert.equal(say(all, null), "card.device.price_one 0,28 zł/kWh card.device.all.battery");
  assert.equal(say(all, 60, {}), "card.device.price_one 0,28 zł/kWh card.device.all.battery");
});
