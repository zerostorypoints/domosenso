// Ambient's own screens (one design, two distances): climate, air, photos, calendar, built to be
// read from across the room; each opens its Dashboard page on a tap.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, hostOf, NOW, ROOMS, LIMITS } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { pageOf } from "../shell/pages.js";
import { WIDGETS } from "../widgets/index.js";
import "./ambient.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z" });
const CONFIG = {
  prefix: "r", weather: "weather.home", rooms: ROOMS, air_limits: LIMITS,
  climate: { outside: { temperature: "sensor.out_t", humidity: "sensor.out_h" } },
  photos: { image: "image.r_photo", path: "input_text.r_photo", series: "sensor.r_series" },
  calendar: { entities: ["calendar.family"] },
};

function ctxOf(hass, { config = CONFIG, size = { w: 1100, h: 720 }, placement = "far" } = {}) {
  const ctx = makeContext({ hass, config, navigate() {}, openSheet() {}, size });
  return Object.assign(ctx, { ui: "ambient", placement, settings: { rotate: false }, route: { page: "ambient" }, now: () => NOW });
}
// A screen's widget(): mounts the widget module into its host (the app's, without the tracking).
const widget = (ctxRef) => (mod, el, opts) => {
  const inner = (typeof mod === "string" ? WIDGETS[mod] : mod).mount(el, ctxRef.ctx, opts);
  return { entities: inner.entities, update: (c) => inner.update?.(c), destroy: () => inner.destroy?.() };
};
function mountScreen(id, ctx) {
  const host = hostOf(1068, 586);
  const ref = { ctx };
  const handle = pageOf(id).mount(host, ctx, { widget: widget(ref) });
  MOUNTED.push(handle);
  return { host, handle };
}
const texts = (host, sel) => [...host.querySelectorAll(sel)].map((n) => n.textContent.trim());

// Every screen mounted is destroyed after its test: the calendar's timers would keep the run alive.
const MOUNTED = [];
beforeEach(() => document.body.replaceChildren());
afterEach(() => { while (MOUNTED.length) MOUNTED.pop().destroy?.(); });

// ---- Climate ----

test("climate: the rooms large in config order, each its value and humidity; the outside its own tile; a tap opens Climate", () => {
  const ctx = ctxOf(demoHass({ "sensor.out_t": st("-3.4"), "sensor.out_h": st("89") }));
  const { host, handle } = mountScreen("ambient-climate", ctx);
  assert.equal(host.querySelector(".asc").dataset.go, "climate");
  assert.deepEqual(texts(host, ".asc-room .n"), ["Living room", "Bedroom", "Office", "Hallway"]);
  assert.deepEqual(texts(host, ".asc-room .v"), ["22.0°", "21.8°", "21.4°", "20.6°"]);
  assert.deepEqual(texts(host, ".asc-room .h"), ["39 % humidity", "", "", ""]);
  assert.equal(host.querySelector(".asc-more"), null);
  assert.equal(host.querySelector(".asc-out .n").textContent, "Outside");
  assert.equal(host.querySelector(".asc-out .v").textContent, "−3.4°");
  assert.equal(host.querySelector(".asc-out .h").textContent, "Fog");
  assert.equal(host.querySelector("svg"), null, "no charts");
  assert.ok(handle.entities.includes("sensor.out_t") && handle.entities.includes("sensor.living_h") && handle.entities.includes("weather.home"));
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.asc-tile \.v \{[^}]*font-size: var\(--v-scr-temp\)/);
  assert.match(css, /\.asc-tile \.n \{[^}]*font-size: var\(--t-scr-name\)/);
  assert.match(css, /\.asc-tile \.h \{[^}]*font-size: var\(--t-scr-line\)/);
  assert.equal(pageOf("ambient-climate").title(ctx), "Climate");
});

test("climate: at most four rooms and +N; never the outside as a room; without the sensor the weather's temperature", () => {
  const rooms = [...ROOMS, { id: "kids", name: "Kids", temperature: "sensor.kids_t" }, { id: "balcony", name: "Balcony", temperature: "sensor.out_t" }];
  const config = { ...CONFIG, rooms, climate: { outside: { temperature: "sensor.out_t" } } };
  const ctx = ctxOf(demoHass({ "sensor.kids_t": st("19.9"), "sensor.out_t": st("-3.4") }), { config });
  const { host } = mountScreen("ambient-climate", ctx);
  assert.deepEqual(texts(host, ".asc-room .n"), ["Living room", "Bedroom", "Office", "Hallway"]);
  assert.equal(host.querySelector(".asc-more").textContent, "+1");
  const noSensor = ctxOf(demoHass(), { config: { ...CONFIG, climate: {} } });
  const s = mountScreen("ambient-climate", noSensor);
  assert.equal(s.host.querySelector(".asc-out .v").textContent, "−0.3°");
});

test("climate: portrait puts the outside on top of the rooms; available only with a room with a temperature", () => {
  const ctx = ctxOf(demoHass(), { size: { w: 820, h: 1180 } });
  const { host } = mountScreen("ambient-climate", ctx);
  assert.equal(host.querySelector(".asc").dataset.orient, "portrait");
  assert.match(host.querySelector("style").textContent, /\.asc\[data-orient="portrait"\] \{[^}]*grid-template-rows/);
  assert.equal(pageOf("ambient-climate").available(ctxOf(demoHass(), { config: { ...CONFIG, rooms: [] } })), false);
  assert.equal(pageOf("ambient-climate").available(ctx), true);
});

// ---- Air ----

const AIR = {
  ...CONFIG,
  air: { rooms: [{ tiles: [{ name: "PM2.5", entity: "sensor.pm", unit: "µg/m³", digits: 1 }, { name: "VOC", entity: "sensor.voc" }, { name: "NOx", entity: "sensor.nox" }] }],
    policy: { voc: [150, 250], nox: [20, 150], pm2_5: [15, 35] } },
};
const AIR_STATES = { "sensor.pm": st("0.4"), "sensor.voc": st("138"), "sensor.nox": st("1") };

test("air: CO₂ per room large (up to four, the far overview's block full screen) and one line for the other readings", () => {
  const ctx = ctxOf(demoHass(AIR_STATES), { config: AIR });
  const { host, handle } = mountScreen("ambient-air", ctx);
  assert.equal(host.querySelector(".asa").dataset.go, "air");
  const co2 = host.querySelector('[data-widget="co2"]');
  assert.ok(co2.hasAttribute("data-far") && co2.hasAttribute("data-screen"));
  assert.deepEqual([...co2.shadowRoot.querySelectorAll(".ar")].map((r) => r.dataset.room), ["living", "bedroom", "office"]);
  assert.equal(host.querySelector(".asa-line").textContent, "PM2.5 0.4, VOC 138, NOx 1 — all good");
  assert.ok(["sensor.pm", "sensor.voc", "sensor.nox"].every((id) => handle.entities.includes(id)));
  assert.match(host.querySelector("style").textContent, /\.asa-line \{[^}]*font-size: var\(--t-scr-line\)/);
});

test("air: four rooms with CO₂ all show; a reading above its limit leads the line, with its word", () => {
  const rooms = [...ROOMS.slice(0, 3), { ...ROOMS[3], co2: "sensor.hall_co2" }];
  const ctx = ctxOf(demoHass({ ...AIR_STATES, "sensor.hall_co2": st("700"), "sensor.voc": st("260") }), { config: { ...AIR, rooms } });
  const { host } = mountScreen("ambient-air", ctx);
  const co2 = host.querySelector('[data-widget="co2"]');
  assert.equal(co2.shadowRoot.querySelectorAll(".ar").length, 4);
  assert.doesNotMatch(co2.shadowRoot.textContent, /\+\d/);
  assert.equal(host.querySelector(".asa-line").textContent, "VOC 260 high, PM2.5 0.4, NOx 1");
  // portrait: two by two
  const p = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: { ...AIR, rooms }, size: { w: 820, h: 1180 } }));
  assert.match(p.host.querySelector('[data-widget="co2"]').shadowRoot.querySelector(".arow").getAttribute("style"), /repeat\(2,/);
});

test("air: without other readings no line; available with CO₂ or a reading", () => {
  const ctx = ctxOf(demoHass());
  const { host } = mountScreen("ambient-air", ctx);
  assert.equal(host.querySelector(".asa-line").hidden, true);
  assert.equal(pageOf("ambient-air").available(ctx), true);
  assert.equal(pageOf("ambient-air").available(ctxOf(demoHass(), { config: { ...CONFIG, rooms: [] } })), false);
});

// ---- Photos ----

test("photos: the photo whole over its blurred copy, filling the stage (bleed); the caption small bottom left; no buttons", () => {
  const hass = demoHass({ "sensor.r_series": st("x", { photos: ["a", "Albums/2025-07-12 Summer by the sea/IMG_0001.jpg", "c"], index: 1 }) });
  const ctx = ctxOf(hass);
  const page = pageOf("ambient-photos");
  const { host, handle } = mountScreen("ambient-photos", ctx);
  assert.equal(page.bleed, true);
  const root = host.querySelector(".aph");
  assert.equal(root.dataset.go, "photos");
  assert.ok(root.querySelector(".pf .pf-bg") && root.querySelector(".pf .pf-fg"));
  assert.equal(root.querySelector(".pf.on .pf-fg").getAttribute("src"), "http://ha.local/api/image_proxy/image.r_photo?token=x&v=2026-12-06T20%3A00%3A00");
  assert.equal(root.querySelector(".aph-cap b").textContent, "Summer by the sea");
  assert.match(root.querySelector(".aph-cap span").textContent, /12 July 2025/);
  assert.equal(root.querySelector("button"), null);
  assert.equal(page.views(ctx), 3);
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.aph \{[^}]*position: absolute;[^}]*inset: 0;/);
  assert.match(css, /\.aph-cap b \{[^}]*font-size: var\(--t-scr-cap\)/);
  assert.equal(page.title(ctx), "");
  assert.ok(handle.entities.includes("image.r_photo"));
});

test("photos: a sideways swipe steps the series through the step script", () => {
  const calls = [];
  const hass = Object.assign(demoHass({ "sensor.r_series": st("x", { photos: ["a", "b"], index: 0 }) }), { callService: (...a) => calls.push(a) });
  const ctx = ctxOf(hass);
  mountScreen("ambient-photos", ctx);
  pageOf("ambient-photos").step(1);
  assert.deepEqual(calls, [["script", "r_ng_photo_step", { dir: 1 }]]);
});

// ---- Calendar ----

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const iso = (d) => d.toISOString();
const ev = (summary, s, e) => ({ summary, start: { dateTime: iso(s) }, end: { dateTime: iso(e) } });
function calHass(events) {
  const hass = demoHass();
  hass.callApi = () => Promise.resolve(events);
  return hass;
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test("calendar: today's next events large (at most three), then tomorrow on one line; a tap opens Calendar", async () => {
  const events = [ev("Breakfast", at(6, 8), at(6, 9)), ev("Dinner with friends", at(6, 19), at(6, 22)), ev("Night walk", at(6, 22, 30), at(6, 23)),
    ev("Late film", at(6, 23, 10), at(6, 23, 50)), ev("Tea", at(6, 23, 55), at(6, 23, 59)), ev("Dentist", at(7, 9), at(7, 10)), ev("Football", at(7, 18), at(7, 19))];
  const ctx = ctxOf(calHass(events));
  const { host } = mountScreen("ambient-calendar", ctx);
  await settle(); await settle();
  assert.equal(host.querySelector(".acal").dataset.go, "calendar");
  assert.deepEqual(texts(host, ".acal-ev b"), ["Dinner with friends", "Night walk", "Late film"]);
  assert.deepEqual(texts(host, ".acal-ev .tm"), ["now", "22:30", "23:10"]);
  assert.equal(host.querySelector(".acal-next").textContent, "Tomorrow: 09:00 Dentist, 18:00 Football");
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.acal-ev \.tm \{[^}]*font-size: var\(--t-scr-time\)/);
  assert.match(css, /\.acal-ev b \{[^}]*font-size: var\(--t-scr-event\)/);
});

test("calendar: nothing planned today: a large line and the next event's day", async () => {
  const ctx = ctxOf(calHass([ev("Dentist", at(9, 9), at(9, 10))]));
  const { host } = mountScreen("ambient-calendar", ctx);
  await settle(); await settle();
  assert.equal(host.querySelector(".acal-none").textContent, "Nothing planned today");
  assert.equal(host.querySelectorAll(".acal-ev").length, 0);
  assert.equal(host.querySelector(".acal-next").textContent, "Next: Wednesday 9 December, 09:00 Dentist");
  const empty = mountScreen("ambient-calendar", ctxOf(calHass([])));
  await settle(); await settle();
  assert.equal(empty.host.querySelector(".acal-next").textContent, "Tomorrow: nothing planned");
});
