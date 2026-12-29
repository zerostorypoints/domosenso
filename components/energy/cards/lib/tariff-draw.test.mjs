import { test } from "node:test";
import assert from "node:assert/strict";
import { barsHtml, clockSvg, shareHtml, weekHtml } from "./tariff-draw.js";

const say = { t: (k, v) => `${k}${v ? ` ${Object.values(v).join(" ")}` : ""}`, kwh: (v) => v.toFixed(1), money: (v) => v.toFixed(1), date: (d) => d, weekday: (d) => d.slice(8) };
const hour = (h, more) => ({ t: h, hour: h, dear: h >= 6 && h < 10, bought: 1, over: 0, solar: 0, battery: 0, known: true, ahead: false, ...more });
const day = (date, more = {}, hours = {}) => ({ date, dear: 4, rest: 20, limit: 8, over: 0, gap: -0.4, ahead: false, hours: Array.from({ length: 24 }, (_, h) => hour(h, hours[h])), ...more });
const count = (html, what) => html.split(what).length - 1;
const spokes = (svg) => [...svg.matchAll(/<g data-hour="(\d+)"[^>]*>(.*?)<\/g>/g)].map(([, h, inner]) => [Number(h), [...inner.matchAll(/data-part="(\w+)"/g)].map((x) => x[1])]);

test("the clock has a spoke for each hour, its parts from the grid outwards", () => {
  const svg = clockSvg(day("2026-12-28", {}, { 0: { solar: 0.5 }, 7: { bought: 3, over: 1, battery: 0.5, solar: 0.2 }, 8: { bought: 0 } }), say), s = spokes(svg);
  assert.equal(s.length, 24);
  assert.deepEqual([s[0], s[7], s[8]], [[0, ["cheap", "sun"]], [7, ["dear", "over", "battery", "sun"]], [8, []]]);
  assert.match(svg, /role="img" aria-label="[^"]*24\.0/);
});

test("its dotted line is over the dear hours, with a limit only", () => {
  assert.equal(count(clockSvg(day("d"), say), "data-limit"), 1);
  assert.equal(count(clockSvg(day("d", { limit: null }), say), "data-limit"), 0);
  const split = day("d"); for (const h of split.hours) h.dear = (h.hour >= 6 && h.hour < 13) || (h.hour >= 15 && h.hour < 22);
  assert.equal(count(clockSvg(split, say), "data-limit"), 2);
});

test("a dear zone of the whole day has its dotted line all around", () => {
  const all = day("d"); for (const h of all.hours) h.dear = true;
  const [, from, to] = /data-limit d="M(\S+ \S+)A.* (\S+ \S+)"/.exec(clockSvg(all, say).split("/>").find((x) => x.includes("data-limit")));
  assert.notEqual(from, to);
});

test("the clock of a day with 25 hours draws the double hour beside itself, and nothing leaves the picture", () => {
  const long = day("d"); long.hours.splice(3, 0, hour(2, { bought: 40 }));
  const svg = clockSvg(long, say), at2 = [...svg.matchAll(/<g data-hour="2"[^>]*>.*?d="([^"]+)"/g)].map((x) => x[1]);
  assert.equal(at2.length, 2); assert.notEqual(at2[0], at2[1]);
  for (const n of svg.matchAll(/[ML ](-?\d+\.\d) (-?\d+\.\d)/g)) assert.ok(Number(n[1]) > 20 && Number(n[1]) < 580 && Number(n[2]) > 20 && Number(n[2]) < 580, n[0]);
  assert.doesNotMatch(clockSvg(day("d", {}, Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, { bought: 0 }]))), say), /NaN|Infinity/);
});

test("a week has a row for each day, which says its day and opens it", () => {
  const html = weekHtml([day("2026-12-28", { over: 2, limit: 2, gap: 0.6 }, { 5: { known: false }, 7: { bought: 3, over: 1 } }), day("2026-12-29", { ahead: true, gap: null }, { 23: { ahead: true } })], say);
  assert.deepEqual([...html.matchAll(/<button[^>]*data-day="([^"]+)"/g)].map((x) => x[1]), ["2026-12-28", "2026-12-29"]);
  assert.match(html, /aria-label="2026-12-28: [^"]*24\.0[^"]*over 2\.0/);
  assert.deepEqual([count(html, "data-hour="), count(html, "data-unknown"), count(html, "data-ahead"), count(html, 'data-part="over"')], [48, 1, 1, 1]);
  assert.match(html, /data-worse[^>]*>−0\.6/); assert.match(html, />—</);
});

test("an hour is the brighter the more it used, and never so dark that it is gone", () => {
  const html = weekHtml([day("d", {}, { 0: { bought: 0.01 }, 1: { bought: 9 } })], say), light = [...html.matchAll(/data-hour="\d+"[^>]*style="opacity:([\d.]+)/g)].map((x) => Number(x[1]));
  assert.ok(light[0] >= 0.5 && light[0] < light[1] && light[1] === 1, light.slice(0, 2).join());
});

test("the bars of the month mark the limit of working days, and red is what is over it", () => {
  const html = barsHtml([day("2026-12-27", { limit: null, dear: 0 }), day("2026-12-28", { dear: 10, over: 2 }), day("2026-12-29", { ahead: true })], say, "2026-12-28");
  assert.deepEqual([count(html, "data-day="), count(html, "data-limit"), count(html, "data-over"), count(html, "data-ahead"), count(html, "data-on")], [3, 2, 1, 1, 1]);
  assert.match(html, /role="slider"[^>]*aria-valuetext="2026-12-28:[^"]*over 2\.0/);
  assert.equal(barsHtml([day("d", { dear: null, rest: 0, limit: null })], say, null), "");
});

test("the share is red past its limit only", () => {
  const over = shareHtml(0.7, 0.6, say), under = shareHtml(0.4, 0.6, say), none = shareHtml(0.4, null, say);
  assert.match(over, /<i style="width:60\.0%"><\/i><i data-over style="left:60\.0%;width:10\.0%">/);
  assert.deepEqual([count(under, "data-over"), count(under, "<u "), count(none, "<u ")], [0, 1, 0]);
  assert.match(under, /threshold 60/);
});

test("an hour to come is dimmer than one gone by, over the limit or not, and all of them alike", () => {
  const more = { 10: { bought: 1 }, 11: { bought: 2, over: 1 }, 12: { bought: 1, ahead: true }, 13: { bought: 2, over: 1, ahead: true } };
  const light = [...weekHtml([day("d", {}, more)], say).matchAll(/data-hour="(\d+)"[^>]*style="opacity:([\d.]+)/g)].map((x) => Number(x[2]));
  assert.ok(light[12] < light[10] && light[13] < light[11]);
  // Dear hours beside one over the limit must not look like cheap ones.
  assert.ok(light[13] - light[12] < 0.15, `${light[12]} ${light[13]}`);
});
