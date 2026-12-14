import { test } from "node:test";
import assert from "node:assert/strict";
import { OnsetWatch, Waves, imageSources, loudness, C, SLOW, ONSET_DB, HOLD_MS, HIT_GAP_MS, MAX_HITS, QUIET_DB, LOUD_DB } from "./modes-wave.js";

// A type-1 frame whose band-0 onset in block `b` rose by `db` (bytes are block-major, value dB × 8).
const frame = (seq, { b = 3, db = 6, grid = 1000, ageMs = 50 } = {}) => {
  const onsets = new Uint8Array(16);
  if (b != null) onsets[b * 4] = Math.round(db * 8);
  return { onsets, seq, grid, ageMs };
};

test("OnsetWatch: a band-0 rise of ONSET_DB starts a hit at its block's screen time; the same frame twice gives one", () => {
  const w = new OnsetWatch();
  const [h] = w.push(frame(1, { b: 1, db: ONSET_DB }), 1000);
  assert.ok(h, "a hit");
  assert.ok(Math.abs(h.atMs - (1000 - 50 - 2 * (512 / 48)) ) < 0.01, `at ${h.atMs}`);
  assert.equal(h.db, ONSET_DB);
  assert.deepEqual(w.push(frame(1, { b: 1, db: 9 }), 1010), [], "the same seq again");
  assert.deepEqual(new OnsetWatch().push(frame(2, { db: ONSET_DB - 0.5 }), 1000), [], "below the threshold");
});

test("OnsetWatch: a band above band 0 never starts a hit; the hold-off keeps one hit per kick", () => {
  const w = new OnsetWatch();
  const f = frame(1, { b: null });
  f.onsets[1] = 200;                                   // block 0, band 1 (150–800 Hz)
  assert.deepEqual(w.push(f, 1000), []);
  assert.equal(w.push(frame(2, { b: 0 }), 1000).length, 1);
  assert.equal(w.push(frame(3, { b: 0 }), 1000 + HOLD_MS - 20).length, 0, "within the hold-off");
  assert.equal(w.push(frame(4, { b: 0 }), 1000 + HOLD_MS + 20).length, 1);
});

test("OnsetWatch: the board's clock time from the grid; none without a clock", () => {
  const [h] = new OnsetWatch().push(frame(1, { b: 3, grid: 480 }), 1000);
  assert.equal(h.tsfUs, (480 * 1024 * 1e6) / 48000);
  assert.equal(new OnsetWatch().push(frame(1, { grid: -1 }), 1000)[0].tsfUs, null);
});

const ROOM = { sources: [[1, 0.3], [3, 0.3]], boards: [{ key: "a", at: [1, 0.8] }], diag: Math.hypot(4, 5) };

test("one board: the front leaves the speakers at the hit, runs at c / SLOW and is gone after one crossing", () => {
  const w = new Waves(ROOM);
  w.push(new Map([["a", frame(1, { b: 3, db: 12, ageMs: 0 })]]), 1000);
  assert.equal(w.hits.length, 1);
  const emit = w.hits[0].emitMs;
  assert.ok(Math.abs(emit - (1000 - (0.5 / C) * 1000)) < 0.01, "the sound left 0.5 m earlier");
  const at = (ms) => w.frame(emit + ms, 0.4);
  assert.ok(Math.abs(at(300).fronts[0].r - (C / SLOW) * 0.3) < 1e-6, "4.1 m after 0.3 s");
  assert.ok(at(0).fronts[0].alpha > 0.99, "full strength at 12 dB");
  assert.equal(at(w.lifeMs() + 1).fronts.length, 0);
  assert.ok(Math.abs(w.lifeMs() - w.crossMs()) < 1e-9, "the front runs for one diagonal");
  // The board lights when the slowed front reaches it (0.5 m: 36 ms slowed), not before.
  const reach = (0.5 / C) * 1000 * SLOW;
  assert.equal(at(reach - 5).boards.get("a") ?? 0, 0);
  assert.ok(at(reach + 5).boards.get("a") > 0.5);
});

test("the room rings after the front's first crossing and fades by 60 dB over the lead's decay", () => {
  const w = new Waves(ROOM);
  w.push(new Map([["a", frame(1, { db: 12, ageMs: 0 })]]), 1000);
  const emit = w.hits[0].emitMs, half = w.crossMs();
  assert.equal(w.frame(emit + half - 10, 0.5).ring, 0);
  assert.ok(w.frame(emit + half + 1, 0.5).ring > 0.95);
  assert.ok(Math.abs(w.frame(emit + half + 500, 0.5).ring - 1e-3) < 1e-4, "−60 dB at T60");
});

test("several clocked boards: one hit; each board lights at its measured arrival × SLOW", () => {
  const space = { ...ROOM, boards: [{ key: "a", at: [1, 0.8] }, { key: "b", at: [2, 4.5] }] };
  const w = new Waves(space);
  // Board b heard it one grid step (21.3 ms) after a: its frame arrives a little later on screen.
  w.push(new Map([["a", frame(1, { grid: 1000, ageMs: 0, db: 12 })], ["b", null]]), 1000);
  w.push(new Map([["a", null], ["b", frame(1, { grid: 1001, ageMs: 0, db: 12 })]]), 1021);
  assert.equal(w.hits.length, 1, "merged");
  const hit = w.hits[0];
  assert.equal(hit.heard.size, 2);
  const lead = (0.5 / C) * 1000;
  const reachB = (lead + (1024 / 48000) * 1000) * SLOW;
  assert.equal(w.frame(hit.emitMs + reachB - 5, 0.4).boards.get("b") ?? 0, 0);
  assert.ok(w.frame(hit.emitMs + reachB + 5, 0.4).boards.get("b") > 0.5);
});

test("calm: a hit within HIT_GAP_MS of the last is dropped, and at most MAX_HITS are kept", () => {
  const w = new Waves(ROOM);
  let seq = 1;
  const hitAt = (ms) => w.push(new Map([["a", frame(seq++, { db: 12, ageMs: 0 })]]), ms);
  hitAt(1000);
  hitAt(1000 + HIT_GAP_MS - 50);
  assert.equal(w.hits.length, 1, "too soon after the last hit");
  for (let i = 1; i <= MAX_HITS + 2; i++) hitAt(1000 + i * (HIT_GAP_MS + 10));
  assert.equal(w.hits.length, MAX_HITS);
});

test("imageSources keeps only each speaker's nearest walls when asked", () => {
  const box = [[0, 0], [4, 0], [4, 5], [0, 5]];
  const im = imageSources([[1, 0.3]], [box], 2).map((p) => p.map((v) => +v.toFixed(6)));
  assert.deepEqual(im, [[1, -0.3], [-1, 0.3]]);
});

test("imageSources mirrors each speaker across each wall", () => {
  const box = [[0, 0], [4, 0], [4, 5], [0, 5]];
  const im = imageSources([[1, 0.3]], [box]).map((p) => p.map((v) => +v.toFixed(6)));
  assert.deepEqual(im, [[1, -0.3], [-1, 0.3], [7, 0.3], [1, 9.7]], "nearest wall first");
});

test("loudness: dark for quiet music, full only when the bass is really loud", () => {
  assert.equal(loudness(QUIET_DB - 5), 0);
  assert.equal(loudness(-Infinity), 0);
  assert.equal(loudness(LOUD_DB + 5), 1);
  assert.ok(loudness(55) > 0.25 && loudness(60) < 0.6, "quiet listening (55–60 dB) shows colour, not a full-orange room");
  assert.ok(Math.abs(loudness((QUIET_DB + LOUD_DB) / 2) - 0.5) < 1e-9);
});
