import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { airSources, hasReadings, scaleOf, highSince, levelOf, lastOpening, scoreTile, trendOf, aboveSince, hourAgo, roomTiles, worstOf } from "./air-data.js";
import { stretches } from "./air-chart.js";

test("sources: CO₂ from Home's rooms in their order, the other readings from the air rooms' tiles", () => {
  const src = airSources({
    rooms: [{ id: "b", name: "B", co2: "sensor.b_co2" }, { id: "a", name: "A", co2: "sensor.a_co2" }, { id: "c", name: "C" }],
    air: { rooms: [{ label: null, room: null, tiles: [{ name: "CO₂", entity: "sensor.a_co2", levels: [[{ entity: "input_number.co2_r", default: 800 }]] },
      { name: "PM2.5", entity: "sensor.a_pm", unit: "µg/m³", digits: 1, levels: [[{ entity: "input_number.pm_r", default: 15 }]] }] }],
      policy: { co2: [{ entity: "input_number.co2_r", default: 800 }, { entity: "input_number.co2_h", default: 1200 }], pm2_5: [{ entity: "input_number.pm_r", default: 15 }, { entity: "input_number.pm_h", default: 35 }] } },
  });
  assert.deepEqual(src.rooms.map((r) => r.id), ["b", "a"]);
  assert.deepEqual(src.readings.co2.map((r) => r.entity), ["sensor.b_co2", "sensor.a_co2"]);
  assert.deepEqual(src.readings.pm2_5.map((r) => [r.entity, r.room, r.roomName, r.digits]), [["sensor.a_pm", "a", "A", 1]]);
  assert.equal(hasReadings(src), true);
  assert.equal(hasReadings(airSources({})), false);
});

test("level: coral only above the high limit", () => {
  const l = { raised: 800, high: 1200 };
  assert.deepEqual([700, 800, 801, 1200, 1201, null].map((v) => levelOf(v, l)), ["good", "good", "raised", "raised", "high", null]);
});

test("scale: CO₂ from 400 with both limits; NOx's far high limit not drawn", () => {
  const co2 = scaleOf("co2", [600, 900], { raised: 800, high: 1200 });
  assert.equal(co2.lo, 400);
  assert.ok(co2.hi > 1200 && co2.showHigh);
  const nox = scaleOf("nox", [1, 3], { raised: 20, high: 150 });
  assert.equal(nox.lo, 0);
  assert.equal(nox.showHigh, false);
});

test("high since: the hours at the end above the limit in a row", () => {
  const rows = [{ t: 1, mean: 1300 }, { t: 2, mean: 900 }, { t: 3, mean: 1250 }, { t: 4, mean: 1210 }];
  assert.equal(highSince(rows, 1200), 3);
  assert.equal(highSince([{ t: 1, mean: 900 }], 1200), null);
  assert.equal(highSince(null, 1200), null);
});

test("the latest opening with the reading before and after", () => {
  const data = { pair: { display: "bands", label: "Window" }, points: [{ t: 0, v: 900 }, { t: 50, v: 700 }, { t: 100, v: 500 }],
    intervals: [{ state: "closed", from: 0, to: 40 }, { state: "open", from: 40, to: 60e3 + 40 }, { state: "closed", from: 60e3 + 40, to: 2e5 }] };
  assert.deepEqual(lastOpening(data), { from: 40, to: 60e3 + 40, before: 900, after: 500, minutes: 1, label: "Window" });
  assert.equal(lastOpening({ ...data, pair: { display: "track", label: "x" } }), null);
});

test("stretches: a gap breaks the line, a dense series is thinned per few pixels", () => {
  const pts = [...Array.from({ length: 1000 }, (_, i) => ({ t: i, v: i })), { t: 1000, v: null }, { t: 1500, v: 3 }];
  const s = stretches(pts, 0, 2000, 300);
  assert.equal(s.length, 2);
  assert.ok(s[0].length <= 100);
  assert.deepEqual(s[1], [{ t: 1500, v: 3 }]);
});

test("score: its air room, unit and limits (higher is better); good, fair (raised) and poor (high)", () => {
  const config = {
    rooms: [{ id: "living", name: "Living room", co2: "sensor.co2" }],
    air: { rooms: [{ label: null, room: null, score: { entity: "sensor.score", unit: "/100", show: "input_boolean.s",
      levels: [[{ entity: "input_number.fair", default: 80 }, "good"], [{ entity: "input_number.poor", default: 60 }, "fair"], [0, "poor"]] },
    tiles: [{ name: "CO₂", entity: "sensor.co2" }] }] },
  };
  const src = airSources(config);
  assert.deepEqual([src.score.entity, src.score.room, src.score.unit], ["sensor.score", "living", "/100"]);
  const ctx = (v, show = "on") => ({ state: (id) => ({ "sensor.score": { value: v, available: true }, "input_boolean.s": { value: show, available: true } })[id] ?? { value: null, available: false } });
  assert.deepEqual([86, 80, 79, 60, 59].map((v) => scoreTile(ctx(String(v)), src).level), ["good", "good", "raised", "raised", "high"]);
  assert.deepEqual(scoreTile(ctx("86"), src).limits, { raised: 80, high: 60 });
  assert.equal(scoreTile(ctx("86", "off"), src), null);
  assert.equal(scoreTile(ctx("86"), airSources({})), null);
});

test("trend: up or down past 5 % of the raised limit within the hour, else none; the hour before from the hourly means", () => {
  assert.equal(trendOf(900, 850, 800), "up");
  assert.equal(trendOf(820, 850, 800), null);
  assert.equal(trendOf(700, 760, 800), "down");
  assert.equal(trendOf(700, null, 800), null);
  const H = 3600e3, now = 10 * H + 600e3;
  const rows = [{ t: 7 * H, mean: 1 }, { t: 8 * H, mean: 2 }, { t: 9 * H, mean: 3 }, { t: 10 * H, mean: 4 }];
  assert.equal(hourAgo(rows, now), 3, "the last hour that began an hour or more ago (9:00 at 10:10)");
  assert.equal(hourAgo([], now), null);
});

test("above since: how long the latest points have stayed above the limit, in minutes", () => {
  const M = 60e3, end = 100 * M;
  const pts = [{ t: 0, v: 900 }, { t: 40 * M, v: 1100 }, { t: 55 * M, v: 990 }, { t: 60 * M, v: 1050 }, { t: 90 * M, v: 1200 }];
  assert.equal(aboveSince(pts, 1000, end), 40);
  assert.equal(aboveSince(pts, 1300, end), null);
  assert.equal(aboveSince([{ t: 10 * M, v: 1100 }], 1000, end), 90, "above since the first point");
  assert.equal(aboveSince(null, 1000, end), null);
});

test("room tiles: a room's own readings and score; a reading of no CO₂ room counts for the first", () => {
  const src = airSources({
    rooms: [{ id: "a", name: "A", co2: "sensor.a_co2" }, { id: "b", name: "B", co2: "sensor.b_co2" }],
    air: { rooms: [
      { room: "b", score: { entity: "sensor.b_score", levels: [] }, tiles: [{ name: "PM2.5", entity: "sensor.b_pm" }, { name: "VOC", entity: "sensor.b_voc" }] },
      { room: "x", tiles: [{ name: "NOx", entity: "sensor.x_nox" }] }] },
  });
  const states = { "sensor.b_pm": "40", "sensor.b_voc": "100", "sensor.x_nox": "1", "sensor.b_score": "70" };
  const ctx = { state: (id) => (id in states ? { value: states[id], available: true } : { value: null, available: false }) };
  assert.deepEqual(roomTiles(ctx, src, "a", src.rooms).map((t) => t.kind), ["nox"]);
  assert.deepEqual(roomTiles(ctx, src, "b", src.rooms).map((t) => t.kind), ["pm2_5", "voc", "score"]);
  // One room: every reading is its own.
  assert.deepEqual(roomTiles(ctx, src, "a", src.rooms.slice(0, 1)).map((t) => t.kind), ["pm2_5", "voc", "nox", "score"]);
  // The worst: the highest level, then the furthest past its raised limit; the score counts too.
  assert.equal(worstOf(roomTiles(ctx, src, "b", src.rooms)).kind, "pm2_5");
  assert.equal(worstOf([]), null);
});
