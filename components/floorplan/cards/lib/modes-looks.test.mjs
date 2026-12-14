import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PALETTES, fieldRaster, reliefPixels, paintRelief, windState, windStep, paintWind,
  paintWater, resetWater, waterLevel, WATER_IDLE, WATER_VERTEX, WATER_FRAGMENT, pickLook, reliefRamp,
  windLinePixels,
} from "./modes-looks.js";
import { roomModes } from "./modes.js";
import { ModeDrive, mostActive, placeGroups, thirdOf } from "./modes-drive.js";

// A 4 × 5 m box with two speakers on the short wall: real modes, solved quickly at fMax 150.
const BOX = [[0, 0], [4, 0], [4, 5], [0, 5]];
const SPEAKERS = [{ x: 0.5, y: 0.3 }, { x: 3.5, y: 0.3 }];
let boxRoom;
const box = () => (boxRoom ??= roomModes({ polygons: [BOX], ceiling: 2.5, speakers: SPEAKERS, boards: [] }, { fMax: 150 }));
const ell = () => roomModes({ polygons: [[[0, 0], [3, 0], [3, 1.5], [1.5, 1.5], [1.5, 3], [0, 3]]], ceiling: 2.5, boards: [] }, { fMax: 120 });

const W = 200, H = 160;
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const hexRgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const allFinite = (a) => a.every(Number.isFinite);

function assertRasterFinite(r) {
  for (const k of ["P", "GX", "GY", "lead"]) assert.ok(allFinite(r[k]), `${k} has a non-finite value`);
  for (const k of ["scale", "loud", "glow", "metres"]) assert.ok(Number.isFinite(r[k]), `${k} = ${r[k]}`);
}

test("no NaN in the raster for a silent room, an empty space and a space without speakers", () => {
  const room = box();
  const silent = fieldRaster(room, new Float32Array(room.modes.length), new Int8Array(room.modes.length), { width: W, height: H, rotate: true, lead: -1 });
  assertRasterFinite(silent);
  assert.ok(silent.inside.some((v) => v), "the box has inside pixels");
  assert.ok(silent.lead.every((v) => v === 0), "no lead: no quiet lines");
  const empty = roomModes({ polygons: [], speakers: [], boards: [] }, { fMax: 150 });
  const e = fieldRaster(empty, new Float32Array(0), new Int8Array(0), { width: W, height: H, rotate: true, lead: -1 });
  assertRasterFinite(e);
  assert.ok(e.inside.every((v) => v === 0));
  const out = new Uint8ClampedArray(W * H * 4);
  reliefPixels(e, PALETTES.relief, 1, out);
  assert.ok(out.every((v) => v === 0), "an empty space paints nothing");
  const noSpk = ell();
  assert.ok(noSpk.modes.every((m) => m.couple === 1));
  const amp = new Float32Array(noSpk.modes.length).fill(0.5);
  const r = fieldRaster(noSpk, amp, new Int8Array(noSpk.modes.length).fill(1), { width: W, height: H, rotate: false, lead: 0, dt: 1 / 30 });
  assertRasterFinite(r);
  reliefPixels(r, PALETTES.relief, r.glow, out);
  assert.ok(out.some((v, i) => i % 4 === 3 && v === 255));
  const s = windState(r, { count: 300, seed: 3 });
  windStep(s, r, 1 / 30, 1);
  for (const k of ["x", "y", "age"]) assert.ok(allFinite(s[k]));
  assert.ok(allFinite(s.seg.subarray(0, s.count * 5)));
});

test("fieldRaster turns the plan a quarter without mirroring: the longer side runs across", () => {
  const room = box();
  const amp = new Float32Array(room.modes.length);
  // The (0,1) mode along the 5 m side: largest at y = 0 and y = 5, opposite signs.
  const j = room.modes.findIndex((m) => m.nz === 0 && m.n2d >= 0 && Math.abs(m.f - 343 / 10) < 1);
  amp[j] = 1;
  const signs = new Int8Array(room.modes.length).fill(1);
  const r = fieldRaster(room, amp, signs, { width: 250, height: 200, rotate: true, lead: j });
  // Screen x = plan y: the left edge is y = 0, the right edge y = 5.
  const at = (u, v) => r.P[v * 250 + u];
  const left = at(2, 100), right = at(245, 100);
  assert.ok(Math.abs(left) > 0.8 && Math.abs(right) > 0.8, `${left} ${right}`);
  assert.ok(Math.sign(left) !== Math.sign(right));
  // Along screen y (plan x) the (0,1) mode does not change.
  assert.ok(Math.abs(at(30, 5) - at(30, 195)) < 0.02);
  // Screen y = extent − plan x: a (1,0) mode's sign at the top equals its sign at plan x = 4.
  const k = room.modes.findIndex((m) => m.nz === 0 && m.n2d >= 0 && Math.abs(m.f - 343 / 8) < 1);
  const amp2 = new Float32Array(room.modes.length);
  amp2[k] = 1;
  const r2 = fieldRaster(room, amp2, signs, { width: 250, height: 200, rotate: true, lead: k });
  const shapeAt = (x) => room.shapes2d[room.modes[k].n2d].shape[room.grid.index.findIndex((c) => c === Math.floor(2.5 / room.grid.h) * room.grid.W + Math.floor(x / room.grid.h))];
  assert.equal(Math.sign(r2.P[2 * 250 + 125]), Math.sign(shapeAt(3.97)));
  assert.equal(Math.sign(r2.P[197 * 250 + 125]), Math.sign(shapeAt(0.03)));
  // GY (down the screen) is −∂P/∂x: the (1,0) mode's gradient sits on screen y only.
  const mid = 100 * 250 + 125;
  assert.ok(Math.abs(r2.GY[mid]) > 0.5 && Math.abs(r2.GX[mid]) < 0.05, `${r2.GX[mid]} ${r2.GY[mid]}`);
});

test("pickLook: unknown → relief; water without WebGL → relief; reduce → relief", () => {
  assert.equal(pickLook({ sound_modes_look: "lava" }, { webgl: true, reduce: false }), "relief");
  assert.equal(pickLook({}, { webgl: true, reduce: false }), "relief");
  assert.equal(pickLook(undefined, { webgl: true, reduce: false }), "relief");
  assert.equal(pickLook({ sound_modes_look: "water" }, { webgl: false, reduce: false }), "relief");
  assert.equal(pickLook({ sound_modes_look: "water" }, { webgl: true, reduce: false }), "water");
  assert.equal(pickLook({ sound_modes_look: "wind" }, { webgl: false, reduce: false }), "wind");
  assert.equal(pickLook({ sound_modes_look: "wind" }, { webgl: true, reduce: true }), "relief");
  assert.equal(pickLook({ sound_modes_look: "water" }, { webgl: true, reduce: true }), "relief");
  assert.equal(pickLook("wind", { webgl: true, reduce: false }), "wind");
});

test("relief normals come from GX/GY: a pure (1,0) mode gives ridges with no step larger than one ramp level between neighbouring pixels", () => {
  const room = box();
  const k = room.modes.findIndex((m) => m.nz === 0 && m.n2d >= 0 && Math.abs(m.f - 343 / 8) < 1);
  const amp = new Float32Array(room.modes.length);
  amp[k] = 1;
  // About 6 pixels per cell: normals from pixel differences of a bilinear field would step at every
  // cell edge; from the cells' gradient, sampled, they cannot.
  const w = 500, h = 400;
  const r = fieldRaster(room, amp, new Int8Array(room.modes.length).fill(1), { width: w, height: h, rotate: true, lead: k, loud: 1 });
  const out = new Uint8ClampedArray(w * h * 4);
  reliefPixels(r, PALETTES.relief, 0, out);
  // One ramp level: the relief ramp's luminance span in 40 levels. Measured at this size: normals
  // from the cells' gradient step at most 3.0, normals from pixel differences 8.1 (their facets).
  const ramp = reliefRamp(PALETTES.relief);
  const level = (lum(...ramp(1)) - lum(...ramp(0))) / 40;
  const worstStep = (px) => {
    const Y = (i) => lum(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    let worst = 0;
    for (let v = 1; v < h - 1; v++) {
      for (let u = 1; u < w - 1; u++) {
        const i = v * w + u;
        if (!r.inside[i] || !r.inside[i + 1] || !r.inside[i + w]) continue;
        worst = Math.max(worst, Math.abs(Y(i) - Y(i + 1)), Math.abs(Y(i) - Y(i + w)));
      }
    }
    return worst;
  };
  const worst = worstStep(out);
  assert.ok(worst <= level, `largest step ${worst.toFixed(2)} > one ramp level ${level.toFixed(2)}`);
  // The measure tells the two apart: the same field with normals from pixel differences fails it.
  const faceted = { ...r, GX: new Float32Array(w * h), GY: new Float32Array(w * h) };
  for (let i = 0; i < w * h - w - 1; i++) {
    faceted.GX[i] = (r.P[i + 1] - r.P[i]) / r.metres;
    faceted.GY[i] = (r.P[i + w] - r.P[i]) / r.metres;
  }
  const facetedOut = new Uint8ClampedArray(w * h * 4);
  reliefPixels(faceted, PALETTES.relief, 0, facetedOut);
  assert.ok(worstStep(facetedOut) > level, `pixel-difference normals step ${worstStep(facetedOut).toFixed(2)}`);
  const Y = (i) => lum(out[i * 4], out[i * 4 + 1], out[i * 4 + 2]);
  // And there is relief: ridges, not a flat plate.
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < w * h; i++) if (r.inside[i]) { lo = Math.min(lo, Y(i)); hi = Math.max(hi, Y(i)); }
  assert.ok(hi - lo > 10 * level, `span ${(hi - lo).toFixed(1)}`);
});

// A programme as the boards would report it: 124 BPM, a kick on every beat while busy, a bass note
// per bar (and its octave), busy and calm halves of 16 s; the calm half lets each note go after 2.2
// beats. Third-octave dB as ModeDrive reads them.
const BEAT = 60 / 124;
const NOTES = [29, 43, 37, 50, 34, 43, 29, 25];
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const thirdOfHz = (f) => Math.round(3 * Math.log2(f / 1000)) + 17;
function thirdsAt(t) {
  const busy = Math.floor(t / 16) % 2 === 0;
  const phase = (t % BEAT) / BEAT;
  const note = NOTES[Math.floor(t / (4 * BEAT)) % NOTES.length];
  const held = busy || (t % (4 * BEAT)) < 2.2 * BEAT;
  const e = new Float64Array(31).fill(10 ** 3.5);
  if (held) {
    e[thirdOfHz(hz(note))] += 10 ** ((busy ? 88 : 84) / 10);
    e[thirdOfHz(2 * hz(note))] += 10 ** ((busy ? 82 : 78) / 10);
  }
  if (busy) for (const b of [3, 4, 5]) e[b] += 10 ** (9.2 - (b === 4 ? 0 : 0.4)) * Math.exp(-phase * 9);
  return Array.from(e, (v) => 10 * Math.log10(v));
}

// Frames that rise by more than 10 % of the previous frame's mean, counted in every 1 s window.
function worstFlashesPerSecond(means, fps) {
  const flash = means.map((m, i) => (i > 0 && m - means[i - 1] > 0.1 * means[i - 1] ? 1 : 0));
  let worst = 0;
  for (let i = 0; i + fps <= flash.length; i++) {
    let n = 0;
    for (let j = i; j < i + fps; j++) n += flash[j];
    worst = Math.max(worst, n);
  }
  return worst;
}

function simulate(look) {
  const room = box();
  const drive = new ModeDrive(room);
  const fps = 30, dt = 1 / fps;
  let scale, loud, bright;
  const out = new Uint8ClampedArray(W * H * 4);
  const [g0, g1, g2] = hexRgb(PALETTES.wind.ground), [s0, s1, s2] = hexRgb(PALETTES.wind.streak);
  const groundY = lum(g0, g1, g2), streakY = lum(s0, s1, s2);
  const trail = new Float32Array(W * H);
  let wind;
  const means = [];
  for (let f = 0; f < 60 * fps; f++) {
    const d = drive.update(dt, { fastThirds: thirdsAt(f * dt) });
    // As the card drives it: the held lead's lines; relief's shape from the eased amplitudes and its
    // loudness from the fast ones, wind's both from the fast ones.
    const relief = look === "relief";
    const groups = relief ? placeGroups(room, mostActive(room, d.activity, d.source), d.held) : undefined;
    const r = fieldRaster(room, relief ? d.shape : d.amp, d.sign, { width: W, height: H, rotate: true, lead: d.held,
      prevLead: d.prevHeld, mix: Math.min(1, d.since), fast: relief ? d.amp : undefined, scale, loud, bright, dt, groups });
    ({ scale, loud, bright } = r);
    let sum = 0, n = 0;
    if (look === "relief") {
      reliefPixels(r, PALETTES.relief, r.glow, out, r.glowPrev);
      for (let i = 0; i < W * H; i++) if (r.inside[i]) { sum += lum(out[i * 4], out[i * 4 + 1], out[i * 4 + 2]); n++; }
    } else {
      // The trail canvas as paintWind keeps it: faded by destination-out, segments drawn over.
      wind ??= windState(r, { count: 1500, seed: 11 });
      windStep(wind, r, dt, r.bright);
      const keep = Math.exp(-dt / 1.1);
      for (let i = 0; i < trail.length; i++) trail[i] *= keep;
      for (let s = 0; s < wind.count; s++) {
        const [x1, y1, x2, y2, a] = wind.seg.subarray(s * 5, s * 5 + 5);
        const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
        for (let q = 0; q <= steps; q++) {
          const u = Math.floor(x1 + ((x2 - x1) * q) / steps), v = Math.floor(y1 + ((y2 - y1) * q) / steps);
          if (u < 0 || v < 0 || u >= W || v >= H) continue;
          const i = v * W + u;
          trail[i] += 0.7 * a * (1 - trail[i]);
        }
      }
      for (let i = 0; i < W * H; i++) if (r.inside[i]) { sum += groundY + trail[i] * (streakY - groundY); n++; }
    }
    means.push(sum / n);
  }
  return { worst: worstFlashesPerSecond(means, fps), means };
}

test("relief's mean luminance over a simulated 60 s programme (124 BPM, kicks) changes by more than 10 % at most 3 times in any second", () => {
  const { worst, means } = simulate("relief");
  assert.ok(Math.max(...means) - Math.min(...means) > 5, "the programme moves the relief");
  assert.ok(worst <= 3, `${worst} flashes in one second`);
});

test("wind's trail buffer over the same programme changes by more than 10 % at most 3 times in any second", () => {
  const { worst, means } = simulate("wind");
  assert.ok(Math.max(...means) - Math.min(...means) > 2, "the programme moves the wind");
  assert.ok(worst <= 3, `${worst} flashes in one second`);
});

test("water: false without WebGL, shader sources exist, the idle swell is at most 6 % of full", () => {
  const room = box();
  const r = fieldRaster(room, new Float32Array(room.modes.length), new Int8Array(room.modes.length), { width: 20, height: 16, rotate: true, lead: -1 });
  assert.equal(paintWater(null, r, 0, PALETTES.water), false);
  assert.match(WATER_VERTEX, /gl_Position/);
  assert.match(WATER_FRAGMENT, /gl_FragColor/);
  assert.match(WATER_FRAGMENT, /for \(int n = 0; n < 4; n\+\+\)/);
  assert.match(WATER_FRAGMENT, /0\.035/);
  assert.match(WATER_FRAGMENT, /0\.65 \+ 0\.75 \* min\(1\.0, 2\.0 \* abs\(/);
  assert.ok(WATER_IDLE <= 0.06);
  assert.ok(waterLevel(0) <= 0.06 * waterLevel(1) + 1e-12);
  assert.ok(waterLevel(0.5) > waterLevel(0) && waterLevel(1) > waterLevel(0.5));
});

test("PALETTES are the plan's", () => {
  assert.deepEqual(PALETTES, {
    relief: { ground: "#0D0F10", mid: "#3B4648", light: "#EDE3CC", accent: "#E07A3F" },
    reliefLight: { ground: "#E8E2D6", mid: "#C4BCAD", light: "#5E574C", accent: "#D2581E" },
    water: { deep: "#03161b", light: "#c9fff4", accent: "#f0c27a" },
    wind: { ground: "#0e1116", streak: "#e2e8ee", accent: "#E07A3F" },
  });
});

// A canvas stand-in that records calls: enough to see the painters wire pixels to the context.
function fakeCtx(w, h) {
  const calls = [];
  const mk = (cw, ch) => {
    const c = { width: cw, height: ch, ownerDocument: { createElement: () => mk(0, 0) } };
    c.getContext = () => ctxOf(c);
    return c;
  };
  const ctxOf = (canvas) => new Proxy({ canvas, calls }, {
    get(target, p) {
      if (p in target) return target[p];
      if (p === "createImageData") return (iw, ih) => { calls.push([p, iw, ih]); return { width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4) }; };
      return (...args) => calls.push([p, ...args]);
    },
    set(target, p, v) { calls.push(["set", p, v]); return true; },
  });
  return ctxOf(mk(w, h));
}

test("paintRelief and paintWind draw the raster's image onto the context", () => {
  const room = box();
  const amp = new Float32Array(room.modes.length).fill(0.4);
  const r = fieldRaster(room, amp, new Int8Array(room.modes.length).fill(1), { width: 40, height: 32, rotate: true, lead: 0, dt: 1 / 30 });
  const ctx = fakeCtx(400, 320);
  paintRelief(ctx, r, PALETTES.relief, r.glow);
  assert.ok(ctx.calls.some(([p]) => p === "putImageData"));
  assert.ok(ctx.calls.some(([p, , , , w, h]) => p === "drawImage" && w === 400 && h === 320));
  ctx.calls.length = 0;
  const s = windState(r, { count: 50, seed: 1 });
  windStep(s, r, 1 / 30, 1);
  paintWind(ctx, r, s, 1 / 30, PALETTES.wind);
  assert.ok(ctx.calls.some(([p, k, v]) => p === "set" && k === "globalCompositeOperation" && v === "destination-out"));
  assert.ok(ctx.calls.some(([p]) => p === "drawImage"));
});

test("the lead's loudest places come from its 2D shape: its antinodes tinted, its nodes not; none for a pure vertical mode", () => {
  // Listening height half the ceiling: cos(π·1.25/2.5) = 0, so an nz = 1 mode is ~0 everywhere there;
  // its places still come from the 2D shape, not from that near-zero factor.
  const room = roomModes({ polygons: [BOX], ceiling: 2.5, speakers: SPEAKERS, boards: [] }, { fMax: 150, height: 1.25 });
  const n = room.modes.length;
  const amp = new Float32Array(n), signs = new Int8Array(n).fill(1);
  const shares = (lead) => {
    amp.fill(0);
    amp[lead] = 1;
    const r = fieldRaster(room, amp, signs, { width: W, height: H, rotate: true, lead });
    const out = new Uint8ClampedArray(W * H * 4), plain = new Uint8ClampedArray(W * H * 4);
    reliefPixels(r, PALETTES.relief, 1, out);
    reliefPixels(r, PALETTES.relief, 0, plain);
    const hot = new Uint8ClampedArray(W * H * 4);
    windLinePixels(r, PALETTES.wind, 1, hot);
    let inside = 0, tinted = 0, wind = 0, peakTinted = 0, peaks = 0, nodeTinted = 0;
    for (let i = 0; i < W * H; i++) {
      if (!r.inside[i]) continue;
      inside++;
      const t = Math.abs(out[i * 4] - plain[i * 4]) > 20;
      if (t) tinted++;
      if (hot[i * 4 + 3] > 50) wind++;
      if (Math.abs(r.lead[i]) > 0.97) { peaks++; if (t) peakTinted++; }
      if (Math.abs(r.lead[i]) < 0.5 && t) nodeTinted++;
    }
    return { relief: tinted / inside, wind: wind / inside, peaks: peaks ? peakTinted / peaks : 0, nodes: nodeTinted };
  };
  const v = room.modes.findIndex((m) => m.nz === 1 && m.n2d >= 0);
  const s = shares(v);
  assert.ok(s.relief > 0.03 && s.relief < 0.45, `relief tints ${(100 * s.relief).toFixed(1)} %`);
  assert.ok(s.wind > 0.03 && s.wind < 0.45, `wind tints ${(100 * s.wind).toFixed(1)} %`);
  assert.ok(s.peaks > 0.95, `antinodes tinted ${(100 * s.peaks).toFixed(1)} %`);
  assert.equal(s.nodes, 0, "a node is never tinted");
  const pure = room.modes.findIndex((m) => m.n2d < 0);
  const p = shares(pure);
  assert.deepEqual([p.relief, p.wind], [0, 0]);
});

test("fieldRaster reuses the caller's arrays and gives the same raster", () => {
  const room = box();
  const amp = new Float32Array(room.modes.length).fill(0.3), signs = new Int8Array(room.modes.length).fill(1);
  const opts = { width: W, height: H, rotate: true, lead: 2, dt: 1 / 30 };
  const fresh = fieldRaster(room, amp, signs, opts);
  const reuse = {};
  const a = fieldRaster(room, amp, signs, opts, reuse);
  const b = fieldRaster(room, amp, signs, opts, reuse);
  for (const k of ["P", "GX", "GY", "lead"]) {
    assert.equal(a[k], b[k], `${k} reused`);
    assert.deepEqual(Array.from(b[k]), Array.from(fresh[k]));
  }
  const other = fieldRaster(room, amp, signs, { ...opts, width: 20, height: 16 }, reuse);
  assert.equal(other.P.length, 320);
});

test("painters allocate no ImageData per frame; wind strokes in a few alpha buckets", () => {
  const room = box();
  const amp = new Float32Array(room.modes.length).fill(0.5);
  const r = fieldRaster(room, amp, new Int8Array(room.modes.length).fill(1), { width: 40, height: 32, rotate: true, lead: 0, dt: 1 / 30 });
  const ctx = fakeCtx(400, 320);
  paintRelief(ctx, r, PALETTES.relief);
  paintRelief(ctx, r, PALETTES.relief);
  const s = windState(r, { count: 400, seed: 2 });
  for (let i = 0; i < 3; i++) { windStep(s, r, 1 / 30, 1); paintWind(ctx, r, s, 1 / 30, PALETTES.wind); }
  assert.ok(s.count > 50, `${s.count} segments`);
  const made = ctx.calls.filter(([p]) => p === "createImageData").length;
  assert.equal(made, 2, "one ImageData for relief, one for the wind's lines");
  ctx.calls.length = 0;
  windStep(s, r, 1 / 30, 1);
  paintWind(ctx, r, s, 1 / 30, PALETTES.wind);
  const strokes = ctx.calls.filter(([p]) => p === "stroke").length;
  const styles = ctx.calls.filter(([p, k]) => p === "set" && k === "strokeStyle").length;
  assert.ok(strokes >= 1 && strokes <= 8, `${strokes} strokes`);
  assert.ok(styles <= 8, `${styles} stroke styles`);
});

test("resetWater drops a context's cached program, a cached failure included", () => {
  let built = 0;
  const gl = new Proxy({}, {
    get(_, p) {
      if (p === "createShader") return () => { built++; return {}; };
      if (p === "getShaderParameter") return () => false;
      if (p === "getShaderInfoLog") return () => "no";
      return typeof p === "string" && /^[A-Z_]+$/.test(p) ? 1 : () => ({});
    },
  });
  const r = fieldRaster(box(), new Float32Array(box().modes.length), new Int8Array(box().modes.length), { width: 8, height: 8, lead: -1 });
  assert.equal(paintWater(gl, r, 0, PALETTES.water), false);
  assert.equal(paintWater(gl, r, 0, PALETTES.water), false);
  assert.equal(built, 1, "the failure is cached");
  resetWater(gl);
  assert.equal(paintWater(gl, r, 0, PALETTES.water), false);
  assert.equal(built, 2, "rebuilt after reset");
});

// Read from the sofa (owner's video, 2026-12-13): loud places bright, quiet places dark, and the
// whole plan brighter with the bass, so the field reads at 3 m and moves with the music.
function lobeAndNode(loud) {
  const room = box();
  const k = room.modes.findIndex((m) => m.nz === 0 && m.n2d >= 0 && Math.abs(m.f - 343 / 8) < 1);
  const amp = new Float32Array(room.modes.length);
  amp[k] = 1;
  const r = fieldRaster(room, amp, new Int8Array(room.modes.length).fill(1), { width: W, height: H, rotate: true, lead: k, loud });
  const out = new Uint8ClampedArray(W * H * 4);
  reliefPixels(r, PALETTES.relief, 0, out);
  let lobe = -Infinity, node = Infinity, iLobe = 0, iNode = 0;
  for (let i = 0; i < W * H; i++) {
    if (!r.inside[i]) continue;
    const a = Math.abs(r.P[i]);
    if (a > lobe) { lobe = a; iLobe = i; }
    if (a < node) { node = a; iNode = i; }
  }
  const Y = (i) => lum(out[i * 4], out[i * 4 + 1], out[i * 4 + 2]);
  return { lobe: Y(iLobe), node: Y(iNode) };
}

test("relief: at full loudness a lobe is far brighter than a node", () => {
  const { lobe, node } = lobeAndNode(1);
  assert.ok(lobe - node > 140, `lobe ${lobe.toFixed(0)}, node ${node.toFixed(0)}`);
});

test("relief: a quiet passage dims the lobes; a node stays dark either way", () => {
  const loud = lobeAndNode(1), soft = lobeAndNode(0.15);
  assert.ok(loud.lobe - soft.lobe > 80, `lobe ${loud.lobe.toFixed(0)} vs ${soft.lobe.toFixed(0)}`);
  assert.ok(soft.node < 40 && loud.node < 40, `nodes ${soft.node.toFixed(0)}, ${loud.node.toFixed(0)}`);
});

test("fieldRaster: `fast` sets the loudness while `amp` sets the shape", () => {
  const room = box();
  const n = room.modes.length;
  const amp = new Float32Array(n), fast = new Float32Array(n);
  amp[0] = 1; fast[0] = 0.2;
  const r = fieldRaster(room, amp, new Int8Array(n).fill(1), { width: 40, height: 32, rotate: true, lead: 0, fast });
  assert.ok(Math.abs(r.loud - 0.2) < 1e-6, `loud ${r.loud}`);
});

test("relief: the lead's loudest places crossfade from the previous lead's", () => {
  const room = box();
  const n = room.modes.length;
  const j = room.modes.findIndex((m) => m.nz === 0 && m.n2d >= 0 && Math.abs(m.f - 343 / 8) < 1);
  const k = room.modes.findIndex((m) => m.nz === 0 && m.n2d >= 0 && Math.abs(m.f - 343 / 10) < 1);
  assert.ok(j >= 0 && k >= 0 && j !== k);
  const amp = new Float32Array(n).fill(0); amp[j] = 0.8; amp[k] = 0.8;
  const accent = hexRgb(PALETTES.relief.accent);
  const tinted = (mix) => {
    const r = fieldRaster(room, amp, new Int8Array(n).fill(1), { width: W, height: H, rotate: true, lead: j, prevLead: k, mix });
    const out = new Uint8ClampedArray(W * H * 4);
    reliefPixels(r, PALETTES.relief, r.glow, out, r.glowPrev);
    // Pixels at each lead's own antinodes (|φ| near 1 there, small for the other's).
    let onJ = 0, onK = 0;
    for (let i = 0; i < W * H; i++) {
      if (!r.inside[i]) continue;
      const d = Math.abs(out[i * 4] - accent[0]) + Math.abs(out[i * 4 + 1] - accent[1]) + Math.abs(out[i * 4 + 2] - accent[2]);
      if (d > 60) continue;
      if (Math.abs(r.lead[i]) > 0.97 && Math.abs(r.leadPrev[i]) < 0.3) onJ++;
      if (Math.abs(r.leadPrev[i]) > 0.97 && Math.abs(r.lead[i]) < 0.3) onK++;
    }
    return { onJ, onK };
  };
  const start = tinted(0), end = tinted(1);
  assert.ok(start.onK > 0 && start.onJ === 0, JSON.stringify(start));
  assert.ok(end.onJ > 0 && end.onK === 0, JSON.stringify(end));
});

// The owner, 2026-12-13: the list's tones on the plan instead of the whole field's glow (which read as
// "the speakers"): the lead in the accent, the others in the list's greys.
test("placeGroups: a fine entry is its mode, a third its modes; the lead marked as the panel does", () => {
  const room = box();
  const third = thirdOf;
  const j = room.modes.findIndex((m) => m.n2d >= 0);
  const fine = placeGroups(room, [{ mode: j, third: third(room.modes[j].f), share: 1 }], j);
  assert.deepEqual(fine, [{ modes: [j], share: 1, lead: true }]);
  const th = placeGroups(room, [{ mode: null, third: third(room.modes[j].f), share: 0.7 }], j);
  assert.ok(th[0].modes.includes(j) && th[0].modes.every((q) => third(room.modes[q].f) === third(room.modes[j].f)));
  assert.equal(th[0].lead, true);
  assert.equal(placeGroups(room, [{ mode: j, third: 0, share: 1 }], -1)[0].lead, false);
  const k = room.modes.findIndex((m, q) => q !== j && m.n2d >= 0);
  assert.deepEqual(placeGroups(room, [{ mode: j, third: 0, share: 1 }], k).at(-1), { modes: [k], share: 0, lead: true }, "a lead off the list is still drawn");
});

test("relief shows only the lead tone, over the whole room; the other listed tones stay off the plan", () => {
  const room = box();
  const n = room.modes.length;
  const two = room.modes.map((m, j) => j).filter((j) => room.modes[j].n2d >= 0).slice(0, 2);
  const amp = new Float32Array(n), signs = new Int8Array(n).fill(1);
  amp[two[0]] = 0.5; amp[two[1]] = 0.6;
  const groups = [{ modes: [two[1]], share: 1, lead: false }, { modes: [two[0]], share: 0.8, lead: true }];
  const r = fieldRaster(room, amp, signs, { width: W, height: H, rotate: true, lead: two[0], groups });
  assert.equal(r.places.length, 1);
  assert.equal(r.places[0].lead, true);
  const out = reliefPixels(r, PALETTES.relief, r.glow, new Uint8ClampedArray(W * H * 4), r.glowPrev);
  let inside = 0, warm = 0, grey = 0;
  for (let i = 0; i < W * H; i++) {
    if (!r.inside[i]) continue;
    inside++;
    const [R, G, B] = [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]];
    if (R > G + 10 && G > B) warm++;
    if (lum(R, G, B) > 40 && Math.abs(R - B) < 15) grey++;
  }
  assert.ok(warm / inside > 0.95, `${(100 * warm / inside).toFixed(1)} % in the accent's hue`);
  assert.equal(grey, 0, "no grey tone on the plan");
  assert.deepEqual(fieldRaster(room, amp, signs, { width: W, height: H, rotate: true, lead: -1, groups: [groups[0]] }).places, []);
});

test("a low tone lights the whole room, its loudest places most; a node is filled, not black", () => {
  const room = box();
  const n = room.modes.length;
  const j = room.modes.findIndex((m) => m.n2d >= 0);   // the lowest mode with a shape on the plan
  const amp = new Float32Array(n), signs = new Int8Array(n).fill(1);
  amp[j] = 0.6;
  const r = fieldRaster(room, amp, signs, { width: W, height: H, rotate: true, lead: j, groups: [{ modes: [j], share: 1, lead: true }] });
  let lo = 1, hi = 0;
  for (let i = 0; i < W * H; i++) if (r.inside[i]) { lo = Math.min(lo, r.places[0].map[i]); hi = Math.max(hi, r.places[0].map[i]); }
  assert.ok(hi > 0.95, `loudest ${hi}`);
  assert.ok(lo > 0.35 && lo < 0.75, `a node at ${lo}: lit, below the loudest`);
});

test("above about 200 Hz a tone's level is nearly even over the room (many close modes, no stripes)", () => {
  const room = roomModes({ polygons: [BOX], ceiling: 2.5, speakers: SPEAKERS, boards: [] }, { fMax: 260 });
  const n = room.modes.length;
  const high = room.modes.map((m, j) => j).filter((j) => room.modes[j].f > 210 && room.modes[j].n2d >= 0);
  assert.ok(high.length >= 3);
  const amp = new Float32Array(n), signs = new Int8Array(n).fill(1);
  for (const j of high) amp[j] = 0.4;
  const r = fieldRaster(room, amp, signs, { width: W, height: H, rotate: true, lead: high[0], groups: [{ modes: high, share: 1, lead: true }] });
  let lo = 1;
  for (let i = 0; i < W * H; i++) if (r.inside[i]) lo = Math.min(lo, r.places[0].map[i]);
  assert.ok(lo > 0.9, `quietest place ${lo}`);
});

test("the level is worked out again every 0.25 s; the glow every frame; a new lead fades in over about 0.6 s", () => {
  const room = box();
  const n = room.modes.length;
  const js = room.modes.map((m, j) => j).filter((j) => room.modes[j].n2d >= 0).slice(0, 2);
  const signs = new Int8Array(n).fill(1);
  const reuse = {};
  const run = (a0, a1, groups, dt) => {
    const amp = new Float32Array(n); amp[js[0]] = a0; amp[js[1]] = a1;
    return fieldRaster(room, amp, signs, { width: W, height: H, rotate: true, lead: -1, groups, dt }, reuse);
  };
  const both = [{ modes: js, share: 1, lead: true }];
  const first = Float32Array.from(run(0.6, 0.01, both, 1).places[0].map);
  const soon = run(0.01, 0.6, both, 0.1);
  assert.deepEqual(Float32Array.from(soon.places[0].map), first, "within 0.25 s: the same level");
  assert.ok(soon.places[0].glow > 0, "the glow follows at once");
  assert.notDeepEqual(Float32Array.from(run(0.01, 0.6, both, 0.2).places[0].map), first, "after 0.25 s: worked out again");
  const settled = Float32Array.from(run(0.01, 0.6, both, 1).places[0].map);
  const other = [{ modes: [js[0]], share: 1, lead: true }];
  const target = Float32Array.from(fieldRaster(room, (() => { const a = new Float32Array(n); a[js[0]] = 0.01; a[js[1]] = 0.6; return a; })(), signs,
    { width: W, height: H, rotate: true, lead: -1, groups: other }).places[0].map);
  const mid = run(0.01, 0.6, other, 0.3).places[0].map;
  let between = 0, differ = 0;
  for (let i = 0; i < mid.length; i++) {
    if (Math.abs(settled[i] - target[i]) < 0.1) continue;
    differ++;
    if (mid[i] > Math.min(settled[i], target[i]) + 0.02 && mid[i] < Math.max(settled[i], target[i]) - 0.02) between++;
  }
  assert.ok(differ > 0 && between / differ > 0.9, `${between}/${differ} between the old and the new lead at 0.3 s`);
  const done = run(0.01, 0.6, other, 1).places[0].map;
  for (let i = 0; i < done.length; i += 97) assert.ok(Math.abs(done[i] - target[i]) < 1e-5);
});

test("reliefLight: a light ground under a light page, and an accent that reads on it", () => {
  const ramp = reliefRamp(PALETTES.reliefLight);
  assert.ok(lum(...ramp(0)) > 200, "the quiet room is light, not black");
  assert.ok(lum(...hexRgb(PALETTES.reliefLight.accent)) < lum(...ramp(0)) - 60, "the accent stands out from the ground");
});
