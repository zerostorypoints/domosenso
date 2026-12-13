import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import { shadowText } from "./testing/dom-env.mjs";
import "./air-card.js";
import { airPlot } from "./lib/air-trend-data.js";

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;

const sensor = (state) => ({ state, attributes: {} });

function makeCard({ lang = "pl", states, config }) {
  const card = document.createElement("air-card");
  card.setConfig(config);
  card.hass = { locale: { language: lang }, states };
  return card;
}

const labels = (card) => [...card.shadowRoot.querySelectorAll(".label")].map((e) => e.textContent);

// Without labels in the config the card names its three levels itself.
const bare = {
  score: { name: "Score", entity: "sensor.score", higher_is_better: true, levels: [[80], [60], [0]] },
  tiles: [{ name: "CO₂", entity: "sensor.co2", unit: "ppm", levels: [[800], [1200], [null]] }],
};

test("default level names per language: good, fair, poor", () => {
  const cases = {
    en: ["Good", "Fair", "Poor"], de: ["Gut", "Mässig", "Schlecht"], pl: ["Dobry", "Umiarkowany", "Zły"],
  };
  for (const [lang, [good, fair, poor]] of Object.entries(cases)) {
    for (const [co2, expected] of [["500", good], ["1000", fair], ["1500", poor]]) {
      const card = makeCard({ lang, states: { "sensor.score": sensor("90"), "sensor.co2": sensor(co2) }, config: bare });
      assert.deepEqual(labels(card), [good, expected], `${lang} ${co2}`);
    }
    const low = makeCard({ lang, states: { "sensor.score": sensor("40"), "sensor.co2": sensor("500") }, config: bare });
    assert.equal(labels(low)[0], poor, `${lang}: score 40`);
  }
});

test("a label in the config is shown as it is, in every language", () => {
  const config = {
    tiles: [{ name: "CO₂", entity: "sensor.co2", levels: [[800, "fine"], [1200, "soon"], [null, "now"]] }],
  };
  for (const lang of ["en", "de", "pl"]) {
    assert.deepEqual(labels(makeCard({ lang, states: { "sensor.co2": sensor("1000") }, config })), ["soon"], lang);
  }
});

test("value, unit and the colour of the level", () => {
  const card = makeCard({ lang: "en", states: { "sensor.score": sensor("90"), "sensor.co2": sensor("1500") }, config: bare });
  const tile = card.shadowRoot.querySelector('[data-i="0"]');
  assert.equal(tile.querySelector(".value").textContent, "1500ppm");
  assert.equal(tile.querySelector(".label").style.color, "var(--poor)");
});

test("a tile whose entity is unavailable is left out", () => {
  const card = makeCard({ lang: "en", states: { "sensor.score": sensor("90"), "sensor.co2": sensor("unavailable") }, config: bare });
  assert.equal(card.shadowRoot.querySelectorAll(".tile").length, 1);
});

test("in English no Polish letter reaches the page", () => {
  const card = makeCard({ lang: "en", states: { "sensor.score": sensor("70"), "sensor.co2": sensor("900") }, config: bare });
  assert.doesNotMatch(shadowText(card), POLISH);
});

// SPEC-021 amendment 1: the settings dashboard's Air page drives the card live.
const live = {
  score: { name: "Score", entity: "sensor.score", higher_is_better: true, show: "input_boolean.air_score",
           levels: [[{ entity: "input_number.score_fair", default: 80 }], [{ entity: "input_number.score_poor", default: 60 }], [0]] },
  tiles: [
    { name: "CO₂", entity: "sensor.co2", show: "input_boolean.air_co2",
      levels: [[{ entity: "input_number.co2_raised", default: 800 }], [{ entity: "input_number.co2_high", default: 1200 }], [null]] },
    { name: "VOC", entity: "sensor.voc", show: "input_boolean.air_voc", levels: [[150], [250], [null]] },
  ],
};
const names = (card) => [...card.shadowRoot.querySelectorAll(".name")].map((e) => e.textContent);
const colour = (card, i) => card.shadowRoot.querySelector(`[data-i="${i}"] .label`).style.color;

test("show: off leaves a tile out, the others share its room, and on brings it back", () => {
  const states = { "sensor.score": sensor("90"), "sensor.co2": sensor("900"), "sensor.voc": sensor("100"),
                   "input_boolean.air_score": sensor("on"), "input_boolean.air_co2": sensor("on"), "input_boolean.air_voc": sensor("off") };
  const card = makeCard({ lang: "en", states, config: live });
  assert.deepEqual(names(card), ["Score", "CO₂"]);
  card.hass = { locale: { language: "en" }, states: { ...states, "input_boolean.air_voc": sensor("on"), "input_boolean.air_score": sensor("off") } };
  assert.deepEqual(names(card), ["CO₂", "VOC"]);
  assert.equal(card.shadowRoot.querySelectorAll(".score").length, 0);
  // A switch that is not there (unavailable) shows the tile, as without show:.
  card.hass = { locale: { language: "en" }, states: { "sensor.score": sensor("90"), "sensor.co2": sensor("900"), "sensor.voc": sensor("100") } };
  assert.deepEqual(names(card), ["Score", "CO₂", "VOC"]);
});

test("an entity limit moves the colour, read on every update", () => {
  const states = { "sensor.co2": sensor("900"), "sensor.score": sensor("75") };
  const card = makeCard({ lang: "en", states, config: live });
  assert.equal(colour(card, 0), "var(--fair)");            // 900 ≥ the default 800
  assert.equal(colour(card, "score"), "var(--fair)");      // 75 < the default 80: fair
  card.hass = { locale: { language: "en" }, states: { ...states, "input_number.co2_raised": sensor("1000.0"), "input_number.score_fair": sensor("70") } };
  assert.equal(colour(card, 0), "var(--good)");
  assert.equal(colour(card, "score"), "var(--good)");
});

test("an unusable limit keeps the literal default", () => {
  for (const state of ["unavailable", "unknown", "", "high"]) {
    const card = makeCard({ lang: "en", states: { "sensor.co2": sensor("900"), "input_number.co2_raised": sensor(state) }, config: live });
    assert.equal(colour(card, 0), "var(--fair)", state);
  }
});

test("without show: and with literal levels the card is as before", () => {
  const states = { "sensor.score": sensor("90"), "sensor.co2": sensor("1000") };
  const card = makeCard({ lang: "en", states, config: bare });
  assert.deepEqual(names(card), ["Score", "CO₂"]);
  assert.deepEqual(labels(card), ["Good", "Fair"]);
});

// The Air page's colours: an input_select per level whose state is a named colour's id.
const level = (card, key) => card.style.getPropertyValue(`--${key}`);

test("the levels' colours are the colour selects' named colours, green, amber and red without them", () => {
  const states = { "sensor.score": sensor("90"), "sensor.co2": sensor("1000") };
  const plain = makeCard({ lang: "en", states, config: bare });
  assert.deepEqual(["good", "fair", "poor"].map((k) => level(plain, k)),
                   ["var(--graph-color-9, #5be37a)", "var(--graph-color-2, #f5c542)", "var(--graph-color-3, #ff7a5c)"]);
  const colors = { good: "input_select.good", fair: "input_select.fair", poor: "input_select.poor" };
  const card = makeCard({ lang: "en", states: { ...states, "input_select.good": sensor("teal"), "input_select.fair": sensor("light blue"),
                                                "input_select.poor": sensor("magenta") }, config: { ...bare, colors } });
  assert.deepEqual(["good", "fair", "poor"].map((k) => level(card, k)),
                   ["var(--graph-color-4, #4fd1b5)", "var(--graph-color-8, #8fd3ff)", "var(--graph-color-11, #e040fb)"]);
  // The tile in the fair level shows the fair colour; a select that is no colour id keeps the default, live.
  assert.equal(colour(card, 0), "var(--fair)");
  card.hass = { locale: { language: "en" }, states: { ...states, "input_select.good": sensor("unavailable"), "input_select.poor": sensor("violet") } };
  assert.deepEqual(["good", "fair", "poor"].map((k) => level(card, k)),
                   ["var(--graph-color-9, #5be37a)", "var(--graph-color-2, #f5c542)", "var(--graph-color-3, #ff7a5c)"]);
});

test("a lone tile takes both rows (a room with one reading, 0.19.0)", () => {
  const one = { tiles: [{ name: "CO₂", entity: "sensor.co2", unit: "ppm", levels: [[800], [1200], [null]] }] };
  const card = makeCard({ states: { "sensor.co2": sensor("755") }, config: one });
  assert.deepEqual([...card.shadowRoot.querySelectorAll(".tile")].map((e) => e.className), ["tile single"]);
  assert.ok(card.shadowRoot.querySelector("button.tile.single"));
  assert.equal(card.shadowRoot.querySelector("ha-icon"), null);
  const two = { tiles: [...one.tiles, { name: "PM2.5", entity: "sensor.pm", levels: [[15], [35], [null]] }] };
  const pair = makeCard({ states: { "sensor.co2": sensor("755"), "sensor.pm": sensor("3") }, config: two });
  assert.deepEqual([...pair.shadowRoot.querySelectorAll(".tile")].map((e) => e.className), ["tile", "tile"]);
});

test("every reading opens its chart, and only paired readings show a layers icon", async () => {
  const card = makeCard({
    lang: "en",
    states: { "sensor.co2": sensor("900"), "sensor.voc": sensor("105") },
    config: {
      tiles: live.tiles,
      trend_events: [{ measurement: "sensor.co2", label: "Patio window", display: "bands",
        rules: [{ state: "open", when: { "binary_sensor.window": ["on"] } }] }],
    },
  });
  const calls = [];
  card.hass = {
    ...card._hass,
    callWS(request) {
      calls.push(request);
      const start = Date.parse(request.start_time) / 1000;
      return Promise.resolve({
        "sensor.co2": [{ s: "900", lu: start }, { s: "870", lu: start + 300 }],
        "binary_sensor.window": [{ s: "on", lu: start }],
        "sensor.voc": [{ s: "105", lu: start }, { s: "97", lu: start + 300 }],
      });
    },
  };
  const unpaired = card.shadowRoot.querySelector('button[data-i="1"]');
  const trigger = card.shadowRoot.querySelector('button[data-i="0"]');
  assert.ok(trigger, "the paired CO₂ tile is a keyboard-accessible button");
  assert.equal(trigger.querySelector("ha-icon")?.getAttribute("icon"), "mdi:layers-outline");
  assert.equal(trigger.getAttribute("aria-description"), "Patio window");
  assert.ok(unpaired, "a reading without events still opens its own chart");
  assert.equal(unpaired.querySelector("ha-icon"), null);
  unpaired.click();
  await new Promise(setImmediate);
  const unpairedDialog = document.body.querySelector("ramka-air-trend").shadowRoot;
  try {
    assert.equal(unpairedDialog.querySelector("[data-reading='sensor.voc']").getAttribute("aria-pressed"), "true");
    assert.deepEqual(calls.pop().entity_ids, ["sensor.voc"]);
    assert.equal(unpairedDialog.querySelector(".track").hidden, true);
    assert.equal(unpairedDialog.querySelector(".track-key")?.hidden ?? true, true);
  } finally {
    unpairedDialog.querySelector(".close").click();
  }
  trigger.dispatchEvent(new window.PointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
  trigger.dispatchEvent(new window.MouseEvent("click", { detail: 1, clientX: 110, clientY: 10 }));
  const unwanted = document.body.querySelector("ramka-air-trend");
  unwanted?.shadowRoot.querySelector(".close").click();
  assert.ok(!unwanted, "dragging a tile must not open details");
  trigger.click();
  await new Promise(setImmediate);
  const dialog = document.body.querySelector("ramka-air-trend").shadowRoot.querySelector("dialog");
  try {
    assert.equal(dialog.open, true);
    assert.deepEqual(calls[0].entity_ids, ["sensor.co2", "binary_sensor.window"]);
    assert.equal(Date.parse(calls[0].end_time) - Date.parse(calls[0].start_time), 4 * 3600000);
    assert.equal(dialog.querySelector("button[data-hours='4']").getAttribute("aria-pressed"), "true");
    assert.ok(dialog.querySelector("[data-state='open']"));
    dialog.querySelector("button[data-hours='24']").click();
    await new Promise(setImmediate);
    assert.equal(Date.parse(calls[1].end_time) - Date.parse(calls[1].start_time), 24 * 3600000);
    assert.equal(dialog.querySelector("button[data-hours='24']").getAttribute("aria-pressed"), "true");
    assert.ok(dialog.querySelector("path").getAttribute("d"));
    const readingButtons = [...dialog.querySelectorAll(".readings button")];
    assert.deepEqual(readingButtons.map((button) => button.dataset.reading), ["sensor.co2", "sensor.voc"]);
    assert.match(readingButtons[1].textContent, /VOC.*105/);
    readingButtons[1].click();
    await new Promise(setImmediate);
    assert.deepEqual(calls[2].entity_ids, ["sensor.voc"]);
    assert.equal(Date.parse(calls[2].end_time) - Date.parse(calls[2].start_time), 24 * 3600000);
    assert.equal(readingButtons[1].getAttribute("aria-pressed"), "true");
    assert.equal(dialog.querySelector(".bands").childElementCount, 0);
    assert.equal(dialog.querySelectorAll(".chart svg:not([hidden])").length, 1);
    readingButtons[0].click();
    await new Promise(setImmediate);
    assert.ok(dialog.querySelector(".bands [data-state='open']"));
    window.dispatchEvent(new window.Event("location-changed"));
    assert.equal(document.body.querySelector("ramka-air-trend"), null, "navigation dismisses air details");
  } finally {
    dialog.querySelector("button.close").click();
    assert.equal(document.body.querySelector("ramka-air-trend"), null);
  }
});

test("the printing track keeps pause and missing status distinct when the stage stays printing", async () => {
  const measurement = "sensor.particles";
  const status = "sensor.printer_status";
  const stage = "sensor.printer_stage";
  const card = makeCard({
    lang: "en",
    states: { [measurement]: sensor("3"), [status]: sensor("finish"), [stage]: sensor("idle") },
    config: {
      lang: "pl",
      tiles: [{ name: "PM2.5", entity: measurement }],
      trend_events: [{ measurement, display: "track", label: "Printer", rules: [
        { state: "paused", when: { [status]: ["pause"] } },
        { state: "preparing", when: { [status]: ["prepare"] } },
        { state: "printing", when: { [status]: ["running"], [stage]: ["printing"] } },
        { state: "idle", when: { [status]: ["finish"] } },
      ] }],
    },
  });
  let publish;
  card.hass = {
    ...card._hass,
    connection: { subscribeMessage(callback, { entity_ids }) {
      assert.deepEqual(entity_ids, [status, stage]);
      publish = callback;
      return Promise.resolve(() => {});
    } },
    callWS({ start_time, entity_ids }) {
      const start = Date.parse(start_time) / 1000;
      assert.deepEqual(entity_ids, [measurement, status, stage]);
      return Promise.resolve({
        [measurement]: [{ s: "3", lu: start }, { s: "unavailable", lu: start + 600 }],
        [status]: ["prepare", "running", "pause", "unavailable", "finish"]
          .map((s, i) => ({ s, lu: start + i * 2000 })),
        [stage]: [{ s: "printing", lu: start + 2000 }],
      });
    },
  };
  const trigger = card.shadowRoot.querySelector("button.tile");
  assert.ok(trigger.hasAttribute("data-own-tap"), "a tile tap must not trigger the Ramka's outside controls");
  trigger.click();
  const modal = document.body.querySelector("ramka-air-trend");
  const root = modal.shadowRoot;
  try {
    await new Promise(setImmediate);
    assert.ok(modal.hasAttribute("data-own-swipe"));
    assert.equal(root.querySelector(".close").textContent, "Zamknij");
    const key = root.querySelector(".track-key");
    assert.ok(key && !key.hidden, "a state track identifies its source above the plot");
    assert.equal(key.querySelector(".track-name").textContent, "Printer");
    assert.equal(key.querySelector(".track-state").textContent, "Bez zadania");
    assert.equal(typeof publish, "function");
    publish({ c: { [status]: { "+": { s: "running" } }, [stage]: { "+": { s: "printing" } } } });
    assert.equal(key.querySelector(".track-state").textContent, "Druk");
    const segments = [...root.querySelectorAll(".track [data-state]")];
    assert.deepEqual(segments.map((node) => node.dataset.state),
      ["preparing", "printing", "paused", "gap", "idle"]);
    assert.equal(root.querySelector(".events"), null, "the timeline replaces the text list under the chart");
    assert.equal(root.querySelector(".track").getAttribute("aria-label"), "Printer");
    assert.match(segments[2].title, /^Pauza · \d{2}:\d{2}–\d{2}:\d{2}$/);
    assert.equal(segments[2].getAttribute("aria-label"), segments[2].title);
    assert.equal(segments[2].tagName, "BUTTON");
    segments[2].click();
    const detail = root.querySelector(".event-detail");
    assert.equal(detail.querySelector("output").textContent, `Printer · ${segments[2].title}`);
    assert.equal(root.querySelector(".event-detail").hidden, false);
    detail.querySelector(".previous").click();
    assert.equal(detail.querySelector("output").textContent, `Printer · ${segments[1].title}`);
    detail.querySelector(".next").click();
    assert.equal(detail.querySelector("output").textContent, `Printer · ${segments[2].title}`);
    assert.match(root.querySelector("svg").getAttribute("aria-label"), /3/);
    assert.equal(root.querySelector(".line").getAttribute("d"), "M0 100 L26.7 100");
    assert.equal(root.querySelectorAll(".bands [data-state]").length, 0);
  } finally {
    root.querySelector(".close").click();
  }
});

test("a Recorder reading changes at its timestamp and remains flat until the next reading", () => {
  assert.match(airPlot([{ t: 0, v: 2 }, { t: 300, v: 50 }], 0, 400).path,
    /^M0 [\d.]+ H480 V[\d.]+ L640 [\d.]+$/);
});

test("air details close when the local Ramka enters controls", async () => {
  const mode = "input_select.ramka_mode";
  const card = makeCard({ states: { "sensor.co2": sensor("840") }, config: { ...live, mode_entity: mode } });
  let publish;
  let unsubscribed = false;
  card.hass = {
    ...card._hass,
    callWS: async () => ({}),
    connection: { subscribeMessage(callback, message) {
      assert.deepEqual(message, { type: "subscribe_entities", entity_ids: [mode] });
      publish = callback;
      return Promise.resolve(() => { unsubscribed = true; });
    } },
  };
  card.shadowRoot.querySelector("button.tile").click();
  try {
    assert.equal(typeof publish, "function");
    publish({ a: { [mode]: { s: "ambient" } } });
    assert.ok(document.body.querySelector("ramka-air-trend"));
    publish({ c: { [mode]: { "+": { s: "controls" } } } });
    await new Promise(setImmediate);
    assert.equal(document.body.querySelector("ramka-air-trend"), null);
    assert.equal(unsubscribed, true);
  } finally {
    document.body.querySelector("ramka-air-trend")?.shadowRoot.querySelector(".close").click();
  }
});

test("Ramka holds the room that opened the chart and releases it on close", async () => {
  const card = makeCard({
    states: { "sensor.co2": sensor("840") },
    config: {
      ...live,
      rotation_hold: { start: "script.ramka_air_trend_open", timer: "timer.ramka_air_trend", room: 2 },
    },
  });
  const services = [];
  card.hass = {
    ...card._hass,
    callWS: async () => ({}),
    callService: async (...args) => { services.push(args); },
  };
  document.body.append(card);
  const trigger = card.shadowRoot.querySelector("button.tile");
  trigger.click();
  const modal = document.body.querySelector("ramka-air-trend");
  try {
    await new Promise(setImmediate);
    assert.deepEqual(services, [["script", "ramka_air_trend_open", { room: 2 }]]);
    modal.shadowRoot.querySelector(".close").click();
    await new Promise(setImmediate);
    assert.deepEqual(services.at(-1), ["timer", "cancel", { entity_id: "timer.ramka_air_trend" }]);
    assert.equal(card.shadowRoot.activeElement, trigger);
  } finally {
    modal.shadowRoot.querySelector(".close").click();
    card.remove();
  }
});

test("a chart closes when music takes over or HA disconnects", async () => {
  const timer = "timer.ramka_air_trend";
  const music = "binary_sensor.ramka_music_view";
  for (const interruption of ["music", "disconnect"]) {
    const card = makeCard({
      states: { "sensor.co2": sensor("840") },
      config: {
        ...live,
        rotation_hold: { start: "script.ramka_air_trend_open", timer, music },
      },
    });
    let publish;
    let disconnect;
    card.hass = { ...card._hass, callWS: async () => ({}), callService: async () => {},
      connection: {
        subscribeMessage(callback, { entity_ids }) {
          assert.deepEqual(entity_ids, [music]);
          publish = callback;
          return Promise.resolve(() => {});
        },
        addEventListener(name, callback) { if (name === "disconnected") disconnect = callback; },
        removeEventListener(name) { if (name === "disconnected") disconnect = null; },
      },
    };
    card.shadowRoot.querySelector("button.tile").click();
    const modal = document.body.querySelector("ramka-air-trend");
    try {
      publish({ a: { [music]: { s: "off" } } });
      assert.ok(modal.isConnected);
      if (interruption === "music") publish({ c: { [music]: { "+": { s: "on" } } } });
      if (interruption === "disconnect") disconnect?.();
      assert.equal(modal.isConnected, false, interruption);
      assert.equal(disconnect, null);
    } finally {
      modal.shadowRoot.querySelector(".close").click();
      await new Promise(setImmediate);
    }
  }
});

test("a reopened air trend starts its hold after the previous chart cancels", async () => {
  const timer = "timer.ramka_air_trend";
  const card = makeCard({ states: { "sensor.co2": sensor("840") }, config: {
    ...live, rotation_hold: { start: "script.ramka_air_trend_open", timer },
  } });
  let finishCancel;
  const calls = [];
  card.hass = { ...card._hass, callWS: async () => ({}), callService: async (_domain, service) => {
    calls.push(service);
    if (service === "cancel" && !finishCancel) await new Promise((resolve) => { finishCancel = resolve; });
  } };
  const tile = card.shadowRoot.querySelector("button.tile");
  const modal = () => document.body.querySelector("ramka-air-trend");
  tile.click();
  modal().shadowRoot.querySelector(".close").click();
  tile.click();
  const reopened = modal();
  try {
    await new Promise(setImmediate);
    assert.deepEqual(calls, ["ramka_air_trend_open", "cancel"]);
    finishCancel();
    await new Promise(setImmediate);
    assert.deepEqual(calls, ["ramka_air_trend_open", "cancel", "ramka_air_trend_open"]);
    assert.ok(reopened.isConnected);
  } finally {
    finishCancel?.();
    reopened.shadowRoot.querySelector(".close").click();
  }
});

test("a chart does not keep the room covered when Home Assistant rejects its hold", async () => {
  const card = makeCard({ states: { "sensor.co2": sensor("840") }, config: {
    ...live, rotation_hold: { start: "script.ramka_air_trend_open", timer: "timer.ramka_air_trend" },
  } });
  card.hass = { ...card._hass, callWS: async () => ({}), callService: async () => { throw new Error("connection lost"); } };
  card.shadowRoot.querySelector("button.tile").click();
  const modal = document.body.querySelector("ramka-air-trend");
  try {
    await new Promise(setImmediate);
    assert.equal(modal.isConnected, false);
  } finally {
    modal.shadowRoot.querySelector(".close").click();
  }
});

test("air details return to the ambient page after 45 seconds without interaction", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const card = makeCard({
    states: { "sensor.co2": sensor("840") },
    config: {
      tiles: live.tiles,
      trend_events: [{ measurement: "sensor.co2", display: "bands", label: "Window", rules: [
        { state: "open", when: { "binary_sensor.window": ["on"] } },
      ] }],
    },
  });
  card.hass = { ...card._hass, callWS: async () => ({}) };
  card.shadowRoot.querySelector("button.tile").click();
  const modal = document.body.querySelector("ramka-air-trend");
  const root = modal.shadowRoot;
  try {
    await new Promise(setImmediate);
    context.mock.timers.tick(44_000);
    assert.ok(modal.isConnected);
    root.querySelector('button[data-hours="24"]').click();
    context.mock.timers.tick(44_000);
    assert.ok(modal.isConnected);
    context.mock.timers.tick(1_000);
    assert.equal(modal.isConnected, false);
  } finally {
    root.querySelector(".close").click();
  }
});

// The classic Ramka's notice pill (notices-card, SPEC-080) at the top right covers the top-right tile's
// name when this card is the top of the Air page. While the pill's published box reaches into the card,
// the grid of tiles starts below it (every tile one size); lower on its page, with no pill, or removed
// from the page, nothing changes.
test("the notice pill over the tiles: the grid starts below it; unchanged without one", async () => {
  const { publishPill } = await import("./lib/notice-pill.js");
  publishPill(null);
  const card = makeCard({ lang: "en", states: { "sensor.score": sensor("84"), "sensor.co2": sensor("900") }, config: bare });
  document.body.append(card);
  try {
    const css = card.shadowRoot.querySelector("style").textContent.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
    assert.ok(css.includes("ha-card { height: 100%; --u: min(1cqh, 0.41cqw); box-sizing: border-box; padding: 2cqh 1.5cqw; container-type: size;"));
    const added = css.split("}").filter((r) => r.includes("pill-"));
    assert.ok(added.length > 0);
    for (const r of added) assert.match(r.trim(), /^:host\(\[data-pill-clear\]\)/, r);
    assert.equal(card.hasAttribute("data-pill-clear"), false);
    let top = 8;
    const rect = () => ({ left: 8, right: window.innerWidth - 8, top, bottom: top + 440, width: window.innerWidth - 16, height: 440 });
    card.shadowRoot.querySelector("ha-card").getBoundingClientRect = rect;
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), true);
    assert.equal(card.style.getPropertyValue("--pill-clear-y"), "64px");
    // A rebuild (another tile shown) keeps the mark on the new grid.
    card.hass = { locale: { language: "en" }, states: { "sensor.co2": sensor("900") } };
    card.shadowRoot.querySelector("ha-card").getBoundingClientRect = rect;
    publishPill(null);
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), true, "after a rebuild");
    publishPill(null);
    top = 300;
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), false, "lower on its page");
    publishPill(null);
    top = 8;
    card.remove();
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), false, "removed: not listening");
  } finally { card.remove(); publishPill(null); }
});
