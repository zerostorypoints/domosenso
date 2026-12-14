// The Mood view's trace of energy (SPEC-086 Amendment 1): the points a track keeps (in seconds into the
// track), the history read back from Home Assistant, the line's place in the slot and the aura's centre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_POINTS, SLOT, WINDOW_MS, GAP_S, addPoint, mergePoints, pointsFromHistory, traceLayout, tracePath, auraCentre, clock } from "./trace.js";

test("trace: points stay sorted, one per second of the track, at most 400 (the oldest dropped)", () => {
  let p = [];
  p = addPoint(p, 20, 0.5); p = addPoint(p, 10, 0.4); p = addPoint(p, 10.4, 0.45);
  assert.deepEqual(p, [{ t: 10.4, e: 0.45 }, { t: 20, e: 0.5 }], "sorted; the same second kept once, the newer reading");
  assert.equal(addPoint(p, 30, NaN), p, "no number, no point");
  assert.equal(addPoint(p, 30, null), p);
  assert.equal(addPoint(p, -2, 0.5), p, "before the track: no point");
  assert.deepEqual(addPoint([], 1, 1.4), [{ t: 1, e: 1 }], "clamped to 0-1");
  let many = [];
  for (let i = 0; i < MAX_POINTS + 25; i++) many = addPoint(many, i * 10, 0.5);
  assert.equal(MAX_POINTS, 400);
  assert.equal(many.length, 400);
  assert.equal(many[0].t, 25 * 10, "the oldest went");
});

test("trace: the history merges with the live points, sorted and without doubles", () => {
  const live = [{ t: 50, e: 0.6 }, { t: 60, e: 0.7 }];
  const hist = [{ t: 10, e: 0.2 }, { t: 50.5, e: 0.6 }, { t: 30, e: 0.4 }];
  assert.deepEqual(mergePoints(live, hist).map((x) => x.t), [10, 30, 50, 60]);
  assert.equal(mergePoints(live, []), live, "nothing new: the same array");
});

test("trace: Home Assistant's history becomes track positions from the start known at the read", () => {
  const iso = (ms) => new Date(ms).toISOString();
  const start = 1_000_000;
  const rows = [[
    { entity_id: "sensor.energy", state: "40", last_changed: iso(start - 5000) },
    { state: "unknown", last_changed: iso(start + 15000) },
    { state: "62", last_changed: iso(start + 25000) },
    { state: "unavailable", last_changed: iso(start + 35000) },
    { state: "71.5", last_updated: iso(start + 45000) },
  ]];
  assert.deepEqual(pointsFromHistory(rows, start), [{ t: 0, e: 0.4 }, { t: 25, e: 0.62 }, { t: 45, e: 0.715 }],
    "the state at the start counts from 0");
  assert.deepEqual(pointsFromHistory(null, 0), []);
  assert.deepEqual(pointsFromHistory([[]], 0), []);
  assert.deepEqual(pointsFromHistory(rows, null), [], "no start: nothing to place");
});

test("trace: with a duration it spans the slot; energy 0 at the foot, 1 at the top; nothing outside the track", () => {
  const pts = [{ t: 0, e: 0 }, { t: 150, e: 1 }, { t: 300, e: 0.5 }, { t: 700, e: 0.5 }];
  assert.deepEqual(traceLayout(pts, { durationS: 600 }).map(({ x, y }) => ({ x, y })), [{ x: 0, y: 480 }, { x: 200, y: 0 }, { x: 400, y: 240 }], "after the duration: dropped");
  assert.deepEqual(traceLayout([{ t: 0, e: 0.5 }, { t: 60, e: 0.5 }, { t: 120, e: 0.5 }, { t: 180, e: 0.5 }], { durationS: 300 }).map((p) => p.x),
    [0, 160, 320, 480]);
  assert.equal(SLOT.width, 800); assert.equal(SLOT.height, 480);
  assert.deepEqual([SLOT.left, SLOT.top], [1040, 120]);
});

test("trace: without a duration the last 6 minutes span the slot", () => {
  assert.equal(WINDOW_MS, 360000);
  assert.deepEqual(traceLayout([{ t: 0, e: 0.5 }, { t: 180, e: 0.5 }], { durationS: null }).map((p) => p.x), [0, 400], "under 6 min: grows from the left");
  const long = [{ t: 0, e: 0.2 }, { t: 400, e: 0.4 }, { t: 600, e: 0.6 }];
  assert.deepEqual(traceLayout(long, { durationS: 0 }).map((p) => p.x), [355.6, 800], "older than 6 min: gone; the newest at the right");
});

test("trace: more than 30 s of the track without a point breaks the line", () => {
  assert.equal(GAP_S, 30);
  const xy = traceLayout([{ t: 0, e: 0.5 }, { t: 10, e: 0.5 }, { t: 20, e: 0.5 }, { t: 90, e: 0.5 }, { t: 100, e: 0.5 }], { durationS: 200 });
  assert.deepEqual(xy.map((p) => !!p.gap), [false, false, false, true, false]);
  const d = tracePath(xy);
  assert.equal((d.match(/M/g) || []).length, 2, "two pieces");
  assert.match(d, / M360 240 C/);
  assert.equal(tracePath([...xy.slice(0, 3), { x: 500, y: 100, gap: true }]).split("M").length - 1, 2);
  assert.match(tracePath([...xy.slice(0, 3), { x: 500, y: 100, gap: true }]), /M500 100 L500 100$/, "a lone point after a gap: a dot");
});

test("trace: the line is a smooth curve through every point, never outside the slot nor back on itself", () => {
  assert.equal(tracePath([]), "");
  assert.equal(tracePath([{ x: 10, y: 20 }]), "M10 20 L10 20", "one point: a dot");
  const pts = [{ x: 0, y: 400 }, { x: 100, y: 0 }, { x: 102, y: 480 }, { x: 300, y: 100 }];
  const d = tracePath(pts);
  assert.match(d, /^M0 400 C/);
  const segs = d.split(" C").slice(1).map((s) => s.trim().split(" ").map(Number));
  assert.equal(segs.length, 3, "one cubic per gap");
  segs.forEach(([x1, y1, x2, y2, x, y], i) => {
    assert.deepEqual([x, y], [pts[i + 1].x, pts[i + 1].y], "through every point");
    for (const cx of [x1, x2]) assert.ok(cx >= pts[i].x && cx <= pts[i + 1].x, `control x ${cx} within ${pts[i].x}-${pts[i + 1].x}`);
    for (const cy of [y1, y2]) assert.ok(cy >= 0 && cy <= 480, "controls clamped to the slot");
  });
});

test("trace: the aura's centre is exactly the line's end; without a point the slot's left at the energy's height", () => {
  assert.deepEqual(auraCentre([{ x: 0, y: 480 }, { x: 400, y: 240 }], 0.2), { x: 1440, y: 360 });
  assert.deepEqual(auraCentre([], 0.5), { x: 1040, y: 360 });
  assert.deepEqual(auraCentre([], null), { x: 1040, y: 360 }, "unknown energy: the middle");
  assert.deepEqual(auraCentre([{ x: 800, y: 0 }], 1), { x: 1840, y: 120 }, "not pulled in: the screen's edge clips it");
  assert.deepEqual(auraCentre([], 1), { x: 1040, y: 120 });
});

test("trace: the position as m:ss", () => {
  assert.equal(clock(220), "3:40"); assert.equal(clock(372.9), "6:12"); assert.equal(clock(5), "0:05");
  assert.equal(clock(3725), "62:05");
  assert.equal(clock(null), "–"); assert.equal(clock(NaN), "–"); assert.equal(clock(-3), "0:00");
});
