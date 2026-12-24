// What drives the room's modes (SPEC-087, "The drive"): the boards' third-octaves shared out among
// the modes, or, when the boards send their fine complex bass (type 2, SPEC-082 Amendment 3), a fit
// of the modes to it. Pure: no DOM, so `node --test` covers it.

import { Reference, SCALE, fullAt } from "./live.js";

/**
 * Type-2 and type-3 frames from the boards' transport, one callback per grid window with every
 * board's payload (a DataView starting after the transport's 19-byte header). The floorplan card
 * wires it; without one the drive runs on thirds.
 * @typedef {{subscribe(type: 2 | 3, cb: (grid: bigint, frames: Map<string, DataView>) => void): () => void}} FrameSource
 */

export const BIN_HZ = 6000 / 4096; // bin k is k × BIN_HZ, k = 1…
const THIRDS = 31;
const SILENT_STEP_DB = 127.5;    // u8 255: at least this far below the reference, i.e. no reading
const MAX_MODES_PER_BIN = 4;
const MIN_BOARDS = 3;
const ATTACK_S = 0.03;
const MIN_DECAY_S = 0.05;        // a room with no surface has decay 0: keep the release finite
const LEAD_MIN = 0.003;
// The held lead (what the screen names and draws lines for): dynamic music hands the loudest mode
// between thirds every second, and a tone that changes that often cannot be read from the sofa.
// The lead is the most active mode: its energy over the last seconds (ACT_S), so a tone that keeps
// coming back outranks one that flares for a beat.
const ACT_S = 4;
const HOLD_S = 0.8;              // another mode must be more active than the held one this long in a row (the owner, 2026-12-13: 1.5 s felt slow) …
const HOLD_DB = 2;               // … by this much (activity is energy: 10·log10)
const HOLD_QUIET_S = 1.5;        // no mode at LEAD_MIN this long: the room is quiet, the lead lets go
const SHAPE_S = 0.8;             // the field's shape follows the amplitudes over about a second

// A mode's half-power half-width (Hz): 1.1 / T.
const halfWidth = (mode) => 1.1 / Math.max(mode.decay, MIN_DECAY_S);
const thirdCentre = (i) => 1000 * 2 ** ((i - 17) / 3);
const signOf = (v) => (v < 0 ? -1 : 1);

// The third-octave (the firmware's band table) that holds f, or −1. Edges at centre · 2^±1/6, so
// rounding on the log scale is the band.
export function thirdOf(f) {
  if (!(f > 0)) return -1;
  const i = Math.round(3 * Math.log2(f / 1000)) + 17;
  return i >= 0 && i < THIRDS ? i : -1;
}

// The type-2 payload from `offset` (its first byte); index i is bin i + 1.
/**
 * @param {DataView} view
 * @param {number} offset the payload's first byte
 * @returns {{tsf: bigint, refDb: number, mag: Float32Array, phase: Float32Array}} `mag` is dB below
 *   refDb (0.5 dB steps; 127.5, the u8 255, means no reading), not absolute; `phase` is radians.
 */
export function parseBass(view, offset) {
  const tsf = view.getBigUint64(offset, true);
  const refDb = view.getInt8(offset + 8);
  const bins = view.getUint8(offset + 9);
  const mag = new Float32Array(bins);
  const phase = new Float32Array(bins);
  for (let i = 0; i < bins; i++) {
    mag[i] = 0.5 * view.getUint8(offset + 10 + i);
    phase[i] = (view.getInt8(offset + 10 + bins + i) * 2 * Math.PI) / 256;
  }
  return { tsf, refDb, mag, phase };
}

// The decay octaves' nominal centres (Hz), as `applyDecays` keys them: SPEC-082 Amendment 3's eleven,
// 16 Hz–16 kHz, index 0 = 16 Hz, for both the type-3 index and the bands sensor's arrays.
export const DECAY_OCTAVES = [16, 31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

// The state of `sensor.<device>_reverberation_bands` (SPEC-082 Amendment 3: a text sensor, since
// ESPHome entities carry no attributes): compact JSON {"t20":[11],"edt":[11],"n":[11]}, seconds,
// null where an octave had no events. As [octave Hz, seconds]: T20 where there is one, else EDT;
// anything unreadable (unknown, unavailable, junk) gives none.
/**
 * @param {string | null | undefined} state
 * @returns {[number, number][]}
 */
export function parseReverbBands(state) {
  let doc;
  try { doc = JSON.parse(state); } catch { return []; }
  if (!doc || typeof doc !== "object") return [];
  const t20 = Array.isArray(doc.t20) ? doc.t20 : [];
  const edt = Array.isArray(doc.edt) ? doc.edt : [];
  const out = [];
  DECAY_OCTAVES.forEach((hz, i) => {
    const T = t20[i] > 0 ? t20[i] : edt[i] > 0 ? edt[i] : NaN;
    if (Number.isFinite(T)) out.push([hz, T]);
  });
  return out;
}

// The type-3 payload from `offset` (SPEC-082 Amendment 3): a decay the board saw when the music let
// go, in an octave band (index 0–10: 16 Hz–16 kHz) or a type-2 bin. EDT and T20 are seconds to
// −60 dB; T20 is 0 when the fall's range did not allow it.
/**
 * @param {DataView} view
 * @param {number} offset the payload's first byte
 * @returns {{kind: "octave" | "bin", index: number, f: number, startTsf: bigint, edt: number,
 *   t20: number, r2: number, range: number}} `f` the octave's centre or the bin's frequency (Hz)
 */
export function parseDecay(view, offset) {
  const kind = view.getUint8(offset) === 1 ? "bin" : "octave";
  const index = view.getUint8(offset + 1);
  return {
    kind, index,
    f: kind === "bin" ? index * BIN_HZ : DECAY_OCTAVES[index] ?? NaN,
    startTsf: view.getBigUint64(offset + 2, true),
    edt: view.getUint16(offset + 10, true) / 1000,
    t20: view.getUint16(offset + 12, true) / 1000,
    r2: view.getUint8(offset + 14) / 255,
    range: view.getUint8(offset + 15),
  };
}

/**
 * The room's third-octave levels from its boards' newest frames: per band the energetic mean
 * (10·log10 of the mean of 10^(dB/10)) over the boards that read it. The drive takes the room's
 * level, not one board's, and a mean of energies keeps a board in a mode's null from pulling the
 * band down by tens of dB as a mean of dB would. A NaN band is no reading and is skipped; −∞ (a band
 * the board reads as silent) counts as energy 0. Boards marked in `outliers` (left out by hand) and
 * missing frames are skipped. A band no board reads is NaN; one every board reads as silent is −∞.
 * @param {(ArrayLike<number> | null)[]} frames per board, 31 dB SPL values or null
 * @param {ArrayLike<number>} [outliers] per board, 1 to leave it out
 * @returns {Float64Array} 31 dB values
 */
export function roomThirds(frames, outliers = []) {
  const sum = new Float64Array(THIRDS), count = new Float64Array(THIRDS);
  frames.forEach((f, i) => {
    if (!f || outliers[i]) return;
    for (let b = 0; b < THIRDS; b++) {
      const v = f[b];
      if (Number.isNaN(v) || v === undefined || v === Infinity) continue;
      sum[b] += v === Number.NEGATIVE_INFINITY ? 0 : 10 ** (v / 10);
      count[b]++;
    }
  });
  return sum.map((s, b) => (count[b] ? 10 * Math.log10(s / count[b]) : NaN));
}

const thirdEdges = (b) => { const c = thirdCentre(b); return [c * 2 ** (-1 / 6), c * 2 ** (1 / 6)]; };

// Third b's share per mode (summing to 1), or null when no mode's half-power band overlaps it: by
// |couple|² × the overlap's share of the mode's band. When every overlapping mode has coupling 0
// (speakers on their nodes) by overlap alone, so the room still shows what it hears.
function thirdWeights(modes, b) {
  const [lo, hi] = thirdEdges(b);
  const overlap = new Float64Array(modes.length);
  let sumW = 0, sumO = 0;
  modes.forEach((m, j) => {
    const w = halfWidth(m);
    overlap[j] = Math.max(0, Math.min(hi, m.f + w) - Math.max(lo, m.f - w)) / (2 * w);
    sumW += m.couple * m.couple * overlap[j];
    sumO += overlap[j];
  });
  if (!(sumO > 0)) return null;
  return overlap.map((o, j) => (sumW > 0 ? (modes[j].couple ** 2 * o) / sumW : o / sumO));
}

// Each third's energy (10^(dB/10)) shared among its modes by `thirdWeights`; a third with no mode
// is dropped.
export function shareThirds(room, thirdsDb) {
  const out = new Float32Array(room.modes.length);
  for (let b = 0; b < THIRDS; b++) {
    if (!Number.isFinite(thirdsDb?.[b])) continue;
    const w = thirdWeights(room.modes, b);
    if (!w) continue;
    const e = 10 ** (thirdsDb[b] / 10);
    for (let j = 0; j < w.length; j++) out[j] += e * w[j];
  }
  return out;
}

// Under "fine", third b's energy e: the modes the fit covered (centre in the third) take the share
// of e that the fit's bins reach, in proportion to their fit energy; the modes it did not cover
// (past the last bin, or bins with fewer than 3 boards) share the rest by `thirdWeights`. Whatever
// one side cannot take goes to the other, so the third's energy is never dropped.
function shareFine(modes, third, fit, b, e, out) {
  const w = thirdWeights(modes, b);
  if (!w) return;
  let sumFit = 0, sumU = 0;
  for (let j = 0; j < modes.length; j++) {
    if (fit.covered[j] && third[j] === b) sumFit += fit.energy[j];
    else if (!fit.covered[j]) sumU += w[j];
  }
  if (!(sumFit > 0)) { for (let j = 0; j < w.length; j++) out[j] += e * w[j]; return; }
  const r = sumU > 0 ? fit.reach[b] : 1;
  for (let j = 0; j < modes.length; j++) {
    if (fit.covered[j] && third[j] === b) out[j] += (e * r * fit.energy[j]) / sumFit;
    else if (!fit.covered[j] && sumU > 0) out[j] += (e * (1 - r) * w[j]) / sumU;
  }
}

// Gaussian elimination with partial pivoting on a small dense system; `M` is overwritten.
function solveSmall(M, rhs, n) {
  const x = Float64Array.from(rhs);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]) > Math.abs(M[p * n + c])) p = r;
    if (p !== c) {
      for (let k = 0; k < n; k++) [M[c * n + k], M[p * n + k]] = [M[p * n + k], M[c * n + k]];
      [x[c], x[p]] = [x[p], x[c]];
    }
    for (let r = c + 1; r < n; r++) {
      const f = M[r * n + c] / M[c * n + c];
      for (let k = c; k < n; k++) M[r * n + k] -= f * M[c * n + k];
      x[r] -= f * x[c];
    }
  }
  for (let c = n - 1; c >= 0; c--) {
    let s = x[c];
    for (let k = c + 1; k < n; k++) s -= M[c * n + k] * x[k];
    x[c] = s / M[c * n + c];
  }
  return x;
}

// The modes fitted to one grid window's frames, bin by bin: p_b ≈ Σ a_m φ_m(b) over at most the 4
// best-coupled modes whose half-power band covers the bin, least squares with a ridge towards the
// speakers' coupling (3 boards cannot pin 4 modes alone). A mode's energy is Σ |a|² over its bins;
// its sign is a's against the speakers' drive (the bin's projection on the coupling pattern) in the
// bin where |a| is largest. `covered` marks the modes fitted in at least one bin; `reach` is the share
// of each third's band the fitted bins span. Null when fewer than 3 boards give a reading.
export function fitBass(room, frames) {
  const modes = room.modes;
  if (!modes.length) return null;
  const keys = [...frames.keys()].filter((k) => modes[0].atBoards.has(k));
  const B = keys.length;
  if (B < MIN_BOARDS) return null;
  const bins = Math.min(...keys.map((k) => frames.get(k).mag.length));
  // Board readings as re/im per [board][bin]; NaN where the board has none.
  const re = keys.map(() => new Float64Array(bins).fill(NaN));
  const im = keys.map(() => new Float64Array(bins).fill(NaN));
  const heard = new Uint8Array(B);
  keys.forEach((k, b) => {
    const { refDb, mag, phase } = frames.get(k);
    for (let i = 0; i < bins; i++) {
      if (!Number.isFinite(refDb) || !Number.isFinite(mag[i]) || !Number.isFinite(phase[i])) continue;
      if (mag[i] >= SILENT_STEP_DB) continue;
      const a = 10 ** ((refDb - mag[i]) / 20);
      re[b][i] = a * Math.cos(phase[i]);
      im[b][i] = a * Math.sin(phase[i]);
      heard[b] = 1;
    }
  });
  if (heard.reduce((s, v) => s + v, 0) < MIN_BOARDS) return null;

  const energy = new Float32Array(modes.length);
  const sign = Int8Array.from(modes, (m) => signOf(m.couple));
  const best = new Float64Array(modes.length);
  const covered = new Uint8Array(modes.length);
  const reach = new Float32Array(THIRDS);
  const phiAt = modes.map((m) => keys.map((k) => m.atBoards.get(k)));
  let resid = 0, total = 0, fitted = 0;
  for (let i = 0; i < bins; i++) {
    const f = (i + 1) * BIN_HZ;
    const rows = [];
    for (let b = 0; b < B; b++) if (Number.isFinite(re[b][i])) rows.push(b);
    if (rows.length < MIN_BOARDS) continue;
    const cand = [];
    modes.forEach((m, j) => { if (Math.abs(f - m.f) <= halfWidth(m)) cand.push(j); });
    if (!cand.length) continue;
    cand.sort((x, y) => Math.abs(modes[y].couple) - Math.abs(modes[x].couple));
    const ms = cand.slice(0, MAX_MODES_PER_BIN);
    const M = ms.length;
    // Normal equations: A is real (the shapes), p complex, so re and im solve with one matrix.
    const G = new Float64Array(M * M);
    const atr = new Float64Array(M), ati = new Float64Array(M);
    for (let u = 0; u < M; u++) {
      const pu = phiAt[ms[u]];
      for (const b of rows) { atr[u] += pu[b] * re[b][i]; ati[u] += pu[b] * im[b][i]; }
      for (let w = 0; w < M; w++) {
        const pw = phiAt[ms[w]];
        let s = 0;
        for (const b of rows) s += pu[b] * pw[b];
        G[u * M + w] = s;
      }
    }
    let trace = 0;
    for (let u = 0; u < M; u++) trace += G[u * M + u];
    if (!(trace > 0)) continue;
    const lambda = (0.1 * trace) / M;
    // The prior: the coupling pattern scaled to the bin, s = ⟨v, p⟩ / ⟨v, v⟩ with v = A·couple.
    let vv = 0, sr = 0, si = 0;
    for (const b of rows) {
      let v = 0;
      for (let u = 0; u < M; u++) v += phiAt[ms[u]][b] * modes[ms[u]].couple;
      vv += v * v; sr += v * re[b][i]; si += v * im[b][i];
    }
    if (vv > 0) { sr /= vv; si /= vv; } else { sr = 0; si = 0; }
    for (let u = 0; u < M; u++) {
      G[u * M + u] += lambda;
      atr[u] += lambda * modes[ms[u]].couple * sr;
      ati[u] += lambda * modes[ms[u]].couple * si;
    }
    const ar = solveSmall(G.slice(), atr, M);
    const ai = solveSmall(G, ati, M);
    // The drive's phase in this bin; without coupling the strongest mode's own.
    let refR = sr, refI = si;
    if (!(refR || refI)) {
      let top = 0;
      for (let u = 1; u < M; u++) if (ar[u] ** 2 + ai[u] ** 2 > ar[top] ** 2 + ai[top] ** 2) top = u;
      refR = ar[top]; refI = ai[top];
    }
    for (let u = 0; u < M; u++) {
      const j = ms[u];
      const e = ar[u] ** 2 + ai[u] ** 2;
      energy[j] += e;
      if (e > best[j]) { best[j] = e; sign[j] = signOf(ar[u] * refR + ai[u] * refI); }
    }
    for (const b of rows) {
      let pr = 0, pi = 0;
      for (let u = 0; u < M; u++) { pr += phiAt[ms[u]][b] * ar[u]; pi += phiAt[ms[u]][b] * ai[u]; }
      resid += (re[b][i] - pr) ** 2 + (im[b][i] - pi) ** 2;
      total += re[b][i] ** 2 + im[b][i] ** 2;
    }
    fitted++;
    for (const j of ms) covered[j] = 1;
    // Each fitted bin stands for ±half a bin of the third it falls in.
    for (let b = 0; b < THIRDS; b++) {
      const [lo, hi] = thirdEdges(b);
      reach[b] += Math.max(0, Math.min(hi, f + BIN_HZ / 2) - Math.max(lo, f - BIN_HZ / 2)) / (hi - lo);
    }
  }
  if (!fitted) return null;
  return { energy, sign, residual: total > 0 ? resid / total : 0, covered, reach: reach.map((r) => Math.min(1, r)) };
}

// The modes' shown amplitudes. Which mode plays comes from the fit (683 ms windows) or the thirds'
// shares; how loud comes from each third's fast level, so a kick lifts the field at once. A mode
// rises in 30 ms and falls −60 dB in its decay time, never held, so a fit's amplitude is gone one
// decay time after the fit stops. `amp` is 0..1 against the room's loudest mode, followed slowly
// (8 s) and full 8 dB over it, as the Live map scales its dots.
export class ModeDrive {
  constructor(room) {
    this.room = room;
    const n = room.modes.length;
    this.p = new Float64Array(n); // pressure, √(energy) in SPL units
    this.third = Int8Array.from(room.modes, (m) => thirdOf(m.f));
    this.ref = new Reference(SCALE.tau, SCALE.floor);
    this.shape = new Float32Array(n);
    this.activity = new Float32Array(n);
    this.held = -1;
    this.prevHeld = -1;
    this.since = 0;
    this.beaten = 0;
    this.quiet = 0;
  }

  // The held lead after this update: the most active mode, moved only after another has been more
  // active for HOLD_S; `lead` (the loudest now) only says whether the room is quiet.
  _hold(lead, act, dtS) {
    this.since += dtS;
    const switchTo = (j) => { this.prevHeld = this.held; this.held = j; this.since = 0; this.beaten = 0; this.quiet = 0; };
    let top = -1;
    for (let j = 0; j < act.length; j++) if (top < 0 || act[j] > act[top]) top = j;
    if (this.held < 0) {
      if (lead >= 0) switchTo(act[top] > 0 ? top : lead);
      return;
    }
    const a = act[this.held];
    // Quiet is the whole room: a held tone that faded while another plays is beaten, not quiet.
    this.quiet = lead < 0 ? this.quiet + dtS : 0;
    // A silence this long ends a piece: the next one's activity starts afresh.
    if (this.quiet >= HOLD_QUIET_S) { this.activity.fill(0); switchTo(lead); return; }
    const beaten = top >= 0 && top !== this.held && act[top] >= a * 10 ** (HOLD_DB / 10);
    this.beaten = beaten ? this.beaten + dtS : 0;
    if (this.beaten >= HOLD_S) switchTo(top);
  }

  update(dtS, { thirds, fastThirds, fit } = {}) {
    const modes = this.room.modes;
    const n = modes.length;
    const level = new Float32Array(THIRDS).fill(NaN);
    for (let b = 0; b < THIRDS; b++) {
      level[b] = Number.isFinite(fastThirds?.[b]) ? fastThirds[b] : Number.isFinite(thirds?.[b]) ? thirds[b] : NaN;
    }
    let target;
    const sign = Int8Array.from(modes, (m) => signOf(m.couple));
    const source = fit ? "fine" : "thirds";
    if (fit) {
      target = new Float32Array(n);
      for (let b = 0; b < THIRDS; b++) {
        if (Number.isFinite(level[b])) shareFine(modes, this.third, fit, b, 10 ** (level[b] / 10), target);
      }
      sign.set(fit.sign);
    } else {
      target = shareThirds(this.room, level);
    }
    const attack = 1 - Math.exp(-dtS / ATTACK_S);
    let loudest = 0;
    for (let j = 0; j < n; j++) {
      const t = Math.sqrt(target[j]);
      const p = this.p[j];
      this.p[j] = t > p ? p + (t - p) * attack : Math.max(t, p * Math.exp((-6.9 * dtS) / Math.max(modes[j].decay, MIN_DECAY_S)));
      loudest = Math.max(loudest, this.p[j]);
    }
    // Only a reading moves the reference: with no input it holds, so a release is shown as it is.
    const any = fit || level.some(Number.isFinite);
    const ref = any ? this.ref.push(20 * Math.log10(loudest), dtS) : this.ref.db ?? this.ref.floor;
    const full = 10 ** (fullAt("dots", ref) / 20);
    const amp = new Float32Array(n);
    let lead = -1;
    for (let j = 0; j < n; j++) {
      amp[j] = Math.min(1, this.p[j] / full);
      if (amp[j] >= LEAD_MIN && (lead < 0 || amp[j] > amp[lead])) lead = j;
    }
    const k = 1 - Math.exp(-dtS / SHAPE_S);
    const ka = 1 - Math.exp(-dtS / ACT_S);
    for (let j = 0; j < n; j++) {
      this.shape[j] += (amp[j] - this.shape[j]) * k;
      this.activity[j] += (amp[j] * amp[j] - this.activity[j]) * ka;
    }
    this._hold(lead, this.activity, dtS);
    // `lead` the loudest mode now; `held` the one a screen shows (moves rarely), `prevHeld` the one before
    // it and `since` seconds since it moved, for a crossfade; `shape` the amplitudes eased over SHAPE_S,
    // for the field's shape while `amp` gives its loudness; `activity` each mode's energy (amp²) over the
    // last ACT_S, for a list of the most active modes.
    // `loudDb` the loudest mode's own level (dB SPL): `amp` follows a running reference, so it is full
    // in a quiet room too; a screen that must stay dark for quiet music reads this.
    return { amp, lead, source, sign, loudDb: loudest > 0 ? 20 * Math.log10(loudest) : -Infinity, shape: this.shape.slice(), activity: this.activity.slice(), held: this.held, prevHeld: this.prevHeld, since: this.since };
  }
}

const ACTIVE_MAX = 4;
const ACTIVE_FLOOR = 0.05;       // an entry under 5 % of the top's activity (−13 dB) is not listed

/**
 * The most active modes for a panel's list, the top first, at most 4: with the fine fit each mode
 * (`mode` its index); with thirds only each third (`mode` null), since a third cannot tell its modes
 * apart. `share` is the entry's activity against the top's (1 for the top).
 * @returns {{mode: number|null, third: number, activity: number, share: number}[]}
 */
export function mostActive(room, activity, source) {
  const modes = room.modes ?? [];
  let entries;
  if (source === "fine") {
    entries = modes.map((m, j) => ({ mode: j, third: thirdOf(m.f), activity: activity[j] || 0 }));
  } else {
    const per = new Map();
    modes.forEach((m, j) => { const b = thirdOf(m.f); per.set(b, (per.get(b) ?? 0) + (activity[j] || 0)); });
    entries = [...per].map(([third, a]) => ({ mode: null, third, activity: a }));
  }
  entries.sort((a, b) => b.activity - a.activity);
  const top = entries[0]?.activity ?? 0;
  if (!(top > 0)) return [];
  return entries.filter((e) => e.activity >= ACTIVE_FLOOR * top).slice(0, ACTIVE_MAX).map((e) => ({ ...e, share: e.activity / top }));
}

/**
 * The list's entries (mostActive) as groups of modes for the plan (relief's places): a fine entry is
 * its mode, a third every mode in it; `lead` where the held lead is (its mode with the fine fit, its
 * third without), as the panel marks it.
 * @returns {{modes: number[], share: number, lead: boolean}[]}
 */
export function placeGroups(room, top, held) {
  const modes = room.modes ?? [];
  const lead = held >= 0 && held < modes.length ? held : -1;
  const out = (top ?? []).map((e) => {
    const js = e.mode != null ? [e.mode] : modes.flatMap((m, j) => (thirdOf(m.f) === e.third ? [j] : []));
    const isLead = lead >= 0 && (e.mode != null ? e.mode === lead : thirdOf(modes[lead].f) === e.third);
    return { modes: js, share: e.share, lead: isLead };
  });
  // The plan draws the lead (the panel's title) even when it has fallen off the list: its own mode.
  if (lead >= 0 && !out.some((g) => g.lead)) out.push({ modes: [lead], share: 0, lead: true });
  return out;
}

/**
 * Each mode's activity for the panel's ticks: its own with the fine fit; with thirds only its third's
 * total, as the list counts it (a third cannot tell its modes apart, and split among many modes a busy
 * third would stand short while a lone low mode stood tall).
 * @returns {Float32Array}
 */
export function tickActivity(room, activity, source) {
  const modes = room.modes ?? [];
  if (source === "fine") return Float32Array.from(modes, (_, j) => activity[j] || 0);
  const per = new Map();
  modes.forEach((m, j) => { const b = thirdOf(m.f); per.set(b, (per.get(b) ?? 0) + (activity[j] || 0)); });
  return Float32Array.from(modes, (m) => per.get(thirdOf(m.f)));
}

// ---- SPEC-090: the model's room curve between two boards ---------------------------------------------
// The modal sum of the pressure the speakers make at a point: p(x, f) = Σ_m φ_m(x) · couple_m / Λ_m ·
// 1 / (f_m² − f² + j·f·Δf_m), with Δf_m = 2.2 / T60 (the half-power width: 2 × halfWidth) and Λ_m the
// mode's mean square over the room (its norm; ¼ for a box's tangential mode). The uniform pressure
// (f_m = 0, the room as a whole, below the first mode) is one more term with φ = 1 and Λ = 1, damped as
// the lowest mode. A note's level is the power over five points across its semitone, so a lone sharp
// peak between bins does not swing it.
const NOTE_POINTS = 5;

// Each mode's norm: its 2D shape's mean square over the cells, halved for a mode across the height
// (cos² averages ½). A mode may carry its own `norm` (a hand-made room); without shapes it is 1.
const NORMS = new WeakMap();
function modeNorms(room) {
  let out = NORMS.get(room);
  if (out) return out;
  const mean2d = (room.shapes2d ?? []).map((s) => {
    const v = s?.shape;
    if (!v?.length) return 1;
    let sum = 0;
    for (let k = 0; k < v.length; k++) sum += v[k] * v[k];
    return sum / v.length || 1;
  });
  out = Float64Array.from(room.modes, (m) => {
    if (Number.isFinite(m.norm) && m.norm > 0) return m.norm;
    const plan = m.n2d >= 0 ? mean2d[m.n2d] ?? 1 : 1;
    return plan * (m.nz ? 0.5 : 1);
  });
  NORMS.set(room, out);
  return out;
}

/** The complex pressure the speakers drive at board `key` at f (Hz), up to one common factor. */
export function modalPressure(room, key, f) {
  const modes = room.modes ?? [];
  const norms = modeNorms(room);
  let re = 0, im = 0;
  const add = (phi, drive, norm, fm, decay) => {
    const a = fm * fm - f * f, b = (f * 2.2) / Math.max(decay, MIN_DECAY_S), d = a * a + b * b;
    if (!(d > 0)) return;
    const w = (phi * drive) / norm;
    re += (w * a) / d;
    im -= (w * b) / d;
  };
  modes.forEach((m, j) => {
    const phi = m.atBoards.get(key);
    if (Number.isFinite(phi)) add(phi, m.couple, norms[j], m.f, m.decay);
  });
  add(1, 1, 1, 0, modes[0]?.decay ?? MIN_DECAY_S);
  return { re, im };
}

/**
 * The model's room curve: per note, the level at `boardKey` against the level at `refKey` in dB
 * (|p_board / p_ref|, the power over the note's semitone), as the analysis measures it from the
 * music. Null when the room has no modes or does not know either board.
 * @returns {number[] | null}
 */
export function transferDb(room, refKey, boardKey, notesHz) {
  const modes = room?.modes ?? [];
  if (!modes.length || !modes[0].atBoards?.has(refKey) || !modes[0].atBoards.has(boardKey) || !Array.isArray(notesHz)) return null;
  return notesHz.map((hz) => {
    if (!(hz > 0)) return null;
    let pb = 0, pr = 0;
    for (let k = 0; k < NOTE_POINTS; k++) {
      const f = hz * 2 ** ((k / (NOTE_POINTS - 1) - 0.5) / 12);
      const b = modalPressure(room, boardKey, f), r = modalPressure(room, refKey, f);
      pb += b.re ** 2 + b.im ** 2;
      pr += r.re ** 2 + r.im ** 2;
    }
    return pb > 0 && pr > 0 ? 10 * Math.log10(pb / pr) : null;
  });
}
