import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { createStore } from "../core/store.js";
import { pageOf } from "../shell/pages.js";
import "./settings.js";

const HELPERS = {
  placement: "input_select.r_ng_wall_placement", back: "input_select.r_ng_wall_back", approach: "input_select.r_ng_wall_approach",
  rotate: "input_boolean.r_ng_wall_rotate", rotation: "input_text.r_ng_wall_rotation", hidden: "input_text.r_ng_wall_hidden",
  theme: "input_select.r_ng_wall_theme", font: "input_select.r_ng_wall_font", look: "input_select.r_ng_wall_look", frontend: "input_select.r_ng_wall_frontend",
};
const DEVICES = [
  { entity: "light.living", label: "Living room" }, { entity: "light.office", label: "Office" },
  { entity: "cover.awning", label: "Awning" }, { entity: "media_player.speaker", label: "Speaker" },
];
const config = (over = {}) => ({
  helpers: HELPERS, reload: "input_button.r_reload", devices: DEVICES,
  screen: { id: "wall", label: "Wall", placement: "far", room: "living", tablet: true },
  rooms: [{ id: "living", name: "Living room" }], ...over,
});
const baseStates = (over = {}) => {
  const raw = { placement: "far", back: "60", approach: "home", rotate: "off", rotation: "overview,climate,air,photos", hidden: "", theme: "dark", font: "geist", look: "sharp", frontend: "classic", ...over };
  return Object.fromEntries(Object.entries(HELPERS).map(([k, id]) => [id, { state: raw[k], attributes: {} }]));
};

// A mounted page with a hass that records its service calls; update() re-reads like the app does,
// and a write updates the page with the store's optimistic value, as the app's forced render does.
function setup({ cfg = config(), states = baseStates() } = {}) {
  const calls = [];
  const hass = { language: "en", states, callService: (d, s, data) => calls.push([d, s, data]) };
  const store = createStore(cfg);
  const page = pageOf("settings");
  const ctxFor = () => Object.assign(makeContext({ hass, config: cfg, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } }), {
    settings: store.read(hass), placement: store.read(hass).placement,
    setOption: (k, v) => { store.setOption(hass, k, v); handle.update(ctxFor()); },
  });
  const host = document.createElement("div");
  document.body.append(host);
  let handle = null;
  handle = page.mount(host, ctxFor(), {});
  const click = (sel) => { const el = host.querySelector(sel); assert.ok(el, sel); el.click(); };
  const refresh = () => handle.update(ctxFor());
  return { calls, hass, states, host, handle, click, refresh, ctxFor, page };
}
const pressed = (host, set) => [...host.querySelectorAll(`[data-set="${set}"] button`)].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.v);

test("the page is registered with its title and the sentence naming the room", () => {
  const { page, ctxFor } = setup();
  assert.equal(page.title(ctxFor()), "Settings");
  assert.equal(page.sentence(ctxFor()), "This Ramka, on the Living room wall");
  assert.equal(page.sentence(Object.assign(ctxFor(), { config: config({ screen: { id: "wall", label: "Wall", placement: "far", room: null } }) })), "This Ramka, on the Wall wall");
});

test("each segment shows the helper's value and writes its helper", () => {
  const { host, calls, click } = setup();
  assert.deepEqual(pressed(host, "placement"), ["far"]);
  assert.deepEqual(pressed(host, "back"), ["60"]);
  assert.deepEqual(pressed(host, "approach"), ["home"]);
  assert.deepEqual(pressed(host, "rotate"), ["off"]);
  assert.deepEqual(pressed(host, "theme"), ["dark"]);
  assert.deepEqual(pressed(host, "font"), ["geist"]);
  assert.deepEqual(pressed(host, "look"), ["sharp"]);
  click('[data-set="placement"] [data-v="near"]');
  click('[data-set="back"] [data-v="stand"]');
  click('[data-set="approach"] [data-v="controls"]');
  click('[data-set="theme"] [data-v="light"]');
  click('[data-set="font"] [data-v="own"]');
  click('[data-set="look"] [data-v="warm"]');
  assert.deepEqual(calls, [
    ["input_select", "select_option", { entity_id: HELPERS.placement, option: "near" }],
    ["input_select", "select_option", { entity_id: HELPERS.back, option: "stand" }],
    ["input_select", "select_option", { entity_id: HELPERS.approach, option: "controls" }],
    ["input_select", "select_option", { entity_id: HELPERS.theme, option: "light" }],
    ["input_select", "select_option", { entity_id: HELPERS.font, option: "own" }],
    ["input_select", "select_option", { entity_id: HELPERS.look, option: "warm" }],
  ]);
  assert.deepEqual(pressed(host, "look"), ["warm"]);
});

test("the Look card offers Sharp, Editorial and Warm next to Dark and Light; sharp while the helper is unknown", () => {
  const { host } = setup({ states: baseStates({ look: "unknown" }) });
  const row = host.querySelector(".segrow");
  assert.ok(row?.querySelector('[data-set="theme"]') && row.querySelector('[data-set="look"]'));
  assert.deepEqual([...row.querySelectorAll('[data-set="look"] button')].map((b) => b.textContent), ["Sharp", "Editorial", "Warm"]);
  assert.deepEqual(pressed(host, "look"), ["sharp"]);
});

test("a choice shows at once, before the helper echoes it", () => {
  const { host, click } = setup();
  click('[data-set="theme"] [data-v="light"]');
  assert.deepEqual(pressed(host, "theme"), ["light"]);
});

test("a choice already on writes nothing", () => {
  const { calls, click } = setup();
  click('[data-set="theme"] [data-v="dark"]');
  assert.deepEqual(calls, []);
});

test("the approach choices are disabled for a handheld, with its own sentence", () => {
  const { host, calls, click } = setup({ states: baseStates({ placement: "hand" }) });
  assert.ok([...host.querySelectorAll('[data-set="approach"] button')].every((b) => b.disabled));
  click('[data-set="approach"] [data-v="stay"]');
  assert.deepEqual(calls, []);
  assert.match(host.textContent, /Not on a handheld/);
  assert.match(host.textContent, /On its stand: Ambient while it charges/);
});

test("turning through screens: the switch and the page chips", () => {
  const { host, calls, click, refresh } = setup({cfg:config({calendar:{entities:["calendar.family"]}})});
  click('[data-set="rotate"] [data-v="on"]');
  assert.deepEqual(calls.pop(), ["input_boolean", "turn_on", { entity_id: HELPERS.rotate }]);
  const chips = () => [...host.querySelectorAll("[data-rot]")].map((c) => [c.dataset.rot, c.classList.contains("on")]);
  assert.deepEqual(chips(), [["overview", true], ["climate", true], ["air", true], ["photos", true], ["calendar", false]]);
  click('[data-rot="calendar"]');
  assert.deepEqual(calls.pop(), ["input_text", "set_value", { entity_id: HELPERS.rotation, value: "overview,climate,air,photos,calendar" }]);
  click('[data-rot="climate"]');
  assert.equal(calls.pop()[2].value, "overview,air,photos,calendar");
  refresh();
  assert.match(host.textContent, /Usually 20 s/);
});

test("Controls on this screen: every device of the config, chosen = not hidden", () => {
  const { host, calls, click } = setup({ states: baseStates({ hidden: "light.office" }) });
  const chips = () => [...host.querySelectorAll("[data-dev]")].map((c) => [c.dataset.dev, c.textContent.trim(), c.classList.contains("on")]);
  assert.deepEqual(chips(), [
    ["light.living", "Living room", true], ["light.office", "Office", false], ["cover.awning", "Awning", true], ["media_player.speaker", "Speaker", true],
  ]);
  click('[data-dev="cover.awning"]');
  assert.deepEqual(calls.pop(), ["input_text", "set_value", { entity_id: HELPERS.hidden, value: "light.office,cover.awning" }]);
  click('[data-dev="light.office"]');
  assert.equal(calls.pop()[2].value, "cover.awning");
});

test("a hidden list over 255 characters is refused with a message", () => {
  const devices = [...DEVICES, { entity: "light.one_more", label: "One more" }];
  const fits = "x".repeat(245);      // plus ",light.one_more" is 260 > 255
  const { host, calls, click } = setup({ cfg: config({ devices }), states: baseStates({ hidden: fits }) });
  click('[data-dev="light.one_more"]');
  assert.deepEqual(calls, []);
  assert.match(host.textContent, /Too many devices left out/);
});

// The package's <prefix>_ng_frontend_switch presses the reload button on every change, so the page does not.
test("Frontend (the tablet screen) writes the select only", () => {
  const { host, calls, click } = setup();
  assert.deepEqual(pressed(host, "frontend"), ["classic"]);
  click('[data-set="frontend"] [data-v="ng"]');
  assert.deepEqual(calls, [
    ["input_select", "select_option", { entity_id: HELPERS.frontend, option: "ng" }],
  ]);
});

test("without a frontend helper there is no Frontend card", () => {
  const { frontend, ...helpers } = HELPERS;
  const states = baseStates(); delete states[frontend];
  const { host } = setup({ cfg: config({ helpers }), states });
  assert.equal(host.querySelector('[data-set="frontend"]'), null);
});

test("the page lists the helpers it reads as its entities", () => {
  const { handle } = setup();
  for (const id of Object.values(HELPERS)) assert.ok(handle.entities.includes(id), id);
});

test("a device label is escaped", () => {
  const { host } = setup({ cfg: config({ devices: [{ entity: "light.x", label: "<b>x</b>" }] }) });
  assert.equal(host.querySelector("[data-dev] b"), null);
});

test("two devices with one label say their kind", () => {
  const devices = [{ entity: "light.k", kind: "light", label: "Kitchen" }, { entity: "cover.k", kind: "cover", label: "Kitchen" }, { entity: "light.o", kind: "light", label: "Office" }];
  const { host } = setup({ cfg: config({ devices }) });
  assert.deepEqual([...host.querySelectorAll("[data-dev]")].map((c) => c.textContent.trim()), ["Kitchen light", "Kitchen blinds", "Office"]);
});

test("This device remembers this screen in localStorage and forgets it", () => {
  const key = "ramka-ng-device-screen:en";
  window.localStorage.removeItem(key);
  const { host, click, refresh } = setup();
  const act = (a) => host.querySelector(`[data-dev-act="${a}"]`);
  assert.equal(act("forget").disabled, true);
  click('[data-dev-act="set"]');
  assert.equal(window.localStorage.getItem(key), "wall");
  assert.equal(act("set").getAttribute("aria-pressed"), "true");
  assert.equal(act("forget").disabled, false);
  refresh();
  click('[data-dev-act="forget"]');
  assert.equal(window.localStorage.getItem(key), null);
  assert.equal(act("forget").disabled, true);
});

test("the chosen segment is the bright one (--seg-selected-*), chosen chips are neutral, not amber", () => {
  const { host } = setup();
  const css = host.querySelector("style").textContent;
  const rule = (sel) => css.split("\n").find((l) => l.startsWith(sel)) ?? "";
  assert.match(rule(".seg {"), /background: var\(--seg-track\)/);
  const chosen = rule('.seg button[aria-pressed="true"]');
  assert.match(chosen, /background: var\(--seg-selected-bg\)/);
  assert.match(chosen, /color: var\(--seg-selected-fg\)/);
  assert.doesNotMatch(chosen, /var\(--card\)/);
  const chip = rule(".ckl button.on");
  assert.match(chip, /background: var\(--chip-chosen-bg\)/);
  assert.match(chip, /color: var\(--chip-chosen-fg\)/);
  assert.match(chip, /var\(--chip-chosen-edge\)/);
  assert.doesNotMatch(chip, /--tungsten/);
  assert.match(rule(".ckl button.on::before"), /2713/);
});

// ---- Exit from the kiosk (pages plan, Task 9) --------------------------------------------------------

test("an Exit row is the last card: a tap goes to exit_left, a long press to this page without kiosk mode", async (t) => {
  const { NAV } = await import("./settings.js");
  const went = [];
  const go = NAV.go;
  NAV.go = (path) => went.push(path);
  t.after(() => { NAV.go = go; });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  window.history.replaceState(null, "", "/ramka-ng-en/wall?x=1");
  const { host } = setup({ cfg: config({ exit_left: "/lovelace/home" }) });
  const cards = [...host.querySelectorAll(".opt")];
  const exit = host.querySelector("[data-exit]");
  assert.ok(exit && cards.at(-1).contains(exit), "the Exit row is the last card");
  assert.match(cards.at(-1).textContent, /Exit/);
  exit.click();
  assert.deepEqual(went, ["/lovelace/home"]);
  // A press held 600 ms: this dashboard with ?disable_km; the click that ends it goes nowhere.
  exit.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  t.mock.timers.tick(599);
  assert.deepEqual(went, ["/lovelace/home"]);
  t.mock.timers.tick(1);
  assert.deepEqual(went, ["/lovelace/home", "/ramka-ng-en/wall?disable_km"]);
  exit.dispatchEvent(new window.Event("pointerup", { bubbles: true }));
  exit.click();
  assert.equal(went.length, 2);
  // A short press is a tap; a press let go early starts no hold.
  exit.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  t.mock.timers.tick(200);
  exit.dispatchEvent(new window.Event("pointerup", { bubbles: true }));
  t.mock.timers.tick(1000);
  exit.click();
  assert.deepEqual(went, ["/lovelace/home", "/ramka-ng-en/wall?disable_km", "/lovelace/home"]);
});

test("without exit_left the Exit row goes to the Overview", async (t) => {
  const { NAV } = await import("./settings.js");
  const went = [];
  const go = NAV.go;
  NAV.go = (path) => went.push(path);
  t.after(() => { NAV.go = go; });
  const { host } = setup();
  host.querySelector("[data-exit]").click();
  assert.deepEqual(went, ["/lovelace/0"]);
});

test("NAV.go loads the path in the page itself: pushState, then reload (kiosk-mode reads ?disable_km on a load)", async () => {
  const { NAV } = await import("./settings.js");
  const calls = [];
  const win = { history: { pushState: (...a) => calls.push(["push", a[2]]) }, location: { reload: () => calls.push(["reload"]) } };
  NAV.go("/lovelace/0", win);
  assert.deepEqual(calls, [["push", "/lovelace/0"], ["reload"]]);
});

test("rotation preserves custom order and only explicit choices write", () => {
  const cfg = config({ helpers:{ ...HELPERS, photo_mode:"input_select.photos" },
    photos:{image:"image.frame"}, calendar:{entities:["calendar.family"]}, status:{items:[{entity:"sensor.print"}]} });
  const { calls, click } = setup({cfg, states:{...baseStates({rotation:"plan,photos,air"}), "input_select.photos":{state:"separate"}}});
  assert.equal(calls.length,0);
  assert.equal(setup({cfg}).host.querySelector('[data-rot="status"]'),null,"no screen of Ambient any more");
  click('[data-rot="climate"]');
  assert.equal(calls.pop()[2].value,"plan,photos,air,climate");
  click('[data-set="photo_mode"] [data-v="interleaved"]');
  assert.deepEqual(calls.map(x=>[x[1],x[2].option]),[["select_option","interleaved"]]);
  assert.equal(setup().host.querySelector('[data-rot="calendar"]'),null);
});
const OVERVIEW = { ...HELPERS, overview_hidden: "input_text.ov" };
const overview = (hidden, over = {}) => setup({
  cfg: config({ helpers: OVERVIEW, rooms: [{ id: "living", name: "Living room", temperature: "sensor.t" }], photo: { image: "image.frame" }, weather: "weather.home", media: { player: "media_player.speaker" }, ...over }),
  states: { ...baseStates(), ...(hidden == null ? {} : { "input_text.ov": { state: hidden, attributes: {} } }) },
});
const parts = (host) => [...host.querySelectorAll("[data-part]")].map((b) => [b.dataset.part, b.classList.contains("on"), b.getAttribute("aria-pressed")]);
const greyed = (host) => [...host.querySelectorAll("[data-part]")].filter((b) => b.disabled).map((b) => b.dataset.part);
test("the overview's parts are all listed; what the home or the screen lacks is greyed out and says so", () => {
  const ALL = ["photos", "climate", "weather", "air", "music", "calendar", "status"];
  const { host, calls } = overview("");
  assert.deepEqual(parts(host).map(([p]) => p), ALL);
  assert.deepEqual(greyed(host), ["air", "calendar", "status"]);
  assert.deepEqual(parts(host).filter(([, on]) => !on).map(([p]) => p), ["air", "calendar", "status"], "no tick on what cannot show");
  assert.ok(host.querySelector("[data-part-hint]"));
  host.querySelector('[data-part="calendar"]').click();
  assert.equal(calls.length, 0);
  const full = overview("", { calendar: { entities: ["calendar.family"] }, rooms: [{ id: "living", temperature: "sensor.t", co2: "sensor.c" }],
    status: { items: [{ entity: "sensor.print", printer: { entity: "sensor.print" } }] } });
  assert.deepEqual(greyed(full.host), []);
  assert.equal(full.host.querySelector("[data-part-hint]"), null);
});
test("near the sofa the weather goes with the temperature", () => {
  const near = overview("", { screen: { id: "wall", label: "Wall", placement: "near", room: "living" } });
  near.states["input_select.r_ng_wall_placement"] = { state: "near", attributes: {} };
  near.refresh();
  assert.ok(!greyed(near.host).includes("weather"));
  near.click('[data-part="climate"]');
  assert.ok(greyed(near.host).includes("weather"));
});
test("the overview's parts: chosen = not left out", () => {
  const { host, click, calls } = overview("");
  assert.deepEqual(parts(host).filter(([, on]) => on), ["photos", "climate", "weather", "music"].map((p) => [p, true, "true"]));
  click('[data-part="climate"]');
  assert.deepEqual(calls.pop(), ["input_text", "set_value", { entity_id: "input_text.ov", value: "climate" }]);
  assert.deepEqual(parts(host)[1], ["climate", false, "false"], "at once");
  const off = overview("climate");
  off.click('[data-part="climate"]');
  assert.equal(off.calls.pop()[2].value, "");
  const all = overview("", { calendar: { entities: ["calendar.family"] }, rooms: [{ id: "living", temperature: "sensor.t", co2: "sensor.c" }],
    status: { items: [{ entity: "sensor.print", printer: { entity: "sensor.print" } }] } });
  assert.deepEqual(parts(all.host).map(([p]) => p), ["photos", "climate", "weather", "air", "music", "calendar", "status"]);
});
test("a part this version does not know stays in the list", () => {
  const { click, calls } = overview("later,air");
  click('[data-part="music"]');
  assert.equal(calls.pop()[2].value, "later,air,music");
});
test("the screens that turn and the overview's parts are two choices", () => {
  const { host, click, calls } = overview("", { calendar: { entities: ["calendar.family"] } });
  const before = parts(host);
  click('[data-rot="climate"]');
  assert.deepEqual(calls.map((c) => c[2].entity_id), [HELPERS.rotation]);
  assert.deepEqual(parts(host), before);
  assert.equal(host.querySelector('[data-set="event_preview"]'), null);
});
test("without the helper there is no Overview card", () => {
  assert.deepEqual(parts(overview(null).host), []);
});
test("rotation never truncates an id", () => {
  for (const n of [251,252]) {
    const {calls, click, host} = setup({states:baseStates({rotation:"x".repeat(n)})});
    click('[data-rot="air"]');
    assert.equal(calls.length,n===251?1:0);
    if (calls.length) assert.equal(calls[0][2].value.length,255);
    else assert.ok(host.querySelector("[role=alert]"));
  }
});

test("Open this screen on this device makes Ramka the dashboard Home Assistant starts with here", () => {
  window.localStorage.clear();
  window.history.pushState(null, "", "/ramka-ng-en/wall");
  const { host, click, calls } = setup();
  click('[data-dev-act="set"]');
  assert.equal(window.localStorage.getItem("defaultPanel"), '"ramka-ng-en"');
  assert.doesNotMatch(host.textContent, /another dashboard/);
  click('[data-dev-act="forget"]');
  assert.equal(window.localStorage.getItem("defaultPanel"), null);
  assert.deepEqual(calls, [], "nothing is written to the home");
});

test("a local screen does not offer the stand and shows a minute in its place", () => {
  window.localStorage.clear();
  const { host } = setup({ cfg: config({ local: true }), states: baseStates({ back: "stand" }) });
  assert.equal(host.querySelector('[data-set="back"] [data-v="stand"]'), null);
  assert.deepEqual(pressed(host, "back"), ["60"]);
});

test("Ambient can be kept from coming back by itself, and the card then says so", () => {
  window.localStorage.clear();
  const { host } = setup({ cfg: config({ local: true }), states: baseStates({ back: "off", placement: "hand" }) });
  assert.deepEqual(pressed(host, "back"), ["off"]);
  assert.match(host.textContent, /The dashboard stays until you open Ambient yourself/);
  assert.doesNotMatch(setup({ cfg: config({ local: true }), states: baseStates({ back: "60", placement: "hand" }) }).host.textContent, /On its stand/, "a local screen has none");
});

const APPLIANCES = { appliances_mode: "input_select.r_ng_wall_appliances_mode", appliances_motion: "input_select.r_ng_wall_appliances_motion" };
const withAppliances = ({ mode = "list", motion = "full", states = {}, ...over } = {}) => setup({
  cfg: config({ helpers: { ...HELPERS, ...APPLIANCES }, appliances_page: true, rooms: [{ id: "living", name: "Living room", temperature: "sensor.t" }], ...over }),
  states: { ...baseStates(states), [APPLIANCES.appliances_mode]: { state: mode, attributes: {} }, [APPLIANCES.appliances_motion]: { state: motion, attributes: {} } } });
const subOf = (host) => host.querySelector('[data-set="appliances_mode"]').closest(".opt").querySelector(".sub").textContent;

test("a home with appliances chooses when they come and how they move; another sees neither", () => {
  const { host, click, calls } = withAppliances();
  assert.deepEqual([pressed(host, "appliances_mode"), pressed(host, "appliances_motion")], [["list"], ["full"]]);
  assert.deepEqual(["appliances_mode", "appliances_motion"].map((k) => [...host.querySelectorAll(`[data-set="${k}"] button`)].map((b) => b.dataset.v)), [["list", "active", "takeover"], ["full", "calm", "still"]]);
  click('[data-set="appliances_mode"] [data-v="takeover"]');
  click('[data-set="appliances_motion"] [data-v="calm"]');
  assert.deepEqual(calls, [["input_select", "select_option", { entity_id: APPLIANCES.appliances_mode, option: "takeover" }], ["input_select", "select_option", { entity_id: APPLIANCES.appliances_motion, option: "calm" }]]);
  assert.deepEqual([pressed(host, "appliances_mode"), pressed(host, "appliances_motion")], [["takeover"], ["calm"]]);
  for (const over of [{ appliances_page: undefined }, { helpers: HELPERS }]) assert.equal(withAppliances(over).host.querySelector('[data-set^="appliances"]'), null);
});

test("each mode says what it does; `active` says that a swipe is needed where Ambient does not turn", () => {
  const texts = ["list", "active", "takeover"].map((mode) => subOf(withAppliances({ mode }).host));
  assert.equal(new Set(texts).size, 3);
  assert.match(texts[1], /swipe/);
  assert.doesNotMatch(subOf(withAppliances({ mode: "active", states: { rotate: "on" } }).host), /swipe/);
  assert.match(subOf(withAppliances({ mode: "active", states: { rotate: "on" }, rooms: [] }).host), /swipe/, "a screen without a room sensor never turns");
});

test("the rotation list offers the appliances only to a home that has them", () => {
  const { host, click, calls } = withAppliances();
  click('[data-rot="appliances"]');
  assert.deepEqual(calls.at(-1)[2].value, "overview,climate,air,photos,appliances");
  assert.equal(setup().host.querySelector('[data-rot="appliances"]'), null);
});

test("only configured weather screens are offered and their rotation order is preserved", () => {
  const cfg = config({weather_widget:{city:"Central", views:["clouds","radar"], lat:48, lon:11}});
  const { host, calls, click } = setup({cfg, states:baseStates({rotation:"overview,clouds"})});
  assert.equal(host.querySelector('[data-rot="weather"]'), null);
  assert.equal(host.querySelector('[data-rot="clouds"]').textContent, "Cloud cover");
  click('[data-rot="radar"]');
  assert.equal(calls.at(-1)[2].value,"overview,clouds,radar");
  assert.equal(setup().host.querySelector('[data-rot="radar"]'),null);
});

test("the music's mode: the home's is pressed until this screen has its own; a local screen keeps its choice to itself", () => {
  const helpers = { ...HELPERS, music_mode: "input_select.r_ng_wall_music_mode" }, media = { player: "media_player.speaker" };
  const states = (own, home = "rotation", page = "on") => ({ ...baseStates(), "input_select.r_ng_wall_music_mode": { state: own }, "input_select.r_music_mode": { state: home }, "input_boolean.r_page_music": { state: page } });
  const at = (own, ...o) => pressed(setup({ cfg: config({ prefix: "r", helpers, media }), states: states(own, ...o) }).host, "music_mode");
  assert.deepEqual([at("home"), at("home", "takeover"), at("home", "takeover", "off"), at("off"), at("takeover")], [["rotation"], ["takeover"], ["off"], ["off"], ["takeover"]]);
  const wall = setup({ cfg: config({ prefix: "r", helpers, media }), states: states("home") });
  wall.click('[data-set="music_mode"] [data-v="off"]');
  assert.deepEqual(wall.calls, [["input_select", "select_option", { entity_id: helpers.music_mode, option: "off" }]]);
  const own = setup({ cfg: config({ prefix: "r", helpers, media, local: true }), states: states("home") });
  own.click('[data-set="music_mode"] [data-v="off"]');
  assert.deepEqual([own.calls, pressed(own.host, "music_mode")], [[], ["off"]]);
  window.localStorage.clear();
  assert.equal(setup({ cfg: config({ prefix: "r", media }) }).host.querySelector('[data-set="music_mode"]'), null, "no helper yet, no choice");
});
test("Energy's wiring and forecast are offered where the page has them", async () => {
  await import("./energy.js");
  const offered = (cfg, over = {}) => [...setup({ cfg: config(cfg), states: { ...baseStates(), ...over } }).host.querySelectorAll('[data-rot^="energy"]')].map((b) => [b.dataset.rot, b.textContent]);
  const there = { "sensor.installation_diagram": { state: "on_grid" }, "sensor.energy_solar_forecast": { state: "3" } };
  assert.deepEqual(offered({ energy_page: true, installation_page: true }, there), [["energy", "Energy"], ["energy_installation", "Installation"], ["energy_forecast", "Forecast"]]);
  assert.deepEqual(offered({ energy_page: true }), [["energy", "Energy"]]);
  assert.deepEqual(offered({}, there), []);
});

test("only usable caption settings appear and choose HA options", () => {
  const cfg = config({ photos:{image:"image.frame"}, helpers:{ ...HELPERS, photo_exif:"input_select.details", photo_shadow:"input_select.glow" } });
  assert.equal(setup({cfg}).host.querySelector('[data-set="photo_exif"]'),null);
  const { calls, click } = setup({cfg,states:{...baseStates(), "input_select.details":{state:"off"}, "input_select.glow":{state:"standard"}}});
  click('[data-set="photo_exif"] [data-v="on"]');
  click('[data-set="photo_shadow"] [data-v="subtle"]');
  assert.deepEqual(calls.map(x=>x[2]), [
    {entity_id:"input_select.details",option:"on"}, {entity_id:"input_select.glow",option:"subtle"},
  ]);
});
