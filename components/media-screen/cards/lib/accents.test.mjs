import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCENTS, sourceColour } from './accents.js';
import { harvest, contrast, toLch } from './harvest.js';

const cols = [{ ...toLch('#336699'), w: 1 }];

test('in black, the chosen accent colours the few lines; grey keeps the black look as it was', () => {
  assert.equal(harvest(cols, { style: 'black', accent: 'Amber' }).tint, ACCENTS.Amber);
  assert.equal(harvest(cols, { style: 'black', accent: 'Amber' }).fill, ACCENTS.Amber);
  assert.equal(harvest(cols, { style: 'black', accent: 'Grey' }).tint, '#d0d0d0');
  assert.equal(harvest(cols, { style: 'black' }).tint, '#d0d0d0');
  assert.equal(harvest(cols, { style: 'black', accent: 'Amber' }).ink, '#f2f2f2');   // the text stays white
  assert.equal(harvest(cols, { style: 'warm', accent: 'Sage' }).tint, '#d9a35b');    // warm keeps its amber
});

test('every accent reads on black (4.5:1 at least)', () => {
  for (const [name, c] of Object.entries(ACCENTS)) assert.ok(contrast(c, '#000000') >= 4.5, name);
});

test('a source keeps its colour by name; an unknown one takes the next free colour; the home can set one', () => {
  assert.equal(sourceColour('Spotify', 0), sourceColour('spotify', 5));
  assert.notEqual(sourceColour('Spotify', 0), sourceColour('Qobuz', 1));
  assert.match(sourceColour('Something', 2), /^#[0-9a-f]{6}$/);
  assert.equal(sourceColour('Spotify', 0, { Spotify: '#123456' }), '#123456');
});
