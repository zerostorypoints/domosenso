import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { airSources, hasReadings, scaleOf, highSince, levelOf, lastOpening } from "./air-data.js";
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
