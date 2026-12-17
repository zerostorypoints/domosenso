import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, tick, ROOMS, LIMITS } from "./testing/demo.mjs";
import { mount } from "./co2-bars.js";
import { cssOf } from "./base.js";

const opts = { rooms: ROOMS, limits: LIMITS };
const rows = (host) => [...host.shadowRoot.querySelectorAll(".ar")];
const st = (v) => ({ state: String(v), attributes: {} });

test("co2 bars show every room with a sensor, in the config order, on 400–1600", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass()), opts);
  assert.deepEqual(rows(host).map((r) => r.querySelector("span").textContent), ["Living room", "Bedroom", "Office"]);
  assert.match(text(host), /Living room 642 ppm good/);
  assert.match(text(host), /Office 1240 ppm high, open a window/);
  assert.match(text(host), /marks at 800 and 1200 ppm/);
  const bar = rows(host)[0].querySelector(".abar2 i");
  assert.equal(bar.style.width, "20.2%");
  assert.deepEqual([...rows(host)[0].querySelectorAll(".abar2 u")].map((u) => u.style.left), ["33.3%", "66.7%"]);
  assert.equal(host.dataset.go, "air");
  assert.deepEqual(w.entities, ["sensor.living_co2", "sensor.bed_co2", "sensor.office_co2", LIMITS.raised, LIMITS.high]);
});

test("co2 bars keep the config order when values change", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass()), opts);
  const before = rows(host);
  w.update(ctxOf(demoHass({ "sensor.living_co2": st(1500), "sensor.office_co2": st(450) })));
  assert.deepEqual(rows(host).map((r) => r.querySelector("span").textContent), ["Living room", "Bedroom", "Office"]);
  assert.ok(rows(host).every((r, i) => r === before[i]), "the rows stay in place, so the bars glide");
  assert.match(text(host), /Living room 1500 ppm/);
});

test("only a value above high takes the coral role", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass({ "sensor.living_co2": st(1200), "sensor.bed_co2": st(900) })), opts);
  assert.deepEqual(rows(host).map((r) => r.classList.contains("high")), [false, false, true]);
  assert.match(cssOf(host.shadowRoot), /\.ar\.high b, \.ar\.high em \{ color: var\(--alert\); \}/);
  assert.match(text(host), /Bedroom 900 ppm raised/);
  w.update(ctxOf(demoHass({ "sensor.office_co2": st(700) })));
  assert.equal(host.shadowRoot.querySelectorAll(".ar.high").length, 0);
});

test("the marks follow the limits' helpers", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass({ [LIMITS.raised]: st(1000), [LIMITS.high]: st(1400) })), opts);
  assert.deepEqual([...rows(host)[0].querySelectorAll(".abar2 u")].map((u) => u.style.left), ["50.0%", "83.3%"]);
  assert.equal(host.shadowRoot.querySelectorAll(".ar.high").length, 0);
});

test("co2 widget shows dash for unavailable", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass({ "sensor.bed_co2": { state: "unavailable", attributes: {} } })), opts);
  assert.match(text(host), /Bedroom — ppm/);
  assert.equal(rows(host)[1].querySelector(".abar2 i").style.width, "0%");
});

test("near the sofa: the room's CO₂ with its 24 hours and the raised limit", async () => {
  const host = hostOf(300, 46);
  mount(host, ctxOf(demoHass()), { ...opts, room: "office" });
  assert.equal(host.shadowRoot.querySelector(".score b").textContent, "1240");
  assert.ok(host.shadowRoot.querySelector(".score").classList.contains("high"));
  assert.match(text(host), /Air high, open a window/);
  await tick();
  const svg = host.shadowRoot.querySelector("svg.spark");
  assert.equal(svg.getAttribute("viewBox"), "0 0 300 46");
  assert.ok(svg.querySelector("line[stroke-dasharray]"));
});

test("a room without a name is labelled by its id", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), { ...opts, rooms: ROOMS.map((r) => (r.id === "bedroom" ? { ...r, name: null } : r)) });
  assert.deepEqual(rows(host).map((r) => r.querySelector("span").textContent), ["Living room", "bedroom", "Office"]);
});

test("across the room (far): the first three rooms in config order, +N for the rest, no subtitle", () => {
  const host = hostOf();
  const more = [...ROOMS, { id: "kids", name: "Kids", co2: "sensor.kids_co2" }, { id: "hall2", name: "Hall", co2: "sensor.hall_co2" }];
  const w = mount(host, ctxOf(demoHass({ "sensor.kids_co2": st(1500) })), { rooms: more, limits: LIMITS, far: true });
  assert.equal(host.dataset.far, "");
  assert.deepEqual(rows(host).map((r) => r.querySelector("span").textContent), ["Living room", "Bedroom", "Office"]);
  assert.equal(host.shadowRoot.querySelector("[data-note]").textContent, "ppm CO₂ · +2");
  assert.doesNotMatch(text(host), /marks at/);
  assert.deepEqual(w.entities, ["sensor.living_co2", "sensor.bed_co2", "sensor.office_co2", LIMITS.raised, LIMITS.high]);
  const css = cssOf(host.shadowRoot);
  assert.match(css, /:host\(\[data-far\]\) \.ar b \{[^}]*font-size: var\(--v-co2-far\)/);
  assert.match(css, /:host\(\[data-far\]\) \.abar2 \{[^}]*height: 1[0-9]px/);
});

test("across the room the word is one word (high in coral), so it never takes a second line", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), { rooms: ROOMS, limits: LIMITS, far: true });
  assert.deepEqual(rows(host).map((r) => r.querySelector("em").textContent), ["", "", "high"], "across the room good goes without saying");
  assert.ok(rows(host)[2].classList.contains("high"));
});

test("across the room the values fit the card: sized by the card's height (container query units)", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), { rooms: ROOMS, limits: LIMITS, far: true });
  const css = cssOf(host.shadowRoot);
  assert.match(css, /:host\(\[data-far\]\) \{[^}]*container-type: size/);
  assert.match(css, /:host\(\[data-far\]\) \.ar b \{[^}]*font-size: min\(var\(--v-co2-far\), [^}]*cqh/);
  assert.match(css, /:host\(\[data-far\]\) \.ar > em \{[^}]*white-space: nowrap/);
});

test("across the room with three rooms or fewer: no +N", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), { rooms: ROOMS, limits: LIMITS, far: true });
  assert.equal(rows(host).length, 3);
  assert.equal(host.shadowRoot.querySelector("[data-note]").textContent, "ppm CO₂");
});

import { mount as farAir } from "./air-far.js";
for (const [name, render] of [["near", mount], ["far", farAir]]) {
  test("M1 " + name + " overview discards hidden CO₂ and rejects late statistics", async () => {
    const key = "sensor.office_co2", show = "input_boolean.visible";
    const hass = demoHass({ [show]: st("off"), [key]: st("1300") });
    let finish;
    hass.callWS = () => new Promise(resolve => { finish = resolve; });
    const ctx = ctxOf(hass), host = hostOf(300,46);
    ctx.config = { air: { rooms: [{ room:"office", tiles:[{ name:"CO₂", entity:key, show }] }] } };
    const widget = render(host, ctx, { ...opts, rooms:ROOMS.filter(r => r.id === "office"), room:"office" });
    assert.ok(widget.entities.includes(show));
    assert.doesNotMatch(text(host), /1300/);
    hass.states[show] = st("on");
    widget.update(ctx);
    assert.match(text(host), /1300/);
    delete hass.states[key];
    widget.update(ctx);
    finish({[key]:[{start:1,mean:1234},{start:3600001,mean:1300}]});
    await tick();
    assert.equal(host.shadowRoot.querySelector("svg.spark path"),null);
    widget.destroy();
  });
}

test("one live CO₂ sample is a marker, not an invented flat history", () => {
  const host = hostOf(300,46);
  mount(host,ctxOf(demoHass()),{...opts,room:"office"});
  const svg = host.shadowRoot.querySelector("svg.spark");
  assert.ok(svg.querySelector("circle"));
  assert.equal(svg.querySelector("path.ln"),null);
});

test("overview never prompts opening an already open contact", () => {
  const host = hostOf();
  const ctx = ctxOf(demoHass({"binary_sensor.window":st("on")}));
  ctx.config.air = {trend_events:[{measurement:"sensor.office_co2",label:"Office window",display:"bands",
    rules:[{state:"open",when:{"binary_sensor.window":["on"]}},{state:"closed",when:{"binary_sensor.window":["off"]}}]}]};
  const widget = mount(host,ctx,opts);
  assert.doesNotMatch(text(host), /open a window/);
  assert.ok(widget.entities.includes("binary_sensor.window"));
  ctx.hass.states["binary_sensor.window"]=st("off");
  widget.update(ctx);
  assert.match(text(host),/open a window/);
});
