import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { demoHass, hostOf } from "../widgets/testing/demo.mjs";
import { AMBIENT_STATUS, eventVisible, shortcutHtml } from "./ambient-status.js";
import { stepsOf } from "./ambient.js";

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
test("shortcuts are conditional and all details stay reachable after collapse", () => {
  const host = hostOf(1100,460);
  host.innerHTML = shortcutHtml(context("show"));
  assert.equal(host.querySelectorAll("[data-machine-target]").length,2);
  assert.equal(shortcutHtml(context("show",{"sensor.print":state("finish"),"binary_sensor.duty":state("off")})),"");
  host.replaceChildren();
  const h = AMBIENT_STATUS.mount(host,context("show"));
  assert.equal(host.querySelectorAll("[data-machine-target]").length,2);
  assert.ok(host.querySelector('[data-go="status"]'));
  h.update(context("show",{"sensor.print":undefined}));
  assert.doesNotMatch(host.textContent,/Printer/);
  h.destroy();
});
