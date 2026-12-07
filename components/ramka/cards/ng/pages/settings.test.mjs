import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { createStore } from "../core/store.js";
import { pageOf } from "../shell/pages.js";
import "./settings.js";

const HELPERS = {
  placement: "input_select.r_ng_wall_placement", back: "input_select.r_ng_wall_back", approach: "input_select.r_ng_wall_approach",
  rotate: "input_boolean.r_ng_wall_rotate", rotation: "input_text.r_ng_wall_rotation", hidden: "input_text.r_ng_wall_hidden",
  theme: "input_select.r_ng_wall_theme", font: "input_select.r_ng_wall_font", frontend: "input_select.r_ng_wall_frontend",
};
const DEVICES = [
  { entity: "light.living", label: "Living room" }, { entity: "light.office", label: "Office" },
  { entity: "cover.awning", label: "Awning" }, { entity: "media_player.speaker", label: "Speaker" },
];
const config = (over = {}) => ({
  helpers: HELPERS, reload: "input_button.r_reload", devices: DEVICES,
  screen: { id: "wall", label: "Wall", placement: "far", room: "living", tablet: true },
  rooms: [{ id: "living", name: "Living room" }], ...over,
});
const baseStates = (over = {}) => {
  const raw = { placement: "far", back: "60", approach: "home", rotate: "off", rotation: "overview,climate,air,photos", hidden: "", theme: "dark", font: "geist", frontend: "classic", ...over };
  return Object.fromEntries(Object.entries(HELPERS).map(([k, id]) => [id, { state: raw[k], attributes: {} }]));
};

// A mounted page with a hass that records its service calls; update() re-reads like the app does,
// and a write updates the page with the store's optimistic value, as the app's forced render does.
function setup({ cfg = config(), states = baseStates() } = {}) {
  const calls = [];
  const hass = { language: "en", states, callService: (d, s, data) => calls.push([d, s, data]) };
  const store = createStore(cfg);
  const page = pageOf("settings");
  const ctxFor = () => Object.assign(makeContext({ hass, config: cfg, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } }), {
    settings: store.read(hass), placement: store.read(hass).placement,
    setOption: (k, v) => { store.setOption(hass, k, v); handle.update(ctxFor()); },
  });
  const host = document.createElement("div");
  document.body.append(host);
  let handle = null;
  handle = page.mount(host, ctxFor(), {});
  const click = (sel) => { const el = host.querySelector(sel); assert.ok(el, sel); el.click(); };
  const refresh = () => handle.update(ctxFor());
  return { calls, hass, host, handle, click, refresh, ctxFor, page };
}
const pressed = (host, set) => [...host.querySelectorAll(`[data-set="${set}"] button`)].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.v);

test("the page is registered with its title and the sentence naming the room", () => {
  const { page, ctxFor } = setup();
  assert.equal(page.title(ctxFor()), "Settings");
  assert.equal(page.sentence(ctxFor()), "This Ramka, on the Living room wall");
  assert.equal(page.sentence(Object.assign(ctxFor(), { config: config({ screen: { id: "wall", label: "Wall", placement: "far", room: null } }) })), "This Ramka, on the Wall wall");
});

test("each segment shows the helper's value and writes its helper", () => {
  const { host, calls, click } = setup();
  assert.deepEqual(pressed(host, "placement"), ["far"]);
  assert.deepEqual(pressed(host, "back"), ["60"]);
  assert.deepEqual(pressed(host, "approach"), ["home"]);
  assert.deepEqual(pressed(host, "rotate"), ["off"]);
  assert.deepEqual(pressed(host, "theme"), ["dark"]);
  assert.deepEqual(pressed(host, "font"), ["geist"]);
  click('[data-set="placement"] [data-v="near"]');
  click('[data-set="back"] [data-v="stand"]');
  click('[data-set="approach"] [data-v="controls"]');
  click('[data-set="theme"] [data-v="light"]');
  click('[data-set="font"] [data-v="own"]');
  assert.deepEqual(calls, [
    ["input_select", "select_option", { entity_id: HELPERS.placement, option: "near" }],
    ["input_select", "select_option", { entity_id: HELPERS.back, option: "stand" }],
    ["input_select", "select_option", { entity_id: HELPERS.approach, option: "controls" }],
    ["input_select", "select_option", { entity_id: HELPERS.theme, option: "light" }],
    ["input_select", "select_option", { entity_id: HELPERS.font, option: "own" }],
  ]);
});

test("a choice shows at once, before the helper echoes it", () => {
  const { host, click } = setup();
  click('[data-set="theme"] [data-v="light"]');
  assert.deepEqual(pressed(host, "theme"), ["light"]);
});

test("a choice already on writes nothing", () => {
  const { calls, click } = setup();
  click('[data-set="theme"] [data-v="dark"]');
  assert.deepEqual(calls, []);
});

test("the approach choices are disabled for a handheld, with its own sentence", () => {
  const { host, calls, click } = setup({ states: baseStates({ placement: "hand" }) });
  assert.ok([...host.querySelectorAll('[data-set="approach"] button')].every((b) => b.disabled));
  click('[data-set="approach"] [data-v="stay"]');
  assert.deepEqual(calls, []);
  assert.match(host.textContent, /Not on a handheld/);
  assert.match(host.textContent, /On its stand: Ambient while it charges/);
});

test("turning through screens: the switch and the page chips", () => {
  const { host, calls, click, refresh } = setup();
  click('[data-set="rotate"] [data-v="on"]');
  assert.deepEqual(calls.pop(), ["input_boolean", "turn_on", { entity_id: HELPERS.rotate }]);
  const chips = () => [...host.querySelectorAll("[data-rot]")].map((c) => [c.dataset.rot, c.classList.contains("on")]);
  assert.deepEqual(chips(), [["overview", true], ["climate", true], ["air", true], ["photos", true], ["calendar", false]]);
  click('[data-rot="calendar"]');
  assert.deepEqual(calls.pop(), ["input_text", "set_value", { entity_id: HELPERS.rotation, value: "overview,climate,air,photos,calendar" }]);
  click('[data-rot="climate"]');
  assert.equal(calls.pop()[2].value, "overview,air,photos,calendar");
  refresh();
  assert.match(host.textContent, /Every 20 s/);
});

test("Controls on this screen: every device of the config, chosen = not hidden", () => {
  const { host, calls, click } = setup({ states: baseStates({ hidden: "light.office" }) });
  const chips = () => [...host.querySelectorAll("[data-dev]")].map((c) => [c.dataset.dev, c.textContent.trim(), c.classList.contains("on")]);
  assert.deepEqual(chips(), [
    ["light.living", "Living room", true], ["light.office", "Office", false], ["cover.awning", "Awning", true], ["media_player.speaker", "Speaker", true],
  ]);
  click('[data-dev="cover.awning"]');
  assert.deepEqual(calls.pop(), ["input_text", "set_value", { entity_id: HELPERS.hidden, value: "light.office,cover.awning" }]);
  click('[data-dev="light.office"]');
  assert.equal(calls.pop()[2].value, "cover.awning");
});

test("a hidden list over 255 characters is refused with a message", () => {
  const devices = [...DEVICES, { entity: "light.one_more", label: "One more" }];
  const fits = "x".repeat(245);      // plus ",light.one_more" is 260 > 255
  const { host, calls, click } = setup({ cfg: config({ devices }), states: baseStates({ hidden: fits }) });
  click('[data-dev="light.one_more"]');
  assert.deepEqual(calls, []);
  assert.match(host.textContent, /Too many devices left out/);
});

// The package's <prefix>_ng_frontend_switch presses the reload button on every change, so the page does not.
test("Frontend (the tablet screen) writes the select only", () => {
  const { host, calls, click } = setup();
  assert.deepEqual(pressed(host, "frontend"), ["classic"]);
  click('[data-set="frontend"] [data-v="ng"]');
  assert.deepEqual(calls, [
    ["input_select", "select_option", { entity_id: HELPERS.frontend, option: "ng" }],
  ]);
});

test("without a frontend helper there is no Frontend card", () => {
  const { frontend, ...helpers } = HELPERS;
  const states = baseStates(); delete states[frontend];
  const { host } = setup({ cfg: config({ helpers }), states });
  assert.equal(host.querySelector('[data-set="frontend"]'), null);
});

test("the page lists the helpers it reads as its entities", () => {
  const { handle } = setup();
  for (const id of Object.values(HELPERS)) assert.ok(handle.entities.includes(id), id);
});

test("a device label is escaped", () => {
  const { host } = setup({ cfg: config({ devices: [{ entity: "light.x", label: "<b>x</b>" }] }) });
  assert.equal(host.querySelector("[data-dev] b"), null);
});

test("two devices with one label say their kind", () => {
  const devices = [{ entity: "light.k", kind: "light", label: "Kitchen" }, { entity: "cover.k", kind: "cover", label: "Kitchen" }, { entity: "light.o", kind: "light", label: "Office" }];
  const { host } = setup({ cfg: config({ devices }) });
  assert.deepEqual([...host.querySelectorAll("[data-dev]")].map((c) => c.textContent.trim()), ["Kitchen light", "Kitchen blinds", "Office"]);
});

test("This device remembers this screen in localStorage and forgets it", () => {
  const key = "ramka-ng-device-screen:en";
  window.localStorage.removeItem(key);
  const { host, click, refresh } = setup();
  const act = (a) => host.querySelector(`[data-dev-act="${a}"]`);
  assert.equal(act("forget").disabled, true);
  click('[data-dev-act="set"]');
  assert.equal(window.localStorage.getItem(key), "wall");
  assert.equal(act("set").getAttribute("aria-pressed"), "true");
  assert.equal(act("forget").disabled, false);
  refresh();
  click('[data-dev-act="forget"]');
  assert.equal(window.localStorage.getItem(key), null);
  assert.equal(act("forget").disabled, true);
});

test("the chosen segment is the bright one (--seg-selected-*), chosen chips are neutral, not amber", () => {
  const { host } = setup();
  const css = host.querySelector("style").textContent;
  const rule = (sel) => css.split("\n").find((l) => l.startsWith(sel)) ?? "";
  assert.match(rule(".seg {"), /background: var\(--seg-track\)/);
  const chosen = rule('.seg button[aria-pressed="true"]');
  assert.match(chosen, /background: var\(--seg-selected-bg\)/);
  assert.match(chosen, /color: var\(--seg-selected-fg\)/);
  assert.doesNotMatch(chosen, /var\(--card\)/);
  const chip = rule(".ckl button.on");
  assert.match(chip, /background: var\(--chip-chosen-bg\)/);
  assert.match(chip, /color: var\(--chip-chosen-fg\)/);
  assert.match(chip, /var\(--chip-chosen-edge\)/);
  assert.doesNotMatch(chip, /--tungsten/);
  assert.match(rule(".ckl button.on::before"), /2713/);
});
