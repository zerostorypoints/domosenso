import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass } from "./testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { sourceName, logoFor, coverOf } from "./base.js";
import { nowOf } from "./music-data.js";

const tv = { state: "playing", attributes: { media_title: "Netflix", source: "Naim Uniti Star · TV (Apple TV)", friendly_name: "Speaker" } };
const media = { player: "media_player.tv", source_sensor: "sensor.tv_source", source_logos: { netflix: "/local/logos/netflix.svg", "Apple TV": "/local/logos/apple-tv.svg" } };
const ctxWith = (states, m = media) => makeContext({ hass: demoHass(states), config: { media: m }, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });

test("sourceName keeps the part a person names the source by", () => {
  assert.equal(sourceName("Naim Uniti Star · TV (Apple TV)"), "Apple TV");
  assert.equal(sourceName("Spotify"), "Spotify");
  assert.equal(sourceName(undefined), "");
});

test("logoFor compares names without case and takes the first it has", () => {
  assert.equal(logoFor(media.source_logos, undefined, "NETFLIX", "Apple TV"), "/local/logos/netflix.svg");
  assert.equal(logoFor(media.source_logos, "The Crown", "Apple TV"), "/local/logos/apple-tv.svg");
  assert.equal(logoFor(media.source_logos, "Disney+"), "");
  assert.equal(logoFor(undefined, "Netflix"), "");
});

test("a TV app without a cover shows the home's logo, fitted, and the short source name", () => {
  const ctx = ctxWith({ "media_player.tv": tv, "sensor.tv_source": { state: "Naim Uniti Star · TV (Apple TV)", attributes: {} } });
  const n = nowOf(ctx, media);
  assert.equal(n.cover, "http://ha.local/local/logos/netflix.svg");
  assert.equal(n.logo, true);
  assert.equal(n.quality.source, "Apple TV");
});

test("a cover wins over a logo; no logo leaves no cover", () => {
  const withArt = { ...tv, attributes: { ...tv.attributes, entity_picture: "/api/media_player_proxy/x" } };
  const art = coverOf(ctxWith({ "media_player.tv": withArt }), { available: true, value: "playing", attrs: withArt.attributes });
  assert.deepEqual(art, { url: "http://ha.local/api/media_player_proxy/x", logo: false });
  const n = nowOf(ctxWith({ "media_player.tv": tv }, { player: "media_player.tv" }), { player: "media_player.tv" });
  assert.equal(n.cover, null);
  assert.equal(n.logo, false);
  assert.equal(n.quality.source, "Apple TV", "without a source sensor, the player's own source");
});
