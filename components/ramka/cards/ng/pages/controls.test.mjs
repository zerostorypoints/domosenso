// Home and Controls inside the app: availability by the hidden helper, no service on opening,
// one service per tap, the hosted floor plan and its empty line, the swipe between the views.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { registerPage, clearPages, pageOf } from "../shell/pages.js";
import "../ramka-app.js";
import { CONTROLS, switchesGrid } from "./controls.js";
import { HOME } from "./home.js";

const REAL = { home: pageOf("home"), controls: pageOf("controls"), settings: pageOf("settings"), ambient: pageOf("ambient") };

const helpers = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl",
  back: "input_select.r_back", approach: "input_select.r_ap", rotate: "input_boolean.r_rot",
  rotation: "input_text.r_rots", hidden: "input_text.r_hid", theme: "input_select.r_theme", font: "input_select.r_font" };
const CONFIG = {
  prefix: "r", lang: "en", screen: { id: "wall", label: "Wall", placement: "near", room: "living" }, helpers,
  attention: "sensor.r_attention", weather: "weather.home", reload: "input_button.r_reload",
  rooms: [{ id: "living", name: "Living room", temperature: "sensor.living_t", co2: "sensor.living_co2" },
    { id: "office", name: "Office", temperature: "sensor.office_t" }],
  devices: [{ entity: "light.living", kind: "light", label: "Living room" }, { entity: "light.office", kind: "light", label: "Office" },
    { entity: "cover.living", kind: "cover", label: "Living room" }, { entity: "media_player.living", kind: "player", label: "Speaker" }],
  lights: [{ entity: "light.living", label: "Ceiling", room: "living" }, { entity: "light.office", label: "Office", room: "office" }],
  lights_all_off: "scene.all_off",
  covers: [{ entity: "cover.living", label: "Blinds", room: "living" }],
  timers: [{ entity: "timer.kitchen", label: "Kitchen" }],
  media: { player: "media_player.living", label: "Speaker" },
  floorplan: { config: { type: "custom:floorplan-card", edit: false, layers: ["climate", "plants"], layer_choice: "one" }, layers: ["climate", "plants"] },
};

const st = (state, attributes = {}) => ({ state: String(state), attributes });
function hassOf({ ui = "dashboard", page = "controls", hidden = "" } = {}) {
  const calls = [];
  const states = {
    "input_select.r_ui": st(ui), "input_text.r_page": st(page), "input_select.r_pl": st("near"),
    "input_select.r_back": st("60"), "input_select.r_ap": st("home"), "input_boolean.r_rot": st("off"),
    "input_text.r_rots": st(""), "input_text.r_hid": st(hidden), "input_select.r_theme": st("dark"), "input_select.r_font": st("geist"),
    "sensor.r_attention": st(0, { items: [] }), "weather.home": st("fog", { temperature: -0.3 }),
    "sensor.living_t": st("22.0"), "sensor.living_co2": st("642"), "sensor.office_t": st("21.4"),
    "light.living": st("on", { brightness: 178 }), "light.office": st("off"), "cover.living": st("open", { current_position: 100 }),
    "media_player.living": st("paused", { media_title: "Slow Tide", media_artist: "The Quiet Meridian", volume_level: 0.25 }),
    "timer.kitchen": st("idle", { duration: "0:10:00" }),
  };
  return { language: "en", states, calls, callService: (d, s, data) => calls.push([`${d}.${s}`, data]), callWS: () => Promise.resolve({}) };
}
const services = (hass) => hass.calls.filter(([s]) => !s.startsWith("input_"));

after(() => document.body.replaceChildren());
beforeEach(() => {
  clearPages();
  for (const id of ["home", "controls", "settings"]) registerPage(id, REAL[id]);
  document.body.replaceChildren();
  CONTROLS.planWaitMs = 10;
});

function appOf(hass, config = CONFIG) {
  const app = document.createElement("ramka-app");
  app.setConfig(config);
  document.body.append(app);
  app.hass = hass;
  return app;
}
const $ = (app, s) => app.shadowRoot.querySelector(s);
const inner = (app, s) => [...app.shadowRoot.querySelectorAll("[data-widget]")].map((e) => e.shadowRoot?.querySelector(s)).find(Boolean);
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
const rail = (app) => [...app.shadowRoot.querySelectorAll(".rail button")].map((b) => b.dataset.page ?? "ambient");
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));

test("the app registers Home and Controls", () => {
  assert.equal(REAL.home, HOME);
  assert.equal(REAL.controls, CONTROLS);
});

test("opening Controls calls no service and shows the switches of the screen", () => {
  const hass = hassOf();
  const app = appOf(hass);
  assert.equal($(app, ".top h1").textContent, "Controls");
  assert.ok($(app, ".top [data-centre]"), "Controls keeps the direct shortcut with no pill");
  assert.equal($(app, ".top p").textContent, "Only the devices chosen for this screen");
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".ctrl [data-widget]")].map((e) => e.dataset.widget), ["player", "lights", "covers", "timers"]);
  assert.deepEqual(services(hass), []);
  assert.deepEqual(hass.calls, []);
  assert.deepEqual(rail(app), ["home", "controls", "settings"]);
});

test("hidden devices are absent from Controls", () => {
  const app = appOf(hassOf({ hidden: "light.office,media_player.living,cover.living" }));
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".ctrl [data-widget]")].map((e) => e.dataset.widget), ["lights", "timers"]);
  assert.equal(inner(app, '[data-e="light.office"]'), undefined);
  assert.ok(inner(app, '[data-e="light.living"]'));
  assert.equal($(app, ".ctrl").style.gridTemplateColumns, "minmax(0, 1fr) 292px");
});

test("a tile tap in Controls calls exactly one service and does not navigate", () => {
  const hass = hassOf();
  const app = appOf(hass);
  click(inner(app, '[data-e="light.office"]'));
  assert.deepEqual(hass.calls, [["light.toggle", { entity_id: "light.office" }]]);
});

test("Controls is not registered for a screen with all targets hidden or absent", () => {
  const all = CONFIG.devices.map((d) => d.entity).join(",");
  let app = appOf(hassOf({ page: "controls", hidden: all + ",timer.kitchen" }));
  assert.deepEqual(rail(app), ["home", "settings"]);
  assert.equal($(app, ".top h1").textContent, "Home");
  app.remove();
  app = appOf(hassOf({ page: "home" }), { helpers, prefix: "r", screen: CONFIG.screen });
  assert.deepEqual(rail(app), ["home", "settings"]);
});

test("the Ambient Controls entry appears with an available Controls page", () => {
  registerPage("ambient", REAL.ambient);
  let app = appOf(hassOf({ ui: "ambient" }));
  assert.ok($(app, "[data-tocontrols]"));
  app.remove();
  app = appOf(hassOf({ ui: "ambient", hidden: CONFIG.devices.map((d) => d.entity).join(",") + ",timer.kitchen" }));
  assert.equal($(app, "[data-tocontrols]"), null);
});

test("the Plan view hosts the floor plan card; not installed, a line says so", async () => {
  const hass = hassOf({ page: "controls/plan" });
  const app = appOf(hass);
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".seg button")].map((b) => [b.textContent, b.getAttribute("aria-pressed")]),
    [["Switches", "false"], ["Plan", "true"]]);
  assert.ok($(app, ".ctrl").hidden);
  assert.ok($(app, ".plan").hasAttribute("data-own-swipe"), "the plan keeps its own swipes");
  await settle();
  assert.equal($(app, ".plan .hosted-empty")?.textContent, "The floor plan card is not installed");
  assert.deepEqual(hass.calls, []);
});

test("the Plan view gets the floor plan card with its config and every hass", async () => {
  class Plan extends HTMLElement { setConfig(c) { this.config = c; } }
  if (!customElements.get("floorplan-card")) customElements.define("floorplan-card", Plan);
  const hass = hassOf({ page: "controls/plan" });
  const app = appOf(hass);
  await settle();
  const card = $(app, ".plan floorplan-card");
  assert.ok(card);
  assert.deepEqual(card.config, CONFIG.floorplan.config);
  assert.equal(card.hass, hass);
  const next = { ...hass, states: { ...hass.states, "sensor.living_t": st("22.4") } };
  app.hass = next;
  assert.equal(card.hass, next);
});

test("on the Plan an unrelated state change updates the hosted card but not the header or rail", async () => {
  class Plan extends HTMLElement { setConfig(c) { this.config = c; } }
  if (!customElements.get("floorplan-card")) customElements.define("floorplan-card", Plan);
  const hass = hassOf({ page: "controls/plan" });
  const app = appOf(hass);
  await settle();
  const card = $(app, ".plan floorplan-card");
  const top = $(app, "header, .top, [data-top]") ?? app.shadowRoot.firstElementChild;
  let drawn = 0;
  const orig = app._drawChrome.bind(app);
  app._drawChrome = (...a) => { drawn++; return orig(...a); };
  const next = { ...hass, states: { ...hass.states, "sensor.unrelated": st("1") } };
  app.hass = next;
  assert.equal(card.hass, next);
  assert.equal(drawn, 0);
  assert.ok(top);
});

test("without a floor plan Controls has one view and no switch", () => {
  const app = appOf(hassOf(), { ...CONFIG, floorplan: undefined });
  assert.equal($(app, ".seg"), null);
  assert.equal(CONTROLS.views({ config: { ...CONFIG, floorplan: undefined } }), 1);
  assert.equal(CONTROLS.views({ config: CONFIG }), 2);
});

test("a swipe steps between Switches and Plan", () => {
  const hass = hassOf();
  appOf(hass);
  CONTROLS.step(-1);
  assert.deepEqual(hass.calls, []);
  CONTROLS.step(1);
  assert.deepEqual(hass.calls, [["input_text.set_value", { entity_id: "input_text.r_page", value: "controls/plan" }]]);
});

test("the Switches grid follows the cards present and the orientation", () => {
  assert.deepEqual(switchesGrid(new Set(["player", "lights", "side"]), "landscape"),
    { columns: "318px minmax(0, 1fr) 292px", rows: "minmax(0, 1fr)", areas: ["player lights side"] });
  assert.deepEqual(switchesGrid(new Set(["player", "side"]), "landscape").columns, "318px minmax(0, 1fr)");
  assert.deepEqual(switchesGrid(new Set(["player", "lights", "side"]), "portrait").areas, ["player side", "lights lights"]);
  assert.deepEqual(switchesGrid(new Set(["lights"]), "portrait").areas, ["lights"]);
});

// ---- Home ----------------------------------------------------------------------------------------

test("Home: the room's climate, air, music, its lights and blinds, the other rooms", () => {
  const hass = hassOf({ page: "home" });
  const app = appOf(hass);
  assert.equal($(app, ".top h1").textContent, "Home");
  assert.equal($(app, ".top p").textContent, "Living room");
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".body [data-widget]")].map((e) => e.dataset.widget),
    ["inside", "co2", "playing", "lights", "rooms"]);
  assert.ok(inner(app, '[data-e="light.living"]'));
  assert.ok(inner(app, '[data-e="cover.living"]'));
  assert.equal(inner(app, '[data-e="light.office"]'), undefined);        // another room's light
  assert.deepEqual(hass.calls, []);
});

test("Home: hidden devices are absent", () => {
  const app = appOf(hassOf({ page: "home", hidden: "cover.living" }));
  assert.ok(inner(app, '[data-e="light.living"]'));
  assert.equal(inner(app, '[data-e="cover.living"]'), undefined);
});

test("Home: the play button is one deliberate tap and does not open Music", () => {
  registerPage("music", { title: () => "Music", sentence: () => "", mount: () => ({ entities: [] }) });
  const hass = hassOf({ page: "home" });
  const app = appOf(hass);
  click(inner(app, ".hplay"));
  assert.deepEqual(hass.calls, [["media_player.media_play", { entity_id: "media_player.living" }]]);
  click(inner(app, '[data-e="cover.living"]'));
  assert.deepEqual(hass.calls[1], ["cover.toggle", { entity_id: "cover.living" }]);
  assert.equal(hass.calls.length, 2);
});

test("Home: a room without lights or blinds shows the photo in their place", () => {
  const config = { ...CONFIG, lights: [], covers: [], photo: { image: "image.r_photo", path: "input_text.r_photo" } };
  const app = appOf(hassOf({ page: "home" }), config);
  const photo = $(app, '.body [data-widget="photo"]');
  assert.equal(photo?.dataset.area, "devices");
});

test("a timer or confirmed action alone keeps Controls reachable", () => {
  const hidden = CONFIG.devices.map(d => d.entity).join(",");
  assert.ok(rail(appOf(hassOf({hidden}))).includes("controls"));
  const hass = hassOf({hidden});
  hass.states["button.gate"] = st("2026-12-01");
  const app = appOf(hass, {...CONFIG, timers: [], actions: [{entity:"button.gate", label:"Open gate", service:"button.press", confirm:true}]});
  click(inner(app, "[data-a]"));
  click(inner(app, "[data-no]"));
  assert.deepEqual(hass.calls, []);
  click(inner(app, "[data-a]"));
  click(inner(app, "[data-yes]"));
  assert.deepEqual(hass.calls, [["button.press", {entity_id:"button.gate"}]]);
});

test("appliances alone show phase, layer and progress and honour screen exclusions", () => {
  const hass = hassOf();
  for (const [k,v] of Object.entries({wash:"in_use",phase:"Rinse",program:"Eco",elapsed:25,left:75,print:"running",percent:45,layer:5,layers:40,stage:"Printing"}))
    hass.states["sensor."+k] = st(v);
  const config = {helpers, prefix:"r", screen:CONFIG.screen, status:{items:[
    {name:"Washer",entity:"sensor.wash",dishwasher:{entity:"sensor.wash",phase:"sensor.phase",program:"sensor.program",duration:"sensor.elapsed",remaining:"sensor.left"}},
    {name:"Printer",entity:"sensor.print",printer:{progress:"sensor.percent",layer:"sensor.layer",layers:"sensor.layers",stage:"sensor.stage"}}
  ]}};
  const app = appOf(hass, config);
  assert.match($(app,"[data-machine=dish]").textContent,/Rinse/);
  assert.match($(app,"[data-machine=dish]").textContent,/Eco/);
  assert.match($(app,"[data-machine=printer]").textContent,/5.*40/);
  assert.equal($(app,"[data-machine=printer] progress").value,45);
  assert.deepEqual(hass.calls,[]);
  click($(app,"[data-machine=printer]"));
  assert.ok($(app,".sheet.on [data-history]"));
  app.hass = {...hass,states:{...hass.states,"sensor.print":st("failed")}};
  assert.equal($(app,".sheet .sh span").textContent,$(app,".sheet .big").textContent);
  app.remove();
  assert.ok(!rail(appOf(hassOf({hidden:"sensor.print,sensor.wash"}),config)).includes("controls"));
});

test("all-off never operates a hidden group via a shared scene", () => {
  const hass = hassOf({hidden:"light.office"});
  hass.states["scene.all_off"] = st("unknown");
  const app = appOf(hass);
  click(inner(app,"[data-alloff]"));
  assert.deepEqual(hass.calls,[["light.turn_off",{entity_id:["light.living"]}]]);
});

test("a player with volume only offers no unsupported transport or power", () => {
  const hass = hassOf();
  hass.states["media_player.living"] = st("idle",{source:"Optical",supported_features:4});
  const app = appOf(hass);
  assert.ok(inner(app,"[data-do=play]").disabled);
  assert.ok(inner(app,"[data-do=standby]").disabled);
  assert.match(inner(app,"[data-go=music]").textContent,/Optical/);
});

test("the registry arriving after mount refreshes Controls and the open printer sheet", () => {
  const hass = hassOf();
  Object.assign(hass.states, {"sensor.job":st("running"), "sensor.layer":st(4), "sensor.total":st(20)});
  const app = appOf(hass, {...CONFIG,status:{items:[{entity:"sensor.job",name:"Printer",printer:{entity:"sensor.job"}}]}});
  click($(app, "[data-machine=printer]"));
  const entities = Object.fromEntries([["sensor.job","job"],["sensor.layer","current_layer"],["sensor.total","total_layers"]]
    .map(([entity_id,translation_key]) => [entity_id,{entity_id,translation_key,device_id:"printer"}]));
  app.hass = {...hass,entities};
  assert.match($(app,".sheet .cells").textContent,/4 \/ 20/);
  app.hass = {...hass,entities,states:{...hass.states,"sensor.layer":st(5)}};
  assert.match($(app,".sheet .cells").textContent,/5 \/ 20/);
  assert.match($(app,"[data-machine=printer]").textContent,/5.*20/);
});

test("NG follows a timer across pages and never resets a running timer with a preset", async () => {
  const h = hassOf(), app = appOf(h);
  h.callApi = async () => h.states["timer.kitchen"];
  click(inner(app, "[data-timers]"));
  click($(app, "[data-min='10']"));
  await settle();
  assert.deepEqual(services(h), [["timer.start", {entity_id:"timer.kitchen", duration:"00:10:00"}]]);
  const set = (state) => {
    app.hass = { ...h, states: { ...h.states, "timer.kitchen": st(state, {remaining:"0:04:12"}) } };
  };
  set("active");
  assert.ok(!$(app, "[data-min]"));
  click($(app, "[data-timer-pill]"));
  click($(app, "[data-do=pause]"));
  set("paused");
  assert.match($(app, "[data-timer-pill]").textContent, /4:12/);
  click($(app, "[data-timer-pill]"));
  click($(app, "[data-do=resume]"));
  set("active");
  click($(app, "[data-timer-pill]"));
  click($(app, "[data-do=cancel]"));
  assert.deepEqual(services(h).slice(1), ["pause","start","cancel"].map(action=>["timer."+action, {entity_id:"timer.kitchen"}]));
  set("idle");
  assert.ok(!$(app, "dialog[open]"));
  assert.ok(!$(app, "[data-timer-pill]"));
});

test("a late Frame host exposes Settings, owns audio and receives only the displayed alarm run", async () => {
  const h = hassOf({page:"settings"});
  const messages = [], collect = e => messages.push(e.detail);
  const timer = { subjectId:"test", runId:"run1", state:"idle", outcome:"completed", acknowledged:false,
    alarmDeviceId:null, remainingSeconds:0, deadline:null, stateRevision:"rev" };
  h.callWS = async () => ({version:1, installationId:"example",asOf:new Date().toISOString(),
    timers:[{entity:"timer.kitchen",label:"Tea",timer}]});
  const app = appOf(h);
  assert.ok(!$(app, "[data-frame-open]"));
  window.addEventListener("domosenso-frame-ng", collect);
  window.addEventListener("domosenso-frame-timer-dismiss", collect);
  try {
    window.__domosensoFrameShell = {version:1};
    window.__domosensoFrameTimerHost = {version:1,managed:true,badgeHandoff:true};
    window.dispatchEvent(new window.CustomEvent("domosenso-frame-timer-host", {detail:window.__domosensoFrameTimerHost}));
    await settle();
    assert.ok($(app, "dialog[open] [data-do=dismiss]"));
    assert.ok(messages.some(m => m.shown?.[0]?.runId === "run1"));
    click($(app, "[data-do=dismiss]"));
    assert.ok(messages.some(m=>m.subjectId==="test" && m.runId==="run1"));
    assert.ok(!$(app,"dialog[open]"));
    click($(app, "[data-frame-open]"));
    assert.equal(messages.at(-1).action, "open");
    app.remove();
    assert.equal(messages.at(-1).action, "release");
  } finally {
    app.remove();
    delete window.__domosensoFrameShell;
    delete window.__domosensoFrameTimerHost;
    window.removeEventListener("domosenso-frame-ng", collect);
    window.removeEventListener("domosenso-frame-timer-dismiss", collect);
  }
});

test("older Frame has its native badge but can still control a running helper from NG", () => {
  window.__domosensoFrameTimerHost = {version:1,managed:true};
  try {
    const h=hassOf();
    h.states["timer.kitchen"]=st("active",{remaining:"0:04:12"});
    const app=appOf(h);
    assert.equal($(app,"[data-timer-pill]"),null);
    assert.equal($(app,"[data-widget=timers]").hidden,false);
    click(inner(app,"[data-timers]"));
    click($(app,"[data-do=pause]"));
    assert.deepEqual(services(h),[["timer.pause",{entity_id:"timer.kitchen"}]]);
    app.remove();
  } finally { delete window.__domosensoFrameTimerHost; }
});

test("Ambient machine navigation consumes a request once and cancels on navigation", async () => {
  registerPage("status",(await import("./status.js")).STATUS);
  const hass = hassOf({ui:"ambient"});
  hass.states["input_text.r_rots"] = st("overview,status");
  hass.states["sensor.job"] = st("running");
  const target = {kind:"printer",entity:"sensor.job"};
  const app = appOf(hass, {...CONFIG,status:{items:[{entity:target.entity,name:"Printer",printer:{entity:target.entity}}]}});
  app._goMachine(target);
  app._go("controls");
  await Promise.resolve();
  assert.equal(app._sheet,null);
  app._goMachine(target);
  await Promise.resolve();
  assert.equal(app._sheet?.id,"status.printer");
  assert.equal(hass.calls.some(([domain])=>domain==="switch"),false);
});

function timerEditor(state = "idle") {
  const h = hassOf(), entity = "timer.kitchen";
  const run = { ...st(state, {remaining:"0:02:00"}), context:{id:"first"} };
  h.states[entity] = run;
  h.callApi = async (method, path) => {
    assert.deepEqual([method, path], ["GET", "states/" + entity]);
    return run;
  };
  const app = appOf(h);
  const press = op => click($(app, "[data-do=" + op + "]"));
  const type = (hours, minutes, seconds) => {
    for (const [name,value] of Object.entries({hours,minutes,seconds})) {
      const field = $(app, "[name=" + name + "]");
      field.value = value;
      field.dispatchEvent(new window.Event("input", {bubbles:true}));
    }
  };
  click(state === "idle" ? inner(app, "[data-timers]") : $(app, "[data-timer-pill]"));
  if (state !== "idle") press("replace");
  return {h,app,entity,run,type,press};
}

test("test_ng_timer_custom_duration_and_replace: strict input and one start, including the Frame limits", async () => {
  for (const [hours,minutes,seconds,duration] of [["1","07","3","01:07:03"],["","","1","00:00:01"],["24","0","0","24:00:00"]]) {
    const {h,app,type,press,entity} = timerEditor();
    for (const bad of [["","",""],["0","0","0"],["0","60","0"],["","","60"],["24","0","1"],
                       ["25","",""],["","1e1",""],["","-1",""],["","1.5",""],["","x","1"]]) {
      type(...bad);
      assert.equal($(app, "[data-do=start]").disabled, true);
      press("start");
    }
    type(hours,minutes,seconds);
    app.hass = {...h};
    const start = $(app, "[data-do=start]");
    click(start);
    click(start);
    await settle();
    assert.deepEqual(services(h), [["timer.start", {entity_id:entity,duration}]]);
    app.remove();
  }
});

test("active and paused runs require confirmation, with a safe way back for presets and custom times", async () => {
  for (const state of ["active","paused"]) {
    const {h,app,type,press,entity} = timerEditor(state);
    click($(app,"[data-min='20']"));
    assert.match($(app,"[data-do=confirm]").textContent,/20:00/);
    press("keep");
    assert.deepEqual(services(h), []);
    press("replace");
    type("","7","15");
    press("start");
    assert.deepEqual(services(h), []);
    const confirm = $(app, "[data-do=confirm]");
    click(confirm);
    click(confirm);
    await settle();
    assert.deepEqual(services(h), [["timer.start",{entity_id:entity,duration:"00:07:15"}]]);
    app.remove();
  }
});

test("replacement checks both HA and the live selection, even across an in-flight read", async () => {
  for (const change of ["server","local","paused","offline","unavailable","close","error","newer"]) {
    const {h,app,entity,run,press} = timerEditor("active");
    const next = {...run, context:{id:"second"}};
    let resolve;
    h.callApi = () => new Promise((ok,fail) => { resolve = ok; if (change === "error") fail(Error("lost")); });
    click($(app,"[data-min='5']"));
    if (change === "local") h.states[entity] = next;
    press("confirm");
    if (change === "close") press("close");
    if (change === "offline") app.hass = {...h,connection:{connected:false}};
    if (["paused","unavailable","newer"].includes(change)) {
      app.hass = {...h, states:{...h.states,[entity]:change === "newer" ? next : st(change)}};
    }
    resolve?.(change === "server" ? next : run);
    await settle();
    assert.deepEqual(services(h), [], change);
    app.remove();
  }
});

test("a custom start cannot turn into a replacement or start an unavailable helper", async () => {
  for (const state of ["active", "unavailable", "paused"]) {
    const {h,app,entity,type,press} = timerEditor();
    type("","7","");
    h.states[entity] = st(state);
    press("start");
    await settle();
    assert.deepEqual(services(h), []);
    app.remove();
  }
});

test("an idle screen rechecks HA before starting a preset or a custom duration", async () => {
  for (const state of ["active", "paused", "unavailable"]) {
    for (const preset of [true,false]) {
      const {h,app,type,press} = timerEditor();
      h.callApi = async () => st(state);
      if (preset) click($(app, "[data-min='5']"));
      else { type("","7",""); press("start"); }
      await settle();
      assert.deepEqual(services(h), [], state);
      assert.ok($(app, ".timer-dialog [role=status]"));
      app.remove();
    }
  }
});

test("another timer changing does not truncate a duration being entered", async () => {
  for (const state of ["idle","paused"]) {
    const h = hassOf(), entity = "timer.kitchen";
    h.states[entity] = st(state);
    h.states["timer.office"] = st("idle");
    h.callApi = async () => h.states[entity];
    const app = appOf(h, {...CONFIG,timers:[...CONFIG.timers,{entity:"timer.office",label:"Office"}]});
    click(state === "idle" ? inner(app,"[data-timers]") : $(app,"[data-timer-pill]"));
    if (state === "paused") click($(app,".replace"));
    const fill = (name,value) => {
      const field = $(app,"[name=" + name + "]");
      field.value = value;
      field.dispatchEvent(new window.Event("input",{bubbles:true}));
    };
    $(app,"[name=hours]").focus();
    app.hass = {...h,states:{...h.states,"timer.office":st("paused")}};
    assert.ok($(app,"[name=hours]") === app.shadowRoot.activeElement);
    fill("hours","1");
    fill("minutes","7");
    const minutes = $(app,"[name=minutes]");
    minutes.focus();
    minutes.setSelectionRange(0,1);
    app.hass = {...h,states:{...h.states,"timer.office":st("active")}};
    const restored = $(app,"[name=minutes]");
    assert.ok(restored === app.shadowRoot.activeElement);
    assert.deepEqual([restored.selectionStart,restored.selectionEnd],[0,1]);
    fill("seconds","5");
    click($(app,".timer-dialog .start"));
    if (state === "paused") click($(app,".confirm"));
    await settle();
    assert.deepEqual(services(h), [["timer.start",{entity_id:entity,duration:"01:07:05"}]]);
    app.remove();
  }
});

test("a pending start visibly locks conflicting actions until closed", async () => {
  const h = hassOf();
  h.states["timer.office"] = st("active");
  let finish;
  h.callApi = () => new Promise(ok => { finish = ok; });
  const app = appOf(h, {...CONFIG,timers:[...CONFIG.timers,{entity:"timer.office",label:"Office"}]});
  click($(app,"[data-timer-pill]"));
  click($(app,"[data-min='5']"));
  assert.ok($(app,'.timer-dialog[aria-busy=true]'));
  assert.ok($(app,".timer-dialog .cancel").disabled);
  assert.ok($(app,".timer-dialog input").disabled);
  click($(app,".timer-dialog .close"));
  finish(h.states["timer.kitchen"]);
  await settle();
  assert.deepEqual(services(h), []);
  click($(app,"[data-timer-pill]"));
  assert.ok(!$(app,".timer-dialog .cancel").disabled);
  assert.ok(!$(app,".timer-dialog input").disabled);
});

test("invalidating a draft never directs the next digit into a cleared duration", () => {
  for (const change of ["offline","revision","account"]) {
    const {app,h,entity,type} = timerEditor();
    const minutes = $(app,"[name=minutes]");
    minutes.focus();
    type("","1","");
    if (change === "offline") {
      app.hass = {...h,connection:{connected:false}};
      assert.ok($(app,"[name=minutes]").disabled);
      app.hass = {...h,connection:{connected:true}};
    } else if (change === "account") app.hass = {...h,user:{id:"new"}};
    else app.hass = {...h,states:{...h.states,[entity]:{...st("idle"),context:{id:"new"}}}};
    const empty = $(app,"[name=minutes]");
    assert.equal(empty.value, "");
    assert.ok(app.shadowRoot.activeElement !== empty);
    assert.ok($(app,".timer-dialog .start").disabled);
    assert.deepEqual(services(h), []);
    app.remove();
  }
});
