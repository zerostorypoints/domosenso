import { test } from "node:test";
import assert from "node:assert/strict";
import "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { headerHtml } from "./header.js";

const header = (n) => {
  const ctx = Object.assign(makeContext({ hass: { language: "en", states: {} }, config: {}, navigate() {}, size: { w: 820, h: 1180 } }), { route: { page: "energy", sub: null } });
  return headerHtml(ctx, { page: { switch: () => Array.from({ length: n }, (_, i) => ({ sub: `s${i}`, label: `S${i}` })) }, items: [], now: new Date(2026, 11, 6, 12) });
};

test("a switch of six says so, so that a narrow screen keeps the page's title", () => {
  assert.match(header(6), /<div class="seg" data-many /);
  assert.match(header(5), /<div class="seg" role/);
});
