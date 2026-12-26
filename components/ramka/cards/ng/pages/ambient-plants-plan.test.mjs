// Ambient's Plants and Plan screens (design v15 P-A and F-A): what each plant tile says, the
// far plan the Plan screen draws, and what "Needs doing" lists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { answerOf, pagesOf, PER_PAGE } from "./ambient-plants.js";
import { planDocOf, loadPlan, clearPlan, todoOf, AMBIENT_PLAN } from "./ambient-plan.js";
import { hostOf, tick } from "../widgets/testing/demo.mjs";

const ctxOf = (hass, config = {}) => makeContext({ hass, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });
const st = (state, attributes = {}) => ({ state: String(state), attributes });

test("a plant tile answers 'what now': water now, its need, today, tomorrow, in n days, all good, no reading", () => {
  const ctx = ctxOf(demoHass());
  assert.deepEqual(answerOf(ctx, { state: "need", rank: 0, text: "Water · More light" }), ["Water now", ""]);
  assert.deepEqual(answerOf(ctx, { state: "need", rank: 2, text: "More light · Fertilise" }), ["More light", ""], "the first need, never a list");
  assert.deepEqual(answerOf(ctx, { state: "neutral", rank: 3, m: { inDays: 0 } }), ["Water today", ""]);
  assert.deepEqual(answerOf(ctx, { state: "neutral", rank: 3, m: { inDays: 1 } }), ["Tomorrow", ""]);
  assert.deepEqual(answerOf(ctx, { state: "good", rank: 3, m: { inDays: 4 } }), ["in 4", "days"]);
  assert.deepEqual(answerOf(ctx, { state: "good", rank: 3, m: { inDays: null } }), ["All good", ""]);
  assert.deepEqual(answerOf(ctx, { state: "good", rank: 3, hydro: true, m: { inDays: 2 } }), ["All good", ""], "hydroculture has no watering day");
  assert.deepEqual(answerOf(ctx, { state: "neutral", rank: 4, m: {} }), ["No reading", ""]);
});

test("plants page by six", () => {
  assert.equal(PER_PAGE, 6);
  assert.deepEqual([0, 1, 6, 7, 12, 13].map(pagesOf), [1, 1, 1, 2, 2, 3]);
});

function planCtx(over = {}) {
  const config = {
    rooms: [{ id: "office", name: "Office", co2: "sensor.office_co2" }, { id: "living_room", name: "Living room", co2: "sensor.lr_co2" }, { id: "hall", name: "Hall" }],
    air_limits: {}, floorplan: { config: { type: "custom:floorplan-card", edit: true, layers: ["climate", "plants"], layer_choice: "one", fill: true } },
    status: { items: [{ name: "Bedroom window", entity: "binary_sensor.window" }, { name: "Hall motion", entity: "binary_sensor.motion" }, { name: "Lamp", entity: "light.lr" }] },
  };
  const hass = demoHass({
    "sensor.office_co2": st("640"), "sensor.lr_co2": st("1240"), "light.lr": st("on"),
    "binary_sensor.window": st("on", { device_class: "window" }), "binary_sensor.motion": st("on", { device_class: "motion" }), ...over,
  });
  return ctxOf(hass, config);
}

// A two-room plan: a lit living room with music, an office past the CO₂ high limit, a bedroom with an
// open window (on the plan) and a closet too small for a label.
const PLAN = { schema: 1, floors: [{ floor_id: null, points: [], rooms: [
  { area_id: "living_room", polygon: [[0, 0], [6, 0], [6, 5], [0, 5]] },
  { area_id: "office", polygon: [[6, 0], [10, 0], [10, 5], [6, 5]] },
  { area_id: "bedroom", polygon: [[0, 5], [6, 5], [6, 9], [0, 9]] },
  { area_id: "closet", polygon: [[6, 5], [7.2, 5], [7.2, 6.2], [6, 6.2]] },
  { polygon: [[10, 5], [11, 5], [11, 6]] },
], openings: [{ kind: "window", rooms: ["bedroom", null], at: [3, 9], width: 1.4, entity: "binary_sensor.bed_window" }, { kind: "door", rooms: ["office", "living_room"], at: [6, 2], width: 0.8 }] }] };

function farCtx(over = {}, { plan = PLAN } = {}) {
  const hass = demoHass({
    "sensor.lr_t": st("21.7", { device_class: "temperature" }), "sensor.office_t": st("21.4", { device_class: "temperature" }),
    "sensor.office_co2": st("1300", { device_class: "carbon_dioxide" }), "light.lr": st("on"), "media_player.lr": st("playing"),
    "binary_sensor.bed_window": st("on", { device_class: "window" }), ...over,
  });
  hass.areas = { living_room: { area_id: "living_room", name: "Living room" }, office: { area_id: "office", name: "Office" }, bedroom: { area_id: "bedroom", name: "Bedroom" } };
  hass.devices = {};
  hass.entities = Object.fromEntries(Object.entries({ "sensor.lr_t": "living_room", "light.lr": "living_room", "media_player.lr": "living_room",
    "sensor.office_t": "office", "sensor.office_co2": "office", "binary_sensor.bed_window": "bedroom" }).map(([id, area_id]) => [id, { entity_id: id, area_id }]));
  return ctxOf(hass, { floorplan: { config: { type: "custom:floorplan-card", ...(plan ? { plan } : {}) } } });
}
function mountPlan(ctx) {
  const host = hostOf(840, 600);
  const handle = AMBIENT_PLAN.mount(host, ctx);
  return { host, handle };
}

test("the plan comes inline (the harness) or from the floorplan dashboard, read once", async () => {
  assert.equal(planDocOf(farCtx().config), PLAN);
  assert.equal(planDocOf({ floorplan: { config: { type: "custom:floorplan-card" } } }), null);
  clearPlan();
  const calls = [];
  const hass = { callWS: (req) => { calls.push(req); return Promise.resolve({ views: [{ cards: [{ type: "markdown" }, { type: "custom:floorplan-card", plan: PLAN }] }] }); } };
  assert.equal(await loadPlan(hass, 0), PLAN);
  assert.equal(await loadPlan(hass, 60_000), PLAN);
  assert.deepEqual(calls, [{ type: "lovelace/config", url_path: "floorplan" }], "read once within ten minutes");
  clearPlan();
  assert.equal(await loadPlan({ callWS: () => Promise.reject(new Error("no dashboard")) }, 0), null);
  clearPlan();
});

test("the far plan: a line plan, each room in its shape, its name and a large value, state as colour only", () => {
  const { host, handle } = mountPlan(farCtx());
  const rooms = [...host.querySelectorAll("g.apl-rm")];
  assert.deepEqual(rooms.map((r) => r.dataset.area), ["living_room", "office", "bedroom", "closet", undefined], "a room without an area is drawn too");
  assert.ok(rooms.every((r) => r.querySelector("path.apl-tile") && r.querySelector("path.apl-edge")), "each room: its glow and its walls");
  assert.ok(rooms.every((r) => !/Q/.test(r.querySelector("path.apl-edge").getAttribute("d"))), "straight walls, square corners: no rounded tiles");
  const cls = (a) => rooms.find((r) => r.dataset.area === a).getAttribute("class");
  assert.equal(cls("living_room"), "apl-rm light");
  assert.equal(cls("office"), "apl-rm high");
  assert.equal(cls("bedroom"), "apl-rm");
  const glow = (a) => host.querySelector(`#${rooms.find((r) => r.dataset.area === a).querySelector("path[style]").getAttribute("style").match(/#([\w-]+)/)[1]} stop`).getAttribute("style");
  assert.match(glow("living_room"), /--tungsten/, "a lit room glows tungsten");
  assert.match(glow("office"), /--alert/, "CO₂ past high glows coral");
  assert.match(glow("bedroom"), /--temp-/, "else the temperature's tint");
  assert.ok([...host.querySelectorAll("radialGradient")].every((g) => /stop-opacity: 0/.test(g.querySelectorAll("stop")[1].getAttribute("style")) && !/stop-color: transparent/.test(g.innerHTML)), "a glow fades out in its own colour, not through black to transparent");
  assert.deepEqual([...host.querySelectorAll(".apl-name")].map((n) => n.textContent), ["Living room", "Office", "Bedroom"], "the closet is too small for a name");
  assert.deepEqual([...host.querySelectorAll(".apl-val")].map((n) => n.textContent), ["21.7°", "21.4°"]);
  assert.deepEqual([...host.querySelectorAll(".apl-val")].map((n) => n.getAttribute("class")), ["apl-val", "apl-val high"], "the office's value in coral (.apl-val.high)");
  assert.equal(host.querySelectorAll(".apl-op.window .pane").length, 2, "the bedroom's window as the floorplan card draws it: two panes");
  assert.equal(host.querySelectorAll(".apl-op.door").length, 1, "the office door");
  assert.equal(host.querySelectorAll(".apl-op.linked.open").length, 1, "the bedroom's window is open by its sensor: in --out");
  assert.equal(host.querySelectorAll(".apl-ic.music").length, 1);
  assert.equal(host.querySelectorAll(".apl-ic.plant").length, 0);
  const words = host.querySelector(".apl-map").textContent;
  for (const w of ["open", "high", "on", "playing"]) assert.ok(!new RegExp(`\\b${w}\\b`, "i").test(words), `no status word "${w}" on the plan`);
  for (const id of ["sensor.lr_t", "sensor.office_co2", "light.lr", "binary_sensor.bed_window", "media_player.lr"]) assert.ok(handle.entities.includes(id), id);
  handle.destroy();
});

test("the plan redraws with the state: the light goes off, the window closes", () => {
  const { host, handle } = mountPlan(farCtx());
  handle.update(farCtx({ "light.lr": st("off"), "binary_sensor.bed_window": st("off", { device_class: "window" }) }));
  assert.equal(host.querySelector('g[data-area="living_room"]').getAttribute("class"), "apl-rm");
  assert.equal(host.querySelectorAll(".apl-op.linked.open").length, 0);
  assert.equal(host.querySelectorAll(".apl-op.window.closed").length, 1);
  handle.destroy();
});

test("no plan in the floorplan dashboard: the place says so", async () => {
  clearPlan();
  const ctx = farCtx({}, { plan: null });
  ctx.hass.callWS = () => Promise.resolve({ views: [] });
  const { host, handle } = mountPlan(ctx);
  assert.equal(host.querySelector(".apl-none"), null, "nothing while it loads");
  await tick(); await tick();
  assert.equal(host.querySelector(".apl-none").textContent, "No floor plan yet");
  handle.destroy();
  clearPlan();
});

test("Needs doing lists only what needs doing, from Ramka's rooms, plants and status sensors", () => {
  assert.deepEqual(todoOf(planCtx()).map((x) => [x.kind, x.text]), [["high", "Air the Living room"], ["open", "Bedroom window is open"]]);
  const calm = planCtx({ "sensor.lr_co2": st("700"), "binary_sensor.window": st("off", { device_class: "window" }) });
  assert.deepEqual(todoOf(calm), [], "a motion sensor that is on never counts as open");
});

test("the Plan screen is there only with the floorplan component", () => {
  assert.equal(AMBIENT_PLAN.available(planCtx()), true);
  assert.equal(AMBIENT_PLAN.available(ctxOf(demoHass(), {})), false);
});

test("a failed or empty plan read is not kept: the next mount reads again", async () => {
  clearPlan();
  let n = 0;
  const failing = { callWS: () => { n += 1; return n === 1 ? Promise.reject(new Error("restarting")) : Promise.resolve({ views: [{ cards: [{ type: "custom:floorplan-card", plan: PLAN }] }] }); } };
  assert.equal(await loadPlan(failing, 0), null);
  assert.equal(await loadPlan(failing, 1000), PLAN, "read again after the failure");
  clearPlan();
});

test("a window with its own sensor is drawn open only when that sensor is on", () => {
  const plan = structuredClone(PLAN);
  plan.floors[0].openings = [
    { kind: "window", rooms: ["bedroom", null], at: [1, 9], width: 1, entity: "binary_sensor.bed_w1" },
    { kind: "window", rooms: ["bedroom", null], at: [5, 9], width: 1, entity: "binary_sensor.bed_w2" },
    { kind: "window", rooms: ["office", null], at: [10, 2], width: 1, entity: "binary_sensor.office_w" },
  ];
  const ctx = farCtx({ "binary_sensor.bed_w1": st("on", { device_class: "window" }), "binary_sensor.bed_w2": st("off", { device_class: "window" }),
    "binary_sensor.office_w": st("on", { device_class: "window" }) }, { plan });
  const { host, handle } = mountPlan(ctx);
  assert.equal(host.querySelectorAll(".apl-op.linked.open").length, 2, "bedroom's first window and the office's, not the closed one");
  for (const id of ["binary_sensor.bed_w1", "binary_sensor.office_w"]) assert.ok(handle.entities.includes(id), id);
  handle.destroy();
});

test("a room without an area is drawn as a plain shape; a plan of such rooms is still a plan", () => {
  const { host, handle } = mountPlan(farCtx());
  assert.equal(host.querySelectorAll("g.apl-rm").length, 5);
  handle.destroy();
  const bare = { schema: 1, floors: [{ floor_id: null, points: [], rooms: [{ polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }], openings: [] }] };
  const other = mountPlan(farCtx({}, { plan: bare }));
  assert.equal(other.host.querySelectorAll("g.apl-rm").length, 1);
  assert.equal(other.host.querySelector(".apl-none"), null);
  other.handle.destroy();
});

test("a small room's icons fit inside it", () => {
  const ctx = farCtx({ "plant.cactus": st("problem") });
  ctx.hass.entities["plant.cactus"] = { entity_id: "plant.cactus", area_id: "closet" };
  const { host, handle } = mountPlan(ctx);
  const closet = host.querySelector('g[data-area="closet"] path.apl-tile').getAttribute("d").match(/-?[\d.]+,-?[\d.]+/g).map((p) => p.split(",").map(Number));
  const side = Math.min(Math.max(...closet.map((p) => p[0])) - Math.min(...closet.map((p) => p[0])), Math.max(...closet.map((p) => p[1])) - Math.min(...closet.map((p) => p[1])));
  const icon = host.querySelector(".apl-ic.plant");
  assert.ok(icon, "the closet's plant");
  assert.ok(Number(icon.getAttribute("width")) <= side * 0.6, `icon ${icon.getAttribute("width")} within the closet's ${side}`);
  handle.destroy();
});

test("the home's floor is the one drawn; a plan of a newer schema is not read", () => {
  const two = { schema: 1, floors: [{ floor_id: "ground", points: [], rooms: [{ area_id: "office", polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }] },
    { floor_id: "upper", points: [], rooms: [{ area_id: "bedroom", polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }] }] };
  const ctx = farCtx({}, { plan: two });
  ctx.config.floorplan.config.floor = "upper";
  const { host, handle } = mountPlan(ctx);
  assert.deepEqual([...host.querySelectorAll("g.apl-rm")].map((p) => p.dataset.area), ["bedroom"]);
  handle.destroy();
  assert.equal(planDocOf({ floorplan: { config: { plan: { ...two, schema: 2 } } } }), null);
});

test("Needs doing names one plant, but several plants make one line, after the air and the windows", () => {
  const plant = (name, moisture, extra = {}) => st("ok", { friendly_name: name, moisture, conductivity: 800, brightness: 2000, ...extra });
  const config = (entities) => ({ ...planCtx().config, plants: { defaults: { min_moisture: 15, max_moisture: 60, min_conductivity: 350, max_conductivity: 2000, min_brightness: 500 },
    plants: entities.map((entity) => ({ entity })) } });
  const hass = demoHass({ "sensor.office_co2": st("640"), "sensor.lr_co2": st("1240"), "binary_sensor.window": st("on", { device_class: "window" }),
    "plant.monstera": plant("Monstera", 9), "plant.calathea": plant("Calathea", 40, { brightness: 300 }), "plant.pilea": plant("Pilea", 8), "plant.basil": plant("Basil", 45) });
  const one = todoOf(ctxOf(hass, config(["plant.monstera", "plant.basil"])));
  assert.deepEqual(one.map((x) => [x.kind, x.text]), [["high", "Air the Living room"], ["open", "Bedroom window is open"], ["plant", "Water the Monstera"]]);
  const many = todoOf(ctxOf(hass, config(["plant.monstera", "plant.calathea", "plant.pilea", "plant.basil"])));
  assert.deepEqual(many.map((x) => [x.kind, x.text]), [["high", "Air the Living room"], ["open", "Bedroom window is open"], ["plant", "Look after 3 plants"]]);
});

test("the floorplan card's plan, unchanged: not turned, doors with their swing, a doorway's gap, an open space's dashed wall", () => {
  const plan = structuredClone(PLAN);
  plan.floors[0].rooms = [
    { area_id: "living_room", polygon: [[0, 0], [6, 0.5], [6, 4.5], [0, 4]] },          // a traced plan leans a little
    { area_id: "office", polygon: [[6, 0.5], [10, 0.5], [10, 4.5], [6, 4.5]] },
  ];
  plan.floors[0].open_spaces = [["living_room", "office"]];
  plan.floors[0].openings = [
    { kind: "door", rooms: ["living_room", null], at: [0, 2], width: 0.9, state: "open" },
    { kind: "door", rooms: ["office", null], at: [10, 2], width: 0.9, sliding: true },
    { kind: "opening", rooms: ["office", "living_room"], at: [6, 1.5], width: 1 },
  ];
  const { host, handle } = mountPlan(farCtx({}, { plan }));
  const edge = host.querySelector('g[data-area="living_room"] path.apl-edge').getAttribute("d").match(/-?[\d.]+,-?[\d.]+/g).map((p) => p.split(",").map(Number));
  assert.ok(Math.abs(edge[1][1] - edge[0][1]) > 10, "the leaning wall still leans: the plan is not straightened");
  assert.equal(host.querySelectorAll(".apl-op.door.open .swing").length, 1, "an open door shows its swing");
  assert.equal(host.querySelectorAll(".apl-op.door.sliding .track").length, 1, "a sliding door its track");
  assert.equal(host.querySelectorAll(".apl-op.opening .gap").length, 1, "a doorway is a gap");
  assert.equal(host.querySelectorAll(".apl-op.opening .jamb").length, 0, "with no jambs");
  assert.ok(host.querySelectorAll(".apl-face").length >= 1, "the wall inside the open space, dashed");
  handle.destroy();
  clearPlan();
});

test("a window with no sensor of its own shows open by its room's window sensor, when none of the room's windows has one", () => {
  const plan = structuredClone(PLAN);
  plan.floors[0].openings = [{ kind: "window", rooms: ["bedroom", null], at: [3, 9], width: 1.4 }];
  const { host, handle } = mountPlan(farCtx({}, { plan }));
  assert.equal(host.querySelectorAll(".apl-op.window.linked.open").length, 1, "the bedroom's area sensor is on");
  handle.update(farCtx({ "binary_sensor.bed_window": st("off", { device_class: "window" }) }, { plan }));
  assert.equal(host.querySelectorAll(".apl-op.window.linked.open").length, 0);
  handle.destroy();
  clearPlan();
});

test("a hidden air source cannot tint the plan or prompt airing", async () => {
  const {roomStates} = await import("../widgets/plan-far.js");
  const ctx = farCtx({"input_boolean.visible":st("off")});
  ctx.config.rooms = [{id:"office", co2:"sensor.office_co2"}];
  ctx.config.air = {rooms:[{room:"office",tiles:[
    {name:"CO₂",entity:"sensor.office_co2",show:"input_boolean.visible"}]}]};
  const {handle} = mountPlan(ctx);
  assert.equal(roomStates(ctx,["office"]).get("office").co2,null);
  assert.equal(todoOf(ctx).length,0);
  assert.ok(handle.entities.includes("input_boolean.visible"));
  handle.destroy();
});

test("unplaced CO₂ alone cannot justify an instruction or an attention label", () => {
  const ctx = planCtx();
  ctx.config.air = {rooms:[{label:"Living room",tiles:[{name:"CO₂",entity:"sensor.lr_co2"}]}]};
  assert.ok(!todoOf(ctx).some(item=>item.kind==="high"));
  assert.equal(ctx.allowAttention({key:"air_living_room",vars:{room:"Living room",value:1240}}),false);
});

test("plan needs no CO₂ limits for a particulate-only profile", async () => {
  const {roomStates} = await import("../widgets/plan-far.js");
  const ctx = farCtx();
  ctx.config.air_limits = null;
  assert.doesNotThrow(()=>todoOf(ctx));
  assert.doesNotThrow(()=>roomStates(ctx,["office"]));
});

test("a layout suffix cannot turn the next climate room into a station placement", () => {
  const ctx = planCtx({"sensor.office_co2":st("1300")});
  ctx.config.rooms = [{id:"office_2",name:"Bedroom",temperature:"sensor.bed",co2:"sensor.office_co2"}];
  ctx.config.air = {rooms:[{room:"office",tiles:[{name:"CO₂",entity:"sensor.office_co2"}]}]};
  assert.ok(!todoOf(ctx).some(item=>item.kind==="high"));
  assert.equal(ctx.allowAttention({key:"air_office_2",vars:{room:"Bedroom",value:1300}}),false);
});

test("a particulate-only station before a CO₂ station keeps the air-only layout entry eligible", () => {
  for (const reverse of [false,true]) {
    const ctx = planCtx({"sensor.office_co2":st("1300")});
    const row = {id:reverse ? "office_2" : "office",name:"Window",co2:"sensor.office_co2"};
    ctx.config.rooms = [row];
    const groups = [
      {room:"office",label:"Window",tiles:[{name:"CO₂",entity:row.co2}]},
      {room:"office",label:"Desk",tiles:[{name:"PM2.5",entity:"sensor.desk_pm"}]},
    ];
    ctx.config.air = {rooms:reverse ? groups.reverse() : groups};
    assert.equal(ctx.allowAttention({key:"air_"+row.id,vars:{room:"Window",value:1300}}),true);
    assert.ok(todoOf(ctx).some(item=>item.kind==="high" && item.text.includes("Window")));
  }
});

test("the one-day moisture chart uses five-minute data without replacing the dashboard cache", async () => {
  const { plantStats, clearPlantStats } = await import("./plants.js");
  clearPlantStats();
  const calls = [];
  const hass = { callWS: async q => { calls.push(q.period); return {}; } };
  const id = ["sensor.soil"];
  await plantStats(hass, id, 1, 0, "5minute");
  await plantStats(hass, id, 1, 0);
  await plantStats(hass, id, 1, 290000, "5minute");
  await plantStats(hass, id, 1, 301000, "5minute");
  assert.deepEqual(calls, ["5minute", "hour", "5minute"]);
  clearPlantStats();
});
