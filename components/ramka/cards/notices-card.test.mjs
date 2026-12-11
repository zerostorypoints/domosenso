import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import "./notices-card.js";
import { clearStrings, loadStrings } from "./lib/notices.js";
import { LAYERS } from "./lib/layers.js";
import { CONFIG, CO2, DRY, RED, SMOKE, STRINGS, hass, stubFetch } from "./testing/notices-fixtures.mjs";

let restore;
// A pressed line's 30 s wait must not keep node --test alive after the test.
const mounted = [];
const settle = () => { for (const card of mounted.splice(0)) card.presses.destroy(); };
beforeEach(() => { settle(); clearStrings(); restore?.(); restore = stubFetch(); document.body.replaceChildren(); });
after(() => { settle(); restore?.(); });
const loaded = (lang = "en") => loadStrings(`/local/domosenso/notices/${lang}.json`, 7);
export function mount(h, config = CONFIG) {
  const card = document.createElement("notices-card");
  card.setConfig(config); card.hass = h; document.body.append(card);
  mounted.push(card);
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

const open = async (h) => { await loaded(h.language); const card = mount(h); card.openCentre(); card.hass = h; return card; };
const lines = (card, part) => [...card.centre.querySelectorAll(`section[data-part="${part}"] .line`)].map((l) => l.dataset.key);

test("the centre: three parts, an empty one left out, over the controls only", async (t) => {
  // The hidden line's end is today on the hub's clock (UTC): it reads as a time without a weekday.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-11T08:30:00Z") });
  const quiet = { ...DRY, hub: { ...DRY.hub, attention: "silent" } }, hidden = { ...CO2, id: "climate-air.co2_high/room:kitchen", hub: { ...CO2.hub, hidden: true, hidden_until: "2026-12-11T09:15:00+01:00" } };
  const card = await open(hass({ mode: "controls", notices: [RED, CO2, quiet, hidden] }));
  assert.equal(layer("centre").style.zIndex, String(LAYERS.noticesCentre));
  assert.deepEqual([lines(card, "active"), lines(card, "quiet"), lines(card, "hidden")], [[RED.id, CO2.id], [DRY.id], [hidden.id]]);
  assert.match(card.centre.querySelector(`section[data-part="hidden"] .meta`).textContent, /until 08:15/);
  assert.equal(card.centre.querySelector(".none").hidden, true);
  card.hass = hass({ mode: "controls", notices: [CO2] });
  assert.equal(card.centre.querySelector('section[data-part="quiet"]'), null);
  card.hass = hass({ mode: "controls" });
  assert.equal(card.centre.querySelector(".none").textContent, "Nothing needs attention");
});
test("Later, Dismiss and Show again go through the hub's script with the surface", async () => {
  const hidden = { ...DRY, hub: { ...DRY.hub, hidden: true } };
  const h = hass({ mode: "controls", notices: [CO2, hidden] });
  const card = await open(h);
  const tap = (key, r) => card.centre.querySelector(`.line[data-key="${key}"] [data-respond="${r}"]`).click();
  tap(CO2.id, "snooze"); tap(hidden.id, "restore");
  const sent = h.calls.filter(([, s]) => s === "domosenso_notice_respond").map(([, , d]) => d);
  assert.deepEqual(sent, [{ id: CO2.id, response: "snooze", revision: 1, surface: "ramka" }, { id: DRY.id, response: "restore", revision: 1, surface: "ramka" }]);
  assert.equal(card.centre.querySelector(`.line[data-key="${CO2.id}"] [data-respond="dismiss"]`).disabled, true);
});
test("the centre closes by Close, by the mode leaving the controls, and waits 3 s for them", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const card = await open(hass({ mode: "controls", notices: [CO2] }));
  assert.equal(card.centre.querySelector(".backdrop").hidden, false);
  card.centre.querySelector(".close").click();
  assert.deepEqual([card.centreOpen, card.centre.querySelector(".backdrop").hidden], [false, true]);
  card.openCentre(); card.hass = hass({ mode: "ambient", notices: [CO2] });
  assert.equal(card.centreOpen, true);                       // opened from the pill: the controls are on their way
  card.hass = hass({ mode: "controls", notices: [CO2] });
  assert.equal(card.centre.querySelector(".backdrop").hidden, false);
  card.hass = hass({ mode: "ambient", notices: [CO2] });
  assert.equal(card.centreOpen, false);                      // the controls' idle timeout
  card.openCentre(); t.mock.timers.tick(3001); card.hass = hass({ mode: "ambient", notices: [CO2] });
  assert.equal(card.centreOpen, false);
});
test("Show opens the page and closes; Details hands over to the warnings list", async () => {
  const h = hass({ mode: "controls", notices: [RED] });
  const card = await open(h);
  const seen = [];
  const listen = (e) => seen.push(e.detail);
  window.addEventListener("domosenso-ramka-sheet", listen);
  card.centre.querySelector('[data-sheet="warnings"]').click();
  window.removeEventListener("domosenso-ramka-sheet", listen);
  assert.deepEqual([seen, card.centreOpen], [[{ sheet: "warnings" }], false]);
  card.openCentre(); card.hass = h;
  const show = card.centre.querySelector('[data-open="climate"]');
  assert.equal(show.textContent, "Show Climate");
  show.click();
  assert.deepEqual(h.calls.at(-1), ["script", "ramka_notice_open", { page: "climate" }]);
  assert.equal(card.centreOpen, false);
});
test("every tap in the centre keeps the controls up, once a second", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const h = hass({ mode: "controls", notices: [CO2] });
  const card = await open(h);
  const panel = card.centre.querySelector(".panel");
  panel.click(); panel.click();
  t.mock.timers.tick(1001); panel.click();
  assert.equal(h.calls.filter(([, s]) => s === "ramka_show_controls").length, 2);
});
test("a title with markup is drawn as text", async () => {
  const evil = { ...SMOKE, id: "demo-sensor.note", kind: "demo-sensor.note", attention: "glance", hub: { ...SMOKE.hub, attention: "glance" }, text: { title: "<img src=x onerror=alert(1)>", body: "<b>bold</b>" } };
  const card = await open(hass({ mode: "controls", notices: [evil] }));
  assert.equal(card.centre.querySelector("img"), null);
  assert.equal(card.centre.querySelector("b"), null);
  assert.equal(card.centre.querySelector(".line .title").textContent, "<img src=x onerror=alert(1)>");
  assert.equal(card.centre.querySelector(".line .body").textContent, "<b>bold</b>");
});
test("the centre in Polish", async () => {
  const card = await open(hass({ mode: "controls", lang: "pl", notices: [CO2] }));
  assert.equal(card.centre.querySelector('[data-open="air"]').textContent, "Pokaż: Powietrze");
  assert.equal(card.centre.querySelector('section[data-part="active"] .pt').textContent, "Wymaga uwagi");
});

const tick = () => new Promise((r) => setTimeout(r, 0));

test("the card loads its own strings and draws when they arrive", async () => {
  const card = mount(hass({ notices: [CO2] }));
  assert.equal(card.top.querySelector(".pill").hidden, true);
  await tick();
  assert.equal(card.top.querySelector(".pill").hidden, false);
  assert.equal(card.top.querySelector(".pill .text").textContent, "Living room CO₂ 1420");
});
test("hass updates during one load: one render when it ends", async () => {
  const card = mount(hass({ notices: [CO2] }));
  let renders = 0;
  const render = card._render.bind(card);
  card._render = () => { renders += 1; render(); };
  for (let i = 0; i < 50; i += 1) card.hass = hass({ notices: [CO2] });
  renders = 0;
  await tick();
  assert.equal(renders, 1);
});
test("the button keeps the controls up, once a second", async () => {
  await loaded();
  const h = hass({ mode: "controls" });
  const card = mount(h);
  const button = card.shadowRoot.querySelector(".button");
  button.click(); button.click();
  assert.deepEqual(h.calls, [["script", "ramka_show_controls", {}]]);
});
test("the button is compact exactly beside the weather warnings button", async () => {
  await loaded();
  const card = mount(hass({ mode: "controls", notices: [CO2] }));
  assert.equal(card.shadowRoot.querySelector(".button").classList.contains("compact"), false);
  clearStrings(); restore(); restore = stubFetch({ en: { "climate-air": STRINGS.en["climate-air"] } });
  await loaded();
  card.hass = hass({ mode: "controls", notices: [CO2] });
  assert.equal(card.shadowRoot.querySelector(".button").classList.contains("compact"), true);
});
test("the button's taps and swipes are its own", async () => {
  await loaded();
  const card = mount(hass({ mode: "controls" }));
  assert.ok(card.hasAttribute("data-own-tap") && card.hasAttribute("data-own-swipe"));
});

test("the banner replaces the pill; OK acknowledges; Show opens the page", async () => {
  await loaded();
  const h = hass({ notices: [RED, CO2] });
  const card = mount(h);
  const banner = card.top.querySelector(".banner");
  assert.deepEqual([banner.hidden, card.top.querySelector(".pill").hidden], [false, true]);
  assert.deepEqual([banner.querySelector(".title").textContent, banner.querySelector(".body").textContent, banner.querySelector(".more").textContent],
    ["Severe thunderstorm", "Official weather warning: Severe thunderstorm.", "+1"]);
  const ok = banner.querySelector('[data-respond="acknowledge"]');
  assert.equal(ok.textContent, "OK");
  ok.click(); ok.click();
  assert.deepEqual(h.calls, [["script", "domosenso_notice_respond", { id: "weather.warning", response: "acknowledge", revision: 1, surface: "ramka" }]]);
  assert.equal(ok.disabled, true);
  banner.querySelector('[data-open="climate"]').click();
  assert.deepEqual(h.calls.at(-1), ["script", "ramka_notice_open", { page: "climate" }]);
  // Answered: the hub lowers it, the pill counts it.
  card.hass = hass({ notices: [CO2, { ...RED, hub: { ...RED.hub, attention: "glance", acknowledged: true } }] });
  assert.deepEqual([banner.hidden, card.top.querySelector(".pill .text").textContent], [true, "2 alerts"]);
});
test("a tap on the banner's text or its count opens the centre", async () => {
  await loaded();
  const h = hass({ notices: [RED, CO2] });
  const card = mount(h);
  card.top.querySelector(".banner .text").click();
  assert.deepEqual([h.calls.at(-1), card.centreOpen], [["script", "ramka_show_controls", {}], true]);
});
test("a rejected OK gives the button back and says so", async () => {
  await loaded();
  const h = hass({ notices: [RED] });
  h.reply = () => Promise.reject(new Error("no"));
  const card = mount(h);
  card.top.querySelector('.banner [data-respond="acknowledge"]').click();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(card.top.querySelector('.banner [data-respond="acknowledge"]').disabled, false);
  assert.equal(card.top.querySelector(".banner .said").textContent, "Answer not sent");
});
