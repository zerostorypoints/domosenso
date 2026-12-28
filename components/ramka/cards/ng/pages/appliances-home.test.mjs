import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { mountHome } from "./appliances-home.js";

const NOW = new Date(2026, 11, 6, 14, 32), iso = (h, m) => new Date(2026, 11, 6, h, m).toISOString();
const ROOM = { area: "kitchen", area_name: "Kitchen" };
let order = 0;
const one = (id, kind, state, watts, over = {}) => ({ [`sensor.appliances_${id}`]: { state, attributes: { component: "appliances", id, kind, order: ++order, contact: true, controls: {}, ...ROOM, ...(watts !== undefined && { readings: { power: `sensor.${id}_w` } }), ...over } },
  ...(watts !== undefined && { [`sensor.${id}_w`]: { state: String(watts), attributes: { unit_of_measurement: "W" } } }) });
const home = (o = {}) => { order = 0; const { kettle = 0, oven = 0, fridge = 0, extra = {} } = o; return { ...one("kettle", "kettle", kettle ? "running" : "ready", kettle, { since: iso(14, 30) }), ...one("oven", "oven", oven ? "running" : "ready", oven, { since: iso(14, 0) }), ...one("dish", "dishwasher", fridge ? "running" : "ready", fridge, { since: iso(13, 0) }), ...extra }; };

function show(t, states, { far = false, size = { w: 1280, h: 800 }, settings = {}, ui = "dashboard" } = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: NOW });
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
  assert.deepEqual([says("kettle", ".big"), says("kettle", ".nm"), says("kettle", ".rm")], ["2100 W", v.el("kettle").querySelector(".nm").textContent, "Kitchen"]);
  assert.equal(says("sonos", ".big"), "\u2014");
  assert.equal(v.el("sonos").querySelector(".do").textContent, "Playing");
});
