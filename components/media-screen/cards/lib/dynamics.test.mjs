import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Crest } from './dynamics.js';

test('crest is peak minus level, eased over about 3 s, kept within 0-25 dB', () => {
  const c = new Crest();
  assert.equal(c.feed(-60, -46, 0), 14);            // the first reading is taken as it is
  const v = c.feed(-60, -36, 1000);                 // a jump to 24 dB moves part of the way
  assert.ok(v > 14 && v < 24, v);
  let x = v; for (let t = 2000; t <= 20000; t += 1000) x = c.feed(-60, -36, t);
  assert.ok(Math.abs(x - 24) < 0.5, x);
  assert.equal(new Crest().feed(-60, -20, 0), 25);
  assert.equal(new Crest().feed(-60, -61, 0), 0);
  assert.equal(new Crest().feed(NaN, -40, 0), null);
});
