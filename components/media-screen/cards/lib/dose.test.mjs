import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pa2, allowedHours, weekShare, levelWord, RollingMean } from './dose.js';

const near = (a, b, tol) => Math.abs(a - b) <= tol;

test('the WHO-ITU H.870 table: 80 dB 40 h, 85 dB 12.5 h, 90 dB 4 h, 95 dB 1.25 h, 100 dB 20 min', () => {
  assert.ok(near(allowedHours(80), 40, 0.01));
  assert.ok(near(allowedHours(85), 12.6, 0.2));
  assert.ok(near(allowedHours(90), 4, 0.01));
  assert.ok(near(allowedHours(95), 1.26, 0.02));
  assert.ok(near(allowedHours(100) * 60, 24, 1));
});

test('80 dB for 40 h is the whole allowance (1.6 Pa2h)', () => {
  assert.ok(near(pa2(80) * 40, 1.6, 0.001));
  assert.ok(near(weekShare(pa2(80) * 40), 100, 0.1));
  assert.ok(near(weekShare(pa2(80) * 10), 25, 0.1));
  assert.equal(weekShare(NaN), null);
});

test('one plain word for the level', () => {
  assert.equal(levelWord(38), 'quiet');
  assert.equal(levelWord(62), 'comfortable');
  assert.equal(levelWord(75), 'loud');
  assert.equal(levelWord(86), 'very_loud');
  assert.equal(levelWord(null), null);
});

test('the level now is an energy average over the last 3 minutes', () => {
  const m = new RollingMean(180000);
  m.add(0, 60); m.add(60000, 60);
  assert.ok(near(m.value(60000), 60, 0.01));
  m.add(120000, 80);          // one loud sample dominates an energy mean
  assert.ok(m.value(120000) > 70);
  m.add(400000, 50);          // the old samples fall out of the window
  assert.ok(near(m.value(400000), 50, 0.01));
});

test('a sample every frame for 3 hours: the same mean as one sample at a time, and fast', () => {
  const naive = (samples, now, w) => {
    const kept = samples.filter(([t]) => now - t <= w);
    return 10 * Math.log10(kept.reduce((a, [, db]) => a + 10 ** (db / 10), 0) / kept.length);
  };
  const m = new RollingMean(3 * 3600000);
  const samples = [];
  const start = performance.now();
  let now = 0;
  for (let i = 0; i < 3 * 3600 * 24; i++) {     // 24 a second for 3 hours
    now = i * (1000 / 24);
    const db = 60 + 20 * Math.sin(i / 500);
    m.add(now, db); samples.push([now, db]);
    m.value(now);
  }
  const ms = performance.now() - start;
  assert.ok(near(m.value(now), naive(samples, now, 3 * 3600000), 0.01));
  assert.ok(ms < 2000, `took ${ms} ms`);
  // an hour later only the last two hours count (within a bucket of a second)
  const later = now + 3600000;
  m.add(later, 40); samples.push([later, 40]);
  assert.ok(near(m.value(later), naive(samples, later, 3 * 3600000), 0.05));
});
