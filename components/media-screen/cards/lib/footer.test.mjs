import { test } from "node:test";
import assert from "node:assert/strict";
import { clockOf, footerModel } from "./footer.js";

const NOW = Date.UTC(2026, 11, 15, 20, 0, 0);
const player = (over = {}, state = "playing") => ({ state, attributes: { media_title: "Night Drive", media_artist: "Harbour Lights",
  media_duration: 245, media_position: 150.2, media_position_updated_at: new Date(NOW - 1000).toISOString(), ...over } });

test("clock: m:ss, and h:mm:ss past an hour", () => {
  assert.deepEqual([0, 9.9, 151, 245, 3725].map(clockOf), ["0:00", "0:09", "2:31", "4:05", "1:02:05"]);
});

test("the time and the bar: the position runs on from its update, the fraction of the duration", () => {
  const m = footerModel(player(), NOW);
  assert.deepEqual([m.title, m.artist, m.elapsed, m.total], ["Night Drive", "Harbour Lights", "2:31", "4:05"]);
  assert.ok(Math.abs(m.frac - 151.2 / 245) < 1e-9);
  assert.equal(footerModel(player(), NOW + 5000).elapsed, "2:36", "five seconds later, five seconds on");
  assert.equal(footerModel(player({}, "paused"), NOW + 5000).elapsed, "2:30", "paused: it stands");
  assert.equal(footerModel(player({ media_position: 244 }), NOW + 60000).elapsed, "4:05", "never past the end");
});

test("no duration (radio, a stream): no bar, only the elapsed time", () => {
  const m = footerModel(player({ media_duration: null }), NOW);
  assert.equal(m.frac, null); assert.equal(m.total, ""); assert.equal(m.elapsed, "2:31");
  assert.equal(footerModel(player({ media_duration: 0, media_position: null }), NOW).elapsed, "");
});

test("nothing playing: everything empty", () => {
  for (const p of [null, { state: "idle", attributes: {} }, player({ media_title: "" }), player({}, "off")]) {
    assert.deepEqual(footerModel(p, NOW), { title: "", artist: "", elapsed: "", total: "", frac: null });
  }
});
