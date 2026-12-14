// The modes map's three looks (SPEC-083, "The looks"): relief, water and wind, ported from the
// owner-approved prototype. The pixel maths are pure functions over typed arrays, so `node --test`
// covers them without a canvas; the painters are thin wrappers that hand the pixels to a context.

export const PALETTES = {
  relief: { ground: "#0D0F10", mid: "#3B4648", light: "#EDE3CC", accent: "#E07A3F" },
  // Relief on a light page (the owner, 2026-12-14: a black plan on a light screen does not fit): a light
  // warm ground just under the page, hillshade towards ink, a deeper accent that reads on light.
  reliefLight: { ground: "#E8E2D6", mid: "#C4BCAD", light: "#5E574C", accent: "#D2581E" },
  water: { deep: "#03161b", light: "#c9fff4", accent: "#f0c27a" },
  wind: { ground: "#0e1116", streak: "#e2e8ee", accent: "#E07A3F" },
};

const LOOKS = ["relief", "water", "wind"];
const AMP_MIN = 0.003;        // a mode quieter than this adds nothing visible: skip its cells
const SCALE_MIN = 1e-4;       // P's running max never reaches 0, so P / scale stays finite
const SCALE_FALL_S = 0.6;     // the running max lets go in 0.6 s: a quieter passage fills the plan again
const LOUD_UP_S = 0.05;
const LOUD_DOWN_S = 0.4;
const GLOW_GAIN = 3;          // the lead's loudest places reach full colour at amp 0.33 (the owner: stronger)
// Wind's and water's brightness follow loudness through this ease: unsmoothed, the wind's trails
// brightened by more than 10 % on 4 frames in one second at a note's onset (the 3-flashes rule).
// Relief passes on the raw loudness and keeps it.
const BRIGHT_S = 0.25;
// The lead tone's loudest places (the owner, 2026-12-13: show where it booms, not where it is
// silent): |φ_lead| from HOT_LO up, full from HOT_HI; the accent laid over the look at HOT_ALPHA.
const HOT_LO = 0.85, HOT_HI = 1;
const HOT_ALPHA = 0.9;
const WIND_LINE_ALPHA = 200 / 255;
const hotAt = (phi) => {
  const t = clamp((Math.abs(phi) - HOT_LO) / (HOT_HI - HOT_LO), 0, 1);
  return t * t * (3 - 2 * t);
};
const TRAIL_S = 1.1;
const WIND_SPEED = 2.4;       // m/s along the normalised gradient at full loudness
export const WATER_IDLE = 0.06;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const ease = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-dt / tau));
const hexRgb = (s) => [1, 3, 5].map((i) => parseInt(String(s).slice(i, i + 2), 16) || 0);
const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
const WHITE = [255, 255, 255];

// A piecewise-linear colour ramp over evenly spaced stops; t in 0..1.
function rampOf(stops) {
  return (t) => {
    const s = clamp(t, 0, 1) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(s));
    return mix(stops[i], stops[i + 1], s - i);
  };
}

// The prototype's five relief stops (#0D0F10, #2a3234, #3B4648, #9a9a8c, #EDE3CC), with the two in
// between derived from the palette so a tinted palette keeps the same steps.
export function reliefRamp(palette) {
  const g = hexRgb(palette.ground), m = hexRgb(palette.mid), l = hexRgb(palette.light);
  return rampOf([g, mix(g, m, 0.65), m, mix(m, l, 0.5), l]);
}

// The water stops, deep to a highlight past `light` towards white (the prototype's #f2fff9).
export function waterStops(palette) {
  const d = hexRgb(palette.deep), l = hexRgb(palette.light);
  return [d, mix(d, l, 0.12), mix(d, l, 0.4), mix(d, l, 0.75), mix(l, WHITE, 0.6)];
}

/**
 * The look to draw. Under reduced motion every look is relief; the caller (the card) redraws it at
 * most once a second then.
 * @param {string | {sound_modes_look?: string} | undefined} config the card's config or the look itself
 * @param {{webgl: boolean, reduce: boolean}} env
 * @returns {"relief" | "water" | "wind"}
 */
export function pickLook(config, { webgl, reduce }) {
  const look = typeof config === "string" ? config : config?.sound_modes_look;
  if (reduce || !LOOKS.includes(look)) return "relief";
  if (look === "water" && !webgl) return "relief";
  return look;
}

// Per (grid, size, rotation): each pixel's plan point, inside flag and its four cell weights (walls
// rigid: only inside cells count, renormalised, as sampleMode does). Memoised: it depends on the
// plan, not the music.
const geometryCache = new WeakMap();
function pixelGeometry(grid, width, height, rotate) {
  const key = `${width}x${height}:${rotate ? 1 : 0}`;
  let perGrid = geometryCache.get(grid);
  if (!perGrid) geometryCache.set(grid, (perGrid = new Map()));
  if (perGrid.has(key)) return perGrid.get(key);
  const { x0, y0, h, W, H, mask } = grid;
  const n = width * height;
  const cell = new Int32Array(n * 4).fill(-1);
  const weight = new Float32Array(n * 4);
  const inside = new Uint8Array(n);
  const spanX = W * h, spanY = H * h;
  for (let v = 0; v < height; v++) {
    for (let u = 0; u < width; u++) {
      const k = v * width + u;
      // Turned a quarter, never mirrored: screen x = plan y, screen y = plan x's extent − x.
      const x = rotate ? x0 + spanX - ((v + 0.5) / height) * spanX : x0 + ((u + 0.5) / width) * spanX;
      const y = rotate ? y0 + ((u + 0.5) / width) * spanY : y0 + ((v + 0.5) / height) * spanY;
      const ci = Math.floor((x - x0) / h), cj = Math.floor((y - y0) / h);
      inside[k] = ci >= 0 && cj >= 0 && ci < W && cj < H && mask[cj * W + ci] ? 1 : 0;
      if (!inside[k]) continue;
      const gx = (x - x0) / h - 0.5, gy = (y - y0) / h - 0.5;
      const i0 = Math.floor(gx), j0 = Math.floor(gy), fx = gx - i0, fy = gy - j0;
      let sum = 0;
      for (let q = 0; q < 4; q++) {
        const i = i0 + (q & 1), j = j0 + (q >> 1);
        if (i < 0 || j < 0 || i >= W || j >= H || !mask[j * W + i]) continue;
        const w = ((q & 1) ? fx : 1 - fx) * ((q >> 1) ? fy : 1 - fy);
        cell[k * 4 + q] = j * W + i;
        weight[k * 4 + q] = w;
        sum += w;
      }
      for (let q = 0; q < 4; q++) weight[k * 4 + q] = sum > 0 ? weight[k * 4 + q] / sum : 0;
    }
  }
  const metres = rotate ? (width > 0 ? spanY / width : 0) : (width > 0 ? spanX / width : 0);
  const geo = { cell, weight, inside, metres };
  perGrid.set(key, geo);
  return geo;
}

// Mode j's 3D shape at the listening height, added onto `cells` (row * W + col) times `a`.
function addMode(room, mode, a, cells) {
  const { grid } = room;
  const f = a * (mode.nz ? Math.cos((mode.nz * Math.PI * room.height) / room.ceiling) : 1);
  if (mode.n2d < 0) {
    for (let k = 0; k < grid.n; k++) cells[grid.index[k]] += f;
    return;
  }
  const shape = room.shapes2d[mode.n2d].shape;
  for (let k = 0; k < grid.n; k++) cells[grid.index[k]] += f * shape[k];
}

// ∂/∂x and ∂/∂y (per metre) on the cells: central where both neighbours are inside, one-sided by a
// wall, 0 in a cell with no inside neighbour along that axis.
function cellGradient(grid, P, gx, gy) {
  const { W, H, h, mask } = grid;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (!mask[k]) continue;
      const l = i > 0 && mask[k - 1], r = i < W - 1 && mask[k + 1];
      const t = j > 0 && mask[k - W], b = j < H - 1 && mask[k + W];
      gx[k] = l && r ? (P[k + 1] - P[k - 1]) / (2 * h) : r ? (P[k + 1] - P[k]) / h : l ? (P[k] - P[k - 1]) / h : 0;
      gy[k] = t && b ? (P[k + W] - P[k - W]) / (2 * h) : b ? (P[k + W] - P[k]) / h : t ? (P[k] - P[k - W]) / h : 0;
    }
  }
  return [gx, gy];
}

// A Float32Array of `length` from `reuse[name]` when it fits (zeroed), else a new one kept there: at
// 480 × 384 a frame's arrays are several MB, and the screen's PC pauses to collect them.
function scratchArray(reuse, name, length) {
  const have = reuse?.[name];
  if (have && have.length === length) return have.fill(0);
  const a = new Float32Array(length);
  if (reuse) reuse[name] = a;
  return a;
}

function sampleInto(out, src, geo, scale = 1) {
  const { cell, weight, inside } = geo;
  for (let k = 0; k < out.length; k++) {
    if (!inside[k]) { out[k] = 0; continue; }
    let s = 0;
    for (let q = 0; q < 4; q++) { const c = cell[k * 4 + q]; if (c >= 0) s += weight[k * 4 + q] * src[c]; }
    out[k] = s * scale;
  }
}

/**
 * The field `P = Σ amp·sign·φ` at the listening height (room.height), as `width × height` pixels
 * covering the grid's extent. Pure: the running values the caller keeps between frames (`scale`,
 * `loud`, `bright`) go in and come back eased by `dt`.
 * @param {object} room from roomModes (Task 2)
 * @param {Float32Array} amp 0..1 per mode (ModeDrive)
 * @param {Int8Array} signs ±1 per mode (ModeDrive)
 * @param {{width: number, height: number, rotate?: boolean, lead?: number, scale?: number,
 *   loud?: number, bright?: number, dt?: number}} opts `rotate`: the space's longer side across, turned
 *   a quarter (screen x = plan y, screen y = plan x extent − x); `lead`: the lead mode or −1 (default:
 *   the loudest at ≥ 0.003).
 * @returns {{width: number, height: number, P: Float32Array, GX: Float32Array, GY: Float32Array,
 *   inside: Uint8Array, lead: Float32Array, metres: number, scale: number, loud: number,
 *   bright: number, glow: number}} `P` divided by `scale` (P's running max on the cells: rises at
 *   once, falls in 0.6 s); `GX`, `GY` its gradient along the screen's x and y (per metre, so the same
 *   for either rotation); `lead` the lead mode's 2D shape (zeros without one), `lines` whether it
 *   has places on the plan (a pure vertical mode, n2d −1, has none); `metres` per pixel;
 *   `loud` the eased √Σamp² (relief's brightness); `bright` loud eased again over 0.25 s (wind's and
 *   water's); `glow` the strength of those places' accent.
 * @param {object} [reuse] an object the caller keeps: the raster's arrays live there and are reused
 *   while the sizes hold, so the returned arrays are overwritten by the next call with it.
 */
export function fieldRaster(room, amp, signs, { width, height, rotate = false, lead, prevLead = -1, mix = 1, fast, scale, loud, bright, dt = 0, groups } = {}, reuse) {
  const { grid } = room;
  const modes = room.modes ?? [];
  const n = width * height;
  const geo = pixelGeometry(grid, width, height, rotate);
  const nc = grid.W * grid.H;
  const cells = scratchArray(reuse, "cells", nc);
  let energy = 0;
  // `amp` shapes the field; `fast` (when given) is how loud it is now, so the shape can follow slowly
  // while the brightness follows the bass.
  modes.forEach((mode, j) => {
    const a = Number.isFinite(amp?.[j]) ? amp[j] : 0;
    const f = fast ? (Number.isFinite(fast[j]) ? fast[j] : 0) : a;
    energy += f * f;
    if (a > AMP_MIN) addMode(room, mode, a * (signs?.[j] < 0 ? -1 : 1), cells);
  });
  let mx = SCALE_MIN;
  for (let k = 0; k < grid.n; k++) mx = Math.max(mx, Math.abs(cells[grid.index[k]]));
  const s = !(scale > 0) || mx > scale ? mx : Math.max(SCALE_MIN, ease(scale, mx, dt, SCALE_FALL_S));
  const level = Math.min(1, Math.sqrt(energy));
  const l = Number.isFinite(loud) ? ease(loud, level, dt, level > loud ? LOUD_UP_S : LOUD_DOWN_S) : level;
  const b = Number.isFinite(bright) ? ease(bright, l, dt, BRIGHT_S) : l;
  const [cgx, cgy] = cellGradient(grid, cells, scratchArray(reuse, "cgx", nc), scratchArray(reuse, "cgy", nc));
  const P = scratchArray(reuse, "P", n), GX = scratchArray(reuse, "GX", n), GY = scratchArray(reuse, "GY", n);
  sampleInto(P, cells, geo, 1 / s);
  // Screen axes: rotated, screen x is plan y and screen y runs against plan x.
  sampleInto(GX, rotate ? cgy : cgx, geo, 1 / s);
  sampleInto(GY, rotate ? cgx : cgy, geo, rotate ? -1 / s : 1 / s);
  const leadIdx = lead ?? loudest(amp, modes.length);
  const m = clamp(Number.isFinite(mix) ? mix : 1, 0, 1);
  const L = scratchArray(reuse, "lead", n), L2 = scratchArray(reuse, "leadPrev", n);
  const now = leadLines(room, amp, leadIdx, L, geo, reuse, "leadCells");
  // The previous lead's places fade out as the new one's fade in (the held lead moved).
  const before = prevLead !== leadIdx ? leadLines(room, amp, prevLead, L2, geo, reuse, "prevCells") : { glow: 0, lines: false };
  const lines = now.lines || before.lines;
  const places = groups ? leadLevel(room, amp, groups, geo, reuse, dt) : null;
  return { width, height, P, GX, GY, inside: geo.inside, lead: L, leadPrev: L2, lines, metres: geo.metres, scale: s, loud: l, bright: b,
    glow: now.lines ? now.glow * m : 0, glowPrev: before.lines ? before.glow * (1 - m) : 0, places };
}

// The lead tone over the whole room (the owner, 2026-12-13: four tones at once overlapped strangely;
// 25 Hz lit only the corners though its wave fills the room; 160–200 Hz drew stripes from the walls that
// nobody hears). Its level in dB, LEVEL_RANGE_DB from the loudest place to none. Each mode's energy is
// part its shape, part spread evenly (at least DIFFUSE_MIN: direct sound and the other modes fill a
// mode's nodes), the even part growing to all of it from DIFFUSE_LO_HZ to DIFFUSE_HI_HZ, where a room's
// many close modes add up to a nearly even field. Worked out every 0.25 s; a new lead fades in.
const LEVEL_EVERY_S = 0.25, LEVEL_FADE_S = 0.6, LEVEL_RANGE_DB = 12;
const DIFFUSE_MIN = 0.4, DIFFUSE_LO_HZ = 120, DIFFUSE_HI_HZ = 200;
function leadLevel(room, amp, groups, geo, reuse, dt) {
  const g = groups.find((x) => x.lead && x.modes?.length) ?? null;
  const n = geo.inside.length;
  const st = reuse ? (reuse.levelState ??= {}) : {};
  if (!g) { st.key = null; return []; }
  const key = `${g.modes.join(",")}@${n}`;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  if (st.out?.length !== n) { st.out = new Float32Array(n); st.prev = new Float32Array(n); st.cur = new Float32Array(n); st.key = null; st.fade = 1; }
  if (st.key !== key) {
    // A new lead fades in from the one before; the first after none shows at once (its glow eases in).
    const first = st.key == null;
    st.prev.set(st.out);
    levelMap(room, amp, g, geo, reuse, st.cur);
    st.key = key; st.age = 0; st.fade = first ? 1 : 0;
  } else {
    st.age += step;
    if (st.age >= LEVEL_EVERY_S) { levelMap(room, amp, g, geo, reuse, st.cur); st.age = 0; }
  }
  st.fade = Math.min(1, st.fade + step / LEVEL_FADE_S);
  const m = st.fade * st.fade * (3 - 2 * st.fade);
  const { out, prev, cur } = st;
  for (let k = 0; k < n; k++) out[k] = prev[k] + (cur[k] - prev[k]) * m;
  let energy = 0;
  for (const j of g.modes) { const a = Number.isFinite(amp?.[j]) ? amp[j] : 0; energy += a * a; }
  return [{ map: out, share: clamp(g.share, 0, 1), lead: true, glow: Math.min(1, GLOW_GAIN * Math.sqrt(energy)) }];
}

function levelMap(room, amp, group, geo, reuse, out) {
  const modes = room.modes ?? [];
  const { grid } = room;
  const vals = scratchArray(reuse, "levelVals", grid.n);
  const dense = scratchArray(reuse, "levelCells", grid.W * grid.H);
  let even = 0, any = false;
  for (const j of group.modes) {
    const mode = modes[j];
    if (!mode) continue;
    const a = Number.isFinite(amp?.[j]) ? amp[j] : 0;
    const w = Math.max(a * a, 1e-6);     // a silent listed mode still has its shape
    any = true;
    if (mode.n2d < 0) { even += w; continue; }   // a pure vertical mode is the same over the plan
    const u = clamp((mode.f - DIFFUSE_LO_HZ) / (DIFFUSE_HI_HZ - DIFFUSE_LO_HZ), 0, 1);
    const d = DIFFUSE_MIN + (1 - DIFFUSE_MIN) * u * u * (3 - 2 * u);
    const shape = room.shapes2d[mode.n2d].shape;
    let mean = 0;
    for (let k = 0; k < grid.n; k++) mean += shape[k] * shape[k];
    even += w * d * (mean / grid.n);
    const sw = w * (1 - d);
    if (sw > 0) for (let k = 0; k < grid.n; k++) vals[k] += sw * shape[k] * shape[k];
  }
  if (!any) { out.fill(0); return; }
  let max = 0;
  for (let k = 0; k < grid.n; k++) max = Math.max(max, vals[k] + even);
  if (!(max > 0)) { out.fill(0); return; }
  for (let k = 0; k < grid.n; k++) {
    const db = 10 * Math.log10(Math.max(1e-12, (vals[k] + even) / max));
    dense[grid.index[k]] = clamp(1 + db / LEVEL_RANGE_DB, 0, 1);
  }
  sampleInto(out, dense, geo);
}

// One lead's 2D shape into L (largest magnitude 1), not × cos(nz π z / H): that factor near 0 would
// make the whole plan flat. A pure vertical mode is the same over the plan: no places. L is 0 when there are none (its glow is 0 then, so nothing is tinted).
function leadLines(room, amp, j, L, geo, reuse, key) {
  const modes = room.modes ?? [];
  const { grid } = room;
  if (!(j >= 0 && j < modes.length) || modes[j].n2d < 0) { L.fill(0); return { glow: 0, lines: false }; }
  const dense = scratchArray(reuse, key, grid.W * grid.H);
  const shape = room.shapes2d[modes[j].n2d].shape;
  for (let k = 0; k < grid.n; k++) dense[grid.index[k]] = shape[k];
  sampleInto(L, dense, geo);
  return { glow: Math.min(1, GLOW_GAIN * (amp[j] || 0)), lines: true };
}

function loudest(amp, n) {
  let best = -1;
  for (let j = 0; j < n; j++) if (amp[j] >= AMP_MIN && (best < 0 || amp[j] > amp[best])) best = j;
  return best;
}

/**
 * Relief: P as terrain lit from the top left, normals from the cells' gradient (GX, GY), heights
 * tanh(0.9·P) so peaks flatten; the lead mode's loudest places (|φ| from 0.85, smoothstep) in the accent × 0.9 × glow.
 * Writes RGBA into `out` (width × height × 4); outside the walls is transparent.
 */
export function reliefPixels(raster, palette, glow, out, glowPrev = 0) {
  const { P, GX, GY, inside, lead, leadPrev } = raster;
  const lut = reliefLut(palette);
  const [ar, ag, ab] = hexRgb(palette.accent);
  const loud = clamp(raster.loud || 0, 0, 1);
  const gain = 0.35 + 0.65 * loud;
  // The brightness lift follows `bright` (loud eased over 0.25 s), as wind's and water's do: the whole
  // plan brightening on every kick would break the 3-flashes rule.
  const bright = clamp(Number.isFinite(raster.bright) ? raster.bright : loud, 0, 1);
  const g = raster.lines && Number.isFinite(glow) ? clamp(glow, 0, 1) : 0;
  const g2 = raster.lines && leadPrev && Number.isFinite(glowPrev) ? clamp(glowPrev, 0, 1) : 0;
  // Brightness is where the pressure swings (|P|, squared so a node is smooth), lifted with the
  // music's loudness: read from the sofa, loud places bright and quiet places dark; the hillshade
  // adds the relief's depth on top.
  const lift = 0.2 + 0.8 * bright;
  if (raster.places) return levelPixels(raster, lut, gain, [ar, ag, ab], out);
  for (let k = 0; k < P.length; k++) {
    const o = k * 4;
    if (!inside[k]) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
    const nx = -2.6 * gain * GX[k], ny = -2.6 * gain * GY[k];
    const nl = Math.sqrt(nx * nx + ny * ny + 1);
    const shade = Math.max(0, (nx * -0.55 + ny * -0.6 + 0.58) / nl) / 0.58; // 1 on flat ground
    const a = Math.tanh(2 * P[k]);
    const swing = a * a;
    const t = clamp(0.03 + 0.95 * swing * lift + 0.1 * (Math.min(1.4, shade) - 1) * (0.3 + swing), 0, 1);
    // Linear between LUT entries: banding-free at the ramp's 4 × 1024 steps.
    const s = t * (LUT_SIZE - 1), i = Math.min(LUT_SIZE - 2, Math.floor(s)), f = s - i;
    let r = lut[i * 3] + (lut[i * 3 + 3] - lut[i * 3]) * f;
    let gg = lut[i * 3 + 1] + (lut[i * 3 + 4] - lut[i * 3 + 1]) * f;
    let b = lut[i * 3 + 2] + (lut[i * 3 + 5] - lut[i * 3 + 2]) * f;
    const line = HOT_ALPHA * Math.max(g ? hotAt(lead[k]) * g : 0, g2 ? hotAt(leadPrev[k]) * g2 : 0);
    if (line) { r += (ar - r) * line; gg += (ag - gg) * line; b += (ab - b) * line; }
    out[o] = r; out[o + 1] = gg; out[o + 2] = b; out[o + 3] = 255;
  }
  return out;
}

// Relief with the lead's level (raster.places): a dark ground with its faint hillshade, the accent over
// the whole room as loud as the lead is there (its map, 0 at LEVEL_RANGE_DB under the loudest place).
const LEVEL_ALPHA = 0.85;
function levelPixels(raster, lut, gain, accent, out) {
  const { P, GX, GY, inside, places } = raster;
  const map = places[0]?.map;
  // The room ringing after a measured hit (modes-wave) adds a little to the lead's glow; the beat
  // pulse (SPEC-085 §8) adds its few percent on top.
  const a0 = map ? LEVEL_ALPHA * clamp((places[0].glow ?? 0) + (places[0].ring ?? 0) + (places[0].beat ?? 0), 0, 1) : 0;
  const [ar, ag, ab] = accent, top = LUT_SIZE - 1;
  for (let k = 0; k < P.length; k++) {
    const o = k * 4;
    if (!inside[k]) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
    const nx = -2.6 * gain * GX[k], ny = -2.6 * gain * GY[k];
    const nl = Math.sqrt(nx * nx + ny * ny + 1);
    const shade = Math.max(0, (nx * -0.55 + ny * -0.6 + 0.58) / nl) / 0.58;
    let t = 0.03 + 0.04 * (Math.min(1.4, shade) - 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const i = Math.round(t * top) * 3;
    let r = lut[i], g = lut[i + 1], b = lut[i + 2];
    if (a0) { const a = a0 * map[k]; r += (ar - r) * a; g += (ag - g) * a; b += (ab - b) * a; }
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
  }
  return out;
}

// The relief ramp tabulated once per palette: the per-pixel loop allocates nothing.
const LUT_SIZE = 1024;
const lutCache = new WeakMap();
function reliefLut(palette) {
  let lut = lutCache.get(palette);
  if (lut) return lut;
  const ramp = reliefRamp(palette);
  lut = new Float32Array(LUT_SIZE * 3);
  for (let i = 0; i < LUT_SIZE; i++) lut.set(ramp(i / (LUT_SIZE - 1)), i * 3);
  lutCache.set(palette, lut);
  return lut;
}

// An offscreen canvas per context and size: the painters put pixels there and scale them onto the
// visible context.
const scratch = new WeakMap();
function scratchCanvas(ctx, name, width, height) {
  let per = scratch.get(ctx);
  if (!per) scratch.set(ctx, (per = {}));
  let c = per[name];
  if (!c) {
    c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : ctx.canvas.ownerDocument.createElement("canvas");
    per[name] = c;
  }
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  const cx = c.getContext("2d");
  return { canvas: c, ctx: cx };
}

// The scratch canvas's ImageData, made once per size and reused every frame.
function scratchImage(ctx, name, width, height) {
  const per = scratch.get(ctx);
  const key = `${name}:img`;
  const img = per[key];
  if (img && img.width === width && img.height === height) return img;
  return (per[key] = per[name].getContext("2d").createImageData(width, height));
}

const destOf = (ctx, rect) => rect ?? { x: 0, y: 0, w: ctx.canvas.width, h: ctx.canvas.height };

/**
 * Paints relief into `rect` (default: the whole canvas). Under reduced motion the caller calls this
 * at most once a second.
 */
export function paintRelief(ctx, raster, palette, glow = raster.glow, rect) {
  const { width, height } = raster;
  const off = scratchCanvas(ctx, "relief", width, height);
  const img = scratchImage(ctx, "relief", width, height);
  reliefPixels(raster, palette, glow, img.data, raster.glowPrev);
  off.ctx.putImageData(img, 0, 0);
  const d = destOf(ctx, rect);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off.canvas, d.x, d.y, d.w, d.h);
}

// ---- wind ----

// A Park–Miller generator kept in the state, so a run is repeatable and windStep stays pure.
const nextRandom = (s) => ((s.seed = (s.seed * 16807) % 2147483647) / 2147483647);

function respawn(s, raster, n) {
  const { width, height, inside } = raster;
  for (let tries = 0; tries < 64; tries++) {
    const x = nextRandom(s) * width, y = nextRandom(s) * height;
    if (inside[Math.floor(y) * width + Math.floor(x)]) {
      s.x[n] = x; s.y[n] = y; s.age[n] = 2 + nextRandom(s) * 4;
      return;
    }
  }
  // No inside found (an empty space): park it, ageing out at once next step.
  s.x[n] = 0; s.y[n] = 0; s.age[n] = 0;
}

/**
 * Particles for the wind look, in the raster's pixel coordinates.
 * @returns {{x: Float32Array, y: Float32Array, age: Float32Array, seed: number, gScale: number,
 *   seg: Float32Array, count: number}} `seg` holds the last step's segments (x1, y1, x2, y2, alpha)
 */
export function windState(raster, { count = 1500, seed = 7 } = {}) {
  const s = {
    x: new Float32Array(count), y: new Float32Array(count), age: new Float32Array(count),
    seed: seed % 2147483647 || 1, gScale: 0, seg: new Float32Array(count * 5), count: 0,
  };
  for (let n = 0; n < count; n++) respawn(s, raster, n);
  return s;
}

/**
 * One step of the wind: each particle moves along ∇P (where the air moves in a standing wave) at a
 * speed following `loud`; a particle that ages out or leaves the walls is born again elsewhere. The
 * segments to draw this step are left in `state.seg` / `state.count`. Pure but for `state`.
 * @param {number} [loud] pass `raster.bright` (the default): with `raster.loud` the trails flash on
 *   note onsets
 */
export function windStep(state, raster, dt, loud = raster.bright) {
  const { width, height, GX, GY, inside, metres } = raster;
  let gm = 1e-4;
  for (let k = 0; k < GX.length; k++) if (inside[k]) gm = Math.max(gm, Math.hypot(GX[k], GY[k]));
  state.gScale = state.gScale > 0 ? ease(state.gScale, gm, dt, SCALE_FALL_S) : gm;
  const L = Number.isFinite(loud) ? clamp(loud, 0, 1) : 0;
  const speed = metres > 0 ? (WIND_SPEED * L) / metres : 0; // pixels a second at gradient 1
  let c = 0;
  for (let n = 0; n < state.x.length; n++) {
    const x = state.x[n], y = state.y[n];
    const k = clamp(Math.floor(y), 0, height - 1) * width + clamp(Math.floor(x), 0, width - 1);
    const gx = GX[k] / state.gScale || 0, gy = GY[k] / state.gScale || 0;
    const nx = x + gx * speed * dt, ny = y + gy * speed * dt;
    state.age[n] -= dt;
    const out = !(nx >= 0 && ny >= 0 && nx < width && ny < height) || !inside[Math.floor(ny) * width + Math.floor(nx)];
    if (state.age[n] < 0 || out) { respawn(state, raster, n); continue; }
    const a = Math.min(1, Math.hypot(gx, gy) * L * 1.6);
    if (a > 0.04) {
      state.seg.set([x, y, nx, ny, a], c * 5);
      c++;
    }
    state.x[n] = nx; state.y[n] = ny;
  }
  state.count = c;
  return state;
}

// The wind's lead places: the accent, alpha 200/255 × 0.9 × smoothstep(|φ| from 0.85) × glow.
export function windLinePixels(raster, palette, glow, out) {
  const { inside, lead } = raster;
  const [r, g, b] = hexRgb(palette.accent);
  const gl = raster.lines && Number.isFinite(glow) ? clamp(glow, 0, 1) : 0;
  for (let k = 0; k < inside.length; k++) {
    const o = k * 4;
    out[o] = r; out[o + 1] = g; out[o + 2] = b;
    out[o + 3] = inside[k] && gl ? 255 * WIND_LINE_ALPHA * HOT_ALPHA * hotAt(lead[k]) * gl : 0;
  }
  return out;
}

const BUCKETS = 8;
const styleCache = new Map();
// The streak colour at each bucket's alpha (0.7 × the bucket's middle), made once per colour.
function streakStyles(streak) {
  let st = styleCache.get(streak);
  if (st) return st;
  const [r, g, b] = hexRgb(streak);
  st = Array.from({ length: BUCKETS }, (_, q) => `rgba(${r},${g},${b},${(0.7 * (q + 0.5)) / BUCKETS})`);
  styleCache.set(streak, st);
  return st;
}

/**
 * Paints wind into `rect` (default: the whole canvas): the ground, the lead's loudest places faint
 * underneath, the trails (faded by `destination-out` at 1 − e^(−dt/1.1)) with this step's segments
 * from `windStep`. The caller clips to the walls.
 */
export function paintWind(ctx, raster, state, dt, palette, glow = raster.glow, rect) {
  const d = destOf(ctx, rect);
  const tw = Math.max(1, Math.round(d.w)), th = Math.max(1, Math.round(d.h));
  const trails = scratchCanvas(ctx, "trails", tw, th);
  const t = trails.ctx;
  t.globalCompositeOperation = "destination-out";
  t.fillStyle = `rgba(0,0,0,${1 - Math.exp(-dt / TRAIL_S)})`;
  t.fillRect(0, 0, tw, th);
  t.globalCompositeOperation = "source-over";
  t.lineCap = "round";
  const styles = streakStyles(palette.streak);
  const sx = tw / Math.max(1, raster.width), sy = th / Math.max(1, raster.height);
  const seg = state.seg;
  // One path and one stroke per alpha bucket instead of a style string and a stroke per segment.
  for (let q = 0; q < BUCKETS; q++) {
    let any = false;
    for (let i = 0; i < state.count; i++) {
      const o = i * 5;
      if (Math.min(BUCKETS - 1, Math.floor(seg[o + 4] * BUCKETS)) !== q) continue;
      if (!any) { t.beginPath(); any = true; }
      t.moveTo(seg[o] * sx, seg[o + 1] * sy);
      t.lineTo(seg[o + 2] * sx, seg[o + 3] * sy);
    }
    if (!any) continue;
    const a = (q + 0.5) / BUCKETS;
    t.strokeStyle = styles[q];
    t.lineWidth = 1.2 + 1.6 * a;
    t.stroke();
  }
  ctx.fillStyle = palette.ground;
  ctx.fillRect(d.x, d.y, d.w, d.h);
  const lines = scratchCanvas(ctx, "lines", raster.width, raster.height);
  const img = scratchImage(ctx, "lines", raster.width, raster.height);
  windLinePixels(raster, palette, glow, img.data);
  lines.ctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(lines.canvas, d.x, d.y, d.w, d.h);
  ctx.drawImage(trails.canvas, d.x, d.y, d.w, d.h);
}

// ---- water ----

// The caustic's brightness factor at a loudness: the prototype's 1.25 at full, an idle swell of at
// most 6 % of that between notes.
export const waterLevel = (loud) => 1.25 * (WATER_IDLE + (1 - WATER_IDLE) * clamp(loud || 0, 0, 1));

export const WATER_VERTEX = `attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

// u_field: r = P, g/b = the gradient along screen x/y over u_grad, a = inside; all mapped from −1..1.
// The caustic is the prototype's 4-iteration trigonometric water pattern, its coordinates displaced by
// 0.035·∇P so the net bends where the pressure changes fastest.
export const WATER_FRAGMENT = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform sampler2D u_field;
uniform vec2 u_span;
uniform float u_grad;
uniform float u_t;
uniform float u_loud;
uniform float u_level;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec3 u_c4;

vec3 ramp(float t) {
  float s = clamp(t, 0.0, 1.0) * 4.0;
  if (s < 1.0) return mix(u_c0, u_c1, s);
  if (s < 2.0) return mix(u_c1, u_c2, s - 1.0);
  if (s < 3.0) return mix(u_c2, u_c3, s - 2.0);
  return mix(u_c3, u_c4, s - 3.0);
}

float tanhf(float x) {
  float e = exp(2.0 * clamp(x, -10.0, 10.0));
  return (e - 1.0) / (e + 1.0);
}

void main() {
  vec4 f = texture2D(u_field, v_uv);
  if (f.a < 0.5) { gl_FragColor = vec4(0.0); return; }
  float hf = (f.r * 2.0 - 1.0) * u_loud;
  vec2 g = (f.gb * 2.0 - 1.0) * u_grad * u_loud;
  vec2 m = v_uv * u_span + g * 0.035;
  vec2 p = mod(m * 1.05, 6.2831853) - 250.0;
  vec2 i = p;
  float c = 1.0;
  float tt = u_t * 0.45;
  for (int n = 0; n < 4; n++) {
    float tn = tt * (1.0 - 3.5 / float(n + 1));
    i = p + vec2(cos(tn - i.x) + sin(tn + i.y), sin(tn - i.y) + cos(tn + i.x));
    vec2 q = p * 0.005 / max(abs(vec2(sin(i.x + tn), cos(i.y + tn))), vec2(1e-4));
    c += 1.0 / max(length(q), 1e-4);
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.4);
  float light = pow(abs(c), 7.0);
  float depth = tanhf(1.2 * hf);
  float sparkle = 0.65 + 0.75 * min(1.0, 2.0 * abs(hf));
  vec3 col = ramp(0.16 + 0.1 * depth + min(0.84, light * sparkle * u_level));
  gl_FragColor = vec4(col / 255.0, 1.0);
}`;

const glCache = new WeakMap();

function setupWater(gl) {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, WATER_VERTEX));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, WATER_FRAGMENT));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "link");
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  // Non-power-of-two sizes in WebGL 1: no mipmaps, clamped.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const loc = (name) => gl.getUniformLocation(prog, name);
  const names = ["u_field", "u_span", "u_grad", "u_t", "u_loud", "u_level", "u_c0", "u_c1", "u_c2", "u_c3", "u_c4"];
  return { prog, buf, tex, pos: gl.getAttribLocation(prog, "a_pos"), u: Object.fromEntries(names.map((n) => [n, loc(n)])), bytes: null };
}

/**
 * Forgets the program built for `gl`, a cached failure included: call it on `webglcontextrestored`,
 * so the next paintWater builds afresh on the restored context.
 */
export function resetWater(gl) {
  glCache.delete(gl);
}

const toByte = (v) => Math.round(clamp(v, -1, 1) * 127.5 + 127.5);

/**
 * Water: the caustic net refracted by ∇P, brighter where |P| is high, drawn by a WebGL 1 fragment
 * shader over the whole drawing buffer. Returns false without a context (or when the shader does not
 * build): the caller paints relief instead.
 * @param {WebGLRenderingContext | null} gl
 * @param {number} t seconds, the caustic's clock
 */
export function paintWater(gl, raster, t, palette) {
  if (!gl) return false;
  let st = glCache.get(gl);
  if (st === undefined) {
    try { st = setupWater(gl); } catch { st = null; }
    glCache.set(gl, st);
  }
  if (!st) return false;
  const { width, height, P, GX, GY, inside, metres } = raster;
  const n = width * height;
  if (!st.bytes || st.bytes.length !== n * 4) st.bytes = new Uint8Array(n * 4);
  let gm = 1e-4;
  for (let k = 0; k < n; k++) if (inside[k]) gm = Math.max(gm, Math.abs(GX[k]), Math.abs(GY[k]));
  for (let k = 0; k < n; k++) {
    const o = k * 4;
    st.bytes[o] = toByte(P[k]);
    st.bytes[o + 1] = toByte(GX[k] / gm);
    st.bytes[o + 2] = toByte(GY[k] / gm);
    st.bytes[o + 3] = inside[k] ? 255 : 0;
  }
  const loud = Number.isFinite(raster.bright) ? raster.bright : raster.loud || 0;
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  gl.useProgram(st.prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, st.tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, st.bytes);
  gl.bindBuffer(gl.ARRAY_BUFFER, st.buf);
  gl.enableVertexAttribArray(st.pos);
  gl.vertexAttribPointer(st.pos, 2, gl.FLOAT, false, 0, 0);
  gl.uniform1i(st.u.u_field, 0);
  gl.uniform2f(st.u.u_span, metres * width, metres * height);
  gl.uniform1f(st.u.u_grad, gm);
  gl.uniform1f(st.u.u_t, t);
  gl.uniform1f(st.u.u_loud, loud);
  gl.uniform1f(st.u.u_level, waterLevel(loud));
  waterStops(palette).forEach((c, i) => gl.uniform3f(st.u[`u_c${i}`], c[0], c[1], c[2]));
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return true;
}
