import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/demo.mjs";
import { WIDGETS } from "./index.js";

test("registry names every widget with its mount", () => {
  assert.deepEqual(Object.keys(WIDGETS).sort(), ["actions", "air-far", "co2", "covers", "event", "inside", "inside-far", "lights", "outside", "photo", "player", "playing", "rooms", "sky", "timers"]);
  for (const w of Object.values(WIDGETS)) assert.equal(typeof w.mount, "function");
});
