import { test } from "node:test";
import assert from "node:assert/strict";
import { picture, readerOf } from "./flow.js";
import { DIAGRAM, statesOf } from "../testing/home.mjs";

const see = (values, outage, diagram = DIAGRAM) => {
  const p = picture(diagram, readerOf(statesOf(values)), outage);
  return { ...p, line: (from, to) => p.lines.find((l) => l.from === from && l.to === to) };
};
const near = (shares, wanted) => { for (const [k, v] of Object.entries(wanted)) assert.ok(Math.abs(shares[k] - v) < 0.01, `${k} ${shares[k]}, not ${v}`); };

test("night: everything is the grid's, the switch's position is not known", () => {
  const p = see({ main: [60, 2200, 4], green: [0, -190, 0], port: 190, out: -60 });
  for (const [a, b] of [["grid", "main"], ["main", "house"], ["green", "house"], ["house", "workshop"], ["house", "rest"], ["hybrid", "green"], ["hybrid", "backed"]]) assert.equal(p.line(a, b).main, "grid", `${a} ${b}`);
  assert.deepEqual([...p.unknown], ["solar"]);
  assert.ok(p.line("solar", "hybrid").dashed && p.line("solar", "string").dashed && p.line("string", "green").dashed);
  assert.equal(p.line("battery", "hybrid").rest, true);
});

test("the sun on the hybrid: it feeds the workshop, charges and is sold; the other phases stay the grid's", () => {
  const p = see({ main: [120, -700, 130], green: [0, 1200, 0], port: -1200, out: 1330, pv: 2600, battery: -1200 });
  for (const [a, b] of [["solar", "hybrid"], ["battery", "hybrid"], ["hybrid", "green"], ["green", "house"], ["house", "workshop"], ["hybrid", "backed"], ["grid", "main"]]) assert.equal(p.line(a, b).main, "solar", `${a} ${b}`);
  assert.equal(p.line("house", "rest").main, "grid");
  assert.equal(p.unknown.size, 0);
  assert.deepEqual([p.line("solar", "hybrid").dashed, p.line("solar", "string").dashed], [false, true]);
  assert.equal(p.line("solar", "hybrid").estimated, false);
});

test("the sun on the string inverter: all that comes from it is an estimate", () => {
  const p = see({ main: [-700, -100, -690], green: [800, 610, 800], port: 190, out: -60 });
  assert.equal(p.line("string", "green").power, 2400);
  for (const [a, b] of [["solar", "string"], ["string", "green"], ["green", "house"], ["house", "rest"], ["hybrid", "backed"]]) assert.deepEqual([p.line(a, b).main, p.line(a, b).estimated], ["solar", true], `${a} ${b}`);
  assert.equal(p.line("solar", "hybrid").dashed, true);
});

test("the battery on L2, the grid on L1 and L3: each load has its own colour", () => {
  const p = see({ main: [300, 100, 200], green: [0, 700, 0], port: -700, out: 830, battery: 880 });
  assert.equal(p.line("house", "rest").main, "grid");
  near(p.line("house", "rest").shares, { grid: 1, battery: 0 });
  near(p.line("house", "workshop").shares, { grid: 100 / 800, battery: 700 / 800 });
  assert.equal(p.line("hybrid", "backed").main, "battery");
});

test("the grid charges the battery", () => {
  const p = see({ main: [60, 2100, 0], green: [0, -1700, 0], port: 1700, out: -1570, battery: -1500 });
  assert.equal(p.line("battery", "hybrid").main, "grid");
  assert.equal(p.line("battery", "hybrid").power, -1500);
});

test("an outage: silent meters do not take the colour from what the battery feeds", () => {
  const p = see({ main: null, green: null, port: 0, out: 130, battery: 190 }, true);
  assert.deepEqual([...p.off].sort(), ["green", "grid", "house", "main", "rest", "string", "workshop"]);
  assert.deepEqual([p.line("battery", "hybrid").main, p.line("hybrid", "backed").main], ["battery", "battery"]);
  assert.deepEqual([p.line("grid", "main").power, p.line("grid", "main").dashed], [0, true]);
});

test("a missing reading leaves its lines, and what comes from them, without a colour", () => {
  const p = see({ main: [60, null, 4], green: [0, -190, 0], port: 190, out: -60 });
  assert.equal(p.line("grid", "main").power, null);
  assert.equal(p.line("house", "workshop").shares, null);
  assert.equal(p.line("hybrid", "backed").main, null);
  assert.equal(p.line("house", "rest").main, "grid", "the other phases are read");
});

test("two positions of a switch at once are not known", () => {
  const p = see({ main: [0, 0, 0], green: [800, 800, 800], port: -100, out: 230, pv: 400 });
  assert.deepEqual([...p.unknown], ["solar"]);
});

test("a real ring has no colour; a few watts backwards close none", () => {
  const w = (e) => ({ sum: [{ entity: e }] });
  const ring = { blocks: [{ id: "g", kind: "grid" }, { id: "a", kind: "junction" }, { id: "b", kind: "junction" }, { id: "c", kind: "loads" }],
    lines: [{ from: "g", to: "a", power: w("s.g") }, { from: "a", to: "b", power: w("s.ab") }, { from: "b", to: "a", power: w("s.ba") }, { from: "b", to: "c", power: w("s.c") }] };
  const of = (back) => picture(ring, readerOf(Object.fromEntries(Object.entries({ "s.g": 500, "s.ab": 500, "s.ba": back, "s.c": 480 }).map(([k, v]) => [k, { state: String(v), attributes: {} }]))));
  assert.equal(of(200).lines[3].main, null);
  assert.equal(of(8).lines[3].main, "grid");
});

test("units, a lower limit, a state as condition", () => {
  const states = { "sensor.p": { state: "1.5", attributes: { unit_of_measurement: "kW" } }, "sensor.n": { state: "-4", attributes: {} }, "switch.k": { state: "on", attributes: {} } };
  const d = { blocks: [{ id: "g", kind: "grid" }, { id: "l", kind: "loads" }], lines: [{ from: "g", to: "l", power: { sum: [{ entity: "sensor.p", factor: -1 }] }, on_when: { entity: "switch.k", state: "on" } }, { from: "g", to: "l", power: { min: 0, sum: [{ entity: "sensor.n" }] }, on_when: { entity: "switch.k", state: "off" } }] };
  const { lines } = picture(d, readerOf(states));
  assert.deepEqual(lines.map((l) => [l.power, l.dashed]), [[-1500, false], [0, true]]);
});

test("a line that names no phase does not colour the phases beside another source", () => {
  const at = (battery) => {
    const d = { blocks: [["grid", "grid"], ["battery", "battery"], ["bus", "junction"], ["home", "loads"]].map(([id, kind]) => ({ id, kind })),
      lines: [{ from: "grid", to: "bus", phases: { l1: { sum: [{ entity: "s.g" }] } } }, { from: "battery", to: "bus", ...battery },
        { from: "bus", to: "home", phases: { l1: { sum: [{ entity: "s.g" }] } } }] };
    return picture(d, readerOf({ "s.g": { state: "500", attributes: {} }, "s.b": { state: "3000", attributes: {} } })).lines[2];
  };
  const b = { sum: [{ entity: "s.b" }] };
  assert.equal(at({ power: b }).shares, null);
  assert.equal(at({ phases: { l2: b } }).main, "grid");
});
