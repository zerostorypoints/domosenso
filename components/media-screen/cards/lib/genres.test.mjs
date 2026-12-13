import { test } from 'node:test';
import assert from 'node:assert/strict';
import { genreTotals, genreShelf } from './genres.js';

// A Wednesday; its Monday is 2026-12-07.
const NOW = new Date(2026, 11, 9, 20, 0);

test("this week's genres as MusicBrainz names them, the largest first", () => {
  const t = genreTotals({ week_start: '2026-12-07', week: { Jazz: 3.774, Electronic: 4.607, Ambient: 2.618 }, hours: { Jazz: 5, Electronic: 6, Ambient: 3, Rock: 1 } }, NOW);
  assert.deepEqual(t.week.map((g) => g.label), ['Electronic', 'Jazz', 'Ambient']);
  assert.equal(Math.round(t.weekHours * 1000), 10999);
  assert.equal(t.allCount, 4);
  assert.equal(t.allHours, 15);
});

test("last week's attribute is not this week: an old week_start counts as an empty week", () => {
  const t = genreTotals({ week_start: '2026-11-30', week: { Jazz: 3 }, hours: { Jazz: 3 } }, NOW);
  assert.deepEqual(t.week, []);
  assert.equal(t.allCount, 1);
});

test('a genre never named (unknown, unavailable, empty) and a few seconds are left out', () => {
  const t = genreTotals({ week_start: '2026-12-07', week: { unknown: 2, unavailable: 1, '': 1, Jazz: 1, Funk: 0.01 }, hours: { unknown: 2, Jazz: 1 } }, NOW);
  assert.deepEqual(t.week.map((g) => g.label), ['Jazz']);
  assert.equal(t.allCount, 1);
});

test('no sensor, or attributes that are not maps: nothing, never an error', () => {
  assert.deepEqual(genreTotals(null, NOW), { week: [], weekHours: 0, all: [], allHours: 0, allCount: 0 });
  assert.deepEqual(genreTotals({ week: 'x', hours: [1] }, NOW), { week: [], weekHours: 0, all: [], allHours: 0, allCount: 0 });
});

test('the shelf: six rows at most, the rest summed as Other with how many genres it holds', () => {
  const list = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((label, k) => ({ label, hours: 8 - k }));
  const rows = genreShelf(list, 6);
  assert.deepEqual(rows.map((r) => r.label), ['A', 'B', 'C', 'D', 'E', null]);
  assert.deepEqual(rows[5], { label: null, hours: 3 + 2 + 1, count: 3 });
  assert.equal(genreShelf(list.slice(0, 6), 6).length, 6);   // six fit: no Other
});
