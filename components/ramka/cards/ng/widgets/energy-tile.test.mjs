import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clearRows, colourOf, countersOf, isCounter, leadOf, roleOf, rowsOf, scaleOf, tilesOf } from "./energy-tile.js";

const E = (k) => `sensor.energy_${k}`;
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const hassOf = (ids, callWS) => ({ connection: {}, callWS, states: Object.fromEntries(ids.map((id) => [id, st(1)])) });
const ctxOf = (main) => ({ state: (id) => (id === E("main_source") && main ? { available: true, value: main, attrs: {} } : { available: false, attrs: {} }) });
const ALL = ["main_source", "home_from_solar", "home_from_battery", "home_from_grid"].map(E);

beforeEach(clearRows);

test("a tile of a sensor.energy_* counter or power gets its role; any other reading has none", () => {
  assert.deepEqual([E("home_power"), E("solar_power"), E("battery_power"), E("battery_level"), E("grid_power"), E("solar_today"), E("bought_today"), "sensor.desk", null].map(roleOf),
    ["home", "solar", "battery", "battery_level", "grid", "sun_today", "bought", null, null]);
  assert.deepEqual(["used", "sun_today", "home", null].map(isCounter), [true, true, false, false]);
});

test("the leading tiles: the advice first, then the sources this home has", () => {
  assert.deepEqual(tilesOf({ states: {} }), []);
  assert.deepEqual(tilesOf(hassOf(ALL)).map((x) => x.role), ["main", "from_solar", "from_battery", "from_grid"]);
  assert.deepEqual(tilesOf(hassOf([E("advice"), E("main_source"), E("home_from_solar"), E("home_from_grid")])).map((x) => x.role), ["advice", "main", "from_solar", "from_grid"]);
});

test("a source keeps its colour; the main tile takes the main source's", () => {
  assert.equal(colourOf(ctxOf("battery"), "main"), colourOf(ctxOf(), "from_battery"));
  assert.notEqual(colourOf(ctxOf(), "from_grid"), colourOf(ctxOf(), "from_solar"));
  assert.equal(colourOf(ctxOf(), "home"), null);
  assert.equal(colourOf(ctxOf(), "main"), null);
  assert.equal(colourOf(ctxOf("none"), "main"), null);
});

test("the day's rows are the component's own statistics, in one shared call; incomplete rows are left out", async () => {
  const calls = [];
  const hass = hassOf([...ALL, E("home_power"), E("solar_power"), E("battery_power"), E("battery_level")], async (m) => { calls.push(m); return {
    [E("home_power")]: [{ start: 0, mean: 500 }, { start: 300e3, mean: 600 }],
    [E("home_from_solar")]: [{ start: 0, mean: 200 }], [E("home_from_battery")]: [{ start: 0, mean: 300 }], [E("home_from_grid")]: [{ start: 0, mean: 0 }],
    [E("solar_power")]: [{ start: 0, mean: 200 }], [E("battery_power")]: [{ start: 0, mean: 300 }], [E("battery_level")]: [{ start: 0, mean: 60 }] }; });
  assert.deepEqual(await rowsOf(hass, 1e7), [{ t: 0, home: 500, solar: 200, battery: 300, grid: 0, level: 60, sun: 200, gives: 300, net: null }]);
  await rowsOf(hass, 1e7 + 1000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].period, "5minute");
  assert.ok(calls[0].statistic_ids.every((id) => id.startsWith("sensor.energy_")));
});

test("the day's counters as they stood; a failed read is an empty day", async () => {
  const H = 3600e3;
  const hass = hassOf([E("bought_today"), E("solar_today")], async () => ({ [E("bought_today")]: [{ start: 2 * H, state: 0.4 }, { start: H, state: 0.1 }] }));
  const got = await countersOf(hass, 30 * H);
  assert.deepEqual(got[E("bought_today")], [{ t: H, v: 0.1 }, { t: 2 * H, v: 0.4 }]);
  assert.deepEqual(got[E("solar_today")], []);
  assert.deepEqual(await rowsOf(hassOf(ALL, async () => { throw new Error("offline"); }), 1e7), []);
});

test("the advice's leading load: one that can start now, else the earliest wait, else any time", () => {
  const l = (verdict, start = null) => ({ verdict, start });
  assert.equal(leadOf([l("wait", "2026-06-16T08:00:00Z"), l("now")]).verdict, "now");
  assert.equal(leadOf([l("wait", "2026-06-16T08:00:00Z"), l("wait", "2026-06-16T06:00:00Z")]).start, "2026-06-16T06:00:00Z");
  assert.equal(leadOf([l("unknown"), l("any")]).verdict, "any");
  assert.equal(leadOf(undefined), null);
});

test("a chart's top is the day's highest value, said with its unit; a quiet day keeps a floor", () => {
  assert.deepEqual(scaleOf("home", [300, 3210, 90]), { top: 3210, label: "3.2 kW" });
  assert.deepEqual(scaleOf("from_solar", [0, 0]), { top: 200, label: "200 W" });
  assert.deepEqual(scaleOf("bought", [0.1, 20.5]), { top: 20.5, label: "20.5 kWh" });
  assert.deepEqual(scaleOf("battery_level", [55, 65]), { top: 100, label: "100 %" });
});

test("before the component's first record the home's own sensors fill the day, the split worked out as the package does", async () => {
  const src = (source, sign = 1) => st(1, { source, sign });
  const states = { ...Object.fromEntries(ALL.map((id) => [id, st(1)])), [E("home_power")]: src("sensor.load"), [E("solar_power")]: src("sensor.pv"),
    [E("battery_power")]: src("sensor.bat", -1), [E("battery_level")]: src("sensor.soc"), [E("grid_power")]: src("sensor.grid"), [E("bought_today")]: src("sensor.import") };
  const asked = [];
  const old = (mean) => [{ start: 0, mean }, { start: 300e3, mean: 9999 }];
  const callWS = async (m) => { asked.push(...m.statistic_ids); return m.types[0] === "state" ? { "sensor.import": [{ start: 0, state: 2 }, { start: 300e3, state: 9 }], [E("bought_today")]: [{ start: 300e3, state: 3 }] } : {
    "sensor.load": old(1000), "sensor.pv": old(300), "sensor.bat": old(-500), "sensor.soc": old(70), "sensor.grid": old(200),
    [E("home_power")]: [{ start: 300e3, mean: 600 }], [E("solar_power")]: [{ start: 300e3, mean: 0 }], [E("battery_power")]: [{ start: 300e3, mean: 0 }],
    [E("battery_level")]: [{ start: 300e3, mean: 60 }], [E("grid_power")]: [{ start: 300e3, mean: 600 }],
    [E("home_from_solar")]: [{ start: 300e3, mean: 0 }], [E("home_from_battery")]: [{ start: 300e3, mean: 0 }], [E("home_from_grid")]: [{ start: 300e3, mean: 600 }] }; };
  const hass = { connection: {}, callWS, states };
  assert.deepEqual(await rowsOf(hass, 1e7), [
    { t: 0, home: 1000, solar: 300, battery: 500, grid: 200, level: 70, sun: 300, gives: 500, net: 200 },
    { t: 300e3, home: 600, solar: 0, battery: 0, grid: 600, level: 60, sun: 0, gives: 0, net: 600 }]);
  assert.deepEqual((await countersOf(hass, 1e7))[E("bought_today")], [{ t: 0, v: 2 }, { t: 300e3, v: 3 }]);
  assert.ok(asked.includes("sensor.load") && asked.includes("sensor.import"));
});
