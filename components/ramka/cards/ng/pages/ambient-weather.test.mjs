import { test } from "node:test";
import assert from "node:assert/strict";
import { ctxOf, demoHass, hostOf } from "../widgets/testing/demo.mjs";
import { forecastDays, forecastPage, lightOf } from "./ambient-weather.js";
import { mapGrid, radarFrame } from "./ambient-radar.js";

const start = Date.UTC(2026, 11, 28);
const hours = () => ({
  time: Array.from({ length: 192 }, (_, i) => start / 1000 + i * 3600),
  temperature_2m: Array(192).fill(5), precipitation_probability: Array(192).fill(0), weather_code: Array(192).fill(3)
});

test("five future local days across New Year, rain belongs to the preceding hour, night to the following dawn", () => {
  const h = hours();
  h.precipitation_probability[32] = 99;
  h.precipitation_probability[33] = 15;
  h.precipitation_probability[44] = 60;
  h.precipitation_probability[45] = 99;
  h.temperature_2m[48] = -3;
  h.temperature_2m[33] = 13;
  const days = forecastDays(h, "UTC", start);
  assert.equal(days.length, 5);
  assert.equal(days[4].date.toISOString().slice(0, 10), "2027-01-02");
  assert.deepEqual([days[0].high, days[0].low, days[0].chance], [13, -3, 60]);
  assert.equal(days[0].slots.length, 12);
  assert.equal(days[0].slots[0], 15);
  assert.equal(days[0].slots[11], 60);
  h.precipitation_probability[44] = null;
  assert.equal(forecastDays(h, "UTC", start)[0].chance, null);
  assert.equal(forecastDays({}, "UTC", start)[0].low, null);
});

test("hourly chances use a fixed percent scale and never turn millimetres or missing values into percentages", () => {
  const h = hours();
  h.precipitation_probability[33] = 35;
  h.precipitation_probability[34] = 100;
  const day = () => forecastDays(h, "UTC", start)[0];
  assert.equal(day().chance, 100);
  assert.equal(day().sky, "cloudy");
  for (const bad of [101, -1, "35", null]) {
    h.precipitation_probability[34] = bad;
    assert.equal(day().chance, null);
    assert.equal(day().slots[1], null);
  }
  delete h.precipitation_probability;
  h.precipitation = Array(192).fill(2);
  assert.equal(day().chance, null);
});

test("forecast cards and hour bars show absolute chances including zero", () => {
  const h = hours();
  h.precipitation_probability[36] = 35;
  const host = hostOf(1024, 560);
  const c = ctxOf(demoHass({ "sensor.hours": { state: new Date(start).toISOString(), attributes: { hourly: h } } }));
  const view = forecastPage({ entity: "sensor.hours", city: "Demo", now: () => start }).mount(host, c);
  try {
    assert.match(host.querySelector(".wx-amount").textContent, /35%/);
    host.querySelector("[data-day]").click();
    assert.match(host.querySelector(".wx-hours").textContent, /0%/);
    assert.equal(host.querySelector(".wx-slot.wx-wet b").getAttribute("style"), "--amount:35%");
    assert.doesNotMatch(host.textContent, / mm/);
  } finally { view.destroy(); }
});

test("a short or long night is grouped by the home's clock", () => {
  for (const month of [2, 9]) {
    const base = Date.UTC(2026, month, month === 2 ? 27 : 23);
    const h = hours();
    h.time = h.time.map(t => t + (base - start) / 1000);
    h.temperature_2m[48 + (month === 2 ? 5 : 6)] = -4;
    assert.equal(forecastDays(h, "Europe/Berlin", base)[0].low, -4);
  }
});

test("tap and sideways swipe select dates without opening the dashboard", () => {
  const host = hostOf(1024, 560);
  const c = ctxOf(demoHass({ "sensor.hours": { state: new Date(start).toISOString(), attributes: { hourly: hours() } } }));
  const page = forecastPage({ entity: "sensor.hours", city: "Demo", now: () => start });
  const view = page.mount(host, c);
  let bubbled = false;
  host.addEventListener("click", () => { bubbled = true; });
  const buttons = host.querySelectorAll('[role="tab"][data-day]');
  assert.equal(buttons.length, 5);
  buttons[4].click();
  assert.equal(bubbled, false);
  assert.equal(view.view(), 5);
  view.step(1);
  assert.equal(view.view(), 0);
  assert.equal(host.querySelectorAll(".wx-slot").length, 12);
  view.destroy();
});

test("radar and satellite share Mercator bounds, untrusted or expired frames are rejected", () => {
  const grid = mapGrid(48, 10);
  const [x, y] = grid.position(48, 10);
  assert.ok(x > 24 && x < 76 && y > 24 && y < 76);
  assert.equal(grid.tiles.length, 4);
  const data = { host: "https://tilecache.rainviewer.com", radar: { past: [{ time: start / 1000, path: "/v2/radar/1ab" }] } };
  assert.ok(radarFrame(data, start));
  assert.equal(radarFrame(data, start + 7200000), null);
  assert.equal(radarFrame({ ...data, host: "https://example.com" }, start), null);
});

test("the detail map anchors the radar and nearby towns to the same point without stretching axes", async () => {
  const { detailGrid } = await import("./ambient-radar.js");
  const layout = detailGrid(39, 61, 2.5);
  assert.deepEqual(layout.position(39, 61), [50, 50]);
  assert.deepEqual(layout.position(49, 56), [75, 37.5]);
  assert.equal(layout.size, 250);
  assert.equal(layout.left + 0.39 * layout.size, 50);
  assert.equal(layout.top + 0.61 * layout.size, 50);
  assert.equal(detailGrid(25, 30, 1), null);
  assert.equal(detailGrid(75, 50, Infinity), null);
});

test("radar and cloud stops share a loader and have independent titles", async () => {
  const { radarPage } = await import("./ambient-radar.js");
  const map = radarPage({ city: "Demo", lat: 48, lon: 10 });
  const ctx = { t: key => key.split(".").at(-1) };
  assert.equal(map.title(ctx), "map");
  assert.equal(map.rain.title(ctx), "whereRain");
  assert.equal(map.clouds.title(ctx), "clouds");
  assert.equal(map.rain.preload, map.clouds.preload);
  assert.equal(map.preload, map.rain.preload);
});

test("radar history is chronological and covers exactly the two hours ending at the latest observation", async () => {
  const { radarHistory } = await import("./ambient-radar.js");
  const latest = start / 1000 - 480;
  const frame = i => ({ time: latest - i * 600, path: "/v2/radar/f" + i });
  const data = { host: "https://tilecache.rainviewer.com", radar: {
    past: [...Array.from({ length: 14 }, (_, i) => frame(i)), frame(3), null,
      { ...frame(0), time: start / 1000 + 300 }, { ...frame(1), path: "/invalid" }],
  } };
  const rows = radarHistory(data, start);
  assert.equal(rows.length, 13);
  assert.equal(rows[0].time, (latest - 7200) * 1000);
  assert.equal(rows.at(-1).time, latest * 1000);
  assert.ok(rows.every((r, i) => r.url === data.host + frame(12 - i).path));
  assert.deepEqual(radarHistory(data, start + 7200000), []);
  assert.deepEqual(radarHistory({ ...data, host: "https://example.com" }, start), []);
  assert.deepEqual(radarHistory({ radar: { past: {} } }, start), []);
});

test("satellite history uses 13 distinct UTC scans ending on the last delayed ten-minute boundary", async () => {
  const { satelliteTimes } = await import("./ambient-radar.js");
  const times = satelliteTimes(Date.UTC(2027, 0, 1, 0, 42, 59));
  assert.equal(times.length, 13);
  assert.equal(times.at(-1), Date.UTC(2027, 0, 1));
  assert.equal(times[0], Date.UTC(2026, 11, 31, 22));
  assert.ok(times.slice(1).every((time, i) => time - times[i] === 600000));
});

test("a short forecast hides all deselected details and wraps at the configured number of days", () => {
  const ctx = ctxOf(demoHass()), host = hostOf();
  const page = forecastPage({city:"Central", entity:"sensor.hourly", days:2, current:false, night:false, precipitation:false});
  const handle = page.mount(host, ctx);
  try {
    assert.equal(page.views(), 2);
    assert.deepEqual(handle.entities, ["sensor.hourly"]);
    assert.equal(host.querySelectorAll("[data-day]").length, 2);
    assert.equal(host.querySelector(".wx-night,.wx-detail,.wx-amount,.wx-heading"), null);
    handle.step(-1);
    assert.equal(handle.view(), 1);
    handle.step(1);
    assert.equal(handle.view(), 0);
  } finally { handle.destroy(); }
});

test("the same registry serves different forecasts without room sensors or a shared day selection", async () => {
  const { stepsOf } = await import("./ambient.js");
  const { hasPage, pageOf } = await import("../shell/pages.js");
  const instance = (city, days) => ({...ctxOf(demoHass()), config:{ rooms:[],
    weather_widget:{city, days, entity:"sensor.hourly"} }, settings:{ rotation:["weather","radar","clouds"], rotate:true }});
  const first = instance("Central", 3), second = instance("West", 1);
  assert.deepEqual(stepsOf(first), ["weather"]);
  assert.equal(hasPage("ambient-weather", {config:{}}), false);
  const page = pageOf("ambient-weather");
  assert.match(page.title(first), /Central/);
  assert.match(page.title(second), /West/);
  assert.equal(page.views(second), 2);
  const a = page.mount(hostOf(), first), b = page.mount(hostOf(), second);
  try {
    a.step(1);
    assert.equal(a.view(), 1);
    assert.equal(b.view(), 0);
  } finally { a.destroy(); b.destroy(); }
});

test("rain and satellite contact only their configured provider and scale the map", async t => {
  await import("../widgets/weather.js");
  const { pageOf } = await import("../shell/pages.js");
  const urls = [];
  const originalImage = globalThis.Image;
  globalThis.Image = class {
    set src(url) { urls.push(url); queueMicrotask(() => this.onerror()); }
  };
  t.after(() => { globalThis.Image = originalImage; });
  t.mock.method(globalThis, "fetch", async url => { urls.push(url); return {ok:false}; });
  for (const id of ["radar","clouds"]) {
    const host = hostOf(), ctx = ctxOf(demoHass());
    ctx.config = { weather_widget:{views:[id], city:"North", lat:48, lon:11, zoom:2.5} };
    const screen = pageOf("ambient-" + id).mount(host, ctx);
    try {
      await new Promise(resolve => setTimeout(resolve, 5));
      assert.deepEqual(urls.map(url => new URL(url).hostname),
        [id === "radar" ? "api.rainviewer.com" : "view.eumetsat.int"]);
      assert.equal(host.querySelector(".wx-grid").style.getPropertyValue("--side"), "250cqmax");
      assert.ok(host.querySelector(".wx-state").textContent);
      urls.length = 0;
    } finally { screen.destroy(); }
  }
});

test("rolling precipitation starts this local hour, crosses midnight, and uses the end of each interval", () => {
  const h = hours(), hour = 3600000;
  let time = start + 22 * hour + 59 * 60000;
  h.precipitation_probability[22] = 92;
  h.precipitation_probability[23] = 46;
  h.precipitation_probability[24] = 0;
  h.precipitation_probability[25] = null;
  const ctx = ctxOf(demoHass({ "sensor.hours": { state: new Date(start).toISOString(), attributes: { hourly:h } } }));
  ctx.hass.config = { time_zone:"Europe/Warsaw" };
  const host = hostOf(), view = forecastPage({city:"Demo", entity:"sensor.hours", now:()=>time}).mount(host, ctx);
  const bars = () => [...host.querySelectorAll(".wx-slot")].map(b => b.textContent);
  try {
    assert.equal(bars().length,12);
    assert.deepEqual(bars().slice(0,3),["46%23:00","0%00:00","—01:00"]);
    assert.equal(host.querySelectorAll(".wx-slot.wx-midnight").length,1);
    assert.doesNotMatch(host.querySelector(".wx-heading").textContent,/92%/);
    time += 60000;
    view.update(ctx);
    assert.equal(bars()[0],"0%00:00");
    host.querySelector("[data-day]").click();
    assert.match(bars()[0],/08:00$/);
    host.querySelector("[data-now]").click();
    assert.equal(bars()[0],"0%00:00");
  } finally { view.destroy(); }
});

test("rolling hours skip spring gaps and distinguish repeated autumn hours by their instant", async () => {
  const { rollingHours } = await import("./ambient-weather.js");
  for (const [month, day, expected] of [[2,29,["01:00","03:00"]],[9,25,["02:00","02:00"]]]) {
    const t = Date.UTC(2026,month,day), h = hours();
    h.time = h.time.map((_,i) => t/1000 + i*3600);
    h.precipitation_probability[1] = 10;
    h.precipitation_probability[2] = 81;
    const slots = rollingHours(h,"Europe/Warsaw",t+15000);
    assert.deepEqual(slots.slice(0,2).map(s=>s.label),expected);
    assert.deepEqual(slots.slice(0,2).map(s=>s.chance),[10,81]);
  }
});

test("the page Weather offers the screen's views; a map asks its service only once it is opened", async t => {
  const { WEATHER } = await import("./weather.js");
  const { railHtml } = await import("../shell/rail.js");
  const urls = [];
  t.mock.method(globalThis, "fetch", async url => { urls.push(url); return {ok:false}; });
  const at = (views, sub) => ({...ctxOf(demoHass()), config:{ rooms:[], weather_widget:{views, city:"Central", entity:"sensor.hourly", lat:48, lon:11} }, route:{page:"weather", sub} });
  assert.equal(WEATHER.available({config:{}}), false);
  const all = ["weather","radar","clouds"], ctx = at(all, null);
  assert.equal(WEATHER.sentence(ctx), "Central");
  assert.deepEqual(WEATHER.switch(ctx).map(x => [x.sub, x.label, x.on]), [["weather","Forecast",true],["radar","Rain radar",false],["clouds","Cloud cover",false]]);
  assert.deepEqual(WEATHER.switch(at(["weather"], null)), []);
  assert.match(railHtml(ctx, {current:"weather", dots:new Set()}), /data-page="weather"[^>]*aria-current="page"/);
  assert.doesNotMatch(railHtml({...ctx, config:{rooms:[]}}, {current:"home", dots:new Set()}), /data-page="weather"/);
  const host = hostOf(), handle = WEATHER.mount(host, ctx, {});
  assert.ok(host.querySelector(".wx-week"));
  assert.ok(handle.entities.includes("sensor.hourly"));
  assert.equal(urls.length, 0);
  handle.update(at(all, "radar"));
  assert.equal(host.querySelector(".wx-week"), null);
  assert.ok(host.querySelector(".wx-map"));
  assert.equal(host.children.length, 1);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(urls.map(url => new URL(url).hostname), ["api.rainviewer.com"]);
  handle.destroy();
  assert.equal(host.children.length, 0);
});

test("a day's light is its sky's colour, two of them on a mixed day", () => {
  const two = (...of) => { const [a, b] = lightOf(...of); return a !== b; };
  assert.deepEqual([two("sunny", 1), two("cloudy", 0), two("rainy", .1), two("partlycloudy", .5), two("rainy", .5), two("snowy-rainy")], [false, false, false, true, true, true]);
  assert.equal(lightOf(null), null);
  const h = hours();
  h.weather_code.fill(0);
  h.weather_code[37] = 61; h.precipitation_probability[37] = 80;      // a shower on a sunny day
  const [day] = forecastDays(h, "UTC", start);
  assert.deepEqual([day.sky, two(day.sky, day.sun)], ["rainy", true]);
});

test("radar reads only the visible tile crop and ignores transparent pixels", async () => {
  const { visibleRain } = await import("./ambient-radar.js");
  const rect = (left, top, width, height) => ({ left, top, width, height });
  const canvas = { getContext: () => ({
    drawImage() {},
    getImageData: () => ({ data: pixels }),
  }) };
  const pixels = new Uint8ClampedArray(32);
  const images = Array.from({ length: 4 }, () => ({ naturalWidth: 512 }));
  const probe = () => visibleRain(canvas, images, rect(0, 0, 800, 400), rect(-600, -800, 2000, 2000));
  assert.equal(probe(), false);
  assert.equal(canvas.width, 410);
  assert.equal(canvas.height, 206);
  pixels[0] = 255;
  assert.equal(probe(), false);
  pixels.fill(120);
  assert.equal(probe(), true);
  assert.equal(visibleRain({getContext: () => null}, images, rect(0,0,1,1), rect(0,0,1,1)), false);
});
