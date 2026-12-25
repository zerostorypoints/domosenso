import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { APPLIANCES } from "./appliances.js";
import { railHtml, railFolds } from "../shell/rail.js";
import "../ramka-app.js";

const NOW = new Date(2026, 11, 6, 14, 32);
const iso = (h, m) => new Date(2026, 11, 6, h, m).toISOString();
const plain = (s) => s.replaceAll("\u00a0", " ");
let order = 0;
const m = (id, state, over = {}) => [`sensor.appliances_${id}`, { state, attributes: { component: "appliances", id, kind: id.replace(/_\d$/, ""), order: ++order, contact: true, controls: {}, ...over } }];
const bath = { area: "bathroom", area_name: "Łazienka" }, kitchen = { area: "kitchen", area_name: "Kuchnia" };
const washer = (o) => m("washer", "running", { ...bath, since: iso(14, 2), ends: iso(14, 56), phase: "rinse", ...o });
const dryer = (o) => m("dryer", "ready", { ...bath, ...o });
const dishes = (o) => m("dishwasher", "running", { ...kitchen, since: iso(13, 40), ...o });

function ctxOf(entries, { sub = null, size = { w: 1280, h: 800 }, lang = "pl", config = {}, went = [] } = {}) {
  const all = { prefix: "r", appliances_page: true, screen: {}, helpers: {}, ...config };
  return Object.assign(makeContext({ hass: { language: lang, states: Object.fromEntries(entries) }, config: all, size }), { route: { page: "appliances", sub }, settings: {}, ui: "dashboard", go: (r) => went.push(r) });
}
function show(ctx, t) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: NOW });
  const every = [], set = globalThis.setInterval, clear = globalThis.clearInterval;
  globalThis.setInterval = (f, ms) => { every.push(ms); return set(f, ms); };
  globalThis.clearInterval = (id) => { every.pop(); clear(id); };
  const host = document.createElement("div");
  document.body.append(host);
  const page = APPLIANCES.mount(host, ctx, {});
  const card = (id) => host.querySelector(`[data-machine="${id}"]`);
  t.after(() => { page.destroy(); host.remove(); globalThis.setInterval = set; globalThis.clearInterval = clear; });
  return { host, every, page, card, cards: () => [...host.querySelectorAll("[data-machine]")].map((c) => c.dataset.machine), count: () => host.querySelector(".apl").dataset.count,
    text: (id, sel) => plain(card(id).querySelector(sel).textContent) };
}

test("the page is there with its input only", () => {
  assert.equal(APPLIANCES.available(ctxOf([])), true);
  assert.equal(APPLIANCES.available(ctxOf([washer()], { config: { appliances_page: undefined } })), false);
});

test("a card says name, state, phase, time left, when and the settings", (t) => {
  const ctx = ctxOf([washer(), dryer()]), v = show(ctx, t);
  assert.deepEqual([v.count(), v.cards()], ["2", ["washer", "dryer"]]);
  assert.deepEqual([".nm", ".st", ".ph", ".big", ".sm"].map((s) => v.text("washer", s)), ["Pralka", "Pracuje", "Płukanie", "24 min", "koniec 14:56od 14:02"]);
  assert.equal(v.card("washer").querySelector(".bar i").style.transform, "scaleX(0.5556)");
  assert.equal(plain(v.card("washer").getAttribute("aria-label")), "Pralka, Pracuje, Płukanie, 24 min, koniec 14:56, od 14:02");
  assert.equal(v.card("washer").localName, "button");
  // At rest: the state once, and nothing where there is nothing to say.
  assert.equal(v.text("dryer", ".big"), "Nie pracuje");
  for (const s of [".st", ".ph", ".sm", ".bar", ".set"]) assert.equal(v.card("dryer").querySelector(s).hidden, true, s);
  assert.equal(v.card("dryer").getAttribute("aria-label"), "Suszarka, Nie pracuje");
  assert.deepEqual([v.card("washer").dataset.weight, v.card("dryer").dataset.weight], ["work", "rest"]);
});

test("a machine known by its power runs since, without an end or a phase", (t) => {
  const v = show(ctxOf([dishes()]), t);
  assert.deepEqual([v.count(), v.text("dishwasher", ".big"), v.text("dishwasher", ".sm")], ["1", "Pracuje", "od 13:40"]);
  assert.deepEqual([v.text("dishwasher", ".st"), v.card("dishwasher").querySelector(".st").hidden], ["", false], "its light is on, the word is said once");
  for (const s of [".ph", ".bar", ".set"]) assert.equal(v.card("dishwasher").querySelector(s).hidden, true, s);
});

test("done waits, a fault is attention", (t) => {
  const v = show(ctxOf([washer({}), m("dryer", "done", { ...bath, finished: iso(13, 5) }), m("washer_2", "error", bath)]), t);
  assert.deepEqual([v.text("dryer", ".st"), v.text("dryer", ".big"), v.text("dryer", ".sm")], ["Gotowe", "Można wyjąć", "od 13:05"]);
  assert.deepEqual([v.card("dryer").dataset.weight, v.card("washer_2").dataset.weight], ["wait", "alert"]);
});

test("three stand side by side with the text under the picture; portrait has them one above the other", (t) => {
  const all = [washer(), dryer(), m("washer_2", "off", bath)], v = show(ctxOf(all), t), root = v.host.querySelector(".apl");
  assert.deepEqual([v.count(), root.dataset.orient, root.dataset.words], ["3", "landscape", "under"]);
  v.page.update(ctxOf(all, { size: { w: 800, h: 1280 } }));
  assert.deepEqual([v.count(), root.dataset.orient, root.dataset.words], ["3", "portrait", "beside"]);
  v.page.update(ctxOf(all.slice(0, 2)));
  assert.deepEqual([v.count(), root.dataset.words], ["2", "beside"]);
});

test("four machines are two views of three; a swipe goes on to the next space and round", (t) => {
  const went = [], all = [washer(), dryer(), m("washer_2", "off", bath), m("dryer_2", "off", bath), dishes()];
  const ctx = (sub) => ctxOf(all, { sub, went }), v = show(ctx(null), t);
  assert.deepEqual([v.cards(), APPLIANCES.views(ctx(null))], [["washer", "dryer", "washer_2"], 3]);
  assert.equal(v.host.querySelector(".dots").getAttribute("aria-label"), "Widok 1 z 2");
  APPLIANCES.step(1);
  assert.deepEqual([v.cards(), v.count(), went.length], [["dryer_2"], "1", 0]);
  APPLIANCES.step(1);
  assert.deepEqual(went.pop(), { page: "appliances", sub: "kitchen" });
  v.page.update(ctx("kitchen"));
  assert.deepEqual([v.cards(), v.host.querySelector(".dots").hidden], [["dishwasher"], true]);
  APPLIANCES.step(-1);
  assert.deepEqual(went.pop(), { page: "appliances", sub: "bathroom" });
  v.page.update(ctx("bathroom"));
  assert.deepEqual(v.cards(), ["dryer_2"], "back to the last view, not the first");
  // Opened from the rail, a space begins with its first machines.
  v.page.update(ctx("kitchen")); v.page.update(ctx("bathroom"));
  assert.deepEqual(v.cards(), ["washer", "dryer", "washer_2"]);
});

test("a machine that disappears between two updates leaves the others where they are", (t) => {
  const w = washer(), v = show(ctxOf([w, dryer()]), t), node = v.card("washer"), picture = node.querySelector(".pic").firstElementChild;
  v.page.update(ctxOf([w]));
  assert.deepEqual([v.cards(), v.count()], [["washer"], "1"]);
  assert.equal(v.card("washer"), node);
  assert.equal(node.querySelector(".pic").firstElementChild, picture);
});

test("the picture is kept mounted across updates and machines keep the inputs' order", (t) => {
  const d = dryer(), v = show(ctxOf([d]), t), picture = v.card("dryer").querySelector(".pic").firstElementChild;
  assert.equal(picture.dataset.scene, "ready");
  v.page.update(ctxOf([washer({ order: -1 }), [d[0], { ...d[1], state: "running" }]]));
  assert.deepEqual(v.cards(), ["washer", "dryer"]);
  assert.equal(v.card("dryer").querySelector(".pic").firstElementChild, picture);
  assert.equal(picture.dataset.scene, "run");
});

test("a space that vanished falls to the first", (t) => {
  const ctx = ctxOf([washer(), dishes()], { sub: "attic" }), v = show(ctx, t);
  assert.deepEqual(v.cards(), ["washer"]);
  assert.deepEqual([APPLIANCES.title(ctx), APPLIANCES.sentence(ctx)], ["Pranie", "Pralka płucze"]);
  const next = ctxOf([washer(kitchen), dishes()], { sub: "bathroom" });
  v.page.update(next);
  assert.deepEqual([v.cards(), APPLIANCES.title(next)], [["washer", "dishwasher"], "Kuchnia"]);
});

test("minutes are counted down by one timer of 15 s that ends with the page", (t) => {
  const v = show(ctxOf([washer(), dryer()]), t);
  v.page.update(ctxOf([washer(), dryer()]));
  assert.deepEqual(v.every, [15000]);
  assert.equal(v.text("washer", ".big"), "24 min");
  t.mock.timers.tick(60000);
  assert.equal(v.text("washer", ".big"), "23 min");
  t.mock.timers.tick(23 * 60000);
  assert.deepEqual([v.text("washer", ".big"), v.text("washer", ".sm")], ["Lada moment", "od 14:02"]);
  v.page.destroy();
  assert.deepEqual([v.host.childElementCount, v.every], [0, []]);
});

test("without any sensor there is one empty line", (t) => {
  const v = show(ctxOf([]), t), text = () => v.host.querySelector(".apl").textContent.trim();
  assert.equal(text(), "Nie ma jeszcze żadnych urządzeń");
  assert.deepEqual([APPLIANCES.title(ctxOf([])), APPLIANCES.sentence(ctxOf([])), APPLIANCES.views(ctxOf([]))], ["Urządzenia", "", 1]);
  v.page.update(ctxOf([washer()]));
  assert.deepEqual([v.cards(), v.host.querySelector(".none").hidden], [["washer"], true]);
});

test("a machine that comes with a hass the page listed nothing of is watched", () => {
  assert.deepEqual(APPLIANCES.watch({ states: Object.fromEntries([washer(), ["sensor.other", {}]]) }), ["sensor.appliances_washer"]);
});

test("the page reads the machines and the entities of their settings", (t) => {
  const v = show(ctxOf([washer({ controls: { program: "select.p", start: "button.s" } })]), t);
  assert.deepEqual(v.page.entities, ["sensor.appliances_washer", "select.p", "input_select.r_mode"]);
});

// ---- The rail

const rail = (ctx) => { const d = document.createElement("div"); d.innerHTML = railHtml(ctx, { current: ctx.route.page, dots: new Set() }); return [...d.querySelectorAll('[data-page="appliances"]')]; };
const area = (id) => ({ area: id, area_name: id.toUpperCase() });

test("the rail has one entry per space, each with its own dot and aria-current", () => {
  const all = [washer({}), m("dryer", "done", { ...bath, finished: iso(13, 5) }), m("dishwasher", "error", kitchen)];
  const [laundry, kit] = rail(ctxOf(all, { sub: "kitchen" }));
  assert.deepEqual([laundry, kit].map((b) => [b.dataset.sub, b.textContent, b.getAttribute("aria-current"), b.className]),
    [["bathroom", "Pranie", null, "dot routine"], ["kitchen", "Kuchnia", "page", "dot"]]);
  assert.deepEqual(rail(ctxOf(all, { sub: "gone" })).map((b) => b.getAttribute("aria-current")), ["page", null]);
  assert.deepEqual(rail(ctxOf([])).map((b) => [b.dataset.sub, b.textContent]), [[undefined, "Urządzenia"]]);
  assert.deepEqual(rail(ctxOf(all, { config: { appliances_page: undefined } })), []);
});

test("only a rail with such a page draws together on a short screen", () => {
  const html = (ctx) => railHtml(ctx, { current: "home", dots: new Set() });
  const low = { w: 1280, h: 60 };
  assert.match(html(ctxOf([washer(), dishes()], { size: low })), /<nav class="rail" data-tight/);
  assert.match(html(ctxOf([washer()], { size: low, config: { appliances_page: undefined } })), /<nav class="rail" aria-label/);
});

test("at most four spaces get an entry; on a rail too short for them they are one, with the page's switch", () => {
  const all = ["a", "b", "c", "d", "e"].map((id, i) => m(`washer_${i}`, "ready", area(id)));
  const tall = ctxOf(all, { sub: "e" });
  assert.equal(railFolds(tall), false);
  assert.deepEqual(rail(tall).map((b) => b.dataset.sub), ["a", "b", "c", "d"]);
  assert.deepEqual([APPLIANCES.switch(tall).map((e) => [e.sub, e.on]), APPLIANCES.views(tall)], [[["a", false], ["b", false], ["c", false], ["d", false], ["e", true]], 5], "the fifth is reached by the switch");
  assert.deepEqual(APPLIANCES.switch(ctxOf(all.slice(0, 4))), []);
  const low = ctxOf(all, { sub: "b", size: { w: 1280, h: 300 } });
  assert.equal(railFolds(low), true);
  assert.deepEqual(rail(low).map((b) => [b.dataset.sub, b.textContent, b.getAttribute("aria-current")]), [[undefined, "Urządzenia", "page"]]);
  assert.deepEqual(APPLIANCES.switch(low), [{ sub: "a", label: "A", on: false }, { sub: "b", label: "B", on: true }, { sub: "c", label: "C", on: false }, { sub: "d", label: "D", on: false }, { sub: "e", label: "E", on: false }]);
  assert.equal(railFolds(ctxOf(all.slice(0, 1), { size: { w: 1280, h: 300 } })), false, "one entry gains nothing by folding");
});

test("the large text's size does not depend on which digits it has", (t) => {
  const wide = (ends) => { const v = show(ctxOf([washer({ ends })]), { mock: t.mock, after() {} }); const w = v.card("washer").querySelector(".big").style; const out = [w.getPropertyValue("--w"), w.getPropertyValue("--whole")]; v.page.destroy(); v.host.remove(); t.mock.timers.reset(); return out; };
  assert.deepEqual(wide(iso(14, 43)), wide(iso(14, 56)));
  assert.deepEqual(wide(iso(15, 43)), wide(iso(15, 56)));
});

test("a screen whose areas hold no machine says so", (t) => {
  const v = show(ctxOf([washer()], { config: { screen: { appliance_areas: ["attic"] } } }), t);
  assert.equal(v.host.querySelector(".none").textContent, "W obszarach tego ekranu nie ma urządzeń");
});
