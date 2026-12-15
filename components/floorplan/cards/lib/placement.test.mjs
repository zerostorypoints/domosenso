import { test } from "node:test";
import assert from "node:assert/strict";
import { placement, floorPlacement, spacesOf, cornersOf, defaultSensor } from "./placement.js";

// Fictional rooms: a 5 × 4 m lounge and an L-shaped studio beside it.
const LOUNGE = [[0, 0], [5, 0], [5, 4], [0, 4]];
const STUDIO = [[5, 0], [9, 0], [9, 2], [7, 2], [7, 5], [5, 5]];
const board = (id, x, y) => ({ device_id: id, x, y, placed: true, z: 0.8 });

const floor = (extra = {}) => ({
  floor_id: null,
  rooms: [{ area_id: "lounge", polygon: LOUNGE }, { area_id: "studio", polygon: STUDIO }],
  points: [
    board("corner", 0.3, 0.3),           // in a corner: 0.3 m from two walls
    board("wall", 2.5, 3.7),             // 0.3 m from the rear wall, far from its corners
    board("free", 2.5, 1.8),             // in the middle of the room
    { entity_id: "sensor.thermo", x: 0.2, y: 0.2, placed: true },     // not an audio sensor
    board("unplaced", 1, 1),
  ].map((p) => (p.device_id === "unplaced" ? { ...p, placed: false } : p)),
  speakers: [{ x: 1.5, y: 0.4 }, { x: 3.5, y: 0.4 }],
  ...extra,
});

const byKey = (result) => Object.fromEntries(result.sensors.map((s) => [s.key, s]));

test("distances in a 5 × 4 m room, rounded to centimetres", () => {
  const s = byKey(placement(floor({ listening_seats: [{ x: 2.5, y: 2.6 }] }), "lounge"));
  assert.deepEqual(Object.keys(s).sort(), ["corner", "free", "wall"]);
  assert.equal(s.corner.wall_m, 0.3);
  assert.equal(s.corner.corner_m, 0.42);
  assert.equal(s.corner.speaker_m, 1.2);
  assert.equal(s.wall.wall_m, 0.3);
  assert.equal(s.wall.corner_m, 2.52);
  assert.equal(s.free.wall_m, 1.8);
  assert.equal(s.free.seat_m, 0.8);
  assert.equal(s.free.corner_m, 3.08);
});

test("roles: the speakers' board first, then the seat's, else the room", () => {
  const s = byKey(placement(floor({ listening_seats: [{ x: 2.5, y: 2.6 }] }), "lounge"));
  assert.equal(s.corner.role, "speakers");
  assert.equal(s.free.role, "seat");
  assert.equal(s.wall.role, "room");
});

test("notes: a board in a corner, one near a wall, one free", () => {
  const s = byKey(placement(floor(), "lounge"));
  assert.deepEqual(s.corner.notes, ["near_wall", "in_corner"]);
  assert.deepEqual(s.wall.notes, ["near_wall"]);
  assert.deepEqual(s.free.notes, []);
  assert.equal(s.free.seat_m, null);
});

test("room notes: no seat; a seat and three boards with one at the speakers say nothing", () => {
  assert.deepEqual(placement(floor(), "lounge").notes, ["no_seat"]);
  assert.deepEqual(placement(floor({ listening_seats: [{ x: 2.5, y: 2.6 }] }), "lounge").notes, []);
});

test("room notes: few boards, no board at the speakers, no speakers at all", () => {
  const two = floor();
  two.points = two.points.filter((p) => p.device_id !== "corner");
  assert.deepEqual(placement(two, "lounge").notes, ["no_speaker_board", "few_boards", "no_seat"]);
  assert.deepEqual(placement({ ...two, speakers: [] }, "lounge").notes, ["no_speakers", "few_boards", "no_seat"]);
});

test("an L-shaped room: its inside corner is no corner, its outer ones are", () => {
  const corners = cornersOf(STUDIO);
  assert.equal(corners.length, 5);
  assert.ok(!corners.some(([x, y]) => x === 7 && y === 2));
  const f = { ...floor(), points: [board("by-notch", 6.6, 2.4), board("in-arm", 6, 4.6)] };
  const s = byKey(placement(f, "studio"));
  assert.equal(s["by-notch"].wall_m, 0.4);
  assert.equal(s["by-notch"].corner_m, 2.43);      // to (9, 2): the notch at (7, 2), 0.57 m away, does not count
  assert.deepEqual(s["by-notch"].notes, ["near_wall"]);
  assert.equal(s["in-arm"].wall_m, 0.4);
  assert.deepEqual(s["in-arm"].notes, ["near_wall"]);
  assert.equal(s["in-arm"].speaker_m, null);       // the lounge's speakers are not the studio's
});

test("a flat bend in a wall is no corner", () => {
  assert.equal(cornersOf([[0, 0], [2, 0], [4, 0.2], [4, 3], [0, 3]]).length, 4);
});

test("an open space: the wall the two rooms share is open, its ends no corners", () => {
  const f = { ...floor(), open_spaces: [["lounge", "studio"]], points: [board("by-opening", 4.8, 2)] };
  const s = byKey(placement(f, ["lounge", "studio"]));
  assert.equal(s["by-opening"].wall_m, 2);
  assert.ok(s["by-opening"].corner_m > 1);
  assert.equal(s["by-opening"].area, "lounge");
  assert.deepEqual(spacesOf(f), [["lounge", "studio"]]);
});

test("spaces and the floor's check: rooms without boards or speakers are left out", () => {
  const f = floor();
  assert.deepEqual(spacesOf(f), [["lounge"], ["studio"]]);
  assert.deepEqual(floorPlacement(f).map((p) => p.areas), [["lounge"]]);
});

test("which points are audio sensors: a list from the caller, else media or a height", () => {
  assert.ok(defaultSensor({ placed: true, category: "media" }));
  assert.ok(!defaultSensor({ placed: true }));
  const only = placement(floor(), "lounge", { isSensor: (p) => p.device_id === "free" });
  assert.deepEqual(only.sensors.map((s) => s.key), ["free"]);
});
