import { test } from "node:test";
import assert from "node:assert/strict";
import { shares } from "./shares.js";
test("whole per cents that add up to 100", () => {
  for (const v of [[31.4, 22.4, 46.2], [1, 1, 1], [5, 0, 0], [0.334, 0.333, 0.333]]) assert.equal(shares(v).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(shares([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(shares([0, 0]), [0, 0]);
});
