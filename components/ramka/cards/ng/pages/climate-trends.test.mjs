import { test } from "node:test";
import assert from "node:assert/strict";
import { ctxOf, demoHass, hostOf, ROOMS, tick } from "../widgets/testing/demo.mjs";
import { climateTrends, samples } from "./climate-trends.js";
import { mount as inside } from "../widgets/inside-far.js";

test("the overview includes available humidity and drops unavailable values", () => {
  const ctx = ctxOf(demoHass()), host = hostOf();
  const view = inside(host, ctx, { rooms: ROOMS, showHumidity: true });
  assert.equal(host.shadowRoot.querySelector(".rh").textContent, "39%");
  assert.ok(view.entities.includes("sensor.living_h"));
  view.update(ctxOf(demoHass({ "sensor.living_h": { state: "unknown" } })));
  assert.equal(host.shadowRoot.querySelector(".rh").hidden, true);
  view.destroy();
});

test("the overview and trends round the same half-tenth consistently", () => {
  const ctx = ctxOf(demoHass({ "sensor.living_t": { state: "21.45" } }));
  ctx.config = { climate: { rooms: ROOMS } };
  const host = hostOf(), screen = hostOf();
  const view = inside(host, ctx, { rooms: [ROOMS[0]], showHumidity: true });
  const trends = climateTrends(true).mount(screen, ctx);
  assert.match(host.shadowRoot.querySelector(".hero").textContent, /21[.,]5/);
  assert.match(screen.querySelector(".tr-reading").textContent, /21[.,]5/);
  trends.destroy();
  view.destroy();
});

test("omit invalid and out-of-window values and preserve zeros", () => {
  assert.deepEqual(samples([{ start: 5, mean: null }, { start: 0, mean: 17 },
    { start: 4, mean: 0, min: 0, max: 1 }, { start: 12, mean: 2 }], 1, 10),
    [{ t: 4, v: 0, lo: 0, hi: 1 }]);
});

test("cached paired statistics, room navigation, pressure and dashboard ranges", async () => {
  const calls = [], hass = demoHass({ "sensor.p": { state: "1006", attributes: { unit_of_measurement: "hPa" } } });
  hass.callWS = async q => {
    calls.push(q);
    const start = Date.now() - 600000;
    return { "sensor.living_h": [{ start, mean: 45, min: 40, max: 56 }] };
  };
  const ctx = { ...ctxOf(hass), config: { climate: { rooms: ROOMS, pressure: "sensor.p" } } };
  const host = hostOf(), view = climateTrends(true).mount(host, ctx);
  view.update(ctx);
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].period, "5minute");
  assert.deepEqual(calls[0].statistic_ids.sort(), ["sensor.living_h", "sensor.living_t", "sensor.p"]);
  assert.match(host.querySelector(".tr-pressure").textContent, /1006/);
  assert.match(host.querySelector(".tr-humidity .tr-range").textContent, /56/);
  view.step(1);
  assert.equal(view.view(), 1);
  assert.equal(host.querySelector(".tr-humidity").hidden, true);
  view.destroy();
  const page = climateTrends(false);
  assert.deepEqual(page.switch(ctx).map(x => x.sub), ["day","week","month"]);
  for (const [sub, days] of [["week",7],["month",30]]) {
    const current = page.mount(host, { ...ctx, route: { sub } });
    await tick();
    const q = calls.at(-1);
    assert.equal(q.period, "hour");
    assert.equal((Date.parse(q.end_time) - Date.parse(q.start_time)) / 86400000, days);
    current.destroy();
  }
});
