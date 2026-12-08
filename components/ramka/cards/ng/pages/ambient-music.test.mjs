// The music in Ambient: the takeover stands in for the screen on show while the player plays and
// gives it back when the player stops (Review Focus 5); rotation mode adds Music to the list while it
// plays; nothing is written, nothing is switched.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { demoStates, ROOMS, LIMITS, NOW } from "../widgets/testing/demo.mjs";
import { registerPage, clearPages, pageOf } from "../shell/pages.js";
import "../ramka-app.js";
import { AMBIENT_MUSIC } from "./ambient-music.js";

const REAL = { ambient: pageOf("ambient"), music: pageOf("music"), "ambient-music": pageOf("ambient-music") };

const helpers = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl",
  back: "input_select.r_back", approach: "input_select.r_ap", rotate: "input_boolean.r_rot",
  rotation: "input_text.r_rots", hidden: "input_text.r_hid", theme: "input_select.r_theme", font: "input_select.r_font" };
const CONFIG = {
  prefix: "r", lang: "en", screen: { id: "wall", label: "Wall", placement: "far", room: "living" },
  helpers, attention: "sensor.r_attention", weather: "weather.home", rooms: ROOMS, air_limits: LIMITS,
  media: { player: "media_player.living", label: "Speaker", hifisync: { enabled: false, listeners: null } }, reload: "input_button.r_reload",
};

const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z" });
function hassOf({ rotate = "off", rotation = "overview,climate", playing = false, mode = "takeover", over = {} } = {}) {
  const calls = [];
  const states = {
    ...demoStates(),
    "input_select.r_ui": st("ambient"), "input_text.r_page": st("home"), "input_select.r_pl": st("far"),
    "input_select.r_back": st("60"), "input_select.r_ap": st("home"), "input_boolean.r_rot": st(rotate),
    "input_text.r_rots": st(rotation), "input_text.r_hid": st(""), "input_select.r_theme": st("dark"), "input_select.r_font": st("geist"),
    "sensor.r_attention": st(0, { items: [] }),
    "binary_sensor.r_media_playing": st(playing ? "on" : "off"), "input_select.r_music_mode": st(mode),
    "input_boolean.r_page_music": st("on"),
    ...over,
  };
  states["media_player.living"] = st(playing ? "playing" : "paused", states["media_player.living"].attributes);
  return { language: "en", states, calls, callService: (d, s, data) => calls.push([d, s, data]),
    hassUrl: (p) => `http://ha.local${p}`, callWS: () => Promise.resolve({}),
    connection: { subscribeMessage: () => Promise.resolve(() => {}) } };
}
const set = (app, hass, over) => {
  const next = { ...hass, states: { ...hass.states, ...over } };
  app.hass = next;
  return next;
};
const play = (app, hass) => set(app, hass, { "binary_sensor.r_media_playing": st("on"), "media_player.living": st("playing", hass.states["media_player.living"].attributes) });
const stop = (app, hass) => set(app, hass, { "binary_sensor.r_media_playing": st("off"), "media_player.living": st("paused", hass.states["media_player.living"].attributes) });

function stubPage(name) {
  const log = { mounts: 0, destroys: 0 };
  registerPage(name, {
    title: () => `${name} title`, sentence: () => "",
    mount(host) { log.mounts += 1; host.append(Object.assign(document.createElement("div"), { className: `stub-${name}` }));
      return { entities: [], update() {}, destroy() { log.destroys += 1; } }; },
  });
  return log;
}

beforeEach(() => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: NOW });
  clearPages();
  for (const [id, page] of Object.entries(REAL)) registerPage(id, page);
  registerPage("home", { title: () => "Home", sentence: () => "", mount: () => ({ entities: [] }) });
  document.body.replaceChildren();
});
afterEach(() => { document.body.replaceChildren(); mock.timers.reset(); });

function appOf(hass, config = CONFIG) {
  const app = document.createElement("ramka-app");
  app.setConfig(config);
  document.body.append(app);
  app.hass = hass;
  return app;
}
const $ = (app, s) => app.shadowRoot.querySelector(s);
const stepOf = (app) => $(app, ".amb").dataset.step;
const writes = (hass) => hass.calls.map(([d, s, data]) => [`${d}.${s}`, data.entity_id]);
function swipe(app, from, to) {
  const target = $(app, ".stage");
  const fire = (type, [x, y]) => {
    const ev = new (window.PointerEvent ?? window.MouseEvent)(type, { clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(ev, "pointerId", { value: 1, configurable: true });
    target.dispatchEvent(ev);
  };
  fire("pointerdown", from); fire("pointermove", to); fire("pointerup", to);
}
const UP = [[200, 300], [200, 200]];

test("takeover: the music stands in while the player plays, and Ambient returns to the screen it left when it stops", () => {
  const climate = stubPage("ambient-climate");
  let hass = hassOf();
  const app = appOf(hass);
  swipe(app, ...UP);
  assert.equal(stepOf(app), "climate");
  hass = play(app, hass);
  assert.equal(stepOf(app), "ambient-music");
  assert.ok($(app, ".amb-step .amus"));
  assert.equal($(app, ".amb-step .stub-ambient-climate"), null);
  assert.equal($(app, ".top h1").textContent, "Music");
  assert.equal($(app, '[data-widget="music-now"]').shadowRoot.querySelector(".tt").textContent, "Slow Tide");
  // Ambient shows, it does not control: no transport on the music screen.
  assert.equal($(app, '[data-widget="music-now"]').shadowRoot.querySelector("[data-do]"), null);
  hass = stop(app, hass);
  assert.equal(stepOf(app), "climate");
  assert.equal(climate.mounts, 2);
  assert.ok($(app, ".amb-step .stub-ambient-climate"));
  assert.equal($(app, ".top h1").textContent, "ambient-climate title");
  assert.deepEqual(writes(hass), []);
});

test("takeover from the overview returns to the overview; the rotation waits under the music", () => {
  stubPage("ambient-climate");
  let hass = hassOf({ rotate: "on" });
  const app = appOf(hass);
  hass = play(app, hass);
  assert.equal(stepOf(app), "ambient-music");
  assert.equal($(app, ".rotdots").hidden, true);
  mock.timers.tick(60000);
  assert.equal(stepOf(app), "ambient-music");
  hass = stop(app, hass);
  assert.equal(stepOf(app), "overview");
  assert.equal($(app, ".amb-base").hidden, false);
  assert.deepEqual(writes(hass), []);
});

test("a swipe leaves the music for the next screen until the player stops", () => {
  stubPage("ambient-climate");
  let hass = hassOf();
  const app = appOf(hass);
  hass = play(app, hass);
  assert.equal(stepOf(app), "ambient-music");
  swipe(app, ...UP);
  assert.equal(stepOf(app), "climate");
  hass = set(app, hass, { "sensor.living_t": st("22.1") });
  assert.equal(stepOf(app), "climate");
  hass = stop(app, hass);
  hass = play(app, hass);
  assert.equal(stepOf(app), "ambient-music");
});

test("rotation mode: Music joins the rotation list while the player plays", () => {
  stubPage("ambient-climate");
  let hass = hassOf({ rotate: "on", mode: "rotation" });
  const app = appOf(hass);
  assert.equal($(app, ".rotdots").children.length, 2);
  hass = play(app, hass);
  assert.equal(stepOf(app), "overview");                  // no takeover in rotation mode
  assert.equal($(app, ".rotdots").children.length, 3);
  mock.timers.tick(20000);
  assert.equal(stepOf(app), "climate");
  mock.timers.tick(20000);
  assert.equal(stepOf(app), "music");
  assert.ok($(app, ".amb-step .amus"));
  assert.equal($(app, ".top h1").textContent, "Music");
  hass = stop(app, hass);
  assert.equal($(app, ".rotdots").children.length, 2);
  assert.notEqual(stepOf(app), "music");
  assert.deepEqual(writes(hass), []);
});

test("the music view switched off, or no player: no takeover", () => {
  stubPage("ambient-climate");
  let hass = hassOf({ over: { "input_boolean.r_page_music": st("off") } });
  const app = appOf(hass);
  hass = play(app, hass);
  assert.equal(stepOf(app), "overview");
  const noPlayer = { ...CONFIG, media: undefined };
  const h2 = hassOf({ playing: true });
  const app2 = appOf(h2, noPlayer);
  assert.equal(stepOf(app2), "overview");
  assert.equal(AMBIENT_MUSIC.available({ config: noPlayer }), false);
});

test("without the package's sensors the player's own state decides, takeover by default", () => {
  let hass = hassOf();
  delete hass.states["binary_sensor.r_media_playing"];
  delete hass.states["input_select.r_music_mode"];
  delete hass.states["input_boolean.r_page_music"];
  const app = appOf(hass);
  assert.equal(stepOf(app), "overview");
  hass = set(app, hass, { "media_player.living": st("playing", hass.states["media_player.living"].attributes) });
  assert.equal(stepOf(app), "ambient-music");
});

test("a tap on the music screen opens Music in the Dashboard", () => {
  let hass = hassOf();
  const app = appOf(hass);
  hass = play(app, hass);
  $(app, ".amus").dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
  const sets = hass.calls.map(([, , d]) => d.option ?? d.value);
  assert.ok(sets.includes("dashboard"));
  assert.ok(sets.includes("music"));
});

// The maintainer's tablet showed the player's label three times and the level twice.
test("takeover: no 'Playing on <label>' sentence, no chip repeating the label, the level only once", () => {
  customElements.define("amus-wave-card", class extends HTMLElement { setConfig(c) { this.config = c; } set hass(h) { this._h = h; } });
  const visual = { select: "input_select.r_music_visual", live: "input_boolean.r_music_live",
    spectrum: { type: "custom:amus-wave-card", source: { kind: "spectrum", entity: "sensor.music_spectrum" },
      loudness: { entity: "sensor.music_level", show: "input_boolean.r_music_loudness" } } };
  const config = { ...CONFIG, media: { ...CONFIG.media, label: "Music", visual_options: visual } };
  let hass = hassOf({ playing: true, over: {
    "input_select.r_music_visual": st("spectrum"), "input_boolean.r_music_live": st("on"),
    "input_boolean.r_music_loudness": st("on"), "sensor.music_level": st("54", { unit_of_measurement: "dB" }) } });
  const app = appOf(hass, config);
  assert.equal(stepOf(app), "ambient-music");
  const now = $(app, '[data-widget="music-now"]').shadowRoot;
  assert.equal($(app, ".top h1").textContent, "Music");
  assert.equal($(app, ".top p").textContent, "");
  assert.equal(now.querySelector(".where").hidden, true);
  assert.equal(now.querySelector(".tt").textContent, "Slow Tide");
  assert.match(now.querySelector(".lvl").textContent, /^54 dB in the room$/);
  const card = now.querySelector("amus-wave-card");
  assert.ok(card);
  assert.equal(card.config.loudness?.entity ?? "", "");
});

test("takeover: a chip stays when it says something other than the label or the title", () => {
  const config = { ...CONFIG, media: { ...CONFIG.media, label: undefined } };
  const hass = hassOf({ playing: true, over: { "media_player.living": st("playing", { friendly_name: "Naim Uniti Star", media_title: "Slow Tide" }) } });
  const app = appOf(hass, config);
  const now = $(app, '[data-widget="music-now"]').shadowRoot;
  assert.equal(now.querySelector(".where").hidden, false);
  assert.equal(now.querySelector(".where span").textContent, "Naim Uniti Star");
});
