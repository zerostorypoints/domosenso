import { test } from "node:test";
import assert from "node:assert/strict";
import { SourceChoice, freshRoom, ROOM_FRESH_MS, SOURCE_HOLD_MS } from "./live-source.js";

test("SPEC-093: the room when it is fresh, a board without it", () => {
  assert.equal(new SourceChoice().pick(true, true, 0), "room");
  assert.equal(new SourceChoice().pick(false, true, 0), "board");
});

test("SPEC-093: a switch holds 3 s unless the source it stays on is gone", () => {
  const c = new SourceChoice();
  assert.equal(c.pick(true, true, 0), "room");
  assert.equal(c.pick(false, true, 100), "board", "the room gone: the board at once");
  assert.equal(c.pick(true, true, 200), "board", "the room back within 3 s: the board holds");
  assert.equal(c.pick(true, true, 100 + SOURCE_HOLD_MS - 1), "board");
  assert.equal(c.pick(true, true, 100 + SOURCE_HOLD_MS), "room", "after 3 s the room again");
  assert.equal(c.pick(false, false, 100 + SOURCE_HOLD_MS + 10), "room", "neither: keeps what it had");
  const d = new SourceChoice();
  d.pick(false, true, 0);
  assert.equal(d.pick(true, false, 50), "room", "the board gone: the room at once, hold or not");
});

test("SPEC-093: a room frame is fresh under 500 ms", () => {
  const bands = new Float32Array(31);
  assert.equal(freshRoom(null), null);
  assert.ok(freshRoom({ bands, ageMs: ROOM_FRESH_MS - 1 }));
  assert.equal(freshRoom({ bands, ageMs: ROOM_FRESH_MS }), null);
  assert.equal(freshRoom({ bands: new Float32Array(3), ageMs: 0 }), null);
});
