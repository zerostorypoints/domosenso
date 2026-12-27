// A TV among the appliances (SPEC-110): its words, which never tell a title, its picture, and the tab Control of its window.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import pl from "../../../translations/pl.json" with { type: "json" };
import { moving, sceneOf } from "../design/appliance-motion.js";
import { active, facts, lines, machines, meterIds, sentence, spaces } from "./appliance-data.js";
import { layoutOf } from "./appliance-layout.js";
import { GEOMETRY } from "../art/appliances/geometry.js";
import { mountMachine, screenCss } from "./appliance.js";
import { stillPicture } from "./appliance-still.js";
import { forgetCommands } from "./appliance-command.js";
import { ASPECTS, deviceOf } from "./device-aspects.js";
import { openDevice } from "./device-sheet.js";
import "../ramka-app.js";
import { tv } from "./device-tv.js";

const NOW = new Date(2026, 0, 5, 20, 0), TITLE = "A Private Film", ALL = 24381 | 128;
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const look = (key, vars = {}) => { const s = key.split(".").reduce((o, k) => o?.[k], pl); return typeof s === "string" ? s.replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all) : key; };
let count = 0;
function homeOf(word = "on", more = {}, { id = `tv${++count}`, config = {}, readings = {}, extra = {} } = {}) {
  const calls = [], entity = `media_player.${id}`, state = { unavailable: "offline", off: "off", standby: "off" }[word] ?? "on";
  const attributes = { supported_features: ALL, source: "Netflix", source_list: ["HDMI 2", "Netflix", "YouTube"], media_title: TITLE, media_artist: TITLE, volume_level: .15, is_volume_muted: false, ...more };
  const states = { [entity]: st(word, attributes), ...extra,
    [`sensor.appliances_${id}`]: st(state, { component: "appliances", id, kind: "tv", order: 0, player: entity, controls: {}, readings, area: "living", area_name: "Living room", contact: state !== "offline", powered: state === "on" }) };
  const ctx = { id, entity, calls, hass: { states, language: "pl", connected: true, callService: async (d, s, data) => { calls.push([`${d}.${s}`, data]); } }, config: { screen: { id: "wall" }, ...config }, lang: "pl", t: look,
    state: (e) => ({ there: e in states, available: e in states && !["unavailable", "unknown"].includes(states[e].state), value: states[e]?.state, attrs: states[e]?.attributes ?? {} }) };
  ctx.with = (w, a = {}) => { const next = homeOf(w, { ...attributes, ...a }, { id, config, readings, extra }); next.calls = calls; next.hass.callService = ctx.hass.callService; return next; };
  return ctx;
}
const only = (ctx) => machines(ctx)[0];
function show(t, ctx) {
  const host = document.createElement("div"); document.body.append(host);
  let device = deviceOf(ctx, { machine: ctx.id });
  const handle = tv.mount(host, ctx, () => device);
  t.after(() => { handle.destroy(); host.remove(); });
  return { host, handle, $: (s) => host.querySelector(s), $$: (s) => [...host.querySelectorAll(s)], text: (s) => host.querySelector(s)?.textContent ?? null,
    put: (c) => { device = deviceOf(c, { machine: c.id }); handle.update(c); } };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), quiet = () => wait(420);
const press = (type) => Object.assign(new window.Event(type, { bubbles: true, cancelable: true, composed: true }), { pointerId: 1, isPrimary: true, button: 0, clientX: 5, clientY: 5 });
async function hold(el) { el.dispatchEvent(press("pointerdown")); await wait(1200); el.dispatchEvent(press("pointerup")); }

test("on, off and out of reach have their word and picture, and keep nobody waiting", () => {
  for (const [word, state, scene] of [["on", "showing", "screen"], ["playing", "showing", "screen"], ["off", "off", "black"], ["standby", "off", "black"], ["unavailable", "offline", "offline"]]) {
    const m = only(homeOf(word));
    assert.deepEqual([m.state, sceneOf(m), active(m, NOW), moving(scene, "full")], [state, scene, false, false], word);
  }
});
test("the card says the app or input in large, else that it is on", () => {
  const say = (c) => { const s = lines(c, only(c), NOW); return [s.big, s.status]; };
  assert.deepEqual(say(homeOf("on")), ["Netflix", "Włączone"]);
  assert.deepEqual(say(homeOf("on", { source: undefined, app_name: "Kino" })), ["Kino", "Włączone"]);
  assert.deepEqual(say(homeOf("on", { source: undefined })), ["Włączone", "Włączone"]);
  assert.deepEqual(say(homeOf("off")), ["Wyłączone", "Wyłączone"], "a source an integration keeps while it is off is not told");
  const ctx = homeOf("on");
  assert.deepEqual(facts(ctx, only(ctx)).map((f) => [f.key, f.value]), [["volume", "15"]]);
  assert.ok(meterIds(only(ctx)).includes(ctx.entity), "a new source draws the card anew");
  assert.equal(sentence(ctx, spaces(ctx)[0], NOW), "Telewizor jest włączony");
  const off = homeOf("off");
  assert.equal(sentence(off, spaces(off)[0], NOW), "Telewizor jest wyłączony");
});
test("no surface tells the title", (t) => {
  const ctx = homeOf("playing"), m = only(ctx), v = show(t, ctx);
  assert.doesNotMatch(JSON.stringify([lines(ctx, m, NOW), facts(ctx, m), sentence(ctx, spaces(ctx)[0], NOW)]) + v.host.innerHTML, new RegExp(TITLE));
  assert.deepEqual(ASPECTS.filter((a) => a.there(ctx, deviceOf(ctx, { machine: ctx.id }))).map((a) => a.id), ["control"], "nor the player's tab, which would");
});
test("one that is on stands among what is on", () => {
  assert.deepEqual(layoutOf(["off", "off", "showing", "offline"].map((state, i) => ({ id: String(i), kind: "tv", state }))).large.map((m) => m.id), ["2"]);
});
test("both pictures light the screen only while it is on", (t) => {
  const host = document.createElement("div"); document.body.append(host); t.after(() => host.remove());
  const on = only(homeOf("on")), off = only(homeOf("off")), still = stillPicture(host, on), root = host.firstChild.shadowRoot;
  assert.equal(root.querySelectorAll(".patch").length, 3);
  still.update(off);
  assert.equal([...root.querySelectorAll(".frame")].at(-1).querySelectorAll(".patch").length, 0);
  still.destroy();
  const m = mountMachine(host, { machine: off, motion: "still", size: "page" }), scene = host.firstChild.shadowRoot.querySelector(".scene");
  assert.equal(scene.style.visibility, "hidden");
  m.update({ machine: on, motion: "still", size: "page" });
  assert.equal(scene.style.opacity, "1");
  m.destroy();
});
test("volume, sound, playback and source go out with one tap", async (t) => {
  const ctx = homeOf("on"), v = show(t, ctx), id = { entity_id: ctx.entity };
  v.$('[data-do="up"]').click();
  assert.equal(ctx.calls.length, 0, "what has just appeared takes no tap");
  await quiet();
  for (const what of ["up", "down", "mute", "play"]) v.$(`[data-do="${what}"]`).click();
  v.$('[data-role="source"]').click(); await quiet();
  assert.deepEqual(v.$$("[data-option]").map((b) => [b.textContent, b.getAttribute("aria-pressed")]), [["HDMI 2", "false"], ["Netflix", "true"], ["YouTube", "false"]]);
  v.$('[data-option="2"]').click();
  assert.deepEqual(ctx.calls, [["media_player.volume_up", id], ["media_player.volume_down", id], ["media_player.volume_mute", { ...id, is_volume_muted: true }], ["media_player.media_play_pause", id], ["media_player.select_source", { ...id, source: "YouTube" }]]);
});
test("a source list that changes under the finger closes", async (t) => {
  const ctx = homeOf("on"), v = show(t, ctx);
  await quiet(); v.$('[data-role="source"]').click(); await quiet();
  v.put(ctx.with("on", { source_list: ["Netflix"] }));
  assert.equal(v.$$("[data-option]").length, 0);
});
test("without steps it sets the volume; what the player lacks is not there", async (t) => {
  const ctx = homeOf("on", { supported_features: 4 }), v = show(t, ctx);
  await quiet(); v.$('[data-do="up"]').click();
  assert.deepEqual(ctx.calls, [["media_player.volume_set", { entity_id: ctx.entity, volume_level: .2 }]]);
  assert.deepEqual([v.$("[data-act]"), v.$('[data-do="mute"]'), v.$('[data-do="play"]'), v.$("button.rw")], [null, null, null, null]);
});
test("a tap does not switch it, a held second does, and its own state confirms", async (t) => {
  const ctx = homeOf("on"), v = show(t, ctx);
  v.$("[data-act]").click(); await wait(20);
  assert.equal(ctx.calls.length, 0);
  await hold(v.$('[data-act="off"]')); await wait(20);
  assert.deepEqual(ctx.calls, [["media_player.turn_off", { entity_id: ctx.entity }]]);
  assert.match(v.text(".aps-note"), /Czekamy/);
  v.put(ctx.with("off"));
  assert.equal(v.text(".aps-note"), "");
  await hold(v.$('[data-act="on"]')); await wait(20);
  assert.deepEqual(ctx.calls.at(-1), ["media_player.turn_on", { entity_id: ctx.entity }]);
});
test("on is offered only where the TV can be woken", (t) => {
  assert.equal(show(t, homeOf("off", { supported_features: ALL & ~128 })).$("[data-act]"), null);
  assert.ok(show(t, homeOf("off")).$('[data-act="on"]'));
});
test("a locked screen sees the values and has no button; one out of reach has none either", (t) => {
  const v = show(t, homeOf("on", {}, { config: { screen: { id: "wall", appliance_control: false } } }));
  assert.equal(v.$$("button").length, 0);
  assert.match(v.text(".aps-rows"), /Głośność15.*Netflix/);
  assert.equal(show(t, homeOf("unavailable")).$$("button").length, 0);
});
test("every word of the window is translated", async (t) => {
  const v = show(t, homeOf("on", { is_volume_muted: true, source: undefined }));
  await quiet(); v.$('[data-role="source"]').click();
  assert.doesNotMatch(v.host.innerHTML.replace(/<style>.*?<\/style>/s, ""), /ng\.\w/);
});
test("the TV stands in the middle of its card, not at the floor", () => {
  const [, y, , h] = GEOMETRY["tv-closed"].box, below = Number(/bottom: calc\(50cqh - H \* ([.\d]+)\)/.exec(screenCss("H"))[1]);
  assert.ok(Math.abs(1 - y - h / 2 - below) < .005);
  assert.match(screenCss("H"), /:host\(:not\(\[data-part\]\)\) \.frame\[data-screen\] \{ height/, "a small tile shows a cut-out, which this would push out of sight");
});
test("while Home Assistant is away, or the TV has gone off unseen, no tap goes out", async (t) => {
  for (const [spoil, says] of [[(c) => { c.hass.connected = false; }, /Brak połączenia/], [(c) => { c.hass.states[c.entity].state = "off"; }, /właśnie się zmienił/]]) {
    const ctx = homeOf("on"), v = show(t, ctx);
    await quiet(); spoil(ctx);
    for (const what of ["up", "mute", "play"]) v.$(`[data-do="${what}"]`).click();
    v.$('[data-role="source"]').click(); await quiet(); v.$('[data-option="2"]')?.click();
    assert.equal(ctx.calls.length, 0);
    assert.match(v.text(".aps-note"), says);
  }
});
test("quick taps add up where the player has no steps, until it tells its volume", async (t) => {
  const ctx = homeOf("on", { supported_features: 4 }), v = show(t, ctx), n = () => v.text(".n");
  await quiet();
  for (let i = 0; i < 3; i++) v.$('[data-do="up"]').click();
  assert.deepEqual(ctx.calls.map((c) => c[1].volume_level), [.2, .25, .3]);
  assert.equal(n(), "30");
  v.put(ctx.with("on", { volume_level: .3 })); v.put(ctx.with("on", { volume_level: .1 }));
  assert.equal(n(), "10");
});
test("a TV that is out of reach once it is off has done what was asked; a switch-on is not confirmed by that", async (t) => {
  const ctx = homeOf("on"), v = show(t, ctx);
  await hold(v.$('[data-act="off"]')); await wait(20);
  v.put(ctx.with("unavailable"));
  assert.equal(v.text(".aps-note"), "");
  const off = homeOf("standby"), w = show(t, off);
  await hold(w.$('[data-act="on"]')); await wait(20);
  assert.deepEqual(off.calls.at(-1), ["media_player.turn_on", { entity_id: off.entity }]);
  w.put(off.with("unavailable"));
  assert.match(w.text(".aps-note"), /Czekamy/);
  forgetCommands();
});
// Everything that is drawn, the shadow roots and the attributes too.
const drawn = (el) => [...el.querySelectorAll("*")].reduce((s, e) => s + (e.shadowRoot ? e.shadowRoot.innerHTML + drawn(e.shadowRoot) : ""), el.innerHTML ?? "");
test("the whole app tells no title: page, tile and window", (t) => {
  const ids = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl", rotate: "input_boolean.r_rot", rotation: "input_text.r_rots", theme: "input_select.r_theme" };
  const other = (id) => ({ [`sensor.appliances_${id}`]: st("running", { component: "appliances", id, kind: "washer", order: 1, area: "living", area_name: "Living room", contact: true, controls: {}, since: new Date().toISOString() }) });
  for (const [more, window] of [[0, false], [5, false], [0, true]]) {
    const home = homeOf("playing", { entity_picture: `/api/${TITLE}` }), app = document.createElement("ramka-app");
    app.setConfig({ prefix: "r", screen: { id: "wall" }, helpers: ids, appliances_page: true });
    document.body.append(app); t.after(() => app.remove());
    const states = { ...home.hass.states, "input_select.r_ui": st("dashboard"), "input_text.r_page": st("appliances"), "input_select.r_pl": st("near"), "input_boolean.r_rot": st("off"), "input_text.r_rots": st("appliances"), "input_select.r_theme": st("dark") };
    for (let i = 0; i < more; i++) Object.assign(states, other(`w${i}`));
    app.hass = { ...home.hass, states, callWS: async () => ({}), connection: { connected: true, subscribeMessage: async () => () => {} } };
    if (window) openDevice(app._ctxNow, { machine: home.id });
    const html = drawn(app.shadowRoot);
    assert.match(html, /Netflix/, `with ${more} others the TV is shown`);
    assert.doesNotMatch(html, new RegExp(TITLE), `with ${more} others`);
  }
});
