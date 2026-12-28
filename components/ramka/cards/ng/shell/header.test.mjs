import { test } from "node:test";
import assert from "node:assert/strict";
import "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { aroundFigure, figureIn, headerHtml } from "./header.js";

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

const withFigure = (figure, form, title = "Kitchen") => headerHtml(Object.assign(makeContext({ hass: { language: "en", states: {} }, config: {}, size: form }), { ui: "dashboard", route: { page: "appliances", sub: "kitchen" } }),
  { page: { title: () => title, figure: () => figure, sentence: () => "The dishwasher washes" }, items: [], now: new Date(2026, 11, 6, 12) });
test("a page's figure stands between its title and its sentence, as a button where it leads somewhere", () => {
  const figure = { text: "1950\u00a0W", label: "Kitchen, now: 1950 W", go: { page: "energy", sub: "rooms" } };
  for (const form of [{ w: 1280, h: 800 }, { w: 390, h: 707 }]) assert.match(withFigure(figure, form), /<\/h1><button type="button" class="fig" data-go="energy" data-sub="rooms" aria-label="Kitchen, now: 1950 W">1950<i>\u00a0W<\/i><\/button><p>/);
  assert.match(withFigure({ ...figure, go: null }, { w: 1280, h: 800 }), /<\/h1><span class="fig" role="img" aria-label="Kitchen, now: 1950 W">1950/);
  assert.doesNotMatch(withFigure(null, { w: 1280, h: 800 }), /fig/);
  const side = withFigure(figure, { w: 844, h: 390 });
  assert.match(side, /<div class="acts"><button type="button" class="fig"/, "on its side the rooms take the title's place");
  assert.equal(side.match(/class="fig"/g).length, 1);
});

test("the sun stands after the cost, inside the figure", () => {
  const sun = '<svg class="sun" data-sun="full"><circle/></svg>', html = withFigure({ text: "1950\u00a0W", cost: ["2,33\u00a0zł/h"], sun, label: "x", go: null }, { w: 1280, h: 800 });
  assert.ok(html.includes(`<i>\u00a0zł/h</i>${sun}</span></span>`));
  assert.ok(figureIn(html).includes(sun) && !aroundFigure(html).includes(sun), "a sun that changes redraws the figure only");
});
test("the cost stands in the same figure, after the power", () => {
  const html = withFigure({ text: "1950\u00a0W", cost: ["2,33\u00a0zł/h", "24 h: 9,10\u00a0zł"], label: "x", go: null }, { w: 1280, h: 800 });
  assert.match(html, /1950<i>\u00a0W<\/i><span class="ct">2,33<i>\u00a0zł\/h<\/i><\/span><span class="ct"><i>24 h: 9,10\u00a0zł<\/i><\/span><\/span>/);
});
