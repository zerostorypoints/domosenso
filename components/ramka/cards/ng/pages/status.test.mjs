import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hostOf, NOW } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { pageOf } from "../shell/pages.js";
import { sheetOf } from "../shell/sheets.js";
import { clearHistory } from "../widgets/history.js";
import { tilesOf, clearStatusSeries } from "./status.js";

const page = pageOf("status");
const at = (h, m = 0) => new Date(2026, 11, 6, h, m);
const st = (state, attributes = {}, changed = at(20)) => ({ state: String(state), attributes, last_changed: changed.toISOString(), last_updated: changed.toISOString() });

const DISH = { entity: "sensor.dish_status", claimable: "binary_sensor.dish_claim", cycles: "sensor.dish_cycles", program: "sensor.dish_program",
  phase: "sensor.dish_phase", duration: "sensor.dish_elapsed", remaining: "sensor.dish_remaining", energy: "sensor.dish_energy", running_state: "in_use" };
const PRINTER = { entity: "sensor.printer_status", label: "3D printer", remaining: "sensor.printer_remaining", progress: "sensor.printer_progress", task: "sensor.printer_task" };
const EVENTS = [{ measurement: "sensor.media_power", label: "Oven", display: "bands", rules: [{ state: "open", when: { "switch.oven": ["on"] } }, { state: "closed", when: { "switch.oven": ["off"] } }] }];
const BASE = {
  screen: { id: "wall" },
  status: { columns: 4, lang: "en", trend_events: EVENTS, items: [
    { name: "Dishwasher", entity: DISH.entity, dishwasher: DISH },
    { name: "3D printer", entity: PRINTER.entity, printer: PRINTER },
    { name: "Balcony door", entity: "binary_sensor.balcony", icon: "mdi:door", states: { on: "Open", off: "Closed" }, active: ["on"] },
    { name: "Front door", entity: "lock.front", states: { locked: "Locked", unlocked: "Unlocked", jammed: "Jammed" } },
    { name: "Terrace", entity: "cover.terrace", states: { open: "Extended", closed: "Retracted" } },
    { name: "Living room", entity: "light.living", kind: "light" },
    { name: "Office", entity: "light.office", kind: "light" },
    { name: "Kitchen", entity: "light.kitchen", kind: "light" },
    { name: "Media", entity: "sensor.media_power", decimals: 0, history: true },
  ] },
  mains: { power: "sensor.media_power", voltage: "sensor.media_voltage" },
  power_meters: [{ name: "Desk", entity: "sensor.desk_power" }],
};

function states(over = {}) {
  return {
    [DISH.entity]: st("in_use", {}, at(20, 49)), [DISH.cycles]: st(2), [DISH.claimable]: st("off"), [DISH.program]: st("eco_50"), [DISH.phase]: st("drying"),
    [DISH.duration]: st(52, { unit_of_measurement: "min" }), [DISH.remaining]: st(24, { unit_of_measurement: "min" }),
    [DISH.energy]: st(0.71, { unit_of_measurement: "kWh" }),
    [PRINTER.entity]: st("running"), [PRINTER.progress]: st(62), [PRINTER.remaining]: st(70, { unit_of_measurement: "min" }), [PRINTER.task]: st("Gear"),
    "binary_sensor.balcony": st("on", {}, at(20, 59)), "lock.front": st("locked", {}, at(19, 2)), "cover.terrace": st("closed", {}, at(16, 40)),
    "light.living": st("on"), "light.office": st("on"), "light.kitchen": st("off"),
    "sensor.media_power": st(1420, { unit_of_measurement: "W", device_class: "power" }), "sensor.media_voltage": st(231, { unit_of_measurement: "V" }),
    "sensor.desk_power": st(86, { unit_of_measurement: "W" }), "switch.oven": st("off"),
    ...over,
  };
}
const H = 3600e3;
function hassOf(over = {}, calls = []) {
  return {
    language: "en", states: states(over), calls, config: { currency: "CHF" },
    formatEntityState: (s) => ({ eco_50: "Eco 50°", drying: "Drying" })[s.state] ?? s.state,
    callService: (...a) => calls.push(a),
    callWS: (req) => {
      calls.push(req);
      if (req.type === "history/history_during_period") {
        const out = {};
        for (const id of req.entity_ids) {
          if (id === "switch.oven") out[id] = [{ s: "off", lu: (NOW.getTime() - 20 * H) / 1000 }, { s: "on", lu: at(18, 5).getTime() / 1000 }, { s: "off", lu: at(19, 5).getTime() / 1000 }];
          else if (id === "sensor.media_voltage") out[id] = [{ s: "230", lu: (NOW.getTime() - 20 * H) / 1000 }, { s: "232", lu: at(18).getTime() / 1000 }];
          else out[id] = [{ s: "240", lu: (NOW.getTime() - 20 * H) / 1000 }, { s: "2400", lu: at(18, 5).getTime() / 1000 }, { s: "300", lu: at(19, 5).getTime() / 1000 }];
        }
        return Promise.resolve(out);
      }
      if (req.type === "energy/get_prefs") {
        return Promise.resolve({ device_consumption: [{ stat_consumption: "sensor.media_energy", stat_rate: "sensor.media_power" }],
          energy_sources: [{ type: "grid", flow_from: [{ stat_energy_from: "sensor.grid", number_energy_price: 0.3 }] }] });
      }
      if (req.type === "recorder/statistics_during_period" && req.types?.[0] === "change") {
        return Promise.resolve({ [req.statistic_ids[0]]: [{ start: NOW.getTime() - 2 * H, change: 1.5 }, { start: NOW.getTime() - H, change: 0.5 }] });
      }
      return Promise.resolve(Object.fromEntries(req.statistic_ids.map((id) => [id, Array.from({ length: 24 }, (_, i) => ({ start: NOW.getTime() - (24 - i) * H, mean: 300 + i * 10 }))])));
    },
  };
}
let CONFIG = BASE;
function ctxOf(hass, { config = CONFIG, ui = "dashboard", openSheet = () => {} } = {}) {
  return Object.assign(makeContext({ hass, config, navigate() {}, openSheet, size: { w: 1180, h: 820 } }), { route: { page: "status" }, ui, now: () => NOW });
}
function mountPage(ctx) {
  const host = hostOf(600, 320);
  const handle = page.mount(host, ctx, { widget() { throw new Error("no widgets"); } });
  return { host, handle };
}
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
const txt = (n) => n.textContent.replace(/\s+/g, " ").trim();
const tile = (host, kind, n = 0) => host.querySelectorAll(`.stile[data-kind="${kind}"]`)[n];

beforeEach(() => { clearHistory(); clearStatusSeries(); CONFIG = { ...BASE }; });

test("page not registered without its source: no status items, mains or power meters", () => {
  const hass = hassOf();
  assert.equal(page.available(ctxOf(hass)), true);
  assert.equal(page.available(ctxOf(hass, { config: {} })), false);
  assert.equal(page.available(ctxOf(hass, { config: { status: { items: [] } } })), false);
  assert.equal(page.available(ctxOf(hass, { config: { mains: { power: "sensor.p", voltage: "sensor.v" } } })), true);
  assert.equal(page.available(ctxOf(hass, { config: { power_meters: [{ name: "Hi-fi", entity: "sensor.hifi" }] } })), true);
});

test("one tile per entity: the lights as one tile, mains joins the power item with its voltage, a meter adds its own", () => {
  const tiles = tilesOf(BASE);
  assert.deepEqual(tiles.map((t) => t.kind), ["dish", "printer", "contact", "lock", "cover", "lights", "power", "power"]);
  assert.equal(tiles[5].items.length, 3);
  assert.equal(tiles[6].voltage, "sensor.media_voltage");
  assert.equal(tiles[7].name, "Desk");
});

test("tiles: the large value and the since-sentence; amber for what runs or is on, coral for a door left open", () => {
  const { host, handle } = mountPage(ctxOf(hassOf()));
  const door = tile(host, "contact");
  assert.equal(txt(door.querySelector(".sv")), "Open");
  assert.equal(txt(door.querySelector(".sl")), "for 14 min");
  assert.ok(door.classList.contains("bad"));
  const lock = tile(host, "lock");
  assert.equal(txt(lock.querySelector(".sv")), "Locked");
  assert.equal(txt(lock.querySelector(".sl")), "since 19:02");
  assert.ok(!lock.classList.contains("on") && !lock.classList.contains("bad"));
  assert.equal(txt(tile(host, "cover").querySelector(".sl")), "since 16:40");
  const lights = tile(host, "lights");
  assert.equal(txt(lights.querySelector(".sv")), "2 on");
  assert.equal(txt(lights.querySelector(".sl")), "Living room, Office");
  assert.equal(lights.dataset.go, "controls");
  const media = tile(host, "power");
  assert.equal(txt(media.querySelector(".title")), "Media");
  assert.equal(txt(media.querySelector(".sv")), "1.42kW");
  assert.equal(txt(media.querySelector(".sl")), "231 V");
  assert.ok(media.querySelector("svg.mini"));
  const dish = tile(host, "dish");
  assert.equal(txt(dish.querySelector(".sv")), "24min left");
  assert.equal(txt(dish.querySelector(".sl")), "Washing, Eco 50°, ready at 21:37");
  assert.equal(dish.querySelector(".pg i").style.width, "68%");
  assert.ok(dish.classList.contains("on"));
  const printer = tile(host, "printer");
  assert.equal(txt(printer.querySelector(".sv")), "62%");
  assert.equal(txt(printer.querySelector(".sl")), "Printing, 1h 10m left");
  assert.equal(printer.querySelector(".pg i").style.width, "62%");
  handle.destroy();
});

test("the sentence: an open door first, then a lock, then the dishwasher; else all is quiet", () => {
  assert.equal(page.title(ctxOf(hassOf())), "Status");
  assert.equal(page.sentence(ctxOf(hassOf())), "Balcony door has been open for 14 min");
  assert.equal(page.sentence(ctxOf(hassOf({ "binary_sensor.balcony": st("off"), "lock.front": st("unlocked", {}, at(19, 2)) }))), "Front door unlocked since 19:02");
  assert.equal(page.sentence(ctxOf(hassOf({ "binary_sensor.balcony": st("off") }))), "The dishwasher is ready at 21:37");
  assert.equal(page.sentence(ctxOf(hassOf({ "binary_sensor.balcony": st("off"), [DISH.entity]: st("off"), [DISH.claimable]: st("on") }))),
    "The dishwasher has finished: who unloaded it?");
  assert.equal(page.sentence(ctxOf(hassOf({ "binary_sensor.balcony": st("off"), [DISH.entity]: st("off"), [PRINTER.entity]: st("idle") }))),
    "Everything closed, nothing running");
});

test("a tap opens the tile's sheet in the Dashboard only, and switches nothing", () => {
  const opened = [];
  const calls = [];
  const hass = hassOf({}, calls);
  const { host, handle } = mountPage(ctxOf(hass, { openSheet: (id) => opened.push(id) }));
  tile(host, "power").click();
  tile(host, "dish").click();
  tile(host, "printer").click();
  tile(host, "lock").click();
  assert.deepEqual(opened, ["status.power", "status.dish", "status.printer"]);
  handle.update(ctxOf(hass, { ui: "ambient", openSheet: (id) => opened.push(id) }));
  tile(host, "power").click();
  assert.equal(opened.length, 3);
  assert.deepEqual(calls.filter(Array.isArray), []);
  handle.destroy();
});

test("the power sheet: power and voltage over 24 hours with the oven's band, the range's energy and cost, the ranges and meters", async () => {
  const calls = [];
  const hass = hassOf({}, calls);
  const { host, handle } = mountPage(ctxOf(hass, { openSheet() {} }));
  tile(host, "power").click();
  const sheet = sheetOf("status.power");
  const ctx = ctxOf(hass);
  assert.equal(sheet.title(ctx), "Media");
  assert.equal(sheet.sub(ctx), "power, last 24 hours");
  const box = hostOf(600, 320);
  const h = sheet.mount(box, ctx);
  await flush();
  const svg = box.querySelector("svg.pch");
  assert.ok(svg.querySelector("path.pw"));
  assert.equal(svg.querySelectorAll('path[stroke="var(--s1)"]').length, 1);
  assert.equal(svg.querySelectorAll("rect.ev").length, 1);
  assert.match([...svg.querySelectorAll("text.ev-l")].map(txt).join("|"), /^Oven open 18:05$/);
  assert.equal(txt(box.querySelector(".energy")), "This range: 2.00 kWh, 0.60 CHF");
  assert.deepEqual([...box.querySelectorAll("[data-meter]")].map(txt), ["Media", "Desk"]);
  const history = () => calls.filter((c) => c.type === "history/history_during_period").length;
  const before = history();
  h.update(ctxOf(hassOf({ "sensor.media_power": st(1500, { unit_of_measurement: "W" }) }, calls)));
  await flush();
  assert.equal(history(), before);
  box.querySelector('[data-range="4h"]').click();
  await flush();
  assert.ok(history() > before);
  assert.equal(box.querySelector('[data-range="4h"]').getAttribute("aria-pressed"), "true");
  box.querySelector('[data-meter="t7"]').click();
  await flush();
  assert.equal(box.querySelector('[data-meter="t7"]').getAttribute("aria-pressed"), "true");
  h.destroy();
  handle.destroy();
});

test("the dishwasher sheet: time left, ready at, the cycle's cells; Duty opens the classic dialog", () => {
  const hass = hassOf();
  const ctx = ctxOf(hass);
  const sheet = sheetOf("status.dish");
  assert.equal(sheet.title(ctx), "Dishwasher");
  assert.equal(sheet.sub(ctx), "Eco 50°");
  const box = hostOf();
  const h = sheet.mount(box, ctx);
  assert.equal(txt(box.querySelector(".big")), "24min left, ready at 21:37");
  assert.deepEqual([...box.querySelectorAll(".cells span")].map(txt), ["Started", "Phase", "This run"]);
  assert.deepEqual([...box.querySelectorAll(".cells b")].map(txt), ["20:49", "Drying", "0.71 kWh"]);
  assert.deepEqual([...box.querySelectorAll("[data-duty]")].map(txt), ["Details"]);
  h.destroy();
  // The claim is open: the sheet asks who unloaded; nothing opens before a tap.
  const whoBox = hostOf();
  const who = sheetOf("status.dish").mount(whoBox, ctxOf(hassOf({ [DISH.entity]: st("off"), [DISH.claimable]: st("on") })));
  assert.equal(txt(whoBox.querySelector("[data-duty]")), "Who unloaded?");
  assert.equal(document.body.querySelector("[data-ramka-dishwasher]"), null);
  whoBox.querySelector("[data-duty]").click();
  assert.ok(document.body.querySelector("[data-ramka-dishwasher]"));
  who.destroy();
  assert.equal(document.body.querySelector("[data-ramka-dishwasher]"), null);
});

test("the printer sheet: progress, the stage and time left, the print history button", () => {
  const ctx = ctxOf(hassOf());
  const sheet = sheetOf("status.printer");
  assert.equal(sheet.sub(ctx), "Printing");
  const box = hostOf();
  const h = sheet.mount(box, ctx);
  assert.equal(txt(box.querySelector(".big")), "62%");
  assert.deepEqual([...box.querySelectorAll(".cells b")].map(txt), ["1h 10m", "Gear"]);
  assert.ok(box.querySelector("[data-history]"));
  h.destroy();
});

test("grouped: sections with their titles", () => {
  const items = BASE.status.items.map((i, n) => ({ ...i, group: n < 2 ? "Devices" : "Access" }));
  CONFIG = { ...BASE, status: { ...BASE.status, grouped: true, items } };
  const { host, handle } = mountPage(ctxOf(hassOf()));
  assert.deepEqual([...host.querySelectorAll(".st-sec > h2")].map(txt), ["Devices", "Access", ""]);
  handle.destroy();
});

test("the page lists what it reads", () => {
  const { handle } = mountPage(ctxOf(hassOf()));
  for (const id of [DISH.entity, DISH.remaining, PRINTER.progress, "binary_sensor.balcony", "light.kitchen", "sensor.media_voltage", "sensor.desk_power"]) {
    assert.ok(handle.entities.includes(id), id);
  }
  handle.destroy();
});

test("a change to one tile's entity rewrites only that tile", () => {
  const hass = hassOf();
  const { host, handle } = mountPage(ctxOf(hass));
  const before = [...host.querySelectorAll(".stile")];
  const next = { ...hass, states: { ...hass.states, "light.kitchen": st("on") } };
  handle.update(ctxOf(next));
  const after = [...host.querySelectorAll(".stile")];
  assert.equal(after.length, before.length);
  const replaced = after.filter((n, i) => n !== before[i]);
  assert.equal(replaced.length, 1);
  handle.destroy();
});

test("printer registry fallback subscribes to layer changes on both page and sheet", t => {
  const hass = hassOf();
  const layer = "sensor.print_current_layer";
  hass.entities = {
    [PRINTER.entity]: {device_id:"p"},
    [layer]: {device_id:"p",entity_id:layer,translation_key:"current_layer"},
  };
  const ctx = ctxOf(hass);
  const {handle} = mountPage(ctx);
  const sheet = sheetOf("status.printer").mount(hostOf(),ctx);
  t.after(() => { handle.destroy(); sheet.destroy(); });
  assert.ok(handle.entities.includes(layer));
  assert.ok(sheet.entities.includes(layer));
});

test("failed printer wins without reordering kinds, hidden or denied targets disappear", async () => {
  const {quickTargets, visibleStatusTiles, resolveTarget} = await import("./status.js");
  const hass = hassOf({[DISH.entity]:st("program_ended"), [DISH.claimable]:st("on"), "sensor.second":st("failed")});
  const items = [...BASE.status.items,{entity:"sensor.second",printer:{entity:"sensor.second"}}];
  const make = (list, hidden=[]) => Object.assign(ctxOf(hass,{config:{status:{items:list}}}),{settings:{hidden}});
  const targets = quickTargets(make(items));
  assert.deepEqual(targets,[{kind:"dish",entity:DISH.entity},{kind:"printer",entity:"sensor.second"}]);
  assert.equal(resolveTarget(make([...items].reverse()),targets[1]).entity,"sensor.second");
  assert.equal(resolveTarget(make(items.slice(0,-1)),targets[1]),null);
  assert.equal(resolveTarget(make(items,["sensor.second"]),targets[1]),null);
  delete hass.states["sensor.second"];
  assert.equal(resolveTarget(make(items),targets[1]),null);
  assert.equal(visibleStatusTiles(make(items,["light.office"])).find(t=>t.kind==="lights").items.length,2);
  hass.states[DISH.claimable] = st("on",{current_claimers:["Alex"]});
  for (const key of ["finish","idle","cancelled","unknown","unavailable"]) {
    hass.states[PRINTER.entity] = st(key);
    assert.deepEqual(quickTargets(make(items)),[]);
  }
  hass.states[PRINTER.entity] = st("pause");
  assert.equal(quickTargets(make(items))[0].entity,PRINTER.entity);
  assert.deepEqual(quickTargets(Object.assign(make(items),{settings:{overview_hidden:["status"]}})),[]);
});

test("opening an Ambient duty request waits for an explicit choice and closes on lost access", () => {
  const hass = hassOf({[DISH.entity]:st("program_ended"),[DISH.claimable]:st("on")});
  const ctx = Object.assign(ctxOf(hass),{settings:{rotation:["status"]}});
  const {handle} = mountPage(ctx);
  try {
    handle.openTarget({entity:DISH.entity,kind:"dish",quick:true},ctx);
    assert.ok(document.querySelector("[data-ramka-dishwasher]"));
    assert.equal(hass.calls.filter(Array.isArray).length,0);
    delete hass.states[DISH.claimable];
    handle.update(ctx);
    assert.equal(document.querySelector("[data-ramka-dishwasher]"),null);
  } finally {handle.destroy();}
});

test("Ambient never promotes a backlog into a current request, even across sessions", async () => {
  const {watchDuty,quickTargets}=await import("./status.js");
  const make=id=>{
    const hass=hassOf({[DISH.entity]:st("program_ended"),[DISH.claimable]:st("off"),[DISH.cycles]:st(2)});
    hass.user={id};
    hass.services={dishwasher_duty:{claim_past_cycle:{}}};
    hass.callWS=async m=>{
      if(id!=="a")throw Error("denied");
      if(m.type==="config/entity_registry/get")return {platform:"dishwasher_duty",config_entry_id:"a",device_id:"x"};
      return {response:{timeline:[{cycle_id:"x",status:"unclaimed",finished_timestamp:at(12).toISOString(),claimers:[]}]}};
    };
    return Object.assign(ctxOf(hass),{settings:{rotation:["status"],hidden:[]}});
  };
  const hasDuty=c=>quickTargets(c).some(t=>t.kind==="dish");
  const watch=watchDuty(()=>{});
  const first=make("a");
  watch.update(first);
  await new Promise(r=>setImmediate(r));
  assert.ok(!hasDuty(first));
  const second=make("b");
  assert.ok(!hasDuty(second));
  watch.update(second);
  await new Promise(r=>setImmediate(r));
  assert.ok(!hasDuty(second));
  watch.update(first);
  await new Promise(r=>setImmediate(r));
  assert.ok(!hasDuty(first));
  delete first.hass.states[DISH.cycles];
  watch.update(first);
  assert.ok(!hasDuty(first));
  watch.destroy();
});

test("a queued shortcut follows its entity across in-place reordering", () => {
  const items=[{entity:PRINTER.entity,printer:PRINTER},{entity:"sensor.second",printer:{entity:"sensor.second"}}];
  const config={status:{items}};
  const h=hassOf({"sensor.second":st("idle")});
  const ctx=Object.assign(ctxOf(h,{config}),{settings:{rotation:["status"],hidden:[]}});
  const host=hostOf(), handle=page.mount(host,ctx);
  try {
    items.reverse();
    handle.openTarget({kind:"printer",entity:PRINTER.entity},ctx);
    assert.equal(sheetOf("status.printer").sub(ctx), "Printing");
  } finally {handle.destroy()}
});

test("a statistics dialog closes if HA withdraws the cycles entity", () => {
  const hass=hassOf({[DISH.cycles]:st(3)});
  const host=hostOf(), ctx=ctxOf(hass);
  const sheet=sheetOf("status.dish").mount(host,ctx);
  try {
    host.querySelector("[data-duty]").click();
    assert.ok(document.querySelector("[data-ramka-dishwasher]"));
    delete hass.states[DISH.cycles];
    sheet.update(ctx);
    assert.equal(document.querySelector("[data-ramka-dishwasher]"),null);
  } finally {sheet.destroy()}
});
test("failed duty refresh backs off and retries on the next Ambient pass",async t=>{
  const {watchDuty}=await import("./status.js");
  let count=0;
  const h=hassOf({[DISH.cycles]:st(2)});
  h.user={id:"test"};
  h.callWS=async m=>{
    if (m.type==="config/entity_registry/get") { count++; throw Error("offline"); }
    return {};
  };
  const ctx=Object.assign(ctxOf(h),{settings:{rotation:["status"],hidden:[]}});
  const watch=watchDuty(()=>{});
  let now=1;
  t.mock.method(Date,"now",()=>now);
  try{
    watch.update(ctx);
    await new Promise(r=>setImmediate(r));
    watch.update(ctx);
    assert.equal(count,1);
    watch.destroy();
    const {handle}=mountPage(ctx);
    await new Promise(r=>setImmediate(r));
    handle.destroy();
    watch.update(ctx);
    await new Promise(r=>setImmediate(r));
    assert.equal(count,1,"a page switch preserves the retry deadline");
    now+=61000;
    watch.update(ctx);
    await new Promise(r=>setImmediate(r));
    assert.equal(count,2);
  }finally{watch.destroy()}
});

test("Controls shows only current appliance state and drops the result when access vanishes", async () => {
  const {mountMachine} = await import("./status.js");
  const host=hostOf(), hass=hassOf({[DISH.entity]:st("program_ended"),[DISH.cycles]:st(1)});
  hass.user={id:"test-controls"};
  hass.callWS=async m=>m.type==="config/entity_registry/get"
    ? {platform:"dishwasher_duty",config_entry_id:"a",device_id:"x"}
    : {response:{timeline:[{cycle_id:"one",status:"claimed",finished_timestamp:at(10).toISOString(),
        claimed_at:at(11).toISOString(),claimers:["person.alex"]}]}};
  const ctx=ctxOf(hass);
  const handle=mountMachine(host,ctx,tilesOf(ctx.config).find(t=>t.kind==="dish"));
  try {
    await new Promise(r=>setImmediate(r));
    assert.match(host.textContent,/Unloaded/);
    assert.doesNotMatch(host.textContent,/alex/i);
    delete hass.states[DISH.cycles];
    handle.update(ctx);
    assert.doesNotMatch(host.textContent,/alex|Unloaded/i);
  } finally {handle.destroy()}
});

test("a pending Duty registry lookup never advances after withdrawal or unmount", async () => {
  const {watchDuty}=await import("./status.js");
  for (const change of ["cycles","machine","hidden","session","destroy"]) {
    const h=hassOf({[DISH.cycles]:st(2)});
    h.user={id:"before-"+change};
    let resolve, calls=0;
    h.callWS=msg=>{
      if(msg.type==="config/entity_registry/get")return new Promise(r=>{resolve=r});
      calls++;
      return Promise.resolve({response:{timeline:[]}});
    };
    const ctx=Object.assign(ctxOf(h),{settings:{rotation:["status"],hidden:[]}});
    const watch=watchDuty(()=>{});
    watch.update(ctx);
    const release=resolve;
    if(change==="destroy")watch.destroy();
    else{
      if(change==="cycles")delete h.states[DISH.cycles];
      if(change==="machine")delete h.states[DISH.entity];
      if(change==="hidden")ctx.settings.hidden=[DISH.entity];
      if(change==="session")h.user={id:"after"};
      watch.update(ctx);
    }
    release({platform:"dishwasher_duty",config_entry_id:"a",device_id:"x"});
    await new Promise(r=>setImmediate(r));
    assert.equal(calls,0,change);
    watch.destroy();
  }
});

test("a completed cycle without readable history offers live details only", async () => {
  const {quickTargets}=await import("./status.js");
  const h=hassOf({[DISH.entity]:st("program_ended"),[DISH.claimable]:st("on")});
  delete h.states[DISH.cycles];
  const ctx=Object.assign(ctxOf(h),{settings:{rotation:["status"]}});
  const host=hostOf(), sheet=sheetOf("status.dish").mount(host,ctx);
  try {
    assert.ok(!quickTargets(ctx).some(t=>t.kind==="dish"));
    assert.ok(host.querySelector(".big"));
    assert.equal(host.querySelector("[data-duty]"),null);
    h.states[DISH.cycles]=st(1);
    sheet.update(ctx);
    assert.ok(quickTargets(ctx).some(t=>t.kind==="dish"));
    assert.ok(host.querySelector("[data-duty]"));
  } finally { sheet.destroy(); }
});

test("a backlog never eclipses an unloaded machine and Status opens the cycle directly", async () => {
  const {dishOf}=await import("./status.js");
  const hass=hassOf({[DISH.entity]:st("off"),[DISH.claimable]:st("off"),[DISH.cycles]:st(2)});
  const ctx=ctxOf(hass), host=hostOf(), opened=[];
  ctx.openSheet=id=>opened.push(id);
  const read={cycles:[{cycle_id:"n",status:"claimed",claimers:["person.alex"],claimed_at:at(14).toISOString(),finished_timestamp:at(13).toISOString()},
    {cycle_id:"o",status:"unclaimed",claimers:[],finished_timestamp:at(10).toISOString()}]};
  hass.services={dishwasher_duty:{claim_past_cycle:{}}};
  const d=dishOf(ctx,DISH,read);
  assert.equal(d.key,"unloaded");
  assert.equal(d.needs,false);
  const handle=page.mount(host,ctx);
  try {
    tile(host,"dish").click();
    assert.deepEqual(opened,[]);
    assert.ok(document.querySelector("[data-ramka-dishwasher]"));
  } finally {handle.destroy();}
});

const POWER = { unit_of_measurement: "W" };
const ENERGY = {
  "sensor.energy_main_source": st("battery", {}, at(18, 20)), "sensor.energy_home_from_solar": st(0, POWER), "sensor.energy_home_from_battery": st(1240, POWER), "sensor.energy_home_from_grid": st(90, POWER),
  "sensor.energy_home_power": st(1330, POWER),
};
const ENERGY_CONFIG = { energy_page: true, status: { columns: 4, items: [{ name: "Home now", entity: "sensor.energy_home_power", decimals: 0, history: true }] } };
const roles = (host) => [...host.querySelectorAll("[data-flow]")].map((t) => t.dataset.flow);

test("status leads with the advice, then the four source tiles", () => {
  const start = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1, 8).toISOString();
  const hass = hassOf({ ...ENERGY, "sensor.energy_advice": st("wait", { loads: [{ id: "dishwasher", verdict: "wait", start }] }) });
  const { host, handle } = mountPage(ctxOf(hass, { config: ENERGY_CONFIG }));
  assert.deepEqual(roles(host), ["advice", "main", "from_solar", "from_battery", "from_grid"]);
  const texts = [...host.querySelectorAll("[data-flow]")].map(txt);
  assert.match(texts[0], /Better wait until tomorrow, 08:00/);
  assert.match(texts[1], /Battery/);
  assert.match(texts[3], /1\.2\d?\s*kW/);
  assert.equal(host.querySelector('[data-flow="main"] svg.mini').dataset.note, "since 18:20");
  assert.equal(host.querySelector('[data-flow="advice"]').dataset.go, "energy");
  assert.match(host.querySelector('[data-flow="advice"]').parentNode.getAttribute("style"), /grid-column: 1 \/ -1/);
  assert.equal(host.querySelector('[data-kind="power"]').dataset.chart, "home");
  handle.destroy();
});

test("without the input no energy tile; entities that come later bring theirs", () => {
  const plain = mountPage(ctxOf(hassOf(ENERGY), { config: { status: ENERGY_CONFIG.status } }));
  assert.deepEqual(roles(plain.host), []);
  plain.handle.destroy();
  const late = mountPage(ctxOf(hassOf(), { config: ENERGY_CONFIG }));
  assert.deepEqual(roles(late.host), []);
  assert.ok(late.handle.entities.includes("sensor.energy_main_source"));
  late.handle.update(ctxOf(hassOf(ENERGY), { config: ENERGY_CONFIG }));
  assert.deepEqual(roles(late.host), ["main", "from_solar", "from_battery", "from_grid"]);
  late.handle.destroy();
});
