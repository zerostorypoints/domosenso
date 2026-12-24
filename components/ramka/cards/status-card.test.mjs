import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import { shadowText } from "./testing/dom-env.mjs";
import "./status-card.js";
import { openDishwasher } from "./lib/dishwasher-dialog.js";

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|\b(włączone|wyłączone|otwarte|zamknięte|gra|pauza)\b/i;

function makeCard({ lang = "pl", states, items }) {
  const card = document.createElement("status-card");
  card.setConfig({ items });
  card.hass = { locale: { language: lang }, states };
  return card;
}

const stateText = (card, i = 0) => card.shadowRoot.querySelectorAll(".state")[i].textContent;
const cover = (state) => ({ "cover.awning": { state, attributes: {} } });
const awning = { name: "Awning", entity: "cover.awning" };

test("a cover in `open` reads Open / Offen / Otwarte", () => {
  for (const [lang, text] of [["en", "Open"], ["de", "Offen"], ["pl", "Otwarte"]]) {
    assert.equal(stateText(makeCard({ lang, states: cover("open"), items: [awning] })), text, lang);
  }
});

test("every default state label is translated, today's Polish verbatim", () => {
  const pl = {
    on: "Włączone", off: "Wyłączone", open: "Otwarte", closed: "Zamknięte", opening: "Otwiera się",
    closing: "Zamyka się", locked: "Zamknięty", unlocked: "Otwarty", unlocking: "Otwiera się",
    locking: "Zamyka się", jammed: "Zacięty", unavailable: "—", unknown: "—", playing: "Gra",
    paused: "Pauza", idle: "Bezczynny", standby: "Czuwanie", home: "W domu", not_home: "Poza domem",
  };
  for (const [state, text] of Object.entries(pl)) {
    assert.equal(stateText(makeCard({ lang: "pl", states: cover(state), items: [awning] })), text, state);
    const en = stateText(makeCard({ lang: "en", states: cover(state), items: [awning] }));
    assert.notEqual(en, "", state);
    assert.doesNotMatch(en, POLISH, state);
  }
});

test("a per-item `states` map wins over the default, in every language", () => {
  for (const lang of ["en", "de", "pl"]) {
    const item = { ...awning, states: { open: "Out" } };
    assert.equal(stateText(makeCard({ lang, states: cover("open"), items: [item] })), "Out", lang);
    assert.equal(stateText(makeCard({ lang, states: cover("closed"), items: [item] })) === "Out", false, lang);
  }
});

test("`states` keyed by true/false still maps on/off", () => {
  const item = { name: "Pump", entity: "switch.pump", states: { true: "Running", false: "Stopped" } };
  const on = makeCard({ lang: "en", states: { "switch.pump": { state: "on", attributes: {} } }, items: [item] });
  const off = makeCard({ lang: "en", states: { "switch.pump": { state: "off", attributes: {} } }, items: [item] });
  assert.equal(stateText(on), "Running");
  assert.equal(stateText(off), "Stopped");
});

test("an unknown state shows itself; a missing entity shows the unavailable dash", () => {
  assert.equal(stateText(makeCard({ lang: "en", states: cover("heat"), items: [awning] })), "heat");
  assert.equal(stateText(makeCard({ lang: "en", states: {}, items: [awning] })), "—");
});

test("a numeric item shows value and unit, no translation involved", () => {
  const states = { "sensor.power": { state: "123.4", attributes: { unit_of_measurement: "W" } } };
  const card = makeCard({ lang: "de", states, items: [{ name: "Power", entity: "sensor.power", decimals: 0 }] });
  assert.equal(stateText(card), "123 W");
});

test("a light: percent when on, no text when off (a missing label is the state, an `off` label still shows)", () => {
  const light = { name: "Lamp", entity: "light.lamp", kind: "light" };
  const on = makeCard({ lang: "en", states: { "light.lamp": { state: "on", attributes: { brightness: 128 } } }, items: [light] });
  assert.equal(stateText(on), "50 %");
  const off = makeCard({ lang: "pl", states: { "light.lamp": { state: "off", attributes: {} } }, items: [light] });
  assert.equal(stateText(off), "");
  const unavailable = makeCard({ lang: "pl", states: { "light.lamp": { state: "unavailable", attributes: {} } }, items: [light] });
  assert.equal(stateText(unavailable), "—");
  const labelled = makeCard({ lang: "en", states: { "light.lamp": { state: "off", attributes: {} } }, items: [{ ...light, states: { off: "Dark" } }] });
  assert.equal(stateText(labelled), "Dark");
});

test("in English no Polish word reaches the page", () => {
  const states = {
    "cover.a": { state: "opening", attributes: {} }, "lock.b": { state: "unlocked", attributes: {} },
    "media_player.c": { state: "playing", attributes: {} }, "person.d": { state: "not_home", attributes: {} },
  };
  const items = ["cover.a", "lock.b", "media_player.c", "person.d"].map((entity) => ({ name: entity, entity }));
  assert.doesNotMatch(shadowText(makeCard({ lang: "en", states, items })), POLISH);
});

test("a missing language falls back to English", () => {
  assert.equal(stateText(makeCard({ lang: "fr", states: cover("closed"), items: [awning] })), "Closed");
});

test("the active class follows the default active states", () => {
  const card = makeCard({ lang: "en", states: cover("open"), items: [awning] });
  assert.ok(card.shadowRoot.querySelector(".item").classList.contains("active"));
});

test("a printing tile uses its animation, compact time and percentage, and keeps the state accessible", () => {
  const entity = "sensor.printer";
  const items = [{ name: "Printer", entity, printer: { progress: "sensor.progress", remaining: "sensor.remaining" } }];
  const states = {
    [entity]: { state: "running" },
    "sensor.progress": { state: "67" },
    "sensor.remaining": { state: "77", attributes: { unit_of_measurement: "min" } },
  };
  const card = makeCard({ lang: "pl", states, items });
  const tile = card.shadowRoot.querySelector("button.printer");
  assert.ok(tile.classList.contains("printing"));
  assert.equal(tile.querySelector(".print-status").textContent, "67%");
  assert.equal(tile.querySelector(".print-time").textContent, "1h 17m");
  assert.match(tile.getAttribute("aria-label"), /Drukuje.*67%.*1h 17m/);

  assert.ok(tile.querySelector(".print-status").classList.contains("number"));
  assert.ok(tile.querySelector(".print-stage").hidden);

  card.hass = { locale: { language: "pl" }, states: { ...states, [entity]: { state: "pause" } } };
  assert.ok(!tile.classList.contains("printing"));
  assert.ok(tile.classList.contains("paused"));
  assert.match(tile.querySelector(".print-status").textContent, /Wstrzymany/);
  assert.equal(tile.querySelector(".print-time").textContent, "67% \u00b7 1h 17m");
  assert.equal(tile.getAttribute("aria-label"), null);
});

test("a printing tile shows the printer's stage, then the layer once it prints", () => {
  const entity = "sensor.printer";
  const items = [{ name: "Printer", entity, printer: { progress: "sensor.progress", remaining: "sensor.remaining",
    stage: "sensor.stage", layer: "sensor.layer", layers: "sensor.layers" } }];
  const states = {
    [entity]: { state: "running" },
    "sensor.progress": { state: "0" },
    "sensor.remaining": { state: "29", attributes: { unit_of_measurement: "min" } },
    "sensor.stage": { state: "calibrating_extrusion" },
    "sensor.layer": { state: "0" },
    "sensor.layers": { state: "21" },
  };
  const card = makeCard({ lang: "pl", states, items });
  const tile = card.shadowRoot.querySelector("button.printer");
  assert.equal(tile.querySelector(".print-stage").textContent, "Calibrating extrusion");
  card.hass = { locale: { language: "pl" }, states: { ...states, "sensor.stage": { state: "printing" },
    "sensor.layer": { state: "8" }, "sensor.progress": { state: "38" } } };
  assert.equal(tile.querySelector(".print-status").textContent, "38%");
  assert.equal(tile.querySelector(".print-stage").textContent, "Warstwa 8 z 21");
  assert.equal(tile.querySelector(".print-time").textContent, "29m");
});

test("the dishwasher tile shows the share done, the phase and the time like the printer", () => {
  const entity = "sensor.appliance";
  const items = [{ name: "Zmywarka", entity, dishwasher: { entity, claimable: "binary_sensor.duty",
    cycles: "sensor.duty_cycles", phase: "sensor.phase", duration: "sensor.elapsed", remaining: "sensor.remaining" } }];
  const states = {
    [entity]: { state: "in_use" },
    "binary_sensor.duty": { state: "off" },
    "sensor.phase": { state: "main_dishwash" },
    "sensor.elapsed": { state: "12", attributes: { unit_of_measurement: "min" } },
    "sensor.remaining": { state: "229", attributes: { unit_of_measurement: "min" } },
  };
  const card = makeCard({ lang: "pl", states, items });
  const tile = card.shadowRoot.querySelector("button.dishwasher");
  const text = (selector) => tile.querySelector(selector).textContent;
  assert.equal(text(".print-status"), "5%");
  assert.equal(text(".print-stage"), "Main dishwash");
  assert.equal(text(".print-time"), "3 godz. 49 min");
  card.hass = { locale: { language: "pl" }, states: { ...states, [entity]: { state: "pause" } } };
  assert.ok(tile.classList.contains("paused"));
  assert.equal(text(".print-status"), "Wstrzymana");
  assert.equal(text(".print-time"), "5% \u00b7 3 godz. 49 min");
  card.hass = { locale: { language: "pl" }, states: { ...states, [entity]: { state: "off" }, "sensor.phase": { state: "not_running" } } };
  assert.ok(!tile.classList.contains("paused"));
  assert.equal(text(".state"), "Gotowa");
});

// 0.29.0: a power tile on the status page opens its history (the Air page's chart) on a tap.
const meterStates = {
  "sensor.desk_power": { state: "162.7", attributes: { unit_of_measurement: "W" } },
  "sensor.media_power": { state: "unavailable", attributes: { unit_of_measurement: "W" } },
  "cover.awning": { state: "open", attributes: {} },
  "sensor.printer_stage": { state: "printing", attributes: {} },
};
const historyItems = [
  awning,
  { name: "Desk", entity: "sensor.desk_power", decimals: 0, history: true },
  { name: "Media", entity: "sensor.media_power", decimals: 0, history: true },
];

function historyCard(config = {}) {
  const card = document.createElement("status-card");
  card.setConfig({ items: historyItems, lang: "en", ...config });
  const calls = [];
  card.hass = {
    locale: { language: "en" }, states: meterStates,
    callWS(request) {
      // A home without Energy preferences: Home Assistant answers "No prefs".
      if (request.type === "energy/get_prefs") return Promise.reject({ code: "not_found" });
      calls.push(request);
      const start = Date.parse(request.start_time) / 1000;
      return Promise.resolve(Object.fromEntries(request.entity_ids.map((id) => [id,
        id === "sensor.printer_stage" ? [{ s: "printing", lu: start }] : [{ s: "20", lu: start }, { s: "160", lu: start + 900 }]])));
    },
    callService: async () => {},
  };
  return { card, calls };
}

const chart = () => document.body.querySelector("ramka-air-trend")?.shadowRoot;

test("only history items are buttons; the others stay plain read-only tiles", () => {
  const { card } = historyCard();
  const items = [...card.shadowRoot.querySelectorAll(".item")];
  assert.deepEqual(items.map((el) => el.tagName), ["DIV", "BUTTON", "BUTTON"]);
  assert.ok(items[1].hasAttribute("data-own-tap"));
  assert.equal(items[1].querySelector(".state").textContent, "163 W");
});

test("a tap on a power tile opens its 24-hour history with the other power tiles to switch to", async () => {
  const { card, calls } = historyCard({ mode_entity: "input_select.ramka_mode" });
  card.shadowRoot.querySelectorAll("button.item")[0].click();
  await new Promise(setImmediate);
  const root = chart();
  try {
    assert.ok(root);
    assert.deepEqual(calls[0].entity_ids, ["sensor.desk_power"]);
    assert.equal(Date.parse(calls[0].end_time) - Date.parse(calls[0].start_time), 24 * 3600000);
    assert.equal(root.querySelector("h2").textContent, "Desk · W");
    const readings = [...root.querySelectorAll(".readings button")];
    assert.deepEqual(readings.map((button) => button.dataset.reading), ["sensor.desk_power", "sensor.media_power"]);
    assert.match(readings[0].textContent, /163 W/);
    assert.equal(readings[1].querySelector(".reading-value").textContent, "–");
  } finally {
    root?.querySelector(".close").click();
  }
});

test("a power tile's trend events draw under its chart and mark the tile", async () => {
  const { card, calls } = historyCard({
    trend_events: [{ measurement: "sensor.desk_power", label: "3D printer", display: "track", rules: [
      { state: "printing", when: { "sensor.printer_stage": ["printing"] } }] }],
  });
  const [desk, media] = card.shadowRoot.querySelectorAll("button.item");
  assert.equal(desk.querySelector(".layers")?.getAttribute("icon"), "mdi:layers-outline");
  assert.equal(desk.getAttribute("aria-description"), "3D printer");
  assert.equal(media.querySelector(".layers"), null);
  desk.click();
  await new Promise(setImmediate);
  const root = chart();
  try {
    assert.deepEqual(calls[0].entity_ids, ["sensor.desk_power", "sensor.printer_stage"]);
    assert.ok(root.querySelector(".track [data-state='printing']"));
  } finally {
    root?.querySelector(".close").click();
  }
});

test("the chart holds the status page in the rotation and releases it on close", async () => {
  const { card } = historyCard({
    rotation_hold: { start: "script.ramka_status_trend_open", timer: "timer.ramka_status_trend", music: "binary_sensor.ramka_music_view" },
  });
  const services = [];
  card.hass = { ...card._hass, callService: async (...call) => { services.push(call); } };
  card.shadowRoot.querySelector("button.item").click();
  await new Promise(setImmediate);
  chart().querySelector(".close").click();
  await new Promise(setImmediate);
  assert.deepEqual(services, [
    ["script", "ramka_status_trend_open", {}],
    ["timer", "cancel", { entity_id: "timer.ramka_status_trend" }],
  ]);
});

test("a configured dishwasher is an interactive status tile and marks unclaimed dishes", () => {
  const card = makeCard({
    lang: "pl",
    items: [{ name: "Zmywarka", entity: "sensor.appliance", dishwasher: {
      entity: "sensor.appliance", claimable: "binary_sensor.duty", cycles: "sensor.duty_cycles",
    } }],
    states: {
      "sensor.appliance": { state: "program_ended", attributes: {} },
      "binary_sensor.duty": { state: "on", attributes: { current_claimers: [] } },
    },
  });
  const tile = card.shadowRoot.querySelector(".item");
  assert.equal(tile.tagName, "BUTTON");
  assert.ok(tile.hasAttribute("data-own-tap"));
  assert.match(tile.querySelector(".state").textContent, /Kto rozładował/);
});

test("the running dishwasher tile fills a bar from the elapsed and remaining time", () => {
  const entity = "sensor.appliance";
  const items = [{ name: "Dishwasher", entity, dishwasher: {
    entity, claimable: "binary_sensor.duty", cycles: "sensor.duty_cycles",
    duration: "sensor.elapsed", remaining: "sensor.remaining",
  } }];
  const states = {
    [entity]: { state: "in_use" },
    "binary_sensor.duty": { state: "off" },
    "sensor.elapsed": { state: "0.5", attributes: { unit_of_measurement: "h" } },
    "sensor.remaining": { state: "90", attributes: { unit_of_measurement: "min" } },
  };
  const card = makeCard({ lang: "en", items, states });
  const tile = card.shadowRoot.querySelector("button.dishwasher");
  const bar = () => tile.querySelector(".bar > div").style.width;
  assert.ok(tile.classList.contains("lit"));
  assert.equal(bar(), "25%");

  const update = (changes) => { card.hass = { locale: { language: "en" }, states: { ...states, ...changes } }; };
  update({ "sensor.elapsed": { state: "unavailable", attributes: {} } });
  assert.ok(!tile.classList.contains("lit"));
  assert.equal(bar(), "0%");
  update({ [entity]: { state: "program_ended" } });
  assert.ok(!tile.classList.contains("lit"));
  assert.equal(bar(), "0%");
});

test("the running dishwasher tile shows the live remaining time and drops it when the cycle ends", () => {
  const entity = "sensor.appliance";
  const claimable = "binary_sensor.duty";
  const remaining = "sensor.remaining";
  const items = [{ name: "Zmywarka", entity, dishwasher: {
    entity, claimable, cycles: "sensor.duty_cycles", remaining,
  } }];
  const states = {
    [entity]: { state: "in_use" },
    [claimable]: { state: "off" },
    [remaining]: { state: "253", attributes: { unit_of_measurement: "min" } },
  };
  const card = makeCard({ items, states });
  const tile = card.shadowRoot.querySelector("button.dishwasher");
  assert.equal(stateText(card), "4 godz. 13 min");
  assert.equal(tile.getAttribute("aria-label"), "Zmywarka · Zmywa · 4 godz. 13 min");
  assert.ok(tile.classList.contains("active"));

  const update = (changes) => { card.hass = { locale: { language: "pl" }, states: { ...states, ...changes } }; };
  update({ [remaining]: { ...states[remaining], state: "42" } });
  assert.equal(stateText(card), "42 min");
  for (const invalid of [undefined, "unknown", "unavailable", "", "-1"]) {
    update({ [remaining]: { ...states[remaining], state: invalid } });
    assert.equal(stateText(card), "");
    assert.equal(tile.getAttribute("aria-label"), "Zmywarka · Zmywa");
  }

  update({ [entity]: { state: "program_ended" }, [claimable]: { state: "on" } });
  assert.equal(stateText(card), "Kto rozładował?");
  assert.equal(tile.hasAttribute("aria-label"), false);
  assert.ok(tile.classList.contains("needs-action"));
  assert.equal(tile.classList.contains("active"), false);
});

test("a tile opens the HA person choices and a successful claim shows cycle detail", async (context) => {
  const config = { entity: "sensor.appliance", claimable: "binary_sensor.duty", cycles: "sensor.duty_cycles",
    highlight_person: "person.alice" };
  const finished = "2026-12-04T09:00:00+00:00";
  const now = new Date();
  const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 17, 12)).toISOString();
  const states = {
    "sensor.appliance": { state: "program_ended", attributes: {} },
    "binary_sensor.duty": { state: "on", attributes: { claim_open_since: finished, current_claimers: [] } },
    "sensor.duty_cycles": { state: "1", attributes: {} },
    "sensor.credits": { state: "0", attributes: { person: "person.alice" } },
    "person.alice": { state: "home", attributes: { friendly_name: "Alice" } },
    "person.other": { state: "home", attributes: { friendly_name: "Other" } },
  };
  const entities = {
    "sensor.credits": { platform: "dishwasher_duty", device_id: "device" },
  };
  const cycle = {
    cycle_id: "cycle", finished_timestamp: finished, status: "unclaimed", claimers: [],
  };
  const calls = [];
  const hass = {
    locale: { language: "en" },
    states, entities, services: { dishwasher_duty: { claim: {}, claim_past_cycle: {} } },
    async callWS(message) {
      if (message.type === "config/entity_registry/get") {
        return { platform: "dishwasher_duty", config_entry_id: "entry", device_id: "device" };
      }
      if (message.type === "call_service") {
        const old = { cycle_id: "old", finished_timestamp: previousMonth, status: "unclaimed", claimers: [] };
        const previousClaim = { cycle_id: "previous", finished_timestamp: previousMonth,
          claimed_at: previousMonth, status: "claimed", claimers: ["person.alice"] };
        // Until the claim, only the live claimable entity knows about the newest wash.
        return { response: { timeline: cycle.status === "claimed" ? [old, previousClaim, { ...cycle }] : [old, previousClaim] } };
      }
      return {};
    },
    async callService(domain, service, data) {
      calls.push({ domain, service, data });
      if (calls.length === 1) throw new Error("Write rejected");
      states["binary_sensor.duty"] = { state: "off", attributes: {}, last_updated: now.toISOString() };
      cycle.status = "claimed";
      cycle.claimers = [data.person];
      cycle.claimed_at = now.toISOString();
    },
  };
  const card = document.createElement("status-card");
  card.setConfig({ items: [{ name: "Dishwasher", entity: config.entity, dishwasher: config }] });
  document.body.append(card);
  context.after(() => card.remove());
  card.hass = hass;
  await new Promise(setImmediate);
  card.shadowRoot.querySelector("button.dishwasher").click();
  await new Promise(setImmediate);
  const root = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
  assert.deepEqual([...root.querySelectorAll(".choices button .person-name")].map((choice) => choice.textContent), ["Alice"]);
  assert.ok(root.querySelector(".choices button.primary .heart[aria-hidden=true]"));
  assert.equal(root.querySelector(".choices button").className, "primary");
  assert.ok(root.querySelector("[data-cycle-heading]").textContent);
  root.querySelector(".choices button").click();
  await new Promise(setImmediate);
  assert.ok(root.querySelector(".choices"));
  assert.equal(root.querySelector(".unload-credit"), null);
  assert.equal(root.querySelector(".celebration"), null);
  root.querySelector(".choices button").click();
  await new Promise(setImmediate);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], {
    domain: "dishwasher_duty", service: "claim", data: { person: "person.alice", config_entry_id: "entry" },
  });
  const credit = root.querySelector(".unload-credit");
  assert.equal(credit.querySelector(".unload-names strong").textContent, "Alice");
  assert.equal(credit.querySelector(".unload-label").textContent, "Unloaded by");
  assert.match(credit.textContent, /Recorded/);
  assert.match(credit.textContent, /Thanks for unloading/);
  assert.ok(credit.querySelector(".heart"));
  assert.match(root.querySelector(".cycle-status").textContent, /Finished/);
  assert.equal(root.querySelector(".choices"), null);
  assert.ok(root.querySelector(".celebration[aria-hidden=true]"));
  root.querySelectorAll("nav button")[2].click();
  assert.match(root.querySelector("h3").textContent, /Monthly race/);
  assert.ok(root.querySelector(".podium [data-rank='1'] .heart"));
  const monthLabel = root.querySelector(".stats-month h3").textContent;
  assert.equal(root.querySelector(".stats-month [data-month='1']").disabled, true);
  root.querySelector(".stats-month [data-month='-1']").click();
  assert.notEqual(root.querySelector(".stats-month h3").textContent, monthLabel);
  assert.ok(root.querySelector(".podium [data-rank='1'] .heart"));
  assert.equal(root.querySelector(".stats-month [data-month='-1']").disabled, true);
  root.querySelector(".stats-month [data-month='1']").click();
  assert.equal(root.querySelector(".stats-month h3").textContent, monthLabel);
  root.querySelectorAll("nav button")[1].click();
  const day = root.querySelector(".calendar button[aria-pressed=true]");
  assert.match(day.getAttribute("aria-label"), /Most unloads: Alice/);
  assert.equal(day.querySelector(".day-initials").textContent, "A");
  assert.equal(day.querySelector(".initial").className, "initial");
  assert.match(root.querySelector(".history .pending").textContent, /Assign/s);
  root.querySelector(".history-month [data-month='-1']").click();
  assert.equal(root.querySelector(".history-month [data-month='-1']").disabled, true);
  assert.match(root.querySelector(".calendar button[aria-pressed=true]").textContent, /17/);
  root.querySelector(".history-month [data-month='1']").click();
  assert.match(root.querySelector(".history .assigned").textContent, /Alice.*Details/s);
  root.querySelector(".history .assigned").click();
  assert.equal(root.querySelector(".unload-names").textContent, "Alice");

  states[config.entity] = { state: "in_use" };
  card.hass = hass;
  await new Promise(setImmediate);
  const runningTile = card.shadowRoot.querySelector("button.dishwasher");
  assert.ok(runningTile.classList.contains("needs-action"));
  assert.equal(runningTile.querySelector("ha-icon").getAttribute("icon"), "mdi:dishwasher");
});

test("dishwasher navigation waits for the first Duty response", (context) => {
  const card = document.createElement("status-card");
  card.setConfig({ items: [{ name: "Dishwasher", entity: "sensor.appliance", dishwasher: {
    entity: "sensor.appliance", claimable: "binary_sensor.duty", cycles: "sensor.duty_cycles",
  } }] });
  document.body.append(card);
  context.after(() => card.remove());
  card.hass = {
    states: {},
    callWS: () => new Promise(() => {}),
  };
  card._dishwasherRead = { entry: { id: "e" }, cycles: [] };
  card.shadowRoot.querySelector("button.dishwasher").click();
  document.body.querySelector("[data-ramka-dishwasher]").shadowRoot.querySelector(".close").click();
  card.shadowRoot.querySelector("button.dishwasher").click();
  const root = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
  const tabs = [...root.querySelectorAll("nav button")];
  assert.ok(tabs.length > 0 && tabs.every((tab) => tab.disabled));
  root.querySelector(".close").click();
});

test("a guarded current dishwasher claim uses the exact cycle selected", async (context) => {
  const finished = "2026-12-04T09:00:00Z";
  const cycle = { cycle_id: "chosen", finished_timestamp: finished, status: "unclaimed", claimers: [] };
  const entry = { deviceId: "device", id: "entry" };
  const config = { entity: "sensor.appliance", claimable: "binary_sensor.duty" };
  for (const scenario of ["known", "late", "changed", "missing", "assigned", "replaced", "legacy closed"]) {
    await context.test(scenario, async (testContext) => {
      const calls = [];
      const hass = {
        locale: { language: "en" },
        states: {
          "sensor.appliance": { state: "program_ended" },
          "binary_sensor.duty": { state: "on", attributes: { claim_open_since: finished, current_claimers: [] } },
          "person.alice": { attributes: { friendly_name: "Alice" } },
          "sensor.duty_alice": { attributes: { person: "person.alice" } },
        },
        entities: { "sensor.duty_alice": { platform: "dishwasher_duty", device_id: "device" } },
        services: { dishwasher_duty: scenario === "legacy closed"
          ? { claim: {} } : { claim: { fields: { cycle_id: {} } }, claim_past_cycle: {} } },
        async callService(domain, service, data) { calls.push({ domain, service, data }); },
      };
      const trigger = document.createElement("button");
      document.body.append(trigger);
      testContext.after(() => trigger.remove());
      let loads = 0;
      const dialog = openDishwasher({ getHass: () => hass, config, lang: "en", t: (_, key) => key, trigger,
        initial: { entry, cycles: scenario === "known" ? [cycle] : [] },
        async load() {
          loads++;
          if (scenario === "replaced" && loads > 2) {
            return { entry, cycles: [{ ...cycle, cycle_id: "other", claimers: ["person.alice"], status: "claimed" }] };
          }
          if (scenario === "changed" && loads === 2) {
            hass.states[config.claimable].attributes.claim_open_since = "2026-12-04T10:00:00Z";
          }
          if (scenario === "assigned" && loads === 2) {
            hass.states[config.claimable] = { state: "off", attributes: {}, last_updated: "2026-12-04T10:00:00Z" };
            return { entry, cycles: [{ ...cycle, claimers: ["person.alice"], status: "claimed",
              claimed_at: "2026-12-04T10:00:00Z" }] };
          }
          return { entry, cycles: scenario === "missing" || loads === 1 ? [] : [cycle] };
        }, onClose() {},
      });
      testContext.after(() => dialog.close(false));
      const root = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
      if (scenario === "legacy closed") {
        const copy = { entry, cycles: [] };
        hass.states[config.claimable] = { state: "off", attributes: {} };
        dialog.update(copy);
        assert.equal(root.querySelector(".choices"), null);
        assert.deepEqual(calls, []);
        return;
      }
      root.querySelector(".choices button").click();
      await new Promise(setImmediate);
      if (scenario === "replaced") {
        assert.equal(calls[0].data.cycle_id, "chosen");
        assert.equal(root.querySelector(".unload-credit"), null);
        assert.equal(root.querySelector(".celebration"), null);
      } else if (scenario === "known" || scenario === "late") {
        assert.deepEqual(calls, [{ domain: "dishwasher_duty", service: "claim",
          data: { person: "person.alice", config_entry_id: "entry", cycle_id: "chosen" } }]);
      } else {
        assert.deepEqual(calls, []);
        assert.equal(root.querySelector(".notice").textContent, "card.dishwasher.changed");
        if (scenario === "assigned") {
          assert.match(root.querySelector(".unload-credit").textContent, /Alice/);
          assert.equal(root.querySelector(".choices"), null);
        }
      }
    });
  }
});

test("a claim asks Home Assistant for the service fields when the client's list lacks cycle_id", async (context) => {
  const finished = "2026-12-04T09:00:00Z";
  const cycle = { cycle_id: "chosen", finished_timestamp: finished, status: "unclaimed", claimers: [] };
  const entry = { deviceId: "device", id: "entry" };
  const config = { entity: "sensor.appliance", claimable: "binary_sensor.duty" };
  for (const scenario of ["guarded", "plain", "unreachable"]) {
    await context.test(scenario, async (testContext) => {
      const calls = [];
      const asked = [];
      const hass = {
        locale: { language: "en" },
        states: {
          "sensor.appliance": { state: "program_ended" },
          "binary_sensor.duty": { state: "on", attributes: { claim_open_since: finished, current_claimers: [] } },
          "person.alice": { attributes: { friendly_name: "Alice" } },
          "sensor.duty_alice": { attributes: { person: "person.alice" } },
        },
        entities: { "sensor.duty_alice": { platform: "dishwasher_duty", device_id: "device" } },
        // The client's list was read before the integration's claim took a cycle id.
        services: { dishwasher_duty: { claim: { fields: { person: {} } } } },
        async callWS(message) {
          if (message.type !== "get_services") return {};
          asked.push(message.type);
          if (scenario === "unreachable") throw new Error("offline");
          const claim = { fields: scenario === "guarded" ? { person: {}, cycle_id: {} } : { person: {} } };
          return { dishwasher_duty: { claim } };
        },
        async callService(domain, service, data) { calls.push({ domain, service, data }); },
      };
      const trigger = document.createElement("button");
      document.body.append(trigger);
      testContext.after(() => trigger.remove());
      const dialog = openDishwasher({ getHass: () => hass, config, lang: "en", t: (_, key) => key, trigger,
        initial: { entry, cycles: [cycle] }, async load() { return { entry, cycles: [cycle] }; }, onClose() {} });
      testContext.after(() => dialog.close(false));
      const root = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
      root.querySelector(".choices button").click();
      await new Promise(setImmediate);
      assert.deepEqual(asked, ["get_services"]);
      const data = { person: "person.alice", config_entry_id: "entry" };
      if (scenario === "guarded") data.cycle_id = "chosen";
      assert.deepEqual(calls, [{ domain: "dishwasher_duty", service: "claim", data }]);
    });
  }
});

test("dishwasher statistics refresh after tab navigation and use the HA calendar date", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-03T12:00:00Z") });
  const format = Intl.DateTimeFormat;
  context.mock.method(Intl, "DateTimeFormat", function (locale, options) {
    return new format(locale, { ...options, timeZone: options?.timeZone ?? "America/Los_Angeles" });
  });
  const trigger = document.createElement("button");
  document.body.append(trigger);
  context.after(() => trigger.remove());
  const config = { entity: "sensor.appliance", claimable: "binary_sensor.duty" };
  const hass = {
    locale: { language: "en", time_zone: "local" }, config: { time_zone: "Europe/Zurich" },
    states: {
      "person.alice": { attributes: { friendly_name: "Alice" } },
      "sensor.duty_alice": { attributes: { person: "person.alice" } },
    },
    entities: { "sensor.duty_alice": { platform: "dishwasher_duty", device_id: "device" } },
  };
  const entry = { deviceId: "device", id: "entry" };
  let refresh;
  const dialog = openDishwasher({ getHass: () => hass, config, lang: "en", t: (_, key) => key, trigger,
    initial: { entry, cycles: [] }, load: () => new Promise((resolve) => { refresh = resolve; }), onClose() {} });
  context.after(() => dialog.close(false));
  const root = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
  root.querySelectorAll("nav button")[2].click();
  assert.equal(root.querySelector(".podium"), null);
  refresh({ entry, cycles: [{ cycle_id: "cycle", finished_timestamp: "2026-12-31T22:50:00Z",
    claimed_at: "2026-12-31T23:15:00Z", claimers: ["person.alice"], status: "claimed" }] });
  await new Promise(setImmediate);
  const winner = root.querySelector(".podium [data-rank='1']");
  assert.ok(winner, "The visible statistics should reflect the completed refresh");
  assert.match(winner.textContent, /1 Jan, 00:15/);
});

test("open dishwasher statistics reflect a claim made on another client", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-04T12:00:00Z") });
  const finished = "2026-12-04T09:00:00Z";
  const cycle = { cycle_id: "cycle", finished_timestamp: finished, status: "unclaimed", claimers: [] };
  const config = { entity: "sensor.appliance", claimable: "binary_sensor.duty", cycles: "sensor.duty_cycles" };
  const states = {
    "sensor.appliance": { state: "program_ended", attributes: {} },
    "binary_sensor.duty": { state: "on", attributes: { claim_open_since: finished } },
    "sensor.duty_cycles": { state: "1", attributes: {} },
    "sensor.credits": { state: "0", attributes: { person: "person.alice" } },
    "person.alice": { attributes: { friendly_name: "Alice" } },
  };
  const card = document.createElement("status-card");
  card.setConfig({ items: [{ name: "Dishwasher", entity: config.entity, dishwasher: config }] });
  document.body.append(card);
  context.after(() => card.remove());
  const hass = {
    locale: { language: "en" }, config: { time_zone: "Europe/Zurich" }, states,
    entities: { "sensor.credits": { platform: "dishwasher_duty", device_id: "device" } },
    services: { dishwasher_duty: { claim: {}, claim_past_cycle: {} } },
    async callWS({ type }) {
      return type === "config/entity_registry/get"
        ? { platform: "dishwasher_duty", config_entry_id: "entry", device_id: "device" }
        : { response: { timeline: [{ ...cycle }] } };
    },
  };
  card.hass = hass;
  await new Promise(setImmediate);
  card.shadowRoot.querySelector("button.dishwasher").click();
  await new Promise(setImmediate);
  const dialog = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
  dialog.querySelectorAll("nav button")[1].click();
  const calendarDay = dialog.querySelector(".calendar-day[data-day='2026-12-04']");
  calendarDay.focus();
  states[config.claimable] = { ...states[config.claimable], last_updated: "2026-12-04T09:00:01Z" };
  card.hass = hass;
  await new Promise(setImmediate);
  assert.equal(dialog.activeElement, calendarDay, "An unchanged timeline should retain the original button");

  Object.assign(cycle, { status: "claimed", claimers: ["person.alice"], claimed_at: "2026-12-04T10:00:00Z" });
  states[config.claimable] = { state: "off", attributes: {}, last_updated: cycle.claimed_at };
  card.hass = hass;
  await new Promise(setImmediate);
  assert.equal(dialog.activeElement?.dataset.day, calendarDay.dataset.day, "A rebuilt day should retain focus");
  dialog.querySelectorAll("nav button")[2].click();
  assert.match(dialog.querySelector(".podium [data-rank='1']").textContent, /Alice/);
});

test("a failed local claim still shows the assignment saved by another client", async (context) => {
  const config = { entity: "sensor.appliance", claimable: "binary_sensor.duty" };
  const finished = "2026-12-04T09:00:00Z";
  const cycle = { cycle_id: "cycle", finished_timestamp: finished, status: "unclaimed", claimers: [] };
  const entry = { deviceId: "device", id: "entry" };
  const states = {
    "sensor.appliance": { state: "program_ended" },
    "binary_sensor.duty": { state: "on", attributes: { claim_open_since: finished } },
    "person.alice": { attributes: { friendly_name: "Alice" } },
    "person.bob": { attributes: { friendly_name: "Bob" } },
    "sensor.duty_alice": { attributes: { person: "person.alice" } },
  };
  const trigger = document.createElement("button");
  document.body.append(trigger);
  context.after(() => trigger.remove());
  let reject;
  const hass = { locale: { language: "en" }, states,
    entities: { "sensor.duty_alice": { platform: "dishwasher_duty", device_id: "device" } },
    services: { dishwasher_duty: { claim: { fields: { cycle_id: {} } } } },
    callService: () => new Promise((_, failed) => { reject = failed; }),
  };
  const initial = { entry, cycles: [cycle] };
  const dialog = openDishwasher({ getHass: () => hass, config, lang: "en", t: (_, key) => key, trigger,
    initial, load: async () => initial, onClose() {} });
  context.after(() => dialog.close(false));
  const root = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
  root.querySelector(".choices button").click();
  states[config.claimable] = { state: "off", attributes: {}, last_updated: "2026-12-04T10:00:00Z" };
  dialog.update({ entry, cycles: [{
    ...cycle, status: "claimed", claimers: ["person.bob"], claimed_at: states[config.claimable].last_updated,
  }] });
  reject(new Error("Already assigned"));
  await new Promise(setImmediate);
  assert.match(root.querySelector(".unload-credit").textContent, /Bob/);
  assert.equal(root.querySelector(".choices"), null);
});

test("dishwasher callers never receive a superseded timeline", async () => {
  const config = { entity: "sensor.appliance", claimable: "binary_sensor.duty", cycles: "sensor.duty_cycles" };
  const card = document.createElement("status-card");
  card.setConfig({ items: [{ name: "Dishwasher", entity: config.entity, dishwasher: config }] });
  const queues = [];
  card.hass = { locale: { language: "en" }, states: {}, async callWS({ type }) {
    if (type === "config/entity_registry/get") {
      return { platform: "dishwasher_duty", config_entry_id: "entry", device_id: "device" };
    }
    return new Promise((resolve) => { queues.push(resolve); });
  } };
  const old = card._loadDishwasher();
  const recent = card._loadDishwasher();
  await new Promise(setImmediate);
  const cycle = { cycle_id: "cycle", finished_timestamp: "2026-12-04T09:00:00Z", status: "claimed",
    claimed_at: "2026-12-04T09:10:00Z", claimers: ["person.alice"] };
  queues[1]({ response: { timeline: [cycle] } });
  assert.deepEqual((await recent).cycles, [cycle]);
  queues[0]({ response: { timeline: [] } });
  assert.deepEqual((await old).cycles, [cycle]);
});

test("a status card cannot combine dishwasher cycles from two Duty devices", () => {
  const card = document.createElement("status-card");
  const items = ["first", "second"].map((id) => ({
    name: id, entity: `sensor.${id}`,
    dishwasher: { entity: `sensor.${id}`, claimable: `binary_sensor.${id}`, cycles: `sensor.${id}_cycles` },
  }));
  assert.throws(() => card.setConfig({ items }), /one dishwasher/);
});
