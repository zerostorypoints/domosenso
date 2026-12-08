// The Air chart keeps drawing its last history while the next one (every 5 minutes) is on its way.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoStates, hostOf, ctxOf, NOW, tick } from "./testing/demo.mjs";
import { clearAirSeries, airSources } from "./air-data.js";
import { MAX_AGE } from "./history.js";
import * as chart from "./air-chart.js";

beforeEach(() => clearAirSeries());

test("a refresh that is pending does not blank the line", async () => {
  let release = null;
  const at = (h) => new Date(2026, 11, 6, h).getTime() / 1000;
  const hass = Object.assign(ctxOf({}).hass ?? {}, {
    language: "en", states: demoStates(),
    callWS: () => (release ? new Promise((r) => { release = () => r({ "sensor.office_co2": [{ s: "700", lu: at(19) }, { s: "900", lu: at(20) }] }); })
      : Promise.resolve({ "sensor.office_co2": [{ s: "700", lu: at(19) }, { s: "900", lu: at(20) }] })),
  });
  const reading = { kind: "co2", entity: "sensor.office_co2", value: 1240, digits: 0, level: "high", name: "CO₂" };
  const ctx = ctxOf(hass);
  let now = NOW;
  const host = hostOf(600, 200);
  const w = chart.mount(host, ctx, { src: airSources({}), reading: () => reading, hours: () => 4, now: () => now });
  await tick(); await tick(); await tick();
  const root = host.shadowRoot;
  assert.ok(root.querySelectorAll("path.ln").length >= 1);
  const lines = root.querySelectorAll("path.ln").length;
  release = () => {};                               // the next request hangs until released
  now = new Date(NOW.getTime() + MAX_AGE + 1000);
  w.update(ctx);
  await tick();
  assert.equal(root.querySelectorAll("path.ln").length, lines, "the previous line stays while the refresh is pending");
});
