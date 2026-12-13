// The sound maps of the Audio and media layer: the music over the room an audio sensor stands in,
// live from its 31-band spectrum. Pure: no DOM, so `node --test` covers it.
//
// The sensor only samples the room's response; the speakers are the sources. Each band's spatial
// pattern comes from a model of the room driven by the speakers, and the sensor's live reading sets
// that band's level. Below the transition the pattern is the room's modes in a rectangular box
// fitted to the room, both speakers driving them in phase (the bass of most music is mono), so the
// bass's peaks and nulls show. Above it, each speaker's direct sound, beaming forward more the
// higher the band, plus the reverberant field (Hopkins–Stryker). Between 160 and 400 Hz the two
// blend. Rooms of one open space are one acoustic room: one field, one box around them all.
// Furniture, doorways to other rooms and the space's shape beyond its box are not in the model.

import { pointInPolygon } from "./geometry.js";

export const THIRD_OCTAVE = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
  1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];

// IEC 61672 A-weighting at the band centres, dB.
const A_WEIGHT = [-50.5, -44.7, -39.4, -34.6, -30.2, -26.2, -22.5, -19.1, -16.1, -13.4, -10.9, -8.6, -6.6, -4.8,
  -3.2, -1.9, -0.8, 0, 0.6, 1.0, 1.2, 1.3, 1.2, 1.0, 0.5, -0.1, -1.1, -2.5, -4.3, -6.6, -9.3];
const ZERO = THIRD_OCTAVE.map(() => 0);
// matplotlib's magma at every tenth (perceptually uniform, colour-blind safe).
const MAGMA = ["#000004", "#140e36", "#3b0f70", "#641a80", "#8c2981", "#b73779", "#de4968", "#f7705c", "#fe9f6d",
  "#fecf92", "#fcfdbf"];
const mix = (a, b, f) => {
  const [x, y] = [a, b].map((h) => parseInt(h.slice(1), 16));
  const c = [16, 8, 0].map((k) => Math.round(((x >> k) & 255) + f * (((y >> k) & 255) - ((x >> k) & 255))));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
};
const magmaAt = (t) => { const i = Math.min(9, Math.floor(t * 10)); return mix(MAGMA[i], MAGMA[i + 1], t * 10 - i); };
// Sound level's colours by hearing level, a stop every 5 dB from 30 to 100: a quiet room dark (under
// 50 dB), normal listening in magma's purples (60–75 dB), its red at 85 dB (where long exposure starts to
// risk hearing), the pale end at 100. Each anchor is a dB and a place on magma; between them, straight.
const HEARING_AT = [[30, 0], [50, 0.15], [60, 0.25], [75, 0.45], [85, 0.6], [95, 0.85], [100, 1]];
const HEARING = Array.from({ length: 15 }, (_, k) => {
  const db = 30 + 5 * k;
  const j = HEARING_AT.findIndex(([d], n) => n + 1 < HEARING_AT.length && db <= HEARING_AT[n + 1][0]);
  const [[d0, t0], [d1, t1]] = [HEARING_AT[j], HEARING_AT[j + 1]];
  return magmaAt(t0 + ((db - d0) / (d1 - d0)) * (t1 - t0));
});

// ColorBrewer's RdBu (7 classes): made for light paper, its near-white middle vanishes into the page.
const DIVERGING = ["#2166ac", "#67a9cf", "#d1e5f0", "#f7f7f7", "#fddbc7", "#ef8a62", "#b2182b"];
// Crameri's "berlin" (Scientific colour maps, perceptually uniform, colour-blind safe), sampled at nine
// points: its near-black middle sinks into a dark card, so on a dark theme only the differences glow.
export const BERLIN = ["#d5ddfa", "#7c9fc9", "#386b9b", "#1b344b", "#090606", "#45251c", "#89564a", "#b98b87", "#f7d0d5"];

// Per map: the band weights (dB) and the fixed scale, so two evenings compare. `relative`: each spot
// against the room's average level instead of absolute.
export const SOUND = {
  spl: { weights: ZERO, lo: 30, hi: 100, unit: "dB", ramp: HEARING },
  loudness: { weights: A_WEIGHT, lo: 20, hi: 85, unit: "dB(A)",
    ramp: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"] },
  effect: { weights: ZERO, lo: -10, hi: 10, unit: "dB", relative: true, ramp: DIVERGING },
  // The bass alone (to 160 Hz): where the room's modes pile it up and where they cancel it.
  bass: { weights: THIRD_OCTAVE.map((f) => (f <= 160 ? 0 : -200)), lo: -10, hi: 10, unit: "dB", relative: true,
    ramp: DIVERGING },
  // One octave j (its three third-octaves 2+3j−1 … 2+3j+1, summed by energy) against the space's mean
  // in that octave. `weights` is a function of the octave here: `mapWeights` gives the array.
  band: { weights: (j) => THIRD_OCTAVE.map((_, b) => (Math.abs(b - (2 + 3 * j)) <= 1 ? 0 : -200)), lo: -10, hi: 10,
    unit: "dB", relative: true, ramp: DIVERGING },
  // The balance of bass, mids and treble per spot as red, green and blue (paintTone); the markers
  // show the plain level. `ramp` is only the legend's key.
  tone: { weights: ZERO, lo: -6, hi: 6, unit: "dB", relative: true, tone: true, ramp: ["#e0453a", "#4caf50", "#3d7fe0"] },
  // Live (Amendment 11): the room model's bass as dots, the speakers' lobes and the sensors' rings,
  // in a host's colours (lib/live.js); `ramp` is unused, kept so a scale table can still be built.
  live: { weights: ZERO, lo: 30, hi: 100, unit: "dB", live: true, ramp: HEARING },
  // The room's modes (SPEC-083): computed from the plan, driven by the boards, in one of three looks
  // (lib/modes-looks.js). Host-only: a host sets it with `sound_map`; the card's map buttons do not
  // offer it (MAPS.media leaves it out).
  modes: { weights: ZERO, lo: 30, hi: 100, unit: "dB", modes: true, hostOnly: true },
};

// The Tone map's three groups as band weights (dB): bass to 160 Hz, mids to 2 kHz, treble above.
export const TONE_GROUPS = [(f) => f <= 160, (f) => f > 160 && f <= 2000, (f) => f > 2000]
  .map((inGroup) => THIRD_OCTAVE.map((f) => (inGroup(f) ? 0 : -200)));

// The Band map's octaves (Hz): 31.5 Hz to 16 kHz, the centres of the third-octaves 2, 5, … 29.
export const OCTAVES = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const DEFAULT_OCTAVE = 2;     // 125 Hz

const OCTAVE_WEIGHTS = OCTAVES.map((_, j) => SOUND.band.weights(j));

// A map's band weights (dB): its array, or on the Band map the chosen octave's.
export const mapWeights = (scale, octave) => (typeof scale.weights === "function"
  ? OCTAVE_WEIGHTS[octave] ?? OCTAVE_WEIGHTS[DEFAULT_OCTAVE] : scale.weights);

// An octave's regime: its centre third-octave's.
export const octaveRegime = (grid, j) => grid.regime[2 + 3 * j];

export const SOUND_STEP_M = 0.15;    // the field's cell
const C = 343;                       // speed of sound, m/s, at about 20 °C
const NEAREST_M = 0.3;               // closer than this the point-source term would run away
const EAR_M = 1.1;                   // the map is a slice at a seated listener's ears
const SPEAKER_Z_M = 0.9;             // the speakers' acoustic centre
const SENSOR_Z_M = 0.8;              // an audio sensor on a rack or shelf
const MODAL_TOP_HZ = 400;            // above this band the modes are left to the statistical model
const MODAL_ONLY_HZ = 160;           // up to this band the modes alone
const SENSOR_FLOOR = 0.1;            // a sensor in a null reads no less than a tenth of the room's mean
const SPL_ESTIMATE = 95;             // dB SPL at 0 dBFS when a board has no offset yet (the README's estimate)
// A board clamps a silent band to −120 dBFS, never to nothing: at or below this the band is silence
// (energy 0), read before the offset is added, so a silent room is not fitted as a quiet one.
const SILENT_DBFS = -119.5;

// Reverberation time per band relative to the mid band: a furnished living room rings longer in
// the bass. Scaled by the configured mid-band RT60.
const RT_SHAPE = THIRD_OCTAVE.map((f) => (f < 100 ? 1.35 : f < 200 ? 1.2 : f < 400 ? 1.08 : f < 3000 ? 1 : 0.9));

// A spectrum state: 31 numbers, else null.
export function parseSpectrum(state) {
  if (typeof state !== "string") return null;
  const parts = state.split(",");
  if (parts.length !== THIRD_OCTAVE.length) return null;
  const out = parts.map(Number.parseFloat);
  return out.every(Number.isFinite) ? out : null;
}

// The audio sensors among the placed points: a point whose device (or a device joined to it) has a
// 31-band spectrum sensor. The offset (dB SPL = dBFS + offset) is that board's own offset sensor,
// found by the `spectrum` attribute it carries (two boards in one area keep their own); without one,
// the README's estimate. z is the plan point's height when it has one, else soundGrid's default.
export function soundSensors(hass, points) {
  const byDevice = new Map();
  for (const [id, entry] of Object.entries(hass.entities || {})) {
    if (entry.device_id && id.startsWith("sensor.") && id.endsWith("_spectrum")) byDevice.set(entry.device_id, id);
  }
  const offsets = new Map();
  for (const [id, st] of Object.entries(hass.states || {})) {
    if (st?.attributes?.component === "audio-sensor" && id.endsWith("_spl_offset") && st.attributes.spectrum) {
      offsets.set(st.attributes.spectrum, id);
    }
  }
  const out = [];
  for (const p of points) {
    if (!p.placed) continue;
    const did = [p.device_id, ...(p.also || [])].find((d) => d && byDevice.has(d));
    if (!did) continue;
    const spectrum = byDevice.get(did);
    const z = Number.isFinite(p.z) && p.z > 0 ? p.z : undefined;
    out.push({ at: [p.x, p.y], z, device_id: did, spectrum, offset: offsets.get(spectrum) || null });
  }
  return out;
}

const FRESH_MS = 5000;     // a board reports about ten times a second; older than this it is gone quiet

// A sensor's spectrum in dB SPL (a silent band −∞: energy 0), whether its offset was measured and
// whether the reading is fresh; null when the state is not 31 numbers.
// With `frame` ({bands: dBFS, flags}, the live feed's newest for this board, SPEC-084) the bands come
// from it instead of the state: the same offsets apply (parity, the map must not jump between the feed
// and Home Assistant), skipped when the board says it applied them itself (flags bit 1). The state
// still names the calibration, the left-out switch and what the legend says. `feed` says which it was.
export function readSensor(hass, sensor, nowMs = Date.now(), frame = null) {
  const state = hass.states?.[sensor.spectrum];
  const bands = frame ? frame.bands : parseSpectrum(state?.state);
  if (!bands) return null;
  const st = sensor.offset && hass.states?.[sensor.offset];
  const v = Number.parseFloat(st?.state);
  const measured = Number.isFinite(v) && v > 0;
  const offset = measured ? v : SPL_ESTIMATE;
  const calibrated = measured && String(st.attributes?.calibrated).toLowerCase() === "true";
  // audio-sensor's per-band calibration (SPEC-082 1b): 31 dB values on top of the offset, a list or a
  // comma list; anything else (none, a wrong count, a bad value) leaves the bands to the offset alone.
  const raw = st?.attributes?.band_offsets;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const perBand = list.map(Number);
  const bandOffsets = perBand.length === 31 && perBand.every(Number.isFinite) ? perBand : null;
  // Left out of the maps by hand (audio-sensor's switch, on the offset sensor).
  const leftOut = String(st?.attributes?.left_out).toLowerCase() === "true";
  const at = state ? Date.parse(state.last_reported ?? state.last_updated) : NaN;
  const applied = frame ? (frame.flags & 2) !== 0 : false;
  return { bands: Array.from(bands, (b, i) => (b <= SILENT_DBFS ? Number.NEGATIVE_INFINITY : applied ? b : b + offset + (bandOffsets?.[i] ?? 0))), calibrated, leftOut,
    fresh: frame ? true : nowMs - at < FRESH_MS, feed: !!frame };
}

// The last windowMs of a sensor's spectrum as a time-weighted energy mean: each sample counts for
// the time until the next one (the last until the moment asked), so a burst of frames weighs no
// more than the same span of slow ones.
// How long a sensor's window is: steady shows the room's character (the 10 s mean), live follows
// the programme (the last second); the spatial pattern is the model's either way.
export const WINDOW_MS = { steady: 10000, live: 1000 };

export class SpectrumWindow {
  constructor(windowMs = 10000) {
    this.windowMs = windowMs;
    this.samples = [];     // { t, e: Float64Array of energies }
  }

  push(bandsDb, tMs) {
    this.samples.push({ t: tMs, e: Float64Array.from(bandsDb, (dB) => 10 ** (dB / 10)) });
  }

  energy(tMs) {
    const from = tMs - this.windowMs;
    // Keep the one sample that began before the window: it still stands at the window's start.
    while (this.samples.length > 1 && this.samples[1].t <= from) this.samples.shift();
    const out = new Float64Array(THIRD_OCTAVE.length);
    let total = 0;
    this.samples.forEach((s, i) => {
      const begin = Math.max(s.t, from);
      const end = Math.min(this.samples[i + 1]?.t ?? tMs, tMs);
      if (end <= begin) return;
      for (let b = 0; b < out.length; b++) out[b] += s.e[b] * (end - begin);
      total += end - begin;
    });
    if (!total) return this.samples.length ? this.samples[this.samples.length - 1].e.slice() : null;
    for (let b = 0; b < out.length; b++) out[b] /= total;
    return out;
  }
}

const polygonArea = (poly) => Math.abs(poly.reduce((s, [x, y], i) => {
  const [x2, y2] = poly[(i + 1) % poly.length];
  return s + x * y2 - x2 * y;
}, 0)) / 2;
const perimeter = (poly) => poly.reduce((s, [x, y], i) => {
  const [x2, y2] = poly[(i + 1) % poly.length];
  return s + Math.hypot(x2 - x, y2 - y);
}, 0);

// Each band's reverberation time from the mid-band RT60.
export const bandRt = (rt60) => RT_SHAPE.map((k) => rt60 * k);

// Each band's room constant R = S·ᾱ/(1 − ᾱ), ᾱ from Sabine's A = 0.161·V/T over the space's
// surface. An open space's walls are taken as its box's: the walls between its rooms are open.
export function roomConstants(polys, { height = 2.6, rt60 = 0.45 } = {}) {
  const floor = polys.reduce((s, p) => s + polygonArea(p), 0);
  const volume = floor * height;
  const box = polys.length > 1 ? roomBox(polys) : null;
  const surface = 2 * floor + (box ? 2 * (box.Lx + box.Ly) : perimeter(polys[0])) * height;
  return bandRt(rt60).map((t) => {
    const alpha = Math.min(0.9, (0.161 * volume) / t / surface);
    return (surface * alpha) / (1 - alpha);
  });
}

// The box the modes live in: x along the space's longest wall, y across it, as far as its rooms
// reach. `local` turns a plan point into box coordinates.
export function roomBox(polys) {
  let best = null;
  for (const poly of polys) {
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!best || len > best.len) best = { len, ux: (b[0] - a[0]) / len, uy: (b[1] - a[1]) / len };
    });
  }
  const { ux, uy } = best;
  const turn = ([x, y]) => [x * ux + y * uy, -x * uy + y * ux];
  const loc = polys.flat().map(turn);
  const x0 = Math.min(...loc.map((p) => p[0]));
  const y0 = Math.min(...loc.map((p) => p[1]));
  return {
    Lx: Math.max(...loc.map((p) => p[0])) - x0,
    Ly: Math.max(...loc.map((p) => p[1])) - y0,
    local: (p) => {
      const [u, v] = turn(p);
      return [u - x0, v - y0];
    },
  };
}

// The box's modes up to `fmax`, lowest first; `eps` their normalisation (2 per non-zero index).
export function roomModes(Lx, Ly, Lz, fmax) {
  const out = [];
  for (let nx = 0; (nx * C) / (2 * Lx) <= fmax; nx++) {
    for (let ny = 0; (ny * C) / (2 * Ly) <= fmax; ny++) {
      for (let nz = 0; (nz * C) / (2 * Lz) <= fmax; nz++) {
        const f = (C / 2) * Math.hypot(nx / Lx, ny / Ly, nz / Lz);
        if (f > fmax) continue;
        out.push({ nx, ny, nz, f, eps: (nx ? 2 : 1) * (ny ? 2 : 1) * (nz ? 2 : 1) });
      }
    }
  }
  return out.sort((a, b) => a.f - b.f);
}

const cosTable = (n, pos, len) => Array.from({ length: n + 1 }, (_, k) => Math.cos((k * Math.PI * pos) / len));

// The mean of |p|² over each modal band at each receiver ([x, y] in box coordinates, at height z):
// the sum of the modes, each driven by the speakers in phase and damped by the band's decay
// (δ = 6.91/T), at five frequencies across the band. Returns one Float64Array per band of `bands`.
function modalResponse(box, Lz, modes, speakers, receivers, z, bands, rts) {
  const N = { x: 0, y: 0, z: 0 };
  for (const m of modes) {
    N.x = Math.max(N.x, m.nx);
    N.y = Math.max(N.y, m.ny);
    N.z = Math.max(N.z, m.nz);
  }
  const shapeAt = ([x, y], h) => {
    const cx = cosTable(N.x, x, box.Lx);
    const cy = cosTable(N.y, y, box.Ly);
    const cz = cosTable(N.z, h, Lz);
    return modes.map((m) => cx[m.nx] * cy[m.ny] * cz[m.nz]);
  };
  const drive = new Float64Array(modes.length);
  for (const s of speakers) shapeAt(s, SPEAKER_Z_M).forEach((v, k) => (drive[k] += v));
  const out = bands.map(() => new Float64Array(receivers.length));
  // Per band and frequency, each mode's complex coefficient; a receiver is then a dot product.
  const coefs = bands.map((b, i) => {
    const delta = 6.91 / rts[i];
    const top = THIRD_OCTAVE[b] * 2 ** (1 / 6) * 1.25;
    const count = modes.findIndex((m) => m.f > top);
    const used = count < 0 ? modes.length : count;
    return [-2, -1, 0, 1, 2].map((k) => {
      const w = 2 * Math.PI * THIRD_OCTAVE[b] * 2 ** (k / 12);
      const re = new Float64Array(used);
      const im = new Float64Array(used);
      for (let m = 0; m < used; m++) {
        const wm = 2 * Math.PI * modes[m].f;
        const a = wm * wm - w * w;
        const c = 2 * delta * w;
        const g = (modes[m].eps * drive[m]) / (a * a + c * c);
        re[m] = g * a;
        im[m] = -g * c;
      }
      return { re, im, used };
    });
  });
  receivers.forEach((r, j) => {
    const psi = shapeAt(r, z);
    coefs.forEach((freqs, i) => {
      let sum = 0;
      for (const { re, im, used } of freqs) {
        let pr = 0;
        let pi = 0;
        for (let m = 0; m < used; m++) {
          pr += re[m] * psi[m];
          pi += im[m] * psi[m];
        }
        sum += pr * pr + pi * pi;
      }
      out[i][j] = sum / freqs.length;
    });
  });
  return out;
}

// How strongly a speaker beams forward in a band: none in the bass, most of a cardioid in the treble.
const beaming = (f) => 0.85 * Math.min(1, Math.max(0, Math.log2(f / 200) / Math.log2(4000 / 200)));

// The statistical energy factor of band `b` at a plan point: each speaker's direct sound (half the
// power each, its directivity towards the point) plus the reverberant field.
function statistical(at, z, speakers, facing, R, b) {
  const [first, rest, room] = statisticalParts(at, z, speakers, facing, R, b);
  return first + rest + room;
}

// The statistical model's three parts at a point: the first speaker's direct sound, the other
// speakers' direct sound, and the room sound (even over the space).
function statisticalParts(at, z, speakers, facing, R, b) {
  const a = beaming(THIRD_OCTAVE[b]);
  const out = [0, 0, 4 / R[b]];
  speakers.forEach((s, n) => {
    const dx = at[0] - s[0];
    const dy = at[1] - s[1];
    const flat = Math.hypot(dx, dy);
    const r = Math.max(NEAREST_M, Math.hypot(flat, z - SPEAKER_Z_M));
    const cos = flat > 1e-6 ? (dx * facing[0] + dy * facing[1]) / flat : 1;
    const q = 1 - a + a * 3 * ((1 + cos) / 2) ** 2;      // a cardioid's power pattern averages 1/3
    out[n === 0 ? 0 : 1] += q / (4 * Math.PI * r * r) / speakers.length;
  });
  return out;
}

// The share of the modal model in a band: all of it up to MODAL_ONLY_HZ, none from MODAL_TOP_HZ.
const modalShare = (f) => (f <= MODAL_ONLY_HZ ? 1 : f >= MODAL_TOP_HZ ? 0
  : Math.log(MODAL_TOP_HZ / f) / Math.log(MODAL_TOP_HZ / MODAL_ONLY_HZ));

// A sensor within this distance of a speaker reads that speaker's near field, not the room's.
const NEAR_SPEAKER_M = 1.0;

// How much a sensor counts in the fit: half when it stands within a metre of a speaker.
export const sensorWeight = (at, speakers) => (speakers.some((s) => Math.hypot(s[0] - at[0], s[1] - at[1]) < NEAR_SPEAKER_M) ? 0.5 : 1);

// The regime of a band: the modes alone, the log blend, or the statistical model alone.
const regimeOf = (f) => { const m = modalShare(f); return m >= 1 ? "modal" : m <= 0 ? "statistical" : "blend"; };

// The field's geometry for one space (its rooms' polygons): its cells and, per band, the model's
// pattern F_b (relative to the room's mean) over the cells and at each sensor, the sensor at its own
// height `z`. Computed once per room, speakers and sensors; a frame is then a weighted sum. Without
// speakers there is no field: null.
export function soundGrid(polys, speakers, sensors, opts = {}, step = SOUND_STEP_M) {
  if (!speakers.length) return null;
  const height = opts.height ?? 2.6;
  const rt60 = opts.rt60 ?? 0.45;
  const sources = speakers;
  const sensorsAt = sensors.map((s) => s.at);
  const R = roomConstants(polys, { height, rt60 });
  const rts = bandRt(rt60);
  const nb = THIRD_OCTAVE.length;
  const all = polys.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const cols = Math.max(1, Math.ceil((Math.max(...xs) - x0) / step));
  const rows = Math.max(1, Math.ceil((Math.max(...ys) - y0) / step));
  const inside = new Uint8Array(cols * rows);
  const cells = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const c = [x0 + (i + 0.5) * step, y0 + (j + 0.5) * step];
      inside[j * cols + i] = polys.some((poly) => pointInPolygon(c, poly)) ? 1 : 0;
      cells.push(c);
    }
  }
  // The speakers face the room: from their middle towards the centre of the room they stand in.
  const mid = [0, 1].map((k) => sources.reduce((s, p) => s + p[k], 0) / sources.length);
  const home = polys.find((poly) => pointInPolygon(mid, poly)) ?? polys[0];
  const centre = [0, 1].map((k) => home.reduce((s, p) => s + p[k], 0) / home.length);
  const len = Math.hypot(centre[0] - mid[0], centre[1] - mid[1]) || 1;
  const facing = [(centre[0] - mid[0]) / len, (centre[1] - mid[1]) / len];

  const modalBands = THIRD_OCTAVE.map((f, b) => b).filter((b) => modalShare(THIRD_OCTAVE[b]) > 0);
  const box = roomBox(polys);
  const top = THIRD_OCTAVE[modalBands[modalBands.length - 1]] * 2 ** (1 / 6) * 1.25;
  const modes = roomModes(box.Lx, box.Ly, height, top);
  const src = sources.map(box.local);
  const modalRts = modalBands.map((b) => rts[b]);
  const modalCells = modalResponse(box, height, modes, src, cells.map(box.local), EAR_M, modalBands, modalRts);
  // Sensors at the same height share one pass of the modes.
  const heights = sensors.map((s) => s.z ?? SENSOR_Z_M);
  const modalSensors = sensors.map(() => null);
  for (const z of new Set(heights)) {
    const idx = heights.flatMap((h, k) => (h === z ? [k] : []));
    const resp = modalResponse(box, height, modes, src, idx.map((k) => box.local(sensorsAt[k])), z, modalBands, modalRts);
    idx.forEach((k, n) => (modalSensors[k] = resp.map((band) => band[n])));
  }

  const pattern = new Float32Array(cols * rows * nb);
  const atSensors = new Float32Array(sensors.length * nb);
  // The same, part by part (first speaker, others, room sound, resonances): their sum is the pattern.
  const parts = new Float32Array(cols * rows * nb * PARTS);
  const partsAt = new Float32Array(sensors.length * nb * PARTS);
  const meanInside = (vals) => {
    let s = 0;
    let n = 0;
    for (let k = 0; k < vals.length; k++) if (inside[k]) (s += vals[k]), n++;
    return n ? s / n : 1;
  };
  for (let b = 0; b < nb; b++) {
    const share = modalShare(THIRD_OCTAVE[b]);
    const cellsB = new Float64Array(cells.length);
    const sensB = new Float64Array(sensors.length);
    const put = (arr, k, c, v) => (arr[(k * nb + b) * PARTS + c] += v);
    if (share < 1) {
      const stat = cells.map((c) => statisticalParts(c, EAR_M, sources, facing, R, b));
      const mean = meanInside(stat.map((p) => p[0] + p[1] + p[2]));
      stat.forEach((p, k) => p.forEach((v, c) => {
        cellsB[k] += ((1 - share) * v) / mean;
        put(parts, k, c, ((1 - share) * v) / mean);
      }));
      sensorsAt.forEach((s, i) => statisticalParts(s, heights[i], sources, facing, R, b).forEach((v, c) => {
        sensB[i] += ((1 - share) * v) / mean;
        put(partsAt, i, c, ((1 - share) * v) / mean);
      }));
    }
    if (share > 0) {
      const i = modalBands.indexOf(b);
      const mean = meanInside(modalCells[i]) || 1;
      modalCells[i].forEach((v, k) => {
        cellsB[k] += (share * v) / mean;
        put(parts, k, 3, (share * v) / mean);
      });
      sensors.forEach((_, n) => {
        sensB[n] += (share * modalSensors[n][i]) / mean;
        put(partsAt, n, 3, (share * modalSensors[n][i]) / mean);
      });
    }
    for (let k = 0; k < cells.length; k++) pattern[k * nb + b] = cellsB[k];
    sensB.forEach((v, n) => (atSensors[n * nb + b] = Math.max(SENSOR_FLOOR, v)));
  }
  // `span`: the longest side of the space's bounding box, the largest a residual's kernel may grow.
  const span = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
  return { x0, y0, cols, rows, step, span, inside, pattern, atSensors, parts, partsAt, speakers: sources.length,
    regime: THIRD_OCTAVE.map(regimeOf) };
}

// The Live map's dots (Amendment 11): a hexagonal lattice every `step` inside the space (rows
// step·√3/2 apart, every other row offset by half a step) and, per band, the model's pattern at each
// dot and at each sensor, relative to the mean over the dots. Only the bass is drawn (to 315 Hz,
// LIVE_BASS bands), so the dots carry the modal pattern of those bands alone (the statistical share
// of a blended band is even over the room); the sensors carry every band, as soundGrid's do, for
// fitBands. Computed once per space, speakers and sensors. Without speakers: null.
export const LIVE_STEP_M = 0.12;
export const LIVE_BASS = THIRD_OCTAVE.findIndex((f) => f > 315);    // bands 0 … LIVE_BASS − 1
// The modes as a real room plays them (the owner, 2026-12-12: "dark patches in the middle do not look
// natural"). The model's box has hard walls and one tone per mode: its nodes are straight lines up to
// 10 dB deep. Furniture, open walls, damping and the many tones of each third-octave fill and blur
// them: the pattern is smoothed over the lattice (a Gaussian of `sigma` m) and no dot falls more than
// `floorDb` under its band's mean (a soft knee), which matches the 5–7 dB the boards of a living room spread over.
export const SOFT = { sigma: 0.25, floorDb: 6 };
export function softenPattern(points, pattern, bands) {
  const n = points.length;
  if (!n) return pattern;
  const reach = 3 * SOFT.sigma;
  const cell = new Map();
  const key = (i, j) => `${i},${j}`;
  points.forEach(([x, y], k) => {
    const kk = key(Math.floor(x / reach), Math.floor(y / reach));
    if (!cell.has(kk)) cell.set(kk, []);
    cell.get(kk).push(k);
  });
  const out = new Float32Array(pattern.length);
  points.forEach(([x, y], k) => {
    const ci = Math.floor(x / reach);
    const cj = Math.floor(y / reach);
    let w = 0;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const m of cell.get(key(ci + di, cj + dj)) ?? []) {
        const d2 = (points[m][0] - x) ** 2 + (points[m][1] - y) ** 2;
        if (d2 > reach * reach) continue;
        const g = Math.exp(-d2 / (2 * SOFT.sigma ** 2));
        for (let b = 0; b < bands; b++) out[k * bands + b] += g * pattern[m * bands + b];
        w += g;
      }
    }
    for (let b = 0; b < bands; b++) out[k * bands + b] /= w;
  });
  // A soft knee, not a clip: x dB under the mean becomes F·(1 − e^(−x/F)) dB, so no plateau forms.
  const F = SOFT.floorDb;
  for (let b = 0; b < bands; b++) {
    let m = 0;
    for (let k = 0; k < n; k++) m += out[k * bands + b];
    m = m / n || 1;
    let s = 0;
    for (let k = 0; k < n; k++) {
      const db = 10 * Math.log10(Math.max(1e-9, out[k * bands + b] / m));
      const soft = db >= 0 ? db : -F * (1 - Math.exp(db / F));
      s += (out[k * bands + b] = m * 10 ** (soft / 10));
    }
    const mean = s / n || 1;
    for (let k = 0; k < n; k++) pattern[k * bands + b] = out[k * bands + b] / mean;
  }
  return pattern;
}

export function soundDots(polys, speakers, sensors, opts = {}, step = LIVE_STEP_M) {
  if (!speakers.length) return null;
  const height = opts.height ?? 2.6;
  const rt60 = opts.rt60 ?? 0.45;
  const all = polys.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const row = (step * Math.sqrt(3)) / 2;
  const points = [];
  for (let j = 0, y = y0 + row / 2; y < y1; y += row, j++) {
    for (let x = x0 + step / 2 + (j % 2 ? step / 2 : 0); x < x1; x += step) {
      if (polys.some((poly) => pointInPolygon([x, y], poly))) points.push([x, y]);
    }
  }
  const n = points.length;
  const nb = THIRD_OCTAVE.length;
  const R = roomConstants(polys, { height, rt60 });
  const rts = bandRt(rt60);
  const box = roomBox(polys);
  const bass = THIRD_OCTAVE.slice(0, LIVE_BASS).map((_, b) => b);
  const top = THIRD_OCTAVE[LIVE_BASS - 1] * 2 ** (1 / 6) * 1.25;
  const modes = roomModes(box.Lx, box.Ly, height, top);
  const src = speakers.map(box.local);
  const modal = n ? modalResponse(box, height, modes, src, points.map(box.local), EAR_M, bass, bass.map((b) => rts[b])) : [];
  const pattern = new Float32Array(n * LIVE_BASS);
  const mean = (arr) => (arr.length ? arr.reduce((a, v) => a + v, 0) / arr.length : 1) || 1;
  const means = modal.map(mean);
  bass.forEach((b) => {
    const share = modalShare(THIRD_OCTAVE[b]);
    for (let k = 0; k < n; k++) pattern[k * LIVE_BASS + b] = (share * modal[b][k]) / means[b] + (1 - share);
  });
  softenPattern(points, pattern, LIVE_BASS);
  // At the sensors, every band: the modes in the bass (against the dots' mean), the statistical
  // model above (against its own mean over the dots), blended as soundGrid blends them.
  const sensorsAt = sensors.map((s) => s.at);
  const heights = sensors.map((s) => s.z ?? SENSOR_Z_M);
  const mid = [0, 1].map((k) => speakers.reduce((a, p) => a + p[k], 0) / speakers.length);
  const home = polys.find((poly) => pointInPolygon(mid, poly)) ?? polys[0];
  const centre = [0, 1].map((k) => home.reduce((a, p) => a + p[k], 0) / home.length);
  const len = Math.hypot(centre[0] - mid[0], centre[1] - mid[1]) || 1;
  const facing = [(centre[0] - mid[0]) / len, (centre[1] - mid[1]) / len];
  const atSensors = new Float32Array(sensors.length * nb);
  const modalAt = sensors.map(() => null);
  for (const z of new Set(heights)) {
    const idx = heights.flatMap((h, k) => (h === z ? [k] : []));
    const resp = modalResponse(box, height, modes, src, idx.map((k) => box.local(sensorsAt[k])), z, bass, bass.map((b) => rts[b]));
    idx.forEach((k, m) => (modalAt[k] = resp.map((band) => band[m])));
  }
  const sample = points.filter((_, k) => k % 7 === 0);      // the statistical mean needs no every dot
  for (let b = 0; b < nb; b++) {
    const share = b < LIVE_BASS ? modalShare(THIRD_OCTAVE[b]) : 0;
    const statMean = share < 1 ? mean(sample.map((p) => statistical(p, EAR_M, speakers, facing, R, b))) : 1;
    sensors.forEach((_, i) => {
      const m = share > 0 ? (share * modalAt[i][b]) / means[b] : 0;
      const st = share < 1 ? ((1 - share) * statistical(sensorsAt[i], heights[i], speakers, facing, R, b)) / statMean : 0;
      atSensors[i * nb + b] = Math.max(SENSOR_FLOOR, m + st);
    });
  }
  // The bass at the sensors as the softened dots around them say, so the boards' fit and the dots agree.
  sensorsAt.forEach(([sx, sy], i) => {
    const acc = new Float64Array(LIVE_BASS);
    let w = 0;
    points.forEach(([x, y], k) => {
      const d2 = (x - sx) ** 2 + (y - sy) ** 2;
      if (d2 > (3 * SOFT.sigma) ** 2) return;
      const g = Math.exp(-d2 / (2 * SOFT.sigma ** 2));
      for (let b = 0; b < LIVE_BASS; b++) acc[b] += g * pattern[k * LIVE_BASS + b];
      w += g;
    });
    if (w > 0) for (let b = 0; b < LIVE_BASS; b++) atSensors[i * nb + b] = Math.max(SENSOR_FLOOR, acc[b] / w);
  });
  // Where the speakers face. A stereo pair faces the listener: square to the line between them, on
  // the room's side (the owner, 2026-12-12: the nearest wall's normal turned two speakers near the
  // side walls towards each other). A single speaker faces away from the wall it stands at.
  let pair = null;
  if (speakers.length >= 2) {
    const [a, b] = [speakers[0], speakers[speakers.length - 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > 0.3) {
      let n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      if (n[0] * (centre[0] - mid[0]) + n[1] * (centre[1] - mid[1]) < 0) n = [-n[0], -n[1]];
      pair = n;
    }
  }
  const facings = speakers.map((s) => pair ?? inwardNormal(polys, s) ?? facing);
  return { step, points, pattern, atSensors, facing, facings, n };
}

// The inward normal of the wall nearest a point (unit vector), or null for no wall.
function inwardNormal(polys, p) {
  let best = null;
  for (const poly of polys) {
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      if (!len2) return;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
      const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
      if (best && d >= best.d) return;
      const len = Math.sqrt(len2);
      let n = [-dy / len, dx / len];
      const probe = [a[0] + t * dx + n[0] * 0.05, a[1] + t * dy + n[1] * 0.05];
      if (!polys.some((q) => pointInPolygon(probe, q))) n = [-n[0], -n[1]];
      best = { d, n };
    });
  }
  return best?.n ?? null;
}

// How a speaker radiates band b towards a direction `cos` off its axis (power, 1 on average over
// the circle in the bass; a cardioid's share grows into the treble): the lobes of the Live map.
export const radiation = (b, cos) => {
  const a = beaming(THIRD_OCTAVE[b]);
  return 1 - a + a * 3 * ((1 + cos) / 2) ** 2;
};

// The live-tuned model (Amendment 8, owner-approved 2026-12-12). Per octave group three gains (dB)
// against the room sound: the first speaker's direct sound, the others', the resonances.
export const PARTS = 4;
const GROUPS = 10;
const GAINS = 3;
const GAIN_PART = [0, 1, 3];          // the part each gain scales; the room sound (part 2) is the reference
const SHAPE_PRIOR_DB = 6;             // a gain this far from 0 dB costs as much as one reading 1 dB off
const SHAPE_MAX_DB = 12;
const groupOf = (b) => (b === 0 ? 0 : Math.min(GROUPS - 1, Math.floor((b - 1) / 3)));
const GROUP_BANDS = Array.from({ length: GROUPS }, (_, g) => THIRD_OCTAVE.map((_, b) => b).filter((b) => groupOf(b) === g));

// The grid with its pattern tuned by `shape` (GROUPS × GAINS gains, dB): a view sharing everything
// else; into `out` when given.
export function shaped(grid, shape, out = null) {
  const nb = THIRD_OCTAVE.length;
  const view = out ?? { ...grid, pattern: new Float32Array(grid.pattern.length), atSensors: new Float32Array(grid.atSensors.length) };
  const gains = new Float64Array(nb * PARTS);
  for (let b = 0; b < nb; b++) {
    gains[b * PARTS + 2] = 1;
    GAIN_PART.forEach((c, j) => (gains[b * PARTS + c] = 10 ** (shape[groupOf(b) * GAINS + j] / 10)));
  }
  const sum = (src, dst, floor) => {
    for (let k = 0; k < dst.length; k++) {
      const b = k % nb;
      let v = 0;
      for (let c = 0; c < PARTS; c++) v += gains[b * PARTS + c] * src[k * PARTS + c];
      dst[k] = floor ? Math.max(SENSOR_FLOOR, v) : v;
    }
  };
  sum(grid.parts, view.pattern, false);
  sum(grid.partsAt, view.atSensors, true);
  return view;
}

// The gains that fit the sensors best (see Amendment 8): per group, a few Levenberg–Marquardt steps
// on the dB residuals with each band's level profiled out, the outlier rule applied first, a prior
// to 0 dB and a bound of ±SHAPE_MAX_DB. Fewer than three sensors heard in a group: 0 dB.
export function fitShape(grid, energies, weights) {
  const nb = THIRD_OCTAVE.length;
  const ns = grid.atSensors.length / nb;
  const shape = new Float32Array(GROUPS * GAINS);
  const base = fitBands(grid, energies, weights);
  for (let g = 0; g < GROUPS; g++) {
    const bands = GROUP_BANDS[g];
    const obs = bands.map((b) => {
      const list = [];
      for (let i = 0; i < ns; i++) {
        if (Number.isNaN(base.residualDb[i * nb + b])) continue;
        list.push([i, 10 * Math.log10(energies[i][b]), weights[i]]);
      }
      return list;
    });
    if (new Set(obs.flat().map(([i]) => i)).size < 3) continue;
    // A gain is free only where its part exists in the group.
    const has = (c) => bands.some((b) => { for (let i = 0; i < ns; i++) if (grid.partsAt[(i * nb + b) * PARTS + c] > 0) return true; return false; });
    const free = [0, 1, 2].filter((j) => has(GAIN_PART[j]));
    if (!free.length) continue;
    const residuals = (u) => {
      const out = [];
      bands.forEach((b, bi) => {
        const list = obs[bi];
        if (list.length < 2) return;
        const d = list.map(([i, dbE]) => {
          let a = grid.partsAt[(i * nb + b) * PARTS + 2];
          free.forEach((j, q) => (a += 10 ** (u[q] / 10) * grid.partsAt[(i * nb + b) * PARTS + GAIN_PART[j]]));
          return dbE - 10 * Math.log10(Math.max(SENSOR_FLOOR, a));
        });
        const sw = list.reduce((s, [, , w]) => s + w, 0);
        const S = d.reduce((s, v, k) => s + list[k][2] * v, 0) / sw;
        d.forEach((v, k) => out.push(Math.sqrt(list[k][2]) * (v - S)));
      });
      u.forEach((v) => out.push(v / SHAPE_PRIOR_DB));
      return out;
    };
    let u = free.map(() => 0);
    let r = residuals(u);
    let cost = r.reduce((s, v) => s + v * v, 0);
    let lambda = 1e-2;
    for (let it = 0; it < 30; it++) {
      // The Jacobian by forward differences (a handful of parameters).
      const J = u.map((_, q) => {
        const up = u.slice();
        up[q] += 1e-3;
        return residuals(up).map((v, k) => (v - r[k]) / 1e-3);
      });
      const m = u.length;
      const A = Array.from({ length: m }, (_, p) => Array.from({ length: m }, (_, q) =>
        J[p].reduce((s, v, k) => s + v * J[q][k], 0) * (p === q ? 1 + lambda : 1)));
      const gvec = J.map((col) => -col.reduce((s, v, k) => s + v * r[k], 0));
      const step = solve(A, gvec);
      if (!step) break;
      const next = u.map((v, q) => Math.max(-SHAPE_MAX_DB, Math.min(SHAPE_MAX_DB, v + step[q])));
      const rn = residuals(next);
      const cn = rn.reduce((s, v) => s + v * v, 0);
      if (cn < cost) {
        const done = cost - cn < 1e-9 * (1 + cost);
        u = next; r = rn; cost = cn; lambda /= 3;
        if (done) break;
      } else lambda *= 4;
    }
    free.forEach((j, q) => (shape[g * GAINS + j] = u[q]));
  }
  return shape;
}

// A small linear system by Gaussian elimination with partial pivoting; null when singular.
function solve(A, y) {
  const m = y.length;
  const M = A.map((row, i) => [...row, y[i]]);
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let i = c + 1; i < m; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let i = c + 1; i < m; i++) {
      const f = M[i][c] / M[c][c];
      for (let k = c; k <= m; k++) M[i][k] -= f * M[c][k];
    }
  }
  const x = new Array(m).fill(0);
  for (let i = m - 1; i >= 0; i--) x[i] = (M[i][m] - M[i].slice(i + 1, m).reduce((s, v, k) => s + v * x[i + 1 + k], 0)) / M[i][i];
  return x;
}

// The legend's summary over the octaves 250 Hz–4 kHz: the first speaker over the others (dB) and
// their mean direct sound over the room sound (dB).
export function shapeSummary(shape) {
  let lr = 0;
  let direct = 0;
  let n = 0;
  for (let g = 3; g <= 7; g++) {
    lr += shape[g * GAINS] - shape[g * GAINS + 1];
    direct += (shape[g * GAINS] + shape[g * GAINS + 1]) / 2;
    n++;
  }
  return { lr: lr / n, direct: direct / n };
}

// The fit of the model to the space's sensors, per band b over the sensors i with energy E_ib > 0
// (`energies[i]` null for a sensor out of the fit): the level S_b, the weighted least-squares fit
// in dB of S_b·A_ib to the readings, A_ib the model's floored factor at the sensor; each sensor's
// residual against it (dB, NaN without energy) and their RMS (NaN without any). `used`: the sensors
// that set at least one band. A band no sensor hears has no level (NaN), never −∞.
// A sensor whose reading in a band is further than this from the others' median (dB) leaves that
// band's fit: one board with a wrong gain must not bend the level and paint the room around it.
// With fewer than three sensors none can be called the odd one out.
const OUTLIER_DB = 6;

// The weighted median of [value, weight] pairs.
function weightedMedian(pairs) {
  const sorted = [...pairs].sort((a, b) => a[0] - b[0]);
  const half = sorted.reduce((a, [, w]) => a + w, 0) / 2;
  let acc = 0;
  for (const [v, w] of sorted) if ((acc += w) >= half) return v;
  return sorted.at(-1)[0];
}

export function fitBands(grid, energies, weights) {
  const nb = THIRD_OCTAVE.length;
  const ns = grid.atSensors.length / nb;
  const level = new Float64Array(nb);
  const residualDb = new Float32Array(ns * nb).fill(Number.NaN);
  const rmsDb = new Float32Array(nb);
  const heard = new Uint8Array(ns);
  const bandsHeard = new Uint8Array(ns);
  const bandsOut = new Uint8Array(ns);
  const dbA = (i, b) => 10 * Math.log10(Math.max(SENSOR_FLOOR, grid.atSensors[i * nb + b]));
  for (let b = 0; b < nb; b++) {
    // Each heard sensor's offset: its reading over the model's shape at it (dB).
    const offsets = [];
    for (let i = 0; i < ns; i++) {
      const e = energies[i]?.[b];
      if (!(e > 0) || !(weights[i] > 0)) continue;
      offsets.push([i, 10 * Math.log10(e) - dbA(i, b)]);
      bandsHeard[i]++;
    }
    const median = offsets.length >= 3 ? weightedMedian(offsets.map(([i, d]) => [d, weights[i]])) : Number.NaN;
    const kept = offsets.filter(([i, d]) => {
      const out = Math.abs(d - median) > OUTLIER_DB;
      if (out) bandsOut[i]++;
      return !out;
    });
    const sw = kept.reduce((a, [i]) => a + weights[i], 0);
    if (!sw) {
      level[b] = Number.NaN;
      rmsDb[b] = Number.NaN;
      continue;
    }
    const dbS = kept.reduce((a, [i, d]) => a + weights[i] * d, 0) / sw;
    level[b] = 10 ** (dbS / 10);
    let sq = 0;
    for (const [i, d] of kept) {
      const r = d - dbS;
      residualDb[i * nb + b] = r;
      sq += r * r;
      heard[i] = 1;
    }
    rmsDb[b] = Math.sqrt(sq / kept.length);
  }
  // A sensor is called out when it left the fit in most of the bands it was heard in.
  const outlier = Uint8Array.from(bandsHeard, (n, i) => (n && bandsOut[i] * 2 > n ? 1 : 0));
  return { level, residualDb, rmsDb, used: heard.reduce((a, v) => a + v, 0), outlier };
}

const REGIME_TRUST = { statistical: 1, blend: 0.8, modal: 0.6 };
const KERNEL_REST = 0.5;       // the kernels' sum against which a lone sensor's residual fades
const CONFIDENCE_FLOOR = 0.15; // inside the space, the model alone is still worth that much

// The residuals spread over the space, and the map's confidence, per cell and band: a Gaussian
// kernel around each sensor in the fit, k_i = exp(−(d_i/r_b)²), r_b a quarter wavelength clamped to
// 0.5 m and the space's longest side; db = Σ k_i r_ib / (Σ k_i + 0.5), which fades to 0 away from the
// sensors; confidence = Σ k_i / (Σ k_i + 0.5) times the band's regime's trust, floored at 0.15
// inside the space, 0 outside it. Into `out` ({db, confidence}) when given: a frame allocates
// nothing; the kernels themselves are worked out once per grid and sensors' places.
export function correction(grid, sensorsAt, fit, out = null) {
  const nb = THIRD_OCTAVE.length;
  const ns = sensorsAt.length;
  const n = grid.cols * grid.rows;
  const db = out?.db ?? new Float32Array(n * nb);
  const confidence = out?.confidence ?? new Float32Array(n * nb);
  const { radiusOf, nr, kernels } = kernelsOf(grid, sensorsAt);
  for (let cell = 0; cell < n; cell++) {
    if (!grid.inside[cell]) {
      for (let b = 0; b < nb; b++) db[cell * nb + b] = confidence[cell * nb + b] = 0;
      continue;
    }
    for (let b = 0; b < nb; b++) {
      const k = (cell * nr + radiusOf[b]) * ns;
      let sk = 0;
      let skr = 0;
      for (let s = 0; s < ns; s++) {
        const res = fit.residualDb[s * nb + b];
        if (Number.isNaN(res)) continue;
        sk += kernels[k + s];
        skr += kernels[k + s] * res;
      }
      db[cell * nb + b] = skr / (sk + KERNEL_REST);
      confidence[cell * nb + b] = Math.max(CONFIDENCE_FLOOR, (sk / (sk + KERNEL_REST)) * REGIME_TRUST[grid.regime[b]]);
    }
  }
  return out ?? { db, confidence };
}

// Each cell's kernel per sensor and per distinct radius (the bands above about 170 Hz share the
// 0.5 m one), kept per grid and sensors' places.
const KERNELS = new WeakMap();
const KERNEL_MAX_M = 1.5;      // a sensor's residual reaches no further: one board must not colour half the room
// A band's kernel radius: a quarter wavelength, 0.5 m at least, at most KERNEL_MAX_M and the space.
export const kernelRadius = (f, span) => Math.min(span, KERNEL_MAX_M, Math.max(0.5, C / (4 * f)));
function kernelsOf(grid, sensorsAt) {
  const key = JSON.stringify(sensorsAt);
  let byPlaces = KERNELS.get(grid);
  if (!byPlaces) KERNELS.set(grid, (byPlaces = new Map()));
  const kept = byPlaces.get(key);
  if (kept) return kept;
  const radius = THIRD_OCTAVE.map((f) => kernelRadius(f, grid.span));
  const radii = [...new Set(radius)];
  const radiusOf = Uint8Array.from(radius, (r) => radii.indexOf(r));
  const ns = sensorsAt.length;
  const nr = radii.length;
  const kernels = new Float32Array(grid.cols * grid.rows * nr * ns);
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      const cell = j * grid.cols + i;
      if (!grid.inside[cell]) continue;
      const x = grid.x0 + (i + 0.5) * grid.step;
      const y = grid.y0 + (j + 0.5) * grid.step;
      for (let s = 0; s < ns; s++) {
        const d2 = (x - sensorsAt[s][0]) ** 2 + (y - sensorsAt[s][1]) ** 2;
        radii.forEach((r, q) => (kernels[(cell * nr + q) * ns + s] = Math.exp(-d2 / (r * r))));
      }
    }
  }
  const made = { radiusOf, nr, kernels };
  byPlaces.set(key, made);
  return made;
}

// The level (dB) of every cell from the fit and its correction, the bands weighted by a map's
// weights (dB): L_b = S_b · F_b · 10^(db/10). With `relative`, against the space's mean energy. Bands
// without a level drop out; with none, every cell is NaN (no field). Into `out` when given (a frame
// allocates nothing). With `confidenceOut`, each cell's confidence on this map: its bands' confidence
// weighted by their energy there.
export function fieldLevels(grid, fit, corr, weightsDb, relative = false, out = new Float32Array(grid.cols * grid.rows),
  confidenceOut = null) {
  const nb = THIRD_OCTAVE.length;
  let sum = 0;
  let n = 0;
  for (let k = 0; k < out.length; k++) {
    let e = 0;
    let ec = 0;
    for (let b = 0; b < nb; b++) {
      const s = fit.level[b];
      if (!(s > 0)) continue;
      const eb = 10 ** ((weightsDb[b] + corr.db[k * nb + b]) / 10) * s * grid.pattern[k * nb + b];
      e += eb;
      if (confidenceOut) ec += eb * corr.confidence[k * nb + b];
    }
    out[k] = e > 0 ? 10 * Math.log10(e) : Number.NaN;
    if (confidenceOut) confidenceOut[k] = e > 0 ? ec / e : 0;
    if (grid.inside[k] && e > 0) (sum += e), n++;
  }
  if (relative && n) {
    const mean = 10 * Math.log10(sum / n);
    for (let k = 0; k < out.length; k++) out[k] -= mean;
  }
  return out;
}

// The Tone map's field: each group's level against the space's mean in that group, and the overall
// level against the space's mean (dB per cell). Into `out` when given.
export function toneLevels(grid, fit, corr, out = null) {
  const n = grid.cols * grid.rows;
  const groups = TONE_GROUPS.map((w, i) => fieldLevels(grid, fit, corr, w, true, out?.groups[i] ?? new Float32Array(n)));
  const level = fieldLevels(grid, fit, corr, SOUND.tone.weights, true, out?.level ?? new Float32Array(n));
  return { groups, level };
}

const TONE_DB = 6;          // a group this far above the others is its colour at full strength
// The Tone map's pixels: each channel 0.5 ± the group's lead over the mean of the three (±TONE_DB
// spans it), so a spot balanced like the space is grey; the whole lit by the overall level (−9 dB
// dim, +9 dB full). A group with no level counts as even.
export function paintTone(grid, tone, out = new Uint8ClampedArray(grid.cols * grid.rows * 4), confidence = null) {
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  for (let k = 0; k < tone.level.length; k++) {
    const o = k * 4;
    if (!grid.inside[k] || Number.isNaN(tone.level[k])) {
      out[o + 3] = 0;
      continue;
    }
    const g = tone.groups.map((a) => (Number.isNaN(a[k]) ? 0 : a[k]));
    const mean = (g[0] + g[1] + g[2]) / 3;
    const lit = 0.3 + 0.7 * clamp((tone.level[k] + 9) / 18);
    for (let c = 0; c < 3; c++) out[o + c] = Math.round(255 * lit * clamp(0.5 + (g[c] - mean) / (2 * TONE_DB)));
    out[o + 3] = confidence ? Math.round(255 * confidence[k]) : 255;
  }
  return out;
}

// Zones (Amendment 8, owner's ruling 2026-12-12): each spot takes its nearest fresh sensor's
// value, the edges blended, far corners faded. No speakers, no model.
const ZONE_BLEND_M = 0.35;
const ZONE_FADE_FROM_M = 2.5;
const ZONE_FADE_TO_M = 4.5;
const ZONE_FADE_MIN = 0.25;

// A space's cells and each cell's distance to each sensor (m).
export function zoneGrid(polys, sensorsAt, step = SOUND_STEP_M) {
  const all = polys.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const cols = Math.max(1, Math.ceil((Math.max(...xs) - x0) / step));
  const rows = Math.max(1, Math.ceil((Math.max(...ys) - y0) / step));
  const ns = sensorsAt.length;
  const inside = new Uint8Array(cols * rows);
  const dist = new Float32Array(cols * rows * ns);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const c = [x0 + (i + 0.5) * step, y0 + (j + 0.5) * step];
      inside[k] = polys.some((poly) => pointInPolygon(c, poly)) ? 1 : 0;
      sensorsAt.forEach((s, n) => (dist[k * ns + n] = Math.hypot(c[0] - s[0], c[1] - s[1])));
    }
  }
  return { x0, y0, cols, rows, step, inside, dist, ns };
}

// Each cell's blended value from the sensors' values (NaN: the sensor sits out) and its opacity.
// Into `out` ({value, alpha}) when given. No sensor with a value: every cell NaN.
export function zoneBlend(zg, values, out = null) {
  const n = zg.cols * zg.rows;
  const value = out?.value ?? new Float32Array(n);
  const alpha = out?.alpha ?? new Float32Array(n);
  const { ns, dist } = zg;
  for (let k = 0; k < n; k++) {
    let dmin = Infinity;
    for (let i = 0; i < ns; i++) if (!Number.isNaN(values[i]) && dist[k * ns + i] < dmin) dmin = dist[k * ns + i];
    if (!zg.inside[k] || dmin === Infinity) {
      value[k] = Number.NaN;
      alpha[k] = 0;
      continue;
    }
    let sw = 0;
    let sv = 0;
    for (let i = 0; i < ns; i++) {
      if (Number.isNaN(values[i])) continue;
      const w = Math.exp(-(dist[k * ns + i] - dmin) / ZONE_BLEND_M);
      sw += w;
      sv += w * values[i];
    }
    value[k] = sv / sw;
    const t = (dmin - ZONE_FADE_FROM_M) / (ZONE_FADE_TO_M - ZONE_FADE_FROM_M);
    alpha[k] = t <= 0 ? 1 : t >= 1 ? ZONE_FADE_MIN : 1 - t * (1 - ZONE_FADE_MIN);
  }
  return { value, alpha };
}

// Each sensor's value on a map (dB, NaN without energy): its reading weighted by the map's bands;
// with `relative`, against the median level of the sensors that have one — one sensor far off the
// others (beside a speaker, a board out of calibration) shows as its own hot or cold spot and moves
// nobody else's colour. A sensor `out` (left out by hand) has no value and no part in the median.
export function zoneValues(energies, weightsDb, relative = false, out = null) {
  const db = energies.map((x, i) => {
    if (!x || out?.[i]) return Number.NaN;
    const e = weightsDb.reduce((s, dB, b) => s + 10 ** (dB / 10) * x[b], 0);
    return e > 0 ? 10 * Math.log10(e) : Number.NaN;
  });
  if (!relative) return db;
  const heard = db.filter(Number.isFinite).sort((a, b) => a - b);
  if (!heard.length) return db;
  const m = heard.length >> 1;
  const median = heard.length % 2 ? heard[m] : (heard[m - 1] + heard[m]) / 2;
  return db.map((v) => v - median);
}

// The Tone map's per-sensor values: each group against its mean over the sensors, the level
// against the overall mean.
export function zoneTone(energies, out = null) {
  return { groups: TONE_GROUPS.map((w) => zoneValues(energies, w, true, out)), level: zoneValues(energies, ZERO, true, out) };
}

// A spectrum's ten octaves (dB): each the energy sum of its three third-octaves; NaN in silence.
export function octaveLevels(energy) {
  return OCTAVES.map((_, j) => {
    let e = 0;
    for (let b = 1 + 3 * j; b <= 3 + 3 * j; b++) e += energy?.[b] > 0 ? energy[b] : 0;
    return e > 0 ? 10 * Math.log10(e) : Number.NaN;
  });
}

// The weighted level at the sensors themselves (every factor there is 1 on average); NaN in silence.
export function sensorLevel(energy, weights) {
  const e = weights.reduce((s, dB, b) => s + 10 ** (dB / 10) * energy[b], 0);
  return e > 0 ? 10 * Math.log10(e) : Number.NaN;
}

// The fit on a map: the RMS residual (dB) of its bands, each weighted by the map's share of the
// fitted energy in it; NaN when no band has a level.
export function fitRms(fit, weightsDb) {
  let sw = 0;
  let s = 0;
  for (let b = 0; b < fit.level.length; b++) {
    const e = fit.level[b] * 10 ** (weightsDb[b] / 10);
    if (!(e > 0) || !Number.isFinite(fit.rmsDb[b])) continue;
    sw += e;
    s += e * fit.rmsDb[b] ** 2;
  }
  return sw ? Math.sqrt(s / sw) : Number.NaN;
}

// Sensor i's residual on a map (dB): its weighted reading over the model's weighted level at it,
// S_b · A_ib; NaN without a level or a reading.
export function mapResidual(grid, fit, i, energy, weightsDb) {
  const nb = THIRD_OCTAVE.length;
  let read = 0;
  let model = 0;
  for (let b = 0; b < nb; b++) {
    const s = fit.level[b];
    if (!(s > 0) || !(energy?.[b] > 0)) continue;
    const w = 10 ** (weightsDb[b] / 10);
    read += w * energy[b];
    model += w * s * Math.max(SENSOR_FLOOR, grid.atSensors[i * nb + b]);
  }
  return read > 0 && model > 0 ? 10 * Math.log10(read / model) : Number.NaN;
}

const hex = (c) => [16, 8, 0].map((s) => (parseInt(c.slice(1), 16) >> s) & 255);

// 256 RGB entries along a map's ramp.
export function lut(ramp) {
  const stops = ramp.map(hex);
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1);
    const a = Math.min(stops.length - 2, Math.floor(t));
    const f = t - a;
    for (let k = 0; k < 3; k++) out[i * 3 + k] = Math.round(stops[a][k] * (1 - f) + stops[a + 1][k] * f);
  }
  return out;
}

// RGBA pixels of the field into `out` (a new buffer without one), transparent outside the room and
// where the field has no level (NaN); with `confidence` (0…1 per cell) each pixel's alpha follows it.
export function paint(grid, levels, scale, table, out = new Uint8ClampedArray(grid.cols * grid.rows * 4), confidence = null) {
  const span = scale.hi - scale.lo;
  for (let k = 0; k < levels.length; k++) {
    const o = k * 4;
    if (!grid.inside[k] || Number.isNaN(levels[k])) {
      out[o + 3] = 0;
      continue;
    }
    const t = (levels[k] - scale.lo) / span;
    const i = Math.round((t < 0 ? 0 : t > 1 ? 1 : t) * 255) * 3;
    out[o] = table[i];
    out[o + 1] = table[i + 1];
    out[o + 2] = table[i + 2];
    out[o + 3] = confidence ? Math.round(255 * confidence[k]) : 255;
  }
  return out;
}

// Mean band energies over the sensors' readings.
export function meanEnergy(readings) {
  const nb = THIRD_OCTAVE.length;
  const out = new Float64Array(nb);
  for (const r of readings) r.bands.forEach((dB, b) => (out[b] += 10 ** (dB / 10) / readings.length));
  return out;
}

// The spaces with an audio sensor: a room, or all rooms of the open space it belongs to (`groups`,
// lists of room indices). Each: {rooms: [index], sensors}.
export function soundSpaces(polygons, groups, sensors) {
  const groupOf = new Map(groups.flatMap((g) => g.map((i) => [i, g])));
  const out = new Map();
  for (const s of sensors) {
    const i = polygons.findIndex((poly) => pointInPolygon(s.at, poly));
    if (i < 0) continue;
    const rooms = groupOf.get(i) ?? [i];
    const key = rooms.join(",");
    if (!out.has(key)) out.set(key, { rooms, sensors: [] });
    out.get(key).sensors.push(s);
  }
  return [...out.values()];
}

// A map's scale for the theme: on a dark theme the diverging maps (Room effect, Bass, Band) take
// berlin; every other map, and any map on a light theme, keeps its own. One object per map, so the
// card's colour table for it is built once.
const DARK = new Map();
export function soundScale(cls, dark) {
  const s = SOUND[cls];
  if (!dark || !s || s.ramp !== DIVERGING) return s;
  if (!DARK.has(cls)) DARK.set(cls, { ...s, ramp: BERLIN });
  return DARK.get(cls);
}
