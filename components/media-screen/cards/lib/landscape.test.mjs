import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLandscape, trackStart, trackColumns, trackTop, levelOf, trackRange, balance, keyRuns, nowFacts, timeAxis,
  landscapeState, offsetAt, percentile, cellDb, musicSeconds, WINDOW_S, keyOf, chromaFromChars, trackKey, columnKey,
  realLoudness, keyOfCode, chordOfCode } from "./landscape.js";
import { landscapeSensor, playerAt, BANDS_HZ, scaleChroma } from "../testing/landscape-fixture.mjs";

const UNTIL = Date.UTC(2026, 11, 15, 20, 4, 0);
const D_MINOR = 14, G_MAJOR = 7;

test("parse: the sensor's columns, their end times, the cells in 0.5 dB from −90 dBFS", () => {
  const L = parseLandscape(landscapeSensor({ n: 5, cell: (i, b) => (b === 0 ? null : -40 + i) }));
  assert.equal(L.n, 5);
  assert.equal(L.bandsHz.length, 24);
  assert.deepEqual(L.ends, [16, 12, 8, 4, 0].map((s) => UNTIL - s * 1000), "column i ends at until − (n−1−i)·4 s");
  assert.equal(L.cells[0], 0, "nothing is 0");
  assert.equal(cellDb(L.cells[1]), -40);
  assert.equal(cellDb(L.cells[4 * 24 + 1]), -36);
  assert.deepEqual([L.groups[4], L.groups[5], L.groups[17], L.groups[18]], ["bass", "middle", "middle", "treble"], "141 Hz bass, 200 Hz middle, 3162 middle, 3981 treble");
  assert.equal(L.volumeLevel, 0.4);
  assert.equal(parseLandscape(landscapeSensor({ volumeLevel: null })).volumeLevel, null, "null: the volume is not followed");
});

test("parse: missing, unavailable or shapeless sensors give null; key and chord codes (tonic + 12 for minor)", () => {
  assert.equal(parseLandscape(null), null);
  assert.equal(parseLandscape({ state: "unavailable", attributes: {} }), null);
  assert.equal(parseLandscape({ state: "3", attributes: { cells: "" } }), null);
  const L = parseLandscape(landscapeSensor({ n: 3, key: (i) => [D_MINOR, 30, null][i], chord: (i) => [19, 0, "x"][i] }));
  assert.deepEqual(L.key, [{ tonic: 2, mode: "minor" }, null, null]);
  assert.deepEqual(L.chord, [{ root: 7, quality: "min" }, { root: 0, quality: "maj" }, null]);
  assert.deepEqual([keyOfCode(7), chordOfCode(12), keyOfCode(null)], [{ tonic: 7, mode: "major" }, { root: 0, quality: "min" }, null]);
  assert.equal(parseLandscape(landscapeSensor({ harmony: "no_chroma" })).harmony, "no_chroma");
});

test("chroma chars: 12 base64 digits per column, share × 126; all A is no chroma (as harmony.chroma_from_chars)", () => {
  const c = chromaFromChars("LBfBLUBLBXLBAAAAAAAAAAAA", 3);
  assert.equal(c.length, 3);
  assert.ok(Math.abs(c[0][0] - 11 / 126) < 1e-12 && Math.abs(c[0][2] - 31 / 126) < 1e-12);
  assert.equal(c[1], null); assert.equal(c[2], null, "missing: none");
});

test("the track's key ports harmony.key_of: the Python results for fixed chroma", () => {
  // the expected values are harmony.key_of(sum(chroma_from_chars(s))) from live-sound's analysis
  const keyOfChars = (s) => keyOf(chromaFromChars(s, s.length / 12).filter(Boolean).reduce((a, c) => a.map((v, k) => v + c[k]), Array(12).fill(0)));
  assert.deepEqual(keyOfChars("LBfBLUBLBXLBLBfBLUBLBXLBXBLBLfBLBULB"), { tonic: 2, mode: "minor", confidence: 0.305, code: 14, clear: true });
  assert.deepEqual(keyOfChars("LBXBLBLfBLBUAAAAAAAAAAAANKLJNKLJNKJJ"), { tonic: 7, mode: "major", confidence: 0.296, code: 7, clear: true });
  assert.deepEqual(keyOfChars("NKLJNKLJNKJJ"), { tonic: 9, mode: "minor", confidence: 0.001, code: null, clear: false }, "flat: unclear");
  assert.equal(keyOf(Array(12).fill(0)), null);
});

test("the track's key over its columns: the summed chroma without local keys; unclear under 30 s of music; a column's colour key falls back to it", () => {
  const L = parseLandscape(landscapeSensor({ n: 30, chroma: () => scaleChroma(2, true), key: (i) => (i < 10 ? null : G_MAJOR) }));
  const cols = trackColumns(L, UNTIL - 200000);
  const noLocal = parseLandscape(landscapeSensor({ n: 30, chroma: () => scaleChroma(2, true), key: () => null }));
  const sum = trackKey(noLocal, trackColumns(noLocal, UNTIL - 200000));
  assert.deepEqual([sum.tonic, sum.mode, sum.clear], [2, "minor", true], "no local key anywhere: the chroma summed");
  assert.equal(trackKey(noLocal, trackColumns(noLocal, UNTIL - 200000).slice(-7)).clear, false, "28 s of music: not yet");
  assert.deepEqual(columnKey(noLocal, 3, sum), { tonic: 2, mode: "minor" }, "no local key: the track's");
  assert.equal(columnKey(noLocal, 3, { ...sum, clear: false }), null);
  const tk = trackKey(L, cols);
  assert.deepEqual(columnKey(L, 12, tk), { tonic: 7, mode: "major" }, "the local key first");
  assert.deepEqual(nowFacts(noLocal, trackColumns(noLocal, UNTIL - 200000)).key, { tonic: 2, mode: "minor" }, "the left column names the track's key");
});

test("the track's key is the local key the strip shows longest, even where the summed chroma names its neighbour", () => {
  // 2026-12-15 17:31, "Good As I Wanted": the line said A minor (the chroma summed), the strip E minor
  const E_MINOR = 4 + 12, A_MINOR = 9 + 12;
  const L = parseLandscape(landscapeSensor({ n: 30, chroma: () => scaleChroma(9, true), key: (i) => (i < 6 ? null : i < 12 ? A_MINOR : E_MINOR) }));
  const cols = trackColumns(L, UNTIL - 200000);
  const tk = trackKey(L, cols);
  assert.deepEqual([tk.tonic, tk.mode, tk.clear, tk.code], [4, "minor", true, E_MINOR], "18 columns of E minor against 6 of A minor");
  const f = nowFacts(L, cols);
  assert.deepEqual([f.key, f.now], [{ tonic: 4, mode: "minor" }, null], "the strip ends in the track's key: no 'now'");
  // the strip's end differs: the line names both
  const M = parseLandscape(landscapeSensor({ n: 30, chroma: () => scaleChroma(9, true), key: (i) => (i < 24 ? E_MINOR : A_MINOR) }));
  const g = nowFacts(M, trackColumns(M, UNTIL - 200000));
  assert.deepEqual([g.key, g.now], [{ tonic: 4, mode: "minor" }, { tonic: 9, mode: "minor" }]);
  assert.equal(trackKey(M, trackColumns(M, UNTIL - 200000).slice(-7)).clear, false, "28 s of music: not yet");
});

test("the track's start is media_position_updated_at − media_position; its columns end after it", () => {
  const p = playerAt(UNTIL, 30);
  assert.equal(trackStart(p.attributes), UNTIL - 30000);
  const L = parseLandscape(landscapeSensor({ n: 20 }));
  assert.deepEqual(trackColumns(L, trackStart(p.attributes)), [12, 13, 14, 15, 16, 17, 18, 19], "the 8 columns ending in the last 30 s (end > start)");
  assert.deepEqual(trackColumns(L, null), []);
});

test("the x axis: with a duration the whole track from its start; without, the last 6 minutes", () => {
  const start = UNTIL - 60000;
  const a = timeAxis({ startMs: start, durationS: 240, nowMs: UNTIL, x0: 100, width: 800 });
  assert.equal(a.x(start), 100); assert.equal(a.x(start + 240000), 900); assert.equal(a.x(UNTIL), 300, "a quarter in: a quarter across");
  assert.equal(a.minutes.length, 3, "1:00, 2:00, 3:00");
  const s = timeAxis({ startMs: start, durationS: null, nowMs: UNTIL, x0: 0, width: 720 });
  assert.equal(s.x(UNTIL), 720, "now at the right edge");
  assert.equal(s.x(UNTIL - WINDOW_S * 1000), 0);
  assert.ok(!s.whole);
});

test("brightness: against the track's 95th-percentile cell over 30 dB, one scale for the whole track", () => {
  const L = parseLandscape(landscapeSensor({ n: 40, cell: (i) => (i < 20 ? -60 : -30) }));
  const top = trackTop(L, trackColumns(L, UNTIL - 400000));
  assert.equal(cellDb(top), -30);
  assert.equal(levelOf(L.cells[39 * 24], top), 1, "the loudest at full");
  assert.equal(levelOf(L.cells[0], top), 0, "30 dB under it dark: the quiet intro stays dark");
  assert.equal(levelOf((-45 + 90) * 2, top), 0.5);
  assert.equal(levelOf(0, top), 0, "nothing");
  assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
});

test("range ports landscape.loudness_range: the Python results for fixed loudness; empty under 15 columns", () => {
  const lo = [60.1, 62.4, null, 65.0, 70.2, 71.9, 58.3, 66.6, 69.0, 72.5, 63.3, 64.8, 67.7, 61.2, 68.4, 73.1, 59.9];
  const mu = [1, 1, 1, 1, 0.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
  const L = parseLandscape(landscapeSensor({ n: lo.length, loudness: (i) => lo[i], music: (i) => mu[i] }));
  const cols = trackColumns(L, UNTIL - 600000);
  assert.deepEqual(trackRange(L, cols), { db: 13, followed: true }, "loudness_range(...) == 13");
  assert.equal(trackRange(L, cols.slice(0, 15)).db, null, "13 music columns: None");
  assert.equal(trackRange(L, cols, { followed: false }).followed, false);
  assert.equal(musicSeconds(L, cols), 16 * 4, "music over 0.5, as the analysis");
});

test("the ribbon's real loudness adds back the volume steps before each column's end", () => {
  const L = parseLandscape(landscapeSensor({ n: 10, loudness: () => 60, steps: [{ at: UNTIL - 18000, db: 6 }] }));
  assert.equal(offsetAt(L, UNTIL), 6);
  assert.equal(realLoudness(L, 9), 66);
  assert.equal(realLoudness(L, 4), 60, "ends before the step");
});

test("balance: each group's share of the power, whole % summing to 100", () => {
  // 5 bass bands, 13 middle, 6 treble: equal power per group when middle is 10·log10(13/5) dB lower
  const L = parseLandscape(landscapeSensor({ n: 10, cell: (i, b) => (b < 5 ? -30 : b < 18 ? -30 - 10 * Math.log10(13 / 5) : -45) }));
  const bal = balance(L, trackColumns(L, UNTIL - 60000));
  assert.equal(bal.bass + bal.middle + bal.treble, 100);
  assert.ok(Math.abs(bal.bass - bal.middle) <= 6, `about equal power in bass and middle (0.5 dB steps): ${JSON.stringify(bal)}`);
  assert.ok(bal.treble < 5);
  assert.equal(balance(L, []), null);
});

test("key runs, the chord now, the tempo", () => {
  const L = parseLandscape(landscapeSensor({ n: 12, key: (i) => (i < 4 ? null : i < 8 ? D_MINOR : G_MAJOR),
    chord: (i) => (i < 8 ? 19 : 0), bpm: (i) => (i < 11 ? 118 : null) }));
  const cols = trackColumns(L, UNTIL - 60000);
  assert.deepEqual(keyRuns(L, cols).map((r) => [r.from, r.to, r.key?.mode ?? null]), [[0, 3, null], [4, 7, "minor"], [8, 11, "major"]]);
  assert.deepEqual(nowFacts(L, cols), { key: { tonic: 2, mode: "minor" }, now: { tonic: 7, mode: "major" }, source: "room", nowSource: "room", chord: { root: 0, quality: "maj" }, bpm: null, harmony: "ok" },
    "no chroma, but local keys: a tie goes to the first; the strip ends in G major; the tempo not locked: null");
  assert.equal(nowFacts(L, cols.slice(0, -1)).bpm, 118);
  assert.equal(nowFacts(L, []).key, null);
});

test("the view's state: nothing playing, no board, too quiet, started before the analysis, drawing; rotation after 30 s", () => {
  const L = parseLandscape(landscapeSensor({ n: 60 }));
  assert.equal(landscapeState(L, { state: "paused", attributes: {} }, UNTIL).reason, "nothing_playing");
  assert.equal(landscapeState(null, playerAt(UNTIL, 40), UNTIL).reason, "landscape_no_board");
  assert.equal(landscapeState(null, { state: "idle" }, UNTIL).reason, "nothing_playing");
  const quiet = parseLandscape(landscapeSensor({ n: 60, music: () => 0.2 }));
  assert.equal(landscapeState(quiet, playerAt(UNTIL, 40), UNTIL).reason, "landscape_quiet");
  const none = parseLandscape(landscapeSensor({ n: 0 }));
  assert.equal(landscapeState(none, playerAt(UNTIL, 40), UNTIL).reason, "landscape_late");
  assert.equal(landscapeState(none, playerAt(UNTIL, 6), UNTIL).reason, null, "the first 10 s: still drawing nothing, no reason");
  const s = landscapeState(L, playerAt(UNTIL, 40), UNTIL);
  assert.equal(s.reason, null); assert.equal(s.cols.length, 10); assert.equal(s.rotate, true);
  assert.equal(landscapeState(L, playerAt(UNTIL, 20), UNTIL).rotate, false, "20 s of columns: not yet in rotation");
  assert.equal(BANDS_HZ.length, 24);
});

// -- SPEC-095: the key from the player's signal ------------------------------------------------
const A_MAJOR = 9, E_MINOR = 16;

test("reference: key_ref wins per column, keySource names it, the room's key is kept", () => {
  const L = parseLandscape(landscapeSensor({ n: 3, key: () => E_MINOR, keyRef: (i) => [A_MAJOR, null, null][i],
    musicRef: (i) => [1, 0, 0][i] }));
  assert.deepEqual(L.key, [{ tonic: 9, mode: "major" }, { tonic: 4, mode: "minor" }, { tonic: 4, mode: "minor" }]);
  assert.deepEqual(L.keySource, ["player", "room", "room"]);
  assert.deepEqual(L.keyRoom[0], { tonic: 4, mode: "minor" });
  assert.deepEqual(L.musicRef, [1, 0, 0]);
  const plain = parseLandscape(landscapeSensor({ n: 2, key: () => E_MINOR }));
  assert.deepEqual(plain.keySource, ["room", "room"]);
  assert.deepEqual(plain.keyRef, [null, null]);
});

test("reference: player columns, then room columns, give two runs with their sources", () => {
  const L = parseLandscape(landscapeSensor({ n: 20, key: () => A_MAJOR, keyRef: (i) => (i < 10 ? A_MAJOR : null) }));
  const cols = [...Array(20).keys()];
  const runs = keyRuns(L, cols);
  assert.deepEqual(runs.map((r) => [r.from, r.to, r.source]), [[0, 9, "player"], [10, 19, "room"]]);
  const f = nowFacts(L, cols);
  assert.equal(f.source, "player", "the track key's winning votes are the player's (10 to 10: the player's wins a tie)");
  assert.equal(f.nowSource, "room");
});

test("reference: a column the boards missed but the player played counts as music", () => {
  const L = parseLandscape(landscapeSensor({ n: 12, music: () => 0, key: () => null, keyRef: () => A_MAJOR, musicRef: () => 1 }));
  const cols = [...Array(12).keys()];
  assert.equal(musicSeconds(L, cols), 48);
  const tk = trackKey(L, cols);
  assert.equal(tk.code, A_MAJOR); assert.equal(tk.source, "player");
});
