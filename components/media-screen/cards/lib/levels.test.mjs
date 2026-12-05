import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Spectrum, roomLevel, parseSpectrum } from './levels.js';

test('parseSpectrum: 31 numbers or nothing', () => {
  assert.equal(parseSpectrum('-60,-50').length, 0);
  assert.equal(parseSpectrum(Array(31).fill('-55.5').join(',')).length, 31);
  assert.equal(parseSpectrum('unknown').length, 0);
});

test('Spectrum: bands between 0 and 1, rising fast and falling slowly', () => {
  const s = new Spectrum();
  const loud = Array(31).fill(-40), quiet = Array(31).fill(-70);
  s.feed(quiet); s.feed(loud);
  for (let i = 0; i < 20; i++) s.ease(0.05, true);
  const up = s.shown[10];
  assert.ok(up > 0.5 && up <= 1, up);
  s.feed(quiet);
  s.ease(0.05, true);
  assert.ok(s.shown[10] > up * 0.9, 'falls slowly');
  for (let i = 0; i < 200; i++) s.ease(0.05, false);
  assert.ok(s.shown[10] < 0.1, 'settles when paused');
});

test('roomLevel: dBFS plus the calibration offset, or null', () => {
  assert.equal(roomLevel('-61.2', '95'), 33.8);
  assert.equal(roomLevel('unavailable', '95'), null);
  assert.equal(roomLevel('-61', undefined), null);
});
