import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import * as lib from "./notices.js";
import * as ng from "../ng/core/notices.js";
const { loadStrings, clearStrings, whenStrings, stringsNow, attentionOf, ladder, canRestore, weatherPlace } = lib;

const HUB = "sensor.domosenso_notices", URL = "/local/domosenso/notices/<lang>.json";
const WITH_WEATHER = { "climate-air": { "notice.co2_high.title": "CO₂ is high in {room}" }, weather: { "notice.warning.title": "{event}" } };
const n = (id, attention, hub) => ({ notice: 1, id, kind: id.split("/")[0], class: "condition", attention, since: "2026-12-11T08:00:00+01:00",
  text: { title: id }, hub: hub === null ? undefined : { attention, hidden: false, hidden_until: null, acknowledged: false, stale: false, ...hub } });
const ctxOf = (notices, attrs = {}, state = "1") => ({ lang: "en", t: (k) => k, config: { notices: HUB, notices_strings: URL },
  hass: { states: { [HUB]: { state, attributes: { kinds_index: 3, notices, ...attrs } } } } });
const real = globalThis.fetch;
let file = WITH_WEATHER;
beforeEach(() => { clearStrings(); file = WITH_WEATHER; globalThis.fetch = async () => ({ ok: true, json: async () => file }); });
after(() => { globalThis.fetch = real; });
const load = () => loadStrings("/local/domosenso/notices/en.json", 3);

test("the NG module is the shared one", () => {
  assert.deepEqual(Object.keys(ng).sort(), Object.keys(lib).sort());
  assert.equal(ng.loadStrings, lib.loadStrings);
});
test("ladder splits the active part by the hub's attention, in the hub's order", async () => {
  await load();
  const ctx = ctxOf([n("demo-sensor.smoke/device:hall_detector", "alarm"), n("weather.warning", "interrupt"),
    n("climate-air.co2_high/room:living_room", "glance"), n("plants.dry/plant:fern", "glance", { attention: "silent" }),
    n("climate-air.co2_high/room:kitchen", "glance", { hidden: true })]);
  const keys = (items) => items.map((i) => i.key);
  const l = ladder(ctx);
  assert.deepEqual([keys(l.alarm), keys(l.banner), keys(l.pill)],
    [["demo-sensor.smoke/device:hall_detector"], ["weather.warning"], ["climate-air.co2_high/room:living_room"]]);
});
test("outside hub mode the ladder is empty", () => {
  assert.deepEqual(ladder(ctxOf([n("weather.warning", "interrupt")])), { alarm: [], banner: [], pill: [] });
});
test("a notice without hub or with an unknown attention is glance", async () => {
  await load();
  const ctx = ctxOf([n("weather.warning", "interrupt", null), n("weather.wind", "glance", { attention: "loud" }), { ...n("plants.dry/plant:fern", "glance"), actions: "open" }]);
  const l = ladder(ctx);
  assert.deepEqual([l.alarm.length, l.banner.map((i) => i.key), l.pill.map((i) => i.key)], [0, ["weather.warning"], ["weather.wind", "plants.dry/plant:fern"]]);
  assert.equal(attentionOf({ notice: null }), "glance");
});
test("canRestore reads the hub's responses", () => {
  assert.equal(canRestore(ctxOf([], { responses: ["dismiss", "restore"] })), true);
  assert.equal(canRestore(ctxOf([], { responses: ["dismiss"] })), false);
  assert.equal(canRestore(ctxOf([])), false);
  assert.equal(canRestore(ctxOf([], { responses: "restore" })), false);
});
test("weatherPlace: legacy without hub mode, beside without a weather entry, replaced with one", async () => {
  assert.equal(weatherPlace(ctxOf([])), "legacy");
  await load();
  assert.equal(weatherPlace(ctxOf([])), "replaced");
  assert.equal(weatherPlace(ctxOf([], {}, "unavailable")), "legacy");
  clearStrings(); file = { "climate-air": {} }; await load();
  assert.equal(weatherPlace(ctxOf([])), "beside");
});

const EN = "/local/domosenso/notices/en.json";
const tick = () => new Promise((r) => setTimeout(r, 0));

test("whenStrings: each waiting callback once when the load ends, nothing once it has loaded", async () => {
  let a = 0, b = 0;
  const fa = () => { a += 1; }, fb = () => { b += 1; };
  for (let i = 0; i < 50; i += 1) whenStrings(EN, 3, fa);
  whenStrings(EN, 3, fb);
  await tick();
  assert.deepEqual([a, b, stringsNow(EN, 3) != null], [1, 1, true]);
  whenStrings(EN, 3, fa);
  await tick();
  assert.equal(a, 1);
});
test("whenStrings: a failed load waits before it is asked again, until clearStrings", async () => {
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  let calls = 0;
  const done = () => { calls += 1; };
  whenStrings(EN, 3, done);
  await tick();
  assert.equal(calls, 1);
  whenStrings(EN, 3, done);
  await tick();
  assert.equal(calls, 1);
  clearStrings();
  globalThis.fetch = async () => ({ ok: true, json: async () => file });
  whenStrings(EN, 3, done);
  await tick();
  assert.deepEqual([calls, stringsNow(EN, 3) != null], [2, true]);
});

test("whenStrings: a callback that throws does not stop the others or reject the load", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  let b = 0;
  whenStrings(EN, 3, () => { throw new Error("boom"); });
  whenStrings(EN, 3, () => { b += 1; });
  const value = await loadStrings(EN, 3);
  assert.deepEqual([b, value, errors.mock.callCount()], [1, file, 1]);
});

test("hubOutage: the hub's entity there, unavailable or unknown", () => {
  assert.equal(lib.hubOutage(ctxOf([], {}, "unavailable")), true);
  assert.equal(lib.hubOutage(ctxOf([], {}, "unknown")), true);
  assert.equal(lib.hubOutage(ctxOf([], {}, "1")), false);
  assert.equal(lib.hubOutage({ config: { notices: HUB }, hass: { states: {} } }), false);
  assert.equal(lib.hubOutage({ config: {}, hass: { states: { [HUB]: { state: "unavailable" } } } }), false);
});
