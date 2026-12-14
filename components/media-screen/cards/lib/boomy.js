// The Boomy notes view's arithmetic (SPEC-088 §3): live-sound's sensor.live_sound_boomy_notes read
// into what the view draws, the bass wheel's spokes and the week's grid. No DOM: the view
// (media-screen-views.js) draws it.
//
// The sensor's attributes (live-sound, SPEC-088 §2): state "none" | "no_bass" | "listening" | "ready",
// top {note, midi, hz, db}, evening {notes, minutes, tracks, ready, levels[39]}, week {notes, days,
// daily [{date, minutes, notes}] oldest first, ready, levels[39]}, needed_minutes.

export const NOTE_LO = 21;              // A0
export const NOTES = 39;                // A0 … B3
export const BOOM_DB = 3;               // a note this far over its neighbours booms (the module's rule)
export const ROWS = 3;                  // the track grid's rows: its top three notes
export const COLS = 16;                 // and its columns: the track in sixteen parts
// The bar's and the grid's full scale: a tonal bass stands 20-27 dB over its neighbours, and at 12 dB
// the bar sat full (the owner, 2026-12-14: 24 dB).
export const FULL_DB = 24;
const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** The sensor's attributes as the view reads them; state "none" without a sensor or a reading. */
export function boomyData(stateObj) {
  const a = stateObj?.attributes;
  if (!a || stateObj.state === "unavailable" || !a.state) return { state: "none" };
  const state = ["none", "no_bass", "listening", "ready"].includes(a.state) ? a.state : "none";
  return { state, top: a.top ?? null, evening: a.evening ?? null, week: a.week ?? null, needed: Number(a.needed_minutes) || 20 };
}

/** A note's name in the language's spelling: "G#1" with names "C Cis D … B H" is "Gis1". */
export function noteLabel(name, names) {
  const m = /^([A-G]#?)(-?\d+)$/.exec(String(name ?? ""));
  if (!m) return String(name ?? "");
  const list = String(names || "").split(" ");
  const i = SHARPS.indexOf(m[1]);
  return `${list.length === 12 ? list[i] : m[1]}${m[2]}`;
}

export const midiName = (midi) => `${SHARPS[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

/** The wheel: one spoke per semitone A0…B3, clockwise from the top, C on the octave ticks. */
export function spokes() {
  return Array.from({ length: NOTES }, (_, i) => {
    const midi = NOTE_LO + i;
    return { midi, name: midiName(midi), angle: (i / NOTES) * Math.PI * 2, octave: midi % 12 === 0 };
  });
}

// ---- Live (the owner, 2026-12-14: "the boomy note live, not a historical span") ---------------------
// The same arithmetic as live-sound's module (host/live_analysis/boomy.py), on the feed's type-2 frames
// in the browser: each semitone's mean power per bin, levelled against the median of its neighbours
// within ±5 semitones; a note 3 dB over them and a local peak booms. Averaged over the last seconds
// (LIVE_TAU_MS), so the note is the one the room holds now, not a single beat's.

export const BIN_HZ = 6000 / 4096;      // the type-2 bin width: bin k (index k-1) is k·BIN_HZ
export const LIVE_TAU_MS = 3000;        // the live average's time constant
export const LIVE_STALE_MS = 3000;      // no frame for this long: nothing live
const NEIGHBOURS = 5;
const OVER_FLOOR_DB = 10;               // music: the bass this far over the quietest seen (the module's rule)
const FLOOR_RISE_DB = 3 / 3600;         // the floor creeps up 3 dB an hour, so a louder room re-learns it
const SWITCH_DB = 1;                    // a new leader must stand this much higher than the one shown
// Against flicker (the owner, 2026-12-14: "it blinks on and off all the time"): a note starts booming
// at 3 dB and stops under 2 dB; music, a booming note and the leader each hold 3 s after they lapse.
const OFF_DB = 2;
const HOLD_MS = 3000;
const FLOOR_SAVE_MS = 10000;            // the floor is stored at most every 10 s
const NO_READING = 127.5;               // the u8 255: no reading in that bin

const noteIndex = (hz) => Math.round(12 * Math.log2(hz / 440)) + 69 - NOTE_LO;

/** One type-2 frame's notes: mean power per bin of each semitone A0…B3 in dB (absolute: refDb minus
 * the bin's mag), null without a reading in that range. `mag[i]` is bin i + 1, as parseBass gives it. */
export function notesFromBass(mag, refDb) {
  const power = new Float64Array(NOTES), count = new Float64Array(NOTES);
  let any = false;
  for (let i = 0; i < mag.length; i++) {
    const n = noteIndex((i + 1) * BIN_HZ);
    if (n < 0 || n >= NOTES) continue;
    count[n]++;
    if (mag[i] < NO_READING) { power[n] += 10 ** ((refDb - mag[i]) / 10); any = true; }
  }
  if (!any) return null;
  let floor = Infinity;
  for (let n = 0; n < NOTES; n++) { if (count[n]) power[n] /= count[n]; if (power[n] > 0) floor = Math.min(floor, power[n]); }
  return Array.from(power, (p) => 10 * Math.log10(Math.max(p, floor * 1e-2)));
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Each note minus the median of the notes within ±5 semitones, itself left out. */
export function levelNotes(db) {
  return db.map((v, i) => {
    const around = [];
    for (let j = i - NEIGHBOURS; j <= i + NEIGHBOURS; j++) if (j !== i && j >= 0 && j < db.length) around.push(db[j]);
    return v - median(around);
  });
}

/** The notes that boom (indices), loudest first: 3 dB over their neighbours and a local peak. */
export function boomingNotes(lev) {
  return lev.map((v, i) => i).filter((i) => lev[i] >= BOOM_DB && (i === 0 || lev[i] >= lev[i - 1]) && (i === lev.length - 1 || lev[i] >= lev[i + 1]))
    .sort((a, b) => lev[b] - lev[a]);
}

/** The live average of one board's bass, frame by frame. `board` picks the board (live-sound's chosen
 * one, from the sensor); without it the first board heard stays. */
export class LiveBoomy {
  /** `store` (the browser's localStorage, or any {getItem, setItem}) keeps each board's quiet floor, so a
   * page loaded while music plays does not take the music for the room's quiet (the owner saw
   * "Listening for the bass" after a reload); `wall` is the clock the stored floor is dated by. */
  constructor({ store = null, wall = () => Date.now() } = {}) {
    this.power = null; this.at = -Infinity; this.floor = null; this.mac = null; this.leader = null; this.level = -Infinity;
    this.store = store; this.wall = wall; this.savedAt = -Infinity;
    this.track(null);
  }
  _key(mac) { return `media-screen.boomy.floor.${mac}`; }
  /** The board's stored floor, risen by the time since it was stored (as it would have here). */
  _loadFloor(mac) {
    try {
      const v = JSON.parse(this.store?.getItem(this._key(mac)) ?? "null");
      if (!Number.isFinite(v?.floor) || !Number.isFinite(v?.at)) return null;
      return v.floor + FLOOR_RISE_DB * Math.max(0, this.wall() - v.at) / 1000;
    } catch { return null; }
  }
  _saveFloor(now) {
    if (!this.store || this.floor === null || now - this.savedAt < FLOOR_SAVE_MS) return;
    this.savedAt = now;
    try { this.store.setItem(this._key(this.mac), JSON.stringify({ floor: this.floor, at: this.wall() })); } catch { /* full or off: the floor is learnt again */ }
  }
  /** A new track (its key) starts the track's average over; `slot()` says which sixteenth of the track
   * plays now (0-15, or null without a duration). */
  track(key, slot = () => null) {
    this.slot = slot;
    if (key === this.key && this.tr) return;
    this.key = key;
    this.tr = { sums: new Float64Array(NOTES), n: 0, cols: Array.from({ length: COLS }, () => ({ sums: new Float64Array(NOTES), n: 0 })) };
  }
  /** A type-2 step: `frames` iterable of [mac, {mag, refDb}]. */
  put(frames, now, board = null) {
    const all = new Map(frames);
    const was = this.mac;
    if (board && all.has(board)) this.mac = board;
    if (!this.mac || !all.has(this.mac)) this.mac = all.keys().next().value ?? null;
    // another board: its own floor, stored or learnt anew
    if (this.mac !== was) { this.floor = this.mac ? this._loadFloor(this.mac) : null; this.power = null; }
    const f = this.mac ? all.get(this.mac) : null;
    const db = f ? notesFromBass(f.mag, f.refDb) : null;
    if (!db) return;
    const p = db.map((v) => 10 ** (v / 10));
    const dt = Number.isFinite(this.at) ? Math.max(0, now - this.at) : Infinity;
    const a = !this.power || dt > LIVE_STALE_MS ? 1 : 1 - Math.exp(-dt / LIVE_TAU_MS);
    this.power = this.power && a < 1 ? this.power.map((v, i) => v + a * (p[i] - v)) : p;
    // the music rule: the bass's middle note well over the quietest middle seen
    const level = median(db);
    this.floor = this.floor === null ? level : Math.min(level, this.floor + (Number.isFinite(dt) ? FLOOR_RISE_DB * dt / 1000 : 0));
    this._saveFloor(now);
    this.level = level;
    this.at = now;
    // the track's average: each frame's levelled notes while there is music (the module adds alike)
    if (level - this.floor >= OVER_FLOOR_DB) {
      const lev = levelNotes(db), col = this.slot?.();
      for (let i = 0; i < NOTES; i++) this.tr.sums[i] += lev[i];
      this.tr.n++;
      if (Number.isInteger(col) && col >= 0 && col < COLS) {
        const c = this.tr.cols[col];
        for (let i = 0; i < NOTES; i++) c.sums[i] += lev[i];
        c.n++;
      }
    }
  }
  /** The track so far: `levels` (its mean levelled dB, or null before any music), `booms` (indices,
   * loudest first), and the grid: its top three notes as rows, a 0-1 value per sixteenth (how far the
   * note stood over its neighbours there, of FULL_DB; null where that part has not played). */
  trackRead() {
    const t = this.tr;
    if (!t.n) return { levels: null, booms: [], rows: [] };
    const levels = Array.from(t.sums, (v) => v / t.n);
    const booms = boomingNotes(levels);
    const rows = booms.slice(0, ROWS).map((index) => ({ index, cells: t.cols.map((c) => (c.n ? Math.max(0, Math.min(1, (c.sums[index] / c.n) / FULL_DB)) : null)) }));
    return { levels, booms, rows };
  }
  /** What the view draws now: `levels` (39 levelled dB, or null), `booms` (indices), the `leader`
   * {index, db} held against small changes (or null), `music`. */
  read(now) {
    if (!this.power || now - this.at > LIVE_STALE_MS) {
      this.leader = null; this.on = new Map(); this.musicAt = -Infinity;
      return { levels: null, booms: [], leader: null, music: false };
    }
    const levels = levelNotes(this.power.map((v) => 10 * Math.log10(v)));
    if (this.level - this.floor >= OVER_FLOOR_DB) this.musicAt = now;
    const music = now - (this.musicAt ?? -Infinity) <= HOLD_MS;
    // booming notes with hysteresis: in at 3 dB as a local peak, kept while over 2 dB, then 3 s more
    this.on ??= new Map();
    if (!music) this.on.clear();
    else {
      for (const i of boomingNotes(levels)) this.on.set(i, now);
      for (const [i, t] of this.on) {
        if (levels[i] >= OFF_DB) this.on.set(i, Math.max(t, now));
        else if (now - t > HOLD_MS) this.on.delete(i);
      }
    }
    const booms = [...this.on.keys()].sort((a, b) => levels[b] - levels[a]);
    const best = booms[0];
    const held = this.leader && this.on.has(this.leader.index) ? this.leader.index : null;
    const index = best === undefined ? null
      : held !== null && levels[best] < levels[held] + SWITCH_DB ? held : best;
    this.leader = index === null ? null : { index, db: levels[index] };
    return { levels, booms, leader: this.leader, music };
  }
}

/** A type-2 payload (DataView from its first byte): `mag` dB below `refDb` per bin (bin i + 1), as
 * live-sound's frame defines it; the phase after it is not needed here. */
export function bassOf(view) {
  const refDb = view.getInt8(8), bins = view.getUint8(9);
  const mag = new Float32Array(bins);
  for (let i = 0; i < bins; i++) mag[i] = 0.5 * view.getUint8(10 + i);
  return { refDb, mag };
}


