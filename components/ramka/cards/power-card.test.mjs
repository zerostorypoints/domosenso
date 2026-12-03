import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import { shadowText } from "./testing/dom-env.mjs";
import "./power-card.js";

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;

const sensor = (state) => ({ state, attributes: {} });

const meters = [
  { name: "Hi-fi", entity: "sensor.hifi_power", voltage: "sensor.hifi_voltage" },
  { name: "Desk", entity: "sensor.desk_power" },
];

function makeCard({ lang = "en", states, config = {} }) {
  const card = document.createElement("power-card");
  card.setConfig({ meters, ...config });
  card.hass = { locale: { language: lang }, states };
  return card;
}

const states = {
  "sensor.hifi_power": sensor("123.6"),
  "sensor.hifi_voltage": sensor("229.7"),
  "sensor.desk_power": sensor("41.2"),
};

const tiles = (card) => [...card.shadowRoot.querySelectorAll("button.meter")];
const dialogRoot = () => document.body.querySelector("ramka-air-trend")?.shadowRoot;

test("a card without meters is refused", () => {
  const card = document.createElement("power-card");
  assert.throws(() => card.setConfig({}), /meters/);
  assert.throws(() => card.setConfig({ meters: [{ name: "No entity" }] }), /entity/);
});

test("each meter is a tile with its name and live draw, side by side", () => {
  const card = makeCard({ states });
  const shown = tiles(card);
  assert.equal(shown.length, 2);
  assert.deepEqual(shown.map((tile) => tile.querySelector(".name").textContent), ["Hi-fi", "Desk"]);
  assert.deepEqual(shown.map((tile) => tile.querySelector(".power").textContent), ["124W", "41W"]);
  assert.equal(shown[0].querySelector(".voltage").textContent, "230V");
  assert.equal(shown[1].querySelector(".voltage"), null, "a meter without voltage shows only its draw");
  assert.equal(card.shadowRoot.querySelector("ha-card").style.gridTemplateColumns, "repeat(2, 1fr)");
});

test("the draw follows the state on every update", () => {
  const card = makeCard({ states });
  card.hass = { ...card._hass, states: { ...states, "sensor.desk_power": sensor("180.4") } };
  assert.equal(tiles(card)[1].querySelector(".power").textContent, "180W");
});

test("a meter without a reading keeps its tile and shows the common dash in every language", () => {
  for (const lang of ["en", "de", "pl"]) {
    const card = makeCard({ lang, states: { "sensor.hifi_power": sensor("unavailable") } });
    const [hifi, desk] = tiles(card);
    assert.equal(hifi.querySelector(".power").textContent, "–", lang);
    assert.equal(hifi.querySelector(".voltage").textContent, "–", lang);
    assert.equal(desk.querySelector(".power").textContent, "–", lang);
  }
});

test("in English no Polish letter reaches the page", () => {
  assert.doesNotMatch(shadowText(makeCard({ lang: "en", states })), POLISH);
});

function withHistory(card, calls) {
  card.hass = {
    ...card._hass,
    callWS(request) {
      calls.push(request);
      const start = Date.parse(request.start_time) / 1000;
      return Promise.resolve(Object.fromEntries(request.entity_ids.map((id) => [id,
        id.startsWith("sensor.printer") ? [{ s: "printing", lu: start }] : [{ s: "40", lu: start }, { s: "120", lu: start + 600 }]])));
    },
  };
}

test("a tap opens the meter's power history for 24 hours, with every meter and voltage to switch to", async () => {
  const card = makeCard({ states });
  const calls = [];
  withHistory(card, calls);
  tiles(card)[1].click();
  await new Promise(setImmediate);
  const root = dialogRoot();
  try {
    assert.ok(root, "the shared trend dialog opens");
    assert.equal(root.querySelector("dialog").open, true);
    assert.deepEqual(calls[0].entity_ids, ["sensor.desk_power"]);
    assert.equal(Date.parse(calls[0].end_time) - Date.parse(calls[0].start_time), 24 * 3600000);
    assert.equal(root.querySelector("button[data-hours='24']").getAttribute("aria-pressed"), "true");
    assert.equal(root.querySelector("h2").textContent, "Desk · W");
    const readings = [...root.querySelectorAll(".readings button")];
    assert.deepEqual(readings.map((button) => button.dataset.reading),
      ["sensor.hifi_power", "sensor.desk_power", "sensor.hifi_voltage"]);
    assert.match(readings[2].textContent, /Hi-fi voltage.*230 V/);
    assert.equal(readings[1].getAttribute("aria-pressed"), "true");
    assert.ok(root.querySelector(".line").getAttribute("d"));
    root.querySelector("button[data-hours='4']").click();
    await new Promise(setImmediate);
    assert.equal(Date.parse(calls[1].end_time) - Date.parse(calls[1].start_time), 4 * 3600000);
    readings[2].click();
    await new Promise(setImmediate);
    assert.deepEqual(calls[2].entity_ids, ["sensor.hifi_voltage"]);
  } finally {
    root?.querySelector(".close").click();
  }
  assert.equal(document.body.querySelector("ramka-air-trend"), null);
});

test("a meter's trend events draw on its chart and mark its tile", async () => {
  const card = makeCard({
    lang: "en",
    states: { ...states, "sensor.printer_stage": sensor("printing") },
    config: {
      trend_events: [{ measurement: "sensor.desk_power", label: "3D printer", display: "track", rules: [
        { state: "printing", when: { "sensor.printer_stage": ["printing"] } },
        { state: "idle", when: { "sensor.printer_stage": ["idle"] } },
      ] }],
    },
  });
  const [hifi, desk] = tiles(card);
  assert.equal(hifi.querySelector("ha-icon"), null);
  assert.equal(desk.querySelector("ha-icon")?.getAttribute("icon"), "mdi:layers-outline");
  assert.equal(desk.getAttribute("aria-description"), "3D printer");
  const calls = [];
  withHistory(card, calls);
  desk.click();
  await new Promise(setImmediate);
  const root = dialogRoot();
  try {
    assert.deepEqual(calls[0].entity_ids, ["sensor.desk_power", "sensor.printer_stage"]);
    assert.ok(root.querySelector(".track [data-state='printing']"));
    assert.equal(root.querySelector(".track-name").textContent, "3D printer");
    assert.equal(root.querySelector(".track-state").textContent, "Printing");
  } finally {
    root?.querySelector(".close").click();
  }
});

test("a meter without a reading opens its history and its button shows the dash, not NaN", async () => {
  const card = makeCard({ states: { ...states, "sensor.desk_power": sensor("unavailable") } });
  withHistory(card, []);
  tiles(card)[1].click();
  await new Promise(setImmediate);
  const root = dialogRoot();
  try {
    const desk = root.querySelector("[data-reading='sensor.desk_power'] .reading-value");
    assert.equal(desk.textContent, "–");
  } finally {
    root?.querySelector(".close").click();
  }
});

test("the chart closes when the Ramka leaves ambient", async () => {
  const mode = "input_select.ramka_mode";
  const card = makeCard({ states, config: { mode_entity: mode } });
  let publish;
  card.hass = {
    ...card._hass,
    callWS: async () => ({}),
    connection: { subscribeMessage(callback, message) {
      assert.deepEqual(message, { type: "subscribe_entities", entity_ids: [mode] });
      publish = callback;
      return Promise.resolve(() => {});
    } },
  };
  tiles(card)[0].click();
  try {
    publish({ c: { [mode]: { "+": { s: "controls" } } } });
    await new Promise(setImmediate);
    assert.equal(document.body.querySelector("ramka-air-trend"), null);
  } finally {
    dialogRoot()?.querySelector(".close").click();
  }
});

test("a drag across a tile does not open the chart", () => {
  const card = makeCard({ states });
  withHistory(card, []);
  const tile = tiles(card)[0];
  tile.dispatchEvent(new window.PointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
  tile.dispatchEvent(new window.MouseEvent("click", { detail: 1, clientX: 110, clientY: 10 }));
  const opened = document.body.querySelector("ramka-air-trend");
  opened?.shadowRoot.querySelector(".close").click();
  assert.equal(opened, null);
});
