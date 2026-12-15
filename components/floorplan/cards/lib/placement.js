// The placement check for audio sensors (SPEC-094, step 2 "Place"): per board in a room or open space,
// how far it stands from the walls, a corner, the speakers and the listening seat, the role that gives it
// and what to look at. Pure, no DOM: the card's tooltip, `placement-cli.mjs` and `node --test` share it.
//
// The rules (README "Placing audio sensors"): at least 0.5 m from walls and 1 m from corners where the
// room allows. A board at the rear wall of one measured living room read 10–13 dB high at 160–315 Hz
// (SPEC-093); the distances themselves come from measurement practice (ISO 3382-2 asks for positions
// away from surfaces), not from a measurement here.

import { pointInPolygon, snapToEdge } from "./geometry.js";

export const WALL_M = 0.5;           // nearer: "near_wall"
export const CORNER_M = 1.0;         // nearer: "in_corner"
export const CORNER_DEG = 150;       // an inside angle under this is a corner; flatter is a bend in a wall
export const SPEAKERS_M = 1.5;       // a board this near a speaker is the beat's board
export const SEAT_M = 1.0;           // a board this near the listening seat hears what the listener hears
export const FEW = 3;                // fewer boards in a room: "few_boards"
const OPEN_M = 0.3;                  // plan.js FACING_M: an edge this near another room of the space is open
const ON_M = 0.05;                   // plan.js WALL_M: a point this near an edge stands on it
const PIECE_M = 0.1;                 // walls are walked in pieces this long, so a partly open wall still counts

const keyOf = (p) => p.device_id ?? p.entity_id;
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100 + 0);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

const edges = (poly) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]]);
const toEdge = (p, poly) => Math.min(...edges(poly).map(([a, b]) => segDist(p, a, b)));
const inPoly = (p, poly) => pointInPolygon(p, poly) || !!snapToEdge(poly, p, ON_M);

// A plan point is an audio sensor when the caller says so; without a list, a placed point whose category
// is set to media or that carries a height (`z`, read only by the sound maps).
export const defaultSensor = (p) => p.placed === true && (p.category === "media" || Number.isFinite(p.z));

// The floor's listening seats: one per room at most, `{x, y}` on the floor like the speakers.
export const seatsOf = (floor) => (Array.isArray(floor?.listening_seats) ? floor.listening_seats : []);

// The spaces of a floor a placement check runs on: each open space (its areas) and each room in none.
export function spacesOf(floor) {
  const rooms = (floor?.rooms || []).map((r) => r.area_id);
  const seen = new Set();
  const out = [];
  for (const group of floor?.open_spaces || []) {
    const kept = (Array.isArray(group) ? group : []).filter((a) => rooms.includes(a) && !seen.has(a));
    if (kept.length < 2) continue;
    kept.forEach((a) => seen.add(a));
    out.push(kept);
  }
  for (const a of rooms) if (!seen.has(a)) out.push([a]);
  return out;
}

// The pieces of `poly`'s walls that are walls of the space: an edge piece lying along another room of
// the same open space is open, not a wall.
function wallPieces(poly, others) {
  const out = [];
  for (const [a, b] of edges(poly)) {
    const n = Math.max(1, Math.ceil(dist(a, b) / PIECE_M));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      const q = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      if (!others.some((o) => toEdge(mid, o) <= OPEN_M)) out.push([p, q]);
    }
  }
  return out;
}

// The corners of `poly`: inside angle under CORNER_DEG, not on another room of the same open space.
export function cornersOf(poly, others = []) {
  const signed = poly.reduce((s, [x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]; return s + x * v - u * y; }, 0);
  const out = [];
  poly.forEach((b, i) => {
    const a = poly[(i + poly.length - 1) % poly.length];
    const c = poly[(i + 1) % poly.length];
    const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]];
    const lu = Math.hypot(...u), lw = Math.hypot(...w);
    if (!lu || !lw) return;
    let deg = (Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (lu * lw)))) * 180) / Math.PI;
    // Convex where the turn a→b→c goes the polygon's own way; otherwise the inside angle is reflex.
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (turn * signed < 0) deg = 360 - deg;
    if (deg < CORNER_DEG && !others.some((o) => toEdge(b, o) <= OPEN_M)) out.push(b);
  });
  return out;
}

/**
 * The placement check of one room or open space.
 * @param {object} floor a floor of the plan document
 * @param {string|string[]} areaOrOpenSpace an area id, or the area ids of an open space
 * @param {{isSensor?: (point) => boolean}} [opts] which placed points are audio sensors (default: defaultSensor)
 * @returns {{areas: string[], sensors: {key, area, wall_m, corner_m, speaker_m, seat_m, role, notes: string[]}[], notes: string[]}}
 */
export function placement(floor, areaOrOpenSpace, { isSensor = defaultSensor } = {}) {
  const areas = Array.isArray(areaOrOpenSpace) ? areaOrOpenSpace : [areaOrOpenSpace];
  const rooms = (floor?.rooms || []).filter((r) => areas.includes(r.area_id));
  const polys = rooms.map((r) => r.polygon);
  const inSpace = (p) => polys.some((poly) => inPoly(p, poly) || toEdge(p, poly) <= OPEN_M);
  const speakers = (floor?.speakers || []).map((s) => [s.x, s.y]).filter(inSpace);
  const seats = seatsOf(floor).map((s) => [s.x, s.y]).filter(inSpace);
  const nearest = (p, list) => (list.length ? r2(Math.min(...list.map((q) => dist(p, q)))) : null);
  const sensors = [];
  for (const point of floor?.points || []) {
    if (!point.placed || !isSensor(point)) continue;
    const at = [point.x, point.y];
    const k = polys.findIndex((poly) => inPoly(at, poly));
    if (k < 0) continue;
    const others = polys.filter((_, j) => j !== k);
    const walls = wallPieces(polys[k], others);
    const corners = cornersOf(polys[k], others);
    const wall_m = walls.length ? r2(Math.min(...walls.map(([a, b]) => segDist(at, a, b)))) : null;
    const corner_m = nearest(at, corners);
    const speaker_m = nearest(at, speakers);
    const seat_m = nearest(at, seats);
    const role = speaker_m != null && speaker_m <= SPEAKERS_M ? "speakers" : seat_m != null && seat_m <= SEAT_M ? "seat" : "room";
    const notes = [];
    if (wall_m != null && wall_m < WALL_M) notes.push("near_wall");
    if (corner_m != null && corner_m < CORNER_M) notes.push("in_corner");
    sensors.push({ key: keyOf(point), area: rooms[k].area_id, wall_m, corner_m, speaker_m, seat_m, role, notes });
  }
  const notes = [];
  if (!sensors.some((s) => s.role === "speakers")) notes.push(speakers.length ? "no_speaker_board" : "no_speakers");
  if (sensors.length < FEW) notes.push("few_boards");
  if (!seats.length) notes.push("no_seat");
  return { areas: rooms.map((r) => r.area_id), sensors, notes };
}

// Every space of the floor that holds an audio sensor or a speaker; the others have nothing to check.
export function floorPlacement(floor, opts = {}) {
  const polysOf = (space) => (floor?.rooms || []).filter((r) => space.includes(r.area_id)).map((r) => r.polygon);
  const holds = (space, list) => list.some((s) => polysOf(space).some((poly) => inPoly([s.x, s.y], poly)));
  return spacesOf(floor).map((space) => placement(floor, space, opts))
    .filter((p) => p.sensors.length || holds(p.areas, floor?.speakers || []));
}
