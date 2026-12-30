import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text, NOW, local } from "./testing/demo.mjs";
import { event, playing } from "./mini-card.js";
import { cssOf } from "./base.js";

const cal = { entities: ["calendar.family"], now: () => NOW };
const gone = { state: "unavailable", attributes: {} };

test("event shows what is on now and until when", () => {
  const host = hostOf();
  const w = event.mount(host, ctxOf(demoHass()), cal);
  assert.equal(text(host), "Now, until 22:00 Dinner with friends");
  assert.equal(host.dataset.go, "calendar");
  assert.deepEqual(w.entities, ["calendar.family"]);
});

test("event shows the next one when nothing is on", () => {
  const host = hostOf();
  const next = { state: "off", attributes: { message: "Choir", start_time: local(new Date(2026, 11, 7, 18)), end_time: local(new Date(2026, 11, 7, 20)) } };
  event.mount(host, ctxOf(demoHass({ "calendar.family": next })), cal);
  assert.equal(text(host), "Tomorrow, 18:00 Choir");
  const tonight = { state: "off", attributes: { message: "Film", start_time: local(new Date(2026, 11, 6, 21, 30)), end_time: local(new Date(2026, 11, 6, 23)) } };
  event.mount(host, ctxOf(demoHass({ "calendar.family": tonight })), cal);
  assert.equal(text(host), "Tonight, 21:30 to 23:00 Film");
});

test("event widget shows dash for unavailable", () => {
  const host = hostOf();
  event.mount(host, ctxOf(demoHass({ "calendar.family": gone })), cal);
  assert.match(text(host), /—/);
});

test("playing shows the cover and the title", () => {
  const host = hostOf();
  const w = playing.mount(host, ctxOf(demoHass()), { player: "media_player.living" });
  assert.equal(text(host), "The Quiet Meridian Slow Tide");
  assert.equal(host.shadowRoot.querySelector("img").getAttribute("src"), "http://ha.local/api/media_player_proxy/x");
  assert.equal(host.dataset.go, "music");
  w.update(ctxOf(demoHass({ "media_player.living": { state: "paused", attributes: { media_title: "Slow Tide" } } })));
  assert.equal(text(host), "Paused Slow Tide");
  w.update(ctxOf(demoHass({ "media_player.living": { state: "off", attributes: {} } })));
  assert.equal(text(host), "Music Nothing playing");
  assert.equal(host.shadowRoot.querySelector("img"), null);
});

test("playing widget shows dash for unavailable", () => {
  const host = hostOf();
  playing.mount(host, ctxOf(demoHass({ "media_player.living": gone })), { player: "media_player.living" });
  assert.match(text(host), /—/);
});

test("near the sofa the music card shows the artist and the progress", () => {
  const host = hostOf();
  const w = playing.mount(host, ctxOf(demoHass()), { player: "media_player.living", variant: "near", now: () => new Date("2026-12-06T20:13:00Z") });
  assert.match(text(host), /Slow Tide The Quiet Meridian/);
  assert.ok(host.shadowRoot.querySelector(".bgart"));
  assert.equal(host.shadowRoot.querySelector(".prog i").style.width, "25%");
  w.destroy();
});

test("a position or volume change patches the progress, the cover stays", () => {
  const host = hostOf();
  const at = "2026-12-06T20:13:00Z";
  const w = playing.mount(host, ctxOf(demoHass()), { player: "media_player.living", variant: "near", now: () => new Date(at) });
  const cover = host.shadowRoot.querySelector("img.cover");
  const base = demoHass().states["media_player.living"];
  w.update(ctxOf(demoHass({ "media_player.living": { ...base, attributes: { ...base.attributes, media_position: 120, volume_level: 0.4, media_position_updated_at: at } } })));
  assert.equal(host.shadowRoot.querySelector("img.cover"), cover);
  assert.equal(host.shadowRoot.querySelector(".prog i").style.width, "50%");
  w.update(ctxOf(demoHass({ "media_player.living": { ...base, attributes: { ...base.attributes, media_title: "Low Light" } } })));
  assert.notEqual(host.shadowRoot.querySelector("img.cover"), cover);
  assert.match(text(host), /Low Light/);
  w.destroy();
});

test("the small card's grey line is the artist; without one it says playing or paused, and keeps its cover", () => {
  const host = hostOf();
  const w = playing.mount(host, ctxOf(demoHass()), { player: "media_player.living" });
  const base = demoHass().states["media_player.living"];
  assert.equal(text(host), `${base.attributes.media_artist} ${base.attributes.media_title}`);
  const cover = host.shadowRoot.querySelector("img.cover");
  const say = (state) => w.update(ctxOf(demoHass({ "media_player.living": { ...base, state, attributes: { ...base.attributes, media_artist: undefined } } })));
  say("playing");
  assert.equal(text(host), "Playing Slow Tide");
  say("paused");
  assert.equal(text(host), "Paused Slow Tide");
  assert.equal(host.shadowRoot.querySelector("img.cover"), cover);
});

test("near, a player without artwork shows its app's name on a soft tile, never an empty box", () => {
  const host = hostOf();
  const netflix = { state: "playing", attributes: { media_title: "Episode 4", app_name: "Netflix" } };
  const w = playing.mount(host, ctxOf(demoHass({ "media_player.living": netflix })), { player: "media_player.living", variant: "near" });
  const tile = host.shadowRoot.querySelector(".nocover");
  assert.ok(tile, "a tile stands where the cover would be");
  assert.equal(tile.querySelector("span").textContent, "Netflix");
  assert.ok(tile.querySelector("svg"), "with the music note");
  assert.equal(host.shadowRoot.querySelector("img"), null);
  // The tile's background is the look's art token, not the plain chip grey.
  assert.match(cssOf(host.shadowRoot), /\.nocover \{[^}]*background: var\(--art-empty\)/);
  // A source (a TV input) names the tile when there is no app.
  w.update(ctxOf(demoHass({ "media_player.living": { state: "playing", attributes: { media_title: "News", source: "HDMI 1" } } })));
  assert.equal(host.shadowRoot.querySelector(".nocover span").textContent, "HDMI 1");
  // Nothing playing: the note alone, still not an empty box.
  w.update(ctxOf(demoHass({ "media_player.living": { state: "off", attributes: {} } })));
  assert.ok(host.shadowRoot.querySelector(".nocover svg"));
  assert.equal(host.shadowRoot.querySelector(".nocover span"), null);
  w.destroy();
});

test("across the room (far) the mini cards take the far line sizes", () => {
  const host = hostOf();
  event.mount(host, ctxOf(demoHass()), { ...cal, far: true });
  assert.equal(host.dataset.far, "");
  const css = cssOf(host.shadowRoot);
  assert.match(css, /:host\(\[data-far\]\) \.mi b \{[^}]*font-size: var\(--t-main-far\)/);
  assert.match(css, /:host\(\[data-far\]\) \.mi span \{[^}]*font-size: var\(--t-label-far\)/);
  const p = hostOf();
  playing.mount(p, ctxOf(demoHass()), { player: "media_player.living", variant: "far", far: true });
  assert.equal(p.dataset.far, "");
  const plain = hostOf();
  event.mount(plain, ctxOf(demoHass()), cal);
  assert.equal(plain.dataset.far, undefined);
  assert.equal(plain.shadowRoot.querySelector("svg.ev"), null);
});

test("across the room (O2) the event card leads with a calendar icon", () => {
  const host = hostOf();
  event.mount(host, ctxOf(demoHass()), { ...cal, far: true });
  const icon = host.shadowRoot.querySelector("svg.ev");
  assert.ok(icon && icon.innerHTML.includes("rect"), "the calendar");
  assert.equal(host.shadowRoot.querySelector(".w").firstElementChild, icon);
});
