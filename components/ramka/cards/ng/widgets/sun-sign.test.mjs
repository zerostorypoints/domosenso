import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { HOME_GREEN, greenOf, sunIds, sunOf, sunSign } from "./sun-sign.js";

const DISH = "sensor.energy_meter_device_d_power", GREEN = `${DISH}_green`;
const st = (state, unit = "W") => ({ state: String(state), attributes: { unit_of_measurement: unit } });
const ctxOf = (states, lang = "pl") => makeContext({ hass: { language: lang, states }, config: {}, size: { w: 1280, h: 800 } });
const level = (green, w = 1000, unit = "W") => sunOf(ctxOf({ [DISH]: st(w, unit), [GREEN]: st(green) }), DISH)?.level ?? null;

test("full from 95 %, empty to 5 %, half between", () => {
  assert.deepEqual([level(960), level(950), level(940), level(500), level(60), level(50), level(40), level(0)], ["full", "full", "half", "half", "half", "none", "none", "none"]);
  assert.equal(level(1000, 2, "kW"), "half", "whatever unit the power is in");
  assert.equal(level(1010), "full", "rounding above the whole");
});
test("no sign where nobody knows, or nothing is drawn", () => {
  assert.deepEqual([level("unavailable"), level(5, "unknown"), level(0, 0), level(0, 0.3)], [null, null, null, null]);
  for (const states of [{ [DISH]: st(1000) }, {}]) assert.equal(sunSign(ctxOf(states), DISH), "");
  assert.equal(sunOf(ctxOf({ "sensor.plug_power": st(1) }), "sensor.plug_power"), null);
  assert.equal(sunOf(ctxOf({}), null), null);
});
test("the words of each, in the three languages", () => {
  const says = (green, lang) => sunOf(ctxOf({ [DISH]: st(1000), [GREEN]: st(green) }, lang), DISH).label;
  assert.deepEqual([says(1000, "pl"), says(500, "pl"), says(0, "pl")], ["ze słońca", "częściowo ze słońca", "z sieci"]);
  assert.deepEqual([says(1000, "en"), says(500, "en"), says(0, "en")], ["from the sun", "partly from the sun", "from the grid"]);
  assert.deepEqual([says(1000, "de"), says(500, "de"), says(0, "de")], ["von der Sonne", "teils von der Sonne", "aus dem Netz"]);
});
test("the sign is a picture in three forms, so that colour is not the only one to tell it", () => {
  const html = [1000, 500, 0].map((g) => sunSign(ctxOf({ [DISH]: st(1000), [GREEN]: st(g) }), DISH));
  assert.equal(new Set(html.map((h) => h.replace(/data-sun="\w+"/, ""))).size, 3);
  assert.match(html[0], /^<svg class="sun" data-sun="full"/);
  assert.match(html[0], /aria-hidden="true"/, "its words are in the label of what it stands in");
});
test("the whole home goes by the share the component energy works out, in a home that counts the sun's part", () => {
  const HOME = "sensor.energy_home_power", home = { [HOME]: st(2600), [HOME_GREEN]: st(98, "%") };
  assert.equal(sunOf(ctxOf({ ...home, [GREEN]: st(1) }), HOME).level, "full");
  assert.equal(sunOf(ctxOf(home), HOME), null, "no device has one, so nor has the home");
  assert.equal(sunOf(ctxOf({ ...home, [GREEN]: st(1), [HOME]: st(0) }), HOME), null);
});
test("what is watched, so that the sign follows the sun", () => {
  const hass = { states: { [GREEN]: st(1), [HOME_GREEN]: st(1, "%") } };
  assert.equal(greenOf(hass, DISH), GREEN);
  assert.deepEqual(sunIds(hass, [DISH, "sensor.plug_power", null, "sensor.energy_home_power"]), [GREEN, HOME_GREEN]);
});
