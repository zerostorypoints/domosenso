// The appliances in Ambient (SPEC-101): a screen per space, the three modes, the takeover beside the music's.
// Nothing is switched from here, and nothing runs on when a screen leaves.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { demoStates, ROOMS, LIMITS, NOW } from "../widgets/testing/demo.mjs";
import { registerPage, clearPages, pageOf } from "../shell/pages.js";
import { stepsOf } from "./ambient.js";
import { applianceClaims } from "./ambient-appliances.js";
import { makeContext } from "../core/context.js";
import { mountHome } from "./appliances-home.js";
import "../ramka-app.js";

const REAL = Object.fromEntries(["ambient", "music", "ambient-music", "appliances", "ambient-appliances"].map((id) => [id, pageOf(id)]));
const helpers = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl",
  back: "input_select.r_back", approach: "input_select.r_ap", rotate: "input_boolean.r_rot",
  rotation: "input_text.r_rots", hidden: "input_text.r_hid", theme: "input_select.r_theme", font: "input_select.r_font",
  appliances_mode: "input_select.r_apl_mode", appliances_motion: "input_select.r_apl_motion" };
const CONFIG = {
  prefix: "r", lang: "pl", screen: { id: "wall", label: "Wall", placement: "far", room: "living", tablet: true },
  helpers, attention: "sensor.r_attention", weather: "weather.home", rooms: ROOMS, air_limits: LIMITS, appliances_page: true,
  media: { player: "media_player.living", label: "Speaker", hifisync: { enabled: false, listeners: null } }, reload: "input_button.r_reload",
};
const EMPTY = { ...CONFIG, rooms: [], air_limits: null };

const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z" });
const MIN = 60000, ago = (min) => new Date(NOW.getTime() - min * MIN).toISOString();
const ORDER = ["washer", "dryer", "washer_2", "dryer_2", "dishwasher"];
const m = (id, state, over = {}) => ({ [`sensor.appliances_${id}`]: st(state, { component: "appliances", id, kind: id.replace(/_\d$/, ""), order: ORDER.indexOf(id), contact: true, controls: {}, ...over }) });
const bath = { area: "bathroom", area_name: "Łazienka" }, kitchen = { area: "kitchen", area_name: "Kuchnia" };
const RUN = { since: ago(60), ends: ago(-24), phase: "rinse" };
const washer = (state = "running", o = {}) => m("washer", state, { ...bath, ...(state === "running" ? RUN : {}), ...o });
const dryer = (state = "ready", o = {}) => m("dryer", state, { ...bath, ...o });
const dishes = (state = "ready", o = {}) => m("dishwasher", state, { ...kitchen, ...(state === "running" ? { since: ago(30) } : {}), ...o });

function hassOf({ mode = "list", motion = "full", rotate = "off", rotation = "overview,climate", playing = false, over = {} } = {}) {
  const calls = [];
  const states = {
    ...demoStates(),
    "input_select.r_ui": st("ambient"), "input_text.r_page": st("home"), "input_select.r_pl": st("far"),
    "input_select.r_back": st("60"), "input_select.r_ap": st("home"), "input_boolean.r_rot": st(rotate),
    "input_text.r_rots": st(rotation), "input_text.r_hid": st(""), "input_select.r_theme": st("dark"), "input_select.r_font": st("geist"),
    "input_select.r_apl_mode": st(mode), "input_select.r_apl_motion": st(motion), "input_select.r_mode": st("ambient"),
    "sensor.r_attention": st(0, { items: [] }), "binary_sensor.r_media_playing": st(playing ? "on" : "off"),
    "input_select.r_music_mode": st("takeover"), "input_boolean.r_page_music": st("on"), ...over,
  };
  states["media_player.living"] = st(playing ? "playing" : "paused", states["media_player.living"].attributes);
  return { language: "pl", states, calls, callService: (d, s, data) => calls.push([`${d}.${s}`, data.entity_id, data.option ?? data.value]),
    hassUrl: (p) => `http://ha.local${p}`, callWS: () => Promise.resolve({}),
    connection: { subscribeMessage: () => Promise.resolve(() => {}) } };
}
const put = (app, over) => { app.hass = { ...app.hass, states: { ...app.hass.states, ...over } }; };
const play = (app, on = true) => put(app, { "binary_sensor.r_media_playing": st(on ? "on" : "off"), "media_player.living": st(on ? "playing" : "paused", app.hass.states["media_player.living"].attributes) });

function stubPage(name) {
  registerPage(name, { title: () => name, sentence: () => "", mount: () => ({ entities: [], update() {} }) });
}
// What runs: the timers, the frames asked for and the observers, each counted until it ends.
const live = { timers: new Set(), frames: new Set(), observers: new Set(), listeners: 0 };
const saved = {};
beforeEach(() => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: NOW });
  for (const n of ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "ResizeObserver"]) saved[n] = globalThis[n];
  for (const s of [live.timers, live.frames, live.observers]) s.clear();
  live.listeners = 0;
  for (const [set, clear, once] of [["setTimeout", "clearTimeout", true], ["setInterval", "clearInterval", false]]) {
    globalThis[set] = (f, ms, ...a) => { const id = saved[set](() => { if (once) live.timers.delete(id); f(...a); }, ms); live.timers.add(id); return id; };
    globalThis[clear] = (id) => { live.timers.delete(id); saved[clear](id); };
  }
  let n = 0;
  globalThis.requestAnimationFrame = () => { live.frames.add(++n); return n; };
  globalThis.cancelAnimationFrame = (id) => live.frames.delete(id);
  globalThis.ResizeObserver = undefined;
  clearPages();
  for (const [id, page] of Object.entries(REAL)) if (page) registerPage(id, page);
  stubPage("home"); stubPage("ambient-climate"); stubPage("ambient-air");
  document.body.replaceChildren();
});
afterEach(() => { document.body.replaceChildren(); Object.assign(globalThis, saved); mock.timers.reset(); });

function appOf(hass, config = CONFIG) {
  const app = document.createElement("ramka-app");
  app.setConfig(config);
  document.body.append(app);
  app.hass = hass;
  return app;
}
const $ = (app, s) => app.shadowRoot.querySelector(s);
const stepOf = (app) => $(app, ".amb").dataset.step;
const title = (app) => $(app, ".top h1").textContent;
const card = (app, id) => $(app, `.aap [data-appliance="${id}"]`);
const cards = (app) => [...app.shadowRoot.querySelectorAll(".aap [data-appliance]")].map((c) => c.dataset.appliance);
const says = (app, id, s) => card(app, id).querySelector(s).textContent.replaceAll("\u00a0", " ");
const picture = (app, id) => card(app, id).querySelector(".pic").firstElementChild;
const up = (app) => app._onSwipe("up"), down = (app) => app._onSwipe("down");
const round = (app, n) => { const seen = [stepOf(app)]; for (let i = 1; i < n; i++) { mock.timers.tick(20000); seen.push(stepOf(app)); } return seen; };
const LAUNDRY = "appliances:bathroom", KITCHEN = "appliances:kitchen", ALL = "appliances";
const side = (app, dir = "left") => app._onSwipe(dir);
const roomsShown = (app) => [...new Set([...app.shadowRoot.querySelectorAll(".aph[data-far] [data-appliance]")].map((c) => c.querySelector(c.matches(".ast") ? ".rm" : ".do").textContent.split(" \u00b7 ").at(-1)))];

// ---- The three modes

test("list: a working machine changes nothing; `appliances` in the list is one screen", () => {
  const all = { ...washer(), ...dryer(), ...dishes() };
  const app = appOf(hassOf({ rotate: "on", over: all }));
  assert.deepEqual(round(app, 3), ["overview", "climate", "overview"]);
  put(app, { "input_text.r_rots": st("overview,appliances,climate") });
  assert.deepEqual(round(app, 5), ["overview", ALL, "climate", "overview", ALL]);
});

test("a screen is titled as its space on the page, machines without an Area too", () => {
  const app = appOf(hassOf({ rotation: "appliances", over: { ...washer(), ...dishes("ready", { area: 101, area_name: 101 }), ...m("dryer", "ready", { area: null }) } }));
  const seen = [];
  for (let i = 0; i < 5; i++) { seen.push([stepOf(app), title(app)]); side(app); }
  assert.deepEqual(seen, [[ALL, "Urządzenia"], [ALL, "Łazienka"], [ALL, "101"], [ALL, "Nieprzypisane"], [ALL, "Urządzenia"]]);
});

test("a device nothing tells the work of is on no Ambient screen", () => {
  const cooker = m("cooker", "no_data", { area: "hall", area_name: "Hol", contact: null });
  const app = appOf(hassOf({ rotation: "appliances", over: { ...washer(), ...dishes(), ...cooker } })), seen = [];
  for (let i = 0; i < 4; i++) { seen.push(title(app)); side(app); }
  assert.deepEqual(seen, ["Urządzenia", "Łazienka", "Kuchnia", "Urządzenia"]);
  assert.equal(stepOf(appOf(hassOf({ rotation: "appliances", over: cooker }))), "overview");
});
test("`appliances` in the list of a home without machines, or without the page, is no screen", () => {
  assert.equal(stepOf(appOf(hassOf({ rotation: "appliances" }))), "overview");
  const app = appOf(hassOf({ rotation: "appliances,climate", mode: "takeover", over: washer() }), { ...CONFIG, appliances_page: undefined });
  up(app);
  assert.equal(stepOf(app), "climate");
  up(app);
  assert.equal(stepOf(app), "climate", "nothing else is in the list");
});

test("active: a space joins the list while something in it is active and leaves it after", () => {
  const app = appOf(hassOf({ mode: "active", rotate: "on", over: { ...washer(), ...dishes() } }));
  assert.equal($(app, ".pager .pg-s").children.length, 3);
  assert.deepEqual(round(app, 4), ["overview", "climate", LAUNDRY, "overview"]);
  put(app, washer("ready"));
  assert.deepEqual(round(app, 3), ["overview", "climate", "overview"]);
  put(app, { ...washer("ready"), "input_text.r_rots": st("overview,climate,appliances"), ...dishes("running") });
  assert.deepEqual(round(app, 5), ["overview", "climate", ALL, "overview", "climate"], "all rooms are in the list already: once, not twice");
});

test("active: a load that is done leaves after 2 hours without any reading, also while it is on screen", () => {
  const app = appOf(hassOf({ mode: "active", over: dishes("done", { finished: ago(110) }) }));
  up(app);
  assert.equal(stepOf(app), KITCHEN);
  mock.timers.tick(10 * MIN + 1);
  assert.equal(stepOf(app), "overview");
});

test("active with the rotation off: one swipe away, also in the layout without room sensors", () => {
  const app = appOf(hassOf({ mode: "active", rotation: "overview", over: washer() }));
  mock.timers.tick(5 * MIN);
  assert.equal(stepOf(app), "overview");
  up(app);
  assert.equal(stepOf(app), LAUNDRY);
  const bare = appOf(hassOf({ mode: "active", over: washer() }), EMPTY);
  assert.equal($(bare, ".amb").dataset.layout, "empty");
  up(bare);
  assert.equal(stepOf(bare), LAUNDRY);
});

const SEEDED = "overview,climate,air,photos";
const walk = (app, n, go = up) => { const seen = [stepOf(app)]; for (let i = 1; i < n; i++) { go(app); seen.push(stepOf(app)); } return seen; };

test("active with the rotation off: the spaces stand right after the overview of the seeded list, in order", () => {
  stubPage("ambient-photos");
  const app = appOf(hassOf({ mode: "active", rotation: SEEDED, over: { ...washer(), ...dishes("running") } }));
  assert.deepEqual(walk(app, 7), ["overview", LAUNDRY, KITCHEN, "climate", "air", "photos", "overview"]);
  put(app, { "input_boolean.r_rot": st("on") });
  assert.deepEqual(round(app, 7), ["overview", "climate", "air", "photos", LAUNDRY, KITCHEN, "overview"], "turning, they stay at the end");
});

test("active with the rotation off: one swipe up from the first screen, whatever the list", () => {
  const first = (rotation, over = washer()) => walk(appOf(hassOf({ mode: "active", rotation, over })), 3);
  assert.deepEqual(first("climate,overview,air"), ["overview", LAUNDRY, "air"], "the overview stands in the middle");
  assert.deepEqual(first("climate,air"), ["overview", LAUNDRY, "climate"], "the overview is not in the list, but shows first");
  stubPage("ambient-energy"); stubPage("ambient-photos");
  assert.deepEqual(first("energy,photos"), ["energy", LAUNDRY, "photos"], "an overview without a card gives way to the first of the list");
  assert.deepEqual(first("overview,climate,appliances", { ...washer(), ...dishes() }), ["overview", LAUNDRY, "climate"], "the room that works comes first, all of them have their place in the list");
});

test("active with the rotation off: a space that comes and goes moves nobody; one that goes while on screen leads back", () => {
  const app = appOf(hassOf({ mode: "active", rotation: SEEDED, over: { ...washer("ready"), ...dishes() } }));
  up(app); up(app);
  assert.equal(stepOf(app), "air");
  const node = $(app, ".amb-step").firstElementChild;
  for (const over of [washer(), dishes("running"), washer("ready"), dishes()]) { put(app, over); assert.equal(stepOf(app), "air"); }
  assert.equal($(app, ".amb-step").firstElementChild, node, "not mounted again");
  put(app, { ...washer(), ...dishes("running") });
  down(app); down(app);
  assert.equal(stepOf(app), KITCHEN);
  put(app, { ...washer("ready"), ...dishes() });
  assert.equal(stepOf(app), "overview", "it does not stay on a screen nobody chose");
});

test("active with the rotation off: a first space that rests leads to the start screen, not round to the last", () => {
  for (const rotation of ["climate,air", "overview,climate,air"]) {
    const app = appOf(hassOf({ mode: "active", rotation, over: { ...washer(), ...dishes("running") } }));
    up(app);
    assert.equal(stepOf(app), LAUNDRY);
    put(app, washer("ready"));
    assert.equal(stepOf(app), "overview", rotation);
    up(app); up(app);
    assert.equal(stepOf(app), "climate", "past the space that still works");
    // Both at once, from the second.
    down(app);
    assert.equal(stepOf(app), KITCHEN);
    put(app, dishes());
    assert.equal(stepOf(app), "overview", rotation);
  }
  stubPage("ambient-energy"); stubPage("ambient-photos");
  const app = appOf(hassOf({ mode: "active", rotation: "energy,photos", over: washer() }));
  up(app);
  assert.equal(stepOf(app), LAUNDRY);
  put(app, washer("ready"));
  assert.equal(stepOf(app), "energy", "an overview without a card gives way to the first of the list");
});

test("active: an overview that is the only screen of the list, or the list's only one with cards, stays", () => {
  const app = appOf(hassOf({ mode: "active", rotate: "on", rotation: "overview", over: washer() }));
  assert.deepEqual(round(app, 3), ["overview", LAUNDRY, "overview"]);
  assert.ok($(app, ".amb-base [data-widget]"), "with its cards");
});

test("a list of the appliances alone shows them instead of a black overview", () => {
  const app = appOf(hassOf({ rotate: "on", rotation: "appliances", over: { ...washer("ready"), ...dishes() } }));
  assert.deepEqual(round(app, 3), [ALL, ALL, ALL]);
  assert.deepEqual(roomsShown(app), ["Łazienka", "Kuchnia"]);
});

test("without the input the steps are the list's, whatever the sensors say", () => {
  const ctx = { config: { ...CONFIG, appliances_page: undefined }, hass: { states: washer() }, settings: { rotation: ["overview"], appliances_mode: "active" }, state: () => ({}) };
  assert.deepEqual(stepsOf(ctx, "far"), ["overview"]);
});

// ---- The takeover

test("takeover: only the space where something is active stands in, and the rotation returns to the screen it left", () => {
  const app = appOf(hassOf({ mode: "takeover", rotate: "on", over: { ...washer("ready"), ...dryer(), ...dishes() } }));
  assert.deepEqual(round(app, 2), ["overview", "climate"]);
  put(app, washer());
  assert.deepEqual([stepOf(app), title(app), cards(app)], [LAUNDRY, "Łazienka", ["washer", "dryer"]]);
  assert.equal($(app, ".pager .pg-s"), null);
  mock.timers.tick(3 * MIN);
  assert.equal(stepOf(app), LAUNDRY);
  put(app, washer("ready"));
  assert.equal(stepOf(app), "climate");
});

test("two spaces that work alternate every 20 s, as with the music", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), ...dishes("running") } }));
  assert.deepEqual(round(app, 4), [LAUNDRY, KITCHEN, LAUNDRY, KITCHEN]);
  play(app);
  assert.deepEqual(round(app, 4), ["ambient-music", KITCHEN, LAUNDRY, "ambient-music"]);
  play(app, false);
  put(app, dishes());
  assert.deepEqual(round(app, 2), [LAUNDRY, LAUNDRY]);
});

for (const rotate of ["off", "on"]) test(`takeover with \`appliances\` in the list, rotation ${rotate}: a swipe leaves the space, up and down`, () => {
  const after = (rotation, go, over = washer()) => { const app = appOf(hassOf({ mode: "takeover", rotate, rotation, over })); assert.equal(stepOf(app), LAUNDRY); go(app); return stepOf(app); };
  assert.equal(after("overview,appliances,climate", up), "climate");
  assert.equal(after("overview,climate,appliances", down), "climate");
  assert.equal(after("overview,climate,appliances", up), "climate");
  assert.equal(after("overview,appliances,climate", down), "climate");
  assert.equal(after("overview,appliances", up), ALL, "an overview without a card is no screen");
  assert.equal(after("appliances", up), ALL, "nothing else is there");
  assert.equal(after("appliances", down), ALL);
});

test("takeover beside the list: the step sent away is still a step of the list", () => {
  const app = appOf(hassOf({ mode: "takeover", rotate: "on", rotation: "overview,appliances,climate", over: washer() }));
  up(app);
  assert.deepEqual(round(app, 4), ["climate", "overview", ALL, "climate"]);
});

const OFFLINE = { "sensor.appliances_washer": st("unavailable") };
test("a sensor that is away for a moment brings nothing back that was sent away; a new load does", () => {
  for (const other of [{}, dryer("running", { since: ago(20) })]) {
    const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), ...other } }));
    up(app);
    assert.equal(stepOf(app), "climate");
    put(app, OFFLINE);
    mock.timers.tick(MIN);
    assert.equal(stepOf(app), "climate");
    put(app, washer());
    assert.equal(stepOf(app), "climate");
    put(app, OFFLINE);
    put(app, washer("running", { since: ago(0) }));
    assert.equal(stepOf(app), LAUNDRY);
    app.remove();
  }
});

test("sensors that are gone altogether and come back with the same runs bring nothing back; a new run does", () => {
  const without = (app, ...ids) => { const states = { ...app.hass.states }; for (const id of ids) delete states[`sensor.appliances_${id}`]; app.hass = { ...app.hass, states }; };
  const second = dryer("running", { since: ago(20) });
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), ...second } }));
  up(app);
  assert.equal(stepOf(app), "climate");
  // One after the other, as Home Assistant takes them away and brings them back.
  without(app, "washer"); assert.equal(stepOf(app), "climate", "the first is gone");
  without(app, "dryer"); mock.timers.tick(MIN); assert.equal(stepOf(app), "climate");
  put(app, second); assert.equal(stepOf(app), "climate", "one is back");
  put(app, washer()); assert.equal(stepOf(app), "climate", "both are");
  // Gone while another one rests beside it.
  put(app, dryer("ready")); assert.equal(stepOf(app), LAUNDRY, "news"); up(app);
  const left = stepOf(app);
  assert.notEqual(left, LAUNDRY);
  without(app, "washer"); put(app, washer()); assert.equal(stepOf(app), left);
  without(app, "washer", "dryer");
  put(app, washer("running", { since: ago(0) })); assert.equal(stepOf(app), LAUNDRY, "another load");
});

test("what is remembered of sensors that are gone is bounded", () => {
  const config = { ...CONFIG }, of = (states) => applianceClaims({ config, hass: { states }, t: (k) => k, lang: "en" });
  for (let i = 0; i < 300; i++) of({ [`sensor.appliances_x${i}`]: st("running", { component: "appliances", id: `x${i}`, kind: "washer", area: `room_${i}`, since: ago(1) }) });
  assert.ok(of({}).length <= 40, String(of({}).length));
  assert.ok(of({}).every((c) => c.silent));
});

test("a machine that is offline for good does not silence the one beside it", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), ...dryer("running", { since: ago(20) }) } }));
  put(app, OFFLINE);
  up(app);
  assert.equal(stepOf(app), "climate");
  put(app, dryer("done", { since: ago(20), finished: ago(0) }));
  assert.equal(stepOf(app), LAUNDRY);
});

function hide(hidden) {
  Object.defineProperty(document, "visibilityState", { value: hidden ? "hidden" : "visible", configurable: true });
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}
test("a hidden page takes no turns; back again, the turn goes on where it was", () => {
  const app = appOf(hassOf({ mode: "takeover", playing: true, over: { ...washer(), ...dishes("done", { finished: ago(60) }) } }));
  try {
    assert.equal(stepOf(app), "ambient-music");
    mock.timers.tick(5000);
    hide(true);
    const node = $(app, ".amb-step").firstElementChild;
    mock.timers.tick(30 * MIN);
    assert.equal($(app, ".amb-step").firstElementChild, node);
    hide(false);
    mock.timers.tick(14999);
    assert.equal(stepOf(app), "ambient-music");
    mock.timers.tick(1);
    assert.equal(stepOf(app), LAUNDRY);
    mock.timers.tick(19999);
    assert.equal(stepOf(app), LAUNDRY);
    mock.timers.tick(1);
    assert.equal(stepOf(app), KITCHEN);
    hide(true);
    mock.timers.tick(40 * MIN);
    assert.notEqual(stepOf(app), KITCHEN, "its two hours were over in the dark");
  } finally { hide(false); delete document.visibilityState; delete document.hidden; }
});

test("a clock far behind the load's end: no wait is longer than an hour", () => {
  const set = globalThis.setTimeout, waits = [];
  globalThis.setTimeout = (f, ms, ...a) => { waits.push(ms); return set(f, ms, ...a); };
  for (const mode of ["active", "takeover"]) appOf(hassOf({ mode, over: dishes("done", { finished: ago(-60 * 24 * 60) }) }));
  assert.ok(waits.includes(3600e3));
  assert.equal(waits.filter((ms) => ms > 3600e3).length, 0, String(waits));
});

test("takeover works in the layout without room sensors", () => {
  const app = appOf(hassOf({ mode: "takeover", over: washer() }), EMPTY);
  assert.equal(stepOf(app), LAUNDRY);
});

test("a swipe sends away the one on screen until a machine's state changes; a phase does not count", () => {
  const app = appOf(hassOf({ mode: "takeover", playing: true, over: { ...washer(), ...dryer() } }));
  assert.equal(stepOf(app), "ambient-music");
  mock.timers.tick(20000);
  assert.equal(stepOf(app), LAUNDRY);
  up(app);
  assert.equal(stepOf(app), "ambient-music", "the other takeover is what comes next");
  up(app);
  assert.equal(stepOf(app), "climate");
  put(app, washer("running", { phase: "spin" }));
  mock.timers.tick(MIN);
  assert.equal(stepOf(app), "climate");
  put(app, washer("done", { finished: ago(0), since: ago(60) }));
  assert.equal(stepOf(app), LAUNDRY);
  down(app);
  assert.equal(stepOf(app), "overview");
});

test("what was sent away stays away after the Dashboard and after the screen slept; the next load shows", () => {
  const app = appOf(hassOf({ mode: "takeover", over: washer("done", { finished: ago(5), since: ago(60) }) }));
  up(app);
  assert.equal(stepOf(app), "climate");
  put(app, { "input_select.r_ui": st("dashboard") });
  put(app, { "input_select.r_ui": st("ambient") });
  assert.equal(stepOf(app), "climate");
  put(app, { "input_select.r_mode": st("off") });
  put(app, { "input_select.r_mode": st("ambient") });
  assert.equal(stepOf(app), "overview");
  // A whole load while nobody looked: done again, but another one.
  put(app, { "input_select.r_ui": st("dashboard") });
  put(app, washer("done", { finished: ago(0), since: ago(3) }));
  put(app, { "input_select.r_ui": st("ambient") });
  assert.equal(stepOf(app), LAUNDRY);
});

test("nothing is claimed while the tablet's mode is off", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), "input_select.r_mode": st("off") } }));
  assert.equal(stepOf(app), "overview");
  assert.equal(live.frames.size, 0);
  put(app, { "input_select.r_mode": st("ambient") });
  assert.equal(stepOf(app), LAUNDRY);
});

test("a finished load stands in for 2 hours, then the screen is itself again without any reading", () => {
  const app = appOf(hassOf({ mode: "takeover", over: washer("done", { finished: ago(119) }) }));
  assert.equal(stepOf(app), LAUNDRY);
  mock.timers.tick(MIN);
  assert.equal(stepOf(app), "overview");
});

test("a screen's appliance_areas narrow Ambient as they narrow the page", () => {
  const all = { ...washer("running", { area: null }), ...dishes("running"), ...m("dryer", "running", { ...RUN, area: 101, area_name: 101 }) };
  const seen = (areas) => { const app = appOf(hassOf({ mode: "takeover", over: all }), { ...CONFIG, screen: { ...CONFIG.screen, appliance_areas: areas } }); return [...new Set(round(app, 4))]; };
  assert.deepEqual(seen(["kitchen"]), [KITCHEN]);
  assert.deepEqual(seen([101, "unassigned"]), ["appliances:101", "appliances:no-area"]);
  assert.deepEqual(seen(["attic"]), ["overview"]);
});

test("a machine the screen knew nothing of takes over when it comes", () => {
  const app = appOf(hassOf({ mode: "takeover" }));
  assert.equal(stepOf(app), "overview");
  put(app, washer());
  assert.equal(stepOf(app), LAUNDRY);
});

// ---- No command

test("no service is called by a swipe or a hold; a tap beside the machines opens the space's page and nothing else", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer("ready", { remote: true, controls: { start: "button.start", stop: "button.stop", program: "select.p" } }), ...dryer("done", { finished: ago(1) }), ...dishes("running") } }));
  mock.timers.tick(20000);
  assert.equal(stepOf(app), KITCHEN);
  const fire = (type, x) => { const e = new window.MouseEvent(type, { bubbles: true, composed: true, clientX: x, clientY: 100 }); Object.defineProperty(e, "pointerId", { value: 1 }); card(app, "dishwasher").dispatchEvent(e); };
  assert.equal($(app, ".aap button, .aap input, .aap select"), null);
  fire("pointerdown", 100); mock.timers.tick(3000); fire("pointerup", 100);
  for (const dir of ["left", "right"]) app._onSwipe(dir);
  assert.deepEqual(app.hass.calls, []);
  assert.equal(stepOf(app), KITCHEN);
  $(app, ".aap").click();
  assert.deepEqual(app.hass.calls, [["input_select.select_option", "input_select.r_ui", "dashboard"], ["input_text.set_value", "input_text.r_page", "appliances/kitchen"]]);
  document.body.replaceChildren();
  const swiped = appOf(hassOf({ mode: "takeover", over: washer() }));
  up(swiped); down(swiped); mock.timers.tick(MIN);
  assert.deepEqual(swiped.hass.calls, []);
});

// ---- What it shows

test("a card says the name, what it does, the time left large and the end; not the settings or the start", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer("running", { controls: { program: "select.p" } }), "select.p": st("Bawełna"), ...dryer("done", { finished: ago(31) }) } }));
  assert.deepEqual([".nm", ".ph", ".big", ".sm"].map((s) => says(app, "washer", s)), ["Pralka", "Płukanie", "24 min", "koniec 21:37"]);
  assert.deepEqual([".nm", ".big", ".sm"].map((s) => says(app, "dryer", s)), ["Suszarka", "Można wyjąć", "od 20:42"]);
  assert.equal(card(app, "dryer").querySelector(".ph").hidden, true);
  assert.doesNotMatch($(app, ".aap").textContent, /Bawełna/);
  assert.equal(picture(app, "washer").dataset.size, "far");
});

test("a delayed start says what the time is for; a lost contact is said", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer("delayed", { starts: ago(-150) }), ...dryer("running", { ...RUN, phase: "dry", contact: false }) } }));
  assert.deepEqual([".ph", ".big", ".sm"].map((s) => says(app, "washer", s)), ["Czeka na start", "2 h 30 min", "start 23:43"]);
  assert.equal(says(app, "dryer", ".sm"), "brak połączenia", "one line, and that is the one to know");
});

test("what works takes the room, what rests is smaller and dimmed; all at rest are equal", () => {
  const app = appOf(hassOf({ rotation: "appliances", over: { ...washer(), ...dryer(), ...m("washer_2", "off", bath) } }));
  const root = () => $(app, ".aap"), rest = () => cards(app).filter((id) => card(app, id).hasAttribute("data-dim"));
  assert.deepEqual([root().dataset.count, root().style.getPropertyValue("--shares")], ["3", "2fr 1fr 1fr"], "half the width");
  assert.deepEqual(rest(), ["dryer", "washer_2"]);
  put(app, washer("ready"));
  assert.deepEqual([root().style.getPropertyValue("--shares"), rest()], ["1fr 1fr 1fr", []]);
  put(app, { ...washer(), ...dryer("done", { finished: ago(1) }) });
  assert.deepEqual([root().style.getPropertyValue("--shares"), rest()], ["1.5fr 1.5fr 1fr", ["washer_2"]]);
});

// n machines of the bathroom, the first `on` of them running.
const many = (n, on = 0) => Object.assign({}, ...Array.from({ length: n }, (_, i) => m(`x${i}`, i < on ? "running" : "ready", { ...bath, ...(i < on ? RUN : {}), kind: ["washer", "dryer", "dishwasher"][i % 3], label: `Nr ${i}`, order: i })));
const quiet = (app) => { const el = $(app, ".aap .aaq"); return el.hidden ? null : el.textContent; };
const moving = (app) => [...app.shadowRoot.querySelectorAll(".aap *")].filter((el) => el.shadowRoot?.querySelector("canvas")).length;

test("more than three: up to three that are on are large, the others one quiet line; one turn and no view to the side", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer("ready"), ...dryer(), ...m("washer_2", "off", bath), ...m("dryer_2", "running", { ...bath, ...RUN }) } }));
  assert.deepEqual([cards(app), quiet(app)], [["dryer_2"], "Nie pracują: Pralka · Suszarka · Pralka"]);
  assert.equal($(app, ".pager .pg-v")?.children.length ?? 0, 0);
  const node = card(app, "dryer_2");
  app._onSwipe("left");
  assert.deepEqual([stepOf(app), cards(app), card(app, "dryer_2") === node], [LAUNDRY, ["dryer_2"], true]);
  put(app, m("washer_2", "ready", { area: "attic" }));
  assert.deepEqual([cards(app), quiet(app), card(app, "dryer_2") === node], [["washer", "dryer", "dryer_2"], null, true], "three stand in the home's order");
});

test("more than three on: tiles that stand still; the line ends with a number where it is full", () => {
  const app = appOf(hassOf({ mode: "takeover", over: many(8, 3) })), root = $(app, ".aap");
  assert.deepEqual([cards(app), root.dataset.count, moving(app), quiet(app)], [["x0", "x1", "x2"], "3", 3, "Nie pracują: Nr 3 · Nr 4 · Nr 5 · Nr 6 · Nr 7"]);
  put(app, many(16, 5));
  assert.deepEqual([cards(app), moving(app)], [["x0", "x1", "x2", "x3", "x4"], 0]);
  assert.match(quiet(app), /^Nie pracują: Nr 5 · .* · \+\d+$/);
  assert.deepEqual([says(app, "x0", ".nm"), says(app, "x0", ".big"), says(app, "x0", ".ln")], ["Nr 0", "24 min", "Płukanie · koniec 21:37"]);
  assert.equal($(app, ".aap button"), null, "nothing to press");
  put(app, many(20, 14));
  assert.equal(quiet(app), "6 nie pracuje", "a number alone is a sentence");
});

test("all at rest: equal tiles with pictures up to twelve, the ones beyond in the line", () => {
  const app = appOf(hassOf({ rotation: "appliances", over: many(6) })), pictures = () => [...app.shadowRoot.querySelectorAll(".aap .apt .pic")].filter((el) => el.firstElementChild?.shadowRoot.querySelector(".frame")).length;
  assert.deepEqual([cards(app).length, quiet(app), pictures()], [6, null, 6]);
  put(app, many(12));
  assert.deepEqual([cards(app).length, quiet(app), pictures()], [12, null, 12]);
  put(app, many(14));
  assert.deepEqual([cards(app).length, quiet(app), pictures()], [12, "Nie pracują: Nr 12 · Nr 13", 12]);
});

test("a tap on a device opens its window over Ambient, one on the line the space's page", () => {
  for (const [n, on, at] of [[8, 5, ".apt"], [8, 1, ".aaq"], [9, 0, ".apt"]]) {
    const app = appOf(hassOf({ rotation: "appliances", over: many(n, on) }));
    $(app, `.aap ${at}`).click();
    if (at === ".apt") {
      assert.match($(app, ".sheet.on").dataset.sheet, /^appliance\./);
      assert.ok($(app, ".aap"), "Ambient stays behind it");
      assert.deepEqual(app.hass.calls, []);
      $(app, ".sheet .x").click();
      assert.deepEqual([$(app, ".sheet.on"), !!$(app, ".aap")], [null, true]);
      app.remove();
      continue;
    }
    assert.equal($(app, ".aap"), null, at);
    assert.equal(app.hass.calls.some(([, , v]) => String(v).startsWith("appliances")), true, at);
    app.remove();
  }
});

test("an open door changes the picture alone: the card, its words and its neighbour stay", () => {
  const done = { finished: ago(1) };
  const app = appOf(hassOf({ rotation: "appliances", over: { ...washer("done", done), ...dryer() } }));
  const node = card(app, "washer"), shares = $(app, ".aap").style.getPropertyValue("--shares");
  assert.equal(picture(app, "washer").hasAttribute("data-open"), false);
  put(app, washer("done", { ...done, door: "open" }));
  assert.equal(picture(app, "washer").hasAttribute("data-open"), true);
  assert.equal(card(app, "washer"), node);
  assert.deepEqual([$(app, ".aap").style.getPropertyValue("--shares"), says(app, "washer", ".big"), cards(app)], [shares, "Można wyjąć", ["washer", "dryer"]]);
});

test("the time never runs below nothing, however long the screen stands", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), ...dryer("delayed", { starts: ago(-10) }) } }));
  mock.timers.tick(MIN);
  assert.equal(says(app, "washer", ".big"), "23 min");
  for (let i = 0; i < 40; i++) {
    mock.timers.tick(5 * MIN);
    assert.doesNotMatch($(app, ".aap").textContent, /[-−]\s?\d/);
  }
  assert.deepEqual([says(app, "washer", ".big"), says(app, "washer", ".sm")], ["Lada moment", "od niedz. 20:13"]);
  assert.equal(says(app, "dryer", ".big"), "Czeka na start");
});

test("the motion setting reaches Ambient and the page at once; the system's reduced motion is still", () => {
  const match = globalThis.matchMedia;
  const app = appOf(hassOf({ mode: "takeover", motion: "calm", over: washer() }));
  assert.equal(picture(app, "washer").dataset.motion, "calm");
  put(app, { "input_select.r_apl_motion": st("still") });
  assert.equal(picture(app, "washer").dataset.motion, "still");
  put(app, { "input_select.r_ui": st("dashboard"), "input_text.r_page": st("appliances") });
  const onPage = () => $(app, '[data-machine="washer"] .pic').firstElementChild.dataset.motion;
  assert.equal(onPage(), "still");
  put(app, { "input_select.r_apl_motion": st("calm") });
  assert.equal(onPage(), "calm");
  put(app, { "input_select.r_apl_motion": st("full") });
  assert.equal(onPage(), "full");
  document.body.replaceChildren();
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  try { assert.equal(picture(appOf(hassOf({ mode: "takeover", over: washer() })), "washer").dataset.motion, "still"); }
  finally { globalThis.matchMedia = match; }
});

// ---- Nothing is left behind

test("hours of alternating leave no timer, frame, observer or listener behind; nor does leaving Ambient", () => {
  globalThis.ResizeObserver = class { observe() { live.observers.add(this); } unobserve() {} disconnect() { live.observers.delete(this); } };
  const add = document.addEventListener, remove = document.removeEventListener;
  document.addEventListener = function (...a) { live.listeners++; return add.apply(this, a); };
  document.removeEventListener = function (...a) { live.listeners--; return remove.apply(this, a); };
  try {
    const now = () => [live.timers.size, live.frames.size, live.observers.size, live.listeners];
    const app = appOf(hassOf({ over: { ...washer("ready"), ...dryer(), ...dishes() } }));
    const before = now();
    put(app, { "input_select.r_apl_mode": st("takeover"), ...washer(), ...dishes("running") });
    mock.timers.tick(20000);
    const counts = new Set();
    for (let i = 0; i < 360; i++) { mock.timers.tick(20000); if (stepOf(app) === KITCHEN) counts.add(now().join()); }
    assert.equal(counts.size, 1, [...counts].join(" / "));
    put(app, { ...washer("ready"), ...dishes() });
    assert.equal(stepOf(app), "overview");
    assert.deepEqual(now(), before, "the screens have left");
    put(app, { ...washer(), ...dishes("running") });
    put(app, { "input_select.r_ui": st("dashboard") });
    const dash = now();
    put(app, { "input_select.r_ui": st("ambient") });
    put(app, { "input_select.r_ui": st("dashboard") });
    assert.deepEqual(now(), dash, "Ambient has closed");
    app.remove();
    assert.deepEqual(now(), [0, 0, 0, 0]);
  } finally { document.addEventListener = add; document.removeEventListener = remove; }
});

test("hours of alternating with the music's screen leave nothing behind either", () => {
  globalThis.ResizeObserver = class { observe() { live.observers.add(this); } unobserve() {} disconnect() { live.observers.delete(this); } };
  const targets = [document, window], kept = targets.map((t) => [t.addEventListener, t.removeEventListener]);
  for (const t of targets) {
    const { addEventListener: add, removeEventListener: remove } = t;
    t.addEventListener = function (...a) { live.listeners++; return add.apply(this, a); };
    t.removeEventListener = function (...a) { live.listeners--; return remove.apply(this, a); };
  }
  try {
    const now = () => [live.timers.size, live.frames.size, live.observers.size, live.listeners].join();
    const app = appOf(hassOf({ mode: "takeover", rotation: SEEDED, playing: true, over: washer() }));
    mock.timers.tick(40000);
    const on = { "ambient-music": new Set(), [LAUNDRY]: new Set() };
    for (let i = 0; i < 720; i++) { mock.timers.tick(20000); on[stepOf(app)].add(now()); }
    assert.deepEqual(Object.values(on).map((s) => s.size), [1, 1], JSON.stringify(Object.values(on).map((s) => [...s])));
    app.remove();
    assert.equal(now(), "0,0,0,0");
  } finally { targets.forEach((t, i) => { [t.addEventListener, t.removeEventListener] = kept[i]; }); }
});

test("while it shows, the machines move; once it leaves no frame is asked for", () => {
  const app = appOf(hassOf({ mode: "takeover", over: washer() }));
  assert.equal(live.frames.size, 1);
  up(app);
  assert.equal(live.frames.size, 0);
});

test("among more than three a long name has lines of its own; up to three stay as they are", () => {
  const named = (n, on) => Object.fromEntries(Object.entries(many(n, on)).map(([id, st], i) => [id, { ...st, attributes: { ...st.attributes, label: `Waschmaschine Einliegerwohnung ${i}` } }]));
  for (const [n, long] of [[5, true], [3, false]]) { const app = appOf(hassOf({ mode: "takeover", over: named(n, 3) })); assert.equal($(app, ".aap").hasAttribute("data-long"), long); app.remove(); }
});

test("Ambient draws a room with both a washer and a running air conditioner", () => {
  const over = { ...washer(), ...m("air_conditioner", "cool", { ...bath, climate: "climate.unit" }),
    "climate.unit": st("cool", { temperature: 22 }) };
  const app = appOf(hassOf({ rotation: "appliances", over }));
  assert.equal(stepOf(app), ALL);
  assert.equal(title(app), "Łazienka", "a home of one room has that room");
  assert.deepEqual(cards(app).sort(), ["air_conditioner", "washer"]);
  assert.equal(says(app, "air_conditioner", ".big"), "Chłodzi");
});

// ---- Every room, and each (SPEC-111)

const speaker = () => ({ ...m("sonos", "playing", { kind: "speaker", area: "attic", area_name: "Poddasze", player: "media_player.living" }) });
const pager = (app) => $(app, ".pager .pg-v")?.children.length ?? 0;

test("all rooms: speakers' rooms too, left and right through them and back, with the title and the pager", () => {
  const app = appOf(hassOf({ rotation: "appliances", over: { ...washer("ready"), ...dishes(), ...speaker() } }));
  assert.deepEqual(roomsShown(app).sort(), ["Kuchnia", "Poddasze", "Łazienka"]);
  assert.equal(title(app), "Urządzenia");
  assert.equal(pager(app), 4);
  side(app, "right");
  assert.equal($(app, ".aph"), null, "one room is on show");
  const last = title(app);
  assert.notEqual(last, "Urządzenia");
  side(app);
  assert.equal(title(app), "Urządzenia");
  assert.equal(app.hass.calls.length, 0, "turning writes nothing");
});

test("all rooms: nothing there can be pressed; a tap opens the page, in a room that room's", () => {
  const go = (turn) => {
    const app = appOf(hassOf({ rotation: "appliances", over: { ...washer("ready"), ...dishes() } }));
    if (turn) side(app);
    assert.equal($(app, ".amb-step button"), null);
    $(app, turn ? ".aap" : ".aph").dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
    return app.hass.calls.filter(([, e]) => e === helpers.page).at(-1)[2];
  };
  assert.equal(go(false), "appliances");
  assert.equal(go(true), "appliances/bathroom");
});

test("a room that is gone while on screen gives way to all rooms", () => {
  const app = appOf(hassOf({ rotation: "appliances", over: { ...washer("ready"), ...dishes(), ...speaker() } }));
  for (let i = 0; i < 3 && title(app) !== "Łazienka"; i++) side(app);
  assert.equal(title(app), "Łazienka");
  put(app, { "sensor.appliances_washer": undefined });
  assert.equal(title(app), "Urządzenia");
  assert.deepEqual(roomsShown(app).sort(), ["Kuchnia", "Poddasze"]);
});

test("a takeover sent away in a home of several rooms may be followed by all of them", () => {
  const app = appOf(hassOf({ mode: "takeover", rotation: "overview,appliances,climate", over: { ...washer(), ...dishes() } }));
  up(app);
  assert.deepEqual([stepOf(app), title(app)], [ALL, "Urządzenia"]);
});

test("a takeover opens on the room of its machine, also after somebody turned to another", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), ...dishes() } }));
  assert.deepEqual([stepOf(app), title(app)], [LAUNDRY, "Łazienka"]);
  side(app);
  assert.deepEqual([stepOf(app), title(app)], [LAUNDRY, "Kuchnia"]);
  put(app, washer("ready"));
  assert.equal(stepOf(app), "overview");
  put(app, washer("running", { since: ago(0) }));
  assert.equal(title(app), "Łazienka");
});

test("news of the machine that called bring its room back, also in the title", () => {
  const app = appOf(hassOf({ mode: "takeover", over: { ...washer(), ...dishes() } }));
  side(app);
  assert.equal(title(app), "Kuchnia");
  put(app, washer("paused"));
  assert.deepEqual([stepOf(app), title(app)], [LAUNDRY, "Łazienka"]);
});

test("a TV beside a machine tells its app from afar, never a title", () => {
  const tv = { ...m("tv", "on", { ...bath, player: "media_player.tv" }), "media_player.tv": st("playing", { source: "Netflix", media_title: "A Private Film", entity_picture: "/api/A Private Film" }) };
  const app = appOf(hassOf({ rotation: "appliances", over: { ...washer(), ...tv } }));
  assert.deepEqual([stepOf(app), cards(app).includes("tv")], [ALL, true]);
  const drawn = (el) => [...el.querySelectorAll("*")].reduce((all, e) => all + (e.shadowRoot ? e.shadowRoot.innerHTML + drawn(e.shadowRoot) : ""), el.innerHTML);
  assert.match(drawn(app.shadowRoot), /Netflix/);
  assert.doesNotMatch(drawn(app.shadowRoot), /A Private Film/);
});

test("all rooms at once leave a finger to the swipe; only a phone, whose rooms are higher than the screen, scrolls", () => {
  const far = mountRooms(1280);
  assert.equal(far.style.touchAction, "none");
  assert.equal(mountRooms(390).style.touchAction, "pan-y");
  assert.equal(mountRooms(1280, false).style.touchAction, "", "the page itself scrolls where it has to");
});
function mountRooms(w, far = true) {
  const host = document.createElement("div");
  document.body.append(host);
  const hass = { states: { ...washer(), ...dishes() }, language: "pl", locale: { language: "pl" } };
  const ctx = Object.assign(makeContext({ hass, config: CONFIG, size: { w, h: 800 } }), { settings: {} });
  const view = mountHome(host, ctx, { far }), root = host.querySelector(".aph");
  view.destroy();
  return root;
}

test("a device's window over Ambient: its screens stand still, and it closes by itself a minute after the last touch", () => {
  const app = appOf(hassOf({ rotation: "overview,appliances,climate", rotate: "on", over: { ...washer(), ...dishes() } }));
  for (let i = 0; i < 3 && stepOf(app) !== ALL; i++) mock.timers.tick(20000);
  $(app, '.aph [data-appliance="washer"]').click();
  $(app, '.aph [data-appliance="washer"]').click();
  assert.equal($(app, ".sheet.on").dataset.sheet, "appliance.washer", "nor does a second quick tap change anything");
  mock.timers.tick(50000);
  assert.equal(stepOf(app), ALL, "no screen is turned under the window");
  app.shadowRoot.querySelector(".sheet .card").dispatchEvent(new window.Event("pointerdown", { bubbles: true, composed: true }));
  mock.timers.tick(50000);
  assert.ok($(app, ".sheet.on"));
  mock.timers.tick(11000);
  assert.deepEqual([$(app, ".sheet.on"), stepOf(app), app.hass.calls], [null, ALL, []]);
});
