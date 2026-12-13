import { test } from "node:test";
import assert from "node:assert/strict";
import {
  zoneGrid, zoneBlend, zoneValues, zoneTone, soundScale, BERLIN,
  PARTS, fitShape, shaped, shapeSummary,
  octaveLevels, toneLevels, paintTone, TONE_GROUPS,
  kernelRadius, WINDOW_MS,
  SOUND, THIRD_OCTAVE, parseSpectrum, soundSensors, readSensor, SpectrumWindow, roomConstants, soundGrid, fieldLevels, sensorLevel,
  sensorWeight, meanEnergy, soundSpaces, fitBands, correction, paint, lut, OCTAVES, mapWeights, fitRms, mapResidual,
  octaveRegime,
} from "./sound.js";

const ROOM = [[0, 0], [6, 0], [6, 5], [0, 5]];
const flat = (dB) => THIRD_OCTAVE.map(() => dB);
const csv = (dB) => flat(dB).join(",");

test("a spectrum is exactly 31 numbers", () => {
  assert.equal(parseSpectrum(csv(-40)).length, 31);
  assert.equal(parseSpectrum("1,2,3"), null);
  assert.equal(parseSpectrum(`${csv(-40).slice(0, -3)}x`), null);
  assert.equal(parseSpectrum(undefined), null);
});

const spectrumState = (dB, ago = 0) => ({ state: csv(dB), last_updated: new Date(NOW - ago).toISOString() });
const NOW = Date.parse("2026-12-11T10:00:00Z");
const offsetState = (v, spectrum, calibrated = "False") => ({ state: v,
  attributes: { component: "audio-sensor", area: "Living room", spectrum, calibrated } });
const hass = {
  entities: {
    "sensor.board_spectrum": { device_id: "board" },
    "sensor.board_sound_level": { device_id: "board" },
    "sensor.second_spectrum": { device_id: "second" },
    "sensor.other_temperature": { device_id: "other" },
  },
  devices: { board: { area_id: "living" }, second: { area_id: "living" } },
  areas: { living: { name: "Living room" } },
  states: {
    "sensor.board_spectrum": spectrumState(-50),
    "sensor.second_spectrum": spectrumState(-50),
    "sensor.board_spl_offset": offsetState("95.0", "sensor.board_spectrum"),
    "sensor.second_spl_offset": offsetState("101.5", "sensor.second_spectrum", "True"),
  },
};

test("an audio sensor is a placed point whose device has a spectrum; z comes from the point", () => {
  const points = [{ device_id: "board", x: 1, y: 1, z: 1.2, placed: true }, { device_id: "other", x: 2, y: 2, placed: true },
    { device_id: "board", x: 3, y: 3, placed: false }];
  assert.deepEqual(soundSensors(hass, points), [{ at: [1, 1], z: 1.2, device_id: "board", spectrum: "sensor.board_spectrum",
    offset: "sensor.board_spl_offset" }]);
  // A device joined to the point counts too; no usable z leaves the default to soundGrid.
  const joined = soundSensors(hass, [{ device_id: "other", also: ["board"], x: 0, y: 0, z: 0, placed: true }]);
  assert.equal(joined.length, 1);
  assert.equal(joined[0].z, undefined);
});

test("the offset is the board's, found by its spectrum", () => {
  const out = soundSensors(hass, [{ device_id: "board", x: 1, y: 1, placed: true }, { device_id: "second", x: 4, y: 1, placed: true }]);
  assert.deepEqual(out.map((s) => s.offset), ["sensor.board_spl_offset", "sensor.second_spl_offset"]);
  assert.equal(readSensor(hass, out[0], NOW).bands[0], 45);
  assert.equal(readSensor(hass, out[1], NOW).bands[0], 51.5);
  assert.equal(readSensor(hass, out[1], NOW).calibrated, true);
});

test("a reading adds the offset; without one, the estimate and calibrated false", () => {
  const sensor = { spectrum: "sensor.board_spectrum", offset: "sensor.board_spl_offset" };
  const r = readSensor(hass, sensor, NOW);
  assert.equal(r.bands[0], 45);
  assert.equal(r.calibrated, false);
  assert.equal(r.fresh, true);
  const bare = readSensor(hass, { ...sensor, offset: null }, NOW);
  assert.equal(bare.bands[0], 45);
  assert.equal(bare.calibrated, false);
  assert.equal(readSensor(hass, { spectrum: "sensor.none", offset: null }, NOW), null);
});

test("a stale or unavailable sensor leaves the fit", () => {
  const sensor = { spectrum: "sensor.board_spectrum", offset: null };
  const old = { ...hass, states: { ...hass.states, "sensor.board_spectrum": spectrumState(-50, 6000) } };
  assert.equal(readSensor(old, sensor, NOW).fresh, false);
  const reported = { ...hass, states: { ...hass.states, "sensor.board_spectrum": { ...spectrumState(-50, 6000),
    last_reported: new Date(NOW - 1000).toISOString() } } };
  assert.equal(readSensor(reported, sensor, NOW).fresh, true);
  for (const state of ["unavailable", "unknown", "1,2,3"]) {
    const gone = { ...hass, states: { ...hass.states, "sensor.board_spectrum": { state, last_updated: new Date(NOW).toISOString() } } };
    assert.equal(readSensor(gone, sensor, NOW), null);
  }
});

const dbOf = (e) => 10 * Math.log10(e[0]);
const seconds = (win, from, to, hz, dB) => { for (let t = from; t < to; t += 1000 / hz) win.push(flat(dB), t); };

test("the window averages by time, not by frame count", () => {
  const w = new SpectrumWindow();
  seconds(w, 0, 1000, 12, 0);
  seconds(w, 1000, 10000, 2, 10);
  assert.ok(Math.abs(dbOf(w.energy(10000)) - 10 * Math.log10(0.1 * 1 + 0.9 * 10)) < 0.2);
  assert.equal(new SpectrumWindow().energy(0), null);
});

test("the window forgets after 10 s", () => {
  const w = new SpectrumWindow();
  seconds(w, 0, 5000, 2, 60);
  seconds(w, 5000, 15000, 2, 40);
  assert.ok(Math.abs(dbOf(w.energy(15000)) - 40) < 0.1);
  // a lone sample, long ago: its level still stands for the time since, within the window's end
  const one = new SpectrumWindow();
  one.push(flat(50), 0);
  assert.ok(Math.abs(dbOf(one.energy(4000)) - 50) < 1e-6);
});

test("the bass reverberates longer: a smaller room constant than the treble", () => {
  const R = roomConstants([ROOM], { height: 2.5, rt60: 0.5 });
  assert.equal(R.length, 31);
  assert.ok(R[5] < R[17] && R[17] < R[28]);
});

const SPEAKERS = [[2, 1.2], [4, 1.2]];
const SENSOR = [3, 0.3];
const at = (grid, levels, x, y) => levels[Math.floor((y - grid.y0) / grid.step) * grid.cols + Math.floor((x - grid.x0) / grid.step)];
const cellOf = (grid, [x, y]) => Math.floor((y - grid.y0) / grid.step) * grid.cols + Math.floor((x - grid.x0) / grid.step);
// The map of one space whose sensors all read `energy` (the single-sensor map when there is one).
const levelsOf = (grid, sensorsAt, energy, weights, relative = false) => {
  const fit = fitBands(grid, sensorsAt.map(() => energy), sensorsAt.map(() => 1));
  return fieldLevels(grid, fit, correction(grid, sensorsAt, fit), weights, relative);
};

test("the speakers drive the field: the treble is loudest in front of them, not at the sensor behind", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: SENSOR }], { height: 2.5, rt60: 0.5 }, 0.25);
  const treble = meanEnergy([{ bands: THIRD_OCTAVE.map((f) => (f >= 2000 ? 70 : 0)) }]);
  const levels = levelsOf(grid, [SENSOR], treble, SOUND.spl.weights);
  assert.ok(at(grid, levels, 3, 2.5) > at(grid, levels, 3, 0.3));
  assert.ok(at(grid, levels, 3, 2.5) > at(grid, levels, 3, 4.8));
  // The reverberant field holds the far end up: a few dB down, not 20.
  assert.ok(at(grid, levels, 3, 2.5) - at(grid, levels, 3, 4.8) < 10);
});

test("the bass map has peaks and nulls around the room's average", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: SENSOR }], { height: 2.5 }, 0.25);
  const kick = meanEnergy([{ bands: THIRD_OCTAVE.map((f) => (f === 50 || f === 63 ? 80 : 40)) }]);
  const levels = [...levelsOf(grid, [SENSOR], kick, SOUND.bass.weights, true)].filter((v, k) => grid.inside[k]);
  assert.ok(Math.min(...levels) < -3 && Math.max(...levels) > 2);
  const mean = 10 * Math.log10(levels.reduce((s, v) => s + 10 ** (v / 10), 0) / levels.length);
  assert.ok(Math.abs(mean) < 0.01);
});

test("the A-weighted map falls off faster than the unweighted one when bass dominates", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: SENSOR }], {}, 0.25);
  const energy = meanEnergy([{ bands: THIRD_OCTAVE.map((f) => (f < 200 ? 80 : 60)) }]);
  const drop = (w) => {
    const l = levelsOf(grid, [SENSOR], energy, w);
    return at(grid, l, 3, 2) - at(grid, l, 3, 4.8);
  };
  assert.ok(drop(SOUND.loudness.weights) > drop(SOUND.spl.weights));
});

test("no speakers, no field", () => {
  assert.equal(soundGrid([ROOM], [], [{ at: SENSOR, z: 0.8 }], {}, 0.5), null);
});

test("a sensor's height changes its modal factor", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: [3, 2], z: 0.3 }, { at: [3, 2], z: 1.6 }], { height: 2.6 }, 0.5);
  const nb = THIRD_OCTAVE.length;
  const b = THIRD_OCTAVE.indexOf(63);
  assert.notEqual(grid.atSensors[b].toFixed(3), grid.atSensors[nb + b].toFixed(3));
  assert.equal(grid.atSensors.length, 2 * nb);
});

test("regime per band", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: SENSOR }], {}, 0.5);
  assert.equal(grid.regime.length, 31);
  assert.equal(grid.regime[THIRD_OCTAVE.indexOf(20)], "modal");
  assert.equal(grid.regime[THIRD_OCTAVE.indexOf(250)], "blend");
  assert.equal(grid.regime[THIRD_OCTAVE.indexOf(1000)], "statistical");
  assert.equal(grid.pattern.length, grid.cols * grid.rows * 31);
});

test("near a speaker, half weight", () => {
  assert.equal(sensorWeight([2.5, 1.2], SPEAKERS), 0.5);
  assert.equal(sensorWeight([3, 4], SPEAKERS), 1);
});

test("a sensor's space is its room, or every room of its open space", () => {
  const polys = [ROOM, [[0, 5], [6, 5], [6, 7], [0, 7]], [[10, 0], [12, 0], [12, 2], [10, 2]]];
  assert.deepEqual(soundSpaces(polys, [], [{ at: [1, 1] }, { at: [20, 20] }]).map((s) => s.rooms), [[0]]);
  assert.deepEqual(soundSpaces(polys, [[0, 1]], [{ at: [1, 1] }]).map((s) => s.rooms), [[0, 1]]);
});

test("an open space is one field: the kitchen beyond the living room gets the music too", () => {
  const kitchen = [[0, 5], [6, 5], [6, 7], [0, 7]];
  const grid = soundGrid([ROOM, kitchen], SPEAKERS, [{ at: SENSOR }], {}, 0.25);
  const levels = levelsOf(grid, [SENSOR], meanEnergy([{ bands: flat(70) }]), SOUND.spl.weights);
  const v = at(grid, levels, 3, 6.5);
  assert.ok(Number.isFinite(v) && v > 50);
});

// The fit (SPEC-028 Amendment 8): the model's level per band from every sensor, the residual spread
// around each, and how far the map can be trusted.
const NB = THIRD_OCTAVE.length;
const FIVE = [[0.625, 0.625], [5.375, 0.625], [0.625, 4.375], [5.375, 4.375], [3.125, 3.375]];   // cell centres
const fiveGrid = () => soundGrid([ROOM], SPEAKERS, FIVE.map((p) => ({ at: p })), { height: 2.5 }, 0.25);
// Each sensor reading S·A_ib (the model exactly), times 10^(lift_i/10).
const modelled = (grid, S, lifts) => lifts.map((lift, i) => Float64Array.from(THIRD_OCTAVE,
  (_, b) => S * grid.atSensors[i * NB + b] * 10 ** (lift / 10)));

test("one sensor reproduces the single-sensor map", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: SENSOR }], { height: 2.5, rt60: 0.5 }, 0.25);
  const energy = meanEnergy([{ bands: THIRD_OCTAVE.map((f, b) => 50 + (b % 7) * 3) }]);
  const fit = fitBands(grid, [energy], [1]);
  assert.equal(fit.used, 1);
  for (let b = 0; b < NB; b++) assert.ok(Math.abs(fit.residualDb[b]) < 1e-9);
  for (const [weights, relative] of [[SOUND.spl.weights, false], [SOUND.loudness.weights, false], [SOUND.bass.weights, true]]) {
    const levels = fieldLevels(grid, fit, correction(grid, [SENSOR], fit), weights, relative);
    // The first draft's map: each band's pattern scaled by the reading over the sensor's factor.
    const ref = new Float64Array(grid.cols * grid.rows);
    let sum = 0;
    let n = 0;
    for (let k = 0; k < ref.length; k++) {
      let e = 0;
      for (let b = 0; b < NB; b++) e += (10 ** (weights[b] / 10) * energy[b] * grid.pattern[k * NB + b]) / grid.atSensors[b];
      ref[k] = 10 * Math.log10(e);
      if (grid.inside[k]) (sum += e), n++;
    }
    const mean = relative ? 10 * Math.log10(sum / n) : 0;
    for (let k = 0; k < ref.length; k++) assert.ok(Math.abs(levels[k] - (ref[k] - mean)) < 0.01, `cell ${k}`);
  }
});

test("a sensor that agrees with the model leaves no correction", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, modelled(grid, 3e-4, [0, 0, 0, 0, 0]), [1, 1, 1, 1, 1]);
  assert.equal(fit.used, 5);
  for (const r of fit.residualDb) assert.ok(Math.abs(r) < 1e-4);
  for (const r of fit.rmsDb) assert.ok(Math.abs(r) < 1e-4);
  for (let b = 0; b < NB; b++) assert.ok(Math.abs(fit.level[b] / 3e-4 - 1) < 1e-4);
  const corr = correction(grid, FIVE, fit);
  assert.equal(corr.db.length, grid.cols * grid.rows * NB);
  for (const v of corr.db) assert.ok(Math.abs(v) < 1e-4);
});

test("a loud corner lifts its neighbourhood, not the far side", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, modelled(grid, 3e-4, [6, 0, 0, 0, 0]), [1, 1, 1, 1, 1]);
  assert.ok(fit.rmsDb[THIRD_OCTAVE.indexOf(1000)] > 1);
  const corr = correction(grid, FIVE, fit);
  // Away from every sensor (the nearest is 2.25 m off), so a neighbour cannot pass it.
  const far = cellOf(grid, [3.125, 0.625]);
  for (const f of [63, 125, 1000]) {
    const b = THIRD_OCTAVE.indexOf(f);
    assert.ok(corr.db[cellOf(grid, FIVE[0]) * NB + b] > 3, `${f} Hz at the sensor`);
    assert.ok(Math.abs(corr.db[far * NB + b]) < 0.5, `${f} Hz far away`);
  }
});

test("confidence is 1-ish at a sensor and fades with distance", () => {
  const sensor = [0.625, 2.625];
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: sensor }], {}, 0.25);
  const fit = fitBands(grid, modelled(grid, 1e-3, [0]), [1]);
  const corr = correction(grid, [sensor], fit);
  for (const f of [40, 250, 1000]) {
    const b = THIRD_OCTAVE.indexOf(f);
    const line = [];
    for (let x = 0.625; x < 6; x += 0.25) line.push(corr.confidence[cellOf(grid, [x, 2.625]) * NB + b]);
    // At the sensor: Σk/(Σk + 0.5) = 1/1.5, times the regime's factor.
    const factor = grid.regime[b] === "statistical" ? 1 : grid.regime[b] === "blend" ? 0.8 : 0.6;
    assert.ok(Math.abs(line[0] - factor / 1.5) < 1e-3, `${f} Hz at the sensor`);
    for (let k = 1; k < line.length; k++) assert.ok(line[k] <= line[k - 1] + 1e-6, `${f} Hz monotone`);
    assert.ok(line[line.length - 1] < line[0]);
  }
  for (let k = 0; k < grid.cols * grid.rows; k++) {
    for (let b = 0; b < NB; b++) {
      const c = corr.confidence[k * NB + b];
      if (grid.inside[k]) assert.ok(c >= 0.15 && c <= 1);
      else assert.equal(c, 0);
    }
  }
});

test("silence gives no level, not minus infinity", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, FIVE.map(() => new Float64Array(NB)), [1, 1, 1, 1, 1]);
  assert.ok(fit.level.every(Number.isNaN));
  assert.ok(fit.residualDb.every(Number.isNaN));
  assert.equal(fit.used, 0);
  const corr = correction(grid, FIVE, fit);
  for (const v of corr.db) assert.ok(!Number.isNaN(v) && Number.isFinite(v));
  for (const relative of [false, true]) {
    const levels = fieldLevels(grid, fit, corr, SOUND.spl.weights, relative);
    assert.ok(levels.every(Number.isNaN));
    // NaN cells paint transparent.
    const px = paint(grid, levels, SOUND.spl, lut(SOUND.spl.ramp));
    for (let k = 0; k < levels.length; k++) assert.equal(px[k * 4 + 3], 0);
  }
  // A sensor without a reading leaves the fit; the others still set it.
  const some = fitBands(grid, [null, ...modelled(grid, 1e-3, [0, 0, 0, 0]).slice(0, 4)], [1, 1, 1, 1, 1]);
  assert.equal(some.used, 4);
  assert.ok(some.residualDb.slice(0, NB).every(Number.isNaN));
});

test("half weight pulls the level less", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: [1, 4] }, { at: [5, 4] }], {}, 0.25);
  const fit = fitBands(grid, modelled(grid, 1e-3, [0, 6]), [1, 0.5]);
  for (let b = 0; b < NB; b++) {
    // Weighted mean of 0 and 6 dB with weights 1 and 0.5: 2 dB above the first sensor's.
    assert.ok(Math.abs(10 * Math.log10(fit.level[b] / 1e-3) - 2) < 1e-4);
    assert.ok(Math.abs(fit.residualDb[b] + 2) < 1e-4);
    assert.ok(Math.abs(fit.residualDb[NB + b] - 4) < 1e-4);
  }
});

// The Band map and the card's legend and markers (SPEC-028 Amendment 8).
test("the Band map: ten octaves, each the energy sum of its three third-octaves", () => {
  assert.deepEqual(OCTAVES, [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
  const w = SOUND.band.weights(2);
  assert.deepEqual(THIRD_OCTAVE.filter((_, b) => w[b] === 0), [100, 125, 160]);
  assert.ok(w.every((v) => v === 0 || v === -200));
  assert.deepEqual(THIRD_OCTAVE.filter((_, b) => SOUND.band.weights(9)[b] === 0), [12500, 16000, 20000]);
  assert.deepEqual([SOUND.band.lo, SOUND.band.hi, SOUND.band.unit, SOUND.band.relative], [-10, 10, "dB", true]);
  // A map's weights: the array, or the octave's for the Band map (one array per octave, kept).
  assert.equal(mapWeights(SOUND.spl, 4), SOUND.spl.weights);
  assert.equal(mapWeights(SOUND.band, 4), mapWeights(SOUND.band, 4));
  assert.deepEqual(mapWeights(SOUND.band, 4), SOUND.band.weights(4));
});

test("an octave's regime is its centre band's", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: SENSOR }], {}, 0.5);
  assert.deepEqual(OCTAVES.map((_, j) => octaveRegime(grid, j)).slice(0, 6),
    ["modal", "modal", "modal", "blend", "statistical", "statistical"]);
});

test("silence at the sensor: its level is NaN, never minus infinity", () => {
  assert.ok(Number.isNaN(sensorLevel(new Float64Array(NB), SOUND.spl.weights)));
  assert.ok(Math.abs(sensorLevel(Float64Array.from(THIRD_OCTAVE, () => 1e6 / NB), SOUND.spl.weights) - 60) < 1e-9);
});

test("the correction into kept buffers: the same values, no new arrays", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, modelled(grid, 3e-4, [6, 0, -3, 0, 2]), [1, 1, 1, 1, 1]);
  const fresh = correction(grid, FIVE, fit);
  const out = { db: new Float32Array(fresh.db.length), confidence: new Float32Array(fresh.db.length) };
  const kept = { db: out.db, confidence: out.confidence };
  const got = correction(grid, FIVE, fit, out);
  assert.equal(got.db, kept.db);
  assert.equal(got.confidence, kept.confidence);
  assert.deepEqual([...got.db], [...fresh.db]);
  assert.deepEqual([...got.confidence], [...fresh.confidence]);
  // Asked again (kernels kept for the grid), still the same.
  assert.deepEqual([...correction(grid, FIVE, fit, out).db], [...fresh.db]);
});

test("the map's confidence per cell: its bands' confidence weighted by their energy there; it sets the alpha", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: [0.625, 2.625] }], {}, 0.25);
  const fit = fitBands(grid, modelled(grid, 1e-3, [0]), [1]);
  const corr = correction(grid, [[0.625, 2.625]], fit);
  const conf = new Float32Array(grid.cols * grid.rows);
  const levels = fieldLevels(grid, fit, corr, SOUND.spl.weights, false, undefined, conf);
  const near = cellOf(grid, [0.625, 2.625]);
  const far = cellOf(grid, [5.375, 2.625]);
  assert.ok(conf[near] > conf[far] && conf[far] >= 0.15 - 1e-6 && conf[near] <= 1);
  // The bass alone: the modal regime's factor (0.6) caps it.
  const bass = new Float32Array(conf.length);
  fieldLevels(grid, fit, corr, SOUND.bass.weights, true, undefined, bass);
  assert.ok(bass[near] <= 0.6 / 1.5 + 1e-3);
  const px = paint(grid, levels, SOUND.spl, lut(SOUND.spl.ramp), undefined, conf);
  assert.equal(px[near * 4 + 3], Math.round(255 * conf[near]));
  assert.ok(px[far * 4 + 3] < px[near * 4 + 3]);
});

test("the fit on a map: its bands' RMS residual by energy; a sensor's residual is its reading over the model", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, modelled(grid, 3e-4, [0, 0, 0, 0, 0]), [1, 1, 1, 1, 1]);
  assert.ok(fitRms(fit, SOUND.spl.weights) < 1e-4);
  const lifted = modelled(grid, 3e-4, [4, -4, 0, 0, 0]);
  const off = fitBands(grid, lifted, [1, 1, 1, 1, 1]);
  const rms = fitRms(off, SOUND.spl.weights);
  assert.ok(Math.abs(rms - Math.sqrt(32 / 5)) < 1e-3, String(rms));
  assert.ok(Math.abs(fitRms(off, SOUND.band.weights(2)) - rms) < 1e-3);
  assert.ok(Math.abs(mapResidual(grid, off, 0, lifted[0], SOUND.spl.weights) - 4) < 1e-3);
  assert.ok(Math.abs(mapResidual(grid, off, 1, lifted[1], SOUND.bass.weights) + 4) < 1e-3);
  // No level, no residual: NaN.
  const silent = fitBands(grid, FIVE.map(() => new Float64Array(NB)), [1, 1, 1, 1, 1]);
  assert.ok(Number.isNaN(fitRms(silent, SOUND.spl.weights)));
  assert.ok(Number.isNaN(mapResidual(grid, silent, 0, new Float64Array(NB), SOUND.spl.weights)));
});

test("silence at the board's floor (−120 dBFS, where it clamps a silent band) is no energy, whatever the offset", () => {
  const silent = { ...hass, states: { ...hass.states,
    "sensor.board_spectrum": { state: Array(31).fill("-120.0").join(","), last_updated: new Date(NOW).toISOString() } } };
  const r = readSensor(silent, { spectrum: "sensor.board_spectrum", offset: "sensor.board_spl_offset" }, NOW);
  const w = new SpectrumWindow();
  w.push(r.bands, NOW);
  const e = w.energy(NOW + 1000);
  assert.ok(e.every((v) => v === 0), "every band silent");
  assert.ok(Number.isNaN(sensorLevel(e, SOUND.spl.weights)));
  assert.ok(meanEnergy([r]).every((v) => v === 0));
  // Just above the floor is a reading.
  const quiet = { ...hass, states: { ...hass.states,
    "sensor.board_spectrum": { state: Array(31).fill("-119.0").join(","), last_updated: new Date(NOW).toISOString() } } };
  assert.equal(readSensor(quiet, { spectrum: "sensor.board_spectrum", offset: "sensor.board_spl_offset" }, NOW).bands[0], -24);
});

test("two sensors at the same spot: a finite fit, equal residuals", () => {
  const grid = soundGrid([ROOM], SPEAKERS, [{ at: [1, 4], z: 1.2 }, { at: [1, 4], z: 1.2 }], {}, 0.25);
  const [e] = modelled(grid, 1e-3, [3]);
  const fit = fitBands(grid, [e, e], [1, 1]);
  assert.equal(fit.used, 2);
  for (let b = 0; b < NB; b++) {
    assert.ok(Number.isFinite(fit.level[b]) && fit.level[b] > 0);
    assert.ok(Number.isFinite(fit.residualDb[b]));
    assert.equal(fit.residualDb[b], fit.residualDb[NB + b]);
  }
  const corr = correction(grid, [[1, 4], [1, 4]], fit);
  assert.ok(corr.db.every(Number.isFinite));
  assert.ok(fieldLevels(grid, fit, corr, SOUND.spl.weights).filter((_, k) => grid.inside[k]).every(Number.isFinite));
});

test("the residual spreads at most 1.5 m, at least 0.5 m, never past the space", () => {
  assert.equal(kernelRadius(31.5, 6), 1.5);
  assert.equal(kernelRadius(125, 6), 343 / 500);
  assert.equal(kernelRadius(1000, 6), 0.5);
  assert.equal(kernelRadius(31.5, 1.2), 1.2);
});

test("live follows the last second, steady the last ten", () => {
  assert.deepEqual(WINDOW_MS, { steady: 10000, live: 1000 });
  const w = new SpectrumWindow(WINDOW_MS.live);
  w.push(Array(31).fill(0), 0);
  w.push(Array(31).fill(20), 9000);
  assert.ok(Math.abs(10 * Math.log10(w.energy(10000)[0]) - 20) < 0.01, "a loud last second is all live shows");
  w.windowMs = WINDOW_MS.steady;
  w.push(Array(31).fill(20), 10000);
  assert.ok(10 * Math.log10(w.energy(11000)[0]) > 19.9, "switching back keeps what is left");
});

test("a sensor far off the others leaves the fit, and the rest fit unbent", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, modelled(grid, 3e-4, [13, 0, 0, 0, 0]), [0.5, 1, 1, 1, 1]);
  assert.deepEqual([...fit.outlier], [1, 0, 0, 0, 0]);
  assert.equal(fit.used, 4);
  for (let b = 0; b < NB; b++) {
    assert.ok(Math.abs(fit.level[b] / 3e-4 - 1) < 1e-4, "the level comes from the four that agree");
    assert.ok(Number.isNaN(fit.residualDb[b]), "the outlier spreads no correction");
    assert.ok(Math.abs(fit.rmsDb[b]) < 1e-4);
  }
  for (const v of correction(grid, FIVE, fit).db) assert.ok(Math.abs(v) < 1e-4);
});

test("with two sensors neither can be called the odd one out", () => {
  const grid = fiveGrid();
  const energies = modelled(grid, 3e-4, [13, 0, 0, 0, 0]).map((e, i) => (i < 2 ? e : null));
  const fit = fitBands(grid, energies, [1, 1, 1, 1, 1]);
  assert.deepEqual([...fit.outlier], [0, 0, 0, 0, 0]);
  assert.equal(fit.used, 2);
});

test("an octave's level sums its three third-octaves; silence is NaN", () => {
  const energy = new Float64Array(NB);
  energy[1] = energy[2] = energy[3] = 1e-5;     // the 31.5 Hz octave
  const o = octaveLevels(energy);
  assert.equal(o.length, 10);
  assert.ok(Math.abs(o[0] - 10 * Math.log10(3e-5)) < 1e-9);
  assert.ok(Number.isNaN(o[5]));
});

test("tone groups split the bands at 160 Hz and 2 kHz", () => {
  assert.deepEqual(TONE_GROUPS.map((g) => g.filter((w) => w === 0).length), [THIRD_OCTAVE.indexOf(160) + 1,
    THIRD_OCTAVE.indexOf(2000) - THIRD_OCTAVE.indexOf(160), NB - 1 - THIRD_OCTAVE.indexOf(2000)]);
});

test("the tone map is grey where the balance is the room's, red where bass piles up, blue where it is bright", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, modelled(grid, 3e-4, [0, 0, 0, 0, 0]), [1, 1, 1, 1, 1]);
  const corr = correction(grid, FIVE, fit);
  const tone = toneLevels(grid, fit, corr);
  const k = cellOf(grid, [3.125, 2.625]);
  // Pin three cells' balance by hand: neutral, bass-heavy, treble-heavy.
  const [a, b, c] = [k, k + 1, k + 2];
  for (const g of tone.groups) g[a] = 0;
  tone.groups[0][b] = 6; tone.groups[1][b] = -3; tone.groups[2][b] = -3;
  tone.groups[0][c] = -3; tone.groups[1][c] = -3; tone.groups[2][c] = 6;
  tone.level[a] = tone.level[b] = tone.level[c] = 0;
  const px = paintTone(grid, tone);
  const rgb = (cell) => [...px.slice(cell * 4, cell * 4 + 3)];
  const [r0, g0, b0] = rgb(a);
  assert.ok(r0 === g0 && g0 === b0 && r0 > 40, `neutral grey, got ${rgb(a)}`);
  const [r1, g1, b1] = rgb(b);
  assert.ok(r1 > g1 + 60 && r1 > b1 + 60, `bass-heavy is red, got ${rgb(b)}`);
  const [r2, g2, b2] = rgb(c);
  assert.ok(b2 > r2 + 60 && b2 > g2 + 60, `bright is blue, got ${rgb(c)}`);
  const out = grid.inside.indexOf(0);
  if (out >= 0) assert.equal(px[out * 4 + 3], 0, "outside the space is clear");
});

test("a louder spot is brighter on the tone map, the hue unchanged", () => {
  const grid = fiveGrid();
  const fit = fitBands(grid, modelled(grid, 3e-4, [0, 0, 0, 0, 0]), [1, 1, 1, 1, 1]);
  const tone = toneLevels(grid, fit, correction(grid, FIVE, fit));
  const k = cellOf(grid, [3.125, 2.625]);
  for (const g of tone.groups) g[k] = g[k + 1] = 0;
  tone.level[k] = -6;
  tone.level[k + 1] = 6;
  const px = paintTone(grid, tone);
  assert.ok(px[(k + 1) * 4] > px[k * 4] + 30);
});

// Five sensors as in a living room: two by the speakers, two at the side walls, one in the middle.
const NEAR = [[1.4, 0.5], [4.6, 0.5], [0.6, 2.6], [5.4, 2.6], [3.1, 3.6]];
const nearGrid = () => soundGrid([ROOM], SPEAKERS, NEAR.map((p) => ({ at: p })), { height: 2.5 }, 0.25);
// Readings that a tuned model would give: gains u (dB) per octave group, the same in every group.
const tunedEnergies = (grid, S, u) => {
  const view = shaped(grid, Float32Array.from({ length: 10 * 3 }, (_, k) => u[k % 3]));
  return modelled(view, S, view.atSensors.length / NB === 5 ? [0, 0, 0, 0, 0] : [0]);
};

test("the four parts sum to today's pattern, and zero gains change nothing", () => {
  const grid = fiveGrid();
  assert.equal(PARTS, 4);
  const cells = grid.cols * grid.rows;
  for (let k = 0; k < cells * NB; k += 97) {
    let sum = 0;
    for (let c = 0; c < PARTS; c++) sum += grid.parts[k * PARTS + c];
    assert.ok(Math.abs(sum - grid.pattern[k]) < 1e-4 * Math.max(1, grid.pattern[k]), `cell-band ${k}`);
  }
  const view = shaped(grid, new Float32Array(30));
  for (let k = 0; k < grid.pattern.length; k += 53) assert.ok(Math.abs(view.pattern[k] - grid.pattern[k]) < 1e-4 * grid.pattern[k]);
  for (let k = 0; k < grid.atSensors.length; k++) assert.ok(Math.abs(view.atSensors[k] - grid.atSensors[k]) < 1e-4 * grid.atSensors[k]);
});

test("readings that agree with today's model leave every gain at 0 dB", () => {
  const grid = fiveGrid();
  const shape = fitShape(grid, modelled(grid, 3e-4, [0, 0, 0, 0, 0]), [1, 1, 1, 1, 1]);
  for (const u of shape) assert.ok(Math.abs(u) < 0.2, `${u}`);
});

test("a left speaker 6 dB over the right is found in the mid octaves", () => {
  const grid = nearGrid();
  const shape = fitShape(grid, tunedEnergies(grid, 3e-4, [3, -3, 0]), [1, 1, 1, 1, 1]);
  const lr = shapeSummary(shape).lr;
  assert.ok(lr > 3 && lr < 7, `L/R ${lr}`);
});

test("a dead room's strong direct sound is found", () => {
  const grid = nearGrid();
  const shape = fitShape(grid, tunedEnergies(grid, 3e-4, [6, 6, 0]), [1, 1, 1, 1, 1]);
  const { direct } = shapeSummary(shape);
  // The prior shrinks a gain the sensors see weakly: half of the planted 6 dB, the right way.
  assert.ok(direct > 2.5 && direct < 7, `direct ${direct}`);
});

test("gains stay within ±12 dB however wild the readings", () => {
  const grid = fiveGrid();
  const wild = modelled(grid, 3e-4, [30, -30, 30, -30, 0]);
  for (const u of fitShape(grid, wild, [1, 1, 1, 1, 1])) assert.ok(Math.abs(u) <= 12 + 1e-9);
});

test("with fewer than three sensors heard, the model is today's", () => {
  const grid = fiveGrid();
  const e = tunedEnergies(grid, 3e-4, [6, -6, 0]).map((v, i) => (i < 2 ? v : null));
  for (const u of fitShape(grid, e, [1, 1, 1, 1, 1])) assert.equal(u, 0);
});

test("resonance gains stay 0 dB where no band is modal", () => {
  const grid = fiveGrid();
  const shape = fitShape(grid, tunedEnergies(grid, 3e-4, [2, 2, 0]), [1, 1, 1, 1, 1]);
  for (let g = 4; g < 10; g++) assert.equal(shape[g * 3 + 2], 0, `octave ${g}`);
});

// Two sensors 4 m apart in a 6 × 5 m room.
const PAIR = [[1, 2.5], [5, 2.5]];
const pairGrid = () => zoneGrid([ROOM], PAIR, 0.25);

test("a zone takes its nearest sensor's value; the middle is blended", () => {
  const zg = pairGrid();
  const { value, alpha } = zoneBlend(zg, [60, 70]);
  const at = (p) => cellOf(zg, p);
  assert.ok(Math.abs(value[at([1.1, 2.6])] - 60) < 0.01, "by the first sensor");
  assert.ok(Math.abs(value[at([4.9, 2.6])] - 70) < 0.01, "by the second");
  const mid = value[at([3.0, 2.6])];
  assert.ok(mid > 62 && mid < 68, `blended in the middle, got ${mid}`);
  assert.ok(Math.abs(value[at([2.0, 2.6])] - 60) < 0.5, "0.9 m from the edge: its zone");
  assert.equal(alpha[at([1.1, 2.6])], 1);
});

test("a spot far from every sensor fades, never below 25 %", () => {
  const zg = zoneGrid([[[0, 0], [10, 0], [10, 2], [0, 2]]], [[0.5, 1]], 0.25);
  const { alpha } = zoneBlend(zg, [60]);
  const at = (x) => cellOf(zg, [x, 1.1]);
  assert.equal(alpha[at(2.6)], 1, "within 2.5 m");
  assert.ok(alpha[at(4.0)] < 1 && alpha[at(4.0)] > 0.25);
  assert.equal(alpha[at(9.5)], 0.25);
});

test("a sensor without a value leaves its zone to the others; none: no field", () => {
  const zg = pairGrid();
  const { value } = zoneBlend(zg, [Number.NaN, 70]);
  assert.ok(Math.abs(value[cellOf(zg, [1.1, 2.6])] - 70) < 0.01);
  const none = zoneBlend(zg, [Number.NaN, Number.NaN]);
  assert.ok(none.value.every((v) => Number.isNaN(v)));
});

test("cells outside the space have no value", () => {
  const zg = zoneGrid([[[0, 0], [4, 0], [4, 4], [2, 4], [2, 2], [0, 2]]], [[1, 1]], 0.25);
  const { value } = zoneBlend(zg, [60]);
  assert.ok(Number.isNaN(value[cellOf(zg, [1, 3])]), "the cut-out corner");
});

test("zone values: a map's weighted reading; relative ones against the sensors' median level", () => {
  const loud = Float64Array.from(THIRD_OCTAVE, () => 1e-6);
  const quiet = Float64Array.from(THIRD_OCTAVE, () => 1e-7);
  const abs = zoneValues([loud, quiet, null], SOUND.spl.weights, false);
  assert.ok(Math.abs(abs[0] - 10 * Math.log10(31e-6)) < 1e-9);
  assert.ok(Number.isNaN(abs[2]));
  const rel = zoneValues([loud, quiet, null], SOUND.spl.weights, true);
  assert.ok(Math.abs(rel[0] - 5) < 1e-9 && Math.abs(rel[1] + 5) < 1e-9, "two sensors: the middle of their levels");
});

const flatAt = (db) => Float64Array.from(THIRD_OCTAVE, () => 10 ** (db / 10) / 31);

test("zone values: one loud sensor does not move the others' colour — the reference is the median", () => {
  const room = [flatAt(42), flatAt(44), flatAt(57), flatAt(38), flatAt(43)];
  const rel = zoneValues(room, SOUND.spl.weights, true);
  assert.ok(Math.abs(rel[4]) < 1e-9, "the middle sensor sits at 0");
  assert.ok(Math.abs(rel[2] - 14) < 1e-9, "the loud one shows its 14 dB");
  const louder = zoneValues([flatAt(42), flatAt(44), flatAt(70), flatAt(38), flatAt(43)], SOUND.spl.weights, true);
  assert.ok(Math.abs(louder[0] - rel[0]) < 1e-9, "a louder loud one changes nobody else");
});

test("zone values: a sensor left out (`out`) has no value and no part in the median", () => {
  const room = [flatAt(42), flatAt(44), flatAt(57)];
  const rel = zoneValues(room, SOUND.spl.weights, true, Uint8Array.from([0, 0, 1]));
  assert.ok(Number.isNaN(rel[2]));
  assert.ok(Math.abs(rel[0] + 1) < 1e-9 && Math.abs(rel[1] - 1) < 1e-9);
  const tone = zoneTone(room, Uint8Array.from([0, 0, 1]));
  assert.ok(tone.groups.every((g) => Number.isNaN(g[2])) && Number.isNaN(tone.level[2]));
});

test("read sensor: a board's offset sensor says whether it is left out of the maps", () => {
  const spectrum = { state: Array(31).fill("-50").join(","), attributes: {}, last_updated: new Date().toISOString() };
  const off = (left) => ({ state: "95", attributes: { spectrum: "sensor.a_spectrum", calibrated: "False", left_out: left } });
  const hass = (left) => ({ states: { "sensor.a_spectrum": spectrum, "sensor.a_spl_offset": off(left) } });
  const sensor = { spectrum: "sensor.a_spectrum", offset: "sensor.a_spl_offset" };
  assert.equal(readSensor(hass("True"), sensor).leftOut, true);
  assert.equal(readSensor(hass("False"), sensor).leftOut, false);
  assert.equal(readSensor({ states: { "sensor.a_spectrum": spectrum } }, { spectrum: "sensor.a_spectrum", offset: null }).leftOut, false);
});

test("zone tone: a bass-heavy sensor's bass group leads the others", () => {
  const bassy = Float64Array.from(THIRD_OCTAVE, (f) => (f <= 160 ? 1e-5 : 1e-7));
  const flat = Float64Array.from(THIRD_OCTAVE, () => 1e-6);
  const t = zoneTone([bassy, flat]);
  assert.equal(t.groups.length, 3);
  assert.ok(t.groups[0][0] > 0 && t.groups[0][1] < 0, "bass: the bassy one above the mean");
  assert.ok(t.groups[2][0] < 0, "treble: the bassy one below");
  assert.equal(t.level.length, 2);
});


test("Room effect spans ±10 dB, as Bass and Band: a board 9 dB under the middle is not yet the darkest blue", () => {
  assert.equal(SOUND.effect.lo, -10);
  assert.equal(SOUND.effect.hi, 10);
  assert.equal(SOUND.effect.lo, SOUND.bass.lo);
});

// ---- Berlin on dark themes (the maintainer, 2026-12-12: the white middle glared on the black screen) ----

const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };

test("sound scale: on a dark theme the diverging maps use berlin — dark in the middle, light at both ends", () => {
  for (const cls of ["effect", "bass", "band"]) {
    const s = soundScale(cls, true);
    assert.equal(s.ramp, BERLIN, cls);
    assert.equal(s.lo, SOUND[cls].lo, "same scale, other colours");
    assert.equal(soundScale(cls, true), s, "the same object each time (its colour table is kept)");
  }
  assert.ok(lum(BERLIN[(BERLIN.length - 1) / 2]) < 0.1, "the middle is near black");
  assert.ok(lum(BERLIN[0]) > 0.5 && lum(BERLIN.at(-1)) > 0.5, "both ends light");
});

test("sound scale: a light theme keeps the diverging maps as they are; other maps never change", () => {
  assert.equal(soundScale("effect", false), SOUND.effect);
  assert.equal(soundScale("spl", true), SOUND.spl);
  assert.equal(soundScale("tone", true), SOUND.tone);
});

// ---- audio-sensor's per-band calibration (SPEC-082 1b), 2026-12-12 -----------------------------------

test("read sensor: a board's per-band offsets are added to each band on top of its offset", () => {
  const spectrum = { state: Array(31).fill("-50").join(","), attributes: {}, last_updated: new Date().toISOString() };
  const band = Array.from({ length: 31 }, (_, i) => (i === 0 ? 10.3 : i === 30 ? -12.9 : 0));
  const offset = (band_offsets) => ({ state: "100", attributes: { spectrum: "sensor.a_spectrum", calibrated: "True", band_offsets } });
  const sensor = { spectrum: "sensor.a_spectrum", offset: "sensor.a_spl_offset" };
  const read = (b) => readSensor({ states: { "sensor.a_spectrum": spectrum, "sensor.a_spl_offset": offset(b) } }, sensor).bands;
  const r = read(band);
  assert.ok(Math.abs(r[0] - 60.3) < 1e-9 && Math.abs(r[5] - 50) < 1e-9 && Math.abs(r[30] - 37.1) < 1e-9);
  assert.ok(Math.abs(read(band.join(","))[0] - 60.3) < 1e-9, "a comma list works too");
  assert.equal(read(undefined)[0], 50, "none: the offset alone");
  assert.equal(read([1, 2])[0], 50, "not 31 numbers: ignored");
  assert.equal(read(band.map((v, i) => (i === 3 ? "x" : v)))[0], 50, "a bad value: all ignored");
});

// ---- Sound level coloured by hearing level (the maintainer, 2026-12-12: 70 dB should not look red) ----

const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const splAt = (db) => { const s = SOUND.spl; return s.ramp[Math.round((db - s.lo) / ((s.hi - s.lo) / (s.ramp.length - 1)))]; };

test("Sound level: 30 to 100 dB in magma, normal listening purple, warm red only from about 85 dB", () => {
  const s = SOUND.spl;
  assert.equal(s.lo, 30);
  assert.equal(s.hi, 100);
  assert.equal(s.ramp.length, 15, "a stop every 5 dB, so a hearing level sits on a stop");
  const [r70, , b70] = rgb(splAt(70));
  assert.ok(r70 < 0xa0 && b70 > 0x70, `70 dB is purple (${splAt(70)})`);
  const [r85, g85] = rgb(splAt(85));
  assert.ok(r85 > 0xd0 && g85 < 0x70, `85 dB is red (${splAt(85)})`);
  assert.ok(rgb(splAt(45)).every((c) => c < 0x40), `quiet rooms stay dark (${splAt(45)})`);
  assert.equal(splAt(30), "#000004");
  assert.equal(splAt(100), "#fcfdbf");
});
