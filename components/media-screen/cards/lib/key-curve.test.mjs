import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS24, LiveEdge, powers24, ROOM_SHIFT_DB, EDGE_STALE_MS, EDGE_TAU_MS } from "./key-curve.js";
import { parseLandscape } from "./landscape.js";
import { landscapeSensor, BANDS_HZ } from "../testing/landscape-fixture.mjs";

const frame = (db, grid = 1, floor = null) => ({ grid, bands: new Float32Array(31).fill(db), floor: floor ?? Array(31).fill(false) });
const u8 = (dbfs) => Math.round((dbfs + 90) * 2);

test("A14: the 31 thirds fall into the landscape's 24 bands as live-sound groups them", () => {
  assert.equal(GROUPS24.length, BANDS_HZ.length);
  assert.deepEqual(GROUPS24.flat(), Array.from({ length: 31 }, (_, k) => k), "every third once, in order");
  assert.deepEqual(GROUPS24[0], [0, 1]);
  assert.deepEqual(GROUPS24[23], [28, 29, 30]);
  // a pair's power is the mean of its two; a band at its floor counts nothing
  const bands = new Float32Array(31).fill(-200); bands[0] = 10;
  const floor = Array(31).fill(false); floor[2] = true; bands[2] = 50;
  const p = powers24(bands, floor);
  assert.ok(Math.abs(p[0] - 10 / 2) < 1e-9);
  assert.ok(p[1] < 1e-15, "the floor band counts nothing, the other is silent");
});

test("A14: the room's level goes 120 dB under onto the cells' scale, a board's dBFS as it is", () => {
  const room = new LiveEdge();
  room.feed(frame(70), true, 0);
  assert.deepEqual(room.cells(null, 10, 0), Array(24).fill(u8(70 - ROOM_SHIFT_DB)));
  const board = new LiveEdge();
  board.feed(frame(-40), false, 0);
  assert.deepEqual(board.cells(null, 10, 0), Array(24).fill(u8(-40)));
});

test("A14: the volume steps are taken out, as the analysis writes its columns", () => {
  const until = Date.UTC(2026, 11, 15, 20, 0, 0);
  const L = parseLandscape(landscapeSensor({ n: 4, until, steps: [{ at: until - 6000, db: 6 }] }));
  const e = new LiveEdge();
  e.feed(frame(-40), false, 0);
  assert.equal(e.cells(L, 10, until)[5], u8(-46));
});

test("A14: the edge follows the frames within its time constant, a frame twice is taken once, it goes when stale", () => {
  const e = new LiveEdge();
  e.feed(frame(-60, 1), false, 0);
  e.feed(frame(-40, 2), false, EDGE_TAU_MS);       // one time constant: 63 % of the way in power
  const db = (e.cells(null, EDGE_TAU_MS, 0)[5] / 2) - 90;
  const want = 10 * Math.log10(1e-6 + 0.632 * (1e-4 - 1e-6));
  assert.ok(Math.abs(db - want) < 0.6, `${db} vs ${want}`);
  const before = e.p.slice();
  e.feed(frame(0, 2), false, 2 * EDGE_TAU_MS);      // the same grid: not taken
  assert.deepEqual(e.p, before);
  assert.equal(e.cells(null, EDGE_TAU_MS + EDGE_STALE_MS + 1, 0), null, "no frame for 700 ms: no edge");
});

test("A14: a new source starts the edge again (dB SPL is not dBFS)", () => {
  const e = new LiveEdge();
  e.feed(frame(70, 1), true, 0);
  e.feed(frame(-40, 2), false, 50);
  assert.equal(e.room, false);
  assert.deepEqual(e.cells(null, 60, 0), Array(24).fill(u8(-40)));
});
