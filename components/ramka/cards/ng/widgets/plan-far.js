// The far plan (Ambient's Plan screen, design 2026-12-10): the floorplan component's plan drawn
// simply enough to read from across the room. Pure functions, no DOM: the plan straightened by its
// dominant wall angle (a plan traced from a photo is often a few degrees off), fitted into the tile,
// a label point inside each room; and each room's one state, from Home Assistant's registries.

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

const turn = (a) => ([x, y]) => [x * Math.cos(-a) - y * Math.sin(-a), x * Math.sin(-a) + y * Math.cos(-a)];

// Every room's polygon turned by −angle (its other fields kept).
export function straighten(rooms, angle) {
  const t = turn(angle);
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
      return { ...r, points, label: project(labelPoint(r.polygon)),
        box: { w: Math.max(...px) - Math.min(...px), h: Math.max(...py) - Math.min(...py) } };
    }),
  };
}
