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

test("a view that is off, or has nothing to show, falls back to now playing", async () => {
  let el = await deck({ "input_select.ms_view": st("Room"), "input_boolean.ms_view_room": st("off") });
  assert.deepEqual(shown(el), []); el.remove();
  el = await deck({ "input_select.ms_view": st("Vinyl") });
  assert.deepEqual(shown(el), []); el.remove();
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

test("rotation walks through the available views", async () => {
  const el = await deck({ "input_boolean.ms_rotation": st("on"), "input_number.ms_rotation_s": st("15") });
  el._since -= 16000; el._refresh();
  const got = shown(el);
  el.remove();
  assert.deepEqual(got, ["lyrics"]);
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
