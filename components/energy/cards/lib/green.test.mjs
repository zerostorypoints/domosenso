import { test } from "node:test";
import assert from "node:assert/strict";
import { hassOf, state } from "../testing/home.mjs";
import { barHtml, greenOf, hasGreen, partsOf, shareText } from "./green.js";

const TV = "sensor.energy_meter_device_tv", st = (v, unit) => state(v, { unit_of_measurement: unit, component: "energy-meter" });
const hass = (states, lang = "pl") => hassOf(states, lang);
const ctx = { hass: hass({}), t: (key, vars) => (vars ? `${key} ${Object.values(vars).join(" ")}` : key) };
const round = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));

test("the sun's own entity goes by the name of the counter or the power; none is made up", () => {
  const states = { [`${TV}_energy_green`]: st(1, "kWh"), [`${TV}_power_green`]: st(1, "W"), "sensor.energy_meter_device_x_green_energy": st(1, "kWh") };
  assert.equal(greenOf(hass(states), `${TV}_energy`), `${TV}_energy_green`);
  assert.equal(greenOf(hass(states), `${TV}_power`), `${TV}_power_green`);
  for (const id of ["sensor.energy_meter_device_x_energy", "sensor.plug_power", null, undefined]) assert.equal(greenOf(hass(states), id), null);
});
test("a home knows the sun's part once one thing has one; a device called green is none", () => {
  assert.equal(hasGreen(hass({ [`${TV}_power_green`]: st("unavailable", "W") }), true), true);
  assert.equal(hasGreen(hass({ [`${TV}_power_green`]: st(1, "W") }), false), false);
  assert.equal(hasGreen(hass({ "sensor.energy_meter_device_x_green_energy": st(1, "kWh"), "sensor.energy_meter_device_x_green_power": st(1, "W") }), false), false);
});
test("the parts add up to the whole, and none is below nothing", () => {
  assert.deepEqual(round(partsOf({ value: 2, green: 1.4, since: 2 })), { sun: 1.4, grid: 0.6, unknown: 0 });
  assert.deepEqual(round(partsOf({ value: 5, green: 1, since: 2 })), { sun: 1, grid: 1, unknown: 3 });
  assert.deepEqual(round(partsOf({ value: 2, green: 2.1, since: 2 })), { sun: 2, grid: 0, unknown: 0 });
  assert.deepEqual(round(partsOf({ value: 2, green: 1.5, since: 3 })), { sun: 1, grid: 1, unknown: 0 }, "the share stays, the whole is what was used");
  assert.deepEqual(round(partsOf({ value: 2, green: null, since: null })), { sun: 0, grid: 0, unknown: 2 });
  assert.deepEqual(round(partsOf({ value: 2, green: -0.1, since: 2 })), { sun: 0, grid: 2, unknown: 0 });
  assert.deepEqual(round(partsOf({ value: 0, green: 0, since: 0 })), { sun: 0, grid: 0, unknown: 0 });
  assert.deepEqual(round(partsOf({ value: null, green: 1, since: 1 })), { sun: 0, grid: 0, unknown: 0 });
});
test("the share is of what is known", () => {
  assert.equal(shareText(ctx, { sun: 1, grid: 1, unknown: 3 }), "card.devices.from_sun 50 %".replace("50 %", "50\u00a0%"));
  assert.equal(shareText(ctx, { sun: 0, grid: 0, unknown: 3 }), "");
  assert.equal(shareText(ctx, { sun: 0, grid: 0, unknown: 0 }), "");
  assert.match(shareText(ctx, { sun: 0.004, grid: 1, unknown: 0 }), / 0\u00a0%$/);
});
test("a bar has a piece of each part that is there, together as long as the value", () => {
  assert.equal(barHtml(ctx, { sun: 1, grid: 1, unknown: 0 }, 4), '<span class="mix" style="width:50%" role="img" aria-label="card.devices.from_sun 50\u00a0%"><i data-part="sun" style="flex-grow:50"></i><i data-part="grid" style="flex-grow:50"></i></span>');
  assert.equal((barHtml(ctx, { sun: 2, grid: 0, unknown: 0 }, 2).match(/<i /g) ?? []).length, 1);
  assert.equal((barHtml(ctx, { sun: 0.001, grid: 2, unknown: 0 }, 2).match(/<i /g) ?? []).length, 1, "less than a hundredth is not to be seen");
  assert.match(barHtml(ctx, { sun: 0, grid: 0, unknown: 2 }, 2), /aria-label="card\.devices\.source\.unknown"><i data-part="unknown"/);
  assert.equal(barHtml(ctx, { sun: 0, grid: 0, unknown: 0 }, 2), "");
});
test("a bar of less than one kWh is filled too: growing parts that add up to less than 1 leave a gap", () => {
  assert.match(barHtml(ctx, { sun: 0.1, grid: 0.3, unknown: 0 }, 0.4), /width:100%.*flex-grow:25".*flex-grow:75"/);
});
