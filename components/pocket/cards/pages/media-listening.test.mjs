// SPEC-068: Media | Lyrics | Sound | Week, the compact player row, the media screen from the phone
// ("On the screen", Screen settings), the format line and the track sheet, the translation.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import * as page from "./media-page.js";
import * as screenSheet from "../lib/screen-strip.js";
import * as trackSheet from "../lib/track-sheet.js";
import { SCREEN_VIEWS, allowance, listeningWeek, mediaScreenOf, optionOf, statisticIds, statsStart, viewOf } from "../lib/listening.js";
import { forgetLyrics, forgetTranslations, parseAnswer, translateLyrics } from "../lib/lyrics.js";
import { config as demo, baseStates, st, hassOf, ctxOf, text, texts } from "../testing/demo-home.mjs";

const ALL = 1 | 2 | 4 | 8 | 16 | 32 | 16384;
const SPEAKER = "media_player.living_room_speaker";
const P = "living_room_media";
const NOW = Date.parse("2026-12-06T20:00:41.000Z");   // a Sunday evening
const HOUR = 3600000;

const speaker = (state = "playing", attributes = {}) => st(state, {
  friendly_name: "Living room speaker", media_title: "Harbour Lights", media_artist: "The Paper Boats",
  media_album_name: "Slower Rhymes", media_duration: 248, media_position: 10, media_position_updated_at: "2026-12-06T20:00:31.000Z",
  volume_level: 0.32, supported_features: ALL, ...attributes });

const LISTENING = {
  component: "media-screen", prefix: P, media_player: SPEAKER, hours_week: "sensor.hours_week", tracks_week: "sensor.tracks_week",
  room_level: "sensor.room_db", hearing_week: `sensor.${P}_hearing_week`, hearing_dose: `sensor.${P}_sound_dose`,
  codec: "sensor.codec", bitrate: "sensor.bitrate", level: "sensor.level_fs", peak: "sensor.peak_fs",
  screen_power: "input_boolean.living_room_screen",
  sources: { Spotify: "sensor.spotify_total", Vinyl: "sensor.vinyl_total" },
  quality: { "Hi-res": "sensor.hires_total", Lossy: "sensor.lossy_total" },
};

const screenStates = (changes = {}) => ({
  [`sensor.${P}_screen_content`]: st("Living room media", { screen_content: 1, component: "media-screen", label: "Living room media",
    path: "/living-room-media/0", prefix: P, views: ["now_playing", "lyrics", "room", "listening"] }),
  [`sensor.${P}_listening`]: st("12.5", LISTENING),
  [`input_select.${P}_view`]: st("Now playing", { options: ["Now playing", "Lyrics", "Room", "Sound", "Listening", "Vinyl"] }),
  [`input_boolean.${P}_rotation`]: st("on"),
  [`input_select.${P}_layout`]: st("Sleeve", { options: ["Sleeve", "Record", "Diary", "Passage", "Portrait"] }),
  [`input_number.${P}_lyrics_offset`]: st("0", { min: -5, max: 5, step: 0.25, unit_of_measurement: "s" }),
  [`input_boolean.${P}_view_lyrics`]: st("on"), [`input_boolean.${P}_view_vinyl`]: st("off"),
  "input_boolean.living_room_screen": st("on"),
  "sensor.hours_week": st("12.5", { last_period: "29" }), "sensor.tracks_week": st("286"),
  [`sensor.${P}_hearing_week`]: st("38.2"),
  "sensor.codec": st("Free Lossless Audio Codec (FLAC 24bit)"), "sensor.bitrate": st("2117"),
  "sensor.level_fs": st("-24"), "sensor.peak_fs": st("-9"), "sensor.room_db": st("58"),
  ...changes,
});

const states = (changes = {}) => ({ ...baseStates(), [SPEAKER]: speaker(), ...changes });

function ctxWith({ changes = {}, screen = true, settings = {}, cfg = demo, home, lang } = {}) {
  const hass = hassOf(states({ ...(screen ? screenStates() : {}), ...changes }));
  hass.callWS = async (m) => { hass.ws = [...(hass.ws ?? []), m]; return hass.answer?.(m) ?? null; };
  const ctx = ctxOf({ hass, cfg, routeId: "living_room", lang });
  ctx.settings = settings;
  ctx.saved = [];
  ctx.saveSettings = (patch) => { ctx.saved.push(patch); Object.assign(ctx.settings, patch); return Promise.resolve(); };
  if (home) ctx.home = home;
  return ctx;
}

function mount(ctx) {
  const el = page.render(ctx);
  el._media.now = () => NOW;
  el._media.fetch = ctx.fetch ?? (() => Promise.resolve({ ok: false, status: 404 }));
  ctx.redraw = () => page.update(el, ctx);
  document.body.appendChild(el);
  page.update(el, ctx);
  return el;
}

const tabs = (el) => [...el.querySelectorAll(".seg button")].filter((b) => !b.hidden).map(text);
const tab = (el, id) => el.querySelector(`.seg [data-tab="${id}"]`).click();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  document.body.replaceChildren();
  forgetLyrics();
  forgetTranslations();
});

test("the media screen is found by its screen content sensor; its listening sensor named", () => {
  const ctx = ctxWith();
  const screen = mediaScreenOf(ctx.hass);
  assert.equal(screen.prefix, P);
  assert.deepEqual(screen.views, ["now_playing", "lyrics", "room", "listening"]);
  assert.equal(screen.listening.hours_week, "sensor.hours_week");
  assert.equal(mediaScreenOf(hassOf(baseStates())), null);
  // As Home Assistant holds a template sensor's attributes: the contract's 1 as "1"; every view off.
  const held = hassOf({ ...screenStates(), [`sensor.${P}_screen_content`]: st("x", { screen_content: "1", component: "media-screen", prefix: P, views: [] }) });
  assert.deepEqual(mediaScreenOf(held).views, ["now_playing"]);
  assert.deepEqual(statisticIds(LISTENING).sort(), ["sensor.hires_total", `sensor.${P}_sound_dose`, "sensor.lossy_total",
    "sensor.room_db", "sensor.spotify_total", "sensor.vinyl_total"]);
  assert.equal(statsStart(new Date(NOW)).getDay(), 1, "last week's Monday");
});

test("views: each only with its data; without a media screen and a track, Media alone", () => {
  assert.deepEqual(tabs(mount(ctxWith())), ["Media", "Lyrics", "Room", "Sound", "Week"]);
  document.body.replaceChildren();
  const idle = mount(ctxWith({ screen: false, changes: { [SPEAKER]: speaker("idle", { media_title: undefined }) } }));
  assert.deepEqual(tabs(idle), ["Media"]);
  assert.ok(idle.querySelector(".seg").hidden);
});

test("every view but Media starts with the compact player: play-pause and the volume as a number", async () => {
  const ctx = ctxWith();
  const el = mount(ctx);
  assert.ok(el.querySelector(".compact").hidden, "not on Media");
  tab(el, "week");
  const row = el.querySelector(".compact");
  assert.ok(!row.hidden && el.querySelector(".player").hidden);
  assert.equal(text(row.querySelector(".ti b")), "Harbour Lights");
  assert.equal(text(row.querySelector(".cv span")), "32");
  assert.equal(row.querySelector(".cp").getAttribute("aria-label"), "Pause");
  row.querySelector(".vup").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["media_player", "volume_set", { entity_id: SPEAKER, volume_level: 0.34 }]);
  assert.equal(text(row.querySelector(".cv span")), "34", "shown at once");
  row.querySelector(".cp").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["media_player", "media_play_pause", { entity_id: SPEAKER }]);
  const css = el.querySelector("style").textContent;
  assert.match(css, /\.media \.compact \.cp \{[^}]*width: 48px; height: 48px;/);
  assert.match(css, /\.media \.compact \.cv button \{ width: 44px; height: 44px;/);
});

test("On the screen: a chip per view that is on, the current one filled; a chip sets the view and stops rotation", () => {
  const ctx = ctxWith();
  const el = mount(ctx);
  assert.equal(text(el.querySelector(".screen .sec")), "On the screen");
  assert.deepEqual(texts(el, ".screen .chip"), ["Now playing", "Lyrics", "Room", "Listening"]);
  assert.equal(el.querySelector(".screen .chip[aria-pressed=true]").textContent, "Now playing");
  assert.equal(el.querySelector(".screen .sw-rotation .switch").getAttribute("aria-checked"), "true");
  assert.ok(!el.querySelector(".screen .sw-power").hidden);
  el.querySelectorAll(".screen .chip")[2].click();
  assert.deepEqual(ctx.raw.calls.slice(-2), [
    ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Room" }],
    ["input_boolean", "turn_off", { entity_id: `input_boolean.${P}_rotation` }]]);
  assert.equal(el.querySelector(".screen .chip[aria-pressed=true]").textContent, "Room", "optimistic");
  assert.equal(el.querySelector(".screen .sw-rotation .switch").getAttribute("aria-checked"), "false");
});

test("On the screen: a failed call rolls the chip back with the toast; rotation off is not turned off again", async () => {
  const ctx = ctxWith({ changes: { [`input_boolean.${P}_rotation`]: st("off") } });
  ctx.raw.callService = () => Promise.reject(new Error("no"));
  const el = mount(ctx);
  const errors = [];
  el.addEventListener("pocket-error", (e) => errors.push(e.detail.key));
  el.querySelectorAll(".screen .chip")[1].click();
  assert.equal(el.querySelector(".screen .chip[aria-pressed=true]").textContent, "Lyrics");
  await settle();
  assert.equal(el.querySelector(".screen .chip[aria-pressed=true]").textContent, "Now playing");
  assert.deepEqual(errors, ["card.pocket.screen.error"]);
});

test("no media screen: no strip, no format line, no show-on-screen action", () => {
  const el = mount(ctxWith({ screen: false }));
  assert.ok(el.querySelector(".screen").hidden);
  assert.ok(el.querySelector(".fmt").hidden);
  tab(el, "lyrics");
  assert.ok(el.querySelector(".onscreen").hidden);
});

test("Screen settings: the helpers as drop-down rows and switches; a pick is sent at once", () => {
  const ctx = ctxWith();
  const el = mount(ctx);
  el.querySelector(".screen .more").click();
  assert.deepEqual(ctx.sheets.at(-1), { kind: "screen", prefix: P, title: "Screen settings" });
  const sheet = screenSheet.render(ctx, ctx.sheets.at(-1));
  const visible = [...sheet.querySelectorAll(".row")].filter((r) => !r.hidden).map((r) => text(r.querySelector(".name")));
  assert.deepEqual(visible, ["Layout", "Rotation", "Lyrics timing", "Lyrics", "Vinyl"]);
  const timing = sheet.querySelector(".pick-lyricsOffset select");
  assert.equal(timing.options.length, 41, "-5 to 5 s in quarter seconds");
  const layout = sheet.querySelector(".pick-layout select");
  layout.value = "Diary";
  layout.dispatchEvent(new Event("change"));
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_select", "select_option", { entity_id: `input_select.${P}_layout`, option: "Diary" }]);
  sheet.querySelector(".view-vinyl .switch").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_boolean", "turn_on", { entity_id: `input_boolean.${P}_view_vinyl` }]);
});

test("the format line in the media screen's words opens the track sheet; nothing invented", () => {
  const ctx = ctxWith({ changes: { "sensor.peak_fs": st("unavailable") } });
  const el = mount(ctx);
  assert.equal(text(el.querySelector(".fmt span")), "FLAC 24-bit · 2 117 kbps");
  el.querySelector(".fmt").click();
  assert.equal(ctx.sheets.at(-1).kind, "track");
  const sheet = trackSheet.render(ctx, ctx.sheets.at(-1));
  const rows = [...sheet.querySelectorAll(".row")].filter((r) => !r.hidden).map((r) => [text(r.querySelector(".n")), text(r.querySelector(".v"))]);
  assert.deepEqual(rows, [["Format", "FLAC"], ["Bit depth", "24-bit"], ["Bitrate", "2 117 kbps"]]);
});

test("Lyrics: LRCLIB's lines, the current one 0.8 s early; a tap seeks; Show on screen sets Lyrics", async () => {
  const asked = [];
  const ctx = ctxWith();
  ctx.fetch = (url) => {
    asked.push(url);
    return Promise.resolve({ ok: true, status: 200,
      json: async () => ({ syncedLyrics: "[00:05.00]Morning light across the harbour\n[00:19.50]Paper boats and borrowed time\n[00:30.00]Every window holds a different weather" }) });
  };
  const el = mount(ctx);
  tab(el, "lyrics");
  assert.equal(text(el.querySelector(".lyrics .say")), "Looking for the lyrics…");
  await settle();
  await settle();
  assert.match(asked[0], /lrclib\.net\/api\/get\?track_name=Harbour\+Lights&artist_name=The\+Paper\+Boats/);
  // 10 s at 20:00:31, now 20:00:41: 20 s in; with the lead the second line (19.5) is current.
  assert.deepEqual(texts(el, ".lyrics .ln.now"), ["Paper boats and borrowed time"]);
  assert.equal(el.querySelectorAll(".lyrics .ln.past").length, 1);
  assert.equal(text(el.querySelector(".lyrics .credit")), "Lyrics from LRCLIB");
  el.querySelectorAll(".lyrics .ln")[2].click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["media_player", "media_seek", { entity_id: SPEAKER, seek_position: 30 }]);
  assert.ok(el.querySelector(".translate").hidden, "no translator in this home");
  el.querySelector(".onscreen").click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Lyrics" }]);
});

test("Lyrics: not found, instrumental and a failed request in the media screen's words", async () => {
  for (const [answer, words] of [
    [{ ok: false, status: 404 }, "No synced lyrics found for this track."],
    [{ ok: true, status: 200, json: async () => ({ instrumental: true }) }, "Instrumental"],
    [{ ok: false, status: 500 }, "The lyrics could not be loaded. They are tried again with the next track."],
  ]) {
    forgetLyrics();
    document.body.replaceChildren();
    const ctx = ctxWith();
    ctx.fetch = () => Promise.resolve(answer);
    const el = mount(ctx);
    tab(el, "lyrics");
    await settle();
    await settle();
    assert.equal(text(el.querySelector(".lyrics .say")), words);
  }
});

test("translation: the whole song at once by the home's ai_task, labelled, cached per person", async () => {
  const ctx = ctxWith({ settings: { lyricsTranslate: true }, cfg: { ...demo, translation: "ai_task.local" },
    changes: { "ai_task.local": st("unknown") } });
  ctx.lang = "pl";
  ctx.t = ctxOf({ lang: "pl" }).t;
  let stored = null;
  ctx.raw.answer = (m) => {
    if (m.type === "frontend/get_user_data") return { value: stored };
    if (m.type === "frontend/set_user_data") { stored = m.value; return null; }
    if (m.type === "call_service") return { response: { data: '```json\n{"language": "en", "lines": ["Poranne światło nad portem", "Papierowe łódki i pożyczony czas"]}\n```' } };
    return null;
  };
  ctx.fetch = () => Promise.resolve({ ok: true, status: 200,
    json: async () => ({ syncedLyrics: "[00:05.00]Morning light across the harbour\n[00:19.50]Paper boats and borrowed time" }) });
  const el = mount(ctx);
  tab(el, "lyrics");
  for (let i = 0; i < 6; i++) await settle();
  const call = ctx.raw.ws.find((m) => m.type === "call_service");
  assert.equal(call.service_data.entity_id, "ai_task.local");
  assert.match(call.service_data.instructions, /into Polish/);
  assert.match(call.service_data.instructions, /\["Morning light across the harbour","Paper boats and borrowed time"\]/);
  assert.ok(!el.querySelector(".translate").hidden);
  assert.deepEqual(texts(el, ".lyrics .ln i"), ["Poranne światło nad portem", "Papierowe łódki i pożyczony czas"]);
  assert.equal(text(el.querySelector(".lyrics .credit")), "Tłumaczenie maszynowe · Tekst z LRCLIB");
  assert.equal(stored.tracks[0].lang, "pl");
  // Another device: the cache answers, the translator is not asked again.
  forgetTranslations();
  const before = ctx.raw.ws.filter((m) => m.type === "call_service").length;
  const again = await translateLyrics(ctx.raw, { entity: "ai_task.local", lang: "pl",
    track: { title: "Harbour Lights", artist: "The Paper Boats", album: "Slower Rhymes", duration: 248 },
    lines: [{ t: 5, text: "a" }, { t: 19.5, text: "b" }] });
  assert.deepEqual(again.lines, ["Poranne światło nad portem", "Papierowe łódki i pożyczony czas"]);
  assert.equal(ctx.raw.ws.filter((m) => m.type === "call_service").length, before);
  // The toggle is the person's.
  el.querySelector(".translate").click();
  assert.deepEqual(ctx.saved.at(-1), { lyricsTranslate: false });
  assert.equal(el.querySelectorAll(".lyrics .ln i").length, 0);
});

test("translation: a song already in the person's language offers none; an answer out of line is refused", async () => {
  assert.equal(parseAnswer('{"language":"en","lines":["a"]}', 2), null, "one line per line");
  assert.deepEqual(parseAnswer({ language: "DE-ch", lines: ["x"] }, 1), { language: "de", lines: ["x"] });
  assert.equal(parseAnswer("not json", 1), null);
  const hass = { callWS: async (m) => (m.type === "call_service" ? { response: { data: { language: "en", lines: ["x"] } } } : { value: null }) };
  const result = await translateLyrics(hass, { entity: "ai_task.x", lang: "en", track: { title: "T", artist: "A" }, lines: [{ t: 0, text: "x" }] });
  assert.deepEqual(result, { same: true, lines: [] });
});

test("translator: Settings → Media's choice over the input; none switches it off; only an ai_task Home Assistant has", () => {
  const ctx = ctxWith({ cfg: { ...demo, translation: "ai_task.input" }, changes: { "ai_task.input": st("unknown"), "ai_task.store": st("unknown") } });
  assert.equal(page.translatorOf(ctx), "ai_task.input");
  ctx.home = { media: { translation: "ai_task.store" } };
  assert.equal(page.translatorOf(ctx), "ai_task.store");
  ctx.home = { media: { translation: "none" } };
  assert.equal(page.translatorOf(ctx), null);
  ctx.home = { media: { translation: "ai_task.gone" } };
  assert.equal(page.translatorOf(ctx), null);
});

// Hourly rows as recorder/statistics_during_period gives them (start in ms).
const rows = (from, hours, f) => Array.from({ length: hours }, (_, k) => ({ start: from + k * HOUR, ...f(k, from + k * HOUR) }));

test("Room: the level now with its word; the rolling week's allowance as a ring with seven days' bars, today's peak, the evenings", async () => {
  const ctx = ctxWith({ cfg: { ...demo } });
  const start = new Date(NOW); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - 6);
  // 0.016 Pa2h an hour from 19 to 23 h each day: 0.08 a day = 5 % of 1.6
  const dose = rows(start.getTime(), 7 * 24, (k) => ({ change: k % 24 >= 19 ? 0.016 : 0 }));
  const level = rows(start.getTime(), 7 * 24, (k) => ({ mean: 60, min: 40, max: 70 + (k % 24 === 20 ? 6 : 0) }));
  ctx.raw.answer = (m) => (m.type === "recorder/statistics_during_period"
    ? { [`sensor.${P}_sound_dose`]: dose, "sensor.room_db": level } : null);
  const el = mount(ctx);
  tab(el, "room");
  await settle();
  const ask = ctx.raw.ws.find((m) => m.type === "recorder/statistics_during_period");
  assert.deepEqual(ask.types, ["mean", "min", "max", "change"]);
  const hearing = el.querySelector(".hearing");
  assert.ok(!hearing.hidden);
  assert.deepEqual([hearing.querySelector(".now b"), hearing.querySelector(".now small"), hearing.querySelector(".now .word")].map(text), ["58", "dB now", "Comfortable"]);
  assert.equal(text(hearing.querySelector(".words b")), "35 % of this week's listening allowance");
  assert.ok(!hearing.classList.contains("used"));
  assert.equal(hearing.querySelectorAll(".day").length, 7);
  assert.ok(hearing.querySelector(".day:last-child").classList.contains("today"));
  assert.equal(text(hearing.querySelector(".peak span:last-child")), "76 dB");
  hearing.querySelector(".days").click();
  assert.equal(ctx.sheets.at(-1).entity, "sensor.room_db");
  assert.equal(allowance([], new Date(NOW)).share, 0);
});

test("Room: from 100 % the fair colour and one line; before it, the statistics missing, the sensor's share", () => {
  const ctx = ctxWith({ changes: { [`sensor.${P}_hearing_week`]: st("104") } });
  const el = mount(ctx);
  tab(el, "room");
  const hearing = el.querySelector(".hearing");
  assert.equal(text(hearing.querySelector(".words b")), "104 % of this week's listening allowance");
  assert.ok(hearing.classList.contains("used"));
  assert.equal(text(hearing.querySelector(".used-line")), "This week's allowance is used: lower the volume or rest your ears.");
  assert.match(el.querySelector("style").textContent, /\.media \.hearing\.used \.ring \.arc \{ stroke: var\(--warn\); \}/);
});

test("Week: this week against last week, sources in the screen's colours, quality, when you listen", async () => {
  const ctx = ctxWith();
  const monday = new Date(NOW); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - 6);
  const lastMonday = monday.getTime() - 7 * 24 * HOUR;
  const at21 = (k, t) => ({ change: new Date(t).getHours() === 21 ? 1 : 0 });
  const stats = {
    "sensor.spotify_total": rows(lastMonday, 14 * 24, at21),
    "sensor.vinyl_total": rows(monday.getTime(), 7 * 24, (k, t) => ({ change: new Date(t).getHours() === 20 ? 0.5 : 0 })),
    "sensor.hires_total": rows(monday.getTime(), 7 * 24, at21), "sensor.lossy_total": rows(monday.getTime(), 7 * 24, (k) => ({ change: 0 })),
  };
  ctx.raw.answer = (m) => (m.type === "recorder/statistics_during_period" ? stats : null);
  const el = mount(ctx);
  tab(el, "week");
  await settle();
  const week = el.querySelector(".week");
  assert.equal(text(week.querySelector(".big b")), "12.5 h");
  assert.equal(text(week.querySelector(".big .last")), "29 h last week", "the hours sensor's last period");
  assert.equal(text(week.querySelector(".tracks")), "286 tracks");
  assert.deepEqual(texts(week, ".src .name"), ["Spotify", "Vinyl"]);
  assert.deepEqual(texts(week, ".src .h"), ["7 h", "3.5 h"]);
  assert.equal(week.querySelector(".src .bar i.now").style.background, "#86b38f", "Spotify's fixed colour");
  assert.equal(text(week.querySelector(".qtext")), "Hi-res 100 %");
  const bars = [...week.querySelectorAll(".clock i")].map((i) => parseInt(i.style.height, 10));
  assert.equal(bars.length, 24);
  assert.equal(bars[21], 64);
  week.querySelector(".src").click();
  assert.deepEqual(ctx.sheets.at(-1), { kind: "trend", entity: "sensor.spotify_total", title: "Spotify", digits: 1, range: "30d" });
  const w = listeningWeek(stats, { sources: { Spotify: "sensor.spotify_total" } }, { states: {} }, new Date(NOW));
  assert.equal(w.lastWeek, 7, "without a last period: the sources' last week");
  el.querySelector(".onscreen").click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Listening" }]);
});

test("a sideways swipe moves between the views that are there", () => {
  const ctx = ctxWith();
  const el = mount(ctx);
  const swipe = (from, to) => {
    for (const [type, x] of [["pointerdown", from], ["pointermove", from + (to - from) / 4], ["pointerup", to]]) {
      el.dispatchEvent(new window.PointerEvent(type, { clientX: x, clientY: 300, pointerId: 1, bubbles: true }));
    }
  };
  swipe(300, 100);
  assert.equal(el.querySelector(".seg [aria-pressed=true]").textContent, "Lyrics");
  swipe(300, 100);
  swipe(300, 100);
  swipe(300, 100);
  assert.equal(el.querySelector(".seg [aria-pressed=true]").textContent, "Week");
  swipe(300, 100);
  assert.equal(el.querySelector(".seg [aria-pressed=true]").textContent, "Week", "the last one stays");
  swipe(100, 300);
  assert.equal(el.querySelector(".seg [aria-pressed=true]").textContent, "Sound");
});

test("Sound: the stream as the media screen shows it: format, bitrate now, dynamics now (crest), level now", () => {
  const ctx = ctxWith();
  const el = mount(ctx);
  tab(el, "sound");
  const stream = el.querySelector(".stream");
  assert.ok(!stream.hidden);
  assert.deepEqual(texts(stream, ":scope > div > b"), ["FLAC", "2 117 kbps", "15 dB", "58 dB"]);
  assert.equal(text(stream.querySelector(".format .sub")), "24-bit");
  assert.equal(text(stream.querySelector(".crest .k")), "Dynamics now, crest in the room");
  assert.equal(stream.querySelector(".crest .gauge i").style.width, "60.0%");
  el.querySelector(".onscreen").click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Sound" }]);
});

test("Sound: no peak sensor, no dynamics: a dash, not 0 dB", () => {
  const el = mount(ctxWith({ changes: { "sensor.peak_fs": st("unavailable") } }));
  tab(el, "sound");
  assert.equal(text(el.querySelector(".stream .crest b")), "—");
  assert.equal(el.querySelector(".stream .crest .gauge i").style.width, "0%");
});

test("a TV app: Lyrics say there are none, the title is the source, the artwork the screen's logo", () => {
  const tv = st("playing", { friendly_name: "Living room speaker", media_title: "", media_artist: "", source: "Amp · TV (Apple TV)",
    supported_features: ALL, volume_level: 0.3 });
  const ctx = ctxWith({ changes: { [SPEAKER]: tv,
    [`sensor.${P}_listening`]: st("12.5", { ...LISTENING, logos: { "Apple TV": "/local/logos/tv.svg" } }) } });
  const el = mount(ctx);
  assert.equal(text(el.querySelector(".player .title")), "Apple TV");
  assert.equal(el.querySelector(".art img").getAttribute("src"), "/local/logos/tv.svg");
  assert.ok(tabs(el).includes("Lyrics"));
  tab(el, "lyrics");
  assert.equal(text(el.querySelector(".lyrics .say")), "No synced lyrics found for this track.");
  assert.equal(el.querySelector(".compact img").getAttribute("src"), "/local/logos/tv.svg");
});

test("the strip's switch rows are not styled as the title's round power button", () => {
  const el = mount(ctxWith());
  assert.equal(el.querySelector(".screen .power"), null);
  assert.ok(el.querySelector(".screen .sw-power .name"));
});

test("Week: this week's genres from the media screen's genre hours, the largest first; last week's are not shown", async () => {
  const { renderWeek } = await import("../lib/week-view.js");
  const now = new Date(2026, 11, 10, 20, 0);   // a Thursday
  const states = { "sensor.ms_genre_hours": st("12.5", { week_start: "2026-12-07", week: { Jazz: 4.2, Electronic: 6.1, Ambient: 0.02 } }) };
  const w = listeningWeek({}, { genre_hours: "sensor.ms_genre_hours" }, { states }, now);
  assert.deepEqual(w.genres.map((g) => g.label), ["Electronic", "Jazz"]);
  const old = listeningWeek({}, { genre_hours: "sensor.ms_genre_hours" }, { states: { "sensor.ms_genre_hours": st("1", { week_start: "2026-11-30", week: { Rock: 3 } }) } }, now);
  assert.deepEqual(old.genres, []);
  const ctx = ctxOf();
  const week = renderWeek(ctx);
  week.update(ctx, w);
  assert.deepEqual(texts(week.el, ".genres .name"), ["Electronic", "Jazz"]);
  assert.deepEqual(texts(week.el, ".genres .h"), ["6.1 h", "4.2 h"]);
  assert.equal(text(week.el.querySelector(".genres h4")), "Genres");
});

// ---- SPEC-067 Amendment 2: the media screen's Sound map ------------------------------------------

const soundStates = (map = "Room effect") => ({
  [`sensor.${P}_screen_content`]: st("Living room media", { screen_content: 1, component: "media-screen", label: "Living room media",
    path: "/living-room-media/0", prefix: P, views: ["now_playing", "room", "listening", "sound_map"] }),
  [`input_boolean.${P}_view_sound_map`]: st("on"),
  [`input_select.${P}_sound_map`]: st(map, { options: ["Room effect", "Sound level", "Loudness", "Bass", "Band", "Tone"] }),
  [`input_select.${P}_sound_octave`]: st("125 Hz", { options: ["31.5 Hz", "63 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"] }),
  [`input_boolean.${P}_sound_live`]: st("off"),
});
const sheetOf = (ctx) => { const el = mount(ctx); el.querySelector(".screen .more").click(); return screenSheet.render(ctx, ctx.sheets.at(-1)); };
const shownRows = (sheet) => [...sheet.querySelectorAll(".row")].filter((r) => !r.hidden).map((r) => text(r.querySelector(".name")));

test("Sound map: a chip when the screen lists the view; it sets the view to Sound map", () => {
  const ctx = ctxWith({ changes: soundStates() });
  const el = mount(ctx);
  assert.deepEqual(texts(el, ".screen .chip"), ["Now playing", "Room", "Listening", "Sound map"]);
  el.querySelectorAll(".screen .chip")[3].click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Sound map" }]);
});

test("Genres: a chip after Listening when the screen lists the view; it sets the view to Genres", () => {
  const states = soundStates();
  states[`sensor.${P}_screen_content`].attributes.views = ["now_playing", "room", "listening", "genres", "sound_map"];
  states[`input_boolean.${P}_view_genres`] = st("on");
  const ctx = ctxWith({ changes: states });
  const el = mount(ctx);
  assert.deepEqual(texts(el, ".screen .chip"), ["Now playing", "Room", "Listening", "Genres", "Sound map"]);
  el.querySelectorAll(".screen .chip")[3].click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Genres" }]);
});

test("Rhythm: a chip after Sound when the screen lists the view; it sets the view to Rhythm (SPEC-085)", () => {
  const states = soundStates();
  states[`sensor.${P}_screen_content`].attributes.views = ["now_playing", "room", "sound", "rhythm", "listening", "sound_map"];
  states[`input_boolean.${P}_view_rhythm`] = st("on");
  const ctx = ctxWith({ changes: states });
  const el = mount(ctx);
  assert.deepEqual(texts(el, ".screen .chip"), ["Now playing", "Room", "Sound", "Rhythm", "Listening", "Sound map"]);
  el.querySelectorAll(".screen .chip")[3].click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Rhythm" }]);
  assert.ok(shownRows(sheetOf(ctxWith({ changes: states }))).includes("Rhythm"), "its switch in Screen settings");
});

test("Room curve: a chip right after Boomy notes when the screen lists the view; it sets the view; its switch (SPEC-090)", () => {
  assert.equal(optionOf("room_curve"), "Room curve");
  assert.equal(viewOf("Room curve"), "room_curve");
  const states = soundStates();
  states[`sensor.${P}_screen_content`].attributes.views = ["now_playing", "room", "sound", "boomy", "room_curve", "listening", "sound_map"];
  states[`input_boolean.${P}_view_boomy`] = st("on");
  states[`input_boolean.${P}_view_room_curve`] = st("on");
  const ctx = ctxWith({ changes: states });
  const el = mount(ctx);
  assert.deepEqual(texts(el, ".screen .chip"), ["Now playing", "Room", "Sound", "Boomy notes", "Room curve", "Listening", "Sound map"]);
  el.querySelectorAll(".screen .chip")[4].click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Room curve" }]);
  assert.ok(shownRows(sheetOf(ctxWith({ changes: states }))).includes("Room curve"), "its switch in Screen settings");
});

test("Mood and Evening: chips after Rhythm and Listening when the screen lists the views; they set the view (SPEC-086)", () => {
  assert.deepEqual(SCREEN_VIEWS, ["now_playing", "lyrics", "room", "sound", "rhythm", "spectrum", "track_landscape", "key_spectrum", "boomy", "room_curve", "mood", "listening", "evening", "genres", "sound_map", "vinyl"]);
  assert.equal(optionOf("mood"), "Mood");
  assert.equal(optionOf("track_landscape"), "Track landscape");
  assert.equal(optionOf("key_spectrum"), "Key spectrum");
  assert.equal(optionOf("boomy"), "Boomy notes");
  assert.equal(viewOf("Evening"), "evening");
  const states = soundStates();
  states[`sensor.${P}_screen_content`].attributes.views = ["now_playing", "mood", "listening", "evening", "sound_map"];
  states[`input_boolean.${P}_view_mood`] = st("on");
  states[`input_boolean.${P}_view_evening`] = st("on");
  const ctx = ctxWith({ changes: states });
  const el = mount(ctx);
  assert.deepEqual(texts(el, ".screen .chip"), ["Now playing", "Mood", "Listening", "Evening", "Sound map"]);
  el.querySelectorAll(".screen .chip")[1].click();
  assert.deepEqual(ctx.raw.calls.at(-2), ["input_select", "select_option", { entity_id: `input_select.${P}_view`, option: "Mood" }]);
  const rows = shownRows(sheetOf(ctxWith({ changes: states })));
  assert.ok(rows.includes("Mood") && rows.includes("Evening"), "their switches in Screen settings");
});

test("Sound map: Screen settings gain the view's switch, the map and Live; the octave only on Band", () => {
  let sheet = sheetOf(ctxWith({ changes: soundStates() }));
  let rows = shownRows(sheet);
  assert.ok(rows.includes("Sound map"), "the view's switch");
  assert.ok(rows.includes("Map") && rows.includes("Live"));
  assert.ok(!rows.includes("Octave"), "no octave unless Band");
  assert.deepEqual([...sheet.querySelector(".pick-soundMap select").options].map((o) => o.textContent),
    ["Room effect", "Sound level", "Loudness", "Bass", "Band", "Tone"]);
  sheet = sheetOf(ctxWith({ changes: soundStates("Band") }));
  rows = shownRows(sheet);
  assert.ok(rows.includes("Octave"));
});

test("Sound map: a pick is sent at once; Live is a switch", () => {
  const ctx = ctxWith({ changes: soundStates() });
  const sheet = sheetOf(ctx);
  const map = sheet.querySelector(".pick-soundMap select");
  map.value = "Tone";
  map.dispatchEvent(new Event("change"));
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_select", "select_option", { entity_id: `input_select.${P}_sound_map`, option: "Tone" }]);
  sheet.querySelector(".soundLive .switch").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_boolean", "turn_on", { entity_id: `input_boolean.${P}_sound_live` }]);
});

test("Sound map: without its helpers no Map, Octave or Live row", () => {
  const rows = shownRows(sheetOf(ctxWith()));
  for (const name of ["Map", "Octave", "Live", "Sound map"]) assert.ok(!rows.includes(name), name);
});

test("Sound map: Screen settings list each audio board's 'left out' switch; a tap sends at once", () => {
  const boards = {
    "input_boolean.lr_centre_sound_map_left_out": st("off", { friendly_name: "Living room · centre left out of sound maps" }),
    "input_boolean.lr_back_sound_map_left_out": st("on", { friendly_name: "Living room · back left out of sound maps" }),
  };
  const ctx = ctxWith({ changes: { ...soundStates(), ...boards } });
  const sheet = sheetOf(ctx);
  assert.equal(text(sheet.querySelector(".left-h")), "Left out of the map");
  const rows = [...sheet.querySelectorAll(".left .row")];
  assert.deepEqual(rows.map((r) => text(r.querySelector(".name"))), ["Living room · back", "Living room · centre"]);
  assert.equal(rows[0].querySelector(".switch").getAttribute("aria-checked"), "true");
  rows[1].querySelector(".switch").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_boolean", "turn_on", { entity_id: "input_boolean.lr_centre_sound_map_left_out" }]);
});

test("Sound map: no 'left out' list without the Sound map or without boards", () => {
  const boards = { "input_boolean.lr_centre_sound_map_left_out": st("off", { friendly_name: "Living room · centre left out of sound maps" }) };
  assert.ok(sheetOf(ctxWith({ changes: boards })).querySelector(".left-h").hidden);
  assert.ok(sheetOf(ctxWith({ changes: soundStates() })).querySelector(".left-h").hidden);
});

// ---- The Sound map's own rows under the view chips (the maintainer, 2026-12-12: "too deep") --------

const onSoundMap = (map = "Room effect", extra = {}) => ({ ...soundStates(map), [`input_select.${P}_view`]: st("Sound map",
  { options: ["Now playing", "Lyrics", "Room", "Sound", "Listening", "Sound map", "Vinyl"] }), ...extra });

test("On the screen: while the screen shows the Sound map, its Map chips and Live sit under the view chips", () => {
  const el = mount(ctxWith({ changes: onSoundMap() }));
  const box = el.querySelector(".screen .soundmap");
  assert.ok(box && !box.hidden, "the Sound map's rows");
  assert.deepEqual(texts(box, ".sm-map .chip"), ["Room effect", "Sound level", "Loudness", "Bass", "Band", "Tone"]);
  assert.equal(box.querySelector(".sm-map .chip[aria-pressed=true]").textContent, "Room effect");
  assert.ok(box.querySelector(".sm-octave").hidden, "no octaves unless Band");
  assert.ok(!box.querySelector(".sw-live").hidden);
});

test("On the screen: another view hides the Sound map's rows", () => {
  const el = mount(ctxWith({ changes: { ...soundStates(), [`input_select.${P}_view`]: st("Room") } }));
  assert.ok(el.querySelector(".screen .soundmap").hidden);
});

test("On the screen: a map chip sets the map at once and leaves the view; on Band the octaves show", () => {
  const ctx = ctxWith({ changes: onSoundMap() });
  const el = mount(ctx);
  const chips = el.querySelectorAll(".screen .sm-map .chip");
  chips[5].click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_select", "select_option", { entity_id: `input_select.${P}_sound_map`, option: "Tone" }]);
  assert.equal(el.querySelector(".screen .sm-map .chip[aria-pressed=true]").textContent, "Tone", "optimistic");
  const band = mount(ctxWith({ changes: onSoundMap("Band") }));
  const octaves = band.querySelector(".screen .sm-octave");
  assert.ok(!octaves.hidden);
  assert.deepEqual(texts(octaves, ".chip"), ["31.5 Hz", "63 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"]);
});

test("On the screen: an octave chip and the Live switch send at once", () => {
  const ctx = ctxWith({ changes: onSoundMap("Band") });
  const el = mount(ctx);
  el.querySelectorAll(".screen .sm-octave .chip")[1].click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_select", "select_option", { entity_id: `input_select.${P}_sound_octave`, option: "63 Hz" }]);
  el.querySelector(".screen .sw-live .switch").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_boolean", "turn_on", { entity_id: `input_boolean.${P}_sound_live` }]);
});

test("On the screen: no Sound map rows without its helpers", () => {
  const el = mount(ctxWith({ changes: { [`input_select.${P}_view`]: st("Sound map") } }));
  assert.ok(el.querySelector(".screen .soundmap")?.hidden ?? true);
});

// ---- Light or dark (the maintainer, 2026-12-12: the glossy screen cannot be read in the sun) -------

const withScheme = (scheme = "Dark", extra = {}) => ({ ...soundStates(), [`input_select.${P}_view`]: st("Room"),
  [`input_select.${P}_scheme`]: st(scheme, { options: ["Dark", "Light", "Auto"] }), ...extra });

test("On the screen: Light or dark chips under the view chips, whatever the view; a chip sets it at once", () => {
  const ctx = ctxWith({ changes: withScheme() });
  const el = mount(ctx);
  const row = el.querySelector(".screen .scheme");
  assert.ok(row && !row.hidden);
  assert.equal(text(row.querySelector(".sm-label")), "Light or dark");
  assert.deepEqual(texts(row, ".chip"), ["Dark", "Light", "By daylight"]);
  assert.equal(row.querySelector(".chip[aria-pressed=true]").textContent, "Dark");
  row.querySelectorAll(".chip")[1].click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_select", "select_option", { entity_id: `input_select.${P}_scheme`, option: "Light" }]);
});

test("On the screen: no scheme helper, no row; Screen settings list it too", () => {
  const el = mount(ctxWith({ changes: soundStates() }));
  assert.ok(el.querySelector(".screen .scheme").hidden);
  assert.ok(shownRows(sheetOf(ctxWith({ changes: withScheme() }))).includes("Light or dark"));
});

// ---- SPEC-087: the Modes map's look (input_select.<prefix>_sound_modes_look) ---------------------

const withLook = (map, look = "Relief") => ({ ...soundStates(map),
  [`input_select.${P}_sound_map`]: st(map, { options: ["Room effect", "Sound level", "Loudness", "Bass", "Band", "Tone", "Live", "Modes"] }),
  [`input_select.${P}_sound_modes_look`]: st(look, { options: ["Relief", "Water", "Wind"] }) });

test("Modes: Screen settings show the look only while the map is Modes, its options translated", () => {
  assert.ok(!shownRows(sheetOf(ctxWith({ changes: withLook("Tone") }))).includes("Look"), "no look on another map");
  const sheet = sheetOf(ctxWith({ changes: withLook("Modes", "Water") }));
  assert.ok(shownRows(sheet).includes("Look"));
  assert.ok(!shownRows(sheet).includes("Octave"));
  const select = sheet.querySelector(".pick-soundModesLook select");
  assert.deepEqual([...select.options].map((o) => o.textContent), ["Relief", "Water light", "Wind"]);
  assert.equal(select.value, "Water");
  assert.equal([...sheet.querySelector(".pick-soundMap select").options].at(-1).textContent, "Room modes");
});

test("Modes: a look picked in Screen settings is sent at once", () => {
  const ctx = ctxWith({ changes: withLook("Modes") });
  const select = sheetOf(ctx).querySelector(".pick-soundModesLook select");
  select.value = "Wind";
  select.dispatchEvent(new Event("change"));
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_select", "select_option", { entity_id: `input_select.${P}_sound_modes_look`, option: "Wind" }]);
});

test("Modes: without the look helper no Look row, on Modes too", () => {
  const states = withLook("Modes");
  delete states[`input_select.${P}_sound_modes_look`];
  assert.ok(!shownRows(sheetOf(ctxWith({ changes: states }))).includes("Look"));
});

test("On the screen: on Modes the look chips sit under the map chips and send at once; elsewhere hidden", () => {
  const screen = (map) => ({ ...withLook(map), [`input_select.${P}_view`]: st("Sound map",
    { options: ["Now playing", "Lyrics", "Room", "Sound", "Listening", "Sound map", "Vinyl"] }) });
  assert.ok(mount(ctxWith({ changes: screen("Tone") })).querySelector(".screen .sm-look").hidden);
  const ctx = ctxWith({ changes: screen("Modes") });
  const el = mount(ctx);
  const look = el.querySelector(".screen .sm-look");
  assert.ok(!look.hidden);
  assert.equal(text(look.querySelector(".sm-label")), "Look");
  assert.deepEqual(texts(look, ".chip"), ["Relief", "Water light", "Wind"]);
  look.querySelectorAll(".chip")[2].click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_select", "select_option", { entity_id: `input_select.${P}_sound_modes_look`, option: "Wind" }]);
});

test("Modes: the look and its options in German and Polish", () => {
  for (const [lang, name, opts] of [["de", "Darstellung", ["Relief", "Wasserlicht", "Wind"]], ["pl", "Wygląd", ["Rzeźba", "Światło wody", "Wiatr"]]]) {
    const sheet = sheetOf(ctxWith({ changes: withLook("Modes"), lang }));
    assert.equal(text(sheet.querySelector(".pick-soundModesLook .name")), name, lang);
    assert.deepEqual([...sheet.querySelector(".pick-soundModesLook select").options].map((o) => o.textContent), opts, lang);
  }
});

// ---- SPEC-091: Room curve's before and after ------------------------------------------------------------

const onRoomCurve = (view = "Room curve", buttons = true) => {
  const states = soundStates();
  states[`sensor.${P}_screen_content`].attributes.views = ["now_playing", "room", "room_curve", "listening", "sound_map"];
  states[`input_boolean.${P}_view_room_curve`] = st("on");
  states[`input_select.${P}_view`] = st(view, { options: ["Now playing", "Room", "Room curve", "Listening", "Sound map"] });
  const listening = { ...LISTENING };
  if (buttons) {
    listening.room_curve_mark = "input_button.live_sound_room_curve_mark";
    listening.room_curve_clear = "input_button.live_sound_room_curve_clear";
    states["input_button.live_sound_room_curve_mark"] = st("2026-12-14T21:30:00+00:00");
    states["input_button.live_sound_room_curve_clear"] = st("unknown");
  }
  states[`sensor.${P}_listening`] = st("12.5", listening);
  return states;
};

test("Room curve: while the screen shows it, Mark before and End comparison under the view chips with the help line", () => {
  const ctx = ctxWith({ changes: onRoomCurve() });
  const el = mount(ctx);
  const box = el.querySelector(".screen .roomcurve");
  assert.ok(box && !box.hidden);
  assert.equal(text(box.querySelector(".sm-label")), "Mark, then change the room. Do not move the reference board.");
  assert.deepEqual(texts(box, ".rc-btn"), ["Mark before", "End comparison"]);
  box.querySelector(".rc-mark").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_button", "press", { entity_id: "input_button.live_sound_room_curve_mark" }]);
});

test("Room curve: End comparison confirms in place, then presses", () => {
  const ctx = ctxWith({ changes: onRoomCurve() });
  const el = mount(ctx);
  const clear = el.querySelector(".screen .rc-clear");
  const calls = ctx.raw.calls.length;
  clear.click();
  assert.equal(ctx.raw.calls.length, calls, "the first tap only arms it");
  assert.equal(text(clear), "Tap again to end");
  clear.click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_button", "press", { entity_id: "input_button.live_sound_room_curve_clear" }]);
  assert.equal(text(clear), "End comparison");
});

test("Room curve: no buttons on another view, or without live-sound's buttons", () => {
  assert.ok(mount(ctxWith({ changes: onRoomCurve("Room") })).querySelector(".screen .roomcurve").hidden);
  assert.ok(mount(ctxWith({ changes: onRoomCurve("Room curve", false) })).querySelector(".screen .roomcurve").hidden);
});

test("Room curve: Screen settings hold the same two buttons, whatever the view; none without them", () => {
  const ctx = ctxWith({ changes: onRoomCurve("Room") });
  const sheet = sheetOf(ctx);
  assert.equal(text(sheet.querySelector(".rc-h")), "Room curve: before and after");
  assert.ok(!sheet.querySelector(".roomcurve").hidden);
  assert.deepEqual(texts(sheet, ".roomcurve .rc-btn"), ["Mark before", "End comparison"]);
  sheet.querySelector(".roomcurve .rc-mark").click();
  assert.deepEqual(ctx.raw.calls.at(-1), ["input_button", "press", { entity_id: "input_button.live_sound_room_curve_mark" }]);
  const none = sheetOf(ctxWith({ changes: onRoomCurve("Room", false) }));
  assert.ok(none.querySelector(".rc-h").hidden && none.querySelector(".roomcurve").hidden);
});

test("Room curve: the buttons in Polish", () => {
  const el = mount(ctxWith({ changes: onRoomCurve(), lang: "pl" }));
  assert.deepEqual(texts(el, ".screen .roomcurve .rc-btn"), ["Zaznacz przed", "Zakończ porównanie"]);
  assert.equal(text(el.querySelector(".screen .roomcurve .sm-label")), "Zaznacz, potem zmień pokój. Nie przestawiaj płytki odniesienia.");
});
