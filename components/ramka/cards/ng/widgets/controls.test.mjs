// The controls widgets of Home and Controls: light tiles, cover rows, the player panel, timers, actions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text } from "./testing/demo.mjs";
import * as lights from "./light-tiles.js";
import * as covers from "./cover-rows.js";
import * as player from "./player-panel.js";
import * as timers from "./timers-card.js";
import * as actions from "./actions-card.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const HIDDEN = "input_text.r_hidden";

// A ctx with the screen's hidden devices and a hass that records its service calls.
function ctxWith(over = {}, hidden = []) {
  const calls = [];
  const hass = demoHass({
    "light.living": st("on", { brightness: 178 }), "light.office": st("off"), "light.terrace": st("unavailable"),
    "cover.terrace": st("closed", { current_position: 0, device_class: "awning" }), "cover.office": st("open", { current_position: 40 }),
    "media_player.living": st("playing", { media_title: "Slow Tide", media_artist: "The Quiet Meridian", volume_level: 0.25,
      media_position: 61, media_duration: 214, media_position_updated_at: "2026-12-06T20:13:00Z" }),
    "sensor.service": st("Qobuz"),
    "timer.kitchen": st("idle", { duration: "0:10:00" }), "timer.tea": st("idle", { duration: "0:04:00" }),
    "button.gate": st("unknown"), "button.garage": st("unknown"), ...over,
  });
  hass.callService = (d, s, data) => calls.push([`${d}.${s}`, data]);
  const ctx = Object.assign(ctxOf(hass), { config: { helpers: { hidden: HIDDEN } }, settings: { hidden } });
  return { ctx, calls };
}
const tap = (host, sel) => host.shadowRoot.querySelector(sel).dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));

const LIGHTS = [{ entity: "light.living", label: "Living room" }, { entity: "light.office", label: "Office" }, { entity: "light.terrace", label: "Terrace" }];

test("light tiles: hidden devices are absent, brightness and state words", () => {
  const { ctx } = ctxWith({}, ["light.office"]);
  const host = hostOf();
  const w = lights.mount(host, ctx, { items: LIGHTS, all_off: true });
  assert.equal(text(host), "Lights 1 of 2 on Living room 70 % Terrace Not reachable All lights off");
  assert.equal(host.shadowRoot.querySelector('[data-e="light.office"]'), null);
  assert.equal(host.shadowRoot.querySelector(".lt.on .lvl").style.width, "70%");
  assert.ok(host.shadowRoot.querySelector('[data-e="light.terrace"]').classList.contains("na"));
  assert.deepEqual(w.entities, ["light.living", "light.office", "light.terrace", HIDDEN]);
});

test("light tiles: a tap calls exactly one service; an unreachable tile none", () => {
  const { ctx, calls } = ctxWith();
  const host = hostOf();
  lights.mount(host, ctx, { items: LIGHTS });
  tap(host, '[data-e="light.office"]');
  assert.deepEqual(calls, [["light.toggle", { entity_id: "light.office" }]]);
  tap(host, '[data-e="light.terrace"]');
  assert.equal(calls.length, 1);
});

test("light tiles: All lights off turns on the scene, else turns off the lights shown", () => {
  let { ctx, calls } = ctxWith({"light.terrace": st("off"), "scene.all_off": st("unknown")});
  let host = hostOf();
  lights.mount(host, ctx, { items: LIGHTS, all_off: "scene.all_off" });
  tap(host, "[data-alloff]");
  assert.deepEqual(calls, [["scene.turn_on", { entity_id: "scene.all_off" }]]);
  ({ ctx, calls } = ctxWith({}, ["light.terrace"]));
  host = hostOf();
  lights.mount(host, ctx, { items: LIGHTS, all_off: true });
  tap(host, "[data-alloff]");
  assert.deepEqual(calls, [["light.turn_off", { entity_id: ["light.living", "light.office"] }]]);
});

test("light tiles on Home: lights and blinds, a blind toggles; nothing shown leaves a line", () => {
  const { ctx, calls } = ctxWith();
  const host = hostOf();
  const w = lights.mount(host, ctx, { compact: true, items: [{ entity: "light.living", label: "Ceiling", kind: "light" }, { entity: "cover.office", label: "Blinds", kind: "cover" }] });
  assert.equal(text(host), "Lights and blinds 2 on Ceiling 70 % Blinds 40 % open");
  tap(host, '[data-e="cover.office"]');
  assert.deepEqual(calls, [["cover.toggle", { entity_id: "cover.office" }]]);
  w.update(Object.assign(ctx, { settings: { hidden: ["light.living", "cover.office"] } }));
  assert.equal(text(host), "Lights and blinds No device chosen for this screen");
});

test("cover rows: open, stop and close call one service each; an awning opens downwards", () => {
  const { ctx, calls } = ctxWith({}, ["cover.office"]);
  const host = hostOf();
  covers.mount(host, ctx, { covers: [{ entity: "cover.terrace", label: "Terrace" }, { entity: "cover.office", label: "Office blind" }] });
  assert.equal(text(host), "Blinds and awnings Terrace Closed");
  tap(host, '[data-do="open"]');
  tap(host, '[data-do="stop"]');
  tap(host, '[data-do="close"]');
  assert.deepEqual(calls.map(([s]) => s), ["cover.open_cover", "cover.stop_cover", "cover.close_cover"]);
  assert.match(host.shadowRoot.querySelector('[data-do="open"]').innerHTML, /M12 5v14M6 13l6 6 6-6/);
});

test("player panel: track, position, volume; each button one service", () => {
  const { ctx, calls } = ctxWith();
  const host = hostOf();
  const w = player.mount(host, ctx, { player: "media_player.living", label: "Living room speaker", calendar: true, now: () => new Date("2026-12-06T20:13:00Z") });
  assert.equal(text(host), "Music Living room speaker Slow Tide The Quiet Meridian 1:01 of 3:34 25 volume Standby Calendar");
  for (const b of ["prev", "pause", "next", "quieter", "louder", "standby"]) tap(host, `[data-do="${b}"]`);
  assert.deepEqual(calls.map(([s]) => s), ["media_player.media_previous_track", "media_player.media_pause", "media_player.media_next_track",
    "media_player.volume_down", "media_player.volume_up", "media_player.turn_off"]);
  assert.ok(calls.every(([, d]) => d.entity_id === "media_player.living"));
  assert.equal(host.shadowRoot.querySelector('[data-go="calendar"]').textContent, "Calendar");
  assert.deepEqual(w.entities, ["media_player.living"]);
});

test("player panel: the skip buttons are left out while the service is Spotify", () => {
  const { ctx } = ctxWith({ "sensor.service": st("Spotify") });
  const host = hostOf();
  const w = player.mount(host, ctx, { player: "media_player.living", service_sensor: "sensor.service" });
  assert.equal(host.shadowRoot.querySelector('[data-do="next"]'), null);
  assert.equal(host.shadowRoot.querySelector('[data-do="prev"]'), null);
  assert.ok(host.shadowRoot.querySelector('[data-do="pause"]'));
  w.update(ctxWith({ "sensor.service": st("Qobuz") }).ctx);
  assert.ok(host.shadowRoot.querySelector('[data-do="next"]'));
  assert.deepEqual(w.entities, ["media_player.living", "sensor.service"]);
});

test("player panel: off, the transport is disabled and Turn on turns it on", () => {
  const { ctx, calls } = ctxWith({ "media_player.living": st("off") });
  const host = hostOf();
  player.mount(host, ctx, { player: "media_player.living" });
  assert.ok(host.shadowRoot.querySelector('[data-do="play"]').disabled);
  tap(host, '[data-do="play"]');
  tap(host, '[data-do="turn_on"]');
  assert.deepEqual(calls, [["media_player.turn_on", { entity_id: "media_player.living" }]]);
});

test("player panel: the slider sets the volume once, when the finger lifts", () => {
  const { ctx, calls } = ctxWith();
  const host = hostOf();
  player.mount(host, ctx, { player: "media_player.living" });
  const slider = host.shadowRoot.querySelector(".vslider");
  slider.getBoundingClientRect = () => ({ left: 100, width: 200, top: 0, height: 12 });
  const ev = (type, x) => slider.dispatchEvent(new window.PointerEvent(type, { clientX: x, bubbles: true, composed: true }));
  ev("pointerdown", 150);
  ev("pointermove", 200);
  assert.equal(calls.length, 0);
  assert.equal(slider.querySelector("i").style.width, "50%");
  ev("pointerup", 200);
  assert.deepEqual(calls, [["media_player.volume_set", { entity_id: "media_player.living", volume_level: 0.5 }]]);
});

test("timers: the running one with its ring; a quick start calls timer.start with the duration", () => {
  const end = new Date(Date.parse("2026-12-06T20:13:00Z") + 252e3).toISOString();
  const { ctx, calls } = ctxWith({ "timer.kitchen": st("active", { duration: "0:10:00", finishes_at: end }) });
  const host = hostOf();
  const w = timers.mount(host, ctx, { timers: [{ entity: "timer.tea", label: "Tea" }, { entity: "timer.kitchen", label: "Kitchen" }], now: () => new Date("2026-12-06T20:13:00Z") });
  assert.equal(text(host), "Timers 1 running 4:12 Kitchen, of 10 min 5 min 10 min 20 min");
  tap(host, '[data-min="5"]');
  assert.deepEqual(calls, [["timer.start", { entity_id: "timer.kitchen", duration: "00:05:00" }]]);
  w.destroy();
});

test("timers: none running, the quick starts start the first timer", () => {
  const { ctx, calls } = ctxWith();
  const host = hostOf();
  timers.mount(host, ctx, { timers: [{ entity: "timer.tea", label: "Tea" }] });
  assert.equal(text(host), "Timers No timer running 5 min 10 min 20 min");
  tap(host, '[data-min="20"]');
  assert.deepEqual(calls, [["timer.start", { entity_id: "timer.tea", duration: "00:20:00" }]]);
});

test("actions: a tap calls the service; one marked confirm asks first", () => {
  const { ctx, calls } = ctxWith();
  const host = hostOf();
  actions.mount(host, ctx, { actions: [
    { entity: "button.gate", label: "Gate", service: "button.press" },
    { entity: "button.garage", label: "Garage", service: "button.press", confirm: "Garage: are you sure?" }] });
  tap(host, '[data-a="0"]');
  assert.deepEqual(calls, [["button.press", { entity_id: "button.gate" }]]);
  tap(host, '[data-a="1"]');
  assert.equal(calls.length, 1);
  assert.match(text(host), /Garage: are you sure\? Yes Cancel/);
  tap(host, "[data-no]");
  assert.equal(calls.length, 1);
  tap(host, '[data-a="1"]');
  tap(host, "[data-yes]");
  assert.deepEqual(calls[1], ["button.press", { entity_id: "button.garage" }]);
});

test("timer durations and clocks", () => {
  assert.equal(timers.seconds("0:10:00"), 600);
  assert.equal(timers.seconds("1:02:03"), 3723);
  assert.equal(timers.seconds("x"), null);
  assert.equal(timers.clock(252), "4:12");
  assert.equal(timers.clock(3723), "1:02:03");
});

// ---- A redraw patches, it does not replace: a tap is not lost to a rebuilt button ------------------

test("light tiles: the same button survives a level change", () => {
  const { ctx } = ctxWith();
  const host = hostOf();
  const w = lights.mount(host, ctx, { items: LIGHTS });
  const btn = host.shadowRoot.querySelector('[data-e="light.living"]');
  const { ctx: next } = ctxWith({ "light.living": st("on", { brightness: 128 }) });
  w.update(next);
  assert.equal(host.shadowRoot.querySelector('[data-e="light.living"]'), btn);
  assert.equal(btn.querySelector(".lvl").style.width, "50%");
});

test("cover rows: the same button survives a position change", () => {
  const { ctx } = ctxWith();
  const host = hostOf();
  const w = covers.mount(host, ctx, { covers: [{ entity: "cover.office", label: "Office" }] });
  const btn = host.shadowRoot.querySelector("[data-do=stop]");
  w.update(ctxWith({ "cover.office": st("open", { current_position: 70 }) }).ctx);
  assert.equal(host.shadowRoot.querySelector("[data-do=stop]"), btn);
  assert.match(text(host), /70/);
});

test("player panel: the same button survives a position tick and a volume change", () => {
  const { ctx } = ctxWith();
  const host = hostOf();
  const w = player.mount(host, ctx, { player: "media_player.living", now: () => new Date("2026-12-06T20:13:10Z") });
  const btn = host.shadowRoot.querySelector("[data-do=pause]");
  const before = text(host);
  w.update(ctx);
  w.update(ctxWith({ "media_player.living": st("playing", { media_title: "Slow Tide", volume_level: 0.5, media_position: 70, media_duration: 214, media_position_updated_at: "2026-12-06T20:13:00Z" }) }).ctx);
  assert.equal(host.shadowRoot.querySelector("[data-do=pause]"), btn);
  assert.notEqual(text(host), before);
});

test("cover wind warning distinguishes missing telemetry and makes no calls", () => {
  const {ctx,calls} = ctxWith({"binary_sensor.wind":st("unavailable")});
  const host = hostOf();
  const panel = covers.mount(host,ctx,{covers:[{entity:"cover.terrace"}], wind:"binary_sensor.wind"});
  assert.match(text(host),/Wind.*Not reachable/);
  ctx.hass.states["binary_sensor.wind"]=st("on");
  panel.update(ctx);
  assert.match(text(host),/Wind warning/);
  assert.deepEqual(calls,[]);
});

test("a gate becoming unavailable cancels confirmation and a second tap cannot resubmit", () => {
  const { ctx, calls } = ctxWith();
  const host = hostOf();
  const card = actions.mount(host, ctx, { actions: [
    { entity: "button.gate", label: "Open garage gate", service: "button.press", confirm: true },
  ] });
  tap(host, "[data-a]");
  ctx.hass.states["button.gate"] = st("unavailable");
  card.update(ctx);
  assert.equal(host.shadowRoot.querySelector("[data-yes]"), null);
  assert.equal(host.shadowRoot.querySelector("[data-a]").disabled, true);
  tap(host, "[data-a]");
  assert.deepEqual(calls, []);
  ctx.hass.states["button.gate"] = st("unknown");
  card.update(ctx);
  tap(host, "[data-a]");
  const yes = host.shadowRoot.querySelector("[data-yes]");
  yes.click();
  yes.click();
  assert.deepEqual(calls, [["button.press", { entity_id: "button.gate" }]]);
});

test("an unavailable timer alone cannot be started", () => {
  const { ctx, calls } = ctxWith({ "timer.kitchen": st("unavailable") });
  const host = hostOf();
  timers.mount(host, ctx, { timers: [{ entity: "timer.kitchen" }] });
  assert.equal(host.shadowRoot.querySelector("[data-min]"), null);
  assert.deepEqual(calls, []);
});

test("an unused scene supports first activation", () => {
  const {ctx, calls} = ctxWith({"scene.movie":st("unknown")});
  const host = hostOf();
  actions.mount(host,ctx,{actions:[{entity:"scene.movie",service:"scene.turn_on"}]});
  tap(host,"[data-a]");
  assert.deepEqual(calls,[["scene.turn_on",{entity_id:"scene.movie"}]]);
});

test("unreachable all-off scene falls back to accessible lights", () => {
  const {ctx,calls} = ctxWith({"scene.all_off":st("unavailable")});
  const host = hostOf();
  const handle = lights.mount(host,ctx,{items:LIGHTS.slice(0,2),all_off:"scene.all_off"});
  tap(host,"[data-alloff]");
  assert.deepEqual(calls,[["light.turn_off",{entity_id:["light.living","light.office"]}]]);
  assert.ok(handle.entities.includes("scene.all_off"));
});
