import { test } from "node:test";
import assert from "node:assert/strict";
import { boomyData, noteLabel, spokes, gridRows, progress, NOTES } from "./boomy.js";

test("the sensor read: none without it, unavailable or an unknown state", () => {
  assert.equal(boomyData(null).state, "none");
  assert.equal(boomyData({ state: "unavailable", attributes: { state: "ready" } }).state, "none");
  assert.equal(boomyData({ state: "G1", attributes: { state: "odd" } }).state, "none");
  const d = boomyData({ state: "G1", attributes: { state: "ready", top: { note: "G1" }, needed_minutes: 20 } });
  assert.deepEqual([d.state, d.top.note, d.needed], ["ready", "G1", 20]);
});

test("note names in the language's spelling", () => {
  assert.equal(noteLabel("G#1", "C Cis D Dis E F Fis G Gis A B H"), "Gis1");
  assert.equal(noteLabel("A#0", "C Cis D Dis E F Fis G Gis A B H"), "B0");
  assert.equal(noteLabel("B2", "C Cis D Dis E F Fis G Gis A B H"), "H2");
  assert.equal(noteLabel("C#2", "C C♯ D D♯ E F F♯ G G♯ A A♯ B"), "C♯2");
  assert.equal(noteLabel("G1", ""), "G1");
});

test("spokes: A0 at the top, clockwise, C on the octave ticks; booming from the week once ready, else the evening", () => {
  const levels = Array.from({ length: NOTES }, (_, i) => i / 10);
  const sp = spokes({ week: { ready: true, notes: [{ midi: 31 }], levels }, evening: { notes: [{ midi: 40 }], levels } });
  assert.equal(sp.length, 39);
  assert.deepEqual([sp[0].name, sp[0].angle, sp[38].name], ["A0", 0, "B3"]);
  assert.deepEqual(sp.filter((x) => x.octave).map((x) => x.name), ["C1", "C2", "C3"]);
  assert.deepEqual(sp.filter((x) => x.booms).map((x) => x.name), ["G1"]);
  const eve = spokes({ week: { ready: false, notes: [], levels: null }, evening: { notes: [{ midi: 40 }], levels } });
  assert.deepEqual(eve.filter((x) => x.booms).map((x) => x.name), ["E2"]);
  assert.equal(eve[3].week, null);
});

test("the grid: the top three notes as rows, the last seven days as columns, today last; days missing are empty", () => {
  const daily = [{ notes: ["G1"] }, { notes: [] }, { notes: ["G1", "D#2"] }];
  const rows = gridRows({ week: { notes: [{ note: "G1" }, { note: "D#2" }, { note: "B1" }, { note: "C2" }], daily } });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].days, [false, false, false, false, true, false, true]);
  assert.deepEqual(rows[1].days, [false, false, false, false, false, false, true]);
  assert.deepEqual(gridRows({ week: { notes: [], daily: [] }, evening: { notes: [{ note: "E2" }] } })[0].note, "E2");
});

test("the bar: the week's days once ready, else the evening's minutes of the needed", () => {
  assert.deepEqual(progress({ week: { ready: true, days: 5 } }), { value: 5 / 7, kind: "days", n: 5 });
  assert.deepEqual(progress({ week: { ready: false }, evening: { minutes: 30 }, needed: 20 }), { value: 1, kind: "minutes", n: 30, of: 20 });
  assert.equal(progress({}).value, 0);
});
