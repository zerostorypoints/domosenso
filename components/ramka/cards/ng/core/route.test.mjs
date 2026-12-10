import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRoute, formatRoute } from "./route.js";

test("parse", () => {
  assert.deepEqual(parseRoute("controls/plan"), { page: "controls", sub: "plan" });
  assert.deepEqual(parseRoute("air"), { page: "air", sub: null });
  assert.deepEqual(parseRoute(""), { page: "home", sub: null });
  assert.deepEqual(parseRoute(null), { page: "home", sub: null });
  assert.deepEqual(parseRoute("unavailable"), { page: "home", sub: null });
});
test("format round-trips", () => {
  assert.equal(formatRoute({ page: "controls", sub: "plan" }), "controls/plan");
  assert.equal(formatRoute({ page: "air", sub: null }), "air");
  assert.equal(formatRoute({ page: "home", sub: null }), "home");
});
