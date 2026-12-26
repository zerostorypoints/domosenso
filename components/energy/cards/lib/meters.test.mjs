import { test } from "node:test";
import assert from "node:assert/strict";
import { byHour, clearMeters, feed, feedHistory, GREEN, GRID, sinceMidnight } from "./meters.js";

const round = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "number").map(([k, v]) => [k, Math.round(v)]));

test("what each meter gives the home", () => {
  const cases = [
    ["the grid feeds the home and the inverter", { grid: 1355, green: -167, solar: 0, battery: 0 }, { grid: 1188, solar: 0, battery: 0, sold: 0, taken: 167 }],
    ["the grid charges the battery: not the home's use", { grid: 1800, green: -1700, solar: 0, battery: -1600 }, { grid: 100, solar: 0, battery: 0, sold: 0, taken: 1700 }],
    ["the sun feeds the home and sells", { grid: -900, green: 1600, solar: 2000, battery: -300 }, { grid: 0, solar: 700, battery: 0, sold: 900, taken: 0 }],
    ["half sun, half battery", { grid: 100, green: 1000, solar: 600, battery: 600 }, { grid: 100, solar: 500, battery: 500, sold: 0, taken: 0 }],
    ["an inverter nobody reads is sun, though the battery idles", { grid: 0, green: 2000, solar: 0, battery: 20 }, { grid: 0, solar: 1980, battery: 20, sold: 0, taken: 0 }],
    ["read seconds apart: more sold than given", { grid: -1000, green: 900, solar: 1000, battery: 0 }, { grid: 0, solar: 0, battery: 0, sold: 1000, taken: 0 }],
    ["read seconds apart: more taken than bought", { grid: 500, green: -700 }, { grid: 0, solar: 0, battery: 0, sold: 0, taken: 700 }],
  ];
  for (const [name, given, wanted] of cases) assert.deepEqual(round(feed(given)), wanted, name);
  assert.equal(feed({ grid: null, green: 100 }), null);
  assert.equal(feed({ grid: 100, green: undefined }), null);
});

test("the day begins at midnight, and hours are clock hours", () => {
  const at = (d, h, m) => new Date(2026, 5, d, h, m).getTime();
  const row = (t, w) => ({ t, ...feed({ grid: w, green: 600, solar: 0, battery: 600 }) });
  const rows = [row(at(14, 23, 55), 1200), row(at(15, 0, 0), 1200), row(at(15, 0, 55), 1200), row(at(15, 1, 0), 2400)];
  const day = sinceMidnight(rows, at(15, 12, 0));
  assert.equal(day.grid.toFixed(3), "0.400");
  assert.equal(day.gave.battery.toFixed(3), "0.150");
  assert.deepEqual(byHour(rows).map((h) => [new Date(h.t).getHours(), h.grid.toFixed(1)]), [[23, "0.1"], [0, "0.2"], [1, "0.2"]]);
  assert.equal(sinceMidnight(rows.slice(0, 1), at(15, 12, 0)), null);
});

test("an inverter that is off at night does not take the grid's hours away", async () => {
  clearMeters();
  const at = (h) => new Date(2026, 5, 15, h).getTime(), BATTERY = "sensor.energy_battery_power";
  const of = { [GRID]: (h) => (h < 8 ? 1000 : 0), [GREEN]: (h) => (h < 8 ? 0 : 1000), [BATTERY]: (h) => (h < 8 || h === 11 ? null : 0) };
  const callWS = async ({ statistic_ids, period }) => Object.fromEntries(statistic_ids.map((id) => [id, period !== "5minute" ? [] : Array.from({ length: 144 }, (_, i) => i)
    .filter((i) => of[id]?.(Math.floor(i / 12)) != null).map((i) => ({ start: at(0) + i * 300e3, end: at(0) + (i + 1) * 300e3, mean: of[id](Math.floor(i / 12)) }))]));
  const states = Object.fromEntries(Object.keys(of).map((id) => [id, { state: "0", attributes: { unit_of_measurement: "W" } }]));
  const day = sinceMidnight(await feedHistory({ states, callWS }, at(12)), at(12));
  assert.equal(day.grid.toFixed(1), "8.0");
  assert.equal(day.solar.toFixed(1), "3.0", "the hour in which it gives and the battery is silent stays out: nobody knows its source");
});
