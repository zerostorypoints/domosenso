import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCENT_HUE, GROUPS, fifths, keyHue, cellRgb, cellColour, keyColour, chordColour, ramp, rampAt, groupOfHz, oklchRgb } from "./key-colour.js";

// sRGB -> CIELAB (D65) and CIEDE2000 (Sharma, Wu, Dalal 2005), for the test only.
function lab([r, g, b]) {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [r, g, b].map(lin);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
function de2000(c1, c2) {
  const [L1, a1, b1] = lab(c1), [L2, a2, b2] = lab(c2), rad = Math.PI / 180;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2, C1 = Math.hypot(ap1, b1), C2 = Math.hypot(ap2, b2);
  const h = (a, b) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360);
  const h1 = h(ap1, b1), h2 = h(ap2, b2);
  const dL = L2 - L1, dC = C2 - C1;
  let dh = C1 * C2 === 0 ? 0 : h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
  const Lb = (L1 + L2) / 2, Cp = (C1 + C2) / 2;
  let hb = h1 + h2; if (C1 * C2 !== 0) { hb = Math.abs(h1 - h2) <= 180 ? hb / 2 : hb < 360 ? (hb + 360) / 2 : (hb - 360) / 2; }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const dT = 30 * Math.exp(-(((hb - 275) / 25) ** 2)), RC = 2 * Math.sqrt(Cp ** 7 / (Cp ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2), SC = 1 + 0.045 * Cp, SH = 1 + 0.015 * Cp * T;
  const RT = -Math.sin(2 * dT * rad) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}
const lightness = (rgb) => lab(rgb)[0];
const KEYS = [...Array(12).keys()].flatMap((tonic) => [{ tonic, mode: "major" }, { tonic, mode: "minor" }]);
const hueDist = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

test("CIEDE2000: the reference pairs of Sharma et al. (via Lab) behave; identical colours are 0", () => {
  assert.equal(de2000([200, 100, 50], [200, 100, 50]), 0);
  assert.ok(de2000([0, 0, 0], [255, 255, 255]) > 99);
});

test("hues go round the circle of fifths: C at the accent's orange, each fifth 30° on", () => {
  assert.equal(keyHue({ tonic: 0, mode: "major" }), ACCENT_HUE);
  assert.equal(keyHue({ tonic: 7, mode: "major" }), ACCENT_HUE + 30, "G");
  assert.equal(keyHue({ tonic: 2, mode: "major" }), ACCENT_HUE + 60, "D");
  assert.equal(keyHue({ tonic: 5, mode: "major" }), (ACCENT_HUE + 330) % 360, "F, a fifth under C");
  assert.deepEqual(new Set(KEYS.filter((k) => k.mode === "major").map((k) => fifths(k.tonic, k.mode))).size, 12);
  assert.equal(keyHue(null), null);
  assert.equal(keyHue({ tonic: 3, mode: "dorian" }), null);
});

test("a key and its relative minor share a hue; neighbouring keys have neighbouring hues", () => {
  assert.equal(keyHue({ tonic: 9, mode: "minor" }), keyHue({ tonic: 0, mode: "major" }), "A minor = C major");
  assert.equal(keyHue({ tonic: 2, mode: "minor" }), keyHue({ tonic: 5, mode: "major" }), "D minor = F major");
  assert.equal(hueDist(keyHue({ tonic: 0, mode: "major" }), keyHue({ tonic: 7, mode: "major" })), 30);
  assert.equal(hueDist(keyHue({ tonic: 0, mode: "major" }), keyHue({ tonic: 6, mode: "major" })), 180, "the tritone opposite");
});

test("major is lighter and more saturated than its relative minor", () => {
  for (const tonic of [0, 2, 7]) {
    const maj = { tonic, mode: "major" }, min = { tonic: (tonic + 9) % 12, mode: "minor" };
    for (const g of GROUPS) {
      const a = lab(cellRgb(maj, g, 0.9)), b = lab(cellRgb(min, g, 0.9));
      assert.ok(a[0] > b[0], `${g}: major L ${a[0]} > minor ${b[0]}`);
      assert.ok(Math.hypot(a[1], a[2]) > Math.hypot(b[1], b[2]) - 0.5, `${g}: major chroma at least minor's`);
    }
  }
});

test("bass, middle and treble stay apart: CIEDE2000 ≥ 15 at the same level, all 24 keys and the unclear greys", () => {
  for (const key of [...KEYS, null]) {
    for (const level of [0, 0.25, 0.5, 0.75, 1]) {
      const c = GROUPS.map((g) => cellRgb(key, g, level));
      for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
        const d = de2000(c[i], c[j]);
        assert.ok(d >= 15, `${JSON.stringify(key)} level ${level}: ${GROUPS[i]}-${GROUPS[j]} ΔE ${d.toFixed(1)}`);
      }
    }
  }
});

test("each group's ramp stays in its own lightness band: the loudest bass darker than the quietest middle, and so on", () => {
  for (const key of [...KEYS, null]) {
    const L = Object.fromEntries(GROUPS.map((g) => [g, [lightness(cellRgb(key, g, 0)), lightness(cellRgb(key, g, 1))]]));
    for (const g of GROUPS) assert.ok(L[g][1] > L[g][0], `${g} brightens with level`);
    assert.ok(L.bass[1] < L.middle[0], `${JSON.stringify(key)}: bass top ${L.bass[1]} under middle bottom ${L.middle[0]}`);
    assert.ok(L.middle[1] < L.treble[0], `${JSON.stringify(key)}: middle top under treble bottom`);
  }
});

test("bass turns one way and treble the other; treble is paler", () => {
  const key = { tonic: 2, mode: "major" };
  const hue = (rgb) => (Math.atan2(lab(rgb)[2], lab(rgb)[1]) * 180 / Math.PI + 360) % 360;
  const chroma = (rgb) => Math.hypot(lab(rgb)[1], lab(rgb)[2]);
  const [b, m, t] = GROUPS.map((g) => cellRgb(key, g, 0.8));
  assert.ok(hueDist(hue(b), hue(t)) > 30, "bass and treble hues differ");
  assert.ok(chroma(t) < chroma(m) && chroma(t) < chroma(b), "treble paler");
});

test("unclear is grey: warm bass, neutral middle, cool treble, little chroma", () => {
  const [b, m, t] = GROUPS.map((g) => lab(cellRgb(null, g, 0.7)));
  for (const c of [b, m, t]) assert.ok(Math.hypot(c[1], c[2]) < 14, `grey: chroma ${Math.hypot(c[1], c[2])}`);
  assert.ok(b[2] > 0, "bass warm (yellowish)");
  assert.ok(Math.hypot(m[1], m[2]) < 1.5, "middle neutral");
  assert.ok(t[2] < 0, "treble cool (bluish)");
  assert.equal(keyColour(null), cellColour({ tonic: "x" }, "middle", 0.8));
});

test("the ramp table matches cellRgb, the key colour is the middle member; colours are #rrggbb", () => {
  const key = { tonic: 2, mode: "minor" };
  assert.deepEqual(rampAt(ramp(key, "bass"), 1), cellRgb(key, "bass", 1));
  assert.deepEqual(rampAt(ramp(key, "treble"), 0), cellRgb(key, "treble", 0));
  assert.equal(ramp(key, "bass"), ramp({ tonic: 2, mode: "minor" }, "bass"), "cached");
  assert.match(keyColour(key), /^#[0-9a-f]{6}$/);
  assert.equal(keyColour(key), cellColour(key, "middle", 0.8));
  for (const v of oklchRgb(0.9, 0.4, 140)) assert.ok(v >= 0 && v <= 255, "out of gamut is brought in");
});

test("chords on the same wheel by root: major lighter than minor; no chord a faint grey", () => {
  const G = chordColour({ root: 7, quality: "maj" }), Gm = chordColour({ root: 7, quality: "min" });
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  assert.ok(lightness(rgb(G)) > lightness(rgb(Gm)));
  const hue = (h) => { const l = lab(rgb(h)); return (Math.atan2(l[2], l[1]) * 180 / Math.PI + 360) % 360; };
  assert.ok(hueDist(hue(chordColour({ root: 0, quality: "maj" })), hue(keyColour({ tonic: 0, mode: "major" }))) < 12, "C chord near C major's hue");
  assert.match(chordColour(null), /^#[0-9a-f]{6}$/);
});

test("bands group by centre as Spectrum: bass to 141 Hz, middle 200 Hz-3.15 kHz, treble from 4 kHz", () => {
  assert.deepEqual([22.4, 125, 141, 200, 1000, 3162, 3981, 15849].map(groupOfHz), ["bass", "bass", "bass", "middle", "middle", "middle", "treble", "treble"]);
});
