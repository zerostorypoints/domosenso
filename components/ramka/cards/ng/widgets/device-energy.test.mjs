import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { clearRuns } from "./appliance-run.js";
import { deviceOf } from "./device-aspects.js";
import { energy } from "./device-energy.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const T = Date.now(), iso = (min) => new Date(T + min * 60000).toISOString();
const settle = () => new Promise((r) => setTimeout(r, 5));
const counted = (...v) => v.map((x, i) => ({ s: String(x), lu: T / 1000 - 3600 + i * 60 }));
function ctxOf(state, over = {}, rows = counted(10, 10.6)) {
  const asked = [], states = { "sensor.appliances_d": st(state, { component: "appliances", id: "d", kind: "dishwasher", order: 0, controls: {}, readings: { energy: "sensor.kwh", power: "sensor.w", voltage: "sensor.v" }, ...over }), "sensor.kwh": st(12, { unit_of_measurement: "kWh" }), "sensor.w": st(5, { unit_of_measurement: "W" }), "sensor.v": st(230) };
  return { asked, hass: { states, connection: {}, callWS: async (m) => { asked.push(m); return { "sensor.kwh": rows }; } }, config: { screen: { id: "w" } }, lang: "en", t: (k) => k,
    state: (id) => ({ available: id in states && states[id].state !== "unavailable", value: states[id]?.state, attrs: states[id]?.attributes ?? {} }) };
}
beforeEach(() => clearRuns());

test("not there before the card of energy is; it says when it comes", async () => {
  const ctx = ctxOf("ready"), d = deviceOf(ctx, { machine: "d" });
  let came = 0;
  energy.ready(() => { came++; });
  energy.ready(() => { came += 10; })();                           // a window that closed before
  assert.equal(energy.there(ctx, d), false);
  customElements.define("energy-device-card", class extends HTMLElement { setConfig(c) { this.config = c; } });
  await settle();
  assert.deepEqual([came, energy.there(ctx, d), energy.there(ctx, { ...d, stat: null, rate: null })], [1, true, false]);
  assert.deepEqual(energy.entities(ctx, d), ["sensor.w", "sensor.kwh", "sensor.v"]);
});
async function show(t, ctx) {
  const host = document.createElement("div"); document.body.append(host);
  let c = ctx;
  const handle = energy.mount(host, ctx, () => deviceOf(c, { machine: "d" }));
  t.after(() => { handle.destroy(); host.remove(); });
  await settle(); await settle();
  return { card: host.querySelector("energy-device-card"), put: async (next) => { c = next; handle.update(next); await settle(); } };
}
test("the card stands at once, so the window has its height from the first moment", (t) => {
  window.loadCardHelpers = () => new Promise(() => {});            // as in Home Assistant, where they take a moment
  t.after(() => { delete window.loadCardHelpers; });
  const host = document.createElement("div"), ctx = ctxOf("ready"), handle = energy.mount(host, ctx, () => deviceOf(ctx, { machine: "d" }));
  t.after(() => handle.destroy());
  assert.ok(host.querySelector("energy-device-card"));
});
test("a card that fails leaves a word and the window goes on", async (t) => {
  const v = await show(t, ctxOf("ready"));
  Object.defineProperty(v.card, "hass", { set() { throw new Error("no"); } });
  await v.put(ctxOf("off"));
  assert.equal(v.card.isConnected, false);
});
test("the card gets the meters, every hass and this run", async (t) => {
  const v = await show(t, ctxOf("running", { since: iso(-60) }));
  assert.deepEqual([v.card.config.stat, v.card.config.rate, v.card.config.voltage, v.card.config.current], ["sensor.kwh", "sensor.w", "sensor.v", undefined]);
  assert.equal(v.card.run.label, "ng.device.run.this.dishwasher");
  assert.ok(Math.abs(v.card.run.kwh - .6) < 1e-9);
  const next = ctxOf("running", { since: iso(-60) });
  await v.put(next);
  assert.equal(v.card.hass, next.hass);
});
test("this run comes with its cost where the device has one", async (t) => {
  const K = "sensor.energy_meter_device_d_energy", C = "sensor.energy_meter_device_d_cost", ctx = ctxOf("running", { since: iso(-60), readings: { energy: K, power: "sensor.w" } });
  Object.assign(ctx.hass.states, { [K]: st(12, { unit_of_measurement: "kWh" }), [C]: st(3, { unit_of_measurement: "PLN" }) });
  ctx.hass.callWS = async () => ({ [K]: counted(10, 10.6), [C]: counted(3, 3.31) });
  const { run } = (await show(t, ctx)).card;
  assert.ok(Math.abs(run.kwh - .6) < 1e-9 && Math.abs(run.cost - .31) < 1e-9);
});
test("the card is told the device's full power where it is known", async (t) => {
  const told = async (over) => { const { max, typical } = (await show(t, ctxOf("running", over))).card.config; return [max, typical]; };
  assert.deepEqual(await told({ power_max: 2200 }), [2200, undefined]);
  assert.deepEqual(await told({ power_max: 2200, power_typical: true }), [2200, true]);
  assert.equal("max" in (await show(t, ctxOf("running"))).card.config, false);
});
test("a run that ended stays the last one, also after the door was opened or the machine switched off", async (t) => {
  const last = { since: iso(-60), finished: iso(-10) };
  const v = await show(t, ctxOf("done", { since: last.since, finished: last.finished, last_run: last }));
  assert.equal(v.card.run.label, "ng.device.run.last.dishwasher");
  for (const state of ["ready", "off", "offline"]) {
    clearRuns();
    const ctx = ctxOf(state, { finished: last.finished, last_run: last });
    await v.put(ctx);
    assert.equal(v.card.run.label, "ng.device.run.last.dishwasher", state);
    assert.deepEqual([ctx.asked[0].start_time, ctx.asked[0].end_time], [last.since, last.finished]);
  }
});
test("no run, or one whose readings are gone, is no figure", async (t) => {
  assert.equal((await show(t, ctxOf("ready"))).card.run, null);
  clearRuns();
  assert.equal((await show(t, ctxOf("ready", { last_run: { since: iso(-60), finished: iso(-10) } }, []))).card.run, null);
});

test("this run comes with its kWh from the sun where the device counts them", async (t) => {
  const K = "sensor.energy_meter_device_d_energy", G = `${K}_green`, ctx = ctxOf("running", { since: iso(-60), readings: { energy: K, power: "sensor.w" } });
  Object.assign(ctx.hass.states, { [K]: st(12, { unit_of_measurement: "kWh" }), [G]: st(3, { unit_of_measurement: "kWh" }) });
  ctx.hass.callWS = async () => ({ [K]: counted(10, 10.6), [G]: counted(3, 3.3) });
  assert.ok(Math.abs((await show(t, ctx)).card.run.green - .3) < 1e-9);
});
