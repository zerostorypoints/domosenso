import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLandscape, landscapeState } from "./landscape.js";
import { curveBars, dominantGroup, CURVE_SPAN_DB } from "./track-curve.js";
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
