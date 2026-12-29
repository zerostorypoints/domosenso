import { test } from "node:test";
import assert from "node:assert/strict";
import { dearest, priceDiffers, readHours, readSolar, readSources, readUses, setupOf } from "./tariff-data.js";

const HOUR = 3600e3, MIN = 60e3, NOW = Date.parse("2026-12-10T10:02:00+01:00"), TOP = Date.parse("2026-12-10T10:00:00+01:00");
const zones = [{ id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }];
const attributes = {
  component: "energy", current: "two", currency: "PLN", clock: "wall", meter: { bought: "sensor.in", sold: "sensor.out" }, selling: { mode: "net_billing" }, holidays: { dates: [], easter_days: [] },
  list: [{ id: "two", name: "Two", source: "invented", zones, rates: [{ from: "2026-01-01", until: "2026-12-31", price: { dear: 1, cheap: 0.5 }, fixed: 30 }] }],
};
function home({ answer = () => ({}), states = {}, a = attributes } = {}) {
  const calls = [];
  const hass = { config: { time_zone: "Europe/Warsaw" }, connection: {}, user: { id: "u" }, states: { "sensor.energy_tariffs": { state: "two", attributes: a }, ...states },
    callWS: async (m) => { calls.push(m); return answer(m, calls.length); } };
  return { hass, calls };
}
const series = (m, value = 1) => { const out = []; for (let t = Math.max(Date.parse(m.start_time), TOP - 5 * HOUR); t < Date.parse(m.end_time); t += HOUR) out.push({ start: t, change: value }); return out; };

test("the entity gives the setup, in the home's own time zone", () => {
  const { hass } = home(), s = setupOf(hass);
  assert.deepEqual([s.bought, s.sold, s.current, s.clock, s.timeZone, s.currency, s.selling.mode, s.list.length], ["sensor.in", "sensor.out", "two", "wall", "Europe/Warsaw", "PLN", "net_billing", 1]);
  assert.equal(setupOf(hass), s);
});

test("without the entity, or while it is unavailable, there is no setup", () => {
  assert.equal(setupOf({ states: {} }), null);
  assert.equal(setupOf(undefined), null);
  assert.equal(setupOf({ states: { "sensor.energy_tariffs": { state: "unavailable", attributes: {} } } }), null);
});

test("a year and more of hours is read once, then only what is new", async () => {
  const { hass, calls } = home({ answer: (m) => ({ "sensor.in": series(m), "sensor.out": series(m, 0.5) }) }), setup = setupOf(hass);
  const first = await readHours(hass, setup, NOW);
  assert.deepEqual([calls[0].type, calls[0].period, calls[0].types, calls[0].units, calls[0].statistic_ids], ["recorder/statistics_during_period", "hour", ["change"], { energy: "kWh" }, ["sensor.in", "sensor.out"]]);
  assert.ok(NOW - Date.parse(calls[0].start_time) >= 400 * 24 * HOUR);
  assert.deepEqual([first.failed, first.rows.length, first.rows[0]], [false, 5, { t: TOP - 5 * HOUR, bought: 1, sold: 0.5 }]);
  assert.equal(await readHours(hass, setup, NOW + 4 * MIN), first);
  assert.equal(calls.length, 1);
  const later = await readHours(hass, setup, NOW + HOUR);
  assert.equal(Date.parse(calls[1].start_time), TOP - HOUR);
  assert.deepEqual([later.rows.length, later.rows.at(-1).t, new Set(later.rows.map((r) => r.t)).size], [6, TOP, 6]);
});

test("the same rows stay the same while nothing is new", async () => {
  const { hass } = home({ answer: (m) => ({ "sensor.in": series(m) }) }), setup = setupOf(hass);
  const first = await readHours(hass, setup, NOW);
  assert.equal(await readHours(hass, setup, NOW + 6 * MIN), first);
});

test("two askers at once make one read", async () => {
  const { hass, calls } = home({ answer: (m) => ({ "sensor.in": series(m) }) }), setup = setupOf(hass);
  const [a, b] = await Promise.all([readHours(hass, setup, NOW), readHours(hass, setup, NOW)]);
  assert.equal(a, b); assert.equal(calls.length, 1);
});

test("a failed read keeps what was read and is asked again soon", async () => {
  const { hass, calls } = home({ answer: (m, n) => { if (n === 2) throw new Error("gone"); return { "sensor.in": series(m) }; } }), setup = setupOf(hass);
  await readHours(hass, setup, NOW);
  const failed = await readHours(hass, setup, NOW + HOUR);
  assert.deepEqual([failed.failed, failed.rows.length], [true, 5]);
  await readHours(hass, setup, NOW + HOUR + 1000);
  assert.equal(calls.length, 2);
  const again = await readHours(hass, setup, NOW + HOUR + 6000);
  assert.deepEqual([again.failed, again.rows.length], [false, 6]);
});

test("a home that only buys has nothing sold, and a counter that falls gave nothing", async () => {
  const { hass, calls } = home({ a: { ...attributes, meter: { bought: "sensor.in" } }, answer: () => ({ "sensor.in": [{ start: TOP - 2 * HOUR, change: -4 }, { start: TOP - HOUR, change: 2 }, { start: "x", change: 1 }, { start: TOP - 3 * HOUR, change: null }] }) });
  const { rows } = await readHours(hass, setupOf(hass), NOW);
  assert.deepEqual(calls[0].statistic_ids, ["sensor.in"]);
  assert.deepEqual(rows, [{ t: TOP - 2 * HOUR, bought: 0, sold: 0 }, { t: TOP - HOUR, bought: 2, sold: 0 }]);
});

test("the sun: what was forecast for days gone by but the counter's first, and what is for those to come", async () => {
  const day = (text) => Date.parse(`${text}T00:00:00+01:00`);
  const { hass } = home({ states: {
    "sensor.energy_solar_today": { state: "1", attributes: {} },
    "sensor.energy_solar_forecast": { state: "9", attributes: { hours: [{ start: day("2026-12-11") / 1000 + 36000, kwh: 2 }, { start: day("2026-12-11") / 1000 + 39600, kwh: 3 }] } } },
    answer: () => ({ "sensor.energy_solar_today": [{ start: day("2026-12-08"), change: 7 }, { start: day("2026-12-09"), change: 5 }], "sensor.energy_solar_forecast_so_far": [{ start: day("2026-12-08"), change: 4 }, { start: day("2026-12-09"), change: 6 }] }) });
  const { kept, ahead } = await readSolar(hass, NOW);
  assert.deepEqual([[...kept], [...ahead]], [[["2026-12-09", 6]], [["2026-12-11", 5]]]);
});

test("without panels the sun is empty and nothing is asked", async () => {
  const { hass, calls } = home(), { kept, ahead } = await readSolar(hass, NOW);
  assert.deepEqual([kept.size, ahead.size, calls.length], [0, 0, 0]);
});

test("a price that is not the tariff's is noticed", () => {
  const priced = (state) => { const { hass } = home({ states: { "sensor.energy_price_now": { state, attributes: {} } } }); return priceDiffers(hass, setupOf(hass), NOW); };
  assert.deepEqual([priced("1.0004"), priced("1.01"), priced("unknown")], [false, true, false]);
  const { hass } = home();
  assert.equal(priceDiffers(hass, setupOf(hass), NOW), false);
});

// ---- The sources of each hour, and what each device used.
const DAY = { from: "2026-12-10", to: "2026-12-10" }, EIGHT = Date.parse("2026-12-10T08:00:00+01:00"), NIGHT = Date.parse("2026-12-10T03:00:00+01:00");
const power = (state = "0") => ({ state, attributes: {} }), mean = (t, v) => ({ start: t, mean: v });
const FLOW = { "sensor.energy_home_power": power(), "sensor.energy_solar_power": power(), "sensor.energy_battery_power": power() };
const machines = [["oven", "oven"], ["tv", "tv"], ["battery", "battery"], ["lamp", "lamp"], ["fan", "fan"]].map(([id, kind]) => ({ id, kind, stat: `sensor.${id}` }));
const uses = (o) => new Map(Object.entries(o).map(([id, rows]) => [id, rows.map(([t, kwh]) => ({ t, kwh }))]));
const hour = (o) => ({ home: 2, solar: 0, battery: 0, grid: 2, spare: 0, ...o });

test("what fed the home in each hour, and what the sun had left", async () => {
  const { hass, calls } = home({ states: FLOW, answer: () => ({ "sensor.energy_home_power": [mean(EIGHT, 2000), mean(NIGHT, 1000)], "sensor.energy_solar_power": [mean(EIGHT, 500), mean(NIGHT, 0)], "sensor.energy_battery_power": [mean(EIGHT, 500), mean(NIGHT, -300)] }) });
  const { by, failed } = await readSources(hass, setupOf(hass), DAY, NOW);
  assert.deepEqual([failed, by.get(EIGHT), by.get(NIGHT)], [false, { home: 2, solar: 0.5, battery: 0.5, grid: 1, spare: 0 }, { home: 1, solar: 0, battery: 0, grid: 1, spare: 0 }]);
  assert.deepEqual([calls[0].period, Date.parse(calls[0].start_time), Date.parse(calls[0].end_time)], ["hour", Date.parse("2026-12-10T00:00:00+01:00"), TOP]);
  await readSources(hass, setupOf(hass), DAY, NOW + MIN);
  assert.equal(calls.length, 1);
});

test("a home without panels and battery asks nothing: all of it is the grid's", async () => {
  const { hass, calls } = home({ states: { "sensor.energy_home_power": power() } });
  assert.deepEqual([await readSources(hass, setupOf(hass), DAY, NOW), calls.length], [{ by: null, failed: false }, 0]);
});

test("sources that cannot be read are unknown, not the grid's", async () => {
  const { hass } = home({ states: FLOW, answer: () => { throw new Error("gone"); } }), { by, failed } = await readSources(hass, setupOf(hass), DAY, NOW);
  assert.deepEqual([by.size, failed], [0, true]);
});

test("every device of the list with a counter is read, over the days asked for", async () => {
  const machine = (id, energy) => ({ state: "off", attributes: { component: "appliances", id, kind: "washer", label: null, order: 1, readings: { energy } } });
  const { hass, calls } = home({ states: { "sensor.appliances_washer": machine("washer", "sensor.w"), "sensor.appliances_dryer": machine("dryer", undefined) }, answer: () => ({ "sensor.w": [{ start: EIGHT, change: 1.5 }] }) });
  assert.deepEqual([...await readUses(hass, setupOf(hass), DAY, NOW)], [["washer", [{ t: EIGHT, kwh: 1.5 }]]]);
  assert.deepEqual([calls[0].statistic_ids, Date.parse(calls[0].end_time)], [["sensor.w"], TOP]);
});

test("dear is what a device took from the grid in dear hours; the three largest", () => {
  const s = setupOf(home().hass), by = new Map([[EIGHT, hour({ battery: 1, grid: 1, spare: 0.5 })], [NIGHT, hour()]]);
  const used = uses({ oven: [[EIGHT, 2], [NIGHT, 9]], tv: [[EIGHT, 0.09]], battery: [[EIGHT, 2]], lamp: [[EIGHT, 0.4]], fan: [[EIGHT, 0.6]] });
  assert.deepEqual(dearest(used, machines, by, s, DAY), [{ id: "battery", kwh: 1.5, saving: 0.75 }, { id: "oven", kwh: 1, saving: 0.5 }, { id: "fan", kwh: 0.3, saving: 0.15 }]);
});

test("an hour nobody read counts for no device; without sources all is the grid's; other days do not count", () => {
  const s = setupOf(home().hass), used = uses({ oven: [[EIGHT, 2]] });
  assert.deepEqual(dearest(used, machines, new Map(), s, DAY), []);
  assert.deepEqual(dearest(used, machines, null, s, DAY), [{ id: "oven", kwh: 2, saving: 1 }]);
  assert.deepEqual(dearest(used, machines, null, s, { from: "2026-12-11", to: "2026-12-11" }), []);
  assert.deepEqual(dearest(uses({ tv: [[EIGHT, 0.04]] }), machines, null, s, DAY), []);
});
