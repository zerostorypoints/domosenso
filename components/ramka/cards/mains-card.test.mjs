import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import { shadowText } from "./testing/dom-env.mjs";
import "./mains-card.js";

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;

const sensor = (state) => ({ state, attributes: {} });

// The voltage history comes from the REST API; a short series is enough to draw the range labels.
function makeCard({ lang = "pl", states, series = [] }) {
  const card = document.createElement("mains-card");
  card.setConfig({ power: "sensor.p", voltage: "sensor.v" });
  card.hass = { locale: { language: lang }, states, callApi: async () => [series] };
  return card;
}

test("power and voltage are rounded with their units", () => {
  const card = makeCard({ states: { "sensor.p": sensor("123.6"), "sensor.v": sensor("229.7") } });
  assert.equal(card.shadowRoot.querySelector(".power").textContent, "124W");
  assert.equal(card.shadowRoot.querySelector(".voltage").textContent, "230V");
});

test("a missing reading shows the common no-value dash in every language", () => {
  for (const lang of ["en", "de", "pl"]) {
    const card = makeCard({ lang, states: {} });
    assert.equal(card.shadowRoot.querySelector(".power").textContent, "–", lang);
    assert.equal(card.shadowRoot.querySelector(".voltage").textContent, "–", lang);
  }
});

test("the range tooltips come from the dictionary", async () => {
  // happy-dom has no canvas: give the drawing code a context that swallows every call.
  const ctx = new Proxy({ fillStyle: "#03a9f4" }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const proto = window.HTMLCanvasElement.prototype;
  const realGetContext = proto.getContext;
  proto.getContext = () => ctx;
  try {
    const now = Date.now();
    const series = [{ last_changed: new Date(now - 3000000).toISOString(), state: "230.04" }, { last_changed: new Date(now - 1000000).toISOString(), state: "230.04" }];
    const card = makeCard({ lang: "en", states: {}, series });
    const canvas = card.shadowRoot.querySelector("canvas");
    Object.defineProperty(canvas, "clientWidth", { value: 300 });
    Object.defineProperty(canvas, "clientHeight", { value: 100 });
    await card._fetch();
    assert.equal(card.shadowRoot.querySelector(".range.max").title, "max 230.0 V");
    assert.equal(card.shadowRoot.querySelector(".range.min").title, "min 230.0 V");
    assert.equal(card.shadowRoot.querySelector(".range.max").textContent, "232 V");
  } finally {
    proto.getContext = realGetContext;
  }
});

test("in English no Polish letter reaches the page", () => {
  assert.doesNotMatch(shadowText(makeCard({ lang: "en", states: {} })), POLISH);
});

// 0.28.0: a tap opens the power and voltage history in the Air page's chart.
const dialogRoot = () => document.body.querySelector("ramka-air-trend")?.shadowRoot;

function tappable(config = {}, lang = "en") {
  const card = document.createElement("mains-card");
  card.setConfig({ power: "sensor.p", voltage: "sensor.v", ...config });
  const calls = [];
  card.hass = {
    locale: { language: lang },
    states: { "sensor.p": sensor("123.6"), "sensor.v": sensor("229.7"), "sensor.stage": sensor("printing") },
    callApi: async () => [[]],
    callWS(request) {
      calls.push(request);
      const start = Date.parse(request.start_time) / 1000;
      return Promise.resolve(Object.fromEntries(request.entity_ids.map((id) => [id,
        id === "sensor.stage" ? [{ s: "printing", lu: start }] : [{ s: "40", lu: start }, { s: "120", lu: start + 600 }]])));
    },
  };
  return { card, calls };
}

test("a tap opens the power history for 24 hours, with the voltage to switch to", async () => {
  const { card, calls } = tappable();
  card.shadowRoot.querySelector(".power").click();
  await new Promise(setImmediate);
  const root = dialogRoot();
  try {
    assert.equal(root.querySelector("dialog").open, true);
    assert.deepEqual(calls[0].entity_ids, ["sensor.p"]);
    assert.equal(Date.parse(calls[0].end_time) - Date.parse(calls[0].start_time), 24 * 3600000);
    assert.equal(root.querySelector("h2").textContent, "Power · W");
    const readings = [...root.querySelectorAll(".readings button")];
    assert.deepEqual(readings.map((b) => b.dataset.reading), ["sensor.p", "sensor.v"]);
    assert.match(readings[1].textContent, /Voltage.*230 V/);
    readings[1].click();
    await new Promise(setImmediate);
    assert.deepEqual(calls[1].entity_ids, ["sensor.v"]);
  } finally {
    root?.querySelector(".close").click();
  }
});

test("a tap on the voltage or its line opens the voltage", async () => {
  for (const selector of [".voltage", ".chart"]) {
    const { card, calls } = tappable({}, "pl");
    card.shadowRoot.querySelector(selector).click();
    await new Promise(setImmediate);
    const root = dialogRoot();
    try {
      assert.deepEqual(calls[0].entity_ids, ["sensor.v"], selector);
      assert.equal(root.querySelector("h2").textContent, "Napięcie · V");
    } finally {
      root?.querySelector(".close").click();
    }
  }
});

test("a trend event on the power draws its track and marks the card", async () => {
  const { card, calls } = tappable({ trend_events: [{ measurement: "sensor.p", label: "3D printer", display: "track", rules: [
    { state: "printing", when: { "sensor.stage": ["printing"] } }, { state: "idle", when: { "sensor.stage": ["idle"] } }] }] });
  const marker = card.shadowRoot.querySelector("ha-icon.layers");
  assert.equal(marker?.getAttribute("icon"), "mdi:layers-outline");
  assert.equal(card.shadowRoot.querySelector("ha-card").getAttribute("aria-description"), "3D printer");
  card.shadowRoot.querySelector(".power").click();
  await new Promise(setImmediate);
  const root = dialogRoot();
  try {
    assert.deepEqual(calls[0].entity_ids, ["sensor.p", "sensor.stage"]);
    assert.equal(root.querySelector(".track-name").textContent, "3D printer");
  } finally {
    root?.querySelector(".close").click();
  }
});

test("without trend events the card has no marker", () => {
  assert.equal(tappable().card.shadowRoot.querySelector("ha-icon.layers"), null);
});

test("a drag across the card does not open the chart", () => {
  const { card } = tappable();
  const target = card.shadowRoot.querySelector("ha-card");
  target.dispatchEvent(new window.PointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
  target.dispatchEvent(new window.MouseEvent("click", { detail: 1, clientX: 110, clientY: 10 }));
  const opened = document.body.querySelector("ramka-air-trend");
  opened?.shadowRoot.querySelector(".close").click();
  assert.equal(opened, null);
});

test("the chart closes when the Ramka leaves ambient", async () => {
  const mode = "input_select.ramka_mode";
  const { card } = tappable({ mode_entity: mode });
  let publish;
  card.hass = { ...card._hass, callWS: async () => ({}), connection: { subscribeMessage(callback) {
    publish = callback;
    return Promise.resolve(() => {});
  } } };
  card.shadowRoot.querySelector(".power").click();
  try {
    publish({ c: { [mode]: { "+": { s: "controls" } } } });
    await new Promise(setImmediate);
    assert.equal(document.body.querySelector("ramka-air-trend"), null);
  } finally {
    dialogRoot()?.querySelector(".close").click();
  }
});
