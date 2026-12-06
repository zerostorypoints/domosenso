import { test } from "node:test";
import assert from "node:assert/strict";
import { EVENT_RANGES, POWER_RANGES, trendHistory } from "./air-trend-data.js";

const HOUR = 3600 * 1000;

test("power ranges add 7 and 30 days to the air ranges, which keep 4 and 24 hours", () => {
  assert.deepEqual(Object.keys(EVENT_RANGES), ["4h", "24h"]);
  assert.deepEqual(POWER_RANGES, { "4h": 4 * HOUR, "24h": 24 * HOUR, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR });
});

test("7d plots hourly means from statistics", async () => {
  const end = Date.UTC(2026, 11, 6, 12);
  const start = end - POWER_RANGES["7d"];
  const calls = [];
  const hass = {
    callWS(request) {
      calls.push(request);
      return Promise.resolve({ "sensor.desk_power": [
        { start: start, mean: 40 },
        { start: start + HOUR, mean: 120.5 },
        { start: start + 4 * HOUR, mean: 60 },
      ] });
    },
  };
  const { points, intervals } = await trendHistory(hass, "sensor.desk_power", null, start, end);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, "recorder/statistics_during_period");
  assert.deepEqual(calls[0].statistic_ids, ["sensor.desk_power"]);
  assert.equal(calls[0].period, "hour");
  assert.deepEqual(calls[0].types, ["mean"]);
  assert.equal(Date.parse(calls[0].start_time), start);
  assert.equal(Date.parse(calls[0].end_time), end);
  assert.deepEqual(points, [
    { t: start, v: 40 },
    { t: start + HOUR, v: 120.5 },
    { t: start + 2 * HOUR, v: null },
    { t: start + 4 * HOUR, v: 60 },
    { t: start + 5 * HOUR, v: null },
  ], "missing hours break the line");
  assert.deepEqual(intervals, []);
});

test("24h keeps the Recorder history path", async () => {
  const end = Date.UTC(2026, 11, 6, 12);
  const start = end - POWER_RANGES["24h"];
  const calls = [];
  const hass = { callWS(request) { calls.push(request); return Promise.resolve({ "sensor.desk_power": [{ s: "40", lu: start / 1000 }] }); } };
  const { points } = await trendHistory(hass, "sensor.desk_power", null, start, end);
  assert.equal(calls[0].type, "history/history_during_period");
  assert.deepEqual(points, [{ t: start, v: 40 }]);
});

test("30d with trend events reads the event sources' history for the bands", async () => {
  const end = Date.UTC(2026, 11, 6, 12);
  const start = end - POWER_RANGES["30d"];
  const pair = { label: "3D printer", display: "track", sources: ["sensor.printer_stage"],
    rules: [{ state: "printing", conditions: [["sensor.printer_stage", ["printing"]]] }] };
  const calls = [];
  const hass = {
    callWS(request) {
      calls.push(request);
      if (request.type === "recorder/statistics_during_period") return Promise.resolve({ "sensor.desk_power": [{ start, mean: 10 }] });
      return Promise.resolve({ "sensor.printer_stage": [{ s: "printing", lu: start / 1000 }] });
    },
  };
  const { intervals } = await trendHistory(hass, "sensor.desk_power", pair, start, end);
  assert.deepEqual(calls.map((c) => c.type).sort(), ["history/history_during_period", "recorder/statistics_during_period"]);
  assert.deepEqual(calls.find((c) => c.type === "history/history_during_period").entity_ids, ["sensor.printer_stage"]);
  assert.deepEqual(intervals, [{ state: "printing", from: start, to: end }]);
});
