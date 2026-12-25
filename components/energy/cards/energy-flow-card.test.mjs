import { test } from "node:test";
import assert from "node:assert/strict";
import { all, HOME, mountCard, power, state, words } from "./testing/home.mjs";
import "./energy-flow-card.js";
import { clearFlow } from "./lib/data.js";

test("the parts of a home with sun and battery", () => {
  const text = words(mountCard("energy-flow-card", HOME));
  for (const t of ["Where the electricity came from", "From the battery", "78", "giving 500 W"]) assert.match(text, new RegExp(t));
});

test("parts limits what is shown, and only what the home has is shown", () => {
  const right = words(mountCard("energy-flow-card", HOME, { config: { parts: ["now", "battery"] } }));
  assert.doesNotMatch(right, /came from/);
  const flat = mountCard("energy-flow-card", { "sensor.energy_home_power": power(350), "sensor.energy_grid_power": power(350, "sensor.grid") });
  assert.doesNotMatch(words(flat), /battery/i);
  assert.match(words(flat), /From the grid/);
});

test("the day's counters are shown when there are some", () => {
  assert.doesNotMatch(words(mountCard("energy-flow-card", HOME)), /Bought/);
  assert.match(words(mountCard("energy-flow-card", { ...HOME, "sensor.energy_bought_today": state(1.4, { unit_of_measurement: "kWh" }) })), /Bought 1\.4/);
});

test("hours 168 asks for hourly statistics, 24 for five minutes", async () => {
  for (const [hours, period] of [[168, "hour"], [24, "5minute"]]) {
    clearFlow();
    const calls = [];
    mountCard("energy-flow-card", HOME, { config: { hours, parts: ["chart"] }, callWS: async (m) => { calls.push(m); return {}; } });
    await new Promise((r) => setTimeout(r));
    assert.equal(calls[0].period, period);
  }
});

test("a config it does not know is refused", () => {
  for (const config of [{ hours: 12 }, { parts: ["chart", "cost"] }, { parts: [] }, { parts: "chart" }]) {
    assert.throws(() => document.createElement("energy-flow-card").setConfig(config), /energy-flow-card/);
  }
});

test("missing entities give the empty line; entities that come later replace it", () => {
  const card = mountCard("energy-flow-card", {});
  assert.match(words(card), /No readings yet/);
  card.hass = { ...card._hass, states: HOME };
  assert.match(words(card), /From the battery/);
});

test("a card taken out and put back shows again", () => {
  const card = mountCard("energy-flow-card", HOME);
  card.remove();
  document.body.append(card);
  assert.equal(all(card, "[data-source]").length > 0, true);
});
