// The Air screen's second view: the flat design the tiles replaced (pages/ambient-air-flat.js), kept
// whole for comparison; these are its tests from before the tiles, on the view a swipe steps to.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, hostOf, NOW, ROOMS, LIMITS } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { pageOf } from "../shell/pages.js";
import { WIDGETS } from "../widgets/index.js";
import { clearAirSeries } from "../widgets/air-data.js";
import { clearHistory } from "../widgets/history.js";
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
// Mounts the screen and steps once to its second view, as a swipe does.
function mountScreen(id, ctx) {
  const host = hostOf(1068, 586);
  const ref = { ctx };
  const handle = pageOf(id).mount(host, ctx, { widget: widget(ref) });
  MOUNTED.push(handle);
  pageOf(id).step(1);
  return { host, handle };
}
const texts = (host, sel) => [...host.querySelectorAll(sel)].map((n) => n.textContent.trim());

// Every screen mounted is destroyed after its test: the calendar's timers would keep the run alive.
const MOUNTED = [];
beforeEach(() => { document.body.replaceChildren(); clearAirSeries(); clearHistory(); });
afterEach(() => { while (MOUNTED.length) MOUNTED.pop().destroy?.(); });

// ---- Air ----

const AIR = {
  ...CONFIG,
  air: { rooms: [{ tiles: [{ name: "PM2.5", entity: "sensor.pm", unit: "µg/m³", digits: 1 }, { name: "VOC", entity: "sensor.voc" }, { name: "NOx", entity: "sensor.nox" }] }],
    policy: { voc: [150, 250], nox: [20, 150], pm2_5: [15, 35] } },
};
const AIR_STATES = { "sensor.pm": st("0.4"), "sensor.voc": st("138"), "sensor.nox": st("1") };

const tick = () => new Promise((r) => setTimeout(r, 0));
// A hass whose history has the living room's CO₂ under 1000 until 45 minutes ago and 1240 since,
// and whose hourly means put PM2.5 an hour ago well under its value now.
function historyHass(over = {}) {
  const h = demoHass({ ...AIR_STATES, "sensor.living_co2": st("1240"), ...over });
  const t0 = NOW.getTime();
  h.callWS = (req) => {
    if (req.type === "history/history_during_period") {
      const rows = Array.from({ length: 145 }, (_, i) => {
        const t = t0 - (144 - i) * 5 * 60e3;
        return { s: String(t >= t0 - 45 * 60e3 ? 1240 : 900), lu: t / 1000 };
      });
      return Promise.resolve({ "sensor.living_co2": rows });
    }
    const out = {};
    for (const id of req.statistic_ids) out[id] = Array.from({ length: 24 }, (_, i) => ({ start: t0 - (24 - i) * 3600e3, mean: id === "sensor.pm" ? 0.1 : id === "sensor.voc" ? 300 : 1 }));
    return Promise.resolve(out);
  };
  return h;
}
const ONE = { ...AIR, rooms: ROOMS.slice(0, 1), air: { ...AIR.air, rooms: [{ ...AIR.air.rooms[0], score: { entity: "sensor.score", unit: "/100", levels: [] } }] } };

test("air, one room: CO₂ at hero size with its word and limit, a 12 h trend, a tile per other reading; a tap opens Air", () => {
  const ctx = ctxOf(demoHass({ ...AIR_STATES, "sensor.score": st("72") }), { config: ONE });
  const { host, handle } = mountScreen("ambient-air", ctx);
  const root = host.querySelector(".asa");
  assert.equal(root.dataset.go, "air");
  assert.equal(root.dataset.mode, "detail");
  assert.equal(root.dataset.layout, "row");
  assert.equal(host.querySelectorAll(".asa-room").length, 1);
  assert.equal(host.querySelector(".asa-now .v").textContent, "642");
  assert.equal(host.querySelector(".asa-now .w").textContent, "good");
  assert.equal(host.querySelector(".asa-now .l").textContent, "limit 800");
  assert.ok(host.querySelector("svg.asa-trend"));
  assert.deepEqual(texts(host, ".asa-tile .n"), ["PM2.5", "VOC", "NOx", "Air quality"]);
  assert.deepEqual(texts(host, ".asa-tile .v"), ["0.4", "138", "1", "72"]);
  assert.deepEqual(texts(host, ".asa-tile small"), ["µg/m³", "/100"]);
  assert.deepEqual(texts(host, ".asa-tile .wt"), ["good", "good", "good", "fair"]);
  assert.equal(host.querySelector('[data-widget="co2"]'), null);
  assert.ok(["sensor.pm", "sensor.voc", "sensor.nox", "sensor.score", "sensor.living_co2"].every((id) => handle.entities.includes(id)));
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.asa-room \{[^}]*--hero: min\(var\(--v-scr-hero\)[^}]*--tile: min\(var\(--v-scr-tile\)/);
  assert.match(css, /\.asa-now \.v \{[^}]*font-size: var\(--hero\)/);
  assert.match(css, /\.asa-tile \.v \{[^}]*font-size: min\(var\(--tile\)/);
  assert.match(css, /\.ln \{[^}]*stroke-width: 5/);
  // Portrait: the value above its trend, the tiles two by two.
  const p = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: ONE, size: { w: 820, h: 1180 } }));
  assert.equal(p.host.querySelector(".asa").dataset.layout, "stack");
  assert.equal(p.host.querySelector(".asa-tiles").style.getPropertyValue("--cols"), "2");
});

test("air, one room: above the high limit coral, how long from the history; the trend drawn with both limits; 1 h arrows", async () => {
  const ctx = ctxOf(historyHass({ "sensor.pm": st("5") }), { config: ONE });
  const { host } = mountScreen("ambient-air", ctx);
  assert.equal(host.querySelector(".asa-now .l").textContent, "above 1200", "before the history arrives");
  await tick(); await tick(); await tick();
  const hero = host.querySelector(".asa-hero");
  assert.ok(hero.classList.contains("high"));
  assert.equal(hero.querySelector(".w").textContent, "high");
  assert.equal(hero.querySelector(".l").textContent, "above 1200 for 45 min");
  assert.equal(hero.querySelector("svg.arr").dataset.dir, "up");
  const svg = hero.querySelector("svg.asa-trend");
  assert.equal(svg.querySelectorAll("line.lim").length, 2);
  assert.ok(svg.querySelector("path.ln") && svg.querySelector("circle"));
  const arrows = [...host.querySelectorAll(".asa-tile svg.arr")].map((a) => a.dataset.dir ?? null);
  assert.deepEqual(arrows, ["up", "down", null, null], "PM2.5 up from 0.1, VOC down from 300, NOx steady, no score");
});

test("air, two rooms: a column each with its own CO₂ and readings", () => {
  const air = { ...AIR.air, rooms: [{ room: "bedroom", tiles: [{ name: "PM2.5", entity: "sensor.pm", digits: 1 }] }, { room: "living", tiles: [{ name: "VOC", entity: "sensor.voc" }] }] };
  const ctx = ctxOf(demoHass(AIR_STATES), { config: { ...AIR, rooms: ROOMS.slice(0, 2), air } });
  const { host } = mountScreen("ambient-air", ctx);
  assert.equal(host.querySelector(".asa").dataset.layout, "row");
  assert.deepEqual(texts(host, ".asa-now .n"), ["Living room · CO₂", "Bedroom · CO₂"]);
  assert.deepEqual(texts(host, ".asa-now .v"), ["642", "710"]);
  assert.deepEqual([...host.querySelectorAll(".asa-room")].map((r) => texts(r, ".asa-tile .n")), [["VOC"], ["PM2.5"]]);
});

test("air, three rooms or more: CO₂ per room large (up to four), each with its worst other reading as one line", () => {
  const ctx = ctxOf(demoHass({ ...AIR_STATES, "sensor.pm": st("20") }), { config: AIR });
  const { host, handle } = mountScreen("ambient-air", ctx);
  assert.equal(host.querySelector(".asa").dataset.go, "air");
  const co2 = host.querySelector('[data-widget="co2"]');
  assert.ok(co2.hasAttribute("data-far") && co2.hasAttribute("data-screen"));
  assert.deepEqual([...co2.shadowRoot.querySelectorAll(".ar")].map((r) => r.dataset.room), ["living", "bedroom", "office"]);
  // The air room names no room: its readings count for the first.
  assert.deepEqual([...co2.shadowRoot.querySelectorAll(".ar strong")].map((n) => n.textContent), ["PM2.5 20.0 · raised", "", ""]);
  assert.ok(["sensor.pm", "sensor.voc", "sensor.nox"].every((id) => handle.entities.includes(id)));
  const rooms = [...ROOMS.slice(0, 3), { ...ROOMS[3], co2: "sensor.hall_co2" }];
  const four = mountScreen("ambient-air", ctxOf(demoHass({ ...AIR_STATES, "sensor.hall_co2": st("700"), "sensor.voc": st("260") }), { config: { ...AIR, rooms } }));
  const block = four.host.querySelector('[data-widget="co2"]').shadowRoot;
  assert.equal(block.querySelectorAll(".ar").length, 4);
  assert.doesNotMatch(block.textContent, /\+\d/);
  const first = block.querySelector(".ar strong");
  assert.equal(first.textContent, "VOC 260 · high");
  assert.ok(first.classList.contains("high"));
  // portrait: two by two
  const p = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: { ...AIR, rooms }, size: { w: 820, h: 1180 } }));
  assert.match(p.host.querySelector('[data-widget="co2"]').shadowRoot.querySelector(".arow").getAttribute("style"), /repeat\(2,/);
});

test("air: without CO₂ the tiles alone; available with CO₂ or a reading", () => {
  const ctx = ctxOf(demoHass(AIR_STATES), { config: { ...AIR, rooms: [] } });
  const { host } = mountScreen("ambient-air", ctx);
  assert.equal(host.querySelector(".asa-hero"), null);
  assert.deepEqual(texts(host, ".asa-tile .n"), ["PM2.5", "VOC", "NOx"]);
  assert.equal(pageOf("ambient-air").available(ctxOf(demoHass())), true);
  assert.equal(pageOf("ambient-air").available(ctxOf(demoHass(), { config: { ...CONFIG, rooms: [] } })), false);
});
