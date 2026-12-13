import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, hostOf } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { hasPage, registerPage, clearPages } from "../shell/pages.js";
import { CLIMATE } from "./climate.js";
import { clearWeek } from "../widgets/climate-data.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const CLIMATE_CFG = {
  rooms: [
    { name: "Living room", color: 1, temperature: "sensor.living_t", humidity: "sensor.living_h" },
    { name: "Bedroom", color: 2, temperature: "sensor.bed_t" },
  ],
  widgets: { entity: "sensor.r_climate_rooms", slots: "input_number.r_climate_slots" },
  pressure: "sensor.press",
  outside: { temperature: "sensor.out_t" },
};
const CONFIG = { weather: "weather.home", climate: CLIMATE_CFG };

function ctxOf(hass, config = CONFIG, sub = null, size = { w: 1180, h: 820 }) {
  return Object.assign(makeContext({ hass, config, navigate() {}, openSheet() {}, size }), { route: { page: "climate", sub } });
}
// The app's widget(): mounts the module into its host and records the handles.
function widgets() {
  const live = new Set();
  const widget = (mod, el, opts) => {
    const inner = mod.mount(el, ctx, opts);
    const h = { entities: inner.entities, update: (c) => inner.update(c), destroy: () => { live.delete(h); inner.destroy(); } };
    live.add(h);
    return h;
  };
  let ctx;
  return { live, widget, setCtx: (c) => { ctx = c; } };
}

beforeEach(() => {
  clearWeek();
  clearPages();
  registerPage("climate", CLIMATE);
});

test("page not registered without its source", () => {
  const hass = demoHass();
  assert.equal(hasPage("climate", ctxOf(hass, {})), false);
  assert.equal(hasPage("climate", ctxOf(hass, { climate: { rooms: [{ name: "Cellar", humidity: "sensor.x" }] } })), false);
  assert.equal(hasPage("climate", ctxOf(hass)), true);
});

test("the page mounts the chart, outside, humidity and rooms, with its header", () => {
  const hass = demoHass({ "sensor.out_t": st(-0.3) });
  const ctx = ctxOf(hass);
  const w = widgets();
  w.setCtx(ctx);
  const host = hostOf(600, 300);
  const page = CLIMATE.mount(host, ctx, { widget: w.widget });
  assert.equal(w.live.size, 4);
  assert.equal(host.querySelectorAll(".clim .ccol .cchart, .clim .cpair > div, .clim .crooms").length, 4);
  assert.equal(CLIMATE.title(ctx), "Climate");
  assert.equal(CLIMATE.sentence(ctx), "Inside 21.9° on average, outside −0.3°");
  assert.deepEqual(CLIMATE.switch(ctx).map((s) => [s.sub, s.label]), [["day", "24 h"], ["week", "7 days"]]);
  assert.ok(page.entities.includes("sensor.r_climate_rooms"));
  for (const h of [...w.live]) h.destroy();
  page.destroy();
});

test("Climate fetches at most once per 5 min per series set, across the switch and updates", async () => {
  const calls = [];
  const hass = demoHass({ "sensor.out_t": st(-0.3) }, { calls });
  const w = widgets();
  let ctx = ctxOf(hass);
  w.setCtx(ctx);
  const page = CLIMATE.mount(hostOf(600, 300), ctx, { widget: w.widget });
  for (const sub of ["week", "day", "week", null]) {
    ctx = ctxOf(hass, CONFIG, sub);
    page.update(ctx);
    for (const h of w.live) h.update(ctx);
  }
  await new Promise((r) => setTimeout(r, 0));
  const stats = calls.filter((c) => c.type === "recorder/statistics_during_period");
  assert.equal(stats.length, 1);
  assert.deepEqual(stats[0].statistic_ids, ["sensor.bed_t", "sensor.living_t", "sensor.out_t"]);
});

test("the settings page's widgets replace the rooms, and a change rebuilds the cards", () => {
  const states = { "sensor.r_climate_rooms": st(1, { rooms: [{ type: "temperature", label: "Study", main: "sensor.office_t" }] }) };
  const hass = demoHass(states);
  const w = widgets();
  const ctx = ctxOf(hass);
  w.setCtx(ctx);
  const host = hostOf(600, 300);
  const page = CLIMATE.mount(host, ctx, { widget: w.widget });
  const names = () => [...host.querySelector(".crooms").shadowRoot.querySelectorAll(".rm .n")].map((n) => n.textContent);
  assert.deepEqual(names(), ["Study"]);
  // No room has a humidity: the outside card alone fills the pair.
  assert.ok(host.querySelector(".cpair").classList.contains("one"));
  const hass2 = demoHass({ "sensor.r_climate_rooms": st(1, { rooms: [] }) });
  const ctx2 = ctxOf(hass2);
  w.setCtx(ctx2);
  page.update(ctx2);
  assert.deepEqual(names(), ["Living room", "Bedroom"]);
  // Outside once: its own card, not a row of the rooms list.
  assert.equal([...host.querySelectorAll(".cout")].length, 1);
  assert.equal(w.live.size, 4);
});

test("portrait stacks the rooms under the chart", () => {
  const ctx = ctxOf(demoHass(), CONFIG, null, { w: 820, h: 1180 });
  const w = widgets();
  w.setCtx(ctx);
  const host = hostOf(600, 300);
  CLIMATE.mount(host, ctx, { widget: w.widget });
  assert.equal(host.querySelector(".clim").dataset.orient, "portrait");
  assert.equal(host.querySelector(".crooms").dataset.orient, "portrait");
});

test("a settings widget on the outside sensor is no room: not in the Rooms list, the chart's legend or the humidity range", () => {
  const states = {
    "sensor.r_climate_rooms": st(3, { rooms: [
      { type: "temperature", label: "Study", main: "sensor.office_t" },
      { type: "temperature", label: "Balcony", main: "sensor.out_t", extra: "sensor.out_h" },
      { type: "temperature", label: "Living room", main: "sensor.living_t", extra: "sensor.living_h" },
    ] }),
    "sensor.out_t": st("-3.4"), "sensor.out_h": st("89"),
  };
  const config = { ...CONFIG, climate: { ...CLIMATE_CFG, outside: { temperature: "sensor.out_t", humidity: "sensor.out_h" } } };
  const ctx = ctxOf(demoHass(states), config);
  const w = widgets();
  w.setCtx(ctx);
  const host = hostOf(1100, 600);
  CLIMATE.mount(host, ctx, { widget: w.widget });
  const names = [...host.querySelector(".crooms").shadowRoot.querySelectorAll(".rm .n")].map((n) => n.textContent);
  assert.deepEqual(names, ["Study", "Living room"]);
  assert.doesNotMatch(host.querySelector(".cchart").shadowRoot.textContent, /Balcony/);
  assert.equal(host.querySelector(".chum").shadowRoot.querySelector(".big").textContent, "39%");
});

test("Outside and Humidity's row grows with its cards: the frost sentence is never cut off", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./climate.js", import.meta.url), "utf8");
  const rule = src.match(/\n\.clim \.cpair \{([^}]*)\}/)[1];
  assert.match(rule, /min-height: 196px/);
  assert.doesNotMatch(rule, /(^|[ ;])height:/);
});
