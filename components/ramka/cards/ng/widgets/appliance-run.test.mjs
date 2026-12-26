import test from "node:test";
import assert from "node:assert/strict";
import { clearRuns, courseOf, drawRun, readRun, risen, runOf, thinned, timesOf } from "./appliance-run.js";

const NOW = new Date(2026, 11, 6, 14, 0), at = (min) => new Date(NOW.getTime() - min * 60000);
const machine = (over = {}) => ({ entity: "sensor.appliances_dishwasher", state: "running", since: at(60), finished: null, readings: { power: "sensor.p", energy: "sensor.e" }, ...over });

test("a run goes from its start to now, or to its end; at rest there is none", () => {
  assert.deepEqual(runOf(machine(), NOW), { from: +at(60), to: +NOW });
  assert.deepEqual(runOf(machine({ state: "done", finished: at(10) }), NOW), { from: +at(60), to: +at(10) });
  for (const over of [{ state: "ready" }, { state: "offline" }, { since: null }, { state: "done" }, { since: at(-5) }]) assert.equal(runOf(machine(over), NOW), null);
});

test("what a counter rose, also over a gap and a new beginning", () => {
  const rows = (...vs) => vs.map((v, i) => ({ t: i, v }));
  assert.equal(risen(rows(1, 1.5, null, 2)), 1);
  assert.equal(risen(rows(5, 6, .5, 1)), 2);
  assert.equal(risen(rows(null)), null);
  assert.equal(risen(rows(3)), 0);
});

test("many readings are averaged by time, a gap stays a gap", () => {
  const rows = Array.from({ length: 2400 }, (_, i) => ({ t: i, v: i >= 1000 && i < 1200 ? null : 10 })), out = thinned(rows, { from: 0, to: 2400 });
  assert.equal(out.length, 240);
  assert.deepEqual([out[0].v, out[110].v, out[239].v], [10, null, 10]);
});

test("the line goes in steps, holds the last value until the end and breaks where nothing was read", () => {
  const d = drawRun({ from: 0, to: 100, power: [{ t: 0, v: 0 }, { t: 25, v: 200 }, { t: 50, v: null }, { t: 75, v: 100 }] });
  assert.equal(d.line, "M0,100H25V0H50M75,50H100");
  assert.deepEqual([d.marks, d.last], [[{ v: 200, y: 0 }, { v: 0, y: 100 }], 50]);
  assert.deepEqual(drawRun({ from: 0, to: 100, power: [{ t: 0, v: 280 }, { t: 9, v: 400 }] }).marks.map((m) => m.v), [400], "the least is left out beside the most");
  assert.equal(drawRun({ from: 0, to: 100, power: [{ t: 0, v: 5 }] }), null);
  assert.equal(drawRun({ from: 0, to: 100, power: [{ t: 0, v: 1 }, { t: 9, v: 2 }] }).last, 98, "a few watts stay low");
});

test("one read a minute and machine; Wh becomes kWh; a failure is asked again after half a minute", async () => {
  clearRuns();
  let n = 0, fail = false;
  const hass = { states: { "sensor.e": { attributes: { unit_of_measurement: "Wh" } } }, callWS: async () => { n++; if (fail) throw new Error(); return { "sensor.e": [{ s: "100", lu: 1 }, { s: "unavailable", lu: 2 }, { s: "920", lu: 3 }] }; } };
  const run = await readRun(hass, machine(), NOW);
  assert.deepEqual([run.used.toFixed(6), run.power], ["0.820000", []]);
  await readRun(hass, machine(), new Date(+NOW + 59000));
  assert.equal(n, 1);
  fail = true;
  assert.equal(await readRun(hass, machine(), new Date(+NOW + 61000)), null);
  await readRun(hass, machine(), new Date(+NOW + 80000));
  assert.equal(n, 2);
  await readRun(hass, machine(), new Date(+NOW + 95000));
  assert.equal(n, 3);
  assert.equal(await readRun(hass, machine({ readings: {} }), NOW), null);
});

test("the clock under a run has round times, none at its ends", () => {
  const of = (h, m, long) => { const from = new Date(2026, 11, 6, h, m).getTime(); return timesOf({ from, to: from + long * 60000 }).map(({ t }) => new Date(t).toTimeString().slice(0, 5)); };
  assert.deepEqual(of(20, 31, 42), ["20:40", "20:50", "21:00"]);
  assert.deepEqual(of(0, 58, 112), ["01:30", "02:00", "02:30"]);
  assert.deepEqual(of(20, 31, 1), []);
});

test("the course has no gap, joins what is the same and ends with what the machine does now", () => {
  const S = 1000, row = (t, key, state = "running") => ({ t: t * S, key, state }), of = (rows, m) => courseOf(rows, m, { from: 0, to: 1000 * S }).map((p) => [p.from / S, p.to / S, p.key]);
  assert.deepEqual(of([row(5, null), row(100, "wash"), row(300, "drain"), row(310, "rinse"), row(400, null, "unavailable"), row(500, "rinse")], { state: "running", phase: "rinse" }), [[0, 100, null], [100, 310, "wash"], [310, 1000, "rinse"]]);
  assert.deepEqual(of([row(0, "wash")], { state: "paused", phase: "wash" }).at(-1), [1000, 1000, "paused"]);
  assert.deepEqual(of([], { state: "running", phase: null }), [[0, 1000, null]]);
});
