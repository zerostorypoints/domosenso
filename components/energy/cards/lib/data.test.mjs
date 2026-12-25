import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { batteryNow, buckets, clearFlow, flowHistory, flowOf, mainOf, powerText, since, sourcesOf, split, splitNow, todayBySource } from "./data.js";
import { stretches, wattTicks } from "./chart-flow.js";
import { batteryState } from "./cards-side.js";

const FIVE = 5 * 60e3;
const own = (k) => `sensor.energy_${k}_power`;
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const STATES = {
  [own("home")]: st(500, { source: "sensor.load", sign: 1 }), [own("solar")]: st(0, { source: "sensor.pv", sign: 1 }),
  [own("battery")]: st(300, { source: "sensor.bat", sign: -1 }), "sensor.energy_battery_level": st(65, { source: "sensor.soc" }),
};
const FLOW = flowOf({ states: STATES });
const ctxOf = (values) => ({ flow: FLOW, state: (id) => (values[id] == null ? { available: false, value: undefined, attrs: {} } : { available: true, value: String(values[id]), attrs: {} }) });
const row = (t, solar, battery, grid) => ({ t, home: solar + battery + grid, solar, battery, grid, level: null });

beforeEach(clearFlow);

test("the home takes the sun first, then the battery, the grid gives the rest", () => {
  assert.deepEqual(split(1000, 300, 400), { home: 1000, solar: 300, battery: 400, grid: 300 });
  assert.deepEqual(split(600, 2500, 0), { home: 600, solar: 600, battery: 0, grid: 0 }, "exported sun is not the home's");
  assert.deepEqual(split(800, 0, -2000), { home: 800, solar: 0, battery: 0, grid: 800 }, "charging is not the home's");
  assert.deepEqual(split(500, 0, 560), { home: 500, solar: 0, battery: 500, grid: 0 }, "nor the inverter's losses");
  assert.deepEqual(split(-5, -3, -1), { home: 0, solar: 0, battery: 0, grid: 0 });
});

test("the main source gives the most; none while the home uses nothing", () => {
  assert.equal(mainOf(split(1000, 400, 0)), "grid");
  assert.equal(mainOf(split(1000, 200, 700)), "battery");
  assert.equal(mainOf(split(1000, 1500, 0)), "solar");
  assert.equal(mainOf(split(0, 100, 0)), null);
  assert.equal(mainOf(null), null);
});

test("a home without a battery has no battery source", () => {
  assert.deepEqual(sourcesOf({ home: "a", solar: "b" }), ["solar", "grid"]);
});

test("a flow names the component's entities and where their earlier history is", () => {
  assert.deepEqual(FLOW.home, own("home"));
  assert.deepEqual(FLOW.before, { [own("home")]: { id: "sensor.load", sign: 1 }, [own("solar")]: { id: "sensor.pv", sign: 1 },
    [own("battery")]: { id: "sensor.bat", sign: -1 }, "sensor.energy_battery_level": { id: "sensor.soc", sign: 1 } });
  assert.equal(FLOW.grid, null);
  assert.equal(flowOf({ states: {} }), null);
  assert.equal(flowOf({}), null);
});

test("a calculated reading has no earlier history", () => {
  const flow = flowOf({ states: { [own("home")]: st(1, { source: null, sign: 1 }) } });
  assert.deepEqual(flow.before, {});
});

test("now: no guess when a reading is missing", () => {
  assert.equal(splitNow(ctxOf({ [own("home")]: 1200, [own("solar")]: 200, [own("battery")]: 300 })).grid, 700);
  assert.equal(batteryNow(ctxOf({ [own("battery")]: -300 })), -300);
  assert.equal(splitNow(ctxOf({ [own("home")]: 500, [own("battery")]: 0 })), null);
});

test("power is written in W, from 1000 W in kW", () => {
  assert.deepEqual(powerText(388, { hass: { language: "en" } }), { v: "388", unit: "W" });
  assert.deepEqual(powerText(1712, { hass: { language: "pl" } }), { v: "1,7", unit: "kW" });
  assert.deepEqual(powerText(null), { v: "—", unit: "" });
});

test("the history is one shared call per span, incomplete rows left out", async () => {
  const calls = [];
  const hass = { connection: {}, callWS: async (m) => { calls.push(m); return {
    [own("home")]: [{ start: FIVE, mean: 500 }, { start: 2 * FIVE, mean: 600 }],
    [own("solar")]: [{ start: FIVE, mean: 500 }],
    [own("battery")]: [{ start: FIVE, mean: -900 }, { start: 2 * FIVE, mean: 0 }],
    // before the installation only the home's own sensors have a history, with their own sign
    "sensor.load": [{ start: 0, mean: 400 }, { start: FIVE, mean: 9 }],
    "sensor.pv": [{ start: 0, mean: 0 }], "sensor.bat": [{ start: 0, mean: -390 }], "sensor.soc": [{ start: 0, mean: 65 }] }; } };
  const rows = await flowHistory(hass, FLOW, 24, 1e9);
  assert.deepEqual(rows, [{ t: 0, home: 400, solar: 0, battery: 390, grid: 10, level: 65, sun: 0, gives: 390, net: null },
    { t: FIVE, home: 500, solar: 500, battery: 0, grid: 0, level: null, sun: 500, gives: -900, net: null }]);
  await flowHistory(hass, FLOW, 24, 1e9 + 1000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].period, "5minute");
  await flowHistory(hass, FLOW, 168, 1e9);
  assert.equal(calls[1].period, "hour");
});

test("a failed read gives no rows and is asked again after 30 s", async () => {
  let n = 0;
  const hass = { connection: {}, callWS: async () => { n += 1; throw new Error("away"); } };
  assert.deepEqual(await flowHistory(hass, FLOW, 24, 1e9), []);
  await flowHistory(hass, FLOW, 24, 1e9 + 1000);
  assert.equal(n, 1);
  await flowHistory(hass, FLOW, 24, 1e9 + 31000);
  assert.equal(n, 2);
});

test("since when: the start of the last run, not across a gap, null when unknown", () => {
  const rows = [row(0, 0, 500, 0), row(FIVE, 0, 0, 500), row(2 * FIVE, 0, 0, 400)];
  assert.equal(since(rows, "grid"), FIVE);
  assert.equal(since(rows, "battery"), null, "changed within the last minutes");
  assert.equal(since(rows.slice(1), "grid"), null, "the run fills the rows");
  assert.equal(since([row(0, 0, 0, 1), row(9 * FIVE, 0, 0, 1)], "grid"), 9 * FIVE);
  assert.equal(since([], "grid"), null);
});

test("today's use by source counts from midnight", () => {
  const midnight = new Date(2026, 5, 2).getTime();
  const sum = todayBySource([row(midnight - FIVE, 0, 0, 9000), row(midnight, 1200, 0, 600)], midnight + 3600e3);
  assert.ok(Math.abs(sum.solar - 0.1) < 1e-9 && Math.abs(sum.grid - 0.05) < 1e-9);
  assert.equal(sum.battery, 0);
});

test("quarter hours are averages; stretches join the same source and end at a gap", () => {
  const [q] = buckets([row(0, 0, 0, 100), row(FIVE, 0, 0, 300)], 3 * FIVE);
  assert.deepEqual(q, { t: 0, home: 200, solar: 0, battery: 0, grid: 200, level: null, sun: null, gives: null, net: null });
  const s = stretches([row(0, 0, 0, 1), row(10, 0, 0, 1), row(20, 5, 0, 1), row(60, 5, 0, 1)], 10);
  assert.deepEqual(s, [{ source: "grid", from: 0, to: 20 }, { source: "solar", from: 20, to: 30 }, { source: "solar", from: 60, to: 70 }]);
});

test("ticks are round and at most three; the battery rests within a few watts", () => {
  assert.deepEqual(wattTicks(3400), [1000, 2000, 3000]);
  assert.deepEqual(wattTicks(210), [100, 200]);
  assert.deepEqual([null, 7, -7, 400, -400].map(batteryState), [null, "waits", "waits", "gives", "charges"]);
});
