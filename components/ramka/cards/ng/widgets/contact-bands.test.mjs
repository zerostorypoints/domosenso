import { test } from "node:test";
import assert from "node:assert/strict";
import { ctxOf, demoHass, hostOf, NOW, ROOMS, tick } from "./testing/demo.mjs";
import { AMBIENT_AIR } from "../pages/ambient-air.js";
import { climateTrends } from "../pages/climate-trends.js";
import { drawBands } from "./contact-bands.js";

const contact = "binary_sensor.window";
const pairs = ["sensor.living_t", "sensor.living_h"].map(measurement => ({
  measurement, label: "Patio", display: "bands",
  rules: [{ state: "open", when: { [contact]: ["on"] } }, { state: "closed", when: { [contact]: ["off"] } }],
}));
const fixture = (end = Date.now()) => {
  const start = end - 1000000, calls = [];
  const hass = demoHass({ [contact]: { state: "off", attributes: { device_class: "window" },
    last_changed: new Date(end - 100000).toISOString() } });
  hass.language = "pl";
  hass.callWS = async q => {
    if (q.type === "recorder/statistics_during_period")
      return Object.fromEntries(q.statistic_ids.map(k => [k, [{ start, mean: 22 }]]));
    calls.push(q);
    return { [contact]: ["on", "unavailable", "off", "on", "off"].map((s, i) => ({
      s, lu: (start + [-50, 200, 400, 800, 900][i] * 1000) / 1000,
    })) };
  };
  return { ctx: { ...ctxOf(hass), config: { climate: { rooms: ROOMS, trend_events: pairs } } }, end, start, calls };
};

test("clip to the same axis, leave outages blank and load only the contact once", async () => {
  const { ctx, start, end, calls } = fixture();
  ctx.hass.states[contact].attributes.device_class = "door";
  const svg = hostOf(), label = hostOf();
  drawBands(svg, label, ctx, pairs, pairs[0].measurement, start, end, 1);
  await tick();
  const bars = [...svg.querySelectorAll("rect")];
  assert.deepEqual(bars.map(r => [parseFloat(r.getAttribute("x")), Math.round(parseFloat(r.getAttribute("width")))]), [[0, 20], [80, 10]]);
  assert.equal(label.textContent, "Patio otwarte");
  assert.deepEqual(calls[0].entity_ids, [contact]);
  ctx.hass.states[contact] = {state: "unavailable", last_changed: new Date(end).toISOString()};
  drawBands(hostOf(), hostOf(), ctx, pairs, pairs[0].measurement, start, end, 1);
  await tick();
  assert.equal(calls.length, 2);
});

for (const ambient of [true, false]) test("climate limits bands to paired readings, ambient=" + ambient, async () => {
  const { ctx, calls } = fixture();
  const host = hostOf(), view = climateTrends(ambient).mount(host, ctx);
  await tick();
  assert.ok(view.entities.includes(contact));
  assert.equal(calls.length, 1);
  for (const kind of ["temperature", "humidity"]) {
    const tile = host.querySelector(".tr-" + kind);
    assert.equal(tile.querySelectorAll("svg rect").length, 2);
    // The last sample is over two five-minute intervals away from the live value.
    assert.equal(tile.querySelectorAll('path[stroke="var(--ink)"]').length, 2);
    assert.equal(tile.querySelector(".tr-event").textContent, "Okresy otwarcia okna");
  }
  assert.equal(host.querySelectorAll(".tr-pressure svg rect").length, 0);
  view.step(1);
  await tick();
  assert.equal(host.querySelectorAll(".tr-pair svg rect").length, 0);
  assert.equal(host.querySelector(".tr-event").textContent, "");
  view.destroy();
});

test("Ambient Air describes past window openings without joining the CO₂ curve across an outage", async () => {
  const { ctx } = fixture(NOW.getTime());
  const room = ROOMS[0], history = ctx.hass.callWS;
  ctx.now = () => NOW;
  ctx.config = { rooms: [room], air: { trend_events: [{ ...pairs[0], measurement: room.co2 }] } };
  const hour = 3600000, end = Math.floor(NOW.getTime() / hour) * hour;
  ctx.hass.callWS = async q => {
    if (q.entity_ids?.includes(contact)) return history(q);
    if (q.statistic_ids) return { [room.co2]: [4, 3, 2, 1].map(n => ({ start: end - n * hour, mean: 700 + n })) };
    return { [room.co2]: [{ s: "unavailable", lu: (end - 2 * hour) / 1000 },
      { s: "700", lu: (end - 2 * hour) / 1000 + 44 * 60 }] };
  };
  const host = hostOf(), view = AMBIENT_AIR.mount(host, ctx);
  await tick();
  const tile = host.querySelector(".asa-main");
  assert.equal(tile.querySelectorAll("svg.crv > rect").length, 2);
  for (const path of [".ln", ".ar"]) assert.equal(tile.querySelector(path).getAttribute("d").match(/M/g).length, 2);
  assert.equal(tile.querySelector(".h").textContent, "Okresy otwarcia okna");
  view.destroy();
});

test("a late contact response cannot mark the next tile", async () => {
  const {ctx,start,end} = fixture(), svg = hostOf(), label = hostOf();
  drawBands(svg, label, ctx, pairs, pairs[0].measurement, start, end, 1);
  drawBands(svg, label, ctx, pairs, "sensor.other", start, end, 1);
  await tick();
  assert.equal(svg.querySelector("rect"), null);
  assert.equal(label.textContent, "");
});

test("failed contact history retries even when the last plotted reading is fixed", async () => {
  const { ctx, start, end } = fixture();
  let now = end, calls = 0;
  ctx.now = () => new Date(now);
  ctx.hass.callWS = async () => { calls++; throw Error("offline"); };
  for (const delay of [0, 29999, 30000]) {
    now = end + delay;
    drawBands(hostOf(), hostOf(), ctx, pairs, pairs[0].measurement, start, end, 1);
    await tick();
    assert.equal(calls, delay < 30000 ? 1 : 2);
  }
});

test("an earlier Air endpoint cannot hide a later window closure on Climate", async () => {
  const {ctx, start, end} = fixture();
  ctx.now = () => new Date(end);
  ctx.hass.callWS = async q => ({ [contact]: [
    {s:"on",lu:start/1000}, {s:"off",lu:(end-100000)/1000},
  ].filter(row => row.lu*1000 <= Date.parse(q.end_time)) });
  for (const until of [end-200000,end]) {
    const svg = hostOf();
    drawBands(svg, hostOf(), ctx, pairs, pairs[0].measurement, start, until, 1);
    await tick();
    assert.equal(parseFloat(svg.querySelector("rect").getAttribute("width")), until === end ? 90 : 100);
  }
});
