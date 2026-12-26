import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import pl from "../../../translations/pl.json" with { type: "json" };
import { machines } from "./appliance-data.js";
import { deviceOf } from "./device-aspects.js";
import { media } from "./device-media.js";
import { openMachine } from "./appliance-sheet.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const look = (key, vars = {}) => { const s = key.split(".").reduce((o, k) => o?.[k], pl); return typeof s === "string" ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : key; };
const SONG = { media_title: "Glass Hours", media_artist: "The Meridian", volume_level: .16, source: "Radio" };
const SOUND = { bass: "number.b", treble: "number.t", loudness: "switch.l" };
const NUMBER = (v, more = {}) => st(v, { min: -10, max: 10, step: 1, ...more });
function ctxOf({ state = "playing", player = SONG, controls = SOUND, screen = { id: "wall" }, music = "media_player.sofa", more = {} } = {}) {
  const calls = [], went = [], opened = [];
  const states = { "sensor.appliances_sofa": st(state === "unavailable" ? "offline" : state, { component: "appliances", id: "sofa", kind: "speaker", order: 0, player: "media_player.sofa", controls, readings: {}, contact: true }),
    "media_player.sofa": st(state, player), "number.b": NUMBER(2), "number.t": NUMBER(0, { step: .5 }), "switch.l": st("on"), ...more };
  return { hass: { states, language: "pl", callService: async (d, s, data) => { calls.push([`${d}.${s}`, data]); } }, config: { screen, media: { player: music } }, lang: "pl", t: look, calls, went, opened, go: (r) => went.push(r), openSheet: (id) => opened.push(id),
    state: (id) => ({ available: id in states && !["unavailable", "unknown"].includes(states[id].state), value: states[id]?.state, attrs: states[id]?.attributes ?? {} }) };
}
function show(t, ctx) {
  const host = document.createElement("div"); document.body.append(host);
  let device = deviceOf(ctx, { machine: "sofa" });
  const handle = media.mount(host, ctx, () => device);
  t.after(() => { handle.destroy(); host.remove(); });
  const inner = host.querySelector(".dvp").shadowRoot;
  return { host, inner, handle, $: (s) => host.querySelector(s), $$: (s) => [...host.querySelectorAll(s)], text: () => `${inner.textContent} ${host.textContent}`.replace(/\s+/g, " "), put: (c) => { device = deviceOf(c, { machine: "sofa" }); handle.update(c); } };
}

test("only a speaker has it", () => {
  const ctx = ctxOf();
  assert.equal(media.there(ctx, deviceOf(ctx, { machine: "sofa" })), true);
  assert.equal(media.there(ctx, { machine: { ...machines(ctx)[0], kind: "washer", player: null } }), false);
  assert.deepEqual(media.entities(ctx, deviceOf(ctx, { machine: "sofa" })), ["media_player.sofa", "number.b", "number.t", "switch.l"]);
});
test("what plays, its buttons and the volume, without standby and calendar", (t) => {
  const ctx = ctxOf(), v = show(t, ctx);
  assert.match(v.text(), /Glass Hours.*The Meridian.*16/);
  assert.deepEqual([...v.inner.querySelectorAll("[data-do]")].map((b) => b.dataset.do), ["prev", "pause", "next", "quieter", "louder"]);
  v.inner.querySelector('[data-do="next"]').click();
  assert.deepEqual(ctx.calls, [["media_player.media_next_track", { entity_id: "media_player.sofa" }]]);
  v.put(ctxOf({ player: { ...SONG, volume_level: .3 } }));
  assert.match(v.inner.querySelector(".lv").textContent, /30/);
});
test("volume down and up work where the player takes a step or a level, as Home Assistant allows", (t) => {
  const can = (supported_features) => { const v = show(t, ctxOf({ player: { ...SONG, supported_features } })); return ["quieter", "louder"].map((k) => !v.inner.querySelector(`[data-do="${k}"]`).disabled); };
  assert.deepEqual([can(4), can(1024), can(1)], [[true, true], [true, true], [false, false]]);
});
test("paused, off and away", (t) => {
  assert.ok(show(t, ctxOf({ state: "paused" })).inner.querySelector('[data-do="play"]:not([disabled])'));
  for (const state of ["off", "unavailable"]) assert.equal(show(t, ctxOf({ state })).inner.querySelectorAll("[data-do]:not([disabled])").length, 0, state);
});
test("the sound unfolds: bass and treble by the entity's own step and limits, loudness on and off", (t) => {
  const ctx = ctxOf(), v = show(t, ctx), step = (role, dir) => v.$(`[data-sound="${role}"][data-step="${dir}"]`).click();
  assert.deepEqual([v.$$("[data-sound]").length, v.handle.open], [0, false]);
  v.$('[data-row="sound"]').click();
  assert.equal(v.handle.open, true);
  step("bass", 1); step("bass", 1); step("treble", -1); v.$('[data-sound="loudness"]').click();
  assert.deepEqual(ctx.calls, [["number.set_value", { entity_id: "number.b", value: 3 }], ["number.set_value", { entity_id: "number.b", value: 4 }], ["number.set_value", { entity_id: "number.t", value: -.5 }], ["switch.turn_off", { entity_id: "switch.l" }]]);
  v.put(ctxOf({ more: { "number.b": NUMBER(10), "number.t": st("unavailable") } }));
  assert.equal(v.$('[data-sound="bass"][data-step="1"]').disabled, true);
  assert.equal(v.$$('[data-sound="treble"]').every((b) => b.disabled), true);
});
test("no row for a sound nobody named; the page Music only for its own player", (t) => {
  assert.equal(show(t, ctxOf({ controls: {} })).$('[data-row="sound"]'), null);
  assert.equal(show(t, ctxOf({ music: "media_player.other" })).$('[data-row="music"]'), null);
  const ctx = ctxOf(), v = show(t, ctx);
  v.$('[data-row="music"]').click();
  assert.deepEqual(ctx.went, [{ page: "music" }]);
});
test("a screen that only shows: cover, title and volume to read, and the way to Music", (t) => {
  const v = show(t, ctxOf({ screen: { id: "wall", appliance_control: false } }));
  assert.match(v.text(), /Glass Hours.*16/);
  assert.deepEqual([v.inner.querySelectorAll("button, [role=slider]").length, v.$$("button").map((b) => b.dataset.row)], [0, ["music"]]);
});
test("a tap on a speaker opens its window, whichever page plays it", () => {
  const ctx = ctxOf();
  openMachine(ctx, "sofa");
  assert.deepEqual([ctx.went, ctx.opened], [[], ["appliance.sofa"]]);
});
