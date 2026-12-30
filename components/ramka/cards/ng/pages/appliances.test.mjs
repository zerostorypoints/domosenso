import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { APPLIANCES, isAsleep } from "./appliances.js";
import { HOME } from "../widgets/room-power.js";
import { roomsIn } from "../widgets/appliance-rooms.js";
import { clearRuns } from "../widgets/appliance-run.js";
import { railHtml } from "../shell/rail.js";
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

test("among three, a machine that lost contact still says so; without that its end stands alone", (t) => {
  const power = { readings: { power: "sensor.w" } }, of = (more) => { const ctx = ctxOf([washer({ ...power, ...more }), dryer(), m("washer_2", "ready", bath)]); ctx.hass.states["sensor.w"] = { state: "90", attributes: { unit_of_measurement: "W" } }; return ctx; };
  const v = show(of({ contact: false }), t);
  assert.equal(v.text("washer", ".sm"), "koniec 14:56brak połączenia");
  assert.match(v.card("washer").getAttribute("aria-label"), /brak połączenia/);
  v.page.update(of({}));
  assert.equal(v.text("washer", ".sm"), "koniec 14:56");
});

test("a machine known by its power runs since, without an end or a phase", (t) => {
  const v = show(ctxOf([dishes()]), t);
  assert.deepEqual([v.count(), v.text("dishwasher", ".big"), v.text("dishwasher", ".sm")], ["1", "Myje", "od 13:40, już 52 min"]);
  assert.equal(v.text("dishwasher", ".st"), "Pracuje");
  for (const s of [".ph", ".bar", ".set"]) assert.equal(v.card("dishwasher").querySelector(s).hidden, true, s);
});

const val = (state, unit) => ({ state, attributes: { unit_of_measurement: unit } });
const PLUG = { power: "sensor.p", voltage: "sensor.v", energy: "sensor.e" };
const plug = { "sensor.p": val("1960", "W"), "sensor.v": val("231", "V"), "sensor.e": val("0.98", "kWh") };
const facts = (v, id) => [...v.card(id).querySelectorAll(".fact")].map((f) => plain(f.textContent));

test("one machine with a meter shows what it measures, what the run used and its power since the start", async (t) => {
  const ctx = ctxOf([dishes({ readings: PLUG })]), asked = [], from = new Date(iso(13, 40)) / 1000;
  Object.assign(ctx.hass.states, plug);
  ctx.hass.callWS = async (q) => { asked.push(q); return { "sensor.p": [{ s: "70", lu: from }, { s: "1900", lu: from + 600 }], "sensor.e": [{ s: "0.10", lu: from }, { s: "0.92", lu: from + 900 }] }; };
  const v = show(ctx, t);
  assert.deepEqual(facts(v, "dishwasher"), [], "the words do not wait for the history");
  assert.equal(v.card("dishwasher").querySelector(".curve").hidden, true);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(facts(v, "dishwasher"), ["Zużycie od startu0,82kWh"]);
  const curve = v.card("dishwasher").querySelector(".curve");
  assert.deepEqual([curve.hidden, plain(curve.textContent)], [false, "Pobór mocy od startu1960 W70 W13:4014:0014:15teraz"]);
  assert.match(plain(v.card("dishwasher").getAttribute("aria-label")), /Zużycie od startu 0,82 kWh, 1960 W$/);
  v.page.update(ctx);
  assert.equal(asked.length, 1, "one read a minute");
  assert.ok(v.page.entities.includes("sensor.e"));
});

test("a machine that tells its phases shows its course: named parts, now and the end; among three the bar has the parts", async (t) => {
  const ctx = ctxOf([washer(), dryer()]), sec = (h, min) => new Date(iso(h, min)) / 1000;
  ctx.hass.callWS = async (q) => ({ [q.entity_ids[0]]: [{ s: "running", a: { phase: "wash" }, lu: sec(14, 2) }, { s: "running", a: { phase: "rinse" }, lu: sec(14, 20) }] });
  const v = show(ctx, t), washing = v.card("washer");
  assert.equal(washing.querySelector(".bar").hidden, false, "until the history is there the bar stands in");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([washing.dataset.chart, washing.querySelector(".bar").hidden, plain(washing.querySelector(".course").textContent)], ["course", true, "PraniePłukanie14:02teraz14:56"]);
  assert.deepEqual([...washing.querySelectorAll(".band i")].map((i) => [i.dataset.as, i.style.width]), [["past", "33.33%"], ["now", "22.22%"], ["left", "44.44%"]]);
  const three = ctxOf([washer(), dryer(), m("washer_2", "ready", bath)]);
  three.hass.callWS = ctx.hass.callWS;
  v.page.update(three);
  assert.deepEqual([washing.querySelector(".course").hidden, washing.querySelectorAll(".bar[data-parts] i").length], [true, 3]);
});

test("among three each one with a meter keeps its line; one without has none", async (t) => {
  const from = new Date(iso(13, 40)) / 1000, history = async (q) => Object.fromEntries(q.entity_ids.map((id) => [id, id === "sensor.p" ? [{ s: "70", lu: from }, { s: "1900", lu: from + 600 }] : []]));
  const line = (v, id) => { const el = v.host.querySelector(`[data-machine="${id}"] .curve`); return el.hidden ? null : plain(el.querySelector(".marks").textContent); };
  const with3 = ctxOf([dishes({ ...bath, readings: { power: "sensor.p" } }), m("washer_2", "ready", bath), m("washer_3", "ready", bath)]);
  Object.assign(with3.hass.states, plug); with3.hass.callWS = history;
  const v = show(with3, t);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([line(v, "dishwasher"), line(v, "washer_2"), v.host.querySelector(".apl").hasAttribute("data-curves")], ["1960 W70 W", null, true]);
});

test("a history that cannot be read leaves the measured values", async (t) => {
  const ctx = ctxOf([dishes({ readings: PLUG })]);
  Object.assign(ctx.hass.states, plug);
  ctx.hass.callWS = async () => { throw new Error("no"); };
  const v = show(ctx, t);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([facts(v, "dishwasher"), watts(v, "dishwasher")], [[], "1960 W"]);
});

test("without a meter the settings are the large ones, once; among three they stay one line", (t) => {
  const controls = { program: "select.p", temperature: "select.t", spin: "select.s" }, set = { "select.p": val("Bawełna"), "select.t": val("40°"), "select.s": val("1200 obr./min") };
  const ctx = ctxOf([washer({ controls }), dryer()]);
  Object.assign(ctx.hass.states, set);
  const v = show(ctx, t);
  assert.deepEqual([facts(v, "washer"), v.card("washer").querySelector(".set").hidden], [["ProgramBawełna", "Temperatura40°", "Wirowanie1200obr./min"], true]);
  const more = ctxOf([washer({ controls }), dryer(), m("washer_2", "running", bath)]);
  Object.assign(more.hass.states, set);
  v.page.update(more);
  assert.deepEqual([facts(v, "washer"), v.text("washer", ".set")], [[], "Bawełna · 40° · 1200 obr./min"]);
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

// ---- More than three: one screen per room (widgets/appliance-layout.js)

// n machines of a room, the first `on` of them running; kinds repeat, names count.
const many = (n, on = 0, over = {}) => Array.from({ length: n }, (_, i) => many.one(i, i < on ? "running" : "ready", over));
many.one = (i, state, over = {}) => m(`x${i}`, state, { ...bath, kind: ["washer", "dryer", "dishwasher"][i % 3], label: `Nr ${i}`, order: i, ...(state === "running" && { since: iso(14, 2), ends: iso(14, 56) }), ...over });
const moving = (v) => [...v.host.querySelectorAll("*")].filter((el) => el.shadowRoot?.querySelector("canvas")).length;
const pressed = (el, type) => el.dispatchEvent(new window.PointerEvent(type, { bubbles: true, composed: true, pointerId: 1, isPrimary: true }));

test("a swipe leads through the whole home and its spaces, and round", (t) => {
  const went = [], all = [...many(5, 1), dishes()], ctx = (sub) => ctxOf(all, { sub, went }), v = show(ctx("bathroom"), t);
  assert.deepEqual([APPLIANCES.views(ctx(null)), v.cards().length], [3, 5]);
  APPLIANCES.step(1);
  assert.deepEqual(went.pop(), { page: "appliances", sub: "kitchen" });
  v.page.update(ctx("kitchen"));
  assert.deepEqual(v.cards(), ["dishwasher"]);
  APPLIANCES.step(1);
  assert.deepEqual(went.pop(), { page: "appliances", sub: "whole-home" });
  v.page.update(ctx("whole-home"));
  APPLIANCES.step(1);
  assert.deepEqual(went.pop(), { page: "appliances", sub: "bathroom" });
  v.page.update(ctxOf(many(5), { went }));
  APPLIANCES.step(-1);
  assert.deepEqual([went, APPLIANCES.views(ctxOf(many(20)))], [[], 1], "one space: nowhere to go");
});

test("a room of more than three devices is shown like the whole home: every one with its picture, and never more than four move", (t) => {
  const v = show(ctxOf(many(3, 3)), t), forms = () => [".ast", ".asr"].map((s) => v.host.querySelectorAll(s).length);
  assert.deepEqual([v.host.querySelectorAll(".apc").length, moving(v)], [3, 3], "up to three stand large side by side");
  for (const [n, on, large] of [[4, 1, 1], [7, 2, 2], [6, 5, 5], [9, 0, 9], [20, 14, 5]]) {
    v.page.update(ctxOf(many(n, on)));
    assert.deepEqual([v.cards().length, ...forms()], [n, large, n - large], `${n} devices, ${on} on`);
    assert.ok([...v.host.querySelectorAll("[data-machine] .pic")].every((el) => el.querySelector("*")?.shadowRoot || el.firstElementChild?.firstElementChild), "each with its picture");
    assert.ok(moving(v) <= 4, `${n} devices, ${on} on: ${moving(v)}`);
  }
  assert.equal(v.host.querySelector("[data-more], .apn"), null, "none is only a name or a number");
  v.page.update(ctxOf(many(2, 1)));
  assert.equal(v.host.querySelectorAll(".apc").length, 2);
});

test("the focus stays on a device that changes its place", (t) => {
  const v = show(ctxOf(many(6, 1)), t), focused = () => document.activeElement?.dataset.machine;
  v.card("x5").focus();
  v.page.update(ctxOf(many(6).map((_, i) => many.one(i, i === 5 ? "running" : "ready"))));
  assert.deepEqual([v.cards()[0], focused()], ["x5", "x5"]);
  v.page.update(ctxOf(many(6)));
  assert.equal(focused(), "x5");
});

test("nothing changes its place under a finger; after the lift it does, and the words never wait", (t) => {
  const v = show(ctxOf(many(3, 1)), t), next = ctxOf([many.one(0, "ready"), many.one(2, "running")]), before = v.cards();
  pressed(v.card("x1"), "pointerdown");
  v.page.update(next);
  // One that is gone keeps its place, and nothing throws.
  assert.deepEqual([v.cards(), v.text("x2", ".big")], [before, "24 min"]);
  pressed(v.card("x1"), "pointerup");
  assert.deepEqual(v.cards(), before, "the click comes first");
  t.mock.timers.tick(400);
  assert.deepEqual(v.cards(), ["x0", "x2"]);
  pressed(v.card("x0"), "pointerdown"); pressed(v.card("x0"), "pointercancel"); t.mock.timers.tick(400);
  v.page.update(ctxOf(many(3, 1)));
  assert.deepEqual(v.cards(), before);
  // Another space is another screen: it does not wait.
  pressed(v.card("x1"), "pointerdown");
  v.page.update(ctxOf([...many(3), dishes()], { sub: "kitchen" }));
  assert.deepEqual(v.cards(), ["dishwasher"]);
});

test("every device opens its window, large, as a tile and in the list", (t) => {
  const v = show(ctxOf(many(3, 1)), t), opened = [], open = (ctx) => Object.assign(ctx, { openSheet: (id) => opened.push(id) });
  v.page.update(open(ctxOf(many(3, 1)))); v.card("x1").click();
  v.page.update(open(ctxOf(many(20, 1)))); v.card("x0").click(); v.card("x19").click();
  assert.deepEqual(opened, ["appliance.x1", "appliance.x0", "appliance.x19"]);
});

test("of many machines the sentence says what is on, or that nothing is", () => {
  const says = (list, lang) => APPLIANCES.sentence(ctxOf(list, { lang }));
  assert.equal(says(many(6, 2)), "Nr 0 i Nr 1 pracują");
  assert.equal(says([many.one(0, "ready"), many.one(1, "running"), many.one(2, "ready"), many.one(3, "error")]), "Nr 3 zgłasza usterkę, Nr 1 pracuje");
  assert.deepEqual(["pl", "en", "de"].map((l) => says(many(8), l)), ["Nic nie pracuje", "Nothing is running", "Nichts läuft"]);
  assert.deepEqual([4, 5, 12, 22].map((n) => says(many(24, n))), ["4 urządzenia pracują lub czekają", "5 urządzeń pracuje lub czeka", "12 urządzeń pracuje lub czeka", "22 urządzenia pracują lub czekają"]);
  assert.deepEqual(["en", "de"].map((l) => says(many(12, 5), l)), ["5 appliances are running or waiting", "5 Geräte laufen oder warten"]);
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

test("more than one space opens with the whole home, as does a space that vanished", (t) => {
  for (const sub of [null, "attic"]) {
    const ctx = ctxOf([washer(), dishes()], { sub }), v = show(ctx, t);
    assert.ok(v.host.querySelector(".aph"));
    assert.deepEqual(v.cards(), ["washer", "dishwasher"]);
    assert.deepEqual([APPLIANCES.title(ctx), APPLIANCES.sentence(ctx)], ["Urządzenia", "Pralka płucze, zmywarka pracuje"]);
    t.mock.timers.reset();
  }
  const v = show(ctxOf([washer(), dishes()], { sub: "bathroom" }), t), next = ctxOf([washer(kitchen), dishes()], { sub: "bathroom" });
  v.page.update(next);
  assert.deepEqual([v.host.querySelector(".aph"), v.cards(), APPLIANCES.title(next)], [null, ["washer", "dishwasher"], "Kuchnia"], "one space is left");
});

test("the whole home: a room's button leads to it, a device opens as in its room", (t) => {
  const went = [], opened = [], ctx = Object.assign(ctxOf([washer(), dryer(), dishes()], { went, config: { helpers: { appliances_motion: "input_select.motion" } } }), { openSheet: (id) => opened.push(id) }), v = show(ctx, t);
  assert.deepEqual(v.cards().map((id) => v.card(id).getAttribute("aria-label").split(", ")[1]), ["Łazienka", "Kuchnia", "Łazienka"]);
  v.host.querySelector('[data-view="kitchen"]').click();
  assert.deepEqual(went.pop(), { page: "appliances", sub: "kitchen" });
  v.card("dryer").click();
  assert.equal(opened.length, 1);
  assert.ok([...["washer", "dryer", "dishwasher"].map((id) => `sensor.appliances_${id}`), "input_select.r_mode", "input_select.motion"].every((id) => v.page.entities.includes(id)));
  // One that comes gets its place.
  v.page.update(ctxOf([washer(), dryer(), m("washer_2", "ready", { ...bath, area: "cellar", area_name: "Piwnica" })]));
  assert.deepEqual(v.cards(), ["washer", "dryer", "washer_2"]);
});

test("the row of rooms says less, then takes more rows, before a name is cut", () => {
  const four = ["Cały dom", "Pranie", "Kuchnia", "Pokój dzienny"].map((name) => ({ name, said: "Można wyjąć" }));
  assert.deepEqual(roomsIn(four, 1164), { cols: 4, rows: 1, icon: true, said: true, high: 60 });
  assert.deepEqual(roomsIn(four, 984, true), { cols: 4, rows: 1, icon: true, said: false, high: 44 });
  assert.deepEqual(roomsIn(four, 384), { cols: 2, rows: 2, icon: false, said: false, high: 96 });
});

test("a door that opens gives every machine of the room the same shape", (t) => {
  const v = show(ctxOf([washer(), dryer({ door: "open" })]), t), root = v.host.querySelector(".apl");
  assert.equal(root.hasAttribute("data-ajar"), true);
  v.page.update(ctxOf([washer(), dryer({ door: "closed" })]));
  assert.equal(root.hasAttribute("data-ajar"), false);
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

test("a label or an id of digits is a text, also among five machines", (t) => {
  const five = (over) => [m("washer", "running", { ...kitchen, ...over }), ...[1, 2, 3, 4].map((i) => m(`dryer_${i}`, i > 2 ? "running" : "ready", kitchen))];
  const v = show(ctxOf(five({ label: 7 })), t);
  assert.equal(v.text("washer", ".nm"), "7");
  v.page.update(ctxOf(five({ id: 12, label: 12 })));
  assert.equal(v.text("12", ".nm"), "12");
  v.page.update(ctxOf([1, 2, 3, 4, 5].map((i) => m(`dryer_${i}`, "ready", { ...kitchen, id: i, label: i }))));
  assert.deepEqual(v.cards(), ["1", "2", "3", "4", "5"]);
});

test("the tablet's dark screen rests the tablet, not the phones that open the same local screen", () => {
  const asleep = (config, user, mode = "off") => { const ctx = ctxOf([["input_select.r_mode", { state: mode }]], { config }); ctx.hass.user = user && { name: user }; return isAsleep(ctx); };
  const tablet = { screen: { tablet: true } }, local = { ...tablet, local: true }, known = { ...local, kiosk_user: "Ramka" };
  assert.deepEqual([asleep(tablet), asleep(tablet, null, "ambient"), asleep({ screen: {} })], [true, false, false]);
  assert.deepEqual([asleep(local), asleep(local, "Anna"), asleep(known, "Anna"), asleep(known)], [false, false, false, false]);
  assert.deepEqual([asleep(known, "ramka"), asleep(known, "Ramka", "ambient")], [true, false], "the tablet by its user");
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
  assert.deepEqual(v.page.entities, ["sensor.appliances_washer", "select.p", "input_select.r_mode", "sensor.energy_meter_area_bathroom_power"]);
});

// ---- The rail

const rail = (ctx) => { const d = document.createElement("div"); d.innerHTML = railHtml(ctx, { current: ctx.route.page, dots: new Set() }); return [...d.querySelectorAll('[data-page="appliances"]')]; };
const area = (id) => ({ area: id, area_name: id.toUpperCase() });

test("the rail has one entry: the only space, or the home with the most urgent dot", () => {
  const all = [washer({}), m("dryer", "done", { ...bath, finished: iso(13, 5) })], fault = m("dishwasher", "error", kitchen), of = (list, o) => rail(ctxOf(list, o)).map((b) => [b.dataset.sub, b.textContent, b.getAttribute("aria-current"), b.className]);
  assert.deepEqual(of(all), [["bathroom", "Łazienka", "page", "dot routine"]]);
  assert.deepEqual(of([...all, dishes()]), [[undefined, "Urządzenia", "page", "dot routine"]]);
  assert.deepEqual(of([...all, fault], { sub: "bathroom" }), [[undefined, "Urządzenia", "page", "dot"]]);
  assert.deepEqual(rail(ctxOf([])).map((b) => [b.dataset.sub, b.textContent]), [[undefined, "Urządzenia"]]);
  assert.deepEqual(rail(ctxOf(all, { config: { appliances_page: undefined } })), []);
});

test("only a rail with such a page draws together on a short screen", () => {
  const html = (ctx) => railHtml(ctx, { current: "home", dots: new Set() });
  const low = { w: 1280, h: 60 };
  assert.match(html(ctxOf([washer(), dishes()], { size: low })), /<nav class="rail" data-tight/);
  assert.match(html(ctxOf([washer()], { size: low, config: { appliances_page: undefined } })), /<nav class="rail" aria-label/);
});

test("the row of rooms is the way into a room and back, and stays where it is; an only room has none", (t) => {
  const all = [washer({ state: undefined }), dryer(), m("dishwasher", "done", { ...kitchen, finished: iso(14, 0) })], went = [], v = show(ctxOf(all, { went }), t);
  const bar = () => [...v.host.querySelectorAll(".apr button")].map((b) => [b.dataset.view, ...[...b.querySelectorAll("b, small")].map((e) => plain(e.textContent)), b.getAttribute("aria-pressed")]);
  assert.deepEqual(bar(), [["whole-home", "Cały dom", "3 urządzenia", "true"], ["bathroom", "Łazienka", "24 min", "false"], ["kitchen", "Kuchnia", "Można wyjąć", "false"]]);
  const first = v.host.querySelector(".apr");
  v.host.querySelector('[data-view="kitchen"]').click();
  assert.deepEqual(went.pop(), { page: "appliances", sub: "kitchen" });
  const inside = ctxOf(all, { went, sub: "kitchen" });
  v.page.update(inside);
  assert.deepEqual([bar().map((b) => b[3]), v.cards(), v.host.querySelector(".apr") === first, APPLIANCES.title(inside)], [["false", "false", "true"], ["dishwasher"], true, "Kuchnia"]);
  v.host.querySelector('[data-view="whole-home"]').click();
  assert.deepEqual(went.pop(), { page: "appliances", sub: "whole-home" });
  v.page.update(ctxOf([washer()]));
  assert.deepEqual([v.host.querySelector(".apr"), v.every.length], [null, 1]);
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

test("two fingers: nothing moves before the last one is lifted", (t) => {
  const v = show(ctxOf(many(3, 1)), t), before = v.cards(), touch = (id, type, pointerId) => v.card(id).dispatchEvent(new window.PointerEvent(type, { bubbles: true, composed: true, pointerId }));
  touch("x2", "pointerdown", 1); touch("x1", "pointerdown", 2);
  v.page.update(ctxOf([many.one(0, "ready"), many.one(2, "running")]));
  touch("x1", "pointerup", 2); t.mock.timers.tick(400);
  assert.deepEqual(v.cards(), before);
  touch("x2", "pointerup", 1); t.mock.timers.tick(400);
  assert.deepEqual(v.cards(), ["x0", "x2"]);
});

for (const ends of ["pointerup", "pointercancel"]) {
  test(`quick touches one after the other, each with an id of its own, leave nothing behind: ${ends}`, (t) => {
    const v = show(ctxOf(many(3, 1)), t), before = v.cards(), touch = (type, pointerId) => v.card("x2").dispatchEvent(new window.PointerEvent(type, { bubbles: true, composed: true, pointerId, pointerType: "touch" }));
    touch("pointerdown", 2); touch(ends, 2);
    t.mock.timers.tick(283);
    touch("pointerdown", 3);
    v.page.update(ctxOf([many.one(0, "ready"), many.one(2, "running")]));
    t.mock.timers.tick(1000);
    assert.deepEqual(v.cards(), before, "the second is still down");
    touch("pointerup", 3);
    assert.deepEqual(v.cards(), before, "the click comes first");
    t.mock.timers.tick(400);
    assert.deepEqual(v.cards(), ["x0", "x2"]);
  });
}

// blur: the window goes; hidden: the page; a new first finger: the browser says that no other touch is down.
const LOST = {
  blur: () => window.dispatchEvent(new window.Event("blur")),
  hidden: () => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new window.Event("visibilitychange")); },
  "a new first finger": (touch) => { touch("pointerdown", 9, true); touch("pointerup", 9, true); },
};
for (const [name, end] of Object.entries(LOST)) {
  test(`a finger whose lift never comes does not hold the room for good: ${name}`, (t) => {
    t.after(() => { delete document.hidden; });
    const v = show(ctxOf(many(3, 1)), t), before = v.cards(), touch = (type, pointerId, isPrimary = false) => v.card("x2").dispatchEvent(new window.PointerEvent(type, { bubbles: true, composed: true, pointerId, pointerType: "touch", isPrimary }));
    touch("pointerdown", 2); touch("pointerdown", 3);
    v.page.update(ctxOf([many.one(0, "ready"), many.one(2, "running")]));
    t.mock.timers.tick(1000);
    assert.deepEqual(v.cards(), before);
    end(touch); t.mock.timers.tick(400);
    assert.deepEqual(v.cards(), ["x0", "x2"]);
  });
}

test("a changed language reaches the tiles that are there", (t) => {
  const v = show(ctxOf(many(6, 5)), t), tile = v.card("x5"), said = v.text("x5", ".big");
  v.page.update({ ...ctxOf(many(6, 5)), t: (key) => `<${key}>` });
  assert.equal(v.card("x5"), tile, "the same tile");
  assert.notEqual(v.text("x5", ".big"), said);
});

// ---- What a device and a room draw (SPEC-117)

const watts = (v, id) => plain(v.card(id).querySelector(".pw").textContent), hiddenOf = (v, id) => v.card(id).querySelector(".pw").hidden;
const all = (v) => [...v.host.querySelectorAll("[data-machine]")].map((el) => plain(el.textContent)).join(" | ");
const NO_MORE = /\d+ V|\d+ A|%/;
test("every form of a device in its room says its own power, or a dash, and no more of its meter", (t) => {
  const metered = { readings: PLUG, power_max: 2200 }, states = { ...plug, "sensor.c": val("8.5", "A") };
  metered.readings = { ...PLUG, current: "sensor.c" };
  const of = (list) => { const ctx = ctxOf(list); Object.assign(ctx.hass.states, states); return ctx; };
  const v = show(of([dishes({ ...bath, ...metered }), dryer(), m("washer_2", "ready", bath)]), t);
  assert.deepEqual([watts(v, "dishwasher"), watts(v, "dryer")], ["1960 W", "—"], "large cards");
  assert.match(plain(v.card("dishwasher").getAttribute("aria-label")), /, 1960 W$/);
  assert.doesNotMatch(all(v), NO_MORE);
  v.page.update(of([dishes({ ...bath, ...metered }), ...[2, 3, 4, 5].map((n) => m(`washer_${n}`, "running", { ...bath, since: iso(14, 0) })), m("dryer", "off", bath)]));
  assert.ok(v.card("dishwasher").matches(".ast") && v.card("dryer").matches(".asr"), "a tile and a line of the list");
  assert.deepEqual(["dishwasher", "washer_2", "dryer"].map((id) => v.text(id, ".big")), ["1960 W", "—", "—"]);
  assert.doesNotMatch(all(v), NO_MORE);
});

test("where costs are counted a large card says what the device costs an hour, below its power", (t) => {
  const P = "sensor.energy_meter_device_dishwasher_power", R = "sensor.energy_meter_device_dishwasher_cost_rate", paid = { [P]: val("1800", "W"), [R]: val("2.15", "PLN/h") };
  const cost = (v, id) => { const el = v.card(id).querySelector(".ct"); return el && !el.hidden ? plain(el.textContent) : null; }, of = (list) => { const ctx = ctxOf(list); Object.assign(ctx.hass.states, paid); return ctx; };
  const dish = dishes({ ...bath, readings: { power: P } }), v = show(of([dish, dryer()]), t);
  assert.deepEqual([cost(v, "dishwasher"), cost(v, "dryer"), watts(v, "dryer")], ["2,15 zł/h", null, "—"], "large cards");
  assert.match(plain(v.card("dishwasher").getAttribute("aria-label")), /, 1800 W, 2,15 zł\/h$/);
  assert.ok(v.page.entities.includes(R));
});

test("the power stands in the same place on a card alone in its room, measured or not, and once", (t) => {
  const ctx = ctxOf([dishes({ readings: PLUG })]);
  Object.assign(ctx.hass.states, plug);
  const v = show(ctx, t);
  assert.deepEqual([facts(v, "dishwasher"), watts(v, "dishwasher"), hiddenOf(v, "dishwasher")], [[], "1960 W", false]);
  v.page.update(ctxOf([dishes({ readings: PLUG })]));
  assert.deepEqual([facts(v, "dishwasher"), watts(v, "dishwasher"), hiddenOf(v, "dishwasher")], [[], "—", false], "a silent meter");
});

test("the whole home says each device's power too, and a new reading is drawn", (t) => {
  const list = [dishes({ readings: PLUG }), dryer()], ctx = ctxOf(list), next = ctxOf(list);
  Object.assign(ctx.hass.states, plug); Object.assign(next.hass.states, plug, { "sensor.p": val("0.02", "kW") });
  const v = show(ctx, t);
  assert.ok(v.host.querySelector(".aph"));
  assert.deepEqual([v.text("dishwasher", ".big"), v.text("dryer", ".big")], ["1960 W", "—"]);
  assert.doesNotMatch(all(v), NO_MORE);
  v.page.update(next);
  assert.equal(v.text("dishwasher", ".big"), "20 W");
});

test("an open room is called by its name and has its sum beside it; the whole home has the home's use", (t) => {
  const sum = { "sensor.energy_meter_area_kitchen_power": { state: "1950", attributes: { unit_of_measurement: "W", complete: true } }, "sensor.energy_home_power": val("2600", "W") }, config = { energy_page: true, devices_page: true };
  const at = (sub, over = sum) => { const ctx = ctxOf([washer(), dishes()], { sub, config }); Object.assign(ctx.hass.states, over); return ctx; };
  const says = (ctx) => [APPLIANCES.title(ctx), plain(APPLIANCES.figure(ctx)?.text ?? ""), APPLIANCES.figure(ctx)?.go ?? null], go = { page: "energy", sub: "rooms" };
  assert.deepEqual(says(at("kitchen")), ["Kuchnia", "1950 W", go]);
  assert.deepEqual(says(at("bathroom")), ["Łazienka", "—", go], "a room without a sum looks like the others");
  assert.deepEqual(says(at(null)), ["Urządzenia", "2600 W", go]);
  assert.deepEqual(says(at(null, {})), ["Urządzenia", "", null]);
  const v = show(at("kitchen"), t);
  assert.ok(v.page.entities.includes("sensor.energy_meter_area_kitchen_power"));
  v.page.update(at(HOME));
  assert.ok(v.page.entities.includes("sensor.energy_home_power"));
});

test("beside the cost of a large card a small sun says where the electricity comes from", (t) => {
  const P = "sensor.energy_meter_device_dishwasher_power", paid = { [P]: val("1800", "W"), "sensor.energy_meter_device_dishwasher_cost_rate": val("2.15", "PLN/h"), [`${P}_green`]: val("1800", "W") };
  const sun = (v, id) => v.card(id).querySelector(".ct .sun")?.dataset.sun ?? null, of = (list, more = {}) => { const ctx = ctxOf(list); Object.assign(ctx.hass.states, paid, more); return ctx; };
  const dish = dishes({ ...bath, readings: { power: P } }), v = show(of([dish, dryer()]), t);
  assert.deepEqual([sun(v, "dishwasher"), sun(v, "dryer")], ["full", null], "large cards");
  assert.match(plain(v.card("dishwasher").getAttribute("aria-label")), /, 2,15 zł\/h, ze słońca$/);
  assert.ok(v.page.entities.includes(`${P}_green`));
  v.page.update(of([dish, dryer()], { [`${P}_green`]: val("0", "W") }));
  assert.equal(sun(v, "dishwasher"), "none", "it follows the sun");
});
