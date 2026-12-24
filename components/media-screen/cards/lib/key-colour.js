// The palette from the key (SPEC-092 §4): the circle of fifths around the colour wheel, C at the
// accent's hue (orange) and each fifth 30° on; a key and its relative minor share a hue. Each key gives
// a family of three colours, one per frequency group, so bass, middle and treble read apart at a glance
// (the owner, 2026-12-15): bass the hue turned −30°, deeper and more saturated; middle the hue; treble
// turned +30°, lighter and paler. Each group's ramp by level stays inside its own band of lightness.
// Major is lighter and more saturated, minor deeper. An unclear key is three greys (warm, neutral,
// cool) in the same bands. Colours are worked out in OKLCH and brought into sRGB by lowering the
// chroma. No DOM, no Home Assistant.

/** The accent's hue (OKLCH): the orange the Rhythm views use. C sits here. */
export const ACCENT_HUE = 55;
export const GROUPS = ["bass", "middle", "treble"];
const MINOR_DIM = 0.04;          // minor's top of the ramp stands this much lower in its band
const MINOR_CHROMA = 0.72;       // and its colour this much paler

// Each group: the hue turn from the key's, its band of lightness (level 0 at lo, 1 at hi) and chroma.
const FAMILY = {
  bass: { turn: -30, lo: 0.18, hi: 0.45, chroma: 0.16 },
  middle: { turn: 0, lo: 0.47, hi: 0.74, chroma: 0.14 },
  treble: { turn: 30, lo: 0.76, hi: 0.97, chroma: 0.065 },
};
// The unclear key: warm, neutral and cool greys in the same bands.
const GREY = { bass: { hue: 60, chroma: 0.03 }, middle: { hue: 0, chroma: 0 }, treble: { hue: 250, chroma: 0.025 } };

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const mod = (a, n) => ((a % n) + n) % n;

/** A key's place on the circle of fifths, 0-11 (C, G, D, ...); a minor key takes its relative major's. */
export function fifths(tonic, mode) {
  const t = mod(Math.round(Number(tonic)), 12);
  const major = mode === "minor" ? mod(t + 3, 12) : t;
  return mod(major * 7, 12);
}

/** A clear key: {tonic 0-11, mode "major" | "minor"}; anything else counts as unclear. */
export function clearKey(key) {
  return !!key && Number.isFinite(Number(key.tonic)) && (key.mode === "major" || key.mode === "minor");
}

/** The key's hue in degrees (OKLCH), or null for an unclear key. */
export function keyHue(key) {
  return clearKey(key) ? mod(ACCENT_HUE + 30 * fifths(key.tonic, key.mode), 360) : null;
}

// OKLCH -> linear sRGB (Bjorn Ottosson's matrices).
function oklchToLinear(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
const encode = (v) => {
  const c = clamp(v, 0, 1);
  return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
};

/** OKLCH to [r, g, b] 0-255, the chroma lowered until the colour is inside sRGB. */
export function oklchRgb(L, C, h) {
  let rgb = oklchToLinear(L, C, h);
  if (!inGamut(rgb)) {
    let lo = 0, hi = C;
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(L, mid, h))) lo = mid; else hi = mid;
    }
    rgb = oklchToLinear(L, lo, h);
  }
  return rgb.map(encode);
}

export const hex = ([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** One cell's colour, [r, g, b]: the key's family member for `group` at `level` 0-1 (the cell's
 * brightness against the track's loudest). An unclear key gives the group's grey. */
export function cellRgb(key, group, level) {
  const f = FAMILY[group] ?? FAMILY.middle, v = clamp(Number(level) || 0, 0, 1);
  if (!clearKey(key)) {
    const g = GREY[group] ?? GREY.middle;
    return oklchRgb(f.lo + (f.hi - f.lo) * v, g.chroma, g.hue);
  }
  const minor = key.mode === "minor";
  const top = minor ? f.hi - MINOR_DIM : f.hi;
  const C = f.chroma * (minor ? MINOR_CHROMA : 1) * (0.7 + 0.3 * v);
  return oklchRgb(f.lo + (top - f.lo) * v, C, mod(keyHue(key) + f.turn, 360));
}

export const cellColour = (key, group, level) => hex(cellRgb(key, group, level));

const RAMP_STEPS = 64;
const ramps = new Map();
/** The group's ramp as RAMP_STEPS colours (level 0 to 1), cached per key and group: for painting many
 * cells. ramp(key, group)[Math.round(level * 63)]. */
export function ramp(key, group) {
  const id = `${clearKey(key) ? `${mod(Math.round(key.tonic), 12)}${key.mode}` : "unclear"}|${group}`;
  let r = ramps.get(id);
  if (!r) {
    r = Array.from({ length: RAMP_STEPS }, (_, i) => cellRgb(key, group, i / (RAMP_STEPS - 1)));
    ramps.set(id, r);
  }
  return r;
}
export const rampAt = (r, level) => r[Math.round(clamp(Number(level) || 0, 0, 1) * (RAMP_STEPS - 1))];

/** The key's own colour (`key_colour`): the middle member at a strong level. The key strip, the
 * footer's bar and later views use it. Unclear: the neutral grey. */
export const keyColour = (key) => cellColour(key, "middle", 0.8);

/** The group a band belongs to by its centre, as Spectrum's thirds (groupOf): bass to 125 Hz (the
 * 125-160 Hz pair's 141 Hz too), middle from 160 Hz to 3.15 kHz, treble from 4 kHz. */
export function groupOfHz(hz) {
  const f = Number(hz);
  return f < 150 ? "bass" : f < 3500 ? "middle" : "treble";
}

/** A chord's colour on the same wheel by its root (the root as a major key's hue), major lighter and
 * minor deeper; null (no chord) gives the neutral grey, faint. */
export function chordColour(chord) {
  if (!chord || !Number.isFinite(Number(chord.root))) return cellColour(null, "middle", 0.1);
  const minor = chord.quality === "min";
  const h = mod(ACCENT_HUE + 30 * fifths(chord.root, "major"), 360);
  return hex(oklchRgb(minor ? 0.56 : 0.74, minor ? 0.1 : 0.14, h));
}
