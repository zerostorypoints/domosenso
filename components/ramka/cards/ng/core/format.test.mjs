import { test } from "node:test";
import assert from "node:assert/strict";
import { num, ppm, deg, since } from "./format.js";

test("num gives a dash for null, NaN and non-numbers", () => {
  assert.equal(num(null), "—");
  assert.equal(num(undefined), "—");
  assert.equal(num("abc"), "—");
  assert.equal(num(NaN), "—");
});
test("num rounds to the digits", () => {
  assert.equal(num(21.456, 1), "21.5");
  assert.equal(num("7", 0), "7");
  assert.equal(num(3), "3");
});
test("ppm and deg append the unit, dash stays bare", () => {
  assert.equal(ppm(812.4), "812 ppm");
  assert.equal(deg(21.46), "21.5°");
  assert.equal(ppm(null), "—");
  assert.equal(deg(null), "—");
});
test("since is relative, in the language of hass", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const five = new Date(now.getTime() - 5 * 60000);
  assert.match(since(five, { language: "en" }, now), /5 minutes ago/);
  assert.match(since(five, { language: "de" }, now), /vor 5 Minuten/);
  assert.equal(since(null, {}, now), "—");
});
