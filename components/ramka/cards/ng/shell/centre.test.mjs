// The notice centre (SPEC-078, "The centre's rules"): the `attn` sheet in hub mode, and the
// `warnings` sheet the weather notices open.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { loadStrings, clearStrings, hubItems } from "../core/notices.js";
import { sheetOf, SHEET_CSS } from "./sheets.js";
import { icon, mdiIcon } from "./icons.js";
import { pillHtml } from "./pill.js";
import { whenText, PRESS_MS, CENTRE_CSS } from "./centre.js";
import "../widgets/warnings-sheet.js";
import { NOTICES, NOTICES_INDEX } from "../testing/fixture-hass.mjs";
import EN from "../testing/fixture-notices.en.json" with { type: "json" };

const URL_EN = "/local/domosenso/notices/en.json";
const CONFIG = { attention: "sensor.r_attention", notices: "sensor.domosenso_notices", notices_respond: "script.domosenso_notice_respond",
  notices_strings: "/local/domosenso/notices/<lang>.json", screen: { id: "wall" } };
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const LEGACY = [{ key: "weather", icon: "mdi:weather-windy", label_key: "ng.attention.wind", vars: {}, page: null, sheet: "warnings", since: "2026-12-06T18:00:00Z" }];

const real = globalThis.fetch;
beforeEach(async () => {
  clearStrings();
  globalThis.fetch = async () => ({ ok: true, json: async () => EN });
  await loadStrings(URL_EN, NOTICES_INDEX);
});
after(() => { globalThis.fetch = real; clearStrings(); });

function hassOf(notices = NOTICES, { calls = [], callService, hub = true, over = {} } = {}) {
  const states = { "sensor.r_attention": st(LEGACY.length, { items: LEGACY }), ...over };
  if (hub) states["sensor.domosenso_notices"] = st(notices.length, { component: "notices", notices, dropped: [], kinds_index: NOTICES_INDEX });
  return { language: "en", states, callService: callService ?? ((d, s, data) => { calls.push([d, s, data]); return Promise.resolve(); }) };
}
const ctxOf = (hass, config = CONFIG) => makeContext({ hass, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });
function mount(id, ctx) {
  const host = document.createElement("div");
  document.body.append(host);
  const handle = sheetOf(id).mount(host, ctx);
  return { host, handle };
}
const lineOf = (host, id) => host.querySelector(`.wl[data-key="${id}"]`);
const texts = (els) => [...els].map((e) => e.textContent.trim());
const CO2 = "climate-air.co2_high/room:living_room";
const WIND = "weather.wind";
const PLANT = "plants.dry/plant:monstera";
const DOOR = "ramka.contact_open/device:terrace_door";
const DISH = "ramka.dishwasher_rinse_aid/device:dishwasher";

test("the centre lists active, quiet and hidden parts with their titles; an empty part has no title", () => {
  const ctx = ctxOf(hassOf());
  const { host } = mount("attn", ctx);
  assert.equal(sheetOf("attn").title(ctx), "Notices");
  assert.deepEqual(texts(host.querySelectorAll(".pt")), ["Needs attention", "Quiet", "Hidden"]);
  const part = (p) => [...host.querySelectorAll(`[data-part="${p}"] .wl`)].map((l) => l.dataset.key);
  assert.deepEqual(part("active"), [CO2, WIND]);
  assert.deepEqual(part("quiet"), [DISH]);
  assert.deepEqual(part("hidden"), [PLANT, DOOR]);
  // A line: the chip with its icon, the title (the full one; the short is the pill's), the body
  // under it, the time it started.
  const co2 = lineOf(host, CO2);
  assert.equal(co2.querySelector("b").textContent, "CO₂ is high in Living room");
  assert.match(co2.querySelector(".bd").textContent, /Living room: 1240 ppm CO₂/);
  assert.ok(co2.querySelector(".tm").textContent.includes(whenText(ctx, NOTICES[0].since)));
  // Only the active part's chips are in the alert colour.
  assert.ok(!co2.classList.contains("q"));
  assert.ok(lineOf(host, DISH).classList.contains("q"));
  assert.ok(lineOf(host, PLANT).classList.contains("q"));

  const quietOnly = mount("attn", ctxOf(hassOf(NOTICES.filter((n) => n.hub.attention === "silent")))).host;
  assert.deepEqual(texts(quietOnly.querySelectorAll(".pt")), ["Quiet"]);
});

test("a condition offers Later and Dismiss; a tap calls respond with snooze / dismiss", async () => {
  const calls = [];
  let hass = hassOf(NOTICES, { calls });
  const { host, handle } = mount("attn", ctxOf(hass));
  assert.deepEqual(texts(lineOf(host, CO2).querySelectorAll("[data-respond]")), ["Later", "Dismiss"]);
  assert.ok(lineOf(host, DISH).querySelector('[data-respond="dismiss"]'), "a quiet condition too");
  lineOf(host, CO2).querySelector('[data-respond="snooze"]').click();
  assert.deepEqual(calls, [["script", "domosenso_notice_respond", { id: CO2, response: "snooze", revision: 1, surface: "wall" }]]);
  // Pressed at once: the line's buttons wait for the hub.
  assert.ok([...lineOf(host, CO2).querySelectorAll("[data-respond]")].every((b) => b.disabled));
  assert.ok(!lineOf(host, WIND).querySelector("[data-respond]").disabled, "other lines stay");
  handle.update(ctxOf(hass));                                 // the same hub state: still waiting
  assert.ok(lineOf(host, CO2).querySelector("[data-respond]").disabled);
  // Another change of the hub's entity (the minute's re-render, another notice): still waiting.
  const withHub = (notices) => ({ ...hass, states: { ...hass.states, "sensor.domosenso_notices": st(notices.length, { ...hass.states["sensor.domosenso_notices"].attributes, notices }) } });
  hass = withHub(NOTICES.map((n) => (n.id === WIND ? { ...n, hub: { ...n.hub, stale: false } } : n)));
  handle.update(ctxOf(hass));
  assert.ok(lineOf(host, CO2).querySelector("[data-respond]").disabled, "not released by another notice's change");
  lineOf(host, CO2).querySelector('[data-respond="dismiss"]').click();
  assert.equal(calls.length, 1, "no second call while it waits");
  // Its own hub block changed: live again.
  hass = withHub(NOTICES.map((n) => (n.id === CO2 ? { ...n, hub: { ...n.hub, acknowledged: true } } : n)));
  handle.update(ctxOf(hass));
  assert.ok(!lineOf(host, CO2).querySelector("[data-respond]").disabled);
  lineOf(host, WIND).querySelector('[data-respond="dismiss"]').click();
  assert.equal(calls[1][2].response, "dismiss");
  assert.equal(calls[1][2].id, WIND);
  hass = withHub(NOTICES.filter((n) => n.id !== WIND));          // the notice left the list: released
  handle.update(ctxOf(hass));
  hass = withHub(NOTICES);
  handle.update(ctxOf(hass));
  assert.ok(!lineOf(host, WIND).querySelector("[data-respond]").disabled);

  // A rejected call: the buttons come back.
  let fail;
  const rejecting = hassOf(NOTICES, { callService: () => new Promise((_, r) => { fail = r; }) });
  const other = mount("attn", ctxOf(rejecting)).host;
  lineOf(other, CO2).querySelector('[data-respond="dismiss"]').click();
  assert.ok(lineOf(other, CO2).querySelector("[data-respond]").disabled);
  fail(new Error("no"));
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(!lineOf(other, CO2).querySelector("[data-respond]").disabled);

  // Another class: no responses.
  const event = NOTICES.map((n) => (n.id === CO2 ? { ...n, class: "event" } : n));
  assert.equal(lineOf(mount("attn", ctxOf(hassOf(event))).host, CO2).querySelector("[data-respond]"), null);
});

test("a tapped line comes back after 30 s when the hub never shows the response", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const { host } = mount("attn", ctxOf(hassOf(NOTICES, { calls })));
  lineOf(host, CO2).querySelector('[data-respond="snooze"]').click();
  assert.ok(lineOf(host, CO2).querySelector("[data-respond]").disabled);
  t.mock.timers.tick(PRESS_MS - 1);
  assert.ok(lineOf(host, CO2).querySelector("[data-respond]").disabled);
  t.mock.timers.tick(1);
  assert.ok(!lineOf(host, CO2).querySelector("[data-respond]").disabled);
  assert.equal(PRESS_MS, 30000);
});

test("a hidden line shows until when, and no buttons", () => {
  const ctx = ctxOf(hassOf());
  const { host } = mount("attn", ctx);
  assert.equal(host.querySelectorAll('[data-part="hidden"] button').length, 0);
  const plant = NOTICES.find((n) => n.id === PLANT);
  assert.ok(lineOf(host, PLANT).textContent.includes(`until ${whenText(ctx, plant.hub.hidden_until)}`));
  assert.ok(lineOf(host, DOOR).textContent.includes("Hidden until it ends"));
});

test("a stale notice is marked", () => {
  const { host } = mount("attn", ctxOf(hassOf()));
  assert.equal(lineOf(host, WIND).querySelector(".stale")?.textContent, "data out of date");
  assert.equal(lineOf(host, CO2).querySelector(".stale"), null);
});

test("in legacy mode the centre has no response buttons", () => {
  const ctx = ctxOf(hassOf(NOTICES, { hub: false }));
  const { host } = mount("attn", ctx);
  assert.equal(sheetOf("attn").title(ctx), "Needs attention");
  assert.equal(host.querySelectorAll("[data-respond]").length, 0);
  assert.deepEqual(texts(host.querySelectorAll(".wl b")), ["Wind warning"]);
});

test("everything from Home Assistant is escaped: label, body, icon, a warning's text", () => {
  const evil = `<img src=x onerror="alert(1)">"`;
  const notices = NOTICES.map((n) => (n.id === CO2 ? { ...n, icon: `"><img src=x onerror=alert(2)>`, text: { ...n.text, vars: { room: evil, value: 1, limit: 2 } } } : n));
  const ctx = ctxOf(hassOf(notices));
  const { host } = mount("attn", ctx);
  assert.equal(host.querySelector("img"), null);
  assert.ok(lineOf(host, CO2).querySelector("b").textContent.includes(evil));
  assert.ok(lineOf(host, CO2).querySelector(".bd").textContent.includes(evil));
  const pill = document.createElement("div");
  pill.innerHTML = pillHtml(ctx, hubItems(ctx));
  assert.equal(pill.querySelector("img"), null);
  const one = document.createElement("div");
  one.innerHTML = pillHtml(ctx, hubItems(ctx).slice(0, 1));
  assert.equal(one.querySelector("img"), null);
  assert.ok(one.querySelector(".attn").getAttribute("title").includes(evil));

  const w = mount("warnings", ctxOf(hassOf(NOTICES, { over: { "sensor.weather_warnings": st("1", { warnings: [{ type: "other", level: "red", event: evil }] }) } }))).host;
  assert.equal(w.querySelector("img"), null);
  assert.ok(w.textContent.includes(evil));
});

test("the warnings sheet lists every warning with its level's colour and end", () => {
  const soon = new Date(Date.now() + 2 * 3600e3).toISOString();
  const warnings = [
    { type: "thunderstorm", level: "orange", severity: "severe", event: "Thunderstorm", expires: soon },
    { type: "rain", level: "yellow", severity: "moderate", event: "Heavy rain", expires: null },
  ];
  const over = { "sensor.weather_warnings": st("2", { warnings }), "sensor.weather_wind_level": st("gale", { speed: 64, gust: 90, direction: "SW" }) };
  const ctx = ctxOf(hassOf(NOTICES, { over }));
  const sheet = sheetOf("warnings");
  assert.equal(sheet.title(ctx), "Weather warnings");
  const { host, handle } = mount("warnings", ctx);
  const lines = [...host.querySelectorAll(".wl")];
  assert.equal(lines.length, 3);
  assert.equal(lines[0].dataset.kind, "wind", "the wind line first");
  assert.match(lines[0].querySelector("b").textContent, /^Gale/);
  assert.equal(lines[1].querySelector("b").textContent, "Thunderstorm");
  assert.match(lines[1].querySelector(".chip").getAttribute("style"), /--c: #ffa94d/i);
  assert.match(lines[2].querySelector(".chip").getAttribute("style"), /--c: #f5c542/i);
  assert.match(lines[1].querySelector(".tm").textContent, /^until (\S+ )?\d\d:\d\d$/);
  assert.equal(lines[2].querySelector(".tm"), null, "no end, no line for it");
  assert.deepEqual(handle.entities.sort(), ["sensor.weather_warnings", "sensor.weather_wind_level"]);
  // A breezy wind has no line; legacy mode (no hub) still lists the warnings.
  const calm = mount("warnings", ctxOf(hassOf(NOTICES, { hub: false, over: { ...over, "sensor.weather_wind_level": st("breezy", { speed: 20 }) } }))).host;
  assert.deepEqual([...calm.querySelectorAll(".wl b")].map((b) => b.textContent), ["Thunderstorm", "Heavy rain"]);
});

test("a sheet's buttons are at least the touch size; the icons of a plant notice and the weather warnings are drawn", () => {
  // .btn was 43 px tall (its padding and type) under --h-ctl, 44 (the browser scenes centre-*). The
  // rule is the centre's and the warnings sheet's only: the shared .btn (the Status page's sheets, its
  // power range and meter chips) keeps no min-height, as before.
  const btn = SHEET_CSS.match(/(^|\})\s*\.btn\s*\{([^}]*)\}/m)?.[2] ?? "";
  assert.doesNotMatch(btn, /min-height/);
  const scoped = CENTRE_CSS.match(/([^{}]*)\{\s*min-height:\s*var\(--h-ctl\);\s*\}/)?.[1].replace(/\/\*[\s\S]*?\*\//g, "").trim();
  assert.equal(scoped, '.sheet[data-sheet="attn"] .btn, .sheet[data-sheet="warnings"] .btn');
  assert.equal([...SHEET_CSS.matchAll(/min-height:\s*var\(--h-ctl\)/g)].length, 1);
  // These fell back to the alert triangle (the scenes centre-hub-* and warnings-sheet-hub-*).
  for (const [mdi, name] of [["mdi:watering-can", "plants"], ["mdi:flower", "plants"], ["mdi:weather-pouring", "rain"], ["mdi:weather-lightning", "bolt"],
    ["mdi:weather-fog", "fog"], ["mdi:snowflake-alert", "snow"], ["mdi:thermometer-high", "climate"]]) assert.equal(mdiIcon(mdi), icon(name), mdi);
  assert.equal(mdiIcon("mdi:door-open"), icon("alert"));
});

test("the centre's card is marked `more` while it can scroll further down, and not at the end", () => {
  const card = document.createElement("div");
  card.className = "card";
  const host = document.createElement("div");
  card.append(host);
  document.body.append(card);
  const box = { scrollTop: 0, clientHeight: 600, scrollHeight: 900 };
  for (const k of Object.keys(box)) Object.defineProperty(card, k, { configurable: true, get: () => box[k] });
  const handle = sheetOf("attn").mount(host, ctxOf(hassOf()));
  assert.ok(card.classList.contains("more"));
  box.scrollTop = 300;
  card.dispatchEvent(new Event("scroll"));
  assert.ok(!card.classList.contains("more"));
  box.scrollHeight = 600; box.scrollTop = 0;
  handle.update(ctxOf(hassOf()));
  assert.ok(!card.classList.contains("more"));
  handle.destroy();
  card.remove();
});
