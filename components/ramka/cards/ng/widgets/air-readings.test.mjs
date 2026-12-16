import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf } from "./testing/demo.mjs";
import { cssOf } from "./base.js";
import { airSources } from "./air-data.js";
import { mount } from "./air-readings.js";

const CONFIG = { rooms: [{ id: "living", name: "Living room", co2: "sensor.living_co2" }],
  air: { rooms: [{ room: "living", tiles: [{ name: "CO₂", entity: "sensor.living_co2" }, { name: "PM2.5", entity: "sensor.pm", unit: "µg/m³", digits: 1 }, { name: "VOC", entity: "sensor.voc" }, { name: "NOx", entity: "sensor.nox" }] }] } };

// The label row never gives way: the tile's rows are the label, the value and the word at their own
// height, and the spark takes what is left (it is clipped first, at the bottom). A tile that is too
// short never cuts its label at the top.
test("a reading tile keeps its label whole: rows label, value, word, then the spark in what is left", () => {
  const host = hostOf();
  const src = airSources(CONFIG);
  const ctx = ctxOf(demoHass({ "sensor.pm": { state: "0.4", attributes: {} }, "sensor.voc": { state: "138", attributes: {} }, "sensor.nox": { state: "1", attributes: {} } }));
  mount(host, ctx, { src, room: () => "living", kind: () => "co2" });
  const css = cssOf(host.shadowRoot);
  assert.match(css, /\.rd \{[^}]*display: grid;[^}]*grid-template-rows: auto auto auto minmax\(0, 1fr\);[^}]*align-content: start;/);
  assert.match(css, /\.rd \.k \{[^}]*line-height: 1\.3;[^}]*white-space: normal;[^}]*max-height: 2\.6em;/);
  assert.match(css, /\.rd svg \{[^}]*align-self: end;[^}]*max-height: 30px;/);
  assert.doesNotMatch(css, /\.rd \{[^}]*flex-direction/);
  const labels = [...host.shadowRoot.querySelectorAll(".rd .k")].map((k) => k.textContent);
  assert.deepEqual(labels, ["CO₂, Living room", "PM2.5", "VOC index", "NOx index"]);
});
