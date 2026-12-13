import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { clearStrings, loadStrings, centreParts } from "./notices.js";
import { classicCtx, severityOf, severityColour, SEVERITY_COLOURS, topPlace, pillView, bannerView, buttonView, alarmView, syncStrings, lineButtons, pageOf, pageLabel, watched, pressesOf, pressStore, PRESS_MS, SAY_MS, SOUND_SECONDS } from "./notices-classic.js";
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
  assert.deepEqual(view(pillView, hass({ notices: [CO2] })), { icon: "mdi:molecule-co2", text: "Living room CO₂ 1420", count: 1, severity: "warning" });
  assert.deepEqual(view(pillView, hass({ notices: [CO2, DRY] })), { icon: "mdi:alert", text: "2 alerts", count: 2, severity: "warning" });
});
// Found on a real dashboard: the pill was red for an info notice. Its outline and icon follow the
// severity as the centre's chip and the banner do, from one table; several: the highest among them.
test("one table of severity colours: info neutral, warning amber, critical red, anything else critical", () => {
  assert.deepEqual(SEVERITY_COLOURS, { info: "#9e9e9e", warning: "#ffb74d", critical: "#ff6b5f" });
  assert.deepEqual(["info", "warning", "critical", "dire", "constructor", undefined].map(severityOf), ["info", "warning", "critical", "critical", "critical", "critical"]);
  assert.deepEqual(["info", "warning", "critical", "toString"].map(severityColour), ["#9e9e9e", "#ffb74d", "#ff6b5f", "#ff6b5f"]);
});
test("the pill's severity: its notice's, or the highest of several", async () => {
  await loaded();
  const sev = (notices) => view(pillView, hass({ notices })).severity;
  const LOUD = { ...DRY, id: "plants.dry/plant:ivy", severity: "critical" };
  assert.deepEqual([sev([DRY]), sev([DRY, CO2]), sev([CO2, DRY]), sev([DRY, CO2, LOUD]), sev([{ ...DRY, severity: "dire" }])],
    ["info", "warning", "warning", "critical", "critical"]);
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
  assert.deepEqual(view(buttonView, hass({ mode: "controls" })), { count: 0, alert: false });
  assert.deepEqual(view(buttonView, hass({ mode: "controls", notices: [SMOKE, RED, CO2, { ...DRY, hub: { ...DRY.hub, hidden: true } }] })), { count: 3, alert: true });
  assert.equal(view(buttonView, hass({ notices: [CO2] })), null);
  const plan = { ...CONFIG, hide_when: [{ entity: "input_boolean.ramka_controls_plan", state: "on" }] };
  assert.equal(view(buttonView, hass({ mode: "controls", extra: { "input_boolean.ramka_controls_plan": { state: "on", attributes: {} } } }), plan), null);
});
test("the button's view is the same with or without the weather warnings button beside it", async () => {
  await loaded();
  const replaced = view(buttonView, hass({ mode: "controls", notices: [CO2] }));
  clearStrings(); restore(); restore = stubFetch({ en: { "climate-air": STRINGS.en["climate-air"] } });
  await loaded();
  assert.deepEqual([replaced, view(buttonView, hass({ mode: "controls", notices: [CO2] }))], [{ count: 1, alert: true }, { count: 1, alert: true }]);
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
test("syncStrings: one callback, asked many times during one load, runs once", async () => {
  const h = hass({ notices: [CO2] });
  let done = 0;
  const once = () => { done += 1; };
  for (let i = 0; i < 50; i += 1) syncStrings(classicCtx(h, CONFIG), once);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(done, 1);
});

const first = (h, part = "active") => centreParts(classicCtx(h, CONFIG))[part][0];
const buttons = (h, part = "active") => lineButtons(classicCtx(h, CONFIG), first(h, part), part, h, CONFIG);

test("a line's buttons by its notice", async () => {
  await loaded();
  assert.deepEqual(buttons(hass({ notices: [CO2] })), ["open", "snooze", "dismiss"]);
  assert.deepEqual(buttons(hass({ notices: [RED] })), ["open", "details", "snooze", "dismiss"]);
  assert.deepEqual(buttons(hass({ notices: [{ ...CO2, hub: { ...CO2.hub, attention: "silent" } }] }), "quiet"), ["open", "snooze", "dismiss"]);
  // An alarm, also acknowledged down to the banner or the pill, lasts until its cause ends.
  assert.deepEqual(buttons(hass({ notices: [{ ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } }] })), []);
  assert.deepEqual(buttons(hass({ notices: [{ ...CO2, class: "event" }] })), ["open"]);
  // A page this screen does not have, a sheet the card was not given.
  assert.deepEqual(buttons(hass({ notices: [{ ...CO2, actions: [{ id: "open", type: "open", page: "controls" }] }] })), ["snooze", "dismiss"]);
  const h = hass({ notices: [RED] });
  assert.deepEqual(lineButtons(classicCtx(h, CONFIG), first(h), "active", h, { ...CONFIG, sheets: [] }), ["open", "snooze", "dismiss"]);
});
test("pageOf: the item's page when this screen has it", async () => {
  await loaded();
  const h = hass({ notices: [CO2] });
  assert.equal(pageOf(first(h), h, CONFIG), "air");
  assert.equal(pageOf({ ...first(h), page: "controls" }, h, CONFIG), null);
  assert.equal(pageOf(first(h), h, { ...CONFIG, screens: undefined }), null);
});
test("a hidden line offers Show again; an older hub offers no Show again", async () => {
  await loaded();
  const hidden = { ...CO2, hub: { ...CO2.hub, hidden: true } };
  assert.deepEqual(buttons(hass({ notices: [hidden] }), "hidden"), ["restore"]);
  assert.deepEqual(buttons(hass({ notices: [hidden], responses: null }), "hidden"), []);
});
test("a press is busy until the hub answers, 30 s pass or the call is rejected", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = []; let redraws = 0; let fail = false;
  const p = pressesOf({ send: (item, r) => { sent.push([item.key, r]); return fail ? Promise.reject(new Error("no")) : Promise.resolve(); }, redraw: () => { redraws += 1; } });
  p.attach();
  const item = { key: CO2.id, notice: CO2 };
  p.press(item, "snooze"); p.press(item, "dismiss");
  assert.deepEqual(sent, [[CO2.id, "snooze"]]);
  assert.equal(p.busy(CO2.id), true);
  p.sync([item]); assert.equal(p.busy(CO2.id), true);
  p.sync([{ key: CO2.id, notice: { ...CO2, hub: { ...CO2.hub, hidden: true } } }]); assert.equal(p.busy(CO2.id), false);
  p.press(item, "snooze"); t.mock.timers.tick(PRESS_MS);
  assert.deepEqual([p.busy(CO2.id), p.said(CO2.id)], [false, "respond_timeout"]);
  t.mock.timers.tick(SAY_MS); assert.equal(p.said(CO2.id), null);
  fail = true; p.press(item, "dismiss"); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual([p.busy(CO2.id), p.said(CO2.id)], [false, "respond_failed"]);
  p.press(item, "dismiss"); p.sync([]); assert.equal(p.busy(CO2.id), false);
  assert.ok(redraws >= 4);
  p.destroy();
});
test("the banner: the first interrupt on the ambient pages, the rest counted", async () => {
  await loaded();
  assert.equal(view(bannerView, hass({ notices: [CO2] })), null);
  const v = view(bannerView, hass({ notices: [RED, CO2, DRY] }));
  assert.deepEqual([v.item.key, v.more, v.page], ["weather.warning", 2, "climate"]);
  assert.equal(view(bannerView, hass({ notices: [RED], mode: "controls" })), null);
  assert.equal(view(bannerView, hass({ notices: [{ ...RED, hub: { ...RED.hub, hidden: true } }] })), null);
  // An alarm acknowledged once is the banner.
  const acked = { ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } };
  assert.deepEqual([view(bannerView, hass({ notices: [acked] })).item.key, view(bannerView, hass({ notices: [acked] })).page], [SMOKE.id, null]);
});

test("a page's name: the card's string, else the screen's label; with neither no Show", async () => {
  await loaded();
  const screens = { "sensor.ramka_screen": { state: "controls", attributes: { screens: [{ id: "air", label: "air" }, { id: "music", label: "Music" }, { id: "garage" }] } } };
  const h = (page) => hass({ notices: [{ ...CO2, actions: [{ id: "open", type: "open", page }] }], extra: screens });
  assert.deepEqual([pageLabel("air", h("air"), CONFIG), pageLabel("music", h("music"), CONFIG), pageLabel("garage", h("garage"), CONFIG)], ["Air", "Music", null]);
  assert.equal(pageOf(first(h("music")), h("music"), CONFIG), "music");
  assert.deepEqual(buttons(h("garage")), ["snooze", "dismiss"]);
});
test("watched: what the card reads, by identity", () => {
  const h = hass({ notices: [CO2] });
  const plan = { ...CONFIG, hide_when: [{ entity: "input_boolean.plan", state: "on" }] };
  const w = watched(h, plan);
  assert.equal(w.length, 5);
  assert.equal(w[1], h.states["sensor.domosenso_notices"]);
  assert.deepEqual(watched({ ...h, states: { ...h.states, "light.unrelated": { state: "on" } } }, plan), w);
});

test("the full screen: the first alarm, in any mode", async () => {
  await loaded();
  for (const mode of ["ambient", "controls", "calendar", "off"]) assert.equal(view(alarmView, hass({ notices: [SMOKE, RED], mode })).item.key, SMOKE.id);
  assert.equal(view(alarmView, hass({ notices: [RED, CO2] })), null);
  assert.equal(view(alarmView, hass({ notices: [{ ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } }] })), null);
  assert.equal(view(alarmView, hass({ notices: [SMOKE], hub: false })), null);
  const second = { ...SMOKE, id: "demo-sensor.smoke/device:kitchen_detector" };
  assert.deepEqual([view(alarmView, hass({ notices: [SMOKE, second, CO2] })).more, view(alarmView, hass({ notices: [SMOKE] })).more], [1, 0]);
  assert.equal(SOUND_SECONDS, 300);
});
test("a press waits for the part of the hub block its response changes", () => {
  const p = pressesOf({ send: () => new Promise(() => {}), redraw: () => {} });
  const item = (hub) => ({ key: SMOKE.id, notice: { ...SMOKE, hub: { ...SMOKE.hub, ...hub } } });
  p.press(item({}), "acknowledge");
  p.sync([item({ stale: true })]); assert.equal(p.busy(SMOKE.id), true);
  p.sync([item({ hidden_until: "2026-12-11T09:00:00+01:00" })]); assert.equal(p.busy(SMOKE.id), true);
  p.sync([item({ attention: "interrupt", acknowledged: true })]); assert.equal(p.busy(SMOKE.id), false);
  p.press(item({}), "snooze");
  p.sync([item({ stale: true, acknowledged: true })]); assert.equal(p.busy(SMOKE.id), true);
  p.sync([item({ hidden: true })]); assert.equal(p.busy(SMOKE.id), false);
  for (const r of ["dismiss", "restore"]) {
    p.press(item({}), r);
    p.sync([item({ stale: true })]); assert.equal(p.busy(SMOKE.id), true);
    p.sync([item({ hidden_until: "2026-12-11T09:00:00+01:00" })]); assert.equal(p.busy(SMOKE.id), false);
  }
  p.destroy();
});
test("trackers on one store share their presses; a detached one keeps the lock", () => {
  const store = pressStore(); const sent = [];
  let redrawsA = 0, redrawsB = 0;
  const a = pressesOf({ send: () => { sent.push("a"); return new Promise(() => {}); }, redraw: () => { redrawsA += 1; }, store });
  const b = pressesOf({ send: () => { sent.push("b"); return new Promise(() => {}); }, redraw: () => { redrawsB += 1; }, store });
  a.attach(); b.attach();
  const item = { key: SMOKE.id, notice: SMOKE };
  a.press(item, "acknowledge");
  a.detach();
  b.press(item, "acknowledge");
  assert.deepEqual([sent, b.busy(SMOKE.id), redrawsB >= 1], [["a"], true, true]);
  const before = redrawsA;
  b.sync([]);
  assert.deepEqual([b.busy(SMOKE.id), redrawsA], [false, before]);
  b.destroy();
});

test("a tracker not attached is never told", () => {
  let redraws = 0;
  const p = pressesOf({ send: () => new Promise(() => {}), redraw: () => { redraws += 1; } });
  p.press({ key: SMOKE.id, notice: SMOKE }, "acknowledge");
  assert.equal(redraws, 0);
  p.attach(); p.sync([]);
  assert.equal(redraws, 1);
  p.destroy();
});
test("a new episode of the same notice is not held by the last one's press", () => {
  const p = pressesOf({ send: () => new Promise(() => {}), redraw: () => {} });
  p.press({ key: SMOKE.id, since: SMOKE.since, notice: SMOKE }, "acknowledge");
  p.sync([{ key: SMOKE.id, since: SMOKE.since, notice: SMOKE }]); assert.equal(p.busy(SMOKE.id), true);
  p.sync([{ key: SMOKE.id, since: "2026-12-11T09:00:00+01:00", notice: { ...SMOKE, since: "2026-12-11T09:00:00+01:00" } }]);
  assert.equal(p.busy(SMOKE.id), false);
  p.destroy();
});
test("what was said goes with the last tracker; one failing redraw does not stop the others", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const store = pressStore(); let told = 0;
  const err = console.error; console.error = () => {};
  try {
    const a = pressesOf({ send: () => new Promise(() => {}), redraw: () => { throw new Error("boom"); }, store });
    const b = pressesOf({ send: () => new Promise(() => {}), redraw: () => { told += 1; }, store });
    a.attach(); b.attach();
    a.press({ key: SMOKE.id, notice: SMOKE }, "acknowledge");
    assert.equal(told, 1);
    t.mock.timers.tick(PRESS_MS);
    assert.equal(b.said(SMOKE.id), "respond_timeout");
    a.detach(); assert.equal(b.said(SMOKE.id), "respond_timeout");
    b.detach(); assert.equal(b.said(SMOKE.id), null);
    b.destroy();
  } finally { console.error = err; }
});

// Found in a home's staging: two info notices read "Alerts: 2" under the warning triangle. A pill of
// info notices only says how many notices, under the info icon.
test("several info notices: the info icon and the word for notices", async () => {
  const FERN = DRY, IVY = { ...DRY, id: "plants.dry/plant:ivy" };
  restore(); restore = stubFetch({ ...STRINGS, de: STRINGS.en });
  for (const [lang, text] of [["en", "2 notices"], ["de", "2 Mitteilungen"], ["pl", "Powiadomienia: 2"]]) {
    await loaded(lang);
    assert.deepEqual(view(pillView, hass({ notices: [FERN, IVY], lang })), { icon: "mdi:information-outline", text, count: 2, severity: "info" }, lang);
  }
  await loaded();
  assert.equal(view(pillView, hass({ notices: [FERN, CO2] })).text, "2 alerts");
  assert.equal(view(pillView, hass({ notices: [FERN] })).icon, "mdi:watering-can");
});
