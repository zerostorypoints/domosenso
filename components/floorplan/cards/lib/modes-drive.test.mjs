import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBass, parseDecay, parseReverbBands, roomThirds, shareThirds, fitBass, ModeDrive, thirdOf, BIN_HZ, mostActive, tickActivity } from "./modes-drive.js";
import { roomModes } from "./modes.js";

// A hand-made room: the drive and the fit read only the modes' f, decay, couple and atBoards, so the
// tests need no solve. Shapes are a 4 × 5 m box's cos·cos at the boards.
const LX = 4, LY = 5;
const BOARDS = [
  { key: "a", x: 0.4, y: 0.7 }, { key: "b", x: 3.3, y: 1.1 }, { key: "c", x: 2.1, y: 4.6 },
  { key: "d", x: 0.9, y: 3.2 }, { key: "e", x: 3.7, y: 4.1 },
];
const SPEAKERS = [{ x: 0.5, y: 0.3 }, { x: 3.5, y: 0.3 }];
const phi = (m, n, x, y) => Math.cos((m * Math.PI * x) / LX) * Math.cos((n * Math.PI * y) / LY);
// f chosen apart from the box's own so the bins cover each mode alone or in a pair (57 / 58 Hz). With
// the speakers symmetric, (1,0) and (1,1) have coupling 0.
const SPEC = [
  { f: 34.3, m: 0, n: 1 }, { f: 42.9, m: 1, n: 0 }, { f: 57.0, m: 1, n: 1 }, { f: 58.0, m: 0, n: 2 },
  { f: 85.8, m: 2, n: 0 }, { f: 93.0, m: 2, n: 1 },
];
function makeRoom(boards = BOARDS, speakers = SPEAKERS, spec = SPEC) {
  const modes = spec.map((s, i) => {
    const atBoards = new Map(boards.map((b) => [b.key, phi(s.m, s.n, b.x, b.y)]));
    const atSpeakers = speakers.map((p) => phi(s.m, s.n, p.x, p.y));
    const couple = speakers.length ? atSpeakers.reduce((a, v) => a + v, 0) / speakers.length : 1;
    return { i, f: s.f, n2d: i, nz: 0, atBoards, atSpeakers, couple, decay: 0.5, decaySource: "estimated" };
  });
  return { modes };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A type-2 payload: u64 TSF, i8 ref, u8 bins, u8 mag[bins] (0.5 dB below ref), i8 phase[bins].
function pack(tsf, refDb, re, im) {
  const bins = re.length;
  const buf = new ArrayBuffer(10 + 2 * bins);
  const v = new DataView(buf);
  v.setBigUint64(0, tsf, true);
  v.setInt8(8, refDb);
  v.setUint8(9, bins);
  for (let i = 0; i < bins; i++) {
    const a = Math.hypot(re[i], im[i]);
    const below = a > 0 ? refDb - 20 * Math.log10(a) : Infinity;
    v.setUint8(10 + i, Math.min(255, Math.max(0, Math.round(below * 2))));
    const ph = Math.round((Math.atan2(im[i], re[i]) * 256) / (2 * Math.PI));
    v.setInt8(10 + bins + i, ph >= 128 ? ph - 256 : ph);
  }
  return v;
}

// Each mode's true complex amplitude per bin: a resonance (Lorentzian in pressure) around f with the
// half-power half-width 1.1/T, times its signed strength; one common phase per bin, as one source
// drives all modes. Boards hear Σ a·φ plus complex noise 30 dB under the bin's rms.
function synthetic(room, boards, truth, seed = 7) {
  const rnd = mulberry32(seed);
  const bins = 170;
  const keys = boards.map((b) => b.key);
  const re = keys.map(() => new Float64Array(bins)), im = keys.map(() => new Float64Array(bins));
  const energy = new Float64Array(room.modes.length);
  for (let i = 0; i < bins; i++) {
    const f = (i + 1) * BIN_HZ;
    const theta = rnd() * 2 * Math.PI;
    const a = room.modes.map((m, j) => {
      const w = 1.1 / m.decay;
      if (Math.abs(f - m.f) > w) return 0;
      const v = truth[j] / Math.hypot(1, (f - m.f) / w * 1.2);
      energy[j] += v * v;
      return v;
    });
    const p = keys.map((k) => room.modes.reduce((s, m, j) => s + a[j] * m.atBoards.get(k), 0));
    const rms = Math.sqrt(p.reduce((s, v) => s + v * v, 0) / p.length);
    keys.forEach((_, b) => {
      const nr = (rnd() - 0.5) * 2 * 0.0316 * rms, ni = (rnd() - 0.5) * 2 * 0.0316 * rms;
      re[b][i] = p[b] * Math.cos(theta) + nr;
      im[b][i] = p[b] * Math.sin(theta) + ni;
    });
  }
  // Scale so the loudest bin sits near the reference (−10 dBFS).
  let peak = 0;
  for (let b = 0; b < keys.length; b++) for (let i = 0; i < bins; i++) peak = Math.max(peak, Math.hypot(re[b][i], im[b][i]));
  const s = 10 ** (-10 / 20) / peak;
  const frames = new Map();
  keys.forEach((k, b) => {
    const view = pack(123n, -10, re[b].map((v) => v * s), im[b].map((v) => v * s));
    frames.set(k, parseBass(view, 0));
  });
  return { frames, energy: Array.from(energy, (e) => e * s * s) };
}

const db = (e) => 10 * Math.log10(e);

test("parseBass reads a packed frame: refDb, u8 0.5 dB steps, i8 phase 360/256°, the TSF", () => {
  const bins = 170;
  const buf = new ArrayBuffer(4 + 10 + 2 * bins); // a 4-byte lead-in: offset is honoured
  const v = new DataView(buf);
  v.setBigUint64(4, 0x0123456789abcdefn, true);
  v.setInt8(4 + 8, -12);
  v.setUint8(4 + 9, bins);
  v.setUint8(4 + 10, 0); v.setUint8(4 + 11, 7); v.setUint8(4 + 10 + bins - 1, 255);
  v.setInt8(4 + 10 + bins, 64); v.setInt8(4 + 10 + bins + 1, -128); v.setInt8(4 + 10 + bins + 2, 1);
  const out = parseBass(v, 4);
  assert.equal(out.tsf, 0x0123456789abcdefn);
  assert.equal(out.refDb, -12);
  assert.equal(out.mag.length, bins);
  assert.equal(out.phase.length, bins);
  assert.equal(out.mag[0], 0);
  assert.equal(out.mag[1], 3.5);
  assert.equal(out.mag[bins - 1], 127.5);
  assert.ok(Math.abs(out.phase[0] - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(out.phase[1] + Math.PI) < 1e-6);
  assert.ok(Math.abs(out.phase[2] - (2 * Math.PI) / 256) < 1e-6);
});

test("thirdOf: centre 1000·2^((i−17)/3), edges centre·2^±1/6", () => {
  assert.equal(thirdOf(1000), 17);
  assert.equal(thirdOf(63), 5);
  assert.equal(thirdOf(1000 * 2 ** (1 / 6) * 0.999), 17);
  assert.equal(thirdOf(1000 * 2 ** (1 / 6) * 1.001), 18);
  assert.equal(thirdOf(10), -1);
});

test("shareThirds keeps each third's energy (sum over its modes equals the third's energy within 1e-6)", () => {
  const room = makeRoom();
  const thirds = new Float32Array(31).fill(NaN);
  // 31.5–100 Hz carry levels; 20 Hz (no mode) must go nowhere.
  for (let b = 0; b <= 7; b++) thirds[b] = 60 + b;
  const shares = shareThirds(room, thirds);
  assert.equal(shares.length, room.modes.length);
  let expected = 0;
  for (let b = 0; b <= 7; b++) {
    const c = 1000 * 2 ** ((b - 17) / 3), lo = c * 2 ** (-1 / 6), hi = c * 2 ** (1 / 6);
    const hasMode = room.modes.some((m) => m.f + 1.1 / m.decay > lo && m.f - 1.1 / m.decay < hi);
    if (hasMode) expected += 10 ** (thirds[b] / 10);
  }
  const total = shares.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(total - expected) / expected < 1e-6, `${total} vs ${expected}`);
  for (const v of shares) assert.ok(Number.isFinite(v) && v >= 0);
});

test("shareThirds: no speakers (coupling 1) and a third with only zero-coupled modes still share", () => {
  const room = makeRoom(BOARDS, []);
  for (const m of room.modes) assert.equal(m.couple, 1);
  const thirds = new Float32Array(31).fill(70);
  const shares = shareThirds(room, thirds);
  for (const v of shares) assert.ok(Number.isFinite(v) && v > 0);
  const zero = makeRoom();
  for (const m of zero.modes) m.couple = 0;
  for (const v of shareThirds(zero, thirds)) assert.ok(Number.isFinite(v) && v > 0);
});

// Asymmetric speakers: every mode coupled, some weakly (0.06 and 0.08 for (1,0) and (1,1)); the
// pair 2.5 Hz apart, so its bins overlap without coinciding.
const ASYM = [{ x: 0.5, y: 0.3 }, { x: 3.2, y: 0.6 }];
const SPREAD = SPEC.map((s, j) => (j === 3 ? { ...s, f: 59.5 } : s));

test("fitBass recovers amplitudes within 1 dB and every sign from 3, 4 and 5 synthetic boards with −30 dB noise", () => {
  // Signs follow the coupling, as one source drives every mode; strengths do not.
  const truthOf = (room) => room.modes.map((m, j) => Math.sign(m.couple || 1) * (1 - 0.1 * j));
  for (const n of [3, 4, 5]) {
    const boards = BOARDS.slice(0, n);
    const room = makeRoom(boards, ASYM, SPREAD);
    const truth = truthOf(room);
    const { frames, energy } = synthetic(room, boards, truth, 11 + n);
    const fit = fitBass(room, frames);
    assert.ok(fit, `${n} boards`);
    assert.equal(fit.energy.length, room.modes.length);
    assert.equal(fit.sign.length, room.modes.length);
    assert.ok(Number.isFinite(fit.residual) && fit.residual >= 0 && fit.residual < 0.05, `residual ${fit.residual}`);
    room.modes.forEach((m, j) => {
      const d = db(fit.energy[j]) - db(energy[j]);
      assert.ok(Math.abs(d) <= 1, `${n} boards, mode ${m.f} Hz: ${d.toFixed(2)} dB`);
      assert.equal(fit.sign[j], Math.sign(truth[j]), `${n} boards, mode ${m.f} Hz sign`);
    });
  }
});

test("fitBass finds a sign against the coupling model from a coupled mode in the same bins", () => {
  // A bin's phase against the drive is unknown (music), so a sign is measurable only against a
  // coupled mode sharing its bins: the 57 Hz mode (coupling 0, so the prior says +1) plays against
  // the 58 Hz one. The ridge pulls an uncoupled mode towards 0, so its level gets 2 dB here.
  const base = makeRoom();
  const truth = base.modes.map((m, j) => (j === 2 ? -0.8 : Math.sign(m.couple || 1) * (1 - 0.1 * j)));
  for (const n of [3, 4, 5]) {
    const boards = BOARDS.slice(0, n);
    const room = makeRoom(boards);
    const { frames, energy } = synthetic(room, boards, truth, 21 + n);
    const fit = fitBass(room, frames);
    assert.equal(fit.sign[2], -1, `${n} boards`);
    assert.equal(fit.sign[3], 1, `${n} boards`);
    const d = db(fit.energy[2]) - db(energy[2]);
    assert.ok(Math.abs(d) <= 2, `${n} boards: ${d.toFixed(2)} dB`);
  }
});

test("fitBass returns null with 2 boards, and when a third board is all 255 or NaN", () => {
  const room = makeRoom(BOARDS.slice(0, 3));
  const truth = room.modes.map(() => 1);
  const { frames } = synthetic(room, BOARDS.slice(0, 3), truth);
  const two = new Map([...frames].slice(0, 2));
  assert.equal(fitBass(room, two), null);
  const deaf = new Map(frames);
  const c = deaf.get("c");
  deaf.set("c", { ...c, mag: new Float32Array(c.mag.length).fill(127.5) });
  assert.equal(fitBass(room, deaf), null);
  deaf.set("c", { ...c, mag: new Float32Array(c.mag.length).fill(NaN) });
  assert.equal(fitBass(room, deaf), null);
  // A board in the frames the room does not know does not count either.
  const stranger = new Map([...two, ["z", c]]);
  assert.equal(fitBass(room, stranger), null);
});

// Drive the room until the levels settle.
function settle(drive, input, seconds = 20, dt = 0.021) {
  let out;
  for (let t = 0; t < seconds; t += dt) out = drive.update(dt, input);
  return out;
}

test("after the drive stops a mode falls 60 dB in its decay time ±5 %", () => {
  const room = makeRoom();
  room.modes[3].decay = 0.8;
  const drive = new ModeDrive(room);
  const thirds = new Float32Array(31).fill(NaN);
  thirds[5] = 75; // 63 Hz third: modes 2 (coupling 0, no share) and 3
  const before = settle(drive, { thirds, fastThirds: thirds });
  const a0 = before.amp[3];
  assert.ok(a0 > 0.01);
  const dt = 0.005;
  let t = 0, out;
  do { out = drive.update(dt, {}); t += dt; } while (out.amp[3] > a0 * 1e-3 && t < 5);
  assert.ok(Math.abs(t - 0.8) <= 0.04, `fell 60 dB in ${t.toFixed(3)} s`);
});

test("a +10 dB step on fastThirds raises the lead mode's amp within one update", () => {
  const room = makeRoom();
  const drive = new ModeDrive(room);
  const thirds = new Float32Array(31).fill(NaN);
  thirds[4] = 72; thirds[6] = 70; thirds[8] = 66;
  const before = settle(drive, { thirds, fastThirds: thirds });
  assert.ok(before.lead >= 0);
  assert.equal(before.source, "thirds");
  const fast = thirds.slice();
  for (let b = 0; b < 31; b++) fast[b] += 10;
  const after = drive.update(0.021, { thirds, fastThirds: fast });
  assert.ok(after.amp[before.lead] > before.amp[before.lead] * 1.3,
    `${before.amp[before.lead]} -> ${after.amp[before.lead]}`);
  for (const v of after.amp) assert.ok(v >= 0 && v <= 1);
});

test("lead is −1 in silence; sign follows the coupling under thirds (0 counts as +1)", () => {
  const room = makeRoom();
  room.modes[0].couple = 0;
  const drive = new ModeDrive(room);
  const out = drive.update(0.02, {});
  assert.equal(out.lead, -1);
  assert.equal(out.source, "thirds");
  room.modes.forEach((m, j) => assert.equal(out.sign[j], m.couple < 0 ? -1 : 1));
  for (const v of out.amp) assert.equal(v, 0);
});

test("a board that goes unavailable: the next update uses thirds and source is \"thirds\"; fine amplitudes do not outlive one decay time", () => {
  const boards = BOARDS.slice(0, 3);
  const room = makeRoom(boards);
  const truth = room.modes.map((m, j) => (j === 2 ? -0.8 : Math.sign(m.couple || 1)));
  const { frames } = synthetic(room, boards, truth);
  const drive = new ModeDrive(room);
  const thirds = new Float32Array(31).fill(NaN);
  thirds[5] = 75;
  const fit = fitBass(room, frames);
  let out;
  for (let t = 0; t < 10; t += 0.021) out = drive.update(0.021, { thirds, fastThirds: thirds, fit });
  assert.equal(out.source, "fine");
  assert.equal(out.sign[2], -1, "the fit's sign");
  assert.ok(out.amp[2] > 0.01, "the fit lights the uncoupled mode");
  // Board c drops out: the fit fails, the drive is on thirds; the music moves to 100 Hz, so the
  // 63 Hz third has no reading and modes 2 and 3 only release.
  const lost = new Map(frames); lost.delete("c");
  assert.equal(fitBass(room, lost), null);
  const quiet = new Float32Array(31).fill(NaN);
  quiet[7] = 75;
  const a0 = out.amp.slice();
  let t = 0;
  out = drive.update(0.021, { thirds: quiet, fastThirds: quiet, fit: null });
  assert.equal(out.source, "thirds");
  assert.equal(out.sign[2], 1, "coupling 0 counts as +1");
  for (t = 0.021; t < room.modes[2].decay; t += 0.021) out = drive.update(0.021, { thirds: quiet, fastThirds: quiet, fit: null });
  for (const j of [2, 3]) assert.ok(out.amp[j] <= a0[j] * 1e-3 + 1e-6, `mode ${j}: ${out.amp[j]} after one decay time`);
});

test("a solved space with no speakers: thirds drive every mode, no NaN", () => {
  const room = roomModes({ polygons: [[[0, 0], [3, 0], [3, 4], [0, 4]]], boards: BOARDS.slice(0, 3) }, { fMax: 90 });
  assert.ok(room.modes.length > 3);
  const drive = new ModeDrive(room);
  const thirds = new Float32Array(31).fill(70);
  const out = settle(drive, { thirds, fastThirds: thirds }, 2);
  for (const v of out.amp) assert.ok(Number.isFinite(v) && v > 0);
  assert.ok(out.lead >= 0);
});

// Under "fine" a third's energy is never dropped: modes the fit cannot see (past the last bin, or in
// bins with fewer than 3 boards) take the third's share the fit's bins do not reach.
const HIGH = [...SPREAD, { f: 240, m: 3, n: 2 }, { f: 260, m: 2, n: 3 }, { f: 300, m: 4, n: 0 }];

function fineDrive(room, frames, thirds) {
  const fit = fitBass(room, frames);
  assert.ok(fit);
  const drive = new ModeDrive(room);
  let out;
  for (let t = 0; t < 2; t += 0.021) out = drive.update(0.021, { thirds, fastThirds: thirds, fit });
  assert.equal(out.source, "fine");
  return { fit, out };
}

test("fine: a mode above the last bin (260 Hz, the 250 Hz third) still lights; the fit's own mode too", () => {
  const boards = BOARDS.slice(0, 4);
  const room = makeRoom(boards, ASYM, HIGH);
  const { frames } = synthetic(room, boards, room.modes.map((m) => Math.sign(m.couple || 1)));
  const thirds = new Float32Array(31).fill(NaN);
  thirds[11] = 75;
  const { fit, out } = fineDrive(room, frames, thirds);
  const at = (f) => room.modes.findIndex((m) => m.f === f);
  assert.equal(fit.covered[at(240)], 1);
  assert.equal(fit.covered[at(260)], 0);
  assert.ok(out.amp[at(240)] > 0.01, `240 Hz: ${out.amp[at(240)]}`);
  assert.ok(out.amp[at(260)] > 0.01, `260 Hz: ${out.amp[at(260)]}`);
});

test("fine: the 315 Hz third is not dark", () => {
  const boards = BOARDS.slice(0, 4);
  const room = makeRoom(boards, ASYM, HIGH);
  const { frames } = synthetic(room, boards, room.modes.map((m) => Math.sign(m.couple || 1)));
  const thirds = new Float32Array(31).fill(NaN);
  thirds[12] = 75;
  const { out } = fineDrive(room, frames, thirds);
  const j = room.modes.findIndex((m) => m.f === 300);
  assert.ok(out.amp[j] > 0.01, `300 Hz: ${out.amp[j]}`);
  assert.equal(out.lead, j);
});

test("fine: a partial fit (one of 3 boards at 255 near 80–100 Hz) lights those modes from thirds", () => {
  const boards = BOARDS.slice(0, 3);
  const room = makeRoom(boards, ASYM, SPREAD);
  const { frames } = synthetic(room, boards, room.modes.map((m) => Math.sign(m.couple || 1)));
  const c = frames.get("c");
  const mag = c.mag.slice();
  for (let i = 0; i < mag.length; i++) if ((i + 1) * BIN_HZ > 75 && (i + 1) * BIN_HZ < 110) mag[i] = 127.5;
  frames.set("c", { ...c, mag });
  const thirds = new Float32Array(31).fill(NaN);
  thirds[5] = 70; thirds[6] = 72; thirds[7] = 72;
  const { fit, out } = fineDrive(room, frames, thirds);
  assert.deepEqual([...fit.covered], [1, 1, 1, 1, 0, 0]);
  for (const j of [3, 4, 5]) assert.ok(out.amp[j] > 0.01, `mode ${room.modes[j].f} Hz: ${out.amp[j]}`);
});

test("roomThirds: the boards' thirds averaged by energy per band, NaN ignored, silence counted, left-out boards skipped", () => {
  const a = Array(31).fill(60), b = Array(31).fill(70), c = Array(31).fill(90);
  a[3] = NaN;
  b[4] = Number.NEGATIVE_INFINITY;
  const out = roomThirds([a, b, null, c], [0, 0, 0, 1]);
  assert.equal(out.length, 31);
  assert.ok(Math.abs(out[0] - 10 * Math.log10((1e6 + 1e7) / 2)) < 1e-9);
  assert.equal(out[3], 70, "a's NaN is no reading");
  assert.ok(Math.abs(out[4] - (60 - 10 * Math.log10(2))) < 1e-9, "b's silence is energy 0");
  assert.ok(roomThirds([null], []).every(Number.isNaN));
  assert.equal(roomThirds([Array(31).fill(Number.NEGATIVE_INFINITY)])[0], Number.NEGATIVE_INFINITY);
});

test("parseDecay reads a type-3 payload: kind, index, start TSF, EDT and T20 in s, r2, range", () => {
  const v = new DataView(new ArrayBuffer(16));
  v.setUint8(0, 1); v.setUint8(1, 66); v.setBigUint64(2, 123456789n, true);
  v.setUint16(10, 410, true); v.setUint16(12, 0, true); v.setUint8(14, 240); v.setUint8(15, 27);
  const d = parseDecay(v, 0);
  assert.deepEqual({ ...d, r2: Math.round(d.r2 * 1000) }, { kind: "bin", index: 66, f: 66 * BIN_HZ, startTsf: 123456789n,
    edt: 0.41, t20: 0, r2: Math.round((240 / 255) * 1000), range: 27 });
  v.setUint8(0, 0); v.setUint8(1, 3); v.setUint16(12, 520, true);
  const o = parseDecay(v, 0);
  assert.equal(o.kind, "octave");
  assert.equal(o.f, 125);
  assert.equal(o.t20, 0.52);
});

test("parseDecay's octaves are SPEC-082's eleven, 16 Hz–16 kHz: index 0 is 16 Hz, 10 is 16 kHz, 11 none", () => {
  const v = new DataView(new ArrayBuffer(16));
  const at = (i) => { v.setUint8(1, i); return parseDecay(v, 0).f; };
  assert.deepEqual([0, 1, 2, 5, 9, 10].map(at), [16, 31.5, 63, 500, 8000, 16000]);
  assert.ok(Number.isNaN(at(11)));
});

test("parseReverbBands reads the bands sensor's JSON state: T20, else EDT, per octave Hz; nulls, junk skipped", () => {
  const nul = Array(11).fill(null);
  const t20 = [...nul]; t20[2] = 0.9; t20[10] = 0.31;
  const edt = [...nul]; edt[2] = 0.8; edt[4] = 0.55; edt[5] = 0;
  assert.deepEqual(parseReverbBands(JSON.stringify({ t20, edt, n: [0, 0, 3, 0, 1, 0, 0, 0, 0, 0, 2] })),
    [[63, 0.9], [250, 0.55], [16000, 0.31]]);
  for (const bad of [undefined, null, "", "unknown", "unavailable", "{", "[1,2]", '{"t20":5}']) {
    assert.deepEqual(parseReverbBands(bad), [], String(bad));
  }
});

// The held lead (the screen's tone and quiet lines): dynamic music hands the loudest mode from third to
// third every second; the held lead moves only when another mode beats it by 3 dB for 3 s in a row.
function run(drive, thirds, seconds, dt = 0.05) {
  let out;
  for (let t = 0; t < seconds - 1e-9; t += dt) out = drive.update(dt, { thirds, fastThirds: thirds });
  return out;
}
const band = (b, db) => { const t = new Float32Array(31).fill(NaN); t[b] = db; return t; };

test("held lead: thirds alternating every second move it at most once; a steady third takes it", () => {
  const room = makeRoom();
  const drive = new ModeDrive(room);
  const first = run(drive, band(5, 75), 4).held;
  assert.ok(first >= 0 && room.modes[first].f < 60, `held ${first}`);
  let moves = 0, last = first, out;
  for (let k = 0; k < 4; k++) {
    for (const t of [band(7, 80), band(5, 75)]) {
      for (let s = 0; s < 1 - 1e-9; s += 0.05) {
        out = drive.update(0.05, { thirds: t, fastThirds: t });
        if (out.held !== last) { moves++; last = out.held; }
      }
    }
  }
  assert.ok(moves <= 1, `${moves} moves in 8 s of alternation`);
  out = run(drive, band(7, 80), 10);
  assert.ok(room.modes[out.held].f > 85, `held ${room.modes[out.held].f} Hz`);
});

test("activity: the modes' energy over the last seconds; a new third climbs over seconds, not at once", () => {
  const room = makeRoom();
  const drive = new ModeDrive(room);
  const a = run(drive, band(7, 80), 10);
  const top = a.activity.indexOf(Math.max(...a.activity));
  assert.ok(room.modes[top].f > 85);
  const b = run(drive, band(5, 80), 0.5);
  const low = room.modes.findIndex((m) => m.f === 57);
  assert.ok(b.activity[low] < b.activity[top], "half a second does not overturn ten");
  const c = run(drive, band(5, 80), 12);
  assert.ok(c.activity[low] > c.activity[top] || c.activity[room.modes.findIndex((m) => m.f === 58)] > c.activity[top]);
  for (const v of c.activity) assert.ok(v >= 0 && v <= 1);
});

test("held lead: −1 after 1.5 s of quiet, then the next tone at once", () => {
  const room = makeRoom();
  const drive = new ModeDrive(room);
  assert.ok(run(drive, band(5, 75), 2).held >= 0);
  const quiet = new Float32Array(31).fill(NaN);
  quiet[0] = 0; // a reading, far below the reference: the modes fall away
  assert.equal(run(drive, quiet, 6).held, -1);
  const out = run(drive, band(7, 80), 0.3);
  assert.equal(out.held, out.lead);
  assert.ok(out.held >= 0);
});

test("shape follows amp over about a second: a new third does not snap the field", () => {
  const room = makeRoom();
  const drive = new ModeDrive(room);
  run(drive, band(5, 75), 4);
  const out = run(drive, band(7, 80), 0.1);
  const j = out.lead;
  assert.ok(out.amp[j] > 0.2);
  assert.ok(out.shape[j] < 0.25 * out.amp[j], `shape ${out.shape[j]} vs amp ${out.amp[j]}`);
  const later = run(drive, band(7, 80), 4);
  assert.ok(Math.abs(later.shape[j] - later.amp[j]) < 0.05 * later.amp[j]);
});

test("mostActive: fine lists modes, thirds list thirds (never a mode they cannot tell apart); at most 4, the top first", () => {
  const room = makeRoom();
  const act = Float32Array.from([0.02, 0.001, 0.3, 0.2, 0.05, 0.1]);
  const fine = mostActive(room, act, "fine");
  assert.deepEqual(fine.map((e) => e.mode), [2, 3, 5, 4]);
  assert.equal(fine[0].share, 1);
  assert.ok(Math.abs(fine[1].share - 0.2 / 0.3) < 1e-6);
  const thirds = mostActive(room, act, "thirds");
  // 57 and 58 Hz share the 63 Hz third (0.5); 93 the 100 Hz third, 85.8 the 80 Hz one; 34.3 Hz (the
  // 31.5 Hz third, 0.02) is 4 % of the top: not listed.
  assert.deepEqual(thirds.map((e) => e.third), [5, 7, 6]);
  assert.equal(thirds[0].mode, null);
  assert.ok(Math.abs(thirds[0].share - 1) < 1e-9);
  // Below 5 % of the top an entry is not listed; a silent room lists nothing.
  assert.ok(mostActive(room, Float32Array.from([1, 0.01, 0, 0, 0, 0]), "fine").length === 1);
  assert.deepEqual(mostActive(room, new Float32Array(6), "fine"), []);
});

test("tickActivity: fine gives each mode its own; thirds give each mode its third's total, so a busy third stands tall", () => {
  const room = makeRoom();
  const act = Float32Array.from([0.02, 0.001, 0.3, 0.2, 0.05, 0.1]);
  assert.deepEqual([...tickActivity(room, act, "fine")], [...act]);
  const t = tickActivity(room, act, "thirds");
  // 57 and 58 Hz share the 63 Hz third: both read 0.5.
  assert.ok(Math.abs(t[2] - 0.5) < 1e-6 && Math.abs(t[3] - 0.5) < 1e-6);
  assert.ok(Math.abs(t[5] - 0.1) < 1e-6);
});

// ---- SPEC-090: the model's room curve between two boards ---------------------------------------------

import { transferDb, modalPressure } from "./modes-drive.js";

test("transferDb: the solver's rectangle gives the analytic modal sum's curve (cos·cos·cos, norms ½ per axis)", () => {
  const RX = 4.0, RY = 5.2, RH = 2.5, FMAX = 150, T = 0.4, C = 343;
  const speakers = [{ x: 1.5, y: 0.5, z: 0.9 }, { x: 2.6, y: 0.5, z: 0.9 }];
  const boards = [{ key: "ref", x: 1.1, y: 0.9, z: 0.8 }, { key: "far", x: 3.1, y: 4.4, z: 0.8 }];
  const room = roomModes({ polygons: [[[0, 0], [RX, 0], [RX, RY], [0, RY]]], ceiling: RH, speakers, boards }, { fMax: FMAX });
  for (const m of room.modes) m.decay = T;
  const cos3 = (l, m, n, p) => Math.cos((l * Math.PI * p.x) / RX) * Math.cos((m * Math.PI * p.y) / RY) * Math.cos((n * Math.PI * p.z) / RH);
  const analytic = [];
  for (let l = 0; l < 8; l++) for (let m = 0; m < 8; m++) for (let n = 0; n < 4; n++) {
    if (!l && !m && !n) continue;
    const f = (C / 2) * Math.hypot(l / RX, m / RY, n / RH);
    if (f > FMAX) continue;
    const at = new Map(boards.map((b) => [b.key, cos3(l, m, n, b)]));
    const couple = speakers.reduce((s, p) => s + cos3(l, m, n, p), 0) / speakers.length;
    analytic.push({ f, n2d: 0, nz: n, atBoards: at, couple, decay: T, norm: (l ? 0.5 : 1) * (m ? 0.5 : 1) * (n ? 0.5 : 1) });
  }
  analytic.sort((a, b) => a.f - b.f);
  const exact = { modes: analytic };
  const notes = Array.from({ length: 25 }, (_, i) => 440 * 2 ** ((21 + i - 69) / 12));   // A0 … A2 (110 Hz)
  const got = transferDb(room, "ref", "far", notes), want = transferDb(exact, "ref", "far", notes);
  assert.equal(got.length, 25);
  const diffs = got.map((g, i) => Math.abs(g - want[i])).sort((a, b) => a - b);
  assert.ok(diffs[12] < 0.5, `median ${diffs[12].toFixed(2)} dB`);
  assert.ok(diffs[24] < 2, `worst ${diffs[24].toFixed(2)} dB`);
  // The curve has shape: the far corner differs from the reference by several dB somewhere.
  assert.ok(Math.max(...want.map(Math.abs)) > 6, "a real curve, not flat");
});

test("transferDb: one axial mode alone is |φ_board / φ_ref| at its frequency; the uniform term rules far below it", () => {
  const atBoards = new Map([["r", 1], ["b", 0.5]]);
  const room = { modes: [{ f: 50, n2d: 0, nz: 0, atBoards, couple: 1, decay: 2, norm: 0.5 }] };
  const [atMode] = transferDb(room, "r", "b", [50]);
  // At resonance the mode's term (|φ|/Λ/(f·Δf)) dwarfs the uniform one: within half a dB of −6 dB.
  assert.ok(Math.abs(atMode - 20 * Math.log10(0.5)) < 0.5, `${atMode}`);
  const [low] = transferDb(room, "r", "b", [5]);
  assert.ok(Math.abs(low) < 1.5, `far below the mode both see the room as a whole: ${low}`);
  assert.equal(transferDb(room, "r", "unknown", [50]), null, "an unknown board: null");
  assert.equal(transferDb({ modes: [] }, "r", "b", [50]), null);
  const p = modalPressure(room, "r", 50);
  assert.ok(Number.isFinite(p.re) && Number.isFinite(p.im));
});
