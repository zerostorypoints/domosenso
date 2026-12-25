import { test } from "node:test";
import assert from "node:assert/strict";
import { columnsFor, isOn, layoutOf } from "./appliance-layout.js";

const T = new Date(2026, 11, 6, 14, 0);
const m = (id, state = "ready", over = {}) => ({ id, state, since: null, finished: null, ...over });
const KINDS_OF_ON = ["running", "done", "error", "delayed", "paused"];
// n machines, the first `on` of them active.
const room = (n, on = 0) => Array.from({ length: n }, (_, i) => m(`m${i}`, i < on ? KINDS_OF_ON[i % 5] : ["ready", "off", "offline"][i % 3]));
const ids = (list) => list.map((x) => x.id);
const counts = (n, on, o) => { const l = layoutOf(room(n, on), o); return [l.large.length, l.tiles.length, l.names.length, l.more.length]; };

test("up to three machines all are large, in the order of the inputs", () => {
  for (const o of [{}, { far: true }]) {
    assert.deepEqual(counts(1, 0, o), [1, 0, 0, 0]);
    assert.deepEqual(ids(layoutOf([m("a"), m("b", "running"), m("c", "error")], o).large), ["a", "b", "c"]);
  }
  assert.deepEqual(counts(0, 0), [0, 0, 0, 0]);
});

test("four to six: up to three active are large, the others tiles; more active, or none: all are tiles", () => {
  assert.deepEqual([0, 1, 3, 4].map((on) => counts(4, on)), [[0, 4, 0, 0], [1, 3, 0, 0], [3, 1, 0, 0], [0, 4, 0, 0]]);
  assert.deepEqual([0, 2, 3, 4, 6].map((on) => counts(6, on)), [[0, 6, 0, 0], [2, 4, 0, 0], [3, 3, 0, 0], [0, 6, 0, 0], [0, 6, 0, 0]]);
});

test("seven to twelve: the active are tiles, the resting names", () => {
  assert.deepEqual([0, 1, 4, 7].map((on) => counts(7, on)), [[0, 0, 7, 0], [0, 1, 6, 0], [0, 4, 3, 0], [0, 7, 0, 0]]);
  assert.deepEqual([0, 2, 12].map((on) => counts(12, on)), [[0, 0, 12, 0], [0, 2, 10, 0], [0, 12, 0, 0]]);
});

test("more than twelve: the resting that do not fit are a number, never an active one, never one alone where a name fits", () => {
  assert.deepEqual([0, 1, 11, 12, 13].map((on) => counts(13, on)), [[0, 0, 11, 2], [0, 1, 10, 2], [0, 11, 0, 2], [0, 12, 1, 0], [0, 13, 0, 0]]);
  assert.deepEqual([0, 5, 14].map((on) => counts(20, on)), [[0, 0, 11, 9], [0, 5, 6, 9], [0, 14, 0, 6]]);
});

test("Ambient: up to three active are large whatever the number, more are tiles, the resting names; all resting as on the page", () => {
  const far = { far: true };
  assert.deepEqual([0, 1, 3, 4].map((on) => counts(4, on, far)), [[0, 4, 0, 0], [1, 0, 3, 0], [3, 0, 1, 0], [0, 4, 0, 0]]);
  assert.deepEqual([[6, 4], [8, 2], [8, 0], [16, 3], [16, 5]].map(([n, on]) => counts(n, on, far)), [[0, 4, 2, 0], [2, 0, 6, 0], [0, 0, 8, 0], [3, 0, 8, 5], [0, 5, 6, 5]]);
});

test("a view with less room says how many can be large and how many names stand beside the number", () => {
  assert.deepEqual(counts(6, 3, { most: 2 }), [0, 6, 0, 0]);
  assert.deepEqual(counts(6, 2, { most: 2 }), [2, 4, 0, 0]);
  assert.deepEqual(counts(8, 1, { fit: () => 3 }), [0, 1, 3, 4]);
  assert.deepEqual(counts(8, 1, { fit: (rest) => rest.length }), [0, 1, 7, 0]);
  assert.deepEqual(counts(20, 5, { fit: () => 99 }), [0, 5, 6, 9], "never more than the size a room is made for");
});

test("order: fault, waits for you, running, delayed, resting; inside a group as in the inputs", () => {
  const all = [m("r1"), m("run1", "running"), m("late", "delayed"), m("done", "done"), m("bad", "error"), m("run2", "running"), m("pause", "paused"), m("r2", "off")];
  const l = layoutOf(all);
  assert.deepEqual(ids(l.tiles), ["bad", "done", "pause", "run1", "run2", "late"]);
  assert.deepEqual(ids(l.names), ["r1", "r2"]);
  assert.deepEqual(ids(layoutOf([m("a"), m("b"), m("c", "running"), m("d", "done")]).large), ["d", "c"]);
});

test("an offline machine rests, unless its run is still open; done is on for as long as the machine says it", () => {
  assert.deepEqual([isOn(m("a", "offline")), isOn(m("a", "offline", { since: T })), isOn(m("a", "offline", { since: T, finished: T }))], [false, true, false]);
  assert.equal(isOn(m("a", "done", { finished: new Date(0) })), true);
});

test("for every number of machines and active ones: none lost, none twice, only resting ones without a place, at most three large", () => {
  for (const far of [false, true]) for (let n = 0; n <= 24; n++) for (let on = 0; on <= n; on++) {
    const all = room(n, on), before = ids(all).join(), l = layoutOf(all, { far }), name = `${n} machines, ${on} active, far ${far}`;
    assert.deepEqual([...ids(l.large), ...ids(l.tiles), ...ids(l.names), ...ids(l.more)].sort(), ids(all).sort(), name);
    if (n > 3) assert.equal([...l.names, ...l.more].some(isOn), false, name);
    assert.ok(l.large.length <= 3, name);
    assert.deepEqual(layoutOf(all, { far }), l, name);
    assert.equal(ids(all).join(), before, "the list it was given is as it was");
  }
});

test("tiles lose their picture only when there are more than twelve", () => {
  assert.deepEqual([4, 12, 13, 14].map((on) => layoutOf(room(20, on)).dense), [false, false, true, true]);
});

test("the columns follow the room: few and tall upright, no row left nearly empty for nothing", () => {
  assert.deepEqual([[4, 1164, 620], [6, 1164, 620], [12, 1164, 620], [1, 1164, 620], [2, 1164, 620]].map((a) => columnsFor(...a)), [2, 3, 4, 1, 2]);
  assert.deepEqual([[4, 700, 1100], [6, 700, 1100], [12, 700, 1100], [1, 700, 1100]].map((a) => columnsFor(...a)), [2, 2, 3, 1]);
  assert.equal(columnsFor(0, 700, 1100), 1);
  assert.deepEqual([columnsFor(9, 400, 1350), columnsFor(9, 400, 1350, 200)], [1, 2], "none lower than asked");
});
