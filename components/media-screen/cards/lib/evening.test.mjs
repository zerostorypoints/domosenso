import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eveningDate, eveningBands, bandWidths } from './evening.js';

const track = (minutes, genres = [], energy = null) => ({ start: '2026-12-13T20:00:00+01:00', minutes, genres, energy });

test('evening date: 01:30 belongs to yesterday, 04:00 starts a new evening', () => {
  assert.equal(eveningDate(new Date(2026, 11, 14, 1, 30)), '2026-12-13');
  assert.equal(eveningDate(new Date(2026, 11, 14, 3, 59)), '2026-12-13');
  assert.equal(eveningDate(new Date(2026, 11, 14, 4, 0)), '2026-12-14');
  assert.equal(eveningDate(new Date(2026, 0, 1, 2, 0)), '2025-12-31');
});

test('evening date 01:30 belongs to yesterday: the bands of yesterday evening still show', () => {
  const attrs = { date: '2026-12-13', tracks: [track(4, ['jazz'], 40), track(6)], current: null };
  const r = eveningBands(attrs, new Date(2026, 11, 14, 1, 30));
  assert.equal(r.count, 2);
  assert.equal(r.minutes, 10);
  assert.deepEqual(r.bands.map((b) => b.minutes), [4, 6]);
  assert.deepEqual(r.bands[0], { minutes: 4, genres: ['jazz'], energy: 40, current: false });
});

test('another evening\'s attributes give nothing', () => {
  const attrs = { date: '2026-12-12', tracks: [track(4)], current: null };
  assert.deepEqual(eveningBands(attrs, new Date(2026, 11, 14, 1, 30)), { count: 0, minutes: 0, bands: [] });
  assert.deepEqual(eveningBands(undefined, new Date()), { count: 0, minutes: 0, bands: [] });
  assert.deepEqual(eveningBands({}, new Date()), { count: 0, minutes: 0, bands: [] });
});

test('the playing track is the last band, flagged current, with its running energy mean', () => {
  const attrs = {
    date: '2026-12-14',
    tracks: [track(3, ['rock'], 70)],
    current: { start: '2026-12-14T21:00:00+01:00', title: 'T', artist: 'A', minutes: 0.5, genres: ['soul'], energy_sum: 120, energy_n: 2 },
  };
  const r = eveningBands(attrs, new Date(2026, 11, 14, 21, 1));
  assert.equal(r.count, 2);
  assert.equal(r.minutes, 3.5);
  const last = r.bands.at(-1);
  assert.deepEqual(last, { minutes: 0.5, genres: ['soul'], energy: 60, current: true });
  assert.equal(r.bands[0].current, false);
});

test('a current track without energy readings has energy null, not 0', () => {
  const attrs = { date: '2026-12-14', tracks: [], current: { minutes: 2, genres: [], energy_sum: 0, energy_n: 0 } };
  const r = eveningBands(attrs, new Date(2026, 11, 14, 22, 0));
  assert.equal(r.bands[0].energy, null);
  assert.deepEqual(r.bands[0].genres, []);
});

test('band widths: proportional to the minutes, each at least 2 px, summing to the width', () => {
  const w = bandWidths([1, 1, 98], 100);
  assert.equal(w.length, 3);
  assert.ok(w.every((x) => x >= 2), String(w));
  assert.equal(w.reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(w, [2, 2, 96]);
});

test('band widths: whole pixels, sum exact, larger minutes never narrower', () => {
  const w = bandWidths([5, 7, 3, 0.2, 11], 560);
  assert.equal(w.reduce((a, b) => a + b, 0), 560);
  assert.ok(w.every((x) => Number.isInteger(x) && x >= 2), String(w));
  assert.ok(w[4] >= w[1] && w[1] >= w[0] && w[0] >= w[2]);
  assert.deepEqual(bandWidths([], 560), []);
  assert.deepEqual(bandWidths([0, 0], 10), [5, 5]);
  assert.deepEqual(bandWidths([3, 1], 100, 10), [75, 25]);
});

// ---- SPEC-092 Amendment "the Evening as a mosaic" (option B) ----
import { mosaicLayout, MOSAIC_STEPS } from "./evening.js";

const SLOT = { width: 904, height: 600, gap: 8 };
const rowsOf = (lay) => [...new Set(lay.tiles.map((t) => t.y))].length;

test("mosaic: tiles as wide as they played, in time order, rows of equal height filled left to right", () => {
  const lay = mosaicLayout([4, 4, 4, 4, 4, 4, 4, 4], SLOT);
  assert.deepEqual(lay.step, MOSAIC_STEPS[0]);
  assert.deepEqual(lay.tiles.map((t) => t.i), [0, 1, 2, 3, 4, 5, 6, 7]);
  const h = (600 - 2 * 8) / 3;
  assert.ok(lay.tiles.every((t) => Math.abs(t.h - h) < 1), "three rows' height");
  // 30 min a row: seven 4-min tiles fill 28 of it, the eighth opens row 2
  assert.equal(rowsOf(lay), 2);
  const row1 = lay.tiles.filter((t) => t.y === 0);
  assert.equal(row1.length, 7);
  assert.equal(row1[6].x + row1[6].w, 904, "a closed row is justified to the slot");
  row1.slice(1).forEach((t, k) => assert.equal(t.x, row1[k].x + row1[k].w + 8, "8 px apart"));
  const last = lay.tiles[7];
  assert.equal(last.x, 0);
  assert.ok(Math.abs(last.w - (4 * 904) / 30 + 8) <= 1, "the open row at the step's scale, not stretched");
});

test("mosaic: closed rows do not move when a track is added or the playing one grows", () => {
  // row 1 holds 28 min; a track that does not fit what is left opens row 2 and closes row 1
  const a = mosaicLayout([4, 4, 4, 4, 4, 4, 4, 3.5], SLOT), b = mosaicLayout([4, 4, 4, 4, 4, 4, 4, 6, 4], SLOT);
  assert.ok(a.tiles[6].x + a.tiles[6].w === 904 && a.tiles[7].y > 0);
  assert.deepEqual(b.tiles.slice(0, 7), a.tiles.slice(0, 7));
});

test("mosaic: a long track is held to a third of a row; a short one keeps a readable width", () => {
  const lay = mosaicLayout([54, 0.5, 4], SLOT);
  assert.ok(Math.abs(lay.tiles[0].w - 904 / 3 + 8) <= 1, "54 min drawn as 10 (a third of 30)");
  assert.ok(lay.tiles[1].w >= 24);
});

test("mosaic: longer evenings take the next step; past the last, the oldest drop off", () => {
  const n = (k, m) => Array(k).fill(m);
  assert.deepEqual(mosaicLayout(n(20, 4), SLOT).step, MOSAIC_STEPS[0], "80 min: three rows of 30");
  assert.deepEqual(mosaicLayout(n(30, 4), SLOT).step, MOSAIC_STEPS[1], "120 min: four rows of 45");
  assert.deepEqual(mosaicLayout(n(60, 4), SLOT).step, MOSAIC_STEPS[2], "240 min: five rows of 60");
  assert.deepEqual(mosaicLayout(n(60, 6), SLOT).step, MOSAIC_STEPS[3], "360 min: six rows of 80");
  const huge = mosaicLayout(n(60, 12), SLOT);
  assert.deepEqual(huge.step, MOSAIC_STEPS[MOSAIC_STEPS.length - 1]);
  assert.ok(huge.from > 0 && huge.tiles[0].i === huge.from && huge.tiles.at(-1).i === 59, "the newest kept, the oldest dropped");
  assert.ok(rowsOf(huge) <= huge.step.rows);
  assert.ok(huge.tiles.every((t) => t.y + t.h <= 600 + 0.5 && t.x + t.w <= 904));
  assert.deepEqual(mosaicLayout([], SLOT).tiles, []);
});
