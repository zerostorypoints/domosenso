import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { CLASSES, geometry } from './classes.js';

const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

test('the 12.3" bar at 3 m gives the sizes judged on the real screen', () => {
  const g = geometry('bar-1920x720');
  assert.equal(g.cover, 720);
  assert.equal(g.fieldWidth, 1200);
  assert.ok(near(g.title, 136), g.title);
  assert.ok(near(g.artist, 100), g.artist);
  assert.ok(near(g.quiet, 60), g.quiet);
  assert.equal(g.showQuiet, true);
  assert.equal(g.artistBesideTitle, false);
});

test('the music bar at 4 m keeps the angles: larger letters, the quiet line dropped', () => {
  const g = geometry('bar-1920x480');
  assert.equal(g.cover, 480);
  assert.ok(g.title > 136, g.title);
  assert.equal(g.showQuiet, false);
  assert.ok(g.title * 1.02 + g.artist * 1.05 <= 480 || g.artistBesideTitle);
});

test('an unknown class falls back to the 12.3" bar', () => {
  assert.equal(geometry('nope').cover, 720);
});

test('the built-in table matches classes/*.yaml', () => {
  const dir = fileURLToPath(new URL('../../classes/', import.meta.url));
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml'))) {
    const text = readFileSync(join(dir, file), 'utf8');
    const val = (k) => (text.match(new RegExp('^' + k + ': (.+)$', 'm')) || [])[1];
    const id = val('id');
    assert.ok(CLASSES[id], id);
    assert.deepEqual(CLASSES[id].size, JSON.parse(val('size')));
    assert.equal(CLASSES[id].diagonal_in, Number(val('diagonal_in')));
    assert.deepEqual(CLASSES[id].viewing_distance_m, JSON.parse(val('viewing_distance_m')));
  }
});

test('the cover sits in its square with a margin on every side, scaled with the screen', () => {
  assert.equal(geometry('bar-1920x720').inset, 36);
  assert.equal(geometry('bar-1920x480').inset, 24);
});
