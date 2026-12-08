// The air lines change colour by value: stops sit at the limits, hard, on the y axis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { levelStops, levelPaint, spark, exceedFill } from "./chart.js";
import { hostOf } from "./testing/demo.mjs";

test("hard stops at the raised and high limits, top = scale's hi", () => {
  const s = levelStops({ lo: 400, hi: 1600, raised: 800, high: 1200, base: "var(--s3)" });
  assert.deepEqual(s.map((x) => [x.offset, x.color]), [
    [0, "var(--alert)"], [1 / 3, "var(--alert)"], [1 / 3, "var(--raised)"], [2 / 3, "var(--raised)"], [2 / 3, "var(--s3)"], [1, "var(--s3)"]]);
});

test("a band outside the scale has no stops; without limits, or with one band in the scale, one colour", () => {
  const s = levelStops({ lo: 400, hi: 1000, raised: 800, high: 1200, base: "b" });
  assert.deepEqual(s.map((x) => [x.offset, x.color]), [[0, "var(--raised)"], [1 / 3, "var(--raised)"], [1 / 3, "b"], [1, "b"]]);
  assert.deepEqual(levelStops({ lo: 600, hi: 780, raised: 800, high: 1200, base: "b" }).map((x) => x.color), ["b", "b"]);
  assert.deepEqual(levelStops({ lo: 1250, hi: 1400, raised: 800, high: 1200, base: "b" }).map((x) => x.color), ["var(--alert)", "var(--alert)"]);
  assert.equal(levelPaint(document.createElementNS("http://www.w3.org/2000/svg", "svg"), (v) => v, { lo: 1250, hi: 1400, raised: 800, high: 1200, base: "b" }), "var(--alert)");
  assert.equal(levelStops({ lo: 0, hi: 1, base: "b" }).length, 2);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  assert.equal(levelPaint(svg, (v) => v, { lo: 0, hi: 1, base: "b" }), "b");
});

test("lower is worse (the score): base above the raised limit, amber down to the high one, coral below", () => {
  const s = levelStops({ lo: 40, hi: 100, raised: 80, high: 60, base: "b", low: true });
  assert.deepEqual(s.map((x) => [x.offset, x.color]), [
    [0, "b"], [1 / 3, "b"], [1 / 3, "var(--raised)"], [2 / 3, "var(--raised)"], [2 / 3, "var(--alert)"], [1, "var(--alert)"]]);
});

test("the paint is a userSpaceOnUse gradient from Y(hi) to Y(lo) with those stops", () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const url = levelPaint(svg, (v) => 100 - v / 16, { lo: 400, hi: 1600, raised: 800, high: 1200, base: "b" });
  const g = svg.querySelector("linearGradient");
  assert.equal(url, `url(#${g.id})`);
  assert.equal(g.getAttribute("gradientUnits"), "userSpaceOnUse");
  assert.equal(Number(g.getAttribute("y1")), 0);
  assert.equal(Number(g.getAttribute("y2")), 75);
  assert.equal(g.querySelectorAll("stop").length, 6);
});

test("spark with levels strokes the line with the gradient; its soft fill the base; amber and coral beyond the limits", () => {
  hostOf(300, 60);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  Object.defineProperty(svg, "clientWidth", { value: 300 });
  Object.defineProperty(svg, "clientHeight", { value: 60 });
  spark(svg, [500, 900, 1300], "var(--s3)", { lo: 400, hi: 1600, limit: 800, levels: { raised: 800, high: 1200, base: "var(--s3)" } });
  assert.match(svg.querySelector("path.ln").getAttribute("stroke"), /^url\(#ng-lvl-/);
  assert.equal(svg.querySelector("mask"), null);
  assert.deepEqual([...svg.querySelectorAll("path.ex")].map((p) => p.getAttribute("fill")), ["var(--raised)", "var(--alert)"], "coral over amber");
  // The peaks (each hour's max) decide the fill, the values the line: a spike under a calm mean.
  spark(svg, [500, 600, 650], "var(--s3)", { lo: 400, hi: 1600, peaks: [520, 900, 660], levels: { raised: 800, high: 1200, base: "var(--s3)" } });
  assert.deepEqual([...svg.querySelectorAll("path.ex")].map((p) => p.getAttribute("class")), ["ex raised"]);
  spark(svg, [500, 600, 650], "var(--s3)", { lo: 400, hi: 1600, levels: { raised: 800, high: 1200, base: "var(--s3)" } });
  assert.equal(svg.querySelectorAll("path.ex").length, 0, "within the limits: no fill");
  spark(svg, [500, 900, 1300], "var(--s3)", { lo: 400, hi: 1600 });
  assert.equal(svg.querySelector("path.ln").getAttribute("stroke"), "var(--s3)");
  assert.equal(svg.querySelectorAll("path.ex").length, 0);
});

test("exceedFill: only limits passed, each clipped to its side; lower is worse the other way", () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const Y = (v) => 100 - v;
  assert.deepEqual(exceedFill(svg, [0, 50, 100], [10, 20, 30], Y, { raised: 40, high: 60 }, [100, 100]), []);
  const up = exceedFill(svg, [0, 50, 100], [10, 50, 30], Y, { raised: 40, high: 60 }, [100, 100]);
  assert.deepEqual(up.map((p) => p.getAttribute("class")), ["ex raised"]);
  const down = exceedFill(svg, [0, 50, 100], [90, 50, 70], Y, { raised: 80, high: 60, low: true }, [100, 100]);
  assert.deepEqual(down.map((p) => p.getAttribute("class")), ["ex raised", "ex high"]);
  const rect = svg.querySelector(`${down[1].getAttribute("clip-path").slice(4, -1)} rect`);
  assert.deepEqual([rect.getAttribute("y"), rect.getAttribute("height")], ["40.0", "60.0"], "below the high limit (y 40) to the foot");
});
