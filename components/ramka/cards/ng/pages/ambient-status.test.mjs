import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { demoHass, hostOf } from "../widgets/testing/demo.mjs";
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
