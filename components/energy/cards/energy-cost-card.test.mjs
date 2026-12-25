import { test } from "node:test";
import assert from "node:assert/strict";
import { all, HOME, mountCard, state, words } from "./testing/home.mjs";
import "./energy-cost-card.js";

const money = (v, last_reset) => state(v, { unit_of_measurement: "PLN", last_reset });
const midnight = new Date(2026, 5, 15).toISOString();
const FULL = { ...HOME, "sensor.energy_cost_rate": state(0.22, { unit_of_measurement: "PLN/h" }),
  "sensor.energy_cost_today": money(3.4, midnight), "sensor.energy_cost_week": money(21.1, midnight), "sensor.energy_sold_value_week": money(5, midnight) };
const item = (card, k) => all(card, `[data-item="${k}"]`)[0];

test("rate with its source, bought and sold, 'without fixed fees'", () => {
  const card = mountCard("energy-cost-card", FULL);
  assert.match(item(card, "rate").textContent, /0\.22\s*zł\/h/);
  assert.match(item(card, "rate").textContent, /from the battery/);
  assert.match(item(card, "today").textContent, /3\.40\s*zł/);
  assert.match(item(card, "week").textContent, /21\.10/);
  assert.match(item(card, "sold").textContent, /5\.00/);
  assert.match(words(card), /without fixed fees/);
});

test("without cost entities the row is absent, not zero", () => {
  const card = mountCard("energy-cost-card", { ...HOME, "sensor.energy_cost_rate": FULL["sensor.energy_cost_rate"] });
  assert.equal(item(card, "today"), undefined);
  assert.equal(item(card, "sold"), undefined);
  assert.ok(item(card, "rate"));
});

test("a value not known is a dash", () => {
  const card = mountCard("energy-cost-card", { ...FULL, "sensor.energy_cost_today": state("unavailable") });
  assert.match(item(card, "today").textContent, /—/);
});

test("counting that began in the middle of a day says since when", () => {
  const card = mountCard("energy-cost-card", { ...FULL, "sensor.energy_cost_week": money(1, new Date(2026, 5, 15, 12, 15).toISOString()) });
  assert.match(words(card), /counted since 15 Jun, 12:15/);
  assert.doesNotMatch(words(mountCard("energy-cost-card", FULL)), /counted since/);
});

test("nothing installed gives the empty line", () => {
  assert.match(words(mountCard("energy-cost-card", {})), /No costs yet/);
});

const DAY = 24 * 3600e3;
test("the days before are bars, and the week and the month are added up from them", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 5, 18, 12).getTime() });     // a Thursday
  const asked = [];
  const day = (d) => new Date(2026, 5, d).getTime();
  const callWS = async (m) => { asked.push(m); return { "sensor.energy_cost_today": Array.from({ length: 17 }, (_, i) => ({ start: day(i + 1), change: 2 })) }; };
  const card = mountCard("energy-cost-card", { ...FULL, "sensor.energy_cost_month": money(4, midnight) }, { callWS, language: "pl" });
  await Promise.resolve(); await new Promise((r) => setImmediate(r));
  assert.equal(asked[0].period, "day");
  assert.deepEqual(asked[0].types, ["change"]);
  assert.equal(all(card, "[data-day]").length, 14, "two weeks, today included");
  assert.match(item(card, "today").textContent, /3,40/);
  assert.match(item(card, "week").textContent, /9,40/, "Monday to Wednesday and today");
  assert.match(item(card, "month").textContent, /37,40/);
  assert.doesNotMatch(words(card), /liczone od/);
});
test("without a history the counters stand, and no bars are drawn", async () => {
  const card = mountCard("energy-cost-card", FULL);
  await new Promise((r) => setImmediate(r));
  assert.equal(all(card, "[data-day]").length, 0);
  assert.match(item(card, "week").textContent, /21\.10/);
});

test("sold energy without a price is left out, not said to be worth nothing", () => {
  const card = mountCard("energy-cost-card", { ...FULL, "sensor.energy_sell_value": state(0, { mode: "none" }) });
  assert.equal(all(card, "[data-item=sold]").length, 0);
});

test("a counter that began in the middle of today shows the whole day the statistics know", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 5, 18, 16).getTime() });
  const callWS = async () => ({ "sensor.energy_cost_today": [16, 17, 18].map((d) => ({ start: new Date(2026, 5, d).getTime(), change: 7.5 })) });
  const card = mountCard("energy-cost-card", { ...FULL, "sensor.energy_cost_today": money(1.29, new Date(2026, 5, 18, 14, 4).toISOString()) }, { callWS, language: "pl" });
  await new Promise((r) => setImmediate(r));
  assert.match(item(card, "today").textContent, /7,50/);
});
