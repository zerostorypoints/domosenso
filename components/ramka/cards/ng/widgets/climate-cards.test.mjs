// The Climate page's cards: rooms list, outside detail, humidity band.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, tick, NOW } from "./testing/demo.mjs";
import { mount as rooms } from "./rooms-list.js";
import { mount as outside, frostText } from "./outside-detail.js";
import { mount as humidity, at } from "./humidity-band.js";
import { clearWeek } from "./climate-data.js";
import { cssOf } from "./base.js";

beforeEach(() => clearWeek());
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const ROOMS = [
  { name: "Living room", temperature: "sensor.living_t", humidity: "sensor.living_h", color: "var(--s1)" },
  { name: "Bedroom", temperature: "sensor.bed_t", humidity: "sensor.bed_h", color: "var(--s2)" },
  { name: "Hallway", temperature: "sensor.hall_t", humidity: null, color: "var(--s3)" },
];
const OVER = { "sensor.bed_h": st(45), "sensor.out_t": st(-0.3), "sensor.out_h": st(90),
  "weather.home": st("fog", { temperature: -1, apparent_temperature: -4.2, humidity: 88, wind_speed: 11, wind_speed_unit: "km/h" }),
  "sensor.press": st(1013.4, { unit_of_measurement: "hPa" }) };

function weekHass(calls) {
  const hass = demoHass(OVER, { calls });
  hass.callWS = (req) => {
    calls.push(req);
    const range = { "sensor.living_t": [21.2, 22.6], "sensor.bed_t": [19.4, 22], "sensor.hall_t": [20.1, 23.3], "sensor.out_t": [-4.1, 6.8] };
    return Promise.resolve(Object.fromEntries(req.statistic_ids.map((id) => [id, [
      { start: NOW.getTime() - 100 * 3600e3, mean: range[id][0] + 0.2, min: range[id][0], max: range[id][0] + 0.4 },
      { start: NOW.getTime() - 10 * 3600e3, mean: range[id][1] - 0.2, min: range[id][1] - 0.4, max: range[id][1] },
    ]])));
  };
  return hass;
}

test("rooms list: each room now, its humidity and the week's range; no Outside row (the page's Outside card has it)", async () => {
  const calls = [];
  const host = hostOf();
  const w = rooms(host, ctxOf(weekHass(calls)), { rooms: ROOMS, outside: { temperature: "sensor.out_t", humidity: "sensor.out_h" }, weather: "weather.home", now: () => NOW });
  assert.match(text(host), /^Rooms now, and this week's range Living room 22.0° 39 % Bedroom 21.8° 45 %/);
  await tick();
  // (text() puts a space between nodes: the humidity and the range are each their own span)
  assert.equal(text(host).replace(/ ,/g, ","), "Rooms now, and this week's range Living room 22.0° 39 %, 21.2–22.6° Bedroom 21.8° 45 %, 19.4–22.0° "
    + "Hallway 20.6° 20.1–23.3°");
  assert.deepEqual([...host.shadowRoot.querySelectorAll(".bar")].map((b) => b.getAttribute("style")),
    ["background:var(--s1)", "background:var(--s2)", "background:var(--s3)"]);
  assert.deepEqual(w.entities.includes("sensor.out_t") || w.entities.includes("weather.home"), false);
  assert.deepEqual(calls.filter((c) => c.type === "recorder/statistics_during_period")[0].statistic_ids,
    ["sensor.bed_t", "sensor.hall_t", "sensor.living_t", "sensor.out_t"]);
  w.destroy();
});

// Narrow (the portrait two columns, a 296 px column): the note wraps under the title and the line
// under a room wraps between its humidity and its range, never inside a number or a range.
test("rooms list: the note and each room's line wrap whole, never an ellipsis inside a number", async () => {
  const host = hostOf();
  rooms(host, ctxOf(weekHass([])), { rooms: ROOMS, now: () => NOW });
  await tick();
  const css = cssOf(host.shadowRoot);
  assert.match(css, /\.ct \{[^}]*flex-wrap: wrap;/);
  assert.match(css, /\.ct span\[data-note\] \{[^}]*white-space: normal;/);
  assert.match(css, /\.h \{[^}]*white-space: normal;/);
  assert.doesNotMatch(css, /\.h \{[^}]*text-overflow: ellipsis/);
  assert.match(css, /\.h \.nw \{[^}]*white-space: nowrap;/);
  const parts = [...host.shadowRoot.querySelectorAll(".rm")[0].querySelectorAll(".h .nw")].map((n) => n.textContent);
  assert.deepEqual(parts, ["39 %", "21.2–22.6°"]);
  assert.equal(host.shadowRoot.querySelectorAll(".rm")[0].querySelector(".h").textContent, "39 %, 21.2–22.6°");
});

test("rooms list with only the weather service: still no Outside row", () => {
  const host = hostOf();
  rooms(host, ctxOf(demoHass(OVER)), { rooms: ROOMS.slice(0, 1), weather: "weather.home", now: () => NOW });
  assert.doesNotMatch(text(host), /Outside/);
  assert.equal(host.shadowRoot.querySelectorAll(".rm").length, 1);
});

test("outside: value, condition, feels like, humidity, wind, pressure and the frost sentence", async () => {
  const hourly = Array.from({ length: 24 }, (_, i) => ({ datetime: new Date(NOW.getTime() + (i + 1) * 3600e3).toISOString(), temperature: i === 7 ? -3 : 1 }));
  const host = hostOf();
  const calls = [];
  const w = outside(host, ctxOf(demoHass(OVER, { calls, forecasts: { hourly } })),
    { weather: "weather.home", outside: { temperature: "sensor.out_t", humidity: "sensor.out_h" }, pressure: "sensor.press", now: () => NOW });
  const at5 = new Date(NOW.getTime() + 8 * 3600e3);
  const time = `${String(at5.getHours()).padStart(2, "0")}:${String(at5.getMinutes()).padStart(2, "0")}`;
  assert.equal(text(host), `Outside Fog −0.3° Feels −4° Humidity 90 % Wind 11 km/h Pressure 1013 hPa Frost tonight, lowest −3° around ${time}.`);
  assert.deepEqual(w.entities, ["weather.home", "sensor.out_t", "sensor.out_h", "sensor.press"]);
  w.destroy();
  await tick();
  assert.ok(calls.some((c) => c.unsubscribed === "hourly"));
});

test("outside without the weather's facts hides them; no forecast, no sentence", () => {
  const host = hostOf();
  outside(host, ctxOf(demoHass({ "sensor.out_t": st(4) })), { outside: { temperature: "sensor.out_t" }, now: () => NOW });
  assert.match(text(host), /^Outside 4.0°/);
  assert.deepEqual([...host.shadowRoot.querySelectorAll("[data-f]")].map((f) => f.hidden), [true, true, true, true]);
  assert.equal(host.shadowRoot.querySelector(".note").hidden, true);
});

test("the frost sentence names the lowest hour, or that there is no frost", () => {
  const ctx = ctxOf(demoHass());
  const mild = [{ datetime: new Date(NOW.getTime() + 3600e3).toISOString(), temperature: 3 }];
  assert.equal(frostText(ctx, mild, NOW), "No frost in the next 24 hours, lowest 3°.");
  assert.equal(frostText(ctx, [], NOW), "");
  const noon = [{ datetime: new Date(2026, 11, 7, 12).toISOString(), temperature: -1 }];
  assert.equal(frostText(ctx, noon, NOW), "Frost tomorrow, lowest −1° around 12:00.");
  const morning = new Date(2026, 11, 7, 7);
  assert.equal(frostText(ctx, noon, morning), "Frost today, lowest −1° around 12:00.");
  const past = [{ datetime: new Date(NOW.getTime() - 3600e3).toISOString(), temperature: -5 }, ...noon];
  assert.equal(frostText(ctx, past, NOW), "Frost tomorrow, lowest −1° around 12:00.");
});

test("humidity band: the rooms' range, a mark per room on 20–60 %", () => {
  const host = hostOf();
  const w = humidity(host, ctxOf(demoHass(OVER)), { rooms: ROOMS });
  assert.equal(text(host), "Humidity inside 39–45 % 20 % comfortable 30–50 % 60 %");
  const marks = [...host.shadowRoot.querySelectorAll(".mk")];
  assert.equal(marks.length, 2);
  assert.equal(marks[0].style.left, "calc(47.5% - 2px)");
  assert.deepEqual(w.entities, ["sensor.living_h", "sensor.bed_h"]);
  assert.equal(at(10), 0);
  assert.equal(at(80), 100);
});
