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
