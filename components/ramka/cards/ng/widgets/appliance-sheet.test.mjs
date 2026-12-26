import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import "../ramka-app.js";
import { actionsOf } from "./appliance-sheet.js";
import { forgetCommands, refusal, send } from "./appliance-command.js";

// The whole app: what a finger does on the page, what the sheet shows and what Home Assistant gets.
const NOW = new Date(2026, 11, 6, 14, 30);
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const iso = (min) => new Date(NOW.getTime() + min * 60000).toISOString();
const plain = (s) => (s ?? "").replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim();
const HELPERS = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl", rotate: "input_boolean.r_rot", rotation: "input_text.r_rots", theme: "input_select.r_theme" };
const CONFIG = { prefix: "r", screen: { id: "wall" }, helpers: HELPERS, appliances_page: true };
const BUTTONS = { start: "button.w_start", pause: "button.w_pause", resume: "button.w_resume", stop: "button.w_stop" };
const SETTINGS = { program: "select.w_program", temperature: "select.w_temperature", spin: "sensor.w_spin", delay: "number.w_delay" };
const washer = (state = "ready", over = {}, id = "washer") => ({ [`sensor.appliances_${id}`]: st(state, { component: "appliances", id, kind: "washer", order: 0, area: "bath", area_name: "Bath", contact: true, remote: true,
  controls: { ...SETTINGS, ...BUTTONS }, readings: { power: "sensor.w_power", energy: "sensor.w_energy", humidity: "sensor.w_humidity" }, ...over }) });
const PARTS = {
  ...Object.fromEntries(Object.values(BUTTONS).map((id) => [id, st("unknown")])),
  "select.w_program": st("cotton", { options: ["cotton", "eco", "wool"] }), "select.w_temperature": st("40", { options: ["30", "40"] }), "sensor.w_spin": st("1200", { unit_of_measurement: "rpm" }),
  "number.w_delay": st("0", { min: 0, max: 12, step: 0.5, unit_of_measurement: "h" }),
  "sensor.w_power": st("2041.5", { unit_of_measurement: "W" }), "sensor.w_energy": st("0.8", { unit_of_measurement: "kWh" }), "sensor.w_humidity": st("unavailable"),
};
const WORDS = { cotton: "Bawełna", eco: "Eko", wool: "Wełna" };

let apps = [], saved = {};
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: NOW });
  saved = { now: performance.now, ro: globalThis.ResizeObserver, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 16); globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
  performance.now = () => Date.now();
  globalThis.ResizeObserver = undefined;
  forgetCommands();
});
afterEach(() => { apps.forEach((a) => a.remove()); apps = []; forgetCommands(); performance.now = saved.now; globalThis.ResizeObserver = saved.ro; globalThis.requestAnimationFrame = saved.raf; globalThis.cancelAnimationFrame = saved.caf; mock.timers.reset(); });
// In small steps where a finger may be down, so that frames come as on a page that runs.
const tick = (ms) => { if (ms > 5000) mock.timers.tick(ms); else for (; ms > 0; ms -= 10) mock.timers.tick(Math.min(10, ms)); };
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

function open(over = washer(), { lang = "pl", answer = () => Promise.resolve(), sheet = "washer", hass: more = {}, page = "appliances", screen = CONFIG.screen } = {}) {
  apps.splice(0).forEach((a) => a.remove());
  const calls = [];
  const states = { "input_select.r_ui": st("dashboard"), "input_text.r_page": st(page), "input_select.r_pl": st("near"), "input_boolean.r_rot": st("off"), "input_text.r_rots": st("overview"), "input_select.r_theme": st("dark"), ...PARTS, ...over };
  const hass = { language: lang, states, connected: true, callWS: () => Promise.resolve({}), connection: { connected: true, subscribeMessage: () => Promise.resolve(() => {}) },
    formatEntityState: (s, v) => { const value = v ?? s.state; return WORDS[value] ?? (s.attributes.unit_of_measurement ? `${String(value).replace(".", ",")} ${s.attributes.unit_of_measurement}` : value); },
    callService: (d, s, data) => { if (d.startsWith("input_")) return Promise.resolve(); calls.push([`${d}.${s}`, data]); return answer(d, s, data); }, ...more };
  const app = document.createElement("ramka-app");
  app.setConfig({ ...CONFIG, screen });
  document.body.append(app); apps.push(app);
  app.hass = hass;
  const root = app.shadowRoot, $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
  const v = { app, calls, root, $, $$, put: (o, h = {}) => { app.hass = { ...app.hass, ...h, states: { ...app.hass.states, ...o } }; },
    card: () => $('.apc[data-machine="washer"]'), tap: (s) => { const el = typeof s === "string" ? $(s) : s; el.click(); return el; },
    openSheet() { v.card().click(); tick(500); }, close: () => $(".sheet .x").click(),
    roles: () => $$(".aps [data-act]").map((b) => b.dataset.act), act: (r) => $(`.aps [data-act="${r}"]`), off: () => $$(".aps button").every((b) => b.getAttribute("aria-disabled") === "true"),
    note: () => plain($(".aps-note").textContent), help: () => { const el = $(".aps-help") ?? $(".dv-help"); return el.hidden ? "" : plain(el.textContent); }, rows: () => $$(".aps-rows .rw, .dvm button").map((r) => [plain(r.querySelector(".k").textContent), plain(r.querySelector(".v").textContent)]) };
  if (sheet) v.openSheet();
  return v;
}
const at = (el, type, o = {}) => el.dispatchEvent(new window.PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, clientX: 9, clientY: 9, ...o }));
const down = (el) => at(el, "pointerdown"), lift = (el) => at(el, "pointerup");
const hold = (el, ms = 1000) => { down(el); tick(ms); lift(el); };
const press = (id) => ["button.press", { entity_id: id }];

test("a tap on a card opens the machine's sheet; the page itself sends nothing", () => {
  const v = open(washer("running", { since: iso(-20) }), { sheet: null });
  assert.equal(v.card().getAttribute("aria-haspopup"), "dialog");
  hold(v.card(), 3000); v.openSheet();
  assert.deepEqual([v.$(".sheet").dataset.sheet, v.$(".sheet .sh b").textContent, v.calls], ["appliance.washer", "Pralka", []]);
});

test("in Ambient a tap opens the page only", () => {
  const v = open(washer("running"), { sheet: null });
  v.put({ "input_select.r_ui": st("ambient") });
  assert.equal(v.$(".aps"), null);
  assert.equal(v.$$("[data-act]").length, 0);
});

test("the table of actions; roles the inputs do not have are left out", () => {
  const of = (state, controls = BUTTONS) => actionsOf({ state, controls });
  assert.deepEqual(["ready", "delayed", "running", "paused"].map((s) => of(s)), [["start"], ["pause"], ["pause"], ["resume", "stop"]]);
  for (const s of ["off", "done", "error", "offline"]) assert.deepEqual(of(s), [], s);
  assert.deepEqual([of("paused", { stop: "button.x" }), of("ready", {}), of("running", { start: "button.x" })], [["stop"], [], []]);
});

test("buttons follow the state", () => {
  const v = open(), seen = {};
  for (const s of ["ready", "delayed", "running", "paused", "off", "done", "error", "offline"]) { v.put(washer(s)); seen[s] = [v.roles().join(" "), v.help() !== "", v.$$(".aps-rows button").length]; }
  assert.deepEqual(seen, { ready: ["start", false, 3], delayed: ["pause", false, 0], running: ["pause", false, 0], paused: ["resume stop", false, 0],
    off: ["", true, 0], done: ["", true, 0], error: ["", true, 0], offline: ["", true, 0] });
});

test("each button presses its own entity, once", async () => {
  for (const [state, role] of [["ready", "start"], ["delayed", "pause"], ["running", "pause"], ["paused", "resume"], ["paused", "stop"]]) {
    forgetCommands();
    const v = open(washer(state)), el = v.act(role);
    down(el); tick(1000); await settle(); tick(5000); lift(el); el.click(); await settle();
    assert.deepEqual(v.calls, [press(BUTTONS[role])], `${state} ${role}`);
  }
});

test("a tap says to hold and sends nothing", () => {
  const v = open();
  hold(v.act("start"), 200);
  assert.deepEqual([v.note(), v.calls], ["Przytrzymaj przycisk przez sekundę.", []]);
  tick(10000);
  assert.equal(v.note(), "");
});

test("a reading during the hold neither redraws the button nor loses the hold", async () => {
  const v = open(), el = v.act("start");
  down(el); tick(600);
  v.put({ "sensor.w_power": st("3", { unit_of_measurement: "W" }), ...washer("ready", { door: "closed" }) });
  assert.equal(v.act("start"), el);
  assert.ok(el.style.getPropertyValue("--hold"));
  tick(400); lift(el); await settle();
  assert.deepEqual(v.calls, [press("button.w_start")]);
});

test("remote off: no button, the sentence instead", () => {
  const v = open(washer("ready", { remote: false }));
  assert.deepEqual([v.roles(), v.$$(".aps-rows button").length], [[], 0]);
  assert.equal(v.help(), "Żeby sterować stąd, włącz zdalne sterowanie na pralce. Wiele urządzeń prosi o to przed każdym uruchomieniem.");
  v.put(washer("ready", { remote: null }));
  assert.deepEqual([v.roles(), v.help()], [["start"], ""], "not known is not off");
  v.put(washer("done", { remote: false }));
  assert.doesNotMatch(v.help(), /zdalne/, "nothing to steer then");
});

test("sent, then the new state; after 30 s not confirmed; never a second call", async () => {
  const v = open();
  hold(v.act("start")); await settle();
  assert.deepEqual([v.note(), v.off()], ["Wysłano. Czekamy na odpowiedź urządzenia.", true]);
  hold(v.act("start")); hold(v.act("start"), 100); v.tap('[data-role="program"]');
  assert.deepEqual([v.calls.length, v.$$("[data-option]").length], [1, 0]);
  v.put(washer("running", { since: iso(0) }));
  assert.deepEqual([v.note(), v.roles(), v.off()], ["", ["pause"], false]);
  hold(v.act("pause")); await settle(); tick(28000);
  assert.equal(v.off(), true);
  tick(2000);
  assert.deepEqual([v.note(), v.off(), v.calls.length], ["Urządzenie nie potwierdziło polecenia. Sprawdź na miejscu, co robi.", false, 2]);
  tick(3600000); await settle();
  assert.equal(v.calls.length, 2);
  hold(v.act("pause")); await settle();
  assert.equal(v.calls.length, 3, "a person may try again");
});

test("the success of the call confirms nothing; a late state does", async () => {
  const v = open();
  hold(v.act("start")); await settle(); tick(31000);
  assert.match(v.note(), /nie potwierdziło/);
  v.put(washer("running"));
  assert.equal(v.note(), "");
});

test("a state that is no answer keeps the buttons waiting", async () => {
  const v = open(washer("delayed"));
  hold(v.act("pause")); await settle();
  v.put(washer("running"));
  assert.deepEqual([v.off(), v.roles()], [true, ["pause"]], "the delay ended by itself, the pause is still on its way");
  hold(v.act("pause"));
  v.put(washer("offline")); v.put(washer("running"));
  hold(v.act("pause"));
  assert.equal(v.calls.length, 1);
  v.put(washer("paused"));
  assert.deepEqual([v.off(), v.roles(), v.note()], [false, ["resume", "stop"], ""]);
});

test("closing, reopening and leaving the page neither forget the command nor send it again", async () => {
  const v = open();
  hold(v.act("start")); await settle();
  v.close();
  assert.equal(v.$(".aps"), null);
  v.openSheet();
  assert.deepEqual([v.off(), v.note()], [true, "Wysłano. Czekamy na odpowiedź urządzenia."]);
  hold(v.act("start"));
  v.put({ "input_text.r_page": st("home") }); v.put({ "input_text.r_page": st("appliances") });
  v.openSheet(); hold(v.act("start"));
  assert.deepEqual([v.off(), v.calls.length], [true, 1]);
  v.close(); tick(30000); v.openSheet();
  assert.deepEqual([v.off(), /nie potwierdziło/.test(v.note()), v.calls.length], [false, true, 1]);
  v.close(); v.openSheet();
  assert.equal(v.note(), "", "said once");
});

test("a command confirmed while the sheet was closed is over", async () => {
  const v = open();
  hold(v.act("start")); await settle(); v.close();
  v.put(washer("running")); v.openSheet();
  assert.deepEqual([v.note(), v.off(), v.roles()], ["", false, ["pause"]]);
});

test("an answer that came and went while the sheet was closed counts", async () => {
  for (const wait of [1000, 31000]) {
    forgetCommands();
    const v = open();
    hold(v.act("start")); await settle(); v.close(); tick(wait);
    v.put(washer("running")); v.put(washer("ready")); v.openSheet();
    assert.deepEqual([v.note(), v.off(), v.roles()], ["", false, ["start"]], `${wait} ms`);
  }
  // On another page too.
  forgetCommands();
  const v = open();
  hold(v.act("start")); await settle(); v.put({ "input_text.r_page": st("home") });
  v.put(washer("running")); v.put(washer("ready")); v.put({ "input_text.r_page": st("appliances") }); v.openSheet();
  assert.deepEqual([v.note(), v.off()], ["", false]);
});

test("not confirmed is forgotten once the machine does something else, or after ten minutes", async () => {
  const lost = async () => { forgetCommands(); const v = open(); hold(v.act("start")); await settle(); v.close(); tick(31000); return v; };
  const v = await lost();
  v.put(washer("off")); v.put(washer("ready")); v.openSheet();
  assert.equal(v.note(), "", "no answer to Start, yet news since");
  const w = await lost();
  w.put(washer("offline")); w.put(washer("ready")); w.openSheet();
  assert.match(w.note(), /nie potwierdziło/, "a lost contact is no news");
  tick(8 * 60000);
  assert.match(w.note(), /nie potwierdziło/);
  tick(2 * 60000);
  assert.equal(w.note(), "");
});

test("a second machine has its own command", async () => {
  const v = open({ ...washer(), ...washer("ready", { order: 1 }, "washer_2") });
  hold(v.act("start")); await settle(); v.close();
  v.$('.apc[data-machine="washer_2"]').click(); tick(500);
  assert.deepEqual([v.off(), v.note()], [false, ""]);
});

test("an error of Home Assistant is shown", async () => {
  const v = open(washer(), { answer: () => Promise.reject(new Error("Remote <b>control</b> refused")) });
  hold(v.act("start")); await settle();
  assert.deepEqual([v.note(), v.off(), v.calls.length], ["Home Assistant zgłasza błąd: Remote <b>control</b> refused", false, 1]);
  assert.equal(v.$(".aps-note b"), null);
  const w = open(washer("paused"), { answer: () => { throw new Error("no"); } });
  forgetCommands(); hold(w.act("resume")); await settle();
  assert.equal(w.note(), "Home Assistant zgłasza błąd: no");
});

test("a connection lost while the command is on its way proves nothing: the buttons wait", async () => {
  for (const e of [3, { code: 3, message: "Connection lost" }, { error: { code: 3 } }]) {
    forgetCommands();
    const v = open(washer(), { answer: () => Promise.reject(e) });
    hold(v.act("start")); await settle();
    assert.deepEqual([v.off(), v.note()], [true, "Wysłano. Czekamy na odpowiedź urządzenia."]);
  }
});

test("an error that comes after a newer command is not that one's", async () => {
  const fail = [], v = open(washer(), { answer: () => new Promise((_, no) => fail.push(no)) });
  hold(v.act("start")); await settle(); tick(30000);
  hold(v.act("start")); await settle();
  fail[0](new Error("old")); await settle();
  assert.deepEqual([v.off(), v.calls.length], [true, 2]);
});

test("a state that changed during the hold sends nothing", async () => {
  const v = open(), el = v.act("start");
  down(el); tick(700); v.put(washer("running")); tick(300); lift(el); await settle(); tick(2000);
  assert.deepEqual([v.calls, v.note(), v.roles()], [[], "Stan urządzenia właśnie się zmienił, więc nic nie zostało wysłane.", ["pause"]]);
  // Also from one state with Pause to another.
  const w = open(washer("delayed"));
  down(w.act("pause")); tick(700); w.put(washer("running")); tick(1000);
  assert.deepEqual([w.calls, w.note()], [[], "Stan urządzenia właśnie się zmienił, więc nic nie zostało wysłane."]);
});

test("judged by Home Assistant at the second, not by what is drawn", async () => {
  const gone = [
    [(v) => { v.app._hass = { ...v.app._hass, states: { ...v.app._hass.states, ...washer("paused") } }; }, "Stan urządzenia właśnie się zmienił, więc nic nie zostało wysłane."],
    [(v) => { v.app._hass = { ...v.app._hass, states: { ...v.app._hass.states, "sensor.appliances_washer": st("unavailable") } }; }, "Urządzenie nie ma teraz połączenia, więc nic nie zostało wysłane."],
    [(v) => { v.app._hass = { ...v.app._hass, states: { ...v.app._hass.states, ...washer("ready", { contact: false }) } }; }, "Urządzenie nie ma teraz połączenia, więc nic nie zostało wysłane."],
    [(v) => { v.app._hass = { ...v.app._hass, states: { ...v.app._hass.states, ...washer("ready", { remote: false }) } }; }, "Urządzenie nie zgłasza włączonego zdalnego sterowania, więc nic nie zostało wysłane."],
    [(v) => v.put({ "button.w_start": st("unavailable") }), "Ta funkcja urządzenia jest teraz niedostępna, więc nic nie zostało wysłane."],
    [(v) => v.put({ "button.w_start": undefined }), "Ta funkcja urządzenia jest teraz niedostępna, więc nic nie zostało wysłane."],
    [(v) => v.put({}, { connected: false }), "Brak połączenia z Home Assistant, więc nic nie zostało wysłane."],
    [(v) => { v.app._hass.connection.connected = false; }, "Brak połączenia z Home Assistant, więc nic nie zostało wysłane."],
  ];
  for (const [change, says] of gone) {
    const v = open(), el = v.act("start");
    down(el); tick(900); change(v); tick(100); lift(el); await settle();
    assert.deepEqual([v.calls, v.note(), v.off()], [[], says, false]);
  }
});

test("a machine that loses its contact has a sentence in place of its buttons", () => {
  const v = open(washer("running", { contact: false }));
  assert.deepEqual([v.roles(), v.help()], [[], "Sprawdź, czy urządzenie ma prąd i połączenie z siecią."]);
  v.put(washer("done", { contact: false }));
  assert.equal(v.help(), "Otwórz drzwi i wyjmij zawartość.", "the load waits either way");
});

const CHANGED = "Ustawienia właśnie się zmieniły, więc nic nie zostało wysłane.";
test("a setting that changes during the hold on Start sends nothing, also when it changes back or is not drawn yet", async () => {
  const other = { "select.w_program": "eco", "select.w_temperature": "30", "sensor.w_spin": "800", "number.w_delay": "2" };
  for (const [id, value] of Object.entries(other)) for (const how of ["drawn", "back", "fresh"]) {
    const v = open(), el = v.act("start"), next = { [id]: st(value, PARTS[id].attributes) };
    down(el); tick(700);
    if (how === "fresh") v.app._hass = { ...v.app._hass, states: { ...v.app._hass.states, ...next } }; else v.put(next);
    if (how === "back") v.put({ [id]: PARTS[id] });
    tick(400); lift(el); await settle(); tick(500);
    assert.deepEqual([v.calls, v.note(), v.act("start") === el], [[], CHANGED, true], `${id} ${how}`);
    if (how !== "fresh") { hold(v.act("start")); await settle(); assert.deepEqual(v.calls, [press("button.w_start")], "a new hold means what is there now"); forgetCommands(); }
  }
});

test("a setting that changes does not disturb Pause", async () => {
  const v = open(washer("running"));
  down(v.act("pause")); tick(500); v.put({ "sensor.w_spin": st("800") }); tick(600); await settle();
  assert.deepEqual(v.calls, [press("button.w_pause")]);
});

test("closing the sheet or leaving the page during the hold sends nothing", () => {
  for (const leave of [(v) => v.close(), (v) => v.put({ "input_text.r_page": st("home") }), (v) => v.put({ "input_select.r_ui": st("ambient") }), (v) => v.app.remove()]) {
    const v = open();
    down(v.act("start")); tick(900); leave(v); tick(5000);
    assert.deepEqual(v.calls, []);
  }
});

test("an option needs two taps and is sent once", async () => {
  const v = open();
  assert.equal(v.$$("[data-option]").length, 0);
  v.tap('[data-role="program"]');
  assert.deepEqual([v.$$("[data-option]").map((o) => [o.textContent, o.getAttribute("aria-pressed")]), v.calls], [[["Bawełna", "true"], ["Eko", "false"], ["Wełna", "false"]], []]);
  // The second tap of a double tap lands on what has just appeared.
  v.tap('[data-option="eco"]');
  assert.deepEqual(v.calls, []);
  tick(500);
  const eco = v.tap('[data-option="eco"]'); eco.click(); await settle();
  assert.deepEqual([v.calls, v.$$("[data-option]").length, v.off()], [[["select.select_option", { entity_id: "select.w_program", option: "eco" }]], 0, true]);
  hold(v.act("start"));
  assert.equal(v.calls.length, 1, "nothing starts while the program is on its way");
  v.put({ "select.w_program": st("eco", PARTS["select.w_program"].attributes) });
  assert.deepEqual([v.off(), v.note(), v.rows()[0]], [false, "", ["Program", "Eko"]]);
  // The one already chosen closes the list.
  tick(500); v.tap('[data-role="program"]'); tick(500); v.tap('[data-option="eco"]');
  assert.deepEqual([v.calls.length, v.$$("[data-option]").length], [1, 0]);
});

test("a list whose options change, or whose machine starts, closes", () => {
  const v = open();
  v.tap('[data-role="program"]'); v.put({ "select.w_program": st("cotton", { options: ["cotton", "quick", "wool"] }) });
  assert.equal(v.$$("[data-option]").length, 0);
  tick(500); v.tap('[data-role="program"]'); tick(500);
  const wool = v.$('[data-option="wool"]');
  v.put(washer("running")); wool.click();
  assert.deepEqual([v.$$("[data-option]").length, v.calls], [0, []]);
});

test("a setting is judged at the tap too", async () => {
  const v = open();
  v.tap('[data-role="program"]'); tick(500);
  v.app._hass = { ...v.app._hass, states: { ...v.app._hass.states, ...washer("running") } };
  v.tap('[data-option="eco"]'); await settle();
  assert.deepEqual([v.calls, v.note()], [[], "Stan urządzenia właśnie się zmienił, więc nic nie zostało wysłane."]);
});

test("the delay steps by the entity's step and shows the start's time; no delay entity, no row", async () => {
  const v = open(), delay = () => plain(v.$(".aps-delay .now")?.textContent);
  assert.deepEqual(v.rows()[3], ["Opóźnienie", "bez opóźnienia"]);
  v.tap('[data-role="delay"]'); tick(500);
  v.tap('[data-step="-1"]');
  assert.equal(delay(), "bez opóźnienia", "not below the least");
  for (let i = 0; i < 5; i++) v.tap('[data-step="1"]');
  assert.equal(delay(), "Start za 2 h 30 min (17:00)");
  v.tap('[data-step="-1"]');
  assert.deepEqual([delay(), v.calls], ["Start za 2 h (16:30)", []]);
  tick(60000 * 5);
  assert.equal(delay(), "Start za 2 h (16:35)", "counted from now");
  v.tap("[data-set]"); await settle();
  assert.deepEqual([v.calls, v.off()], [[["number.set_value", { entity_id: "number.w_delay", value: 2 }]], true]);
  v.put({ "number.w_delay": st("2.0", PARTS["number.w_delay"].attributes) });
  assert.deepEqual([v.off(), v.rows()[3]], [false, ["Opóźnienie", "Start za 2 h (16:35)"]]);
  const { delay: _, ...without } = SETTINGS;
  v.put(washer("ready", { controls: { ...without, ...BUTTONS } }));
  assert.equal(v.$('[data-role="delay"]'), null);
});

test("a delay chosen but not set does not start the machine at once", async () => {
  const v = open();
  v.tap('[data-role="delay"]'); tick(500); v.tap('[data-step="1"]');
  hold(v.act("start")); await settle();
  assert.deepEqual([v.calls, v.note()], [[], "Opóźnienie nie jest jeszcze ustawione. Naciśnij Ustaw albo zamknij ten wiersz, a potem uruchom."]);
  v.tap('[data-role="delay"]'); hold(v.act("start")); await settle();
  assert.deepEqual(v.calls, [press("button.w_start")]);
});

const DRAFT = "Opóźnienie nie jest jeszcze ustawione. Naciśnij Ustaw albo zamknij ten wiersz, a potem uruchom.";
test("a chosen delay stays until it is set or its own row is closed", async () => {
  const v = open(), now = () => plain(v.$(".aps-delay .now")?.textContent), away = { "number.w_delay": st("unavailable") }, back = { "number.w_delay": PARTS["number.w_delay"] };
  v.tap('[data-role="delay"]'); tick(500); for (let i = 0; i < 4; i++) v.tap('[data-step="1"]');
  // Another row does not close it.
  v.tap('[data-role="program"]'); tick(500);
  assert.deepEqual([now(), v.$$("[data-option]").length], ["Start za 2 h (16:30)", 3]);
  hold(v.act("start"));
  assert.deepEqual([v.calls, v.note()], [[], DRAFT]);
  // The entity blinks.
  down(v.act("start")); tick(500); v.put(away); tick(1000); lift(v.act("start"));
  assert.deepEqual([v.calls, v.note(), now()], [[], CHANGED, ""]);
  hold(v.act("start"));
  assert.deepEqual([v.calls, v.note()], [[], "Wybranego opóźnienia nie da się teraz ustawić, więc nic nie zostało wysłane. Aby uruchomić bez niego, zamknij to okno i otwórz je ponownie."]);
  v.put(back); tick(500);
  assert.equal(now(), "Start za 2 h (16:30)");
  // So does the machine.
  v.put(washer("ready", { contact: false })); v.put(washer("offline")); v.put(washer()); tick(500);
  assert.equal(now(), "Start za 2 h (16:30)");
  // Closed on purpose.
  v.tap('[data-role="delay"]'); hold(v.act("start")); await settle();
  assert.deepEqual(v.calls, [press("button.w_start")]);
});

test("when the delay is taken over the focus goes to its row", async () => {
  const v = open(), focus = () => v.root.activeElement, taken = { "number.w_delay": st("0.5", PARTS["number.w_delay"].attributes) };
  v.tap('[data-role="delay"]'); tick(500); v.tap('[data-step="1"]'); v.$("[data-set]").focus(); v.tap("[data-set]"); await settle();
  v.put(taken);
  assert.deepEqual([v.$(".aps-delay"), focus()?.dataset.role], [null, "delay"]);
  // Not when it is elsewhere, and the dialog has it when the row is no button any more.
  v.put({ "number.w_delay": PARTS["number.w_delay"] }); tick(500);
  v.tap('[data-role="delay"]'); tick(500); v.tap('[data-step="1"]'); v.tap("[data-set]"); await settle(); v.act("start").focus();
  v.put(taken);
  assert.equal(focus()?.dataset.act, "start");
  tick(500); v.tap('[data-role="delay"]'); tick(500); v.$('[data-step="1"]').focus(); v.put(washer("running"));
  assert.ok(focus()?.classList.contains("card"));
});

test("a delay that was sent but not taken over still keeps Start from beginning at once", async () => {
  const v = open(washer(), { answer: (d) => (d === "number" ? Promise.reject(new Error("no")) : Promise.resolve()) });
  v.tap('[data-role="delay"]'); tick(500); v.tap('[data-step="1"]'); v.tap("[data-set]"); await settle();
  assert.match(v.note(), /błąd: no/);
  hold(v.act("start")); await settle();
  assert.deepEqual([v.calls.length, v.note()], [1, DRAFT]);
  v.put({ "number.w_delay": st("0.5", PARTS["number.w_delay"].attributes) });
  assert.equal(v.$(".aps-delay"), null, "there it is");
  hold(v.act("start")); await settle();
  assert.equal(v.calls.length, 2);
});

test("a chosen delay the entity no longer allows is gone, and the hold with it", () => {
  for (const attributes of [{ min: 0, max: 1, step: 0.5, unit_of_measurement: "h" }, { min: 0, max: 90, step: 30, unit_of_measurement: "min" }]) {
    const v = open();
    v.tap('[data-role="delay"]'); tick(500); for (let i = 0; i < 4; i++) v.tap('[data-step="1"]');
    down(v.act("start")); tick(500); v.put({ "number.w_delay": st("0", attributes) }); tick(1000); lift(v.act("start"));
    assert.deepEqual([v.calls, v.note(), v.$(".aps-delay")], [[], CHANGED, null]);
  }
});

test("a select without a value yet is shown empty and can be set", async () => {
  const v = open({ ...washer(), "select.w_program": st("unknown", PARTS["select.w_program"].attributes), "select.w_temperature": st("unknown") });
  assert.deepEqual(v.rows()[0], ["Program", ""]);
  assert.equal(v.$('[data-role="temperature"]'), null, "without options there is nothing to choose");
  v.tap('[data-role="program"]'); tick(500);
  assert.deepEqual(v.$$("[data-option]").map((o) => o.getAttribute("aria-pressed")), ["false", "false", "false"]);
  v.tap('[data-option="eco"]'); await settle();
  assert.deepEqual(v.calls, [["select.select_option", { entity_id: "select.w_program", option: "eco" }]]);
  v.put(washer("running"));
  assert.deepEqual(v.rows()[0], ["Program", "—"], "every setting stays in sight");
});

test("the delay is sent in the entity's own unit and within its limits", async () => {
  for (const [attributes, taps, value, words] of [
    [{ min: 0, max: 86400, step: 1800, unit_of_measurement: "s" }, 3, 5400, "Start za 1 h 30 min (16:00)"],
    [{ min: 0, max: 90, step: 30, unit_of_measurement: "min" }, 9, 90, "Start za 1 h 30 min (16:00)"],
    [{ min: 0, max: 86400, step: 1, unit_of_measurement: "s" }, 2, 1800, "Start za 30 min (15:00)"],
  ]) {
    forgetCommands();
    const v = open({ ...washer(), "number.w_delay": st("0", attributes) });
    v.tap('[data-role="delay"]'); tick(500);
    for (let i = 0; i < taps; i++) v.tap('[data-step="1"]');
    assert.equal(plain(v.$(".aps-delay .now").textContent), words);
    v.tap("[data-set]"); await settle();
    assert.deepEqual(v.calls, [["number.set_value", { entity_id: "number.w_delay", value }]]);
  }
  const v = open({ ...washer(), "number.w_delay": st("5", { min: 0, max: 9, step: 1, unit_of_measurement: "cups" }) });
  assert.equal(v.$('[data-role="delay"]'), null, "a unit nobody knows is not guessed");
});

test("a machine known by its power has no controls", () => {
  const v = open(washer("running", { kind: "dishwasher", remote: null, controls: {}, readings: { power: "sensor.w_power" }, since: iso(-42) }));
  assert.deepEqual([v.$$(".aps button").length, v.help(), v.rows()], [0, "", [["Pobór mocy", "2041,5 W"]]]);
});

test("readings are listed with Home Assistant's own value and unit; an unavailable one is left out", () => {
  const v = open(washer("running"));
  assert.deepEqual(v.rows(), [["Program", "Bawełna"], ["Temperatura", "40"], ["Wirowanie", "1200 rpm"], ["Pobór mocy", "2041,5 W"], ["Zużycie energii", "0,8 kWh"]]);
  v.put({ "sensor.w_humidity": st("51", { unit_of_measurement: "%" }), "sensor.w_power": st("12", { unit_of_measurement: "W" }) });
  assert.deepEqual(v.rows().slice(3), [["Pobór mocy", "12 W"], ["Zużycie energii", "0,8 kWh"], ["Wilgotność", "51 %"]]);
});

test("the time left goes down by itself and no timer outlives the sheet", () => {
  const v = open(washer("running", { since: iso(-20), ends: iso(24), phase: "rinse" }));
  assert.equal(plain(v.$(".dv-line").textContent), "Płukanie · 24 min · koniec 14:54 · od 14:10");
  tick(60000);
  assert.match(plain(v.$(".dv-line").textContent), /· 23 min ·/);
});

test("the keyboard does it all; Escape closes and the focus returns to the card", async () => {
  const v = open(washer(), { sheet: null }), key = (el, type, k, o = {}) => el.dispatchEvent(new window.KeyboardEvent(type, { key: k, bubbles: true, composed: true, cancelable: true, ...o }));
  v.card().focus(); v.openSheet();
  const card = v.$(".sheet .card");
  assert.deepEqual([v.root.activeElement === card, card.getAttribute("aria-label")], [true, "Pralka"]);
  // Tab stays inside.
  const all = [...card.querySelectorAll("button")];
  all.at(-1).focus(); key(all.at(-1), "keydown", "Tab");
  assert.equal(v.root.activeElement === all[0], true);
  key(all[0], "keydown", "Tab", { shiftKey: true });
  assert.equal(v.root.activeElement === all.at(-1), true);
  v.act("start").focus(); key(v.act("start"), "keydown", "Enter"); tick(1000); key(v.act("start"), "keyup", "Enter"); await settle();
  assert.deepEqual([v.calls, v.root.activeElement === v.act("start")], [[press("button.w_start")], true]);
  v.put(washer("running"));
  assert.equal(v.root.activeElement === card, true, "the button is gone, the focus stays in the sheet");
  key(card, "keydown", "Escape");
  assert.deepEqual([v.$(".aps"), v.root.activeElement === v.card()], [null, true]);
});

test("the words are there in all three languages", () => {
  for (const lang of ["en", "de", "pl"]) {
    const v = open(washer("paused"), { lang });
    assert.doesNotMatch(v.$(".aps-now").textContent + v.$(".aps-rows").textContent + v.$(".dv-line").textContent + v.$(".sh").textContent, /ng\.|\{/);
    for (const s of ["off", "done", "error", "offline"]) { v.put(washer(s)); assert.ok(v.help() && !/ng\.|\{/.test(v.help())); }
    for (const kind of ["washer", "dryer", "washer_dryer", "dishwasher"]) { v.put(washer("ready", { kind, remote: false })); assert.ok(v.help() && !/ng\.|\{/.test(v.help()), kind); }
  }
});

// ---- A screen that only shows

const STATES = ["ready", "delayed", "running", "paused", "off", "done", "error", "offline"];
const SHOWN = { id: "wall", appliance_control: false };
const orders = (state) => [...Object.keys(BUTTONS).map((role) => ({ role, state })), { role: "program", state, setting: true, option: "eco" },
  { role: "temperature", state, setting: true, option: "30" }, { role: "delay", state, setting: true, value: 2 }].map((o) => ({ entity: "sensor.appliances_washer", ...o }));

test("appliance_control false: no state and no control sends anything, and the sheet offers none", async () => {
  for (const state of STATES) for (const remote of [true, false, null]) {
    const v = open(washer(state, { remote, contact: state !== "offline" }), { screen: SHOWN });
    assert.equal(v.$$(".aps button").length, 0, `${state} ${remote}`);
    assert.doesNotMatch(v.help(), /zdaln/, state);
    v.$$(".aps *").forEach((el) => { hold(el, 20); el.click(); });
    for (const o of orders(state)) assert.equal(send(v.app._ctxNow, o), "locked", `${state} ${o.role}`);
    tick(2000); await settle();
    assert.deepEqual(v.calls, [], state);
  }
});

test("a screen that only shows still tells program, temperature, delay and readings, in the home's words", () => {
  const rows = (screen) => open(washer("ready"), { screen }).rows(), seen = rows(SHOWN);
  assert.deepEqual(seen, rows(CONFIG.screen));
  assert.deepEqual(seen.slice(0, 2), [["Program", "Bawełna"], ["Temperatura", "40"]]);
  assert.ok(seen.some(([k]) => k === "Opóźnienie") && seen.some(([k]) => k === "Pobór mocy"));
});

test("control is on without the key or with true; with anything else, or a screen nobody knows, nothing is sent", () => {
  const v = open(), order = orders("ready").find((o) => o.role === "start"), ctx = v.app._ctxNow;
  const why = (config) => refusal({ ...ctx, config }, order), withKey = (k) => why({ ...CONFIG, screen: { id: "wall", appliance_control: k } });
  assert.deepEqual([why(CONFIG), withKey(undefined), withKey(true)], [null, null, null]);
  for (const k of [false, null, "false", "true", 0, 1]) assert.equal(withKey(k), "locked", String(k));
  for (const config of [undefined, null, {}, { ...CONFIG, screen: null }]) assert.equal(why(config), "locked");
  assert.equal(refusal({ ...ctx, config: { ...CONFIG, screen: SHOWN }, latest: () => null }, order), "locked", "asked first");
});

test("no sentence says that remote control is off where that is not known", () => {
  for (const lang of ["en", "de", "pl"]) {
    const v = open(washer("ready"), { lang }), said = v.app._ctxNow.t("ng.appliances.sheet.refused.remote");
    assert.doesNotMatch(said, /is off|ausgeschaltet|wyłączone/);
    for (const why of ["remote", "locked"]) assert.doesNotMatch(v.app._ctxNow.t(`ng.appliances.sheet.refused.${why}`), /ng\./);
    // Out of reach the remote control is unknown and comes as false: the connection is what matters.
    v.put(washer("ready", { remote: false, contact: false }));
    assert.equal(v.help(), v.app._ctxNow.t("ng.appliances.sheet.help.offline"));
    v.put(washer("offline", { remote: false, contact: false }));
    assert.equal(v.help(), v.app._ctxNow.t("ng.appliances.sheet.help.offline"));
  }
});

test("an id of digits opens the sheet of its machine", () => {
  const v = open(washer("ready", { id: 7 }, "7"), { sheet: null });
  v.tap('[data-machine="7"]'); tick(500);
  assert.deepEqual([v.$(".aps").dataset.state, v.roles()], ["ready", ["start"]]);
});

// ---- The list behind the number, and the way back to a machine that is a tile or a name

const room = (n, state = () => "ready") => Object.assign({}, ...Array.from({ length: n }, (_, i) => washer(state(i), { label: `Nr ${i}`, order: i, controls: {}, readings: {} }, `x${i}`)));

test("the number opens the list of those it counts, each with its state; a row opens the machine's sheet", () => {
  const v = open(room(16, (i) => (i ? (i === 15 ? "offline" : "off") : "running")), { sheet: null });
  v.tap("[data-more]");
  assert.deepEqual([v.$(".sheet").dataset.sheet, v.$(".sheet .sh b").textContent], ["appliances.more", "5 nie pracuje"]);
  const rows = () => v.$$(".sheet .apm").map((b) => [b.querySelector("b").textContent, b.querySelector("span").textContent]);
  assert.deepEqual(rows(), [["Nr 11", "Wyłączone"], ["Nr 12", "Wyłączone"], ["Nr 13", "Wyłączone"], ["Nr 14", "Wyłączone"], ["Nr 15", "Brak połączenia"]]);
  // One that starts stays where it is, under the finger, and says so.
  v.put(washer("running", { label: "Nr 12", order: 12, controls: {}, readings: {}, ends: iso(24) }, "x12"));
  assert.deepEqual([rows()[1].map(plain), rows().length], [["Nr 12", "24 min"], 5]);
  v.tap('.apm[data-row="x13"]');
  assert.equal(v.$(".sheet").dataset.sheet, "appliances.more", "the second tap of a double one");
  tick(500); v.tap('.apm[data-row="x13"]');
  assert.deepEqual([v.$(".sheet").dataset.sheet, v.$(".sheet .sh b").textContent], ["appliance.x13", "Nr 13"]);
  v.close();
  assert.ok(v.root.activeElement?.hasAttribute("data-more"), "it is counted: the focus goes to the number");
  assert.deepEqual(v.calls, []);
});

test("the list keeps the keyboard; Escape closes it and leads back to the number", () => {
  const v = open(room(20, (i) => (i ? "ready" : "running")), { sheet: null });
  v.$("[data-more]").focus(); v.tap("[data-more]");
  assert.ok(v.root.activeElement.classList.contains("card"));
  v.root.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
  assert.equal(v.root.activeElement.dataset.row, "x19");
  v.root.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.deepEqual([v.$(".sheet").classList.contains("on"), v.root.activeElement.hasAttribute("data-more")], [false, true]);
});

test("closing a sheet leads back to a tile, to a name, and to a machine that has moved meanwhile", () => {
  for (const [n, id] of [[6, "x3"], [9, "x3"]]) {
    const v = open(room(n), { sheet: null });
    v.tap(`[data-machine="${id}"]`); tick(500);
    assert.equal(v.$(".sheet").dataset.sheet, `appliance.${id}`);
    v.put(washer("running", { label: "Nr 3", order: 3, controls: {}, readings: {} }, id));
    v.close();
    assert.equal(v.root.activeElement?.dataset.machine, id);
  }
});
