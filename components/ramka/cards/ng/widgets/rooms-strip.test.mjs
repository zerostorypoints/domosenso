import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, ROOMS, LIMITS } from "./testing/demo.mjs";
import { mount } from "./rooms-strip.js";

const opts = { rooms: ROOMS, room: "living", limits: LIMITS };

test("rooms strip shows the other rooms in order, CO₂ where there is a sensor", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass()), opts);
  assert.equal(text(host), "Other rooms Bedroom 21.8° 710 ppm Office 21.4° 1240 ppm Hallway 20.6°");
  assert.deepEqual([...host.shadowRoot.querySelectorAll(".rm")].map((r) => r.classList.contains("high")), [false, true, false]);
  assert.equal(host.dataset.go, "climate");
  assert.deepEqual(w.entities, ["sensor.bed_t", "sensor.bed_co2", "sensor.office_t", "sensor.office_co2", "sensor.hall_t", LIMITS.raised, LIMITS.high]);
});

test("rooms widget shows dash for unavailable", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass({ "sensor.hall_t": { state: "unavailable", attributes: {} } })), opts);
  assert.match(text(host), /Hallway —/);
});

test("a room without a name is labelled by its id", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), { ...opts, rooms: ROOMS.map((r) => (r.id === "hallway" ? { ...r, name: null } : r)) });
  assert.match(text(host), /hallway 20.6°$/);
});

const SEVEN = [
  { id: "living", name: "Living room", temperature: "sensor.living_t" },
  ...["Kitchen", "Dining", "Kids' room", "Bedroom", "Office", "Bath"].map((name, i) => ({ id: `r${i}`, name, temperature: "sensor.hall_t" })),
];

test("rooms that do not fit end in +N, in order, full names", () => {
  const host = hostOf();
  const widths = { rm: 120, ol: 110, go: 18, more: 40 };
  Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", { configurable: true, get() { return widths[this.className.split(" ")[0]] ?? 0; } });
  let W = 800;
  Object.defineProperty(host, "clientWidth", { configurable: true, get: () => W });
  try {
    const w = mount(host, ctxOf(demoHass()), { rooms: SEVEN, room: "living", limits: LIMITS });
    const shown = () => [...host.shadowRoot.querySelectorAll(".rm:not([hidden]) span")].map((s) => s.textContent);
    const more = host.shadowRoot.querySelector(".more");
    // 760 inside: 110 + 18 + 26 fixed, then 3 rooms of 120 + 26 and "+3" of 40 + 26.
    assert.deepEqual(shown(), ["Kitchen", "Dining", "Kids' room"]);
    assert.equal(more.hidden, false);
    assert.equal(more.textContent, "+3");
    W = 2000;
    w.update(ctxOf(demoHass()));
    assert.equal(shown().length, 6);
    assert.equal(more.hidden, true);
    w.destroy();
  } finally {
    delete window.HTMLElement.prototype.offsetWidth;
  }
});

test("+N counts only the rooms left out of the strip, never the current room", () => {
  const host = hostOf();
  const rooms = [
    { id: "living", name: "Living room", temperature: "sensor.living_t" },
    ...["Dining", "Kitchen", "Office", "Bedroom", "Kids' room", "Hall"].map((name, i) => ({ id: `r${i}`, name, temperature: "sensor.hall_t" })),
  ];
  const widths = { rm: 100, ol: 120, go: 18, more: 30 };
  Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", { configurable: true, get() { return widths[this.className.split(" ")[0]] ?? 0; } });
  // 40 padding; 120 + 18 + 26 fixed; three rooms 3 × (100 + 26); "+N" 30 + 26: 598 needed for three.
  Object.defineProperty(host, "clientWidth", { configurable: true, get: () => 40 + 598 - 1 });
  try {
    mount(host, ctxOf(demoHass()), { rooms, room: "living", limits: LIMITS });
    const shown = [...host.shadowRoot.querySelectorAll(".rm:not([hidden]) span")].map((s) => s.textContent);
    assert.deepEqual(shown, ["Dining", "Kitchen"]);
    assert.equal(host.shadowRoot.querySelector(".more").textContent, "+4");
  } finally {
    delete window.HTMLElement.prototype.offsetWidth;
  }
});

test("the strip fills the width: one pixel more fits the next room", () => {
  const host = hostOf();
  const widths = { rm: 100, ol: 120, go: 18, more: 30 };
  Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", { configurable: true, get() { return widths[this.className.split(" ")[0]] ?? 0; } });
  Object.defineProperty(host, "clientWidth", { configurable: true, get: () => 40 + 598 });
  try {
    mount(host, ctxOf(demoHass()), { rooms: SEVEN, room: "living", limits: LIMITS });
    assert.equal(host.shadowRoot.querySelectorAll(".rm:not([hidden])").length, 3);
    assert.equal(host.shadowRoot.querySelector(".more").textContent, "+3");
  } finally {
    delete window.HTMLElement.prototype.offsetWidth;
  }
});

test("the room strip and legacy air attention both follow CO₂ access", async () => {
  const { attentionItems } = await import("../shell/pill.js");
  const host = hostOf(), hass = demoHass(), ctx = ctxOf(hass);
  const co2 = "sensor.office_co2", show = "input_boolean.show_co2";
  ctx.config = {rooms:ROOMS, attention:"sensor.attention", air:{rooms:[
    {room:"office", tiles:[{entity:co2, name:"CO₂", show}]}]}};
  hass.states["sensor.attention"] = {state:"2", attributes:{items:[
    {key:"air_office",label_key:"ng.attention.air",vars:{room:"Office",value:1240}},
    {key:"weather",label_key:"ng.attention.weather"}]}};
  hass.states[show] = {state:"on"};
  const w = mount(host,ctx,opts);
  assert.match(text(host),/1240/);
  assert.equal(attentionItems(ctx).length,2);
  for (const toggle of ["off","on"]) {
    hass.states[show].state = toggle;
    if (toggle === "on") delete hass.states[co2];
    w.update(ctx);
    assert.doesNotMatch(text(host),/1240/);
    assert.deepEqual(attentionItems(ctx).map(i=>i.key),["weather"]);
  }
  assert.ok(w.entities.includes(show));
});
