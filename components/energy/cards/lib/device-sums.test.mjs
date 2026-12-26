import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hassOf } from "../testing/home.mjs";
import { clearSums, periodStart, readSums, spanOf, sumIn } from "./device-sums.js";

const Z = "Europe/Warsaw", at = (s) => Date.parse(s), MIN = 60_000, HOUR = 60 * MIN;
const THURSDAY = at("2026-06-18T10:00Z");
const STATS = ["sensor.a", "sensor.b"];
const hassWith = (answer = () => ({})) => {
  const asked = [], hass = hassOf({}, "en", async (m) => { asked.push(m); return answer(m); });
  hass.config.time_zone = Z;
  return Object.assign(hass, { asked });
};
beforeEach(() => clearSums());

test("periods begin in Home Assistant's time zone, across both changes of the clock", () => {
  assert.equal(periodStart("today", at("2026-03-29T12:00Z"), Z), at("2026-03-28T23:00Z"));
  assert.equal(periodStart("today", at("2026-10-25T12:00Z"), Z), at("2026-10-24T22:00Z"));
  assert.equal(periodStart("week", at("2026-06-18T10:00Z"), Z), at("2026-06-14T22:00Z"));
  assert.equal(periodStart("week", at("2026-03-29T12:00Z"), Z), at("2026-03-22T23:00Z"));   // a Sunday
  assert.equal(periodStart("month", at("2026-06-18T10:00Z"), Z), at("2026-05-31T22:00Z"));
});

test("whole hours up to the last midnight, five minutes from there, all meters at once; two days more tell an old meter from a new one", async () => {
  const midnight = "2026-06-17T22:00:00.000Z", common = { type: "recorder/statistics_during_period", statistic_ids: STATS, types: ["change"], units: { energy: "kWh" } };
  for (const [period, from] of [["week", "2026-06-12T22:00:00.000Z"], ["today", "2026-06-15T22:00:00.000Z"]]) {
    const hass = hassWith();
    await readSums(hass, STATS, period, THURSDAY);
    assert.deepEqual(hass.asked, [
      { ...common, period: "hour", start_time: from, end_time: new Date(THURSDAY).toISOString() },
      { ...common, period: "5minute", start_time: midnight, end_time: new Date(THURSDAY).toISOString() }]);
  }
});

const MIDNIGHT = at("2026-06-17T22:00Z");
const both = (hour, five) => hassWith((m) => ({ "sensor.a": m.period === "hour" ? hour : five }));
const rowsOf = async (hour, five) => (await readSums(both(hour, five), STATS, "week", THURSDAY)).rows.get("sensor.a");

test("hours up to midnight and five minutes after it follow each other, without those that hold no change", async () => {
  const got = await readSums(both([{ start: MIDNIGHT - 2 * HOUR, change: 1 }, { start: MIDNIGHT - HOUR, change: null }, { start: MIDNIGHT, change: 9 }], [{ start: MIDNIGHT, change: 0.5 }]), STATS, "week", THURSDAY);
  assert.deepEqual([got.start, got.end], [at("2026-06-14T22:00Z"), THURSDAY]);
  assert.deepEqual(got.rows.get("sensor.a"), [{ t: MIDNIGHT - 2 * HOUR, end: MIDNIGHT - HOUR, kwh: 1 }, { t: MIDNIGHT, end: MIDNIGHT + 5 * MIN, kwh: 0.5 }]);
  assert.deepEqual(got.rows.get("sensor.b"), []);
});

test("a statistic without five-minute rows, as an external one, has today by the hour", async () => {
  assert.deepEqual((await rowsOf([{ start: MIDNIGHT - HOUR, change: 1 }, { start: MIDNIGHT, change: 2 }], [])).map((r) => r.kwh), [1, 2]);
});

test("a counter that Home Assistant begins again after a long silence does not take its old sum off", async () => {
  assert.deepEqual((await rowsOf([{ start: MIDNIGHT - HOUR, change: -500 }], [{ start: MIDNIGHT, change: 3 }])).map((r) => r.kwh), [0, 3]);
  // A small step back in running data is the meter's own noise and stays.
  assert.deepEqual((await rowsOf([{ start: MIDNIGHT - HOUR, change: 1 }], [{ start: MIDNIGHT, change: -0.01 }])).map((r) => r.kwh), [1, -0.01]);
});

test("one failed read makes the sums unknown, not smaller", async () => {
  const hass = hassWith((m) => { if (m.period === "hour") throw new Error("no"); return {}; });
  assert.equal(await readSums(hass, STATS, "week", THURSDAY), null);
  await readSums(hass, STATS, "week", THURSDAY + 29_000);
  assert.equal(hass.asked.length, 2);
  await readSums(hass, STATS, "week", THURSDAY + 31_000);
  assert.equal(hass.asked.length, 4);
});

test("sums are kept five minutes, and a new day is a new read", async () => {
  const hass = hassWith(), late = at("2026-06-18T21:59Z");
  await readSums(hass, STATS, "today", late);
  await readSums(hass, STATS, "today", late + 30_000);
  assert.equal(hass.asked.length, 2);
  await readSums(hass, STATS, "today", late + 2 * MIN);
  assert.equal(hass.asked[3].start_time, "2026-06-18T22:00:00.000Z");
  await readSums(hass, ["sensor.a"], "today", late + 2 * MIN);
  assert.equal(hass.asked.length, 6);
  await readSums(hass, ["sensor.a"], "today", late + 8 * MIN);
  assert.equal(hass.asked.length, 8);
});

const hours = (...at) => at.map(([h, kwh = 1]) => ({ t: h * HOUR, end: (h + 1) * HOUR, kwh }));

test("a sum between two moments", () => {
  assert.equal(sumIn(hours([0, 1], [5, 2], [9, 4]), 5 * HOUR, 9 * HOUR), 2);
  assert.equal(sumIn([], 0, HOUR), null);
  assert.equal(sumIn(hours([0]), 5 * HOUR, 9 * HOUR), null);
  assert.equal(sumIn(hours([0, -0.1]), 0, HOUR), 0);
});

test("from when to when a meter counts; up to an hour at either end is on time", () => {
  assert.deepEqual(spanOf(hours([0], [9]), 0, 10 * HOUR), { from: 0, to: 10 * HOUR });
  assert.deepEqual(spanOf(hours([1], [8]), 0, 10 * HOUR), { from: 0, to: 10 * HOUR });
  assert.deepEqual(spanOf(hours([3], [5]), 0, 10 * HOUR), { from: 3 * HOUR, to: 6 * HOUR });
  assert.equal(spanOf([], 0, 10 * HOUR), null);
  // A counter that sleeps at night: the first row of its morning holds all since the last one.
  assert.deepEqual(spanOf(hours([-10], [7], [9]), 0, 10 * HOUR), { from: 0, to: 10 * HOUR });
  assert.equal(spanOf(hours([-10]), 0, 10 * HOUR), null);
});
