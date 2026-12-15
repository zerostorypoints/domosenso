// The Spectrum view's arithmetic (SPEC-089 §3): one board's type-1 third-octave bands, or the room's
// (SPEC-093), painted into a wheel of sectors in the bar's time, with four bars of memory, each ring
// against its own loudest of the last 10 s. No DOM: the view (media-screen-views.js) draws it.

export const BANDS = 31;                // third octaves, 20 Hz (band 0) to 20 kHz (band 30)
export const SECTORS = 64;              // four per grid step
export const HOP_MS = 2048 / 48;        // one type-1 frame per 2 048 samples at 48 kHz (SPEC-084 §1)
export const WINDOW_MS = 4096 / 48;     // the frame's analysis window ends at its grid
export const FREE_TURN_MS = 2000;       // without a beat: one turn per 2 s (a 120 BPM bar; inference)
export const MEMORY_BARS = 4;           // a sector falls to a quarter over four turns
export const SCALE_MS = 10000;          // each ring's top: its 95th percentile over 10 s
export const RANGE_DB = 18;             // and 18 dB under it is nothing (Amendment 1: 30 dB lit nearly every cell)
export const MAX_GAP = 0.25;            // a gap over a quarter turn (a pause, a new lock) is not filled
export const QUIET_DB = 35;             // LAeq under this for 3 s: too quiet to draw (SPEC-089 §4)
export const QUIET_MS = 3000;
export const RADAR_FLOOR = 0.15;        // a cell the hand is about to paint again keeps this much (Amendment 1)

/** The band group of a third octave, the Rhythm rows' split: 0 bass 20-125 Hz (bands 0-8), 1 middle
 * 160 Hz-3.15 kHz (9-21), 2 treble 4-20 kHz (22-30). */
export const groupOf = (band) => (band <= 8 ? 0 : band <= 21 ? 1 : 2);

/** Each band's running top: the 95th percentile of the last 10 s of its levels, refreshed once a second. */
export class BandScale {
  constructor() { this.rows = []; this.top = null; this.at = -Infinity; }
  add(db, now) {
    this.rows.push({ at: now, db: Float32Array.from(db) });
    while (this.rows.length && this.rows[0].at < now - SCALE_MS) this.rows.shift();
    if (now - this.at >= 1000 || !this.top) this._refresh(now);
  }
  _refresh(now) {
    this.at = now;
    const top = new Float32Array(BANDS), col = new Float32Array(this.rows.length);
    for (let b = 0; b < BANDS; b++) {
      for (let i = 0; i < this.rows.length; i++) col[i] = this.rows[i].db[b];
      col.sort();
      top[b] = col[Math.min(col.length - 1, Math.floor(0.95 * col.length))];
    }
    this.top = top;
  }
  /** 0..1 for a band's level: 18 dB under its top is 0, the top 1, squared (the grid's contrast rule). */
  level(band, db) {
    if (!this.top || !Number.isFinite(db) || db <= -127) return 0;
    const v = Math.max(0, Math.min(1, (db - (this.top[band] - RANGE_DB)) / RANGE_DB));
    return v * v;
  }
}

/** The bar's phase at performance time t: the rhythm's (lib/rhythm.js barPhase) or the free turn. */
export const freePhase = (t) => ((t / FREE_TURN_MS) % 1 + 1) % 1;

/** The wheel's cells: SECTORS × BANDS values 0..1, sector-major. */
export class SpectrumRing {
  constructor() {
    this.cells = new Float32Array(SECTORS * BANDS);
    this.scale = new BandScale();
    this.seen = new Set();
    this.lastEnd = null;   // the phase the last painted frame ended on
    this.at = null;        // the time the decay was last applied
  }

  /** One frame ({grid, ageMs, bands: 31 dBFS, or the room's dB SPL with `floor` flags}) first seen at
   * `now`; a frame already taken is skipped.
   * `phaseOf(t)` places a time in the turn; `turnMs` is the turn's length (the bar, or the free turn). */
  feed(mac, msg, now, phaseOf, turnMs) {
    if (!msg?.bands || msg.bands.length < BANDS) return false;
    const key = `${mac}|${msg.grid}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > 64) this.seen = new Set([...this.seen].slice(-32));
    // SPEC-093: a band at the room's floor paints nothing and stays out of its ring's scale
    const floor = msg.floor ?? null;
    const heard = Float32Array.from(msg.bands, (db, b) => (floor?.[b] || !Number.isFinite(db) ? -127.5 : db));
    this.scale.add(heard, now);
    // the window's middle hop, so the paint sits where the sound was, not where its frame ended
    const end = now - Math.max(msg.ageMs ?? 0, 0) - (WINDOW_MS - HOP_MS) / 2;
    const p1 = phaseOf(end), p0 = phaseOf(end - HOP_MS);
    // a skipped frame (a slow screen) leaves sectors behind: this frame fills from where the last ended
    let from = p0;
    if (this.lastEnd !== null) {
      const gap = ((p0 - this.lastEnd) % 1 + 1) % 1;
      if (gap > 0 && gap <= MAX_GAP) from = this.lastEnd;
    }
    this.lastEnd = p1;
    const v = new Float32Array(BANDS);
    for (let b = 0; b < BANDS; b++) v[b] = this.scale.level(b, heard[b]);
    this.paint(from, p1, v);
    return true;
  }

  /** The value v (BANDS) into the sectors from phase a to phase b (round the turn). The newest turn
   * replaces the last (Amendment 1: with the four bars' maximum every cell stayed lit and a change did
   * not show); the radar fade (radarFade) shows the last turn faintly ahead of the hand. */
  paint(a, b, v) {
    const first = Math.floor(a * SECTORS) % SECTORS, last = Math.floor(b * SECTORS) % SECTORS;
    const count = ((last - first) % SECTORS + SECTORS) % SECTORS + 1;
    for (let i = 0; i < count; i++) {
      const s = ((first + i) % SECTORS + SECTORS) % SECTORS, o = s * BANDS;
      for (let k = 0; k < BANDS; k++) this.cells[o + k] = v[k];
    }
  }

  /** Every cell fades to a quarter over MEMORY_BARS turns of turnMs. */
  decay(now, turnMs) {
    if (this.at === null || now < this.at) { this.at = now; return; }
    const dt = now - this.at; this.at = now;
    if (!(turnMs > 0) || dt <= 0) return;
    const k = Math.pow(0.25, dt / (MEMORY_BARS * turnMs));
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = this.cells[i] < 0.004 ? 0 : this.cells[i] * k;
  }

  clear() { this.cells.fill(0); this.lastEnd = null; }
  /** A new source (SPEC-093): its levels are on another scale; the cells stay and fade. */
  rescale() { this.scale = new BandScale(); this.seen.clear(); }
  get(sector, band) { return this.cells[sector * BANDS + band]; }
}

/** The radar (Amendment 1, the owner: "the wheel could darken after the radar passes"): a sector's
 * strength by how far it lies behind the hand, full just painted, RADAR_FLOOR just before the hand
 * paints it again. Without a hand (reduced motion) every sector is full. */
export function radarFade(sector, hand) {
  if (hand === null || hand === undefined) return 1;
  const behind = ((hand - (sector + 0.5) / SECTORS) % 1 + 1) % 1;
  return RADAR_FLOOR + (1 - RADAR_FLOOR) * (1 - behind) ** 2;
}

/** The board the wheel follows: the one it has while that board's type 1 is live (no hopping), else the
 * tracker's, else the first live one of `macs`. */
// Amendment 7: the owner saw the wheel "reset now and then": a board's frame older than 150 ms for a
// moment made the view jump to another board (other levels, other scales). The current board is kept
// through a gap of up to HOLD_BOARD_MS; only a longer silence moves the view to another board.
export const HOLD_BOARD_MS = 2000;

export function spectrumBoard(feed, current, r, macs, now = 0, lastLiveAt = -Infinity) {
  const live = (mac) => { try { return !!feed?.latest?.(mac, 1); } catch { return false; } };
  if (current && (live(current) || now - lastLiveAt < HOLD_BOARD_MS)) return current;
  if (r?.boardMac && live(r.boardMac)) return r.boardMac;
  return macs.find((m) => m && live(m)) ?? null;
}

/** LAeq (dB SPL) from a type-4 payload (SPEC-082 Amendment 3: i16 dB × 10 first), or null. */
export function laeqOf(msg) {
  const b = msg?.body;
  if (!b || b.byteLength < 2) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength).getInt16(0, true);
  return v === -32768 ? null : v / 10;
}

/** Too quiet: every LAeq seen in the last 3 s under 35 dB, and at least one seen. A board's type 4
 * comes once a second and stays fresh only 150 ms in the feed, so the view keeps what it saw. */
export class QuietWatch {
  constructor() { this.loudAt = -Infinity; this.seenAt = -Infinity; this.lastGrid = null; this.db = null; }
  note(msg, now) {
    const db = laeqOf(msg);
    if (db === null || msg.grid === this.lastGrid) return this;
    this.lastGrid = msg.grid; this.seenAt = now; this.db = db;
    if (db >= QUIET_DB) this.loudAt = now;
    return this;
  }
  quiet(now) { return now - this.seenAt <= QUIET_MS + 1500 && now - this.loudAt > QUIET_MS; }
  /** The newest LAeq (dB SPL), or null when none came for 3 s (Amendment 1: the level beside the tempo). */
  level(now) { return now - this.seenAt <= QUIET_MS ? this.db : null; }
}

/** A lookup from each pixel of a D × D wheel to its cell (sector × BANDS + band), −1 outside the rings:
 * bands from the hole (radius `hole`) to `outer`, three groups `gap` apart, sector 0 at the top, clockwise. */
export function wheelMap(D, hole, outer, gap) {
  const map = new Int16Array(D * D).fill(-1), c = D / 2;
  const width = (outer - hole - 2 * gap) / BANDS;
  for (let y = 0; y < D; y++) {
    for (let x = 0; x < D; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, r = Math.hypot(dx, dy);
      if (r < hole || r >= outer) continue;
      let rr = r - hole, band = -1;
      for (let g = 0; g < 3; g++) {
        const n = g === 0 ? 9 : g === 1 ? 13 : 9, first = g === 0 ? 0 : g === 1 ? 9 : 22, w = n * width;
        if (rr < w) { band = first + Math.floor(rr / width); break; }
        rr -= w;
        if (rr < gap) break;
        rr -= gap;
      }
      if (band < 0 || band >= BANDS) continue;
      const phase = ((Math.atan2(dy, dx) + Math.PI / 2) / (2 * Math.PI) % 1 + 1) % 1;
      map[y * D + x] = Math.floor(phase * SECTORS) % SECTORS * BANDS + band;
    }
  }
  return map;
}

// ---- Amendment 2: the wheel as a radial spectrum (the owner's pick from sketch A) -----------------
// 31 bars round the wheel, bass at the top going clockwise, each as long as its band is loud, with a peak
// mark that holds and falls. The radar of Amendment 1 was "a little annoying"; the painted look stays in
// the code. Amendment 2 drew every band on one scale (the spectrum's shape: bass long, treble short);
// SPEC-093 B1 scales each group on its own (groupTops), because at quiet listening one 30 dB window lost
// the treble.

// Amendment 4 ("bigger jumps"): 30 dB range, and 40 % of the length from the band's own level, so a
// band that rises above its last 10 s jumps out even when it is not the loudest
// SPEC-093 B1: the group's 10 s top (the loudest of its bands' tops) is full length, 30 dB under it nothing
export const BARS_RANGE_DB = 30;
// the owner on Amendment 3: "the bars do not move with the bass enough": most of the length is the pulse,
// how far the band is above its own last ~0.6 s; a kick that lifts the bass 8 dB fills the bar, between
// kicks it sinks to the shape's part (the 10 s scales are too slow to follow a beat)
export const SHAPE_SHARE = 0.4;         // the length's part on the group's scale (B1; Amendment 4: the common one)
export const PULSE_DB = 8;              // this far over the short average: the pulse part is full
export const PULSE_BIAS_DB = 2;         // a steady band keeps a little pulse (2 of 8 dB)
export const SLOW_MS = 600;             // the short average's time constant
export const RISE_MS = 15;              // a bar rises in about this long
export const FALL_MS = 120;             // and falls in about this long
export const PEAK_HOLD_MS = 1200;       // a peak mark holds this long
export const PEAK_FALL = 0.6;           // then falls this share of the full length a second
export const STALE_MS = 700;            // no frame for this long: the bars fall to nothing (Amendment 7: was 300)

/** Each band group's 10 s top (SPEC-093 B1, the Rhythm rows' split by groupOf): the loudest of its
 * bands' running tops; null for a group with no band heard (every top silent or unknown). */
export function groupTops(top) {
  const out = [null, null, null];
  if (!top) return out;
  for (let b = 0; b < BANDS; b++) {
    const v = top[b], g = groupOf(b);
    if (Number.isFinite(v) && v > -127 && (out[g] === null || v > out[g])) out[g] = v;
  }
  return out;
}

/** The bars' levels 0..1 and their peak marks, from type-1 frames of one board or from the room's
 * frames (SPEC-093: dB SPL with a floor flag per band; a band at the floor draws nothing). */
export class SpectrumBars {
  constructor() {
    this.reset();
  }
  /** Start the scales again: a new source (SPEC-093, the room's dB SPL against a board's dBFS) does not
   * share the old one's tops. The bars shown fall from where they are. */
  reset() {
    this.scale = new BandScale();
    if (!this.target) {
      this.target = new Float32Array(BANDS); this.shown = new Float32Array(BANDS);
      // Amendment 3: each band against its own 10 s top (the painted wheel's scale), the bar's strength:
      // a band louder than it was lately is bright, one that only holds is dim, as the grid's cells
      this.relTarget = new Float32Array(BANDS); this.rel = new Float32Array(BANDS);
      this.peak = new Float32Array(BANDS); this.peakAt = new Float64Array(BANDS).fill(-Infinity);
      this.at = null;
    }
    this.slow = new Float32Array(BANDS).fill(NaN); this.pulse = new Float32Array(BANDS);
    this.floor = new Uint8Array(BANDS);
    this.lastGrid = null; this.frameAt = -Infinity;
  }
  /** A frame ({grid, bands, floor?}) first seen at `now`; the same frame again is skipped. `floor`
   * (SPEC-093, the room's): 31 flags, a band at the microphones' floor, drawn empty and kept out of the
   * scales (its level is the microphones' own noise, not music). */
  feed(msg, now) {
    if (!msg?.bands || msg.bands.length < BANDS || msg.grid === this.lastGrid) return false;
    const gap = Number.isFinite(this.frameAt) ? Math.min(1000, now - this.frameAt) : 0;
    const k = 1 - Math.exp(-gap / SLOW_MS);
    this.lastGrid = msg.grid; this.frameAt = now;
    const floor = msg.floor ?? null;
    const heard = Float32Array.from(msg.bands, (db, b) => (floor?.[b] || !Number.isFinite(db) ? -127.5 : db));
    this.scale.add(heard, now);
    const tops = groupTops(this.scale.top);
    for (let b = 0; b < BANDS; b++) {
      const db = heard[b], top = tops[groupOf(b)];
      this.floor[b] = floor?.[b] ? 1 : 0;
      const silent = db <= -127 || top === null;
      if (!silent && Number.isNaN(this.slow[b])) this.slow[b] = db;
      const pulse = silent ? 0 : Math.max(0, Math.min(1, (db - this.slow[b] + PULSE_BIAS_DB) / PULSE_DB));
      if (!silent) this.slow[b] += k * (db - this.slow[b]);
      this.pulse[b] = pulse;
      this.relTarget[b] = Math.max(this.scale.level(b, db), pulse);
      // B1: against the group's top, not the loudest band's; the pulse part as before
      const own = silent ? 0 : Math.max(0, Math.min(1, (db - (top - BARS_RANGE_DB)) / BARS_RANGE_DB));
      this.target[b] = own <= 0 ? 0 : SHAPE_SHARE * own + (1 - SHAPE_SHARE) * pulse;
    }
    return true;
  }
  /** Move the bars and the peaks to `now`. */
  step(now) {
    const dt = this.at === null ? 0 : Math.max(0, now - this.at); this.at = now;
    if (now - this.frameAt > STALE_MS) { this.target.fill(0); this.relTarget.fill(0); }
    const up = 1 - Math.exp(-dt / RISE_MS), down = 1 - Math.exp(-dt / FALL_MS);
    for (let b = 0; b < BANDS; b++) {
      // SPEC-093: a band at the microphones' floor draws nothing, no peak mark either
      if (this.floor[b]) { this.shown[b] = 0; this.rel[b] = 0; this.peak[b] = 0; continue; }
      const t = this.target[b], v = this.shown[b];
      this.shown[b] = v + (t > v ? up : down) * (t - v);
      const rt = this.relTarget[b], rv = this.rel[b];
      this.rel[b] = rv + (rt > rv ? up : down) * (rt - rv);
      if (this.shown[b] >= this.peak[b]) { this.peak[b] = this.shown[b]; this.peakAt[b] = now; }
      else if (now - this.peakAt[b] > PEAK_HOLD_MS) this.peak[b] = Math.max(this.shown[b], this.peak[b] - PEAK_FALL * dt / 1000);
    }
    return this;
  }
}

/** A bar's strength (alpha) from its band's own level: the grid's cell rule, 0.25 + 0.75 × v. */
export const barAlpha = (rel) => 0.25 + 0.75 * Math.max(0, Math.min(1, rel));

/** Grain for the painted trail: a stable 0..1 value per (band, block, frame) (Amendment 3). */
export function grain(b, k, n) {
  let h = (b * 374761393 + k * 668265263 + n * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The angle of band b's bar, in turns from the top, clockwise: bass first. */
export const barTurn = (b) => (b + 0.5) / BANDS;

// ---- Amendment 6: the bars painted as the spectrogram wheel was ----------------------------------------
// The owner: the brush bars are "not the effect the wheel had". The painted wheel's look was a mosaic of
// small cells, each with its own alpha, that keep what the sound painted and fade. Here each bar is
// SUB columns × RAD rings of cells: the bar's current length lights its cells at its strength, a cell
// above it keeps its last value and fades, so a falling bar leaves a fading mosaic behind it; a fixed
// grain per cell gives the uneven, painted surface.

export const PAINT_SUB = 3;             // cell columns across a bar
export const PAINT_RAD = 16;            // cell rings along a bar
export const PAINT_FADE_MS = 900;       // a painted cell fades to a third in this long

export class BarPaint {
  constructor(sub = PAINT_SUB, rad = PAINT_RAD) {
    this.sub = sub; this.rad = rad;
    this.cells = new Float32Array(BANDS * sub * rad);
    this.grain = Float32Array.from(this.cells, (_, i) => 0.72 + 0.28 * grain(i % BANDS, (i / BANDS) | 0, 3));
    this.at = null;
  }
  /** Fade the cells by the time since the last call, then paint every bar's length at its strength. */
  update(bars, now) {
    const dt = this.at === null ? 0 : Math.max(0, Math.min(1000, now - this.at)); this.at = now;
    const keep = Math.exp(-dt / PAINT_FADE_MS), { sub, rad, cells } = this;
    for (let i = 0; i < cells.length; i++) cells[i] *= keep;
    for (let b = 0; b < BANDS; b++) {
      const lit = Math.round(Math.max(0, Math.min(1, bars.shown[b])) * rad), a = barAlpha(bars.rel[b]);
      if (bars.shown[b] <= 0.005) continue;
      for (let j = 0; j < sub; j++) for (let r = 0; r < lit; r++) {
        const k = (b * sub + j) * rad + r;
        if (cells[k] < a) cells[k] = a;
      }
    }
    return this;
  }
}

/** The pixel → cell lookup of the painted bars (-1: no cell): bar b spans its 1/31 of the turn less a
 * gap, split into `sub` columns; from radius r0 for L in `rad` rings with a 1 px gap between rings. */
export function barPaintMap(D, r0, L, sub = PAINT_SUB, rad = PAINT_RAD, gapShare = 0.24) {
  const map = new Int16Array(D * D).fill(-1), c = D / 2, ring = L / rad;
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
    const dx = x + 0.5 - c, dy = y + 0.5 - c, r = Math.hypot(dx, dy) - r0;
    if (r < 0 || r >= L) continue;
    const ri = Math.floor(r / ring);
    if (r - ri * ring > ring - 1) continue;                    // the gap between rings
    const turn = ((Math.atan2(dy, dx) + Math.PI / 2) / (2 * Math.PI) % 1 + 1) % 1;
    const pos = turn * BANDS, b = Math.floor(pos) % BANDS, f = pos - Math.floor(pos);
    if (f < gapShare / 2 || f >= 1 - gapShare / 2) continue;  // the gap between bars
    const j = Math.min(sub - 1, Math.floor((f - gapShare / 2) / (1 - gapShare) * sub));
    map[y * D + x] = (b * sub + j) * rad + ri;
  }
  return map;
}
