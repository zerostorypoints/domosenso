// The music in Ambient: the takeover stands in for the screen on show while the player plays and
// gives it back when the player stops (Review Focus 5); rotation mode adds Music to the list while it
// plays; nothing is written, nothing is switched.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { demoStates, ROOMS, LIMITS, NOW } from "../widgets/testing/demo.mjs";
import { registerPage, clearPages, pageOf } from "../shell/pages.js";
import "../ramka-app.js";
import { AMBIENT_MUSIC } from "./ambient-music.js";
import "../../../../audio-sensor/cards/ambient-wave-card.js";
import { CARD_CSS } from "../widgets/base.js";
import { normaliseConfig } from "../../../../audio-sensor/cards/lib/config.js";
import { FLAVOUR_KINDS } from "../../../../audio-sensor/cards/lib/flavours/index.js";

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
  assert.equal($(app, ".pager .pg-s"), null);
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
  assert.equal($(app, ".pager .pg-s").children.length, 2);
  hass = play(app, hass);
  assert.equal(stepOf(app), "overview");                  // no takeover in rotation mode
  assert.equal($(app, ".pager .pg-s").children.length, 3);
  mock.timers.tick(20000);
  assert.equal(stepOf(app), "climate");
  mock.timers.tick(20000);
  assert.equal(stepOf(app), "music");
  assert.ok($(app, ".amb-step .amus"));
  assert.equal($(app, ".top h1").textContent, "Music");
  hass = stop(app, hass);
  assert.equal($(app, ".pager .pg-s").children.length, 2);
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
// The fake wave card validates its config as audio-sensor's ambient-wave-card does (normaliseConfig):
// a config it rejects became Home Assistant's error card on the tablet.
customElements.define("amus-wave-card", class extends HTMLElement {
  setConfig(c) { normaliseConfig(c, FLAVOUR_KINDS); this.config = c; }
  set hass(h) { this._h = h; }
});
const VISUAL = { select: "input_select.r_music_visual", live: "input_boolean.r_music_live",
  spectrum: { type: "custom:amus-wave-card", source: { kind: "spectrum", entity: "sensor.music_spectrum" },
    loudness: { entity: "sensor.music_level", show: "input_boolean.r_music_loudness" } } };
const VISUAL_ON = { "input_select.r_music_visual": st("spectrum"), "input_boolean.r_music_live": st("on"),
  "input_boolean.r_music_loudness": st("on"), "sensor.music_level": st("54", { unit_of_measurement: "dB" }) };

test("takeover: no 'Playing on <label>' sentence, no chip repeating the label, the level only once", () => {
  const config = { ...CONFIG, media: { ...CONFIG.media, label: "Music", visual_options: VISUAL } };
  const hass = hassOf({ playing: true, over: VISUAL_ON });
  const app = appOf(hass, config);
  assert.equal(stepOf(app), "ambient-music");
  const now = $(app, '[data-widget="music-now"]').shadowRoot;
  assert.equal($(app, ".top h1").textContent, "Music");
  assert.equal($(app, ".top p"), null);
  assert.equal(now.querySelector(".where").hidden, true);
  assert.equal(now.querySelector(".tt").textContent, "Slow Tide");
  assert.match(now.querySelector(".lvl").textContent, /^54 dB$/);
  const card = now.querySelector("amus-wave-card");
  assert.ok(card, "the wave card, not an error card or the fallback");
  assert.equal(card.config.loudness, undefined);
});

// A [hidden] element in a widget's shadow root stays hidden even where a rule gives it a display
// (the chip's .where is inline-flex): on the tablet the hidden chip still showed.
test("every widget's shadow root hides [hidden], whatever display its own rule gives", () => {
  assert.match(CARD_CSS, /\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
});

test("the takeover hands the wave card the Music page's working config: the visual's, the loudness left out in both", () => {
  const config = { ...CONFIG, media: { ...CONFIG.media, label: "Music", visual_options: VISUAL } };
  const takeover = appOf(hassOf({ playing: true, over: VISUAL_ON }), config);
  const inTakeover = $(takeover, '[data-widget="music-now"]').shadowRoot.querySelector("amus-wave-card").config;
  document.body.replaceChildren();
  const page = appOf(hassOf({ playing: true, over: { ...VISUAL_ON, "input_select.r_ui": st("dashboard"), "input_text.r_page": st("music") } }), config);
  const onPage = page.shadowRoot.querySelector('[data-widget="music-now"]').shadowRoot.querySelector("amus-wave-card").config;
  const { loudness, ...rest } = VISUAL.spectrum;
  assert.ok(loudness);
  assert.deepEqual(onPage, rest);
  assert.deepEqual(inTakeover, onPage);
  assert.doesNotThrow(() => normaliseConfig(inTakeover, FLAVOUR_KINDS));
});

test("takeover: the music bleeds under the header, as the Photos screen does", () => {
  const app = appOf(hassOf({ playing: true }));
  assert.equal(stepOf(app), "ambient-music");
  assert.ok($(app, ".stage").hasAttribute("data-bleed"));
  assert.ok($(app, '.amus [data-widget="music-now"]').hasAttribute("data-bleed"));
  const css = [...app.shadowRoot.querySelectorAll("style")].map((x) => x.textContent).join("\n");
  assert.match(css, /\.amus\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0/);
});

test("takeover: a chip stays when it says something other than the label or the title", () => {
  const config = { ...CONFIG, media: { ...CONFIG.media, label: undefined } };
  const hass = hassOf({ playing: true, over: { "media_player.living": st("playing", { friendly_name: "Living room streamer", media_title: "Slow Tide" }) } });
  const app = appOf(hass, config);
  const now = $(app, '[data-widget="music-now"]').shadowRoot;
  assert.equal(now.querySelector(".where").hidden, false);
  assert.equal(now.querySelector(".where span").textContent, "Living room streamer");
});

test("a wave card that rejects its config gives way to the simple wave, never an error card", () => {
  customElements.define("amus-bad-card", class extends HTMLElement { setConfig() { throw new Error("bad"); } });
  const visual = { ...VISUAL, spectrum: { ...VISUAL.spectrum, type: "custom:amus-bad-card" } };
  const config = { ...CONFIG, media: { ...CONFIG.media, visual_options: visual } };
  const app = appOf(hassOf({ playing: true, over: VISUAL_ON }), config);
  const vis = $(app, '[data-widget="music-now"]').shadowRoot.querySelector(".vis");
  assert.ok(vis.querySelector("svg.sines"));
  assert.equal(vis.dataset.visual, "wave");
  assert.equal(vis.querySelector("amus-bad-card, hui-error-card"), null);
});

// The wave strip appeared and disappeared on the tablet: the hosted card is created once per mount and
// only handed each new hass; the level text is patched in place; a helper reading unavailable for a
// moment is no choice, so the card is never removed and the fallback wave never takes over.
test("30 hass updates (position ticks, level and attribute changes, a helper flickering): the hosted wave card is the same node, never removed", async () => {
  const config = { ...CONFIG, media: { ...CONFIG.media, label: "Music", visual_options: VISUAL } };
  let hass = hassOf({ playing: true, over: VISUAL_ON });
  const app = appOf(hass, config);
  for (let k = 0; k < 8; k++) await Promise.resolve();
  const now = $(app, '[data-widget="music-now"]').shadowRoot;
  const card = now.querySelector("amus-wave-card");
  assert.ok(card);
  const strip = now.querySelector(".strip");
  let removed = 0;
  const remove = card.remove.bind(card);
  card.remove = () => { removed++; remove(); };
  for (let i = 0; i < 30; i++) {
    const player = hass.states["media_player.living"];
    const over = {
      "media_player.living": st("playing", { ...player.attributes, media_position: i * 3, media_position_updated_at: new Date(NOW.getTime() + i * 1000).toISOString(), volume_level: 0.2 + i / 100 }),
      "sensor.music_level": st(50 + (i % 9), { unit_of_measurement: "dB" }),
    };
    if (i % 7 === 3) over["input_boolean.r_music_live"] = st("unavailable");
    hass = set(app, hass, over);
    for (let k = 0; k < 8; k++) await Promise.resolve();
    assert.equal(now.querySelector("amus-wave-card"), card, `update ${i}`);
    assert.equal(card.isConnected, true, `update ${i}: still attached`);
    assert.equal(now.querySelector("svg.sines"), null, `update ${i}: no fallback wave`);
    assert.match(now.querySelector(".lvl").textContent, / dB$/);
  }
  assert.equal(removed, 0);
  assert.equal(now.querySelector(".strip"), strip);
});

test("the wave strip has no band; the level's digits are tabular so the strip keeps its width", () => {
  const config = { ...CONFIG, media: { ...CONFIG.media, label: "Music", visual_options: VISUAL } };
  const app = appOf(hassOf({ playing: true, over: VISUAL_ON }), config);
  const now = $(app, '[data-widget="music-now"]').shadowRoot;
  assert.ok(now.querySelector(".wave > .strip amus-wave-card, .wave > .strip .vis"));
  const css = now.querySelector("style").textContent;
  assert.doesNotMatch(css, /wave-band/);
  assert.match(css, /\.wave \.lvl \{[^}]*font-variant-numeric: tabular-nums/);
  assert.match(css, /\.wave \.lvl b \{[^}]*font-size: var\(--v-db\)/);
  assert.match(css, /\.wave \.lvl \{[^}]*font-size: var\(--t-db-unit\)/);
});

// The real card with the home's real cadence (read from a running home): the spectrum five times a
// second, the level and the player's position each second, a track change, a photo tick every 20 s.
// 70 s of it leaves the hosted card, its canvas and the strip as they were, and the card is configured once.
test("the real wave card over 70 s of the real update cadence: same card, same canvas, one setConfig", async () => {
  globalThis.requestAnimationFrame ??= (f) => setTimeout(() => f(Date.now()), 16);
  globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);
  const Card = customElements.get("ambient-wave-card");
  let configs = 0;
  const setConfig = Card.prototype.setConfig;
  Card.prototype.setConfig = function (c) { configs++; return setConfig.call(this, c); };
  try {
    const visual = { select: "input_select.r_music_visual", live: "input_boolean.r_music_live",
      spectrum: { type: "custom:ambient-wave-card", source: { kind: "spectrum", entity: "sensor.music_spectrum" }, active: "binary_sensor.r_media_playing",
        fallback: "classic", flavour: "swell", look: "sensor.r_music_look", loudness: { entity: "sensor.music_level", show: "input_boolean.r_music_loudness" } } };
    const bands = Array.from({ length: 31 }, (_, i) => -60 + i).join(",");
    const config = { ...CONFIG, media: { ...CONFIG.media, label: "Music", visual_options: visual } };
    let hass = hassOf({ playing: true, over: { ...VISUAL_ON, "sensor.music_spectrum": st(bands), "sensor.r_music_look": st("unavailable") } });
    const app = appOf(hass, config);
    for (let k = 0; k < 8; k++) await Promise.resolve();
    const now = $(app, '[data-widget="music-now"]').shadowRoot;
    const card = now.querySelector("ambient-wave-card"), canvas = card.shadowRoot.querySelector("canvas"), strip = now.querySelector(".strip");
    assert.equal(configs, 1);
    for (let sec = 1; sec <= 70; sec++) {
      for (let i = 0; i < 5; i++) {
        const over = { "sensor.music_spectrum": { ...st(bands + "," + i), last_updated: new Date(NOW.getTime() + sec * 1000 + i * 200).toISOString() } };
        if (i === 0) {
          const p = hass.states["media_player.living"];
          over["sensor.music_level"] = st(50 + (sec % 7), { unit_of_measurement: "dB" });
          over["media_player.living"] = st("playing", { ...p.attributes, media_position: sec, ...(sec === 30 ? { media_title: "Other", entity_picture: "/x.jpg" } : {}) });
          if (sec % 20 === 0) over["image.r_photo"] = st(String(sec));
        }
        hass = set(app, hass, over);
        for (let k = 0; k < 3; k++) await Promise.resolve();
        mock.timers.tick(200);
      }
      assert.equal(now.querySelector("ambient-wave-card"), card, `second ${sec}`);
      assert.equal(card.shadowRoot.querySelector("canvas"), canvas, `second ${sec}: canvas`);
      assert.equal(now.querySelector(".strip"), strip);
      assert.equal(card.isConnected, true);
    }
    assert.equal(configs, 1, "setConfig once");
  } finally {
    Card.prototype.setConfig = setConfig;
  }
});

// ---- The screen's own mode (SPEC-111)

const OWN = { ...CONFIG, helpers: { ...helpers, music_mode: "input_select.r_own_music" } };
const own = (value, over = {}, mode = "takeover", rotate = "off") => {
  stubPage("ambient-climate");
  const hass = hassOf({ mode, rotate, over: { "input_select.r_own_music": st(value), ...over } }), app = appOf(hass, OWN);
  play(app, hass);
  return app;
};
const NO_PAGE = { "input_boolean.r_page_music": st("off") };

test("the screen's own mode stands before the home's, also where the home hides the music", () => {
  const taken = (...a) => !!$(own(...a), ".amus");
  assert.equal(taken("home"), true);
  assert.equal(taken("home", {}, "rotation"), false);
  assert.equal(taken("off"), false);
  assert.equal(taken("rotation"), false);
  assert.equal(taken("takeover", {}, "rotation"), true);
  assert.equal(taken("takeover", NO_PAGE), true);
  assert.equal(taken("home", NO_PAGE), false);
  assert.equal(taken("unknown"), true, "a helper that is not there yet: the home's mode");
});

test("off: the music is no screen of the list; in the rotation it is, whatever the home says", () => {
  const screens = (value, ...a) => $(own(value, ...a), ".pager .pg-s").children.length;
  assert.equal(screens("off", {}, "rotation", "on"), 2);
  assert.equal(screens("rotation", {}, "takeover", "on"), 3);
  assert.equal(screens("rotation", NO_PAGE, "takeover", "on"), 3);
});

test("a music helper that is not there yet: the home's mode, and no notice instead of the page", () => {
  const hass = hassOf(), app = appOf(hass, OWN);
  assert.equal($(app, ".notice"), null);
  play(app, hass);
  assert.ok($(app, ".amus"));
});
