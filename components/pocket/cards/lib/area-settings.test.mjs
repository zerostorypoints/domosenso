import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { renderAreaSettings as render, updateAreaSettings as update } from "./area-settings.js";
import { homeModel } from "./home-model.js";
import { normalize, saveArea, markPicked, KEY } from "./home-store.js";
import { typedSheet } from "./detail-sheets.js";
import { createT } from "./i18n.js";
import en from "../../translations/en.json" with { type: "json" };

const translate = createT({ en });
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const tick = () => new Promise((r) => setTimeout(r, 0));
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();

function hassOf(admin = true) {
  return {
    user: { is_admin: admin },
    areas: { living_room: { area_id: "living_room", name: "Living room" }, hall: { area_id: "hall", name: "Hall" } },
    devices: { a: { id: "a", name: "Sensor A", area_id: "living_room" }, b: { id: "b", name: "Sensor B", area_id: "living_room" },
      air: { id: "air", name: "Air monitor", area_id: "living_room" } },
    entities: { "sensor.a_t": { entity_id: "sensor.a_t", device_id: "a" }, "sensor.b_t": { entity_id: "sensor.b_t", device_id: "b" },
      "sensor.air_co2": { entity_id: "sensor.air_co2", device_id: "air" }, "sensor.air_score": { entity_id: "sensor.air_score", device_id: "air" } },
    states: { "sensor.a_t": st(21, { device_class: "temperature" }), "sensor.b_t": st(30, { device_class: "temperature" }),
      "sensor.air_co2": st(600, { device_class: "carbon_dioxide" }), "sensor.air_score": st(80, { state_class: "measurement" }) },
  };
}

function ctxOf({ admin = true, store, hass = hassOf(admin) } = {}) {
  const sets = [];
  const model = homeModel(hass, {}, store);
  const ctx = { hass, lang: "en", t: (k, v) => translate({ locale: { language: "en" } }, k, v), sets, sheets: [], routes: [],
    config: { rooms: model.rooms, thresholds: model.thresholds },
    openSheet: (spec) => ctx.sheets.push(spec), closeSheet: () => {}, navigate: (r) => ctx.routes.push(r),
    home: { model, admin, set: (area, change) => { sets.push([area, change]); return Promise.resolve(); } } };
  return ctx;
}

beforeEach(() => { document.body.innerHTML = ""; });

const pick = (select, value) => { select.value = value; select.dispatchEvent(new Event("change")); };
const row = (el, kind) => el.querySelector(`[data-kind="${kind}"]`);

test("the page: a Type row, then a row per kind; each a drop-down on the right, its source under the name", () => {
  const el = render(ctxOf(), "living_room");
  document.body.append(el);
  assert.deepEqual([...el.querySelectorAll(".gh")].map(text), ["Main sensors"], "the Type row needs no heading of its own");
  const type = el.querySelector(".type-row select");
  assert.deepEqual([...type.options].map((o) => [o.value, o.textContent]),
    [["inside", "Inside"], ["outside", "Outside"], ["none", "Not assigned"]]);
  assert.equal(type.value, "inside", "Inside by default");
  assert.equal(text(el.querySelector(".type-row small")), "Default: every area is Inside until set otherwise");
  assert.ok([...el.querySelectorAll(".kinds .pick")].every((r) => r.classList.contains("stack")), "device and sensor rows: three lines");
  assert.equal(el.querySelector(".type-row").classList.contains("stack"), false, "a short choice: one line");
  assert.deepEqual([...el.querySelectorAll(".kinds > .pick .name")].map(text),
    ["Temperature and humidity", "Air quality", "Light level", "Sound level", "Air pressure"]);
  const climate = row(el, "climate").querySelector("select");
  assert.deepEqual([...climate.options].map((o) => [o.value, o.textContent]), [["", "None"], ["a", "Sensor A"], ["b", "Sensor B"]]);
  assert.equal(text(row(el, "climate").querySelector("small")), "2 sensors here: choose the main one");
  assert.equal(text(row(el, "air").querySelector("small")), "Found automatically: the only one here");
  assert.equal(el.querySelector(".admin").hidden, true);
  assert.ok([...el.querySelectorAll(".pick")].every((r) => r.tagName === "LABEL"), "a tap on the name opens the drop-down");
});

test("main sensor options put this room first, using the entity's area before the device's", () => {
  const hass = hassOf();
  Object.assign(hass.devices, {
    hall_sensor: { name: "Hall sensor", area_id: "hall" },
    split: { name: "Split sensor", area_id: "hall" },
    disabled: { name: "Disabled sensor", area_id: "living_room", disabled_by: "user" },
  });
  const sensors = {
    "sensor.hall_t": { device_id: "hall_sensor" },
    "sensor.split_t": { device_id: "split", area_id: "living_room" },
    "sensor.split_other_t": { device_id: "split" },
    "sensor.moved_t": { device_id: "a", area_id: "hall" },
    "sensor.unassigned_t": {},
    "sensor.hidden_t": { area_id: "hall", hidden_by: "user" },
    "sensor.disabled_t": { device_id: "disabled", area_id: "hall" },
    "sensor.diag_t": { area_id: "hall", entity_category: "diagnostic" },
  };
  for (const id of Object.keys(sensors)) hass.states[id] = st(20, { device_class: "temperature" });
  hass.states["sensor.hall_h"] = st(55, { device_class: "humidity" });
  hass.entities = { ...Object.fromEntries(Object.entries(sensors).map(([id, reg]) => [id, { entity_id: id, ...reg }])),
    "sensor.hall_h": { entity_id: "sensor.hall_h", area_id: "hall" }, ...hass.entities };
  hass.areas.living_room.temperature_entity_id = "sensor.hall_t";
  const ctx = ctxOf({ hass });
  const select = row(render(ctx, "living_room"), "climate").querySelector("select");
  assert.deepEqual([...select.querySelectorAll("option")].map((o) => o.value),
    ["", "split", "a", "b", "hall_sensor", "entity:sensor.unassigned_t"]);
  assert.deepEqual([...select.querySelectorAll("optgroup")].map((group) => group.label), ["This area", "Rest of the home"]);
  assert.equal(select.value, "hall_sensor", "the existing Home Assistant assignment stays selected");
  pick(select, "split");
  assert.deepEqual(ctx.sets.at(-1), ["living_room", { kind: "climate", choice: "split", readings: { temperature: "sensor.split_t" } }]);
  pick(select, "entity:sensor.unassigned_t");
  assert.deepEqual(ctx.sets.at(-1), ["living_room", { kind: "climate", choice: "entity:sensor.unassigned_t",
    readings: { temperature: "sensor.unassigned_t" } }]);
});

test("another area's air device is available for a manual pick", () => {
  const ctx = ctxOf();
  const el = render(ctx, "hall");
  const air = row(el, "air").querySelector("select");
  assert.equal(air.value, "", "the only candidate elsewhere isn't automatically picked");
  assert.deepEqual([...air.querySelectorAll("option")].map((o) => o.value), ["", "air"]);
  pick(air, "air");
  assert.deepEqual(ctx.sets.at(-1), ["hall", { kind: "air", choice: "air", readings: { co2: "sensor.air_co2" } }]);
});

test("a saved air device from another area keeps its readings", () => {
  const ctx = ctxOf({ store: { areas: { hall: { air: "air" } } } });
  const el = render(ctx, "hall");
  const air = row(el, "air").querySelector("select");
  assert.equal(air.value, "air");
  assert.deepEqual(ctx.home.model.rooms.find((r) => r.id === "hall").air, { co2: "sensor.air_co2" });
  assert.ok(el.querySelector('[data-reading="score"] select'));
});

test("a saved external air device uses its replacement classified sensor and keeps available overrides", () => {
  const hass = hassOf();
  delete hass.entities["sensor.air_co2"];
  delete hass.states["sensor.air_co2"];
  hass.entities["sensor.replacement_co2"] = { entity_id: "sensor.replacement_co2", device_id: "air" };
  hass.states["sensor.replacement_co2"] = st(600, { device_class: "carbon_dioxide" });
  const store = {
    areas: { hall: { air: "air", air_readings: { co2: "sensor.air_co2", score: "sensor.air_score" } } },
  };
  const hall = ctxOf({ hass, store }).home.model.rooms.find((item) => item.id === "hall");
  assert.deepEqual(hall.air, { co2: "sensor.replacement_co2", score: "sensor.air_score" });
});

test("an automatically selected air device stops supplying its old room after a move", () => {
  const hass = hassOf();
  hass.devices.air.area_id = "hall";
  const store = {
    areas: { living_room: { air: "air" } },
    picked: { living_room: ["air"] },
    auto: { living_room: ["air"] },
  };
  const ctx = ctxOf({ hass, store });
  const room = ctx.home.model.rooms.find((item) => item.id === "living_room");
  assert.ok(room.main.air.missing);
  assert.deepEqual(room.main.air.readings, {});
  assert.ok(!ctx.home.model.pending.some((entry) => entry.area === "living_room" && entry.kind === "air"));
  const el = render(ctx, "living_room");
  const air = row(el, "air").querySelector("select");
  const unavailable = [...air.options].find((option) => option.selected);
  assert.ok(unavailable.disabled);
  assert.match(text(unavailable), /Air monitor · no longer available/);
  assert.equal(air.querySelector("optgroup option").value, "air");
  assert.equal(el.querySelector('[data-reading="score"]'), null);
  pick(air, "");
  assert.deepEqual(ctx.sets.at(-1), ["living_room", { kind: "air", choice: null, readings: {} }]);
  pick(air, "air");
  assert.deepEqual(ctx.sets.at(-1), ["living_room", { kind: "air", choice: "air", readings: { co2: "sensor.air_co2" } }]);
});

test("a pick and a type are saved through ctx.home.set, the readings of the chosen device with it", async () => {
  const ctx = ctxOf();
  const el = render(ctx, "living_room");
  document.body.append(el);
  pick(row(el, "climate").querySelector("select"), "b");
  pick(el.querySelector(".type-row select"), "none");
  assert.equal(el.querySelector(".type-row select").value, "none", "shown at once");
  await tick();
  assert.deepEqual(ctx.sets, [["living_room", { kind: "climate", choice: "b", readings: { temperature: "sensor.b_t" } }],
    ["living_room", { type: "none" }]]);
});

test("a reading the device has no class for is a row under its kind, of the device's unclassified sensors", async () => {
  const ctx = ctxOf();
  const el = render(ctx, "living_room");
  document.body.append(el);
  const rows = [...el.querySelectorAll(".pick.sub")];
  assert.deepEqual(rows.map((r) => r.dataset.reading), ["score", "pm2_5", "voc", "nox"]);
  assert.equal(text(rows[0].querySelector(".name")), "Air score");
  assert.equal(text(rows[0].querySelector("small")), "A sensor of Air monitor");
  const score = rows[0].querySelector("select");
  assert.deepEqual([...score.options].map((o) => o.value), ["", "sensor.air_score"]);
  ctx.hass.states["sensor.air_score"].attributes.friendly_name = "Air monitor Indoor air quality score";
  const again = render(ctx, "living_room");
  assert.equal(again.querySelector('.pick.sub[data-reading="score"] select').options[1].textContent, "Indoor air quality score",
    "the device's name is not repeated");
  pick(score, "sensor.air_score");
  await tick();
  assert.deepEqual(ctx.sets.at(-1), ["living_room", { kind: "air", choice: "air",
    readings: { co2: "sensor.air_co2", score: "sensor.air_score" } }]);
});

test("not an administrator: everything shown, nothing changeable, and why", () => {
  const el = render(ctxOf({ admin: false }), "living_room");
  document.body.append(el);
  assert.equal(el.querySelector(".admin").hidden, false);
  assert.equal(text(el.querySelector(".admin")), "Only an administrator can change these.");
  assert.ok([...el.querySelectorAll("select")].every((c) => c.disabled));
});

test("a source shows where a choice came from; the page follows the model on update", () => {
  const store = { areas: { living_room: { type: "outside", climate: "none" } }, picked: {} };
  const el = render(ctxOf({ store }), "living_room");
  document.body.append(el);
  assert.equal(text(el.querySelector(".type-row small")), "Set in Pocket");
  assert.equal(el.querySelector(".type-row select").value, "outside");
  assert.equal(row(el, "climate").querySelector("select").value, "");
  update(el, ctxOf());
  assert.equal(text(el.querySelector(".type-row small")), "Default: every area is Inside until set otherwise");
  assert.equal(el.querySelector(".type-row select").value, "inside");
});

test("the areas of a type: each with its reading, then those without a main sensor; none, a way to Settings", () => {
  const ctx = ctxOf();
  // The living room's climate from HA's own area field, both areas Inside.
  ctx.hass.areas.living_room.temperature_entity_id = "sensor.a_t";
  const model = homeModel(ctx.hass, {}, { areas: { living_room: { type: "inside" }, hall: { type: "inside" } }, picked: {} });
  ctx.config = { rooms: model.rooms, thresholds: model.thresholds };
  const el = typedSheet.render(ctx, { kind: "typed", type: "inside", title: "Inside" });
  document.body.append(el);
  assert.deepEqual([...el.querySelectorAll(".gname")].map(text), ["Living room"]);
  assert.deepEqual([...el.querySelectorAll(".unset .drow")].map((r) => [text(r.querySelector(".r")), text(r.querySelector(".lt"))]),
    [["Hall", "Main sensor not set"]]);
  el.querySelector(".unset .drow").click();
  assert.deepEqual(ctx.routes, ["#/settings/areas/hall"], "its settings page, not another sheet");
  const none = typedSheet.render(ctx, { kind: "typed", type: "outside", title: "Outside" });
  assert.equal(text(none.querySelector(".empty")), "No areas assigned");
  none.querySelector(".assign").click();
  assert.deepEqual(ctx.routes, ["#/settings/areas/hall", "#/settings/areas"]);
});

test("the home store: read, merged per area, written whole; a recorded pick once", async () => {
  let value = { areas: { hall: { type: "inside" } }, picked: {} };
  const calls = [];
  const hass = { callWS: (msg) => { calls.push(msg.type);
    if (msg.type === "frontend/get_system_data") return Promise.resolve({ value });
    value = msg.value; return Promise.resolve(null); } };
  await saveArea(hass, "garden", { type: "outside", air: "none" });
  await saveArea(hass, "hall", { type: undefined });
  assert.deepEqual(value.areas, { hall: {}, garden: { type: "outside", air: "none" } });
  await markPicked(hass, "garden", "illuminance", "sensor.lux");
  await markPicked(hass, "garden", "illuminance", "sensor.other");
  assert.deepEqual(value.picked, { garden: ["illuminance"] });
  assert.equal(value.areas.garden.illuminance, "sensor.lux", "the second is not recorded");
  await saveArea(hass, "garden", { illuminance: "sensor.other" });
  assert.deepEqual(value.picked, { garden: ["illuminance"] }, "picked once stays: never picked again");
  assert.deepEqual(value.auto, {}, "a person's change: no longer the automatic value");
  assert.equal(KEY, "domosenso-pocket-home");
  assert.deepEqual(normalize({ areas: { x: { type: "attic" } }, picked: { x: "no" } }), { areas: { x: {} }, picked: {}, auto: {} });
  await assert.rejects(saveArea({}, "x", {}));
});

test("Include in checks: a switch, on by default whatever the type; a tap saves it, shown at once", async () => {
  const ctx = ctxOf({ store: { areas: { living_room: { type: "outside" } }, picked: {} } });
  const el = render(ctx, "living_room");
  document.body.append(el);
  const sw = el.querySelector(".checked-row .switch");
  assert.equal(text(el.querySelector(".checked-row .name")), "Include in checks");
  assert.equal(sw.getAttribute("aria-checked"), "true", "an outside area is checked too");
  sw.click();
  assert.equal(sw.getAttribute("aria-checked"), "false");
  await tick();
  assert.deepEqual(ctx.sets.at(-1), ["living_room", { checked: false }]);
  const reader = render(ctxOf({ admin: false }), "living_room");
  assert.ok(reader.querySelector(".checked-row .switch").disabled);
});
