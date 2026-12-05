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

  card.hass = { locale: { language: "pl" }, states: { ...states, [entity]: { state: "pause" } } };
  assert.ok(!tile.classList.contains("printing"));
  assert.match(tile.querySelector(".print-status").textContent, /Wstrzymany/);
  assert.equal(tile.getAttribute("aria-label"), null);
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
  assert.deepEqual([...root.querySelectorAll(".choices button")].map((choice) => choice.textContent), ["Alice"]);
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
  card.shadowRoot.querySelector("button.dishwasher").click();
  const root = document.body.querySelector("[data-ramka-dishwasher]").shadowRoot;
  const tabs = [...root.querySelectorAll("nav button")];
  assert.ok(tabs.length > 0 && tabs.every((tab) => tab.disabled));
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

test("a status card cannot combine dishwasher cycles from two Duty devices", () => {
  const card = document.createElement("status-card");
  const items = ["first", "second"].map((id) => ({
    name: id, entity: `sensor.${id}`,
    dishwasher: { entity: `sensor.${id}`, claimable: `binary_sensor.${id}`, cycles: `sensor.${id}_cycles` },
  }));
  assert.throws(() => card.setConfig({ items }), /one dishwasher/);
});
