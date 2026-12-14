import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES, familyOf, moodColour, genresFromSensor } from './mood.js';

test('the family table keeps the spec order', () => {
  assert.deepEqual(FAMILIES.map((f) => f.id), ['electronic', 'dance_soul', 'hip_hop', 'rock_metal', 'jazz_blues', 'classical', 'ambient', 'folk_world', 'reggae', 'pop']);
  assert.deepEqual(FAMILIES.map((f) => f.hue), [305, 35, 55, 15, 75, 265, 220, 120, 145, 350]);
});

test('odd genre names: case, hyphens, multi-word keywords, table order', () => {
  assert.equal(familyOf(['electro swing']), 'electronic');
  assert.equal(familyOf(['Hip-Hop']), 'hip_hop');
  assert.equal(familyOf(['lo-fi hip hop']), 'hip_hop');
  assert.equal(familyOf(['drum and bass']), 'electronic');
  assert.equal(familyOf(['Rhythm and Blues']), 'dance_soul');
  assert.equal(familyOf(['R&B']), 'dance_soul');
  assert.equal(familyOf(['lo-fi']), 'ambient');
});

test('no match is null; the next genre is tried; whole words only', () => {
  assert.equal(familyOf(['chanson']), null);
  assert.equal(familyOf(['chanson', 'jazz']), 'jazz_blues');
  assert.equal(familyOf(['rockabilly']), null);
  assert.equal(familyOf([]), null);
  assert.equal(familyOf(undefined), null);
});

test('full energy and brightness: lit, firm edge', () => {
  const c = moodColour({ genres: ['house'], energy: 1, brightness: 1 });
  assert.equal(c.family, 'electronic');
  assert.equal(c.hue, 305);
  assert.equal(c.l, 0.72);
  assert.equal(c.c, 0.18);
  assert.equal(c.blurPx, 24);
  assert.equal(c.css, 'oklch(0.72 0.18 305)');
});

test('nothing known: neutral warm grey, e = b = 0.5', () => {
  const c = moodColour({});
  assert.equal(c.family, null);
  assert.equal(c.hue, 60);
  assert.equal(c.l, 0.57);
  assert.equal(c.c, 0.029);
  assert.ok(Math.abs(c.c - 0.0285) < 0.001);
  assert.equal(c.blurPx, 60);
  assert.equal(c.css, 'oklch(0.57 0.029 60)');
});

test('non-finite energy counts as unknown', () => {
  for (const bad of [NaN, 'x', undefined, Infinity]) {
    assert.deepEqual(moodColour({ genres: ['jazz'], energy: bad, brightness: bad }), moodColour({ genres: ['jazz'] }));
  }
});

test('energy and brightness are clamped to 0-1', () => {
  const c = moodColour({ genres: ['jazz'], energy: 5, brightness: -2 });
  assert.equal(c.l, 0.72);
  assert.equal(c.blurPx, 96);
});

test('genresFromSensor: only for the playing album', () => {
  const s = (album) => ({ state: 'house', attributes: { genres: ['house', 'deep house'], album } });
  assert.deepEqual(genresFromSensor(s('A'), 'B'), []);
  assert.deepEqual(genresFromSensor(s('A'), 'A'), ['house', 'deep house']);
  assert.deepEqual(genresFromSensor({ state: 'jazz', attributes: { album: 'A' } }, 'A'), ['jazz']);
  assert.deepEqual(genresFromSensor({ state: 'unknown', attributes: { album: 'A' } }, 'A'), []);
  assert.deepEqual(genresFromSensor(null, 'A'), []);
});

test('genresFromSensor: the list the evening sensor stores (first 3, else the state)', () => {
  const s = { state: 'jazz', attributes: { album: 'A', genres: ['jazz', 'soul', 'funk', 'blues'] } };
  assert.deepEqual(genresFromSensor(s, 'A'), ['jazz', 'soul', 'funk']);
  assert.deepEqual(genresFromSensor({ state: 'jazz', attributes: { album: 'A', genres: [] } }, 'A'), ['jazz']);
  assert.deepEqual(genresFromSensor({ state: 'jazz', attributes: {} }, undefined), [], 'no album names no album');
  assert.deepEqual(genresFromSensor({ state: 'jazz', attributes: { album: '' } }, ''), []);
});

test('genresFromSensor: a numeric album name (Home Assistant parses "1989" to 1989) still matches', () => {
  const s = { state: 'pop', attributes: { album: 1989, genres: ['pop'] } };
  assert.deepEqual(genresFromSensor(s, '1989'), ['pop']);
  assert.deepEqual(genresFromSensor({ ...s, attributes: { album: '1989', genres: ['pop'] } }, 1989), ['pop']);
});
