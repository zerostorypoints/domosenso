import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hostOf } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { AMBIENT_ENERGY, AMBIENT_FORECAST, AMBIENT_INSTALLATION, ENERGY, ENERGY_DETAILS } from "./energy.js";

const FLOW = "custom:energy-flow-card", ADVICE = "custom:energy-advice-card", COST = "custom:energy-cost-card", GLANCE = "custom:energy-now-card", METERS = "custom:energy-meters-card", FORECAST = "custom:energy-forecast-card", TARIFF = "custom:energy-tariff-card", WIRING = "custom:installation-diagram-card", DEVICES = "custom:energy-devices-card";
const st = (state, attributes = {}, last_changed = "2026-12-06T09:30:00") => ({ state: String(state), attributes, last_changed });
const ALL = { "sensor.energy_home_power": st(500), "sensor.energy_battery_power": st(100), "sensor.energy_main_source": st("grid"),
  "sensor.energy_advice": st("now"), "sensor.energy_cost_rate": st(0.2) };
let made = [];

function ctxOf(states, { sub = "day", size = { w: 1180, h: 720 }, config = { energy_page: true } } = {}) {
  return Object.assign(makeContext({ hass: { language: "en", states }, config, navigate() {}, size }), { route: { page: "energy", sub } });
}
function mountPage(ctx) {
  const host = hostOf(1100, 640);
  return { host, handle: ENERGY.mount(host, ctx, {}) };
}
const flush = () => new Promise((r) => setTimeout(r));
const shown = () => made.filter((c) => c.isConnected).map((c) => [c.config.type, c.config.hours, c.config.parts]);

beforeEach(() => { made = []; });

test("the page is there with its input only", () => {
  assert.equal(ENERGY.available(ctxOf(ALL)), true);
  assert.equal(ENERGY.available(ctxOf(ALL, { config: { energy: { price: "sensor.p" } } })), false);
});

// First: the elements are not defined yet, as in a home without the component.
test("without the component the page shows its empty line, once", async () => {
  ENERGY.waitMs = 0;
  const { host } = mountPage(ctxOf({}));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(host.textContent.replace(ENERGY_CSS(host), "").trim(), "The energy component is not installed");
  ENERGY.waitMs = undefined;
  for (const type of [FLOW, ADVICE, COST, GLANCE, METERS, FORECAST, TARIFF, WIRING, DEVICES]) {
    customElements.define(type.slice(7), class extends HTMLElement {
      setConfig(c) { this.config = c; made.push(this); }
      set hass(h) { this.got = h; }
    });
  }
});
const ENERGY_CSS = (host) => host.querySelector("style").textContent;

test("the page hosts the three cards and passes 24 or 168 hours", async () => {
  const { handle } = mountPage(ctxOf(ALL));
  await flush();
  assert.deepEqual(shown(), [[ADVICE, undefined, undefined], [COST, undefined, undefined], [FLOW, 24, ["chart"]], [FLOW, undefined, ["today"]], [FLOW, undefined, ["battery"]]]);
  handle.update(ctxOf(ALL, { sub: "week" }));
  await flush();
  assert.deepEqual(shown().filter(([, hours]) => hours).map(([, hours]) => hours), [168]);
  assert.equal(shown().length, 5);
});

test("every card gets each new hass; a price that comes later brings its cards", async () => {
  const { "sensor.energy_advice": advice, "sensor.energy_cost_rate": rate, ...bare } = ALL;
  const { handle } = mountPage(ctxOf(bare));
  await flush();
  assert.equal(shown().length, 3);
  const next = ctxOf({ ...bare, "sensor.energy_advice": advice, "sensor.energy_cost_rate": rate });
  handle.update(next);
  await flush();
  assert.equal(shown().length, 5);
  assert.ok(made.filter((c) => c.isConnected).every((c) => c.got === next.hass));
  handle.destroy();
  assert.equal(shown().length, 0);
});

test("the page's sentence is the main source and since when", () => {
  assert.equal(ENERGY.sentence(ctxOf(ALL)), "Mostly from the grid since 09:30");
  assert.equal(ENERGY.sentence(ctxOf({ ...ALL, "sensor.energy_main_source": st("unavailable") })), "");
  assert.equal(ENERGY.sentence(ctxOf({ ...ALL, "sensor.energy_main_source": st("none") })), "");
});

test("portrait is said to the layout", () => {
  const { host } = mountPage(ctxOf(ALL, { size: { w: 760, h: 1200 } }));
  assert.equal(host.querySelector(".enp").dataset.orient, "portrait");
});

test("the page opens on the picture; a tap leads to the details, the switch back", async () => {
  const went = [];
  const ctx = (sub) => Object.assign(ctxOf(ALL, { sub }), { go: (r) => went.push(r) });
  const { host, handle } = mountPage(ctx(null));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE]);
  host.querySelector("[data-card=glance]").click();
  assert.deepEqual(went, [{ page: "energy", sub: "day" }]);
  handle.update(ctx("day"));
  await flush();
  assert.equal(shown().length, 5);
  handle.update(ctx("now"));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE]);
  assert.deepEqual(ENERGY.switch(ctx(null)).map((x) => x.sub), ["now", "day", "week"]);
  handle.destroy();
});

test("a second meter brings Sources to the switch and its card; without one the picture stands", async () => {
  const two = { ...ALL, "sensor.energy_meters": st("grid") };
  assert.deepEqual(ENERGY.switch(ctxOf(two)).map((x) => [x.sub, x.label]), [["now", "Now"], ["sources", "Sources"], ["day", "24 h"], ["week", "7 days"]]);
  const { handle } = mountPage(ctxOf(two, { sub: "sources" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [METERS]);
  handle.update(ctxOf(two, { sub: "day" }));
  await flush();
  assert.equal(shown().length, 5);
  handle.update(ctxOf(ALL, { sub: "sources" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE]);
  handle.destroy();
});

test("a solar forecast brings Forecast to the switch and its card; without one the picture stands", async () => {
  const sun = { ...ALL, "sensor.energy_meters": st("grid"), "sensor.energy_solar_forecast": st(3.2) };
  assert.deepEqual(ENERGY.switch(ctxOf(sun)).map((x) => [x.sub, x.label]), [["now", "Now"], ["sources", "Sources"], ["forecast", "Forecast"], ["day", "24 h"], ["week", "7 days"]]);
  const { handle } = mountPage(ctxOf(sun, { sub: "forecast" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [FORECAST]);
  handle.update(ctxOf(ALL, { sub: "forecast" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE]);
  handle.destroy();
});

test("the details are a page of their own only where the screen asks for them", async () => {
  assert.equal(ENERGY_DETAILS.available(ctxOf(ALL)), false);
  const ctx = Object.assign(ctxOf(ALL, { sub: null }), { settings: { energy_details: true } });
  assert.equal(ENERGY_DETAILS.available(ctx), true);
  const handle = ENERGY_DETAILS.mount(hostOf(1100, 640), ctx, {});
  await flush();
  assert.equal(shown().length, 5);
  handle.destroy();
});

test("Ambient shows the page's first screen, advice included, and leads to the page", async () => {
  const host = hostOf(1100, 640);
  const handle = AMBIENT_ENERGY.mount(host, ctxOf(ALL), {});
  await flush();
  assert.deepEqual(made.at(-1).config, { type: GLANCE });
  assert.ok(host.querySelector('[data-go="energy"]'));
  handle.destroy();
});

test("the wiring is there only where the home asks for it and its component is there", async () => {
  const states = { ...ALL, "sensor.installation_diagram": st("on_grid") }, asked = { energy_page: true, installation_page: true };
  const subs = (s, config) => ENERGY.switch(ctxOf(s, { config })).map((x) => x.sub);
  assert.deepEqual(subs(states, asked), ["now", "installation", "day", "week"]);
  assert.deepEqual(subs(states, { energy_page: true }), ["now", "day", "week"]);
  assert.deepEqual(subs(ALL, asked), ["now", "day", "week"]);
  const { handle } = mountPage(ctxOf(states, { sub: "installation", config: asked }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [WIRING]);
  handle.update(ctxOf(states, { sub: "installation" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE]);
  handle.destroy();
});

test("the devices that use the most are a view where the home asks for it", async () => {
  const asked = { energy_page: true, devices_page: true }, full = { ...ALL, "sensor.energy_meters": st("grid"), "sensor.installation_diagram": st("on_grid") };
  const subs = (s, config) => ENERGY.switch(ctxOf(s, { config })).map((x) => x.sub);
  assert.deepEqual(subs(ALL, asked), ["now", "devices", "day", "week"]);
  assert.deepEqual(subs(full, { ...asked, installation_page: true }), ["now", "sources", "installation", "devices", "day", "week"]);
  assert.equal(ENERGY.switch(ctxOf(ALL, { config: asked }))[1].label, "Usage");
  const { handle } = mountPage(ctxOf(ALL, { sub: "devices", config: asked }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [DEVICES]);
  handle.update(ctxOf(ALL, { sub: "devices" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE]);
  handle.destroy();
});

test("the rooms are the usage view opened on them, under the same entry of the switch", async () => {
  const asked = { energy_page: true, devices_page: true }, { handle } = mountPage(ctxOf(ALL, { sub: "rooms", config: asked }));
  await flush();
  const opened = () => made.filter((c) => c.isConnected).map((c) => [c.config.type, c.config.view]);
  assert.deepEqual(opened(), [[DEVICES, "rooms"]]);
  assert.deepEqual(ENERGY.switch(ctxOf(ALL, { sub: "rooms", config: asked })).filter((x) => x.on).map((x) => x.sub), ["devices"]);
  handle.update(ctxOf(ALL, { sub: "devices", config: asked }));
  await flush();
  assert.deepEqual(opened(), [[DEVICES, undefined]]);
  handle.update(ctxOf(ALL, { sub: "rooms" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE], "without the input it is the picture, as before");
  handle.destroy();
});

test("a device tapped in a card opens its window on Energy; what has none is left to Home Assistant", async () => {
  const { sheetOf } = await import("../shell/sheets.js"), more = { "sensor.kwh": st(3), "sensor.appliances_dish": st("ready", { component: "appliances", id: "dish", kind: "dishwasher", order: 0, controls: {}, readings: { energy: "sensor.dish_kwh" } }) };
  for (const [sub, type] of [["devices", DEVICES], ["now", GLANCE]]) {
    made = [];
    const opened = [], went = [], ctx = Object.assign(ctxOf({ ...ALL, ...more }, { sub, config: { energy_page: true, devices_page: true } }), { openSheet: (id) => opened.push(id), go: (r) => went.push(r) });
    const { host, handle } = mountPage(ctx);
    await flush();
    const card = made.find((c) => c.config.type === type), tell = (detail) => card.dispatchEvent(new window.CustomEvent("domosenso-device", { bubbles: true, composed: true, cancelable: true, detail }));
    assert.equal(tell({ machine: "dish", stat: "sensor.dish_kwh", rate: null, name: "Dish" }), false);
    assert.equal(tell({ machine: null, stat: "sensor.kwh", rate: null, name: "Heater" }), false);
    assert.equal(tell({ machine: null, stat: "supplier:pump", rate: null, name: "Pump" }), true, "no entity, no window");
    assert.deepEqual([opened, went], [["appliance.dish", "meter.sensor.kwh"], []], sub);
    assert.ok(sheetOf("appliance.dish"));
    handle.destroy();
    tell({ machine: null, stat: "sensor.kwh", rate: null, name: "Heater" });
    assert.equal(opened.length, 2);
    host.remove();
  }
});

test("tariffs bring Tariff to the switch and its card; without them the picture stands", async () => {
  const states = { ...ALL, "sensor.energy_solar_forecast": st(3.2), "sensor.energy_tariffs": st("two") };
  assert.deepEqual(ENERGY.switch(ctxOf(states)).map((x) => [x.sub, x.label]), [["now", "Now"], ["forecast", "Forecast"], ["tariff", "Tariff"], ["day", "24 h"], ["week", "7 days"]]);
  const { handle } = mountPage(ctxOf(states, { sub: "tariff" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [TARIFF]);
  handle.update(ctxOf(ALL, { sub: "tariff" }));
  await flush();
  assert.deepEqual(shown().map(([type]) => type), [GLANCE]);
  handle.destroy();
});

test("Ambient has the wiring and the forecast as screens: the page's card, no touch of its own, a tap opens that view", () => {
  const states = { ...ALL, "sensor.installation_diagram": st("on_grid"), "sensor.energy_solar_forecast": st("3") }, config = { energy_page: true, installation_page: true };
  for (const [page, sub, title] of [[AMBIENT_INSTALLATION, "installation", "Installation"], [AMBIENT_FORECAST, "forecast", "Forecast"]]) {
    const ctx = ctxOf(states, { config }), host = hostOf(1280, 800);
    assert.equal(page.available(ctx), true);
    assert.equal(page.available(ctxOf(ALL, { config })), false);
    assert.equal(page.available(ctxOf(states, { config: {} })), false);
    assert.equal(page.title(ctx), title);
    const handle = page.mount(host, ctx, {}), el = host.querySelector("[data-go=energy]");
    assert.equal(el.dataset.sub, sub);
    assert.match(host.querySelector("style").textContent, /pointer-events: none/);
    handle.destroy();
    assert.equal(host.children.length, 0);
  }
});
