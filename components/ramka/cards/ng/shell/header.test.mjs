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

const phone = (items, config = {}, form = { w: 390, h: 707 }) => headerHtml(Object.assign(makeContext({ hass: { language: "en", states: { "sensor.n": { state: "1", attributes: { items: [], kinds: {}, kinds_index: "/local/n/index.json" } } } }, config, navigate() {}, size: form }),
  { ui: "dashboard", route: { page: "energy", sub: null } }), { page: { title: () => "Energy", sentence: () => "All from the sun" }, items, now: new Date(2026, 11, 6, 12) });
const bells = (html) => (html.match(/<button class="(bell|attn)"/g) ?? []).length;

test("a phone's header has one bell or pill, and keeps the sentence", () => {
  const item = { key: "a", icon: "mdi:molecule-co2", label_key: "ng.attention.air", vars: { room: "Office", value: 1240 }, page: "air" };
  for (const items of [[item], [item, { ...item, key: "b" }]]) assert.equal(bells(phone(items)), 1);
  assert.match(phone([]), /<p>All from the sun<\/p>/);
});
