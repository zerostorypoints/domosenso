import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spans, hoursMinutes } from './today.js';

const midnight = new Date('2026-12-05T00:00:00+01:00');
const now = new Date('2026-12-05T21:00:00+01:00');
const row = (s, at) => ({ state: s, last_changed: at });

test('spans: on/off changes become minute ranges; a running one ends now', () => {
  const r = spans([row('off', '2026-12-04T23:00:00+00:00'), row('on', '2026-12-05T07:10:00+01:00'),
    row('off', '2026-12-05T07:45:00+01:00'), row('on', '2026-12-05T20:30:00+01:00')], midnight, now);
  assert.deepEqual(r, [[430, 465], [1230, 1260]]);
});

test('spans: on since before midnight starts at 0; nothing gives nothing', () => {
  assert.deepEqual(spans([row('on', '2026-12-04T22:00:00+00:00'), row('off', '2026-12-05T01:00:00+01:00')], midnight, now), [[0, 60]]);
  assert.deepEqual(spans([], midnight, now), []);
});

test('hoursMinutes', () => {
  assert.deepEqual(hoursMinutes(5.56), { h: 5, m: 34 });
  assert.deepEqual(hoursMinutes(0), { h: 0, m: 0 });
});
