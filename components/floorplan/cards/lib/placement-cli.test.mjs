import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lines } from "./placement-cli.mjs";

const CLI = fileURLToPath(new URL("./placement-cli.mjs", import.meta.url));

// A fictional 5 × 4 m den: a board in a corner by the speakers, a thermometer, a seat.
const PLAN = { schema: 1, floors: [{
  floor_id: "ground",
  rooms: [{ area_id: "den", polygon: [[0, 0], [5, 0], [5, 4], [0, 4]] }],
  points: [
    { device_id: "board_a", x: 0.3, y: 0.3, placed: true, z: 0.8 },
    { device_id: "board_b", x: 2.5, y: 2, placed: true },
    { entity_id: "sensor.den_temperature", x: 4, y: 3, placed: true },
  ],
  speakers: [{ x: 1.5, y: 0.4 }],
  listening_seats: [{ x: 2.5, y: 2.8 }],
}] };

test("one line per sensor and per room note", () => {
  assert.deepEqual(lines(PLAN), [
    "sensor board_a area=den role=speakers wall_m=0.3 corner_m=0.42 speaker_m=1.2 seat_m=3.33 notes=near_wall,in_corner",
    "room den note=few_boards",
  ]);
});

test("--sensor names the audio sensors; --floor picks a floor", () => {
  const out = lines(PLAN, { floor: "ground", sensors: ["board_a", "board_b"] });
  assert.equal(out[1], "sensor board_b area=den role=seat wall_m=2 corner_m=3.2 speaker_m=1.89 seat_m=0.8 notes=-");
  assert.throws(() => lines(PLAN, { floor: "attic" }), /no floor attic/);
});

test("the command reads a plan file and fails with a reason", () => {
  const dir = mkdtempSync(join(tmpdir(), "placement-"));
  const file = join(dir, "floorplan.json");
  writeFileSync(file, JSON.stringify(PLAN));
  const out = execFileSync(process.execPath, [CLI, file, "--sensor", "board_b"], { encoding: "utf8" });
  assert.equal(out, "sensor board_b area=den role=seat wall_m=2 corner_m=3.2 speaker_m=1.89 seat_m=0.8 notes=-\n"
    + "room den note=no_speaker_board\nroom den note=few_boards\n");
  const bad = spawnSync(process.execPath, [CLI], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^FAIL usage:/);
});
