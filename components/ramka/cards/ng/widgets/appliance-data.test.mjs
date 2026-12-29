import { foremost } from "./appliance-rooms.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { isOn } from "./appliance-layout.js";
import { UNASSIGNED, active, activeUntil, displayWord, facts, lines, machines, meterIds, progress, sentence, settingIds, spaces, untold, besideName, shareOf } from "./appliance-data.js";
import en from "../../../translations/en.json" with { type: "json" };
import de from "../../../translations/de.json" with { type: "json" };
import polish from "../../../translations/pl.json" with { type: "json" };

const STRINGS = { en, de, pl: polish };
const NOW = new Date(2026, 11, 6, 14, 32);
const at = (h, m, day = 6) => new Date(2026, 11, day, h, m);
const iso = (...a) => at(...a).toISOString();
const NB = "\u00a0";

let orders = 0;
const sensor = (id, state, over = {}) => [`sensor.appliances_${id}`, { state, attributes: { component: "appliances", id, kind: id, label: null, order: ++orders,
  phase: null, since: null, ends: null, starts: null, finished: null, door: null, contact: true, remote: null, controls: {}, area: null, area_name: null, readings: {}, ...over } }];
function ctxOf(entries, { lang = "en", areas, more = {}, hass = {} } = {}) {
  return makeContext({ hass: { language: lang, states: { ...Object.fromEntries(entries), ...more }, ...hass },
    config: { appliances_page: true, screen: areas ? { appliance_areas: areas } : {} }, size: { w: 1280, h: 800 } });
}
const one = (entry, o) => { const ctx = ctxOf([entry], o); return { ctx, m: machines(ctx)[0] }; };
const said = (entry, o) => { const { ctx, m } = one(entry, o); return lines(ctx, m, NOW); };
const bath = { area: "bathroom", area_name: "Bathroom" }, kitchen = { area: "kitchen", area_name: "Kitchen" };

test("machines are found by their component and sorted by order", () => {
  const ctx = ctxOf([sensor("dryer", "ready", { order: 1 }), sensor("dishwasher", "ready", { order: 0 }), sensor("washer", "ready", { order: 1 })],
    { more: { "sensor.appliances_by_hand": { state: "running", attributes: {} }, "sensor.x": { state: "1", attributes: { component: "energy" } } } });
  assert.deepEqual(machines(ctx).map((m) => m.id), ["dishwasher", "dryer", "washer"]);
});

test("a machine carries what its sensor says, times as dates", () => {
  const readings = { power: "sensor.plug_power" }, controls = { program: "select.washer_program" };
  const { m } = one(sensor("washer", "running", { ...bath, since: iso(14, 2), ends: iso(14, 56), door: "closed", remote: true, controls, readings, phase: "rinse" }));
  assert.deepEqual(m, { entity: "sensor.appliances_washer", id: "washer", kind: "washer", name: "Washing machine", state: "running", player: null, climate: null, lastMode: null, runs: null, phase: "rinse", since: at(14, 2), ends: at(14, 56),
    starts: null, finished: null, lastRun: null, door: "closed", contact: true, powered: null, remote: true, controls, area: "bathroom", area_name: "Bathroom", readings, most: null, typical: false, type: null });
  assert.equal(one(sensor("dryer", "ready", { label: "Upstairs" })).m.name, "Upstairs");
  assert.equal(one(sensor("dryer", "ready"), { lang: "pl" }).m.name, "Suszarka");
  const last = { since: iso(9, 0), finished: iso(10, 30) };
  assert.deepEqual(one(sensor("dryer", "ready", { last_run: last })).m.lastRun, { since: at(9, 0), finished: at(10, 30) });
  const digits = one(sensor("dryer", "ready", { id: 7, label: 0 })).m;
  assert.deepEqual([digits.id, digits.name], ["7", "0"], "Home Assistant gives an attribute of digits as a number");
});

test("an Area that is a plain number is a text like any other", () => {
  const ctx = ctxOf([sensor("washer", "ready", { area: 101, area_name: 101 }), sensor("dishwasher", "ready", { area: 0, area_name: 0 }), sensor("dryer", "ready", { area: "", area_name: "" })], { areas: ["101", "0", "unassigned"] });
  assert.deepEqual(machines(ctx).map((m) => [m.area, m.area_name]), [["101", "101"], ["0", "0"], [null, null]]);
  assert.deepEqual(spaces(ctx).map((s) => [s.id, s.title]), [["101", "101"], ["0", "0"], [UNASSIGNED, "Unassigned"]]);
  assert.deepEqual(spaces(ctxOf([sensor("washer", "ready", { area: 101, area_name: 101 })], { areas: [101] })).map((s) => s.id), ["101"], "a list may hold numbers");
});

// SPEC-112: a device is not dropped because this version, or Home Assistant, knows little of it.
test("a kind this version does not know is there by its name, and nothing of it is waited for", () => {
  const { ctx, m } = one(sensor("toaster", "on", kitchen));
  assert.deepEqual([m.name, m.state, lines(ctx, m, NOW).big, active(m, NOW), spaces(ctx)[0].icon], ["toaster", "showing", "On", false, "device"]);
  assert.deepEqual([one(sensor("toaster", "a new word")).m.state, one(sensor("toaster", "on", { label: "Ours" })).m.name], ["offline", "Ours"]);
  assert.equal(one(sensor("constructor", "on")).m.name, "constructor");
});
test("a device nothing tells the work of says that, and is neither at work nor at rest", () => {
  const cooker = sensor("cooker", "no_data", { ...kitchen, contact: null, readings: { power: "sensor.w" } }), watts = { "sensor.w": { state: "96", attributes: { unit_of_measurement: "W" } } };
  const { ctx, m } = one(cooker, { more: watts }), s = lines(ctx, m, NOW);
  assert.deepEqual([m.name, s.big, s.small, s.meter, active(m, NOW), isOn(m)], ["Cooking processor", "State unknown", [], "96 W", false, false]);
  assert.equal(sentence(ctx, spaces(ctx)[0], NOW), "Cooking processor does not tell what it does");
  const beside = ctxOf([cooker, sensor("dishwasher", "ready", kitchen)]);
  assert.equal(sentence(beside, spaces(beside)[0], NOW), "Dishwasher stands still", "nothing is said for the other");
  assert.deepEqual(spaces(beside, { all: false }).map((one) => one.machines.map((x) => x.id)), [["dishwasher"]]);
  assert.deepEqual(spaces(ctxOf([cooker]), { all: false }), []);
});
test("an unknown kind that works in runs, as its sensor says, has its states", () => {
  const says = (state, over) => { const { ctx, m } = one(sensor("bread_maker", state, { ...kitchen, runs: true, ...over })); return [m.state, lines(ctx, m, NOW).big, sentence(ctx, spaces(ctx)[0], NOW)]; };
  assert.deepEqual(says("done", { finished: iso(14, 20) }), ["done", "Done", "bread_maker is done"]);
  assert.equal(says("delayed", { starts: iso(18, 0) })[0], "delayed");
  assert.equal(says("running", { since: iso(14, 0) })[2], "bread_maker is running");
});
test("a room is called the same, whether or not the work of a machine in it is known", () => {
  for (const state of ["no_data", "ready"]) {
    const ctx = ctxOf([sensor("washer", "ready", kitchen), sensor("cooker", state, kitchen)]);
    assert.equal(spaces(ctx)[0].title, "Kitchen", state);
  }
});
test("a cooker that is done is done; nothing has to be taken out", () => {
  const { ctx, m } = one(sensor("cooker", "done", { ...kitchen, since: iso(13, 0), finished: iso(14, 20) }));
  assert.equal(lines(ctx, m, NOW).big, "Done");
  assert.equal(sentence(ctx, spaces(ctx)[0], NOW), "Cooking processor is done");
});

test("a fridge is never told to stand still: it cools or rests, and is waited for in neither", () => {
  const cools = one(sensor("fridge", "cooling", { ...kitchen, runs: false })), rests = one(sensor("fridge", "idle", { ...kitchen, runs: false, door: "open" }));
  assert.deepEqual([cools, rests].map(({ ctx, m }) => [m.state, lines(ctx, m, NOW).big, lines(ctx, m, NOW).small, active(m, NOW), isOn(m), untold(m)]),
    [["chilling", "Cooling", [], false, false, true], ["at_rest", "At rest", ["door open"], false, false, true]]);
  assert.equal(sentence(cools.ctx, spaces(cools.ctx)[0], NOW), "Fridge is cooling");
  const beside = ctxOf([sensor("fridge", "cooling", kitchen), sensor("dishwasher", "ready", kitchen)]);
  assert.equal(sentence(beside, spaces(beside)[0], NOW), "Dishwasher stands still");
  assert.deepEqual(spaces(beside, { all: false }).map((one) => one.machines.map((x) => x.id)), [["dishwasher"]], "it is not in Ambient");
});
test("what a thermostat switches heats or rests, and is waited for in neither", () => {
  for (const kind of ["floor_heating", "water_heater"]) {
    const [heats, rests] = ["heating", "idle"].map((state) => one(sensor(kind, state, { ...kitchen, runs: false })));
    assert.deepEqual([heats, rests].map(({ ctx, m }) => [m.state, lines(ctx, m, NOW).big, active(m, NOW), isOn(m), untold(m)]), [["warming", "Heating", false, false, true], ["at_rest", "At rest", false, false, true]], kind);
    assert.deepEqual(spaces(heats.ctx, { all: false }), [], "it is not in Ambient");
  }
});
test("a battery charges, gives or rests: it is waited for in none, not in Ambient, and says what it gives", () => {
  const seen = (state, taken, flow) => {
    const { ctx, m } = one(sensor("battery", state, { ...kitchen, runs: false, readings: { power: "sensor.taken", flow: "sensor.flow" } }));
    for (const [id, w] of [["sensor.taken", taken], ["sensor.flow", flow]]) ctx.hass.states[id] = { entity_id: id, state: String(w), attributes: { unit_of_measurement: "W" } };
    assert.deepEqual([active(m, NOW), isOn(m), untold(m), spaces(ctx, { all: false }), meterIds(m)], [false, false, true, [], ["sensor.taken", "sensor.flow"]]);
    const said = lines(ctx, m, NOW);
    return [m.name, said.big, said.power, said.meter];
  };
  assert.deepEqual(seen("charging", 1800, -1800), ["Battery", "Charging", "1800\u00a0W", "1800 W"]);
  assert.deepEqual(seen("discharging", 0, 640), ["Battery", "Giving power", "640\u00a0W", "640\u00a0W"]);
  assert.deepEqual(seen("idle", 0, 4), ["Battery", "At rest", "0\u00a0W", "0 W"]);
});
test("how full a battery is stands on its display, where it is known", () => {
  const says = (soc, state = "idle") => {
    const { ctx } = one(sensor("battery", state, { ...kitchen, runs: false, readings: { flow: "sensor.flow", level: "sensor.soc" } }));
    ctx.hass.states["sensor.soc"] = { entity_id: "sensor.soc", state: soc, attributes: { unit_of_measurement: "%" } };
    const [m] = machines(ctx);
    return [m.level, displayWord(ctx, m), meterIds(m).includes("sensor.soc")];
  };
  assert.deepEqual([says("61.6"), says("0"), says("104"), says("unavailable"), says("50", "offline")], [[62, "62%", true], [0, "0%", true], [100, "100%", true], [null, "", true], [null, "", true]]);
});
test("a floor heating is in the sentence while it heats, and not when it rests", () => {
  const says = (state, n) => { const ctx = ctxOf([sensor("floor_heating", state, { ...kitchen, runs: false }), ...["washer", "dryer", "dishwasher"].slice(0, n).map((k) => sensor(k, "ready", kitchen))]); return sentence(ctx, spaces(ctx)[0], NOW); };
  assert.match(says("heating", 3), /heating is heating$/i);
  assert.match(says("heating", 1), /heating is heating, .*stands still/i);
  assert.doesNotMatch(says("idle", 3), /heat/i);
});
test("a room at rest is told by what tells its work, not by its fridge", () => {
  const all = machines(ctxOf([sensor("fridge", "cooling", { ...kitchen, order: 0 }), sensor("dishwasher", "ready", { ...kitchen, order: 1 })]));
  assert.equal(foremost(all).kind, "dishwasher");
});
test("how much of its full power a device draws stands beside its power, where both are known", () => {
  const says = (w, over = {}, unit = "W") => { const { ctx, m } = one(sensor("oven", "running", { ...kitchen, readings: { power: "sensor.o" }, power_max: 3500, ...over }));
    ctx.hass.states["sensor.o"] = { entity_id: "sensor.o", state: String(w), attributes: { unit_of_measurement: unit } };
    return [shareOf(ctx, m), lines(ctx, m, NOW).meter, facts(ctx, m).find((f) => f.key === "power")]; };
  assert.deepEqual(says(2100), [60, "2100 W (60%)", undefined], "the power has its place beside the state, and is no large fact");
  assert.equal(says(2.1, {}, "kW")[0], 60);
  assert.deepEqual(says(2100, { power_typical: true }), [60, "2100 W (~60%)", undefined], "a usual maximum gives a rough share");
  assert.equal(says(3600)[0], 100, "a little over its plate is all of it");
  for (const [w, over] of [[2100, { power_max: null }], [4, {}], ["unavailable", {}]]) assert.equal(says(w, over)[0], null);
  assert.deepEqual(says(2100, { power_max: null }).slice(1), ["2100 W", undefined]);
});
test("beside a name alone stands what is more than a plain rest", () => {
  const says = (kind, state, over) => { const { ctx, m } = one(sensor(kind, state, { ...kitchen, ...over })); return besideName(ctx, m); };
  assert.deepEqual([says("washer", "ready"), says("washer", "offline"), says("cooker", "no_data"), says("fridge", "idle"), says("fridge", "cooling", { door: "open" }), says("fridge", "no_data", { door: "open" })],
    ["", "No connection", "State unknown", "At rest", "Cooling, door open", "State unknown, door open"]);
});
test("a hob that is off is not called so: it may still be hot", () => {
  const { ctx, m } = one(sensor("hob", "off", { ...kitchen, powered: false }));
  assert.equal(lines(ctx, m, NOW).big, "Not running");
});
test("an oven, a hob and a kettle work like a cooker, and leave nothing to take out", () => {
  for (const [kind, name] of [["oven", "Oven"], ["hob", "Hob"], ["kettle", "Kettle"], ["coffee_machine", "Coffee machine"]]) {
    const works = one(sensor(kind, "running", { ...kitchen, since: iso(14, 0) })), over = one(sensor(kind, "done", { ...kitchen, since: iso(14, 0), finished: iso(14, 20) }));
    assert.deepEqual([sentence(works.ctx, spaces(works.ctx)[0], NOW), active(works.m, NOW), lines(over.ctx, over.m, NOW).big], [`${name} is running`, true, "Done"]);
    const rests = one(sensor(kind, "ready", kitchen));
    assert.equal(sentence(rests.ctx, spaces(rests.ctx)[0], NOW), `${name} is not running`);
  }
});

test("big says the time left, any moment now, the phase, then the state", () => {
  const run = (o) => sensor("washer", "running", { since: iso(14, 2), ...o });
  for (const [lang, want] of Object.entries({ en: ["24 min", "1 h 24 min", "2 h", "Any moment now", "Rinsing", "Running"], pl: ["24 min", "1 h 24 min", "2 h", "Lada moment", "Płukanie", "Pracuje"] })) {
    const got = [{ ends: iso(14, 56), phase: "rinse" }, { ends: iso(15, 56) }, { ends: iso(16, 32) }, { ends: iso(14, 30), phase: "spin" }, { phase: "rinse" }, {}]
      .map((o) => said(run(o), { lang }).big.replaceAll(NB, " "));
    assert.deepEqual(got, want);
  }
});

test("with the time left the phase stands beside it; small are the end and the start as clock times", () => {
  const s = said(sensor("washer", "running", { since: iso(14, 2), ends: iso(14, 56), phase: "rinse" }), { lang: "pl" });
  assert.deepEqual(s, { status: "Pracuje", phase: "Płukanie", big: `24${NB}min`, small: ["koniec 14:56", "od 14:02"], nums: [["left", `24${NB}min`], ["ends", "14:56"], ["began", "14:02"]], meter: "", settings: [], power: "—" });
  assert.deepEqual(said(sensor("washer", "running", { since: iso(14, 2), ends: iso(14, 30) }), { lang: "pl" }).small, ["od 14:02"], "an end that has passed is not named");
});

test("every other state in its words", () => {
  const pl = (entry) => { const { status, big, small } = said(entry, { lang: "pl" }); return [status, big.replaceAll(NB, " "), small]; };
  assert.deepEqual(pl(sensor("washer", "done", { since: iso(16, 30, 5), finished: iso(18, 2, 5) })), ["Gotowe", "Można wyjąć", ["od sob. 18:02"]]);
  assert.deepEqual(pl(sensor("dishwasher", "done", { finished: iso(13, 5) })), ["Gotowe", "Można wyjąć", ["od 13:05"]]);
  assert.deepEqual(pl(sensor("washer", "delayed", { starts: iso(16, 2) })), ["Czeka na start", "1 h 30 min", ["start 16:02"]]);
  assert.deepEqual(pl(sensor("washer", "delayed")), ["Czeka na start", "Czeka na start", []]);
  assert.deepEqual(pl(sensor("washer", "paused", { since: iso(14, 2), ends: iso(14, 56) })), ["Pauza", "Pauza", ["początek 14:02"]]);
  assert.deepEqual(pl(sensor("dryer", "error", { since: iso(14, 2) })), ["Usterka", "Usterka", ["początek 14:02"]]);
  assert.deepEqual(pl(sensor("dryer", "ready", { since: null })), ["Nie pracuje", "Nie pracuje", []]);
  assert.deepEqual(pl(sensor("dryer", "off")), ["Wyłączone", "Wyłączone", []]);
});

test("a machine known by its power is running since, no more", () => {
  assert.deepEqual(said(sensor("dishwasher", "running", { since: iso(13, 40) }), { lang: "pl" }), { status: "Pracuje", phase: "", big: "Pracuje", small: ["od 13:40"], nums: [["began", "13:40"]], meter: "", settings: [], power: "—" });
  assert.deepEqual(said(sensor("dishwasher", "running", { since: iso(13, 40), contact: false }), { lang: "pl" }).small, ["brak połączenia"]);
  assert.deepEqual(said(sensor("washer", "running", { since: iso(13, 40), ends: iso(14, 56), contact: false }), { lang: "pl" }).small, ["koniec 14:56", "brak połączenia"], "the start gives way: there is room for two");
  assert.deepEqual(said(sensor("washer", "paused", { since: iso(13, 40), contact: false }), { lang: "pl" }).small, ["brak połączenia"]);
  assert.deepEqual(said(sensor("washer", "done", { finished: iso(13, 40), contact: false }), { lang: "pl" }).small, ["od 13:40", "brak połączenia"], "that is when it ended");
});

test("nothing unknown is written: no dash, no empty line", () => {
  const controls = { program: "select.p", temperature: "select.t", spin: "select.s", start: "button.b" };
  const more = { "select.p": { state: "cotton", attributes: {} }, "select.t": { state: "unknown", attributes: {} } };
  for (const state of ["off", "ready", "delayed", "running", "paused", "done", "error", "offline"]) for (const entry of [sensor("washer", state, { controls }), sensor("washer", state)]) {
    const s = said(entry, { more });
    for (const text of [s.status, s.big, ...s.small, ...s.settings]) assert.ok(text && !/[—–{}]|unknown|null|undefined|Invalid|NaN/.test(text), `${state}: ${text}`);
  }
  assert.deepEqual(said(sensor("washer", "ready", { controls }), { more }).settings, ["cotton"]);
});

test("settings are Home Assistant's own words, then the door", () => {
  const controls = { spin: "select.s", program: "select.p", temperature: "select.t" };
  const more = { "select.p": { state: "cotton", attributes: {} }, "select.t": { state: "40", attributes: {} }, "select.s": { state: "1200", attributes: {} } };
  const hass = { formatEntityState: (s) => ({ cotton: "Bawełna", 40: "40°", 1200: "1200 obr./min" })[s.state] };
  const o = { lang: "pl", more, hass };
  assert.deepEqual(said(sensor("washer", "running", { controls, door: "closed" }), o).settings, ["Bawełna", "40°", "1200 obr./min"], "a door that must be shut is not named");
  assert.deepEqual(said(sensor("washer", "done", { controls, door: "open" }), o).settings, ["Bawełna", "40°", "1200 obr./min", "drzwi otwarte"]);
  assert.deepEqual(said(sensor("dryer", "ready", { door: "closed" }), o).settings, ["drzwi zamknięte"]);
  assert.deepEqual(said(sensor("washer", "offline", { controls, door: "open" }), o).settings, [], "nothing old from a machine without contact");
});

test("progress stays in 0..1 with a wrong clock and a moved end", () => {
  const p = (since, ends, now = NOW, state = "running") => progress(one(sensor("washer", state, { since, ends })).m, now);
  assert.equal(p(iso(14, 2), iso(15, 2)), .5);
  assert.equal(p(iso(14, 40), iso(15, 2)), 0, "the clock is behind");
  assert.equal(p(iso(14, 2), iso(14, 20)), 1);
  assert.equal(p(iso(14, 2), iso(16, 2)), .25, "the end moved later");
  assert.equal(p(iso(14, 2), iso(14, 2)), 1);
  assert.equal(p(iso(14, 2), null), null);
  assert.equal(p(null, iso(15, 2)), null);
  assert.equal(p(iso(14, 2), iso(15, 2), NOW, "done"), null);
});

test("an unavailable sensor is offline and does not throw", () => {
  const ctx = ctxOf([sensor("washer", "running", bath), sensor("dryer", "running", bath)]);
  assert.equal(machines(ctx).length, 2);
  // Home Assistant drops a template sensor's attributes with it: what the machine is, is remembered.
  const next = ctxOf([sensor("washer", "running", { ...bath, order: 0 }), ["sensor.appliances_dryer", { state: "unavailable", attributes: { friendly_name: "Appliances dryer" } }]]);
  const dryer = machines(next).find((m) => m.id === "dryer");
  assert.deepEqual([dryer.state, dryer.kind, dryer.area, dryer.since, dryer.phase], ["offline", "dryer", "bathroom", null, null]);
  assert.deepEqual([lines(next, dryer, NOW).big, sentence(next, spaces(next)[0], NOW)], ["No connection", "Washing machine is running, dryer has no connection"]);
  assert.deepEqual(machines(ctxOf([["sensor.appliances_never", { state: "unavailable", attributes: {} }]])), [], "never seen: nothing is guessed");
  assert.equal(one(sensor("washer", "a word of tomorrow")).m.state, "offline");
  assert.equal(one(sensor("washer", "running", { since: "None", controls: null, readings: null })).m.since, null);
  assert.deepEqual(machines(makeContext({ hass: null, config: {}, size: { w: 1, h: 1 } })), []);
});

test("done is active for 2 h; ready, off and offline are not", () => {
  const is = (state, o) => active(one(sensor("washer", state, o)).m, NOW);
  assert.deepEqual(["delayed", "running", "paused", "error"].map((s) => is(s)), [true, true, true, true]);
  assert.deepEqual(["ready", "off", "offline"].map((s) => is(s)), [false, false, false]);
  assert.equal(is("done", { finished: iso(12, 33) }), true);
  assert.equal(is("done", { finished: iso(12, 31) }), false);
  assert.equal(is("done"), false);
});

const seen = (ctx) => spaces(ctx).map((s) => [s.id, s.title, s.icon, s.machines.map((m) => m.id)]);
const pl = { lang: "pl" };
const inPl = (o, name) => ({ ...o, area_name: name });

test("one space per area; the first home's three machines give Łazienka and Kuchnia", () => {
  assert.deepEqual(seen(ctxOf([sensor("washer", "running", inPl(bath, "Łazienka")), sensor("dryer", "ready", inPl(bath, "Łazienka")), sensor("dishwasher", "ready", inPl(kitchen, "Kuchnia"))], pl)),
    [["bathroom", "Łazienka", "washer", ["washer", "dryer"]], ["kitchen", "Kuchnia", "kitchen", ["dishwasher"]]]);
});

test("washer and dishwasher in one area give one space with the area's name", () => {
  assert.deepEqual(seen(ctxOf([sensor("washer", "running", kitchen), sensor("dishwasher", "ready", kitchen)])), [["kitchen", "Kitchen", "kitchen", ["washer", "dishwasher"]]]);
});

test("machines without an area stand in Unassigned, the last space; without such machines it does not exist", () => {
  const { area, area_name, ...older } = sensor("dryer", "ready", { order: 9999 })[1].attributes;
  const ctx = ctxOf([sensor("washer", "running"), ["sensor.appliances_dryer", { state: "ready", attributes: older }], sensor("dishwasher", "ready", kitchen)], pl);
  assert.deepEqual(seen(ctx), [["kitchen", "Kitchen", "kitchen", ["dishwasher"]], [UNASSIGNED, "Nieprzypisane", "washer", ["washer", "dryer"]]]);
  assert.equal(sentence(ctx, spaces(ctx)[1], NOW), "Obszar ustawisz w Home Assistant.");
  assert.deepEqual(seen(ctxOf([sensor("washer", "running")], { lang: "de" })).map((s) => s[1]), ["Nicht zugeordnet"]);
});

test("two laundries are told apart by their area's names", () => {
  const cellar = { area: "cellar", area_name: "Cellar" };
  assert.deepEqual(seen(ctxOf([sensor("washer", "ready", bath), sensor("dryer", "ready", cellar), sensor("dishwasher", "ready", kitchen)])).map((s) => s[1]), ["Bathroom", "Cellar", "Kitchen"]);
  assert.equal(seen(ctxOf([sensor("washer", "ready", { area: "a1" }), sensor("dryer", "ready", cellar)]))[0][1], "a1", "an area without a name");
});

test("a machine whose area changes moves; a space left empty disappears", () => {
  const before = [sensor("washer", "ready", bath), sensor("dishwasher", "ready", kitchen)];
  assert.deepEqual(seen(ctxOf(before)).map((s) => s[0]), ["bathroom", "kitchen"]);
  assert.deepEqual(seen(ctxOf([sensor("washer", "ready", { ...kitchen, order: 1 }), sensor("dishwasher", "ready", { ...kitchen, order: 2 })])), [["kitchen", "Kitchen", "kitchen", ["washer", "dishwasher"]]]);
});

test("appliance_areas of a screen narrows the spaces", () => {
  const all = [sensor("washer", "ready", bath), sensor("dishwasher", "ready", kitchen), sensor("dryer", "ready")];
  const ids = (areas) => seen(ctxOf(all, { areas })).map((s) => s[0]);
  assert.deepEqual(ids(["kitchen"]), ["kitchen"]);
  assert.deepEqual(ids(["kitchen", "bathroom"]), ["bathroom", "kitchen"], "the inputs' order stays");
  assert.deepEqual(ids(["unassigned"]), [UNASSIGNED]);
  assert.deepEqual(ids([]), ["bathroom", "kitchen", UNASSIGNED]);
});

test("the sentence says what every machine of the space does", () => {
  const say = (entries, o) => { const ctx = ctxOf(entries, o); return sentence(ctx, spaces(ctx)[0], NOW); };
  assert.equal(say([sensor("washer", "running", { ...bath, phase: "rinse" }), sensor("dryer", "ready", bath)], pl), "Pralka płucze, suszarka stoi");
  assert.equal(say([sensor("dishwasher", "running", { ...kitchen, phase: "wash" })], pl), "Zmywarka zmywa");
  assert.equal(say([sensor("washer", "done", { ...bath, phase: "anticrease" }), sensor("dryer", "paused", { ...bath, label: "Keller" })], { lang: "de" }), "Waschmaschine kann ausgeräumt werden, Keller macht Pause");
});

test("machines that all say the same are joined, in every language and state", () => {
  const say = (entries, o) => { const ctx = ctxOf(entries, o); return sentence(ctx, spaces(ctx)[0], NOW); };
  const both = (state, more = {}) => [sensor("washer", state, { ...bath, ...more }), sensor("dryer", state, { ...bath, ...more })];
  assert.equal(say(both("done"), pl), "Pralka i suszarka czekają na opróżnienie");
  assert.equal(say(both("done"), { lang: "de" }), "Waschmaschine und Tumbler können ausgeräumt werden");
  assert.equal(say(both("done")), "Washing machine and dryer can be emptied");
  assert.equal(say([...both("ready"), sensor("dishwasher", "off", bath)], pl), "Pralka, suszarka i zmywarka stoją", "two states, one word");
  assert.equal(say([sensor("washer", "done", bath), sensor("dryer", "running", { ...bath, phase: "anticrease" })], pl), "Pralka i suszarka czekają na opróżnienie");
  for (const lang of ["en", "de", "pl"]) {
    const { says, all } = STRINGS[lang].ng.appliances;
    assert.deepEqual(Object.keys(all), Object.keys(says));
    for (const key of Object.keys(says)) assert.ok(all[key].includes("{names}"), `${lang} ${key}`);
  }
  assert.equal(say([sensor("washer", "running", { ...bath, phase: "steam" })], pl), "Pralka odświeża parą");
  assert.equal(say([sensor("dryer", "running", { ...bath, phase: "cool" })], pl), "Suszarka stygnie");
});

test("a space has its Area's name, whatever stands in it; Unassigned is no Area's id", () => {
  const mixed = { area: "hall", area_name: "Laundry" };
  const ctx = ctxOf([sensor("washer", "ready", bath), sensor("dishwasher", "ready", mixed)]);
  assert.deepEqual(spaces(ctx).map((s) => s.title), ["Bathroom", "Laundry"]);
  const own = { area: "unassigned", area_name: "Unassigned stock" };
  assert.deepEqual(spaces(ctxOf([sensor("dishwasher", "ready", own), sensor("washer", "ready")])).map((s) => [s.id, s.title]), [["unassigned", "Unassigned stock"], [UNASSIGNED, "Unassigned"]]);
  assert.doesNotMatch(UNASSIGNED, /^[a-z0-9_]+$/);
});

test("a space is active until its last finished load is 2 hours old, without end while a machine works", () => {
  const until = (...list) => activeUntil({ machines: machines(ctxOf(list)) }, NOW);
  assert.equal(until(sensor("washer", "ready"), sensor("dryer", "off")), null);
  assert.equal(until(sensor("washer", "done", { finished: iso(13, 32) }), sensor("dryer", "done", { finished: iso(14, 2) })), at(16, 2).getTime());
  assert.equal(until(sensor("washer", "done", { finished: iso(13, 32) }), sensor("dryer", "paused")), Infinity);
  assert.equal(until(sensor("washer", "done", { finished: iso(12, 32) })), null);
});

test("a machine whose sensor is away for a moment in the middle of a run is not at rest", () => {
  const attributes = { component: "appliances", id: "gone", kind: "washer", since: "2026-12-06T13:00:00Z", finished: null };
  const read = (state, a = {}) => machines({ hass: { states: { "sensor.appliances_gone": { state, attributes: a } } }, t: (k) => k })[0];
  read("running", attributes);
  const away = read("unavailable");
  assert.deepEqual([away.state, away.since?.toISOString(), isOn(away)], ["offline", "2026-12-06T13:00:00.000Z", true]);
  read("done", { ...attributes, finished: "2026-12-06T14:00:00Z" });
  assert.equal(isOn(read("unavailable")), false, "its run was over");
});

test("switched on is said only of a machine that is known to be", () => {
  const word = (state, powered) => said(sensor("washer", state, { powered }), { lang: "pl" }).big;
  assert.deepEqual([word("ready", true), word("ready", null), word("ready", undefined), word("off", false), word("done", false)], ["Włączone", "Nie pracuje", "Nie pracuje", "Wyłączone", "Można wyjąć"]);
});

test("across the room the meter's own values stand beside the state; near it is the device's power alone", () => {
  const readings = { power: "sensor.p", voltage: "sensor.v", current: "sensor.c", energy: "sensor.e" }, val = (state, u) => ({ state, attributes: { unit_of_measurement: u } });
  const more = { "sensor.p": val("1960", "W"), "sensor.v": val("231", "V"), "sensor.c": val("unavailable", "A"), "sensor.e": val("0.4", "kWh") };
  const of = (state, over = {}) => { const { ctx, m } = one(sensor("washer", state, { readings, ...over }), { more }); const s = lines(ctx, m, NOW); return [s.meter, s.power, s.small]; };
  assert.deepEqual(of("ready"), ["1960 W · 231 V", `1960${NB}W`, []]);
  assert.deepEqual(of("running", { since: iso(14, 2), ends: iso(14, 56) }).slice(1), [`1960${NB}W`, ["ends 14:56", "since 14:02"]]);
  assert.deepEqual(of("running", { since: iso(14, 2), contact: false })[2], ["no connection"], "that nothing is heard is never left out");
  assert.deepEqual(of("offline"), ["", "—", []]);
  for (const [kind, state] of [["tv", "on"], ["speaker", "playing"], ["fridge", "cooling"], ["toaster", "on"], ["hob", "no_data"]]) assert.equal(said(sensor(kind, state, { readings }), { more }).power, `1960${NB}W`, kind);
  assert.deepEqual(meterIds({ readings }), ["sensor.p", "sensor.v", "sensor.c"]);
  assert.ok(settingIds(one(sensor("washer", "ready", { readings })).m).includes("sensor.v"), "the page follows it");
});

test("what a run used is said by an energy meter alone; the settings keep their small line", () => {
  const { ctx, m } = one(sensor("washer", "running", { since: iso(14, 2), door: "open", readings: { energy: "sensor.e" } }), { more: { "sensor.e": { state: "9", attributes: { unit_of_measurement: "kWh" } } } });
  assert.deepEqual(facts(ctx, m, .6).map((f) => f.key), ["used"]);
  assert.equal(facts(ctx, m, .6)[0].value, "0.60");
  assert.deepEqual(facts(ctx, m).map((f) => f.key), ["door"]);
});

test("the display's word says what the machine does, and nothing while it stands", () => {
  const word = (kind, state, over) => { const { ctx, m } = one(sensor(kind, state, over)); return displayWord(ctx, m); };
  assert.equal(word("dishwasher", "running"), "WASHING");
  assert.equal(word("dishwasher", "running", { phase: "dry" }), "DRYING");
  assert.equal(word("washer", "running"), "ON");
  assert.equal(word("washer", "paused"), "PAUSE");
  assert.equal(word("dryer", "done"), "DONE");
  for (const state of ["ready", "off", "offline", "delayed"]) assert.equal(word("dishwasher", state), "");
});
