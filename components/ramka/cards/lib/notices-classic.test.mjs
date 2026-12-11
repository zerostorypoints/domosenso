import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { clearStrings, loadStrings } from "./notices.js";
import { classicCtx, topPlace, pillView, buttonView, syncStrings } from "./notices-classic.js";
import { CONFIG, CO2, DRY, RED, SMOKE, STRINGS, hass, stubFetch } from "../testing/notices-fixtures.mjs";

let restore;
beforeEach(() => { clearStrings(); restore?.(); restore = stubFetch(); });
after(() => restore?.());
const loaded = (lang = "en") => loadStrings(`/local/domosenso/notices/${lang}.json`, 7);
const view = (fn, h, config = CONFIG) => fn(classicCtx(h, config), h, config);

test("classicCtx carries the hub keys, the language and the surface", () => {
  const ctx = classicCtx(hass({ lang: "pl" }), CONFIG);
  assert.deepEqual([ctx.lang, ctx.config.notices, ctx.config.screen.id, ctx.config.attention], ["pl", "sensor.domosenso_notices", "ramka", undefined]);
  assert.equal(ctx.t("card.notices.alerts", { count: 3 }), "Alerty: 3");
});
test("the pill: nothing, one notice by its short text, several by their count", async () => {
  await loaded();
  assert.equal(view(pillView, hass()), null);
  assert.deepEqual(view(pillView, hass({ notices: [CO2] })), { icon: "mdi:molecule-co2", text: "Living room CO₂ 1420", count: 1 });
  assert.deepEqual(view(pillView, hass({ notices: [CO2, DRY] })), { icon: "mdi:alert", text: "2 alerts", count: 2 });
});
test("the pill is the ambient pages' and gives way to the banner", async () => {
  await loaded();
  for (const mode of ["controls", "calendar", "off", "unavailable"]) assert.equal(view(pillView, hass({ notices: [CO2], mode })), null);
  assert.equal(view(pillView, hass({ notices: [RED, CO2] })), null);
  assert.equal(view(topPlace, hass({ notices: [RED, CO2] })), "banner");
  assert.equal(view(topPlace, hass({ notices: [CO2] })), "pill");
  assert.equal(view(topPlace, hass()), "none");
  assert.equal(view(topPlace, hass({ notices: [CO2], mode: "controls" })), "none");
});
test("the button: on the controls in hub mode, grey without a count when nothing needs attention", async () => {
  await loaded();
  assert.deepEqual(view(buttonView, hass({ mode: "controls" })), { count: 0, alert: false, compact: false });
  assert.deepEqual(view(buttonView, hass({ mode: "controls", notices: [SMOKE, RED, CO2, { ...DRY, hub: { ...DRY.hub, hidden: true } }] })), { count: 3, alert: true, compact: false });
  assert.equal(view(buttonView, hass({ notices: [CO2] })), null);
  const plan = { ...CONFIG, hide_when: [{ entity: "input_boolean.ramka_controls_plan", state: "on" }] };
  assert.equal(view(buttonView, hass({ mode: "controls", extra: { "input_boolean.ramka_controls_plan": { state: "on", attributes: {} } } }), plan), null);
});
test("the button is compact beside the weather warnings button", async () => {
  restore(); restore = stubFetch({ en: { "climate-air": STRINGS.en["climate-air"] } });
  await loaded();
  assert.equal(view(buttonView, hass({ mode: "controls", notices: [CO2] })).compact, true);
});
test("outside hub mode every view is empty", async () => {
  for (const h of [hass({ notices: [CO2] }), hass({ notices: [CO2], mode: "controls" })]) for (const fn of [pillView, buttonView]) assert.equal(view(fn, h), null);
  await loaded();
  assert.equal(view(pillView, hass({ notices: [CO2], hub: false })), null);
  assert.equal(view(pillView, hass({ notices: [CO2], index: null })), null);
});
test("syncStrings loads once per index and tells when it ends", async () => {
  const h = hass({ notices: [CO2] });
  let done = 0;
  await new Promise((r) => syncStrings(classicCtx(h, CONFIG), () => { done += 1; r(); }));
  assert.equal(done, 1);
  assert.equal(view(topPlace, h), "pill");
});
