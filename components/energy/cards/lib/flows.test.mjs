import { test } from "node:test";
import assert from "node:assert/strict";
import { flowsOf } from "./flows.js";
const flows = (o) => Object.fromEntries(Object.entries(flowsOf(o)).filter(([, v]) => v > 0));

test("grid alone; sun, battery and grid together", () => {
  assert.deepEqual(flows({ home: 2100, solar: 0, battery: 0, grid: 2100 }), { grid_home: 2100 });
  assert.deepEqual(flows({ home: 1800, solar: 300, battery: 600, grid: 900 }), { solar_home: 300, battery_home: 600, grid_home: 900 });
});
test("the sun's rest charges the battery, then goes to the grid", () =>
  assert.deepEqual(flows({ home: 900, solar: 3900, battery: -2100, grid: -900 }), { solar_home: 900, solar_battery: 2100, solar_grid: 900 }));
test("a battery charging at night takes from the grid", () =>
  assert.deepEqual(flows({ home: 600, solar: 0, battery: -1400, grid: 2000 }), { grid_home: 600, grid_battery: 1400 }));
test("a battery sold to the grid is said as such", () =>
  assert.deepEqual(flows({ home: 500, solar: 0, battery: 2000, grid: -1500 }), { battery_home: 500, battery_grid: 1500 }));
test("a home without a battery or a sun; without the home's reading nothing is guessed", () => {
  assert.deepEqual(flows({ home: 500, solar: null, battery: null, grid: null }), { grid_home: 500 });
  assert.equal(flowsOf({ home: null, solar: 1 }), null);
});
