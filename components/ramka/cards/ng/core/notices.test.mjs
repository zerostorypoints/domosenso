import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "./context.js";
import { loadStrings, stringsNow, stringsUrl, hubMode, textOf, hubItems, centreParts, respond, clearStrings, coveredFamilies, legacyFamily } from "./notices.js";

const URL_TEMPLATE = "/local/domosenso/notices/<lang>.json";
const EN = {
  "climate-air": { "notice.co2_high.title": "CO₂ is high in {room}", "notice.co2_high.short": "{room} CO₂ {value}", "notice.co2_high.body": "{room}: {value} ppm, limit {limit}." },
  plants: { "notice.dry.title": "{plant} needs water", "notice.co2_high.title": "not the plants' key" },
  ramka: { "notice.charger.title": "Tablet not charging", "notice.charger.short": "", "notice.charger.body": "Battery {battery} %." },
};
const PL = {
  "climate-air": { "notice.co2_high.title": "Wysokie CO₂: {room}", "notice.co2_high.short": "{room} CO₂ {value}" },
  plants: { "notice.dry.title": "{plant} potrzebuje wody", "notice.co2_high.title": "nie ten klucz" },
};
const FILES = { "/local/domosenso/notices/en.json": EN, "/local/domosenso/notices/pl.json": PL };

const real = globalThis.fetch;
let fetched = [];
let failing = false;
beforeEach(() => {
  clearStrings();
  fetched = [];
  failing = false;
  globalThis.fetch = async (u) => {
    const path = String(u).split("?")[0];
    fetched.push(String(u));
    if (failing || !FILES[path]) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, json: async () => FILES[path] };
  };
});
after(() => { globalThis.fetch = real; });

const hub = (o = {}) => ({ attention: "glance", hidden: false, hidden_until: null, acknowledged: false, stale: false, ...o });
const notice = (id, o = {}) => {
  const kind = id.split("/")[0];
  const name = kind.split(".")[1];
  return {
    notice: 1, id, kind, class: "condition", status: "active", revision: 1, since: "2026-12-06T19:00:00+00:00", updated: "2026-12-06T20:00:00+00:00",
    severity: "warning", attention: "glance", certainty: "observed", subject: { type: "room", id: "living_room" },
    text: { title_key: `notice.${name}.title`, body_key: `notice.${name}.body`, short_key: `notice.${name}.short`, vars: {} },
    actions: [{ id: "open", type: "open", page: "air" }], hub: hub(), ...o,
  };
};
const CO2 = notice("climate-air.co2_high/room:living_room", { text: { title_key: "notice.co2_high.title", body_key: "notice.co2_high.body", short_key: "notice.co2_high.short", vars: { room: "Living room", value: 1240, limit: 1200 } } });
const DRY = notice("plants.dry/plant:monstera", { severity: "info", actions: [{ id: "open", type: "open", page: "plants" }], text: { title_key: "notice.dry.title", body_key: "notice.dry.body", vars: { plant: "Monstera" } } });

const ctxOf = (notices, { lang = "en", index = 7, state = String(notices.length), config = {}, calls, items = [] } = {}) => makeContext({
  hass: {
    language: lang,
    states: {
      "sensor.office_co2": {state:"1240", attributes:{}},
      "sensor.domosenso_notices": { state, attributes: { component: "notices", notices, dropped: [], kinds_index: index } },
      "sensor.r_attention": { state: String(items.length), attributes: { items } },
    },
    callService: (d, s, data) => { calls?.push([d, s, data]); return Promise.resolve(); },
  },
  config: { rooms: [{id:"office", co2:"sensor.office_co2"}], attention: "sensor.r_attention", notices: "sensor.domosenso_notices", notices_respond: "script.domosenso_notice_respond",
    notices_strings: URL_TEMPLATE, screen: { id: "wall" }, ...config },
  navigate() {}, openSheet() {}, size: { w: 1180, h: 820 },
});
const ready = async (ctx) => { await loadStrings(stringsUrl(ctx), ctx.hass.states["sensor.domosenso_notices"].attributes.kinds_index); return ctx; };

test("hub mode needs the entity, a numeric index and the strings", async () => {
  const ctx = ctxOf([CO2]);
  assert.equal(hubMode(ctx), false, "strings not loaded yet");
  await ready(ctx);
  assert.equal(hubMode(ctx), true);
  assert.equal(hubMode(ctxOf([CO2], { index: "unavailable" })), false, "index not a number");
  assert.equal(hubMode(ctxOf([CO2], { index: null })), false, "no index");
  assert.equal(hubMode(ctxOf([CO2], { config: { notices: undefined } })), false, "no notices key: a home without the hub");
  const gone = ctxOf([CO2]);
  delete gone.hass.states["sensor.domosenso_notices"];
  assert.equal(hubMode(gone), false, "no state for the entity");
});

test("the hub entity unavailable or unknown: legacy mode", async () => {
  await ready(ctxOf([CO2]));
  for (const state of ["unavailable", "unknown"]) assert.equal(hubMode(ctxOf([CO2], { state })), false, state);
});

test("the index as text that reads as a number counts (Home Assistant may leave an attribute a string)", async () => {
  const ctx = ctxOf([CO2], { index: "7" });
  await ready(ctx);
  assert.equal(hubMode(ctx), true);
});

test("falls back when the strings are missing", async () => {
  const ctx = ctxOf([CO2], { lang: "de" });            // no de.json on the server
  assert.equal(await loadStrings(stringsUrl(ctx), 7), null);
  assert.equal(hubMode(ctx), false);
  assert.deepEqual(hubItems(ctx), []);
});

test("the strings path: <lang> is the card's language", () => {
  assert.equal(stringsUrl(ctxOf([], { lang: "pl" })), "/local/domosenso/notices/pl.json");
  assert.equal(stringsUrl(ctxOf([], { lang: "fr" })), "/local/domosenso/notices/en.json", "a language the card lacks is en, as its chrome");
  assert.equal(stringsUrl(ctxOf([], { config: { notices_strings: undefined } })), null);
});

test("resolves keys within the kind's component", async () => {
  const en = await loadStrings("/local/domosenso/notices/en.json", 7);
  const pl = await loadStrings("/local/domosenso/notices/pl.json", 7);
  assert.equal(textOf(en, CO2, "title"), "CO₂ is high in Living room");
  assert.equal(textOf(pl, CO2, "title"), "Wysokie CO₂: Living room");
  const plantCo2 = { ...CO2, id: "plants.co2_high", kind: "plants.co2_high" };
  assert.equal(textOf(en, plantCo2, "title"), "not the plants' key");
  assert.equal(textOf(pl, plantCo2, "title"), "nie ten klucz");
  assert.equal(textOf(en, DRY, "title"), "Monstera needs water");
});

test("fills the vars and falls back from short to title", async () => {
  const en = await loadStrings("/local/domosenso/notices/en.json", 7);
  assert.equal(textOf(en, CO2, "short"), "Living room CO₂ 1240");
  assert.equal(textOf(en, CO2, "body"), "Living room: 1240 ppm, limit 1200.");
  assert.equal(textOf(en, DRY, "short"), "Monstera needs water", "no short_key: the title");
  const charger = notice("ramka.charger/device:tablet", { text: { title_key: "notice.charger.title", short_key: "notice.charger.short", body_key: "notice.charger.body", vars: { battery: 14 } } });
  assert.equal(textOf(en, charger, "short"), "Tablet not charging", "an empty short: the title");
  assert.equal(textOf(en, { ...DRY, text: { title_key: "notice.dry.missing" } }, "title"), "", "a missing key gives empty");
  assert.equal(textOf(null, CO2, "title"), "");
});

test("a {name} the vars lack is left empty, never printed raw", async () => {
  const en = await loadStrings("/local/domosenso/notices/en.json", 7);
  const bare = { ...CO2, text: { ...CO2.text, vars: { value: 900 } } };
  assert.equal(textOf(en, bare, "short"), " CO₂ 900");
  assert.equal(textOf(en, { ...CO2, text: { title_key: "notice.co2_high.title" } }, "title"), "CO₂ is high in ");
  assert.doesNotMatch(textOf(en, bare, "body"), /\{\w+\}/);
});

test("the pill's items are the notices not hidden and at least glance, in the hub's order", async () => {
  const quiet = notice("climate-air.co2_high/room:bedroom", { hub: hub({ attention: "silent" }) });
  const loud = notice("ramka.charger/device:tablet", { actions: [{ id: "open", type: "open", page: "status" }], hub: hub({ attention: "interrupt" }) });
  const ctx = await ready(ctxOf([loud, quiet, CO2, DRY]));
  const items = hubItems(ctx);
  assert.deepEqual(items.map((i) => i.key), [loud.id, CO2.id, DRY.id]);
  const [, co2] = items;
  assert.deepEqual({ ...co2, notice: undefined }, {
    key: CO2.id, icon: "mdi:molecule-co2", label: "Living room CO₂ 1240", title: "CO₂ is high in Living room", body: "Living room: 1240 ppm, limit 1200.", reasons: [],
    page: "air", sheet: undefined, since: CO2.since, stale: false, until: null, cls: "condition", notice: undefined,
  });
  assert.equal(co2.notice, CO2);
});

test("a hidden notice is listed apart and not counted", async () => {
  const snoozed = notice("plants.dry/plant:ficus", { hub: hub({ hidden: true, hidden_until: "2026-12-06T21:30:00+00:00" }) });
  const dismissed = notice("plants.dry/plant:basil", { hub: hub({ hidden: true }) });
  const ctx = await ready(ctxOf([CO2, snoozed, dismissed]));
  assert.deepEqual(hubItems(ctx).map((i) => i.key), [CO2.id]);
  const { active, quiet, hidden } = centreParts(ctx);
  assert.deepEqual(active.map((i) => i.key), [CO2.id]);
  assert.deepEqual(quiet, []);
  assert.deepEqual(hidden.map((i) => [i.key, i.until]), [[snoozed.id, "2026-12-06T21:30:00+00:00"], [dismissed.id, null]]);
});

test("a silent notice is quiet", async () => {
  const silent = notice("climate-air.co2_high/room:bedroom", { hub: hub({ attention: "silent" }) });
  const ctx = await ready(ctxOf([silent]));
  assert.deepEqual(hubItems(ctx), []);
  const parts = centreParts(ctx);
  assert.deepEqual(parts.quiet.map((i) => i.key), [silent.id]);
  assert.deepEqual(parts.active, []);
  assert.deepEqual(parts.hidden, []);
});

test("a stale notice is marked", async () => {
  const ctx = await ready(ctxOf([notice("plants.dry/plant:monstera", { hub: hub({ stale: true }) })]));
  assert.equal(hubItems(ctx)[0].stale, true);
});

test("legacy mode: no hub items, empty parts", () => {
  const ctx = ctxOf([CO2]);
  assert.deepEqual(hubItems(ctx), []);
  assert.deepEqual(centreParts(ctx), { active: [], quiet: [], hidden: [] });
});

test("a notice without an open action: page and sheet undefined, no throw", async () => {
  const none = notice("ramka.charger/device:tablet", { actions: undefined });
  const act = notice("ramka.dishwasher_rinse_aid/device:dishwasher", { actions: [{ id: "run", type: "act", action: "ramka.x", run: "script.x" }] });
  const sheet = notice("weather.wind", { actions: [{ id: "open", type: "open", page: "climate", sheet: "warnings" }] });
  const ctx = await ready(ctxOf([none, act, sheet]));
  const items = hubItems(ctx);
  assert.deepEqual(items.map((i) => [i.page, i.sheet]), [[undefined, undefined], [undefined, undefined], ["climate", "warnings"]]);
});

test("a notice whose component has no strings is still listed, its label its kind id (never empty)", async () => {
  const other = notice("timers.done/device:oven", { text: { title_key: "notice.done.title", body_key: "notice.done.body" } });
  const ctx = await ready(ctxOf([other]));
  const [item] = hubItems(ctx);
  assert.equal(item.key, other.id);
  assert.equal(item.label, "timers.done");
  assert.equal(item.body, "");
  const titled = notice("timers.done/device:oven", { text: { title_key: "notice.done.title", title: "Oven done" } });
  assert.equal(hubItems(await ready(ctxOf([titled])))[0].label, "Oven done", "its literal title before the kind id");
});

test("malformed entries are skipped; a notices attribute that is no list gives nothing", async () => {
  const ctx = await ready(ctxOf([null, "x", { kind: "plants.dry" }, CO2]));
  assert.deepEqual(hubItems(ctx).map((i) => i.key), [CO2.id]);
  const bad = ctxOf([]);
  bad.hass.states["sensor.domosenso_notices"].attributes.notices = "nope";
  assert.deepEqual(centreParts(bad), { active: [], quiet: [], hidden: [] });
});

test("the icon: the notice's own, else the kind's, else by severity", async () => {
  const own = notice("plants.dry/plant:monstera", { icon: "mdi:sprout" });
  const crit = notice("other.thing", { severity: "critical" });
  const info = notice("other.info", { severity: "info" });
  const ctx = await ready(ctxOf([own, DRY, crit, info]));
  assert.deepEqual(hubItems(ctx).map((i) => i.icon), ["mdi:sprout", "mdi:watering-can", "mdi:alert", "mdi:information-outline"]);
});

test("respond sends id, response, revision and the screen as surface", async () => {
  const calls = [];
  const ctx = await ready(ctxOf([CO2], { calls }));
  const [item] = hubItems(ctx);
  await respond(ctx, item, "snooze");
  const repeating = { ...item, notice: { ...CO2, occurrence: "2026-12-06", revision: 3 } };
  await respond(ctx, repeating, "dismiss");
  assert.deepEqual(calls, [
    ["script", "domosenso_notice_respond", { id: CO2.id, response: "snooze", revision: 1, surface: "wall" }],
    ["script", "domosenso_notice_respond", { id: CO2.id, response: "dismiss", occurrence: "2026-12-06", revision: 3, surface: "wall" }],
  ]);
});

test("respond without the script key sends nothing", async () => {
  const calls = [];
  const ctx = await ready(ctxOf([CO2], { calls, config: { notices_respond: undefined } }));
  await respond(ctx, hubItems(ctx)[0], "dismiss");
  assert.deepEqual(calls, []);
});

test("a new index version fetches the strings again; a failed fetch gives null", async () => {
  const url = "/local/domosenso/notices/en.json";
  const [a, b] = await Promise.all([loadStrings(url, 7), loadStrings(url, 7)]);
  assert.equal(a, b);
  assert.equal(fetched.length, 1, "once per (url, version)");
  assert.equal(stringsNow(url, 7), a);
  assert.equal(stringsNow(url, 8), null);
  failing = true;
  assert.equal(await loadStrings(url, 8), null);
  assert.equal(fetched.length, 2);
  assert.equal(stringsNow(url, 8), a, "a failed newer load keeps the last loaded strings");
  assert.equal(stringsNow("/local/domosenso/notices/pl.json", 8), null, "a URL never loaded: none");
  assert.equal(await loadStrings(url, 8), null, "a failure is not fetched again at once");
  assert.equal(fetched.length, 2);
  failing = false;
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 61000;              // a failure is tried again after a minute
    assert.deepEqual(await loadStrings(url, 8), EN);
  } finally { Date.now = realNow; }
  assert.equal(fetched.length, 3);
  assert.notEqual(fetched[0], fetched[1], "the version is in the address, past any cache");
});

test("a strings file that is not an object is a failure", async () => {
  FILES["/local/domosenso/notices/xx.json"] = ["no"];
  try { assert.equal(await loadStrings("/local/domosenso/notices/xx.json", 1), null); }
  finally { delete FILES["/local/domosenso/notices/xx.json"]; }
  globalThis.fetch = async () => { throw new Error("offline"); };
  assert.equal(await loadStrings("/local/domosenso/notices/en.json", 9), null);
});

test("the demo fixture: the rendered config's keys, the hub's notices and the catalog's strings", async () => {
  const { readFile } = await import("node:fs/promises");
  const { makeHass, NOTICES } = await import("../testing/fixture-hass.mjs");
  const config = JSON.parse(await readFile(new URL("../testing/fixture-config.json", import.meta.url), "utf-8"));
  assert.equal(config.notices, "sensor.domosenso_notices");
  assert.equal(config.notices_respond, "script.domosenso_notice_respond");
  assert.equal(config.notices_strings, URL_TEMPLATE);
  for (const lang of ["en", "pl"]) {
    FILES[`/local/domosenso/notices/${lang}.json`] = JSON.parse(await readFile(new URL(`../testing/fixture-notices.${lang}.json`, import.meta.url), "utf-8"));
  }
  try {
    const hass = { ...makeHass(config, { ui: "ng", page: "home", placement: "left", theme: "dark" }), language: "pl" };
    const ctx = makeContext({ hass, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });
    await loadStrings(stringsUrl(ctx), 7);
    assert.equal(hubMode(ctx), true);
    const { active, quiet, hidden } = centreParts(ctx);
    assert.deepEqual(active.map((i) => [i.key, i.label, i.stale]), [
      ["climate-air.co2_high/room:living_room", "Living room CO₂ 1240", false],
      ["weather.wind", "Wiatr 64 km/h", true]]);
    assert.deepEqual(quiet.map((i) => i.key), ["ramka.dishwasher_rinse_aid/device:dishwasher"]);
    assert.deepEqual(hidden.map((i) => [i.key, i.until != null]), [["plants.dry/plant:monstera", true], ["ramka.contact_open/device:terrace_door", false]]);
    assert.equal(active.length + quiet.length + hidden.length, NOTICES.length);
    const none = { ...makeHass(config, { ui: "ng", page: "home", placement: "left", theme: "dark", notices: "none" }), language: "pl" };
    assert.equal(hubMode(makeContext({ hass: none, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } })), false);
  } finally {
    FILES["/local/domosenso/notices/en.json"] = EN;
    FILES["/local/domosenso/notices/pl.json"] = PL;
  }
});

test("while a newer index's strings load, the last loaded strings stay in use; a URL never loaded is legacy", async () => {
  const url = "/local/domosenso/notices/en.json";
  const v7 = await loadStrings(url, 7);
  let release;
  const NEXT = { ...EN, ramka: { ...EN.ramka, "notice.charger.title": "Tablet off its charger" } };
  globalThis.fetch = (u) => { fetched.push(String(u)); return new Promise((r) => { release = () => r({ ok: true, json: async () => NEXT }); }); };
  const pending = loadStrings(url, 8);
  assert.equal(stringsNow(url, 8), v7, "the last loaded strings while 8 loads");
  assert.equal(hubMode(ctxOf([CO2], { index: 8 })), true, "no flicker to legacy while 8 loads");
  release();
  assert.deepEqual(await pending, NEXT);
  assert.equal(stringsNow(url, 8), NEXT);
  // Never loaded: legacy, also while loading.
  const never = "/local/domosenso/notices/pl.json";
  globalThis.fetch = () => new Promise(() => {});
  loadStrings(never, 8);
  assert.equal(stringsNow(never, 8), null);
  assert.equal(hubMode(ctxOf([CO2], { lang: "pl", index: 8 })), false);
  // A failed newer load keeps the last loaded strings: still hub mode, not legacy.
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  assert.equal(await loadStrings(url, 9), null);
  assert.equal(stringsNow(url, 9), NEXT);
  assert.equal(hubMode(ctxOf([CO2], { index: 9 })), true);
  // A first load that fails, with nothing loaded before for the URL: legacy mode.
  assert.equal(await loadStrings(never, 9), null);
  assert.equal(hubMode(ctxOf([CO2], { lang: "pl", index: 9 })), false);
});

// SPEC-078, "The legacy items a producer does not yet stand for": in hub mode a legacy attention item
// stays while the hub's strings hold no entry for the component that owns its family.
const LEGACY = {
  air: { key: "air_office", icon: "mdi:molecule-co2", label_key: "ng.attention.air", vars: { room: "Office", value: 1240 }, page: "air", sheet: null, since: "2026-12-06T18:30:00Z" },
  plant: { key: "plant_fern", icon: "mdi:watering-can", label_key: "ng.attention.plant", vars: { plant: "Fern", room: "" }, page: "plants", sheet: null, since: "2026-12-06T18:00:00Z" },
  weather: { key: "weather", icon: "mdi:weather-windy", label_key: "ng.attention.weather", vars: {}, page: null, sheet: "warnings", since: "2026-12-06T17:00:00Z" },
  charger: { key: "charger", icon: "mdi:battery-alert", label_key: "ng.attention.charger", vars: { battery: 12 }, page: null, sheet: "status", since: "2026-12-06T16:00:00Z" },
  contact: { key: "contact_terrace_door", icon: "mdi:door-open", label_key: "ng.attention.contact", vars: { name: "Terrace door", minutes: 10 }, page: "status", sheet: null, since: "2026-12-06T16:30:00Z" },
  dish: { key: "dishwasher", icon: "mdi:dishwasher-alert", label_key: "ng.attention.dishwasher", vars: {}, page: "status", sheet: null, since: "2026-12-06T16:40:00Z" },
};

test("a legacy item's family is the component whose producer stands for it", () => {
  assert.deepEqual(Object.values(LEGACY).map((i) => legacyFamily(i.key)), ["climate-air", "plants", "weather", "ramka", "ramka", "ramka"]);
  assert.equal(legacyFamily("weatherish"), null);
  assert.equal(legacyFamily(undefined), null);
  assert.deepEqual([...coveredFamilies({ "climate-air": {}, plants: {}, weather: {}, ramka: {} })].sort(), ["climate-air", "plants", "ramka", "weather"]);
  assert.deepEqual([...coveredFamilies({ plants: {}, other: {} })], ["plants"]);
  assert.deepEqual([...coveredFamilies(null)], []);
});

test("hub mode keeps the legacy items of a family whose owner has no strings at the hub, after the hub's", async () => {
  const items = Object.values(LEGACY);
  // All four owners present: the hub only.
  const all = await ready(ctxOf([CO2], { items }));
  const FOUR = { ...EN, weather: { "notice.wind.title": "Wind" } };
  clearStrings();
  globalThis.fetch = async () => ({ ok: true, json: async () => FOUR });
  await ready(all);
  assert.deepEqual(hubItems(all).map((i) => i.key), [CO2.id]);
  // EN has climate-air, plants and ramka but no weather: the legacy weather item is kept, not the others.
  clearStrings();
  globalThis.fetch = async () => ({ ok: true, json: async () => EN });
  const some = await ready(ctxOf([CO2, DRY], { items }));
  const active = hubItems(some);
  assert.deepEqual(active.map((i) => i.key), [CO2.id, DRY.id, "weather"]);
  const kept = active[2];
  assert.equal(kept.label, "Weather warning");
  assert.equal(kept.title, "Weather warning");
  assert.equal(kept.sheet, "warnings");
  assert.equal(kept.since, LEGACY.weather.since);
  assert.equal(kept.cls, undefined, "drawn as a legacy item: no Later or Dismiss");
  assert.equal(kept.notice, null);
  assert.deepEqual(centreParts(some).active.map((i) => i.key), [CO2.id, DRY.id, "weather"]);
  // None present: every legacy item, in the order they started, after the hub's.
  clearStrings();
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ other: {} }) });
  const none = await ready(ctxOf([CO2], { items }));
  assert.deepEqual(hubItems(none).map((i) => i.key), [CO2.id, "charger", "contact_terrace_door", "dishwasher", "weather", "plant_fern", "air_office"]);
  assert.equal(hubItems(none)[1].label, "Charger");
  // Legacy mode is unchanged: no hub items at all.
  assert.deepEqual(hubItems(ctxOf([CO2], { items, index: null })), []);
});

test("air notice facts follow measurement access in both the pill and the centre", async () => {
  const id = "sensor.office_co2", show = "input_boolean.show";
  const notice = { ...CO2, id:"climate-air.co2_high/room:office",subject:{type:"room",key:"office"},
    facts:[{role:"co2",entity:id,unit:"ppm",value:1240}] };
  const ctx = ctxOf([notice,DRY], {config:{rooms:[{id:"office",co2:id}],
    air:{rooms:[{room:"office",tiles:[{name:"CO₂",entity:id,show}]}]}}});
  await loadStrings(stringsUrl(ctx),7);
  ctx.hass.states[show]={state:"on"};
  assert.equal(hubItems(ctx).length,2);
  ctx.hass.states[show].state="off";
  assert.deepEqual(hubItems(ctx).map(i=>i.key),[DRY.id]);
  ctx.hass.states[show].state="on";
  delete ctx.hass.states[id];
  assert.deepEqual(centreParts(ctx).active.map(i=>i.key),[DRY.id]);
});

test("a hub warning cannot replay a superseded CO₂ sample after an outage", async () => {
  const id = "sensor.office_co2";
  const notice = { ...CO2, subject:{type:"room",key:"office"},
    facts:[{role:"co2",entity:id,unit:"ppm",value:1240}] };
  const ctx = await ready(ctxOf([notice]));
  assert.equal(hubItems(ctx).length,1);
  for (const state of ["unavailable","720"]) {
    ctx.hass.states[id]={state};
    assert.equal(hubItems(ctx).length,0);
    assert.equal(centreParts(ctx).active.length,0);
  }
});
