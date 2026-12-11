import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import "./notices-card.js";
import { clearStrings, loadStrings } from "./lib/notices.js";
import { LAYERS } from "./lib/layers.js";
import { CONFIG, CO2, DRY, hass, stubFetch } from "./testing/notices-fixtures.mjs";

let restore;
beforeEach(() => { clearStrings(); restore?.(); restore = stubFetch(); document.body.replaceChildren(); });
after(() => restore?.());
const loaded = (lang = "en") => loadStrings(`/local/domosenso/notices/${lang}.json`, 7);
export function mount(h, config = CONFIG) {
  const card = document.createElement("notices-card");
  card.setConfig(config); card.hass = h; document.body.append(card);
  return card;
}
const layer = (name) => document.querySelector(`[data-ramka-notices="${name}"]`);

test("draws nothing until the strings are loaded", async () => {
  const card = mount(hass({ notices: [CO2] }));
  assert.equal(card.top.querySelector(".pill")?.hidden ?? true, true);
  assert.equal(card.shadowRoot.querySelector(".button")?.hidden ?? true, true);
  await loaded(); await Promise.resolve();
  card.hass = hass({ notices: [CO2] });
  assert.equal(card.top.querySelector(".pill").hidden, false);
});
test("the pill in its body layer: one notice by name, several by count", async () => {
  await loaded();
  const card = mount(hass({ notices: [CO2] }));
  assert.equal(layer("top").style.zIndex, String(LAYERS.noticesTop));
  assert.equal(card.top.querySelector(".pill .text").textContent, "Living room CO₂ 1420");
  card.hass = hass({ notices: [CO2, DRY] });
  assert.equal(card.top.querySelector(".pill .text").textContent, "2 alerts");
  card.hass = hass();
  assert.equal(card.top.querySelector(".pill").hidden, true);
});
test("a tap on the pill is its own, shows the controls and asks for the centre", async () => {
  await loaded();
  const h = hass({ notices: [CO2] });
  const card = mount(h);
  const pill = card.top.querySelector(".pill");
  assert.ok(layer("top").hasAttribute("data-own-tap") && layer("top").hasAttribute("data-own-swipe"));
  pill.click();
  assert.deepEqual(h.calls, [["script", "ramka_show_controls", {}]]);
  assert.equal(card.centreOpen, true);
});
test("the button on the controls: grey without a count, in the alert colour with one", async () => {
  await loaded();
  const card = mount(hass({ mode: "controls" }));
  const button = card.shadowRoot.querySelector(".button");
  assert.deepEqual([button.hidden, button.classList.contains("alert"), button.querySelector(".count").hidden], [false, false, true]);
  assert.equal(button.textContent.trim(), "Notices");
  card.hass = hass({ mode: "controls", notices: [CO2, DRY] });
  assert.deepEqual([button.classList.contains("alert"), button.querySelector(".count").textContent], [true, "2"]);
  button.click();
  assert.equal(card.centreOpen, true);
  card.hass = hass({ notices: [CO2] });
  assert.equal(button.hidden, true);
});
