import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toLch, harvest, contrast } from './harvest.js';

// Covers as their main colours and area shares (what k-means returns), from the design canvas.
const COVERS = {
  blue: [['#1b3450', 0.62], ['#2f5d86', 0.30], ['#d8e1e9', 0.05]],
  pale: [['#e8e3d9', 0.95], ['#2a2622', 0.01], ['#8c7f6e', 0.03]],
  red: [['#b3261e', 0.58], ['#161111', 0.40], ['#f1ece6', 0.02]],
  white: [['#f2f0ec', 0.72], ['#1b1b1b', 0.25], ['#8e8e8e', 0.02]],
  yellow: [['#f2c230', 0.66], ['#1f2a5a', 0.24], ['#e2502f', 0.02]],
  pastel: [['#e9c9d3', 0.45], ['#b7a7d9', 0.385], ['#fbf7f4', 0.06]],
};
const cols = (p) => p.map(([hex, w]) => ({ ...toLch(hex), w }));

for (const style of ['cover', 'black', 'warm']) {
  test(`${style}: text and accent keep their contrast on every cover`, () => {
    for (const [name, p] of Object.entries(COVERS)) {
      const c = harvest(cols(p), { style, strength: 7 });
      assert.ok(contrast(c.ink, c.field) >= 7, `${name} ink`);
      assert.ok(contrast(c.ink2, c.field) >= 7, `${name} ink2`);
      assert.ok(contrast(c.ink3, c.field) >= 4.5, `${name} ink3`);
      assert.ok(contrast(c.tint, c.field) >= 4.5, `${name} tint`);
    }
  });
}

test('black is black everywhere, the square too', () => {
  const c = harvest(cols(COVERS.yellow), { style: 'black', strength: 7 });
  assert.equal(c.field, '#000000');
  assert.equal(c.surface, '#000000');
});

test('from the cover: strength 0 is black, higher is lighter', () => {
  assert.equal(harvest(cols(COVERS.blue), { style: 'cover', strength: 0 }).field, '#000000');
  const dim = toLch(harvest(cols(COVERS.blue), { style: 'cover', strength: 4 }).field).L;
  const lit = toLch(harvest(cols(COVERS.blue), { style: 'cover', strength: 16 }).field).L;
  assert.ok(lit > dim);
});

test('a black-and-white cover stays neutral; a yellow one gives a warm field', () => {
  assert.ok(toLch(harvest(cols(COVERS.white), { style: 'cover', strength: 10 }).field).C < 0.005);
  const y = toLch(harvest(cols(COVERS.yellow), { style: 'cover', strength: 10 }).field);
  assert.ok(y.h > 60 && y.h < 110, y.h);
});

test('warm card is lifted and warm even for a cold cover', () => {
  const f = toLch(harvest(cols(COVERS.blue), { style: 'warm', strength: 7 }).field);
  assert.ok(f.L > 0.18 && f.h > 25 && f.h < 100, JSON.stringify(f));
});

test('without a cover the square is lighter than the field', () => {
  const c = harvest(cols([['#4a4a4a', 1]]), { style: 'cover', strength: 7 });
  assert.ok(toLch(c.surface).L > toLch(c.field).L);
});
