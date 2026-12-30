import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { demoHass, hostOf } from "../widgets/testing/demo.mjs";
import { unloaded } from "./status.js";
import { eventVisible, shortcutHtml } from "./ambient-status.js";
import { overviewParts, overviewShown, stepsOf } from "./ambient.js";

const state = s => ({state:s,attributes:{}});
const items = [
  {name:"Printer",entity:"sensor.print",printer:{entity:"sensor.print"}},
  {name:"Dishwasher",entity:"sensor.dish",dishwasher:{entity:"sensor.dish",claimable:"binary_sensor.duty",cycles:"sensor.cycles"}},
  ...Array.from({length:16},(_,i)=>({name:"Meter "+i,entity:"sensor.meter"+i,history:true})),
];
function context(hidden=[], over={}) {
  const hass = demoHass({...Object.fromEntries(items.map(t=>[t.entity,state("12")])),
    "sensor.print":state("running"),"sensor.dish":state("program_ended"), "sensor.cycles":state("2"), "binary_sensor.duty":state("on"),...over});
  const config = {calendar:{entities:["calendar.family"]},status:{items},rooms:[{temperature:"sensor.temp"}]};
  return Object.assign(makeContext({hass,config,size:{w:1100,h:600}}),
    {settings:{overview_hidden:hidden,rotation:["overview"]},placement:"far"});
}
test("the event shows while a calendar can be read", () => {
  assert.equal(eventVisible(context()),true);
  assert.equal(eventVisible(context([],{"calendar.family":undefined})),false);
});
test("the shortcuts are a part of the overview, and they are conditional", () => {
  const host = hostOf(1100,460);
  host.innerHTML = shortcutHtml(context());
  assert.equal(host.querySelectorAll("[data-machine-target]").length,2);
  assert.equal(shortcutHtml(context(["status"])),"");
  assert.equal(shortcutHtml(context([],{"sensor.print":state("finish"),"binary_sensor.duty":state("off")})),"");
});
test("status in a stored list is no screen", () => {
  const c = context();
  c.settings.rotation = ["status"];
  assert.deepEqual(stepsOf(c),["overview"]);
});
test("the parts: what the layout and the home have, less what is left out", () => {
  const c = context(["calendar","later"]);
  assert.deepEqual(overviewParts(c),["climate","calendar","status"]);
  assert.deepEqual([...overviewShown(c)],["climate","status"]);
  c.config.status.items = c.config.status.items.slice(2);
  assert.deepEqual(overviewParts(c),["climate","calendar"], "meters need nobody");
});

// ---- SPEC-121: the machines are those of Appliances
const machine = (id, st, over = {}) => ({[`sensor.appliances_${id}`]:{state:st,attributes:{component:"appliances",id,kind:id,order:1,controls:{},readings:{},contact:true,door:null,...over}}});
const ago = min => new Date(Date.now()-min*60000).toISOString();
const home = (over, status = [], hidden = []) => { const c = context(hidden,over); c.config.status.items = status; c.config.appliances_page = true; return c; };
const seen = c => { const host = hostOf(1100,460); host.innerHTML = shortcutHtml(c); return [...host.querySelectorAll("button")].map(b => [b.dataset.appliance ?? b.dataset.kind, b.querySelector("strong").textContent]); };
test("a home whose machines are only in Appliances has the part, and a machine that waits a shortcut", () => {
  const c = home({...machine("washer","done",{finished:ago(10)}),...machine("dryer","running"),...machine("kettle","done",{finished:ago(1)})});
  assert.ok(overviewParts(c).includes("status"));
  assert.deepEqual(seen(c).map(([id]) => id),["washer"]);
  assert.equal(shortcutHtml(home(machine("washer","done",{finished:ago(10)}),[],["status"])),"");
  assert.equal(shortcutHtml(home(machine("washer","done",{finished:ago(121)}))),"", "no empty row");
  assert.ok(!overviewParts(home(machine("kettle","ready"))).includes("status"), "what nobody empties brings no part");
});
test("a dishwasher in both sources has one shortcut, who unloaded; its fault is told beside it", () => {
  const dish = [items[1]];
  assert.deepEqual(seen(home(machine("dishwasher","done",{finished:ago(5)}),dish)).map(([id]) => id),["dish"]);
  assert.deepEqual(seen(home(machine("dishwasher","error"),dish)).map(([id]) => id),["dish","dishwasher"]);
  assert.deepEqual(seen(home({...machine("dishwasher","done",{finished:ago(5)}),"binary_sensor.duty":state("off")},dish)).map(([id]) => id),["dishwasher"]);
});
test("a duty prompt never hides a different dishwasher", () => {
  const two = { ...machine("a","done",{kind:"dishwasher",finished:ago(2),readings:{power:"sensor.a_power"}}),
    ...machine("b","done",{kind:"dishwasher",finished:ago(5),readings:{power:"sensor.b_power"}}) };
  const duty = { ...items[1], dishwasher: { ...items[1].dishwasher, power:"sensor.b_power" } };
  assert.deepEqual(seen(home(two,[duty])).map(([id]) => id), ["dish","a"]);
  const virtual = { ...two, "sensor.virtual": {state:"0",attributes:{component:"energy-meter",source:"sensor.b_power"}},
    ...machine("b","done",{kind:"dishwasher",finished:ago(5),readings:{power:"sensor.virtual"}}) };
  assert.deepEqual(seen(home(virtual,[duty])).map(([id]) => id), ["dish","a"]);
  assert.deepEqual(seen(home(two,[items[1]])).map(([id]) => id), ["dish","a","b"]);
  assert.deepEqual(seen(home({...two, "sensor.appliances_b": {...two["sensor.appliances_b"],state:"running"}},[duty])).map(([id]) => id), ["dish","a"]);
});
test("once somebody said who unloaded, the same dishwasher asks nothing more", () => {
  const done = machine("dishwasher","done",{since:ago(90),finished:ago(5)});
  assert.deepEqual(seen(home({...done,"binary_sensor.duty":{state:"on",attributes:{current_claimers:["person.a"]}}},[items[1]])),[]);
  const c = home({...done,"binary_sensor.duty":state("off")},[items[1]]), d = items[1].dishwasher, since = new Date(ago(90));
  const said = (status, min) => unloaded(c,d,{cycles:[{status,finished_timestamp:ago(min)}]},since);
  assert.deepEqual([said("claimed",5),said("empty",5),said("unclaimed",5),said("claimed",900),unloaded(c,d,null,since)],[true,true,false,false,false], "the load before is not this one");
});
test("a shortcut asks the Recorder for nothing", () => {
  const c = home(machine("washer","done",{finished:ago(5),readings:{power:"sensor.energy_meter_device_washer_power",energy:"sensor.energy_meter_device_washer_energy"}}));
  let asked = 0; c.hass.callWS = async () => { asked += 1; return {}; };
  assert.equal(seen(c).length,1); assert.equal(asked,0);
});
test("the printer of Appliances stands for the one of Status", () => {
  assert.deepEqual(seen(home({},[items[0]])).map(([id]) => id),["printer"]);
  assert.deepEqual(seen(home(machine("printer_3d","running"),[items[0]])),[], "it prints: nobody is needed");
  assert.deepEqual(seen(home(machine("printer_3d","paused",{print:{entity:"sensor.print"}}),[items[0]])).map(([id]) => id),["printer_3d"]);
});
