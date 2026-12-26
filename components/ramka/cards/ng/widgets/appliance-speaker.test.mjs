// A speaker among the appliances (SPEC-101): simply on or off, its music told by its media player.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { frameAt, moving, sceneOf } from "../design/appliance-motion.js";
import { active, facts, lines, machines, meterIds, playOf, spaces } from "./appliance-data.js";
import { layoutOf } from "./appliance-layout.js";
import { mountMachine } from "./appliance.js";
import { openMachine } from "./appliance-sheet.js";

const NOW = new Date(2026, 0, 5, 20, 0);
const device = (id, kind, state, area, more = {}) => ({ state, attributes: { component: "appliances", id, kind, order: 1, area, area_name: area, contact: true, readings: {}, ...more } });
function ctxOf(state, player = {}, more = {}, config = {}) {
  const states = { "sensor.appliances_sofa": device("sofa", "speaker", state, "living", { player: "media_player.sofa" }), "media_player.sofa": { state, attributes: player }, ...more };
  return { hass: { states }, config, lang: "en", t: (k, v) => (v?.name ? `${k} ${v.name}` : k), state: (id) => ({ available: id in states && states[id].state !== "unavailable", value: states[id]?.state, attrs: states[id]?.attributes }) };
}
const only = (ctx) => machines(ctx)[0];

test("its states are none a run has, so a paused speaker keeps nobody waiting", () => {
  for (const [said, state, scene] of [["playing", "playing", "play"], ["paused", "stopped", "quiet"], ["ready", "quiet", "quiet"], ["off", "off", "quiet"], ["offline", "offline", "offline"], ["running", "offline", "offline"]]) {
    const m = only(ctxOf(said));
    assert.deepEqual([m.state, sceneOf(m), active(m, NOW)], [state, scene, false], said);
  }
});

test("it says what plays, from the player: the title, else the station", () => {
  const ctx = ctxOf("playing", { media_title: "Glass Hours", media_artist: "The Meridian", source: "Radio", volume_level: .184 }), m = only(ctx);
  assert.deepEqual(lines(ctx, m, NOW).small, ["Glass Hours", "The Meridian"]);
  assert.equal(lines(ctx, m, NOW).title, "Glass Hours");
  assert.deepEqual(facts(ctx, m).map((f) => [f.key, f.value, f.unit]), [["source", "Radio", ""], ["volume", "18", "%"]]);
  assert.ok(meterIds(m).includes("media_player.sofa"), "a new song draws the card anew");
  const radio = ctxOf("playing", { media_channel: "Station 5" });
  assert.equal(playOf(radio, only(radio)).title, "Station 5");
});

test("silent, it names no song that is over; muted it says so; without its player it does not fail", () => {
  const ctx = ctxOf("ready", { media_title: "Glass Hours", source: "Radio", volume_level: .2, is_volume_muted: true }), m = only(ctx);
  assert.equal(lines(ctx, m, NOW).title, "");
  assert.deepEqual(facts(ctx, m).map((f) => [f.key, f.value]), [["volume", "ng.appliances.room.muted"]]);
  delete ctx.hass.states["media_player.sofa"];
  assert.deepEqual([lines(ctx, m, NOW).small, facts(ctx, m)], [[], []]);
});

test("a long title is cut where it shares a line, and whole where it has its own", () => {
  const title = "Symphony No. 9 in D minor, Op. 125: Finale", ctx = ctxOf("playing", { media_title: title }), s = lines(ctx, only(ctx), NOW);
  assert.equal(s.title, title);
  assert.ok(s.small[0].length <= 30 && s.small[0].endsWith("…"));
});

test("a speaker does not turn a laundry into something else, nor is it one", () => {
  const washer = { "sensor.appliances_washer": device("washer", "washer", "ready", "living") };
  assert.deepEqual(spaces(ctxOf("playing", {}, washer)).map((s) => [s.title, s.icon]), [["ng.appliances.laundry", "washer"]]);
  assert.deepEqual(spaces(ctxOf("playing")).map((s) => [s.title, s.icon]), [["living", "speaker"]]);
});

test("one that plays is among what is on", () => {
  const many = ["quiet", "off", "playing", "quiet"].map((state, i) => ({ id: String(i), kind: "speaker", state }));
  assert.deepEqual(layoutOf(many).large.map((m) => m.id), ["2"]);
});

test("its cone moves while it plays, less when calm, and stands when still", () => {
  const most = (motion) => Math.max(...Array.from({ length: 100 }, (_, i) => frameAt("play", i * 20, motion).cone));
  assert.ok(most("full") > .6 && most("full") <= 1.05);
  assert.ok(most("calm") < most("full") && most("calm") > .2);
  assert.equal(most("still"), 0);
  assert.deepEqual([moving("play", "full"), moving("play", "still"), moving("quiet", "full")], [true, false, false]);
});

test("its picture has a cone and nothing of a machine", (t) => {
  const host = document.createElement("div"); document.body.append(host); t.after(() => host.remove());
  const p = mountMachine(host, { machine: only(ctxOf("playing")), motion: "still", size: "page" }), root = host.firstElementChild.shadowRoot;
  t.after(() => p.destroy());
  assert.deepEqual([...root.querySelectorAll("img")].map((i) => i.dataset.layer), ["speaker-woofer", "body"]);
  assert.equal(root.querySelector("canvas"), null);
  // It takes the place of a machine and gives it back.
  p.update({ machine: { ...only(ctxOf("playing")), kind: "washer", state: "running" }, motion: "still", size: "page" });
  assert.ok(root.querySelector('[data-layer="drum"]') && root.querySelector("canvas"));
});

test("a tap on the speaker of the Music page opens that page, on another one its own sheet", () => {
  const went = [], opened = [], tap = (media) => openMachine({ ...ctxOf("playing", {}, {}, { media }), go: (r) => went.push(r), openSheet: (id) => opened.push(id) }, "sofa");
  tap({ player: "media_player.sofa" });
  assert.deepEqual([went, opened.length], [[{ page: "music" }], 0]);
  tap({ player: "media_player.other" });
  assert.deepEqual([went.length, opened.length], [1, 1]);
});
