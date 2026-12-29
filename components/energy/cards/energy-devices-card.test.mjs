import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { all, hassOf, power, state, words } from "./testing/home.mjs";
import { clearDevices, clearMachines } from "./lib/device-list.js";
import { clearSums } from "./lib/device-sums.js";
import "./energy-devices-card.js";

const W = (v, unit = "W") => state(v, { unit_of_measurement: unit });
const STATES = { "sensor.energy_home_power": power(2530), "sensor.washer_power": W(1.85, "kW"), "sensor.dryer_power": W(420), "sensor.plug_power": W("unavailable"),
  "sensor.washer_energy": W(12, "kWh"), "sensor.dryer_energy": W(8, "kWh"), "sensor.other": state(1) };
const DEVICES = [{ stat_consumption: "sensor.dryer_energy", stat_rate: "sensor.dryer_power", name: "Dryer" }, { stat_consumption: "sensor.washer_energy", stat_rate: "sensor.washer_power", name: "Washer" },
  { stat_consumption: "sensor.plug_energy", stat_rate: "sensor.plug_power", name: "Plug" }, { stat_consumption: "supplier:pump", name: "Pump" }];
const PREFS = { energy_sources: [{ type: "grid", stat_energy_from: "sensor.in", stat_energy_to: "sensor.out" }], device_consumption: DEVICES };
const NOW = Date.parse("2026-06-18T18:00:00Z"), DAY = 24 * 3600e3;       // a Thursday, 20:00 in Warsaw
const MONDAY = Date.parse("2026-06-14T22:00:00Z"), MIDNIGHT = Date.parse("2026-06-17T22:00:00Z");
const row = (start, change) => ({ start, change });
// Hourly rows and today's, by meter.
const HOURS = { "sensor.in": [row(MONDAY, 9)], "sensor.out": [row(MONDAY, 1)], "sensor.washer_energy": [row(MONDAY, 0.6)], "sensor.dryer_energy": [row(MONDAY + 2 * DAY + 12 * 3600e3, 2)] };
const LAST = row(NOW - 300e3, 0);      // each still counts
const FIVE = { "sensor.in": [row(MIDNIGHT, 2), LAST], "sensor.out": [row(MIDNIGHT, 0), LAST], "sensor.washer_energy": [row(MIDNIGHT, 0.4), LAST], "sensor.dryer_energy": [row(MIDNIGHT + 14 * 3600e3, 0.5), LAST] };

let made = [];
function mount(t, { prefs = PREFS, states = STATES, language = "en", config = {}, stats = (m) => (m.period === "hour" ? HOURS : FIVE), now = NOW } = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now });
  const asked = [], home = { prefs, stats };
  const callWS = async (m) => {
    asked.push(m);
    const answer = m.type === "energy/get_prefs" ? home.prefs : await home.stats(m);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const card = document.createElement("energy-devices-card");
  card.setConfig({ type: "custom:energy-devices-card", ...config });
  const hass = Object.assign(hassOf(states, language, callWS), { config: { time_zone: "Europe/Warsaw" } });
  card.hass = hass;
  document.body.append(card);
  made.push(card);
  return { card, asked, home, hass, push: (more) => { card.hass = { ...hass, states: { ...states, ...more } }; } };
}
const settle = () => new Promise((r) => setImmediate(() => setImmediate(r)));
const rows = (card) => all(card, "[data-stat]"), of = (card, stat) => all(card, `[data-stat="${stat}"]`)[0];
const rest = (card) => all(card, "[data-rest]")[0];
const click = async (card, period) => { all(card, `[data-period=${period}]`)[0].click(); await settle(); };
beforeEach(() => { clearDevices(); clearMachines(); clearSums(); made.forEach((c) => c.remove()); made = []; });

test("now: the largest first with its power, its part and its bar; only what is known, and no remainder (SPEC-117)", async (t) => {
  const { card } = mount(t, { language: "pl" });
  await settle();
  assert.deepEqual(rows(card).map((r) => r.dataset.stat), ["sensor.washer_energy", "sensor.dryer_energy"]);
  assert.equal(words(rows(card)[0]), "1 Washer 1850 W 73 %");
  assert.equal(rest(card), undefined);
  assert.doesNotMatch(words(card), /Plug|Pump|Bez własnego/);
  assert.equal(rows(card)[0].querySelector("i").style.width, "100%");
  assert.equal(rows(card)[1].querySelector("i").style.width, `${((100 * 420) / 1850).toFixed(1)}%`);
});

test("a power sensor from the settings redraws the card, another state does not", async (t) => {
  const { card, push } = mount(t);
  await settle();
  push({ "sensor.dryer_power": W(500) });
  assert.match(words(of(card, "sensor.dryer_energy")), /500 W/);
  const before = rows(card)[0].firstChild;
  push({ "sensor.dryer_power": card._hass.states["sensor.dryer_power"], "sensor.other": state(2) });
  assert.equal(rows(card)[0].firstChild, before);
});

test("the week in kWh, and since when for what began late, in Home Assistant's time zone", async (t) => {
  const { card } = mount(t, { language: "pl" });
  await settle();
  await click(card, "week");
  assert.equal(words(of(card, "sensor.washer_energy")), "2 Washer 1,0 kWh 10 %");
  assert.equal(words(of(card, "sensor.dryer_energy")), "1 Dryer od 17 cze 2,5 kWh 25 %");
  assert.equal(of(card, "sensor.plug_energy"), undefined);
  assert.deepEqual(all(card, "[data-period]").map((b) => b.getAttribute("aria-pressed")), ["false", "false", "true", "false"]);
});

test("today: since what hour a meter counts, if it is new", async (t) => {
  const { "sensor.dryer_energy": before, ...others } = HOURS;
  const { card } = mount(t, { language: "pl", config: { period: "today" }, stats: (m) => (m.period === "hour" ? others : FIVE) });
  await settle();
  assert.equal(words(of(card, "sensor.dryer_energy")), "1 Dryer od 14:00 0,5 kWh 25 %");
});

test("a meter that stopped says until when", async (t) => {
  const stopped = { ...FIVE, "sensor.in": [row(MIDNIGHT, 2), row(MIDNIGHT + 10 * 3600e3 - 300e3, 1)], 
    "sensor.washer_energy": [0.4, 0, 0].map((kwh, i) => row(MIDNIGHT + [0, 10, 12][i] * 3600e3 - (i && 300e3), kwh)), "sensor.dryer_energy": [row(MIDNIGHT, 0), row(MIDNIGHT + 10 * 3600e3 - 300e3, 0), LAST] };
  const { card } = mount(t, { language: "pl", config: { period: "today" }, stats: (m) => (m.period === "hour" ? HOURS : stopped) });
  await settle();
  assert.equal(words(of(card, "sensor.washer_energy")), "1 Washer do 12:00 0,4 kWh");
  await click(card, "week");
  assert.match(words(of(card, "sensor.washer_energy")), /Washer do 18 cze, 12:00 /);
});

test("the answer of the view left behind does not count for the one now shown", async (t) => {
  const answers = [];
  const { card } = mount(t, { stats: (m) => new Promise((r) => answers.push(() => r(m.period === "hour" ? HOURS : FIVE))) });
  await settle();
  await click(card, "week");
  const week = answers.splice(0);
  await click(card, "today");
  week.forEach((give) => give());
  await settle();
  assert.equal(rows(card).length, 0);
  answers.forEach((give) => give());
  await settle();
  assert.match(words(of(card, "sensor.washer_energy")), /0\.4 kWh/);
});

test("a device entered while its power stands still shows it at once", async (t) => {
  const { card, home, push } = mount(t);
  await settle();
  push({ "sensor.new_power": W(700) });          // nothing the card reads yet
  home.prefs = { ...PREFS, device_consumption: [...DEVICES, { stat_consumption: "sensor.new_energy", stat_rate: "sensor.new_power", name: "New" }] };
  t.mock.timers.tick(5 * 60_000);
  await settle();
  assert.match(words(of(card, "sensor.new_energy")), /700 W/);
});

test("rows keep their place for a while and are the same elements, so that a tap or the focus survives", async (t) => {
  const { card, push } = mount(t);
  await settle();
  const before = rows(card);
  push({ "sensor.dryer_power": W(3000) });
  assert.ok(rows(card).every((r, i) => r === before[i]));
  t.mock.timers.tick(30_000);
  assert.equal(rows(card)[0], before[1]);
});

test("a late answer does not replace the view now shown", async (t) => {
  let answer;
  const { card } = mount(t, { stats: () => new Promise((r) => { answer = () => r({}); }) });
  await settle();
  await click(card, "week");
  assert.equal(rows(card).length, 0);
  await click(card, "now");
  answer();
  await settle();
  assert.match(words(of(card, "sensor.washer_energy")), /1,850 W/);
});

test("after midnight the new day is shown without a reload", async (t) => {
  const { card, asked } = mount(t, { config: { period: "today" }, now: Date.parse("2026-06-18T21:58:00Z") });
  await settle();
  const count = asked.length;
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(asked.length, count);
  t.mock.timers.tick(70_000);
  await settle();
  assert.equal(asked.at(-1).start_time, "2026-06-18T22:00:00.000Z");
});

test("a device added to the settings appears within five minutes", async (t) => {
  const { card, home } = mount(t, { states: { ...STATES, "sensor.other_power": W(5) } });
  await settle();
  home.prefs = { ...PREFS, device_consumption: [...DEVICES, { stat_consumption: "sensor.new_energy", stat_rate: "sensor.other_power", name: "New" }] };
  t.mock.timers.tick(5 * 60_000);
  await settle();
  assert.ok(of(card, "sensor.new_energy"));
});

test("a tap opens the details of the sensor shown, where there is one", async (t) => {
  const { card } = mount(t), opened = [];
  await settle();
  const listen = (e) => opened.push([e.detail.entityId, e.composed]);
  document.body.addEventListener("hass-more-info", listen);
  of(card, "sensor.washer_energy").click();
  await click(card, "week");
  of(card, "sensor.washer_energy").click();
  document.body.removeEventListener("hass-more-info", listen);
  assert.deepEqual(opened, [["sensor.washer_power", true], ["sensor.washer_energy", true]]);
});

test("what cannot be shown is said, and nothing before the first answer", async (t) => {
  const { card } = mount(t, { prefs: { energy_sources: [], device_consumption: [] } });
  assert.doesNotMatch(words(card), /No devices|could not/);
  await settle();
  assert.match(words(card), /No devices yet\. Open Energy in Home Assistant's sidebar/);
  assert.equal(rest(card), undefined);
});
test("unreadable settings are not 'no devices'", async (t) => {
  const { card } = mount(t, { prefs: new Error("no") });
  await settle();
  assert.match(words(card), /data could not be read/);
});
test("failed statistics are said; the powers still stand", async (t) => {
  const { card } = mount(t, { stats: async () => new Error("no"), config: { period: "month" } });
  await settle();
  assert.match(words(card), /data could not be read/);
  assert.equal(rows(card).length, 0);
  await click(card, "now");
  assert.equal(rows(card).length, 2);
});
test("one failed refresh keeps what is shown", async (t) => {
  const { card, home } = mount(t, { config: { period: "today" } });
  await settle();
  home.stats = async () => new Error("no");
  home.prefs = new Error("no");
  t.mock.timers.tick(6 * 60_000);
  await settle();
  assert.equal(rows(card).length, 2);
});

test("a list longer than its room says that more lies below", async (t) => {
  const { card, push } = mount(t);
  await settle();
  const list = all(card, ".list")[0];
  Object.defineProperties(list, { scrollHeight: { value: 400 }, clientHeight: { value: 300 } });
  push({ "sensor.dryer_power": W(430) });
  assert.ok(list.hasAttribute("data-more"));
  list.scrollTop = 100;
  list.dispatchEvent(new Event("scroll"));
  assert.ok(!list.hasAttribute("data-more"));
});

test("devices above the home for a minute: the total is not whole, and that is all that is said", async (t) => {
  const { card } = mount(t, { states: { ...STATES, "sensor.energy_home_power": power(300) } });
  await settle();
  assert.equal(all(card, ".foot")[0].textContent, "");
  t.mock.timers.tick(70_000);
  assert.equal(all(card, ".foot")[0].textContent, "the home's use is incomplete");
  assert.equal(rows(card).length, 2);
});

test("a name is text, the timer ends with the card, an unknown period is refused", async (t) => {
  const { card, asked } = mount(t, { prefs: { ...PREFS, device_consumption: [{ stat_consumption: "sensor.x", stat_rate: "sensor.dryer_power", name: "<b>x</b>" }] } });
  await settle();
  assert.match(words(card), /<b>x<\/b>/);
  card.remove();
  const count = asked.length;
  t.mock.timers.tick(20 * 60_000);
  await settle();
  assert.equal(asked.length, count);
  assert.throws(() => document.createElement("energy-devices-card").setConfig({ period: "year" }), /period/);
});

const OVEN = { "sensor.appliances_oven": state("running", { component: "appliances", id: "oven", kind: "dishwasher", label: null, order: 0, readings: { energy: "sensor.oven_energy", power: "sensor.oven_power" } }), "sensor.oven_power": W(100), "sensor.oven_energy": W(3, "kWh") };
test("a machine with a meter is listed without being in the settings, and counts", async (t) => {
  const { card } = mount(t, { states: { ...STATES, ...OVEN }, stats: (m) => ({ ...(m.period === "hour" ? HOURS : FIVE), "sensor.oven_energy": [row(MONDAY, 0), row(MIDNIGHT, 0.5), LAST] }) });
  await settle();
  assert.equal(words(of(card, "sensor.oven_energy")), "3 Dishwasher 100 W 4 %");
  await click(card, "today");
  assert.match(words(of(card, "sensor.oven_energy")), /Dishwasher.* 0\.5 kWh/);
});
test("a machine that comes while the card is open is listed; alone it is enough for a list", async (t) => {
  const { card, push } = mount(t, { prefs: { ...PREFS, device_consumption: [] } });
  await settle();
  assert.match(words(card), /No devices yet/);
  push(OVEN);
  t.mock.timers.tick(10_000);
  await settle();
  assert.ok(of(card, "sensor.oven_energy"));
  assert.doesNotMatch(words(card), /No devices yet/);
});
const made_of = (id, over) => ({ [`sensor.appliances_${id}`]: state("ready", { component: "appliances", id, kind: "washer", label: null, order: 0, runs: true, readings: {}, ...over }) });
test("what has no meter is not named; one with only a power is there now and not for a day; one at rest stays", async (t) => {
  const states = { ...STATES, ...made_of("radio", { kind: "speaker", label: "Radio" }), ...made_of("fan", { label: "Fan", order: 2, readings: { power: "sensor.fan_w" } }), "sensor.fan_w": W(900), "sensor.dryer_power": W(0) };
  const { card } = mount(t, { states });
  await settle();
  assert.equal(words(of(card, "sensor.fan_w")), "2 Fan 900 W 36 %");
  assert.equal(words(of(card, "sensor.dryer_energy")), "Dryer 0 W");
  assert.doesNotMatch(words(card), /Radio/);
  await click(card, "today");
  assert.equal(of(card, "sensor.fan_w"), undefined);
  assert.doesNotMatch(words(card), /Fan|Radio/);
});
test("devices of which none is known in the view: that is said", async (t) => {
  const { card } = mount(t, { states: { "sensor.energy_home_power": power(500) } });
  await settle();
  assert.equal(all(card, ".empty")[0].textContent, "Nothing is measured in this view");
  assert.equal(all(card, ".empty")[0].hidden, false);
});

test("only powers: a period says that nothing is measured in it, in both views", async (t) => {
  const states = { ...ROOMS, ...in_kitchen("fan", "washer", 0, { readings: { power: "sensor.fan_w" } }), "sensor.fan_w": W(90) }, BARE_HOME = { energy_sources: [], device_consumption: [] };
  const alone = Object.fromEntries(Object.entries(states).filter(([id]) => /fan|home_power/.test(id)));
  for (const prefs of [BARE, BARE_HOME]) {
    const { card } = mount(t, { states: alone, prefs, config: { period: "today" } });
    await settle();
    assert.equal(all(card, ".empty")[0].textContent, "Nothing is measured in this view");
    assert.equal(all(card, ".empty")[0].hidden, false);
    t.mock.timers.reset();
  }
});
test("a shared meter added in the middle of the day: what is left of it is of its own hours", async (t) => {
  const from = MIDNIGHT + 10 * 3600e3;
  const five = { "sensor.in": [row(MIDNIGHT, 9), LAST], "sensor.out": [row(MIDNIGHT, 0), LAST], "sensor.energy_meter_area_kitchen_energy": [row(MIDNIGHT, 5), LAST], "sensor.energy_meter_sockets_energy": [row(from, 2), LAST], "sensor.dish_kwh": [row(MIDNIGHT, 3), row(from, 1.5), LAST] };
  const { card } = mount(t, { states: ROOMS, prefs: BARE, language: "pl", config: { period: "today", view: "rooms" }, stats: (m) => (m.period === "hour" ? {} : five) });
  await settle();
  assert.deepEqual(tree(card).slice(1, 5), ["1 Sockets od 10:00 2,0 kWh 22 %", "2 Zmywarka 4,5 kWh 50 %", "2 Czajnik —", "2 pozostałe od 10:00 0,5 kWh 6 %"]);
});
test("two counters of one device, and two devices on one counter, are said in the row", async (t) => {
  const states = { ...STATES, ...made_of("dryer", { kind: "dryer", readings: { energy: "sensor.other", power: "sensor.dryer_power" } }), ...made_of("washer", { order: 1, label: "Mine", readings: { energy: "sensor.washer_energy" } }), ...made_of("second", { order: 2, label: "Second", readings: { energy: "sensor.washer_energy" } }) };
  const { card } = mount(t, { states });
  await settle();
  assert.match(words(of(card, "sensor.dryer_energy")), /two different counters/);
  assert.match(words(of(card, "sensor.washer_energy")), /Mine together with: Second/);
});
test("machines alone are no list while the settings cannot be read", async (t) => {
  const { card } = mount(t, { states: { ...STATES, ...OVEN }, prefs: new Error("no") });
  await settle();
  assert.match(words(card), /data could not be read/);
});
test("a tap tells which device it was; who answers it keeps Home Assistant's details closed", async (t) => {
  const { card } = mount(t, { states: { ...STATES, ...OVEN } }), told = [], opened = [];
  await settle();
  const device = (e) => { told.push([e.detail, e.composed]); if (e.detail.machine) e.preventDefault(); }, info = (e) => opened.push(e.detail.entityId);
  document.body.addEventListener("domosenso-device", device);
  document.body.addEventListener("hass-more-info", info);
  of(card, "sensor.oven_energy").click();
  of(card, "sensor.dryer_energy").click();
  document.body.removeEventListener("domosenso-device", device);
  document.body.removeEventListener("hass-more-info", info);
  assert.deepEqual(told, [[{ machine: "oven", stat: "sensor.oven_energy", rate: "sensor.oven_power", name: "Dishwasher" }, true], [{ machine: null, stat: "sensor.dryer_energy", rate: "sensor.dryer_power", name: "Dryer" }, true]]);
  assert.deepEqual(opened, ["sensor.dryer_power"]);
});

// ---- The rooms (SPEC-117)
const meter = (id, over) => state("on", { component: "energy-meter", id, role: "shared", label: "Sockets", area: "kitchen", behind: null, power: `sensor.energy_meter_${id}_power`, energy: `sensor.energy_meter_${id}_energy`, sources: ["sensor.raw_w", "sensor.raw_kwh"], ...over });
const sum = (v, unit, over) => state(v, { component: "energy-meter", area: "kitchen", complete: true, unmeasured: [], unit_of_measurement: unit, ...over });
const in_kitchen = (id, kind, order, over) => made_of(id, { kind, order, area: "kitchen", area_name: "Kitchen", behind: null, ...over });
const ROOMS = { ...STATES, "sensor.energy_home_power": power(2600), "binary_sensor.energy_meter_sockets_online": meter("sockets"), "sensor.energy_meter_sockets_power": W(1950), "sensor.energy_meter_sockets_energy": W(50, "kWh"),
  "sensor.raw_w": W(1950), "sensor.raw_kwh": W(50, "kWh"), "sensor.energy_meter_area_kitchen_power": sum(1950, "W"), "sensor.energy_meter_area_kitchen_energy": sum(3, "kWh"),
  ...in_kitchen("dishwasher", "dishwasher", 0, { behind: "sockets", readings: { power: "sensor.dish_w", energy: "sensor.dish_kwh" } }), "sensor.dish_w": W(1800), "sensor.dish_kwh": W(20, "kWh"),
  ...in_kitchen("kettle", "kettle", 1, { behind: "sockets" }), ...in_kitchen("fridge", "fridge", 2), ...made_of("ac", { kind: "air_conditioner", order: 3, area: "den", area_name: "Den", behind: null }) };
const BARE = { energy_sources: PREFS.energy_sources, device_consumption: [] };
const tree = (card) => all(card, "[data-key]").map((r) => `${r.dataset.depth} ${words(r)}`);
const see = async (card, view) => { all(card, `[data-view=${view}]`)[0].click(); await settle(); };
const switches = (card) => all(card, "[data-view]").filter((b) => !b.parentNode.hidden).map((b) => [b.textContent, b.getAttribute("aria-pressed")]);

test("rooms: each with what it uses and by what; what nobody measures is a dash", async (t) => {
  const { card } = mount(t, { states: ROOMS, prefs: BARE, language: "pl" });
  await settle();
  assert.deepEqual(switches(card), [["Urządzenia", "true"], ["Pomieszczenia", "false"]]);
  assert.equal(tree(card).length, 0);
  await see(card, "rooms");
  assert.deepEqual(tree(card), ["0 Kitchen 1950 W 75 %", "1 Sockets 1950 W 75 %", "2 Zmywarka 1800 W 69 %", "2 Czajnik —", "2 pozostałe 150 W 6 %", "1 Lodówka —", "0 Den —", "1 Klimatyzator —", "0 Nieprzypisane do pomieszczeń 650 W 25 %"]);
  assert.equal(rows(card).length, 0);
  await see(card, "devices");
  assert.deepEqual([rows(card).length, tree(card).length], [1, 0]);
});
test("every room has the same rows and the same look of its name, whether it has a reading or not", async (t) => {
  const { card } = mount(t, { states: ROOMS, prefs: BARE, config: { view: "rooms" } });
  await settle();
  const of_ = (key) => all(card, "[data-key]").find((r) => r.dataset.key === key), look = (key) => { const { fontWeight, fontSize } = getComputedStyle(of_(key).querySelector(".n")); return [of_(key).dataset.depth, fontWeight, fontSize]; };
  assert.deepEqual(look("room:den"), look("room:kitchen"));
  assert.deepEqual(look("machine:ac"), look("machine:fridge"));
  assert.equal(of_("room:den").querySelector(".n small"), null);
});
test("a room says its own entity's number, at least that when a meter is silent, and a wrong description is said at the meter", async (t) => {
  const states = { ...ROOMS, "sensor.energy_meter_sockets_power": W(1000), "sensor.energy_meter_area_kitchen_power": sum(1.95, "kW", { complete: false }), "binary_sensor.energy_meter_sockets_mismatch": state("on") };
  const { card } = mount(t, { states, prefs: BARE, config: { view: "rooms" } });
  await settle();
  assert.deepEqual(tree(card).slice(0, 2), ["0 Kitchen at least 1,950 W 75 %", "1 Sockets the description does not fit the readings 1,000 W 38 %"]);
});
test("rooms over a period: from the moment the room counts, and the period stays with the switch", async (t) => {
  const from = MIDNIGHT + 10 * 3600e3;
  const five = { "sensor.in": [row(MIDNIGHT, 5), row(from, 4), LAST], "sensor.out": [row(MIDNIGHT, 0), row(from, 0), LAST], "sensor.energy_meter_area_kitchen_energy": [row(from, 2), LAST], "sensor.energy_meter_sockets_energy": [row(MIDNIGHT, 3), row(from, 2), LAST], "sensor.dish_kwh": [row(MIDNIGHT, 3), row(from, 1.5), LAST] };
  const { card, asked } = mount(t, { states: ROOMS, prefs: BARE, language: "pl", config: { period: "today" }, stats: (m) => (m.period === "hour" ? {} : five) });
  await settle();
  const count = asked.length;
  await see(card, "rooms");
  assert.equal(asked.length, count);        // the switch needs no new answer
  assert.deepEqual(tree(card).slice(0, 5), ["0 Kitchen od 10:00 2,0 kWh 50 %", "1 Sockets 2,0 kWh 50 %", "2 Zmywarka 1,5 kWh 38 %", "2 Czajnik —", "2 pozostałe 0,5 kWh 13 %"]);
  assert.equal(tree(card).at(-1), "0 Nieprzypisane do pomieszczeń od 10:00 2,0 kWh 50 %");
  assert.equal(all(card, "[data-period=today]")[0].getAttribute("aria-pressed"), "true");
});
test("the home above or without a number: what belongs to no room is a dash with the reason", async (t) => {
  const { card } = mount(t, { states: { ...ROOMS, "sensor.energy_home_power": power("unavailable") }, prefs: BARE, config: { view: "rooms" } });
  await settle();
  assert.equal(tree(card).at(-1), "0 Not assigned to a room the home's use is incomplete —");
  assert.equal(tree(card)[0], "0 Kitchen 1,950 W");
});
test("a shared meter is no device, whichever of its names the settings use, and nothing is 'included in' it", async (t) => {
  for (const [stat, rate] of [["sensor.energy_meter_sockets_energy", "sensor.energy_meter_sockets_power"], ["sensor.raw_kwh", "sensor.raw_w"]]) {
    const prefs = { ...BARE, device_consumption: [{ stat_consumption: stat, stat_rate: rate, name: "Sockets" }, { stat_consumption: "sensor.dish_kwh", stat_rate: "sensor.dish_w", included_in_stat: stat }] };
    const { card } = mount(t, { states: ROOMS, prefs });
    await settle();
    assert.deepEqual(rows(card).map(words), ["1 Dishwasher 1,800 W 69 %"]);
    card.remove();
    clearDevices();
    t.mock.timers.reset();
  }
});
test("without a room's sum there is no switch, and the view 'rooms' opens on the devices", async (t) => {
  const { card } = mount(t, { config: { view: "rooms" } });
  await settle();
  assert.deepEqual(switches(card), []);
  assert.match(words(card), /What uses the most/);
  assert.equal(rows(card).length, 2);
  assert.throws(() => document.createElement("energy-devices-card").setConfig({ view: "floors" }), /view/);
});
const opens = (card) => all(card, "[data-key]").filter((r) => r.hasAttribute("aria-expanded")).map((r) => [r.dataset.key, r.getAttribute("aria-expanded")]);
const tapOn = async (card, key) => { all(card, "[data-key]").find((r) => r.dataset.key === key).click(); await settle(); };
test("a tap on a room or a meter folds what is in it, and the next one brings it back; its own number stays", async (t) => {
  window.localStorage.clear();
  const { card } = mount(t, { states: ROOMS, prefs: BARE, config: { view: "rooms" } });
  await settle();
  const whole = tree(card);
  assert.deepEqual(opens(card), [["room:kitchen", "true"], ["meter:sockets", "true"], ["room:den", "true"]], "only what has something in it");
  await tapOn(card, "meter:sockets");
  assert.deepEqual(tree(card), ["0 Kitchen 1,950 W 75 %", "1 Sockets 1,950 W 75 %", "1 Fridge —", "0 Den —", "1 Air conditioner —", "0 Not assigned to a room 650 W 25 %"]);
  await tapOn(card, "room:kitchen");
  assert.deepEqual(tree(card).slice(0, 2), ["0 Kitchen 1,950 W 75 %", "0 Den —"]);
  await tapOn(card, "room:kitchen");
  assert.equal(tree(card)[2], "1 Fridge —", "the meter in it is still folded");
  await tapOn(card, "meter:sockets");
  assert.deepEqual(tree(card), whole);
});
test("what is folded stays so on this device, over a new number, another period and a reload", async (t) => {
  window.localStorage.clear();
  const first = mount(t, { states: ROOMS, prefs: BARE, config: { view: "rooms" } });
  await settle();
  await tapOn(first.card, "room:kitchen");
  first.push({ "sensor.dish_w": W(1700) });
  assert.equal(opens(first.card)[0][1], "false");
  await click(first.card, "today");
  await click(first.card, "now");
  assert.equal(opens(first.card)[0][1], "false");
  first.card.remove(); clearDevices(); t.mock.timers.reset();
  const second = mount(t, { states: ROOMS, prefs: BARE, config: { view: "rooms" } });
  await settle();
  assert.deepEqual(opens(second.card), [["room:kitchen", "false"], ["room:den", "true"]]);
  window.localStorage.setItem("domosenso-energy-rooms-folded", "{broken");
  second.card.remove(); clearDevices(); t.mock.timers.reset();
  const third = mount(t, { states: ROOMS, prefs: BARE, config: { view: "rooms" } });
  await settle();
  assert.equal(opens(third.card)[0][1], "true");
  window.localStorage.clear();
});
test("a tap on a device tells what it was; a room and a meter fold, and what is left is no button", async (t) => {
  window.localStorage.clear();
  const { card } = mount(t, { states: ROOMS, prefs: BARE, config: { view: "rooms" } }), told = [], opened = [];
  await settle();
  const device = (e) => told.push([e.detail.machine, e.detail.stat, e.detail.rate, e.detail.name]), info = (e) => opened.push(e.detail.entityId);
  document.body.addEventListener("domosenso-device", device);
  document.body.addEventListener("hass-more-info", info);
  for (const r of all(card, "[data-key]")) if (!r.hasAttribute("aria-expanded")) r.click();
  await tapOn(card, "room:kitchen");
  await tapOn(card, "room:kitchen");
  document.body.removeEventListener("domosenso-device", device);
  document.body.removeEventListener("hass-more-info", info);
  assert.deepEqual(told, [["dishwasher", "sensor.dish_kwh", "sensor.dish_w", "Dishwasher"], ["kettle", null, null, "Kettle"], ["fridge", null, null, "Fridge"], ["ac", null, null, "Air conditioner"]]);
  assert.deepEqual(opened, ["sensor.dish_w"]);
  assert.deepEqual(all(card, "div[data-key]").map((r) => r.dataset.key), ["rest:meter:sockets", "unassigned"]);
});
test("an older energy-meter or appliances: the devices as before", async (t) => {
  const { "binary_sensor.energy_meter_sockets_online": gone, ...states } = ROOMS;
  const { card } = mount(t, { states: { ...states, "binary_sensor.energy_meter_sockets_online": state("on", { component: "energy-meter", id: "sockets", role: "device" }), ...made_of("dishwasher", { kind: "dishwasher", readings: { power: "sensor.dish_w" } }) }, config: { view: "rooms" } });
  await settle();
  assert.ok(tree(card)[0].startsWith("0 Kitchen"));
  await see(card, "devices");
  assert.ok(of(card, "sensor.dish_w"));
});
test("rows of the rooms are the same elements after a redraw and keep their order for a while", async (t) => {
  const { card, push } = mount(t, { states: { ...ROOMS, ...in_kitchen("oven", "oven", 5, { readings: { power: "sensor.oven_w" } }), "sensor.oven_w": W(100) }, prefs: BARE, config: { view: "rooms" } });
  await settle();
  const before = all(card, "[data-key]"), keys = () => all(card, "[data-key]").map((r) => r.dataset.key);
  const order = keys();
  push({ "sensor.oven_w": W(3000), ...in_kitchen("oven", "oven", 5, { readings: { power: "sensor.oven_w" } }) });
  assert.deepEqual(keys(), order);
  assert.equal(all(card, "[data-key]")[0], before[0]);
  t.mock.timers.tick(40_000);
  assert.equal(keys()[1], "machine:oven");
});

// ---- SPEC-115: Home Assistant's settings may still name the plug where the machine already names its virtual meter.
const V = { energy: "sensor.energy_meter_device_washer_energy", power: "sensor.energy_meter_device_washer_power" };
const own = (what, v, unit) => ({ [V[what]]: state(v, { component: "energy-meter", id: "washer", source: `sensor.washer_${what}`, unit_of_measurement: unit }) });
const VIRTUAL = { ...STATES, ...own("energy", 3, "kWh"), ...own("power", 1850, "W"), ...made_of("washer", { readings: V }) };
const FEW = (over) => ({ ...PREFS, device_consumption: [{ stat_consumption: "sensor.washer_energy", stat_rate: "sensor.washer_power", name: "Washer" }, { stat_consumption: "sensor.dryer_energy", name: "Dryer", included_in_stat: "sensor.washer_energy" }].map((d, i) => (i ? d : { ...d, ...over })) });
const withV = (rows) => ({ ...rows, [V.energy]: rows["sensor.washer_energy"] });

for (const [what, prefs] of [["the plug", FEW()], ["the plug's counter alone", FEW({ stat_rate: undefined })], ["the virtual meter", FEW({ stat_consumption: V.energy, stat_rate: V.power })],
  ["both", { ...FEW(), device_consumption: [...FEW().device_consumption, { stat_consumption: V.energy, stat_rate: V.power, name: "Washer" }] }]]) {
  test(`settings that name ${what}: one row, by the virtual meter`, async (t) => {
    const { card } = mount(t, { prefs, states: VIRTUAL, stats: (m) => withV(m.period === "hour" ? HOURS : FIVE) });
    await settle();
    assert.deepEqual([of(card, V.energy) != null, of(card, "sensor.washer_energy") == null, all(card, "[data-stat]").filter((r) => /washer/i.test(r.dataset.stat)).length], [true, true, 1]);
    assert.match(words(of(card, V.energy)), /1[.,]?850 W/);
    await click(card, "week");
    assert.match(words(of(card, V.energy)), /1\.0 kWh/);
  });
}

// ---- The cost beside the power (SPEC-115): in place of the part, once the home counts it
const Z = (v, unit, more = {}) => state(v, { unit_of_measurement: unit, component: "energy-meter", complete: true, ...more });
const VM = (id) => `sensor.energy_meter_device_${id}`;
// The dishwasher and a kettle behind the kitchen's sockets, a washer without a supply, and an air conditioner without a power.
const metered = (id, w, kwh) => ({ ...(w != null && { [`${VM(id)}_power`]: Z(w, "W", { id, source: `sensor.${id}_w` }) }), [`${VM(id)}_energy`]: Z(kwh, "kWh", { id, source: `sensor.${id}_kwh` }) });
const PRICED = { "sensor.energy_home_power": power(2600), "binary_sensor.energy_meter_sockets_online": meter("sockets"), "sensor.energy_meter_sockets_power": W(1950), "sensor.energy_meter_sockets_energy": W(50, "kWh"),
  "sensor.energy_meter_area_kitchen_power": sum(1950, "W"), "sensor.energy_meter_area_kitchen_energy": sum(3, "kWh"),
  ...metered("dish", 1800, 9), ...metered("washer", 400, 5), ...metered("ac", null, 5),
  ...in_kitchen("dish", "dishwasher", 0, { behind: "sockets", readings: { power: `${VM("dish")}_power`, energy: `${VM("dish")}_energy` } }),
  ...in_kitchen("washer", "washer", 1, { readings: { power: `${VM("washer")}_power`, energy: `${VM("washer")}_energy` } }),
  ...in_kitchen("ac", "air_conditioner", 2, { readings: { energy: `${VM("ac")}_energy` } }),
  "sensor.energy_meter_sockets_cost_rate": Z(2.32, "PLN/h"), [`${VM("dish")}_cost_rate`]: Z(2.14, "PLN/h"), "sensor.energy_meter_area_kitchen_cost_rate": Z(2.32, "PLN/h", { complete: false }),
  "sensor.energy_meter_sockets_cost": Z(4, "PLN"), [`${VM("dish")}_cost`]: Z(3, "PLN"), [`${VM("ac")}_cost`]: Z(1, "PLN"), "sensor.energy_meter_area_kitchen_cost": Z(4, "PLN") };
const COSTS = "sensor.energy_meter_sockets_cost", from = MIDNIGHT + 10 * 3600e3;
const priced = { "sensor.in": [row(MIDNIGHT, 9), LAST], "sensor.out": [row(MIDNIGHT, 0), LAST], "sensor.energy_meter_area_kitchen_energy": [row(MIDNIGHT, 5), LAST], "sensor.energy_meter_sockets_energy": [row(MIDNIGHT, 3), LAST],
  [`${VM("dish")}_energy`]: [row(MIDNIGHT, 2), LAST], [`${VM("ac")}_energy`]: [row(MIDNIGHT, 1), LAST], [COSTS]: [row(from, 2.5), LAST], [`${VM("dish")}_cost`]: [row(from, 1.5), LAST], [`${VM("ac")}_cost`]: [row(from, 0.4), LAST],
  "sensor.energy_meter_area_kitchen_cost": [row(from, 2.9), LAST] };
const byKey = (card, key) => words(all(card, `[data-key="${key}"]`)[0]);

test("costs: a room, its meters and devices say what they cost an hour, and nothing its part", async (t) => {
  const { card } = mount(t, { states: PRICED, prefs: BARE, language: "pl", config: { view: "rooms" } });
  await settle();
  assert.match(byKey(card, "room:kitchen"), /1950 W ~2,32 zł\/h$/);
  assert.match(byKey(card, "meter:sockets"), /1950 W 2,32 zł\/h$/);
  assert.match(byKey(card, "machine:dish"), /1800 W 2,14 zł\/h$/);
  assert.match(byKey(card, "machine:washer"), /400 W —$/, "its price is not known");
  assert.match(byKey(card, "machine:ac"), /[^—] —$/, "one dash where its power is not known");
  assert.match(byKey(card, "rest:meter:sockets"), /150 W 0,18 zł\/h$/);
  assert.match(byKey(card, "unassigned"), /650 W —$/);
  assert.doesNotMatch(words(card), /%/);
  assert.ok(card.shadowRoot.querySelector(".list").hasAttribute("data-costs"));
});

test("costs over a day, and once since when they are counted", async (t) => {
  const { card, asked } = mount(t, { states: PRICED, prefs: BARE, language: "pl", config: { view: "rooms", period: "today" }, stats: (m) => (m.period === "hour" ? {} : priced) });
  await settle();
  assert.match(byKey(card, "room:kitchen"), /5,0 kWh 2,90 zł$/);
  assert.match(byKey(card, "machine:ac"), /1,0 kWh 0,40 zł$/);
  assert.match(byKey(card, "rest:meter:sockets"), /1,0 kWh 1,00 zł$/);
  assert.doesNotMatch(words(card), /%/);
  assert.equal(words(all(card, ".since")[0]), "Koszt od 10:00");
  assert.equal(all(card, ".since").length, 1);
  assert.ok(asked.some((m) => m.statistic_ids?.includes(COSTS)));
});

test("the devices' list has the same, and now has no beginning", async (t) => {
  const { card } = mount(t, { states: PRICED, prefs: BARE, language: "pl" });
  await settle();
  assert.match(words(of(card, `${VM("dish")}_energy`)), /1800 W 2,14 zł\/h$/);
  assert.match(words(of(card, `${VM("washer")}_energy`)), /400 W —$/);
  assert.equal(all(card, ".since").filter((e) => !e.hidden).length, 0, "now has no beginning");
  assert.doesNotMatch(words(card), /%/);
});

test("without costs the parts stay as they were", async (t) => {
  const { card } = mount(t, { states: ROOMS, prefs: BARE, config: { view: "rooms" } });
  await settle();
  assert.match(byKey(card, "room:kitchen"), /%$/);
  assert.ok(!card.shadowRoot.querySelector(".list").hasAttribute("data-costs"));
});

// ---- How much of it came from the sun (SPEC-115): the bar in two colours, once the home counts it
const SUNNY = { ...PRICED, "sensor.energy_meter_sockets_power_green": Z(1000, "W"), [`${VM("dish")}_power_green`]: Z(900, "W"), "sensor.energy_meter_area_kitchen_power_green": Z(1000, "W"),
  "sensor.energy_meter_sockets_energy_green": Z(4, "kWh"), [`${VM("dish")}_energy_green`]: Z(3, "kWh"), [`${VM("ac")}_energy_green`]: Z(1, "kWh"), "sensor.energy_meter_area_kitchen_energy_green": Z(4, "kWh") };
const sunny = { ...priced, "sensor.energy_meter_sockets_energy_green": [row(MIDNIGHT, 1.5), LAST], [`${VM("dish")}_energy_green`]: [row(MIDNIGHT, 1.4), LAST],
  [`${VM("ac")}_energy_green`]: [row(MIDNIGHT, 1), LAST], "sensor.energy_meter_area_kitchen_energy_green": [row(MIDNIGHT, 2.5), LAST] };
const pct = (o) => { const all = Object.values(o).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round((100 * v) / all)])); };
const parts = (el) => Object.fromEntries([...el.querySelectorAll("[data-part]")].map((i) => [i.dataset.part, Math.round(Number(i.style.flexGrow))]));
const partsBy = (card, key) => parts(all(card, `[data-key="${key}"]`)[0]), said = (card, key) => all(card, `[data-key="${key}"] .mix`)[0]?.getAttribute("aria-label").replace("\u00a0", " ");
const legend = (card) => all(card, ".legend").filter((e) => !e.hidden).map(words).join();

test("now: each bar in the sun's part and the grid's, together as long as before", async (t) => {
  const { card } = mount(t, { states: SUNNY, prefs: BARE, language: "pl", config: { view: "rooms" } });
  await settle();
  assert.deepEqual(partsBy(card, "machine:dish"), pct({ sun: 900, grid: 900 }));
  assert.equal(said(card, "machine:dish"), "50 % ze słońca");
  assert.equal(all(card, '[data-key="machine:dish"] .mix')[0].style.width, `${((100 * 1800) / 1950).toFixed(1)}%`);
  assert.deepEqual(partsBy(card, "rest:meter:sockets"), pct({ sun: 100, grid: 50 }), "what is left of the meter is left of its sun");
  assert.deepEqual(partsBy(card, "room:kitchen"), pct({ sun: 1000, grid: 950 }));
  assert.deepEqual(partsBy(card, "machine:washer"), pct({ unknown: 400 }));
  assert.deepEqual(partsBy(card, "unassigned"), pct({ unknown: 650 }));
  assert.equal(legend(card), "ze słońca z sieci nie wiadomo skąd");
  assert.match(byKey(card, "machine:dish"), /1800 W 2,14 zł\/h$/, "no text is added");
});

test("a day: all from the sun is one part, and the legend names only what is there", async (t) => {
  const { card, asked, push } = mount(t, { states: SUNNY, prefs: BARE, language: "pl", config: { period: "today" }, stats: (m) => (m.period === "hour" ? {} : sunny) });
  await settle();
  assert.deepEqual(parts(of(card, `${VM("ac")}_energy`)), pct({ sun: 1 }));
  assert.deepEqual(parts(of(card, `${VM("dish")}_energy`)), pct({ sun: 1.4, grid: 0.6 }));
  assert.equal(legend(card), "ze słońca z sieci");
  assert.ok(asked.some((m) => m.statistic_ids?.includes(`${VM("dish")}_energy_green`)));
  assert.equal(all(card, ".since").filter((e) => /słońc/.test(words(e))).length, 0);
  push({});
});

test("what was used before the count began is grey, and it is told once since when", async (t) => {
  const late = { ...sunny, [`${VM("dish")}_energy`]: [row(MIDNIGHT, 1), row(from, 1), LAST], [`${VM("dish")}_energy_green`]: [row(from, 0.5), LAST] };
  const { card } = mount(t, { states: SUNNY, prefs: BARE, language: "pl", config: { period: "today" }, stats: (m) => (m.period === "hour" ? {} : late) });
  await settle();
  const dish = of(card, `${VM("dish")}_energy`);
  assert.deepEqual(parts(dish), pct({ sun: 0.5, grid: 0.5, unknown: 1 }));
  assert.equal(dish.querySelector(".mix").getAttribute("aria-label").replace("\u00a0", " "), "50 % ze słońca");
  assert.match(legend(card), /nie wiadomo skąd$/);
});

test("a room that lacks a member's part shows that member's use as unknown", async (t) => {
  const { card } = mount(t, { states: { ...SUNNY, "sensor.energy_meter_area_kitchen_power": sum(2350, "W"), "sensor.energy_meter_area_kitchen_power_green": Z(1000, "W", { complete: false }) }, prefs: BARE, language: "pl", config: { view: "rooms" } });
  await settle();
  assert.deepEqual(partsBy(card, "room:kitchen"), pct({ sun: 1000, grid: 950, unknown: 400 }));
});

test("a home that does not count the sun looks as before", async (t) => {
  const { card } = mount(t, { states: PRICED, prefs: BARE, language: "pl", config: { view: "rooms" } });
  await settle();
  assert.equal(all(card, ".mix, [data-part]").length, 0);
  assert.equal(legend(card), "");
  assert.equal(all(card, '[data-key="room:kitchen"] .b')[0].innerHTML.trim(), '<i style="width:100%"></i>');
});

test("the bar follows the sun while the power stands", async (t) => {
  const { card, push } = mount(t, { states: SUNNY, prefs: BARE, language: "pl", config: { view: "rooms" } });
  await settle();
  push({ [`${VM("dish")}_power_green`]: Z(1800, "W") });
  assert.deepEqual(partsBy(card, "machine:dish"), pct({ sun: 1800 }));
});

test("a battery is in the list of the devices, and in no room", async (t) => {
  const said = (id, kind, watts) => state("on", { component: "appliances", id, kind, label: id, order: 1, runs: false, area: "den", area_name: "Den", readings: { power: `sensor.${id}_w` } });
  const states = { "sensor.energy_home_power": power(1000), "sensor.appliances_store": said("store", "battery"), "sensor.appliances_tv": said("tv", "tv"), "sensor.store_w": W(3000), "sensor.tv_w": W(100),
    "sensor.energy_meter_area_den_power": state(100, { component: "energy-meter", area: "den", complete: true, unit_of_measurement: "W" }) };
  const { card } = mount(t, { prefs: { energy_sources: [], device_consumption: [] }, states });
  await settle();
  assert.deepEqual(rows(card).map((r) => r.dataset.stat), ["sensor.store_w", "sensor.tv_w"]);
  assert.match(words(rows(card)[0]), /^1 store 3,000 W$/);
  all(card, "[data-view=rooms]")[0].click();
  await settle();
  assert.match(words(card), /Den/); assert.match(words(card), /tv/); assert.doesNotMatch(words(card), /store/);
});
