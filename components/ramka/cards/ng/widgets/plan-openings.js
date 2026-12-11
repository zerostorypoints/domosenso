// The floor plan's doors, windows and doorways, and the walls between rooms of one open space, for
// Ambient's Plan: the same geometry as the floorplan component's card draws (its cards/lib/openings.js
// openingShape and openingState, and lib/plan.js facingWalls), in metres. A copy, not an import: each
// component is installed under its own versioned path, so Ramka cannot load floorplan's files. Keep it
// in step with those functions when the plan schema changes.

const SENSOR_DOMAINS = ["binary_sensor.", "cover."];
const FACING_M = 0.3;     // m: two parallel walls this close are one wall (floorplan's FACING_M)

export const kindOf = (o) => o.kind ?? "door";
const outside = (o) => o.rooms.includes(null);
const widthOf = (o) => (Number.isFinite(o.width) ? o.width : kindOf(o) === "door" || kindOf(o) === "opening" ? 0.8 : 1.0);
export const slidingOf = (o) => kindOf(o) === "door" && Boolean(o.sliding);
const opensInto = (o) => {
  const inside = o.rooms.find((x) => x !== null);
  if (o.opens === "outside" && outside(o)) return null;
  return o.opens && o.rooms.includes(o.opens) ? o.opens : inside;
};
const toOutdoorRoom = (o, outdoor) => {
  const sides = o.rooms.filter((r) => r !== null);
  return sides.some((r) => outdoor.includes(r)) && sides.some((r) => !outdoor.includes(r));
};
const fallbackOpen = (o, outdoor) => (o.state ? o.state === "open" : !outside(o) && !toOutdoorRoom(o, outdoor));

// An opening the plan can draw: a known kind, its rooms, a finite point on a wall.
export const drawable = (o) => o && Array.isArray(o.rooms) && Array.isArray(o.at) && o.at.length === 2 && o.at.every(Number.isFinite)
  && ["door", "window", "opening", "fixed"].includes(kindOf(o));

// Open or not now: {open, linked (it has a sensor), known (the sensor answered)}. A doorway is always
// open, fixed glass never; one without a sensor's answer is its own `state`, else closed to the
// outside or to an outdoor room (`outdoor`: the plan's wifi.outdoor), else open.
export function openingState(o, hass, outdoor = []) {
  if (kindOf(o) === "opening") return { open: true, linked: false, known: true };
  if (kindOf(o) === "fixed") return { open: false, linked: false, known: true };
  if (!o.entity || !SENSOR_DOMAINS.some((d) => o.entity.startsWith(d))) return { open: fallbackOpen(o, outdoor), linked: Boolean(o.entity), known: !o.entity };
  const st = hass?.states?.[o.entity];
  const s = st?.state;
  if (o.entity.startsWith("binary_sensor.") && (s === "on" || s === "off")) return { open: s === "on", linked: true, known: true };
  if (o.entity.startsWith("cover.")) {
    const pos = Number(st?.attributes?.current_position);
    if (s === "open" || s === "opening" || (Number.isFinite(pos) && pos > 0)) return { open: true, linked: true, known: true };
    if (s === "closed" || s === "closing") return { open: false, linked: true, known: true };
  }
  return { open: fallbackOpen(o, outdoor), linked: true, known: false };
}

function nearestOnEdges(poly, pt) {
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / l2));
    const q = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(q[0] - pt[0], q[1] - pt[1]);
    if (!best || d < best.d) best = { pt: q, edge: i, d };
  }
  return best;
}
function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// The opening on its wall (metres): its gap's two ends, the normal towards the side a door opens
// into, and its hinge and free ends (DIN 107, as floorplan). Null when its room is not on the floor.
export function openingShape(rooms, o) {
  const first = o.rooms.find((x) => x !== null);
  const room = rooms.find((r) => r.area_id === first);
  if (!room) return null;
  const hit = nearestOnEdges(room.polygon, o.at);
  const a = room.polygon[hit.edge], b = room.polygon[(hit.edge + 1) % room.polygon.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!len) return null;
  const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  let normal = [-dir[1], dir[0]];
  const c = hit.pt;
  if (!inside([c[0] + normal[0] * 0.05, c[1] + normal[1] * 0.05], room.polygon)) normal = [-normal[0], -normal[1]];
  if (opensInto(o) !== first) normal = [-normal[0], -normal[1]];
  const half = Math.min(widthOf(o), len) / 2;
  const ends = [[c[0] - dir[0] * half, c[1] - dir[1] * half], [c[0] + dir[0] * half, c[1] + dir[1] * half]];
  const left = [-normal[1], normal[0]];
  const leftEnd = dir[0] * left[0] + dir[1] * left[1] > 0 ? 1 : 0;
  const hingeEnd = o.hinge === "right" ? 1 - leftEnd : leftEnd;
  return { normal, width: half * 2, ends, hinge: ends[hingeEnd], free: ends[1 - hingeEnd] };
}

// The floor's open spaces (rooms open to each other without doors) that hold: groups of two or more.
function openSpaces(floor) {
  const rooms = new Set((floor?.rooms || []).map((r) => r.area_id));
  const seen = new Set();
  const out = [];
  for (const group of floor?.open_spaces || []) {
    const kept = (Array.isArray(group) ? group : []).filter((a) => rooms.has(a) && !seen.has(a) && seen.add(a));
    if (kept.length >= 2) out.push(kept);
  }
  return out;
}

// The walls two rooms of one open space show each other: each such wall's overlapping part, as
// [[x, y], [x, y]] in metres, once per room. Drawn dashed and lighter, as on the floorplan card.
export function facingWalls(floor) {
  const byArea = new Map((floor?.rooms || []).map((r) => [r.area_id, r.polygon]));
  const out = [];
  for (const group of openSpaces(floor)) for (const a of group) for (const b of group) {
    if (a === b) continue;
    const pa = byArea.get(a), pb = byArea.get(b);
    pa.forEach((p, i) => {
      const q = pa[(i + 1) % pa.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 1e-9) return;
      const u = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
      let lo = Infinity, hi = -Infinity;
      pb.forEach((r, j) => {
        const s = pb[(j + 1) % pb.length];
        const v = [s[0] - r[0], s[1] - r[1]];
        const vl = Math.hypot(...v);
        if (vl < 1e-9 || Math.abs(u[0] * v[1] - u[1] * v[0]) / vl > 1e-6) return;
        if (Math.abs((r[0] - p[0]) * -u[1] + (r[1] - p[1]) * u[0]) > FACING_M) return;
        const t = [(r[0] - p[0]) * u[0] + (r[1] - p[1]) * u[1], (s[0] - p[0]) * u[0] + (s[1] - p[1]) * u[1]];
        const t0 = Math.max(0, Math.min(...t)), t1 = Math.min(len, Math.max(...t));
        if (t1 - t0 > 0.05) { lo = Math.min(lo, t0); hi = Math.max(hi, t1); }
      });
      if (hi > lo) out.push([[p[0] + u[0] * lo, p[1] + u[1] * lo], [p[0] + u[0] * hi, p[1] + u[1] * hi]]);
    });
  }
  return out;
}
