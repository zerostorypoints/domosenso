import test from "node:test";
import assert from "node:assert/strict";
import { SCALE, scalePos, tint, levelTint, segment, todayOf, curvePoints } from "./climate-tint.js";
import { pathOf } from "./chart.js";

test("one scale for every room: 18–24 °C, clamped", () => {
  assert.deepEqual(SCALE, { lo: 18, hi: 24 });
  assert.equal(scalePos(18), 0);
  assert.equal(scalePos(21), 0.5);
  assert.equal(scalePos(30), 1);
  assert.equal(scalePos(-3), 0);
});

test("the tint mixes the tokens: cool → neutral below the middle, neutral → warm above; an alpha fades it", () => {
  assert.equal(tint(18), "color-mix(in oklab, var(--temp-neutral) 0%, var(--temp-cool))");
  assert.equal(tint(21), "color-mix(in oklab, var(--temp-warm) 0%, var(--temp-neutral))");
  assert.equal(tint(22.5), "color-mix(in oklab, var(--temp-warm) 50%, var(--temp-neutral))");
  assert.equal(tint(18, 0.16), "color-mix(in oklab, color-mix(in oklab, var(--temp-neutral) 0%, var(--temp-cool)) 16%, transparent)");
  assert.equal(tint(null), "var(--temp-neutral)");
  assert.doesNotMatch(tint(20), /#|rgb/);
});

test("a status tint (the Air screen): the scale's neutral when good, amber when raised, coral when high, faded as tint()", () => {
  assert.equal(levelTint("good", 0.16), "color-mix(in oklab, var(--temp-neutral) 16%, transparent)");
  assert.equal(levelTint(null, 0.16), tint(null, 0.16));
  assert.equal(levelTint("raised", 0.16), "color-mix(in oklab, var(--raised) 16%, transparent)");
  assert.equal(levelTint("high", 0.16), "color-mix(in oklab, var(--alert) 16%, transparent)");
  assert.equal(levelTint("high"), "var(--alert)");
});

test("a range segment is its slice of the whole scale's gradient", () => {
  const s = segment(19.5, 22.5);
  assert.equal(s.left, "25%");
  assert.equal(s.width, "50%");
  assert.equal(s.size, "200%");
  assert.equal(s.position, "50% 0");
  assert.equal(segment(18, 24).position, "0% 0");
});

test("today: the hours since midnight with the value now; the low and the high with their hours", () => {
  const now = new Date(2026, 11, 6, 21, 13);
  const at = (h) => new Date(2026, 11, 6, h).getTime();
  const rows = [
    { t: at(0) - 3600e3, mean: 19, min: 18, max: 20 },          // yesterday: left out
    { t: at(3), mean: 20.4, min: 20.1, max: 20.6 },
    { t: at(13), mean: 22.3, min: 22.0, max: 22.7 },
    { t: at(20), mean: 21.8, min: 21.6, max: 21.9 },
  ];
  const d = todayOf(rows, 21.7, now);
  assert.equal(d.lo, 20.1);
  assert.equal(d.hi, 22.7);
  assert.equal(d.loAt.getHours(), 3);
  assert.equal(d.hiAt.getHours(), 13);
  assert.equal(d.points.length, 4);
  assert.deepEqual(d.points.at(-1), [21 + 13 / 60, 21.7]);
  assert.equal(d.points[0][0], 3.5, "an hour's mean sits in its middle");
  assert.deepEqual(d.loPoint, [3.5, 20.4], "the low's mark sits on the curve");
  assert.deepEqual(d.hiPoint, [13.5, 22.3]);
  assert.equal(todayOf([], null, now), null);
  assert.deepEqual(todayOf([], 20, now).points, [[21 + 13 / 60, 20]]);
});

test("the curve's points fill a box: hours across, the values up", () => {
  const pts = curvePoints([[0, 20], [12, 22], [24, 21]], { x0: 0, x1: 100, y0: 0, y1: 40, lo: 20, hi: 22, h0: 0, h1: 24 });
  assert.deepEqual(pts, [[0, 40], [50, 0], [100, 20]]);
  assert.match(pathOf(pts), /^M0\.0 40\.0 C/);
});
