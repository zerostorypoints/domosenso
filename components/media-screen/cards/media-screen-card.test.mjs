import "./testing/dom-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import "./media-screen-card.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const st = (state, attributes = {}) => ({ state, attributes });

function hass(over = {}) {
  return {
    language: "en",
    states: {
      "media_player.living_room": st("playing", { media_title: "So What", media_artist: "Miles Davis", entity_picture: "/api/media_player_proxy/x",
        volume_level: 0.3, media_duration: 562, media_position: 100, media_position_updated_at: new Date().toISOString() }),
      "sensor.quality": st("24/96"),
      "sensor.service": st("Qobuz"),
      "sensor.level": st("-61.2"),
      "sensor.offset": st("95"),
      "sensor.today": st("5.56"),
      "sensor.week": st("52.5"),
      "input_select.media_screen_layout": st("Sleeve"),
      "input_select.media_screen_background_style": st("From the cover"),
      "input_number.media_screen_background": st("7"),
      "input_number.media_screen_corner": st("0"),
      "input_boolean.media_screen_grain": st("off"),
      ...over,
    },
    callApi: async () => [[]],
  };
}

const CONFIG = { media_player: "media_player.living_room", quality_sensor: "sensor.quality", service_sensor: "sensor.service",
  level_sensor: "sensor.level", level_offset: "sensor.offset", hours_today: "sensor.today", hours_week: "sensor.week" };

async function card(over = {}, config = {}) {
  const el = document.createElement("media-screen-card");
  el.setConfig({ ...CONFIG, ...config });
  document.body.appendChild(el);
  el.hass = hass(over);
  await wait(950);   // the track's text fades in after 0.9 s
  return el;
}
const q = (el, sel) => el.shadowRoot.querySelector(sel);
const root = (el) => q(el, ".root").classList;

test("a media player is required", () => {
  const el = document.createElement("media-screen-card");
  assert.throws(() => el.setConfig({}), /media_player/);
});

test("music with a cover: title, artist, quality and service, the levels apart", async () => {
  const el = await card();
  assert.equal(q(el, ".title").textContent, "So What");
  assert.equal(q(el, ".artist").textContent, "Miles Davis");
  assert.equal(q(el, ".q1").textContent, "24/96");
  assert.ok(!q(el, ".root").textContent.includes("Qobuz"));   // where it comes from is not shown
  assert.equal(q(el, ".vol .v").textContent, "30 %");
  assert.equal(q(el, ".db .v").textContent, "34 dB");
  assert.ok(root(el).contains("sleeve") && root(el).contains("has-progress"));
  assert.ok(!root(el).contains("no-art") && !root(el).contains("source-only"));
  el.remove();
});

test("TV without a cover: the source at the quiet size, the TV square", async () => {
  const el = await card({ "media_player.living_room": st("playing", { media_title: "Netflix", source: "Naim Uniti Star · TV (Apple TV)", volume_level: 0.3 }) });
  assert.equal(q(el, ".title").textContent, "Netflix");
  assert.equal(q(el, ".artist").textContent, "Apple TV");
  assert.ok(root(el).contains("no-art") && root(el).contains("source-only"));
  assert.ok(!root(el).contains("has-progress"));
  el.remove();
});

test("nothing playing: the clock and the listening hours", async () => {
  const el = await card({ "media_player.living_room": st("idle") });
  assert.ok(root(el).contains("mode-idle"));
  assert.match(q(el, ".idle .hours").textContent, /5 h 34 min today/);
  assert.match(q(el, ".idle .week").textContent, /53 h this week/);
  el.remove();
});

test("the layout and the grain come from the helpers", async () => {
  const el = await card({ "input_select.media_screen_layout": st("Diary"), "input_boolean.media_screen_grain": st("on") });
  assert.ok(root(el).contains("diary-l") && root(el).contains("with-grain"));
  assert.match(q(el, ".diary .small").textContent, /today, 53 h this week/);
  el.remove();
});

test("black is black: the background variable is #000000", async () => {
  const el = await card({ "input_select.media_screen_background_style": st("Black") });
  assert.equal(q(el, ".root").style.getPropertyValue("--field"), "#000000");
  el.remove();
});

test("missing optional sensors leave their parts away", async () => {
  const el = await card({}, { quality_sensor: undefined, service_sensor: undefined, level_sensor: undefined, level_offset: undefined });
  assert.equal(q(el, ".q1").textContent, "");
  assert.ok(q(el, ".db").classList.contains("empty"));
  el.remove();
});

test("the music bar's class: artist beside the title, no quiet line", async () => {
  const el = await card({}, { class: "bar-1920x480" });
  assert.ok(root(el).contains("beside") && root(el).contains("no-quiet"));
  assert.equal(q(el, ".root").style.width || getComputedStyle(q(el, ".root")).width, "1920px");
  el.remove();
});

test("today's ribbon is asked for as soon as Home Assistant is there, not a minute later", async () => {
  const el = document.createElement("media-screen-card");
  el.setConfig({ ...CONFIG, playing_sensor: "binary_sensor.playing" });
  document.body.appendChild(el);   // placed before hass arrives, as Home Assistant does
  let asked = 0;
  const h = hass(); h.callApi = async () => { asked++; return [[{ state: "on", last_changed: new Date(Date.now() - 3600e3).toISOString() }]]; };
  el.hass = h;
  await wait(50);
  assert.equal(asked, 1);
  assert.equal(el._spans.length, 1);
  el.remove();
});

test("an app without a cover shows the home's logo for it, the source still small", async () => {
  const el = await card({ "media_player.living_room": st("playing", { media_title: "Netflix", source: "Naim Uniti Star · TV (Apple TV)", volume_level: 0.3 }) },
    { source_logos: { Netflix: "/local/media-screen/logos/netflix.png" } });
  assert.ok(q(el, ".cover").getAttribute("src").endsWith("/local/media-screen/logos/netflix.png"));
  assert.ok(!root(el).contains("no-art") && root(el).contains("source-only"));
  assert.equal(q(el, ".title").textContent, "Netflix");
  assert.equal(q(el, ".artist").textContent, "Apple TV");
  el.remove();
});

test("the line and the fill are both set as variables", async () => {
  const el = await card();
  const style = q(el, ".root").style;
  assert.match(style.getPropertyValue("--tint"), /^#[0-9a-f]{6}$/);
  assert.match(style.getPropertyValue("--fill"), /^#[0-9a-f]{6}$/);
  el.remove();
});

test("the cover and the TV square keep a margin from the screen's edges", async () => {
  const el = await card();
  const css = el.shadowRoot.querySelector("style").textContent;
  el.remove();
  assert.match(css, /\.cover, \.source \{ position: absolute; left: var\(--inset, 36px\); top: var\(--inset, 36px\); width: calc\(720px - 2 \* var\(--inset, 36px\)\);/);
});

test("the cover's margin comes from its helper, in px at the 720 px reference", async () => {
  const el = await card({ "input_number.media_screen_cover_margin": st("56") });
  const inset = q(el, ".root").style.getPropertyValue("--inset");
  el.remove();
  assert.equal(inset, "56px");
});

test("the quality line under the artist: the quality from the codec when no quality sensor says it, the bitrate now; no source", async () => {
  const el = await card({ "sensor.quality": st(""), "sensor.service": st(""), "sensor.codec": st("Free Lossless Audio Codec (FLAC 24bit)"),
    "sensor.bitrate": st("1364"), "sensor.source": st("Naim Uniti Star · Roon") },
  { codec_sensor: "sensor.codec", bitrate_sensor: "sensor.bitrate", source_sensor: "sensor.source" });
  const line = [...el.shadowRoot.querySelectorAll(".text .quiet span")].map((x) => x.textContent);
  el.remove();
  assert.deepEqual(line, ["FLAC 24-bit", "1 364 kbps"]);
});

test("in Black, the chosen accent colours the line; the text stays white", async () => {
  const el = await card({ "input_select.media_screen_background_style": st("Black"), "input_select.media_screen_accent": st("Amber") });
  const s = q(el, ".root").style;
  const got = [s.getPropertyValue("--tint"), s.getPropertyValue("--ink")];
  el.remove();
  assert.deepEqual(got, ["#e0a35e", "#f2f2f2"]);
});

test("a record on the turntable: the side's minutes stand where the stream's format would", async () => {
  const el = await card({}, { codec_sensor: "sensor.codec", bitrate_sensor: "sensor.bitrate" });
  el.side = { state: "playing", elapsedS: 760 };
  el.hass = hass({ "sensor.bitrate": st("1411") });
  const line = [...el.shadowRoot.querySelectorAll(".text .quiet span")].map((x) => x.textContent);
  el.side = { state: "ended", lengthS: 1260 };
  el.hass = hass();
  const ended = el.shadowRoot.querySelector(".q1").textContent;
  el.remove();
  assert.deepEqual(line, ["12 min into the side", ""]);
  assert.equal(ended, "Side finished after 21 min");
});

test("the album's genre as a badge, only while the genre sensor names the album that plays", async () => {
  const player = st("playing", { media_title: "So What", media_artist: "Miles Davis", media_album_name: "Kind of Blue", entity_picture: "/x" });
  let el = await card({ "media_player.living_room": player, "sensor.media_screen_genre": st("Jazz", { album: "Kind of Blue" }) });
  const on = [q(el, ".genre").textContent, root(el).contains("has-genre")]; el.remove();
  el = await card({ "media_player.living_room": player, "sensor.media_screen_genre": st("Rock", { album: "Other" }) });
  const off = root(el).contains("has-genre"); el.remove();
  assert.deepEqual(on, ["Jazz", true]);
  assert.equal(off, false);
});

test("scheme: Light turns the screen light; Auto follows the sun; Dark is black again", async () => {
  const black = { "input_select.media_screen_background_style": st("Black") };
  const el = await card({ ...black, "input_select.media_screen_scheme": st("Light") });
  const field = () => q(el, ".root").style.getPropertyValue("--field");
  assert.equal(field(), "#fafafa");
  assert.ok(root(el).contains("light"));
  el.hass = hass({ ...black, "input_select.media_screen_scheme": st("Auto"), "sun.sun": st("below_horizon") });
  assert.equal(field(), "#000000");
  assert.ok(!root(el).contains("light"));
  el.hass = hass({ ...black, "input_select.media_screen_scheme": st("Auto"), "sun.sun": st("above_horizon") });
  assert.equal(field(), "#fafafa");
  assert.equal(el.scheme, "light", "the deck reads it");
  el.remove();
});

test("text_tint neutral: the look the cover's colours are harvested with asks for neutral text", async () => {
  const plain = await card();
  const neutral = await card({}, { text_tint: "neutral" });
  const got = [plain._look.neutralText, neutral._look.neutralText];
  plain.remove(); neutral.remove();
  assert.deepEqual(got, [false, true]);
});
