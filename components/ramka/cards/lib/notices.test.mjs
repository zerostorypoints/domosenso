import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import * as lib from "./notices.js";
import * as ng from "../ng/core/notices.js";
const { loadStrings, clearStrings, whenStrings, stringsNow, attentionOf, ladder, canRestore, weatherPlace, centreParts } = lib;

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

test("ladder keeps the hub's order inside each level", async () => {
  await load();
  const ctx = ctxOf([n("plants.dry/plant:fern", "glance"), n("weather.warning", "interrupt"), n("climate-air.co2_high/room:kitchen", "glance"),
    n("demo-sensor.smoke/device:attic", "alarm"), n("climate-air.co2_high/room:hall", "interrupt"), n("demo-sensor.smoke/device:hall", "alarm")]);
  const keys = (items) => items.map((i) => i.key);
  const l = ladder(ctx);
  assert.deepEqual([keys(l.alarm), keys(l.banner), keys(l.pill)], [
    ["demo-sensor.smoke/device:attic", "demo-sensor.smoke/device:hall"],
    ["weather.warning", "climate-air.co2_high/room:hall"],
    ["plants.dry/plant:fern", "climate-air.co2_high/room:kitchen"]]);
});
test("ladder leaves out the kept legacy items the centre's active part ends with", async () => {
  await load();
  const ATT = "sensor.ramka_attention";
  const ctx = ctxOf([n("climate-air.co2_high/room:kitchen", "glance")]);
  ctx.config.attention = ATT;
  ctx.hass.states[ATT] = { state: "1", attributes: { items: [{ key: "charger", label_key: "ng.attention.charger", since: "2026-12-11T07:00:00+01:00" }] } };
  ctx.state = (id) => { const s = ctx.hass.states[id]; return s ? { state: s.state, attrs: s.attributes } : null; };
  assert.deepEqual(centreParts(ctx).active.map((i) => i.key), ["climate-air.co2_high/room:kitchen", "charger"]);
  assert.deepEqual(ladder(ctx).pill.map((i) => i.key), ["climate-air.co2_high/room:kitchen"]);
});
test("whenStrings without a version neither throws, fetches nor caches", async () => {
  let fetched = 0;
  globalThis.fetch = async () => { fetched += 1; return { ok: true, json: async () => file }; };
  let calls = 0;
  for (const version of [null, undefined]) assert.doesNotThrow(() => whenStrings(EN, version, () => { calls += 1; }));
  await tick();
  assert.deepEqual([fetched, calls, stringsNow(EN, undefined), stringsNow(EN, null)], [0, 0, null, null]);
  whenStrings(EN, 3, () => { calls += 1; });
  await tick();
  assert.deepEqual([fetched, calls], [1, 1]);
});

test("every kind the catalog declares has its own icon; the watchdog's are these", async () => {
  const { readFileSync, readdirSync, existsSync } = await import("node:fs");
  const root = new globalThis.URL("../../../", import.meta.url);
  const declared = readdirSync(root).flatMap((dir) => {
    const file = new globalThis.URL(`${dir}/notices.yaml`, root);
    return existsSync(file) ? [...readFileSync(file, "utf8").matchAll(/^\s*- id: ([a-z0-9_.-]+)\s*$/gm)].map((m) => m[1]) : [];
  });
  assert.ok(declared.includes("watchdog.silent") && declared.includes("plants.dry"), declared.join(" "));
  assert.deepEqual(declared.filter((kind) => !lib.KIND_ICONS[kind]), [], "kinds without an icon");
  assert.deepEqual(Object.keys(lib.KIND_ICONS).filter((kind) => !declared.includes(kind)), [], "icons of no declared kind");
  assert.deepEqual(Object.fromEntries(Object.entries(lib.KIND_ICONS).filter(([kind]) => kind.startsWith("watchdog."))), {
    "watchdog.silent": "mdi:timer-sand",
    "watchdog.unavailable": "mdi:lan-disconnect",
    "watchdog.battery_low": "mdi:battery-alert-variant-outline",
    "watchdog.watched": "mdi:shield-alert-outline",
  });
  await load();
  const items = centreParts(ctxOf([n("watchdog.battery_low/device:sensor.hall_battery", "glance")])).active;
  assert.equal(items[0].icon, "mdi:battery-alert-variant-outline");
});
// Found on a real dashboard: "sensor 10" stood before "sensor 2". Lines of one kind at the same level
// and severity read in natural order, in the card's language; the hub's order of everything else
// (part, level, severity, which kind stands where) is kept.
test("lines of one kind in natural order; the hub's order otherwise", async () => {
  await load();
  const titled = (id, title, attention = "glance", extra = {}) => ({ ...n(id, attention), text: { title }, severity: "warning", ...extra });
  const s10 = titled("watchdog.unavailable/sensor_10", "Sensor 10 is unavailable");
  const s2 = titled("watchdog.unavailable/sensor_2", "sensor 2 is unavailable");
  const s1 = titled("watchdog.unavailable/sensor_1", "Sensor 1 is unavailable");
  const loud = titled("watchdog.unavailable/sensor_9", "Sensor 9 is unavailable", "glance", { severity: "critical" });
  const co2 = titled("climate-air.co2_high/room:hall", "CO₂ is high in Hall");
  const q10 = titled("plants.dry/plant:10", "Plant 10", "silent"), q3 = titled("plants.dry/plant:3", "Plant 3", "silent");
  const { active, quiet } = centreParts(ctxOf([loud, s10, co2, s2, s1, q10, q3]));
  assert.deepEqual(active.map((i) => i.title),
    ["Sensor 9 is unavailable", "Sensor 1 is unavailable", "CO₂ is high in Hall", "sensor 2 is unavailable", "Sensor 10 is unavailable"]);
  assert.deepEqual(quiet.map((i) => i.title), ["Plant 3", "Plant 10"]);
  // Another level of the same kind keeps its place. The pill, the banner and the full screen show the
  // hub's first notice of their level: the ladder keeps the hub's order.
  const up = titled("watchdog.unavailable/sensor_0", "Sensor 0 is unavailable", "interrupt");
  assert.deepEqual(ladder(ctxOf([up, s10, s2])).pill.map((i) => i.title), ["Sensor 10 is unavailable", "sensor 2 is unavailable"]);
  assert.equal(centreParts(ctxOf([up, s10, s2])).active[0].title, "Sensor 0 is unavailable");
});
test("the natural order builds its collator once per language", async (t) => {
  await load();
  const Real = Intl.Collator;
  let made = 0;
  function Counting(...a) { made += 1; return new Real(...a); }
  Intl.Collator = Counting;
  t.after(() => { Intl.Collator = Real; });
  const two = [{ ...n("plants.dry/plant:10", "glance"), text: { title: "Plant 10" } }, { ...n("plants.dry/plant:2", "glance"), text: { title: "Plant 2" } }];
  // A language no other test uses, with the English strings file.
  const base = ctxOf(two);
  const ctx = { ...base, lang: "xx-test", config: { ...base.config, notices_strings: "/local/domosenso/notices/en.json" } };
  for (let i = 0; i < 3; i += 1) assert.deepEqual(centreParts(ctx).active.map((i) => i.title), ["Plant 2", "Plant 10"]);
  assert.equal(made, 1);
});
