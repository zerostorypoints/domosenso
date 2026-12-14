import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelFigures, SpectrumWindow, SmoothBands } from './window.js';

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

const flat = (db) => Array(31).fill(db);

test('smooth bars: the first frame is shown as it is', () => {
  const s = new SmoothBands();
  const out = s.step(flat(60), 16);
  assert.deepEqual(out.bands, flat(60));
  assert.equal(out.top, 60);
});

test('smooth bars: a jump up is eased over a few frames, not shown at once', () => {
  const s = new SmoothBands();
  s.step(flat(40), 16);
  const one = s.step(flat(80), 16).bands[0];
  assert.ok(one > 40 && one < 70, `one frame after a 40 dB jump: ${one}`);
  let v; for (let i = 0; i < 30; i++) v = s.step(flat(80), 16).bands[0];
  assert.ok(v > 79, `half a second later it has arrived: ${v}`);
});

test('smooth bars: a drop falls slower than a rise climbs', () => {
  const up = new SmoothBands(), down = new SmoothBands();
  up.step(flat(40), 16); down.step(flat(80), 16);
  let a, b; for (let i = 0; i < 6; i++) { a = up.step(flat(80), 16).bands[0]; b = down.step(flat(40), 16).bands[0]; }
  assert.ok(a - 40 > 80 - b, `rise ${a - 40} dB, fall ${80 - b} dB in 100 ms`);
});

test('smooth bars: the scale top moves slowly, so one loud band does not shrink every other bar at once', () => {
  const s = new SmoothBands();
  s.step(flat(60), 16);
  const loud = flat(60); loud[3] = 90;
  const top = s.step(loud, 16).top;
  assert.ok(top < 65, `top a frame after one band jumped 30 dB: ${top}`);
});

test('smooth bars: a long gap between frames does not overshoot; missing bands return null', () => {
  const s = new SmoothBands();
  s.step(flat(40), 16);
  assert.equal(s.step(flat(80), 60000).bands[0], 80);
  assert.equal(s.step(null, 16), null);
  assert.equal(s.settled, true);
});

test('smooth bars: settled once the shown bars reach the target', () => {
  const s = new SmoothBands();
  s.step(flat(40), 16); s.step(flat(80), 16);
  assert.equal(s.settled, false);
  for (let i = 0; i < 400; i++) s.step(flat(80), 16);
  assert.equal(s.settled, true);
});

test('smooth bars: with a rise of 0 a louder band shows at once (no division by zero), the fall stays 150 ms', () => {
  const s = new SmoothBands(0, 150);
  s.step(flat(40), 16);
  assert.equal(s.step(flat(80), 16).bands[0], 80);
  assert.equal(s.step(flat(80), 0).bands[0], 80, 'a zero dt is no NaN');
  const down = s.step(flat(40), 16).bands[0];
  assert.ok(down > 40 && down < 80, `a drop eases: ${down}`);
});
