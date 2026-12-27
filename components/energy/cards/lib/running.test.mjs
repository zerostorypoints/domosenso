import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { advice, all, HOME, load, mountCard, state, words } from "../testing/home.mjs";
import { clearMachines } from "./device-list.js";
import "../energy-now-card.js";
import "../energy-advice-card.js";

const NOW = new Date(2026, 5, 15, 16, 0).getTime(), ago = (min) => new Date(NOW - min * 60e3).toISOString();
const machine = (value, over = {}, id = "washer") => ({ [`sensor.appliances_${id}`]: state(value, { component: "appliances", id, kind: "washer", label: null, order: 0, runs: true, readings: {}, ...over }) });
const ADVICE = { "sensor.energy_advice": advice(load("washer", "now", { reason: "sun" })) };
const part = (states) => { const c = mountCard("energy-now-card", { ...HOME, ...ADVICE, ...states }, { config: { parts: ["loads"] } }); return { card: c, text: words(c), lead: all(c, "[data-lead]")[0]?.dataset.lead ?? null }; };
const told = (states) => { const c = mountCard("energy-advice-card", { ...ADVICE, ...states }); return { text: words(c), verdict: all(c, ".head")[0].dataset.verdict }; };
beforeEach(() => clearMachines());

// What a machine does -> [the lead of the Now card, its words, the advice's words]; null: the advice to start stands.
const TABLE = [
  ["running", { since: ago(30), phase: "rinse" }, "runs", /rinsing Washing machine · from 15:30/, /Washing machine running/],
  ["paused", { since: ago(30), phase: "rinse" }, "runs", /paused Washing machine · from 15:30/, /Washing machine paused/],
  ["delayed", { starts: new Date(NOW + 2 * 3600e3).toISOString() }, null, /Washing machine starts at 18:00/, /Washing machine starts at 18:00/],
  ["delayed", {}, null, /Washing machine start is planned/, /Washing machine start is planned/],
  ["error", { since: ago(30) }, null, /Washing machine fault/, /Washing machine fault/],
  ["done", { finished: ago(5), since: ago(90) }, "done", /done Washing machine · 5 min ago/, /Washing machine done/],
  ["done", { finished: ago(61), since: ago(90) }, null, null, null],
  ["ready", { finished: ago(5) }, null, null, null], ["off", {}, null, null, null], ["offline", {}, null, null, null],
];
test("each state of a machine in both cards; no advice to start one that is busy", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  for (const [value, over, lead, now, says] of TABLE) {
    const a = part(machine(value, over)), b = told(machine(value, over)), name = `${value} ${JSON.stringify(over)}`;
    assert.equal(a.lead, lead, name);
    if (now) assert.match(a.text, now, name); else assert.doesNotMatch(a.text, /done|fault|running|paused|starts/, name);
    if (says) { assert.match(b.text, says, name); assert.doesNotMatch(b.text, /Good moment/, name); assert.equal(b.verdict, "any"); } else assert.match(b.text, /Good moment now/, name);
  }
});
test("appliances decides for a machine that both know; what only energy knows is as before", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const old = (id) => ({ "sensor.energy_appliances": state(1, { appliances: [{ id, label: null, running: true, since: ago(10), finished: null, phase: null, ends: null }] }) });
  assert.doesNotMatch(part({ ...machine("ready"), ...old("washer") }).text, /running/);
  assert.match(part({ ...machine("ready"), ...old("dryer") }).text, /running Dryer · from 15:50/);
});
test("a machine that works beside a paused one is the sentence; a paused picture stands still", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const both = part({ ...machine("paused", { since: ago(5) }), ...machine("running", { since: ago(60), kind: "dishwasher", order: 1 }, "dishwasher") });
  assert.match(both.text, /running Dishwasher · from 15:00 Washing machine paused/);
  assert.equal(all(both.card, "[data-load=washer] .turn").length, 0);
});
test("a machine named by nobody is called by its kind; a speaker, an air conditioner and a TV are no load", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const text = part({ ...machine("running", { since: ago(5) }, "w2"), ...machine("playing", { kind: "speaker", runs: false, label: "Radio" }, "radio"), ...machine("cool", { kind: "air_conditioner", runs: false, label: "Cooler" }, "ac"), ...machine("on", { kind: "tv", runs: false, label: "Telly" }, "tv") }).text;
  assert.match(text, /running Washing machine/);
  assert.doesNotMatch(text, /Radio|Telly|w2/);
});
test("a new state of a machine redraws both cards", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  for (const name of ["energy-now-card", "energy-advice-card"]) {
    const card = mountCard(name, { ...HOME, ...ADVICE, ...machine("ready") });
    card.hass = { ...card._hass, states: { ...card._hass.states, ...machine("paused", { since: ago(1) }) } };
    assert.match(words(card), /paused/, name);
  }
});
test("a tap on a machine tells which; answered, it goes no further", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { card } = part({ ...machine("running", { since: ago(5), readings: { power: "sensor.w" } }), "sensor.energy_advice": advice(load("washer", "now"), load("oven", "any")) }), got = [];
  let clicks = 0, answer = true;
  const count = () => { clicks++; }, listen = (e) => { got.push(e.detail); if (answer) e.preventDefault(); };
  document.body.addEventListener("click", count);
  document.body.addEventListener("domosenso-device", listen);
  all(card, "[data-load=washer]")[0].click();
  assert.deepEqual([clicks, got], [0, [{ machine: "washer", stat: null, rate: "sensor.w", name: "Washing machine" }]]);
  answer = false;
  all(card, "[data-load=washer]")[0].click();
  all(card, "[data-load=oven]")[0].click();
  assert.deepEqual([clicks, got.length], [2, 2]);
  document.body.removeEventListener("click", count);
  document.body.removeEventListener("domosenso-device", listen);
});
test("where nothing tells the work of a machine, energy's own input does", () => {
  const own = { "sensor.energy_appliances": state(1, { appliances: [{ id: "washer", label: "Washer", running: true, since: ago(30) }] }) };
  assert.equal(part({ ...machine("no_data"), ...own }).lead, "runs");
});
