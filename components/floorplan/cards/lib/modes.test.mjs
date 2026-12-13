import { test } from "node:test";
import assert from "node:assert/strict";
import { cellSize, spaceGrid, modes2d } from "./modes.js";

const C = 343;
const LX = 4.0;
const LY = 5.2;
const RECT = [[0, 0], [LX, 0], [LX, LY], [0, LY]];
const L_SHAPE = [[0, 0], [6, 0], [6, 4], [3.5, 4], [3.5, 7], [0, 7]];

function analytic(fMax) {
  const out = [];
  for (let m = 0; m < 40; m++) {
    for (let n = 0; n < 40; n++) {
      if (!m && !n) continue;
      const f = (C / 2) * Math.hypot(m / LX, n / LY);
      if (f <= fMax) out.push({ m, n, f });
    }
  }
  return out.sort((a, b) => a.f - b.f);
}

// One solve shared by the rectangle tests: the solver is the slow part.
const RECT_GRID = spaceGrid([RECT], 0.08);
const RECT_MODES = modes2d(RECT_GRID, { fMax: 200 });

test("cellSize: √(area / 6000) clamped to 0.06–0.12 m", () => {
  assert.equal(cellSize(20), 0.06);
  assert.ok(Math.abs(cellSize(50) - 0.0913) < 1e-4);
  assert.equal(cellSize(200), 0.12);
});

test("spaceGrid: cells inside, ordered along the shorter side", () => {
  const g = RECT_GRID;
  assert.equal(g.W, 50);
  assert.equal(g.H, 65);
  assert.equal(g.n, 50 * 65);
  assert.equal(g.index.length, g.n);
  assert.equal(g.mask.reduce((s, v) => s + v, 0), g.n);
  // Row by row when the grid is narrower than tall: consecutive cells are x-neighbours.
  assert.equal(g.index[1] - g.index[0], 1);
  const wide = spaceGrid([[[0, 0], [5.2, 0], [5.2, 4], [0, 4]]], 0.08);
  assert.equal(wide.index[1] - wide.index[0], wide.W);
  const l = spaceGrid([L_SHAPE], 0.1);
  assert.equal(l.n, 60 * 40 + 35 * 30);
});

test("rectangle 4.0 × 5.2 m matches c/2·√((m/Lx)²+(n/Ly)²) within 0.5 % up to 200 Hz", () => {
  const want = analytic(200);
  assert.equal(RECT_MODES.length, want.length);
  want.forEach((w, i) => {
    const got = RECT_MODES[i].f;
    assert.ok(Math.abs(got - w.f) / w.f < 0.005, `(${w.m},${w.n}) ${w.f.toFixed(2)} Hz, got ${got.toFixed(2)}`);
  });
  for (let i = 1; i < RECT_MODES.length; i++) assert.ok(RECT_MODES[i].f >= RECT_MODES[i - 1].f);
  for (const m of RECT_MODES) {
    assert.equal(m.shape.length, RECT_GRID.n);
    const peak = m.shape.reduce((s, v) => Math.max(s, Math.abs(v)), 0);
    assert.ok(Math.abs(peak - 1) < 1e-6);
  }
});

test("rectangle shapes correlate above 0.99 with cos·cos", () => {
  const want = analytic(200);
  const lone = want.filter((w, i) =>
    (i === 0 || want[i].f / want[i - 1].f > 1.02) && (i === want.length - 1 || want[i + 1].f / want[i].f > 1.02));
  assert.ok(lone.length >= 6);
  const g = RECT_GRID;
  for (const w of lone.slice(0, 6)) {
    const mode = RECT_MODES.reduce((a, b) => (Math.abs(b.f - w.f) < Math.abs(a.f - w.f) ? b : a));
    let sab = 0, saa = 0, sbb = 0;
    for (let k = 0; k < g.n; k++) {
      const cell = g.index[k];
      const x = g.x0 + ((cell % g.W) + 0.5) * g.h;
      const y = g.y0 + (Math.floor(cell / g.W) + 0.5) * g.h;
      const a = Math.cos((w.m * Math.PI * x) / LX) * Math.cos((w.n * Math.PI * y) / LY);
      const b = mode.shape[k];
      sab += a * b; saa += a * a; sbb += b * b;
    }
    const r = Math.abs(sab) / Math.sqrt(saa * sbb);
    assert.ok(r > 0.99, `(${w.m},${w.n}) correlation ${r}`);
  }
});

test("L-shape first 8 frequencies within 1 % of the same shape at h/2", () => {
  const coarse = modes2d(spaceGrid([L_SHAPE], 0.1), { fMax: 120 });
  const fine = modes2d(spaceGrid([L_SHAPE], 0.05), { fMax: 120 });
  assert.ok(coarse.length >= 8 && fine.length >= 8);
  for (let i = 0; i < 8; i++) {
    const d = Math.abs(coarse[i].f - fine[i].f) / fine[i].f;
    assert.ok(d < 0.01, `mode ${i}: ${coarse[i].f.toFixed(2)} vs ${fine[i].f.toFixed(2)} Hz`);
  }
});

test("a square's degenerate pairs come out as two modes each", () => {
  const sq = modes2d(spaceGrid([[[0, 0], [3, 0], [3, 3], [0, 3]]], 0.1), { fMax: 120 });
  // (1,0),(0,1) at 57.2 Hz; (1,1) at 80.8; (2,0),(0,2) at 114.3.
  assert.deepEqual(sq.map((m) => Math.round(m.f)), [57, 57, 81, 114, 114]);
  // The pair is two independent shapes, not one twice.
  const [a, b] = sq;
  let ab = 0, aa = 0, bb = 0;
  for (let k = 0; k < a.shape.length; k++) { ab += a.shape[k] * b.shape[k]; aa += a.shape[k] ** 2; bb += b.shape[k] ** 2; }
  assert.ok(Math.abs(ab) / Math.sqrt(aa * bb) < 1e-3);
});

test("modes2d is deterministic and honours c", () => {
  const g = spaceGrid([[[0, 0], [3, 0], [3, 2], [0, 2]]], 0.1);
  const a = modes2d(g, { fMax: 150 });
  const b = modes2d(g, { fMax: 150 });
  assert.deepEqual(a.map((m) => m.f), b.map((m) => m.f));
  assert.deepEqual(Array.from(a[0].shape), Array.from(b[0].shape));
  const slow = modes2d(g, { fMax: 150, c: 171.5 });
  assert.ok(Math.abs(slow[0].f - a[0].f / 2) < 1e-6);
});
