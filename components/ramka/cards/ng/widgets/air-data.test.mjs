import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { airSources, hasReadings, scaleOf, highSince, levelOf, lastOpening, scoreTile, trendOf, aboveSince, hourAgo, roomTiles, worstOf } from "./air-data.js";
import { stretches } from "./air-chart.js";

test("sources: CO₂ from Home's rooms in their order, the other readings from the air rooms' tiles", () => {
  const src = airSources({
    rooms: [{ id: "b", name: "B", co2: "sensor.b_co2" }, { id: "a", name: "A", co2: "sensor.a_co2" }, { id: "c", name: "C" }],
    air: { rooms: [{ label: null, room: "a", tiles: [{ name: "CO₂", entity: "sensor.a_co2", levels: [[{ entity: "input_number.co2_r", default: 800 }]] },
      { name: "PM2.5", entity: "sensor.a_pm", unit: "µg/m³", digits: 1, levels: [[{ entity: "input_number.pm_r", default: 15 }]] }] }],
      policy: { co2: [{ entity: "input_number.co2_r", default: 800 }, { entity: "input_number.co2_h", default: 1200 }], pm2_5: [{ entity: "input_number.pm_r", default: 15 }, { entity: "input_number.pm_h", default: 35 }] } },
  });
  assert.deepEqual(src.rooms.map((r) => r.id), ["b", "a"]);
  assert.deepEqual(src.readings.co2.map((r) => r.entity), ["sensor.b_co2", "sensor.a_co2"]);
  assert.deepEqual(src.readings.pm2_5.map((r) => [r.entity, r.room, r.roomName, r.digits]), [["sensor.a_pm", "a", "A", 1]]);
  assert.equal(hasReadings(src), true);
  assert.equal(hasReadings(airSources({})), false);
});

test("level: coral only above the high limit", () => {
  const l = { raised: 800, high: 1200 };
  assert.deepEqual([700, 800, 801, 1200, 1201, null].map((v) => levelOf(v, l)), ["good", "good", "raised", "raised", "high", null]);
});

test("scale: CO₂ from 400 with both limits; NOx's far high limit not drawn", () => {
  const co2 = scaleOf("co2", [600, 900], { raised: 800, high: 1200 });
  assert.equal(co2.lo, 400);
  assert.ok(co2.hi > 1200 && co2.showHigh);
  const nox = scaleOf("nox", [1, 3], { raised: 20, high: 150 });
  assert.equal(nox.lo, 0);
  assert.equal(nox.showHigh, false);
});

test("high since: the hours at the end above the limit in a row", () => {
  const rows = [{ t: 1, mean: 1300 }, { t: 2, mean: 900 }, { t: 3, mean: 1250 }, { t: 4, mean: 1210 }];
  assert.equal(highSince(rows, 1200), 3);
  assert.equal(highSince([{ t: 1, mean: 900 }], 1200), null);
  assert.equal(highSince(null, 1200), null);
});

test("the latest opening with the reading before and after", () => {
  const data = { pair: { display: "bands", label: "Window" }, points: [{ t: 0, v: 900 }, { t: 50, v: 700 }, { t: 100, v: 500 }],
    intervals: [{ state: "closed", from: 0, to: 40 }, { state: "open", from: 40, to: 60e3 + 40 }, { state: "closed", from: 60e3 + 40, to: 2e5 }] };
  assert.deepEqual(lastOpening(data), { from: 40, to: 60e3 + 40, before: 900, after: 500, minutes: 1, label: "Window" });
  assert.equal(lastOpening({ ...data, pair: { display: "track", label: "x" } }), null);
});

test("stretches: a gap breaks the line, a dense series is thinned per few pixels", () => {
  const pts = [...Array.from({ length: 1000 }, (_, i) => ({ t: i, v: i })), { t: 1000, v: null }, { t: 1500, v: 3 }];
  const s = stretches(pts, 0, 2000, 300);
  assert.equal(s.length, 2);
  assert.ok(s[0].length <= 100);
  assert.deepEqual(s[1], [{ t: 1500, v: 3 }]);
});

test("score: its air room, unit and limits (higher is better); good, fair (raised) and poor (high)", () => {
  const config = {
    rooms: [{ id: "living", name: "Living room", co2: "sensor.co2" }],
    air: { rooms: [{ label: null, room: "living", score: { entity: "sensor.score", unit: "/100", show: "input_boolean.s",
      levels: [[{ entity: "input_number.fair", default: 80 }, "good"], [{ entity: "input_number.poor", default: 60 }, "fair"], [0, "poor"]] },
    tiles: [{ name: "CO₂", entity: "sensor.co2" }] }] },
  };
  const src = airSources(config);
  assert.deepEqual([src.readings.score[0].entity, src.readings.score[0].room, src.readings.score[0].unit], ["sensor.score", "living", "/100"]);
  const ctx = (v, show = "on") => ({ state: (id) => ({ "sensor.score": { value: v, available: true }, "input_boolean.s": { value: show, available: true } })[id] ?? { value: null, available: false } });
  assert.deepEqual([86, 80, 79, 60, 59].map((v) => scoreTile(ctx(String(v)), src).level), ["good", "good", "raised", "raised", "high"]);
  assert.deepEqual(scoreTile(ctx("86"), src).limits, { raised: 80, high: 60 });
  assert.equal(scoreTile(ctx("86", "off"), src), null);
  assert.equal(scoreTile(ctx("86"), airSources({})), null);
});

test("trend: up or down past 5 % of the raised limit within the hour, else none; the hour before from the hourly means", () => {
  assert.equal(trendOf(900, 850, 800), "up");
  assert.equal(trendOf(820, 850, 800), null);
  assert.equal(trendOf(700, 760, 800), "down");
  assert.equal(trendOf(700, null, 800), null);
  const H = 3600e3, now = 10 * H + 600e3;
  const rows = [{ t: 7 * H, mean: 1 }, { t: 8 * H, mean: 2 }, { t: 9 * H, mean: 3 }, { t: 10 * H, mean: 4 }];
  assert.equal(hourAgo(rows, now), 3, "the last hour that began an hour or more ago (9:00 at 10:10)");
  assert.equal(hourAgo([], now), null);
});

test("above since: how long the latest points have stayed above the limit, in minutes", () => {
  const M = 60e3, end = 100 * M;
  const pts = [{ t: 0, v: 900 }, { t: 40 * M, v: 1100 }, { t: 55 * M, v: 990 }, { t: 60 * M, v: 1050 }, { t: 90 * M, v: 1200 }];
  assert.equal(aboveSince(pts, 1000, end), 40);
  assert.equal(aboveSince(pts, 1300, end), null);
  assert.equal(aboveSince([{ t: 10 * M, v: 1100 }], 1000, end), 90, "above since the first point");
  assert.equal(aboveSince(null, 1000, end), null);
});

test("room tiles: a room's own readings and score; an unrelated reading stays out", () => {
  const src = airSources({
    rooms: [{ id: "a", name: "A", co2: "sensor.a_co2" }, { id: "b", name: "B", co2: "sensor.b_co2" }],
    air: { rooms: [
      { room: "b", score: { entity: "sensor.b_score", levels: [] }, tiles: [{ name: "PM2.5", entity: "sensor.b_pm" }, { name: "VOC", entity: "sensor.b_voc" }] },
      { room: "x", tiles: [{ name: "NOx", entity: "sensor.x_nox" }] }] },
  });
  const states = { "sensor.b_pm": "40", "sensor.b_voc": "100", "sensor.x_nox": "1", "sensor.b_score": "70" };
  const ctx = { state: (id) => (id in states ? { value: states[id], available: true } : { value: null, available: false }) };
  assert.deepEqual(roomTiles(ctx, src, "a", src.rooms).map((t) => t.kind), []);
  assert.deepEqual(roomTiles(ctx, src, "b", src.rooms).map((t) => t.kind), ["pm2_5", "voc", "score"]);
  // Reducing the visible room set does not transfer readings.
  assert.deepEqual(roomTiles(ctx, src, "a", src.rooms.slice(0, 1)).map((t) => t.kind), []);
  // The worst: the highest level, then the furthest past its raised limit; the score counts too.
  assert.equal(worstOf(roomTiles(ctx, src, "b", src.rooms)).kind, "pm2_5");
  assert.equal(worstOf([]), null);
});

import * as air from "./air-data.js";

const multi = [
  { label: "Air A", room: "office", station: "desk", tiles: [{ name: "PM2.5", entity: "sensor.d" }] },
  { label: "Air-A", room: "office", station: "window", tiles: [{ name: "PM2.5", entity: "sensor.w" },
    { name: "CO₂", entity: "sensor.c" }], score: { entity: "sensor.s" } },
];
const pm = { room: "office", station: null, kind: "pm2_5" };
const source = (rooms, metadata) => airSources({ air: { rooms } }, metadata);

test("M1 resolves a single channel only with a unique permitted source", () => {
  for (const groups of [multi, multi.toReversed()]) {
    const src = source(groups);
    assert.equal(air.resolveAir(src, pm).status, "choose");
    assert.equal(air.resolveAir(src, { ...pm, station: "desk" }).channel.entity, "sensor.d");
    assert.equal(air.resolveAir(src, { ...pm, room: "bedroom" }).status, "absent");
    const denied = air.resolveAir(src, { ...pm, station: "desk" }, id => id !== "sensor.d");
    assert.deepEqual([denied.status, denied.choices, denied.channel], ["denied", [], null]);
    assert.equal(air.resolveAir(src, { ...pm, station: "desk", kind: "score" }).channel, null);
  }
});

test("M1 groups by evidence, with stable keys and no score across devices", () => {
  const legacy = multi.map(({ station, ...g }) => g);
  const keys = groups => source(groups).stations.map(s => s.key).sort();
  assert.deepEqual(keys(legacy), keys(legacy.toReversed().map(g => ({ ...g, label: "Same" }))));
  assert.notDeepEqual(keys(legacy), keys([legacy[0], { ...legacy[1], score: null }]));
  const meta = { "sensor.d": { deviceId: "board" }, "sensor.w": { deviceId: "board" },
    "sensor.c": { deviceId: "board" }, "sensor.s": { deviceId: "board" } };
  assert.equal(new Set(source(multi, meta).stations.map(s => s.key)).size, 2);
  const mixed = { ...meta, "sensor.s": { deviceId: "other" }, "sensor.c": {} };
  assert.equal(source([legacy[1]], mixed).stations.length, 3);
  assert.equal(air.resolveAir(source([multi[1]], mixed), pm).status, "conflict");
  assert.equal(source([legacy[1]], { "sensor.s": meta["sensor.s"] }).stations.length, 3);
  const extra = { label: "More", room: "office", tiles: [{ name: "CO₂", entity: "sensor.more" }] };
  assert.equal(air.resolveAir(source([multi[1], extra]), { ...pm, kind: "co2" }).status, "choose");
});

test("M1 placement and replacement use evidence, never a label or a sample", () => {
  const group = { ...multi[0], room: null };
  const read = (g, fields) => source([g], { "sensor.d": fields }).stations[0];
  assert.equal(read(group, {}).room, null);
  assert.equal(read(multi[0], {}).room, "office");
  const a = read(group, { deviceArea: "living", entityArea: "office", registryId: "a" });
  assert.equal(a.room, "office");
  assert.notEqual(a.binding, read(group, { deviceArea: "living", registryId: "a" }).binding);
  assert.notEqual(a.binding, read(group, { entityArea: "office", registryId: "b" }).binding);
  assert.equal(read(multi[0], { deviceArea: "living" }).room, null);
  for (const fields of [{ unit: "ppm" }, { metric: "co2" }])
    assert.equal(air.resolveAir(source([multi[0]], { "sensor.d": fields }), pm).status, "conflict");
});

import { readFileSync } from "node:fs";

test("M1 CO2 replay preserves strict NG boundaries", () => {
  const { co2Replay } = JSON.parse(readFileSync(new URL("../../../../../tests/fixtures/ramka-air-sources.json", import.meta.url)));
  assert.deepEqual(co2Replay.map(v => levelOf(v, { raised: 800, high: 1200 })),
    ["good", "good", "raised", "raised", "raised", "high", "raised"]);
});

test("M1 equal values across a gap", () => {
  assert.equal(stretches([{t:1,v:33},{t:2,v:null},{t:3,v:33}],0,4,100).length, 2);
});

test("M1 history cache includes session, binding, event rules and range", async () => {
  const requests = [];
  const a = { user: { id: "a" }, connection: {}, callWS: async req => { requests.push(req); return {}; } };
  const events = [{ measurement: "sensor.p", label: "Door", display: "bands",
    rules: [{ state: "open", when: { "binary_sensor.d": ["on"] } }] }];
  const read = (hass, scope, hours = 4) => air.airSeries(hass, "sensor.p", events, hours, 30000000, scope);
  const ask = read(a);
  assert.equal(read({ ...a }), ask);
  assert.notEqual(read({ ...a, connection: {} }), ask);
  assert.notEqual(read({ ...a, user: { id: "b" } }), ask);
  assert.notEqual(read(a, { epoch: 1 }), ask);
  assert.notEqual(read(a, undefined, 24), ask);
  events[0].rules[0].state = "closed";
  assert.notEqual(read(a), ask);
  await read(a, { binding: "replacement", fromMs: 29900000 });
  assert.equal(Date.parse(requests.at(-1).start_time), 29900000);
});

test("a remount reuses history until a known device changes, then excludes pre-change samples", async () => {
  const { airMetadata, airScope } = await import("./air-data.js");
  const config = { rooms: [{ id: "office", co2: "sensor.air" }] };
  const hass = { entities: { "sensor.air": { device_id: "one" } } };
  const ctx = { hass, airSelection: {} };
  const read = now => airSources(config, airMetadata(config, hass, ctx.airSelection, now));
  const first = read(100);
  assert.equal(airScope(ctx, first), airScope(ctx, read(200)));
  hass.entities["sensor.air"].device_id = "two";
  const next = read(300);
  assert.equal(next.readings.co2[0].fromMs, 300);
  assert.equal(read(400).readings.co2[0].fromMs, 300);
  assert.equal(read(400).score, undefined);
});

test("split stations have distinct captions and a changed live unit cannot inherit the previous scale", () => {
  const src = source([{ ...multi[1], score: null }], { "sensor.c": { deviceId: "first" } });
  assert.equal(new Set(src.stations.map(s => s.label)).size, 2);
  const ctx = { hass: { states: { "sensor.c": { attributes: {unit_of_measurement:"ppb"} } } } };
  assert.equal(air.shown(ctx, src.readings.co2[0]), false);
});

test("duration evidence stops at unavailable samples and missing hours", () => {
  const hour = 3600000;
  assert.equal(highSince([{t:0, mean:1300}, {t:3*hour, mean:1300}],1200), 3*hour);
  assert.equal(aboveSince([{t:0,v:1300},{t:hour,v:null},{t:2*hour,v:1300}],1200,3*hour),60);
});

test("legacy choices expose only authorized measurements even when labels collide", () => {
  const src = source(["a","b"].map(id => ({ room:"office", label:"Desk", tiles:[
    {name:"CO₂",entity:"sensor.restricted_" + id},{name:"PM2.5",entity:"sensor.pm_" + id}] })));
  const allow = id => id.startsWith("sensor.pm_");
  const choices = air.resolveAir(src,pm,allow).choices;
  assert.equal(choices.length,2);
  assert.doesNotMatch(JSON.stringify(choices), /restricted/);
  assert.equal(new Set(choices.map(c=>c.label)).size,2);
  for (const c of choices) assert.equal(air.resolveAir(src,{...pm,station:c.station},allow).status,"selected");
});

test("a visibility helper disappearing after off does not restore the tile", () => {
  const c = { entity:"sensor.co2", kind:"co2", show:"input_boolean.visible" };
  let value = "off";
  const ctx = {state: () => ({value})};
  assert.equal(air.shown(ctx,c),false);
  value = null;
  assert.equal(air.shown(ctx,c),false);
});

test("overview matches the exact measurement independently of the generated layout key", () => {
  for (const room of ["office", null]) {
    const layout = { id:room ? "office_2" : "home", co2:"sensor.window" };
    const ctx = { config:{rooms:[layout], air:{rooms:[{room, tiles:[{name:"CO₂", entity:layout.co2}]}]}},
      hass:{states:{[layout.co2]:{state:"700"}}} };
    assert.ok(air.overviewAir(ctx).visible(ctx,layout));
  }
});

test("loss of registry evidence cannot merge a separate PM source with a score", () => {
  const config = { air:{rooms:[{...multi[1], station:null}]} };
  const hass = {entities:{"sensor.w":{device_id:"desk"},"sensor.c":{device_id:"window"},"sensor.s":{device_id:"window"}}};
  const screen = {};
  const check = () => {
    const src = airSources(config, air.airMetadata(config,hass,screen));
    assert.notEqual(src.readings.pm2_5[0].station,src.readings.score[0].station);
  };
  check();
  hass.entities = {};
  check();
});

test("permitted choices remain distinct after a partial registry split", () => {
  const src = source(["a","b"].map(id => ({ room:"office", label:"Desk", tiles:[
    {name:"CO₂",entity:"sensor.hidden_"+id},{name:"PM2.5",entity:"sensor.pm_"+id}] })),
    {"sensor.pm_a":{deviceId:"one"},"sensor.pm_b":{deviceId:"two"}});
  const {choices} = air.resolveAir(src,pm,id => id.startsWith("sensor.pm_"));
  assert.equal(new Set(choices.map(c=>c.label)).size,2);
  assert.doesNotMatch(JSON.stringify(choices),/hidden/);
});

test("a configured missing switch does not authorize initial display", () => {
  const ctx = { hass:{states:{"sensor.pm":{state:"2"}}}, state:()=>({value:null}) };
  assert.equal(air.shown(ctx,{entity:"sensor.pm",show:"input_boolean.pm"}),false);
  assert.equal(air.shown(ctx,{entity:"sensor.pm"}),true);
});

test("a hidden sole measurement also hides its score on Ambient", () => {
  const src = source([{room:"office",score:{entity:"sensor.score"},
    tiles:[{name:"CO₂",entity:"sensor.c",show:"input_boolean.show"}]}]);
  const ctx = {state:id=>({value:id === "input_boolean.show" ? "off" : "88",available:true})};
  assert.deepEqual(roomTiles(ctx,src,"office"),[]);
});

test("conflicting legacy assignments flag the stations and do not identify either room", () => {
  const src = source(["office","hall"].map(room=>({room,tiles:[{name:"CO₂",entity:"sensor.c"}]})));
  assert.ok(src.stations.every(s=>s.conflict));
  assert.equal(src.rooms.length,0);
});

test("an HA move invalidates displayed placement and the in-flight history scope", () => {
  const layout={id:"office",co2:"sensor.c"};
  const ctx = {airSelection:{},config:{rooms:[layout], air:{rooms:[{tiles:[{name:"CO₂",entity:"sensor.c"}]}]}},
    hass:{states:{"sensor.c":{state:"700"}},entities:{"sensor.c":{area_id:"office"}}}};
  const view = air.overviewAir(ctx);
  const before = view.scope(ctx);
  assert.ok(view.visible(ctx,layout));
  ctx.hass.entities = {"sensor.c":{area_id:"bedroom"}};
  assert.equal(view.visible(ctx,layout),false);
  assert.notEqual(view.scope(ctx),before);
});

test("an observed gap breaks the hourly run even before Recorder catches up", async () => {
  const {hourly,HOUR} = await import("./history.js");
  const now = 30*HOUR;
  const hass = {callWS:async()=>({"sensor.c":[2,1,0].map(i=>({start:now-i*HOUR,mean:1300}))})};
  const rows = await hourly(hass,["sensor.c"],now+60000,{starts:{},gaps:{"sensor.c":[now]}});
  assert.equal(rows["sensor.c"].length, 3);
  assert.equal(highSince(rows["sensor.c"], 1200), null);
});

test("PM and score with no registry identity stay separate after the sole device vanishes", () => {
  const config = {air:{rooms:[{...multi[1],station:null}]}};
  const screen={}, hass={entities:{"sensor.c":{device_id:"one"}}};
  const read = () => airSources(config,air.airMetadata(config,hass,screen));
  assert.equal(read().stations.length,3);
  hass.entities={};
  assert.equal(read().stations.length,3);
});

test("a prolonged outage keeps its original gap even after freshness expires", () => {
  const src = airSources({rooms:[{id:"office",co2:"sensor.c"}]});
  let now = 10000000;
  const state = {state:"unavailable",last_updated:new Date(now).toISOString()};
  const ctx = {hass:{states:{"sensor.c":state}},now:()=>new Date(now)};
  const gap = air.airScope(ctx,src).gaps["sensor.c"];
  now += 16*60000;
  air.airScope(ctx,src);
  state.state="1300";
  state.last_updated=new Date(now).toISOString();
  assert.deepEqual(air.airScope(ctx,src).gaps["sensor.c"],gap);
});

test("a conflicting device class cannot be overridden by the CO₂ unit", () => {
  const ctx={hass:{states:{"sensor.c":{state:"1300",attributes:{device_class:"carbon_monoxide",unit_of_measurement:"ppm"}}}}};
  assert.equal(air.shown(ctx,{entity:"sensor.c",kind:"co2"}),false);
});

test("brief air interruptions keep hourly curves without crediting continuous exposure", async () => {
  const { hourly, HOUR } = await import("./history.js");
  const id = "sensor.c", src = airSources({ rooms: [{ id: "office", co2: id }] });
  let now = 30 * HOUR + 100000;
  const samples = [3, 2, 1].map(i => ({ start: (30-i)*HOUR, mean: 1800 }));
  const ctx = { now: () => new Date(now), hass: { states: {}, callWS: async () => ({ [id]: samples }) } };
  const at = (state, delta) => {
    now += delta;
    ctx.hass.states[id] = { state, last_changed: new Date(now).toISOString() };
    return air.airScope(ctx, src);
  };
  const curve = async scope => (await hourly(ctx.hass, [id], now, scope))[id];
  assert.equal((await curve(at("1800", 0))).length, 3);
  const lost = at("unknown", 1000);
  assert.equal((await curve(lost)).length, 3);
  const back = at("1800", 4000);
  const rows = await curve(back);
  assert.deepEqual(rows.map(r => r.t), samples.map(r => r.start));
  assert.deepEqual(back.gaps[id], [now - 4000], "the detailed chart keeps its gap");
  assert.equal(highSince(rows, 1500), null, "an outage breaks the high duration");
  at("unavailable", 1000);
  assert.equal((await curve(at("1800", 60000))).length, 3);
  at("unknown", 1000);
  assert.equal((await curve(at("1800", 60001))).at(-1).breakAfter, true);
  at("unavailable", 1000);
  assert.equal((await curve(at("1800", 3000))).at(-1).breakAfter, true, "a short gap cannot undo a longer one");
});

test("a recent reconnect cannot hide an older loss or pass data from a replacement", async () => {
  const { hourly, HOUR } = await import("./history.js");
  const id = "sensor.c", config = { rooms: [{ id: "office", co2: id }] };
  const now = 30 * HOUR + 120000;
  const state = { state: "unknown", last_changed: new Date(now - 90000).toISOString() };
  const ctx = { airSelection: {}, now: () => new Date(now), hass: {
    states: { [id]: state }, callWS: async () => ({ [id]: [{ start: now - HOUR, mean: 800 }] }),
  } };
  const src = airSources(config);
  air.airScope(ctx, src);
  state.state = "800";
  const back = air.airScope(ctx, src);
  const recovered = (await hourly(ctx.hass, [id], now, back))[id];
  assert.equal(recovered[0].mean, 800);
  assert.equal(recovered[0].breakAfter, true);
  ctx.airSelection = {};
  air.airScope(ctx, src);
  state.state = "unavailable";
  state.last_changed = new Date(now).toISOString();
  air.airScope(ctx, src);
  state.state = "800";
  const moved = airSources(config, { [id]: { fromMs: now, deviceId: "replacement" } });
  assert.deepEqual((await hourly(ctx.hass, [id], now, air.airScope(ctx, moved)))[id], []);
});

for (const recorded of [true, false]) test("returning to Air hours later counts high CO₂ after recovery, recorded=" + recorded, async () => {
  const { hourly, HOUR } = await import("./history.js");
  const id = "sensor.c", src = airSources({ rooms: [{ id: "office", co2: id }] });
  const lost = 30 * HOUR, back = lost + 44 * 60000;
  let now = lost;
  const state = { state: "unavailable", last_changed: new Date(lost).toISOString() };
  const ctx = { now: () => new Date(now), hass: { states: { [id]: state }, callWS: async q => ({
    [id]: q.period === "hour" ? [29,30,31,32,33].map(h => ({ start: h * HOUR, mean: 1600 }))
      : recorded ? [{ s: "unavailable", lu: lost / 1000 }, { s: "1590", lu: back / 1000 }] : [],
  }) } };
  air.airScope(ctx, src);
  now = 34 * HOUR;
  state.state = "1610";
  state.last_changed = new Date(recorded ? now - 60000 : back).toISOString();
  const rows = (await hourly(ctx.hass, [id], now, air.airScope(ctx, src)))[id];
  assert.deepEqual(rows.map(r => r.t / HOUR), [29,30,31,32,33]);
  assert.equal(rows[0].breakAfter, true);
  assert.equal(highSince(rows, 1500), 31 * HOUR);
});

test("44 minutes offline keep both sides of the spark and restart high CO₂ after recovery", async () => {
  const { hourly, HOUR } = await import("./history.js");
  const id = "sensor.c", src = airSources({ rooms: [{ id: "office", co2: id }] });
  const start = 30 * HOUR, end = start + 44 * 60000;
  let now = start;
  const state = { state: "unavailable", last_changed: new Date(start).toISOString() };
  const ctx = { now: () => new Date(now), hass: { states: { [id]: state }, callWS: async q =>
    q.period === "hour" ? { [id]: [28,29,30,31,32].map(h => ({ start:h*HOUR, mean:1600 })) } : {} } };
  air.airScope(ctx, src);
  now = end;
  state.state = "1600";
  const scope = air.airScope(ctx, src);
  const rows = (await hourly(ctx.hass, [id], 33*HOUR, scope))[id];
  assert.deepEqual(rows.map(r => r.t / HOUR), [28,29,30,31,32]);
  assert.equal(rows[1].breakAfter, true);
  assert.equal(highSince(rows, 1500), 31*HOUR);
});

test("the detail retries a failed refresh without reusing another range, binding or user", async () => {
  const { MAX_AGE, FAIL_AGE, HOUR } = await import("./history.js");
  const now = 30*HOUR, id = "sensor.c";
  let calls = 0, fail = false;
  const hass = { connection:{}, user:{id:"a"}, callWS: async () => {
    calls++;
    if (fail) throw Error("offline");
    return { [id]:[{s:"1200", lu:(now-HOUR)/1000}] };
  }};
  const read = (delta, hours = 4, binding = "a") =>
    air.airSeries(hass, id, [], hours, now + delta, {binding});
  const first = await read(0);
  assert.equal(first.points[0].v, 1200);
  fail = true;
  assert.equal(await read(MAX_AGE), first);
  assert.equal(await read(MAX_AGE + FAIL_AGE - 1), first);
  assert.equal(calls, 2);
  assert.equal(await read(MAX_AGE, 24), null);
  assert.equal(await read(MAX_AGE, 4, "b"), null);
  fail = false;
  assert.notEqual(await read(MAX_AGE + FAIL_AGE), first);
  assert.equal(calls, 5);
  fail = true;
  hass.user = {id:"b"};
  assert.equal(await read(MAX_AGE + FAIL_AGE), null);
});
