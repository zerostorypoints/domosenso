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
    const q = calls.at(-2);
    assert.deepEqual(calls.at(-1).entity_ids, q.statistic_ids);
    assert.equal(q.period, "hour");
    assert.equal((Date.parse(q.end_time) - Date.parse(q.start_time)) / 86400000, days);
    current.destroy();
  }
});

test("paired temperature and humidity keep both sides of a loss and retry a failed refresh", async t => {
  const now = Date.UTC(2026, 11, 6, 20);
  t.mock.timers.enable({ apis:["Date"], now });
  const hass = demoHass();
  let calls = 0;
  hass.callWS = async q => {
    if (++calls === 2) throw Error("offline");
    return Object.fromEntries(q.statistic_ids.map(id => [id, [60,55,10,5].map(m =>
      ({ start:now-m*60000, mean:20+m/10 }))]));
  };
  const ctx = { ...ctxOf(hass), config: { climate: { rooms: ROOMS } } };
  const host = hostOf(), view = climateTrends(true).mount(host, ctx);
  for (const [elapsed, expected] of [[0,1],[300000,2],[329999,2],[330000,3]]) {
    t.mock.timers.setTime(now + elapsed);
    view.update(ctx);
    await tick();
    assert.equal(calls, expected);
    for (const kind of ["temperature","humidity"]) {
      const lines = host.querySelectorAll(".tr-" + kind + ' path[stroke="var(--ink)"]');
      assert.ok(lines.length >= 2);
      assert.match(lines[0].getAttribute("d"), /L/);
      assert.match(lines[1].getAttribute("d"), /L/);
    }
  }
  view.destroy();
});

test("paired hourly curves resume outside a 10:50–11:20 outage even when the 11:00 mean exists", async t => {
  const now = Date.UTC(2026, 11, 6, 13);
  t.mock.timers.enable({ apis:["Date"], now });
  const hass = demoHass();
  hass.callWS = async q => Object.fromEntries((q.statistic_ids ?? q.entity_ids).map(id => [id, q.period
    ? [4,3,2,1].map(n => ({ start:now-n*3600000, mean:24-n }))
    : [{ s:"unavailable", lu:now/1000-130*60 }, { s:"24", lu:now/1000-100*60 }]]));
  const ctx = { ...ctxOf(hass), config: { climate: { rooms: ROOMS } }, route: { sub:"week" } };
  const host = hostOf(), view = climateTrends(false).mount(host, ctx);
  await tick();
  for (const kind of ["temperature","humidity"]) {
    const lines = host.querySelectorAll(".tr-" + kind + ' path[stroke="var(--ink)"]');
    assert.equal(lines.length, 2);
    // The four-hour axis starts at 09:00. Recovery is 140 minutes into it.
    const resumed = lines[1].getAttribute("d");
    assert.ok(parseFloat(resumed.slice(1)) >= 583.33, resumed);
    assert.match(resumed, /L750\.00 /, "keep both recovered hours");
  }
  view.destroy();
});

test("weekly temperature and humidity split at a recorded loss inside complete hourly statistics", async () => {
  const hass = demoHass();
  const hour = 3600000, end = Math.floor(Date.now()/hour)*hour;
  hass.callWS = async q => Object.fromEntries((q.statistic_ids ?? q.entity_ids).map(id => [id, q.period
    ? [4,3,2,1].map(n => ({ start:end-n*hour, mean:24-n }))
    : [{ s:"unavailable", lu:(end-2*hour)/1000 }, { s:"24", lu:(end-2*hour)/1000+44*60 }]]));
  const ctx = { ...ctxOf(hass), config: { climate: { rooms: ROOMS } }, route: { sub:"week" } };
  const host = hostOf(), view = climateTrends(false).mount(host, ctx);
  await tick();
  for (const kind of ["temperature","humidity"]) {
    assert.equal(host.querySelectorAll(".tr-" + kind + ' path[stroke="var(--ink)"]').length, 2);
  }
  view.destroy();
});
