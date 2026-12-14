import { test } from "node:test";
import assert from "node:assert/strict";
import { RhythmWatch, OnsetRing, barPhase, litTick, flashEvery, pickBoard, BLOCK_MS } from "./rhythm.js";

const rhythm = (bpm, over = {}) => ({ bpm, confidence: 0.8, state: "locked", periodMs: 60000 / bpm, nextBeatAt: 1000, beatIndex: 8, ageMs: 20, ...over });

/** Flashes (a tick turning lit) in one second of 60 fps frames from t0. */
function flashes(r, t0 = 1000) {
  let n = 0, was = -1;
  for (let t = t0; t < t0 + 1000; t += 1000 / 60) {
    const lit = litTick(r, t);
    if (lit !== -1 && lit !== was) n++;
    was = lit;
  }
  return n;
}

test("the bar's phase: beat 8 (a multiple of four) starts a bar, each beat a quarter", () => {
  const r = rhythm(120);
  assert.equal(barPhase(r, 1000), 0);
  assert.equal(barPhase(r, 1500), 0.25);
  assert.equal(barPhase(r, 2750), 0.875);
  assert.equal(barPhase(r, 500), 0.75, "before the predicted beat: the end of the previous bar");
});

test("a passed tick is lit for 120 ms, the one the hand passed", () => {
  const r = rhythm(120);
  assert.equal(litTick(r, 1000), 0);
  assert.equal(litTick(r, 1119), 0);
  assert.equal(litTick(r, 1121), -1);
  assert.equal(litTick(r, 1510), 1);
  assert.equal(litTick({ ...r, state: "searching" }, 1000), -1, "searching: no beat is trusted");
  assert.equal(litTick({ ...r, state: "held" }, 1000), 0, "held: the last lock keeps pulsing");
});

test("at most three flashes a second: at 200 BPM every second tick lights", () => {
  assert.equal(flashEvery(60000 / 180), 1);
  assert.equal(flashEvery(60000 / 200), 2);
  assert.ok(flashes(rhythm(200)) <= 3, `${flashes(rhythm(200))} flashes at 200 BPM`);
  assert.ok(flashes(rhythm(180)) <= 3);
  assert.equal(flashes(rhythm(120)), 2);
  const r = rhythm(200);
  const lit = new Set();
  for (let t = 1000; t < 4000; t += 5) { const k = litTick(r, t); if (k >= 0) lit.add(k); }
  assert.deepEqual([...lit].sort(), [0, 2], "the bar's first and third ticks");
});

test("available for 10 s after the last lock or hold", () => {
  const w = new RhythmWatch();
  assert.equal(w.recent(0), false);
  w.note({ state: "searching" }, 0);
  assert.equal(w.recent(0), false, "searching alone is not enough");
  w.note({ state: "locked" }, 100);
  assert.equal(w.recent(10100), true);
  assert.equal(w.recent(10101), false);
  w.note({ state: "held" }, 20000);
  assert.equal(w.recent(25000), true);
  w.note(null, 26000);
  assert.equal(w.recent(29000), true, "null does not end it at once");
});

test("onsets: each frame once, placed before its grid, on the band's ring, the last four bars", () => {
  const ring = new OnsetRing();
  const onsets = new Uint8Array(16);
  onsets[0] = 80;        // block 0, bass, 10 dB
  onsets[1 * 4 + 1] = 24; // block 1, 150-800 Hz, 3 dB -> middle ring
  onsets[2 * 4 + 2] = 8;  // block 2, 0.8-4 kHz, 1 dB -> below the threshold
  onsets[3 * 4 + 3] = 200; // block 3, treble, 25 dB
  const msg = { grid: 100, ageMs: 30, onsets };
  ring.feed("aa", msg, 5000);
  ring.feed("aa", msg, 5016);
  assert.equal(ring.items.length, 3, "the same frame is taken once; a weak flux is no onset");
  const [bass, mid, treble] = ring.items;
  assert.ok(Math.abs(bass.at - (5000 - 30 - 3.5 * BLOCK_MS)) < 1e-9);
  assert.deepEqual([bass.ring, mid.ring, treble.ring], [0, 1, 2]);
  const r = rhythm(120, { nextBeatAt: 5200, beatIndex: 0 });
  const dots = ring.dots(r, 5000);
  assert.equal(dots.length, 3);
  assert.equal(dots[2].size, 1, "strong flux: the largest dot");
  assert.ok(dots.every((d) => d.fade > 0.99 && d.phase > 0.85 && d.phase < 0.9), "fresh, just before the bar's first beat");
  assert.equal(ring.dots(r, 5000 + 8000).length, 0, "older than four bars of 120 BPM: gone");
});

test("the board: the one the rhythm names, else the loudest with a frame", () => {
  const frames = { a: { bands: Float32Array.from({ length: 31 }, () => -40) }, b: { bands: Float32Array.from({ length: 31 }, () => -30) } };
  const feed = { latest: (mac) => frames[mac] ?? null };
  assert.equal(pickBoard(feed, { boardMac: "a" }, ["a", "b"]), "a");
  assert.equal(pickBoard(feed, { boardMac: "z" }, ["a", "b"]), "b", "a named board without a frame: the loudest");
  assert.equal(pickBoard(feed, null, ["a", "b", null]), "b");
  assert.equal(pickBoard(feed, null, []), null);
});

test("the strip: onsets of the last 4 s, now near the right edge", async () => {
  const { stripBars, STRIP_NOW } = await import("./rhythm.js");
  const ring = { items: [{ at: 1000, ring: 0, db: 12 }, { at: 9000, ring: 2, db: 2 }, { at: 10000, ring: 1, db: 7 }] };
  const bars = stripBars(ring, 10000);
  assert.equal(bars.length, 2, "the one 9 s old is gone");
  assert.ok(Math.abs(bars[1].x - STRIP_NOW) < 1e-9 && Math.abs(bars[1].size - 0.5) < 1e-9);
  assert.ok(Math.abs(bars[0].x - STRIP_NOW * 0.75) < 1e-9 && bars[0].size === 0);
});

test("the strip's beat lines: only for a trusted beat, the next one ahead of now", async () => {
  const { beatLines, STRIP_NOW } = await import("./rhythm.js");
  const r = { state: "locked", periodMs: 500, nextBeatAt: 10200, beatIndex: 20 };
  const lines = beatLines(r, 10000);
  assert.equal(lines.filter((l) => !l.ahead).length, 8, "4 s at 120 BPM");
  assert.equal(lines.filter((l) => l.ahead).length, 1);
  assert.ok(lines.every((l) => l.x >= 0 && l.x <= 1));
  assert.ok(lines.find((l) => l.ahead).x > STRIP_NOW);
  assert.deepEqual(beatLines({ ...r, state: "searching" }, 10000), []);
});
