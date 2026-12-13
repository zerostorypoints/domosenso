import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { PILL_W, PILL_H, PILL_EVENT, publishPill, pillBox, pillOverlap, clearOfPill } from "./notice-pill.js";

const root = () => document.documentElement.style;
beforeEach(() => { publishPill(null); document.body.replaceChildren(); });

test("the pill's box on the page: width plus its 16 px margin and a 12 px gap; bottom plus the gap", () => {
  const seen = [];
  const on = () => seen.push([root().getPropertyValue(PILL_W), root().getPropertyValue(PILL_H)]);
  window.addEventListener(PILL_EVENT, on);
  publishPill({ width: 254.4, bottom: 62.2 });
  assert.deepEqual([root().getPropertyValue(PILL_W), root().getPropertyValue(PILL_H)], ["283px", "75px"]);
  assert.deepEqual(pillBox(), { w: 283, h: 75 });
  publishPill({ width: 254.4, bottom: 62.2 });          // the same box: no second event
  publishPill(null);
  assert.deepEqual([root().getPropertyValue(PILL_W), root().getPropertyValue(PILL_H), pillBox()], ["", "", null]);
  publishPill(null);
  window.removeEventListener(PILL_EVENT, on);
  assert.deepEqual(seen, [["283px", "75px"], ["", ""]]);
});

test("pillOverlap: only a box that reaches into the pill's corner, by how much", () => {
  const box = { w: 300, h: 75 };
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
  assert.deepEqual(pillOverlap(rect(8, 8, 1092, 192), box, 1100), { x: 292, y: 67 });
  assert.equal(pillOverlap(rect(8, 200, 1092, 400), box, 1100), null, "lower on its page");
  assert.equal(pillOverlap(rect(8, 8, 600, 192), box, 1100), null, "left of the pill");
  assert.equal(pillOverlap(rect(8, 8, 1092, 192), null, 1100), null, "no pill");
  assert.equal(pillOverlap(rect(0, 0, 0, 0), box, 1100), null, "not laid out");
});

test("clearOfPill marks the host while its row reaches under the pill, and lets go", () => {
  const host = document.createElement("div");
  const row = document.createElement("div");
  host.append(row);
  document.body.append(host);
  let r = { left: 8, top: 8, right: 1016, bottom: 192, width: 1008, height: 184 };
  row.getBoundingClientRect = () => r;
  let changes = 0;
  const pill = clearOfPill(host, () => row, () => { changes += 1; });
  pill.start();
  assert.equal(host.hasAttribute("data-pill-clear"), false);
  publishPill({ width: 254, bottom: 62 });
  const W = window.innerWidth;
  assert.equal(host.hasAttribute("data-pill-clear"), true);
  assert.equal(host.style.getPropertyValue("--pill-clear-x"), `${Math.ceil(r.right - (W - 282))}px`);
  assert.equal(host.style.getPropertyValue("--pill-clear-y"), `${Math.ceil(74 - r.top)}px`);
  r = { ...r, top: 300, bottom: 480 };
  pill.check();
  assert.deepEqual([host.hasAttribute("data-pill-clear"), host.style.getPropertyValue("--pill-clear-x")], [false, ""]);
  r = { ...r, top: 8, bottom: 192 };
  pill.check();
  publishPill(null);
  assert.equal(host.hasAttribute("data-pill-clear"), false);
  pill.stop();
  publishPill({ width: 254, bottom: 62 });
  assert.equal(host.hasAttribute("data-pill-clear"), false, "stopped: no longer listening");
  assert.equal(changes, 4);
  // A row that is not there (a tile page of the plants card): nothing.
  const none = clearOfPill(host, () => null);
  none.start();
  assert.equal(host.hasAttribute("data-pill-clear"), false);
  none.stop();
});
