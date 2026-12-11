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

// Fix round 1 of the centre's review.
const line = (card, key) => card.centre.querySelector(`.line[data-key="${key}"]`);
const responded = (h) => h.calls.filter(([, s]) => s === "domosenso_notice_respond");
const flush = async () => { for (let i = 0; i < 4; i += 1) await Promise.resolve(); };

test("an unrelated entity change redraws nothing; a change of the hub does", async () => {
  const h = hass({ mode: "controls", notices: [CO2] });
  const card = await open(h);
  const later = line(card, CO2.id).querySelector('[data-respond="snooze"]');
  card.hass = { ...h, states: { ...h.states, "light.unrelated": { state: "on", attributes: {} } } };
  assert.equal(line(card, CO2.id).querySelector('[data-respond="snooze"]'), later);
  card.hass = hass({ mode: "controls", notices: [CO2, DRY] });
  assert.deepEqual(lines(card, "active"), [CO2.id, DRY.id]);
  // The banner's OK likewise.
  const a = hass({ notices: [RED] });
  card.hass = a;
  const ok = card.top.querySelector('.banner [data-respond="acknowledge"]');
  const title = card.top.querySelector(".banner .title");
  card.hass = { ...a, states: { ...a.states, "light.unrelated": { state: "on", attributes: {} } } };
  assert.equal(card.top.querySelector('.banner [data-respond="acknowledge"]'), ok);
  card.hass = hass({ notices: [{ ...RED, text: { title: "Hail", body: "" } }] });
  assert.equal(title.textContent, "Hail");
});
test("a pressed line's buttons come back when the hub answers", async () => {
  const card = await open(hass({ mode: "controls", notices: [CO2] }));
  line(card, CO2.id).querySelector('[data-respond="snooze"]').click();
  assert.equal(line(card, CO2.id).querySelector('[data-respond="dismiss"]').disabled, true);
  card.hass = hass({ mode: "controls", notices: [{ ...CO2, hub: { ...CO2.hub, acknowledged: true } }] });
  assert.equal(line(card, CO2.id).querySelector('[data-respond="dismiss"]').disabled, false);
});
test("a rejected and a timed-out answer are said in the line", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = hass({ mode: "controls", notices: [CO2, DRY] });
  let reply = () => Promise.reject(new Error("no"));
  h.reply = (d, service) => (service === "domosenso_notice_respond" ? reply() : Promise.resolve());
  const card = await open(h);
  line(card, CO2.id).querySelector('[data-respond="snooze"]').click();
  await flush();
  const said = (key) => line(card, key).querySelector(".said");
  assert.deepEqual([said(CO2.id).hidden, said(CO2.id).textContent], [false, "Answer not sent"]);
  assert.equal(said(DRY.id).hidden, true);
  reply = () => new Promise(() => {});
  line(card, DRY.id).querySelector('[data-respond="dismiss"]').click();
  t.mock.timers.tick(30000);
  assert.deepEqual([said(DRY.id).hidden, said(DRY.id).textContent], [false, "No answer from the notices hub"]);
});
test("without the hub's script an answer is said as not sent at once", async () => {
  await loaded();
  const h = hass({ mode: "controls", notices: [CO2] });
  const card = mount(h, { ...CONFIG, notices_respond: undefined });
  card.openCentre();
  line(card, CO2.id).querySelector('[data-respond="snooze"]').click();
  await flush();
  assert.deepEqual([responded(h).length, line(card, CO2.id).querySelector(".said").textContent], [0, "Answer not sent"]);
});
test("each button's label, in English and Polish", async () => {
  const hidden = { ...DRY, hub: { ...DRY.hub, hidden: true } };
  for (const [lang, want] of [["en", ["Later", "Dismiss", "Show again", "Details"]], ["pl", ["Później", "Odrzuć", "Pokaż ponownie", "Szczegóły"]]]) {
    const card = await open(hass({ mode: "controls", lang, notices: [RED, hidden] }));
    const text = (sel) => card.centre.querySelector(sel).textContent;
    assert.deepEqual([text(`.line[data-key="${RED.id}"] [data-respond="snooze"]`), text(`.line[data-key="${RED.id}"] [data-respond="dismiss"]`),
      text(`.line[data-key="${DRY.id}"] [data-respond="restore"]`), text('[data-sheet="warnings"]')], want);
    assert.deepEqual([text("h2"), text(".close")], lang === "en" ? ["Notices", "Close"] : ["Powiadomienia", "Zamknij"]);
    document.body.replaceChildren();
  }
});
test("the meta line: reasons, since when, stale; a hidden line without an end", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-11T08:30:00Z") });
  const stale = { ...RED, hub: { ...RED.hub, stale: true } }, hidden = { ...CO2, hub: { ...CO2.hub, hidden: true, hidden_until: null } };
  const card = await open(hass({ mode: "controls", notices: [stale, hidden] }));
  const meta = line(card, RED.id).querySelector(".meta");
  assert.equal(meta.textContent, "Red warning · since 07:00 · data out of date");
  assert.equal(meta.querySelector(".stale").textContent, "data out of date");
  assert.match(line(card, CO2.id).querySelector(".meta").textContent, /Hidden until it ends$/);
});
test("the centre is a modal dialog, shown only in hub mode", async () => {
  await loaded();
  const card = mount(hass({ mode: "controls", notices: [CO2], index: null }));
  card.openCentre();
  assert.equal(card.centre.querySelector(".backdrop").hidden, true);
  const panel = card.centre.querySelector(".panel");
  assert.deepEqual([panel.getAttribute("role"), panel.getAttribute("aria-modal")], ["dialog", "true"]);
});
test("the hub gone: the centre closes and does not come back unasked", async () => {
  const card = await open(hass({ mode: "controls", notices: [CO2] }));
  card.hass = hass({ mode: "controls", notices: [CO2], index: null });
  assert.equal(card.centreOpen, false);
  card.hass = hass({ mode: "controls", notices: [CO2] });
  assert.equal(card.centre.querySelector(".backdrop").hidden, true);
});
test("a hub outage inside the wait keeps the line pressed; a disabled button sends nothing", async () => {
  const h = hass({ mode: "controls", notices: [CO2] });
  const card = await open(h);
  line(card, CO2.id).querySelector('[data-respond="snooze"]').click();
  line(card, CO2.id).querySelector('[data-respond="dismiss"]').dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(responded(h).length, 1);
  card.hass = hass({ mode: "controls", notices: [CO2], index: null });
  assert.equal(card.presses.busy(CO2.id), true);
  card.hass = hass({ mode: "controls", notices: [CO2] });
  assert.equal(card.presses.busy(CO2.id), true);
});
test("Show, Close and Details close without keeping the controls up; the backdrop keeps them", async () => {
  const h = hass({ mode: "controls", notices: [RED] });
  const keeps = () => h.calls.filter(([, s]) => s === "ramka_show_controls").length;
  const card = await open(h);
  card.centre.querySelector('[data-open="climate"]').click();
  card.openCentre(); card.centre.querySelector(".close").click();
  card.openCentre(); card.centre.querySelector('[data-sheet="warnings"]').click();
  assert.equal(keeps(), 0);
  card.openCentre(); card.centre.querySelector(".backdrop").click();
  assert.equal(keeps(), 1);
});
test("a screen's page without a string is named by the screen's label, else not offered", async () => {
  const screens = { "sensor.ramka_screen": { state: "controls", attributes: { screens: [{ id: "music", label: "Music" }, { id: "garage" }] } } };
  const n = (page, id) => ({ ...CO2, id, actions: [{ id: "open", type: "open", page }] });
  const card = await open(hass({ mode: "controls", notices: [n("music", "a"), n("garage", "b")], extra: screens }));
  assert.equal(card.centre.querySelector('[data-open="music"]').textContent, "Show Music");
  assert.equal(card.centre.querySelector('[data-open="garage"]'), null);
});
