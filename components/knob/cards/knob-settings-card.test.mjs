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

// The MDI subset the firmware draws (the integration's knob_icons.json), a few of them.
const ICONS = ["mdi:gesture-tap", "mdi:lightning-bolt", "mdi:music", "mdi:lightbulb", "mdi:home", "mdi:movie", "mdi:weather-night"];

// A demo home with invented names: three areas, the knob in the lounge (scenes there), one
// presence sensor.
function demo(settings = {}, { knobArea = { id: "lounge", name: "Lounge" } } = {}) {
  return {
    settings: merge({ areas: {}, home_actions: [], radar: { enabled: false, entity_id: null } }, settings),
    knob_area: knobArea,
    icons: ICONS,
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
    // The Light app's zones and on-scenes: the lounge's Hue room, a lamp in it, a Hue zone with a
    // smart scene, the galley's light.
    lights: ["light.galley", "light.lounge", "light.lounge_lamp", "light.reading_corner"],
    scenes_by_light: {
      "light.lounge": [{ id: "scene.lounge_bright", label: "Bright" }, { id: "scene.lounge_film", label: "Film" }],
      "light.reading_corner": [{ id: "scene.reading_corner_relax", label: "Relax" },
        { id: "scene.reading_corner_natural", label: "Natural light" }],
    },
    on_scene_defaults: { "light.reading_corner": "scene.reading_corner_natural" },
  };
}

// hass with a mocked callWS: it records each message and answers as the integration does.
function hassOf(data = demo(), { entries = [{ entry_id: ENTRY, domain: "domosenso_knob", state: "loaded" }], lang = "en" } = {}) {
  const calls = [];
  const names = { "media_player.lounge_speaker": "Lounge speaker", "media_player.den_tv": "Den TV",
    "script.good_night": "Good night", "scene.lounge_film": "Film", "button.doorbell_mute": "Mute the doorbell",
    "binary_sensor.hall_presence": "Hall presence" };
  const states = Object.fromEntries(Object.entries(names).map(([id, name]) => [id, { state: "off", attributes: { friendly_name: name } }]));
  const numbers = { dim_after: ["number.sofa_knob_dim_after", "20", "s"],
    off_after: ["number.sofa_knob_off_after", "60", "s"], wifi_off_after: ["number.sofa_knob_wi_fi_off_after", "60", "min"],
    dim_level: ["number.sofa_knob_dim_level", "10", "%"],
    active_level: ["number.sofa_knob_active_brightness", "40", "%"], volume_step: ["number.sofa_knob_volume_step", "1", "%"],
    brightness_step: ["number.sofa_knob_brightness_step", "5", "%"] };
  const entities = {};
  for (const [key, [id, value, unit]] of Object.entries(numbers)) {
    states[id] = { state: value, attributes: { unit_of_measurement: unit, friendly_name: id } };
    entities[id] = { entity_id: id, platform: "domosenso_knob", translation_key: key, device_id: "dev-knob" };
  }
  const startView = "select.sofa_knob_start_view";
  states[startView] = { state: "last", attributes: { friendly_name: startView,
    options: ["last", "launcher", "app:shortcuts", "app:media", "app:light", "app:room", "app:home"] } };
  entities[startView] = { entity_id: startView, platform: "domosenso_knob", translation_key: "start_view", device_id: "dev-knob" };
  // A switch per screen (amendment 26): the Ramka on the ring (purple), the hall screen switched off.
  for (const [id, sensor, state, tint] of [["switch.sofa_knob_screen_lounge_ramka", "sensor.lounge_ramka_screen", "on", "purple"],
    ["switch.sofa_knob_screen_hall", "sensor.hall_screen", "off", null]]) {
    states[id] = { state, attributes: { friendly_name: id, screen: sensor, tint } };
    entities[id] = { entity_id: id, platform: "domosenso_knob", translation_key: "screen_app", device_id: "dev-knob" };
  }
  states["sensor.lounge_ramka_screen"] = { state: "idle", attributes: { label: "Lounge Ramka", friendly_name: "Lounge Ramka screen" } };
  states["sensor.hall_screen"] = { state: "idle", attributes: { friendly_name: "Hall screen" } };
  // The lights, as the entity registry's display entries place them: the lounge's Hue room and its
  // lamp (a member) in the lounge, the Hue zone without an area, the galley's light on a device there.
  const lights = {
    "light.lounge": [{ is_hue_group: true, hue_type: "room", entity_id: ["light.lounge_lamp"], friendly_name: "Lounge" }, "lounge", null],
    "light.lounge_lamp": [{ friendly_name: "Lounge lamp" }, "lounge", null],
    "light.reading_corner": [{ is_hue_group: true, hue_type: "zone", friendly_name: "Reading corner" }, null, null],
    "light.galley": [{ friendly_name: "Galley light" }, null, "dev-galley"],
  };
  for (const [id, [attributes, areaId, deviceId]] of Object.entries(lights)) {
    states[id] = { state: "off", attributes };
    entities[id] = { entity_id: id, platform: "hue", area_id: areaId, device_id: deviceId };
  }
  for (const [id, name] of [["scene.reading_corner_natural", "Reading corner Natural light"], ["scene.reading_corner_relax", "Relax"]]) {
    states[id] = { state: "unknown", attributes: { friendly_name: name } };
  }
  const services = [];
  return {
    calls, data, services,
    async callService(domain, service, data) { services.push([domain, service, data]); },
    locale: { language: lang }, language: lang,
    states, entities,
    devices: { "dev-knob": { id: "dev-knob", config_entries: ["esphome-entry", ENTRY] },
      "dev-galley": { id: "dev-galley", area_id: "galley", config_entries: ["hue-entry"] } },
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
// The knob's own room, at the top of the card.
const room = (card) => $(card, ".knob-room");

beforeEach(() => { document.body.innerHTML = ""; });

test("renders areas from settings", async () => {
  const hass = hassOf(demo({ areas: { den: { position: -1 }, galley: { visible: false } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  assert.deepEqual(hass.calls[0], { type: "domosenso_knob/settings", entry_id: ENTRY });
  // Home: the other rooms, by position, then the integration's order (the model's sort); the
  // knob's own room is not among them.
  assert.deepEqual(areaIds(card), ["den", "galley"]);
  assert.deepEqual($$(card, ".area .area-name").map((n) => n.textContent), ["Den", "Galley"]);
  assert.equal(area(card, "galley").querySelector(".visible").getAttribute("aria-checked"), "false");
  assert.equal(area(card, "den").querySelector(".visible").getAttribute("aria-checked"), "true");
  assert.equal($(card, ".rooms h2").textContent, "Home");
});

test("without an entry_id the single loaded knob is found with config_entries/get", async () => {
  const hass = hassOf();
  const card = await mount(hass);
  assert.deepEqual(hass.calls[0], { type: "config_entries/get", domain: "domosenso_knob" });
  assert.deepEqual(hass.calls[1], { type: "domosenso_knob/settings", entry_id: ENTRY });
  assert.equal(areaIds(card).length, 2);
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
  click(area(card, "den").querySelector(".visible"));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { den: { visible: false } } }]);
  assert.equal(area(card, "den").querySelector(".visible").getAttribute("aria-checked"), "false");
});

test("a view switch sends the area's views, in the fixed order", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  click(room(card).querySelector('.view[data-view="light"]'));
  await tick();
  click(room(card).querySelector('.view[data-view="light"]'));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { views: ["media", "climate"] } } },
    { areas: { lounge: { views: ["media", "light", "climate"] } } }]);
});

test("reordering sends positions", async () => {
  // Without an area every room is on Home.
  const hass = hassOf(demo({}, { knobArea: null }));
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

test("reordering Home renumbers the other rooms only", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  click(area(card, "galley").querySelector(".down"));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { den: { position: 0 }, galley: { position: 1 } } }]);
  assert.deepEqual(areaIds(card), ["den", "galley"]);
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
  const labels = () => [...room(card).querySelectorAll(".scene")].map((s) =>
    `${s.querySelector(".scene-name").textContent}:${s.querySelector(".pick").getAttribute("aria-checked")}`);
  // null: every scene, in the default order.
  assert.deepEqual(labels(), ["Bright:true", "Film:true", "Dinner:true"]);
  click(room(card).querySelector('.scene[data-scene="scene.lounge_bright"] .pick'));
  await tick();
  click(room(card).querySelector('.scene[data-scene="scene.lounge_dinner"] .up'));
  await tick();
  click(room(card).querySelector('.scene[data-scene="scene.lounge_bright"] .pick'));
  await tick();
  assert.deepEqual(updates(hass), [
    { areas: { lounge: { scenes: ["scene.lounge_film", "scene.lounge_dinner"] } } },
    { areas: { lounge: { scenes: ["scene.lounge_dinner", "scene.lounge_film"] } } },
    { areas: { lounge: { scenes: ["scene.lounge_dinner", "scene.lounge_film", "scene.lounge_bright"] } } },
  ]);
  assert.deepEqual(labels(), ["Dinner:true", "Film:true", "Bright:true"]);
  click(room(card).querySelector(".scenes-all"));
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
  pick($(card, '.actions[data-list="lounge"] select.add'), "scene.lounge_film");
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
  assert.deepEqual(rows.map((r) => r.dataset.key), ["dim_after", "off_after", "wifi_off_after", "dim_level", "active_level", "volume_step", "brightness_step"]);
  assert.match(rows[0].textContent, /Dim after/);
  assert.match(rows[0].textContent, /20 s/);
  assert.match(rows[1].textContent, /Off after/);
  click(rows[4]);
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
  click(area(card, "den").querySelector(".visible"));
  await tick();
  assert.equal(area(card, "den").querySelector(".visible").getAttribute("aria-checked"), "true");
  assert.match(shadowText(card), /not saved: no/);
});

test("the card's language follows its config", async () => {
  const card = await mount(hassOf(), { entry_id: ENTRY, lang: "pl" });
  assert.equal($(card, ".shortcuts h2").textContent, "Skróty");
  assert.equal($(card, ".knob-room h2").textContent, "Pokój tego pokrętła: Lounge");
  const de = await mount(hassOf(demo(), { lang: "de" }), { entry_id: ENTRY });
  assert.equal($(de, ".shortcuts h2").textContent, "Kurzbefehle");
  assert.equal($(de, ".rooms h2").textContent, "Wohnung");
});

// --- review fixes -------------------------------------------------------------------------------

test("editing a label then clicking into the icon field keeps the icon field focused", async () => {
  const hass = hassOf(demo({ home_actions: [{ entity_id: "script.good_night", label: "Good night", icon: null, confirm: false }] }));
  const card = await mount(hass, { entry_id: ENTRY });
  const row = () => $(card, '.actions[data-list="home"] .action[data-index="0"]');
  const label = row().querySelector("input.label");
  const iconField = row().querySelector("input.icon");
  assert.equal(label.getAttribute("maxlength"), "48");
  label.focus();
  label.value = "Sleep";
  label.dispatchEvent(new window.Event("change", { bubbles: true }));   // the blur's change
  iconField.focus();
  await tick();
  assert.equal(iconField.isConnected, true);
  assert.equal(card.shadowRoot.activeElement, iconField);
  assert.deepEqual(updates(hass), [{ home_actions: [{ entity_id: "script.good_night", label: "Sleep", icon: null, confirm: false }] }]);
  // A change in the next field builds on the label just typed.
  iconField.value = "mdi:weather-night";
  iconField.dispatchEvent(new window.Event("change", { bubbles: true }));
  await tick();
  assert.deepEqual(updates(hass)[1], { home_actions: [{ entity_id: "script.good_night", label: "Sleep", icon: "mdi:weather-night", confirm: false }] });
  assert.equal(card.shadowRoot.activeElement, iconField);
});

test("a re-render gives the focus back to the same control", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const sw = area(card, "den").querySelector(".visible");
  sw.focus();
  click(sw);
  await tick();
  const again = area(card, "den").querySelector(".visible");
  assert.notEqual(again, sw);
  assert.equal(card.shadowRoot.activeElement, again);
});

// A callWS whose updates wait until the test answers them, in order.
function deferredHass(data = demo()) {
  const hass = hassOf(data);
  const inner = hass.callWS.bind(hass);
  hass.waiting = [];
  hass.callWS = (msg) => {
    if (msg.type !== "domosenso_knob/settings/update") return inner(msg);
    hass.calls.push(msg);
    return new Promise((resolve, reject) => hass.waiting.push({ msg, resolve, reject }));
  };
  hass.answer = () => {
    const { msg, resolve } = hass.waiting.shift();
    hass.data.settings = merge(hass.data.settings, msg.patch);
    resolve({ settings: structuredClone(hass.data.settings) });
  };
  hass.refuse = () => hass.waiting.shift().reject({ code: "invalid_format", message: "no" });
  return hass;
}

test("a pending change stays shown when the write before it is answered", async () => {
  const hass = deferredHass();
  const card = await mount(hass, { entry_id: ENTRY });
  click(area(card, "galley").querySelector(".visible"));
  click(area(card, "den").querySelector(".visible"));
  await tick();
  hass.answer();
  await tick();
  assert.equal(area(card, "galley").querySelector(".visible").getAttribute("aria-checked"), "false");
  assert.equal(area(card, "den").querySelector(".visible").getAttribute("aria-checked"), "false");
  hass.answer();
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { galley: { visible: false } } }, { areas: { den: { visible: false } } }]);
  assert.equal(area(card, "den").querySelector(".visible").getAttribute("aria-checked"), "false");
});

test("two queued patches, the first refused: the second is dropped and the stored settings show", async () => {
  const hass = deferredHass(demo({}, { knobArea: null }));
  const card = await mount(hass, { entry_id: ENTRY });
  click(area(card, "lounge").querySelector(".down"));
  click(area(card, "lounge").querySelector(".down"));    // built on the first move
  await tick();
  assert.deepEqual(areaIds(card), ["galley", "den", "lounge"]);
  hass.refuse();
  await tick();
  assert.equal(updates(hass).length, 1);
  assert.equal(hass.waiting.length, 0);
  assert.deepEqual(areaIds(card), ["lounge", "galley", "den"]);
  assert.match(shadowText(card), /not saved: no/);
});

test("a room with no view says it is not on Home; the knob's room, what the launcher keeps", async () => {
  const card = await mount(hassOf(demo({ areas: { galley: { views: [] }, lounge: { views: [] } } })), { entry_id: ENTRY });
  assert.equal(area(card, "galley").querySelector(".views-empty").textContent, "Not on Home.");
  assert.equal(area(card, "den").querySelector(".views-empty"), null);
  assert.equal(room(card).querySelector(".views-empty").textContent, "The launcher shows Shortcuts and Home only.");
});

test("a new entry_id loads that knob; the same config again does not", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  card.setConfig({ entry_id: ENTRY });
  await tick();
  assert.equal(hass.calls.filter((c) => c.type === "domosenso_knob/settings").length, 1);
  card.setConfig({ entry_id: "entry-other" });
  await tick();
  assert.deepEqual(hass.calls.at(-1), { type: "domosenso_knob/settings", entry_id: "entry-other" });
});

test("back on the page the choices are read again", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  card.remove();
  hass.data.areas.push({ id: "attic", name: "Attic", has: { media: false, light: true, climate: false } });
  document.body.appendChild(card);
  await tick();
  assert.equal(hass.calls.filter((c) => c.type === "domosenso_knob/settings").length, 2);
  assert.ok(areaIds(card).includes("attic"));
});

test("unticking the last favourite scene sends null (all scenes), not an empty list", async () => {
  const hass = hassOf(demo({ areas: { lounge: { scenes: ["scene.lounge_film"] } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  click(room(card).querySelector('.scene[data-scene="scene.lounge_film"] .pick'));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { scenes: null } } }]);
  assert.match(room(card).querySelector(".scenes .hint").textContent, /default/);
});

test("more scenes than the knob takes: from the default, a change sends at most 24", async () => {
  const data = demo();
  data.scenes.lounge = Array.from({ length: 30 }, (_, i) => ({ id: `scene.lounge_${i}`, label: `Scene ${i}` }));
  const hass = hassOf(data);
  const card = await mount(hass, { entry_id: ENTRY });
  const rows = [...room(card).querySelectorAll(".scene")];
  // The 25th and later are what the knob does not show: off, and not switchable while 24 are on.
  assert.equal(rows[23].querySelector(".pick").getAttribute("aria-checked"), "true");
  assert.equal(rows[24].querySelector(".pick").getAttribute("aria-checked"), "false");
  assert.equal(rows[24].querySelector(".pick").disabled, true);
  click(rows[0].querySelector(".pick"));
  await tick();
  const [patch] = updates(hass);
  assert.equal(patch.areas.lounge.scenes.length, 23);
  assert.equal(patch.areas.lounge.scenes[0], "scene.lounge_1");
});

test("a quick action or radar sensor Home Assistant no longer has is marked not found", async () => {
  const hass = hassOf(demo({
    home_actions: [{ entity_id: "script.gone_away", label: "Away", icon: null, confirm: false },
      { entity_id: "script.good_night", label: "Night", icon: null, confirm: false }],
    radar: { enabled: true, entity_id: "binary_sensor.old_presence" } }));
  const card = await mount(hass, { entry_id: ENTRY });
  const home = $(card, '.actions[data-list="home"]');
  assert.ok(home.querySelector('.action[data-index="0"]').classList.contains("gone"));
  assert.match(home.querySelector('.action[data-index="0"] .not-found').textContent, /script\.gone_away: not found/);
  assert.equal(home.querySelector('.action[data-index="1"] .not-found'), null);
  assert.match($(card, ".radar").textContent, /Not found in Home Assistant/);
  assert.match($(card, '.radar select option[value="binary_sensor.old_presence"]').textContent, /not found/);
});

test("icon outside the subset is marked generic", async () => {
  const night = { entity_id: "script.good_night", confirm: false };
  const card = await mount(hassOf(demo({ home_actions: [{ ...night, label: "Night", icon: "mdi:weather-night" },
    { ...night, label: "Moon", icon: "mdi:moon" }, { ...night, label: "Plain", icon: null }] })), { entry_id: ENTRY });
  const states = $$(card, '.actions[data-list="home"] .action .icon-state');
  assert.deepEqual(states.map((n) => n.textContent), ["Drawn on the knob", "Shown as a generic icon", "Shown as a generic icon"]);
  assert.deepEqual(states.map((n) => n.dataset.drawn), ["true", "false", "false"]);
  // The preview shows what the knob draws: the generic icon for one outside the subset.
  assert.deepEqual($$(card, '.actions[data-list="home"] .action > ha-icon').map((n) => n.getAttribute("icon")),
    ["mdi:weather-night", "mdi:gesture-tap", "mdi:gesture-tap"]);
  // Typing an icon updates the hint without a re-render.
  const field = $(card, '.actions[data-list="home"] .action[data-index="1"] input.icon');
  field.value = "mdi:movie";
  field.dispatchEvent(new window.Event("change", { bubbles: true }));
  await tick();
  assert.equal($(card, '.actions[data-list="home"] .action[data-index="1"] .icon-state').textContent, "Drawn on the knob");
});

test("a change made while a reload is out is not dropped", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  // The reload's answer waits until the test lets it go.
  const inner = hass.callWS.bind(hass);
  let release;
  hass.callWS = (msg) => {
    if (msg.type !== "domosenso_knob/settings") return inner(msg);
    hass.calls.push(msg);
    const answer = structuredClone(hass.data);   // read before the write lands
    return new Promise((resolve) => { release = () => resolve(answer); });
  };
  card.remove();
  document.body.appendChild(card);                // back on the page: a reload
  await tick();
  click(area(card, "galley").querySelector(".visible"));
  await tick();
  release();
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { galley: { visible: false } } }]);
  assert.equal(area(card, "galley").querySelector(".visible").getAttribute("aria-checked"), "false");
});

test("a write still out when a reload answers stays shown, and is sent", async () => {
  const hass = deferredHass();
  const card = await mount(hass, { entry_id: ENTRY });
  click(area(card, "den").querySelector(".visible"));
  await tick();
  card.remove();
  document.body.appendChild(card);   // a reload; the write is still out (connectedCallback skips it)
  card._load();                       // as a reload of the same knob would
  await tick();
  assert.equal(area(card, "den").querySelector(".visible").getAttribute("aria-checked"), "false");
  hass.answer();
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { den: { visible: false } } }]);
  assert.equal(area(card, "den").querySelector(".visible").getAttribute("aria-checked"), "false");
});

// --- the sofa remote: the knob's room, Shortcuts, Home, icons, start view --------------------------

test("shows the knob's room first", async () => {
  const card = await mount(hassOf(), { entry_id: ENTRY });
  const sections = $$(card, "ha-card > section").map((n) => n.className.split(" ").find((c) => c !== "group"));
  assert.deepEqual(sections, ["knob-room", "shortcuts", "rooms", "radar", "device"]);
  assert.equal(room(card).querySelector("h2").textContent, "This knob's room: Lounge");
  // Its player and favourite scenes are there, not in Home.
  assert.ok(room(card).querySelector("select.player"));
  assert.equal(room(card).querySelectorAll(".scene").length, 3);
  assert.equal(room(card).querySelector(".visible"), null);
  assert.equal(area(card, "lounge"), null);
});

test("no area shows the hint", async () => {
  const card = await mount(hassOf(demo({}, { knobArea: null })), { entry_id: ENTRY });
  assert.equal(room(card).querySelector("h2").textContent, "This knob's room");
  assert.match(room(card).querySelector(".no-area").textContent, /assign the knob to an area in Home Assistant/);
  const link = room(card).querySelector("a.device-link");
  assert.equal(link.getAttribute("href"), "/config/devices/device/dev-knob");
  const went = [];
  window.addEventListener("location-changed", () => went.push(window.location.pathname), { once: true });
  link.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  assert.deepEqual(went, ["/config/devices/device/dev-knob"]);
  // No room: no player, scenes or room shortcuts; every area is on Home.
  assert.equal(room(card).querySelector("select.player"), null);
  assert.deepEqual($$(card, ".shortcuts .actions").map((n) => n.dataset.list), ["home"]);
  assert.deepEqual(areaIds(card), ["lounge", "galley", "den"]);
});

test("quick actions are titled Shortcuts, room first", async () => {
  const card = await mount(hassOf(), { entry_id: ENTRY });
  assert.equal($(card, ".shortcuts h2").textContent, "Shortcuts");
  assert.deepEqual($$(card, ".shortcuts .actions").map((n) => n.dataset.list), ["lounge", "home"]);
  assert.deepEqual($$(card, ".shortcuts .actions h3").map((n) => n.textContent), ["This room", "Apartment"]);
  // The other rooms have no shortcuts of their own on this knob.
  assert.equal(area(card, "den").querySelector(".actions"), null);
});

test("the start view lists the apps by name and sets the select entity", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const select = $(card, ".device select.start-view");
  assert.deepEqual([...select.options].map((o) => o.textContent),
    ["Last used", "Launcher", "Shortcuts", "Media", "Light", "Room", "Home"]);
  assert.equal(select.value, "last");
  pick(select, "app:media");
  await tick();
  assert.deepEqual(hass.services, [["select", "select_option", { entity_id: "select.sofa_knob_start_view", option: "app:media" }]]);
  // An option the room lacks now (the entity keeps it listed) says so.
  hass.states["select.sofa_knob_start_view"] = { state: "app:light", attributes: { options: ["last", "launcher", "app:light"] } };
  card.hass = { ...hass };
  assert.match($(card, ".device select.start-view").selectedOptions[0].textContent, /Light/);
});

const screenRows = (card) => [...card.shadowRoot.querySelectorAll(".device .screen-switch")];

test("renders a switch per screen, named by the screen, with its app's colour", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  const rows = screenRows(card);
  // A screen without a label shows its friendly name.
  assert.deepEqual(rows.map((r) => r.querySelector(".label").textContent), ["Hall screen", "Lounge Ramka"]);
  assert.deepEqual(rows.map((r) => r.querySelector("button").getAttribute("aria-checked")), ["false", "true"]);
  assert.match(rows[1].querySelector(".tint").getAttribute("style"), /#b388ff/);
  assert.equal(rows[0].querySelector(".tint").getAttribute("style"), "");
  rows[0].querySelector("button").click();
  rows[1].querySelector("button").click();
  await tick();
  assert.deepEqual(hass.services, [["switch", "turn_on", { entity_id: "switch.sofa_knob_screen_hall" }],
    ["switch", "turn_off", { entity_id: "switch.sofa_knob_screen_lounge_ramka" }]]);
  // A switch that changes redraws its row; a screen gone says so and cannot be switched.
  hass.states["switch.sofa_knob_screen_hall"] = { state: "unavailable", attributes: { screen: "sensor.hall_screen" } };
  card.hass = { ...hass };
  const gone = screenRows(card)[0];
  assert.match(gone.querySelector(".not-found").textContent, /Not found/);
  assert.equal(gone.querySelector("button").disabled, true);
});

test("without screens the Screens row says so", async () => {
  const hass = hassOf();
  for (const id of ["switch.sofa_knob_screen_lounge_ramka", "switch.sofa_knob_screen_hall"]) {
    delete hass.entities[id];
    delete hass.states[id];
  }
  const card = await mount(hass, { entry_id: ENTRY });
  assert.equal(screenRows(card).length, 0);
  assert.match($(card, ".device .screens-head small").textContent, /No screen with the screen contract/);
});

test("the Screens row is translated", async () => {
  for (const [lang, head] of [["de", "Bildschirme"], ["pl", "Ekrany"]]) {
    const card = await mount(hassOf(demo(), { lang }), { entry_id: ENTRY });
    assert.match($(card, ".device .screens-head .label").textContent, new RegExp(`^${head}`));
  }
});

test("start view lists each screen by its label", async () => {
  const hass = hassOf();
  hass.states["select.sofa_knob_start_view"].attributes.options.push("app:screen:sensor.lounge_ramka_screen", "app:screen");
  const card = await mount(hass, { entry_id: ENTRY });
  const names = Object.fromEntries([...$(card, ".device select.start-view").options].map((o) => [o.value, o.textContent]));
  assert.equal(names["app:screen:sensor.lounge_ramka_screen"], "Screen: Lounge Ramka");
  assert.equal(names["app:screen"], "Screen");
});

// --- the Light app: the room's zones and the scene a tap "on" activates ---------------------------

const zoneIds = (card) => [...room(card).querySelectorAll(".zone")].map((z) => z.dataset.light);
const target = (card, id) => room(card).querySelector(`.target[data-light="${id}"]`);

test("adds a zone", async () => {
  const hass = hassOf();
  const card = await mount(hass, { entry_id: ENTRY });
  // The room's light comes first and is no zone; the others can be added.
  assert.ok(target(card, "light.lounge"));
  assert.deepEqual(zoneIds(card), []);
  const add = room(card).querySelector("select.zone-add");
  assert.deepEqual([...add.options].map((o) => o.value), ["", "light.galley", "light.lounge_lamp", "light.reading_corner"]);
  pick(add, "light.reading_corner");
  await tick();
  pick(room(card).querySelector("select.zone-add"), "light.galley");
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { zones: ["light.reading_corner"] } } },
    { areas: { lounge: { zones: ["light.reading_corner", "light.galley"] } } }]);
  assert.deepEqual(zoneIds(card), ["light.reading_corner", "light.galley"]);
  assert.deepEqual([...room(card).querySelector("select.zone-add").options].map((o) => o.value), ["", "light.lounge_lamp"]);
});

test("reorders zones", async () => {
  const hass = hassOf(demo({ areas: { lounge: { zones: ["light.reading_corner", "light.galley"] } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  const first = room(card).querySelector('.zone[data-light="light.reading_corner"]');
  assert.equal(first.querySelector(".up").disabled, true);
  click(first.querySelector(".down"));
  await tick();
  assert.deepEqual(zoneIds(card), ["light.galley", "light.reading_corner"]);
  assert.equal(room(card).querySelector('.zone[data-light="light.reading_corner"] .down').disabled, true);
  click(room(card).querySelector('.zone[data-light="light.reading_corner"] .up'));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { zones: ["light.galley", "light.reading_corner"] } } },
    { areas: { lounge: { zones: ["light.reading_corner", "light.galley"] } } }]);
});

test("removes a zone", async () => {
  const hass = hassOf(demo({ areas: { lounge: { zones: ["light.reading_corner", "light.galley"] } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  click(room(card).querySelector('.zone[data-light="light.reading_corner"] .remove'));
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { zones: ["light.galley"] } } }]);
  assert.deepEqual(zoneIds(card), ["light.galley"]);
  assert.ok([...room(card).querySelector("select.zone-add").options].some((o) => o.value === "light.reading_corner"));
});

test("on-scene default shows the smart scene name", async () => {
  const hass = hassOf(demo({ areas: { lounge: { zones: ["light.reading_corner"] } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  const zone = target(card, "light.reading_corner").querySelector("select.on-scene");
  assert.deepEqual([...zone.options].map((o) => o.textContent), ["Default: Natural light", "Relax", "Natural light"]);
  assert.equal(zone.value, "");
  // The room's light has no smart scene: its default turns the light on as it was.
  const own = target(card, "light.lounge").querySelector("select.on-scene");
  assert.deepEqual([...own.options].map((o) => o.textContent), ["Default: Last state", "Bright", "Film"]);
});

test("choosing an on-scene sends the patch", async () => {
  const hass = hassOf(demo({ areas: { lounge: { zones: ["light.reading_corner"] } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  pick(target(card, "light.reading_corner").querySelector("select.on-scene"), "scene.reading_corner_relax");
  await tick();
  pick(target(card, "light.lounge").querySelector("select.on-scene"), "scene.lounge_film");
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { on_scenes: { "light.reading_corner": "scene.reading_corner_relax" } } } },
    { areas: { lounge: { on_scenes: { "light.lounge": "scene.lounge_film" } } } }]);
  assert.equal(target(card, "light.reading_corner").querySelector("select.on-scene").value, "scene.reading_corner_relax");
  assert.equal(target(card, "light.lounge").querySelector("select.on-scene").value, "scene.lounge_film");
});

test("default clears the override", async () => {
  const hass = hassOf(demo({ areas: { lounge: { zones: ["light.reading_corner"],
    on_scenes: { "light.reading_corner": "scene.reading_corner_relax", "light.lounge": "scene.lounge_bright" } } } }));
  const card = await mount(hass, { entry_id: ENTRY });
  assert.equal(target(card, "light.reading_corner").querySelector("select.on-scene").value, "scene.reading_corner_relax");
  pick(target(card, "light.reading_corner").querySelector("select.on-scene"), "");
  await tick();
  assert.deepEqual(updates(hass), [{ areas: { lounge: { on_scenes: { "light.reading_corner": null } } } }]);
  // Only that light's entry goes: the other stays.
  assert.deepEqual(hass.data.settings.areas.lounge.on_scenes, { "light.lounge": "scene.lounge_bright" });
  assert.equal(target(card, "light.reading_corner").querySelector("select.on-scene").value, "");
  assert.equal(target(card, "light.lounge").querySelector("select.on-scene").value, "scene.lounge_bright");
});

test("room light comes from knob_area.light", async () => {
  // The integration names the room's light: the lamp, not the Hue room the registries would pick.
  const card = await mount(hassOf(demo({}, { knobArea: { id: "lounge", name: "Lounge", light: "light.lounge_lamp" } })),
    { entry_id: ENTRY });
  assert.deepEqual([...room(card).querySelectorAll(".room-light")].map((n) => n.dataset.light), ["light.lounge_lamp"]);
  assert.deepEqual([...room(card).querySelector("select.zone-add").options].map((o) => o.value),
    ["", "light.galley", "light.lounge", "light.reading_corner"]);
  // null: the room has no light of its own, so no room-light row and every light is a zone choice.
  const none = await mount(hassOf(demo({}, { knobArea: { id: "lounge", name: "Lounge", light: null } })), { entry_id: ENTRY });
  assert.equal(none.shadowRoot.querySelector(".knob-room .room-light"), null);
  assert.equal(none.shadowRoot.querySelector(".knob-room select.zone-add").options.length, 5);
});
