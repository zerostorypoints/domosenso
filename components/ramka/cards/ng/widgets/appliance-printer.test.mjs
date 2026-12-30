// A 3D printer (SPEC-121): its readings, its words, and what of the machines needs somebody.
import test from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { displayWord, lines, machineIds, machines, meterIds, needing, needsUntil, progress, sentence, spaces } from "./appliance-data.js";
import en from "../../../translations/en.json" with { type: "json" };
import de from "../../../translations/de.json" with { type: "json" };
import pl from "../../../translations/pl.json" with { type: "json" };

const NOW = new Date(2026, 11, 6, 14, 32);
const iso = (h, m) => new Date(2026, 11, 6, h, m).toISOString();
const PRINT = { entity: "sensor.p_status", progress: "sensor.p_progress", remaining: "sensor.p_remaining", layer: "sensor.p_layer", layers: "sensor.p_layers", stage: "sensor.p_stage", task: "sensor.p_task" };
const READ = { "sensor.p_status": "running", "sensor.p_progress": "42", "sensor.p_layer": "84", "sensor.p_layers": "210", "sensor.p_stage": "printing", "sensor.p_task": "vase.3mf" };
function world(sensors, read = {}, lang = "en") {
  const states = {};
  for (const [id, state, over] of sensors) states[`sensor.appliances_${id}`] = { state, attributes: { component: "appliances", id, kind: id, order: Object.keys(states).length, controls: {}, readings: {}, contact: true, door: null, ...over } };
  for (const [id, v] of Object.entries(read)) states[id] = v?.state !== undefined ? v : { state: v, attributes: {} };
  return makeContext({ hass: { language: lang, states }, config: { appliances_page: true, screen: {} }, size: { w: 1280, h: 800 } });
}
const printer = (state = "running", over = {}, read = {}, lang) => {
  const ctx = world([["printer_3d", state, { print: PRINT, area: "office", area_name: "Office", since: iso(13, 0), phase: state === "running" ? "print" : null, ...over }]], { ...READ, ...read }, lang);
  return { ctx, m: machines(ctx)[0] };
};
const said = (...a) => { const { ctx, m } = printer(...a); return lines(ctx, m, NOW); };

test("a print: how far, how long, which layer", () => {
  const { ctx, m } = printer("running", { ends: iso(15, 2) });
  assert.deepEqual(m.print, { percent: 42, layer: [84, 210], stage: null, task: "vase.3mf" });
  const s = lines(ctx, m, NOW);
  assert.deepEqual([s.phase, s.big, s.small], ["Printing", "30\u00a0min", ["42% · layer 84/210", "ends 15:02"]]);
  assert.equal(progress(m, NOW), .42);
  assert.equal(sentence(ctx, spaces(ctx)[0], NOW), `${m.name} is printing`);
});
test("without an end the time left gives it, from the moment it was told", () => {
  const { m } = printer("running", {}, { "sensor.p_remaining": { state: "1.5", attributes: { unit_of_measurement: "h" }, last_changed: iso(14, 2) } });
  assert.equal(m.ends.toISOString(), iso(15, 32));
  assert.equal(printer("done", {}, { "sensor.p_remaining": { state: "0", attributes: {}, last_changed: iso(14, 2) } }).m.ends, null);
});
test("with neither, the percent is what matters", () => {
  assert.deepEqual([said().phase, said().big], ["Printing", "42%"]);
  const { ctx, m } = printer();
  assert.equal(displayWord(ctx, m), "42%");
});
test("a stage in the printer's own words stands for the phase", () => {
  assert.equal(said("running", { ends: iso(15, 2) }, { "sensor.p_stage": "changing_filament" }).phase, "Changing filament");
});
for (const gone of ["unknown", "unavailable", "", "abc"]) test(`a reading that is "${gone}" is left out`, () => {
  const { ctx, m } = printer("running", {}, { "sensor.p_progress": gone, "sensor.p_layer": gone, "sensor.p_task": gone === "abc" ? "unknown" : gone, "sensor.p_stage": "unknown", "sensor.p_remaining": gone });
  assert.deepEqual(m.print, { percent: null, layer: null, stage: null, task: null });
  const s = lines(ctx, m, NOW);
  assert.deepEqual([s.phase, s.big, m.ends, progress(m, NOW), displayWord(ctx, m)], ["", "Printing", null, null, "ON"]);
  assert.doesNotMatch(JSON.stringify(s), /NaN|undefined|null|layer/);
});
test("a printer with nothing named beside its state", () => {
  const { ctx, m } = printer("running", { print: { entity: "sensor.p_status" } });
  assert.deepEqual([lines(ctx, m, NOW).big, m.print.percent], ["Printing", null]);
});
test("done is a print to take off, at a hundred percent; a pause keeps how far it is", () => {
  const { ctx, m } = printer("done", { finished: iso(14, 0) });
  assert.deepEqual([m.print.percent, lines(ctx, m, NOW).big, sentence(ctx, spaces(ctx)[0], NOW)], [100, "Print is ready", `${m.name} has a finished print`]);
  assert.deepEqual(said("paused").small, ["42% · layer 84/210", "started 13:00"]);
  assert.deepEqual([printer("ready").m.print.percent, printer("offline").m.print.percent], [null, null]);
});
test("its readings are watched", () => {
  assert.deepEqual(Object.values(PRINT).filter((id) => !meterIds(printer().m).includes(id)), []);
});
test("a washer has no print", () => assert.equal("print" in machines(world([["washer", "running", {}]]))[0], false));

// ---- What needs somebody
const names = (ctx, now = NOW) => needing(ctx, now).map((m) => `${m.id}:${m.state}`);
test("who needs somebody: done, paused, in error, of what has to be emptied", () => {
  const f = { finished: iso(14, 0) };
  assert.deepEqual(names(world([["washer", "done", f], ["dryer", "paused", {}], ["dishwasher", "error", {}], ["washer_dryer", "running", {}], ["printer_3d", "done", { ...f, print: PRINT }],
    ["kettle", "done", f], ["oven", "done", f], ["coffee_machine", "done", f], ["speaker", "paused", {}], ["fridge", "cooling", {}], ["toaster", "done", { ...f, runs: true }]])),
  ["dishwasher:error", "washer:done", "dryer:paused", "printer_3d:done"], "a fault first");
  assert.deepEqual(names(world([["washer", "ready", {}], ["dryer", "delayed", {}], ["dishwasher", "offline", {}]])), []);
});
test("done goes when the door was opened, and where no door is known after two hours", () => {
  const shut = world([["washer", "done", { finished: iso(9, 0), door: "closed" }]]), blind = world([["dishwasher", "done", { finished: iso(12, 33) }]]);
  assert.deepEqual([names(shut), needsUntil(shut, NOW)], [["washer:done"], null]);
  assert.deepEqual([names(blind), needsUntil(blind, NOW)?.valueOf()], [["dishwasher:done"], new Date(2026, 11, 6, 14, 33).getTime()]);
  assert.deepEqual(names(blind, new Date(2026, 11, 6, 14, 33)), []);
});
test("without the page Appliances nobody is named", () => {
  const ctx = world([["washer", "done", { finished: iso(14, 0) }]]);
  ctx.config.appliances_page = false;
  assert.deepEqual(names(ctx), []);
});
test("every language has the printer's words", () => {
  for (const [lang, all] of Object.entries({ en, de, pl })) {
    const a = all.ng.appliances;
    for (const run of ["this", "last"]) assert.equal(typeof all.ng.device.run[run].printer_3d, "string", lang);
    for (const [group, keys] of Object.entries({ kind: ["printer_3d"], mid: ["printer_3d"], phase: ["prepare", "print"], says: ["prepare", "print", "lift"], all: ["prepare", "print", "lift"] }))
      for (const k of keys) assert.equal(typeof a[group][k], "string", `${lang} ${group}.${k}`);
    for (const k of ["unload_print", "at_layer"]) assert.equal(typeof a[k], "string", `${lang} ${k}`);
  }
});

test("the ids to watch: the sensor, what its print names, and what the printer's device has beside it; the registry is walked once", () => {
  const st = (state, attributes = {}) => ({ state, attributes });
  let walks = 0;
  const entities = new Proxy({ "sensor.job": { entity_id: "sensor.job", device_id: "d" }, "sensor.x_current_layer": { entity_id: "sensor.x_current_layer", device_id: "d", translation_key: "current_layer" } },
    { ownKeys: (o) => { walks += 1; return Reflect.ownKeys(o); } });
  const states = { "sensor.appliances_washer": st("ready", { component: "appliances", id: "washer", kind: "washer" }),
    "sensor.appliances_p": st("running", { component: "appliances", id: "p", kind: "printer_3d", print: { entity: "sensor.job", progress: "sensor.pct" } }) };
  const c = makeContext({ hass: { language: "en", states, entities }, config: { appliances_page: true, screen: {} }, size: { w: 1280, h: 800 } });
  assert.deepEqual(machineIds(c).sort(), ["sensor.appliances_p", "sensor.appliances_washer", "sensor.job", "sensor.pct", "sensor.x_current_layer"]);
  const m = machines(c).find((m) => m.kind === "printer_3d");
  assert.equal(m.printer.layer, "sensor.x_current_layer");
  assert.ok(meterIds(m).includes("sensor.x_current_layer"));
  const once = walks;
  machineIds(c); machineIds(c);
  assert.equal(walks, once);
});
test("after a pause the time left counts from when it went on", () => {
  const now = Date.now(), iso = (min) => new Date(now + min * 60000).toISOString();
  const of = (resumed) => machines(makeContext({ hass: { language: "en", states: { "sensor.left": { state: "90", attributes: { unit_of_measurement: "min" }, last_changed: iso(-120) },
    "sensor.appliances_p": { state: "running", last_changed: iso(resumed), attributes: { component: "appliances", id: "p", kind: "printer_3d", print: { entity: "sensor.job", remaining: "sensor.left" } } } } }, config: { appliances_page: true, screen: {} }, size: { w: 1280, h: 800 } }))[0].ends;
  assert.equal(of(-1).getTime(), Date.parse(iso(89)));
  assert.equal(of(-300).getTime(), Date.parse(iso(-30)));
});
