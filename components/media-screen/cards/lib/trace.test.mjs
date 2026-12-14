// The Mood view's trace of energy (SPEC-086 Amendment 1): the points a track keeps, the history read
// back from Home Assistant, the line's place in the slot and the aura's centre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_POINTS, SLOT, WINDOW_MS, addPoint, mergePoints, pointsFromHistory, traceLayout, tracePath, auraCentre, clock } from "./trace.js";

test("trace: points stay sorted, one per second, at most 400 (the oldest dropped)", () => {
  let p = [];
  p = addPoint(p, 20000, 0.5); p = addPoint(p, 10000, 0.4); p = addPoint(p, 10400, 0.45);
  assert.deepEqual(p, [{ t: 10400, e: 0.45 }, { t: 20000, e: 0.5 }], "sorted; the same second kept once, the newer reading");
  assert.equal(addPoint(p, 30000, NaN), p, "no number, no point");
  assert.equal(addPoint(p, 30000, null), p);
  assert.deepEqual(addPoint([], 1000, 1.4), [{ t: 1000, e: 1 }], "clamped to 0-1");
  let many = [];
  for (let i = 0; i < MAX_POINTS + 25; i++) many = addPoint(many, i * 10000, 0.5);
  assert.equal(MAX_POINTS, 400);
  assert.equal(many.length, 400);
  assert.equal(many[0].t, 25 * 10000, "the oldest went");
});

test("trace: the history merges with the live points, sorted and without doubles", () => {
  const live = [{ t: 50000, e: 0.6 }, { t: 60000, e: 0.7 }];
  const hist = [{ t: 10000, e: 0.2 }, { t: 50000, e: 0.6 }, { t: 30000, e: 0.4 }];
  assert.deepEqual(mergePoints(live, hist).map((x) => x.t), [10000, 30000, 50000, 60000]);
});

test("trace: Home Assistant's history becomes points; unknown and unavailable add none; nothing before the start", () => {
  const iso = (ms) => new Date(ms).toISOString();
  const rows = [[
    { entity_id: "sensor.energy", state: "40", last_changed: iso(5000) },
    { state: "unknown", last_changed: iso(15000) },
    { state: "62", last_changed: iso(25000) },
    { state: "unavailable", last_changed: iso(35000) },
    { state: "71.5", last_updated: iso(45000) },
  ]];
  assert.deepEqual(pointsFromHistory(rows, 10000), [{ t: 10000, e: 0.4 }, { t: 25000, e: 0.62 }, { t: 45000, e: 0.715 }],
    "the state at the start counts from the start");
  assert.deepEqual(pointsFromHistory(null, 0), []);
  assert.deepEqual(pointsFromHistory([[]], 0), []);
});

test("trace: with a duration it spans the slot, the line grows across; energy 0 at the foot, 1 at the top", () => {
  const start = 1_000_000, pts = [{ t: start, e: 0 }, { t: start + 150000, e: 1 }, { t: start + 300000, e: 0.5 }];
  const xy = traceLayout(pts, { startMs: start, durationS: 600 });
  assert.deepEqual(xy, [{ x: 0, y: 480 }, { x: 200, y: 0 }, { x: 400, y: 240 }]);
  assert.equal(SLOT.width, 800); assert.equal(SLOT.height, 480);
  assert.deepEqual([SLOT.left, SLOT.top], [1040, 120]);
});

test("trace: without a duration the last 6 minutes span the slot", () => {
  assert.equal(WINDOW_MS, 360000);
  const start = 0, pts = [{ t: 0, e: 0.5 }, { t: 180000, e: 0.5 }];
  assert.deepEqual(traceLayout(pts, { startMs: start, durationS: null }).map((p) => p.x), [0, 400], "under 6 min: grows from the left");
  const long = [{ t: 0, e: 0.2 }, { t: 400000, e: 0.4 }, { t: 600000, e: 0.6 }];
  const xy = traceLayout(long, { startMs: 0, durationS: 0 });
  assert.deepEqual(xy.map((p) => p.x), [355.6, 800], "older than 6 min: gone; the newest at the right");
  assert.deepEqual(traceLayout(long, { startMs: null, durationS: null }).map((p) => p.x), xy.map((p) => p.x), "no start: the first point");
});

test("trace: the line is a smooth curve through every point, never outside the slot", () => {
  assert.equal(tracePath([]), "");
  assert.equal(tracePath([{ x: 10, y: 20 }]), "M10 20 L10 20", "one point: a dot");
  const pts = [{ x: 0, y: 400 }, { x: 100, y: 0 }, { x: 200, y: 480 }, { x: 300, y: 100 }];
  const d = tracePath(pts);
  assert.match(d, /^M0 400 C/);
  assert.equal((d.match(/C/g) || []).length, 3, "one cubic per gap");
  for (const p of pts.slice(1)) assert.ok(d.includes(`${p.x} ${p.y}`), "through every point");
  const ys = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));
  assert.ok(Math.min(...ys) >= 0 && Math.max(...ys) <= 480, "controls clamped to the slot");
});

test("trace: the aura's centre is the line's end; without a point the slot's left at the energy's height; always on the screen", () => {
  assert.deepEqual(auraCentre([{ x: 0, y: 480 }, { x: 400, y: 240 }], 0.2), { x: 1440, y: 360 });
  assert.deepEqual(auraCentre([], 0.5), { x: 1040, y: 360 });
  assert.deepEqual(auraCentre([], null), { x: 1040, y: 360 }, "unknown energy: the middle");
  assert.deepEqual(auraCentre([{ x: 800, y: 0 }], 1), { x: 1740, y: 180 }, "kept 180 px (its radius) inside 1920 x 720");
  assert.deepEqual(auraCentre([{ x: 300, y: 480 }], 0), { x: 1340, y: 540 });
});

test("trace: the position as m:ss", () => {
  assert.equal(clock(220), "3:40"); assert.equal(clock(372.9), "6:12"); assert.equal(clock(5), "0:05");
  assert.equal(clock(3725), "62:05");
  assert.equal(clock(null), "–"); assert.equal(clock(NaN), "–"); assert.equal(clock(-3), "0:00");
});
