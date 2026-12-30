import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { createStore } from "./store.js";

const helpers = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl", back: "input_select.r_back",
  approach: "input_select.r_ap", rotate: "input_boolean.r_rot", rotation: "input_text.r_rots", hidden: "input_text.r_hid",
  theme: "input_select.r_theme", font: "input_select.r_font", look: "input_select.r_look" };
const base = { "input_select.r_ui": "ng", "input_text.r_page": "home", "input_select.r_pl": "left", "input_select.r_back": "tap",
  "input_select.r_ap": "wake", "input_boolean.r_rot": "on", "input_text.r_rots": "air, plan", "input_text.r_hid": "light.a,light.b",
  "input_select.r_theme": "dark", "input_select.r_font": "inter", "input_select.r_look": "warm" };
const mkHass = (over = {}, drop = []) => {
  const calls = [];
  const states = {};
  for (const [id, v] of Object.entries({ ...base, ...over })) if (!drop.includes(id)) states[id] = { state: v, attributes: {} };
  return { states, calls, callService: (d, s, data) => calls.push([d, s, data]) };
};
const clock = (t = 0) => { const f = () => t; f.set = (v) => { t = v; }; return f; };

test("read maps helpers", () => {
  const r = createStore({ helpers }).read(mkHass());
  assert.equal(r.ui, "ng");
  assert.deepEqual(r.route, { page: "home", sub: null });
  assert.equal(r.rotate, true);
  assert.deepEqual(r.rotation, ["air", "plan"]);
  assert.deepEqual(r.hidden, ["light.a", "light.b"]);
  assert.equal(r.frontend, null);
  assert.equal(r.look, "warm");
  assert.deepEqual(r.missing, []);
});
test("look: the helper's option, empty while it is unknown; written by select_option", () => {
  const s = createStore({ helpers }); const h = mkHass({ "input_select.r_look": "unknown" });
  assert.equal(s.read(h).look, "");
  s.setOption(h, "look", "editorial");
  assert.equal(s.read(h).look, "editorial");
  assert.deepEqual(h.calls, [["input_select", "select_option", { entity_id: "input_select.r_look", option: "editorial" }]]);
});
test("empty hidden is empty list; missing lists absent helpers", () => {
  const r = createStore({ helpers }).read(mkHass({ "input_text.r_hid": "" }, ["input_select.r_font"]));
  assert.deepEqual(r.hidden, []);
  assert.deepEqual(r.missing, ["input_select.r_font"]);
});
test("writes pick the service by domain", () => {
  const s = createStore({ helpers }); const h = mkHass();
  s.setUi(h, "classic"); s.go(h, "air"); s.setOption(h, "rotate", false); s.setOption(h, "rotate", true);
  s.setOption(h, "hidden", ["light.a", "light.c"]); s.setOption(h, "theme", "light");
  assert.deepEqual(h.calls, [
    ["input_select", "select_option", { entity_id: "input_select.r_ui", option: "classic" }],
    ["input_text", "set_value", { entity_id: "input_text.r_page", value: "air" }],
    ["input_boolean", "turn_off", { entity_id: "input_boolean.r_rot" }],
    ["input_boolean", "turn_on", { entity_id: "input_boolean.r_rot" }],
    ["input_text", "set_value", { entity_id: "input_text.r_hid", value: "light.a,light.c" }],
    ["input_select", "select_option", { entity_id: "input_select.r_theme", option: "light" }],
  ]);
});
test("store ignores its own echo", () => {
  const now = clock(1000);
  const s = createStore({ helpers }, { now }); const h = mkHass();
  s.go(h, "air");
  assert.equal(s.read(h).route.page, "air");            // optimistic
  now.set(1500);
  assert.equal(s.read(mkHass({ "input_text.r_page": "home" })).route.page, "air");   // stale echo
  assert.equal(s.read(mkHass({ "input_text.r_page": "air" })).route.page, "air");    // applied
  assert.equal(s.read(mkHass({ "input_text.r_page": "home" })).route.page, "home");  // applied, then changed
});
test("a different new value (an automation) wins over the pending write", () => {
  const now = clock(0);
  const s = createStore({ helpers }, { now });
  s.go(mkHass(), "air");
  assert.equal(s.read(mkHass({ "input_text.r_page": "climate" })).route.page, "climate");
});
test("the pending write expires after 2 s", () => {
  const now = clock(0);
  const s = createStore({ helpers }, { now });
  s.go(mkHass(), "air");
  now.set(2500);
  assert.equal(s.read(mkHass()).route.page, "home");
});
test("a preview store writes nothing to Home Assistant and keeps its local values", () => {
  const now = clock(0);
  const s = createStore({ helpers, preview: true }, { now }); const h = mkHass();
  s.go(h, "air"); s.setUi(h, "classic"); s.setOption(h, "rotate", false);
  assert.deepEqual(h.calls, []);
  now.set(60000);   // no expiry: the helper never follows in a preview
  const r = s.read(mkHass());
  assert.equal(r.route.page, "air");
  assert.equal(r.ui, "classic");
  assert.equal(r.rotate, false);
});

test("seeded screen tolerates absent and invalid optional helpers", () => {
  const refs = { ...helpers, photo_mode:"input_select.photos", event_preview:"input_select.events" };
  for (const over of [{}, { "input_select.photos":"bad", "input_select.events":"unknown" }]) {
    const s = createStore({ helpers:refs }).read(mkHass(over));
    assert.deepEqual([s.photo_mode, s.overview_hidden, s.missing], ["separate", [], []]);
  }
});
test("overview_hidden: the parts left out; until it is written, a hidden event stays hidden", () => {
  const refs = { ...helpers, event_preview: "input_select.events", overview_hidden: "input_text.ov" };
  const read = (over) => createStore({ helpers: refs }).read(mkHass(over));
  assert.deepEqual([read({}).overview_hidden, read({}).missing], [[], []]);
  assert.deepEqual(read({ "input_text.ov": "unknown", "input_select.events": "hide" }).overview_hidden, ["calendar"]);
  assert.deepEqual(read({ "input_text.ov": "", "input_select.events": "hide" }).overview_hidden, [], "chosen: every part");
  assert.deepEqual(read({ "input_text.ov": "air, music" }).overview_hidden, ["air", "music"]);
});
test("the appliances' settings: seeds without a helper or with a word no option has, none of them missing", () => {
  const refs = { ...helpers, appliances_mode: "input_select.apm", appliances_motion: "input_select.apo" };
  const read = (over) => { const s = createStore({ helpers: refs }).read(mkHass(over)); return [s.appliances_mode, s.appliances_motion, s.missing]; };
  assert.deepEqual(read({}), ["list", "full", []]);
  assert.deepEqual(read({ "input_select.apm": "often", "input_select.apo": "wild" }), ["list", "full", []]);
  assert.deepEqual(read({ "input_select.apm": "takeover", "input_select.apo": "still" }), ["takeover", "still", []]);
  assert.deepEqual(read({ "input_select.apm": "active", "input_select.apo": "calm" }), ["active", "calm", []]);
});
const LOCAL = { helpers, prefix: "r", screen: { id: "wall" }, local: true };
test("a local screen keeps its page, mode and settings on this device: nothing is written to the home, nothing of it is followed", () => {
  window.localStorage.clear();
  const s = createStore(LOCAL); const h = mkHass({ "input_select.r_ui": "ambient", "input_text.r_page": "air" });
  assert.equal(s.read(h).ui, "dashboard");
  assert.equal(s.read(h).route.page, "home", "not the page another device opened");
  assert.equal(s.read(h).theme, "dark", "the home's setting until this device has its own");
  s.setUi(h, "ambient"); s.go(h, "energy/day"); s.setOption(h, "theme", "light"); s.setOption(h, "rotate", false);
  assert.deepEqual(h.calls, []);
  const r = s.read(mkHass({ "input_text.r_page": "climate" }));
  assert.deepEqual([r.ui, r.route.page, r.route.sub, r.theme, r.rotate], ["ambient", "energy", "day", "light", false]);
  assert.equal(createStore(LOCAL).read(h).theme, "light", "kept over a reload");
  assert.equal(createStore({ ...LOCAL, screen: { id: "ipad" } }).read(h).theme, "dark", "each screen its own");
});
test("a local screen still switches the home's frontend, and works with the storage blocked", () => {
  window.localStorage.clear();
  const s = createStore({ ...LOCAL, helpers: { ...helpers, frontend: "input_select.r_fe" } }); const h = mkHass({ "input_select.r_fe": "ng" });
  s.setOption(h, "frontend", "classic");
  assert.equal(h.calls.length, 1);
  window.localStorage.setItem("ramka-ng-state:r:wall", "{broken");
  assert.equal(createStore(LOCAL).read(h).ui, "dashboard");
});

test("camera and shadow are per-screen options and legacy helpers stay optional", () => {
  const refs = { ...helpers, photo_title:"input_select.title", photo_date:"input_select.date",
    photo_vignette:"input_select.shade", photo_ink:"input_select.ink", photo_exif: "input_select.details", photo_shadow: "input_select.glow" };
  const old = mkHass();
  const read = createStore({ helpers: refs }).read(old);
  assert.deepEqual([read.photo_exif, read.photo_shadow, read.missing], ["off", "standard", []]);
  assert.deepEqual([read.photo_title,read.photo_date,read.photo_ink,read.photo_vignette], ["on","on","light","standard"]);
  const hass = mkHass({ "input_select.title":"on", "input_select.date":"on",
    "input_select.ink":"light", "input_select.shade":"standard", "input_select.details": "off", "input_select.glow": "standard" });
  const a = { helpers: refs, local: true, screen: { id: "gallery" } };
  const b = { ...a, screen: { id: "other" } };
  const store = createStore(a);
  for (const [k,v] of [["photo_date","off"],["photo_title","off"],["photo_ink","auto"],["photo_vignette","off"],["photo_exif","on"], ["photo_shadow","subtle"]]) {
    store.setOption(hass, k, v);
    assert.equal(store.read(hass)[k], v);
    assert.equal(createStore(a).read(hass)[k], v);
    assert.notEqual(createStore(b).read(hass)[k], v);
    assert.notEqual(createStore(a).read(old)[k], v, "a removed helper leaves no stale preference");
  }
  assert.deepEqual(hass.calls, []);
});
