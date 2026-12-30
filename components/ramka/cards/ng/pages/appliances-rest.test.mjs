// What makes the machines of a page rest, and what lets them move again, in the whole app (SPEC-101): something that lies
// over the page, the tablet's sleep, and drawing that is too slow.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import "../ramka-app.js";
import { measureAnew } from "../widgets/appliance.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const HELPERS = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl", rotate: "input_boolean.r_rot", rotation: "input_text.r_rots", theme: "input_select.r_theme",
  appliances_mode: "input_select.r_mode_apl", appliances_motion: "input_select.r_motion" };
const CONFIG = { prefix: "r", screen: { id: "wall", tablet: true }, helpers: HELPERS, appliances_page: true };
const washer = (state = "running", over = {}) => ({ "sensor.appliances_washer": st(state, { component: "appliances", id: "washer", kind: "washer", order: 0, phase: "wash", contact: true, controls: {}, ...over }) });

let now = 0, next = 0, apps = [], saved;
const asked = new Map();
const step = (ms) => { now += ms; const run = [...asked.values()]; asked.clear(); for (const f of run) f(now); };
const run = (ms, by = 20) => { for (let t = 0; t < ms; t += by) step(by); };
beforeEach(() => {
  saved = { ro: globalThis.ResizeObserver, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  globalThis.ResizeObserver = undefined; asked.clear();
  globalThis.requestAnimationFrame = (f) => { asked.set(++next, f); return next; };
  globalThis.cancelAnimationFrame = (id) => asked.delete(id);
});
afterEach(() => { apps.splice(0).forEach((a) => a.remove()); measureAnew(); globalThis.ResizeObserver = saved.ro; globalThis.requestAnimationFrame = saved.raf; globalThis.cancelAnimationFrame = saved.caf; });

function open(over = {}, config = CONFIG) {
  const states = { "input_select.r_ui": st("dashboard"), "input_text.r_page": st("appliances"), "input_select.r_pl": st("near"), "input_boolean.r_rot": st("off"), "input_text.r_rots": st("overview"), "input_select.r_theme": st("dark"),
    "input_select.r_mode_apl": st("takeover"), "input_select.r_motion": st("full"), "input_select.r_mode": st("ambient"), ...washer(), ...over };
  const app = document.createElement("ramka-app");
  app.setConfig(config);
  document.body.append(app); apps.push(app);
  app.hass = { language: "en", states, connected: true, callWS: () => Promise.resolve({}), callService: () => Promise.resolve(), connection: { connected: true, subscribeMessage: () => Promise.resolve(() => {}) } };
  const picture = () => app.shadowRoot.querySelector(":is(.apc, .aac) .pic").firstElementChild;
  return { app, put: (o) => { app.hass = { ...app.hass, states: { ...app.hass.states, ...o } }; }, picture, motion: () => picture().dataset.motion, asleep: () => "asleep" in picture().dataset,
    drum: () => Number(/rotate\((-?[\d.]+)deg\)/.exec(picture().shadowRoot.querySelector('[data-layer="drum"]').style.transform)[1]) };
}

test("nothing moves under an open sheet, whichever it is; closed, the drum goes on from where it stood", () => {
  const v = open();
  run(3000);
  // A device's window has its own picture, in front of the blur: that one moves.
  for (const [way, own] of [[() => v.app.shadowRoot.querySelector("[data-machine]").click(), 1], [() => v.app._openSheet("attn"), 0]]) {
    way();
    assert.ok(v.app._sheet);
    assert.deepEqual([asked.size, v.asleep()], [own, true]);
    const stood = v.drum();
    v.put({ "sensor.other": st("1"), ...washer("running", { contact: true, door: "closed" }) });
    assert.equal(asked.size, own, "a reading wakes nothing");
    now += 60000;
    v.app.shadowRoot.querySelector(".sheet .x").click();
    assert.deepEqual([asked.size, v.asleep()], [1, false]);
    step(20);
    assert.ok(Math.abs(v.drum() - stood) < 1, `${stood} ${v.drum()}`);
    step(20); step(20);
    assert.notEqual(v.drum(), stood);
  }
});

test("a sheet that gives way to another leaves the machines at rest; the page left with it open too", () => {
  const v = open();
  v.app._openSheet("attn"); v.app._openSheet("attn");
  assert.equal(asked.size, 0);
  v.app._go("home");
  assert.equal(asked.size, 0);
  v.app._go("appliances");
  assert.equal(asked.size, 1);
});

test("the timers' window rests them as well, also in Ambient, and does not end the takeover", () => {
  const v = open({ "input_select.r_ui": st("ambient") });
  assert.equal(v.app.shadowRoot.querySelector(".amb").dataset.step, "appliances:no-area");
  assert.equal(asked.size, 1);
  v.app._coverBy("timer", true);
  assert.deepEqual([asked.size, v.asleep(), v.app.shadowRoot.querySelector(".amb").dataset.step], [0, true, "appliances:no-area"]);
  v.app._coverBy("timer", false);
  assert.deepEqual([asked.size, v.asleep()], [1, false]);
});

const slow = (v, want) => { run(want === "calm" ? 6500 : 13000, 60); assert.equal(v.motion(), want); };
test("what slow drawing took is given back when the motion is chosen anew, also from another page", () => {
  const v = open();
  slow(v, "still");
  v.put({ "input_select.r_motion": st("calm") });
  assert.equal(v.motion(), "calm");
  v.put({ "input_select.r_motion": st("full") });
  assert.equal(v.motion(), "full");
  slow(v, "calm");
  v.app._go("home");
  v.put({ "input_select.r_motion": st("still") });
  v.put({ "input_select.r_motion": st("full") });
  v.app._go("appliances");
  assert.equal(v.motion(), "full");
});

test("it is given back when the tablet wakes, not when a sheet closes or a reading comes", () => {
  const v = open();
  slow(v, "calm");
  v.app._openSheet("attn"); v.app._closeSheet();
  v.put(washer("running", { phase: "rinse" }));
  assert.equal(v.motion(), "calm");
  v.put({ "input_select.r_mode": st("off") });
  assert.equal(asked.size, 0);
  v.put({ "input_select.r_mode": st("ambient") });
  assert.equal(v.motion(), "full");
});

test("on a screen that is the tablet's and local, a phone goes on while the tablet sleeps", () => {
  const v = open({ "input_select.r_mode": st("off") }, { ...CONFIG, local: true });
  v.app._go("appliances");
  assert.equal(asked.size, 1);
  v.app._store.setOption(v.app.hass, "appliances_mode", "takeover");
  v.app._store.setUi(v.app.hass, "ambient");
  v.app._render(v.app.hass);
  assert.equal(v.app.shadowRoot.querySelector(".amb").dataset.step, "appliances:no-area", "and takes over");
  window.localStorage.clear();
});

test("there, with no kiosk user to tell the tablet by, waking still gives back what slow drawing took", () => {
  const v = open({}, { ...CONFIG, local: true });
  v.app._go("appliances");
  slow(v, "still");
  v.put({ "input_select.r_mode": st("off") });
  assert.equal(v.motion(), "still", "falling asleep gives nothing back");
  v.put({ "input_select.r_mode": st("ambient") });
  assert.deepEqual([v.motion(), asked.size], ["full", 1]);
  window.localStorage.clear();
});

test("a tap on a room's sum opens the rooms of the Energy page, and a new sum is written at once", () => {
  const sum = (v) => ({ "sensor.energy_meter_area_kitchen_power": st(v, { unit_of_measurement: "W", complete: true }) });
  const v = open({ ...sum(1950), ...washer("running", { area: "kitchen", area_name: "Kitchen" }) }, { ...CONFIG, energy_page: true, devices_page: true }), fig = () => v.app.shadowRoot.querySelector(".top .fig");
  assert.equal(fig().textContent, "1950\u00a0W");
  v.put(sum(1200));
  assert.equal(fig().textContent, "1200\u00a0W");
  fig().click();
  assert.deepEqual([v.app._ctxNow.route.page, v.app._ctxNow.route.sub], ["energy", "rooms"]);
});
