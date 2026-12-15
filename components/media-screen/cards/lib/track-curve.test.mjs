import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLandscape, landscapeState } from "./landscape.js";
import { bandLanes, curveBars, dominantGroup, laneBars, CURVE_SPAN_DB } from "./track-curve.js";
import { landscapeSensor, playerAt, BANDS_HZ } from "../testing/landscape-fixture.mjs";

const UNTIL = Date.UTC(2026, 11, 15, 20, 4, 0);
const bassBand = (b) => BANDS_HZ[b] < 150;
const trebleBand = (b) => BANDS_HZ[b] >= 3500;

test("the dominant group is the one with most power", () => {
  const L = parseLandscape(landscapeSensor({ n: 3, until: UNTIL,
    cell: (i, b) => (i === 0 ? (bassBand(b) ? -20 : -60) : i === 1 ? (trebleBand(b) ? -15 : -70) : null) }));
  assert.equal(dominantGroup(L, 0), 0);
  assert.equal(dominantGroup(L, 1), 2);
  assert.equal(dominantGroup(L, 2), null);
});

test("bars: only the track's columns, heights against the track's top over 30 dB", () => {
  // 20 columns, the track started 40 s before the last column's end: its last 10 columns
  const sensor = landscapeSensor({ n: 20, until: UNTIL, loudness: (i) => (i < 15 ? -40 : -55) });
  const L = parseLandscape(sensor);
  const st = landscapeState(L, playerAt(UNTIL, 40), UNTIL);
  const bars = curveBars(L, st.cols);
  assert.equal(bars.length, 10);
  assert.equal(bars[bars.length - 1].t1, UNTIL);
  assert.equal(bars[0].t0, UNTIL - 40000);
  assert.equal(bars[0].h, 1);                                  // -40 is the top
  assert.equal(bars[9].h, (CURVE_SPAN_DB - 15) / CURVE_SPAN_DB); // 15 dB under it
});

test("volume steps are added back: the room's real level", () => {
  const L = parseLandscape(landscapeSensor({ n: 4, until: UNTIL, loudness: () => -40, steps: [{ at: UNTIL - 6000, db: 6 }] }));
  const bars = curveBars(L, [0, 1, 2, 3]);
  assert.deepEqual(bars.map((b) => b.db), [-40, -40, -34, -34]);
});

test("no columns, no bars; a missing loudness is a zero bar", () => {
  assert.deepEqual(curveBars(null, [1]), []);
  const L = parseLandscape(landscapeSensor({ n: 2, until: UNTIL, loudness: (i) => (i ? null : -40) }));
  const bars = curveBars(L, [0, 1]);
  assert.equal(bars[1].h, 0);
  assert.equal(bars[1].db, null);
});

test("lanes: each group's own level, volume steps added back, each on its own scale", () => {
  // bass loud and steady, treble 40 dB under it and rising 6 dB a column
  const L = parseLandscape(landscapeSensor({ n: 5, until: UNTIL,
    cell: (i, b) => (bassBand(b) ? -20 : trebleBand(b) ? -60 + 6 * i : -50), steps: [{ at: UNTIL - 10000, db: 6 }] }));
  const { cols, range } = bandLanes(L, [0, 1, 2, 3, 4]);
  assert.equal(cols.length, 5);
  assert.equal(cols[4].t1, UNTIL);
  assert.ok(Math.abs(cols[0].lv[0] - -20) < 0.6);              // the bass, alone in its bands
  assert.ok(Math.abs(cols[4].lv[0] - -14) < 0.6);              // the last column after the +6 dB step
  assert.ok(cols[3].lv[2] > cols[1].lv[2]);                    // the treble rises
  assert.ok(range[2].hi - range[2].lo > 10);                   // its own scale, not the bass's
  assert.ok(range[0].hi - range[0].lo >= 3);                   // a flat lane keeps a 3 dB span
});

test("lanes: nothing outside music, nothing without columns", () => {
  assert.deepEqual(bandLanes(null, [0]), { cols: [], range: [null, null, null] });
  const L = parseLandscape(landscapeSensor({ n: 2, until: UNTIL, music: (i) => (i ? 0 : 1) }));
  const { cols } = bandLanes(L, [0, 1]);
  assert.deepEqual(cols[1].lv, [null, null, null]);
});

test("A13: the bass lane's bars: one per column, unsmoothed, on the lane's own scale, none outside music", () => {
  // the bass steady, then gone for one column (a breakdown), then back 10 dB louder (a drop)
  const bass = [-30, -30, -30, -60, -20, -20, -30, -30];
  const L = parseLandscape(landscapeSensor({ n: 8, until: UNTIL, music: (i) => (i === 7 ? 0 : 1),
    cell: (i, b) => (bassBand(b) ? bass[i] : -50) }));
  const lanes = bandLanes(L, [0, 1, 2, 3, 4, 5, 6, 7]);
  const bars = laneBars(lanes, 0);
  assert.equal(bars.length, 7, "the column outside music is a gap");
  assert.equal(bars[0].t1 - bars[0].t0, 4000);
  assert.ok(bars[3].n < 0.05, "the breakdown sinks to the foot");
  assert.ok(bars[4].n > 0.95, "the drop fills the lane");
  assert.ok(bars[2].n > bars[3].n + 0.5, "unsmoothed: the column before the breakdown keeps its level");
  assert.ok(lanes.cols[2].lv[0] < bass[2], "while the smoothed line would have pulled it down");
  assert.deepEqual(laneBars(bandLanes(null, [0]), 0), []);
});
