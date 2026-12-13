// Colours from the cover (SPEC-065): the cover's main colours (k-means in OKLab on a small copy, five), then
// the rules judged on the real screen. Background: the dominant hue, dark and quiet (strength 0-20 %:
// 0 is black), or black, or a warm lifted card tone that hides a cold backlight glow. Accent: the most
// vivid colour covering at least 1 %, lightened to 4.5:1. Text: off-white tinted by the background,
// 7:1 for title and artist, 4.5:1 for the quiet line. Without a cover the square is a lighter surface.

const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

import { ACCENTS } from './accents.js';

export function rgbToLab(r, g, b) {
  [r, g, b] = [r, g, b].map((v) => lin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}

const labToLch = ([L, a, b]) => ({ L, C: Math.hypot(a, b), h: (Math.atan2(b, a) * 180 / Math.PI + 360) % 360 });

/** A hex colour as OKLCH {L, C, h}. */
export function toLch(hex) {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return labToLch(rgbToLab(...n));
}

function lchToRgb(L, C, h) {
  const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}

/** OKLCH to hex, chroma reduced until the colour fits sRGB. */
export function hex(L, C, h) {
  let c = C, v;
  for (let i = 0; i < 40; i++) { v = lchToRgb(L, c, h); if (v.every((x) => x >= -1e-4 && x <= 1.0001)) break; c *= 0.9; }
  return '#' + v.map((x) => Math.round(Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, x))))) * 255).toString(16).padStart(2, '0')).join('');
}

function luminance(h) {
  const n = [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  return 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2];
}

/** WCAG contrast ratio of two hex colours. */
export function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function ensure(L, C, h, bg, min) {
  let c = hex(L, C, h);
  while (contrast(c, bg) < min && L < 0.99) { L += 0.01; c = hex(L, C, h); }
  return c;
}

/** The main colours of an image's pixels (RGBA array): [{L, C, h, w}], w the area share. */
export function clusters(px, k = 5) {
  const pts = [];
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) pts.push(rgbToLab(px[i], px[i + 1], px[i + 2]));
  if (!pts.length) return [];
  const sorted = pts.slice().sort((p, q) => p[0] - q[0]);
  let cs = Array.from({ length: k }, (_, j) => sorted[Math.floor((j + 0.5) * sorted.length / k)].slice());
  const assign = new Array(pts.length).fill(0);
  for (let it = 0; it < 10; it++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    pts.forEach((p, i) => {
      let best = 0, bd = Infinity;
      cs.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; best = j; } });
      assign[i] = best; const s = sum[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    });
    cs = cs.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  const counts = cs.map(() => 0); assign.forEach((j) => counts[j]++);
  return cs.map((c, j) => ({ ...labToLch(c), w: counts[j] / pts.length })).filter((c) => c.w > 0);
}

// The fixed looks (SPEC-065 amendment of 2026-12-05): the same for every cover, so the cover (or an
// app's logo) is the only colour on the screen. Black: black, white and greys. Warm: warm charcoal,
// ivory and amber, lifted against a panel's cold backlight glow.
const FIXED = {
  black: { field: '#000000', surface: '#000000', ink: '#f2f2f2', ink2: '#bdbdbd', ink3: '#8a8a8a', tint: '#d0d0d0', fill: '#d0d0d0', fillAlpha: 0.12 },
  warm: { field: '#2b2621', surface: '#3a332c', ink: '#f3ebdd', ink2: '#d8ccb8', ink3: '#a89c88', tint: '#d9a35b', fill: '#d9a35b', fillAlpha: 0.12 },
};

const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

/**
 * The screen's colours. style: cover | black | warm; strength 0-20 (cover only).
 * From the cover, each of the cover's main colours gets a role: field (the dominant one, dark),
 * tint (the line: ridge, progress, disc label; the most vivid one, readable), fill (areas: the ridge,
 * the Passage field, the Diary ribbon; a second hue of the cover when it has one, else the line's),
 * ink (text, off-white towards the field) and surface (the square without a cover).
 * Black and warm are fixed looks; Black takes a calm accent for its lines (accents.js).
 */
export function harvest(cols, { style = 'cover', strength = 7, accent, scheme = 'dark', neutralText = false } = {}) {
  const c = dark(cols, { style, strength, accent, neutralText });
  return scheme === 'light' ? light(c, neutralText) : c;
}

function darken(L, C, h, bg, min) {
  let c = hex(L, C, h);
  while (contrast(c, bg) < min && L > 0.01) { L -= 0.01; c = hex(L, C, h); }
  return c;
}

// The light scheme (2026-12-12, for a glossy screen in daylight): the dark look's hues on a near-white
// field of the same hue, text near black (12:1 for the title), the accent darkened until it reads 4.5:1.
function light(d, neutralText = false) {
  const f = toLch(d.field), hue = f.C > 0.004 ? f.h : 0, fc = f.C > 0.004 ? Math.min(f.C * 0.6, 0.02) : 0;
  const field = fc ? hex(0.975, fc, hue) : '#fafafa';
  // neutral text (the owner, 2026-12-13): the text greys carry no hue; the rest still follows the cover.
  const ic = neutralText ? 0 : Math.min(fc, 0.014), t = toLch(d.tint), fl = toLch(d.fill);
  return {
    field, fillAlpha: d.fillAlpha,
    tint: darken(Math.min(t.L, 0.56), t.C, t.h, field, 4.5),
    fill: hex(0.6, fl.C, fl.h),
    ink: darken(0.22, ic, hue, field, 12), ink2: darken(0.38, ic, hue, field, 7), ink3: darken(0.5, ic, hue, field, 4.5),
    surface: hex(0.9, Math.max(fc, fc ? 0.012 : 0), hue),
  };
}

function dark(cols, { style, strength, accent, neutralText = false }) {
  if (style === 'black' && ACCENTS[accent]) return { ...FIXED.black, tint: ACCENTS[accent], fill: ACCENTS[accent] };
  if (FIXED[style]) return { ...FIXED[style] };
  const dom = cols.reduce((a, b) => (b.w > a.w ? b : a));
  let hue = dom.h, fc = Math.min(Math.max(dom.C * 0.5, 0.014), 0.05);
  if (dom.C < 0.006) {
    const tinted = cols.filter((c) => c.w >= 0.05 && c.C >= 0.02).sort((a, b) => b.C - a.C)[0];
    if (tinted) { hue = tinted.h; fc = 0.012; } else fc = 0;
  }
  const L = strength <= 0 ? 0 : 0.07 + 0.0085 * strength;
  const field = L <= 0 ? '#000000' : hex(L, fc, hue);
  const vivid = cols.filter((c) => c.w >= 0.01).sort((a, b) => b.C * Math.sqrt(b.w) - a.C * Math.sqrt(a.w))[0];
  const coloured = vivid && vivid.C >= 0.02;
  const tint = coloured
    ? ensure(0.74, Math.min(Math.max(vivid.C, 0.06), 0.13), vivid.h, field, 4.5)
    : ensure(0.8, 0.008, hue, field, 4.5);
  // The fill: the largest other coloured part of the cover whose hue is at least 30 degrees away.
  const second = coloured && cols.filter((c) => c !== vivid && c.w >= 0.03 && c.C >= 0.02 && hueGap(c.h, vivid.h) >= 30)
    .sort((a, b) => b.w - a.w)[0];
  // Areas are drawn at fillAlpha over a dark field: a second hue needs saturation and about 28 % to
  // read as a colour, not as grey; the line's own colour stays quieter.
  const fill = second ? hex(0.64, Math.min(Math.max(second.C * 1.4, 0.11), 0.17), second.h) : tint;
  const fillAlpha = second ? 0.28 : 0.14;
  const ic = neutralText ? 0 : Math.min(fc, 0.014);
  return {
    field, tint, fill, fillAlpha,
    ink: ensure(0.96, ic, hue, field, 7), ink2: ensure(0.84, ic, hue, field, 7), ink3: ensure(0.72, ic, hue, field, 4.5),
    surface: hex(L + 0.1, Math.max(fc, 0.012), hue),
  };
}
