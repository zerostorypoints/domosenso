import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { attentionItems, pillAction, pillHtml } from "./pill.js";

const item = (key, since, more = {}) => ({ key, icon: "mdi:alert", label_key: "ng.attention.wind", vars: {}, page: null, sheet: null, since, ...more });
const ctxOf = (items, attention = "sensor.r_attention") => makeContext({
  hass: { language: "en", states: { "sensor.r_attention": { state: String(items.length), attributes: { items } } } },
  config: { attention }, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });

test("items come in the order they started; an item without a label is left out", () => {
  const items = [item("b", "2026-12-06T19:00:00Z"), item("a", "2026-12-06T18:00:00Z"), { key: "x" }];
  assert.deepEqual(attentionItems(ctxOf(items)).map((i) => i.key), ["a", "b"]);
});

test("no attention sensor or no items: no pill", () => {
  assert.deepEqual(attentionItems(ctxOf([], null)), []);
  assert.equal(pillHtml(ctxOf([]), []), "");
  assert.equal(pillAction([]), null);
});

test("one item leads to its page, else its sheet; more open the list", () => {
  assert.deepEqual(pillAction([item("a", null, { page: "air" })]), { page: "air" });
  assert.deepEqual(pillAction([item("a", null, { sheet: "warnings" })]), { sheet: "warnings" });
  assert.deepEqual(pillAction([item("a", null), item("b", null)]), { sheet: "attn" });
});

test("the label is escaped", () => {
  const ctx = ctxOf([]);
  const html = pillHtml(ctx, [{ ...item("a", null), label_key: "ng.attention.air", vars: { room: "<b>", value: 1 } }]);
  assert.match(html, /&lt;b&gt; CO₂ 1/);
});
