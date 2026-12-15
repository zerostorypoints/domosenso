import "./testing/dom-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import "./media-screen-deck.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const st = (state, attributes = {}) => ({ state, attributes });

const LRC = { syncedLyrics: "[00:00.00]First line\n[00:10.00]Second line\n[00:20.00]Third line", plainLyrics: "x", instrumental: false };
let fetched = [];
globalThis.fetch = async (url) => { fetched.push(String(url)); return { ok: true, json: async () => LRC }; };

function hass(over = {}, ws = async () => ({})) {
  return {
    language: "en",
    states: {
      "media_player.lr": st("playing", { media_title: "So What", media_artist: "Miles Davis", media_album_name: "Kind of Blue", media_duration: 562,
        media_position: 12, media_position_updated_at: new Date().toISOString(), entity_picture: "/api/media_player_proxy/x", volume_level: 0.3 }),
      "sensor.level": st("-40"), "sensor.offset": st("95"), "sensor.peak": st("-26"),
      "sensor.codec": st("Free Lossless Audio Codec (FLAC 24bit)"), "sensor.bitrate": st("1364"),
      "sensor.week": st("58.3"), "sensor.tracks": st("411"), "sensor.ms_hearing_week": st("41.2"),
      "input_select.ms_view": st("Now playing"), "input_boolean.ms_rotation": st("off"), "input_number.ms_rotation_s": st("45"),
      ...over,
    },
    callApi: async () => [[]],
    callWS: ws,
  };
}
const CONFIG = { media_player: "media_player.lr", prefix: "ms", level_sensor: "sensor.level", level_offset: "sensor.offset", peak_sensor: "sensor.peak",
  codec_sensor: "sensor.codec", bitrate_sensor: "sensor.bitrate", hours_week: "sensor.week", tracks_week: "sensor.tracks",
  room_level_sensor: "sensor.room", source_totals: { Spotify: "sensor.sp", Qobuz: "sensor.qb" }, vinyl_sources: ["Analogue 1"] };

async function deck(over = {}, ws) {
  const el = document.createElement("media-screen-deck");
  el.setConfig(CONFIG);
  document.body.appendChild(el);
  el.hass = hass(over, ws);
  await wait(60);
  el.hass = hass(over, ws);
  return el;
}
const shown = (el) => [...el.shadowRoot.querySelectorAll(".view.on")].map((v) => v.classList[1]);
const q = (el, s) => el.shadowRoot.querySelector(s);

test("now playing is the unchanged card, shown by default", async () => {
  const el = await deck();
  assert.ok(q(el, "media-screen-card"));
  assert.deepEqual(shown(el), []);
  assert.ok(!q(el, ".np").classList.contains("off"));
  el.remove();
});

test("the chosen view shows; the room view has the level, its word and this week's allowance", async () => {
  const el = await deck({ "input_select.ms_view": st("Room") });
  assert.deepEqual(shown(el), ["room"]);
  assert.ok(q(el, ".np").classList.contains("off"));
  assert.equal(q(el, ".room .db .v").textContent, "55");
  assert.equal(q(el, ".room .word").textContent, "Comfortable");
  assert.equal(q(el, ".room .share b").textContent, "41 %");
  el.remove();
});

test("a view that is off falls back to now playing; one with nothing to show stays and says why", async () => {
  let el = await deck({ "input_select.ms_view": st("Room"), "input_boolean.ms_view_room": st("off") });
  assert.deepEqual(shown(el), []); el.remove();
  el = await deck({ "input_select.ms_view": st("Vinyl") });
  assert.deepEqual(shown(el), ["vinyl"]);
  assert.ok(q(el, ".vinyl").classList.contains("empty"));
  assert.equal(q(el, ".vinyl .why").textContent, "No record is playing");
  el.remove();
  el = await deck({ "input_select.ms_view": st("Vinyl") }); el.setConfig({ ...CONFIG, vinyl_sources: [] }); el.hass = el._hass;
  assert.deepEqual(shown(el), [], "no turntable: no Vinyl view to offer"); el.remove();
});

test("a filled view has no empty state", async () => {
  const el = await deck({ "input_select.ms_view": st("Room") });
  assert.ok(!q(el, ".room").classList.contains("empty"));
  el.remove();
});

test("lyrics: asked once from LRCLIB, the line at the player's position", async () => {
  fetched = [];
  const el = await deck({ "input_select.ms_view": st("Lyrics") });
  await wait(450);
  assert.deepEqual(shown(el), ["lyrics"]);
  assert.equal(fetched.length, 1);
  assert.match(fetched[0], /track_name=So\+What/);
  assert.equal(q(el, ".lyrics .cur").textContent, "Second line");
  assert.equal(q(el, ".lyrics .next").textContent, "Third line");
  el.remove();
});

test("sound: the codec as a word, the bit depth, the bitrate and the dynamics now", async () => {
  const el = await deck({ "input_select.ms_view": st("Sound") });
  assert.equal(q(el, ".sound .codec").textContent, "FLAC");
  assert.equal(q(el, ".sound .depth").textContent, "24-bit");
  assert.match(q(el, ".sound .kbps").textContent, /1 364kbps/);
  assert.match(q(el, ".sound .crest").textContent, /^14dB$/);
  el.remove();
});

test("listening: this week's hours per source from the statistics, widest first", async () => {
  const monday = new Date(); monday.setHours(1, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const ws = async () => ({ "sensor.sp": [{ start: monday.getTime(), change: 6 }], "sensor.qb": [{ start: monday.getTime(), change: 2 }], "sensor.room": [] });
  const el = await deck({ "input_select.ms_view": st("Listening") }, ws);
  await wait(50);
  const big = q(el, ".listening .hours .h .v").textContent;
  el.remove();
  assert.equal(big, "58");
});

const monday = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

test("genres: this week's genres as MusicBrainz names them, the largest first, with their hours", async () => {
  const gh = st("31.1", { week_start: monday(), week: { Jazz: 3.774, Electronic: 4.607, Ambient: 2.618, "Stoner Rock": 1.071 },
    hours: { Jazz: 5, Electronic: 6, Ambient: 3, "Stoner Rock": 1.1, Rock: 2 } });
  const el = await deck({ "input_select.ms_view": st("Genres"), "sensor.ms_genre_hours": gh });
  const rows = [...el.shadowRoot.querySelectorAll(".genres .src")].map((r) => [r.querySelector(".name").textContent, r.querySelector(".hrs").textContent]);
  const got = { shown: shown(el), big: q(el, ".genres .h .v").textContent, all: q(el, ".genres .all").textContent };
  el.remove();
  assert.deepEqual(got.shown, ["genres"]);
  assert.deepEqual(rows, [["Electronic", "4.6 h"], ["Jazz", "3.8 h"], ["Ambient", "2.6 h"], ["Stoner Rock", "1.1 h"]]);
  assert.equal(got.big, "4");
  assert.match(got.all, /5 genres/);
  assert.match(got.all, /17 h/);
});

test("genres: more than six this week, the rest as one Other row that says how many", async () => {
  const week = Object.fromEntries(["A", "B", "C", "D", "E", "F", "G", "H"].map((g, k) => [g, 8 - k]));
  const el = await deck({ "input_select.ms_view": st("Genres"), "sensor.ms_genre_hours": st("36", { week_start: monday(), week, hours: week }) });
  const names = [...el.shadowRoot.querySelectorAll(".genres .src .name")].map((n) => n.textContent);
  el.remove();
  assert.deepEqual(names, ["A", "B", "C", "D", "E", "Other (3)"]);
});

test("genres: Other has its hours but no bar, so many small genres never dwarf the real ones", async () => {
  const week = Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`G${k}`, k < 5 ? 4 - k * 0.5 : 1]));
  const el = await deck({ "input_select.ms_view": st("Genres"), "sensor.ms_genre_hours": st("40", { week_start: monday(), week, hours: week }) });
  const rows = [...el.shadowRoot.querySelectorAll(".genres .src")];
  const widths = rows.map((r) => r.querySelector(".bar b")?.style.width ?? null);
  const otherHours = rows.at(-1).querySelector(".hrs").textContent;
  el.remove();
  assert.equal(widths[0], "100.0%");   // the top genre fills its bar
  assert.equal(widths.at(-1), null);
  assert.equal(otherHours, "25 h");
});

test("genres: without genre hours the view stays empty and says why", async () => {
  const el = await deck({ "input_select.ms_view": st("Genres") });
  const got = shown(el), why = q(el, ".genres .why")?.textContent;
  el.remove();
  assert.deepEqual(got, ["genres"]);
  assert.equal(why, "No listening hours yet");
});

test("genres: a new week with nothing yet shows the genres of all time, and says so", async () => {
  const el = await deck({ "input_select.ms_view": st("Genres"),
    "sensor.ms_genre_hours": st("8", { week_start: "2000-01-03", week: { Jazz: 3 }, hours: { Jazz: 5, Rock: 3 } }) });
  const names = [...el.shadowRoot.querySelectorAll(".genres .src .name")].map((n) => n.textContent);
  const label = q(el, ".genres .wk").textContent;
  el.remove();
  assert.deepEqual(names, ["Jazz", "Rock"]);
  assert.equal(label, "genres in all");
});

test("rotation walks through the available views", async () => {
  const el = await deck({ "input_boolean.ms_rotation": st("on"), "input_number.ms_rotation_s": st("15") });
  el._since -= 16000; el._refresh();
  const got = shown(el);
  el.remove();
  assert.deepEqual(got, ["lyrics"]);
});

test("lyrics: no timed lyrics for the exact track, LRCLIB's search finds timed ones of the same length", async () => {
  const saved = globalThis.fetch; const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).includes("/api/search")) return { ok: true, json: async () => [{ id: 9, duration: 562, syncedLyrics: LRC.syncedLyrics, plainLyrics: "x" }] };
    return { ok: true, json: async () => ({ syncedLyrics: null, plainLyrics: "one\ntwo\nthree", instrumental: false }) };
  };
  const el = await deck({ "input_select.ms_view": st("Lyrics") });
  await wait(450);
  const got = [urls.length, q(el, ".lyrics .cur").textContent, q(el, ".lyrics .lines").classList.contains("untimed")];
  el.remove(); globalThis.fetch = saved;
  assert.deepEqual(got, [2, "Second line", false]);
});

test("lyrics: untimed lyrics do not pretend to follow the song — no current line, a quiet note says so", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes("/api/search")
    ? { ok: true, json: async () => [] }
    : { ok: true, json: async () => ({ syncedLyrics: null, plainLyrics: "one\ntwo\nthree\nfour", instrumental: false }) };
  const el = await deck({ "input_select.ms_view": st("Lyrics") });
  await wait(450);
  const got = [q(el, ".lyrics .lines").classList.contains("untimed"), q(el, ".lyrics .note").textContent];
  el.remove(); globalThis.fetch = saved;
  assert.deepEqual(got, [true, "Lyrics without timing: roughly here"]);
});

test("lyrics: read from across the room — no previous line, the sung line at 124, 100 or 76 px (720 px high)", async () => {
  fetched = [];
  const el = await deck({ "input_select.ms_view": st("Lyrics") });
  await wait(450);
  const got = [q(el, ".lyrics .prev"), q(el, ".lyrics .cur").textContent, q(el, ".lyrics .next").textContent];
  el.remove();
  assert.deepEqual(got, [null, "Second line", "Third line"]);
  const { viewStyle } = await import("./media-screen-views.js");
  const css = viewStyle({ height: 720, cover: 720, side: 96, inset: 56 });
  const size = (sel) => Number(css.match(new RegExp(`\\${sel} \\{[^}]*?font-size: (\\d+)px`))?.[1]);
  assert.deepEqual([size(".lyrics .cur"), size(".lyrics .cur.long"), size(".lyrics .cur.longer"), size(".lyrics .next")], [124, 100, 76, 60]);
});

test("lyrics show while music plays even when none are found, and say so", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  const el = await deck({ "input_select.ms_view": st("Lyrics"), "media_player.lr": st("playing", { media_title: "Nowhere", media_artist: "Nobody" }) });
  await wait(450);
  const got = [shown(el), q(el, ".lyrics .cur").textContent];
  el.remove(); globalThis.fetch = saved;
  assert.deepEqual(got, [["lyrics"], "No lyrics found for this track"]);
});

test("nothing playing: the clock and the statistics take turns though rotation is off", async () => {
  const idle = { "media_player.lr": st("idle"), "input_number.ms_rotation_s": st("15") };
  const el = await deck(idle);
  const first = shown(el);
  el._since -= 16000; el._refresh();
  const second = shown(el);
  el._since -= 16000; el._refresh();
  const third = shown(el);
  el.remove();
  assert.deepEqual([first, second, third], [[], ["room"], ["listening"]]);
});

test("nothing playing: a swipe moves on without changing the chosen view", async () => {
  const calls = [];
  const el = await deck({ "media_player.lr": st("idle") });
  el._hass.callService = async (...a) => calls.push(a);
  el.swipe(1);
  const got = shown(el);
  el.remove();
  assert.deepEqual(got, ["room"]);
  assert.deepEqual(calls, []);
});

test("colour boost: a pale panel gets saturation and contrast on the whole screen; none by default", async () => {
  const filterOf = (el) => (el.shadowRoot.querySelector("style").textContent.match(/:host \{[^}]*\}/) || [""])[0];
  let el = await deck();
  const plain = filterOf(el); el.remove();
  const boosted = document.createElement("media-screen-deck");
  boosted.setConfig({ ...CONFIG, colour_saturation: 130, colour_contrast: 108 });
  document.body.appendChild(boosted);
  boosted.hass = hass(); await wait(60); boosted.hass = hass();
  const got = filterOf(boosted); boosted.remove();
  assert.ok(!plain.includes("filter"));
  assert.match(got, /filter: saturate\(1\.3\) contrast\(1\.08\)/);
});

test("tone curve: a panel with washed-out midtones gets them darker (colour_gamma 130 = exponent 1.3); none by default", async () => {
  const tone = (el) => ({ fn: [...el.shadowRoot.querySelectorAll("#ms-tone feFuncR, #ms-tone feFuncG, #ms-tone feFuncB")].map((f) => f.getAttribute("exponent")),
    deck: el.shadowRoot.querySelector("style").textContent.includes("filter: url(#ms-tone)") });
  let el = await deck();
  const plain = tone(el); el.remove();
  const curved = document.createElement("media-screen-deck");
  curved.setConfig({ ...CONFIG, colour_gamma: 130 });
  document.body.appendChild(curved);
  curved.hass = hass(); await wait(60); curved.hass = hass();
  const got = tone(curved); curved.remove();
  assert.deepEqual(plain, { fn: [], deck: false });
  assert.deepEqual(got, { fn: ["1.3", "1.3", "1.3"], deck: true });
});

test("a swipe to the left goes to the next view and sets the view helper", async () => {
  const calls = [];
  const el = await deck({ "input_select.ms_view": st("Room") });
  el._hass.callService = async (...a) => calls.push(a);
  el.swipe(1);
  const got = shown(el);
  el.remove();
  assert.deepEqual(got, ["sound"]);
  assert.deepEqual(calls, [["input_select", "select_option", { entity_id: "input_select.ms_view", option: "Sound" }]]);
});

test("the listening rows: each source in its own colour, its hours beside it", async () => {
  const monday = new Date(); monday.setHours(1, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const ws = async () => ({ "sensor.sp": [{ start: monday.getTime(), change: 6 }], "sensor.qb": [{ start: monday.getTime(), change: 2 }], "sensor.room": [] });
  const el = await deck({ "input_select.ms_view": st("Listening") }, ws);
  await wait(50);
  const rows = [...el.shadowRoot.querySelectorAll(".listening .src")].map((r) => [r.querySelector(".name").textContent, r.querySelector(".hrs").textContent, r.style.getPropertyValue("--c")]);
  el.remove();
  assert.deepEqual(rows, [["Spotify", "6 h", "#86b38f"], ["Qobuz", "2 h", "#8fa9d4"]]);
});

test("sound: the album's genre with its source, only while it names the album that plays", async () => {
  let el = await deck({ "input_select.ms_view": st("Sound"), "sensor.ms_genre": st("Jazz", { album: "Kind of Blue", source: "MusicBrainz" }) });
  const shownGenre = q(el, ".sound .genre").textContent; el.remove();
  el = await deck({ "input_select.ms_view": st("Sound"), "sensor.ms_genre": st("Rock", { album: "Another Album" }) });
  const stale = q(el, ".sound .genre").textContent; el.remove();
  assert.equal(shownGenre, "Jazz, per MusicBrainz");
  assert.equal(stale, "");
});

// ---- SPEC-067 Amendment 2: the Sound map view ------------------------------------------------------

const SOUND_CFG = { ...CONFIG, floorplan_area: "living_room", spectrum_sensor: "sensor.spec" };
async function soundDeck(over = {}, ws) {
  const el = document.createElement("media-screen-deck");
  el.setConfig(SOUND_CFG);
  document.body.appendChild(el);
  el.hass = hass(over, ws);
  await wait(60);
  el.hass = hass(over, ws);
  return el;
}
// A stand-in for the floorplan component's card: it records each config it is given.
function definePlan() {
  if (customElements.get("floorplan-card")) return;
  customElements.define("floorplan-card", class extends HTMLElement {
    static soundKeys = ["sound_map", "sound_octave", "sound_live"];
    setConfig(c) { (this.configs ??= []).push(c); }
    set hass(h) { this.hassSets = (this.hassSets ?? 0) + 1; }
  });
}
const SOUND_HELPERS = { "input_select.ms_view": st("Sound map"), "input_select.ms_sound_map": st("Tone"),
  "input_select.ms_sound_octave": st("63 Hz"), "input_boolean.ms_sound_live": st("on"),
  "sensor.spec": st(Array(31).fill("-50").join(",")) };

test("sound map: no view without the floor plan card; it becomes available once the card is defined", async () => {
  const el = await soundDeck(SOUND_HELPERS);
  assert.deepEqual(shown(el), [], "no floorplan-card yet: now playing");
  definePlan();
  el.hass = hass(SOUND_HELPERS);
  await wait(30);
  assert.deepEqual(shown(el), ["sound_map"]);
  el.remove();
});

test("sound map: the view embeds the floor plan with the room alone and the helpers' map", async () => {
  definePlan();
  const el = await soundDeck(SOUND_HELPERS);
  const plan = q(el, ".sound_map .plan floorplan-card");
  assert.ok(plan, "the floor plan on the right");
  assert.deepEqual(plan.configs.at(-1), { type: "custom:floorplan-card", area: "living_room", context: false, layers: ["media"],
    edit: false, zoom: false, chips: false, tap_tips: false, values: true, wifi: false, traffic: false,
    sound_map: "tone", sound_octave: 63, sound_live: true, theme: "dark", sound_turn: "auto" });
  el.remove();
});

test("sound map: a helper change reconfigures the same floor plan element", async () => {
  definePlan();
  const el = await soundDeck(SOUND_HELPERS);
  const plan = q(el, ".sound_map .plan floorplan-card");
  const n = plan.configs.length;
  el.hass = hass({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Bass") });
  await wait(10);
  assert.equal(q(el, ".sound_map .plan floorplan-card"), plan, "the same element");
  assert.equal(plan.configs.length, n + 1, "configured once more");
  assert.equal(plan.configs.at(-1).sound_map, "bass");
  el.hass = hass({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Bass") });
  await wait(10);
  assert.equal(plan.configs.length, n + 1, "no new config without a change");
  el.remove();
});

test("sound map: without floorplan_area there is no view and no floor plan", async () => {
  definePlan();
  const el = await deck({ "input_select.ms_view": st("Sound map") });
  assert.deepEqual(shown(el), []);
  assert.equal(q(el, "floorplan-card"), null);
  el.remove();
});

test("sound map: the strip has the level now, the last 15 minutes from the statistics, and the map's name", async () => {
  definePlan();
  const ws = async (m) => (m.period === "5minute"
    ? { "sensor.room": [{ start: Date.now() - 60000, min: 48.4, mean: 60, max: 71.6 }] } : {});
  const el = await soundDeck({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Band") }, ws);
  await wait(30);
  el.hass = hass({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Band") }, ws);
  assert.equal(q(el, ".sound_map .db .v").textContent, "55");
  const figs = q(el, ".sound_map .figs").textContent;
  assert.match(figs, /48/); assert.match(figs, /72/);
  assert.equal(q(el, ".sound_map .win").textContent, "last 15 min");
  assert.equal(q(el, ".sound_map .mapline").textContent, "Band · 63 Hz");
  assert.ok(q(el, ".sound_map canvas.spec"), "the spectrum");
  el.remove();
});

test("sound map: in silence and without readings the strip shows dashes, never NaN", async () => {
  definePlan();
  const el = await soundDeck({ ...SOUND_HELPERS, "sensor.level": st("unavailable"), "sensor.room": st("unknown"),
    "media_player.lr": st("idle") });
  assert.deepEqual(shown(el), ["sound_map"], "shown with no music");
  assert.equal(q(el, ".sound_map .db .v").textContent, "–");
  assert.doesNotMatch(q(el, ".sound_map .strip").textContent, /NaN|Infinity/);
  el.remove();
});

test("review: live level samples are kept at most once a second, however often Home Assistant updates", async () => {
  definePlan();
  const el = await soundDeck(SOUND_HELPERS);
  for (let i = 0; i < 30; i++) el.hass = hass(SOUND_HELPERS);
  assert.ok(el._samples.length <= 2, `kept ${el._samples.length}`);
  el.remove();
});

test("review: the hidden floor plan gets no updates while another view shows", async () => {
  definePlan();
  const helpers = { ...SOUND_HELPERS, "input_select.ms_view": st("Room") };
  const el = await soundDeck(helpers);
  assert.deepEqual(shown(el), ["room"]);
  const plan = q(el, ".sound_map .plan floorplan-card");
  const before = plan.hassSets ?? 0;
  for (let i = 0; i < 5; i++) el.hass = hass(helpers);
  assert.equal(plan.hassSets ?? 0, before, "no hass while hidden");
  el.hass = hass(SOUND_HELPERS);
  await wait(10);
  el.hass = hass(SOUND_HELPERS);
  assert.ok(plan.hassSets > before, "updates again once shown");
  el.remove();
});

test("review: the strip's level is room_level_sensor first, as its 15-minute figures", async () => {
  definePlan();
  const el = await soundDeck({ ...SOUND_HELPERS, "sensor.room": st("61") });
  assert.equal(q(el, ".sound_map .db .v").textContent, "61");
  el.remove();
});

test("review: the other views keep their own level when the strip reads room_level_sensor", async () => {
  definePlan();
  const el = await soundDeck({ ...SOUND_HELPERS, "sensor.room": st("61"), "input_select.ms_view": st("Room") });
  assert.equal(q(el, ".room .db .v").textContent, "55", "the Room view as before");
  el.remove();
});

test("sound map: the plan's own label outlines keep the screen's field (black or light), only its card frame is clear", async () => {
  const { viewStyle } = await import("./media-screen-views.js");
  const css = viewStyle({ s: (v) => v, scale: 1 });
  const rule = css.slice(css.indexOf(".sound_map .plan floorplan-card"));
  assert.match(rule, /--ha-card-background:\s*transparent/);
  assert.match(rule, /--card-background-color:\s*var\(--field, #000\)/, "labels are outlined in the screen's field");
  assert.match(rule, /--primary-text-color:\s*var\(--ink\)/, "the plan's text in the screen's ink");
});

// ---- Fast data while the Sound map shows (the maintainer, 2026-12-12: "the refresh rate is very slow") ----

const MAP_FLAG = "input_boolean.audio_sensor_map_watching";

test("sound map: while it shows, the deck turns audio-sensor's map flag on, and off when it leaves", async () => {
  definePlan();
  const states = { ...SOUND_HELPERS, [MAP_FLAG]: st("off") };
  const el = await soundDeck(states);
  const calls = [];
  el._hass.callService = async (...a) => calls.push(a);
  el._refresh();
  assert.deepEqual(calls.at(-1), ["input_boolean", "turn_on", { entity_id: MAP_FLAG }]);
  el.hass = hass({ ...states, [MAP_FLAG]: st("on"), "input_select.ms_view": st("Room") });
  el._hass.callService = async (...a) => calls.push(a);
  el._refresh();
  assert.deepEqual(calls.at(-1), ["input_boolean", "turn_off", { entity_id: MAP_FLAG }]);
  el.remove();
});

test("sound map: the flag is left alone when another view shows and the deck never turned it on", async () => {
  definePlan();
  const el = await deck({ "input_select.ms_view": st("Room"), [MAP_FLAG]: st("on") });
  const calls = [];
  el._hass.callService = async (...a) => calls.push(a);
  el._refresh();
  assert.deepEqual(calls.filter((c) => c[2]?.entity_id === MAP_FLAG), []);
  el.remove();
});

test("sound map: without audio-sensor's flag nothing is called", async () => {
  definePlan();
  const el = await soundDeck(SOUND_HELPERS);
  const calls = [];
  el._hass.callService = async (...a) => calls.push(a);
  el._refresh();
  assert.deepEqual(calls.filter((c) => c[2]?.entity_id === MAP_FLAG), []);
  el.remove();
});

test("sound map: on Live the bars jump to a louder frame at once and fall back slowly", async () => {
  definePlan();
  const spec = (db) => st(Array(31).fill(String(db)).join(","));
  const el = await soundDeck({ ...SOUND_HELPERS, "sensor.spec": spec(-50) });
  const view = el._views.sound_map;
  const base = view.spectrumAt(Date.now())[10];
  const t0 = Date.now();
  el.hass = hass({ ...SOUND_HELPERS, "sensor.spec": spec(-30) });
  const loud = view.spectrumAt(t0)[10];
  el.hass = hass({ ...SOUND_HELPERS, "sensor.spec": spec(-50) });
  const soon = view.spectrumAt(Date.now() + 100)[10];
  const later = view.spectrumAt(Date.now() + 3000)[10];
  assert.ok(Math.abs(loud - base - 20) < 1, `a louder frame shows at once (${base} → ${loud})`);
  assert.ok(soon > loud - 6 && soon < loud, `a quieter frame falls gradually (${soon})`);
  assert.ok(later < soon - 10 && later >= base - 0.01, `and in a few seconds it is down, never under the newest (${later})`);
  el.remove();
});

test("sound map: one band jumping 20 dB does not shrink every other bar in the same frame", async () => {
  definePlan();
  const spec = (loud) => st(Array.from({ length: 31 }, (_, k) => String(k === 10 ? loud : -60)).join(","));
  const el = await soundDeck({ ...SOUND_HELPERS, "sensor.spec": spec(-50) });
  const view = el._views.sound_map, cv = view.$(".spec");
  let rects = [];
  cv.getContext = () => ({ clearRect() { rects = []; }, fillRect(x, y, w, h) { rects.push(h); }, set fillStyle(_) {} });
  view.frame();
  const before = rects[0];
  assert.ok(Math.abs(before - cv.height * 0.75) < 1, `a band 10 dB under the top stands at three quarters (${before})`);
  el.hass = hass({ ...SOUND_HELPERS, "sensor.spec": spec(-30) });
  view.frame();
  assert.ok(rects[0] > cv.height * 0.6, `the quiet bars glide, not drop to a quarter at once (${rects[0]})`);
  el.remove();
});

test("sound map: the spectrum carries the board's per-band calibration on top of its offset (SPEC-082 1b)", async () => {
  definePlan();
  const band = Array.from({ length: 31 }, (_, i) => (i === 0 ? 10.3 : i === 30 ? -12.9 : 0));
  const read = async (offsetAttrs) => {
    const el = await soundDeck({ ...SOUND_HELPERS, "input_boolean.ms_sound_live": st("off"), "sensor.offset": st("95", offsetAttrs) });
    const bands = el._soundMapData(60, Date.now() + 100).spectrum;
    el.remove();
    return bands;
  };
  const b = await read({ band_offsets: band });
  assert.ok(Math.abs(b[0] - 55.3) < 1e-6 && Math.abs(b[5] - 45) < 1e-6 && Math.abs(b[30] - 32.1) < 1e-6, String(b.slice(0, 2)));
  assert.ok(Math.abs((await read({}))[0] - 45) < 1e-6, "none: the offset alone");
  assert.ok(Math.abs((await read({ band_offsets: [1, 2] }))[0] - 45) < 1e-6, "not 31 numbers: ignored");
});

test("scheme: Light makes the deck light and hands the floor plan its light colours", async () => {
  definePlan();
  const el = await soundDeck({ ...SOUND_HELPERS, "input_select.ms_scheme": st("Light") });
  await wait(30);
  el.hass = hass({ ...SOUND_HELPERS, "input_select.ms_scheme": st("Light") });
  await wait(30);
  const plan = q(el, ".sound_map .plan floorplan-card");
  assert.equal(plan.configs.at(-1).theme, "light");
  assert.ok(q(el, ".deck").classList.contains("light"));
  el.hass = hass({ ...SOUND_HELPERS, "input_select.ms_scheme": st("Dark") });
  await wait(30);
  assert.equal(plan.configs.at(-1).theme, "dark");
  assert.ok(!q(el, ".deck").classList.contains("light"));
  el.remove();
});

// ---- SPEC-067 Amendment 3: the Sound map view on Live, in the screen's colours ---------------------

test("live: the Live map gets the screen's palette as sound_colors; other maps get none", async () => {
  definePlan();
  const el = await soundDeck({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Live") });
  await wait(30);
  const plan = q(el, ".sound_map .plan floorplan-card");
  const config = plan.configs.at(-1);
  assert.equal(config.sound_map, "live");
  const c = config.sound_colors;
  for (const k of ["ink", "ink2", "ink3", "high", "low", "fill", "field"]) assert.match(c[k], /^#[0-9a-f]{6}$/i, k);
  assert.ok(c.fill_alpha > 0 && c.fill_alpha < 1);
  el.hass = hass({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Bass") });
  await wait(10);
  assert.equal(plan.configs.at(-1).sound_colors, undefined);
  el.remove();
});

test("live: the notes' low end is the cover's second colour, or the quiet text with one hue", async () => {
  const { liveColours } = await import("./media-screen-deck.js");
  const two = liveColours({ ink: "#ffffff", ink2: "#dddddd", ink3: "#999999", tint: "#ff8800", fill: "#203060", fillAlpha: 0.2, field: "#101820" });
  assert.equal(two.high, "#ff8800");
  assert.equal(two.low, "#203060");
  assert.equal(two.fill_alpha, 0.2);
  const one = liveColours({ ink: "#ffffff", ink2: "#dddddd", ink3: "#999999", tint: "#ff8800", fill: "#ff8800", field: "#101820" });
  assert.equal(one.low, "#999999");
});

test("live: the strip's mapline names the map", async () => {
  definePlan();
  const el = await soundDeck({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Live") });
  await wait(30);
  assert.equal(q(el, ".sound_map .mapline").textContent, "Live");
  el.remove();
});

// SPEC-087: the room's modes on the Sound map view.
const MODES_HELPERS = { ...SOUND_HELPERS, "input_select.ms_sound_map": st("Modes"), "input_select.ms_sound_modes_look": st("Water") };
const MODES_DETAIL = { lead: { f: 97, note: "G2", third: 100, index: 14, decay: 0.8, decaySource: "estimated", left: 0.6 },
  ticks: [{ f: 34.3, amp: 0.2 }, { f: 97, amp: 0.4 }], source: "fine", poorFit: false, quietLines: true };

test("the Modes option maps to sound_map \"modes\" and passes sound_modes_look", async () => {
  definePlan();
  const el = await soundDeck(MODES_HELPERS);
  const plan = q(el, ".sound_map .plan floorplan-card");
  assert.equal(plan.configs.at(-1).sound_map, "modes");
  assert.equal(plan.configs.at(-1).sound_modes_look, "water");
  assert.equal(plan.configs.at(-1).legend, false, "the panel says it: no small legend on the plan");
  assert.equal(plan.configs.at(-1).sound_modes_beat, true, "SPEC-085 §8: relief pulses on the beat here");
  assert.ok(!("display_lag_ms" in plan.configs.at(-1)), "no lag key at 0");
  el.hass = hass({ ...MODES_HELPERS, "input_select.ms_sound_modes_look": st("unavailable") });
  await wait(10);
  assert.equal(plan.configs.at(-1).sound_modes_look, "relief", "relief without the helper");
  el.hass = hass({ ...MODES_HELPERS, "input_select.ms_sound_map": st("Tone") });
  await wait(10);
  assert.ok(!("sound_modes_look" in plan.configs.at(-1)), "no look key on the other maps");
  assert.ok(!("sound_modes_beat" in plan.configs.at(-1)), "no beat key on the other maps");
  assert.ok(!("legend" in plan.configs.at(-1)), "the other maps keep their legend");
  el.remove();
});

test("modes: the panel shows the card's floorplan-modes event, in the screen's language; hidden on other maps", async () => {
  definePlan();
  const el = await soundDeck(MODES_HELPERS);
  const view = q(el, ".view.sound_map");
  assert.ok(view.classList.contains("modes"), "the view in its modes layout");
  const plan = q(el, ".sound_map .plan floorplan-card");
  plan.dispatchEvent(new window.CustomEvent("floorplan-modes", { detail: MODES_DETAIL, bubbles: true, composed: true }));
  await wait(10);
  assert.equal(q(el, ".sound_map .modes-panel .note").textContent, "G2");
  assert.equal(q(el, ".sound_map .modes-panel .freq").textContent, "97.0 Hz");
  assert.equal(q(el, ".sound_map .mapline").textContent, "Room modes");
  el.hass = hass({ ...MODES_HELPERS, "input_select.ms_sound_map": st("Tone") });
  await wait(10);
  assert.ok(!view.classList.contains("modes"), "the strip layout again");
  assert.equal(q(el, ".sound_map .modes-panel").textContent.trim(), "", "the panel emptied");
  el.remove();
});

test("modes: the screen's decimal comma in Polish, and the home's number format when it names one", async () => {
  definePlan();
  const el = await soundDeck(MODES_HELPERS);
  el.hass = { ...hass(MODES_HELPERS), language: "pl" };
  const plan = q(el, ".sound_map .plan floorplan-card");
  plan.dispatchEvent(new window.CustomEvent("floorplan-modes", { detail: MODES_DETAIL, bubbles: true, composed: true }));
  await wait(10);
  assert.equal(q(el, ".sound_map .modes-panel .freq").textContent, "97,0 Hz");
  el.hass = { ...hass(MODES_HELPERS), language: "pl", locale: { language: "pl", number_format: "decimal_comma" } };
  plan.dispatchEvent(new window.CustomEvent("floorplan-modes", { detail: MODES_DETAIL, bubbles: true, composed: true }));
  await wait(10);
  assert.equal(q(el, ".sound_map .modes-panel .freq").textContent, "97,0 Hz");
  el.hass = { ...hass(MODES_HELPERS), locale: { language: "en", number_format: "comma_decimal" } };
  plan.dispatchEvent(new window.CustomEvent("floorplan-modes", { detail: MODES_DETAIL, bubbles: true, composed: true }));
  await wait(10);
  assert.equal(q(el, ".sound_map .modes-panel .freq").textContent, "97.0 Hz", "comma_decimal: 1,234.5");
  el.remove();
});

test("modes: the lead takes the plan's orange, with or without a cover", async () => {
  definePlan();
  const el = await soundDeck(MODES_HELPERS);
  assert.equal(q(el, ".deck").style.getPropertyValue("--modes-lead"), "#E07A3F", "no cover: the grey tint would not stand out");
  el._card._colours = { ...el._palette(), tint: "#2a7fd4" };
  el.hass = hass(MODES_HELPERS);
  await wait(10);
  assert.equal(q(el, ".deck").style.getPropertyValue("--modes-lead"), "#E07A3F", "a coloured cover: still the plan's orange");
  el.remove();
});

test("sound map: the deck turns the plan on every map (sound_turn auto: the longer side across the wide screen)", async () => {
  definePlan();
  const el = await soundDeck(SOUND_HELPERS);
  const plan = q(el, ".sound_map .plan floorplan-card");
  for (const map of ["Room effect", "Sound level", "Loudness", "Bass", "Band", "Tone", "Live", "Modes"]) {
    el.hass = hass({ ...MODES_HELPERS, "input_select.ms_sound_map": st(map) });
    await wait(10);
    assert.equal(plan.configs.at(-1).sound_turn, "auto", map);
  }
  el.remove();
});

test("modes: a host's frame source reaches the floor plan, before or after it is made", async () => {
  definePlan();
  const src = { subscribe: () => () => {} };
  const el = await soundDeck(MODES_HELPERS);
  el.frame_source = src;
  assert.equal(q(el, ".sound_map .plan floorplan-card").frame_source, src);
  el.remove();
  const early = document.createElement("media-screen-deck");
  early.frame_source = src;
  early.setConfig(SOUND_CFG);
  document.body.appendChild(early);
  early.hass = hass(MODES_HELPERS);
  await wait(60);
  early.hass = hass(MODES_HELPERS);
  assert.equal(q(early, ".sound_map .plan floorplan-card").frame_source, src);
  early.remove();
});

// ---- SPEC-084: the strip and the plan read the live feed ---------------------------------------------

const MAC = "aa:bb:cc:dd:ee:01";
const withDevices = (h) => ({ ...h, entities: { "sensor.spec": { device_id: "dev-front" } },
  devices: { "dev-front": { connections: [["mac", MAC.toUpperCase()]] } } });
function fakeFeed(state = "live") {
  const feed = { state, frames: new Map(), reads: 0, subs: [],
    latest(mac) { feed.reads++; return feed.frames.get(mac) ?? null; },
    status() { return feed.state; },
    subscribe(type, cb) { feed.subs.push({ type, cb }); return () => {}; },
    onDecay() {}, closed: 0, close() { feed.closed++; } };
  return feed;
}
const bandsOf = (db) => ({ bands: Float32Array.from({ length: 31 }, () => db), ageMs: 10 });
async function liveDeck(feed, over = {}, importer) {
  definePlan();
  const el = document.createElement("media-screen-deck");
  // the real openLiveFeed is async: the fake is too, so an unawaited feed is a Promise and fails
  el._importer = importer ?? (async () => ({ openLiveFeed: async () => feed }));
  el.setConfig({ ...SOUND_CFG, live_feed: "http://screen.local:8124" });
  document.body.appendChild(el);
  const h = () => withDevices(hass({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Live"), ...over }));
  el.hass = h();
  await wait(60);
  el.hass = h();
  return el;
}

test("live feed: the strip's bars come from the feed's newest frame and the map flag stays off", async () => {
  const feed = fakeFeed("live"); feed.frames.set(MAC, bandsOf(-33));
  const el = await liveDeck(feed, { [MAP_FLAG]: st("off") });
  const calls = []; el._hass.callService = (...a) => calls.push(a);
  el.hass = el._hass;
  const view = el._views.sound_map;
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())), Array(31).fill(-33 + 95));
  assert.equal(view.feedBars(), true, "instant rise on the feed");
  const before = feed.reads; view.spectrumAt(Date.now());
  assert.equal(feed.reads - before, 1, "one reading of the feed per paint");
  assert.equal(calls.filter((c) => c[1] === "turn_on").length, 0, "no map flag while live");
  el.remove();
});

test("live feed: down, or no frame for the strip's board, the bars come from spectrum_sensor as today", async () => {
  const feed = fakeFeed("down"); feed.frames.set(MAC, bandsOf(-33));
  const el = await liveDeck(feed);
  const view = el._views.sound_map;
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())).map(Math.round), Array(31).fill(45));
  assert.equal(view.feedBars(), false);
  feed.state = "live"; feed.frames.clear();
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())).map(Math.round), Array(31).fill(45), "latest() null: HA");
  el.remove();
});

test("live feed: down, the map flag behaves as today (turned on while the map shows)", async () => {
  const feed = fakeFeed("down");
  const calls = [];
  const el = await liveDeck(feed, { [MAP_FLAG]: st("off") });
  el._hass.callService = (...a) => calls.push(a);
  el._mapAt = 0; el._watchMap();
  assert.ok(calls.some((c) => c[1] === "turn_on"));
  el.remove();
});

test("live feed: a feed that flips live/stale leaves the map flag alone; 5 s of one state moves it", async () => {
  // A page that paints slowly holds frames until its tick: the feed reads stale between ticks.
  const feed = fakeFeed("live");
  const calls = [];
  const el = await liveDeck(feed, { [MAP_FLAG]: st("off") });
  el._hass.callService = (...a) => calls.push(a);
  const t0 = Date.now() + 60000;
  el._mapAt = 0; clearInterval(el._timer); // only this test's clock reads the feed
  el._watchMap(t0);
  for (let i = 1; i <= 20; i++) { feed.state = i % 2 ? "stale" : "live"; el._watchMap(t0 + i * 1000); }
  assert.deepEqual(calls.filter((c) => c[2]?.entity_id === MAP_FLAG), [], "flapping: no call");
  feed.state = "stale";
  el._watchMap(t0 + 21000); el._watchMap(t0 + 24000);
  assert.deepEqual(calls.filter((c) => c[2]?.entity_id === MAP_FLAG), [], "stale for 4 s: not yet");
  el._watchMap(t0 + 25500);
  assert.deepEqual(calls.at(-1), ["input_boolean", "turn_on", { entity_id: MAP_FLAG }], "stale for 5 s: HA's fast data");
  el.remove();
});

test("live feed: a frame from a known MAC reaches the plan's source under the device's id, the DataView unchanged", async () => {
  const feed = fakeFeed("live");
  const el = await liveDeck(feed);
  const plan = q(el, ".sound_map .plan floorplan-card");
  assert.ok(plan.frame_source, "the deck fills the plan's source");
  const got = [];
  plan.frame_source.subscribe(2, (grid, frames) => got.push([grid, frames]));
  assert.equal(feed.subs[0].type, 2);
  const dv = new DataView(new ArrayBuffer(4)), other = new DataView(new ArrayBuffer(4));
  feed.subs[0].cb(7n, new Map([[MAC, dv], ["aa:bb:cc:dd:ee:99", other]]));
  assert.equal(got.length, 1);
  assert.equal(got[0][0], 7n);
  assert.deepEqual([...got[0][1].keys()], ["dev-front"], "unknown boards dropped");
  assert.equal(got[0][1].get("dev-front"), dv, "the same DataView");
  el.remove();
});

test("live feed: an explicitly set frame_source wins", async () => {
  const feed = fakeFeed("live");
  const mine = { subscribe: () => () => {} };
  const el = await liveDeck(feed);
  el.frame_source = mine;
  assert.equal(q(el, ".sound_map .plan floorplan-card").frame_source, mine);
  el.remove();
});

test("live feed: a failed import leaves the deck on Home Assistant, logged once, nothing thrown", async () => {
  const logs = []; const orig = console.warn; console.warn = (...a) => logs.push(a);
  try {
    const el = await liveDeck(null, {}, async () => { throw new Error("no relay"); });
    await wait(20);
    for (let i = 0; i < 3; i++) el.hass = withDevices(hass(SOUND_HELPERS));
    assert.equal(logs.length, 1);
    assert.deepEqual(Array.from(el._views.sound_map.spectrumAt(Date.now())).map(Math.round), Array(31).fill(45));
    el.remove();
  } finally { console.warn = orig; }
});

test("live feed: without live_feed nothing is imported", async () => {
  definePlan();
  let imported = 0;
  const el = document.createElement("media-screen-deck");
  el._importer = async () => { imported++; return {}; };
  el.setConfig(SOUND_CFG);
  document.body.appendChild(el);
  el.hass = hass(SOUND_HELPERS);
  await wait(30);
  assert.equal(imported, 0);
  el.remove();
});

test("live feed: closed on disconnect, opened again on re-attach, the plan loses the feed's source", async () => {
  const feed = fakeFeed("live"), again = fakeFeed("live");
  let n = 0;
  const el = await liveDeck(feed, {}, async () => ({ openLiveFeed: async () => (n++ ? again : feed) }));
  const plan = q(el, ".sound_map .plan floorplan-card");
  assert.ok(plan.frame_source);
  el.remove();
  assert.equal(feed.closed, 1);
  assert.equal(plan.frame_source, null);
  document.body.appendChild(el);
  await wait(20);
  assert.equal(n, 2, "opened again");
  assert.equal(again.closed, 0);
  el.remove();
  assert.equal(again.closed, 1);
});

test("live feed: disconnected while the import is pending leaves no open feed", async () => {
  const feed = fakeFeed("live");
  let release;
  const gate = new Promise((r) => { release = r; });
  definePlan();
  const el = document.createElement("media-screen-deck");
  el._importer = async () => { await gate; return { openLiveFeed: async () => feed }; };
  el.setConfig({ ...SOUND_CFG, live_feed: "http://screen.local:8124" });
  document.body.appendChild(el);
  el.hass = withDevices(hass(SOUND_HELPERS));
  el.remove();
  release();
  await wait(20);
  assert.equal(feed.closed, 1);
  assert.equal(el._feed, undefined);
});

test("live feed: the feed's bars get the same calibration as Home Assistant's, a board's applied offsets are not added twice", async () => {
  const per = Array.from({ length: 31 }, (_, i) => i - 15);
  const over = { "sensor.offset": st("95", { band_offsets: per }), "sensor.spec": st(Array(31).fill("-50").join(",")) };
  const feed = fakeFeed("live"); feed.frames.set(MAC, bandsOf(-50));
  const el = await liveDeck(feed, over);
  const view = el._views.sound_map;
  const fromFeed = Array.from(view.spectrumAt(Date.now()));
  assert.deepEqual(fromFeed, per.map((p) => -50 + 95 + p));
  feed.state = "down";
  const fromHa = Array.from(view.spectrumAt(Date.now()));
  assert.deepEqual(fromHa.map(Math.round), fromFeed.map(Math.round), "same shape on the fallback");
  feed.state = "live"; feed.frames.set(MAC, { ...bandsOf(-50), flags: 2 });
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())), Array(31).fill(-50), "flag 2: offsets already applied");
  el.remove();
});

// ---- SPEC-093 Part A: the room source --------------------------------------------------------------

const roomOf = (db, { ageMs = 20, floor = [] } = {}) => ({ grid: 5, ageMs, boards: 3,
  bands: Float32Array.from({ length: 31 }, () => db), floor: Array.from({ length: 31 }, (_, i) => floor.includes(i)) });

test("SPEC-093: with a fresh room frame the strip's bars are the room's dB SPL, no offsets added; a floor band draws nothing", async () => {
  const feed = fakeFeed("live"); feed.frames.set(MAC, bandsOf(-33));
  feed.room = () => roomOf(52, { floor: [30] });
  const el = await liveDeck(feed);
  const view = el._views.sound_map;
  const bars = Array.from(view.spectrumAt(Date.now()));
  assert.deepEqual(bars.slice(0, 30), Array(30).fill(52));
  assert.equal(bars[30], -127.5);
  assert.equal(el._liveSource, "room");
  assert.equal(view.feedBars(), true);
  assert.equal(view.floorAt()[30], true, "the floor flags are passed along");
  el.remove();
});

test("SPEC-093: room frames stop: the board's frame at once, as today; the room again only after 3 s", async () => {
  const feed = fakeFeed("live"); feed.frames.set(MAC, bandsOf(-33));
  let room = roomOf(52);
  feed.room = () => room;
  const el = await liveDeck(feed);
  const view = el._views.sound_map;
  assert.equal(el._liveChoice(10000).source, "room");
  room = roomOf(52, { ageMs: 600 });   // stale: older than 500 ms
  assert.equal(el._liveChoice(10100).source, "board");
  assert.equal(el._liveSource, "board");
  assert.equal(el._liveChoice(10100).room, null);
  room = roomOf(52);
  assert.equal(el._liveChoice(10200).source, "board", "the room back within 3 s: the board holds");
  assert.equal(el._liveChoice(13099).source, "board");
  assert.equal(el._liveChoice(13100).source, "room");
  room = null;
  // the paint reads the deck's clock; held on the board, the strip is today's path exactly
  el._sourceChoice.since = performance.now();
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())), Array(31).fill(-33 + 95));
  assert.equal(el._liveSource, "board");
  assert.equal(view.floorAt(), null, "no floor flags from a board");
  feed.state = "down";
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())).map(Math.round), Array(31).fill(45), "then Home Assistant's");
  el.remove();
});

test("SPEC-093: room_source: false keeps the board's frames whatever the room sends", async () => {
  const feed = fakeFeed("live"); feed.frames.set(MAC, bandsOf(-33));
  let asked = 0;
  feed.room = () => { asked++; return roomOf(52); };
  definePlan();
  const el = document.createElement("media-screen-deck");
  el._importer = async () => ({ openLiveFeed: async () => feed });
  el.setConfig({ ...SOUND_CFG, live_feed: "http://screen.local:8124", room_source: false });
  document.body.appendChild(el);
  const h = () => withDevices(hass({ ...SOUND_HELPERS, "input_select.ms_sound_map": st("Live") }));
  el.hass = h(); await wait(60); el.hass = h();
  assert.deepEqual(Array.from(el._views.sound_map.spectrumAt(Date.now())), Array(31).fill(-33 + 95));
  assert.equal(el._liveSource, "board");
  assert.equal(asked, 0, "the room is not read");
  el.remove();
});

test("live feed: sound_live on with another map selected uses the feed", async () => {
  const feed = fakeFeed("live"); feed.frames.set(MAC, bandsOf(-33));
  const el = await liveDeck(feed, { "input_select.ms_sound_map": st("Tone"), "input_boolean.ms_sound_live": st("on") });
  const view = el._views.sound_map;
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())), Array(31).fill(-33 + 95));
  assert.equal(view.feedBars(), true);
  el.remove();
});

test("live feed: with the Live map and sound_live both off the bars keep Home Assistant's 10 s mean", async () => {
  const feed = fakeFeed("live"); feed.frames.set(MAC, bandsOf(-33));
  const el = await liveDeck(feed, { "input_select.ms_sound_map": st("Tone"), "input_boolean.ms_sound_live": st("off") });
  const view = el._views.sound_map;
  assert.deepEqual(Array.from(view.spectrumAt(Date.now())).map(Math.round), Array(31).fill(45));
  assert.equal(view.feedBars(), false);
  assert.equal(feed.reads, 0);
  el.remove();
});

test("live feed: the plan reads the deck's feed (one socket per page), and loses it on close", async () => {
  const feed = fakeFeed("live");
  const el = await liveDeck(feed);
  const plan = q(el, ".sound_map .plan floorplan-card");
  assert.equal(plan.live_source, feed, "the same feed object, no second socket");
  assert.equal(plan._cfg?.live_feed ?? plan.config?.live_feed, undefined, "the plan is not given live_feed");
  el.remove();
  assert.equal(plan.live_source, null);
});

// ---- SPEC-084 fix wave: import retry, hass before attach, live_feed changes ------------------------

test("live feed: a failed import of client.js is retried after 0.5 s with ?r=1, and the plan gets the feed", async () => {
  const feed = fakeFeed("live");
  const urls = [];
  let fails = 1;
  const warn = console.warn; console.warn = () => {};
  try {
    const el = await liveDeck(feed, {}, async (url) => {
      urls.push(url);
      if (fails-- > 0) throw new Error("relay not up yet");
      return { openLiveFeed: async () => feed };
    });
    assert.deepEqual(urls, ["http://screen.local:8124/client.js"]);
    assert.equal(el._feed, null);
    await wait(520);
    assert.deepEqual(urls, ["http://screen.local:8124/client.js", "http://screen.local:8124/client.js?r=1"]);
    assert.equal(el._feed, feed);
    assert.equal(q(el, ".sound_map .plan floorplan-card").live_source, feed, "the handoff to the plan still happens");
    el.remove();
    assert.equal(feed.closed, 1);
  } finally { console.warn = warn; }
});

test("live feed: the import retry stops on disconnect", async () => {
  let tries = 0;
  const warn = console.warn; console.warn = () => {};
  try {
    const el = await liveDeck(null, {}, async () => { tries++; throw new Error("down"); });
    el.remove();
    await wait(1100);
    assert.equal(tries, 1);
  } finally { console.warn = warn; }
});

test("live feed: hass set before the deck is attached, an import that resolves at once: opened on attach", async () => {
  const feed = fakeFeed("live");
  let n = 0;
  definePlan();
  const el = document.createElement("media-screen-deck");
  el._importer = async () => { n++; return { openLiveFeed: async () => feed }; };
  el.setConfig({ ...SOUND_CFG, live_feed: "http://screen.local:8124" });
  el.hass = withDevices(hass(SOUND_HELPERS));
  await wait(10);
  assert.equal(el._feed, undefined, "the early feed was closed and forgotten");
  document.body.appendChild(el);
  await wait(10);
  assert.equal(el._feed, feed, "opened on attach");
  assert.equal(feed.closed, 1, "only the early one was closed");
  el.remove();
});

test("live feed: a changed live_feed closes the feed and opens the new one", async () => {
  const one = fakeFeed("live"), two = fakeFeed("live");
  const bases = [];
  const el = await liveDeck(one, {}, async (url) => ({ openLiveFeed: async (base) => { bases.push(base); return bases.length > 1 ? two : one; } }));
  assert.equal(el._feed, one);
  el.setConfig({ ...SOUND_CFG, live_feed: "http://other.local:8124" });
  await wait(10);
  assert.equal(one.closed, 1);
  assert.deepEqual(bases, ["http://screen.local:8124", "http://other.local:8124"]);
  assert.equal(el._feed, two);
  el.setConfig({ ...SOUND_CFG });
  await wait(10);
  assert.equal(two.closed, 1, "removed: closed");
  assert.equal(el._feed, undefined);
  el.remove();
});

// ---- SPEC-085: the Rhythm view ----------------------------------------------------------------------

const LOCKED = { bpm: 121, confidence: 0.9, state: "locked", periodMs: 496, nextBeatAt: 0, beatIndex: 0, ageMs: 20 };

test("rhythm: chosen, it shows while music plays and the tracker was locked within 10 s", async () => {
  const feed = fakeFeed("live"); feed.rhythm = () => LOCKED;
  const el = await liveDeck(feed, { "input_select.ms_view": st("Rhythm") });
  el.hass = el._hass;
  assert.deepEqual(shown(el), ["rhythm"]);
  assert.ok(!q(el, ".rhythm").classList.contains("empty"));
  // the lock ends: filled for 10 s, then the view stays and says why (never now playing)
  feed.rhythm = () => null;
  el._views.rhythm.watch.at = performance.now() - 10001;
  el._refresh();
  assert.deepEqual(shown(el), ["rhythm"]);
  assert.equal(q(el, ".rhythm .why").textContent, "", "SPEC-089 A15: held 3 s before it is said");
  el._whyHold.rhythm.since -= 3000;
  el._refresh();
  assert.equal(q(el, ".rhythm .why").textContent, "Too quiet to hear the beat");
  el.remove();
});

test("rhythm: searching, nothing playing or no microphones: the view stays and says why; no live feed: no view", async () => {
  const feed = fakeFeed("live"); feed.rhythm = () => ({ ...LOCKED, state: "searching" });
  let el = await liveDeck(feed, { "input_select.ms_view": st("Rhythm") });
  assert.deepEqual(shown(el), ["rhythm"]);
  assert.equal(q(el, ".rhythm .why").textContent, "Listening for a steady beat");
  el.remove();
  const quiet = fakeFeed("live"); quiet.rhythm = () => LOCKED;
  // nothing playing: the idle round (the clock and the statistics) takes the screen, Rhythm is not in it
  el = await liveDeck(quiet, { "input_select.ms_view": st("Rhythm"), "media_player.lr": st("paused", { media_title: "So What" }) });
  assert.ok(!shown(el).includes("rhythm"));
  assert.equal(q(el, ".rhythm .why").textContent, "Nothing is playing");
  el.remove();
  const down = fakeFeed("down"); down.rhythm = () => null;
  el = await liveDeck(down, { "input_select.ms_view": st("Rhythm") });
  assert.equal(q(el, ".rhythm .why").textContent, "No live sound from the microphones");
  el.remove();
  el = await deck({ "input_select.ms_view": st("Rhythm") });
  assert.equal(el._views.rhythm, undefined, "no live_feed: no view");
  assert.deepEqual(shown(el), []);
  el.remove();
});

test("rhythm: a feed without rhythm() (an older relay) never fills the view", async () => {
  const feed = fakeFeed("live");
  const el = await liveDeck(feed, { "input_select.ms_view": st("Rhythm") });
  assert.ok(q(el, ".rhythm").classList.contains("empty"));
  el.remove();
});


// ---- SPEC-086 §4: the Mood view ---------------------------------------------------------------------

import { moodColour } from "./lib/mood.js";
const GENRE = (album = "Kind of Blue", genres = ["jazz", "modal jazz"]) => st(genres[0] ?? "unknown", { genres, album });

// The mood views' switch exists only when the package renders them (mood_views on).
async function moodDeck(over = {}, cfg = {}) {
  over = { "input_boolean.ms_view_mood": st("on"), ...over };
  const el = document.createElement("media-screen-deck");
  el.setConfig({ ...CONFIG, ...cfg });
  document.body.appendChild(el);
  el.hass = hass(over);
  await wait(60);
  el.hass = hass(over);
  return el;
}

test("mood: no view without an energy sensor or the genre sensor", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Mood") });
  assert.equal(el._views.mood, undefined);
  assert.deepEqual(shown(el), [], "not offered: now playing");
  el.remove();
});

test("mood: the genre sensor alone makes the view; chosen, it shows the album's family and genre", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE() });
  assert.ok(el._views.mood);
  assert.deepEqual(shown(el), ["mood"]);
  assert.ok(!q(el, ".mood").classList.contains("empty"));
  assert.equal(q(el, ".mood .family").textContent, "jazz & blues");
  assert.equal(q(el, ".mood .genres").textContent, "jazz · modal jazz");
  el.remove();
});

test("mood: energy_sensor alone makes the view; its % and brightness reach the colour", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Mood"), "sensor.energy": st("80", { brightness: 0.25 }) }, { energy_sensor: "sensor.energy" });
  assert.ok(el._views.mood);
  assert.deepEqual(shown(el), ["mood"]);
  assert.ok(!q(el, ".mood").classList.contains("empty"));
  assert.equal(q(el, ".mood .family").textContent, "unknown genre");
  assert.equal(q(el, ".mood").style.getPropertyValue("--mood"), moodColour({ genres: [], energy: 0.8, brightness: 0.25 }).css);
  assert.equal(q(el, ".mood").style.getPropertyValue("--blur"), "78px");
  el.remove();
});

test("mood: an album nobody knows and no energy still fill it while a titled track plays (only the track and its time)", async () => {
  let el = await moodDeck({ "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE("Bitches Brew", ["jazz fusion"]),
    "sensor.energy": st("unavailable") }, { energy_sensor: "sensor.energy" });
  assert.deepEqual(shown(el), ["mood"]);
  assert.ok(!q(el, ".mood").classList.contains("empty"), "the track is data");
  assert.equal(q(el, ".mood .family").textContent, "unknown genre", "never the old album's family");
  assert.equal(q(el, ".mood .track").textContent, "So What · Miles Davis");
  el.remove();
  // no energy_sensor at all: the genre sensor makes the view, the track fills it
  el = await moodDeck({ "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE("Bitches Brew", ["jazz fusion"]) });
  assert.ok(el._views.mood);
  assert.ok(!q(el, ".mood").classList.contains("empty"));
  el.remove();
  // playing without a title, genre or energy: nothing to show, it says why
  el = await moodDeck({ "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE("Bitches Brew", ["jazz fusion"]),
    "media_player.lr": st("playing", { media_album_name: "Kind of Blue" }) });
  assert.ok(q(el, ".mood").classList.contains("empty"));
  assert.equal(q(el, ".mood .why").textContent, "No genre and no measurement for this album");
  el.remove();
});

test("mood: nothing playing, it says so (the idle round takes the screen)", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE(),
    "media_player.lr": st("paused", { media_title: "So What", media_album_name: "Kind of Blue" }) });
  assert.ok(!shown(el).includes("mood"));
  assert.equal(q(el, ".mood .why").textContent, "Nothing is playing");
  el.remove();
});

test("mood: the option Mood and its switch", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE(), "input_boolean.ms_view_mood": st("off") });
  assert.deepEqual(shown(el), [], "switched off: now playing");
  el.remove();
});

test("mood: mood_views off (no switch rendered) offers no Mood, even with the genre sensor", async () => {
  const el = document.createElement("media-screen-deck");
  el.setConfig({ ...CONFIG, energy_sensor: "sensor.energy" });
  document.body.appendChild(el);
  const over = { "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE(), "sensor.energy": st("60") };
  el.hass = hass(over);
  await wait(60);
  el.hass = hass(over);
  assert.equal(el._views.mood, undefined);
  assert.deepEqual(shown(el), [], "now playing");
  el.remove();
});

test("mood: a quiet passage keeps the track's last energy; a new track starts over", async () => {
  const cfg = { energy_sensor: "sensor.energy" };
  const base = { "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE() };
  const el = await moodDeck({ ...base, "sensor.energy": st("80", { brightness: 0.25 }) }, cfg);
  const lit = moodColour({ genres: ["jazz", "modal jazz"], energy: 0.8, brightness: 0.25 });
  assert.equal(q(el, ".mood").style.getPropertyValue("--mood"), lit.css);
  el.hass = hass({ ...base, "sensor.energy": st("unknown") });
  await wait(20);
  assert.equal(q(el, ".mood").style.getPropertyValue("--mood"), lit.css, "silence does not brighten it");
  assert.equal(q(el, ".mood").style.getPropertyValue("--blur"), `${lit.blurPx}px`);
  const next = { ...base, "sensor.energy": st("unknown"),
    "media_player.lr": st("playing", { media_title: "Freddie Freeloader", media_artist: "Miles Davis", media_album_name: "Kind of Blue" }) };
  el.hass = hass(next);
  await wait(20);
  assert.equal(q(el, ".mood").style.getPropertyValue("--mood"), moodColour({ genres: ["jazz", "modal jazz"] }).css, "a new track: unknown again");
  el.remove();
});

// ---- SPEC-086 Amendment 1: the trace's points, kept per track and read back from the history --------

const iso = (ms) => new Date(ms).toISOString();
const ENERGY = (v, ms) => ({ state: String(v), attributes: { brightness: 0.5 }, last_updated: iso(ms), last_changed: iso(ms) });
const PLAYER = (title = "So What", posS = 12, state = "playing", at = Date.now()) => st(state, { media_title: title, media_artist: "Miles Davis",
  media_album_name: "Kind of Blue", media_duration: 562, media_position: posS, media_position_updated_at: iso(at) });

// A deck whose hass answers the history calls from `history` (and records them).
async function traceDeck(over, history = () => [[]]) {
  const calls = [];
  const make = (o) => ({ ...hass({ "input_boolean.ms_view_mood": st("on"), "input_select.ms_view": st("Mood"), "sensor.ms_genre": GENRE(), ...o }),
    callApi: async (method, path) => { calls.push([method, path]); return history(path); } });
  const el = document.createElement("media-screen-deck");
  el.setConfig({ ...CONFIG, energy_sensor: "sensor.energy" });
  document.body.appendChild(el);
  el.hass = make(over);
  await wait(60);
  el.hass = make(over);
  return { el, calls, set: async (o) => { el.hass = make(o); await wait(10); } };
}
const tracePoints = (el) => el._views.mood.traceKey[0];

test("mood trace: every change of the energy sensor while the track plays is a point at its place in the track; unknown and paused add none", async () => {
  // the player reports its position now; a reading's place is that position plus the reading's age
  const P = (pos, state = "playing", title = "So What") => PLAYER(title, pos, state, Date.now());
  const E = (v, agoS = 0) => ENERGY(v, Date.now() - agoS * 1000);
  const { el, calls, set } = await traceDeck({ "sensor.energy": E(40, 2), "media_player.lr": P(12) });
  const pts = () => tracePoints(el).map((p) => [Math.round(p.t), p.e]);
  assert.deepEqual(pts(), [[10, 0.4]]);
  await set({ "sensor.energy": el._hass.states["sensor.energy"], "media_player.lr": P(12) });
  assert.equal(tracePoints(el).length, 1, "the same reading once");
  await set({ "sensor.energy": E(55), "media_player.lr": P(22) });
  await set({ "sensor.energy": E("unknown"), "media_player.lr": P(32) });
  assert.deepEqual(pts(), [[10, 0.4], [22, 0.55]], "a quiet passage adds no point");
  await set({ "sensor.energy": E(70), "media_player.lr": P(40, "paused") });
  assert.equal(tracePoints(el).length, 2, "paused: no point");
  await set({ "sensor.energy": el._hass.states["sensor.energy"], "media_player.lr": P(40) });
  assert.equal(tracePoints(el).length, 2, "a reading taken while paused is not placed where play resumes");
  await set({ "sensor.energy": E(80, 5), "media_player.lr": P(0, "playing", "Freddie Freeloader") });
  assert.deepEqual(tracePoints(el), [], "a new track starts its own line (the reading from before it is not its)");
  await set({ "sensor.energy": E(60), "media_player.lr": P(3, "playing", "Freddie Freeloader") });
  assert.equal(tracePoints(el).length, 1);
  assert.equal(calls.length, 0, "the deck saw these tracks begin: no history read");
  assert.equal(q(el, ".mood .fig.e b").textContent, "60 %");
  el.remove();
});

test("mood trace: a pause of 2 minutes keeps the line where it was", async () => {
  const P = (pos, state = "playing") => PLAYER("So What", pos, state, Date.now());
  const E = (v) => ENERGY(v, Date.now());
  const { el, set } = await traceDeck({ "sensor.energy": E(50), "media_player.lr": { ...P(0), attributes: { ...P(0).attributes, media_duration: 300 } } });
  const P300 = (pos, state) => { const p = P(pos, state); return { ...p, attributes: { ...p.attributes, media_duration: 300 } }; };
  // each reading a little later than the last, so no two share a stamp
  let k = 1;
  const at = async (pos, state = "playing") => { await set({ "sensor.energy": ENERGY(50, Date.now() + k++), "media_player.lr": P300(pos, state) }); };
  for (const pos of [20, 40, 60]) await at(pos);
  await at(60, "paused");
  // two minutes later by the wall clock: the player says where it is, the deck believes it
  for (const pos of [80, 100, 120, 140, 160, 180]) await at(pos);
  assert.deepEqual(tracePoints(el).map((p) => Math.round(p.t)), [0, 20, 40, 60, 80, 100, 120, 140, 160, 180]);
  const d = q(el, ".mood .trace .line").getAttribute("d");
  assert.equal((d.match(/M/g) || []).length, 1, "one line");
  // the curve's end points (each segment's last pair), to the pixel: a slow machine adds milliseconds
  const ends = [d.match(/^M([\d.]+)/)[1], ...[...d.matchAll(/C(?:[\d.]+ [\d.]+ ){2}([\d.]+) [\d.]+/g)].map((m) => m[1])].map((x) => Math.round(Number(x)));
  for (const x of [0, 160, 320, 480]) assert.ok(ends.includes(x), `${x} in ${ends}`);
  el.remove();
});

test("mood trace: a replay of the same track (the player idle between, or the position back) starts a fresh trace", async () => {
  const P = (pos, state = "playing") => PLAYER("So What", pos, state, Date.now());
  let k = 1;
  const { el, set } = await traceDeck({ "sensor.energy": ENERGY(50, Date.now()), "media_player.lr": P(0) });
  const at = (pos, state = "playing") => set({ "sensor.energy": ENERGY(50, Date.now() + k++), "media_player.lr": P(pos, state) });
  await at(120); await at(240);
  assert.equal(tracePoints(el).length, 3);
  await at(0, "idle");
  await at(2);
  assert.deepEqual(tracePoints(el).map((p) => Math.round(p.t)), [2], "after idle: fresh");
  await at(100); await at(200);
  await at(30);
  assert.deepEqual(tracePoints(el).map((p) => Math.round(p.t)), [30], "a seek back: fresh");
  await at(28);
  assert.equal(tracePoints(el).length, 2, "under 5 s back is jitter, kept");
  el.remove();
});

test("mood trace: a track that began before the deck knew it is read back from its start, once, and merged", async () => {
  const now = Date.now(), start = now - 120000;
  const rows = [[{ entity_id: "sensor.energy", state: "30", last_changed: iso(start - 5000) }, { state: "unknown", last_changed: iso(start + 20000) },
    { state: "50", last_changed: iso(start + 40000) }, { state: "65", last_changed: iso(now - 1000) }]];
  const { el, calls, set } = await traceDeck({ "sensor.energy": ENERGY(65, now - 1000), "media_player.lr": PLAYER("So What", 120, "playing", now) }, () => rows);
  await wait(20);
  assert.equal(calls.length, 1);
  const [method, path] = calls[0];
  assert.equal(method, "GET");
  assert.equal(path, `history/period/${encodeURIComponent(iso(start))}?filter_entity_id=sensor.energy&minimal_response&no_attributes`);
  assert.deepEqual(tracePoints(el).map((p) => [Math.round(p.t), p.e]), [[0, 0.3], [40, 0.5], [119, 0.65]], "in track seconds, sorted, the double once");
  await set({ "sensor.energy": ENERGY(70, now + 9000), "media_player.lr": PLAYER("So What", 120, "playing", now) });
  assert.equal(calls.length, 1, "once per track");
  assert.equal(tracePoints(el).length, 4);
  assert.match(q(el, ".mood .trace .line").getAttribute("d"), /^M0 /, "the line starts at the track's start");
  el.remove();
});

test("mood trace: a failed history read leaves the live line", async () => {
  const now = Date.now();
  const { el, calls } = await traceDeck({ "sensor.energy": ENERGY(65, now), "media_player.lr": PLAYER("So What", 200, "playing", now) },
    () => { throw new Error("401"); });
  await wait(20);
  assert.equal(calls.length, 1);
  assert.deepEqual(tracePoints(el).map((p) => [Math.round(p.t), p.e]), [[200, 0.65]]);
  el.remove();
});

test("mood: the left column shows the track and its position of the duration", async () => {
  const { el } = await traceDeck({ "sensor.energy": ENERGY(65, Date.now()), "media_player.lr": PLAYER("So What", 220, "playing", Date.now()) });
  el._views.mood.frame(0, performance.now());
  assert.equal(q(el, ".mood .track").textContent, "So What · Miles Davis");
  assert.equal(q(el, ".mood .fig.pos b").textContent, "3:40");
  assert.equal(q(el, ".mood .fig.pos span").textContent, "of 9:22");
  el.remove();
});

// ---- SPEC-086 §5: the Evening view and the evening strip ---------------------------------------------

import { eveningDate } from "./lib/evening.js";
const EVENING = (tracks = [{ minutes: 30, genres: ["jazz"], energy: 40 }, { minutes: 50, genres: ["house"], energy: 70 }],
  current = { minutes: 38, genres: [], energy_sum: 0, energy_n: 0 }) =>
  st(String(tracks.length), { date: eveningDate(new Date()), tracks, current });

test("evening: no view without the evening sensor", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Evening") });
  assert.equal(el._views.evening, undefined);
  assert.deepEqual(shown(el), [], "not offered: now playing");
  el.remove();
});

test("evening: with the sensor the option Evening shows the evening's time and tracks", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Evening"), "sensor.ms_evening": EVENING() });
  assert.ok(el._views.evening);
  assert.deepEqual(shown(el), ["evening"]);
  assert.ok(!q(el, ".evening").classList.contains("empty"));
  assert.equal(q(el, ".evening .time").textContent, "1 h 58 min");
  assert.equal(q(el, ".evening .count").textContent, "3 tracks");
  assert.equal(el.shadowRoot.querySelectorAll(".evening .bands b").length, 3);
  el.remove();
});

test("evening: another evening's attributes leave it empty, and it says why", async () => {
  const old = EVENING(); old.attributes.date = "2020-01-01";
  const el = await moodDeck({ "input_select.ms_view": st("Evening"), "sensor.ms_evening": old });
  assert.deepEqual(shown(el), ["evening"]);
  assert.ok(q(el, ".evening").classList.contains("empty"));
  assert.equal(q(el, ".evening .why").textContent, "Nothing played this evening yet");
  el.remove();
});

test("evening: its switch off, the option shows now playing", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Evening"), "sensor.ms_evening": EVENING(), "input_boolean.ms_view_evening": st("off") });
  assert.deepEqual(shown(el), []);
  el.remove();
});

test("evening strip: off by default, none drawn", async () => {
  const el = await moodDeck({ "sensor.ms_evening": EVENING() });
  assert.equal(q(el, ".estrip"), null);
  el.remove();
});

test("evening strip: on, 8 px of the same bands along the bottom of every view but Evening", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Room"), "sensor.ms_evening": EVENING() }, { evening_strip: true });
  const strip = q(el, ".estrip");
  assert.ok(strip, "the strip");
  assert.equal(strip.parentElement, q(el, ".deck"), "over the views, not in one: no view's layout moves");
  assert.equal(strip.querySelectorAll("b").length, 3);
  const css = el.shadowRoot.querySelector("style").textContent;
  assert.match(css, /\.estrip \{[^}]*position: absolute;[^}]*bottom: 0;[^}]*height: 8px/);
  assert.ok(!strip.classList.contains("off"), "on Room");
  // the same colours as the view's own bands
  const view = [...el.shadowRoot.querySelectorAll(".evening .bands b")].map((b) => b.style.getPropertyValue("--c"));
  assert.deepEqual([...strip.querySelectorAll("b")].map((b) => b.style.getPropertyValue("--c")), view);
  el.hass = hass({ "input_select.ms_view": st("Evening"), "sensor.ms_evening": EVENING() });
  assert.deepEqual(shown(el), ["evening"]);
  assert.ok(strip.classList.contains("off"), "not on the Evening view");
  el.hass = hass({ "input_select.ms_view": st("Now playing"), "sensor.ms_evening": EVENING() });
  assert.ok(!strip.classList.contains("off"), "on now playing too");
  el.remove();
});

test("evening strip: redrawn only when the sensor changes", async () => {
  const ev = EVENING();
  const el = await moodDeck({ "sensor.ms_evening": ev }, { evening_strip: true });
  const first = q(el, ".estrip b");
  el.hass = hass({ "sensor.ms_evening": ev });
  assert.equal(q(el, ".estrip b"), first, "same attributes: the same nodes");
  el.hass = hass({ "sensor.ms_evening": EVENING(undefined, { minutes: 39, genres: [], energy_sum: 0, energy_n: 0 }) });
  assert.notEqual(q(el, ".estrip b"), first, "the current track grew: drawn again");
  el.remove();
});

// ---- SPEC-090: the Room curve view ------------------------------------------------------------------------

const RCM = ["aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11", "aa:bb:cc:dd:ee:12", "aa:bb:cc:dd:ee:13"];
const rcBump = (at, db) => Array.from({ length: 39 }, (_, i) => +(db * Math.exp(-(((i - at) / 2) ** 2))).toFixed(2));
const rcB = (mac, db, peak) => ({ mac, db, coherence: new Array(39).fill(0.9), delay_ms: 2, ready: true, minutes: 42, peak });
const RC_STATE = (state = "ready", minutes = 42) => st(String(minutes), { state, reference: RCM[0], horizon: "long", minutes, needed_minutes: 10,
  notes: Array.from({ length: 39 }, (_, i) => +(440 * 2 ** ((21 + i - 69) / 12)).toFixed(1)),
  boards: state === "one_board" ? [] : [rcB(RCM[1], rcBump(7, 9), { note: "E1", hz: 41.2, db: 9 }), rcB(RCM[2], rcBump(20, -14), { note: "F2", hz: 87.3, db: -14 }),
    rcB(RCM[3], rcBump(30, 4), { note: "F#3", hz: 185, db: 4 })] });
const RC_DEVICES = { d1: { name: "Audio Sofa", connections: [["mac", RCM[1]]] }, d2: { name: "Audio Desk", connections: [["mac", RCM[2]]] },
  d3: { name: "Audio Door", connections: [["mac", RCM[3]]] }, d0: { name: "Audio Shelf", connections: [["mac", RCM[0]]] } };
async function rcDeck(over = {}, cfg = {}) {
  over = { "input_boolean.ms_view_room_curve": st("on"), "input_select.ms_view": st("Room curve"), ...over };
  const el = document.createElement("media-screen-deck");
  el.setConfig({ ...CONFIG, room_curve_sensor: "sensor.rc", ...cfg });
  document.body.appendChild(el);
  const h = () => ({ ...hass(over), devices: RC_DEVICES });
  el.hass = h();
  await wait(60);
  el.hass = h();
  el.again = () => { el.hass = h(); };
  return el;
}

test("room curve: no view without room_curve_sensor; the option shows now playing", async () => {
  const el = await moodDeck({ "input_select.ms_view": st("Room curve") });
  assert.equal(el._views.room_curve, undefined);
  assert.deepEqual(shown(el), []);
  el.remove();
});

test("room curve: chosen and ready it shows the board that differs most, named by Home Assistant; room_curve_board overrides", async () => {
  let el = await rcDeck({ "sensor.rc": RC_STATE() });
  assert.deepEqual(shown(el), ["room_curve"]);
  assert.ok(!q(el, ".room_curve").classList.contains("empty"));
  assert.equal(q(el, ".room_curve .peak .v").textContent, "−14 dB");
  assert.equal(q(el, ".room_curve .line").textContent, "Desk vs Shelf · 42 min", "the reference named too (SPEC-090 Amendment 2)");
  assert.deepEqual([...el.shadowRoot.querySelectorAll(".room_curve .chips span")].map((c) => c.textContent), ["Sofa", "Desk", "Door"]);
  assert.equal(q(el, ".room_curve .chips span.on").textContent, "Desk");
  assert.equal(q(el, ".room_curve .model").textContent, "", "no floor plan: no model line");
  el.remove();
  el = await rcDeck({ "sensor.rc": RC_STATE() }, { room_curve_board: "AA:BB:CC:DD:EE:11" });
  assert.equal(q(el, ".room_curve .line").textContent, "Sofa vs Shelf · 42 min");
  el.remove();
});

test("room curve: the floor plan's places pick the farthest board once; its model gives the model line", async () => {
  const el = await rcDeck({ "sensor.rc": RC_STATE() });
  const asked = [];
  el._plan = {
    boardPositions: () => new Map([[RCM[0], { x: 0, y: 0 }], [RCM[1], { x: 1, y: 1 }], [RCM[2], { x: 2, y: 0 }], [RCM[3], { x: 5, y: 4 }]]),
    modelTransfer: (ref, mac, notes) => { asked.push([ref, mac, notes.length]); return rcBump(30, 4).map((v) => v + 1); },
  };
  el.again();
  assert.equal(q(el, ".room_curve .chips span.on").textContent, "Door", "the farthest from the reference");
  assert.deepEqual(asked[0], [RCM[0], RCM[3], 39]);
  assert.equal(q(el, ".room_curve .model").textContent, "model: fits ±3 dB");
  el._plan.boardPositions = () => new Map([[RCM[0], { x: 0, y: 0 }], [RCM[1], { x: 9, y: 9 }], [RCM[3], { x: 5, y: 4 }]]);
  el.again();
  assert.equal(q(el, ".room_curve .chips span.on").textContent, "Door", "fixed: it does not move to another board");
  el.remove();
});

test("room curve: listening, one board and no analysis say why; nothing playing keeps the curve", async () => {
  let el = await rcDeck({ "sensor.rc": RC_STATE("listening", 4.6) });
  assert.deepEqual(shown(el), ["room_curve"]);
  assert.ok(q(el, ".room_curve").classList.contains("empty"));
  assert.equal(q(el, ".room_curve .why").textContent, "Listening: 4 of 10 minutes");
  el.remove();
  el = await rcDeck({ "sensor.rc": RC_STATE("one_board") });
  assert.equal(q(el, ".room_curve .why").textContent, "One microphone: Boomy notes shows its room");
  el.remove();
  el = await rcDeck({});
  assert.deepEqual(shown(el), ["room_curve"], "offered without a reading: it stays chosen");
  assert.equal(q(el, ".room_curve .why").textContent, "No analysis from the screen host");
  el.remove();
  // nothing playing: the idle round takes the screen, with Room curve among its views, filled
  el = await rcDeck({ "sensor.rc": RC_STATE(), "media_player.lr": st("idle") });
  assert.ok(el._turn().available.includes("room_curve"), "in the idle round");
  assert.ok(!q(el, ".room_curve").classList.contains("empty"), "the room's curve with nothing playing");
  el.remove();
});

// ---- SPEC-091: the Room curve's before and after ------------------------------------------------------------

const RC_CMP = (over = {}) => {
  const s = RC_STATE();
  const pair = (db) => ({ db, coherence: new Array(39).fill(0.9) });
  const board = (mac, at, db) => ({ mac, before: pair(rcBump(at, db)), after: pair(rcBump(at, db / 2)), changed: [{ note: "E1", hz: 41.2, db: -4.2 }] });
  s.attributes.compare = { since: "2026-12-14T21:30:00Z", state: "ready", before_minutes: 42, after_minutes: 14.6, needed_minutes: 10,
    spread_before: 4.1, spread_after: 2.3, boards: [board(RCM[1], 7, 9), board(RCM[2], 20, -14), board(RCM[3], 30, 4)], ...over };
  return s;
};

test("room curve compare: the deck shows the comparison in the view; listening says how far after the mark it is", async () => {
  let el = await rcDeck({ "sensor.rc": RC_CMP() });
  assert.deepEqual(shown(el), ["room_curve"]);
  assert.ok(!q(el, ".room_curve").classList.contains("empty"));
  assert.equal(q(el, ".room_curve .peak .v").textContent, "−1.8 dB");
  assert.equal(q(el, ".room_curve .peak .note").textContent, "more");
  assert.equal(q(el, ".room_curve .line").textContent, "Desk: after vs before · 15 min");
  assert.equal(q(el, ".room_curve .model").textContent, "E1 −4 dB");
  el.remove();
  el = await rcDeck({ "sensor.rc": RC_CMP({ state: "listening", after_minutes: 3.4, spread_after: null }) });
  assert.ok(q(el, ".room_curve").classList.contains("empty"));
  assert.equal(q(el, ".room_curve .why").textContent, "Comparing: 3 of 10 minutes after the mark");
  assert.ok(q(el, ".room_curve").classList.contains("comparing"));
  el.remove();
  el = await rcDeck({ "sensor.rc": RC_CMP({ state: "listening", after_minutes: 12, spread_after: null }) });
  assert.equal(q(el, ".room_curve .why").textContent, "Comparing: the bass is not clear enough yet");
  el.remove();
});

// ---- SPEC-092: the Track landscape and the track footer ---------------------------------------------

import { landscapeSensor } from "./testing/landscape-fixture.mjs";

async function landscapeDeck(over = {}, cfg = {}) {
  const el = document.createElement("media-screen-deck");
  el.setConfig({ ...CONFIG, landscape_sensor: "sensor.live_sound_landscape", ...cfg });
  document.body.appendChild(el);
  el.hass = hass(over); await wait(30); el.hass = hass(over);
  return el;
}
// the deck's player started 12 s before now; a landscape of 15 columns up to now
const lsNow = () => landscapeSensor({ n: 15, until: Date.now() });

test("track landscape: no view without landscape_sensor; the option shows now playing", async () => {
  const el = await deck({ "input_select.ms_view": st("Track landscape") });
  assert.equal(el._views.track_landscape, undefined);
  assert.deepEqual(shown(el), []);
  el.remove();
});

test("track landscape: chosen it shows the track's picture; unavailable it says why and stays", async () => {
  let el = await landscapeDeck({ "input_select.ms_view": st("Track landscape"), "sensor.live_sound_landscape": lsNow() });
  assert.deepEqual(shown(el), ["track_landscape"]);
  assert.ok(!q(el, ".track_landscape").classList.contains("empty"));
  assert.equal(q(el, ".track_landscape .tfoot .tt").textContent, "So What", "the footer's line");
  assert.equal(el._views.track_landscape.drawn.columns, 3, "the 3 columns since the track began 12 s ago");
  el.remove();
  el = await landscapeDeck({ "input_select.ms_view": st("Track landscape"), "sensor.live_sound_landscape": st("unavailable") });
  assert.deepEqual(shown(el), ["track_landscape"]);
  assert.equal(q(el, ".track_landscape .why").textContent, "No live-sound board");
  el.remove();
});

test("track landscape: rotation takes it only with 30 s of the track's columns", async () => {
  const el = await landscapeDeck({ "sensor.live_sound_landscape": lsNow() });
  assert.equal(el._ctx.landscape, false, "12 s: not yet");
  assert.ok(!el._available().includes("track_landscape"));
  const later = hass({ "sensor.live_sound_landscape": lsNow() });
  later.states["media_player.lr"].attributes.media_position = 40;
  el.hass = later;
  assert.equal(el._ctx.landscape, true);
  assert.ok(el._available().includes("track_landscape"));
  el.remove();
});

test("track footer: the music views show the playing track; track_footer false keeps the old caption", async () => {
  let el = await deck({ "input_select.ms_view": st("Sound") });
  assert.equal(q(el, ".sound .tfoot .tt").textContent, "So What");
  assert.equal(q(el, ".sound .tfoot .ta").textContent, "Miles Davis");
  assert.equal(q(el, ".sound .tfoot .t1").textContent, "9:22");
  el.remove();
  el = document.createElement("media-screen-deck");
  el.setConfig({ ...CONFIG, track_footer: false });
  document.body.appendChild(el); el.hass = hass({ "input_select.ms_view": st("Sound") });
  assert.equal(q(el, ".sound .tfoot"), null);
  assert.ok(q(el, ".sound .caption"), "the old caption");
  el.remove();
});

test("a view that throws in its frame does not stop the loop", () => {
  const el = document.createElement("media-screen-deck");
  let calls = 0;
  const asked = [];
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => { asked.push(cb); return asked.length; };
  const quiet = console.error; console.error = () => {};
  try {
    el._views = { boom: { frame() { calls += 1; throw new Error("boom"); } } };
    el._current = "boom"; el._loop = true; el._last = 0;
    el._frame(16);
    assert.equal(calls, 1);
    assert.equal(asked.length, 1, "the next frame is still asked for");
    asked.shift()(32);
    assert.equal(calls, 2);
  } finally { globalThis.requestAnimationFrame = raf; console.error = quiet; el._loop = false; }
});

test("SPEC-089 A15: a live view that was filled says why only after the reason held 3 s; filled again, at once", () => {
  const el = document.createElement("media-screen-deck");
  assert.equal(el._heldWhy("spectrum", "no_feed", 0), "no_feed", "never filled yet: at once");
  assert.equal(el._heldWhy("spectrum", null, 100), null);
  assert.equal(el._heldWhy("spectrum", "no_feed", 200), null, "a moment's gap: nothing flashes");
  assert.equal(el._heldWhy("spectrum", null, 400), null, "the frames are back");
  assert.equal(el._heldWhy("spectrum", "no_feed", 500), null);
  assert.equal(el._heldWhy("spectrum", "no_feed", 3400), null, "under 3 s");
  assert.equal(el._heldWhy("spectrum", "no_feed", 3500), "no_feed", "held 3 s: said");
  assert.equal(el._heldWhy("spectrum", "nothing_playing", 3600), "nothing_playing", "then any reason at once");
  assert.equal(el._heldWhy("key_spectrum", null, 0), null);
  assert.equal(el._heldWhy("key_spectrum", "no_feed", 10), null, "each view on its own");
  assert.equal(el._heldWhy("lyrics", null, 0), null);
  assert.equal(el._heldWhy("lyrics", "nothing_playing", 10), "nothing_playing", "views without a live feed: as before");
});
