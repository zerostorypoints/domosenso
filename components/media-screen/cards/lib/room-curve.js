// The Room curve view's arithmetic (SPEC-090): live-sound's sensor.live_sound_room_curve read into
// what the view draws: which board, its curve on the straight semitone axis A0-B3, the trust bar and
// the model check. No DOM: the view (media-screen-views.js) draws it.
//
// The sensor's attributes (live-sound, SPEC-090): state "none" | "one_board" | "listening" | "ready",
// reference (a MAC), horizon "now" | "long", notes [39 Hz], needed_minutes, minutes, boards [{mac,
// name?, db[39], coherence[39], delay_ms, ready, minutes, peak {note, hz, db} | null}]. The reference
// is not in boards: every curve is relative to it.
//
// SPEC-091 adds `compare`, null without a mark: {since, state "listening" | "ready", before_minutes,
// after_minutes, needed_minutes, spread_before, spread_after (dB | null), boards [{mac, ready, before {db[39],
// coherence[39]}, after {db[39], coherence[39]}, changed [{note, hz, db}]}]}: the curves frozen at
// "Mark before" and the ones measured since, per board.

export const NOTE_LO = 21;              // A0
export const NOTES = 39;                // A0 … B3
export const RANGE_DB = 18;             // the axis by default: −18 … +18 dB
export const MAX_RANGE_DB = 36;         // Amendment 3: the fitted axis reaches at most ±36 dB
export const TRUST = 0.8;               // γ² from here: trusted, drawn full
export const FAINT = 0.3;               // γ² from here to TRUST: drawn faint; under it, a gap
export const FITS_DB = 3;               // the model's RMS difference: fits within 3 dB …
export const ROUGHLY_DB = 6;            // … roughly within 6 dB, above that it does not fit
export const EASE_S = 0.6;              // a new reading eases in over about this long
export const CLEAR_DB = 0.5;            // SPEC-091: a spread change under this is "no clear change"

const STATES = ["none", "one_board", "listening", "ready"];
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const list39 = (a) => (Array.isArray(a) && a.length === NOTES ? a.map(num) : new Array(NOTES).fill(null));
const normMac = (m) => (m ? String(m).toLowerCase() : null);

/** The sensor's attributes as the view reads them; state "none" without a sensor or a reading. */
export function roomCurveData(stateObj) {
  const a = stateObj?.attributes;
  if (!a || stateObj.state === "unavailable" || !a.state) return { state: "none", boards: [] };
  const state = STATES.includes(a.state) ? a.state : "none";
  const boards = (Array.isArray(a.boards) ? a.boards : []).filter((b) => b && b.mac).map((b) => ({
    mac: normMac(b.mac), name: b.name ? String(b.name) : null,
    db: list39(b.db), coherence: list39(b.coherence), delay: num(b.delay_ms),
    ready: b.ready === true, minutes: num(b.minutes) ?? 0,
    peak: b.peak && num(b.peak.db) !== null ? { note: String(b.peak.note ?? ""), hz: num(b.peak.hz), db: b.peak.db } : null,
  }));
  return {
    state, reference: normMac(a.reference), horizon: a.horizon === "long" ? "long" : "now",
    notes: Array.isArray(a.notes) && a.notes.length === NOTES ? a.notes.map(num) : notesHz(),
    needed: num(a.needed_minutes) ?? 10, minutes: num(a.minutes) ?? num(Number(stateObj.state)) ?? 0, boards,
    compare: compareData(a.compare),
  };
}

const curvePair = (c) => ({ db: list39(c?.db), coherence: list39(c?.coherence) });

/** SPEC-091: the sensor's `compare` as the view reads it; null without a mark or with an unknown state. */
export function compareData(c) {
  if (!c || typeof c !== "object" || !["listening", "ready"].includes(c.state)) return null;
  return {
    since: c.since ? String(c.since) : null, state: c.state,
    beforeMinutes: num(c.before_minutes) ?? 0, afterMinutes: num(c.after_minutes) ?? 0, needed: num(c.needed_minutes) ?? 10,
    spreadBefore: num(c.spread_before), spreadAfter: num(c.spread_after),
    boards: (Array.isArray(c.boards) ? c.boards : []).filter((b) => b && b.mac).map((b) => ({
      // a board's own `ready` (the analysis sends it; absent: ready): an unready after is not drawn
      mac: normMac(b.mac), ready: b.ready !== false, before: curvePair(b.before), after: curvePair(b.after),
      changed: (Array.isArray(b.changed) ? b.changed : []).filter((n) => n && num(n.db) !== null)
        .map((n) => ({ note: String(n.note ?? ""), hz: num(n.hz), db: n.db })).slice(0, 5),
    })),
  };
}

/**
 * SPEC-091's headline: the change in spread (after − before, dB) and its class: "more_even" (negative),
 * "less_even" (positive), "no_change" (|change| < 0.5 dB) or "no_notes" (either spread unknown).
 */
export function compareHeadline(compare) {
  const b = compare?.spreadBefore, a = compare?.spreadAfter;
  if (b === null || b === undefined || a === null || a === undefined) return { cls: "no_notes", delta: null };
  // to the tenth the view shows, so a "−0.5 dB" on the screen is never called "no clear change"
  const delta = Math.round((a - b) * 10) / 10;
  if (Math.abs(delta) < CLEAR_DB) return { cls: "no_change", delta };
  return { cls: delta < 0 ? "more_even" : "less_even", delta };
}

/** The 39 semitones' frequencies, A0 … B3, when the sensor does not list them. */
export const notesHz = () => Array.from({ length: NOTES }, (_, i) => 440 * 2 ** ((NOTE_LO + i - 69) / 12));

const meanAbs = (db) => {
  const v = db.filter((x) => x !== null);
  return v.length ? v.reduce((s, x) => s + Math.abs(x), 0) / v.length : -1;
};

/**
 * Which board the view shows, fixed (no rotation): `override` when the sensor lists it; else the board
 * farthest from the reference on the floor plan (`positions`: MAC → {x, y}, both placed); else the one
 * whose curve differs most from the reference (the largest mean |dB|). Ready boards go first, so a
 * board still listening is shown only when none is ready. Null without boards.
 */
export function pickBoard(data, { override = null, positions = null } = {}) {
  const boards = data?.boards ?? [];
  if (!boards.length) return null;
  const want = normMac(override);
  if (want && boards.some((b) => b.mac === want)) return want;
  const ready = boards.filter((b) => b.ready);
  const pool = ready.length ? ready : boards;
  const ref = data.reference && positions?.get?.(data.reference);
  if (ref) {
    const placed = pool.filter((b) => positions.get(b.mac));
    if (placed.length) {
      const far = (b) => { const p = positions.get(b.mac); return Math.hypot(p.x - ref.x, p.y - ref.y); };
      return placed.reduce((best, b) => (far(b) > far(best) ? b : best)).mac;
    }
  }
  return pool.reduce((best, b) => (meanAbs(b.db) > meanAbs(best.db) ? b : best)).mac;
}

/** The share of the notes the board is trusted at (γ² ≥ 0.8), 0 … 1. */
export function trustShare(coherence) {
  return (coherence ?? []).filter((g) => g !== null && g >= TRUST).length / NOTES;
}

/** How a note is drawn: "full" (γ² ≥ 0.8), "faint" (0.3 … 0.8) or null (a gap: under 0.3 or no reading). */
export function noteWeight(db, coherence) {
  if (db === null || db === undefined || coherence === null || coherence === undefined) return null;
  if (coherence >= TRUST) return "full";
  if (coherence >= FAINT) return "faint";
  return null;
}

/**
 * The axis in a box of `width` × `height` (the plot, without its labels): x per note (A0 left, B3
 * right, one step per semitone), y per dB (`range.hi` top, `range.lo` bottom; ±18 by default),
 * clamped to the axis. A line at 0 and at every 12 dB inside the range.
 */
export function axis(width, height, range = { lo: -RANGE_DB, hi: RANGE_DB }) {
  const { lo, hi } = range;
  const x = (i) => (i / (NOTES - 1)) * width;
  const y = (db) => ((hi - Math.max(lo, Math.min(hi, db))) / (hi - lo)) * height;
  const grid = [];
  for (let db = Math.floor(hi / 12) * 12; db >= lo; db -= 12) grid.push({ db, y: y(db) });
  // C1, C2, C3: MIDI 24, 36, 48
  const marks = [24, 36, 48].map((midi) => ({ name: `C${midi / 12 - 1}`, x: x(midi - NOTE_LO) }));
  return { x, y, grid, marks, lo, hi };
}

/**
 * SPEC-090 Amendment 3: the plot's range, fitted to what it draws. Every note drawn (γ² ≥ 0.3; with
 * coherence null every known note) widens it, in 6 dB steps, from ±12 up to ±36: a board far quieter
 * than the reference stays on the plot instead of lying on its floor.
 * @param {{db: (number|null)[], coherence: (number|null)[] | null}[]} curves
 */
export function dbRange(curves) {
  let lo = -12, hi = 12;
  for (const c of curves) {
    if (!c?.db) continue;
    c.db.forEach((v, i) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return;
      if (c.coherence && !noteWeight(v, c.coherence[i])) return;
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    });
  }
  return { lo: Math.max(-MAX_RANGE_DB, Math.floor(lo / 6) * 6), hi: Math.min(MAX_RANGE_DB, Math.ceil(hi / 6) * 6) };
}

/**
 * SPEC-090 Amendment 3: a curve as one bar per note, from 0 dB to its level: "full" (γ² ≥ 0.8, drawn
 * filled) or "faint" (0.3 … 0.8, drawn as an outline); a note under γ² 0.3 or without a reading has none.
 * @returns {{i: number, weight: "full" | "faint", x: number, y0: number, y: number}[]}
 */
export function noteBars(db, coherence, ax) {
  const bars = [];
  for (let i = 0; i < NOTES; i++) {
    const weight = noteWeight(db?.[i], coherence?.[i]);
    if (weight) bars.push({ i, weight, x: ax.x(i), y0: ax.y(0), y: ax.y(db[i]) });
  }
  return bars;
}

/**
 * A curve as runs of segments, each between two neighbouring notes that are both drawn: "full" when
 * both are trusted, else "faint"; a note under γ² 0.3 breaks the line. With `coherence` null (the
 * model) every known note is "full".
 * @returns {{weight: "full" | "faint", points: [number, number][]}[]}
 */
export function curveRuns(db, coherence, ax) {
  const w = (i) => (coherence ? noteWeight(db[i], coherence[i]) : db[i] === null || db[i] === undefined ? null : "full");
  const runs = [];
  let run = null;
  for (let i = 0; i + 1 < NOTES; i++) {
    const a = w(i), b = w(i + 1);
    if (!a || !b) { run = null; continue; }
    const weight = a === "full" && b === "full" ? "full" : "faint";
    const p = [ax.x(i), ax.y(db[i])], q = [ax.x(i + 1), ax.y(db[i + 1])];
    if (run && run.weight === weight) run.points.push(q);
    else { run = { weight, points: [p, q] }; runs.push(run); }
  }
  return runs;
}

/**
 * The model check: the RMS difference between the measured and the modelled curve over the trusted
 * notes (γ² ≥ 0.8). "fits" within 3 dB, "roughly" within 6 dB, else "no_fit"; null without a model
 * or with fewer than 3 trusted notes the model knows.
 */
export function modelFit(db, coherence, model) {
  if (!Array.isArray(model)) return null;
  const d = [];
  for (let i = 0; i < NOTES; i++) {
    if (db[i] === null || coherence[i] === null || coherence[i] < TRUST || !Number.isFinite(model[i])) continue;
    d.push(db[i] - model[i]);
  }
  if (d.length < 3) return null;
  const rms = Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length);
  return { rms, cls: rms <= FITS_DB ? "fits" : rms <= ROUGHLY_DB ? "roughly" : "no_fit" };
}

/** Eases `shown` toward `target` (k: the share of the way, 0 … 1); a note appears or goes at once. */
export function easeCurve(shown, target, k) {
  if (!shown) return target.slice();
  return target.map((t, i) => {
    const v = shown[i];
    if (t === null || v === null || v === undefined) return t;
    return v + k * (t - v);
  });
}

/**
 * A board's name: Home Assistant's device for the MAC (the user's name, else the device's), with the
 * part every board's name shares cut ("Living room audio Sofa" → "Sofa"); else the sensor's own
 * name; else the MAC's last five characters ("ee:12").
 */
export function boardNames(hass, macs, given = new Map()) {
  const byMac = new Map();
  for (const device of Object.values(hass?.devices ?? {})) {
    const entry = (device?.connections ?? []).find((c) => Array.isArray(c) && c[0] === "mac" && c[1]);
    if (!entry) continue;
    // Several devices may carry one MAC (the board's own, and a router's or a tracker's with its host
    // name): the user's name wins, then a name with spaces (a person's words), then a host name.
    const mac = String(entry[1]).toLowerCase();
    const name = device.name_by_user || device.name || null;
    const rank = (n, user) => (user ? 2 : n && /\s/.test(n) ? 1 : 0);
    const old = byMac.get(mac);
    const r = rank(name, !!device.name_by_user);
    if (name && (!old || r > old.rank)) byMac.set(mac, { name, rank: r });
  }
  const raw = macs.map((m) => byMac.get(m)?.name || given.get(m) || null);
  const named = raw.filter(Boolean);
  let cut = 0;
  if (named.length > 1) {
    const words = named.map((n) => n.split(" "));
    while (words.every((w) => w.length > cut + 1 && w[cut] === words[0][cut])) cut++;
  }
  return new Map(macs.map((m, i) => [m, raw[i] ? raw[i].split(" ").slice(cut).join(" ") : String(m).slice(-5)]));
}
