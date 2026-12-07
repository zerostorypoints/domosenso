import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, ROOMS, LIMITS } from "./testing/demo.mjs";
import { mount } from "./rooms-strip.js";

const opts = { rooms: ROOMS, room: "living", limits: LIMITS };

test("rooms strip shows the other rooms in order, CO₂ where there is a sensor", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass()), opts);
  assert.equal(text(host), "Other rooms Bedroom 21.8° 710 ppm Office 21.4° 1240 ppm Hallway 20.6°");
  assert.deepEqual([...host.shadowRoot.querySelectorAll(".rm")].map((r) => r.classList.contains("high")), [false, true, false]);
  assert.equal(host.dataset.go, "climate");
  assert.deepEqual(w.entities, ["sensor.bed_t", "sensor.bed_co2", "sensor.office_t", "sensor.office_co2", "sensor.hall_t", LIMITS.raised, LIMITS.high]);
});

test("rooms widget shows dash for unavailable", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass({ "sensor.hall_t": { state: "unavailable", attributes: {} } })), opts);
  assert.match(text(host), /Hallway —/);
});

test("a room without a name is labelled by its id", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), { ...opts, rooms: ROOMS.map((r) => (r.id === "hallway" ? { ...r, name: null } : r)) });
  assert.match(text(host), /hallway 20.6°$/);
});
