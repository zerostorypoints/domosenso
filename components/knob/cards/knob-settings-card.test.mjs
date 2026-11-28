import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { shadowText } from "./testing/dom-env.mjs";
import "./knob-settings-card.js";

const ENTRY = "entry-demo";
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

// The integration's store semantics (store.py merge): dicts merge, lists replace, null clears.
function merge(data, patch) {
  const out = structuredClone(data);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else if (value && typeof value === "object" && !Array.isArray(value)) out[key] = merge(out[key] || {}, value);
    else out[key] = value;
  }
  return out;
}

// A demo home with invented names: three areas, scenes in the lounge, one presence sensor.
function demo(settings = {}) {
  return {
    settings: merge({ areas: {}, home_actions: [], radar: { enabled: false, entity_id: null } }, settings),
    areas: [
      { id: "lounge", name: "Lounge", has: { media: true, light: true, climate: true } },
      { id: "galley", name: "Galley", has: { media: false, light: true, climate: false } },
      { id: "den", name: "Den", has: { media: true, light: false, climate: true } },
    ],
    players: ["media_player.lounge_speaker", "media_player.den_tv"],
    scenes: { lounge: [{ id: "scene.lounge_bright", label: "Bright" }, { id: "scene.lounge_film", label: "Film" },
      { id: "scene.lounge_dinner", label: "Dinner" }] },
    actions_available: ["script.good_night", "scene.lounge_film", "button.doorbell_mute"],
    radar_candidates: ["binary_sensor.hall_presence"],
  };
}

// hass with a mocked callWS: it records each message and answers as the integration does.
function hassOf(data = demo(), { entries = [{ entry_id: ENTRY, domain: "domosenso_knob", state: "loaded" }], lang = "en" } = {}) {
  const calls = [];
  const names = { "media_player.lounge_speaker": "Lounge speaker", "media_player.den_tv": "Den TV",
    "script.good_night": "Good night", "scene.lounge_film": "Film", "button.doorbell_mute": "Mute the doorbell",
    "binary_sensor.hall_presence": "Hall presence" };
  const states = Object.fromEntries(Object.entries(names).map(([id, name]) => [id, { state: "off", attributes: { friendly_name: name } }]));
  const numbers = { dim_after: ["number.sofa_knob_dim_after", "20", "s"], dim_level: ["number.sofa_knob_dim_level", "10", "%"],
    active_level: ["number.sofa_knob_active_brightness", "40", "%"], volume_step: ["number.sofa_knob_volume_step", "1", "%"],
    brightness_step: ["number.sofa_knob_brightness_step", "5", "%"] };
  const entities = {};
  for (const [key, [id, value, unit]] of Object.entries(numbers)) {
    states[id] = { state: value, attributes: { unit_of_measurement: unit, friendly_name: id } };
    entities[id] = { entity_id: id, platform: "domosenso_knob", translation_key: key, device_id: "dev-knob" };
  }
  return {
    calls, data,
    locale: { language: lang }, language: lang,
    states, entities,
    devices: { "dev-knob": { id: "dev-knob", config_entries: ["esphome-entry", ENTRY] } },
    async callWS(msg) {
      calls.push(msg);
      if (msg.type === "config_entries/get") return entries.filter((e) => !msg.domain || e.domain === msg.domain);
      if (msg.type === "domosenso_knob/settings") return structuredClone(data);
      if (msg.type === "domosenso_knob/settings/update") {
        data.settings = merge(data.settings, msg.patch);
        return { settings: structuredClone(data.settings) };
      }
      throw new Error(`unexpected ${msg.type}`);
    },
  };
}

async function mount(hass = hassOf(), config = {}) {
  const card = document.createElement("knob-settings-card");
  card.setConfig(config);
  document.body.appendChild(card);
  card.hass = hass;
  await tick();
  return card;
}

const $ = (card, sel) => card.shadowRoot.querySelector(sel);
const $$ = (card, sel) => [...card.shadowRoot.querySelectorAll(sel)];
const click = (node) => node.dispatchEvent(new window.Event("click", { bubbles: true }));
const pick = (select, value) => { select.value = value; select.dispatchEvent(new window.Event("change", { bubbles: true })); };
const updates = (hass) => hass.calls.filter((c) => c.type === "domosenso_knob/settings/update").map((c) => c.patch);
const areaIds = (card) => $$(card, ".area").map((a) => a.dataset.area);
const area = (card, id) => $(card, `.area[data-area="${id}"]`);

beforeEach(() => { document.body.innerHTML = ""; });

test("renders areas from settings", async () => {
  const hass = hassOf(demo({ areas: { den: { position: -1 }, galley: { visible: false } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  assert.deepEqual(hass.calls[0], { type: "domosenso_knob/settings", entry_id: ENTRY });
  // By position, then the integration's order: the same sort as the model's.
  assert.deepEqual(areaIds(card), ["den", "lounge", "galley"]);
  assert.deepEqual($$(card, ".area .area-name").map((n) => n.textContent), ["Den", "Lounge", "Galley"]);
  assert.equal(area(card, "galley").querySelector(".visible").getAttribute("aria-checked"), "false");
  assert.equal(area(card, "lounge").querySelector(".visible").getAttribute("aria-checked"), "true");
  // The views say what the menu's modes take, too (the controller's ruling).
  assert.match(shadowText(card), /also decide whether the room appears in the menu's modes/);
});

test("without an entry_id the single loaded knob is found with config_entries/get", async () => {
  const hass = hassOf();
  const card = await mount(hass);
  assert.deepEqual(hass.calls[0], { type: "config_entries/get", domain: "domosenso_knob" });
  assert.deepEqual(hass.calls[1], { type: "domosenso_knob/settings", entry_id: ENTRY });
  assert.equal(areaIds(card).length, 3);
});

test("two knobs and no entry_id: a hint, no settings call", async () => {
  const hass = hassOf(demo(), { entries: [{ entry_id: "a", domain: "domosenso_knob", state: "loaded" },
    { entry_id: "b", domain: "domosenso_knob", state: "loaded" }] });
  const card = await mount(hass);
  assert.equal(hass.calls.length, 1);
  assert.match(shadowText(card), /more than one knob/);
});

test("toggling visible sends patch {areas:{id:{visible:false}}}", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  click(area(card, "lounge").querySelector(".visible"));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { visible: false } } }]);
  assert.equal(area(card, "lounge").querySelector(".visible").getAttribute("aria-checked"), "false");
});

test("a view switch sends the area's views, in the fixed order", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  click(area(card, "lounge").querySelector('.view[data-view="light"]'));
  await tick();
  click(area(card, "lounge").querySelector('.view[data-view="light"]'));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { views: ["media", "climate"] } } },
    { areas: { lounge: { views: ["media", "light", "climate"] } } }]);
});

test("reordering sends positions", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const lounge = area(card, "lounge");
  assert.equal(lounge.querySelector(".up").disabled, true);
  click(lounge.querySelector(".down"));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { galley: { position: 0 }, lounge: { position: 1 }, den: { position: 2 } } }]);
  assert.deepEqual(areaIds(card), ["galley", "lounge", "den"]);
  click(area(card, "den").querySelector(".up"));
  await tick();
  assert.deepEqual(updates(hass)[1], { areas: { galley: { position: 0 }, den: { position: 1 }, lounge: { position: 2 } } });
});

test("the player: Default or one of the players", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const select = area(card, "den").querySelector("select.player");
  assert.deepEqual([...select.options].map((o) => o.textContent), ["Default", "Lounge speaker", "Den TV"]);
  pick(select, "media_player.den_tv");
  await tick();
  pick(area(card, "den").querySelector("select.player"), "");
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { den: { media_player: "media_player.den_tv" } } },
    { areas: { den: { media_player: null } } }]);
});

test("favourite scenes keep order", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const labels = () => [...area(card, "lounge").querySelectorAll(".scene")].map((s) =>
    `${s.querySelector(".scene-name").textContent}:${s.querySelector(".pick").getAttribute("aria-checked")}`);
  // null: every scene, in the default order.
  assert.deepEqual(labels(), ["Bright:true", "Film:true", "Dinner:true"]);
  click(area(card, "lounge").querySelector('.scene[data-scene="scene.lounge_bright"] .pick'));
  await tick();
  click(area(card, "lounge").querySelector('.scene[data-scene="scene.lounge_dinner"] .up'));
  await tick();
  click(area(card, "lounge").querySelector('.scene[data-scene="scene.lounge_bright"] .pick'));
  await tick();
  assert.deepEqual(updates(hass), [
    { areas: { lounge: { scenes: ["scene.lounge_film", "scene.lounge_dinner"] } } },
    { areas: { lounge: { scenes: ["scene.lounge_dinner", "scene.lounge_film"] } } },
    { areas: { lounge: { scenes: ["scene.lounge_dinner", "scene.lounge_film", "scene.lounge_bright"] } } },
  ]);
  assert.deepEqual(labels(), ["Dinner:true", "Film:true", "Bright:true"]);
  click(area(card, "lounge").querySelector(".scenes-all"));
  await tick();
  assert.deepEqual(updates(hass)[3], { areas: { lounge: { scenes: null } } });
  assert.deepEqual(labels(), ["Bright:true", "Film:true", "Dinner:true"]);
});

test("quick action add/remove sends home_actions", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const home = () => $(card, '.actions[data-list="home"]');
  pick(home().querySelector("select.add"), "script.good_night");
  await tick();
  pick(home().querySelector("select.add"), "button.doorbell_mute");
  await tick();
  const label = home().querySelector('.action[data-index="0"] input.label');
  label.value = "Sleep";
  label.dispatchEvent(new window.Event("change", { bubbles: true }));
  await tick();
  click(home().querySelector('.action[data-index="1"] .confirm'));
  await tick();
  click(home().querySelector('.action[data-index="0"] .remove'));
  await tick();
  const night = { entity_id: "script.good_night", label: "Good night", icon: null, confirm: false };
  const mute = { entity_id: "button.doorbell_mute", label: "Mute the doorbell", icon: null, confirm: false };
  assert.deepEqual(updates(hass), [
    { home_actions: [night] },
    { home_actions: [night, mute] },
    { home_actions: [{ ...night, label: "Sleep" }, mute] },
    { home_actions: [{ ...night, label: "Sleep" }, { ...mute, confirm: true }] },
    { home_actions: [{ ...mute, confirm: true }] },
  ]);
  assert.equal(home().querySelectorAll(".action").length, 1);
});

test("an area's quick actions are that area's actions list", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  pick(area(card, "lounge").querySelector('.actions[data-list="lounge"] select.add'), "scene.lounge_film");
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { actions: [
    { entity_id: "scene.lounge_film", label: "Film", icon: null, confirm: false }] } } }]);
});

test("radar switch sends radar.enabled", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  click($(card, ".radar .enabled"));
  await tick();
  pick($(card, ".radar select.radar-entity"), "binary_sensor.hall_presence");
  await tick();
  assert.deepEqual(updates(hass), [{ radar: { enabled: true } }, { radar: { entity_id: "binary_sensor.hall_presence" } }]);
  assert.equal($(card, ".radar .enabled").getAttribute("aria-checked"), "true");
});

test("the number entities are rows that open Home Assistant's more-info", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const opened = [];
  card.addEventListener("hass-more-info", (ev) => opened.push(ev.detail.entityId));
  const rows = $$(card, ".number");
  assert.deepEqual(rows.map((r) => r.dataset.key), ["dim_after", "dim_level", "active_level", "volume_step", "brightness_step"]);
  assert.match(rows[0].textContent, /Dim after/);
  assert.match(rows[0].textContent, /20 s/);
  click(rows[2]);
  assert.deepEqual(opened, ["number.sofa_knob_active_brightness"]);
});

test("a failed save shows the error and puts the stored settings back", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  hass.callWS = async (msg) => {
    hass.calls.push(msg);
    if (msg.type === "domosenso_knob/settings/update") throw { code: "invalid_format", message: "no" };
    return structuredClone(hass.data);
  };
  click(area(card, "lounge").querySelector(".visible"));
  await tick();
  assert.equal(area(card, "lounge").querySelector(".visible").getAttribute("aria-checked"), "true");
  assert.match(shadowText(card), /not saved: no/);
});

test("the card's language follows its config", async () => {
  const card = await mount(hassOf(), { entry_id: ENTRY, lang: "pl" });
  assert.equal($(card, ".rooms h2").textContent, "Pokoje");
  const de = await mount(hassOf(demo(), { lang: "de" }), { entry_id: ENTRY });
  assert.equal($(de, ".rooms h2").textContent, "Räume");
});
