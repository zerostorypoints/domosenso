import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SideTimer } from './vinyl.js';

const run = (timer, from, to, db, step = 1000) => { let s; for (let t = from; t <= to; t += step) s = timer.feed(t, db, true); return s; };

test('a side starts when music rises above the noise floor and ends after the run-out silence', () => {
  const v = new SideTimer();
  assert.equal(run(v, 0, 30000, 32).state, 'waiting');            // the room's floor, about 32 dB
  const playing = run(v, 31000, 31000 + 20 * 60000, 60);
  assert.equal(playing.state, 'playing');
  assert.ok(Math.abs(playing.elapsedS - 20 * 60) < 10, playing.elapsedS);
  const ended = run(v, 31000 + 20 * 60000 + 1000, 31000 + 20 * 60000 + 30000, 33);
  assert.equal(ended.state, 'ended');
  assert.ok(Math.abs(ended.lengthS - 20 * 60) < 30, ended.lengthS);
  assert.equal(run(v, 31000 + 21 * 60000, 31000 + 21 * 60000 + 6000, 61).state, 'playing');   // the next side
});

test('a short pause between tracks does not end the side', () => {
  const v = new SideTimer();
  run(v, 0, 30000, 32); run(v, 31000, 31000 + 5 * 60000, 60);
  assert.equal(run(v, 31000 + 5 * 60000 + 1000, 31000 + 5 * 60000 + 8000, 33).state, 'playing');
});

test('without the turntable input nothing is timed', () => {
  const v = new SideTimer();
  assert.equal(v.feed(0, 60, false).state, 'off');
});
