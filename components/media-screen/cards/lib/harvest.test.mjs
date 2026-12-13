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

test('warm is lifted and warm even for a cold cover', () => {
  const f = toLch(harvest(cols(COVERS.blue), { style: 'warm', strength: 7 }).field);
  assert.ok(f.L > 0.18 && f.h > 25 && f.h < 100, JSON.stringify(f));
});

test('without a cover the square is lighter than the field', () => {
  const c = harvest(cols([['#4a4a4a', 1]]), { style: 'cover', strength: 7 });
  assert.ok(toLch(c.surface).L > toLch(c.field).L);
});

// --- the three modes (SPEC-065 amendment, 2026-12-05): a palette from the cover, or a fixed look ---

const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

test('from the cover: the fill is a second colour of the cover, not the line again', () => {
  const c = harvest(cols(COVERS.yellow), { style: 'cover', strength: 7 });
  assert.ok(c.fill && c.fill !== c.tint);
  assert.ok(hueGap(toLch(c.fill).h, toLch(c.tint).h) >= 30, `${c.fill} vs ${c.tint}`);
});

test('from the cover: a cover of one hue fills with that hue', () => {
  const c = harvest(cols(COVERS.blue), { style: 'cover', strength: 7 });
  assert.ok(hueGap(toLch(c.fill).h, toLch(c.tint).h) < 30);
});

test('from the cover: a black-and-white cover gives grey lines and fill', () => {
  const c = harvest(cols(COVERS.white), { style: 'cover', strength: 7 });
  assert.ok(toLch(c.tint).C < 0.02 && toLch(c.fill).C < 0.02, `${c.tint} ${c.fill}`);
});

test('black is a fixed look: black, white and greys, the same for every cover', () => {
  const looks = Object.values(COVERS).map((p) => JSON.stringify(harvest(cols(p), { style: 'black', strength: 7 })));
  assert.equal(new Set(looks).size, 1);
  const c = harvest(cols(COVERS.red), { style: 'black', strength: 7 });
  assert.deepEqual(c, { field: '#000000', surface: '#000000', ink: '#f2f2f2', ink2: '#bdbdbd', ink3: '#8a8a8a', tint: '#d0d0d0', fill: '#d0d0d0', fillAlpha: 0.12 });
});

test('warm is a fixed look too: warm charcoal, ivory, amber, the same for every cover', () => {
  const looks = Object.values(COVERS).map((p) => JSON.stringify(harvest(cols(p), { style: 'warm', strength: 7 })));
  assert.equal(new Set(looks).size, 1);
  const c = harvest(cols(COVERS.blue), { style: 'warm', strength: 7 });
  assert.equal(c.field, '#2b2621');
  assert.equal(c.tint, '#d9a35b');
  assert.ok(toLch(c.surface).L > toLch(c.field).L);
});

// ---- Light scheme (the maintainer, 2026-12-12: a glossy screen in direct sun cannot be read dark) ----

for (const style of ['cover', 'black', 'warm']) {
  test(`light ${style}: a light field, dark text and a readable accent on every cover`, () => {
    for (const [name, p] of Object.entries(COVERS)) {
      const c = harvest(cols(p), { style, strength: 7, scheme: 'light' });
      assert.ok(contrast(c.field, '#000000') >= 15, `${name} field is light (${c.field})`);
      assert.ok(contrast(c.ink, c.field) >= 12, `${name} ink`);
      assert.ok(contrast(c.ink2, c.field) >= 7, `${name} ink2`);
      assert.ok(contrast(c.ink3, c.field) >= 4.5, `${name} ink3`);
      assert.ok(contrast(c.tint, c.field) >= 4.5, `${name} tint`);
      assert.ok(contrast(c.surface, '#000000') < contrast(c.field, '#000000'), `${name} the square is a shade darker`);
    }
  });
}

test('light keeps the hues: the Black look\'s accent and the cover\'s line, darkened to read', () => {
  const amber = harvest(cols(COVERS.blue), { style: 'black', accent: 'Amber', scheme: 'light' });
  assert.ok(Math.abs(toLch(amber.tint).h - toLch('#e0a35e').h) < 12, amber.tint);
  const dark = harvest(cols(COVERS.red), { style: 'cover' }), light = harvest(cols(COVERS.red), { style: 'cover', scheme: 'light' });
  assert.ok(Math.abs(toLch(light.tint).h - toLch(dark.tint).h) < 15, `${light.tint} vs ${dark.tint}`);
});

test('dark is the default and unchanged', () => {
  for (const style of ['cover', 'black', 'warm'])
    assert.deepEqual(harvest(cols(COVERS.blue), { style, scheme: 'dark' }), harvest(cols(COVERS.blue), { style }));
});

test('neutral text (text_tint neutral): the text greys carry no hue, the cover still colours the rest', () => {
  for (const scheme of ['dark', 'light']) {
    const tinted = harvest(cols(COVERS.blue), { style: 'cover', strength: 7, scheme });
    const plain = harvest(cols(COVERS.blue), { style: 'cover', strength: 7, scheme, neutralText: true });
    assert.ok(toLch(tinted.ink).C > 0.004, `${scheme}: the default text leans to the cover`);
    for (const k of ['ink', 'ink2', 'ink3']) assert.ok(toLch(plain[k]).C < 0.002, `${scheme} ${k} ${plain[k]}`);
    assert.equal(plain.tint, tinted.tint);
    assert.equal(plain.field, tinted.field);
  }
});
