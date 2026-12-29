import { test } from "node:test";
import assert from "node:assert/strict";
import { holdOrder, rankNow, rankPeriod } from "./ranking.js";

const dev = (name, rate, within = null) => ({ stat: `sensor.${name}`, rate, name, within: within && `sensor.${within}` });
const from = (values) => (rate) => values[rate];
const only = (rows, ...keys) => rows.map((r) => [r.name, ...keys.map((k) => r[k])]);

test("largest first, then those at rest, then those that give nothing", () => {
  const { rows, rest } = rankNow({ devices: [dev("tv", "a"), dev("dryer", "b"), dev("washer", "c"), dev("plug", "d"), dev("pump", null)],
    watts: from({ a: -1, b: 420, c: 1850, d: null }), homeWatts: 2530, excessMs: 0 });
  assert.deepEqual(only(rows, "kind", "value", "share", "place"), [["washer", "on", 1850, 73, 1], ["dryer", "on", 420, 17, 2],
    ["tv", "zero", 0, null, null], ["plug", "offline", null, null, null], ["pump", "no_power", null, null, null]]);
  assert.deepEqual(rest, { value: 260, share: 10, since: null, until: null, incomplete: false, includes: ["plug", "pump"] });
});

test("a plug that is ahead of the meter: 0 for a minute, then a dash", () => {
  const ask = (excessMs) => rankNow({ devices: [dev("washer", "c"), dev("dryer", "b")], watts: from({ c: 1500, b: 500 }), homeWatts: 300, excessMs });
  assert.deepEqual([ask(0).rest.value, ask(0).rows[0].share, ask(0).excess], [0, 75, true]);
  assert.deepEqual([ask(60_000).rest.value, ask(60_000).rest.incomplete, ask(60_000).rows[0].share], [null, true, null]);
});

test("a device that another meter may hold is ranked, and neither added up nor taken from the remainder", () => {
  const { rows, rest, excess } = rankNow({ devices: [dev("circuit", "a"), { ...dev("washer", "b"), apart: true }, { ...dev("away", "c"), apart: true }], watts: from({ a: 2200, b: 2000 }), homeWatts: 2500, excessMs: 90_000 });
  assert.deepEqual([rows.map((r) => [r.stat, r.value, r.share]), rest.value, rest.includes, excess], [[["sensor.circuit", 2200, 88], ["sensor.washer", 2000, 80], ["sensor.away", null, null]], 300, [], false]);
});
test("a few watts above the home are no excess, however long", () => {
  const { rest, rows, excess } = rankNow({ devices: [dev("washer", "c")], watts: from({ c: 1040 }), homeWatts: 1000, excessMs: 90_000 });
  assert.deepEqual([rest.value, rest.incomplete, rows[0].share, excess], [0, false, 100, false]);
});

test("without a reading of the home the list stays, without parts", () => {
  const { rows, rest, excess } = rankNow({ devices: [dev("washer", "c")], watts: from({ c: 900 }), homeWatts: null, excessMs: 0 });
  assert.deepEqual(only(rows, "value", "share", "place"), [["washer", 900, null, 1]]);
  assert.deepEqual([rest.value, rest.share, rest.incomplete, excess], [null, null, false, false]);
});

test("a device behind another one's meter is listed, not subtracted twice", () => {
  const devices = [dev("strip", "a"), dev("tv", "b", "strip"), dev("lamp", "c", "strip")];
  const { rows, rest } = rankNow({ devices, watts: from({ a: 300, b: 200, c: null }), homeWatts: 1000, excessMs: 0 });
  assert.deepEqual(only(rows, "within", "share"), [["strip", null, 30], ["tv", "strip", 20], ["lamp", "strip", null]]);
  // The lamp says nothing, but what it uses is in the strip's reading, not in the remainder.
  assert.deepEqual([rest.value, rest.share, rest.includes], [700, 70, []]);
});

test("when the outer meter is silent, the device in it is subtracted itself", () => {
  const { rest } = rankNow({ devices: [dev("strip", "a"), dev("tv", "b", "strip")], watts: from({ a: null, b: 200 }), homeWatts: 1000, excessMs: 0 });
  assert.deepEqual([rest.value, rest.share, rest.includes], [800, 80, ["strip"]]);
});

test("two devices that name each other as the outer one are an end, not a loop", () => {
  const { rows } = rankNow({ devices: [dev("a", "a", "b"), dev("b", "b", "a")], watts: from({ a: 1, b: null }), homeWatts: 10, excessMs: 0 });
  assert.equal(rows.length, 2);
});

const S = Date.parse("2026-06-15T00:00Z"), H = 3_600_000, END = 100;
// Rows of an hour at [hour, kWh]; `run(from, to, kWh)`: one in every hour.
const run = (from, to, kwh) => Array.from({ length: to - from }, (_, i) => [from + i, kwh]);
const sums = (meters) => ({ start: S, end: S + END * H, rows: new Map(Object.entries(meters).map(([k, rows]) => [`sensor.${k}`, rows.map(([h, kwh]) => ({ t: S + h * H, end: S + (h + 1) * H, kwh }))])) });
const HOME = { plus: ["sensor.in"], minus: ["sensor.out"], sleeps: [] };
const period = (meters, devices = [dev("a", null), dev("b", null)], home = HOME) => rankPeriod({ devices, home, sums: sums(meters) });
const GRID = { in: run(0, END, 0.2), out: run(0, END, 0.02) };       // 18 kWh
const round = (v) => (v == null ? v : Math.round(v * 100) / 100);

test("a period: each device's part of what the home used, and what is left", () => {
  const { rows, rest } = period({ ...GRID, a: run(0, END, 0.06), b: run(0, END, 0.03) });
  assert.deepEqual(rows.map((r) => [r.name, r.kind, round(r.value), r.share, r.since, r.until, r.place]), [["a", "on", 6, 33, null, null, 1], ["b", "on", 3, 17, null, null, 2]]);
  assert.deepEqual({ ...rest, value: round(rest.value) }, { value: 9, share: 50, since: null, until: null, incomplete: false, includes: [] });
});

test("a device that began late or stopped says so, is not scaled up, and is named in the remainder", () => {
  const { rows, rest } = period({ ...GRID, a: run(0, 20, 0.3), b: run(50, END, 0.06) });
  assert.deepEqual(rows.map((r) => [r.name, round(r.value), r.since, r.until]), [["a", 6, null, S + 20 * H], ["b", 3, S + 50 * H, null]]);
  assert.deepEqual([round(rest.value), rest.includes], [9, ["a", "b"]]);
});

test("a counter of the home that began late or stopped: the remainder counts only while all of them did, without parts", () => {
  const late = period({ in: run(48, END, 0.25), out: run(0, END, 0.02), a: run(0, END, 0.1), b: run(60, END, 0.1) });
  assert.deepEqual(late.rows.map((r) => [r.name, round(r.value), r.share]), [["a", 10, null], ["b", 4, null]]);
  assert.deepEqual({ ...late.rest, value: round(late.rest.value) }, { value: 2.76, share: null, since: S + 48 * H, until: null, incomplete: false, includes: ["b"] });
  const dead = period({ in: run(0, 50, 1), out: run(0, END, 0), a: run(0, END, 0.4), b: run(0, END, 0) });
  assert.deepEqual([round(dead.rest.value), dead.rest.share, dead.rest.since, dead.rest.until, dead.rows[0].share], [30, null, null, S + 50 * H, null]);
});

test("a solar counter that sleeps gives nothing; a silent one of the grid makes the total unknown", () => {
  const home = { plus: ["sensor.in", "sensor.pv"], minus: [], sleeps: ["sensor.pv"] };
  for (const pv of [[[-20, 3]], [[-20, 3], ...run(5, 30, 0)]]) {
    const { rest } = period({ in: run(0, END, 0.1), pv, a: run(0, END, 0.05), b: run(0, END, 0) }, undefined, home);
    assert.deepEqual([round(rest.value), rest.share, rest.until], [5, 50, null]);
  }
  // Never seen before the period: a new one, which counts from its first hour.
  assert.equal(period({ in: run(0, END, 0.1), pv: run(30, END, 0), a: run(0, END, 0.05) }, undefined, home).rest.since, S + 30 * H);
});

test("a counter of the home without any data: no remainder and no parts", () => {
  for (const got of [period({ in: GRID.in, a: run(0, END, 0.06) }), period({ in: run(0, 20, 1), out: run(60, END, 0), a: run(0, END, 0.06) }), period({ a: run(0, END, 0.06) }, undefined, { plus: [], minus: [], sleeps: [] })]) {
    assert.deepEqual([got.rest.value, got.rest.share, got.rest.incomplete, got.rows[0].share], [null, null, false, null]);
  }
});

test("an inner device is subtracted itself for the hours its outer meter did not count", () => {
  const devices = [dev("strip", null), dev("tv", null, "strip")], home = { plus: ["sensor.in"], minus: [], sleeps: [] };
  const ask = (strip) => period({ in: run(0, END, 1), strip, tv: run(0, END, 0.5) }, devices, home);
  const added = ask(run(72, END, 0.6)), stopped = ask(run(0, 20, 0.6)), whole = ask(run(0, END, 0.6));
  assert.deepEqual([round(added.rest.value), added.rest.share, added.rows.find((r) => r.name === "tv").share], [100 - 36 - 16.8, 47, 50]);
  assert.deepEqual([round(stopped.rest.value), stopped.rest.includes], [100 - 40 - 12, ["strip"]]);
  assert.deepEqual([round(whole.rest.value), whole.rest.includes], [40, []]);
});

test("an inner device that was silent while its outer meter counted is not in the remainder", () => {
  const devices = [dev("strip", null), dev("tv", null, "strip")];
  assert.deepEqual(period({ ...GRID, strip: run(0, END, 0.1), tv: run(50, 60, 0.05) }, devices).rest.includes, []);
});

test("a device that used nothing is at rest; one without data is last", () => {
  const { rows, rest } = period({ ...GRID, b: run(0, END, 0.0001), c: run(0, END, 0.01) }, [dev("a", null), dev("b", null), dev("c", null)]);
  assert.deepEqual(only(rows, "kind", "place"), [["c", "on", 1], ["b", "zero", null], ["a", "no_data", null]]);
  assert.deepEqual(rest.includes, ["a"]);
});

test("devices above the home: up to 5 % the remainder is 0, beyond it the total is not whole", () => {
  const ask = (b) => period({ in: run(0, END, 0.1), out: run(0, END, 0), a: run(0, END, 0.07), b: run(0, END, b) }), near = ask(0.033), far = ask(0.04);
  assert.deepEqual([near.rest.value, near.rest.incomplete, near.rows[0].share + near.rows[1].share], [0, false, 100]);
  assert.deepEqual([far.rest.value, far.rest.incomplete, far.rows[0].share], [null, true, null]);
});

test("rows change places every 30 seconds at most, with live values", () => {
  const now = (a, b) => rankNow({ devices: [dev("a", "a"), dev("b", "b")], watts: from({ a, b }), homeWatts: 1000, excessMs: 0 }).rows;
  const first = holdOrder(null, now(300, 200), 0), later = holdOrder(first.held, now(300, 400), 29_000), last = holdOrder(later.held, now(300, 400), 30_000);
  assert.deepEqual(only(later.rows, "value", "place"), [["a", 300, 1], ["b", 400, 2]]);
  assert.deepEqual(only(last.rows, "value", "place"), [["b", 400, 1], ["a", 300, 2]]);
  assert.deepEqual(only(holdOrder(last.held, now(500, 400), 40_000).rows, "place"), [["b", 1], ["a", 2]]);
});

test("a new device is placed at once", () => {
  const rows = (...names) => rankNow({ devices: names.map((n) => dev(n, n)), watts: from({ a: 1, b: 2, c: 3 }), homeWatts: 10, excessMs: 0 }).rows;
  const { held } = holdOrder(null, rows("a", "b"), 0);
  assert.deepEqual(holdOrder(held, rows("a", "b", "c"), 1000).rows.map((r) => r.name), ["c", "b", "a"]);
});

test("what a battery takes is ranked, without a part of the home's use, and added to nothing", () => {
  const store = { ...dev("store", "b"), apart: true, store: true };
  const now = rankNow({ devices: [dev("washer", "a"), store], watts: from({ a: 1000, b: 3000 }), homeWatts: 1500, excessMs: 90_000 });
  assert.deepEqual([now.rows.map((r) => [r.stat, r.place, r.share]), now.rest.value, now.excess], [[["sensor.store", 1, null], ["sensor.washer", 2, 67]], 500, false]);
  const rows = new Map([["in", [{ t: 0, kwh: 10 }]], ["sensor.washer", [{ t: 0, kwh: 4 }]], ["sensor.store", [{ t: 0, kwh: 9 }]]].map(([k, v]) => [k, v.map((r) => ({ ...r, end: 3600e3 }))]));
  const day = rankPeriod({ devices: [dev("washer", "a"), store], home: { plus: ["in"], minus: [], sleeps: [] }, sums: { start: 0, end: 3600e3, rows } });
  assert.deepEqual([day.rows.map((r) => [r.stat, r.value, r.share]), day.rest.value, day.rest.includes], [[["sensor.store", 9, null], ["sensor.washer", 4, 40]], 6, []]);
});
