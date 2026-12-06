import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekStart, sumChange, evenings } from './week.js';

test('the week starts on Monday at midnight, local time', () => {
  const d = weekStart(new Date(2026, 11, 6, 15, 0));   // Sunday 6 Dec 2026
  assert.equal(d.getDay(), 1); assert.equal(d.getDate(), 30); assert.equal(d.getHours(), 0);
});

test('hours this week: the sum of the hourly changes', () => {
  assert.equal(sumChange([{ change: 0.5 }, { change: null }, { change: 1.25 }]), 1.75);
  assert.equal(sumChange(undefined), 0);
});

test('evenings: 18-24 h per day, energy mean, low and high', () => {
  const day = (d, h) => new Date(2026, 11, d, h).getTime();
  const rows = [
    { start: day(5, 17), mean: 70, min: 60, max: 80 },     // before 18 h: not part of the evening
    { start: day(5, 19), mean: 60, min: 40, max: 75 },
    { start: day(5, 20), mean: 60, min: 45, max: 78 },
    { start: day(6, 21), mean: 50, min: 35, max: 66 },
  ];
  const ev = evenings(rows, new Date(2026, 11, 6, 23, 0), 7);
  assert.equal(ev.length, 7);
  const fri = ev[5], sat = ev[6];
  assert.equal(fri.date.getDate(), 5); assert.equal(Math.round(fri.mean), 60); assert.equal(fri.min, 40); assert.equal(fri.max, 78);
  assert.equal(sat.max, 66);
  assert.equal(ev[0].mean, null);
});
