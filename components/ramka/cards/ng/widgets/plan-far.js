// The far plan (Ambient's Plan screen, design 2026-12-10): the floorplan component's plan drawn
// simply enough to read from across the room. Pure functions, no DOM: the plan straightened by its
// dominant wall angle (a plan traced from a photo is often a few degrees off), fitted into the tile,
// a label point inside each room; and each room's one state, from Home Assistant's registries.

import { numberOf, limitsOf, co2Level } from "./base.js";

const DEG = Math.PI / 180;

// The length-weighted mode of the walls' angles, folded into (−45°, 45°], in 1° bins smoothed over
// ±1°: the angle most walls share, so a few odd walls do not pull it.
export function dominantAngle(rooms) {
  const bins = new Map();
  for (const { polygon: p } of rooms) {
    for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (!len) continue;
      let t = ((Math.atan2(y1 - y0, x1 - x0) / DEG) % 90 + 90) % 90;
      if (t > 45) t -= 90;
      const k = Math.round(t) === -45 ? 45 : Math.round(t);
      bins.set(k, (bins.get(k) ?? 0) + len);
    }
  }
  let best = null, bestW = 0;
  for (const k of bins.keys()) {
    const w = (bins.get(k - 1) ?? 0) + bins.get(k) + (bins.get(k + 1) ?? 0);
    if (w > bestW) { best = k; bestW = w; }
  }
  if (best == null) return 0;
  // Within the winning bin, the weighted mean of the walls near it, so the result is not rounded.
  let sum = 0, wsum = 0;
  for (const { polygon: p } of rooms) {
    for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
      const len = Math.hypot(x1 - x0, y1 - y0);
      let t = ((Math.atan2(y1 - y0, x1 - x0) / DEG) % 90 + 90) % 90;
      if (t > 45) t -= 90;
      if (Math.abs(t - best) <= 1.5) { sum += t * len; wsum += len; }
    }
  }
  return (wsum ? sum / wsum : best) * DEG;
}

// A point turned by −angle, as straighten turns the rooms (for the plan's other points: openings).
export const turnBy = (a) => ([x, y]) => [x * Math.cos(-a) - y * Math.sin(-a), x * Math.sin(-a) + y * Math.cos(-a)];

// Every room's polygon turned by −angle (its other fields kept).
export function straighten(rooms, angle) {
  const t = turnBy(angle);
  return rooms.map((r) => ({ ...r, polygon: r.polygon.map(t) }));
}

export function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function centroid(p) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length], c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : p[0];
}

// The longest inside run of the horizontal line at y: [x0, x1] or null.
function run(poly, y) {
  const xs = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
  }
  xs.sort((a, b) => a - b);
  let best = null;
  for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best[1] - best[0]) best = [xs[i], xs[i + 1]];
  return best;
}

// Where a room's name and value go: its centroid when that is inside, else the middle of the widest
// horizontal run (an L-shaped hall's centroid lies outside it).
export function labelPoint(poly) {
  const c = centroid(poly);
  if (inside(c, poly)) return c;
  const ys = poly.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
  let best = null;
  for (let k = 1; k < 24; k++) {
    const y = lo + ((hi - lo) * k) / 24, r = run(poly, y);
    if (r && (!best || r[1] - r[0] > best.w)) best = { w: r[1] - r[0], p: [(r[0] + r[1]) / 2, y] };
  }
  return best ? best.p : c;
}

// The largest upright rectangle inside a polygon, on a grid of N × N cells over its bounds: where a
// room's tile puts its name and value (top-left, as Climate's tiles), also in an L-shaped hall. A cell
// counts when its middle is inside: a traced plan's walls lean a little, and a box that crosses a
// leaning wall by half a cell is still clear of it once the tile's padding is in.
export function labelBox(poly, N = 32) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const [mx, my, Mx, My] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const X = (i) => mx + ((Mx - mx) * i) / N, Y = (j) => my + ((My - my) * j) / N;
  const cell = (i, j) => inside([(X(i) + X(i + 1)) / 2, (Y(j) + Y(j + 1)) / 2], poly);
  // The largest rectangle of inside cells: per row, the heights of inside columns ending there.
  const heights = new Array(N).fill(0);
  let best = { area: 0, i0: 0, i1: 0, j0: 0, j1: 0 };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) heights[i] = cell(i, j) ? heights[i] + 1 : 0;
    for (let i0 = 0; i0 < N; i0++) {
      let h = Infinity;
      for (let i1 = i0; i1 < N && heights[i1]; i1++) {
        h = Math.min(h, heights[i1]);
        const bw = X(i1 + 1) - X(i0), bh = Y(j + 1) - Y(j + 1 - h);
        // Its area, less for a sliver (sides under 1 : 3): a name and a value need some of both.
        const area = bw * bh * Math.min(1, (3 * Math.min(bw, bh)) / Math.max(bw, bh));
        if (area > best.area + 1e-12) best = { area, i0, i1: i1 + 1, j0: j + 1 - h, j1: j + 1 };
      }
    }
  }
  if (!best.area) return { x: mx, y: my, w: 0, h: 0 };
  return { x: X(best.i0), y: Y(best.j0), w: X(best.i1) - X(best.i0), h: Y(best.j1) - Y(best.j0) };
}

// The polygon with every wall moved inwards by d (corners where two moved walls meet; a straight
// corner keeps its wall's offset). Either winding.
export function inset(points, d) {
  const n = points.length;
  let area = 0;
  for (let k = 0; k < n; k++) { const [x0, y0] = points[k], [x1, y1] = points[(k + 1) % n]; area += x0 * y1 - x1 * y0; }
  const s = area > 0 ? 1 : -1;
  // Each wall as a point and a direction, moved inwards.
  const walls = points.map((a, k) => {
    const b = points[(k + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, nx = -uy * s, ny = ux * s;
    return { p: [a[0] + nx * d, a[1] + ny * d], u: [ux, uy] };
  });
  return points.map((v, k) => {
    const w0 = walls[(k - 1 + n) % n], w1 = walls[k];
    const den = w0.u[0] * w1.u[1] - w0.u[1] * w1.u[0];
    if (Math.abs(den) < 1e-9) return w1.p;
    const t = ((w1.p[0] - w0.p[0]) * w1.u[1] - (w1.p[1] - w0.p[1]) * w1.u[0]) / den;
    return [w0.p[0] + w0.u[0] * t, w0.p[1] + w0.u[1] * t];
  });
}

const n1 = (v) => String(Math.round(v * 10) / 10 + 0);
// A polygon's outline with its corners rounded by r (at most 0.45 of each wall beside a corner), as
// an SVG path: the rooms are drawn as tiles, rounded like Climate's.
export function roundedPath(points, r) {
  const n = points.length;
  const corner = (k) => {
    const v = points[k], prev = points[(k - 1 + n) % n], next = points[(k + 1) % n];
    const lp = Math.hypot(v[0] - prev[0], v[1] - prev[1]) || 1, ln = Math.hypot(next[0] - v[0], next[1] - v[1]) || 1;
    const rr = Math.min(r, 0.45 * lp, 0.45 * ln);
    return { v, a: [v[0] + ((prev[0] - v[0]) * rr) / lp, v[1] + ((prev[1] - v[1]) * rr) / lp], b: [v[0] + ((next[0] - v[0]) * rr) / ln, v[1] + ((next[1] - v[1]) * rr) / ln] };
  };
  const cs = points.map((_, k) => corner(k));
  const pt = (p) => `${n1(p[0])},${n1(p[1])}`;
  let d = `M${pt(cs[0].b)}`;
  for (let k = 1; k <= n; k++) { const c = cs[k % n]; d += ` L${pt(c.a)} Q${pt(c.v)} ${pt(c.b)}`; }
  return `${d} Z`;
}

// The rooms fitted into w × h with `pad` around: one scale, centred. Each room gets its points, its
// label point, its bounding box and its area in pixels; `project` places any other plan point.
export function fit(rooms, w, h, pad) {
  const all = rooms.flatMap((r) => r.polygon);
  if (!all.length) return { rooms: [], scale: 0, project: () => [0, 0] };
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [mx, my, Mx, My] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const scale = Math.max(0, Math.min((w - 2 * pad) / (Mx - mx || 1), (h - 2 * pad) / (My - my || 1)));
  const ox = (w - (Mx - mx) * scale) / 2, oy = (h - (My - my) * scale) / 2;
  const project = ([x, y]) => [(x - mx) * scale + ox, (y - my) * scale + oy];
  return {
    scale, project,
    rooms: rooms.map((r) => {
      const points = r.polygon.map(project);
      const px = points.map((p) => p[0]), py = points.map((p) => p[1]);
      const lb = labelBox(r.polygon), [bx, by] = project([lb.x, lb.y]);
      return { ...r, points, label: project(labelPoint(r.polygon)), labelBox: { x: bx, y: by, w: lb.w * scale, h: lb.h * scale },
        box: { w: Math.max(...px) - Math.min(...px), h: Math.max(...py) - Math.min(...py) } };
    }),
  };
}

// ---- Room state ----

const OPEN = new Set(["window", "opening", "garage_door"]);
const READ = ["sensor", "light", "binary_sensor", "media_player", "plant"];
const readable = (id) => id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// area id -> the entity ids in it (an entity's own area, else its device's), only the domains the
// plan reads, without diagnostic, configuration or hidden entities. Built once per registry: Home
// Assistant replaces hass.entities and hass.devices only when they change, and a home may have
// thousands of entities while the plan is asked on every state change.
const INDEX = new WeakMap();
export function byArea(hass) {
  const entities = hass?.entities;
  if (!entities || typeof entities !== "object") return new Map();
  const hit = INDEX.get(entities);
  if (hit && hit.devices === hass.devices) return hit.map;
  const out = new Map();
  for (const [id, reg] of Object.entries(entities)) {
    if (!READ.includes(id.split(".")[0]) || reg.entity_category || reg.hidden) continue;
    const area = reg.area_id ?? hass.devices?.[reg.device_id]?.area_id;
    if (!area) continue;
    if (!out.has(area)) out.set(area, []);
    out.get(area).push(id);
  }
  INDEX.set(entities, { devices: hass.devices, map: out });
  return out;
}

const classOf = (ctx, id) => ctx.state(id).attrs?.device_class;
const ofClass = (ctx, ids, domain, cls) => ids.filter((id) => id.startsWith(domain + ".") && (!cls || cls.has(classOf(ctx, id))));

// The entities of an area the plan reads: its temperature, CO₂, lights, open-able sensors, plants and
// players.
function readOf(ctx, area, ids) {
  const own = ctx.hass?.areas?.[area]?.temperature_entity_id;
  const temps = ofClass(ctx, ids, "sensor", new Set(["temperature"]));
  return {
    temp: own && numberOf(ctx.state(own)) != null ? own : temps.find((id) => numberOf(ctx.state(id)) != null) ?? own ?? null,
    temps, co2: ofClass(ctx, ids, "sensor", new Set(["carbon_dioxide"])), lights: ofClass(ctx, ids, "light"),
    open: ofClass(ctx, ids, "binary_sensor", OPEN), plants: ofClass(ctx, ids, "plant"), players: ofClass(ctx, ids, "media_player"),
  };
}

// area id -> { name, temp, light, co2: "raised" | "high" | null, open, plant, music }. `plantNeeds`:
// the Ramka plants that need something (their entity ids); a plant.* in problem counts as well.
export function roomStates(ctx, areaIds, { plantNeeds = new Set() } = {}) {
  const areas = byArea(ctx.hass);
  const limits = limitsOf(ctx, ctx.config?.air_limits);
  const out = new Map();
  for (const area of areaIds) {
    const r = readOf(ctx, area, areas.get(area) ?? []);
    const co2 = Math.max(-Infinity, ...r.co2.map((id) => numberOf(ctx.state(id))).filter((v) => v != null));
    const level = Number.isFinite(co2) ? co2Level(co2, limits) : null;
    out.set(area, {
      name: ctx.hass?.areas?.[area]?.name || readable(area),
      temp: r.temp ? numberOf(ctx.state(r.temp)) : null,
      light: r.lights.some((id) => ctx.state(id).value === "on"),
      co2: level === "good" ? null : level,
      open: r.open.some((id) => ctx.state(id).value === "on"),
      plant: r.plants.some((id) => plantNeeds.has(id) || ctx.state(id).value === "problem"),
      music: r.players.some((id) => ctx.state(id).value === "playing"),
    });
  }
  return out;
}

// Every entity the plan reads for these areas.
export function entitiesOf(ctx, areaIds) {
  const areas = byArea(ctx.hass);
  return areaIds.flatMap((area) => {
    const r = readOf(ctx, area, areas.get(area) ?? []);
    return [r.temp, ...r.co2, ...r.lights, ...r.open, ...r.plants, ...r.players].filter(Boolean);
  });
}
