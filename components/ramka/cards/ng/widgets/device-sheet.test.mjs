import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import "../ramka-app.js";
import { openDevice } from "./device-sheet.js";
import { forgetCommands } from "./appliance-command.js";

const NOW = new Date(2026, 11, 6, 14, 30);
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const iso = (min) => new Date(NOW.getTime() + min * 60000).toISOString();
const plain = (s) => (s ?? "").replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim();
const HELPERS = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl", rotate: "input_boolean.r_rot", rotation: "input_text.r_rots", theme: "input_select.r_theme" };
const BASE = { "input_select.r_ui": st("dashboard"), "input_text.r_page": st("appliances"), "input_select.r_pl": st("near"), "input_boolean.r_rot": st("off"), "input_text.r_rots": st("overview"), "input_select.r_theme": st("dark"),
  "select.p": st("cotton", { options: ["cotton", "eco"] }), "select.t": st("unknown", { options: ["30", "40"] }), "button.s": st("unknown"), "button.x": st("unknown"), "sensor.hum": st("51", { unit_of_measurement: "%", device_class: "humidity" }) };
const machine = (value = "ready", over = {}) => ({ "sensor.appliances_m": st(value, { component: "appliances", id: "m", kind: "washer", order: 0, area: "bath", area_name: "Bath", contact: true, remote: true,
  controls: { program: "select.p", temperature: "select.t", start: "button.s", pause: "button.x" }, readings: { humidity: "sensor.hum" }, ...over }) });
let apps = [], saved = {};
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: NOW });
  saved = { now: performance.now, ro: globalThis.ResizeObserver, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 16); globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
  performance.now = () => Date.now(); globalThis.ResizeObserver = undefined; forgetCommands();
});
afterEach(() => { apps.forEach((a) => a.remove()); apps = []; performance.now = saved.now; globalThis.ResizeObserver = saved.ro; globalThis.requestAnimationFrame = saved.raf; globalThis.cancelAnimationFrame = saved.caf; mock.timers.reset(); });
const tick = (ms) => { for (; ms > 0; ms -= 10) mock.timers.tick(Math.min(10, ms)); };
function open(over = machine(), { ref = { machine: "m" }, aspect, lang = "pl", hass: more = {}, screen = { id: "wall" } } = {}) {
  apps.splice(0).forEach((a) => a.remove());
  const calls = [], app = document.createElement("ramka-app");
  app.setConfig({ prefix: "r", screen, helpers: HELPERS, appliances_page: true });
  document.body.append(app); apps.push(app);
  app.hass = { language: lang, states: { ...BASE, ...over }, connected: true, callWS: async () => ({}), connection: { connected: true, subscribeMessage: async () => () => {} },
    callService: async (d, s, data) => { if (!d.startsWith("input_")) calls.push([`${d}.${s}`, data]); }, ...more };
  openDevice(app._ctxNow, ref, aspect);
  tick(500);
  const root = app.shadowRoot, $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
  return { app, root, calls, $, $$, put: (o) => { app.hass = { ...app.hass, states: { ...app.hass.states, ...o } }; }, take: (id) => { const s = { ...app.hass.states }; delete s[id]; app.hass = { ...app.hass, states: s }; },
    line: () => plain($(".dv-line")?.textContent), tabs: () => $$('.dv [role="tab"]').map((b) => [plain(b.textContent), b.getAttribute("aria-selected")]), tab: (id) => $(`.dv [data-tab="${id}"]`), panel: (id) => $(`.dv [data-panel="${id}"]`) };
}
const at = (el, type) => el.dispatchEvent(new window.PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, clientX: 9, clientY: 9 }));
const key = (el, k) => el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true }));

test("the head says who it is, what it does and its numbers, in every tab", () => {
  const v = open(machine("running", { since: iso(-20), ends: iso(24), phase: "rinse", door: "closed" })), numbers = () => v.$$(".dv-facts > span").map((s) => [...s.children].map((c) => plain(c.textContent)));
  const line = "Płukanie · drzwi zamknięte", told = [["14:54", "koniec"]];
  assert.deepEqual([v.$(".sh b").textContent, v.line(), numbers()], ["Pralka", line, told]);
  v.tab("measures").click();
  assert.deepEqual([v.line(), numbers()], [line, told]);
  for (const [state, over, says, facts] of [["done", { finished: iso(-5), since: iso(-90) }, "Gotowe · Można wyjąć", [["14:25", "koniec"]]], ["delayed", { starts: iso(120) }, "Czeka na start", [["16:30", "start"]]], ["ready", {}, "Nie pracuje", []], ["offline", {}, "Brak połączenia", []]]) {
    v.put(machine(state, over));
    assert.deepEqual([v.line(), numbers()], [says, facts], state);
  }
});
test("its picture stands in the window as it works, and goes with it; what is only a meter has none", () => {
  const v = open(machine("running", { since: iso(-20) })), pic = () => v.$(".sheet .dv-pic");
  assert.ok(pic().querySelector("*").firstElementChild.shadowRoot);
  assert.deepEqual([v.$$(".dv-pic").length, pic().dataset.weight, pic().getAttribute("aria-hidden")], [1, "work", "true"]);
  v.put(machine("ready"));
  assert.notEqual(pic().dataset.weight, "work");
  v.$(".sheet .x").click(); tick(500);
  assert.equal(v.$(".dv-pic"), null);
});
test("a tab for each aspect; one aspect has no row of tabs, none has the head and its help", () => {
  assert.deepEqual(open().tabs(), [["Kontrola", "true"], ["Pomiary", "false"]]);
  const one = open(machine("ready", { readings: {} }));
  assert.deepEqual([one.tabs(), !!one.$(".dv .aps")], [[], true]);
  const none = open(machine("done", { kind: "dishwasher", controls: {}, readings: {}, finished: iso(-1) }));
  assert.deepEqual([none.tabs(), none.$$("[data-panel]").length, plain(none.$(".dv-help").textContent), none.$(".dv-foot").hidden], [[], 0, "Otwórz drzwi i wyjmij zawartość.", true]);
});
test("a device nothing tells the work of says so, and what would tell it", () => {
  const v = open(machine("no_data", { kind: "cooker", contact: null, remote: null, controls: {}, readings: {} }));
  assert.deepEqual([v.$(".sh b").textContent, v.line(), v.tabs()], ["Robot kuchenny", "Stan nieznany · Bath", []]);
  assert.match(plain(v.$(".dv-help").textContent), /pomiar mocy, w gniazdku albo w obwodzie/);
  const measured = open(machine("no_data", { kind: "cooker", contact: null, remote: null, controls: {}, readings: { power: "sensor.w" } }));
  assert.match(plain(measured.$(".dv-help").textContent), /^Moc tego urządzenia jest mierzona/);
});
test("a fridge's window says that its door is open; a hob's never that it should be switched on", () => {
  const fridge = open(machine("idle", { kind: "fridge", contact: true, remote: null, controls: {}, readings: {}, door: "open" }));
  assert.equal(fridge.line(), "W spoczynku · drzwi otwarte · Bath");
  const hob = open(machine("off", { kind: "hob", contact: true, remote: null, controls: {}, readings: {}, door: null }));
  assert.deepEqual([hob.$(".dv-line b").textContent, hob.$(".dv-help").hidden], ["Nie pracuje", true]);
});
test("it opens on the aspect asked for, else on the first", () => {
  assert.equal(open(machine(), { aspect: "measures" }).tab("measures").getAttribute("aria-selected"), "true");
  assert.equal(open(machine(), { aspect: "energy" }).tab("control").getAttribute("aria-selected"), "true");
});
test("the hidden tabs stay in the layout, so the highest gives the height, and cannot be reached", () => {
  const v = open();
  assert.deepEqual(["control", "measures"].map((id) => [v.panel(id).hasAttribute("inert"), v.panel(id).hidden]), [[false, false], [true, false]]);
  v.tab("measures").click();
  assert.deepEqual(["control", "measures"].map((id) => v.panel(id).hasAttribute("inert")), [true, false]);
});
test("the height is the highest seen, whatever the tab, and a list that opens does not change it", () => {
  const v = open(), grid = v.$(".dv-grid"), box = v.$(".dv-panels");
  let high = 400;
  Object.defineProperty(grid, "offsetHeight", { get: () => high, configurable: true });
  v.put(machine("ready", { door: "open" }));
  assert.equal(box.style.height, "400px");
  v.tab("measures").click();
  assert.equal(box.style.height, "400px");
  v.tab("control").click(); tick(500);
  high = 900; v.$('[data-role="program"]').click();
  assert.deepEqual([v.$$("[data-option]").length, box.style.height], [2, "400px"]);
  tick(500); high = 380; v.$('[data-role="program"]').click();
  assert.equal(box.style.height, "400px", "it never gets smaller");
  high = 450; v.put(machine("ready", { door: "closed" }));
  assert.equal(box.style.height, "450px");
});
test("arrow keys move between tabs, and a reading that arrives leaves the tab", () => {
  const v = open();
  v.tab("control").focus(); key(v.tab("control"), "ArrowRight");
  assert.deepEqual([v.tabs().map(([, s]) => s), v.root.activeElement === v.tab("measures"), v.tab("control").tabIndex], [["false", "true"], true, -1]);
  v.put({ "sensor.hum": st("52", { unit_of_measurement: "%", device_class: "humidity" }) });
  assert.deepEqual([v.tab("measures").getAttribute("aria-selected"), /52/.test(v.panel("measures").textContent)], ["true", true]);
  key(v.tab("measures"), "ArrowRight");
  assert.equal(v.tab("control").getAttribute("aria-selected"), "true");
});
test("a tab changed while a finger holds Start sends nothing", () => {
  const v = open(), start = v.$('[data-act="start"]');
  at(start, "pointerdown"); tick(500);
  v.tab("measures").click(); tick(3000);
  assert.deepEqual(v.calls, []);
});
test("all settings are in sight with remote control off, none can be chosen, and it says why", () => {
  const v = open(machine("ready", { remote: false }));
  assert.deepEqual(v.$$(".aps-rows .rw").map((r) => plain(r.textContent)), ["Programcotton"]);
  assert.deepEqual([v.$$(".aps button").length, /zdalne sterowanie/.test(v.$(".aps-help").textContent)], [0, true]);
  v.put(machine("running", { since: iso(-5) }));
  assert.match(v.$(".aps-why").textContent, /gdy urządzenie nie pracuje/);
  v.put(machine("ready"));
  assert.deepEqual([v.$$(".aps-rows button").length, v.$(".aps-why").hidden], [2, true]);
});
test("a machine that is away, or gone from Home Assistant, leaves the window open and says so", () => {
  const v = open();
  v.put({ "sensor.appliances_m": st("unavailable") });
  assert.deepEqual([v.line(), v.$(".sh b").textContent, v.tabs().length, v.$$("[data-act]").length], ["Brak połączenia", "Pralka", 2, 0]);
  v.take("sensor.appliances_m");
  assert.deepEqual([v.line(), v.tabs().length], ["Nie ma go już w Home Assistant", 2]);
});
test("a plain meter has a window; away and gone it says so", () => {
  const v = open({ "sensor.kwh": st(3), "sensor.w": st(5, { unit_of_measurement: "W" }) }, { ref: { machine: null, stat: "sensor.kwh", rate: "sensor.w", name: "Heater" } });
  assert.deepEqual([v.$(".sheet").dataset.sheet, v.$(".sh b").textContent, v.line()], ["meter.sensor.kwh", "Heater", ""]);
  v.put({ "sensor.kwh": st("unavailable"), "sensor.w": st("unavailable") });
  assert.equal(v.line(), "Brak połączenia");
  v.take("sensor.kwh"); v.take("sensor.w");
  assert.equal(v.line(), "Nie ma go już w Home Assistant");
});
test("a meter that is deleted with the sensors beside it leaves the window whole", () => {
  const entities = { "sensor.kwh": { device_id: "d" }, "sensor.hum": { device_id: "d" } };
  const v = open({ "sensor.kwh": st(3, { device_class: "energy" }) }, { ref: { stat: "sensor.kwh", name: "Heater" }, hass: { entities } });
  v.put({ "sensor.hum": st("49", { device_class: "humidity" }) });
  const states = { ...v.app.hass.states }; delete states["sensor.kwh"]; delete states["sensor.hum"];
  v.app.hass = { ...v.app.hass, states };
  assert.equal(v.line(), "Nie ma go już w Home Assistant");
  assert.match(plain(v.$(".dvm").textContent), /—/);
  tick(20000);
});
test("a device deleted a moment before the tap opens no window that cannot be closed", () => {
  const v = open(), ctx = { ...v.app._ctxNow };
  v.$(".sheet .sh button").click(); tick(1000);
  v.take("sensor.appliances_m");
  openDevice(ctx, { machine: "m" }); tick(500);
  const on = v.$(".sheet.on");
  if (on) { v.$(".sheet .sh button").click(); tick(1000); }
  assert.equal(v.$(".sheet.on"), null);
});
test("Home Assistant's charts of what the tab shows, without loading the page anew", () => {
  const v = open(), went = [], saw = () => went.push(window.location.pathname + window.location.search), before = window.location.href;
  window.addEventListener("location-changed", saw);
  v.$(".dv-foot button").click();
  v.tab("measures").click(); v.$(".dv-foot button").click();
  window.removeEventListener("location-changed", saw);
  window.history.replaceState(null, "", before);
  assert.deepEqual(went, ["/history?entity_id=sensor.appliances_m%2Cselect.p%2Cselect.t&back=1", "/history?entity_id=sensor.hum&back=1"]);
});
test("a tap on a measurement asks for Home Assistant's details", () => {
  const v = open(machine(), { aspect: "measures" }), got = [];
  v.app.addEventListener("hass-more-info", (e) => got.push(e.detail.entityId));
  v.$("[data-panel=measures] [data-entity]").click();
  assert.deepEqual(got, ["sensor.hum"]);
});
test("its words are there in all three languages", () => {
  for (const lang of ["en", "de", "pl"]) assert.doesNotMatch(open(machine("running"), { lang }).$(".sheet .card").textContent.replace(/<style[^]*?style>/g, "").split("}").at(-1), /ng\./, lang);
});

test("Control is there only with something to show, and says so when there is nothing to do", () => {
  const buttons = { controls: { start: "button.s" } }, v = open(machine("running", buttons), { screen: { id: "wall", appliance_control: false } });
  assert.deepEqual([v.tabs(), !!v.panel("control"), !!v.panel("measures")], [[], false, true]);
  assert.ok(open(machine(), { screen: { id: "wall", appliance_control: false } }).panel("control"), "its settings can be read");
  const w = open(machine("running", buttons));
  assert.equal(plain(w.$(".aps-help").textContent), "Teraz nie ma tu nic do ustawienia ani uruchomienia.");
  w.put(machine("ready", buttons));
  assert.equal(plain(w.$(".aps-help").textContent), "");
});
test("Tab stays in a window without tabs and charts", () => {
  const v = open(machine("done", { kind: "dishwasher", controls: {}, readings: {}, finished: iso(-1) })), x = v.$(".sheet .card .x");
  x.focus();
  const e = new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, composed: true, cancelable: true });
  x.dispatchEvent(e);
  assert.deepEqual([e.defaultPrevented, v.root.activeElement === x], [true, true]);
});
test("closed, the focus is back on what opened it, also in a card of another component", () => {
  // A page without the machine's own tile, as Energy is.
  const v = open({ ...machine(), "input_text.r_page": st("overview") }), host = document.createElement("div"), b = document.createElement("button");
  v.$(".sheet .card .x").click(); tick(1000);
  host.attachShadow({ mode: "open" }).append(b); v.root.append(host);
  b.focus();
  openDevice(v.app._ctxNow, { machine: "m" }); tick(500);
  let back = 0;
  b.addEventListener("focus", () => { back++; });
  v.$(".sheet .card .x").click(); tick(1000);
  assert.equal(back, 1);
});
// The last one: a card once defined stays.
test("a card that comes late does not take the person from the tab they chose", async () => {
  const over = machine("ready", { readings: { humidity: "sensor.hum", energy: "sensor.kwh" } }), v = open({ ...over, "sensor.kwh": st(3, { unit_of_measurement: "kWh" }) }, { aspect: "energy" });
  v.tab("measures").click();
  customElements.define("energy-device-card", class extends HTMLElement { setConfig() {} });
  for (let i = 0; i < 5; i++) await Promise.resolve();
  tick(100);
  assert.deepEqual(v.tabs(), [["Kontrola", "false"], ["Energia", "false"], ["Pomiary", "true"]]);
});
