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
