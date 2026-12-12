import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelFigures, SpectrumWindow } from './window.js';

const MIN = 60000;

test('the 15-minute figures: min and max of the rows and the live samples, the average by energy', () => {
  const now = 1_000_000_000;
  const f = levelFigures([{ start: now - 5 * MIN, min: 50, mean: 60, max: 70 }], [{ t: now - 1000, db: 80 }], now);
  assert.equal(f.min, 50);
  assert.equal(f.max, 80);
  assert.ok(Math.abs(f.avg - 10 * Math.log10((1e6 + 1e8) / 2)) < 1e-9);
});

test('rows and samples older than the window are dropped; nothing gives null', () => {
  const now = 1_000_000_000;
  assert.equal(levelFigures([{ start: now - 20 * MIN, min: 40, mean: 45, max: 50 }], [{ t: now - 16 * MIN, db: 90 }], now), null);
  assert.equal(levelFigures([], [], now), null);
  assert.equal(levelFigures(undefined, undefined, now), null);
});

test('non-finite values are ignored, never NaN or -Infinity', () => {
  const now = 1_000_000_000;
  const f = levelFigures([{ start: now - MIN, min: null, mean: NaN, max: undefined }], [{ t: now, db: NaN }, { t: now, db: 62 }], now);
  assert.deepEqual(f, { min: 62, avg: 62, max: 62 });
});

test('the spectrum window averages by energy, weighted by time', () => {
  const w = new SpectrumWindow(10000);
  const a = Array(31).fill(-40), b = Array(31).fill(-50);
  w.feed(0, a); w.feed(9000, b);
  const bands = w.bands(10000);
  const expected = 10 * Math.log10((9 * 1e-4 + 1 * 1e-5) / 10);
  assert.ok(Math.abs(bands[0] - expected) < 1e-9);
});

test('a one-second window holds only the last second; nothing fresh is null', () => {
  const w = new SpectrumWindow(10000);
  w.feed(0, Array(31).fill(-40)); w.feed(9000, Array(31).fill(-50));
  w.setWindow(1000);
  assert.ok(Math.abs(w.bands(10000)[5] + 50) < 1e-9);
  assert.equal(new SpectrumWindow(1000).bands(0), null);
  assert.equal(w.bands(60000), null, "the newest older than the window");
  w.feed(61000, [1, 2]);
  assert.equal(w.bands(61500), null, "a spectrum that is not 31 bands is not fed");
});
