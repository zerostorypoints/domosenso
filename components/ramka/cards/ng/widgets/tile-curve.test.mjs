// A tile's curve keeps to the band under its value: labelled when the band holds the labels' rooms,
// its dots alone when shorter, nothing under MIN_CURVE (the value keeps the tile).
import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/demo.mjs";
import { bandHtml, placeBand, placeCurve, MIN_CURVE } from "./tile-curve.js";

const DAY = [[0.5, 20], [6.5, 19], [12.5, 22], [18.5, 21], [21.2, 20.5]];
function bandOf(w, h) {
  const box = document.createElement("div");
  box.innerHTML = bandHtml();
  const band = box.firstElementChild;
  const svg = band.querySelector("svg.crv");
  Object.defineProperty(svg, "clientWidth", { value: w });
  Object.defineProperty(svg, "clientHeight", { value: h });
  return band;
}
const fmt = (v) => `${v.toFixed(1)}°`;

test("a tall band: the curve between the labels' rooms, the low and high labelled", () => {
  const band = bandOf(300, 140);
  const c = placeBand(band, DAY, undefined, fmt);
  assert.equal(band.dataset.show, "labels");
  assert.equal(band.querySelector("svg.crv").getAttribute("viewBox"), "0 0 300 140");
  const ys = c.xy.map((p) => p[1]);
  const room = 1.1 * 22 + 10;
  assert.ok(Math.min(...ys) >= room - 0.01 && Math.max(...ys) <= 140 - room + 0.01, "labels' room kept above and below");
  assert.equal(band.querySelector(".lb.mx").textContent, "22.0°");
  assert.equal(band.querySelector(".lb.mn").textContent, "19.0°");
  assert.equal(band.querySelector(".lb.mx").hidden, false);
});

test("a short band: the curve and its dots, no labels; under MIN_CURVE nothing", () => {
  const short = bandOf(300, 60);
  const c = placeBand(short, DAY, undefined, fmt);
  assert.equal(short.dataset.show, "curve");
  assert.ok(c.xy.every((p) => p[1] >= 7 && p[1] <= 53));
  const none = bandOf(300, MIN_CURVE - 1);
  assert.equal(placeBand(none, DAY, undefined, fmt), null);
  assert.equal(none.dataset.show, "none");
  assert.equal(none.querySelector(".pt.mx").hidden, true);
  assert.equal(placeBand(bandOf(300, 140), DAY.slice(0, 1), undefined, fmt), null, "one point: no curve");
});

test("placeCurve: the extremes in percent of the box", () => {
  const c = placeCurve(DAY, (a, b) => [a, b], { W: 200, H: 100, y0: 10, y1: 90 });
  assert.deepEqual([c.ext.max.y, c.ext.min.y], [10, 90]);
  assert.equal(c.ext.max.v, 22);
});
