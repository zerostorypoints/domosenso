import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { PILL_W, PILL_H, PILL_EVENT, publishPill, pillBox } from "./notice-pill.js";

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
