// Music in the Dashboard: registered only with a player, Now playing (track, progress, quality line,
// transport with the no-skip rule, Up next only with a queue, the hi-fi's draw, the volume), the
// visual hosted or the wave in its place, and HiFiSync's System and Room views with the swipe.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { registerPage, clearPages, pageOf } from "../shell/pages.js";
import "../ramka-app.js";
import { MUSIC } from "./music.js";
import { AMBIENT_MUSIC } from "./ambient-music.js";

const REAL = { home: pageOf("home"), music: pageOf("music"), settings: pageOf("settings") };

const helpers = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl",
  back: "input_select.r_back", approach: "input_select.r_ap", rotate: "input_boolean.r_rot",
  rotation: "input_text.r_rots", hidden: "input_text.r_hid", theme: "input_select.r_theme", font: "input_select.r_font" };
const VISUAL = {
  select: "input_select.r_music_visual", live: "input_boolean.r_music_live",
  spectrum: { type: "custom:test-wave-card", source: { kind: "spectrum", entity: "sensor.music_spectrum" }, look: "sensor.r_music_look",
    loudness: { entity: "sensor.music_level" } },
  level: { type: "custom:test-wave-card", source: { kind: "scalar", entity: "sensor.music_level" }, look: "sensor.r_music_look" },
};
const MEDIA = { player: "media_player.living", label: "Living room speaker", service_sensor: "sensor.amp_service", no_skip: "Spotify",
  quality_sensor: "sensor.amp_quality", details: ["sensor.amp_bits", "sensor.amp_rate"], visual: "spectrum", visual_options: VISUAL,
  hifisync: { enabled: false, listeners: null } };
const CONFIG = {
  prefix: "r", lang: "en", screen: { id: "wall", label: "Wall", placement: "near", room: "living" }, helpers,
  attention: "sensor.r_attention", weather: "weather.home", reload: "input_button.r_reload",
  rooms: [{ id: "living", name: "Living room", temperature: "sensor.living_t" }],
  media: MEDIA, mains: { power: "sensor.media_plug_power", voltage: "sensor.media_plug_voltage" },
};
const withHifi = (listeners = "sensor.bar_listeners") => ({ ...CONFIG, media: { ...MEDIA, hifisync: { enabled: true, listeners } } });

const st = (state, attributes = {}) => ({ state: String(state), attributes });
function hassOf({ page = "music", player = {}, over = {}, ws = () => Promise.resolve({}) } = {}) {
  const calls = [], wsCalls = [];
  const states = {
    "input_select.r_ui": st("dashboard"), "input_text.r_page": st(page), "input_select.r_pl": st("near"),
    "input_select.r_back": st("60"), "input_select.r_ap": st("home"), "input_boolean.r_rot": st("off"),
    "input_text.r_rots": st(""), "input_text.r_hid": st(""), "input_select.r_theme": st("dark"), "input_select.r_font": st("geist"),
    "sensor.r_attention": st(0, { items: [] }), "weather.home": st("fog", { temperature: -0.3 }), "sensor.living_t": st("22.0"),
    "media_player.living": st(player.state ?? "playing", { media_title: "Slow Tide", media_artist: "The Quiet Meridian", media_album_name: "Glass Hours",
      entity_picture: "/api/media_player_proxy/x", media_position: 61, media_duration: 214, media_position_updated_at: new Date().toISOString(),
      volume_level: 0.25, ...player.attrs }),
    "sensor.amp_service": st("Qobuz"), "sensor.amp_quality": st("hi_res"), "sensor.amp_bits": st("24", { unit_of_measurement: "bit" }),
    "sensor.amp_rate": st("96", { unit_of_measurement: "kHz" }), "sensor.media_plug_power": st("86.2"),
    "input_select.r_music_visual": st("spectrum"), "input_boolean.r_music_live": st("on"), "sensor.music_level": st("62.4", { unit_of_measurement: "dB" }),
    ...over,
  };
  return { language: "en", states, calls, wsCalls, callService: (d, s, data) => calls.push([`${d}.${s}`, data]),
    callWS: (msg) => { wsCalls.push(msg); return ws(msg); }, hassUrl: (p) => `http://ha.local${p}` };
}
const services = (hass) => hass.calls.filter(([s]) => !s.startsWith("input_"));
const writes = (hass) => hass.calls.filter(([s]) => s.startsWith("input_")).map(([, d]) => d.value ?? d.option);

after(() => document.body.replaceChildren());
beforeEach(() => {
  clearPages();
  for (const id of ["home", "music", "settings"]) registerPage(id, REAL[id]);
  document.body.replaceChildren();
  MUSIC.loadDrawings = async () => DRAWINGS;
});

const drawn = [];
const DRAWINGS = { mountContextDrawing: () => ({ update: (s) => drawn.push(s) }), hiFiBrandFont: null, hiFiMedallion: "" };
const SNAPSHOT = {
  revision: 1,
  system: { id: "sys", name: "Living room system", rack: [["amp"]], components: [
    { id: "amp", label: "Sample amplifier", role: "amplifier", quantity: 1 },
    { id: "spk", label: "Sample speaker", role: "speaker", quantity: 2 }] },
  room: { id: "room", name: "Living room", widthM: 6, lengthM: 4, heightM: 2.5, placements: [
    { role: "left", xM: 1, yM: 1, rotationDeg: 10 }, { role: "right", xM: 5, yM: 1, rotationDeg: 350 }, { role: "listening", xM: 3, yM: 3.5, rotationDeg: null }] },
};
const projection = () => ({ hifisync: { validUntil: new Date(Date.now() + 600000).toISOString(), stale: false, snapshot: SNAPSHOT } });

function appOf(hass, config = CONFIG) {
  const app = document.createElement("ramka-app");
  app.setConfig(config);
  document.body.append(app);
  app.hass = hass;
  return app;
}
const $ = (app, s) => app.shadowRoot.querySelector(s);
const inner = (app, w, s) => $(app, `[data-widget="${w}"]`)?.shadowRoot?.querySelector(s);
const rail = (app) => [...app.shadowRoot.querySelectorAll(".rail button")].map((b) => b.dataset.page ?? "ambient");
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
function swipe(app, from, to, target = $(app, ".stage")) {
  const fire = (type, [x, y]) => {
    const ev = new (window.PointerEvent ?? window.MouseEvent)(type, { clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(ev, "pointerId", { value: 1, configurable: true });
    target.dispatchEvent(ev);
  };
  fire("pointerdown", from); fire("pointermove", to); fire("pointerup", to);
}
const LEFT = [[300, 200], [200, 200]];

test("page not registered without its source: no player, no Music in the rail or Ambient's screens", () => {
  const app = appOf(hassOf({ page: "home" }), { ...CONFIG, media: undefined });
  assert.ok(!rail(app).includes("music"));
  assert.equal(MUSIC.available({ config: { media: undefined } }), false);
  assert.equal(AMBIENT_MUSIC.available({ config: {} }), false);
  const withPlayer = appOf(hassOf({ page: "home" }));
  assert.ok(rail(withPlayer).includes("music"));
});

test("opening Music calls no service and shows the track, its progress and the quality line", () => {
  const hass = hassOf();
  const app = appOf(hass);
  assert.equal($(app, ".top h1").textContent, "Music");
  assert.equal($(app, ".top p").textContent, "Playing on Living room speaker");
  assert.equal(inner(app, "music-now", ".tt").textContent, "Slow Tide");
  assert.equal(inner(app, "music-now", ".ta").textContent, "The Quiet Meridian, Glass Hours");
  assert.equal(inner(app, "music-now", ".pos").textContent, "1:01");
  assert.equal(inner(app, "music-now", ".dur").textContent, "3:34");
  assert.match(inner(app, "music-now", ".pbar i").style.width, /^28\.\d+%$/);
  assert.equal(inner(app, "music-now", ".q").textContent, "Hi-Res · 24 bit / 96 kHz");
  assert.match(inner(app, "music-now", ".lvl").textContent, /62 dB in the room/);
  assert.match(inner(app, "music-now", ".art img").getAttribute("src"), /^http:\/\/ha\.local\/api\/media_player_proxy/);
  assert.deepEqual(services(hass), []);
  assert.equal($(app, ".top .seg"), null);              // without HiFiSync, one view
  assert.equal(MUSIC.views({ config: CONFIG }), 1);
});

// The maintainer's tablet: the right column was mostly empty, the volume at its bottom. The player
// takes the whole width; the volume and what the hi-fi draws are in it, under the transport.
test("no side column: the player card takes the page; the volume under the transport, the hi-fi's draw a small line", () => {
  const app = appOf(hassOf());
  assert.equal($(app, '[data-widget="music-side"]'), null);
  assert.deepEqual([...app.shadowRoot.querySelectorAll('.mus [data-view="now"] > *')].map((e) => e.dataset.widget), ["music-now"]);
  const css = [...app.shadowRoot.querySelectorAll("style")].map((x) => x.textContent).join("\n");
  assert.match(css, /\.mus > \[data-view\] \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);
  const now = $(app, '[data-widget="music-now"]').shadowRoot;
  const vol = now.querySelector(".pctl + .pvol");
  assert.ok(vol, "the volume right under the transport");
  assert.deepEqual([...vol.children].map((e) => e.dataset.do ?? e.className), ["quieter", "slider", "louder", "pv tab"]);
  assert.equal(vol.querySelector(".pv").textContent, "25 %");
  assert.equal(vol.querySelector('[role="slider"]').getAttribute("aria-valuenow"), "25");
  assert.equal(now.querySelector(".pdraw").textContent, "Hi-fi draws 86 W");
});

test("power meters by name in the draw line; without a meter no line", () => {
  const config = { ...CONFIG, mains: undefined, power_meters: [{ name: "Amplifier", entity: "sensor.amp_power" }] };
  const app = appOf(hassOf({ over: { "sensor.amp_power": st("120") } }), config);
  assert.equal(inner(app, "music-now", ".pdraw").textContent, "Amplifier draws 120 W");
  document.body.replaceChildren();
  const none = appOf(hassOf(), { ...CONFIG, mains: undefined });
  assert.equal(inner(none, "music-now", ".pdraw").hidden, true);
});

test("volume − and + call volume_down and volume_up once each", () => {
  const hass = hassOf();
  const app = appOf(hass);
  click(inner(app, "music-now", '[data-do="quieter"]'));
  click(inner(app, "music-now", '[data-do="louder"]'));
  assert.deepEqual(services(hass), [["media_player.volume_down", { entity_id: "media_player.living" }],
    ["media_player.volume_up", { entity_id: "media_player.living" }]]);
});

test("no 'Playing on Music' when the label adds nothing: the source app instead, else no sentence; no chip equal to the label or title", () => {
  const music = { ...CONFIG, media: { ...MEDIA, label: "Music" } };
  const app = appOf(hassOf({ player: { attrs: { app_name: "Qobuz" } } }), music);
  assert.equal($(app, ".top p").textContent, "Playing on Qobuz");
  assert.equal(inner(app, "music-now", ".where").hidden, true);
  document.body.replaceChildren();
  const bare = appOf(hassOf(), music);
  assert.equal($(bare, ".top p").textContent, "");
  document.body.replaceChildren();
  const named = appOf(hassOf());
  assert.equal($(named, ".top p").textContent, "Playing on Living room speaker");
  assert.equal(inner(named, "music-now", ".where").hidden, true);
});

test("the room's level only once: '62 dB in the room' (the wave card gets no loudness: below)", () => {
  const app = appOf(hassOf());
  assert.match(inner(app, "music-now", ".lvl").textContent, /^62 dB in the room$/);
});

test("a transport tap calls exactly one service; the no-skip service leaves out previous and next", () => {
  const hass = hassOf();
  const app = appOf(hass);
  assert.deepEqual([...$(app, '[data-widget="music-now"]').shadowRoot.querySelectorAll(".pctl [data-do]")].map((b) => b.dataset.do), ["prev", "pause", "next"]);
  click(inner(app, "music-now", '[data-do="pause"]'));
  assert.deepEqual(services(hass), [["media_player.media_pause", { entity_id: "media_player.living" }]]);
  const spotify = hassOf({ over: { "sensor.amp_service": st("Spotify") } });
  const app2 = appOf(spotify);
  assert.deepEqual([...$(app2, '[data-widget="music-now"]').shadowRoot.querySelectorAll(".pctl [data-do]")].map((b) => b.dataset.do), ["pause"]);
});

test("the volume slider calls volume_set once, when the finger lifts", () => {
  const hass = hassOf();
  const app = appOf(hass);
  const slider = inner(app, "music-now", '[role="slider"]');
  slider.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 40 });
  const fire = (type, x) => {
    const ev = new (window.PointerEvent ?? window.MouseEvent)(type, { clientX: x, clientY: 10, bubbles: true, composed: true });
    Object.defineProperty(ev, "pointerId", { value: 2 });
    slider.dispatchEvent(ev);
  };
  fire("pointerdown", 50); fire("pointermove", 100);
  assert.deepEqual(services(hass), []);
  fire("pointerup", 100);
  assert.deepEqual(services(hass), [["media_player.volume_set", { entity_id: "media_player.living", volume_level: 0.5 }]]);
});

test("visual absent: the wave in its place, no error; once defined the hosted card gets every hass", async () => {
  const hass = hassOf();
  const app = appOf(hass);
  const vis = () => inner(app, "music-now", ".vis");
  assert.equal(vis().dataset.visual, "wave");
  assert.ok(vis().querySelector("svg.sines"));
  assert.ok(vis().hasAttribute("data-playing"));
  let seen = 0;
  customElements.define("test-wave-card", class extends HTMLElement { setConfig(c) { this.config = c; } set hass(h) { seen += 1; this._h = h; } });
  await settle();
  assert.equal(vis().dataset.visual, "spectrum");
  const card = vis().querySelector("test-wave-card");
  assert.ok(card);
  assert.equal(card.config.look, "sensor.r_music_look");     // the profile binding the classic card gives it
  assert.equal(card.config.loudness, undefined);              // the page prints the level itself, once
  const before = seen;
  app.hass = { ...hass, states: { ...hass.states, "sensor.music_spectrum": st("[1,2,3]") } };
  assert.ok(seen > before);
  // The live switch off, or the select on classic: the wave again.
  app.hass = { ...hass, states: { ...hass.states, "input_boolean.r_music_live": st("off") } };
  assert.equal(vis().dataset.visual, "wave");
});

test("no visual configured: the wave, still while paused", () => {
  const config = { ...CONFIG, media: { ...MEDIA, visual_options: undefined } };
  const app = appOf(hassOf({ player: { state: "paused" } }), config);
  const vis = inner(app, "music-now", ".vis");
  assert.equal(vis.dataset.visual, "wave");
  assert.ok(!vis.hasAttribute("data-playing"));
  assert.equal($(app, ".top p").textContent, "Paused on Living room speaker");
});

test("with HiFiSync: the switch has three views; a swipe left opens System, its parts drawn", async () => {
  const hass = hassOf({ ws: () => Promise.resolve(projection()) });
  const app = appOf(hass, withHifi());
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".top .seg button")].map((b) => b.textContent), ["Now playing", "System", "Room"]);
  assert.deepEqual(hass.wsCalls, []);                     // Now playing asks HiFiSync nothing
  swipe(app, ...LEFT);
  assert.deepEqual(writes(hass), ["music/system"]);
  assert.deepEqual(services(hass), []);
  const next = { ...hass, states: { ...hass.states, "input_text.r_page": st("music/system") } };
  app.hass = next;
  assert.equal($(app, '.mus [data-view="now"]').hidden, true);
  assert.match(inner(app, "music-hifi", ".empty")?.textContent ?? "", /Waiting for HiFiSync/);
  await settle();
  assert.equal(hass.wsCalls[0].type, "domosenso_frame/lovelace_music");
  assert.equal(hass.wsCalls[0].entity, "media_player.living");
  const view = inner(app, "music-hifi", "section.hifi").shadowRoot;
  assert.equal(view.querySelector("h2").textContent, "Living room system");
  assert.equal(drawn.at(-1).page, "system");
  assert.equal($(app, ".top p").textContent, "Slow Tide through the system");
  // A swipe on the drawing is the drawing's: the app does not also step.
  assert.ok(inner(app, "music-hifi", ".ctx").hasAttribute("data-own-swipe"));
  app.remove();
});

test("the Room view counts the people on the sofa", async () => {
  const hass = hassOf({ page: "music/room", ws: () => Promise.resolve(projection()),
    over: { "sensor.bar_listeners": st("2", { people: [{ x_m: 2.5, y_m: 3.1 }, { x_m: 3, y_m: 3.2 }] }) } });
  const app = appOf(hass, withHifi());
  await settle();
  const view = inner(app, "music-hifi", "section.hifi").shadowRoot;
  assert.equal(view.querySelector(".listeners").textContent, "2 on the sofa");
  assert.equal(drawn.at(-1).page, "room");
  assert.equal(drawn.at(-1).listeners.length, 2);
  assert.equal($(app, ".top p").textContent, "Where the sound meets the sofa");
  app.remove();
});

test("without HiFiSync a System route shows Now playing and asks nothing", () => {
  const hass = hassOf({ page: "music/system" });
  const app = appOf(hass);
  assert.equal($(app, '.mus [data-view="now"]').hidden, false);
  assert.deepEqual(hass.wsCalls, []);
});
