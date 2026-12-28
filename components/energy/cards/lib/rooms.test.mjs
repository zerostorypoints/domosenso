import { test } from "node:test";
import assert from "node:assert/strict";
import { rankRooms, readRooms } from "./rooms.js";

const NAMES = { kitchen: "Kitchen", bath: "Bathroom", den: "Den", living: "Living room" };
const device = (id, area, behind = null) => ({ id, area, behind, name: id });
const shared = (id, area, behind = null, more = {}) => ({ id, label: id, area, behind, mismatch: false, ...more });
// values: what each meter and device says; sums: each room's own entity; home: the whole home.
function rank({ meters = [], machines = [], values = {}, sums = {}, home = null, ...more }) {
  const said = (v) => (v == null ? null : typeof v === "object" ? v : { value: v, since: null, until: null });
  return rankRooms({ meters, machines, sums: Object.keys(sums), sumOf: (a) => ({ complete: true, since: null, value: null, ...said(sums[a]) }), read: (n) => said(values[n.id]), home: () => home,
    areaName: (a) => NAMES[a] ?? a, nameOf: (m) => m.name, ...more });
}
const short = (rows) => rows.map((r) => [r.depth, r.name ?? r.kind, r.value, r.share]);

const KITCHEN = {
  meters: [shared("sockets", "kitchen")],
  machines: [device("fridge", "kitchen"), device("washer", "bath"), device("dryer", "bath"), device("cooker", "kitchen", "sockets"), device("dishwasher", "kitchen", "sockets"), device("kettle", "kitchen", "sockets"), device("hob", "kitchen")],
  values: { sockets: 1950, dishwasher: 1800 }, sums: { kitchen: 1950 }, home: 2600,
};
test("a room: its shared meter, what is behind it, what is left, then its other devices", () => {
  const { rooms, unassigned } = rank(KITCHEN);
  assert.deepEqual(rooms.map((r) => [r.name, r.value, r.share]), [["Kitchen", 1950, 75], ["Bathroom", null, null]]);
  assert.deepEqual(short(rooms[0].rows), [[1, "sockets", 1950, 75], [2, "dishwasher", 1800, 69], [2, "cooker", null, null], [2, "kettle", null, null], [2, "rest", 150, 6], [1, "fridge", null, null], [1, "hob", null, null]]);
  assert.deepEqual(short(rooms[1].rows), [[1, "washer", null, null], [1, "dryer", null, null]]);
  assert.deepEqual(unassigned, { value: 650, share: 25, since: null, incomplete: false });
});
test("a home with one plug for each device has no meters and nothing left over", () => {
  const { rooms } = rank({ machines: [device("tv", "living"), device("fan", "den"), device("lamp", "living")], values: { tv: 90, fan: 40, lamp: 5 }, sums: { living: 95, den: 40 }, home: 200 });
  assert.deepEqual(rooms.map((r) => [r.name, r.value, r.rows.map((x) => [x.kind, x.name])]), [["Living room", 95, [["machine", "tv"], ["machine", "lamp"]]], ["Den", 40, [["machine", "fan"]]]]);
});
test("a meter behind a meter; what is left is there only where something behind is measured", () => {
  const meters = [shared("line", "den"), shared("strip", "den", "line")], machines = [device("tv", "den", "strip"), device("fan", "den", "line")];
  assert.deepEqual(short(rank({ meters, machines, values: { line: 500, strip: 300 }, sums: { den: 500 } }).rooms[0].rows),
    [[1, "line", 500, null], [2, "strip", 300, null], [3, "tv", null, null], [2, "fan", null, null], [2, "rest", 200, null]]);
  assert.deepEqual(short(rank({ meters, machines, values: { line: 500 }, sums: { den: 500 } }).rooms[0].rows).map((r) => r[1]), ["line", "strip", "tv", "fan"]);
});
test("what is behind a silent meter is taken off the next one around it; never below 0", () => {
  const meters = [shared("line", "den"), shared("strip", "den", "line")], machines = [device("tv", "den", "strip")];
  const left = (tv) => rank({ meters, machines, values: { line: 500, tv }, sums: { den: 500 } }).rooms[0].rows.filter((r) => r.kind === "rest").map((r) => [r.depth, r.value]);
  assert.deepEqual([left(120), left(520)], [[[2, 380]], [[2, 0]]]);
});
test("a device of another room stands under its meter, with where it counts, and in its own room", () => {
  const { rooms } = rank({ meters: [shared("strip", "living")], machines: [device("fan", "bath", "strip")], values: { strip: 100, fan: 30 }, sums: { living: 70, bath: 30 } });
  assert.deepEqual(rooms.map((r) => [r.name, r.rows.map((x) => [x.depth, x.name ?? x.kind, x.value, x.elsewhere])]),
    [["Living room", [[1, "strip", 100, null], [2, "fan", 30, "Bathroom"], [2, "rest", 70, null]]], ["Bathroom", [[1, "fan", 30, null]]]]);
});
test("a device without a room is in that of its meter; a meter over several rooms is in none", () => {
  const { rooms } = rank({ meters: [shared("floor", null), shared("strip", "living", "floor")], machines: [device("tv", null, "strip"), device("fan", "bath", "floor"), device("radio", null)], values: { floor: 300, strip: 100, tv: 40, fan: 30 }, sums: { living: 100, bath: 30 }, home: 300 });
  assert.deepEqual(rooms.map((r) => [r.name, r.rows.map((x) => x.name ?? x.kind)]), [["Living room", ["strip", "tv", "rest"]], ["Bathroom", ["fan"]]]);
});
test("a room without a reading is built as every other: a dash, and its devices under it", () => {
  const { rooms } = rank({ machines: [device("ac", "den"), device("tv", "living"), device("fan", "bath")], values: { tv: 90, fan: 10 }, sums: { den: null, bath: 10 }, home: 200 });
  assert.deepEqual(rooms.map((r) => [r.name, r.value, short(r.rows)]), [["Bathroom", 10, [[1, "fan", 10, 5]]], ["Den", null, [[1, "ac", null, null]]], ["Living room", null, [[1, "tv", 90, 45]]]]);
});
test("the room says what its own entity says, also when its rows add up to something else", () => {
  const { rooms } = rank({ ...KITCHEN, values: { sockets: 1000 } });
  assert.deepEqual([rooms[0].value, rooms[0].rows[0].value], [1950, 1000]);
});
test("what belongs to no room: 0 for rooms a little above the home, not known beyond that or without the home", () => {
  const un = (home, more) => rank({ ...KITCHEN, home, ...more }).unassigned;
  assert.deepEqual([un(1900), un(1800), un(null)].map((u) => [u.value, u.share, u.incomplete]), [[0, 0, false], [null, null, true], [null, null, true]]);
  assert.deepEqual([un(1800, { patient: true }).value, un(1800, { patient: true }).incomplete], [0, false]);     // a moment above it is no fault yet
  assert.equal(rank({ ...KITCHEN, home: 1800 }).excess, true);
  assert.equal(rank({ ...KITCHEN, home: 1900 }).rooms[0].share, 100);
});
test("rows count from the moment their room does, what is left from the latest of all", () => {
  const asked = [], homes = [], from = { kitchen: 100, den: 300 };
  const { unassigned, rooms } = rankRooms({ meters: [shared("sockets", "kitchen")], machines: [device("ac", "den")], sums: ["kitchen", "den"], areaName: (a) => a, nameOf: (m) => m.id,
    sumOf: (a, since) => ({ value: since > from[a] ? 1 : 2, complete: true, since: from[a] }), read: (n, since) => { asked.push([n.id, since]); return { value: 2, since: null, until: null }; }, home: (since) => { homes.push(since); return 10; } });
  assert.deepEqual(new Map(asked), new Map([["sockets", 100], ["ac", 300]]));
  assert.deepEqual([unassigned.since, unassigned.value], [300, 7]);
  assert.deepEqual(rooms.map((r) => r.since), [100, 300]);
  assert.ok(homes.includes(300));
});
test("a wrong description is marked at the meter, a room's silent meter at the room", () => {
  const { rooms } = rank({ meters: [shared("strip", "den", null, { mismatch: true })], values: { strip: 5 }, sums: { den: { value: 5, complete: false, since: null } } });
  assert.deepEqual([rooms[0].complete, rooms[0].rows[0].mismatch], [false, true]);
});

const st = (state, attributes = {}) => ({ state, attributes: { component: "energy-meter", ...attributes } });
const ONLINE = { id: "strip", role: "shared", label: "Strip", area: "den", behind: null, power: "sensor.energy_meter_strip_power", energy: null, sources: ["sensor.s"] };
test("the meters and sums as energy-meter gives them", () => {
  const states = { "binary_sensor.energy_meter_strip_online": st("off", ONLINE), "binary_sensor.energy_meter_strip_mismatch": st("on", { id: "strip" }), "binary_sensor.energy_meter_grid_online": st("on", { id: "grid", role: "grid" }),
    "sensor.energy_meter_area_den_power": st("5", { area: "den" }), "sensor.energy_meter_area_den_energy": st("7", { area: "den" }), "sensor.energy_meter_area_bath_energy": { state: "unavailable", attributes: {} }, "sensor.energy_meter_area_x_power": st("5", { id: "area_x" }) };
  const { meters, sums } = readRooms({ states });
  assert.deepEqual(meters, [{ id: "strip", label: "Strip", area: "den", behind: null, power: "sensor.energy_meter_strip_power", energy: null, sources: ["sensor.s"], mismatch: true }]);
  assert.deepEqual([...sums], [["den", { power: "sensor.energy_meter_area_den_power", energy: "sensor.energy_meter_area_den_energy" }], ["bath", { power: null, energy: "sensor.energy_meter_area_bath_energy" }]]);
});
test("an older energy-meter has none, and what a meter is stays known while Home Assistant reloads", () => {
  assert.deepEqual(readRooms({ states: { "binary_sensor.energy_meter_old_online": st("on", { id: "old", role: "shared" }) } }).meters, []);
  assert.deepEqual(readRooms({ states: {} }).meters, []);
  const id = "binary_sensor.energy_meter_strip_online";
  readRooms({ states: { [id]: st("on", ONLINE) } });
  assert.equal(readRooms({ states: { [id]: { state: "unavailable", attributes: {} } } }).meters[0].label, "Strip");
});
// What each counted from `from` to `to`: `rate` a day since the day it was added, to the day it stopped.
const counting = (rate, added = 0, stopped = 30) => (from, to) => { const a = Math.max(from ?? 0, added), b = Math.min(to ?? 30, stopped); return b <= a ? null : { value: rate * (b - a), since: a > (from ?? 0) ? a : null, until: b < (to ?? 30) ? b : null }; };
const month = (values, meters = [shared("strip", "living")], machines = [device("tv", "living", "strip")]) => rankRooms({ meters, machines, sums: ["living"], sumOf: () => ({ value: 500, complete: true, since: null }), read: (n, from, to) => values[n.id]?.(from, to) ?? null,
  home: () => 1000, areaName: (a) => a, nameOf: (m) => m.id }).rooms[0].rows.map((r) => [r.name ?? r.kind, r.value, r.since, r.until]);
test("what is left of a meter that did not count the whole period is of the time in which it did, and says so", () => {
  assert.deepEqual(month({ strip: counting(10, 27), tv: counting(4) }), [["strip", 30, 27, null], ["tv", 120, null, null], ["rest", 18, 27, null]]);
  assert.deepEqual(month({ strip: counting(10, 0, 5), tv: counting(4) }), [["strip", 50, null, 5], ["tv", 120, null, null], ["rest", 30, null, 5]]);
  assert.deepEqual(month({ strip: counting(10), tv: counting(4, 20) }), [["strip", 300, null, null], ["tv", 40, 20, null], ["rest", 260, null, null]]);
  assert.deepEqual(month({ strip: counting(10, 0, 5), tv: counting(4, 20) }), [["strip", 50, null, 5], ["tv", 40, 20, null]]);      // never at the same time
});
