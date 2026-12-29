// An air conditioner among the appliances (SPEC-106): its card's words and picture, and the tab Control of its window.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import pl from "../../../translations/pl.json" with { type: "json" };
import { moving, sceneOf } from "../design/appliance-motion.js";
import { active, facts, lines, machines, meterIds, spaces } from "./appliance-data.js";
import { layoutOf } from "./appliance-layout.js";
import { mountMachine } from "./appliance.js";
import { ASPECTS, deviceOf } from "./device-aspects.js";
import { SETTLE_MS, climate } from "./device-climate.js";
import { measures } from "./device-measures.js";

const NOW = new Date(2026, 0, 5, 20, 0), MODES = ["auto", "cool", "dry", "fan_only", "heat", "off"];
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const look = (key, vars = {}) => { const s = key.split(".").reduce((o, k) => o?.[k], pl); return typeof s === "string" ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : key; };
let count = 0;
// Every home has its own unit, so that no test meets the command of another.
function homeOf(mode = "cool", more = {}, { last = "cool", readings = {}, id = `ac${++count}`, config = {}, extra = {} } = {}) {
  const calls = [], entity = `climate.${id}`;
  const attributes = { hvac_modes: MODES, supported_features: 425, current_temperature: 25.5, temperature: 22, min_temp: 16, max_temp: 30, target_temp_step: .5, fan_mode: "auto", fan_modes: ["auto", "low", "high"], ...more };
  const states = { [entity]: st(mode, attributes), ...extra,
    [`sensor.appliances_${id}`]: st(mode === "unavailable" ? "offline" : mode, { component: "appliances", id, kind: "air_conditioner", order: 0, climate: entity, last_mode: last, readings, area: "living", area_name: "Living room", contact: mode !== "unavailable" }) };
  const ctx = { id, calls, hass: { states, language: "pl", connected: true, callService: async (d, s, data) => { calls.push([`${d}.${s}`, data]); } }, config: { screen: { id: "wall" }, ...config }, lang: "pl", t: look,
    state: (e) => ({ there: e in states, available: e in states && !["unavailable", "unknown"].includes(states[e].state), value: states[e]?.state, attrs: states[e]?.attributes ?? {} }) };
  ctx.with = (m, a = {}) => { const next = homeOf(m, { ...attributes, ...a }, { last, readings, id, config, extra }); next.calls = calls; next.hass.callService = ctx.hass.callService; return next; };
  return ctx;
}
const only = (ctx) => machines(ctx)[0];
function show(t, ctx) {
  const host = document.createElement("div"); document.body.append(host);
  let device = deviceOf(ctx, { machine: ctx.id }), gone = false;
  const handle = climate.mount(host, ctx, () => device), close = () => { if (!gone) { gone = true; handle.destroy(); host.remove(); } };
  t.after(close);
  return { host, handle, close, $: (s) => host.querySelector(s), $$: (s) => [...host.querySelectorAll(s)], text: (s) => host.querySelector(s)?.textContent ?? null,
    put: (c) => { device = deviceOf(c, { machine: c.id }); handle.update(c); } };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const press = (type) => Object.assign(new window.Event(type, { bubbles: true, cancelable: true, composed: true }), { pointerId: 1, isPrimary: true, button: 0, clientX: 5, clientY: 5 });
async function hold(el) {
  el.dispatchEvent(press("pointerdown"));
  await wait(1200);
  el.dispatchEvent(press("pointerup"));
}
const quiet = () => wait(420);

test("each mode has its own word and picture, and keeps nobody waiting", () => {
  for (const [mode, state, scene] of [["cool", "cooling", "chill"], ["heat", "heating", "warm"], ["dry", "drying", "chill"], ["fan_only", "fan", "breeze"], ["auto", "auto", "breeze"], ["heat_cool", "auto", "breeze"], ["off", "off", "shut"], ["unavailable", "offline", "offline"]]) {
    const m = only(homeOf(mode));
    assert.deepEqual([m.state, sceneOf(m), active(m, NOW)], [state, scene, false], mode);
  }
});
test("on automatic it says what it does, where the entity tells", () => {
  const said = (hvac_action, mode = "auto") => only(homeOf(mode, { hvac_action })).state;
  assert.deepEqual([said("heating"), said("cooling"), said("idle"), said("heating", "cool")], ["heating", "cooling", "auto", "cooling"]);
});
test("the card: the room's temperature, and the target only while it is on", () => {
  const ctx = homeOf("cool"), off = homeOf("off"), range = homeOf("heat_cool", { temperature: null, target_temp_low: 20, target_temp_high: 24.5 }), bare = homeOf("fan_only", { temperature: null, current_temperature: null });
  const say = (c) => { const s = lines(c, only(c), NOW); return [s.big, ...s.small]; };
  assert.deepEqual(say(ctx), ["Chłodzi", "w pokoju 25,5°", "ustawione 22°"]);
  assert.deepEqual(say(off), ["Wyłączone", "w pokoju 25,5°"]);
  assert.deepEqual(say(range), ["Auto", "w pokoju 25,5°", "ustawione 20–24,5°"]);
  assert.deepEqual(say(bare), ["Wentyluje"]);
  assert.deepEqual(facts(ctx, only(ctx)).map((f) => [f.key, f.value]), [["inside", "25,5°"], ["target", "22°"]]);
  assert.ok(meterIds(only(ctx)).includes(only(ctx).climate), "a new temperature draws the card anew");
});
test("without a power sensor nothing tells a power", () => {
  const extra = { "sensor.e": st(184, { unit_of_measurement: "kWh" }) }, ctx = homeOf("cool", {}, { readings: { energy: "sensor.e" }, extra }), m = only(ctx), s = lines(ctx, m, NOW);
  assert.equal(facts(ctx, m).some((f) => f.key === "power"), false);
  assert.equal(s.power, "—");
  assert.doesNotMatch(JSON.stringify([{ ...s, power: null }, facts(ctx, m)]), /\d\s*k?W\b/);
});
test("one that is on is among what is on, and a room of it has its own name", () => {
  const many = ["off", "off", "cooling", "offline"].map((state, i) => ({ id: String(i), kind: "air_conditioner", state }));
  assert.deepEqual(layoutOf(many).large.map((m) => m.id), ["2"]);
  assert.deepEqual(spaces(homeOf()).map((s) => [s.title, s.icon]), [["Living room", "air_conditioner"]]);
});
test("its picture: the flap opens and air flows, still where nothing moves", (t) => {
  const host = document.createElement("div"); document.body.append(host); t.after(() => host.remove());
  const at = (mode, motion = "still") => ({ machine: only(homeOf(mode)), motion, size: "page" }), p = mountMachine(host, at("cool")), root = host.firstElementChild.shadowRoot;
  t.after(() => p.destroy());
  const flap = () => root.querySelector('[data-layer="flap"]').style.opacity, plume = () => root.querySelector(".plume");
  assert.deepEqual([root.querySelectorAll("img").length, flap(), plume().dataset.tone], [2, "1", "water"]);
  p.update(at("heat")); assert.equal(plume().dataset.tone, "heat");
  p.update(at("off")); assert.deepEqual([flap(), plume().style.opacity], ["0", "0"]);
  assert.deepEqual([moving("chill", "full"), moving("chill", "still"), moving("chill", "calm"), moving("shut", "full")], [true, false, false, false]);
  // It takes the place of a machine and gives it back.
  p.update({ machine: { ...only(homeOf()), kind: "washer", state: "running" }, motion: "still", size: "page" });
  assert.ok(root.querySelector('[data-layer="drum"]') && !root.querySelector(".plume"));
});

test("only an air conditioner has this tab, and locked only one that is on", () => {
  const tabs = (c) => ASPECTS.filter((a) => a.there(c, deviceOf(c, { machine: c.id }))).map((a) => a.id), locked = { screen: { id: "wall", appliance_control: false } };
  assert.ok(tabs(homeOf("off")).includes("control"));
  assert.equal(climate.there(homeOf(), { machine: { ...only(homeOf()), kind: "washer", climate: null } }), false);
  assert.ok(tabs(homeOf("cool", {}, { config: locked })).includes("control"));
  assert.equal(tabs(homeOf("off", {}, { config: locked })).includes("control"), false);
});
test("on is held, names its mode and sends that mode; a tap sends nothing", async (t) => {
  const ctx = homeOf("off"), v = show(t, ctx), b = v.$('[data-act="on"]');
  assert.equal(b.textContent, "Włącz: chłodzenie");
  b.click();
  assert.deepEqual(ctx.calls, []);
  await hold(b);
  assert.deepEqual(ctx.calls, [["climate.set_hvac_mode", { entity_id: `climate.${ctx.id}`, hvac_mode: "cool" }]]);
  assert.equal(v.text(".aps-note"), "Wysłano. Czekamy na odpowiedź urządzenia.");
  v.put(ctx.with("cool"));
  assert.deepEqual([v.text(".aps-note"), v.text('[data-act="off"]')], ["", "Wyłącz"]);
});
test("without a known mode it first asks for one, and choosing it sends nothing", async (t) => {
  const ctx = homeOf("off", {}, { last: null }), v = show(t, ctx);
  assert.equal(v.$("[data-act]"), null);
  assert.equal(v.text(".aps-help"), "Najpierw wybierz tryb, potem włącz.");
  await quiet();
  v.$('[data-role="mode"]').click(); await quiet();
  v.$('[data-option="heat"]').click();
  assert.deepEqual([ctx.calls, v.text('[data-act="on"]')], [[], "Włącz: ogrzewanie"]);
});
test("off is held, by the mode or, without one, by the entity's own off", async (t) => {
  const ctx = homeOf("cool"), other = homeOf("cool", { hvac_modes: ["cool"] }), none = homeOf("cool", { hvac_modes: ["cool"], supported_features: 1 });
  assert.equal(show(t, none).$("[data-act]"), null);
  for (const c of [ctx, other]) await hold(show(t, c).$('[data-act="off"]'));
  assert.deepEqual([ctx.calls, other.calls], [[["climate.set_hvac_mode", { entity_id: `climate.${ctx.id}`, hvac_mode: "off" }]], [["climate.turn_off", { entity_id: `climate.${other.id}` }]]]);
});
test("taps on the temperature add up, by its step and within its limits, and are sent once", async (t) => {
  const ctx = homeOf("cool", { temperature: 29 }), v = show(t, ctx), step = (d) => v.$(`[data-step="${d}"]`);
  await quiet();
  for (let i = 0; i < 3; i++) step(1).click();
  assert.deepEqual([v.text(".n"), step(1).disabled, ctx.calls.length], ["30°", true, 0]);
  step(-1).click();
  await wait(SETTLE_MS + 60);
  assert.deepEqual(ctx.calls, [["climate.set_temperature", { entity_id: `climate.${ctx.id}`, temperature: 29.5 }]]);
  assert.equal(v.text(".n"), "29,5°", "what was asked for stands until the unit answers");
  v.put(ctx.with("cool", { temperature: 29.5 }));
  assert.deepEqual([v.text(".n"), v.text(".aps-note")], ["29,5°", ""]);
});
test("what was tapped is sent when the window closes, and dropped when the mode has changed", async (t) => {
  const ctx = homeOf(), v = show(t, ctx), other = homeOf(), w = show(t, other);
  await quiet();
  v.$('[data-step="1"]').click(); v.close();
  assert.equal(ctx.calls.length, 1);
  w.$('[data-step="1"]').click(); w.put(other.with("heat"));
  await wait(SETTLE_MS + 60);
  assert.deepEqual([other.calls, w.text(".n")], [[], "22°"]);
});
test("mode and fan take two taps", async (t) => {
  const ctx = homeOf(), v = show(t, ctx);
  await quiet();
  v.$('[data-role="fan"]').click();
  assert.deepEqual([v.handle.open, v.$$("[data-option]").map((b) => b.dataset.option), ctx.calls.length], [true, ["auto", "low", "high"], 0]);
  await quiet(); v.$('[data-option="low"]').click();
  assert.deepEqual(ctx.calls, [["climate.set_fan_mode", { entity_id: `climate.${ctx.id}`, fan_mode: "low" }]]);
  v.put(ctx.with("cool", { fan_mode: "low" }));
  await quiet(); v.$('[data-role="mode"]').click(); await quiet(); v.$('[data-option="dry"]').click();
  assert.deepEqual(ctx.calls[1], ["climate.set_hvac_mode", { entity_id: `climate.${ctx.id}`, hvac_mode: "dry" }]);
});
test("only what the unit has is offered", (t) => {
  const rows = (c) => { const v = show(t, c); return [v.$$("[data-role]").map((b) => b.dataset.role), v.$$("[data-step]").length]; };
  assert.deepEqual(rows(homeOf("cool", { supported_features: 0 })), [["mode"], 0]);
  assert.deepEqual(rows(homeOf("fan_only", { temperature: null })), [["mode", "fan"], 0]);
  assert.deepEqual(rows(homeOf("heat_cool", { hvac_modes: ["off", "heat_cool", "cool"], temperature: null, target_temp_low: 20, target_temp_high: 24, supported_features: 2 })), [["mode"], 0]);
  assert.deepEqual(rows(homeOf("off")), [["mode"], 0]);
});
test("a screen that may not control shows the values and has nothing to press", (t) => {
  const v = show(t, homeOf("cool", {}, { config: { screen: { id: "wall", appliance_control: false } } }));
  assert.deepEqual([v.$$("button").length, v.$$(".v").map((e) => e.textContent)], [0, ["22°", "chłodzenie", "auto"]]);
});
test("without a connection it says so and has nothing to press", (t) => {
  const v = show(t, homeOf("unavailable"));
  assert.equal(v.$$("button").length, 0);
  assert.match(v.text(".aps-help"), /połączenie z siecią/);
});
test("off, held right after a tap on the temperature, is what is sent", async (t) => {
  const ctx = homeOf(), v = show(t, ctx);
  await quiet();
  v.$('[data-step="1"]').click();
  await hold(v.$('[data-act="off"]')); await wait(SETTLE_MS + 60);
  assert.deepEqual(ctx.calls, [["climate.set_hvac_mode", { entity_id: `climate.${ctx.id}`, hvac_mode: "off" }]]);
});
test("a hold let go too soon keeps the temperature that was tapped", async (t) => {
  const ctx = homeOf(), v = show(t, ctx), b = v.$('[data-act="off"]');
  await quiet();
  v.$('[data-step="1"]').click();
  b.dispatchEvent(press("pointerdown")); await wait(SETTLE_MS + 60);
  assert.equal(ctx.calls.length, 0);
  b.dispatchEvent(press("pointerup")); await wait(SETTLE_MS + 60);
  assert.deepEqual(ctx.calls.map(([s, d]) => [s, d.temperature]), [["climate.set_temperature", 22.5]]);
});
test("what was tapped behind another command follows its confirmation, and not its failure", async (t) => {
  const go = async (fail) => {
    const ctx = homeOf(), v = show(t, ctx), call = ctx.hass.callService;
    let refuse;
    ctx.hass.callService = (...a) => { call(...a); return new Promise((_, no) => { refuse = no; }); };
    await quiet(); v.$('[data-role="fan"]').click(); await quiet(); v.$('[data-option="low"]').click(); await quiet();
    v.$('[data-step="1"]').click(); await wait(SETTLE_MS + 60);
    assert.equal(ctx.calls.length, 1);
    if (fail) { refuse(new Error("cloud refused")); await wait(20); } else v.put(ctx.with("cool", { fan_mode: "low" }));
    return [ctx.calls.map(([s]) => s), v.text(".aps-note"), v.text(".n")];
  };
  const [good, bad] = await Promise.all([go(false), go(true)]);
  assert.deepEqual(good[0], ["climate.set_fan_mode", "climate.set_temperature"]);
  assert.deepEqual([bad[0], bad[2]], [["climate.set_fan_mode"], "22°"]);
  assert.match(bad[1], /cloud refused/);
});
test("a unit that rounds has confirmed; one that did not move has not", async (t) => {
  const ctx = homeOf("cool", { target_temp_step: 1 }), v = show(t, ctx);
  await quiet(); v.$('[data-step="1"]').click(); await wait(SETTLE_MS + 60);
  v.put(ctx.with("cool", { current_temperature: 25 }));
  assert.match(v.text(".aps-note"), /Czekamy/);
  v.put(ctx.with("cool", { temperature: 23.4 }));
  assert.deepEqual([v.text(".aps-note"), v.text(".n")], ["", "23,4°"]);
});
test("a tap overtaken by a new mode says that nothing was sent", async (t) => {
  const ctx = homeOf(), v = show(t, ctx);
  await quiet(); v.$('[data-step="1"]').click(); v.put(ctx.with("heat"));
  assert.match(v.text(".aps-note"), /nic nie zostało wysłane/);
});
test("in °F it goes by whole degrees; a mode the window does not know is a dash", async (t) => {
  const ctx = homeOf("cool", { temperature: 72, min_temp: 60, max_temp: 86 }), v = (ctx.hass.config = { unit_system: { temperature: "°F" } }, show(t, ctx));
  await quiet(); v.$('[data-step="1"]').click();
  assert.equal(v.text(".n"), "73°");
  const odd = homeOf("cool"); odd.hass.states[`climate.${odd.id}`].state = "off";
  const stale = show(t, odd);
  assert.ok(stale.$$(".v").some((el) => el.textContent === "—"));
  assert.equal(stale.$$("button").length, 0);
});
test("the compressor has its name under the measurements", (t) => {
  const extra = { "sensor.c": st(38, { unit_of_measurement: "Hz" }) }, ctx = homeOf("cool", {}, { readings: { compressor: "sensor.c" }, extra }), host = document.createElement("div"), d = deviceOf(ctx, { machine: ctx.id });
  document.body.append(host);
  const handle = measures.mount(host, ctx, () => d); t.after(() => { handle.destroy(); host.remove(); });
  assert.match(host.textContent, /Sprężarka/);
  assert.doesNotMatch(host.textContent, /ng\./);
});

test("a stale summary cannot start a unit by selecting a mode or setting a temperature", async (t) => {
  const ctx = homeOf(), v = show(t, ctx), off = ctx.with("off");
  off.hass.states[`sensor.appliances_${ctx.id}`] = ctx.hass.states[`sensor.appliances_${ctx.id}`];
  v.put(off);
  await quiet();
  assert.equal(v.$$("button").length, 0);
  v.put(ctx.with("off"));
  assert.ok(v.$('[data-act="on"]'));
  assert.deepEqual(ctx.calls, []);
});

test("recheck the live unit at dispatch even before the next screen update", async (t) => {
  const ctx = homeOf(), v = show(t, ctx);
  await quiet();
  v.$('[data-role="mode"]').click();
  await quiet();
  ctx.latest = () => ctx.with("off").hass;
  v.$('[data-option="heat"]').click();
  assert.deepEqual(ctx.calls, []);
});

test("a rejection during the temperature debounce cancels the queued change", async (t) => {
  const ctx = homeOf(), v = show(t, ctx), call = ctx.hass.callService;
  let reject;
  ctx.hass.callService = (...a) => { call(...a); return new Promise((_, no) => { reject = no; }); };
  await quiet(); v.$('[data-role="fan"]').click(); await quiet(); v.$('[data-option="low"]').click(); await quiet();
  v.$('[data-step="1"]').click();
  reject(new Error("cloud refused"));
  await wait(SETTLE_MS + 60);
  assert.deepEqual(ctx.calls.map(([s]) => s), ["climate.set_fan_mode"]);
  assert.match(v.text(".aps-note"), /cloud refused/);
  assert.equal(v.text(".n"), "22°");
});

test("the latest limits and target support apply to an unsent temperature", async (t) => {
  const changes = [{ supported_features: 0 }, { temperature: null }, { max_temp: 22 }, { target_temp_step: 1 }];
  const units = changes.map(() => homeOf()), views = units.map((ctx) => show(t, ctx));
  await quiet();
  views.forEach((v, i) => {
    v.$('[data-step="1"]').click();
    units[i].latest = () => units[i].with("cool", changes[i]).hass;
    v.close();
  });
  assert.deepEqual(units.map((ctx) => ctx.calls), changes.map(() => []));
});

test("temperature steps are relative to the minimum", async (t) => {
  const ctx = homeOf("cool", { min_temp: 16.5, target_temp_step: 1, temperature: 20.5 }), v = show(t, ctx);
  await quiet(); v.$('[data-step="1"]').click(); v.close();
  assert.equal(ctx.calls[0][1].temperature, 21.5);
});

test("an option that disappeared during a hold or between taps cannot be sent", async (t) => {
  const off = homeOf("off"), on = homeOf(), start = show(t, off), fan = show(t, on);
  off.latest = () => off.with("off", { hvac_modes: ["heat", "off"] }).hass;
  await hold(start.$('[data-act="on"]'));
  fan.$('[data-role="fan"]').click(); await quiet();
  on.latest = () => on.with("cool", { fan_modes: ["auto", "high"] }).hass;
  fan.$('[data-option="low"]').click();
  assert.deepEqual([off.calls, on.calls], [[], []]);
});

test("a replacement unit never inherits a pending temperature or power hold", async (t) => {
  const temp = homeOf(), power = homeOf(), a = show(t, temp), b = show(t, power);
  await quiet();
  a.$('[data-step="1"]').click();
  const pressed = hold(b.$('[data-act="off"]'));
  for (const [ctx, view] of [[temp, a], [power, b]]) {
    const changed = ctx.with("cool"), states = changed.hass.states;
    states["climate.replacement"] = states[`climate.${ctx.id}`];
    states[`sensor.appliances_${ctx.id}`].attributes.climate = "climate.replacement";
    view.put(changed);
  }
  await pressed;
  assert.deepEqual(temp.calls, []);
  assert.deepEqual(power.calls, []);
});

test("a floor heating with its thermostat: temperatures on its card, and a control that asks for no mode", async (t) => {
  const make = (mode, state, more = {}) => {
    const ctx = homeOf(mode, { hvac_modes: ["off", "heat_cool"], supported_features: 385, current_temperature: 22.5, temperature: 23, min_temp: 5, max_temp: 45, fan_mode: undefined, fan_modes: undefined }, { id: "floor", ...more }), s = ctx.hass.states["sensor.appliances_floor"];
    Object.assign(s, { state }); Object.assign(s.attributes, { kind: "floor_heating", climate: "climate.floor" }); delete s.attributes.last_mode;
    return ctx;
  };
  for (const [mode, state, word] of [["heat_cool", "heating", "warming"], ["heat_cool", "idle", "at_rest"], ["off", "off", "off"]]) assert.equal(only(make(mode, state)).state, word);
  const ctx = make("heat_cool", "idle"), m = only(ctx);
  assert.deepEqual(lines(ctx, m, NOW).small, ["teraz 22,5°", "ustawione 23°"]);
  const v = show(t, ctx);
  assert.equal(v.$$("[data-mode]").length, 0);
  assert.doesNotMatch(v.host.textContent, /chłodzenie|Tryb/);
  const off = make("off", "off"), w = show(t, off), on = w.$$("button").find((b) => b.textContent.trim() === "Włącz");
  assert.ok(on, w.host.textContent);
  await hold(on); await quiet();
  assert.deepEqual(off.calls[0], ["climate.set_hvac_mode", { entity_id: "climate.floor", hvac_mode: "heat_cool" }]);
});

// A floor heating whose thermostat and meter say each their own: what its sensor says follows from the power.
const floor = (mode, state, more = {}) => {
  const ctx = homeOf(mode, { hvac_modes: ["off", "heat"], supported_features: 385, current_temperature: 22.5, temperature: 23, min_temp: 5, max_temp: 45, target_temp_step: .5, fan_mode: undefined, fan_modes: undefined, ...more }, { id: `floor${++count}` }), s = ctx.hass.states[`sensor.appliances_${ctx.id}`];
  s.state = state; Object.assign(s.attributes, { kind: "floor_heating", contact: state !== "offline" }); delete s.attributes.last_mode;
  return ctx;
};
const warmer = (v) => v.$('[data-step="1"]');

for (const state of ["heating", "idle", "offline"]) test(`a floor heating's thermostat is set and turned off while its sensor says ${state}`, async (t) => {
  const ctx = floor("heat", state), v = show(t, ctx);
  await quiet();
  warmer(v).click(); await wait(SETTLE_MS + 60);
  assert.deepEqual(ctx.calls, [["climate.set_temperature", { entity_id: `climate.${ctx.id}`, temperature: 23.5 }]]);
  const other = floor("heat", state), w = show(t, other);
  await hold(w.$('[data-act="off"]')); await quiet();
  assert.deepEqual(other.calls, [["climate.set_hvac_mode", { entity_id: `climate.${other.id}`, hvac_mode: "off" }]]);
  assert.deepEqual(lines(ctx, only(ctx), NOW).small, ["teraz 22,5°", "ustawione 23°"]);
});

test("a floor heating whose thermostat is off while power still flows can be turned on, and has no temperature to set", async (t) => {
  const ctx = floor("off", "heating"), v = show(t, ctx);
  assert.deepEqual([v.$('[data-act="off"]'), warmer(v)], [null, null]);
  await hold(v.$('[data-act="on"]')); await quiet();
  assert.deepEqual(ctx.calls, [["climate.set_hvac_mode", { entity_id: `climate.${ctx.id}`, hvac_mode: "heat" }]]);
});

test("a floor heating whose thermostat is out of reach offers nothing and says so", (t) => {
  for (const gone of ["unavailable", "unknown"]) {
    const v = show(t, floor(gone, "idle"));
    assert.equal(v.$$("button").length, 0, gone);
    assert.match(v.text(".aps-help"), /\S/, gone);
  }
});

test("the large card calls the floor's temperature by its time, not by the room", () => {
  const ctx = floor("heat", "heating");
  assert.deepEqual(facts(ctx, only(ctx)).map((f) => f.label), ["Teraz", "Ustawione"]);
});
