import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { clearDays } from "../widgets/appliance-day.js";
import { mountHome } from "./appliances-home.js";

const NOW = new Date(2026, 11, 6, 14, 32), iso = (h, m) => new Date(2026, 11, 6, h, m).toISOString();
const ROOM = { area: "kitchen", area_name: "Kitchen" };
let order = 0;
const clocks = new WeakSet();
const one = (id, kind, state, watts, over = {}) => ({ [`sensor.appliances_${id}`]: { state, attributes: { component: "appliances", id, kind, order: ++order, contact: true, controls: {}, ...ROOM, ...(watts !== undefined && { readings: { power: `sensor.${id}_w` } }), ...over } },
  ...(watts !== undefined && { [`sensor.${id}_w`]: { state: String(watts), attributes: { unit_of_measurement: "W" } } }) });
const home = (o = {}) => { order = 0; const { kettle = 0, oven = 0, fridge = 0, extra = {} } = o; return { ...one("kettle", "kettle", kettle ? "running" : "ready", kettle, { since: iso(14, 30) }), ...one("oven", "oven", oven ? "running" : "ready", oven, { since: iso(14, 0) }), ...one("dish", "dishwasher", fridge ? "running" : "ready", fridge, { since: iso(13, 0) }), ...extra }; };

function show(t, states, { far = false, size = { w: 1280, h: 800 }, settings = {}, ui = "dashboard" } = {}) {
  if (!clocks.has(t)) { clocks.add(t); t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: NOW }); }
  const host = document.createElement("div"), moved = [], opened = [], was = window.Element.prototype.animate;
  window.Element.prototype.animate = function (frames) { moved.push(this.dataset.machine ?? this.dataset.appliance); return { cancel() {}, finished: Promise.resolve(), frames }; };
  document.body.append(host);
  const ctxOf = (all) => Object.assign(makeContext({ hass: { language: "en", states: all }, config: { prefix: "r", appliances_page: true, screen: {}, helpers: {} }, size }), { settings, ui, route: { page: "appliances", sub: null }, openSheet: (id) => opened.push(id) });
  const view = mountHome(host, ctxOf(states), { far });
  t.after(() => { view.destroy(); host.remove(); if (was) window.Element.prototype.animate = was; else delete window.Element.prototype.animate; });
  const ids = (s) => [...host.querySelectorAll(s)].map((e) => e.dataset.machine ?? e.dataset.appliance);
  return { host, view, moved, opened, update: (all) => view.update(ctxOf(all)), front: () => ids(".ast"), list: () => ids(".asr"), el: (id) => host.querySelector(`[data-machine="${id}"], [data-appliance="${id}"]`) };
}

test("what works stands in front, the one that draws the most first; the rest is the list", (t) => {
  const v = show(t, home({ kettle: 2100, fridge: 90 }));
  assert.deepEqual([v.front(), v.list()], [["kettle", "dish"], ["oven"]]);
  assert.equal(v.host.querySelector(".card").hidden, false);
});

test("nothing works: every device is a tile, and there is no list", (t) => {
  const v = show(t, home());
  assert.deepEqual([v.front(), v.list(), v.host.querySelector(".card").hidden], [["kettle", "oven", "dish"], [], true]);
});

test("one that draws clearly more passes the one before it at once; a little more moves nothing", (t) => {
  const v = show(t, home({ kettle: 86, fridge: 13, oven: 5 }));
  assert.deepEqual(v.front(), ["kettle", "dish", "oven"]);
  v.update(home({ kettle: 86, fridge: 1020, oven: 5 }));
  assert.deepEqual(v.front(), ["dish", "kettle", "oven"], "its heater went on in the middle of its run");
  v.update(home({ kettle: 1100, fridge: 1020, oven: 5 }));
  assert.deepEqual(v.front(), ["dish", "kettle", "oven"], "a little more");
});

test("a heater that goes on and off keeps its device in front; two minutes without it, and it goes back", (t) => {
  const v = show(t, home({ kettle: 86, fridge: 13 }));
  for (let i = 0; i < 5; i++) {
    v.update(home({ kettle: 86, fridge: 1020 }));
    t.mock.timers.tick(12000);
    v.update(home({ kettle: 86, fridge: 13 }));
    t.mock.timers.tick(60000);
    assert.deepEqual(v.front(), ["dish", "kettle"]);
  }
  const moves = v.moved.length;
  assert.equal(moves, 2, "the two changed places once");
  t.mock.timers.tick(75000);
  assert.deepEqual(v.front(), ["kettle", "dish"]);
});

test("a load that is done does not stay first by what it drew before", (t) => {
  const v = show(t, home({ kettle: 86, fridge: 1800 })), done = home({ kettle: 86 });
  done["sensor.appliances_dish"] = { ...done["sensor.appliances_dish"], state: "done" };
  done["sensor.appliances_dish"].attributes = { ...done["sensor.appliances_dish"].attributes, finished: iso(14, 31) };
  v.update(done);
  assert.deepEqual(v.front(), ["kettle", "dish"]);
});

test("two that draw about the same keep their order while a third comes and goes", (t) => {
  const warm = (on) => one("floor", "floor_heating", on ? "heating" : "idle", on ? 1350 : 0, { runs: false }), v = show(t, home({ kettle: 1000, fridge: 990, extra: warm(true) }));
  assert.deepEqual(v.front(), ["floor", "kettle", "dish"]);
  for (const [on, a, b] of [[false, 985, 1000], [true, 1000, 990], [false, 980, 1010], [true, 990, 1000]]) {
    v.update(home({ kettle: a, fridge: b, extra: warm(on) }));
    assert.deepEqual(v.front(), on ? ["floor", "kettle", "dish"] : ["kettle", "dish"], `${on} ${a} ${b}`);
  }
});

test("the first that works no longer gives its place to one that works, however little that draws", (t) => {
  const ended = (fridge, more) => { const s = home({ fridge, ...more }); s["sensor.appliances_dish"] = { ...s["sensor.appliances_dish"], state: "done", attributes: { ...s["sensor.appliances_dish"].attributes, finished: iso(14, 31) } }; return s; };
  const v = show(t, home({ kettle: 28, fridge: 500 }));
  v.update(ended(1, { kettle: 28 }));
  assert.deepEqual(v.front(), ["kettle", "dish"]);
  const sonos = one("sonos", "speaker", "playing"), w = show(t, home({ fridge: 500, extra: sonos }));
  w.update(ended(1, { extra: sonos }));
  assert.deepEqual(w.front(), ["sonos", "dish"], "also one without a meter");
});

test("a device that starts travels from its place in the list; the first drawing and a new reading move nothing", (t) => {
  const v = show(t, home({ fridge: 90 }));
  assert.deepEqual(v.moved, []);
  v.update(home({ fridge: 120 }));
  assert.deepEqual(v.moved, []);
  v.update(home({ fridge: 120, kettle: 2100 }));
  assert.ok(v.moved.includes("kettle") && v.moved.includes("dish"), v.moved.join());
});

test("with the motion setting on still nothing travels", (t) => {
  const v = show(t, home({ fridge: 90 }), { settings: { appliances_motion: "still" } });
  v.update(home({ fridge: 90, kettle: 2100 }));
  assert.deepEqual([v.moved, v.front()], [[], ["kettle", "dish"]]);
});

test("under a finger nothing changes its place; a lift that never comes holds it for some seconds only", (t) => {
  const v = show(t, home({ fridge: 90 })), root = v.host.querySelector(".aph"), down = () => root.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  down();
  v.update(home({ fridge: 90, kettle: 2100 }));
  assert.deepEqual(v.front(), ["dish"]);
  v.el("kettle").click();
  assert.deepEqual([v.opened.length, v.front()], [1, ["kettle", "dish"]], "the tap opens what it was on, then they move");
  down();
  v.update(home({ fridge: 90 }));
  assert.deepEqual(v.front(), ["kettle", "dish"]);
  t.mock.timers.tick(15000);
  assert.deepEqual(v.front(), ["dish"]);
});

for (const far of [false, true]) test(`a touch: they move only after the click that follows the lift${far ? ", in Ambient too" : ""}`, (t) => {
  const v = show(t, home({ fridge: 90 }), { far }), root = v.host.querySelector(".aph"), send = (type) => root.dispatchEvent(new window.Event(type, { bubbles: true }));
  send("pointerdown");
  v.update(home({ fridge: 90, kettle: 2100 }));
  send("pointerup"); send("pointerleave");
  assert.deepEqual(v.front(), ["dish"], "the click is still to come");
  t.mock.timers.tick(400);
  assert.deepEqual(v.front(), ["kettle", "dish"]);
});

test("the costs and the sun's part that a tile shows are followed, in Ambient too", (t) => {
  const M = "sensor.energy_meter_device_k", w = (state, unit) => ({ state: String(state), attributes: { unit_of_measurement: unit } });
  const states = { ...one("k", "kettle", "running", undefined, { since: iso(14, 30), readings: { power: `${M}_power` } }), [`${M}_power`]: w(2000, "W"), [`${M}_cost_rate`]: w(1.2, "EUR/h"), [`${M}_power_green`]: w(500, "W") };
  for (const far of [false, true]) { const { view } = show(t, states, { far }); for (const id of [`${M}_power`, `${M}_cost_rate`, `${M}_power_green`]) assert.ok(view.entities.includes(id), `${far} ${id}`); }
});

test("no device at all is an empty page, and one update more writes nothing anew", async (t) => {
  assert.deepEqual(show(t, {}, { far: true }).front(), []);
  const v = show(t, home({ kettle: 2100, fridge: 90 })), seen = [];
  const watch = new window.MutationObserver((list) => seen.push(...list.filter((m) => m.type === "childList" && m.target.className !== "all")));
  watch.observe(v.host, { childList: true, subtree: true });
  v.update(home({ kettle: 2100, fridge: 90 }));
  await Promise.resolve();
  seen.push(...watch.takeRecords().filter((m) => m.type === "childList" && m.target.className !== "all")); watch.disconnect();
  assert.deepEqual(seen.map((m) => m.target.className), []);
});

test("a device that changes its form keeps the focus", (t) => {
  const v = show(t, home({ fridge: 90 }));
  v.el("kettle").focus();
  v.update(home({ fridge: 90, kettle: 2100 }));
  assert.equal(document.activeElement, v.el("kettle"));
});

test("a fault stands in front of what works beside the first, so that it is never only in the list", (t) => {
  const many = Object.assign({}, ...[1, 2, 3, 4, 5].map((n) => one(`w${n}`, "washer", "running", 100 + n, { since: iso(13, 0) }))), v = show(t, home({ kettle: 2100, extra: { ...many, ...one("bad", "dryer", "error", 0) } }));
  assert.deepEqual(v.front().slice(0, 2), ["kettle", "bad"]);
  assert.deepEqual(v.list().slice(0, 2), ["w2", "w1"], "what works beyond the large ones is first in the list");
});

test("Ambient's devices are no buttons and say what an element is of, for its tap", (t) => {
  const v = show(t, home({ kettle: 2100 }), { far: true, ui: "ambient" });
  assert.deepEqual([v.host.querySelector("button"), v.el("kettle").dataset.appliance], [null, "kettle"]);
  v.el("kettle").click();
  assert.deepEqual(v.opened, []);
});

test("a tile says the watts in large and the state below; one without a meter a dash", (t) => {
  const v = show(t, home({ kettle: 2100, extra: one("sonos", "speaker", "playing") })), says = (id, s) => v.el(id).querySelector(s).textContent.replaceAll("\u00a0", " ");
  assert.deepEqual([says("kettle", ".big"), says("kettle", ".nm"), says("kettle", ".do")], ["2100 W", v.el("kettle").querySelector(".nm").textContent, "Running"]);
  assert.equal(says("sonos", ".big"), "\u2014");
  assert.equal(v.el("sonos").querySelector(".do").textContent, "Playing");
});

test("a tile with a meter says one hour, the end where it is known, and the cost of the day", (t) => {
  const P = "sensor.energy_meter_device_w_power", paid = { [P]: { state: "547", attributes: { unit_of_measurement: "W" } }, "sensor.energy_meter_device_w_cost_rate": { state: "0.6", attributes: { unit_of_measurement: "PLN/h" } }, "sensor.energy_meter_device_w_cost": { state: "0.56", attributes: { unit_of_measurement: "PLN" } } };
  const of = (state, over) => ({ ...home({ extra: one("w", "dryer", state, undefined, { readings: { power: P }, ...over }) }), ...paid }), v = show(t, of("running", { since: iso(14, 0), ends: iso(15, 56) })), names = () => [...v.el("w").querySelectorAll(".fc > span > span")].map((s) => s.textContent);
  assert.deepEqual(names(), ["ends", "24 h"]);
  v.update(of("running", { since: iso(14, 0) }));
  assert.deepEqual(names(), ["started", "24 h"]);
});

test("a large tile has the last 24 hours at its foot, one question for all; a line of the list and a device that drew nothing have none", async (t) => {
  clearDays();
  const asked = [], states = home({ kettle: 2100, fridge: 90 }), host = document.createElement("div");
  const day = (watts) => Array.from({ length: 288 }, (_, i) => ({ start: Date.now() - (288 - i) * 300e3, mean: i > 100 && i < 120 ? watts : 0 }));
  const hass = { language: "en", connection: {}, states, callWS: async (q) => { asked.push(q); return { "sensor.kettle_w": day(2000), "sensor.dish_w": day(0) }; } };
  document.body.append(host);
  const view = mountHome(host, Object.assign(makeContext({ hass, config: { prefix: "r", appliances_page: true, screen: {}, helpers: {} }, size: { w: 1280, h: 800 } }), { settings: {}, ui: "dashboard", route: { page: "appliances", sub: null } }));
  t.after(() => { view.destroy(); host.remove(); });
  const wave = (id) => host.querySelector(`[data-machine="${id}"] .day`);
  assert.ok(wave("kettle").hasAttribute("hidden"), "not read yet");
  await new Promise((done) => setTimeout(done));
  assert.ok(!wave("kettle").hasAttribute("hidden") && wave("kettle").querySelector("path").getAttribute("d"));
  assert.ok(wave("dish").hasAttribute("hidden"));
  assert.equal(wave("oven"), null);
  assert.equal(asked.length, 1);
  // A Recorder that does not answer the next time takes no wave away.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 6 * 60e3 });
  let failed = 0;
  hass.callWS = async () => { failed++; throw new Error("busy"); };
  view.update(Object.assign(makeContext({ hass, config: { prefix: "r", appliances_page: true, screen: {}, helpers: {} }, size: { w: 1280, h: 800 } }), { settings: {}, ui: "dashboard", route: { page: "appliances", sub: null } }));
  for (let i = 0; i < 6; i++) await null;
  await new Promise((done) => setTimeout(done));
  assert.equal(failed, 1);
  assert.ok(!wave("kettle").hasAttribute("hidden"));
});
