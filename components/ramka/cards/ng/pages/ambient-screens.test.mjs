// Ambient's own screens (one design, two distances): climate, air, photos, calendar, built to be
// read from across the room; each opens its Dashboard page on a tap.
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
beforeEach(() => { document.body.replaceChildren(); clearAirSeries(); clearHistory(); });
afterEach(() => { while (MOUNTED.length) MOUNTED.pop().destroy?.(); });

// ---- Climate ----

// n rooms with a temperature and a humidity, in order, with their states.
function manyRooms(n) {
  const rooms = Array.from({ length: n }, (_, i) => ({ id: `r${i + 1}`, name: `Room ${i + 1}`, temperature: `sensor.r${i + 1}_t`, humidity: `sensor.r${i + 1}_h` }));
  const states = Object.fromEntries(rooms.flatMap((r, i) => [[r.temperature, st((19 + (i % 5) * 0.7).toFixed(1))], [r.humidity, st(40 + i)]]));
  return { rooms, states };
}
const climateCtx = (n, opts = {}) => {
  const { rooms, states } = manyRooms(n);
  return ctxOf(demoHass({ ...states, "sensor.out_t": st("-3.4") }, { forecasts: { daily: [
    { datetime: new Date(2026, 11, 6, 12).toISOString(), temperature: 2, templow: -5 },
    { datetime: new Date(2026, 11, 7, 12).toISOString(), temperature: 4, templow: -1 },
  ] } }), { config: { ...CONFIG, rooms }, ...opts });
};
const gridOf = (host) => host.querySelector(".asc-grid");

test("climate (D): room tiles in config order, each its name, humidity, temperature and today's range; the outside on its sky; a tap opens Climate", async () => {
  const ctx = ctxOf(demoHass({ "sensor.out_t": st("-3.4"), "sensor.out_h": st("89") }));
  const { host, handle } = mountScreen("ambient-climate", ctx);
  const root = host.querySelector(".asc");
  assert.equal(root.dataset.go, "climate");
  assert.equal(root.dataset.level, "full");
  assert.deepEqual(texts(host, ".asc-room .n"), ["Living room", "Bedroom", "Office", "Hallway"]);
  assert.deepEqual(texts(host, ".asc-room .v"), ["22.0", "21.8", "21.4", "20.6"]);
  assert.deepEqual(texts(host, ".asc-room .h"), ["39 %", "", "", ""]);
  assert.equal(host.querySelector(".asc-more"), null);
  assert.equal(gridOf(host).style.getPropertyValue("--cols"), "2");
  assert.equal(gridOf(host).style.getPropertyValue("--rows"), "2");
  // The tint: a corner glow from the token scale, never a raw colour.
  assert.match(host.querySelector(".asc-room").style.getPropertyValue("--glow"), /var\(--temp-/);
  const out = host.querySelector(".asc-out");
  assert.equal(out.querySelector(".o-n").textContent, "Outside");
  assert.equal(out.querySelector(".o-v").textContent, "−3.4°");
  assert.equal(out.querySelector(".o-c").textContent, "Fog");
  assert.equal(out.dataset.sky, "fog");
  await tick(); await tick();
  // Today's range from the statistics: low – high with the now dot; the curve of the day.
  const room = host.querySelector(".asc-room");
  assert.equal(host.querySelector(".rb, .track"), null, "no range bar");
  // The day's highest and lowest point of the curve: a dot and its value, the high above, the low below.
  assert.match(room.querySelector(".mm .lb.mx").textContent, /^\d+\.\d°$/);
  assert.match(room.querySelector(".mm .lb.mn").textContent, /^\d+\.\d°$/);
  const [mx, mn] = ["mx", "mn"].map((k) => ({ x: parseFloat(room.querySelector(`.mm .pt.${k}`).style.getPropertyValue("--x")), y: parseFloat(room.querySelector(`.mm .pt.${k}`).style.getPropertyValue("--y")) }));
  assert.ok(mx.y < mn.y, "the high lies above the low");
  assert.ok(mx.x >= 0 && mx.x <= 100 && mn.x >= 0 && mn.x <= 100);
  assert.equal(room.querySelector(".mm .pt.mx").hidden, false);
  assert.match(host.querySelector(".asc-room svg.crv path.ln").getAttribute("d"), /^M/);
  assert.ok(handle.entities.includes("sensor.out_t") && handle.entities.includes("sensor.living_h") && handle.entities.includes("weather.home"));
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.asc-tile \.t \{[^}]*font-size: max\(var\(--v-scr-min\), min\(var\(--v-scr-temp\)/);
  assert.match(css, /\.asc-tile \.n \{[^}]*var\(--t-scr-name\)/);
  assert.match(css, /container-type: size/);
  assert.equal(pageOf("ambient-climate").title(ctx), "Climate");
});

// The outside as a room's tile: today's low–high as the slim bar with the now dot and the day's
// curve along the foot, on its sky; the condition and tomorrow kept.
test("climate: the outside tile has a room's anatomy, its range and curve from the outside sensor's statistics", async () => {
  const ctx = climateCtx(4);
  const { host } = mountScreen("ambient-climate", ctx);
  const out = host.querySelector(".asc-out");
  assert.deepEqual(texts(host, ".asc-out .o-l"), ["Tomorrow 4°"]);
  assert.equal(out.querySelector(".o-c").textContent, "Fog");
  await tick(); await tick();
  assert.equal(out.querySelector(".rb"), null, "no range bar");
  assert.match(out.querySelector(".mm .lb.mx").textContent, /^−?\d+\.\d°$/);
  assert.match(out.querySelector(".mm .lb.mn").textContent, /^−?\d+\.\d°$/);
  assert.match(out.querySelector("svg.crv path.ln").getAttribute("d"), /^M/);
  assert.match(out.querySelector("svg.crv path.ar").getAttribute("d"), /Z$/);
});

test("climate: without the outside's statistics there is no curve and no marks", () => {
  const ctx = climateCtx(4);
  ctx.hass.callWS = () => Promise.resolve({});
  const { host } = mountScreen("ambient-climate", ctx);
  assert.equal(host.querySelector(".asc-out .rb"), null);
  assert.equal(host.querySelector(".asc-out .mm .lb.mx").hidden, true);
  assert.equal(host.querySelector(".asc-out svg.crv path.ln").getAttribute("d"), null);
});

test("climate: the outside shrinks as the rooms do, the labels first, then the curve", () => {
  const css = mountScreen("ambient-climate", climateCtx(4)).host.querySelector("style").textContent;
  assert.match(css, /@container tile \(max-height: 230px\) \{[^}]*\.asc-out \.mm \.lb[^}]*display: none/);
  assert.match(css, /@container tile \(max-height: 150px\) \{ \.asc-tile svg\.crv, \.asc-tile \.mm \{ display: none; \} \}/);
  assert.match(css, /\.mm \.lb \{[^}]*font-size: var\(--t-scr-mm\)/);
});

test("climate shrinks by room count: 3×2 full, 4×2 without the bar, 4×3 dense, then 11 tiles and +N", () => {
  const shape = (n) => {
    const { host } = mountScreen("ambient-climate", climateCtx(n));
    const g = gridOf(host);
    return { cols: g.style.getPropertyValue("--cols"), rows: g.style.getPropertyValue("--rows"), level: host.querySelector(".asc").dataset.level,
      tiles: host.querySelectorAll(".asc-room").length, more: host.querySelector(".asc-more")?.querySelector(".mv")?.textContent ?? null };
  };
  assert.deepEqual(shape(6), { cols: "3", rows: "2", level: "full", tiles: 6, more: null });
  assert.deepEqual(shape(8), { cols: "4", rows: "2", level: "wide", tiles: 8, more: null });
  assert.deepEqual(shape(12), { cols: "4", rows: "3", level: "dense", tiles: 12, more: null });
  assert.deepEqual(shape(14), { cols: "4", rows: "3", level: "dense", tiles: 11, more: "+3" });
  const css = mountScreen("ambient-climate", climateCtx(8)).host.querySelector("style").textContent;
  assert.match(css, /@container tile \(max-height: [\d.]+px\) \{[^}]*\.mm \{ display: none; \}/);
});

test("climate: the last tile takes the empty cells of its row", () => {
  const { host } = mountScreen("ambient-climate", climateCtx(3));
  const tiles = host.querySelectorAll(".asc-room");
  assert.equal(tiles[2].style.gridColumn, "span 2");
  assert.equal(tiles[1].style.gridColumn, "");
});

test("climate portrait: the outside on top, the rooms in columns and rows swapped", () => {
  const { host } = mountScreen("ambient-climate", climateCtx(8, { size: { w: 820, h: 1180 } }));
  assert.equal(host.querySelector(".asc").dataset.orient, "portrait");
  assert.equal(gridOf(host).style.getPropertyValue("--cols"), "2");
  assert.equal(gridOf(host).style.getPropertyValue("--rows"), "4");
  assert.match(host.querySelector("style").textContent, /\.asc\[data-orient="portrait"\] \.asc-grid \{[^}]*grid-template-rows/);
  assert.equal(pageOf("ambient-climate").available(ctxOf(demoHass(), { config: { ...CONFIG, rooms: [] } })), false);
});

test("climate: never the outside as a room; without the sensor the weather's temperature", () => {
  const rooms = [...ROOMS, { id: "balcony", name: "Balcony", temperature: "sensor.out_t" }];
  const ctx = ctxOf(demoHass({ "sensor.out_t": st("-3.4") }), { config: { ...CONFIG, rooms, climate: { outside: { temperature: "sensor.out_t" } } } });
  assert.deepEqual(texts(mountScreen("ambient-climate", ctx).host, ".asc-room .n"), ["Living room", "Bedroom", "Office", "Hallway"]);
  const s = mountScreen("ambient-climate", ctxOf(demoHass(), { config: { ...CONFIG, climate: {} } }));
  assert.equal(s.host.querySelector(".asc-out .o-v").textContent, "−0.3°");
});

test("climate (A): left/right walk the rooms one at a time, the overview first; dots show the room", async () => {
  const ctx = ctxOf(demoHass());
  const page = pageOf("ambient-climate");
  assert.equal(page.views(ctx), 5, "four rooms and the overview");
  const { host } = mountScreen("ambient-climate", ctx);
  const root = host.querySelector(".asc");
  assert.equal(root.dataset.view, "overview");
  page.step(1);
  assert.equal(root.dataset.view, "room");
  const one = host.querySelector(".asc-one");
  assert.equal(one.querySelector(".n").textContent, "Living room");
  assert.equal(one.querySelector(".t").textContent, "22.0°");
  assert.equal(one.querySelector(".hum").textContent, "39 % humidity");
  assert.equal(one.querySelector(".hum b").textContent, "39 %");
  assert.deepEqual([...one.querySelectorAll(".one-dots i")].map((i) => i.className), ["cur", "", "", ""]);
  await tick(); await tick();
  assert.match(one.querySelector(".today").textContent, /^Today \d+\.\d–\d+\.\d°$/);
  page.step(1);
  assert.equal(one.querySelector(".n").textContent, "Bedroom");
  assert.equal(one.querySelector(".hum").hidden, true, "no humidity sensor: no line");
  page.step(-1); page.step(-1);
  assert.equal(root.dataset.view, "overview");
  page.step(-1);
  assert.equal(one.querySelector(".n").textContent, "Hallway", "from the overview back to the last room");
});

test("climate: the one-room chart marks the low and the high with their times and ends at now", async () => {
  const ctx = ctxOf(demoHass());
  const page = pageOf("ambient-climate");
  const { host } = mountScreen("ambient-climate", ctx);
  page.step(1);
  await tick(); await tick();
  const svg = host.querySelector("svg.one-c");
  assert.match(svg.querySelector("path.one-line").getAttribute("d"), /^M/);
  const labels = [...svg.querySelectorAll("text.ml")].map((t) => t.textContent);
  assert.equal(labels.length, 2);
  assert.match(labels.join(" "), /low \d\d:\d\d/);
  assert.match(labels.join(" "), /high \d\d:\d\d/);
  assert.ok(svg.querySelector("circle.nowdot"));
  assert.equal([...svg.querySelectorAll("text.hx")].at(-1).textContent, "now");
});

test("climate: a tap on +N opens the twelfth room in the one-room view, not the Dashboard", () => {
  const ctx = climateCtx(14);
  const { host } = mountScreen("ambient-climate", ctx);
  let reached = false, viewed = 0;
  host.addEventListener("click", () => { reached = true; });
  host.addEventListener("ramka-view", () => { viewed += 1; });
  host.querySelector(".asc-more").click();
  assert.equal(reached, false, "the tap stays on the screen");
  assert.equal(viewed, 1, "Ambient restarts its rotation timer");
  assert.equal(host.querySelector(".asc").dataset.view, "room");
  assert.equal(host.querySelector(".asc-one .n").textContent, "Room 12");
  assert.equal(pageOf("ambient-climate").views(ctx), 15);
});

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
  assert.match(css, /\.aph-cap b \{[^}]*font-size: var\(--t-cap-title\)/);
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
