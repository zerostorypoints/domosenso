import { test } from "node:test";
import assert from "node:assert/strict";
import { THIRD_OCTAVE, LIVE_BASS, LIVE_STEP_M, soundDots, radiation } from "./sound.js";
import {
  ease, share, dotRadius, noteCentroid, noteScale, parseColor, toLch, themeScheme, liveScheme, lobe,
  ActivityMeter, HitMeter, BALLISTICS, dbOf, riseOf,
} from "./live.js";

const NB = THIRD_OCTAVE.length;
const ROOM = [[0, 0], [6, 0], [6, 5], [0, 5]];
const SPEAKERS = [[1.5, 0.4], [4.5, 0.4]];
const SENSORS = [{ at: [3, 2] }, { at: [1, 4] }, { at: [5, 4] }];

test("the dots are a hexagonal lattice every 12 cm, all inside the walls", () => {
  const d = soundDots([ROOM], SPEAKERS, SENSORS, { height: 2.5 });
  assert.equal(d.step, LIVE_STEP_M);
  assert.ok(d.points.every(([x, y]) => x > 0 && x < 6 && y > 0 && y < 5));
  const ys = [...new Set(d.points.map((p) => p[1]))].sort((a, b) => a - b);
  assert.ok(Math.abs(ys[1] - ys[0] - (LIVE_STEP_M * Math.sqrt(3)) / 2) < 1e-3);
  const row = (y) => d.points.filter((p) => Math.abs(p[1] - y) < 1e-6).map((p) => p[0]);
  assert.ok(Math.abs(Math.abs(row(ys[1])[0] - row(ys[0])[0]) - LIVE_STEP_M / 2) < 1e-9, "every other row half a step over");
  // about one dot per 0.0125 m²
  assert.ok(Math.abs(d.n - 30 / ((LIVE_STEP_M ** 2 * Math.sqrt(3)) / 2)) < 60);
});

test("each bass band's pattern averages 1 over the dots, and the sensors have every band", () => {
  const d = soundDots([ROOM], SPEAKERS, SENSORS, { height: 2.5 });
  for (let b = 0; b < LIVE_BASS; b++) {
    let s = 0;
    for (let k = 0; k < d.n; k++) s += d.pattern[k * LIVE_BASS + b];
    assert.ok(Math.abs(s / d.n - 1) < 1e-3, `band ${b}`);
  }
  assert.equal(d.atSensors.length, SENSORS.length * NB);
  assert.ok(d.atSensors.every((v) => v >= 0.1));
  // a room mode: some dots well above the mean, some well under, in the lowest modal bands
  const b = THIRD_OCTAVE.indexOf(40);
  const v = Array.from({ length: d.n }, (_, k) => d.pattern[k * LIVE_BASS + b]);
  assert.ok(Math.max(...v) > 2 && Math.min(...v) < 0.5);
  assert.equal(soundDots([ROOM], [], SENSORS), null);
  // speakers against the y = 0 wall face +y, into the room
  d.facings.forEach(([fx, fy]) => assert.ok(Math.abs(fx) < 1e-9 && Math.abs(fy - 1) < 1e-9));
  // a pair near the side walls still faces the listener, not each other
  const side = soundDots([ROOM], [[0.3, 1], [5.7, 1]], SENSORS, { height: 2.5 });
  side.facings.forEach(([fx, fy]) => assert.ok(Math.abs(fx) < 1e-9 && fy > 0.99, `${fx},${fy}`));
});

test("ease reaches 63 % of a step (in dB) in its time constant, rising and falling", () => {
  const up = ease(10 ** 6, 10 ** 8, 0.35, 0.35, 1.2);
  assert.ok(Math.abs(dbOf(up) - (60 + 20 * (1 - Math.exp(-1)))) < 0.01);
  const down = ease(10 ** 8, 10 ** 6, 1.2, 0.35, 1.2);
  assert.ok(Math.abs(dbOf(down) - (80 - 20 * (1 - Math.exp(-1)))) < 0.01);
  assert.equal(ease(0, 5, 0.1, 1, 1), 5);
});

test("a dot is full at 94 dB, half its area 10 dB lower, gone in silence", () => {
  assert.equal(dotRadius(10 ** 9.4, 1), 1);
  assert.ok(Math.abs(dotRadius(10 ** 8.4, 1) - 0.5 ** 1.2) < 1e-9);
  assert.ok(dotRadius(10 ** 3, 1) < 0.01);
  assert.ok(dotRadius(0, 1) < 1e-9);
  assert.equal(share(120, 94), 1);
});

test("the note: deep bass at the low end, 100 Hz and up at the high end", () => {
  const only = (b) => Float64Array.from({ length: LIVE_BASS }, (_, i) => (i === b ? 1 : 0));
  assert.equal(noteCentroid(only(THIRD_OCTAVE.indexOf(31.5))), 0);
  assert.equal(noteCentroid(only(THIRD_OCTAVE.indexOf(100))), 1);
  assert.equal(noteCentroid(only(THIRD_OCTAVE.indexOf(250))), 1);
  assert.ok(noteCentroid(only(THIRD_OCTAVE.indexOf(50))) > 0.3 && noteCentroid(only(THIRD_OCTAVE.indexOf(50))) < 0.5);
  assert.equal(noteCentroid(new Float64Array(LIVE_BASS)), 0);
});

test("the notes' scale runs in OKLCH from low to high, the hue the short way round", () => {
  const navy = [40, 60, 140];
  const orange = [240, 140, 50];
  const s = noteScale(navy, orange);
  assert.equal(s.length, 33);
  s[0].forEach((v, i) => assert.ok(Math.abs(v - navy[i]) <= 1));
  s[32].forEach((v, i) => assert.ok(Math.abs(v - orange[i]) <= 1));
  // halfway is a colour (violet or red), not a grey
  assert.ok(toLch(s[16]).C > 0.08);
  // a grey end keeps the other's hue
  const g = noteScale([128, 128, 128], orange);
  assert.ok(Math.abs(toLch(g[16]).h - toLch(orange).h) < 3);
});

test("colours: CSS forms, a host's scheme over the theme's", () => {
  assert.deepEqual(parseColor("#fa0"), [255, 170, 0]);
  assert.deepEqual(parseColor("#102030"), [16, 32, 48]);
  assert.deepEqual(parseColor("rgb(1, 2, 3)"), [1, 2, 3]);
  assert.deepEqual(parseColor("rgba(1 2 3 / 50%)"), [1, 2, 3]);
  assert.equal(parseColor("var(--x)"), null);
  const theme = themeScheme({ text: "#eeeeee", accent: "#03a9f4", card: "#1c1c1c" }, true);
  assert.ok(toLch(theme.low).L < toLch(theme.high).L - 0.2);
  const host = liveScheme({ high: "#ff8800", fill_alpha: 0.3, low: "nonsense" }, theme);
  assert.deepEqual(host.high, [255, 136, 0]);
  assert.equal(host.fillAlpha, 0.3);
  assert.deepEqual(host.low, theme.low);
});

test("a lobe is round in the bass and forward in the treble, larger when louder", () => {
  assert.ok(Math.abs(radiation(THIRD_OCTAVE.indexOf(100), 1) - radiation(THIRD_OCTAVE.indexOf(100), -1)) < 1e-9);
  assert.ok(radiation(THIRD_OCTAVE.indexOf(8000), 1) > 3 * radiation(THIRD_OCTAVE.indexOf(8000), 0));
  const treble = Float64Array.from(THIRD_OCTAVE, (f) => (f >= 4000 ? 10 ** 7.2 : 0));
  const l = lobe(treble);
  const mid = l.length >> 1;
  assert.ok(l[mid] > 1.3 * l[0], "forward");
  assert.ok(Math.abs(l[0] - l[l.length - 1]) < 1e-6, "symmetric");
  const louder = lobe(treble.map((v) => v * 4));
  assert.ok(louder[mid] > l[mid]);
  assert.ok(Math.max(...lobe(treble.map((v) => v * 1e6))) <= 3 + 1e-9);
});

// A programme as the prototype's: a quiet intro, a busy drop with a 2 Hz kick that ducks everything
// (−8 dB on each beat), frames every 85 ms (the boards' fast rate).
function programme(seconds, kind) {
  const out = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < seconds * 1000; t += 85) {
    const beat = (t % 500) / 500;
    const duck = kind === "drop" ? -8 * Math.exp(-beat * 6) : 0;
    const kick = kind === "drop" && beat < 0.17 ? 12 : 0;
    const base = kind === "drop" ? 88 : 64;
    out.push({ t, S: Float64Array.from(THIRD_OCTAVE, (f) => 10 ** ((base + duck + (f < 120 ? kick : 0) + (rnd() - 0.5) * (kind === "drop" ? 6 : 1)) / 10)) });
  }
  return out;
}

// The dots' share of the floor over time (the mean dot area) and its flashes: opposing swings of at
// least 10 % of the full floor, a second.
function flashes(frames, seconds, b) {
  const disp = new Float64Array(NB).fill(1);
  const ink = [];
  let i = 0;
  for (let t = 0; t < seconds * 1000; t += 1000 / 30) {
    while (i + 1 < frames.length && frames[i + 1].t <= t) i++;
    for (let k = 0; k < NB; k++) disp[k] = b ? ease(disp[k], frames[i].S[k], 1 / 30, b.up, b.down) : frames[i].S[k];
    let e = 0;
    for (let k = 0; k < LIVE_BASS; k++) e += disp[k];
    ink.push(dotRadius(e / LIVE_BASS * 3, 1) ** 2);
  }
  let swings = 0;
  let dir = 0;
  let hi = ink[0];
  let lo = ink[0];
  for (const v of ink) {
    if (dir >= 0) {
      hi = Math.max(hi, v);
      if (hi - v >= 0.1) (swings++, (dir = -1), (lo = v));
    }
    if (dir <= 0) {
      lo = Math.min(lo, v);
      if (v - lo >= 0.1) (swings++, (dir = 1), (hi = v));
    }
  }
  return swings / 2 / seconds;
}

test("no flashing: the dots' easing keeps a beat-driven drop far under three flashes a second", () => {
  const drop = programme(20, "drop");
  assert.ok(flashes(drop, 20, null) > 1.5, "without easing the drop flashes (the test bites)");
  assert.ok(flashes(drop, 20, BALLISTICS.dots) < 0.3);
  assert.ok(flashes(programme(20, "intro"), 20, BALLISTICS.dots) < 0.1);
});

test("activity: about nothing on a steady quiet tone, high on a loud busy passage", () => {
  const quiet = new ActivityMeter();
  for (const f of programme(6, "intro")) quiet.push(f.S, f.t);
  assert.ok(quiet.value < 0.05, `quiet ${quiet.value}`);
  const busy = new ActivityMeter();
  for (const f of programme(6, "drop")) busy.push(f.S, f.t);
  assert.ok(busy.value > 0.5, `busy ${busy.value}`);
  const silent = new ActivityMeter();
  for (let t = 0; t < 3000; t += 85) silent.push(new Float64Array(NB).fill(1), t);
  assert.equal(silent.value, 0);
});

test("hits: a sharp rise in the mids and treble, at most one per 250 ms", () => {
  const m = new HitMeter();
  const flat = (db) => THIRD_OCTAVE.map(() => db);
  let t = 0;
  for (let k = 0; k < 20; k++) assert.equal(m.push(flat(60 + (k % 2) * 0.5), (t += 85)), 0);
  assert.ok(m.push(flat(75), (t += 85)) > 0);
  assert.equal(m.push(flat(60), (t += 85)), 0);
  assert.equal(m.push(flat(76), (t += 85)), 0, "too soon after the last");
  assert.equal(new HitMeter().push(flat(20), 0), 0);
});

test("the dots' scale follows the room: the mean dot about half its largest, a jump fills it", async () => {
  const { Reference, SCALE, fullAt } = await import("./live.js");
  const settled = (db) => {
    const ref = new Reference();
    for (let t = 0; t < 60; t += 0.04) ref.push(db, 0.04);
    return dotRadius(10 ** (db / 10), 1, fullAt("dots", ref.db));
  };
  for (const db of [61, 72, 88]) assert.ok(Math.abs(settled(db) - 0.5) < 0.08, `mean dot about half at ${db} dB: ${settled(db)}`);
  const ref = new Reference();
  for (let t = 0; t < 30; t += 0.04) ref.push(66, 0.04);
  ref.push(78, 0.04);
  assert.ok(ref.db < 67, "a jump moves the scale only a little at once");
  assert.ok(dotRadius(10 ** 7.8, 1, fullAt("dots", ref.db)) > 0.9, "so the loud passage fills the dots");
  const quiet = new Reference();
  quiet.push(20, 0.04);
  assert.equal(quiet.db, SCALE.floor, "silence keeps the floor");
});

test("the notes stay readable on a light field and on a dark one", async () => {
  const { readable } = await import("./live.js");
  const pale = [240, 220, 210];
  const [onLight] = readable([pale], [250, 246, 246]);
  assert.ok(toLch(onLight).L < toLch([250, 246, 246]).L - 0.29);
  const [dark] = readable([[30, 30, 60]], [13, 20, 32]);
  assert.ok(toLch(dark).L > toLch([13, 20, 32]).L + 0.29);
  const [kept] = readable([[255, 136, 0]], [13, 20, 32]);
  assert.deepEqual(kept, [255, 136, 0]);
});

test("the notes stretch over what the room holds: dots between bands 5 and 10 span the scale", async () => {
  const { NoteRange } = await import("./live.js");
  const range = new NoteRange();
  const room = Array.from({ length: 200 }, (_, i) => 5 + (5 * i) / 199);
  for (let t = 0; t < 10; t += 0.04) range.push(room, 0.04);
  assert.ok(range.t(5.5) < 0.25, `low ${range.t(5.5)}`);
  assert.ok(range.t(9.5) > 0.75, `high ${range.t(9.5)}`);
  // a song moving lower turns the room towards the low end, through the fixed part
  const lower = new NoteRange();
  const low = room.map((c) => c - 3);
  for (let t = 0; t < 10; t += 0.04) lower.push(low, 0.04);
  assert.ok(lower.t(4.5) < range.t(7.5) - 0.1);
  // one note everywhere: no stretch beyond minSpan, no NaN
  const flat = new NoteRange().push(new Array(50).fill(7), 0.04);
  assert.ok(Number.isFinite(flat.t(7)));
});

test("near hues still give distinct notes, and the speakers a colour of their own", async () => {
  const { lobeColour, NOTE_HUES } = await import("./live.js");
  const s = noteScale([199, 87, 94], [136, 111, 21]);
  let dh = Math.abs(toLch(s[32]).h - toLch(s[0]).h);
  if (dh > 180) dh = 360 - dh;
  assert.ok(dh > NOTE_HUES - 25, `hue span ${dh}`);
  const lob = toLch(lobeColour(s, [250, 247, 238]));
  let d = Math.abs(lob.h - toLch(s[16]).h) % 360;
  if (d > 180) d = 360 - d;
  assert.ok(d > 150, `lobe hue apart ${d}`);
  assert.ok(lob.L < 0.5);
});

test("note palettes: fixed rises in lightness, grey has no hue, the speakers stay apart", async () => {
  const { notePalette, lobeColour, liveScheme } = await import("./live.js");
  const dark = { field: [10, 5, 5], low: [199, 87, 94], high: [240, 144, 122] };
  const fixed = notePalette("fixed", dark);
  assert.ok(toLch(fixed[32]).L - toLch(fixed[0]).L > 0.4);
  const grey = notePalette("grey", dark);
  grey.forEach((c) => assert.ok(toLch(c).C < 0.02));
  const lobeGrey = toLch(lobeColour(grey, dark.field, dark.high));
  assert.ok(lobeGrey.C > 0.1);
  const light = notePalette("fixed", { ...dark, field: [250, 247, 238] });
  assert.ok(toLch(light[32]).L < toLch(light[0]).L, "on a light field the high notes are the dark ones");
  assert.equal(liveScheme({ notes: "grey" }, { field: [0, 0, 0] }).notes, "grey");
  assert.equal(liveScheme({ notes: "nonsense" }, { field: [0, 0, 0] }).notes, undefined);
});

test("the boards put the model right: at a sensor the map follows its error, far away the mean", async () => {
  const { sensorWeights, Residual, FIT } = await import("./live.js");
  const sensors = [[0, 0], [5, 0]];
  const pts = [[0, 0], [5, 0], [2.5, 0]];
  const w = sensorWeights(pts, sensors);
  const res = new Residual(2);
  res.push([70, 60], [66, 62], 0);
  assert.ok(Math.abs(10 * Math.log10(res.factor(w, 0)) - 4) < 0.6, "near the first board +4 dB");
  assert.ok(Math.abs(10 * Math.log10(res.factor(w, 1)) + 2) < 0.6, "near the second −2 dB");
  assert.ok(Math.abs(10 * Math.log10(res.factor(w, 2)) - 1) < 0.1, "between them the mean");
  res.push([90, NaN], [60, 62], 1);
  assert.ok(res.db[0] <= FIT.limit && res.db[0] > 4, "a jump is limited and followed slowly");
  assert.equal(res.db[1], -2, "a board without a frame keeps its error");
  assert.equal(new Residual(2).factor(w, 0), 1, "no board seen: the model alone");
});

test("the model is softened: no dot more than 6 dB under its band's mean, nodes blurred", async () => {
  const { softenPattern, SOFT } = await import("./sound.js");
  const pts = [];
  for (let x = 0; x < 4; x += 0.12) for (let y = 0; y < 1; y += 0.12) pts.push([x, y]);
  // a hard node: every third column silent
  const pat = Float32Array.from(pts, ([x]) => (Math.abs(x - 2) < 0.07 ? 0.001 : 1.2));
  softenPattern(pts, pat, 1);
  const db = Array.from(pat, (v) => 10 * Math.log10(v));
  assert.ok(Math.min(...db) > -SOFT.floorDb - 0.5, `deepest ${Math.min(...db)}`);
  assert.ok(Math.abs(pat.reduce((a, v) => a + v, 0) / pat.length - 1) < 1e-4, "mean kept at 1");
  const at = (x) => pat[pts.findIndex(([px, py]) => Math.abs(px - x) < 0.06 && py < 0.1)];
  assert.ok(at(2) > 0.5, "the node is filled in part");
});

test("the speakers take a grey cover's tint as it is, not a raised colour", async () => {
  const { notePalette, lobeColour } = await import("./live.js");
  const field = [3, 3, 3];
  const grey = notePalette("grey", { field });
  const pinkGrey = toLch(lobeColour(grey, field, [194, 188, 189]));
  assert.ok(pinkGrey.C < 0.04, `chroma ${pinkGrey.C}`);
  assert.ok(pinkGrey.L > toLch(grey[32]).L + 0.15, "lighter than the lightest dot");
  const blue = toLch(lobeColour(grey, field, [40, 90, 200]));
  assert.ok(Math.abs(blue.h - toLch([40, 90, 200]).h) < 3 && blue.C > 0.1);
});

const stepAfter = (up, down, s = 0.1, n = 3) => {
  let v = 10 ** 6;                                         // 60 dB, then a 20 dB step to 80
  for (let i = 0; i < n; i++) v = ease(v, 10 ** 8, s / n, up, down);
  return 80 - dbOf(v);
};

test("readings from Home Assistant ease as before: dots 0.25 s, lobes 0.12 s (SPEC-084 Ruling 34)", () => {
  assert.equal(BALLISTICS.dots.up, 0.25);
  assert.equal(BALLISTICS.lobes.up, 0.12);
  for (const layer of ["dots", "lobes"]) {
    assert.equal(riseOf(layer, false), BALLISTICS[layer].up);
    assert.ok(stepAfter(riseOf(layer, false), BALLISTICS[layer].down) > 5, layer); // still far from the step
  }
});

test("readings from the live feed rise in 0.03 s: within 1 dB of a 20 dB step in 0.1 s (SPEC-084)", () => {
  for (const layer of ["dots", "lobes"]) {
    assert.equal(riseOf(layer, true), 0.03);
    const left = stepAfter(riseOf(layer, true), BALLISTICS[layer].down);
    assert.ok(left < 1, `${layer}: ${left} dB left`);
  }
  assert.equal(riseOf("dots", true, true), BALLISTICS.reduced.up, "reduced motion wins");
});
