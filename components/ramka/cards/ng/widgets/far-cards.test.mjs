// The overview's cards across the room (v14 O2): Inside with today's range and curve, Air in the
// Dashboard Home's pattern (one value, its unit, a calm sparkline), with several rooms the worst.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, tick, NOW, ROOMS, LIMITS } from "./testing/demo.mjs";
import { cssOf } from "./base.js";
import { clearHistory } from "./history.js";
import * as insideFar from "./inside-far.js";
import * as airFar from "./air-far.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });

test("Inside (O2): the rooms' mean large, today's range as its note, the day's curve soft along the foot", async () => {
  clearHistory();
  const host = hostOf();
  const w = insideFar.mount(host, ctxOf(demoHass()), { rooms: ROOMS, now: () => NOW });
  assert.equal(host.dataset.go, "climate");
  assert.equal(host.dataset.far, "");
  assert.match(text(host), /^Inside 21\.[45]°$/);
  assert.match(host.style.getPropertyValue("--glow"), /var\(--temp-/);
  await tick(); await tick();
  assert.match(host.shadowRoot.querySelector("[data-note]").textContent, /^\d+\.\d–\d+\.\d° today$/);
  assert.match(host.shadowRoot.querySelector("svg.crv path.ln").getAttribute("d"), /^M/);
  assert.deepEqual(w.entities, ROOMS.map((r) => r.temperature));
  const css = cssOf(host.shadowRoot);
  assert.match(css, /:host\(\[data-far\]\) \{[^}]*container-type: size/);
  assert.match(css, /\.hero \{[^}]*font-size: min\(var\(--v-in-far\)/);
  w.destroy();
});

test("Air (O2), one room: exactly the Home card: title and status, one value with ppm CO₂, the sparkline with the limit dashed and a dot at now", async () => {
  clearHistory();
  const host = hostOf(600, 58);
  const one = [ROOMS[0]];
  const w = airFar.mount(host, ctxOf(demoHass()), { rooms: one, limits: LIMITS, now: () => NOW });
  assert.equal(host.dataset.go, "air");
  assert.equal(host.dataset.far, "");
  assert.equal(text(host), "Air 642 ppm CO₂", "good goes without saying");
  await tick(); await tick();
  const svg = host.shadowRoot.querySelector("svg.spark");
  assert.ok(svg.querySelector("line[stroke-dasharray]"), "the limit dashed");
  assert.ok(svg.querySelector("circle"), "a dot at now");
  assert.ok(svg.querySelector("path[fill^='url(']"), "a soft fill");
  assert.deepEqual(w.entities, ["sensor.living_co2", LIMITS.raised, LIMITS.high]);
  w.destroy();
});

test("Air (O2), several rooms: the worst room's value with its name in the note, the range across the rooms, its sparkline", async () => {
  clearHistory();
  const calls = [];
  const host = hostOf(600, 58);
  const w = airFar.mount(host, ctxOf(demoHass({}, { calls })), { rooms: ROOMS, limits: LIMITS, now: () => NOW });
  const q = (s) => host.shadowRoot.querySelector(s);
  assert.equal(q("[data-note]").textContent, "Office", "past the high limit only the room: the coral says high");
  assert.equal(q("[data-range]").textContent, "642–1240 ppm");
  assert.equal(q(".score b").textContent, "1240");
  assert.ok(q(".score").classList.contains("high"), "above the high limit: coral");
  await tick(); await tick();
  assert.ok(q("svg.spark path"));
  assert.deepEqual(calls.find((c) => c.type === "recorder/statistics_during_period").statistic_ids, ["sensor.office_co2"]);
  // The worst room changes: the headline follows.
  w.update(ctxOf(demoHass({ "sensor.office_co2": st("600"), "sensor.bed_co2": st("930") })));
  assert.equal(q("[data-note]").textContent, "Bedroom", "no status word: the colour says it, the room is named");
  assert.equal(q("[data-range]").textContent, "600–930 ppm");
  assert.deepEqual(w.entities, ["sensor.living_co2", "sensor.bed_co2", "sensor.office_co2", LIMITS.raised, LIMITS.high]);
  w.destroy();
});

test("Air overview keeps the hourly trace without a live value or dot during a brief loss", async () => {
  clearHistory();
  const host = hostOf(600, 58), hass = demoHass(), ctx = ctxOf(hass);
  const w = airFar.mount(host, ctx, { rooms: [ROOMS[0]], limits: LIMITS, now: () => NOW });
  const q = s => host.shadowRoot.querySelector(s);
  for (const state of ["642", "unknown", "642"]) {
    hass.states[ROOMS[0].co2] = st(state);
    w.update(ctx);
    await tick(); await tick();
    assert.ok(q("svg.spark path.ln"), state);
    assert.equal(!!q("svg.spark circle"), state !== "unknown");
    assert.equal(q(".score b").textContent.includes("642"), state !== "unknown");
  }
  delete hass.states[ROOMS[0].co2];
  w.update(ctx);
  await tick();
  assert.equal(q("svg.spark path.ln"), null, "lost access still clears the curve");
  w.destroy();
});
