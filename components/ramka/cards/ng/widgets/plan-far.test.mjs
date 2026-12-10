// The far plan (Ambient's Plan screen): the plan straightened and fitted into its tile, a label point
// inside each room, and each room's one state from Home Assistant's registries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dominantAngle, straighten, fit, labelPoint, inside } from "./plan-far.js";

const DEG = Math.PI / 180;
const rotate = (poly, a) => poly.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
const square = [[0, 0], [4, 0], [4, 4], [0, 4]];

test("the plan's dominant wall angle is found from its longest walls, folded into one quadrant", () => {
  const tilted = [{ polygon: rotate(square, 8 * DEG) }, { polygon: rotate([[5, 0], [9, 0], [9, 2], [5, 2]], 8 * DEG) }];
  assert.ok(Math.abs(dominantAngle(tilted) / DEG - 8) <= 0.5);
  assert.ok(Math.abs(dominantAngle([{ polygon: rotate(square, -30 * DEG) }]) / DEG + 30) <= 0.5);
  assert.equal(dominantAngle([]), 0);
});

test("straightened, a tilted room's walls run along the axes", () => {
  const [room] = straighten([{ area_id: "a", polygon: rotate(square, 8 * DEG) }], 8 * DEG);
  assert.equal(room.area_id, "a");
  for (let i = 0; i < 4; i++) {
    const [p, q] = [room.polygon[i], room.polygon[(i + 1) % 4]];
    assert.ok(Math.abs(p[0] - q[0]) < 1e-9 || Math.abs(p[1] - q[1]) < 1e-9, `edge ${i} is axis-aligned`);
  }
});

test("fit: one scale for the whole plan, centred in the box", () => {
  const rooms = [{ area_id: "a", polygon: [[0, 0], [10, 0], [10, 5], [0, 5]] }];
  const { rooms: [r], scale } = fit(rooms, 1000, 400, 20);
  assert.equal(scale, 72);
  const xs = r.points.map((p) => p[0]), ys = r.points.map((p) => p[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [140, 860, 20, 380]);
  assert.deepEqual([r.box.w, r.box.h], [720, 360]);
  assert.deepEqual(r.label, [500, 200]);
  const empty = fit([], 100, 100, 10);
  assert.deepEqual([empty.rooms, empty.scale], [[], 0]);
  assert.deepEqual(fit(rooms, 1000, 400, 20).project([10, 5]), [860, 380], "project places any plan point (an opening) the same way");
});

test("an L-shaped room's label point lies inside it", () => {
  const l = [[0, 0], [6, 0], [6, 1], [1, 1], [1, 6], [0, 6]];
  const p = labelPoint(l);
  assert.ok(inside(p, l), `label ${p} inside the L`);
  assert.deepEqual(labelPoint(square), [2, 2]);
});
