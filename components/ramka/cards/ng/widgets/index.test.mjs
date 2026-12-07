import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/demo.mjs";
import { WIDGETS } from "./index.js";

test("registry names every Ambient widget with its mount", () => {
  assert.deepEqual(Object.keys(WIDGETS).sort(), ["co2", "event", "inside", "outside", "photo", "playing", "rooms"]);
  for (const w of Object.values(WIDGETS)) assert.equal(typeof w.mount, "function");
});
