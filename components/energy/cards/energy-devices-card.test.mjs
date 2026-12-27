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

test("now: the largest first with its power, its part and its bar; the remainder below the list", async (t) => {
  const { card } = mount(t, { language: "pl" });
  await settle();
  assert.deepEqual(rows(card).map((r) => r.dataset.stat), ["sensor.washer_energy", "sensor.dryer_energy", "sensor.plug_energy", "supplier:pump"]);
  assert.equal(words(rows(card)[0]), "1 Washer 1850 W 73 %");
  assert.equal(words(rows(card)[2]), "Plug brak połączenia —");
  assert.equal(words(rows(card)[3]), "Pump brak odczytu mocy —");
  assert.equal(words(rest(card)), "Bez własnego pomiaru razem z: Plug, Pump 260 W 10 %");
  assert.equal(all(card, ".list")[0].contains(rest(card)), false);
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
  assert.equal(words(of(card, "sensor.plug_energy")), "Plug jeszcze brak danych —");
  assert.deepEqual(all(card, "[data-period]").map((b) => b.getAttribute("aria-pressed")), ["false", "false", "true", "false"]);
});

test("today: since what hour a meter counts, if it is new", async (t) => {
  const { "sensor.dryer_energy": before, ...others } = HOURS;
  const { card } = mount(t, { language: "pl", config: { period: "today" }, stats: (m) => (m.period === "hour" ? others : FIVE) });
  await settle();
  assert.equal(words(of(card, "sensor.dryer_energy")), "1 Dryer od 14:00 0,5 kWh 25 %");
});

test("a meter that stopped says until when, on its row and in the remainder", async (t) => {
  const stopped = { ...FIVE, "sensor.in": [row(MIDNIGHT, 2), row(MIDNIGHT + 10 * 3600e3 - 300e3, 1)], 
    "sensor.washer_energy": [0.4, 0, 0].map((kwh, i) => row(MIDNIGHT + [0, 10, 12][i] * 3600e3 - (i && 300e3), kwh)), "sensor.dryer_energy": [row(MIDNIGHT, 0), row(MIDNIGHT + 10 * 3600e3 - 300e3, 0), LAST] };
  const { card } = mount(t, { language: "pl", config: { period: "today" }, stats: (m) => (m.period === "hour" ? HOURS : stopped) });
  await settle();
  assert.equal(words(of(card, "sensor.washer_energy")), "1 Washer do 12:00 0,4 kWh");
  assert.equal(words(rest(card)), "Bez własnego pomiaru do 10:00, razem z: Plug, Pump 2,6 kWh");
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
  const { card, home } = mount(t);
  await settle();
  home.prefs = { ...PREFS, device_consumption: [...DEVICES, { stat_consumption: "sensor.new_energy", name: "New" }] };
  t.mock.timers.tick(5 * 60_000);
  await settle();
  assert.ok(of(card, "sensor.new_energy"));
});

test("a tap opens the details of the sensor shown, where there is one", async (t) => {
  const { card } = mount(t), opened = [];
  await settle();
  const listen = (e) => opened.push([e.detail.entityId, e.composed]);
  document.body.addEventListener("hass-more-info", listen);
  for (const el of [of(card, "sensor.washer_energy"), of(card, "supplier:pump"), rest(card)]) el.click();
  await click(card, "week");
  for (const el of [of(card, "sensor.washer_energy"), of(card, "supplier:pump")]) el.click();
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
  assert.equal(rows(card).length, 4);
});
test("one failed refresh keeps what is shown", async (t) => {
  const { card, home } = mount(t, { config: { period: "today" } });
  await settle();
  home.stats = async () => new Error("no");
  home.prefs = new Error("no");
  t.mock.timers.tick(6 * 60_000);
  await settle();
  assert.equal(rows(card).length, 4);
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

test("devices above the home for a minute: the total is not whole", async (t) => {
  const { card } = mount(t, { states: { ...STATES, "sensor.energy_home_power": power(300) } });
  await settle();
  assert.match(words(rest(card)), / 0 W 0 %$/);
  t.mock.timers.tick(70_000);
  assert.match(words(rest(card)), /the home's use is incomplete —$/);
});

test("a name is text, the timer ends with the card, an unknown period is refused", async (t) => {
  const { card, asked } = mount(t, { prefs: { ...PREFS, device_consumption: [{ stat_consumption: "sensor.x", name: "<b>x</b>" }] } });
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
test("what has no meter is named under the list; one with only a power is ranked now and named for a day (SPEC-112)", async (t) => {
  const states = { ...STATES, ...made_of("radio", { kind: "speaker", label: "Radio" }), ...made_of("cooker", { kind: "cooker", order: 1 }), ...made_of("fan", { label: "Fan", order: 2, readings: { power: "sensor.fan_w" } }), "sensor.fan_w": W(900) };
  const { card } = mount(t, { states });
  await settle();
  assert.equal(words(of(card, "sensor.fan_w")), "2 Fan also counted in another row 900 W 36 %");
  assert.match(words(rest(card)), /without a meter: Radio, Cooking processor/);
  await click(card, "today");
  assert.equal(of(card, "sensor.fan_w"), undefined);
  assert.match(words(rest(card)), /without a meter: Fan, Radio, Cooking processor/);
});
test("with nothing measured at all the machines are named all the same", async (t) => {
  const { card } = mount(t, { prefs: { energy_sources: [] }, states: { ...made_of("radio", { label: "Radio" }) } });
  await settle();
  assert.match(words(all(card, ".empty")[0]), /^Without a meter: Radio\. No devices/);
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
