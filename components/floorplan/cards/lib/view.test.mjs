import { test } from "node:test";
import assert from "node:assert/strict";
import { GRID_M, SNAP_CORNER, snapGrid, snapCorner, gridOnWall, nearestWall, turnFor, turnFloor, turnPoint } from "./view.js";

const sq = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const floorOf = (...rooms) => ({ floor_id: "ground", rooms, points: [] });

test("GRID_M and SNAP_CORNER", () => {
  assert.equal(GRID_M, 0.05);
  assert.equal(SNAP_CORNER, 0.05);
});

test("snapGrid rounds to the 0.05 m grid, kept to a millimetre", () => {
  assert.deepEqual(snapGrid([1.234, 2.976]), [1.25, 3]);
  assert.deepEqual(snapGrid([1.024, -0.026]), [1, -0.05]);
  assert.deepEqual(snapGrid([0.15, 0.35]), [0.15, 0.35]);
});

test("snapCorner: a corner with nothing near goes onto the grid", () => {
  const floor = floorOf({ area_id: "living_room", polygon: sq(0, 0, 5, 4) });
  assert.deepEqual(snapCorner(floor, "living_room", [5.43, 0.01]), [5.45, 0]);
});

test("snapCorner: another room's corner or wall wins over the grid", () => {
  const floor = floorOf(
    { area_id: "living_room", polygon: sq(0, 0, 5, 4) },
    { area_id: "kitchen", polygon: sq(5.02, 0, 3, 4) },
  );
  assert.deepEqual(snapCorner(floor, "living_room", [5.01, 0.01]), [5.02, 0], "the kitchen's corner, off the grid");
  const onWall = snapCorner(floor, "living_room", [5.01, 3.91]);
  assert.ok(Math.abs(onWall[0] - 5.02) < 1e-9 && Math.abs(onWall[1] - 3.91) < 1e-9, String(onWall));
});

test("gridOnWall: along a straight wall to the grid, else unchanged", () => {
  const poly = [[0, 0], [5, 0], [5, 4.02], [0, 4.02]];
  assert.deepEqual(gridOnWall(poly, 0, [1.234, 0]), [1.25, 0]);
  assert.deepEqual(gridOnWall(poly, 2, [2.01, 4.02]), [2, 4.02], "keeps the wall off the grid, rounds along it");
  assert.deepEqual(gridOnWall(poly, 1, [5, 4.01]), [5, 4], "the grid point is still on the wall");
  const short = [[1.02, 0], [1.04, 0], [1.04, 1], [1.02, 1]];
  assert.deepEqual(gridOnWall(short, 0, [1.03, 0]), [1.03, 0], "every grid point is off the wall's interior");
  const diag = [[0, 0], [3, 1], [0, 2]];
  assert.deepEqual(gridOnWall(diag, 0, [1.5, 0.5]), [1.5, 0.5], "a slanted wall: no grid point on it nearby");
});

test("nearestWall: the closest wall point within the tolerance, on the grid along its wall", () => {
  const floor = floorOf({ area_id: "living_room", polygon: sq(0, 0, 5, 4) }, { area_id: "kitchen", polygon: sq(5, 0, 3, 4) });
  assert.deepEqual(nearestWall(floor, [2.52, 0.03], 0.1), [2.5, 0]);
  assert.deepEqual(nearestWall(floor, [5.04, 1.23], 0.1), [5, 1.25]);
  assert.equal(nearestWall(floor, [2.5, 2], 0.1), null);
});

// ---- SPEC-087: a host's turn (sound_turn: auto), the longer side across, the speakers on the left ----

const tall = (speakers) => ({ floor_id: "ground", rooms: [{ area_id: "r", polygon: sq(0, 0, 3, 6) }], points: [],
  ...(speakers ? { speakers } : {}) });

test("turnFor: a tall room turns a quarter so its longer side runs across; the speakers' side goes left", () => {
  // Quarter turns clockwise on the screen (y down).
  assert.equal(turnFor(tall([{ x: 1.5, y: 0.2 }])).k, 3, "speakers at the top: a quarter anticlockwise puts them left");
  assert.equal(turnFor(tall([{ x: 1.5, y: 5.8 }])).k, 1, "speakers at the bottom: a quarter clockwise");
  // On a long wall no landscape turn puts them left: that wall goes to the top.
  assert.equal(turnFor(tall([{ x: 2.9, y: 2 }, { x: 2.9, y: 4 }])).k, 3, "speakers on the right long wall: to the top");
  assert.equal(turnFor(tall()).k, 1, "no speakers: only the long side across");
});

test("turnFor: speakers on a long wall, a little off its middle, go to the top; a few cm never flip the turn", () => {
  // A centroid 0.2 m off the middle is still far from either short wall (< 1/3 of the long side: 2 m).
  for (const y of [2.6, 3, 3.4]) {
    const right = turnFor(tall([{ x: 2.9, y: y - 1 }, { x: 2.9, y: y + 1 }]));
    assert.equal(right.k, 3, `right wall, centroid y ${y}`);
    assert.ok(turnPoint(right, [2.9, y])[1] < 0.2, "at the top");
    const left = turnFor(tall([{ x: 0.1, y: y - 1 }, { x: 0.1, y: y + 1 }]));
    assert.equal(left.k, 1, `left wall, centroid y ${y}`);
    assert.ok(turnPoint(left, [0.1, y])[1] < 0.2, "at the top");
  }
  const wide = (speakers) => ({ rooms: [{ area_id: "r", polygon: sq(0, 0, 6, 3) }], points: [], speakers });
  assert.equal(turnFor(wide([{ x: 2.6, y: 2.9 }, { x: 3.6, y: 2.9 }])).k, 2, "the bottom long wall turns to the top");
  assert.equal(turnFor(wide([{ x: 2.6, y: 0.1 }, { x: 3.6, y: 0.1 }])).k, 0, "already at the top");
  // Near a short wall (within a third of the long side), the left wins, wherever along it.
  assert.equal(turnFor(tall([{ x: 2.8, y: 1.5 }])).k, 3, "near the top short wall, off to one side: left");
  assert.equal(turnFor(wide([{ x: 5.0, y: 2.5 }])).k, 2, "within a third of the right short wall: left");
});

test("turnFor: a wide room stays, or turns half with its speakers on the right; no speakers, never half", () => {
  const wide = (speakers) => ({ rooms: [{ area_id: "r", polygon: sq(0, 0, 6, 3) }], points: [], speakers });
  assert.equal(turnFor(wide([{ x: 0.2, y: 1.5 }])).k, 0);
  assert.equal(turnFor(wide([{ x: 5.8, y: 1 }, { x: 5.8, y: 2 }])).k, 2);
  assert.equal(turnFor(wide([])).k, 0);
  assert.equal(turnFor(wide(undefined)).k, 0);
  // A speaker of another room (a scoped floor keeps the floor's speakers) is not this space's.
  assert.equal(turnFor(wide([{ x: 20, y: 1.5 }])).k, 0);
});

const mm = (p) => p.map((v) => Math.round(v * 1000) / 1000);

test("turnPoint: the turned box keeps its top-left corner; no mirror", () => {
  const turn = turnFor(tall([{ x: 1.5, y: 0.2 }]));      // k 3
  assert.deepEqual(turnPoint(turn, [0, 0]), [0, 3], "the top-left corner to the bottom-left");
  assert.deepEqual(turnPoint(turn, [3, 0]), [0, 0]);
  assert.deepEqual(turnPoint(turn, [3, 6]), [6, 0]);
  assert.deepEqual(turnPoint(turn, [1.5, 0.2]), [0.2, 1.5], "the speaker on the left");
  const cw = turnFor(tall([{ x: 1.5, y: 5.8 }]));       // k 1
  assert.deepEqual(turnPoint(cw, [0, 0]), [6, 0]);
  assert.deepEqual(mm(turnPoint(cw, [1.5, 5.8])), [0.2, 1.5]);
  const half = { k: 2, x0: 0, y0: 0, x1: 6, y1: 3 };
  assert.deepEqual(mm(turnPoint(half, [5.8, 1])), [0.2, 2]);
  assert.deepEqual(turnPoint({ k: 0, x0: 0, y0: 0, x1: 6, y1: 3 }, [5.8, 1]), [5.8, 1]);
});

test("turnFloor: rooms, points, speakers, seats, openings and walls turned; everything else kept", () => {
  const floor = { ...tall([{ x: 1.5, y: 0.2 }]), ceiling: 2.6, open_spaces: [["r", "s"]],
    points: [{ device_id: "d", x: 1, y: 5, placed: true, z: 1.2 }],
    openings: [{ rooms: ["r", null], at: [3, 3], kind: "door", hinge: "left", opens: "r" }],
    walls: [{ at: [0, 3], material: "brick" }], listening_seats: [{ x: 1, y: 5 }] };
  const turn = turnFor(floor);
  const out = turnFloor(floor, turn);
  assert.deepEqual(out.listening_seats, [{ x: 5, y: 2 }]);
  assert.deepEqual(out.rooms[0].polygon, [[0, 3], [0, 0], [6, 0], [6, 3]]);
  assert.deepEqual(out.points[0], { device_id: "d", x: 5, y: 2, placed: true, z: 1.2 });
  assert.deepEqual(out.speakers, [{ x: 0.2, y: 1.5 }]);
  assert.deepEqual(out.openings[0], { rooms: ["r", null], at: [3, 0], kind: "door", hinge: "left", opens: "r" },
    "a turn never mirrors: the hinge's side stays");
  assert.deepEqual(out.walls[0], { at: [3, 3], material: "brick" });
  assert.equal(out.ceiling, 2.6);
  assert.deepEqual(out.open_spaces, [["r", "s"]]);
  assert.equal(floor.rooms[0].polygon[0][0], 0, "the plan itself is not touched");
  assert.equal(turnFloor(floor, { ...turn, k: 0 }), floor, "no turn: the same floor");
});
