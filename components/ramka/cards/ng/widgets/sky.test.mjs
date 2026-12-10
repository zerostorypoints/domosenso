import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, NOW, DAILY } from "./testing/demo.mjs";
import { mount, skyKind, skyOf, SKIES, outsideNow, todayLowHigh } from "./sky.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });

test("the sky follows the condition and the time of day", () => {
  assert.equal(skyKind("sunny", {}), "clear-day");
  assert.equal(skyKind("clear-night", { night: true }), "clear-night");
  assert.equal(skyKind("cloudy", { night: true }), "cloudy-night");
  assert.equal(skyKind("partlycloudy", {}), "cloudy-day");
  assert.equal(skyKind("pouring", {}), "rain");
  assert.equal(skyKind("lightning-rainy", { night: true }), "rain");
  assert.equal(skyKind("snowy-rainy", {}), "snow");
  assert.equal(skyKind("fog", {}), "fog");
  assert.equal(skyKind("sunny", { dusk: true }), "dusk");
  assert.equal(skyKind("rainy", { dusk: true }), "rain");
  assert.equal(skyKind(null, {}), "cloudy-day");
  for (const k of SKIES) assert.match(k, /^[a-z-]+$/);
});

test("night and dusk: the sun when Home Assistant has it, else the hour", () => {
  const at = (h) => () => new Date(2026, 11, 6, h);
  const ctx = (over) => ({ ...ctxOf(demoHass(over)), now: at(21) });
  assert.equal(skyOf(ctx({}), "cloudy"), "cloudy-night");
  assert.equal(skyOf({ ...ctxOf(demoHass()), now: at(12) }, "cloudy"), "cloudy-day");
  assert.equal(skyOf(ctx({ "sun.sun": st("above_horizon", { elevation: 30 }) }), "sunny"), "clear-day");
  assert.equal(skyOf(ctx({ "sun.sun": st("above_horizon", { elevation: 3 }) }), "sunny"), "dusk");
  assert.equal(skyOf(ctx({ "sun.sun": st("below_horizon", { elevation: -20 }) }), "sunny"), "clear-night");
});

test("the outside now: its sensor, else the weather's temperature; the condition in words", () => {
  const c = { ...ctxOf(demoHass({ "sensor.out_t": st("-3.4") })), config: { weather: "weather.home", climate: { outside: { temperature: "sensor.out_t" } } } };
  assert.deepEqual(outsideNow(c), { t: -3.4, condition: "Fog", state: "fog", has: true });
  const w = { ...ctxOf(demoHass()), config: { weather: "weather.home" } };
  assert.equal(outsideNow(w).t, -0.3);
  assert.equal(outsideNow({ ...ctxOf(demoHass()), config: {} }).has, false);
});

test("today's low and high from the daily forecast", () => {
  assert.deepEqual(todayLowHigh([{ datetime: new Date(2026, 11, 6, 12).toISOString(), temperature: 2, templow: -5 }], NOW), [-5, 2]);
  assert.equal(todayLowHigh(DAILY, NOW), null, "no low: no range");
  assert.equal(todayLowHigh(null, NOW), null);
});

test("the Outside card on its sky: the value, the condition and tomorrow; a tap opens Climate", () => {
  const host = hostOf();
  const c = { ...ctxOf(demoHass({}, { forecasts: { daily: DAILY } })), config: { weather: "weather.home" }, now: () => NOW };
  const w = mount(host, c, { weather: "weather.home", far: true, now: () => NOW });
  assert.equal(text(host), "Outside −0.3° Fog Tomorrow 2°");
  assert.equal(host.dataset.go, "climate");
  assert.equal(host.dataset.far, "");
  assert.equal(host.dataset.sky, "fog");
  assert.ok(host.shadowRoot.querySelector("svg.i"), "the condition's icon");
  assert.deepEqual(w.entities, ["weather.home", "sun.sun"]);
  w.destroy();
});
