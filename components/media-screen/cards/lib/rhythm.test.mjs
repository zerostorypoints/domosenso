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

test("the grid: onsets of the last four bars land on their step; empty without a beat", async () => {
  const { gridCells, STEPS } = await import("./rhythm.js");
  const r = { state: "locked", periodMs: 500, nextBeatAt: 10000, beatIndex: 16 };   // a bar starts at 10000
  const ring = { items: [] };
  for (let bar = 1; bar <= 4; bar++) ring.items.push({ at: 10000 - bar * 2000, ring: 0, db: 12 }, { at: 10000 - bar * 2000 + 500, ring: 1, db: 12 });
  const g = gridCells(ring, r, 10000 - 1);
  assert.equal(g.cells[0].length, STEPS);
  assert.ok(g.cells[0][0] > 0.5, "the bass on beat 1");
  assert.ok(g.cells[1][4] > 0.5, "the middle on beat 2");
  assert.equal(g.cells[2].reduce((a, b) => a + b, 0), 0);
  assert.equal(g.step, 15, "just before the bar's end");
  assert.equal(Math.max(...g.cells[0]), g.cells[0][0], "each row against its strongest step");
  assert.deepEqual(gridCells(ring, null, 10000).step, -1);
});

test("the grid's contrast: the groove's step full, a scattered hit faint", async () => {
  const { gridCells } = await import("./rhythm.js");
  const r = { state: "locked", periodMs: 500, nextBeatAt: 10000, beatIndex: 16 };
  const ring = { items: [] };
  for (let bar = 1; bar <= 4; bar++) ring.items.push({ at: 10000 - bar * 2000, ring: 0, db: 12 });
  ring.items.push({ at: 10000 - 2000 + 250, ring: 0, db: 4 });    // once, softly, on the second eighth
  const g = gridCells(ring, r, 9999);
  assert.ok(g.cells[0][0] > 0.9);
  assert.equal(g.cells[0][2], 0, "a stray hit under a quarter of the row's strongest is not drawn");
});

test("the shown beat follows a corrected prediction smoothly, jumps on a new lock", async () => {
  const { BeatClock, beatAt } = await import("./rhythm.js");
  const c = new BeatClock();
  const r = { state: "locked", periodMs: 500, nextBeatAt: 1000, beatIndex: 4 };
  assert.equal(beatAt(c.follow(r, 1000), 1000), 4);
  // the tracker moves its beat 50 ms later (0.1 beat): one 16 ms frame takes up only a little of it
  const later = { ...r, nextBeatAt: 1050 };
  const b = beatAt(c.follow(later, 1016), 1016), target = beatAt(later, 1016), free = 4 + 16 / 500;
  assert.ok(Math.abs(b - free) < Math.abs(target - free) * 0.1, `no jump: ${b} vs ${target}`);
  // after two seconds at 60 frames a second the clock sits on the prediction
  let at = 1016; while (at < 3016) { at += 16; c.follow(later, at); }
  assert.ok(Math.abs(beatAt(c.follow(later, at + 16), at + 16) - beatAt(later, at + 16)) < 0.005);
  // a new lock half a bar off: taken at once
  const relock = { ...r, nextBeatAt: at + 16, beatIndex: 100 };
  assert.equal(beatAt(c.follow(relock, at + 32), at + 32), beatAt(relock, at + 32));
  assert.equal(c.follow(null, at + 48), null);
});

test("cells ease toward their new value, an emptied cell goes to zero", async () => {
  const { easeCells } = await import("./rhythm.js");
  const one = easeCells(null, [[1, 0]], 50);
  assert.ok(one[0][0] > 0.1 && one[0][0] < 0.3, `fades in: ${one[0][0]}`);
  let shown = [[1, 1]];
  for (let i = 0; i < 40; i++) shown = easeCells(shown, [[1, 0]], 50);
  assert.deepEqual(shown, [[1, 0]]);
});

test("an onset is a peak over its band's running level, once per hit", async () => {
  const ring = new OnsetRing();
  // steady music: every block's flux 3 dB; then one hit of 12 dB over two blocks
  const frame = (grid, db) => ({ grid, ageMs: 0, onsets: Uint8Array.from({ length: 16 }, () => db * 8) });
  for (let g = 0; g < 200; g++) ring.feed("m", frame(g, 3), g * 43);
  const before = ring.items.length;
  ring.feed("m", frame(200, 12), 200 * 43);
  assert.ok(before < 20, `steady blocks are no onsets (${before})`);
  assert.equal(ring.items.length - before, 3, "one per band for the hit's four blocks");
});

test("the Rhythm view's orange: deep on a light page, lighter on a dark one, whatever the cover", async () => {
  const { rhythmColour, RHYTHM_ORANGE } = await import("./rhythm.js");
  assert.equal(rhythmColour("#f2fbfb"), RHYTHM_ORANGE.light);
  assert.equal(rhythmColour("rgb(242, 251, 251)"), RHYTHM_ORANGE.light);
  assert.equal(rhythmColour("#000000"), RHYTHM_ORANGE.dark);
  assert.equal(rhythmColour("#2b2621"), RHYTHM_ORANGE.dark);
  assert.equal(rhythmColour(""), RHYTHM_ORANGE.dark);
});

test("one colour per band, the bass in the orange, distinct on both pages", async () => {
  const { bandColours, RHYTHM_ORANGE } = await import("./rhythm.js");
  const light = bandColours("#f6fbfb"), dark = bandColours("#000000");
  assert.equal(light[0], RHYTHM_ORANGE.light); assert.equal(dark[0], RHYTHM_ORANGE.dark);
  assert.equal(new Set(light).size, 3); assert.equal(new Set(dark).size, 3);
});
