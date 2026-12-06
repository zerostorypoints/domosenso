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
      // A home without Energy preferences: Home Assistant answers "No prefs".
      if (request.type === "energy/get_prefs") return Promise.reject({ code: "not_found" });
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

// A home with Energy preferences: the desk plug's energy meter is on the same device as its power.
function withEnergy(card, calls, { meterDevice = "desk-plug", consumption, prefsError } = {}) {
  card.hass = {
    ...card._hass,
    config: { currency: "CHF" },
    entities: {
      "sensor.desk_power": { device_id: "desk-plug" },
      "sensor.desk_energy": { device_id: meterDevice },
    },
    states: { ...card._hass.states, "sensor.price": { state: "0.25", attributes: { unit_of_measurement: "CHF/kWh" } } },
    callWS(request) {
      calls.push(request);
      const start = Date.parse(request.start_time ?? 0);
      if (request.type === "energy/get_prefs") {
        if (prefsError) return Promise.reject(prefsError);
        return Promise.resolve({ device_consumption: consumption ?? [{ stat_consumption: "sensor.desk_energy" }] });
      }
      if (request.type === "recorder/statistics_during_period") {
        const [id] = request.statistic_ids;
        if (request.types[0] === "change") {
          const kwh = request.period === "hour" ? [2, 1.5] : [1, 0.2];
          return Promise.resolve({ [id]: kwh.map((change, i) => ({ start: start + i * 3600000, change })) });
        }
        return Promise.resolve({ [id]: [{ start, mean: 50 }, { start: start + 3600000, mean: 80 }] });
      }
      return Promise.resolve(Object.fromEntries(request.entity_ids.map((id) => [id,
        id === "sensor.price" ? [{ s: "0.25", lu: start / 1000 }] : [{ s: "40", lu: start / 1000 }]])));
    },
  };
}

const settle = async () => { for (let i = 0; i < 5; i += 1) await new Promise(setImmediate); };

test("power chart offers 7 and 30 days", async () => {
  for (const [lang, labels] of [["en", ["4 h", "24 h", "7 days", "30 days"]], ["de", ["4 h", "24 h", "7 Tage", "30 Tage"]],
    ["pl", ["4 h", "24 h", "7 dni", "30 dni"]]]) {
    const card = makeCard({ lang, states });
    const calls = [];
    withHistory(card, calls);
    tiles(card)[1].click();
    await settle();
    const root = dialogRoot();
    try {
      assert.deepEqual([...root.querySelectorAll(".period button")].map((b) => b.textContent), labels, lang);
      root.querySelector("button[data-days='30']").click();
      await settle();
      assert.equal(root.querySelector("button[data-days='30']").getAttribute("aria-pressed"), "true");
      assert.equal(root.querySelector("button[data-hours='24']").getAttribute("aria-pressed"), "false");
      const last = calls.at(-1);
      assert.equal(last.type, "recorder/statistics_during_period");
      assert.equal(Date.parse(last.end_time) - Date.parse(last.start_time), 30 * 24 * 3600000);
    } finally {
      root?.querySelector(".close").click();
    }
  }
});

test("air chart keeps 4h and 24h only", async () => {
  const { openAirTrend } = await import("./lib/air-trend-dialog.js");
  const { t } = await import("./lib/i18n.js").then(async ({ createT }) => ({
    t: createT({ en: (await import("../translations/en.json", { with: { type: "json" } })).default }),
  }));
  const calls = [];
  const hass = { locale: { language: "en" }, states, callWS: (request) => { calls.push(request); return Promise.resolve({}); } };
  const trigger = document.createElement("button");
  document.body.append(trigger);
  const reading = { name: "CO2", entity: "sensor.co2", unit: "ppm" };
  openAirTrend({ hass, tile: reading, readings: [reading], pairs: new Map(), trigger, t });
  await settle();
  const root = dialogRoot();
  try {
    assert.deepEqual([...root.querySelectorAll(".period button")].map((b) => b.textContent), ["4 h", "24 h"]);
    assert.equal(root.querySelector(".range-energy"), null);
    assert.deepEqual(calls.map((c) => c.type), ["history/history_during_period"]);
  } finally {
    root?.querySelector(".close").click();
    trigger.remove();
  }
});

test("header shows energy and cost of the visible range", async () => {
  const card = makeCard({ states, config: { energy: { price: "sensor.price" } } });
  const calls = [];
  withEnergy(card, calls);
  tiles(card)[1].click();
  await settle();
  const root = dialogRoot();
  try {
    const header = root.querySelector(".range-energy");
    assert.ok(header, "a meter in Energy preferences gives the chart a header");
    assert.equal(header.hidden, false);
    assert.equal(header.textContent, "This range: 1.20 kWh, 0.30 CHF");
    assert.equal(header.querySelector(".range-note")?.hidden ?? true, true, "a price found, no note");
    const change = calls.find((c) => c.type === "recorder/statistics_during_period" && c.types[0] === "change");
    assert.deepEqual(change.statistic_ids, ["sensor.desk_energy"]);
    assert.equal(Date.parse(change.end_time) - Date.parse(change.start_time), 24 * 3600000);
    root.querySelector("button[data-days='7']").click();
    await settle();
    assert.equal(header.textContent, "This range: 3.50 kWh, 0.88 CHF");
    assert.ok(root.querySelector(".line").getAttribute("d"), "the hourly means are drawn");
    const ticks = [...root.querySelectorAll(".time span")].map((node) => node.textContent);
    assert.equal(ticks.length, 5);
    assert.ok(ticks.every((tick) => !/:/.test(tick)), `a week's ticks are dates: ${ticks}`);
  } finally {
    root?.querySelector(".close").click();
  }
});

test("header shows energy alone without a price, and the newest range wins", async () => {
  const card = makeCard({ states, config: {} });
  const calls = [];
  withEnergy(card, calls);
  const answer = card._hass.callWS;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  // The 4-hour meter answer arrives after the 7-day one.
  card._hass.callWS = (request) => request.type === "recorder/statistics_during_period" && request.types[0] === "change"
    && Date.parse(request.end_time) - Date.parse(request.start_time) === 4 * 3600000
    ? held.then(() => answer(request)) : answer(request);
  tiles(card)[1].click();
  await settle();
  const root = dialogRoot();
  try {
    const header = root.querySelector(".range-energy");
    assert.equal(header.querySelector(".range-total").textContent, "This range: 1.20 kWh");
    assert.equal(header.querySelector(".range-note").textContent, "No electricity price set");
    root.querySelector("button[data-hours='4']").click();
    await settle();
    root.querySelector("button[data-days='7']").click();
    await settle();
    release();
    await settle();
    assert.equal(header.querySelector(".range-total").textContent, "This range: 3.50 kWh");
  } finally {
    root?.querySelector(".close").click();
  }
});

test("power tile without a meter shows no header", async () => {
  const card = makeCard({ states, config: { energy: { price: "sensor.price" } } });
  const calls = [];
  withEnergy(card, calls, { meterDevice: "other-plug" });
  tiles(card)[1].click();
  await settle();
  const root = dialogRoot();
  try {
    assert.equal(root.querySelector(".range-energy"), null);
    assert.ok(root.querySelector(".line").getAttribute("d"));
    assert.ok(!calls.some((c) => c.type === "recorder/statistics_during_period"), "no meter, no meter statistics");
  } finally {
    root?.querySelector(".close").click();
  }
});

test("a two-channel plug's power tile reads the meter whose stat_rate it is", async () => {
  const card = makeCard({ states, config: { energy: { price: "sensor.price" } } });
  const calls = [];
  withEnergy(card, calls, { consumption: [
    { stat_consumption: "sensor.other_channel_energy", stat_rate: "sensor.other_channel_power" },
    { stat_consumption: "sensor.desk_energy", stat_rate: "sensor.desk_power" },
  ] });
  card._hass.entities["sensor.other_channel_energy"] = { device_id: "desk-plug" };
  tiles(card)[1].click();
  await settle();
  const root = dialogRoot();
  try {
    const change = calls.find((c) => c.type === "recorder/statistics_during_period" && c.types[0] === "change");
    assert.deepEqual(change.statistic_ids, ["sensor.desk_energy"]);
  } finally {
    root?.querySelector(".close").click();
  }
});

test("a power entity without a device gets the header through stat_rate", async () => {
  const card = makeCard({ states, config: { energy: { price: "sensor.price" } } });
  const calls = [];
  withEnergy(card, calls, { consumption: [{ stat_consumption: "sensor.desk_energy", stat_rate: "sensor.desk_power" }] });
  card._hass.entities = {};
  tiles(card)[1].click();
  await settle();
  const root = dialogRoot();
  try {
    assert.ok(root.querySelector(".range-energy:not([hidden])"), "header shown");
    const change = calls.find((c) => c.type === "recorder/statistics_during_period" && c.types[0] === "change");
    assert.deepEqual(change.statistic_ids, ["sensor.desk_energy"]);
  } finally {
    root?.querySelector(".close").click();
  }
});

test("a failed Energy preferences read gives no header", async () => {
  const card = makeCard({ states, config: { energy: { price: "sensor.price" } } });
  const calls = [];
  withEnergy(card, calls, { prefsError: new Error("socket closed") });
  tiles(card)[1].click();
  await settle();
  const root = dialogRoot();
  try {
    assert.equal(root.querySelector(".range-energy"), null);
    assert.ok(root.querySelector(".line").getAttribute("d"));
  } finally {
    root?.querySelector(".close").click();
  }
});
