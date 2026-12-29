import test from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { CURVE_HTML, writeCurve } from "./appliance-curve.js";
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
  assert.equal(risen(rows(1523.4, 1523.42, 1523.41, 1524)).toFixed(2), "0.60", "a small fall is no new beginning");
  assert.equal(risen(rows(1523.4, 0, null, 0, 1523.5)).toFixed(2), "0.10", "nor is a single stray nought");
  assert.equal(risen(rows(null)), null);
  assert.equal(risen(rows(3)), 0);
});

test("many readings are averaged by time, a gap stays a gap", () => {
  const rows = Array.from({ length: 2400 }, (_, i) => ({ t: i, v: i >= 1000 && i < 1200 ? null : 10 })), out = thinned(rows, { from: 0, to: 2400 });
  assert.equal(out.length, 240);
  assert.deepEqual([out[0].v, out[110].v, out[239].v], [10, null, 10]);
});

test("a short peak and a short fall keep their height among many readings", () => {
  const rows = Array.from({ length: 2400 }, (_, i) => ({ t: i, v: i === 1003 ? 2200 : i === 1800 ? 5 : 60 })), out = thinned(rows, { from: 0, to: 2400 }).map((r) => r.v);
  assert.deepEqual([Math.max(...out), Math.min(...out)], [2200, 5]);
  const one = thinned(rows.map((r) => ({ t: r.t, v: r.t === 1007 ? 5 : r.t === 1800 ? 60 : r.v })), { from: 0, to: 2400 });
  assert.deepEqual([Math.max(...one.map((r) => r.v)), Math.min(...one.map((r) => r.v))], [2200, 5], "both in one step");
  assert.ok(one.every((r, i) => !i || r.t > one[i - 1].t));
});

test("a sensor in kW fills the card as one in W; what has not changed is not written again", () => {
  const host = document.createElement("div");
  host.innerHTML = CURVE_HTML;
  const ctx = { hass: { states: { "sensor.p": { state: "2.1", attributes: { unit_of_measurement: "kW" } } } }, lang: "en", locale: {}, t: (k) => k, config: {} };
  const run = { from: +at(60), to: +NOW, power: [{ t: +at(60), v: .06 }, { t: +at(30), v: 2.1 }] }, el = host.firstElementChild;
  assert.equal(writeCurve(ctx, el, run, machine(), NOW), true);
  const marks = [...el.querySelectorAll("em")];
  assert.deepEqual(marks.map((e) => e.textContent), ["2.1\u00a0kW", "0.06\u00a0kW"]);
  assert.match(el.querySelector("path").getAttribute("d"), /V0H/);
  writeCurve(ctx, el, run, machine(), NOW);
  assert.equal(el.querySelector("em"), marks[0]);
});

test("a run that is over is whole once the Recorder had time for its end", async () => {
  clearRuns();
  const hass = { states: {}, callWS: async () => ({}) }, done = machine({ state: "done", finished: at(10) });
  assert.equal((await readRun(hass, done, new Date(+at(10) + 5000))).whole, false);
  assert.equal((await readRun(hass, done, NOW)).whole, true);
  assert.equal((await readRun(hass, machine(), NOW)).whole, false);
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

// ---- SPEC-115: a run from before the virtual meter was there is read at its source.
const row = (min, s) => ({ s: String(s), lu: +at(min) / 1000 }), OWN = { power: "sensor.vp", energy: "sensor.ve" };
const asking = (answers) => { const asked = []; return { asked, states: {
  "sensor.vp": { attributes: { component: "energy-meter", source: "sensor.p" } }, "sensor.ve": { attributes: { component: "energy-meter", source: "sensor.e", unit_of_measurement: "kWh" } }, "sensor.e": { attributes: { unit_of_measurement: "Wh" } } },
  callWS: async (m) => { asked.push(m.entity_ids); return Object.fromEntries(m.entity_ids.filter((id) => answers[id]).map((id) => [id, answers[id]])); } }; };
const SOURCE = { "sensor.p": [row(60, 10), row(30, 2000)], "sensor.e": [row(60, 100), row(5, 900)] };

test("a run the virtual meter saw from its start is its own", async () => {
  clearRuns();
  const hass = asking({ ...SOURCE, "sensor.vp": [row(59, 7), row(20, 70)], "sensor.ve": [row(59, 1), row(5, 3)] }), run = await readRun(hass, machine({ readings: OWN }), NOW);
  assert.deepEqual([run.power.map((r) => r.v), run.used, hass.asked], [[7, 70], 2, [["sensor.vp", "sensor.ve"]]]);
});

test("a run from before it, or one it came into, is that of the source, in the source's unit", async () => {
  for (const own of [{}, { "sensor.vp": [row(20, 70), row(10, 60)], "sensor.ve": [row(20, 0), row(5, 0.3)] }]) {
    clearRuns();
    const hass = asking({ ...SOURCE, ...own }), run = await readRun(hass, machine({ readings: OWN }), NOW);
    assert.deepEqual([run.power.map((r) => r.v), run.used.toFixed(3)], [[10, 2000], "0.800"]);
    assert.deepEqual(hass.asked, [["sensor.vp", "sensor.ve"], ["sensor.p", "sensor.e"]]);
  }
});

test("where the source has nothing either, what the virtual meter saw stays", async () => {
  clearRuns();
  const hass = asking({ "sensor.vp": [row(20, 70), row(10, 60)], "sensor.ve": [row(20, 0), row(5, 0.3)] }), run = await readRun(hass, machine({ readings: OWN }), NOW);
  assert.deepEqual([run.power.map((r) => r.v), run.used.toFixed(1)], [[70, 60], "0.3"]);
});

test("what a run cost comes with its kWh, in one request; a cost younger than the run is not its cost", async () => {
  const from = Date.parse("2026-06-15T08:00:00Z"), now = new Date(from + 3600e3), row = (min, v) => ({ s: String(v), lu: from / 1000 + min * 60 }), asked = [];
  const read = async (cost) => {
    clearRuns();
    const hass = { connection: {}, states: { "sensor.kwh": { attributes: { unit_of_measurement: "kWh" } }, "sensor.cost": { attributes: { unit_of_measurement: "PLN" } } }, callWS: async (m) => { asked.push(m.entity_ids); return { "sensor.kwh": [row(0, 10), row(30, 10.8)], "sensor.cost": cost }; } };
    return (await readRun(hass, { entity: "sensor.m", state: "running", since: new Date(from), readings: { energy: "sensor.kwh", cost: "sensor.cost" } }, now)).cost;
  };
  assert.ok(Math.abs(await read([row(0, 5), row(30, 5.31)]) - 0.31) < 1e-9);
  assert.deepEqual(asked, [["sensor.kwh", "sensor.cost"]]);
  assert.deepEqual([await read([row(20, 0), row(30, 0.1)]), await read([])], [null, null]);
});

test("how much of a run came from the sun comes with it, in kWh; not from a counter younger than the run", async () => {
  const now = new Date("2026-09-06T12:00:00Z"), from = now.getTime() - 3600e3, rows = (at, ...v) => v.map((s, i) => ({ s: String(s), lu: (at + i * 60e3) / 1000 }));
  const read = async (green) => {
    const unit = (u) => ({ attributes: { unit_of_measurement: u } }), hass = { connection: {}, states: { "sensor.kwh": unit("kWh"), "sensor.green": unit("Wh") }, callWS: async () => ({ "sensor.kwh": rows(from, 1, 2), "sensor.green": green }) };
    return (await readRun(hass, { entity: "sensor.m", state: "running", since: new Date(from), readings: { energy: "sensor.kwh", green: "sensor.green" } }, now)).green;
  };
  assert.equal(await read(rows(from, 100, 600)), .5);
  assert.equal(await read(rows(from + 1800e3, 0, 600)), null);
  assert.equal(await read([]), null);
});
