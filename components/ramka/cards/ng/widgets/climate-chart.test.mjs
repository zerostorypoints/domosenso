import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, tick, NOW } from "./testing/demo.mjs";
import { mount, ticks, tickCount, curve } from "./climate-chart.js";
import { clearWeek } from "./climate-data.js";
import { MAX_AGE } from "./history.js";

beforeEach(() => clearWeek());
const ROOMS = [
  { name: "Living room", temperature: "sensor.living_t", color: "var(--s1)" },
  { name: "Bedroom", temperature: "sensor.bed_t", color: "var(--s2)" },
];
const OUT = { temperature: "sensor.out_t" };
const states = { "sensor.out_t": { state: "-0.3", attributes: {} } };

// A week of hourly statistics for every asked id.
function weekHass(calls, over = {}) {
  const hass = demoHass({ ...states, ...over }, { calls });
  hass.callWS = (req) => {
    calls.push(req);
    const out = {};
    for (const id of req.statistic_ids) {
      const b = id === "sensor.out_t" ? 1 : 21;
      out[id] = Array.from({ length: 168 }, (_, i) => ({ start: NOW.getTime() - (168 - i) * 3600e3, mean: b + Math.sin(i / 4), min: b - 1, max: b + 1 }));
    }
    return Promise.resolve(out);
  };
  return hass;
}
const ctxWith = (hass, sub) => Object.assign(ctxOf(hass), { route: { page: "climate", sub } });
const opts = { rooms: ROOMS, outside: OUT, now: () => NOW };

test("the chart draws the rooms and the outside band at the SVG's pixel size", async () => {
  const calls = [];
  const host = hostOf(700, 360);
  const w = mount(host, ctxWith(weekHass(calls)), opts);
  await tick();
  const svg = host.shadowRoot.querySelector("svg");
  assert.equal(svg.getAttribute("viewBox"), "0 0 700 360");
  const strokes = [...svg.querySelectorAll("path.ln")].map((p) => p.getAttribute("stroke"));
  assert.deepEqual(strokes, ["var(--out)", "var(--s2)", "var(--s1)"]);
  assert.match(text(host), /Temperature last 24 hours Living room Bedroom Outside, below/);
  assert.match(text(host), /now/);
  assert.deepEqual(w.entities, ["sensor.living_t", "sensor.bed_t", "sensor.out_t"]);
  w.destroy();
});

test("7 days names the days; the switch slices the same week without asking again", async () => {
  const calls = [];
  const hass = weekHass(calls);
  const host = hostOf(700, 360);
  const w = mount(host, ctxWith(hass), opts);
  await tick();
  w.update(ctxWith(hass, "week"));
  await tick();
  assert.match(text(host), /last 7 days/);
  assert.match(text(host), /Sun/);
  assert.equal(host.shadowRoot.querySelector("svg").getAttribute("aria-label"), "Room temperatures over the last 7 days");
  w.update(ctxWith(hass, "day"));
  await tick();
  assert.equal(calls.filter((c) => c.type === "recorder/statistics_during_period").length, 1);
});

test("fetch at most once per 5 min per series set, never on every hass update", async () => {
  const calls = [];
  const hass = weekHass(calls);
  let now = NOW.getTime();
  const host = hostOf(700, 360);
  const w = mount(host, ctxWith(hass), { ...opts, now: () => new Date(now) });
  for (let i = 0; i < 20; i++) { now += 10000; w.update(ctxWith(hass, i % 2 ? "week" : "day")); }
  await tick();
  const stats = () => calls.filter((c) => c.type === "recorder/statistics_during_period").length;
  assert.equal(stats(), 1);
  now = NOW.getTime() + MAX_AGE;
  w.update(ctxWith(hass));
  assert.equal(stats(), 2);
});

test("without an outside sensor there is no band and no outside legend", async () => {
  const host = hostOf(700, 360);
  mount(host, ctxWith(weekHass([])), { rooms: ROOMS, now: () => NOW });
  await tick();
  assert.doesNotMatch(text(host), /Outside/);
  assert.equal(host.shadowRoot.querySelectorAll("path.ln").length, 2);
});

test("ticks fall on a nice step; a gap breaks the curve", () => {
  assert.deepEqual(ticks(18.6, 23.9), { step: 2, ticks: [20, 22] });
  assert.deepEqual(ticks(-6, 10).ticks, [-5, 0, 5, 10]);
  assert.equal(curve([[0, 0], [10, 1], [100, 2], [110, 3]], 20).split("M").length - 1, 2);
});

test("a short band holds fewer ticks: its labels never crowd", () => {
  assert.equal(tickCount(40), 1);
  assert.equal(tickCount(72), 2);
  assert.equal(tickCount(300), 3);
  // A short outside band of 6° (the live page's 2–6°): two labels, not four.
  assert.ok(ticks(1.4, 7, tickCount(60)).ticks.length <= 2);
});
