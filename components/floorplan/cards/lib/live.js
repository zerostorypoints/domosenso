// The Live sound map (SPEC-028 Amendment 11): what moves, and how fast. Pure functions and two small
// meters; the card draws. Three layers by origin: the room's bass as dots (the model's pattern,
// levels from the sensors), the speakers' mids and treble as lobes, each sensor as a ring of its
// own level. Motion follows the music, never the beat: large areas ease over a third of a second
// up and more than a second down (WCAG 2.3.1: no more than three flashes a second).

import { THIRD_OCTAVE, LIVE_BASS, radiation } from "./sound.js";

const NB = THIRD_OCTAVE.length;
const A_WEIGHT = [-50.5, -44.7, -39.4, -34.6, -30.2, -26.2, -22.5, -19.1, -16.1, -13.4, -10.9, -8.6, -6.6, -4.8,
  -3.2, -1.9, -0.8, 0, 0.6, 1, 1.2, 1.3, 1.2, 1, 0.5, -0.1, -1.1, -2.5, -4.3, -6.6, -9.3];
const MID_FROM = THIRD_OCTAVE.indexOf(400);   // the lobes: 400 Hz and up

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const dbOf = (e) => 10 * Math.log10(e + 1e-20);

// Seconds to 63 % of a step, rising and falling, per layer; reduced motion: 3 s both ways.
export const BALLISTICS = {
  dots: { up: 0.25, down: 1.0 },
  lobes: { up: 0.12, down: 0.5 },
  rings: { up: 0.04, fall: 20 },        // fall in dB a second
  reduced: { up: 3, down: 3 },
  // The rise of dots and lobes when the room's newest frames came from the live feed (SPEC-084): near
  // instant, the feed's frames are the news. Readings from Home Assistant keep the rises above.
  feed: { up: 0.03 },
};

// The rise (seconds to 63 %) of the dots or the lobes: the feed's when the reading came from the live
// feed, the layer's own otherwise; reduced motion wins.
export function riseOf(layer, fromFeed, reduce = false) {
  if (reduce) return BALLISTICS.reduced.up;
  return fromFeed ? BALLISTICS.feed.up : BALLISTICS[layer].up;
}

// One energy eased towards another in dB: a quiet note is as calm as a loud one.
export function ease(cur, target, dt, up, down) {
  if (!(cur > 0)) return target;
  if (!(target > 0)) target = 1e-20;
  const a = dbOf(cur);
  const b = dbOf(target);
  return 10 ** ((b + (a - b) * Math.exp(-dt / (b > a ? up : down))) / 10);
}

// A level (dB SPL) as a share of full size: area follows loudness in sones (Stevens), `full` dB
// fills it, 10 dB less fills half.
export const share = (db, full) => clamp01(2 ** ((db - full) / 10));

// A dot's radius from its bass energy: half the lattice step at 94 dB, the area by loudness.
export const DOT_FULL_DB = 94;
export const dotRadius = (e, rMax, full = DOT_FULL_DB) => rMax * share(dbOf(e), full) ** 1.2;

// The scale follows the room, partly (the owner, 2026-12-12: at 66 dB the dots were specks). A level
// follows the room's own level slowly, over `tau` seconds both ways, never under `floor` dB; a layer
// is full at its fixed level moved `follow` of the way towards that level plus `over`. Followed all
// the way, a quiet verse and a loud chorus ended the same size (an AGC erases dynamics); followed
// 60 %, a living room at 66 dB shows dots of about 0.4 of the step and a drop at 88 dB of 0.8. A
// sudden loud passage fills the dots at once and the scale catches up over seconds.
// Dots follow 70 % less 3 dB (the owner, 2026-12-12, from the sofa: the bass did not show on the
// dots): a room at 61 dB shows dots of about 0.55 of their largest, 73 dB about 0.75.
// Third look (2026-12-12, at 72 dB the dots were full everywhere, one red slab): the dots follow the
// room all the way, full 8 dB over its bass, so the mean dot is about half its largest whatever the
// volume, a kick fills it and a node empties it.
export const SCALE = { tau: 8, follow: 0.6, floor: 50,
  dots: { at: 94, over: 8, follow: 1 }, lobes: { at: 86, over: 0 }, rings: { at: 92, over: 0 } };
export const fullAt = (layer, ref) => SCALE[layer].at + (SCALE[layer].follow ?? SCALE.follow) * (ref - SCALE[layer].at) + SCALE[layer].over;
// The largest dot's radius as a share of the lattice step: larger than half, so a loud spot's dots
// merge into one patch that reads from the sofa (2–3 m from a 1920 px bar the 12 cm step is 8 px).
export const DOT_MAX = 0.8;
export class Reference {
  constructor(tau = SCALE.tau, floor = SCALE.floor) {
    this.tau = tau;
    this.floor = floor;
    this.db = null;
  }

  // The room's level now (dB) and the seconds since the last call; returns the reference (dB).
  push(db, dt) {
    if (!Number.isFinite(db)) return this.db ?? this.floor;
    const v = Math.max(this.floor, db);
    this.db = this.db === null ? v : v + (this.db - v) * Math.exp(-dt / this.tau);
    return this.db;
  }
}

// Where in the bass a dot's energy sits: 0 at 31.5 Hz, 1 at 100 Hz and above (the energy centroid of
// its third-octaves). `bands` holds the dot's energies of bands 0 … LIVE_BASS − 1.
export function noteCentroid(bands) {
  let s = 0;
  let w = 0;
  for (let b = 0; b < LIVE_BASS; b++) {
    s += bands[b] * b;
    w += bands[b];
  }
  return w > 0 ? clamp01((s / w - 2) / 5) : 0;
}

// The note, as the room plays it (the owner, 2026-12-12: "close to no difference in colours, it
// looks like a single colour"). Measured, a living room's dots sit between bands 5 and 10, so the
// fixed 31.5–100 Hz scale above put nearly every dot at its top. `NoteRange` stretches the scale
// over the notes the room's dots hold now (their 10th to 90th percentile, eased over `tau` s, at
// least `minSpan` bands wide) and keeps `1 − stretch` of a fixed 40–125 Hz scale, so a song that
// moves lower still turns the whole room towards the low end.
export const NOTE = { from: 3, to: 11, stretch: 0.65, tau: 1.5, minSpan: 1 };
export function bassCentroid(bands) {
  let s = 0;
  let w = 0;
  for (let b = 0; b < LIVE_BASS; b++) {
    s += bands[b] * b;
    w += bands[b];
  }
  return w > 0 ? s / w : NaN;
}
export class NoteRange {
  constructor() {
    this.lo = null;
    this.hi = null;
  }

  // `values`: the dots' centroids now (bands); `dt` in seconds.
  push(values, dt) {
    const v = Array.from(values).filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return this;
    let lo = v[Math.floor(0.1 * (v.length - 1))];
    let hi = v[Math.ceil(0.9 * (v.length - 1))];
    if (hi - lo < NOTE.minSpan) {
      const mid = (lo + hi) / 2;
      [lo, hi] = [mid - NOTE.minSpan / 2, mid + NOTE.minSpan / 2];
    }
    const k = this.lo === null ? 0 : Math.exp(-dt / NOTE.tau);
    this.lo = lo + ((this.lo ?? lo) - lo) * k;
    this.hi = hi + ((this.hi ?? hi) - hi) * k;
    return this;
  }

  // A centroid (bands) as 0 … 1 on the notes' scale.
  t(c) {
    if (!Number.isFinite(c)) return 0;
    const abs = clamp01((c - NOTE.from) / (NOTE.to - NOTE.from));
    if (this.lo === null) return abs;
    return NOTE.stretch * clamp01((c - this.lo) / (this.hi - this.lo)) + (1 - NOTE.stretch) * abs;
  }
}

// ---- colours: OKLCH, so a blue-to-orange scale passes through violet, not a muddy grey ----
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

// A CSS colour as [r, g, b] (0–255): #rgb, #rrggbb, rgb() or rgba(); null for anything else.
export function parseColor(text) {
  const s = String(text ?? "").trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (m) return [m[1], m[2], m[3]].map((v) => Math.max(0, Math.min(255, Math.round(Number(v)))));
  return null;
}

export function toLch([r, g, b]) {
  [r, g, b] = [r, g, b].map((v) => lin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

export function fromLch({ L, C, h }) {
  let c = C;
  for (let i = 0; i < 40; i++) {
    const a = c * Math.cos((h * Math.PI) / 180);
    const b = c * Math.sin((h * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const v = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (v.every((x) => x >= -1e-4 && x <= 1.0001) || i === 39) return v.map((x) => Math.round(255 * gam(clamp01(x))));
    c *= 0.9;      // out of sRGB: less chroma, same lightness and hue
  }
  return [0, 0, 0];
}

// The notes' scale: `steps` colours from `low` to `high` in OKLCH, the hue the short way round; when
// either end is grey, lightness and chroma only (the other's hue).
// The scale spans at least `NOTE_HUES` degrees of hue at a chroma of at least `NOTE_CHROMA`: a cover
// whose two colours are near in hue (or one grey) still gives notes that tell apart from the sofa.
export const NOTE_HUES = 140;
export const NOTE_CHROMA = 0.11;
export function noteScale(low, high, steps = 33) {
  const a = toLch(low);
  const b = toLch(high);
  let dh = b.h - a.h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const grey = a.C < 0.02 || b.C < 0.02;
  let h0 = a.h;
  if (grey || Math.abs(dh) < NOTE_HUES) {
    const mid = grey ? (b.C >= a.C ? b.h : a.h) : a.h + dh / 2;
    const dir = grey || dh === 0 ? 1 : Math.sign(dh);
    dh = dir * NOTE_HUES;
    h0 = mid - dh / 2;
  }
  return Array.from({ length: steps }, (_, i) => {
    const t = steps > 1 ? i / (steps - 1) : 0;
    const C = Math.max(NOTE_CHROMA, a.C + (b.C - a.C) * t);
    return fromLch({ L: a.L + (b.L - a.L) * t, C, h: h0 + dh * t });
  });
}

// The notes' palette (the owner, 2026-12-12: the cover's colours "all blend"). `cover`: the cover's
// two colours, widened as above. `fixed`: one ramp whatever the cover, deep violet through magenta
// and orange to yellow, its lightness rising with the note, so notes part by lightness as well as
// hue. `grey`: lightness alone, the colour left to the speakers.
const FIXED = [[0.42, 0.17, 290], [0.6, 0.21, 345], [0.75, 0.17, 50], [0.92, 0.16, 100]];
export const NOTE_KINDS = ["fixed", "grey", "cover"];
// How the speakers are drawn: "lobe" (a filled reach with an edge), "waves" (wavefronts leaving the
// speaker, bright where it radiates), "beams" (a lit wedge aimed at the stereo seat), "rays" (a fan of
// strokes, one per direction).
export const SPEAKER_KINDS = ["lobe", "waves", "beams", "rays"];
export function notePalette(kind, scheme, steps = 33) {
  const dark = toLch(scheme.field).L <= 0.6;
  if (kind === "cover") return noteScale(scheme.low, scheme.high, steps);
  return Array.from({ length: steps }, (_, i) => {
    const t = steps > 1 ? i / (steps - 1) : 0;
    if (kind === "grey") return fromLch({ L: dark ? 0.32 + 0.46 * t : 0.8 - 0.42 * t, C: 0, h: 0 });
    const x = t * (FIXED.length - 1);
    const k = Math.min(FIXED.length - 2, Math.floor(x));
    const f = x - k;
    const [a, b] = [FIXED[k], FIXED[k + 1]];
    let dh = b[2] - a[2];
    if (dh > 180) dh -= 360;
    if (dh < -180) dh += 360;
    const L = a[0] + (b[0] - a[0]) * f;
    return fromLch({ L: dark ? L : 1.12 - L, C: a[1] + (b[1] - a[1]) * f, h: a[2] + dh * f });
  });
}

// The speakers' colour: the hue opposite the notes' middle, so a lobe never reads as bass dots;
// dark on a light field, light on a dark one.
export function lobeColour(notes, field, tint) {
  const mid = toLch(notes[notes.length >> 1]);
  const light = toLch(field).L > 0.6;
  // Grey notes leave the speakers the cover's tint as the cover has it: its hue and its own chroma,
  // only its lightness moved to read on the field (the owner, 2026-12-12: a grey-pink cover gave red
  // lobes when the chroma was raised). A cover with no colour gives white speakers on a dark field,
  // black on a light one, which the grey dots (kept off both ends) leave apart.
  if (mid.C < 0.03 && tint) {
    const t = toLch(tint);
    if (t.C < 0.04) return fromLch({ L: light ? 0.2 : 0.97, C: 0, h: 0 });
    return fromLch({ L: light ? 0.5 : 0.75, C: t.C, h: t.h });
  }
  return fromLch({ L: light ? 0.5 : 0.72, C: 0.17, h: mid.h + 180 });
}

// The notes' colours kept readable on the field: each at least `minL` apart from it in OKLCH
// lightness (darker on a light field, lighter on a dark one), hue and chroma kept.
export function readable(colors, field, minL = 0.3) {
  const f = toLch(field).L;
  const light = f > 0.6;
  return colors.map((c) => {
    const lch = toLch(c);
    if (Math.abs(lch.L - f) >= minL) return c;
    return fromLch({ ...lch, L: Math.max(0.02, Math.min(0.98, light ? f - minL : f + minL)) });
  });
}

// The scheme without a host: the theme's text, divider, accent and card colours (Amendment 11). The
// low end is the accent darker by 0.25 in OKLCH lightness on a dark card, lighter on a light one.
export function themeScheme({ text, text2, divider, accent, card }, dark) {
  const p = (c, fallback) => parseColor(c) ?? fallback;
  const high = p(accent, [3, 169, 244]);
  const lch = toLch(high);
  const low = fromLch({ ...lch, L: Math.max(0.05, Math.min(0.95, lch.L + (dark ? -0.25 : 0.25))) });
  const ink = p(text, dark ? [225, 225, 225] : [33, 33, 33]);
  return { ink, ink2: p(text2, ink), ink3: p(divider, ink), low, high, fill: high, fillAlpha: 0.18, field: p(card, dark ? [28, 28, 28] : [255, 255, 255]) };
}

// A host's scheme (`sound_colors`) over the theme's: each key a CSS colour; `fill_alpha` 0–1.
export function liveScheme(config, theme) {
  const out = { ...theme };
  for (const [key, name] of [["ink", "ink"], ["ink2", "ink2"], ["ink3", "ink3"], ["low", "low"], ["high", "high"], ["fill", "fill"], ["field", "field"]]) {
    const c = parseColor(config?.[key]);
    if (c) out[name] = c;
  }
  if (NOTE_KINDS.includes(config?.notes)) out.notes = config.notes;
  if (SPEAKER_KINDS.includes(config?.speakers)) out.speakers = config.speakers;
  const a = Number(config?.fill_alpha);
  if (Number.isFinite(a) && a >= 0 && a <= 1) out.fillAlpha = a;
  return out;
}

// ---- the speakers' lobes ----

// A speaker's lobe: `n + 1` points from −90° to +90° off its axis, each the distance (m) to which it
// reaches in that direction: its radiation in the bands from 400 Hz weighted by the room's eased
// levels `S` (energies), the peak `reach · share(L, 86 dB)` with L the level of those bands.
export const LOBE_FULL_DB = 86;
export const LOBE_REACH_M = 3;
export function lobe(S, n = 45, reach = LOBE_REACH_M, full = LOBE_FULL_DB) {
  const out = new Float32Array(n + 1);
  for (let k = 0; k <= n; k++) {
    const cos = Math.cos(-Math.PI / 2 + (Math.PI * k) / n);
    let e = 0;
    for (let b = MID_FROM; b < NB; b++) e += S[b] * radiation(b, cos) / 3;
    out[k] = reach * share(dbOf(e), full);
  }
  return out;
}

// ---- motion: how lively the music is, and the hits ----

// How much the music changes: the loudness-weighted mean change of the bands (dB a frame) over 3 s,
// times how loud it is over those 3 s. A quiet intro ≈ 0, a verse ≈ 0.5, a drop ≈ 0.9.
export class ActivityMeter {
  constructor(span = 3000) {
    this.span = span;
    this.frames = [];       // { t, change, energy }
    this.prev = null;
    this.level = -Infinity; // the newest frame's level, dB
    this.value = 0;
  }

  // One frame of the room's band energies at time t (ms).
  push(S, t) {
    const db = Array.from(S, dbOf);
    let s = 0;
    let n = 0;
    let total = 0;
    for (let b = 0; b < NB; b++) {
      total += S[b] > 0 ? S[b] : 0;
      if (!this.prev) continue;
      const w = 2 ** ((Math.max(db[b], this.prev[b]) + A_WEIGHT[b] - 40) / 10);
      s += w * Math.abs(db[b] - this.prev[b]);
      n += w;
    }
    const first = !this.prev;
    this.prev = db;
    this.level = dbOf(total);
    if (first) return this.value;
    this.frames.push({ t, change: n ? s / n : 0, energy: total });
    while (this.frames.length && this.frames[0].t < t - this.span) this.frames.shift();
    const pulse = this.frames.reduce((a, f) => a + f.change, 0) / this.frames.length;
    const level = dbOf(this.frames.reduce((a, f) => a + f.energy, 0) / this.frames.length);
    this.value = this.level < 40 ? 0 : clamp01((pulse - 0.4) / 1.2) * (0.25 + 0.75 * clamp01((level - 62) / 26));
    return this.value;
  }
}

// A board's hits: its rise above 400 Hz (dB summed over the bands) well over its own running mean,
// no more often than every `gap` ms. `push` returns the hit's strength 0–1, or 0.
export class HitMeter {
  constructor(gap = 250) {
    this.gap = gap;
    this.prev = null;
    this.mean = 4;
    this.last = -Infinity;
  }

  push(bandsDb, t) {
    let flux = 0;
    let e = 0;
    for (let b = 0; b < NB; b++) {
      const v = Number.isFinite(bandsDb[b]) ? bandsDb[b] : -20;
      e += 10 ** (v / 10);
      if (this.prev && b >= MID_FROM) flux += Math.max(0, v - this.prev[b]);
    }
    const first = !this.prev;
    this.prev = Array.from(bandsDb, (v) => (Number.isFinite(v) ? v : -20));
    if (first) return 0;
    const hit = dbOf(e) > 45 && flux > this.mean * 1.7 + 8 && t - this.last >= this.gap;
    this.mean += (flux - this.mean) * 0.06;
    if (!hit) return 0;
    this.last = t;
    return clamp01(flux / 70);
  }
}

// The model put right by the microphones (the owner, 2026-12-12: "dark patches in the middle, maybe
// the model"). Measured in a living room, the model's bass at two of five sensors stood 2–4 dB off
// the boards' readings, steadily. Each sensor's error (measured less modelled, dB of the bass) is
// followed over `tau` s and spread over the room by inverse distance; it moves every dot's energy, so
// at a sensor the map says what the board says and the model only shapes the room between them.
export const FIT = { tau: 10, limit: 8, soft: 0.6 };
export function sensorWeights(points, sensors) {
  const ns = sensors.length;
  const w = new Float32Array(points.length * ns);
  points.forEach(([x, y], k) => {
    let sum = 0;
    sensors.forEach(([sx, sy], i) => {
      const v = 1 / ((x - sx) ** 2 + (y - sy) ** 2 + FIT.soft ** 2);
      w[k * ns + i] = v;
      sum += v;
    });
    for (let i = 0; i < ns; i++) w[k * ns + i] /= sum || 1;
  });
  return w;
}
export class Residual {
  constructor(ns) {
    this.db = new Float64Array(ns);
    this.seen = new Uint8Array(ns);
  }

  // `measured` and `modelled`: dB per sensor (NaN where a board has no frame); `dt` in seconds.
  push(measured, modelled, dt) {
    const k = Math.exp(-dt / FIT.tau);
    for (let i = 0; i < this.db.length; i++) {
      const d = measured[i] - modelled[i];
      if (!Number.isFinite(d)) continue;
      const v = Math.max(-FIT.limit, Math.min(FIT.limit, d));
      this.db[i] = this.seen[i] ? v + (this.db[i] - v) * k : v;
      this.seen[i] = 1;
    }
    return this;
  }

  // The energy factor at dot `k` from the weights above, over the sensors seen so far.
  factor(weights, k) {
    const ns = this.db.length;
    let s = 0;
    let w = 0;
    for (let i = 0; i < ns; i++) {
      if (!this.seen[i]) continue;
      s += weights[k * ns + i] * this.db[i];
      w += weights[k * ns + i];
    }
    return w > 0 ? 10 ** (s / w / 10) : 1;
  }
}
