import { test } from "node:test";
import assert from "node:assert/strict";
import { dotsHtml, pagerHtml, MAX_DOTS } from "./pager.js";

const cur = (html) => [...html.matchAll(/<i( class="cur")?><\/i>/g)].map((m) => !!m[1]);

test("one place shows no dots; n places show n, the current one marked", () => {
  assert.equal(dotsHtml(1, 0), "");
  assert.deepEqual(cur(dotsHtml(3, 1)), [false, true, false]);
});

test("past MAX_DOTS a window around the current place, the current one always in it", () => {
  for (const at of [0, 7, 30, 39]) {
    const dots = cur(dotsHtml(40, at));
    assert.equal(dots.length, MAX_DOTS);
    assert.equal(dots.filter(Boolean).length, 1);
  }
});

test("the pager: a screens column and a views row, each only with two places or more", () => {
  assert.equal(pagerHtml({}), "");
  const both = pagerHtml({ screens: { n: 3, at: 0 }, views: { n: 4, at: 2 } });
  assert.match(both, /^<div class="pg pg-s">.*<\/div><div class="pg pg-v">.*<\/div>$/);
  assert.equal(pagerHtml({ screens: { n: 1, at: 0 }, views: null }), "");
});
