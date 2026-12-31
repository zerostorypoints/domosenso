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

test("climate: every tile's curve lies in the band under its value (the outside's too), never over it", () => {
  const { host } = mountScreen("ambient-climate", climateCtx(4));
  for (const tile of host.querySelectorAll(".asc-room, .asc-out")) {
    const band = tile.querySelector(".band");
    assert.equal(band.parentElement, tile.querySelector(".asc-in"), "the band in the tile's flow");
    assert.ok(band.querySelector("svg.crv") && band.querySelector(".mm"));
  }
  const room = host.querySelector(".asc-room .asc-in");
  assert.deepEqual([...room.children].map((c) => c.className), ["hd", "t", "band"]);
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.asc-tile \.band \{[^}]*flex: 1 1 0;[^}]*max-height: min\(calc\(var\(--h-scr-curve\)/);
  assert.match(css, /\.mm \.lb \{[^}]*font-size: var\(--t-scr-mm\)/);
  assert.match(css, /@container tile \(min-aspect-ratio: 2 \/ 1\) \{ \.asc-out \.band \{ display: none; \} \}/);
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
  assert.match(css, /\.band:not\(\[data-show="labels"\]\) \.mm \.lb \{ display: none; \}/);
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
  const { host, handle } = mountScreen("ambient-climate", ctx);
  const root = host.querySelector(".asc");
  assert.equal(root.dataset.view, "overview");
  handle.step(1);
  assert.equal(root.dataset.view, "room");
  const one = host.querySelector(".asc-one");
  assert.equal(one.querySelector(".n").textContent, "Living room");
  assert.equal(one.querySelector(".t").textContent, "22.0°");
  assert.equal(one.querySelector(".hum").textContent, "39 % humidity");
  assert.equal(one.querySelector(".hum b").textContent, "39 %");
  assert.equal(handle.view(), 1, "the app's pager shows the first room");
  assert.equal(one.querySelector(".one-dots"), null);
  await tick(); await tick();
  assert.match(one.querySelector(".today").textContent, /^Today \d+\.\d–\d+\.\d°$/);
  handle.step(1);
  assert.equal(one.querySelector(".n").textContent, "Bedroom");
  assert.equal(one.querySelector(".hum").hidden, true, "no humidity sensor: no line");
  handle.step(-1); handle.step(-1);
  assert.equal(root.dataset.view, "overview");
  handle.step(-1);
  assert.equal(one.querySelector(".n").textContent, "Hallway", "from the overview back to the last room");
});

test("climate: the one-room chart marks the low and the high with their times and ends at now", async () => {
  const ctx = ctxOf(demoHass());
  const page = pageOf("ambient-climate");
  const { host, handle } = mountScreen("ambient-climate", ctx);
  handle.step(1);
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
const ticks = async () => { for (let i = 0; i < 4; i++) await tick(); };
// A hass whose hourly statistics since midnight give each sensor its day: the living room's CO₂
// from 700 at 01:00 up to 1300 at 18:00 and back down, the others flat at their value.
// `hours` replaces a sensor's day: {[id]: (i) => {mean, min?, max?}} for the hour i since midnight.
function statsHass(over = {}, hours = {}) {
  const h = demoHass({ ...AIR_STATES, ...over });
  const t0 = NOW.getTime();
  const co2 = (i) => (i === 18 ? 1300 : i === 1 ? 700 : 1000 + i * 5);
  h.callWS = (req) => {
    const out = {};
    const midnight = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()).getTime();
    for (const id of req.statistic_ids ?? []) {
      out[id] = Array.from({ length: 21 }, (_, i) => {
        if (hours[id]) { const r = hours[id](i); return { start: midnight + i * 3600e3, min: r.mean, max: r.mean, ...r }; }
        const mean = id === "sensor.living_co2" ? co2(i) : Number(h.states[id]?.state) || 1;
        return { start: midnight + i * 3600e3, mean, min: mean, max: mean };
      }).filter((r) => r.start < t0);
    }
    return Promise.resolve(out);
  };
  return h;
}
const ONE = { ...AIR, rooms: ROOMS.slice(0, 1), air: { ...AIR.air, rooms: [{ ...AIR.air.rooms[0], score: { entity: "sensor.score", unit: "/100", levels: [] } }] } };
const tilesOf = (host, sel = ".asa-tile") => [...host.querySelectorAll(sel)];

test("air, one room: CO₂ as the wide main tile over a row of the other readings, in Climate's tile anatomy; a tap opens Air", () => {
  const ctx = ctxOf(demoHass({ ...AIR_STATES, "sensor.score": st("72") }), { config: ONE });
  const { host, handle } = mountScreen("ambient-air", ctx);
  const root = host.querySelector(".asa");
  assert.equal(root.dataset.go, "air");
  assert.equal(root.dataset.mode, "main");
  const grid = root.querySelector(".asa-grid");
  assert.equal(grid.style.getPropertyValue("--cols"), "4");
  assert.equal(grid.style.getPropertyValue("--rows"), "minmax(0, 1.4fr) minmax(0, 1fr)");
  const main = host.querySelector(".asa-main");
  assert.equal(main.style.gridColumn, "span 4");
  assert.equal(main.querySelector(".n").textContent, "CO₂");
  assert.equal(main.querySelector(".h").textContent, "", "good goes without saying");
  assert.equal(main.querySelector(".v").textContent, "642");
  assert.equal(main.querySelector(".u").textContent, "ppm");
  assert.ok(main.querySelector("i.glow") && main.querySelector("svg.crv") && main.querySelector(".mm"));
  assert.deepEqual(texts(host, ".asa-read .n"), ["PM2.5", "VOC", "NOx", "Air quality"]);
  assert.deepEqual(texts(host, ".asa-read .v"), ["0.4", "138", "1", "72"]);
  assert.deepEqual(texts(host, ".asa-read .u"), ["µg/m³", "", "", "/100"]);
  assert.deepEqual(texts(host, ".asa-read .h"), ["", "", "", ""]);
  assert.ok(["sensor.pm", "sensor.voc", "sensor.nox", "sensor.score", "sensor.living_co2"].every((id) => handle.entities.includes(id)));
  // Climate's tile language: the same anatomy and type tokens (widgets/tile-curve.js).
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.asa-tile \{[^}]*border-radius: var\(--r-grid\)[^}]*container-type: size/);
  assert.match(css, /\.asa-tile \.n \{[^}]*var\(--t-scr-name\)/);
  assert.match(css, /\.asa-main \.t \{[^}]*var\(--v-scr-hero\)/);
  assert.match(css, /\.asa-tile \.glow \{[^}]*var\(--glow\)/);
  assert.match(css, /\.mm \.lb \{[^}]*font-size: var\(--t-scr-mm\)/);
  // Portrait: the readings two by two under the main tile.
  const p = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: ONE, size: { w: 820, h: 1180 } }));
  const pg = p.host.querySelector(".asa-grid");
  assert.equal(pg.style.getPropertyValue("--cols"), "2");
  assert.equal(pg.style.getPropertyValue("--rows").split(") ").length, 3);
});

test("air: the tile's glow follows its status (neutral, amber, coral) at Climate's strength; only the value takes the colour", () => {
  const ctx = ctxOf(demoHass({ ...AIR_STATES, "sensor.living_co2": st("1240"), "sensor.pm": st("20"), "sensor.voc": st("138") }), { config: ONE });
  const { host } = mountScreen("ambient-air", ctx);
  const [main, pm, voc] = tilesOf(host);
  assert.equal(main.dataset.level, "high");
  assert.equal(main.style.getPropertyValue("--glow"), "color-mix(in oklab, var(--alert) 16%, transparent)");
  assert.equal(pm.dataset.level, "raised");
  assert.equal(pm.querySelector(".h").textContent, "", "no status word: the colour says it");
  assert.equal(pm.style.getPropertyValue("--glow"), "color-mix(in oklab, var(--raised) 16%, transparent)");
  assert.equal(voc.dataset.level, "good");
  assert.equal(voc.style.getPropertyValue("--glow"), "color-mix(in oklab, var(--temp-neutral) 16%, transparent)");
  const css = host.querySelector("style").textContent;
  assert.match(css, /\.asa-tile\[data-level="high"\] \.t \.v \{ color: var\(--alert\); \}/);
  assert.match(css, /\.asa-tile\[data-level="raised"\] \.t \.v \{ color: var\(--raised\); \}/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
});

test("air: the main tile's curve of the day with its low and high marked, the limits across it, coloured above them", async () => {
  const ctx = ctxOf(statsHass({ "sensor.living_co2": st("1100") }), { config: ONE });
  const { host } = mountScreen("ambient-air", ctx);
  const main = host.querySelector(".asa-main");
  assert.equal(main.querySelector(".mm .pt.mx").hidden, true, "no marks before the statistics");
  await ticks();
  assert.equal(main.querySelector(".mm .lb.mx").textContent, "1300");
  assert.equal(main.querySelector(".mm .lb.mn").textContent, "700");
  const [mx, mn] = ["mx", "mn"].map((k) => main.querySelector(`.mm .pt.${k}`).style);
  assert.ok(parseFloat(mx.getPropertyValue("--y")) < parseFloat(mn.getPropertyValue("--y")), "the high above the low");
  assert.ok(parseFloat(mx.getPropertyValue("--x")) > parseFloat(mn.getPropertyValue("--x")), "the high later in the day");
  const svg = main.querySelector("svg.crv");
  assert.equal(svg.querySelectorAll("line.lim").length, 2, "800 and 1200 inside the day's 700–1300");
  assert.match(svg.querySelector("path.ln").getAttribute("stroke"), /^url\(#ng-lvl-/);
  // The soft area neutral; the hours past 800 (all but 01:00) amber, the hour past 1200 (18:00)
  // coral: patches of the whole area under the line, under the line itself.
  assert.equal(svg.querySelector("path.ar").getAttribute("mask"), null);
  assert.deepEqual([...svg.querySelectorAll("path")].map((p) => p.getAttribute("class")), ["ar", "ex raised", "ex high", "ln"]);
  assert.equal(svg.querySelector("path.ex.raised").getAttribute("fill"), "var(--raised)");
  assert.equal(svg.querySelector("path.ex.high").getAttribute("fill"), "var(--alert)");
  assert.match(svg.querySelector("path.ex.high").getAttribute("style"), /fill-opacity: var\(--exceed-fill-opacity\)/);
  const H = Number(svg.getAttribute("viewBox").split(" ")[3]);
  const rects = (cls) => [...svg.querySelectorAll(`${svg.querySelector(`path.ex.${cls}`).getAttribute("clip-path").slice(4, -1)} rect`)]
    .map((r) => ({ x: Number(r.getAttribute("x")), w: Number(r.getAttribute("width")), y: Number(r.getAttribute("y")), h: Number(r.getAttribute("height")) }));
  assert.equal(rects("raised").length, 3, "00:00, 02:00–17:00, 19:00–now");
  assert.equal(rects("high").length, 1);
  assert.ok([...rects("raised"), ...rects("high")].every((r) => r.y === 0 && r.h === H), "the full height, the area clipped by the line");
  // The coral patch: 18:00's hour, half-way to its neighbours.
  const W = Number(svg.getAttribute("viewBox").split(" ")[2]);
  const xOf = (h) => (W * (h - 0.5)) / (21 + 13 / 60 - 0.5);
  const [hp] = rects("high");
  assert.ok(Math.abs(hp.x - xOf(18)) < 0.2 && Math.abs(hp.x + hp.w - xOf(19)) < 0.2, `${hp.x}..${hp.x + hp.w}`);
  // A calm reading: a flat day shows its high only, no limit inside its range.
  const voc = host.querySelector('.asa-read[data-kind="voc"]');
  assert.equal(voc.querySelector(".mm .pt.mx").hidden, false);
  assert.equal(voc.querySelector(".mm .pt.mn").hidden, true);
  assert.equal(voc.querySelectorAll("svg.crv line.lim").length, 0);
});

test("air: the line decides the fill; a spike inside an hour that the line does not show colours nothing", async () => {
  // The means stay at 700; one hour's max reaches 1250 (a 20-minute spike): the line stays under every limit.
  const spike = { "sensor.living_co2": (i) => ({ mean: 700 + (i % 3) * 10, max: i === 10 ? 1250 : 720 }) };
  const { host } = mountScreen("ambient-air", ctxOf(statsHass({ "sensor.living_co2": st("700") }, spike), { config: ONE }));
  await ticks();
  const main = host.querySelector(".asa-main");
  assert.equal(main.querySelector(".mm .lb.mx").textContent, "720", "the line's high is a mean");
  assert.equal(main.querySelectorAll("svg.crv path.ex").length, 0, "no colour where the line is under the limit");
  // The line itself past the limits: coral for the hour past high, amber around it past raised only.
  clearHistory();
  const hot = { "sensor.living_co2": (i) => ({ mean: i === 10 ? 1250 : i === 9 || i === 11 ? 900 : 700, max: 1300 }) };
  const over = mountScreen("ambient-air", ctxOf(statsHass({ "sensor.living_co2": st("700") }, hot), { config: ONE }));
  await ticks();
  const fills = [...over.host.querySelectorAll(".asa-main svg.crv path.ex")];
  assert.deepEqual(fills.map((p) => p.getAttribute("class")), ["ex raised", "ex high"]);
  const svg = over.host.querySelector(".asa-main svg.crv");
  assert.equal(svg.querySelectorAll(`${fills[0].getAttribute("clip-path").slice(4, -1)} rect`).length, 2, "amber either side of the coral hour");
  assert.equal(svg.querySelectorAll(`${fills[1].getAttribute("clip-path").slice(4, -1)} rect`).length, 1);
});

test("air: the score (lower is worse) patches the hours whose line passed its limits", async () => {
  const hours = { "sensor.score": (i) => ({ mean: i === 12 ? 55 : i === 13 ? 70 : 84, min: 40 }) };
  const { host } = mountScreen("ambient-air", ctxOf(statsHass({ "sensor.score": st("85") }, hours), { config: ONE }));
  await ticks();
  const svg = host.querySelector('.asa-read[data-kind="score"] svg.crv');
  const fills = [...svg.querySelectorAll("path.ex")];
  assert.deepEqual(fills.map((p) => p.getAttribute("class")), ["ex raised", "ex high"], "13:00 under 80, 12:00 under 60");
  for (const f of fills) assert.equal(svg.querySelectorAll(`${f.getAttribute("clip-path").slice(4, -1)} rect`).length, 1);
});

test("air: a reading missing (no sensor, or its show helper off) has no tile, and the row has no hole", () => {
  const cfg = { ...ONE, air: { ...ONE.air, rooms: [{ tiles: [{ name: "PM2.5", entity: "sensor.pm", digits: 1 }, { name: "VOC", entity: "sensor.voc", show: "input_boolean.voc" }] }] } };
  const ctx = ctxOf(demoHass({ ...AIR_STATES, "input_boolean.voc": st("off") }), { config: cfg });
  const { host } = mountScreen("ambient-air", ctx);
  assert.deepEqual(texts(host, ".asa-read .n"), ["PM2.5"]);
  assert.equal(host.querySelector(".asa-grid").style.getPropertyValue("--cols"), "1");
  // Three readings in a portrait row of two: the third takes the row.
  const three = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: { ...AIR, rooms: ROOMS.slice(0, 1) }, size: { w: 820, h: 1180 } }));
  const reads = tilesOf(three.host, ".asa-read");
  assert.equal(reads.length, 3);
  assert.equal(reads[2].style.gridColumn, "span 2");
  // Without CO₂: the readings alone.
  const none = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: { ...AIR, rooms: [] } }));
  assert.equal(none.host.querySelector(".asa").dataset.mode, "readings");
  assert.equal(none.host.querySelector(".asa-room"), null);
  assert.deepEqual(texts(none.host, ".asa-read .n"), ["PM2.5", "VOC", "NOx"]);
  assert.equal(pageOf("ambient-air").available(ctxOf(demoHass())), true);
  assert.equal(pageOf("ambient-air").available(ctxOf(demoHass(), { config: { ...CONFIG, rooms: [] } })), false);
});

test("air, several rooms: a tile per room for its CO₂ in Climate's grid, then the readings, a reading's room named when they differ", () => {
  const ctx = ctxOf(demoHass({ ...AIR_STATES, "sensor.pm": st("20") }), { config: AIR });
  const { host } = mountScreen("ambient-air", ctx);
  assert.equal(host.querySelector(".asa").dataset.mode, "rooms");
  assert.deepEqual(texts(host, ".asa-room .n"), ["Living room", "Bedroom", "Office"]);
  assert.deepEqual(texts(host, ".asa-room .v"), ["642", "710", "1240"]);
  assert.deepEqual(texts(host, ".asa-room .h"), ["", "", ""], "past the high limit the coral value says it: no word");
  assert.ok(tilesOf(host, ".asa-room").every((t) => t.querySelector("svg.crv") && t.querySelector(".mm")));
  // 3 rooms: 2 × 2 with the last taking the empty cell; the readings' row of three: 6 columns.
  const grid = host.querySelector(".asa-grid");
  assert.equal(grid.style.getPropertyValue("--cols"), "6");
  assert.deepEqual(tilesOf(host, ".asa-room").map((t) => t.style.gridColumn), ["span 3", "span 3", "span 6"]);
  assert.deepEqual(texts(host, ".asa-read .n"), ["PM2.5", "VOC", "NOx"]);
  // Readings of two rooms name their room.
  const air = { ...AIR.air, rooms: [{ room: "bedroom", tiles: [{ name: "PM2.5", entity: "sensor.pm", digits: 1 }] }, { room: "living", tiles: [{ name: "VOC", entity: "sensor.voc" }] }] };
  const two = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: { ...AIR, rooms: ROOMS.slice(0, 2), air } }));
  assert.deepEqual(texts(two.host, ".asa-room .n"), ["Living room", "Bedroom"]);
  assert.deepEqual(texts(two.host, ".asa-read .n"), ["VOC · Living room", "PM2.5 · Bedroom"]);
});

test("air, many rooms: Climate's grid shrinks, two rows of rooms over the readings, then +N; the curve in the band under the value", async () => {
  const { airGrid } = await import("./ambient-air.js");
  assert.deepEqual(pick(airGrid(6, 4)), { cols: 12, rows: 3, rooms: "3×2", reads: "4×1", level: "dense", more: 0 });
  assert.deepEqual(pick(airGrid(8, 4)), { cols: 4, rows: 3, rooms: "4×2", reads: "4×1", level: "dense", more: 0 });
  assert.deepEqual(pick(airGrid(11, 4)), { cols: 4, rows: 3, rooms: "4×2", reads: "4×1", level: "dense", more: 4 });
  assert.deepEqual(pick(airGrid(11, 0)), { cols: 4, rows: 3, rooms: "4×3", reads: "0×0", level: "dense", more: 0 });
  assert.deepEqual(pick(airGrid(14, 0)), { cols: 4, rows: 3, rooms: "4×3", reads: "0×0", level: "dense", more: 3 });
  assert.deepEqual(pick(airGrid(4, 2)), { cols: 2, rows: 3, rooms: "2×2", reads: "2×1", level: "dense", more: 0 });
  assert.deepEqual(pick(airGrid(2, 4)), { cols: 4, rows: 2, rooms: "2×1", reads: "4×1", level: "full", more: 0 });
  assert.deepEqual(pick(airGrid(6, 4, "portrait")), { cols: 2, rows: 5, rooms: "2×3", reads: "2×2", level: "dense", more: 0 });
  // Mounted: 11 rooms with readings, 7 room tiles and "+4", nothing left over in the grid.
  const rooms = Array.from({ length: 11 }, (_, i) => ({ id: `a${i}`, name: `Room ${i + 1}`, co2: `sensor.a${i}_co2` }));
  const states = Object.fromEntries(rooms.map((r, i) => [r.co2, st(600 + i * 70)]));
  const { host } = mountScreen("ambient-air", ctxOf(demoHass({ ...AIR_STATES, ...states }), { config: { ...AIR, rooms } }));
  assert.equal(host.querySelector(".asa").dataset.level, "dense");
  assert.equal(host.querySelectorAll(".asa-room").length, 7);
  assert.equal(host.querySelector(".asa-more .mv").textContent, "+4");
  assert.equal(host.querySelectorAll(".asa-read").length, 3);
  const css = host.querySelector("style").textContent;
  assert.deepEqual([...host.querySelector(".asa-room .asa-in").children].map((c) => c.className), ["hd", "t", "band"]);
  assert.match(css, /\.asa-tile \.band \{[^}]*flex: 1 1 0;/);
  assert.match(css, /\.asa-tile \.t \{[^}]*max\(var\(--v-scr-min\)/);
});
test("air: one view, the tiles; no sideways steps", () => {
  const page = pageOf("ambient-air");
  assert.equal(page.views?.(ctxOf(demoHass(AIR_STATES), { config: ONE })) ?? 1, 1);
  assert.equal(page.step, undefined);
  const { host } = mountScreen("ambient-air", ctxOf(demoHass(AIR_STATES), { config: ONE }));
  assert.ok(host.querySelector(".asa-main"));
  assert.equal(host.querySelector(".asa-hero"), null);
});

const pick = (g) => ({ cols: g.cols, rows: g.rows.length, rooms: `${g.rooms.cols}×${g.rooms.rows}`, reads: `${g.reads.cols}×${g.reads.rows}`, level: g.level, more: g.rooms.more });

// ---- Photos ----

test("photos: the photo whole over its blurred copy, filling the stage (bleed); the caption small bottom left; no buttons", () => {
  const hass = demoHass({ "sensor.r_series": st("x", { photos: ["a", "Albums/2025-07-12 Summer by the sea/IMG_0001.jpg", "c"], index: 1 }) });
  const ctx = ctxOf(hass);
  const page = pageOf("ambient-photos");
  const { host, handle } = mountScreen("ambient-photos", ctx);
  assert.equal(page.bleed, true);
  const root = host.querySelector(".aph");
  assert.equal(root.dataset.go, "home");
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

test("M1 Ambient labels competing sources even without CO₂", () => {
  const config = { air: { rooms: ["Desk", "Window"].map(label => ({ room: "office", label,
    tiles: [{ name: "PM2.5", entity: "sensor." + label.toLowerCase() }] })) } };
  const { host } = mountScreen("ambient-air", ctxOf(demoHass({ "sensor.desk": st(33), "sensor.window": st(7) }), { config }));
  assert.deepEqual(texts(host, ".asa-read .n"), ["PM2.5 · Desk", "PM2.5 · Window"]);
  assert.deepEqual(texts(host, ".asa-read .v"), ["33", "7"]);
});

test("two Climate screens step and report their own room", () => {
  const a = mountScreen("ambient-climate",ctxOf(demoHass()));
  const b = mountScreen("ambient-climate",ctxOf(demoHass()));
  a.handle.step(1);
  assert.equal(a.handle.view(),1);
  assert.equal(b.handle.view(),0);
  assert.equal(b.host.querySelector(".asc").dataset.view,"overview");
});

test("a 44-minute Recorder gap splits both stroke and fill in Air and Climate tiles", async () => {
  const hass = statsHass();
  const base = hass.callWS;
  const lost = new Date(2026, 11, 6, 17, 47).getTime() / 1000;
  hass.callWS = q => q.entity_ids ? Object.fromEntries(q.entity_ids.map(id => [id, [
    {s:"unknown", lu:lost}, {s:"20", lu:lost + 44*60},
  ]])) : base(q);
  for (const [screen, selector] of [["air", ".asa-main"], ["air", ".asa-read"], ["climate", ".asc-room"]]) {
    const { host } = mountScreen("ambient-" + screen, ctxOf(hass, { config: ONE }));
    await ticks();
    const svg = host.querySelector(selector + " svg.crv");
    for (const cls of ["ln", "ar"]) {
      const d = svg.querySelector("." + cls).getAttribute("d");
      assert.equal(d.match(/M/g).length, 2, selector + " " + cls);
      if (cls === "ar") assert.equal(d.match(/Z/g).length, 2);
    }
    for (const patch of svg.querySelectorAll(".ex")) assert.equal(patch.getAttribute("d").match(/M/g).length, 1);
  }
});
