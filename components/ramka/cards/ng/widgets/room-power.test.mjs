import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { HOME, figureOf, ownPower, placeIds, powerOf, wattsHtml } from "./room-power.js";

const NB = "\u00a0", w = (state, unit = "W", more = {}) => ({ state: String(state), attributes: { unit_of_measurement: unit, ...more } });
const ctxOf = (states, config = {}, lang = "pl") => makeContext({ hass: { language: lang, states }, config: { appliances_page: true, ...config }, size: { w: 1280, h: 800 } });
const KITCHEN = "sensor.energy_meter_area_kitchen_power", ALL = { energy_page: true, devices_page: true };
const kitchen = { id: "kitchen", title: "Kuchnia" }, home = { id: HOME, title: "Cały dom" };

test("a device's power is in whole watts, or a dash where nothing measures it alone", () => {
  const own = (st, over = {}) => ownPower(ctxOf(st ? { "sensor.p": st } : {}), { state: "running", readings: { power: "sensor.p" }, ...over });
  assert.deepEqual([own(w(1800)), own(w("1.8", "kW")), own(w("0.3")), own(w("-0.2")), own(w("1799.6"))], [`1800${NB}W`, `1800${NB}W`, `0${NB}W`, `0${NB}W`, `1800${NB}W`]);
  for (const [st, over] of [[null, {}], [w("unavailable"), {}], [w("unknown"), {}], [w(5, "%"), {}], [w(1800), { state: "offline" }], [w(1800), { readings: {} }], [w(1800), { readings: { energy: "sensor.p" } }]]) assert.equal(own(st, over), "—");
});

test("a room's power is its own entity's, never a sum made here; an incomplete one says so", () => {
  const at = (st, space = kitchen, lang) => powerOf(ctxOf(st, {}, lang), space);
  assert.deepEqual(at({ [KITCHEN]: w(1950, "W", { complete: true }) }), { text: `1950${NB}W`, label: `Kuchnia, pobór teraz: 1950${NB}W`, incomplete: false });
  assert.deepEqual([at({ [KITCHEN]: w("1.95", "kW", { complete: false }) }).text, at({ [KITCHEN]: w(1950, "W", { complete: false }) }).incomplete], [`co najmniej 1950${NB}W`, true]);
  assert.equal(at({ [KITCHEN]: w(1950, "W", { complete: false }) }, kitchen, "en").text, `at least 1950${NB}W`);
  assert.equal(at({ "sensor.energy_home_power": w(2600) }, home).text, `2600${NB}W`);
  for (const [st, space] of [[{}, kitchen], [{ [KITCHEN]: w("unavailable") }, kitchen], [{ [KITCHEN]: w(5, "W", { id: "area_kitchen_power" }) }, kitchen], [{}, home], [{ [KITCHEN]: w(1) }, { id: "no-area", title: "x" }], [{}, null]]) assert.equal(at(st, space), null);
});

test("the figure leads to the rooms of the energy page where they are", () => {
  const st = { [KITCHEN]: w(1950, "W", { complete: true }), "sensor.energy_home_power": w(2600) }, go = { page: "energy", sub: "rooms" };
  const to = (states, config, space = kitchen) => figureOf(ctxOf(states, config), space)?.go;
  assert.deepEqual([to(st, ALL), to(st, ALL, home)], [go, go]);
  assert.deepEqual([to(st, { energy_page: true }), to(st, { devices_page: true }), to({ "sensor.energy_home_power": w(2600) }, ALL, home)], [null, null, null], "a text then, no button");
  assert.equal(figureOf(ctxOf({}, ALL), kitchen), null);
});

test("once one room has a sum every place has a figure: a dash where nothing is known", () => {
  const st = { [KITCHEN]: w(1950, "W", { complete: true }) }, bath = { id: "bath", title: "Łazienka" }, go = { page: "energy", sub: "rooms" };
  assert.deepEqual(figureOf(ctxOf(st, ALL), bath), { text: "—", label: "Łazienka, pobór teraz: —", go });
  assert.deepEqual([figureOf(ctxOf(st), bath).text, figureOf(ctxOf(st), home).text, figureOf(ctxOf({ [KITCHEN]: w("unavailable") }), kitchen).text], ["—", "—", "—"]);
  assert.equal(figureOf(ctxOf({ "sensor.energy_home_power": w(2600) }), bath), null, "no room has a sum: the place does not exist");
  assert.equal(figureOf(ctxOf(st), null), null);
});

test("a room's figure says what it costs beside what it draws", () => {
  const RATE = "sensor.energy_meter_area_kitchen_cost_rate", rate = (v) => w(v, "PLN/h"), st = { [KITCHEN]: w(1950, "W", { complete: true }), [RATE]: rate(2.33), "sensor.energy_home_power": w(2600), "sensor.energy_cost_rate": rate(3.1) };
  assert.deepEqual([figureOf(ctxOf(st), kitchen).cost, figureOf(ctxOf(st), kitchen).label], [[`2,33${NB}zł/h`], `Kuchnia, pobór teraz: 1950${NB}W, 2,33${NB}zł/h`]);
  assert.deepEqual(figureOf(ctxOf(st), home).cost, [`3,10${NB}zł/h`]);
  assert.equal(figureOf(ctxOf(st), { id: "bath", title: "Łazienka" }).cost, undefined, "one dash is enough");
  assert.equal(figureOf(ctxOf({ [KITCHEN]: st[KITCHEN] }), kitchen).cost, undefined);
});

test("the unit and the words are smaller than the number", () => {
  assert.equal(wattsHtml(`1800${NB}W`), `1800<i>${NB}W</i>`);
  assert.equal(wattsHtml(`co najmniej 1950${NB}W`), `<i>co najmniej </i>1950<i>${NB}W</i>`);
  assert.deepEqual([wattsHtml("—"), wattsHtml("<b> 1")], ["—", "<i>&lt;b&gt; </i>1"]);
});

test("the figure has the sun beside its cost, and its words in the label", () => {
  const P = KITCHEN, G = `${KITCHEN}_green`, st = { [P]: w(1000, "W", { complete: true }), "sensor.energy_meter_area_kitchen_cost_rate": w(1, "PLN/h"), [G]: w(500) };
  const { sun, label } = figureOf(ctxOf(st), kitchen);
  assert.match(sun, /data-sun="half"/);
  assert.equal(label, `Kuchnia, pobór teraz: 1000${NB}W, 1,00${NB}zł/h, częściowo ze słońca`);
  assert.ok(placeIds({ states: st }, kitchen).includes(G));
  delete st[G];
  assert.equal(figureOf(ctxOf(st), kitchen).sun, undefined);
});
