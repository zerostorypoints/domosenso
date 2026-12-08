import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, NOW, HOURLY, DAILY } from "./testing/demo.mjs";
import { mount } from "./outside-card.js";

test("outside card shows the value, the condition, tomorrow and five coming hours", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass({}, { forecasts: { hourly: HOURLY, daily: DAILY } })), { weather: "weather.home", now: () => NOW });
  assert.match(text(host), /^Outside from the weather service −0.3° Fog, tomorrow 2°/);
  const hours = [...host.shadowRoot.querySelectorAll(".hours > div")].map((d) => d.textContent);
  assert.deepEqual(hours, ["22:00−1°", "01:00−4°", "04:00−3°", "07:00−2°", "10:00−1°"]);
  assert.deepEqual(w.entities, ["weather.home"]);
  w.destroy();
});

test("outside widget shows dash for unavailable", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass({ "weather.home": { state: "unavailable", attributes: {} } })), { weather: "weather.home", now: () => NOW });
  assert.match(text(host), /Outside from the weather service —/);
});
