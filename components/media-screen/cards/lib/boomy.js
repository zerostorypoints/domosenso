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

/** The bar under the note, 0…1, and what it counts: the week's days (of 7) once the week is ready,
 * else this evening's minutes of the needed ones. */
export function progress(d) {
  if (d?.week?.ready) return { value: Math.min(1, (d.week.days ?? 0) / DAYS), kind: "days", n: d.week.days ?? 0 };
  const m = Number(d?.evening?.minutes) || 0, need = d?.needed || 20;
  return { value: Math.min(1, m / need), kind: "minutes", n: Math.floor(m), of: need };
}
