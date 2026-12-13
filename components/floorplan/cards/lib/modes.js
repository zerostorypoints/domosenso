// A space's room modes from its floor plan (SPEC-083, "The modes (general)"): the floor as square
// cells, the Neumann Laplacian on them (rigid walls), and its lowest eigenpairs. Pure: no DOM, so it
// runs in a worker and under `node --test`.

import { pointInPolygon } from "./geometry.js";

const SIGMA = 1e-3;      // 1/m²: shift that makes L + σI positive definite (L is singular: the constant)
const BLOCK = 40;        // Lanczos steps between convergence checks
const TOL = 1e-6;        // residual, relative to the largest eigenvalue
const SEED = 0x9e3779b9; // fixed start vector: the same plan gives the same modes

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// About 6 000 cells for any space, but never coarser than 0.12 m (error at 250 Hz) nor finer than
// 0.06 m (cost).
export function cellSize(area) {
  return clamp(Math.sqrt(area / 6000), 0.06, 0.12);
}

// Cells whose centre lies inside any of the polygons. `index[k]` is the grid cell (row * W + col) of
// solver cell k, numbered along the grid's shorter side so the matrix's bandwidth is that side.
export function spaceGrid(polygons, h) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polygons) {
    for (const [x, y] of poly) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  // No polygon: an explicit empty grid, so callers never see Infinity.
  if (!(x1 >= x0)) return { x0: 0, y0: 0, h, W: 0, H: 0, mask: new Uint8Array(0), index: new Int32Array(0), n: 0 };
  // The slack keeps a side that is a whole number of cells from gaining an empty column to rounding.
  const W = Math.max(1, Math.ceil((x1 - x0) / h - 1e-9));
  const H = Math.max(1, Math.ceil((y1 - y0) / h - 1e-9));
  const mask = new Uint8Array(W * H);
  let n = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const c = [x0 + (i + 0.5) * h, y0 + (j + 0.5) * h];
      if (polygons.some((poly) => pointInPolygon(c, poly))) { mask[j * W + i] = 1; n++; }
    }
  }
  const index = new Int32Array(n);
  let k = 0;
  if (W <= H) {
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (mask[j * W + i]) index[k++] = j * W + i;
  } else {
    for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) if (mask[j * W + i]) index[k++] = j * W + i;
  }
  return { x0, y0, h, W, H, mask, index, n };
}

// The 5-point Laplacian with zero normal gradient at the walls, as neighbour lists in solver order.
function laplacian(grid) {
  const { W, H, mask, index, n, h } = grid;
  const at = new Int32Array(W * H).fill(-1);
  for (let k = 0; k < n; k++) at[index[k]] = k;
  const nb = [];
  const deg = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const cell = index[k];
    const i = cell % W, j = (cell - i) / W;
    const list = [];
    if (i > 0 && mask[cell - 1]) list.push(at[cell - 1]);
    if (i < W - 1 && mask[cell + 1]) list.push(at[cell + 1]);
    if (j > 0 && mask[cell - W]) list.push(at[cell - W]);
    if (j < H - 1 && mask[cell + W]) list.push(at[cell + W]);
    nb.push(list);
    deg[k] = list.length;
  }
  const inv = 1 / (h * h);
  const apply = (x, out) => {
    for (let k = 0; k < n; k++) {
      let s = deg[k] * x[k];
      for (const m of nb[k]) s -= x[m];
      out[k] = s * inv;
    }
    return out;
  };
  return { nb, deg, inv, apply };
}

// Banded Cholesky G Gᵀ of L + σI; rows stored as the b + 1 entries left of and on the diagonal.
function bandedCholesky(lap, n, sigma) {
  let b = 0;
  lap.nb.forEach((list, k) => { for (const m of list) b = Math.max(b, Math.abs(k - m)); });
  const w = b + 1;
  const G = new Float64Array(n * w); // G[k * w + (k - j)] = entry (k, j)
  for (let k = 0; k < n; k++) {
    G[k * w] = lap.deg[k] * lap.inv + sigma;
    for (const m of lap.nb[k]) if (m < k) G[k * w + (k - m)] = -lap.inv;
  }
  for (let k = 0; k < n; k++) {
    const lo = Math.max(0, k - b);
    for (let j = lo; j <= k; j++) {
      let s = G[k * w + (k - j)];
      const from = Math.max(lo, j - b);
      for (let p = from; p < j; p++) s -= G[k * w + (k - p)] * G[j * w + (j - p)];
      G[k * w + (k - j)] = j === k ? Math.sqrt(s) : s / G[j * w];
    }
  }
  return (rhs, out) => {
    for (let k = 0; k < n; k++) {
      let s = rhs[k];
      for (let p = Math.max(0, k - b); p < k; p++) s -= G[k * w + (k - p)] * out[p];
      out[k] = s / G[k * w];
    }
    for (let k = n - 1; k >= 0; k--) {
      let s = out[k];
      for (let p = k + 1; p <= Math.min(n - 1, k + b); p++) s -= G[p * w + (p - k)] * out[p];
      out[k] = s / G[k * w];
    }
    return out;
  };
}

// Eigenvalues (ascending) of the symmetric tridiagonal matrix with diagonal d and off-diagonal e
// (e[i] couples i and i+1), by the implicit QL algorithm (EISPACK tql2). The rotations act on the
// given rows of V only: a convergence check needs only the last row, the Ritz vectors all of them.
function tql2(d, e, V) {
  const n = d.length;
  const eps = 2 ** -52;
  let f = 0, tst1 = 0;
  for (let l = 0; l < n; l++) {
    tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l;
    while (m < n - 1 && Math.abs(e[m]) > eps * tst1) m++;
    if (m > l) {
      do {
        let g = d[l];
        let p = (d[l + 1] - g) / (2 * e[l]);
        let r = Math.hypot(p, 1);
        if (p < 0) r = -r;
        d[l] = e[l] / (p + r);
        d[l + 1] = e[l] * (p + r);
        const dl1 = d[l + 1];
        let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h;
        f += h;
        p = d[m];
        let c = 1, c2 = 1, c3 = 1, s = 0, s2 = 0;
        const el1 = e[l + 1];
        for (let i = m - 1; i >= l; i--) {
          c3 = c2; c2 = c; s2 = s;
          g = c * e[i]; h = c * p;
          r = Math.hypot(p, e[i]);
          e[i + 1] = s * r; s = e[i] / r; c = p / r;
          p = c * d[i] - s * g;
          d[i + 1] = h + s * (c * g + s * d[i]);
          for (const row of V) {
            const t = row[i + 1];
            row[i + 1] = s * row[i] + c * t;
            row[i] = c * row[i] - s * t;
          }
        }
        p = (-s * s2 * c3 * el1 * e[l]) / dl1;
        e[l] = s * p; d[l] = c * p;
      } while (Math.abs(e[l]) > eps * tst1);
    }
    d[l] += f; e[l] = 0;
  }
  const order = Array.from(d.keys()).sort((a, b) => d[a] - d[b]);
  return { values: order.map((i) => d[i]), rows: V.map((row) => order.map((i) => row[i])) };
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

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const axpy = (y, a, x) => { for (let i = 0; i < y.length; i++) y[i] += a * x[i]; };
// Classical Gram–Schmidt against an orthonormal basis, four vectors per sweep over w: the basis is
// read once per pass instead of twice, which is the solver's cost on a large space.
function orthogonalise(w, basis) {
  const n = w.length;
  const m = basis.length;
  const c = new Float64Array(m);
  let j = 0;
  for (; j + 3 < m; j += 4) {
    const a = basis[j], b = basis[j + 1], d = basis[j + 2], e = basis[j + 3];
    let sa = 0, sb = 0, sd = 0, se = 0;
    for (let i = 0; i < n; i++) { const x = w[i]; sa += a[i] * x; sb += b[i] * x; sd += d[i] * x; se += e[i] * x; }
    c[j] = sa; c[j + 1] = sb; c[j + 2] = sd; c[j + 3] = se;
  }
  for (; j < m; j++) c[j] = dot(basis[j], w);
  j = 0;
  for (; j + 3 < m; j += 4) {
    const a = basis[j], b = basis[j + 1], d = basis[j + 2], e = basis[j + 3];
    const ca = c[j], cb = c[j + 1], cd = c[j + 2], ce = c[j + 3];
    for (let i = 0; i < n; i++) w[i] -= ca * a[i] + cb * b[i] + cd * d[i] + ce * e[i];
  }
  for (; j < m; j++) axpy(w, -c[j], basis[j]);
}

// One Lanczos run on (L + σI)⁻¹, deflated against the locked eigenvectors, until every Ritz pair up to
// the first one past λMax has converged. Returns the converged pairs with λ ≤ λMax.
function lanczosRun(ctx, locked, lambdaMax, random) {
  const { n, solve, apply, lambdaTop } = ctx;
  const limit = n - locked.length;
  if (limit <= 0) return [];
  let q = new Float64Array(n);
  for (let i = 0; i < n; i++) q[i] = random() - 0.5;
  orthogonalise(q, locked); orthogonalise(q, locked);
  const qn = Math.sqrt(dot(q, q));
  if (qn === 0) return [];
  for (let i = 0; i < n; i++) q[i] /= qn;
  const Q = [q];
  const alpha = [], beta = [];
  const w = new Float64Array(n);
  const tmp = new Float64Array(n);
  let breakdown = false;
  for (;;) {
    const stop = Math.min(limit, Q.length - 1 + BLOCK);
    while (alpha.length < stop && !breakdown) {
      const j = alpha.length;
      solve(Q[j], w);
      orthogonalise(w, locked);
      const a = dot(Q[j], w);
      alpha.push(a);
      axpy(w, -a, Q[j]);
      if (j > 0) axpy(w, -beta[j - 1], Q[j - 1]);
      // Full reorthogonalisation keeps the basis orthogonal to rounding, so no ghost copies. A second
      // pass only when the first cancelled most of w (Daniel–Gragg–Kaufman–Stewart): it is the cost.
      const before = Math.sqrt(dot(w, w));
      orthogonalise(w, Q); orthogonalise(w, locked);
      let bn = Math.sqrt(dot(w, w));
      if (bn < 0.7 * before) {
        orthogonalise(w, Q); orthogonalise(w, locked);
        bn = Math.sqrt(dot(w, w));
      }
      beta.push(bn);
      if (bn < 1e-12 * Math.abs(a) || alpha.length === limit) { breakdown = true; break; }
      Q.push(Float64Array.from(w, (v) => v / bn));
    }
    const k = alpha.length;
    const e = beta.slice(0, k - 1).concat([0]);
    const last = new Float64Array(k); last[k - 1] = 1;
    const est = tql2(alpha.slice(), e, [last]);
    // A y − θ y = β zₖ q₊ for the Ritz pair (θ, y) of A = (L + σI)⁻¹, so the residual in L is
    // ‖L y − λ y‖ = |β zₖ| · ‖(L + σI) q₊‖ / θ, exact and without forming y.
    let bk = 0;
    if (!breakdown) {
      const next = Q[k];
      apply(next, tmp);
      let s = 0;
      for (let r = 0; r < n; r++) s += (tmp[r] + SIGMA * next[r]) ** 2;
      bk = beta[k - 1] * Math.sqrt(s);
    }
    // θ descending is λ ascending.
    const pairs = [];
    let passed = false;
    for (let i = k - 1; i >= 0; i--) {
      const theta = est.values[i];
      if (!(theta > 0)) break;
      if (Math.abs(bk * est.rows[0][i]) / theta >= TOL * lambdaTop) break;
      const lambda = 1 / theta - SIGMA;
      if (lambda > lambdaMax) { passed = true; break; }
      pairs.push(i);
    }
    if (!passed && !breakdown && k < limit) continue;
    // Converged (or the Krylov space is exhausted): build and check the Ritz vectors.
    const V = Array.from({ length: k }, (_, r) => { const row = new Float64Array(k); row[r] = 1; return row; });
    const full = tql2(alpha.slice(), beta.slice(0, k - 1).concat([0]), V);
    const out = [];
    let failed = false;
    const Ly = new Float64Array(n);
    for (const i of pairs) {
      const y = new Float64Array(n);
      for (let r = 0; r < k; r++) axpy(y, full.rows[r][i], Q[r]);
      const yn = Math.sqrt(dot(y, y));
      for (let r = 0; r < n; r++) y[r] /= yn;
      apply(y, Ly);
      const lambda = dot(y, Ly);
      let res = 0;
      for (let r = 0; r < n; r++) res += (Ly[r] - lambda * y[r]) ** 2;
      if (Math.sqrt(res) < TOL * lambdaTop) out.push({ lambda, y });
      else failed = true;
    }
    if (failed && !breakdown && k < limit) continue;
    return out;
  }
}

// The space's 2D modes up to fMax, ascending, without the constant one. Each shape is on the solver's
// cells (grid.index order), scaled so its largest magnitude is +1. Degenerate pairs (a square's (1,0)
// and (0,1)) come out as two modes: a single Lanczos start vector sees one direction of each
// eigenspace, so further runs deflated against the found vectors pick up the rest.
export function modes2d(grid, { fMax, c = 343 }) {
  const { n, h } = grid;
  if (!n) return [];
  const lap = laplacian(grid);
  const solve = bandedCholesky(lap, n, SIGMA);
  const lambdaTop = 8 / (h * h); // Gershgorin bound of L
  const lambdaMax = (2 * Math.PI * fMax / c) ** 2;
  const ctx = { n, solve, apply: lap.apply, lambdaTop };
  const random = mulberry32(SEED);
  const locked = [];
  const found = [];
  // Each run sees one direction of every eigenspace; 8 runs outlast any multiplicity a plan has (a
  // square's is 2, a cube's 3) and bound the time if rounding keeps yielding a stray pair.
  for (let run = 0; run < 8; run++) {
    const pairs = lanczosRun(ctx, locked, lambdaMax, random);
    if (!pairs.length) break;
    for (const p of pairs) { locked.push(p.y); found.push(p); }
  }
  return found
    // The constant mode (one per disconnected part) has λ at rounding level.
    .filter((p) => p.lambda > TOL * lambdaTop)
    .sort((a, b) => a.lambda - b.lambda)
    .map(({ lambda, y }) => {
      let peak = 0;
      for (let i = 0; i < n; i++) if (Math.abs(y[i]) > Math.abs(peak)) peak = y[i];
      return { f: (c * Math.sqrt(lambda)) / (2 * Math.PI), shape: Float32Array.from(y, (v) => v / peak) };
    })
    .filter((m) => m.f <= fMax);
}

// Default absorption per octave centred 31.5, 63, 125, 250, 500 Hz. Inference: a furnished living room
// (soft furnishings absorb more as frequency rises); replaced per octave by measured T20 values.
const OCTAVE_HZ = [31.5, 63, 125, 250, 500];
const ABSORPTION = [0.10, 0.12, 0.15, 0.18, 0.22];
const BOARD_Z = 0.8;   // m, the schema default of a board's point
const SPEAKER_Z = 0.9; // m, the schema has no speaker height yet

// Octave edges are the centre times 2^±1/2; a frequency past the table takes the nearest end.
function absorptionAt(f) {
  let best = 0;
  OCTAVE_HZ.forEach((hz, i) => { if (Math.abs(Math.log(f / hz)) < Math.abs(Math.log(f / OCTAVE_HZ[best]))) best = i; });
  return ABSORPTION[best];
}

// Sabine: T = 0.161 V / (S ᾱ), the time for −60 dB.
function sabine(room, f) {
  return room.surface > 0 ? (0.161 * room.volume) / (room.surface * absorptionAt(f)) : 0;
}

// Cells on the grid's boundary: each edge between an inside cell and the outside (or the grid's edge).
function perimeter(grid) {
  const { W, H, mask, h } = grid;
  let edges = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (!mask[j * W + i]) continue;
      if (i === 0 || !mask[j * W + i - 1]) edges++;
      if (i === W - 1 || !mask[j * W + i + 1]) edges++;
      if (j === 0 || !mask[(j - 1) * W + i]) edges++;
      if (j === H - 1 || !mask[(j + 1) * W + i]) edges++;
    }
  }
  return edges * h;
}

const polygonArea = (poly) => {
  let a = 0;
  poly.forEach(([x, y], i) => { const [x2, y2] = poly[(i + 1) % poly.length]; a += x * y2 - x2 * y; });
  return Math.abs(a) / 2;
};

// A 2D mode's shape on the whole grid (row * W + col), 0 outside, so a point can be sampled without
// the solver's ordering. n2d −1 is the constant.
function denseShape(room, n2d) {
  const { grid } = room;
  const cached = room.dense[n2d + 1];
  if (cached) return cached;
  const out = new Float32Array(grid.W * grid.H);
  for (let k = 0; k < grid.n; k++) out[grid.index[k]] = n2d < 0 ? 1 : room.shapes2d[n2d].shape[k];
  return (room.dense[n2d + 1] = out);
}

// The 3D mode's value at a point: bilinear on the 2D shape between cell centres (only inside cells
// count: a wall is rigid, so the value beside it is the nearest cell's) times cos(nz π z / H).
export function sampleMode(room, mode, x, y, z) {
  const { grid } = room;
  const shape = denseShape(room, mode.n2d);
  const gx = (x - grid.x0) / grid.h - 0.5, gy = (y - grid.y0) / grid.h - 0.5;
  const i0 = Math.floor(gx), j0 = Math.floor(gy);
  const fx = gx - i0, fy = gy - j0;
  let sum = 0, weight = 0;
  for (let dj = 0; dj < 2; dj++) {
    for (let di = 0; di < 2; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= grid.W || j >= grid.H || !grid.mask[j * grid.W + i]) continue;
      const w = (di ? fx : 1 - fx) * (dj ? fy : 1 - fy);
      sum += w * shape[j * grid.W + i];
      weight += w;
    }
  }
  const plan = weight > 0 ? sum / weight : 0;
  return mode.nz ? plan * Math.cos((mode.nz * Math.PI * z) / room.ceiling) : plan;
}

// The modes of one space up to fMax: each 2D mode times cos(nz π z / H) for nz = 0, 1, 2… while
// f = √(f2d² + (nz c / 2H)²) ≤ fMax. The 2D constant exists for nz > 0 only (the pure ceiling mode;
// n2d −1). `height` is the listening height the field is drawn at (room.height); room.ceiling is the
// room's own height. `space`: polygons of one open space, ceiling, speakers {x, y, z?}, boards {key, x, y, z?}.
export function roomModes(space, { fMax = 250, c = 343, height = 1.0 } = {}) {
  const polygons = space.polygons ?? [];
  const H = space.ceiling ?? 2.5;
  const area = polygons.reduce((s, p) => s + polygonArea(p), 0);
  const grid = spaceGrid(polygons, cellSize(area));
  if (!grid.n) return { grid, modes: [], volume: 0, surface: 0, ceiling: H, height, c };
  const cellArea = grid.n * grid.h * grid.h;
  const room = {
    grid, ceiling: H, height, c, modes: [], shapes2d: modes2d(grid, { fMax, c }), dense: [],
    volume: cellArea * H,
    surface: 2 * cellArea + perimeter(grid) * H,
  };
  const list = [];
  for (let nz = 0; (nz * c) / (2 * H) <= fMax; nz++) {
    const fz = (nz * c) / (2 * H);
    if (nz > 0) list.push({ f: fz, n2d: -1, nz });
    room.shapes2d.forEach((m, n2d) => {
      const f = Math.hypot(m.f, fz);
      if (f <= fMax) list.push({ f, n2d, nz });
    });
  }
  list.sort((a, b) => a.f - b.f);
  const boards = space.boards ?? [], speakers = space.speakers ?? [];
  room.modes = list.map((m, i) => {
    // n2d −1 is the 2D constant (the pure ceiling mode), which has no entry in modes2d.
    const mode = { ...m, i, atBoards: new Map(), atSpeakers: [], couple: 1, decay: 0, decaySource: "estimated" };
    for (const b of boards) mode.atBoards.set(b.key, sampleMode(room, mode, b.x, b.y, b.z ?? BOARD_Z));
    mode.atSpeakers = speakers.map((s) => sampleMode(room, mode, s.x, s.y, s.z ?? SPEAKER_Z));
    // Speakers play the bass in phase, so their pressures add: the mean is the mode's drive.
    if (speakers.length) mode.couple = mode.atSpeakers.reduce((s, v) => s + v, 0) / speakers.length;
    mode.decay = sabine(room, mode.f);
    return mode;
  });
  return room;
}

// Measured decays over the estimate: `octaves` maps an octave centre (Hz) to its T20, `modes` maps a
// mode's frequency to its own T. A mode takes its own value (key within 0.5 Hz), else its octave's
// (f within centre × 2^±1/2), else the Sabine estimate again, so stale values never linger.
export function applyDecays(room, measured) {
  const octaves = [...(measured.octaves ?? [])];
  const perMode = [...(measured.modes ?? [])];
  for (const m of room.modes) {
    let own = null, bestD = 0.5 + 1e-9;
    for (const [f, t] of perMode) if (Math.abs(f - m.f) < bestD) { bestD = Math.abs(f - m.f); own = t; }
    const oct = octaves.find(([hz]) => m.f >= hz / Math.SQRT2 && m.f < hz * Math.SQRT2);
    const t = own ?? oct?.[1];
    if (t !== undefined && t !== null) { m.decay = t; m.decaySource = "measured"; }
    else { m.decay = sabine(room, m.f); m.decaySource = "estimated"; }
  }
}

// One serialisation for the worker's reply and the cache: `meta` is plain data (structured-clonable,
// no typed arrays), `buffers` are the Float32Array/Int32Array/Uint8Array parts, transferable. The
// lazy dense shapes are not sent: they are rebuilt on first sample.
export function packRoom(room) {
  const { grid, shapes2d = [], modes, dense, ...rest } = room;
  const { mask, index, ...gridMeta } = grid;
  return {
    meta: {
      ...rest, grid: gridMeta,
      shapes2d: shapes2d.map((m) => ({ f: m.f })),
      modes: modes.map((m) => ({ ...m, atBoards: [...m.atBoards] })),
    },
    buffers: { mask, index, shapes: shapes2d.map((m) => m.shape) },
  };
}

export function unpackRoom({ meta, buffers }) {
  return {
    ...meta,
    grid: { ...meta.grid, mask: buffers.mask, index: buffers.index },
    shapes2d: meta.shapes2d.map((m, i) => ({ f: m.f, shape: buffers.shapes[i] })),
    dense: [],
    modes: meta.modes.map((m) => ({ ...m, atBoards: new Map(m.atBoards) })),
  };
}

// The buffers of a packed room, for postMessage's transfer list.
export const packedTransfer = (packed) => {
  const { mask, index, shapes } = packed.buffers;
  // A Set: a duplicate in a transfer list makes postMessage throw.
  return [...new Set([mask.buffer, index.buffer, ...shapes.map((s) => s.buffer)])];
};
