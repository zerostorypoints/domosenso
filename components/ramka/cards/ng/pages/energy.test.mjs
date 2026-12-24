import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hostOf } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { AMBIENT_ENERGY, ENERGY, ENERGY_DETAILS } from "./energy.js";

const FLOW = "custom:energy-flow-card", ADVICE = "custom:energy-advice-card", COST = "custom:energy-cost-card", GLANCE = "custom:energy-now-card";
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
  for (const type of [FLOW, ADVICE, COST, GLANCE]) {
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
