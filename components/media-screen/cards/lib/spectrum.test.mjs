import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BANDS, SECTORS, HOP_MS, WINDOW_MS, RANGE_DB, FREE_TURN_MS, groupOf, BandScale, SpectrumRing, freePhase,
  spectrumBoard, laeqOf, QuietWatch, wheelMap, radarFade, RADAR_FLOOR, SpectrumBars, barTurn, barAlpha, grain, BarPaint, barPaintMap, PAINT_SUB, PAINT_RAD, PAINT_FADE_MS, BARS_RANGE_DB, SHAPE_SHARE, PULSE_BIAS_DB, PULSE_DB, PEAK_HOLD_MS, HOLD_BOARD_MS, groupTops,
} from "./spectrum.js";

const flat = (db) => new Float32Array(BANDS).fill(db);
const frame = (grid, bands, ageMs = 0) => ({ grid, ageMs, bands });
// a turn of 1 600 ms (150 BPM) starting at t = 0
const TURN = 1600;
const phaseOf = (t) => ((t / TURN) % 1 + 1) % 1;
// where a frame first seen at `now` (age 0) is painted: its window's middle hop
const centreEnd = (now) => now - (WINDOW_MS - HOP_MS) / 2;

test("the band groups split as the Rhythm rows: bass to 125 Hz, middle to 3.15 kHz, treble above", () => {
  assert.deepEqual([0, 8, 9, 21, 22, 30].map(groupOf), [0, 0, 1, 1, 2, 2]);
});

test("each ring against its own loudest of 10 s: 18 dB under it is nothing, the top full, squared", () => {
  const s = new BandScale();
  const db = flat(-60); db[0] = -20;
  for (let t = 0; t < 2000; t += 40) s.add(db, t);
  assert.equal(s.level(0, -20), 1);
  assert.equal(s.level(0, -20 - RANGE_DB), 0);
  assert.equal(s.level(5, -60), 1, "a quiet band against its own top, not the bass's");
  assert.ok(Math.abs(s.level(5, -69) - 0.25) < 1e-6, "half the range: a quarter (squared)");
  assert.equal(s.level(5, -127.5), 0, "below −127 dBFS draws nothing");
});

test("a frame lands in the sectors of its place in the turn", () => {
  const ring = new SpectrumRing();
  for (let i = 0; i < 20; i++) ring.feed("a", frame(i, flat(-50)), i * 300, phaseOf, TURN);  // a scale first
  ring.clear();
  const now = 800 + (WINDOW_MS - HOP_MS) / 2;     // centre end at 800 ms: phase 0.5
  const db = flat(-50);
  ring.feed("a", frame(99, db), now, phaseOf, TURN);
  const sEnd = Math.floor(phaseOf(centreEnd(now)) * SECTORS), sStart = Math.floor(phaseOf(centreEnd(now) - HOP_MS) * SECTORS);
  assert.equal(sEnd, SECTORS / 2);
  for (let s = sStart; s <= sEnd; s++) assert.ok(ring.get(s, 3) > 0.9, `sector ${s} painted`);
  assert.equal(ring.get(sEnd + 2, 3), 0, "past the frame: nothing");
  assert.equal(ring.get(sStart - 2, 3), 0, "before the frame: nothing");
});

test("a frame already taken is skipped; a skipped frame's sectors take the next one's value", () => {
  const ring = new SpectrumRing();
  assert.equal(ring.feed("a", frame(1, flat(-50)), 100, phaseOf, TURN), true);
  assert.equal(ring.feed("a", frame(1, flat(-50)), 120, phaseOf, TURN), false);
  ring.clear();
  ring.feed("a", frame(2, flat(-50)), 400, phaseOf, TURN);
  // three hops later (two frames never arrived): the gap from the last end is filled
  const later = 400 + 3 * HOP_MS;
  ring.feed("a", frame(5, flat(-50)), later, phaseOf, TURN);
  const a = Math.floor(phaseOf(centreEnd(400)) * SECTORS), b = Math.floor(phaseOf(centreEnd(later)) * SECTORS);
  for (let s = a; s <= b; s++) assert.ok(ring.get(s, 10) > 0, `sector ${s} filled`);
});

test("a gap over a quarter turn (a pause) is not filled", () => {
  const ring = new SpectrumRing();
  ring.feed("a", frame(1, flat(-50)), 100, phaseOf, TURN);
  ring.clear();
  ring.lastEnd = phaseOf(centreEnd(100));
  ring.feed("a", frame(30, flat(-50)), 100 + 0.5 * TURN, phaseOf, TURN);
  const mid = Math.floor(phaseOf(100 + 0.25 * TURN) * SECTORS);
  assert.equal(ring.get(mid, 10), 0);
});

test("memory: a cell falls to a quarter over four turns", () => {
  const ring = new SpectrumRing();
  ring.cells.fill(1);
  ring.decay(0, TURN);
  for (let t = 16; t <= 4 * TURN; t += 16) ring.decay(t, TURN);
  assert.ok(Math.abs(ring.cells[0] - 0.25) < 0.01, `${ring.cells[0]}`);
});

test("the free turn: 2 s round without a beat", () => {
  assert.equal(freePhase(0), 0);
  assert.equal(freePhase(FREE_TURN_MS / 4), 0.25);
  assert.equal(freePhase(FREE_TURN_MS * 3 + 500), 0.25);
});

test("the board: kept while live, else the tracker's, else the first live one", () => {
  const live = new Set(["a", "b"]);
  const feed = { latest: (mac) => (live.has(mac) ? { bands: flat(-50) } : null) };
  assert.equal(spectrumBoard(feed, "b", { boardMac: "a" }, ["a", "b"]), "b", "no hopping");
  assert.equal(spectrumBoard(feed, null, { boardMac: "a" }, ["b"]), "a");
  assert.equal(spectrumBoard(feed, "c", null, ["c", "b"]), "b", "the current one went stale");
  assert.equal(spectrumBoard(feed, null, null, ["x"]), null);
});

test("LAeq from a type-4 payload; too quiet after 3 s under 35 dB", () => {
  const levels = (db) => { const b = new Uint8Array(22); new DataView(b.buffer).setInt16(0, db === null ? -32768 : Math.round(db * 10), true); return b; };
  assert.equal(laeqOf({ body: levels(42.5) }), 42.5);
  assert.equal(laeqOf({ body: levels(null) }), null);
  const q = new QuietWatch();
  assert.equal(q.quiet(0), false, "nothing seen: not quiet (unknown)");
  q.note({ grid: 1, body: levels(60) }, 0);
  q.note({ grid: 2, body: levels(30) }, 1000);
  q.note({ grid: 3, body: levels(30) }, 2000);
  assert.equal(q.quiet(2500), false, "loud 2.5 s ago");
  q.note({ grid: 4, body: levels(30) }, 3000);
  q.note({ grid: 5, body: levels(30) }, 4000);
  assert.equal(q.quiet(4000), true);
  assert.equal(q.quiet(20000), false, "no level for long: unknown, not quiet");
});

test("the wheel's map: bass inside, treble outside, sector 0 at the top, clockwise", () => {
  const D = 200, map = wheelMap(D, 30, 98, 4);
  const at = (x, y) => map[y * D + x];
  assert.equal(at(100, 100), -1, "the hole");
  assert.equal(at(0, 0), -1, "outside");
  const top = at(101, 100 - 32), topOuter = at(101, 100 - 97);
  assert.equal(Math.floor(top / BANDS), 0); assert.equal(top % BANDS, 0, "innermost ring: band 0");
  assert.equal(topOuter % BANDS, 30, "outermost ring: band 30");
  const right = at(100 + 60, 101);
  assert.equal(Math.floor(right / BANDS), SECTORS / 4 - 1 + (right / BANDS >= SECTORS / 4 ? 1 : 0), "a quarter turn clockwise");
});

test("Amendment 1: a new turn replaces the last one's cells, it does not keep their maximum", () => {
  const ring = new SpectrumRing();
  ring.paint(0.1, 0.12, new Float32Array(BANDS).fill(1));
  ring.paint(0.1, 0.12, new Float32Array(BANDS).fill(0.2));
  assert.ok(Math.abs(ring.get(Math.floor(0.1 * SECTORS), 4) - 0.2) < 1e-6);
});

test("Amendment 1: the radar dims what the hand passed, full just behind it, the floor just ahead", () => {
  const hand = 0.5, at = (phase) => radarFade(Math.floor(phase * SECTORS), hand);
  assert.ok(at(0.49) > 0.95, "just painted");
  assert.ok(at(0.51) < RADAR_FLOOR + 0.01, "about to be painted again");
  assert.ok(at(0.0) > at(0.75) && at(0.25) > at(0.0), "dimmer the longer ago");
  assert.equal(radarFade(3, null), 1, "reduced motion: no radar");
});

test("Amendment 1: the level is the newest LAeq, none after 3 s without one", () => {
  const levels = (db) => { const b = new Uint8Array(22); new DataView(b.buffer).setInt16(0, Math.round(db * 10), true); return b; };
  const q = new QuietWatch();
  assert.equal(q.level(0), null);
  q.note({ grid: 1, body: levels(71.6) }, 1000);
  assert.equal(q.level(1500), 71.6);
  assert.equal(q.level(4500), null);
});

test("Amendment 2 (scaled per group, SPEC-093 B1): bars rising fast, falling slower; the peak holds, then falls", () => {
  const bars = new SpectrumBars(), db = new Float32Array(BANDS).fill(-90);
  // the bass group: band 2 its top, band 6 half the range under it, band 4 out of it
  db[2] = -20; db[6] = -20 - BARS_RANGE_DB / 2; db[4] = -20 - 45;
  bars.feed({ grid: 1, bands: db }, 0);
  bars.step(0); bars.step(200);
  const steady = SHAPE_SHARE + (1 - SHAPE_SHARE) * PULSE_BIAS_DB / PULSE_DB;
  assert.ok(Math.abs(bars.shown[2] - steady) < 0.01, "the loudest band, steady: the full shape part and a little pulse");
  assert.ok(Math.abs(bars.shown[6] - (SHAPE_SHARE * 0.5 + (1 - SHAPE_SHARE) * bars.pulse[6])) < 0.02,
    "half the range: half the shape part, plus the pulse part (Amendment 4)");
  assert.equal(bars.shown[4], 0, "45 dB or more under the group's top: nothing");
  assert.equal(bars.feed({ grid: 1, bands: db }, 210), false, "the same frame is taken once");
  const quiet = Float32Array.from(db); quiet[2] = -90;
  bars.feed({ grid: 2, bands: quiet }, 220);
  bars.step(300);
  assert.ok(bars.shown[2] > 0.4 * steady, "falls slower than it rose");
  assert.ok(bars.peak[2] > steady - 0.01, "the peak holds");
  bars.step(220 + PEAK_HOLD_MS + 500);
  assert.ok(bars.peak[2] < steady - 0.1 && bars.peak[2] >= bars.shown[2], "then falls, never under the bar");
  bars.step(5000);
  assert.ok(bars.shown[6] < 0.01, "no frame for long: the bars fall to nothing");
});

test("SPEC-093 B1: a quiet treble fills against its own group's top, not the bass's", () => {
  const bars = new SpectrumBars(), db = new Float32Array(BANDS).fill(-127.5);
  // quiet listening: bass at 70 dB SPL, middle 55, treble 30-34 (40 dB under the bass)
  for (let b = 0; b <= 8; b++) db[b] = 70;
  for (let b = 9; b <= 21; b++) db[b] = 55;
  for (let b = 22; b <= 30; b++) db[b] = 30 + (b % 2) * 4;
  assert.deepEqual(groupTops(Float32Array.from(db)), [70, 55, 34]);
  let t = 0;
  for (; t < 2000; t += 43) bars.feed({ grid: t, bands: db }, t);
  bars.step(t); bars.step(t + 300);
  const steady = SHAPE_SHARE + (1 - SHAPE_SHARE) * PULSE_BIAS_DB / PULSE_DB;
  assert.ok(Math.abs(bars.shown[23] - steady) < 0.02, `the treble's loudest band is full (${bars.shown[23]})`);
  assert.ok(bars.shown[22] > 0.5 * steady, `4 dB under it still shows (${bars.shown[22]})`);
  assert.ok(Math.abs(bars.shown[4] - steady) < 0.02, "the bass is full too");
  assert.deepEqual(groupTops(null), [null, null, null]);
});

test("SPEC-093: a band at the room's floor draws nothing, no peak, and stays out of its group's top", () => {
  const bars = new SpectrumBars(), db = new Float32Array(BANDS).fill(50), floor = new Array(BANDS).fill(false);
  db[30] = 80; floor[30] = true;   // the microphones' self-noise, louder than the treble's music
  let t = 0;
  for (; t < 2000; t += 43) bars.feed({ grid: t, bands: db, floor }, t);
  bars.step(t); bars.step(t + 300);
  assert.equal(bars.shown[30], 0);
  assert.equal(bars.peak[30], 0);
  assert.ok(bars.shown[25] > 0.5, `the treble's other bands scale on their own top, not the floor's 80 dB (${bars.shown[25]})`);
  const ring = new SpectrumRing();
  ring.feed("room", { grid: 1, ageMs: 0, bands: db, floor }, 0, freePhase, 2000);
  const sector = ring.cells.findIndex((v) => v > 0) / BANDS | 0;
  assert.ok(ring.get(sector, 25) > 0, "the painted wheel paints the treble");
  assert.equal(ring.get(sector, 30), 0, "and leaves the floor band empty");
  ring.rescale();
  assert.equal(ring.scale.top, null, "a new source starts its scales again");
  bars.reset();
  assert.equal(bars.scale.top, null);
  assert.equal(bars.feed({ grid: t - 43, bands: db }, t + 400), true, "after a reset the same grid is a new frame");
});

test("Amendment 2: bass at the top, going clockwise", () => {
  assert.ok(barTurn(0) < 0.02 && barTurn(30) > 0.98);
});

test("Amendment 3: a bar's strength by its band's own level, the grid's 0.25 + 0.75 v; the grain is stable", () => {
  const bars = new SpectrumBars(), db = new Float32Array(BANDS).fill(-60);
  for (let t = 0; t < 3000; t += 40) bars.feed({ grid: t, bands: db }, t);
  const loud = Float32Array.from(db); loud[4] = -50;
  bars.feed({ grid: 9999, bands: loud }, 3040); bars.step(3040); bars.step(3240);
  assert.ok(bars.rel[4] > 0.9, "louder than its own top: bright");
  assert.equal(barAlpha(0), 0.25); assert.equal(barAlpha(1), 1);
  assert.equal(grain(3, 4, 5), grain(3, 4, 5));
  assert.ok(grain(3, 4, 5) >= 0 && grain(3, 4, 5) < 1 && grain(3, 4, 5) !== grain(3, 4, 6));
});

test("Amendment 4: the bars beat with the bass: a kick 8 dB over the last 0.6 s fills the bar, between kicks it sinks", () => {
  const bars = new SpectrumBars(), db = new Float32Array(BANDS).fill(-60); db[2] = -25;
  let t = 0;
  for (; t < 3000; t += 43) bars.feed({ grid: t, bands: db }, t);
  t -= 43; bars.step(t); bars.step(t + 250);
  const between = bars.shown[2];
  assert.ok(Math.abs(between - (SHAPE_SHARE + (1 - SHAPE_SHARE) * PULSE_BIAS_DB / PULSE_DB)) < 0.03, `steady: the shape and a little pulse (${between})`);
  const kick = Float32Array.from(db); kick[2] = -25 + PULSE_DB;
  bars.feed({ grid: 99999, bands: kick }, t + 290); bars.step(t + 290); bars.step(t + 350);
  assert.ok(bars.shown[2] > 0.95, `the kick fills the bar within 60 ms (${bars.shown[2]})`);
  bars.feed({ grid: 99998, bands: db }, t + 333); bars.step(t + 333); bars.step(t + 600);
  assert.ok(bars.shown[2] < between + 0.05, `and it sinks before the next beat (${bars.shown[2]})`);
});

test("Amendment 6: painted cells light up to the bar's length at its strength and fade above it", () => {
  const paint = new BarPaint(), bars = { shown: new Float32Array(BANDS), rel: new Float32Array(BANDS) };
  bars.shown[4] = 1; bars.rel[4] = 1;
  paint.update(bars, 0);
  const cell = (b, j, r) => paint.cells[(b * PAINT_SUB + j) * PAINT_RAD + r];
  assert.equal(cell(4, 1, PAINT_RAD - 1), 1, "the whole bar lit");
  assert.equal(cell(5, 1, 0), 0, "the next bar silent");
  bars.shown[4] = 0.5; paint.update(bars, PAINT_FADE_MS);
  assert.equal(cell(4, 0, 2), 1, "under the bar: still lit");
  assert.ok(Math.abs(cell(4, 0, PAINT_RAD - 1) - Math.exp(-1)) < 1e-6, "above it: fading");
  assert.ok(paint.grain.every((g) => g >= 0.72 && g <= 1));
});

test("Amendment 6: the painted map: cells inside the ring, gaps between bars, bass at the top", () => {
  const D = 200, map = barPaintMap(D, 40, 50);
  const at = (x, y) => map[y * D + x];
  assert.equal(at(100, 100), -1, "the hole");
  const a = -Math.PI / 2 + barTurn(0) * Math.PI * 2, r = 40 + 30;
  const top = at(Math.floor(100 + r * Math.cos(a)), Math.floor(100 + r * Math.sin(a)));
  assert.ok(top >= 0 && Math.floor(top / (PAINT_SUB * PAINT_RAD)) === 0, "at the first bar's angle, near the top: band 0");
  assert.equal(at(100, 100 - 40 - 30), -1, "straight up: the gap between the last and the first bar");
  assert.ok(map.some((k) => k >= 0 && Math.floor(k / (PAINT_SUB * PAINT_RAD)) === 30));
});

test("Amendment 7: the current board is kept through a short gap, left after a long silence", () => {
  const feed = { latest: (mac) => (mac === "b" ? {} : null) };
  assert.equal(spectrumBoard(feed, "a", null, ["a", "b"], 5000, 5000 - HOLD_BOARD_MS + 100), "a", "a gap: keep the board");
  assert.equal(spectrumBoard(feed, "a", null, ["a", "b"], 5000, 5000 - HOLD_BOARD_MS - 1), "b", "a long silence: move");
});
