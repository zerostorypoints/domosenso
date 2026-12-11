import { test } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { centreOf } from "./notices-centre.js";

test("destroy removes the centre's listeners", () => {
  const root = document.createElement("div");
  const called = [];
  const api = { ctx: () => null, hass: () => null, config: () => ({}), presses: { busy: () => false, said: () => null, press: () => called.push("press") },
    close: () => called.push("close"), keep: () => called.push("keep"), open: () => called.push("open"), sheet: () => called.push("sheet") };
  const centre = centreOf(root, api);
  root.querySelector(".close").click();
  root.querySelector(".backdrop").click();
  // Close only closes; a tap anywhere else in the centre, also the backdrop, keeps the controls up.
  assert.deepEqual(called, ["close", "keep"]);
  called.length = 0;
  centre.destroy();
  root.querySelector(".close").click();
  root.querySelector(".panel").click();
  assert.deepEqual(called, []);
});

// Found in the browser (classic-centre-hidden-1100x720): the list scrolled down to the screen's edge, so
// a line rested under the timer's sound button and the pause corner. The scroll area ends 72 px above
// the bottom (SPEC-080: the centre keeps its last 72 px free of lines); the list scrolls inside it.
test("the list's scroll area ends 72 px above the screen's bottom", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  const api = { ctx: () => null, hass: () => null, config: () => ({}), presses: { busy: () => false, said: () => null, press() {} },
    close() {}, keep() {}, open() {}, sheet() {} };
  centreOf(root, api);
  const panel = getComputedStyle(root.querySelector(".panel"));
  assert.equal(panel.height, "calc(100% - 72px)");
  assert.equal(panel.overflowY, "auto");
  host.remove();
});
