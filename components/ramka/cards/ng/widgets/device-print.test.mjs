// The tab "Print" of a 3D printer's window, and its buttons (SPEC-121).
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import "../ramka-app.js";
import { openDevice } from "./device-sheet.js";
import { forgetCommands } from "./appliance-command.js";

const NOW = new Date(2026, 11, 6, 14, 30), st = (state, attributes = {}) => ({ state: String(state), attributes });
const iso = (min) => new Date(NOW.getTime() + min * 60000).toISOString(), plain = (s) => (s ?? "").replace(/\s+/g, " ").trim();
const HELPERS = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl", rotate: "input_boolean.r_rot", rotation: "input_text.r_rots", theme: "input_select.r_theme" };
const BASE = { "input_select.r_ui": st("dashboard"), "input_text.r_page": st("appliances"), "input_select.r_pl": st("near"), "input_boolean.r_rot": st("off"), "input_text.r_rots": st("overview"), "input_select.r_theme": st("dark"),
  "button.pause": st("unknown"), "button.resume": st("unknown"), "button.stop": st("unknown"),
  "sensor.p": st("running"), "sensor.pct": st("42"), "sensor.l": st("84"), "sensor.ls": st("210"), "sensor.stage": st("printing"), "sensor.job": st("<vase>.3mf") };
const PRINT = { entity: "sensor.p", progress: "sensor.pct", layer: "sensor.l", layers: "sensor.ls", stage: "sensor.stage", task: "sensor.job" };
const printer = (state, over = {}) => ({ "sensor.appliances_m": st(state, { component: "appliances", id: "m", kind: "printer_3d", runs: true, order: 0, area: "office", area_name: "Office", contact: true, remote: null, readings: {},
  phase: state === "running" ? "print" : null, since: iso(-60), ends: state === "running" ? iso(24) : null, print: PRINT, controls: { pause: "button.pause", resume: "button.resume", stop: "button.stop" }, ...over }) });
let app;
beforeEach(() => { mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: NOW }); forgetCommands(); });
afterEach(() => { app?.remove(); document.querySelectorAll("[data-ramka-printer]").forEach((e) => e.remove()); mock.timers.reset(); });
function open(states, more = {}) {
  app = document.createElement("ramka-app");
  app.setConfig({ prefix: "r", screen: { id: "wall" }, helpers: HELPERS, appliances_page: true });
  document.body.append(app);
  app.hass = { language: "pl", states: { ...BASE, ...states, ...more }, connected: true, callWS: async () => ({}), connection: { connected: true, subscribeMessage: async () => () => {} }, callService: async () => {} };
  openDevice(app._ctxNow, { machine: "m" });
  mock.timers.tick(500);
  const $$ = (s) => [...app.shadowRoot.querySelectorAll(s)];
  return { $$, $: (s) => $$(s)[0], tabs: () => $$('.dv [role="tab"]').map((b) => b.dataset.tab), rows: () => $$(".dvp .rw").map((r) => [...r.children].map((c) => plain(c.textContent))),
    facts: () => $$(".dv-facts > span").map((s) => [...s.children].map((c) => plain(c.textContent))), acts: () => $$(".aps-act").map((b) => plain(b.textContent)) };
}

test("a printer's window: its numbers, its buttons, the job and the stage", () => {
  const v = open(printer("running"));
  assert.deepEqual(v.tabs(), ["control", "print"]);
  assert.deepEqual(v.facts(), [["14:54", "koniec"], ["42%", "gotowe"], ["84/210", "warstwa"], ["13:30", "początek"]].slice(0, v.facts().length));
  assert.deepEqual(v.rows(), [["Wydruk", "<vase>.3mf"], ["Etap", "Drukuje"]]);
  assert.deepEqual(v.acts(), ["Pauza"]);
});
test("in a pause it goes on or is cancelled, and that says what it cancels", () => assert.deepEqual(open(printer("paused")).acts(), ["Wznów", "Anuluj wydruk"]));
test("done says to take the print off", () => assert.match(plain(open(printer("done", { finished: iso(-5) })).$(".aps-help").textContent), /^Zdejmij wydruk ze stołu\.$/));
test("what is named and not told is a dash; what is not named has no row", () => {
  assert.deepEqual(open(printer("ready"), { "sensor.job": st("unavailable") }).rows(), [["Wydruk", "—"], ["Etap", "—"]]);
  app.remove();
  assert.deepEqual(open(printer("ready", { print: { entity: "sensor.p" } })).rows(), []);
});
test("the history opens over the window and goes with it", () => {
  const v = open(printer("running"));
  v.$('.dv [data-tab="print"]').click();
  v.$(".dvp [data-history]").click(); v.$(".dvp [data-history]").click();
  assert.equal(document.querySelectorAll("[data-ramka-printer]").length, 1);
  v.$(".sheet .x").click(); mock.timers.tick(500);
  assert.equal(document.querySelectorAll("[data-ramka-printer]").length, 0);
});
test("a washer has no such tab", () => assert.ok(!open(printer("running", { kind: "washer", print: undefined })).tabs().includes("print")));
