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
export const DAYS = 7;
export const ROWS = 3;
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

/** The wheel: one spoke per semitone A0…B3, clockwise from the top; `week` and `evening` the levelled
 * dB (null without a value), `booms` when the week (else the evening) names it. */
export function spokes(d) {
  const week = d?.week?.levels, eve = d?.evening?.levels;
  const named = new Set(((d?.week?.ready ? d.week.notes : d?.evening?.notes) ?? []).map((n) => n.midi));
  return Array.from({ length: NOTES }, (_, i) => {
    const midi = NOTE_LO + i;
    const num = (arr) => (Array.isArray(arr) && Number.isFinite(arr[i]) ? arr[i] : null);
    return { midi, name: midiName(midi), angle: (i / NOTES) * Math.PI * 2, week: num(week), evening: num(eve),
      booms: named.has(midi), octave: midi % 12 === 0 };
  });
}

/** The week's grid: the top three notes (the week's, else the evening's) as rows, the last seven days
 * as columns (oldest first, today last); a cell is on when that note boomed that day. */
export function gridRows(d) {
  const notes = ((d?.week?.notes?.length ? d.week.notes : d?.evening?.notes) ?? []).slice(0, ROWS);
  const daily = (d?.week?.daily ?? []).slice(-DAYS);
  while (daily.length < DAYS) daily.unshift({ notes: [] });
  return notes.map((n) => ({ note: n.note, days: daily.map((row) => (row.notes ?? []).includes(n.note)) }));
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
  constructor() { this.power = null; this.at = -Infinity; this.floor = null; this.mac = null; this.leader = null; this.level = -Infinity; }
  /** A type-2 step: `frames` iterable of [mac, {mag, refDb}]. */
  put(frames, now, board = null) {
    const all = new Map(frames);
    if (board && all.has(board)) this.mac = board;
    if (!this.mac || !all.has(this.mac)) this.mac = all.keys().next().value ?? null;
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
    this.level = level;
    this.at = now;
  }
  /** What the view draws now: `levels` (39 levelled dB, or null), `booms` (indices), the `leader`
   * {index, db} held against small changes (or null), `music`. */
  read(now) {
    if (!this.power || now - this.at > LIVE_STALE_MS) { this.leader = null; return { levels: null, booms: [], leader: null, music: false }; }
    const levels = levelNotes(this.power.map((v) => 10 * Math.log10(v)));
    const music = this.level - this.floor >= OVER_FLOOR_DB;
    const booms = music ? boomingNotes(levels) : [];
    const best = booms[0];
    const held = this.leader && booms.includes(this.leader.index) ? this.leader.index : null;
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

/** The line under the bar: what the room has kept booming (the week once ready, else this evening),
 * or how far the evening's count is. {key, vars} for the screen's translations; null for none. */
export function historyLine(d, names) {
  const list = (notes) => notes.slice(0, ROWS).map((n) => noteLabel(n.note, names)).join(", ");
  if (d?.week?.ready && d.week.notes?.length) return { key: "card.views.boomy.week", vars: { notes: list(d.week.notes) } };
  if (d?.evening?.ready && d.evening.notes?.length) return { key: "card.views.boomy.tonight", vars: { notes: list(d.evening.notes) } };
  if (d?.state === "ready") return { key: "card.views.boomy.nothing", vars: {} };
  if (d?.state === "listening") return { key: "card.views.boomy.collecting", vars: { n: Math.floor(d.evening?.minutes ?? 0), of: d.needed ?? 20 } };
  return null;
}
