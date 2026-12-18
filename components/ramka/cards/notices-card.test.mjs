import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import "./notices-card.js";
import { clearStrings, loadStrings } from "./lib/notices.js";
import { LAYERS } from "./lib/layers.js";
import { SEVERITY_COLOURS, severityColour } from "./lib/notices-classic.js";
import { CONFIG, CO2, DRY, RED, SMOKE, STRINGS, hass, stubFetch } from "./testing/notices-fixtures.mjs";

let restore;
// A pressed line's 30 s wait must not keep node --test alive after the test.
const mounted = [];
const settle = () => { for (const card of mounted.splice(0)) card.presses.destroy(); };
beforeEach(() => { settle(); clearStrings(); restore?.(); restore = stubFetch(); document.body.replaceChildren(); });
// An emptied body disconnects every card: no ringing alarm re-arms its 300 s timer after the last test.
after(() => { settle(); document.body.replaceChildren(); restore?.(); });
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
  assert.equal(button.getAttribute("aria-label"), "Notices");
  card.hass = hass({ mode: "controls", notices: [DRY] });
  assert.equal(button.classList.contains("alert"), false);
  assert.equal(button.querySelector(".count").textContent, "1");
  card.hass = hass({ mode: "controls", notices: [CO2, DRY] });
  assert.deepEqual([button.classList.contains("alert"), button.querySelector(".count").textContent], [true, "2"]);
  assert.equal(button.getAttribute("aria-label"), "Notices (2)");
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
test("a title with markup is drawn as text in the centre", async () => {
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
// Found in a home's staging: on a real controls view the labelled button covered a header tile's text.
// The ruling (SPEC-083): the button is always the compact one, with or without the weather button.
test("the button is always compact: 44 px, the bell, the count as a badge; its name carries label and count", async () => {
  for (const files of [STRINGS, { en: { "climate-air": STRINGS.en["climate-air"] } }]) {
    clearStrings(); restore(); restore = stubFetch(files);
    await loaded();
    const card = mount(hass({ mode: "controls", notices: [CO2] }));
    const button = card.shadowRoot.querySelector(".button");
    assert.equal(getComputedStyle(button).width, "44px");
    assert.equal(button.querySelector(".label"), null);
    assert.equal(button.querySelector("ha-icon").getAttribute("icon"), "mdi:bell");
    const count = button.querySelector(".count");
    assert.deepEqual([count.textContent, getComputedStyle(count).position], ["1", "absolute"]);
    assert.notEqual(getComputedStyle(count).backgroundColor, getComputedStyle(count).color);
    assert.equal(button.getAttribute("aria-label"), "Notices (1)");
    document.body.replaceChildren();
  }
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
  // Later waits for hidden or hidden_until; another change of the hub block is not its answer.
  card.hass = hass({ mode: "controls", notices: [{ ...CO2, hub: { ...CO2.hub, stale: true } }] });
  assert.equal(line(card, CO2.id).querySelector('[data-respond="dismiss"]').disabled, true);
  card.hass = hass({ mode: "controls", notices: [{ ...CO2, hub: { ...CO2.hub, hidden: true } }] });
  assert.equal(line(card, CO2.id).querySelector('[data-respond="restore"]').disabled, false);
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
  assert.match(line(card, CO2.id).querySelector(".meta").textContent, /Hidden until the problem clears$/);
});
// Found in a home's staging: every active line's chip was red, an info notice too. It follows the
// severity as the banner does: critical red, warning amber, info neutral; quiet and hidden lines grey.
test("the chip's colour follows the severity", async () => {
  const quiet = { ...RED, id: "weather.quiet", hub: { ...RED.hub, attention: "silent" } };
  const card = await open(hass({ mode: "controls", notices: [RED, CO2, DRY, { ...SMOKE, attention: "glance", hub: { ...SMOKE.hub, attention: "glance" }, severity: "dire" }, quiet] }));
  const chip = (key) => getComputedStyle(line(card, key).querySelector(".chip")).color;
  assert.deepEqual([line(card, RED.id).dataset.severity, line(card, CO2.id).dataset.severity, line(card, DRY.id).dataset.severity, line(card, SMOKE.id).dataset.severity],
    ["critical", "warning", "info", "critical"]);
  const [red, amber, grey] = [chip(RED.id), chip(CO2.id), chip(DRY.id)];
  assert.equal(new Set([red, amber, grey]).size, 3);
  assert.equal(chip("weather.quiet"), grey);
});
// Found in a home's staging: the Polish line read unfinished ("Ukryte, dopóki nie minie").
test("a hidden line without an end reads as a whole sentence in Polish and German", async () => {
  const hidden = { ...CO2, hub: { ...CO2.hub, hidden: true, hidden_until: null } };
  restore(); restore = stubFetch({ ...STRINGS, de: STRINGS.en });
  for (const [lang, want] of [["pl", /Ukryte, dopóki problem nie ustąpi$/], ["de", /Ausgeblendet, bis das Problem vorbei ist$/]]) {
    const card = await open(hass({ mode: "controls", lang, notices: [hidden] }));
    assert.match(line(card, CO2.id).querySelector(".meta").textContent, want);
    document.body.replaceChildren();
  }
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

// The banner's open review items.
test("two notices at interrupt: the first in the hub's order, +N counts the rest and the pill's", async () => {
  await loaded();
  const hail = { ...RED, id: "weather.warning/zone:north", text: { title: "Hail", body: "" } };
  const card = mount(hass({ notices: [RED, hail, CO2, DRY] }));
  const banner = card.top.querySelector(".banner");
  assert.deepEqual([banner.querySelector(".title").textContent, banner.querySelector(".more").textContent], ["Severe thunderstorm", "+3"]);
});
test("the banner without others hides +N; without a page it offers no Show", async () => {
  await loaded();
  const card = mount(hass({ notices: [{ ...RED, actions: [] }] }));
  const banner = card.top.querySelector(".banner");
  assert.deepEqual([banner.querySelector(".more").hidden, banner.querySelector("[data-open]").hidden], [true, true]);
});
test("a tap on the banner's +N opens the centre", async () => {
  await loaded();
  const card = mount(hass({ notices: [RED, CO2] }));
  card.top.querySelector(".banner .more").click();
  assert.equal(card.centreOpen, true);
});
test("an OK without an answer says so after 30 s", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await loaded();
  const h = hass({ notices: [RED] });
  h.reply = () => new Promise(() => {});
  const card = mount(h);
  card.top.querySelector('.banner [data-respond="acknowledge"]').click();
  t.mock.timers.tick(30000);
  assert.deepEqual([card.top.querySelector(".banner .said").textContent, card.top.querySelector('.banner [data-respond="acknowledge"]').disabled], ["No answer from the notices hub", false]);
});
test("a title with markup is drawn as text in the banner", async () => {
  await loaded();
  const card = mount(hass({ notices: [{ ...RED, text: { title: "<img src=x onerror=alert(1)>", body: "<b>bold</b>" } }] }));
  assert.deepEqual([card.top.querySelector("img"), card.top.querySelector("b")], [null, null]);
  assert.equal(card.top.querySelector(".banner .title").textContent, "<img src=x onerror=alert(1)>");
});
test("the banner's notice leaving while OK waits releases the press", async () => {
  await loaded();
  const h = hass({ notices: [RED] });
  h.reply = () => new Promise(() => {});
  const card = mount(h);
  card.top.querySelector('.banner [data-respond="acknowledge"]').click();
  card.hass = hass({ notices: [CO2] });
  assert.deepEqual([card.presses.busy(RED.id), card.top.querySelector(".banner").hidden, card.top.querySelector(".pill").hidden], [false, true, false]);
});
test("the banner's colour reads only its own severities", async () => {
  await loaded();
  const colour = (severity) => { const card = mount(hass({ notices: [{ ...RED, severity }] })); const c = card.top.querySelector(".banner").style.color; document.body.replaceChildren(); return c; };
  assert.equal(colour("constructor"), colour("unknown"));
  assert.notEqual(colour("warning"), colour("unknown"));
});
test("a rejected keep or open is caught", async () => {
  await loaded();
  const h = hass({ notices: [RED, CO2] });
  h.reply = () => Promise.reject(new Error("no"));
  const seen = [];
  const listen = (e) => seen.push(e);
  process.on("unhandledRejection", listen);
  const card = mount(h);
  card.top.querySelector(".banner .text").click();
  card.top.querySelector('.banner [data-open="climate"]').click();
  await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0));
  process.off("unhandledRejection", listen);
  assert.deepEqual([h.calls.map(([, s]) => s), seen.length], [["ramka_show_controls", "ramka_notice_open"], 0]);
});

// The full screen.
function fakeSound(running = true) {
  const s = { context: { state: running ? "running" : "suspended" }, played: [], stopped: 0, closed: 0, unlocks: 0,
    async unlockAudioContext() { s.unlocks += 1; s.context.state = "running"; return true; },
    play(seconds) { if (s.context.state !== "running") return false; s.played.push(seconds); return true; },
    stop() { s.stopped += 1; }, close() { s.closed += 1; s.context.state = "suspended"; } };
  return s;
}
function mountAlarm(h, sound = fakeSound()) {
  const card = document.createElement("notices-card");
  card.sound = sound; card.setConfig(CONFIG); card.hass = h; document.body.append(card);
  mounted.push(card);
  return card;
}
const layers = () => [...document.querySelectorAll("[data-ramka-notices]")].map((l) => l.getAttribute("data-ramka-notices")).sort();
test("the alarm is over everything, with sound, without Dismiss", async () => {
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [SMOKE, RED], mode: "controls" }), sound);
  const host = layer("alarm");
  assert.equal(host.style.zIndex, String(LAYERS.noticesAlarm));
  assert.ok(LAYERS.noticesAlarm > LAYERS.timer && LAYERS.noticesAlarm > LAYERS.corners);
  assert.ok(host.hasAttribute("data-own-tap") && host.hasAttribute("data-own-swipe"));
  assert.equal(host.style.pointerEvents, "auto");
  assert.equal(card.alarm.querySelector(".veil").hidden, false);
  const dialog = card.alarm.querySelector(".alarm");
  assert.deepEqual([dialog.getAttribute("role"), dialog.getAttribute("aria-modal")], ["alertdialog", "true"]);
  assert.equal(card.alarm.querySelector(".alarm .title").textContent, "Smoke in the hall");
  assert.equal(card.alarm.querySelector(".alarm .body").textContent, "The hall detector reports smoke.");
  assert.match(card.alarm.querySelector(".alarm .since").textContent, /^since (\w+ )?07:00$/);
  assert.equal(card.alarm.querySelector(".alarm .since").hidden, false);
  assert.equal(card.alarm.querySelector(".alarm .stale").hidden, true);
  assert.equal(card.alarm.querySelector(".alarm .more").hidden, true);
  assert.deepEqual([...card.alarm.querySelectorAll(".alarm button:not([hidden])")].map((b) => b.textContent), ["Acknowledge"]);
  assert.deepEqual(sound.played, [300]);
  assert.equal(card.alarm.querySelector(".sound-off").hidden, true);
});
test("without an alarm the full screen is hidden and lets taps through", async () => {
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [RED] }), sound);
  assert.deepEqual([card.alarm.querySelector(".veil").hidden, layer("alarm").style.pointerEvents, sound.played], [true, "none", []]);
});
test("two alarms: the first, +1 for the other", async () => {
  await loaded();
  const card = mountAlarm(hass({ notices: [SMOKE, { ...SMOKE, id: "demo-sensor.smoke/device:kitchen_detector", text: { title: "Smoke in the kitchen", body: "" } }] }));
  assert.deepEqual([card.alarm.querySelector(".alarm .title").textContent, card.alarm.querySelector(".alarm .more").hidden, card.alarm.querySelector(".alarm .more").textContent], ["Smoke in the hall", false, "+1"]);
});
test("a second tap on Acknowledge sends nothing", async () => {
  await loaded();
  const h = hass({ notices: [SMOKE] });
  const card = mountAlarm(h);
  const ack = card.alarm.querySelector('[data-respond="acknowledge"]');
  ack.click(); ack.click();
  assert.deepEqual(h.calls, [["script", "domosenso_notice_respond", { id: SMOKE.id, response: "acknowledge", revision: 1, surface: "ramka" }]]);
  assert.equal(ack.disabled, true);
});
test("acknowledged, it gives way to the banner and the sound stops", async () => {
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [SMOKE] }), sound);
  card.hass = hass({ notices: [{ ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } }] });
  assert.deepEqual([card.alarm.querySelector(".veil").hidden, card.top.querySelector(".banner").hidden], [true, false]);
  assert.ok(sound.stopped >= 1);
  assert.deepEqual(card.top.querySelector(".banner .title").textContent, "Smoke in the hall");
  // The banner covers the zone: the title and the weather banner hide under it (lib/ramka-zone.js).
  const { zoneCovered } = await import("./lib/ramka-zone.js");
  assert.equal(zoneCovered(), true);
  card.hass = hass({ notices: [] });
  assert.equal(zoneCovered(), false, "uncovered when the banner goes");
});
test("locked sound says so; a touch of the full screen unlocks and plays", async () => {
  await loaded();
  const sound = fakeSound(false);
  const card = mountAlarm(hass({ notices: [SMOKE] }), sound);
  assert.equal(card.alarm.querySelector(".sound-off").hidden, false);
  assert.equal(card.alarm.querySelector(".sound-off").textContent, "Sound is off on this screen. Touch it to turn the sound on.");
  card.alarm.querySelector(".veil").dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual([sound.played, card.alarm.querySelector(".sound-off").hidden], [[300], true]);
});
test("the page's first touch unlocks the sound, once", async () => {
  await loaded();
  const sound = fakeSound(false);
  const card = mountAlarm(hass({ notices: [SMOKE] }), sound);
  document.dispatchEvent(new window.Event("pointerdown"));
  await flush();
  document.dispatchEvent(new window.Event("pointerdown"));
  await flush();
  assert.deepEqual([sound.unlocks, sound.played, card.alarm.querySelector(".sound-off").hidden], [1, [300], true]);
});
test("the sound runs again after 300 s while the alarm lasts", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await loaded();
  const sound = fakeSound();
  mountAlarm(hass({ notices: [SMOKE] }), sound);
  t.mock.timers.tick(300000);
  assert.deepEqual(sound.played, [300, 300]);
});
test("a hidden page stops the sound; visible again, it plays", async () => {
  await loaded();
  const sound = fakeSound();
  mountAlarm(hass({ notices: [SMOKE] }), sound);
  const see = (state) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state }); document.dispatchEvent(new window.Event("visibilitychange")); };
  try {
    see("hidden");
    assert.deepEqual([sound.stopped, sound.played], [1, [300]]);
    see("visible");
    assert.deepEqual(sound.played, [300, 300]);
  } finally { delete document.visibilityState; }
});
test("Show acknowledges, then opens the page", async () => {
  await loaded();
  const paged = { ...SMOKE, actions: [{ id: "open", type: "open", page: "status" }] };
  const h = hass({ notices: [paged] });
  const card = mountAlarm(h);
  const show = card.alarm.querySelector('[data-open="status"]');
  assert.equal(show.textContent, "Show Status");
  show.click(); show.dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.deepEqual(h.calls.map(([, s, d]) => [s, d.response ?? d.page]), [["domosenso_notice_respond", "acknowledge"], ["ramka_notice_open", "status"]]);
  assert.equal(show.disabled, true);                         // a double tap runs the open script once
});
test("a disconnected card removes its three layers and stops the sound", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [SMOKE] }), sound);
  card.remove();
  assert.equal(document.querySelectorAll("[data-ramka-notices]").length, 0);
  await flush();
  assert.ok(sound.stopped >= 1 && sound.closed === 1);
  assert.deepEqual([card.top, card.centre, card.alarm], [null, null, null]);
  // No timer, listener or render outlives it.
  let renders = 0;
  const render = card._render.bind(card);
  card._render = () => { renders += 1; render(); };
  t.mock.timers.tick(300000);
  document.dispatchEvent(new window.Event("pointerdown"));
  document.dispatchEvent(new window.Event("visibilitychange"));
  await flush();
  assert.deepEqual([sound.played, sound.unlocks, sound.closed, renders], [[300], 0, 1, 0]);
});
test("a card disconnected while its strings load does not draw when they arrive", async () => {
  const card = mount(hass({ notices: [CO2] }));
  let renders = 0;
  card._render = () => { renders += 1; };
  card.remove();
  await tick();
  assert.equal(renders, 0);
});
test("a second card on the page leaves one set of layers", async () => {
  await loaded();
  const oldSound = fakeSound();
  const old = mountAlarm(hass({ notices: [SMOKE] }), oldSound);
  const fresh = mountAlarm(hass({ notices: [SMOKE] }));   // Home Assistant rebuilt the dashboard
  assert.deepEqual(layers(), ["alarm", "centre", "top"]);
  assert.ok(oldSound.stopped >= 1);                        // the old card's sound gave way
  old.remove();
  assert.deepEqual(layers(), ["alarm", "centre", "top"]);
  assert.equal(fresh.alarm.querySelector(".veil").hidden, false);
});
test("the old card disconnected first: the new one draws its own layers", async () => {
  await loaded();
  const old = mountAlarm(hass({ notices: [SMOKE] }));
  old.remove();
  const fresh = mountAlarm(hass({ notices: [SMOKE] }));
  assert.deepEqual(layers(), ["alarm", "centre", "top"]);
  assert.equal(fresh.alarm.querySelector(".veil").hidden, false);
});
test("an Acknowledge on the old card holds the new card's for 30 s", async () => {
  await loaded();
  for (const order of ["old-first", "new-first"]) {
    const h = hass({ notices: [SMOKE] });
    const old = mountAlarm(h);
    old.alarm.querySelector('[data-respond="acknowledge"]').click();
    let fresh;
    if (order === "old-first") { old.remove(); fresh = mountAlarm(h); } else { fresh = mountAlarm(h); old.remove(); }
    const ack = fresh.alarm.querySelector('[data-respond="acknowledge"]');
    assert.equal(ack.disabled, true, order);
    ack.click();
    assert.equal(responded(h).length, 1, order);
    settle(); document.body.replaceChildren();
  }
});
test("a title with markup is drawn as text", async () => {
  await loaded();
  const card = mountAlarm(hass({ notices: [{ ...SMOKE, text: { title: "<img src=x onerror=alert(1)>", body: "" } }] }));
  assert.equal(card.alarm.querySelector("img"), null);
  assert.equal(card.alarm.querySelector(".alarm .title").textContent, "<img src=x onerror=alert(1)>");
});
test("the full screen in German", async () => {
  restore(); restore = stubFetch({ ...STRINGS, de: STRINGS.en });
  await loaded("de");
  const card = mountAlarm(hass({ lang: "de", notices: [SMOKE] }), fakeSound(false));
  assert.deepEqual([card.alarm.querySelector('[data-respond="acknowledge"]').textContent, card.alarm.querySelector(".sound-off").textContent],
    ["Bestätigen", "Der Ton ist auf diesem Bildschirm aus. Zum Einschalten berühren."]);
});

// Fix round 2: the centre, the banner and the full screen update in place.
const nodesOf = (card) => [...card.centre.querySelectorAll(".line, .line button")];

test("a hub change to one notice's text keeps every line and button node and updates the text", async () => {
  const card = await open(hass({ mode: "controls", notices: [CO2, RED, { ...DRY, hub: { ...DRY.hub, hidden: true } }] }));
  const before = nodesOf(card);
  const pt = card.centre.querySelector('section[data-part="active"] .pt');
  const reading = { ...CO2, updated: "2026-12-11T08:31:00+01:00", text: { ...CO2.text, vars: { ...CO2.text.vars, value: 1500 } } };
  card.hass = hass({ mode: "controls", notices: [reading, RED, { ...DRY, hub: { ...DRY.hub, hidden: true } }] });
  const after = nodesOf(card);
  assert.equal(after.length, before.length);
  assert.ok(after.every((n, i) => n === before[i]));
  assert.equal(card.centre.querySelector('section[data-part="active"] .pt'), pt);
  assert.equal(line(card, CO2.id).querySelector(".body").textContent, "Living room: 1500 ppm, limit 1200.");
});
test("a notice added or removed leaves the other lines' nodes; a reorder follows the hub", async () => {
  const card = await open(hass({ mode: "controls", notices: [CO2, DRY] }));
  const co2 = [line(card, CO2.id), ...line(card, CO2.id).querySelectorAll("button")];
  const dry = [line(card, DRY.id), ...line(card, DRY.id).querySelectorAll("button")];
  const same = (nodes, key) => { const now = [line(card, key), ...line(card, key).querySelectorAll("button")]; return now.length === nodes.length && now.every((n, i) => n === nodes[i]); };
  card.hass = hass({ mode: "controls", notices: [CO2, RED, DRY] });
  assert.deepEqual([lines(card, "active"), same(co2, CO2.id), same(dry, DRY.id)], [[CO2.id, RED.id, DRY.id], true, true]);
  card.hass = hass({ mode: "controls", notices: [CO2, DRY] });
  assert.deepEqual([lines(card, "active"), same(co2, CO2.id), same(dry, DRY.id)], [[CO2.id, DRY.id], true, true]);
  card.hass = hass({ mode: "controls", notices: [DRY, CO2] });
  assert.deepEqual([lines(card, "active"), same(co2, CO2.id), same(dry, DRY.id)], [[DRY.id, CO2.id], true, true]);
});
test("a line hidden moves to the Hidden part with its buttons rebuilt; the others stay", async () => {
  const card = await open(hass({ mode: "controls", notices: [CO2, DRY] }));
  const node = line(card, CO2.id), dry = line(card, DRY.id).querySelector('[data-respond="snooze"]');
  card.hass = hass({ mode: "controls", notices: [{ ...CO2, hub: { ...CO2.hub, hidden: true } }, DRY] });
  assert.deepEqual([lines(card, "active"), lines(card, "hidden")], [[DRY.id], [CO2.id]]);
  assert.equal(line(card, CO2.id), node);
  assert.deepEqual([...node.querySelectorAll("button")].map((b) => b.dataset.respond), ["restore"]);
  assert.equal(line(card, DRY.id).querySelector('[data-respond="snooze"]'), dry);
  card.hass = hass({ mode: "controls", notices: [DRY] });
  assert.equal(card.centre.querySelector('section[data-part="hidden"]'), null);
});
test("the full screen's Acknowledge stays the same node through a hub change", async () => {
  await loaded();
  const card = mount(hass({ notices: [SMOKE] }));
  const ack = card.alarm.querySelector('[data-respond="acknowledge"]');
  card.hass = hass({ notices: [{ ...SMOKE, text: { title: "Smoke in the kitchen", body: "" } }] });
  assert.equal(card.alarm.querySelector('[data-respond="acknowledge"]'), ack);
  assert.equal(card.alarm.querySelector(".title").textContent, "Smoke in the kitchen");
});
test("the banner says a rejected and a timed-out OK in its shown .said line", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await loaded();
  const h = hass({ notices: [RED] });
  let reply = () => Promise.reject(new Error("no"));
  h.reply = (d, service) => (service === "domosenso_notice_respond" ? reply() : Promise.resolve());
  const card = mount(h);
  const said = card.top.querySelector(".banner .said");
  card.top.querySelector('.banner [data-respond="acknowledge"]').click();
  await flush();
  assert.deepEqual([said.hidden, said.textContent], [false, "Answer not sent"]);
  reply = () => new Promise(() => {});
  card.top.querySelector('.banner [data-respond="acknowledge"]').click();
  assert.equal(said.hidden, true);
  t.mock.timers.tick(30000);
  assert.deepEqual([said.hidden, said.textContent], [false, "No answer from the notices hub"]);
});
test("the banner's Show names a page without a string by the screen's label", async () => {
  await loaded();
  const screens = { "sensor.ramka_screen": { state: "ambient", attributes: { screens: [{ id: "music", label: "Music" }] } } };
  const card = mount(hass({ notices: [{ ...RED, actions: [{ id: "open", type: "open", page: "music" }] }], extra: screens }));
  assert.equal(card.top.querySelector('.banner [data-open="music"]').textContent, "Show Music");
});
test("a null entry in hide_when holds nothing: the button shows", async () => {
  await loaded();
  const card = mount(hass({ mode: "controls" }), { ...CONFIG, hide_when: [null] });
  assert.equal(card.shadowRoot.querySelector(".button").hidden, false);
});

// Fix round 1 of the full screen's review.
const veilShown = (card) => card.alarm?.querySelector(".veil").hidden === false;
const owners = () => [...document.querySelectorAll("[data-ramka-notices]")];
test("a card that took the layers gives them back when it leaves (the card editor's preview)", async () => {
  await loaded();
  const live = mountAlarm(hass({ notices: [SMOKE] }));
  const preview = mountAlarm(hass({ notices: [SMOKE] }));
  assert.deepEqual([live.alarm, veilShown(preview)], [null, true]);
  preview.remove();                                           // Cancel in the editor
  assert.deepEqual([layers(), veilShown(live), owners().every((l) => live.alarm === l.shadowRoot || live.top === l.shadowRoot || live.centre === l.shadowRoot)], [["alarm", "centre", "top"], true, true]);
});
test("the owner leaves: the most recently connected card still on the page takes the layers", async () => {
  await loaded();
  const a = mountAlarm(hass({ notices: [SMOKE] }));
  const b = mountAlarm(hass({ notices: [SMOKE] }));
  const c = mountAlarm(hass({ notices: [SMOKE] }));
  b.remove();                                                 // not the owner: nothing moves
  assert.deepEqual([a.alarm, b.alarm, veilShown(c)], [null, null, true]);
  c.remove();
  assert.deepEqual([layers(), veilShown(a)], [["alarm", "centre", "top"], true]);
  a.remove();
  assert.deepEqual(layers(), []);
});
test("the full screen shares one sound for the page and keeps it through a move", async () => {
  await loaded();
  const card = document.createElement("notices-card");
  const other = document.createElement("notices-card");
  assert.equal(card.sound, other.sound);
  const sound = fakeSound(false);
  card.sound = sound; card.setConfig(CONFIG); card.hass = hass(); document.body.append(card);
  mounted.push(card);
  document.dispatchEvent(new window.Event("pointerdown"));    // the page's first touch
  await flush();
  const host = document.createElement("div"); document.body.append(host);
  host.append(card);                                          // moved in the page: disconnected and connected
  await flush();
  card.hass = hass({ notices: [SMOKE] });                    // an alarm arrives
  assert.deepEqual([sound.closed, sound.played, card.alarm.querySelector(".sound-off").hidden], [0, [300], true]);
});
test("a card on a page touched before unlocks the sound at once", async () => {
  await loaded();
  const old = mountAlarm(hass(), fakeSound(false));
  const sound = old.sound;
  document.dispatchEvent(new window.Event("pointerdown"));
  await flush();
  old.remove(); await flush();                               // the last card left: the sound closed
  assert.equal(sound.closed, 1);
  Object.defineProperty(globalThis.navigator, "userActivation", { configurable: true, value: { hasBeenActive: true } });
  try {
    const fresh = mountAlarm(hass({ notices: [SMOKE] }), sound);   // Home Assistant rebuilt the dashboard
    await flush();
    assert.deepEqual([sound.played, fresh.alarm.querySelector(".sound-off").hidden], [[300], true]);
  } finally { delete globalThis.navigator.userActivation; }
});
test("a reconnected card redraws on a press", async () => {
  await loaded();
  const card = mountAlarm(hass({ notices: [SMOKE] }));
  card.remove();
  document.body.append(card);
  const ack = card.alarm.querySelector('[data-respond="acknowledge"]');
  ack.click();
  assert.equal(ack.disabled, true);
});
test("a card that leaves, or gives way, takes its centre's listener with it", async () => {
  await loaded();
  const h = hass({ mode: "controls", notices: [CO2] });
  const keeps = () => h.calls.filter(([, s]) => s === "ramka_show_controls").length;
  const a = mount(h); a.openCentre();
  const root = a.centre;
  mount(h);                                                   // a takes no more taps once b has the layers
  root.querySelector(".backdrop").click();
  assert.equal(keeps(), 0);
  const c = mount(h); c.openCentre();
  const cRoot = c.centre;
  c.remove();
  cRoot.querySelector(".backdrop").click();
  assert.equal(keeps(), 0);
});
test("the full screen without a start leaves out since", async () => {
  await loaded();
  const card = mountAlarm(hass({ notices: [{ ...SMOKE, since: undefined }] }));
  assert.deepEqual([card.alarm.querySelector(".since").hidden, card.alarm.querySelector(".since").textContent], [true, ""]);
});
test("the full screen says a rejected and a timed-out Acknowledge", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await loaded();
  const h = hass({ notices: [SMOKE] });
  let reply = () => Promise.reject(new Error("no"));
  h.reply = () => reply();
  const card = mountAlarm(h);
  const said = () => card.alarm.querySelector(".said");
  assert.equal(said().hidden, true);
  card.alarm.querySelector('[data-respond="acknowledge"]').click();
  await flush();
  assert.deepEqual([said().hidden, said().textContent], [false, "Answer not sent"]);
  reply = () => new Promise(() => {});
  card.alarm.querySelector('[data-respond="acknowledge"]').click();
  t.mock.timers.tick(30000);
  assert.deepEqual([said().hidden, said().textContent], [false, "No answer from the notices hub"]);
});
test("a new episode of an alarm is not held by the last one's Acknowledge", async () => {
  await loaded();
  const h = hass({ notices: [SMOKE] });
  h.reply = () => new Promise(() => {});
  const card = mountAlarm(h);
  card.alarm.querySelector('[data-respond="acknowledge"]').click();
  card.hass = hass({ notices: [{ ...SMOKE, since: "2026-12-11T09:30:00+01:00" }] });
  assert.equal(card.alarm.querySelector('[data-respond="acknowledge"]').disabled, false);
});
// Found in a home's staging: the page's title and the music view's logo showed through the pill and
// the banner and collided with the notice's text.
test("the pill and the banner are opaque black and keep their borders; their text is pinned white", async () => {
  await loaded();
  const card = mount(hass({ notices: [CO2] }));
  const css = card.top.querySelector("style").textContent;
  // The pill's visible part is its face (the button around it is the transparent touch target).
  for (const [sel, border] of [["pill \\.face", /border:2px solid currentColor/], ["banner", /border-bottom:3px solid currentColor/]]) {
    const rule = css.match(new RegExp(`\\.${sel}\\{([^}]*)\\}`))[1];
    assert.match(rule, /background:#000(;|$)/, sel);
    assert.match(rule, border, sel);
  }
  assert.doesNotMatch(css, /var\(--primary-text-color/);
});
test("the centre covers the controls: its backdrop is opaque", async () => {
  const card = await open(hass({ mode: "controls", notices: [CO2] }));
  const bg = card.centre.querySelector("style").textContent.match(/\.backdrop\{[^}]*background:([^;}]+)/)[1];
  assert.equal(bg.trim(), "#000");
});

// A hub outage during an alarm.
const outage = (state = "unavailable", opts = {}) => { const h = hass(opts); h.states["sensor.domosenso_notices"] = { state, attributes: {} }; return h; };
test("the hub out during an alarm: the full screen stays, says the data is out of date, and keeps its sound", async () => {
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [{ ...SMOKE, actions: [{ id: "open", type: "open", page: "status" }] }] }), sound);
  for (const state of ["unavailable", "unknown"]) {
    card.hass = outage(state);
    assert.equal(veilShown(card), true, state);
    assert.deepEqual([card.alarm.querySelector(".alarm .title").textContent, card.alarm.querySelector(".stale").hidden, card.alarm.querySelector(".stale").textContent],
      ["Smoke in the hall", false, "data out of date"], state);
    assert.equal(card.alarm.querySelector("[data-open]").hidden, true, state);   // no Show
    assert.deepEqual([sound.played, sound.stopped], [[300], 0], state);
  }
  // Nothing else is kept: the pill, the banner and the centre go.
  assert.deepEqual([card.top.querySelector(".pill").hidden, card.top.querySelector(".banner").hidden], [true, true]);
});
test("Acknowledge during a hub outage sends nothing and hides the full screen here until the hub is back", async () => {
  await loaded();
  const sound = fakeSound();
  const h = hass({ notices: [SMOKE] });
  const card = mountAlarm(h, sound);
  const out = outage();
  card.hass = out;
  card.alarm.querySelector('[data-respond="acknowledge"]').click();
  assert.deepEqual([h.calls.length, out.calls.length, veilShown(card), sound.stopped >= 1], [0, 0, false, true]);
  card.hass = outage("unknown");
  assert.equal(veilShown(card), false);                      // still out: stays hidden here
  card.hass = hass({ notices: [SMOKE] });                    // back: the hub's list decides again
  assert.equal(veilShown(card), true);
  card.hass = outage();
  assert.equal(veilShown(card), true);
  card.hass = hass();                                        // back without the alarm
  card.hass = outage();
  assert.equal(veilShown(card), false);
});
test("an outage keeps no alarm that was acknowledged, and none for a hub absent or never in hub mode", async () => {
  await loaded();
  const card = mountAlarm(hass({ notices: [{ ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } }] }));
  card.hass = outage();
  assert.equal(veilShown(card), false);
  const gone = mountAlarm(hass({ notices: [SMOKE] }));
  gone.hass = hass({ hub: false });
  assert.equal(veilShown(gone), false);
  clearStrings(); restore(); restore = stubFetch({});
  const never = mountAlarm(hass({ notices: [SMOKE] }));
  never.hass = outage();
  assert.equal(veilShown(never), false);
});

// Found on a real dashboard: the pill at the top left covered the ambient page's title. It sits at the
// top right; it shows only on the ambient pages and the notices and weather buttons only on the
// controls, so they never meet. A long text still ends in an ellipsis, the pill growing leftwards.
test("the pill sits at the top right, at most half the screen wide, its text ending in an ellipsis", async () => {
  await loaded();
  const card = mount(hass({ notices: [CO2] }));
  const css = card.top.querySelector("style").textContent;
  const rule = css.match(/\.pill\{([^}]*)\}/)[1];
  assert.ok(rule.split(";").includes("right:calc(var(--ramka-zone-r, 0px) + 16px)"), rule);
  assert.doesNotMatch(rule, /(^|;)\s*left:/);
  assert.ok(rule.split(";").includes("max-width:calc(var(--ramka-zone-w, 100vw) / 2 - 32px)"), rule);
  assert.match(css.match(/\.pill \.text\{([^}]*)\}/)[1], /text-overflow:ellipsis/);
});

// SPEC-083, the ambient top zone (48 px): the pill is 40 px high, 4 px from the top, its text 20 px; the
// button around it is the zone's full height and transparent, so the touch target stays 48 px.
test("the pill sits in the zone: 40 px high 4 px down, inside a transparent 48 px touch target", async () => {
  await loaded();
  const card = mount(hass({ notices: [CO2] }));
  const css = card.top.querySelector("style").textContent;
  const button = css.match(/\.pill\{([^}]*)\}/)[1];
  for (const want of ["top:var(--ramka-zone-y, 0px)", "height:48px", "padding:4px 0", "background:transparent", "border:0"]) assert.ok(button.split(";").includes(want), want);
  const face = css.match(/\.pill \.face\{([^}]*)\}/)[1];
  for (const want of ["height:40px", "box-sizing:border-box", "background:#000", "border:2px solid currentColor", "font-size:20px"]) assert.ok(face.split(";").includes(want), want);
  const pill = card.top.querySelector(".pill");
  assert.ok(pill.querySelector(".face .text") && pill.querySelector(".face ha-icon"), "the text and the icon in the face");
});
test("the pill's outline and icon take the severity's colour, the highest of several", async () => {
  await loaded();
  const LOUD = { ...DRY, id: "plants.dry/plant:ivy", severity: "critical" };
  const colour = (notices) => { const card = mount(hass({ notices })); const c = card.top.querySelector(".pill").style.color; document.body.replaceChildren(); return c; };
  assert.deepEqual([colour([DRY]), colour([CO2, DRY]), colour([DRY, LOUD])], [SEVERITY_COLOURS.info, SEVERITY_COLOURS.warning, SEVERITY_COLOURS.critical]);
  // The text stays white on black whatever the severity.
  const card = mount(hass({ notices: [DRY] }));
  assert.match(card.top.querySelector("style").textContent.match(/\.pill \.text\{([^}]*)\}/)[1], /color:#fff/);
});
test("the banner and the centre's chip use the same table as the pill", async () => {
  await loaded();
  for (const severity of ["info", "warning", "critical", "dire"]) {
    const card = mount(hass({ notices: [{ ...RED, severity }] }));
    assert.equal(card.top.querySelector(".banner").style.color, severityColour(severity), severity);
    document.body.replaceChildren();
  }
  const card = await open(hass({ mode: "controls", notices: [CO2] }));
  const css = card.centre.querySelector("style").textContent;
  assert.match(css, new RegExp(`\\.chip\\{[^}]*color:${SEVERITY_COLOURS.info}`));
  for (const s of ["warning", "critical"]) assert.match(css, new RegExp(`\\.line\\[data-severity="${s}"\\] \\.chip\\{[^}]*color:${SEVERITY_COLOURS[s]}`), s);
});

// The pill's box on the page (lib/notice-pill.js): the ambient pages' cards keep their labels clear of
// it. Published while the pill shows, measured only when its text or visibility changes; absent with
// a banner, on the controls, without the hub and once the card leaves.
test("the pill publishes its box while it shows, and only then", async () => {
  await loaded();
  const root = document.documentElement.style;
  const box = () => [root.getPropertyValue("--ramka-notice-pill-w"), root.getPropertyValue("--ramka-notice-pill-h")];
  const card = mount(hass({ notices: [CO2] }));
  const pill = card.top.querySelector(".pill");
  assert.notDeepEqual(box(), ["", ""]);
  let measured = 0;
  pill.getBoundingClientRect = () => { measured += 1; return { width: 300, bottom: 60, top: 16, left: 784, right: 1084, height: 44 }; };
  card.hass = hass({ notices: [CO2, DRY] });
  assert.deepEqual([box(), measured], [["328px", "72px"], 1]);
  card.hass = hass({ notices: [CO2, DRY] });          // the same text: not measured again
  assert.equal(measured, 1);
  card.hass = hass({ notices: [RED, CO2] });          // the banner instead
  assert.deepEqual(box(), ["", ""]);
  card.hass = hass({ notices: [CO2, DRY] });
  assert.deepEqual(box(), ["328px", "72px"]);
  card.hass = hass({ notices: [CO2, DRY], mode: "controls" });
  assert.deepEqual(box(), ["", ""]);
  card.hass = hass({ notices: [CO2, DRY] });
  card.remove();
  assert.deepEqual(box(), ["", ""], "the card left the page");
  const nohub = mount(hass({ notices: [CO2], hub: false }));
  assert.deepEqual(box(), ["", ""], "no hub");
  nohub.remove();
});

// The pill's size follows the viewport (max-width: calc(50vw - 32px)) and the web font: a ResizeObserver
// on the pill republishes its box when the box changes. It exists only while the pill shows.
class FakeRO {
  static all = [];
  constructor(cb) { this.cb = cb; this.targets = []; this.off = false; FakeRO.all.push(this); }
  observe(el) { this.targets.push(el); }
  disconnect() { this.off = true; this.targets = []; }
  fire() { if (!this.off) this.cb([]); }
}
const pillRO = (card) => FakeRO.all.find((ro) => !ro.off && ro.targets.includes(card.top?.querySelector(".pill")));
const pillBoxCss = () => [document.documentElement.style.getPropertyValue("--ramka-notice-pill-w"), document.documentElement.style.getPropertyValue("--ramka-notice-pill-h")];
async function withFakeRO(fn) {
  const real = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeRO;
  FakeRO.all = [];
  try { await fn(); } finally { globalThis.ResizeObserver = real; }
}

test("a resize of the pill republishes its box; the observer goes when the pill hides", async () => {
  await loaded();
  await withFakeRO(async () => {
    const card = mount(hass({ notices: [CO2] }));
    let box = { width: 600, bottom: 60, top: 16, left: 664, right: 1264, height: 44 };
    const pill = card.top.querySelector(".pill");
    pill.getBoundingClientRect = () => box;
    card.hass = hass({ notices: [CO2, DRY] });
    assert.deepEqual(pillBoxCss(), ["628px", "72px"]);
    const ro = pillRO(card);
    assert.ok(ro, "the pill is observed");
    box = { ...box, width: 364, left: 420, right: 784 };       // 1280 -> 800 wide
    ro.fire();
    assert.deepEqual(pillBoxCss(), ["392px", "72px"]);
    card.hass = hass({ notices: [CO2, DRY] });                // a hass update reads no layout
    card.hass = hass({ notices: [RED, CO2] });                // the banner: the pill hides
    assert.deepEqual(pillBoxCss(), ["", ""]);
    assert.equal(ro.off, true);
    assert.equal(pillRO(card), undefined);
  });
});

test("the pill's observer and box go when the card yields or leaves", async () => {
  await loaded();
  await withFakeRO(async () => {
    const a = mount(hass({ notices: [CO2] }));
    const ro = pillRO(a);
    assert.ok(ro);
    assert.notDeepEqual(pillBoxCss(), ["", ""]);
    // A second card takes the layers, with no notice to show: the first's box and observer go.
    const b = mount(hass({ notices: [] }));
    assert.equal(ro.off, true);
    assert.deepEqual(pillBoxCss(), ["", ""], "hand-over");
    b.hass = hass({ notices: [CO2] });
    const rob = pillRO(b);
    assert.ok(rob);
    assert.notDeepEqual(pillBoxCss(), ["", ""]);
    b.remove();
    assert.equal(rob.off, true);
    // b left: a takes the layers back and shows its pill again
    assert.ok(pillRO(a));
    a.remove();
    assert.deepEqual(pillBoxCss(), ["", ""], "every card gone");
  });
});

test("the hub unavailable with no alarm: no pill, no box", async () => {
  await loaded();
  const card = mount(hass({ notices: [CO2] }));
  assert.notDeepEqual(pillBoxCss(), ["", ""]);
  for (const state of ["unavailable", "unknown"]) {
    const h = hass();
    h.states["sensor.domosenso_notices"] = { state, attributes: {} };
    card.hass = h;
    assert.equal(card.top.querySelector(".pill").hidden, true, state);
    assert.deepEqual(pillBoxCss(), ["", ""], state);
    card.hass = hass({ notices: [CO2] });
  }
});

// Seen in a home's staging: the first measurement landed before the web font, 258 px published against
// a real 284. The font's arrival resizes the pill and the observer publishes the real box.
test("the web font arriving after the first measurement: the box follows", async () => {
  await loaded();
  await withFakeRO(async () => {
    let box = { width: 230, bottom: 60, top: 16, left: 1034, right: 1264, height: 44 };
    const real = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () { return this.classList?.contains("pill") ? box : real.call(this); };
    try {
      const card = mount(hass({ notices: [CO2] }));
      assert.deepEqual(pillBoxCss(), ["258px", "72px"]);
      box = { ...box, width: 256, left: 1008 };
      pillRO(card).fire();
      assert.deepEqual(pillBoxCss(), ["284px", "72px"]);
    } finally { HTMLElement.prototype.getBoundingClientRect = real; }
  });
});
