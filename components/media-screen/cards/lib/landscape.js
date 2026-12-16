// Track landscape (SPEC-092 §1, §2, §5): live-sound's landscape sensor read as the playing track's
// picture. The analysis keeps the last 15 minutes of columns (4 s each, 24 bands); Home Assistant knows
// where the track began, so the card cuts the columns at the track's start
// (media_position_updated_at − media_position). The sensor is parsed in one place (parseLandscape);
// everything else works on what it returns. No DOM, no Home Assistant.

import { groupOfHz, GROUPS } from "./key-colour.js";

export const RING_S = 15 * 60;               // the analysis' memory
export const WINDOW_S = 6 * 60;              // without a duration, the last 6 minutes scroll
export const SPAN_STEPS = 60;                // the brightness scale: 30 dB in 0.5 dB steps
export const MUSIC = 0.5;                    // a column where the music gate was open at least half the time
export const RANGE_MIN_COLUMNS = 15;         // the range needs a minute of music (15 columns of 4 s)
export const ROTATE_MIN_S = 30;              // rotation needs 30 s of the track's columns
export const LATE_S = 10;                    // no column after the start this long into a track: say why

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

function decodeBase64(text) {
  if (typeof text !== "string" || !text) return new Uint8Array(0);
  if (typeof globalThis.atob === "function") {
    const bin = globalThis.atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(text, "base64"));
}

// Keys and chords come as codes: the tonic or root 0-11 (C = 0), plus 12 for minor; null unclear / none.
const codeOk = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 24;
export const keyOfCode = (v) => (codeOk(v) ? { tonic: v % 12, mode: v >= 12 ? "minor" : "major" } : null);
export const chordOfCode = (v) => (codeOk(v) ? { root: v % 12, quality: v >= 12 ? "min" : "maj" } : null);

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export const CHROMA_SCALE = 126;            // a char is round(share × 126), saturating at a share of 0.5
/** The sensor's chroma string (12 base64 digits per column) as shares per column; null for a column
 * without chroma ("AAAAAAAAAAAA"). As live-sound's harmony.chroma_from_chars. */
export function chromaFromChars(text, n) {
  const out = [];
  const str = typeof text === "string" ? text : "";
  for (let i = 0; i < n; i++) {
    const part = str.slice(i * 12, i * 12 + 12);
    if (part.length < 12) { out.push(null); continue; }
    const v = Array.from(part, (ch) => Math.max(0, B64.indexOf(ch)) / CHROMA_SCALE);
    out.push(v.some((x) => x > 0) ? v : null);
  }
  return out;
}

// Krumhansl & Kessler (1982), C major and C minor; the other keys are rotations (harmony.py).
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const centred = (v) => { const m = v.reduce((a, b) => a + b, 0) / v.length; const x = v.map((e) => e - m); const nrm = Math.hypot(...x); return x.map((e) => e / nrm); };
const roll = (v, k) => v.map((_, i) => v[(i - k + 12) % 12]);
const PROFILES = [...Array(12).keys()].map((k) => centred(roll(KK_MAJOR, k))).concat([...Array(12).keys()].map((k) => centred(roll(KK_MINOR, k))));
export const KEY_MIN_CONFIDENCE = 0.15;
export const KEY_MIN_CLARITY = 0.15;

/** The key of chroma summed over any stretch, as live-sound's harmony.key_of: Pearson correlation with
 * the 24 Krumhansl-Kessler profiles; confidence = best minus the best other key that is not its
 * relative; clear when that is ≥ 0.15 and the chroma is not flat (std / mean ≥ 0.15). Null without
 * chroma. -> {tonic, mode, confidence, code, clear}. */
export function keyOf(sum) {
  const c = Array.isArray(sum) || ArrayBuffer.isView(sum) ? Array.from(sum, Number) : [];
  const total = c.reduce((a, b) => a + b, 0);
  if (c.length !== 12 || !(total > 0)) return null;
  const mean = total / 12, std = Math.sqrt(c.reduce((a, b) => a + (b - mean) ** 2, 0) / 12);
  const clarity = std / mean;
  const x = c.map((v) => v - mean), nrm = Math.hypot(...x);
  if (!(nrm > 0)) return { tonic: 0, mode: "major", confidence: 0, code: null, clear: false };
  const r = PROFILES.map((p) => p.reduce((a, e, i) => a + e * (x[i] / nrm), 0));
  let best = 0; r.forEach((v, i) => { if (v > r[best]) best = i; });
  const relative = best < 12 ? ((best + 9) % 12) + 12 : (best - 12 + 3) % 12;
  const other = Math.max(...r.filter((_, i) => i !== best && i !== relative));
  const conf = Math.max(0, r[best] - other);
  const clear = conf >= KEY_MIN_CONFIDENCE && clarity >= KEY_MIN_CLARITY;
  return { tonic: best % 12, mode: best >= 12 ? "minor" : "major", confidence: Math.round(conf * 1000) / 1000, code: clear ? best : null, clear };
}

/** The sensor (a Home Assistant state object, or its attributes) as the card's landscape, or null when
 * it is missing, unavailable or carries no columns' shape. Every per-column list is n long (missing
 * values null); `ends[i]` is column i's end in ms; `cells` is n × bands u8 (0.5 dB from −90 dBFS, 0
 * nothing); `volumeSteps` [{at ms, db}] oldest first. A per-column `chroma` (12 × n, if the analysis
 * sends it) is kept as it comes. */
export function parseLandscape(sensor) {
  if (!sensor) return null;
  if (sensor.state !== undefined && ["unavailable", "unknown"].includes(String(sensor.state)) && !sensor.attributes?.cells) return null;
  const a = sensor.attributes ?? sensor;
  const bandsHz = Array.isArray(a.bands_hz) ? a.bands_hz.map(Number) : [];
  const until = Date.parse(a.until);
  const columnS = num(a.column_s) ?? 4;
  if (!bandsHz.length || !Number.isFinite(until) || !(columnS > 0)) return null;
  const raw = decodeBase64(a.cells);
  const nb = bandsHz.length;
  const n = Math.min(Math.floor(raw.length / nb), num(a.columns) ?? Math.floor(raw.length / nb));
  const list = (v, f = num) => Array.from({ length: n }, (_, i) => (Array.isArray(v) ? f(v[i]) : null));
  // SPEC-095: the key from the player's signal wins where it is known; keySource says whose each is
  const keyRoom = list(a.key, keyOfCode), keyRef = list(a.key_ref, keyOfCode);
  const key = keyRoom.map((k, i) => keyRef[i] ?? k);
  const keySource = keyRoom.map((k, i) => (keyRef[i] ? "player" : k ? "room" : null));
  return {
    board: a.board ?? null, columnS, bandsHz, n, until,
    groups: bandsHz.map(groupOfHz),
    ends: Array.from({ length: n }, (_, i) => until - (n - 1 - i) * columnS * 1000),
    cells: raw.subarray(0, n * nb),
    loudness: list(a.loudness), music: list(a.music), bpm: list(a.bpm),
    key, keyRoom, keyRef, keySource, musicRef: list(a.music_ref), chord: list(a.chord, chordOfCode),
    harmony: a.harmony === "no_chroma" ? "no_chroma" : "ok",
    volumeSteps: (Array.isArray(a.volume_steps) ? a.volume_steps : [])
      .map((s) => ({ at: Date.parse(s?.at), db: num(s?.db) })).filter((s) => Number.isFinite(s.at) && s.db !== null)
      .sort((x, y) => x.at - y.at),
    chroma: chromaFromChars(a.chroma, n),
    // the player's volume as the analysis follows it; null: not followed (no player or no volume),
    // undefined: an analysis that does not say
    volumeLevel: a.volume_level === undefined ? undefined : num(a.volume_level),
  };
}

/** The track's start in wall time (ms): media_position_updated_at − media_position; null without them. */
export function trackStart(attrs) {
  const pos = Number(attrs?.media_position), at = Date.parse(attrs?.media_position_updated_at);
  return Number.isFinite(pos) && Number.isFinite(at) ? at - pos * 1000 : null;
}

/** The indices of the track's columns: those ending after the track's start. */
export function trackColumns(L, startMs) {
  if (!L || !Number.isFinite(startMs)) return [];
  const out = [];
  for (let i = 0; i < L.n; i++) if (L.ends[i] > startMs) out.push(i);
  return out;
}

// music in the room, or (SPEC-095) from the player while the boards heard nothing
export const isMusic = (L, i) => (L.music[i] ?? 0) > MUSIC || (L.musicRef?.[i] ?? 0) > MUSIC;
export const cellAt = (L, i, b) => L.cells[i * L.bandsHz.length + b];
/** A cell in dBFS, or null for "nothing" (0). */
export const cellDb = (u8) => (u8 > 0 ? -90 + u8 / 2 : null);

/** p-th percentile (0-1) of numbers, linear between ranks; null for none. */
export function percentile(values, p) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const r = clamp(p, 0, 1) * (v.length - 1), lo = Math.floor(r), hi = Math.ceil(r);
  return v[lo] + (v[hi] - v[lo]) * (r - lo);
}

/** The track's scale: its 95th-percentile cell (u8) over its music columns; null without one. */
export function trackTop(L, cols) {
  const v = [];
  for (const i of cols) if (isMusic(L, i)) for (let b = 0; b < L.bandsHz.length; b++) { const c = cellAt(L, i, b); if (c > 0) v.push(c); }
  return percentile(v, 0.95);
}

/** A cell's brightness 0-1: against the track's top over 30 dB (one scale for the whole track). */
export const levelOf = (u8, top) => (u8 > 0 && top !== null ? clamp((u8 - (top - SPAN_STEPS)) / SPAN_STEPS, 0, 1) : 0);

/** The volume offset in force at wall time t: the sum of the steps before it (§2). */
export function offsetAt(L, t) {
  let s = 0;
  for (const v of L.volumeSteps) if (v.at < t) s += v.db;
  return s;
}

/** The range (§2), as live-sound's landscape.loudness_range: the 10th to 95th percentile of the
 * loudness (the analysis has already taken the volume steps out) over the track's music columns, whole
 * dB; null under 15 columns (a minute). `followed` false says the volume was not followed. */
export function trackRange(L, cols, { followed = true } = {}) {
  const v = cols.filter((i) => isMusic(L, i) && L.loudness[i] !== null).map((i) => L.loudness[i]);
  if (v.length < RANGE_MIN_COLUMNS) return { db: null, followed };
  return { db: Math.round(percentile(v, 0.95) - percentile(v, 0.1)), followed };
}

/** The room's real loudness of a column for the ribbon: the stored one with the volume steps before its
 * end added back (the room did get louder there). */
export const realLoudness = (L, i) => (L.loudness[i] === null ? null : L.loudness[i] + offsetAt(L, L.ends[i]));

/** The track's own key (§3b, the analysis' rule, worked out here over the track's columns): the chroma
 * summed over them, keyOf; unclear (clear false) under 30 s of music. Null without chroma. */
export function trackKey(L, cols) {
  if (!L) return null;
  // The key the strip shows longest: the local key over the most music columns. The chroma summed over
  // the whole track can name a neighbour of every local key (2026-12-15: A minor over a strip of
  // E minor), and a line that names a key the picture does not show reads as a fault. Without any
  // local key, the summed chroma (harmony.key_of's port).
  const votes = new Map(), player = new Map();
  for (const i of cols) {
    const k = L.key?.[i];
    if (!k || !isMusic(L, i)) continue;
    const code = k.tonic + (k.mode === "minor" ? 12 : 0);
    votes.set(code, (votes.get(code) ?? 0) + 1);
    if (L.keySource?.[i] === "player") player.set(code, (player.get(code) ?? 0) + 1);
  }
  let k = null;
  if (votes.size) {
    let best = null;
    for (const [code, n] of votes) if (best === null || n > votes.get(best)) best = code;
    // the source of the winning votes, the player's on a tie (SPEC-095)
    const p = player.get(best) ?? 0, source = p * 2 >= votes.get(best) ? "player" : "room";
    k = { ...keyOfCode(best), code: best, clear: true, columns: votes.get(best), source };
  } else {
    const sum = new Array(12).fill(0);
    let any = false;
    for (const i of cols) { const c = L.chroma?.[i]; if (c) { c.forEach((v, j) => { sum[j] += v; }); any = true; } }
    if (!any) return null;
    k = { ...keyOf(sum), source: "room" };      // the summed chroma is the room's
  }
  if (k && k.clear && musicSeconds(L, cols) < ROTATE_MIN_S) return { ...k, code: null, clear: false };
  return k;
}

/** The key a column is coloured by: its local key, else the track's when that is clear, else null
 * (the grey family). */
export const columnKey = (L, i, track) => L.key[i] ?? (track?.clear ? { tonic: track.tonic, mode: track.mode } : null);
/** Whose that colour is (SPEC-095): "player", "room" or null. */
export const columnSource = (L, i, track) => (L.key[i] ? L.keySource?.[i] ?? "room" : track?.clear ? track.source ?? "room" : null);

/** The balance (§5): each group's share of the track's power over its music columns, whole % summing
 * to 100; null without music. */
export function balance(L, cols) {
  const sum = { bass: 0, middle: 0, treble: 0 };
  let any = false;
  for (const i of cols) {
    if (!isMusic(L, i)) continue;
    for (let b = 0; b < L.bandsHz.length; b++) {
      const db = cellDb(cellAt(L, i, b));
      if (db === null) continue;
      sum[L.groups[b]] += 10 ** (db / 10); any = true;
    }
  }
  const total = sum.bass + sum.middle + sum.treble;
  if (!any || !(total > 0)) return null;
  const raw = GROUPS.map((g) => (100 * sum[g]) / total), out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, k) => [r - Math.floor(r), k]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k++, left--) out[order[k % 3][1]] += 1;
  return { bass: out[0], middle: out[1], treble: out[2] };
}

const sameKey = (a, b) => (a === null && b === null) || (!!a && !!b && a.tonic === b.tonic && a.mode === b.mode);

/** The key strip's runs over the track's columns: [{from, to (column indices, inclusive), key, source}];
 * a new run where the local key or its source (SPEC-095: "player", "room", null) changes (null key:
 * unclear). */
export function keyRuns(L, cols) {
  const runs = [];
  for (const i of cols) {
    const k = L.key[i], source = k ? L.keySource?.[i] ?? "room" : null, last = runs[runs.length - 1];
    if (last && sameKey(last.key, k) && last.source === source) last.to = i;
    else runs.push({ from: i, to: i, key: k, source });
  }
  return runs;
}

/** What the left column says: the track's key (trackKey; null when unclear), the newest column's local
 * key when it differs from the track's (`now`, else null: the strip's right end), and the newest track
 * column's chord and tempo (each null when unknown); `source` and `nowSource` (SPEC-095) say whose
 * each key is. */
export function nowFacts(L, cols) {
  const i = cols.length ? cols[cols.length - 1] : -1;
  if (i < 0) return { key: null, now: null, source: null, nowSource: null, chord: null, bpm: null, harmony: L?.harmony ?? "ok" };
  const bpm = L.bpm[i], tk = trackKey(L, cols);
  const key = tk?.clear ? { tonic: tk.tonic, mode: tk.mode } : null, local = L.key[i] ?? null;
  const now = key && local && !sameKey(key, local) ? local : null;
  return { key, now, source: key ? tk.source ?? "room" : null, nowSource: local ? L.keySource?.[i] ?? "room" : null,
    chord: L.chord[i], bpm: bpm !== null && bpm > 0 ? Math.round(bpm) : null, harmony: L.harmony };
}

/** The x axis (§5): with a duration the whole track from its start, else the last 6 minutes to now.
 * Returns {t0, t1, x(ms) -> px in [x0, x0 + width], minutes: [ms of each whole minute in the track]}. */
export function timeAxis({ startMs, durationS, nowMs, x0 = 0, width = 1 }) {
  const dur = Number(durationS);
  const whole = Number.isFinite(dur) && dur > 0 && Number.isFinite(startMs);
  const t0 = whole ? startMs : nowMs - WINDOW_S * 1000, t1 = whole ? startMs + dur * 1000 : nowMs;
  const x = (t) => x0 + (width * (t - t0)) / (t1 - t0);
  const minutes = [];
  if (whole) for (let m = 1; m * 60 < dur; m++) minutes.push(startMs + m * 60000);
  else if (Number.isFinite(startMs)) for (let t = startMs + 60000; t < t1; t += 60000) if (t > t0) minutes.push(t);
  return { t0, t1, x, whole, minutes };
}

/** Seconds of the track's columns with music. */
export const musicSeconds = (L, cols) => cols.filter((i) => isMusic(L, i)).length * (L?.columnS ?? 4);

/** The view's state: {reason, cols, ...}. reason is null when it draws, else the empty state's key:
 * "nothing_playing", "landscape_no_board" (no sensor or unavailable), "landscape_late" (no column at
 * all while the track has played over 10 s: the analysis began after it) or "landscape_quiet" (no column of this track with music: the gate is closed).
 * `rotate` says whether rotation may show it (30 s of the track's music). */
export function landscapeState(L, player, nowMs = Date.now()) {
  const a = player?.attributes ?? {};
  const playing = player?.state === "playing";
  if (!L) return { reason: playing ? "landscape_no_board" : "nothing_playing", cols: [], rotate: false, startMs: null };
  if (!playing) return { reason: "nothing_playing", cols: [], rotate: false, startMs: null };
  const startMs = trackStart(a);
  const cols = trackColumns(L, startMs);
  const music = musicSeconds(L, cols);
  const played = Number.isFinite(startMs) ? (nowMs - startMs) / 1000 : 0;
  let reason = null;
  // no column at all: the analysis began during this track (a restart, a reinstall), not a quiet room;
  // columns, but none of this track's with music: the gate is closed
  if (!music && played > LATE_S) reason = L.n ? "landscape_quiet" : "landscape_late";
  return { reason, cols, rotate: !reason && music >= ROTATE_MIN_S, startMs, music };
}
