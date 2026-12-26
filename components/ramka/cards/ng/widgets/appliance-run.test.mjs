import test from "node:test";
import assert from "node:assert/strict";
import { clearRuns, drawRun, readRun, risen, runOf, thinned } from "./appliance-run.js";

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
  assert.equal(d.area, "M0,100V100H25V0H50V100ZM75,100V50H100V100Z");
  assert.deepEqual([d.most, d.last], [200, 50]);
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
