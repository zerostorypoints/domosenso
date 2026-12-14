import { test } from "node:test";
import assert from "node:assert/strict";
import { beatPulse, BEAT_PULSE } from "./modes-beat.js";

const r = (o = {}) => ({ state: "locked", bpm: 120, periodMs: 500, nextBeatAt: 1000, beatIndex: 10, ...o });

test("pulse right after a beat, gone after 150 ms", () => {
  assert.equal(beatPulse(r(), 500), BEAT_PULSE.locked);          // the beat before the next one
  assert.ok(Math.abs(beatPulse(r(), 575) - BEAT_PULSE.locked / 2) < 1e-9);
  assert.equal(beatPulse(r(), 660), 0);
  assert.equal(beatPulse(r({ state: "held" }), 500), BEAT_PULSE.held);
});

test("nothing while searching, without a beat time, under reduced motion", () => {
  for (const x of [r({ state: "searching" }), r({ state: "none" }), r({ nextBeatAt: null }), null]) {
    assert.equal(beatPulse(x, 500), 0);
  }
  assert.equal(beatPulse(r(), 500, { reduce: true }), 0);
});

test("display lag draws the pulse early", () => {
  assert.equal(beatPulse(r(), 960, { lagMs: 40 }), BEAT_PULSE.locked);
  assert.equal(beatPulse(r(), 960), 0);
});

test("no more than 3 flashes a second at 200 BPM", () => {
  const p = 300;
  let flashes = 0;
  let prev = 0;
  for (let t = 0; t < 3000; t += 10) {
    const v = beatPulse({ state: "locked", bpm: 200, periodMs: p, nextBeatAt: 3000, beatIndex: 20 }, t);
    if (v > 0 && prev === 0) flashes++;
    prev = v;
  }
  assert.ok(flashes <= 9, `${flashes} flashes in 3 s`);
  assert.ok(flashes >= 4);
});
