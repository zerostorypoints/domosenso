import { test } from "node:test";
import assert from "node:assert/strict";
import { cellSize, spaceGrid, modes2d, roomModes, sampleMode, applyDecays } from "./modes.js";
import { soundSpaces } from "./sound.js";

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

const BOX = [[0, 0], [4, 0], [4, 5], [0, 5]];
let boxRoom;
const box = () => (boxRoom ??= roomModes({ polygons: [BOX], ceiling: 2.5, speakers: [], boards: [] }, { fMax: 100 }));

test("box 4 × 5 × 2.5 includes the ceiling mode at 68.6 Hz and the (1,0,1) at √(42.9²+68.6²)", () => {
  const { modes } = box();
  const near = (f) => modes.find((m) => Math.abs(m.f - f) < 0.01 * f);
  const ceil = modes.find((m) => m.n2d === -1 && m.nz === 1);
  assert.ok(ceil && ceil.nz === 1);
  assert.ok(ceil.shape === undefined, "the 3D mode carries no copy of the shape");
  const v = near(Math.hypot(42.875, 68.6));
  assert.ok(v && v.nz === 1 && v.n2d >= 0);
  for (let i = 1; i < modes.length; i++) assert.ok(modes[i].f >= modes[i - 1].f);
  modes.forEach((m, i) => assert.equal(m.i, i));
  assert.ok(modes.every((m) => m.f <= 100));
  // The pure ceiling mode is the constant: the same value everywhere in the plan, cos(π z / H) in height.
  assert.ok(Math.abs(sampleMode(box(), ceil, 1, 1, 0) - 1) < 1e-9);
  assert.ok(Math.abs(sampleMode(box(), ceil, 3, 4, 0) - 1) < 1e-9);
  assert.ok(Math.abs(sampleMode(box(), ceil, 2, 2, 1.25)) < 1e-9);
});

test("volume and Sabine surface: floor, ceiling and the walls' perimeter", () => {
  const r = box();
  assert.ok(Math.abs(r.volume - 50) / 50 < 0.01);
  assert.ok(Math.abs(r.surface - (2 * 20 + 18 * 2.5)) / 85 < 0.01);
});

test("two rooms of one open space give one set; the same rooms without the group give two", () => {
  const a = [[0, 0], [3, 0], [3, 4], [0, 4]];
  const b = [[3, 0], [6, 0], [6, 4], [3, 4]];
  const sensors = [{ at: [1, 1] }];
  const [joined] = soundSpaces([a, b], [[0, 1]], sensors);
  const [alone] = soundSpaces([a, b], [], sensors);
  assert.deepEqual(joined.rooms, [0, 1]);
  assert.deepEqual(alone.rooms, [0]);
  const one = roomModes({ polygons: joined.rooms.map((i) => [a, b][i]), speakers: [], boards: [] }, { fMax: 60 });
  assert.ok(Math.abs(one.grid.n * one.grid.h ** 2 - 24) / 24 < 0.02); // one grid over both rooms
  assert.ok(Math.abs(one.volume - 60) / 60 < 0.02);
  // One 6 × 4 box: lowest 2D mode c/12 = 28.6 Hz along the length.
  const f2d = one.modes.filter((m) => m.nz === 0);
  assert.ok(Math.abs(f2d[0].f - 28.6) < 0.3);
  const rooms = [a, b].map((p) => roomModes({ polygons: [p], speakers: [], boards: [] }, { fMax: 60 }));
  assert.equal(rooms.length, 2);
  rooms.forEach((r) => assert.ok(Math.abs(r.modes.filter((m) => m.nz === 0)[0].f - 42.9) < 0.5));
  assert.ok(Math.abs(rooms[0].volume + rooms[1].volume - one.volume) / one.volume < 0.02);
});

test("two separated rectangles leave no constant mode in the output", () => {
  const left = [[0, 0], [2, 0], [2, 3], [0, 3]];
  const right = [[5, 0], [7, 0], [7, 3], [5, 3]];
  const g = spaceGrid([left, right], 0.1);
  const modes = modes2d(g, { fMax: 100 });
  assert.ok(modes.length > 0);
  // c/(2·3) = 57 Hz is the lowest of either part; a λ ≈ 0 mode would sit near 0 Hz.
  assert.ok(modes[0].f > 50, `lowest mode ${modes[0].f} Hz`);
});

test("an empty space gives an explicit empty result with finite numbers", () => {
  const g = spaceGrid([], 0.1);
  assert.equal(g.n, 0);
  for (const v of [g.x0, g.y0, g.W, g.H]) assert.ok(Number.isFinite(v));
  const r = roomModes({ polygons: [], speakers: [], boards: [] }, { fMax: 250 });
  assert.deepEqual(r.modes, []);
  assert.equal(r.volume, 0);
  assert.equal(r.surface, 0);
  assert.ok(Number.isFinite(r.grid.x0) && Number.isFinite(r.grid.y0));
});

test("couple is the mean of the shape at the speakers; with no speakers every couple is 1", () => {
  const sp = [{ x: 0.2, y: 0.2, z: 0.9 }, { x: 3.8, y: 4.8 }];
  const room = roomModes({ polygons: [BOX], ceiling: 2.5, speakers: sp, boards: [{ key: "a", x: 2, y: 2.5 }, { key: "b", x: 1, y: 1, z: 1.2 }] }, { fMax: 60 });
  assert.ok(room.modes.length > 0);
  for (const m of room.modes) {
    assert.equal(m.atSpeakers.length, 2);
    assert.ok(Math.abs(m.couple - (m.atSpeakers[0] + m.atSpeakers[1]) / 2) < 1e-12);
    assert.ok(Math.abs(m.atSpeakers[0] - sampleMode(room, m, 0.2, 0.2, 0.9)) < 1e-12);
    assert.deepEqual([...m.atBoards.keys()], ["a", "b"]);
    assert.ok(Math.abs(m.atBoards.get("b") - sampleMode(room, m, 1, 1, 1.2)) < 1e-12);
    // Board z defaults to 0.8 m.
    assert.ok(Math.abs(m.atBoards.get("a") - sampleMode(room, m, 2, 2.5, 0.8)) < 1e-12);
  }
  // The (1,0) mode: +1 at one end wall, −1 at the other, so opposite corners cancel.
  const first = room.modes[0];
  assert.ok(Math.abs(first.couple) < 0.1);
  for (const m of box().modes) { assert.equal(m.couple, 1); assert.deepEqual(m.atSpeakers, []); }
  assert.ok(box().modes.every((m) => Number.isFinite(m.decay)));
});

test("estimated decay from Sabine: a 60 m³ box with default absorption gives 0.4–0.9 s at 63 Hz", () => {
  const room = roomModes({ polygons: [BOX], ceiling: 3, speakers: [], boards: [] }, { fMax: 100 });
  const m = room.modes.reduce((a, b) => (Math.abs(b.f - 63) < Math.abs(a.f - 63) ? b : a));
  assert.ok(Math.abs(m.f - 63) < 12);
  assert.ok(m.decay >= 0.4 && m.decay <= 0.9, `T ${m.decay}`);
  assert.equal(m.decaySource, "estimated");
  // The 125 Hz octave (88–177 Hz) has α = 0.15; 63 Hz has 0.12.
  const m100 = room.modes.find((x) => x.f > 88.4 && x.f < 112);
  assert.ok(m100);
  assert.ok(Math.abs(m100.decay - (0.161 * room.volume) / (room.surface * 0.15)) < 1e-9);
  const m63 = room.modes.find((x) => x.f > 44.5 && x.f < 88.4);
  assert.ok(Math.abs(m63.decay - (0.161 * room.volume) / (room.surface * 0.12)) < 1e-9);
});

test("applyDecays: a measured octave sets its modes, a per-mode value wins, the rest stay estimated", () => {
  const room = roomModes({ polygons: [BOX], ceiling: 2.5, speakers: [], boards: [] }, { fMax: 200 });
  const inOct = room.modes.filter((m) => m.f >= 88.4 && m.f < 176.8);
  assert.ok(inOct.length >= 3);
  const pick = inOct[1];
  applyDecays(room, { octaves: new Map([[125, 0.42]]), modes: new Map([[pick.f + 0.3, 0.6]]) });
  for (const m of inOct) {
    if (m === pick) { assert.equal(m.decay, 0.6); } else { assert.equal(m.decay, 0.42); }
    assert.equal(m.decaySource, "measured");
  }
  const outside = room.modes.filter((m) => m.f < 88.4 || m.f >= 176.8);
  assert.ok(outside.length > 0);
  assert.ok(outside.every((m) => m.decaySource === "estimated"));
  // A second call with less data goes back to the estimate rather than keeping stale values.
  applyDecays(room, { octaves: new Map(), modes: new Map() });
  assert.ok(room.modes.every((m) => m.decaySource === "estimated"));
});

test("height is the listening height (default 1.0), apart from the ceiling", () => {
  const a = roomModes({ polygons: [BOX], ceiling: 2.5, speakers: [], boards: [] }, { fMax: 60 });
  assert.equal(a.height, 1.0);
  assert.equal(a.ceiling, 2.5);
  const b = roomModes({ polygons: [BOX], ceiling: 2.5, speakers: [], boards: [] }, { fMax: 60, height: 1.4 });
  assert.equal(b.height, 1.4);
  assert.equal(b.ceiling, 2.5);
});
