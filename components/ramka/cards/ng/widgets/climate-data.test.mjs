import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ctxOf, demoHass } from "./testing/demo.mjs";
import { weekly, clearWeek, climateRooms, spanOf, rangeText, seriesIds, WEEK } from "./climate-data.js";
import { MAX_AGE, FAIL_AGE, HOUR } from "./history.js";

beforeEach(() => clearWeek());
const T = Date.UTC(2026, 11, 6, 20, 13);

test("a week is read once per 5 minutes per series set, hour by hour", async () => {
  const calls = [];
  const hass = { callWS: (req) => { calls.push(req); return Promise.resolve({ "sensor.a": [{ start: T - 2 * HOUR, mean: 21, min: 20, max: 22 }] }); } };
  const r = await weekly(hass, ["sensor.b", "sensor.a"], T);
  assert.deepEqual(r["sensor.a"], [{ t: T - 2 * HOUR, mean: 21, min: 20, max: 22 }]);
  assert.deepEqual(r["sensor.b"], []);
  assert.equal(calls[0].period, "hour");
  assert.deepEqual(calls[0].types, ["mean", "min", "max"]);
  assert.deepEqual(calls[0].statistic_ids, ["sensor.a", "sensor.b"]);
  assert.ok(T - Date.parse(calls[0].start_time) >= WEEK);
  await weekly(hass, ["sensor.a", "sensor.b"], T + MAX_AGE - 1);
  assert.equal(calls.length, 1);
  await weekly(hass, ["sensor.a"], T + 1);
  assert.equal(calls.length, 2, "another set is another call");
  await weekly(hass, ["sensor.b", "sensor.a"], T + MAX_AGE);
  assert.equal(calls.length, 3);
});

test("a failed week is asked again after 30 s, not before", async () => {
  let calls = 0;
  const hass = { callWS: () => { calls++; return Promise.reject(new Error("closed")); } };
  assert.deepEqual(await weekly(hass, ["sensor.a"], T), {});
  await weekly(hass, ["sensor.a"], T + FAIL_AGE - 1);
  assert.equal(calls, 1);
  await weekly(hass, ["sensor.a"], T + FAIL_AGE);
  assert.equal(calls, 2);
});

const CLIMATE = {
  rooms: [
    { name: "Living room", color: 1, temperature: "sensor.living_t", humidity: "sensor.living_h" },
    { name: "Hallway", color: 2, temperature: "sensor.hall_t" },
    { name: "Cellar", color: 3 },
  ],
  widgets: { entity: "sensor.r_climate_rooms", slots: "input_number.r_climate_slots" },
};

test("rooms come from the config while the settings page has no widget", () => {
  const rooms = climateRooms(CLIMATE, {});
  assert.deepEqual(rooms.map((r) => [r.name, r.temperature, r.humidity]),
    [["Living room", "sensor.living_t", "sensor.living_h"], ["Hallway", "sensor.hall_t", null]]);
  assert.deepEqual(rooms.map((r) => r.color), ["var(--s1)", "var(--s2)"]);
});

test("the settings page's widgets replace the rooms: temperatures only, within the slots", () => {
  const states = {
    "sensor.r_climate_rooms": { state: "3", attributes: { rooms: [
      { type: "temperature", label: "Study", main: "sensor.study_t", extra: "sensor.study_h" },
      { type: "air", label: "Study air", main: "sensor.study_co2" },
      { type: "empty", spacer: true },
      { type: "custom", label: "Attic", main: "sensor.attic_t", extra: "sensor.attic_x" },
      { type: "custom", label: "Score", main: "sensor.score" },
      { type: "temperature", label: "Beyond the slots", main: "sensor.far_t" },
    ] } },
    "input_number.r_climate_slots": { state: "5" },
    "sensor.attic_t": { state: "18", attributes: { device_class: "temperature" } },
    "sensor.score": { state: "80", attributes: {} },
  };
  const rooms = climateRooms(CLIMATE, states);
  assert.deepEqual(rooms.map((r) => [r.name, r.temperature, r.humidity]),
    [["Study", "sensor.study_t", "sensor.study_h"], ["Attic", "sensor.attic_t", null]]);
  assert.deepEqual(seriesIds(rooms, { temperature: "sensor.out_t" }), ["sensor.study_t", "sensor.attic_t", "sensor.out_t"]);
});

test("a range below zero is written with 'to'", () => {
  const ctx = ctxOf(demoHass());
  assert.equal(rangeText(ctx, 21.2, 22.6), "21.2–22.6°");
  assert.equal(rangeText(ctx, -4.1, 6.8), "−4.1 to 6.8°");
});

test("a span takes the hours' lows and highs and the value now", () => {
  const rows = [{ t: 0, mean: 20, min: 19, max: 21 }, { t: 10, mean: 22, min: 21.5, max: 22.4 }];
  assert.deepEqual(spanOf(rows, 0, 23), [19, 23]);
  assert.deepEqual(spanOf(rows, 5, null), [21.5, 22.4]);
  assert.equal(spanOf([], 0, null), null);
});

// The outside is the Outside card's and the chart's band: a settings widget or a config room on the
// configured outside sensor, or a room whose type is outside, is never a room (no series, no row, no
// humidity mark), and the series colours count the rooms only.
test("the outside is never a room: its sensor among the widgets or the rooms, or a room typed outside", () => {
  const outside = { temperature: "sensor.out_t", humidity: "sensor.out_h" };
  const states = {
    "sensor.r_climate_rooms": { state: "3", attributes: { rooms: [
      { type: "temperature", label: "Study", main: "sensor.study_t", extra: "sensor.study_h" },
      { type: "temperature", label: "Balcony", main: "sensor.out_t", extra: "sensor.out_h" },
      { type: "temperature", label: "Bedroom", main: "sensor.bed_t" },
    ] } },
  };
  const rooms = climateRooms({ ...CLIMATE, outside }, states);
  assert.deepEqual(rooms.map((r) => r.name), ["Study", "Bedroom"]);
  assert.deepEqual(rooms.map((r) => r.color), ["var(--s1)", "var(--s2)"]);
  const config = { rooms: [...CLIMATE.rooms, { name: "Balcony", temperature: "sensor.out_t", humidity: "sensor.out_h" },
    { name: "Terrace", type: "outside", temperature: "sensor.terrace_t" }], outside };
  assert.deepEqual(climateRooms(config, {}).map((r) => r.name), ["Living room", "Hallway"]);
});
