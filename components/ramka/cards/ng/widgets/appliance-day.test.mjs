import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clearDays, DAY, drawDay, halves, readDays } from "./appliance-day.js";

const MIN = 60e3, NOW = Date.parse("2026-12-06T20:15:00Z");
// Five-minute means over the day: `of(minutes ago)` in W.
const rows = (of) => Array.from({ length: 288 }, (_, i) => { const ago = (288 - i) * 5; return { start: NOW - ago * MIN, mean: of(ago) }; });
const highest = (d) => Math.min(...d.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2));
beforeEach(clearDays);

test("half hours by the clock, in time order, without what is no number", () => {
  const got = halves([{ start: NOW - 5 * MIN, mean: 30 }, { start: NOW - 10 * MIN, mean: 10 }, { start: NOW - 40 * MIN, mean: null }, { start: NOW - 45 * MIN, mean: 50 }]);
  assert.deepEqual(got.map((p) => p.v), [50, 20]);
  assert.ok(got[0].t < got[1].t && got[1].t < NOW);
});

test("no power, no reading and a day long ago are no wave; standby is a low one", () => {
  assert.equal(drawDay(undefined, NOW), null);
  assert.equal(drawDay(halves(rows(() => .2)), NOW), null);
  const low = drawDay(halves(rows((ago) => (ago < 60 ? 1000 : 15))), NOW).line.match(/-?[\d.]+/g).map(Number);
  assert.ok(low[1] > 80 && low[1] < 90, "15 W beside 1000 W");
  assert.equal(drawDay(halves(rows(() => 900)), NOW + 2 * DAY), null);
});

test("a run rises where it was, and little power stays low", () => {
  const run = drawDay(halves(rows((ago) => (ago > 660 && ago <= 780 ? 2000 : 0))), NOW);
  const top = [...run.line.matchAll(/ ([\d.]+) ([\d.]+)(?= C|$)/g)].map((m) => [+m[1], +m[2]]).filter(([, y]) => y < 10);
  assert.ok(top.length && top.every(([x]) => x > 44 && x < 56), "twelve hours ago is the middle");
  const small = drawDay(halves(rows(() => 25)), NOW);
  assert.ok(highest(small.line) > 40);
});

test("a time without readings is left open", () => {
  const got = drawDay(halves(rows((ago) => (ago > 300 && ago < 600 ? null : 500))), NOW);
  assert.equal(got.line.match(/M/g).length, 2);
  assert.equal(got.area.match(/Z/g).length, 2);
});

test("one question for all, kept for five minutes; a failed one is asked again sooner", async () => {
  const asked = [], hass = { connection: {}, callWS: async (q) => { asked.push(q); return { "sensor.b": rows(() => 100) }; } };
  const first = readDays(hass, ["sensor.b", undefined, "sensor.a", "sensor.b"], NOW);
  assert.equal(first, readDays(hass, ["sensor.a", "sensor.b"], NOW + 4 * MIN));
  const got = await first;
  assert.deepEqual([asked.length, asked[0].statistic_ids, asked[0].period, asked[0].units], [1, ["sensor.a", "sensor.b"], "5minute", { power: "W" }]);
  assert.deepEqual(got["sensor.a"], []);
  assert.ok(got["sensor.b"].length >= 48);
  readDays(hass, ["sensor.a", "sensor.b"], NOW + 6 * MIN);
  await null; await null;
  assert.equal(asked.length, 2);
  let n = 0;
  const bad = { connection: {}, callWS: async () => { n++; throw new Error("no"); } };
  assert.deepEqual(await readDays(bad, ["sensor.a"], NOW), {});
  await readDays(bad, ["sensor.a"], NOW + 10e3); assert.equal(n, 1);
  await readDays(bad, ["sensor.a"], NOW + 31e3); assert.equal(n, 2);
});

test("standby beside a peak stays where it is", () => {
  const ys = drawDay(halves(rows((ago) => (ago > 660 && ago <= 690 ? 2000 : 15))), NOW).line.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2);
  const standby = ys[0];
  assert.ok(Math.max(...ys) <= standby + .1 && Math.min(...ys) >= 4 - .1);
});
