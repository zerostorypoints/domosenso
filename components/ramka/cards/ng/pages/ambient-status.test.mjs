import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { demoHass, hostOf } from "../widgets/testing/demo.mjs";
import { eventVisible, shortcutHtml } from "./ambient-status.js";
import { overviewScreens, stepsOf } from "./ambient.js";

const state = s => ({state:s,attributes:{}});
const items = [
  {name:"Printer",entity:"sensor.print",printer:{entity:"sensor.print"}},
  {name:"Dishwasher",entity:"sensor.dish",dishwasher:{entity:"sensor.dish",claimable:"binary_sensor.duty",cycles:"sensor.cycles"}},
  ...Array.from({length:16},(_,i)=>({name:"Meter "+i,entity:"sensor.meter"+i,history:true})),
];
function context(mode, over={}) {
  const hass = demoHass({...Object.fromEntries(items.map(t=>[t.entity,state("12")])),
    "sensor.print":state("running"),"sensor.dish":state("program_ended"), "sensor.cycles":state("2"), "binary_sensor.duty":state("on"),...over});
  const config = {calendar:{entities:["calendar.family"]},status:{items},rooms:[{temperature:"sensor.temp"}]};
  return Object.assign(makeContext({hass,config,size:{w:1100,h:600}}),
    {settings:{event_preview:mode,rotation:["overview","status"]},placement:"far"});
}
test("preview independent of rotation and restricted to readable sources", () => {
  assert.deepEqual(["follow_rotation","show","hide"].map(m=>eventVisible(context(m))),[false,true,false]);
  assert.equal(stepsOf(context("show")).includes("calendar"),false);
  assert.equal(eventVisible(context("show",{"calendar.family":undefined})),false);
});
test("a stored list with status keeps the shortcuts, and they are conditional", () => {
  const host = hostOf(1100,460);
  host.innerHTML = shortcutHtml(context("show"));
  assert.equal(host.querySelectorAll("[data-machine-target]").length,2);
  assert.equal(shortcutHtml(context("show",{"sensor.print":state("finish"),"binary_sensor.duty":state("off")})),"");
});
test("status in a stored list is no screen; alone it leaves the overview with all its cards", () => {
  const c = context("hide");
  assert.deepEqual(stepsOf(c),["overview"]);
  c.settings.rotation = ["status"];
  assert.deepEqual(stepsOf(c),["overview"]);
  assert.equal(overviewScreens(c),null);
});
test("status alone in a stored list hides no event", () => {
  const c = context("follow_rotation");
  c.settings.rotation = ["status"];
  assert.equal(eventVisible(c),true);
  c.settings.rotation = ["status","climate"];
  assert.equal(eventVisible(c),false);
});
