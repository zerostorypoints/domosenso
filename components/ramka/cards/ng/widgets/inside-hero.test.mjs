import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, tick, ROOMS, NOW, HOURLY, DAILY } from "./testing/demo.mjs";
import { mount, farFit, SPARK_MIN } from "./inside-hero.js";
import { cssOf } from "./base.js";
import { clearHistory } from "./history.js";

beforeEach(() => clearHistory());
const far = { rooms: ROOMS, weather: "weather.home", now: () => NOW };

test("inside hero shows the rooms' mean, the outside and tomorrow", async () => {
  const calls = [];
  const host = hostOf(400, 120);
  const w = mount(host, ctxOf(demoHass({}, { calls, forecasts: { daily: DAILY } })), far);
  assert.equal(host.shadowRoot.querySelector(".fbig").textContent, "21.4°");
  assert.match(text(host), /Inside/);
  assert.match(text(host), /Outside −0.3° Fog, tomorrow 2°/);
  assert.match(text(host), /average of 4 rooms, the last 24 hours/);
  assert.equal(host.dataset.go, "climate");
  assert.deepEqual(w.entities, ["sensor.living_t", "sensor.bed_t", "sensor.office_t", "sensor.hall_t", "weather.home"]);
  await tick();
  const stats = calls.find((c) => c.type === "recorder/statistics_during_period");
  assert.deepEqual(stats.statistic_ids, ["sensor.bed_t", "sensor.hall_t", "sensor.living_t", "sensor.office_t"]);
  assert.equal(stats.period, "hour");
  w.destroy();
});

test("inside hero uses --v-hero", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), far);
  assert.match(cssOf(host.shadowRoot), /\.fbig \{[^}]*font-size: var\(--v-hero\)/);
});

test("the 24 h line is drawn at the SVG's pixel size", async () => {
  const host = hostOf(412, 96);
  mount(host, ctxOf(demoHass()), far);
  await tick();
  const svg = host.shadowRoot.querySelector("svg.spark");
  assert.equal(svg.getAttribute("viewBox"), "0 0 412 96");
  assert.ok(svg.querySelector("path[stroke='var(--s1)']"));
});

test("statistics are read at most every 5 minutes", async () => {
  const calls = [];
  const hass = demoHass({}, { calls });
  const host = hostOf();
  const w = mount(host, ctxOf(hass), far);
  await tick();
  w.update(ctxOf(hass));
  w.update(ctxOf(hass));
  await tick();
  assert.equal(calls.filter((c) => c.type === "recorder/statistics_during_period").length, 1);
});

test("inside widget shows dash for unavailable", () => {
  const gone = { state: "unavailable", attributes: {} };
  const host = hostOf();
  mount(host, ctxOf(demoHass({ "sensor.living_t": gone, "sensor.bed_t": gone, "sensor.office_t": gone, "sensor.hall_t": gone, "weather.home": gone })), far);
  assert.equal(host.shadowRoot.querySelector(".fbig").textContent, "—");
  assert.match(text(host), /Outside —/);
});

test("near the sofa it is the room: value, humidity, today's range, outside", async () => {
  const host = hostOf(500, 200);
  const w = mount(host, ctxOf(demoHass()), { ...far, room: "living" });
  assert.equal(host.shadowRoot.querySelector(".fbig").textContent, "22.0°");
  assert.match(text(host), /Climate comfortable, the last 24 hours/);
  assert.match(text(host), /Humidity 39 %/);
  assert.match(text(host), /Outside −0.3°/);
  await tick();
  assert.match(text(host), /Today 20.5–22.0°/);
  assert.ok(host.shadowRoot.querySelector("svg.chart path.ln"));
  assert.match(text(host), /now/);
  assert.deepEqual(w.entities, ["sensor.living_t", "sensor.living_h", "weather.home"]);
});

test("the forecast subscription ends with the widget", () => {
  const calls = [];
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass({}, { calls, forecasts: { daily: DAILY, hourly: HOURLY } })), far);
  w.destroy();
  return tick().then(() => assert.ok(calls.some((c) => c.unsubscribed === "daily")));
});

test("inside across the room (far): title only, the far hero and outside sizes", () => {
  const host = hostOf(400, 120);
  mount(host, ctxOf(demoHass({}, { forecasts: { daily: DAILY } })), { ...far, far: true });
  assert.equal(host.dataset.far, "");
  assert.equal(host.shadowRoot.querySelector("[data-note]").textContent, "");
  assert.match(text(host), /Outside −0.3° Fog tomorrow 2°/);
});

test("across the room: the condition alone on its line, tomorrow on its own", () => {
  const host = hostOf(400, 120);
  mount(host, ctxOf(demoHass({ "weather.home": { state: "partlycloudy", attributes: { temperature: 3.1 } } }, { forecasts: { daily: DAILY } })), { ...far, far: true });
  const q = (s) => host.shadowRoot.querySelector(s);
  assert.equal(q("[data-wx]").textContent, "Partly cloudy");
  assert.equal(q("[data-tm]").textContent, "tomorrow 2°");
});

test("across the room the hero, the degree and the outside are sized by the card (container query units)", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), { ...far, far: true });
  const css = cssOf(host.shadowRoot);
  assert.match(css, /:host\(\[data-far\]\) \{[^}]*container-type: size/);
  assert.match(css, /:host\(\[data-far\]\) \.fbig \{[^}]*font-size: min\(var\(--v-hero-far\), [^}]*cqh[^}]*cqw/);
  assert.match(css, /:host\(\[data-far\]\) \.fout b \{[^}]*font-size: min\(var\(--v-out-far\), [^}]*cqh/);
  assert.match(css, /:host\(\[data-far\]\) \.fout em \{[^}]*white-space: nowrap/);
});

test("the fit rule: tomorrow only when the outside block still fits; the 24 h line only from its minimum", () => {
  assert.deepEqual(farFit({ room: 166, outside: 130, tomorrow: 28, spark: 36 }), { tomorrow: true, spark: true });
  assert.deepEqual(farFit({ room: 140, outside: 130, tomorrow: 28, spark: 30 }), { tomorrow: false, spark: true });
  assert.deepEqual(farFit({ room: 140, outside: 112, tomorrow: 28, spark: SPARK_MIN - 1 }), { tomorrow: true, spark: false });
  assert.equal(SPARK_MIN, 24);
});

test("without a layout (no size yet) everything stays shown", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass({}, { forecasts: { daily: DAILY } })), { ...far, far: true });
  assert.equal(host.shadowRoot.querySelector("svg.spark").hasAttribute("hidden"), false);
  assert.equal(host.shadowRoot.querySelector("[data-tm]").hasAttribute("hidden"), false);
});
