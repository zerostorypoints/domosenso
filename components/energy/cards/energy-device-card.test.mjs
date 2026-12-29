import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { all, hassOf, state, words } from "./testing/home.mjs";
import { clearSums } from "./lib/device-sums.js";
import { clearDays, powerPath } from "./lib/day-power.js";
import "./energy-device-card.js";

const U = (v, unit) => state(v, { unit_of_measurement: unit });
const NOW = Date.parse("2026-06-18T18:00:00Z"), HOUR = 3600e3;       // a Thursday, 20:00 in Warsaw
const MIDNIGHT = Date.parse("2026-06-17T22:00:00Z"), MONDAY = Date.parse("2026-06-14T22:00:00Z"), FIRST = Date.parse("2026-05-31T22:00:00Z");
const STATES = { "sensor.w": U(1850, "W"), "sensor.kwh": U(12.4, "kWh"), "sensor.v": U(231, "V"), "sensor.a": U(8.04, "A") };
const row = (start, change) => ({ start, change }), LAST = row(NOW - 300e3, 0);
const STATS = (m) => (m.period === "hour" ? { "sensor.kwh": [row(FIRST, 1), row(MONDAY, 3.6)] } : { "sensor.kwh": [row(MIDNIGHT, 1.6), LAST] });
const point = (t, v) => ({ s: String(v), lu: t / 1000 });
const DAY = { "sensor.w": [point(MIDNIGHT, 0), point(MIDNIGHT + 8 * HOUR, 1870), point(MIDNIGHT + 9 * HOUR, "unavailable"), point(MIDNIGHT + 10 * HOUR, 5)] };
let made = [];
const settle = () => new Promise((r) => setImmediate(() => setImmediate(r)));
beforeEach(() => { clearSums(); clearDays(); made.forEach((c) => c.remove()); made = []; });
function mount(t, { config = { stat: "sensor.kwh", rate: "sensor.w" }, states = STATES, stats = STATS, day = () => DAY, language = "en" } = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: NOW });
  const home = { stats, day }, asked = [];
  const callWS = async (m) => { asked.push(m); const a = m.type.startsWith("history/") ? await home.day(m) : await home.stats(m); if (a instanceof Error) throw a; return a; };
  const card = document.createElement("energy-device-card");
  card.setConfig({ type: "custom:energy-device-card", ...config });
  const hass = Object.assign(hassOf(states, language, callWS), { config: { time_zone: "Europe/Warsaw" } });
  card.hass = hass;
  document.body.append(card);
  made.push(card);
  return { card, home, asked, push: (more) => { card.hass = { ...hass, states: { ...states, ...more } }; } };
}
const figure = (card, key) => { const el = all(card, `[data-figure=${key}]`)[0]; return el && words(el); };
const line = (card) => all(card, "path")[0]?.getAttribute("d");

test("the power now with the day's highest, and the day's line with its gap", async (t) => {
  const { card, asked, push } = mount(t);
  await settle();
  assert.equal(words(all(card, ".now")[0]), "1,850 W now, highest today 1,870 W");
  assert.equal((line(card).match(/M/g) ?? []).length, 2, "unavailable is a gap");
  assert.equal(asked.find((m) => m.type === "history/history_during_period").start_time, new Date(MIDNIGHT).toISOString());
  push({ "sensor.w": U(2100, "W") });
  assert.match(words(card), /2,100 W now, highest today 2,100 W/);
});
test("the value on show belongs to the day, also where the history does not have it yet", async (t) => {
  const { card } = mount(t, { states: { ...STATES, "sensor.w": U(1900, "W") } });
  await settle();
  assert.equal(words(all(card, ".now")[0]), "1,900 W now, highest today 1,900 W");
});
test("how much of its full power it draws, where that is known", async (t) => {
  const config = { rate: "sensor.w", max: 2200 }, { card, push } = mount(t, { config });
  await settle();
  assert.equal(words(all(card, "[data-share]")[0]), "84% of its full power (2,200 W)");
  assert.equal(all(card, ".part i")[0].getAttribute("style"), "width:84%");
  push({ "sensor.w": U(2300, "W") });
  assert.match(words(all(card, "[data-share]")[0]), /^100%/);
  card.setConfig({ type: "custom:energy-device-card", ...config, typical: true });
  await settle();
  assert.equal(words(all(card, "[data-share]")[0]), "about 100% of its full power (typically 2,200 W)");
  push({ "sensor.w": U("unavailable", "W") });
  assert.equal(all(card, "[data-share]").length, 0);
  for (const w of [0, 5, -30]) {
    push({ "sensor.w": U(w, "W") });
    assert.match(words(all(card, ".now")[0]), /W now/);
    assert.equal(all(card, "[data-share], .part").length, 0, `${w} W: next to nothing has no share`);
  }
  assert.throws(() => card.setConfig({ type: "custom:energy-device-card", ...config, max: "much" }), /max is a power/);
});
test("a power in kW is told in W", async (t) => {
  const { card } = mount(t, { states: { ...STATES, "sensor.w": U(1.2, "kW") }, day: () => ({ "sensor.w": [point(MIDNIGHT, 1.5)] }) });
  await settle();
  assert.match(words(card), /1,200 W now, highest today 1,500 W/);
});
test("kWh of today, the week and the month, with since when", async (t) => {
  const { card } = mount(t, { language: "pl" });
  await settle();
  assert.deepEqual(["today", "week", "month"].map((k) => figure(card, k)), ["Dziś 1,6 kWh", "Ten tydzień 5,2 kWh", "Ten miesiąc 6,2 kWh"]);
});
test("a meter that is new says since when; one without a row has no data yet", async (t) => {
  const young = mount(t, { language: "pl", stats: (m) => (m.period === "hour" ? {} : { "sensor.kwh": [row(MIDNIGHT + 14 * HOUR, 0.5), LAST] }) });
  await settle();
  assert.deepEqual([figure(young.card, "today"), figure(young.card, "week")], ["Dziś 0,5 kWh od 14:00", "Ten tydzień 0,5 kWh od 18 cze"]);
  clearSums();
  t.mock.timers.reset();
  const none = mount(t, { language: "pl", stats: () => ({}) });
  await settle();
  assert.equal(figure(none.card, "month"), "Ten miesiąc — jeszcze brak danych");
});
test("the run is a fourth figure while it is given", async (t) => {
  const { card } = mount(t);
  await settle();
  assert.equal(all(card, "[data-figure]").length, 3);
  card.run = { label: "This wash", kwh: 0.61 };
  assert.equal(figure(card, "run"), "This wash 0.6 kWh");
  card.run = null;
  assert.equal(all(card, "[data-figure]").length, 3);
});
test("without a power sensor no line, without a counter no kWh", async (t) => {
  const meter = mount(t, { config: { stat: "sensor.kwh" } });
  await settle();
  assert.deepEqual([all(meter.card, ".now, svg").length, all(meter.card, "[data-figure]").length], [0, 3]);
  assert.ok(!meter.asked.some((m) => m.type.startsWith("history/")));
  t.mock.timers.reset();
  const power = mount(t, { config: { rate: "sensor.w" } });
  await settle();
  assert.deepEqual([all(power.card, ".now").length, all(power.card, "[data-figure]").length], [1, 0]);
  assert.throws(() => document.createElement("energy-device-card").setConfig({}), /stat or rate/);
});
test("voltage, current and the counter, where they are named and can be read", async (t) => {
  const { card, push } = mount(t, { config: { stat: "sensor.kwh", rate: "sensor.w", voltage: "sensor.v", current: "sensor.a" } });
  await settle();
  assert.equal(words(all(card, ".more")[0]), "Voltage 231 V Current 8.0 A Meter 12.4 kWh");
  push({ "sensor.v": state("unavailable") });
  assert.doesNotMatch(words(card), /Voltage/);
});
test("a tap on a reading opens Home Assistant's details of its sensor", async (t) => {
  const { card } = mount(t, { config: { stat: "sensor.kwh", rate: "sensor.w", voltage: "sensor.v" } }), got = [];
  await settle();
  const listen = (e) => got.push([e.detail.entityId, e.composed]);
  document.body.addEventListener("hass-more-info", listen);
  all(card, "[data-entity]").forEach((e) => e.click());
  document.body.removeEventListener("hass-more-info", listen);
  assert.deepEqual([...new Set(got.map(([id]) => id))].sort(), ["sensor.kwh", "sensor.v", "sensor.w"]);
  assert.ok(got.every(([, composed]) => composed));
});
test("after a failed read what is shown stays and says of when it is", async (t) => {
  const { card, home } = mount(t);
  await settle();
  assert.equal(all(card, "[data-old]")[0].hidden, true);
  home.stats = home.day = () => new Error("no");
  t.mock.timers.tick(5 * 60_000 + 10_000);
  await settle();
  assert.equal(figure(card, "today"), "Today 1.6 kWh");
  assert.match(words(all(card, "[data-old]")[0]), /as of 20:00/);
});
test("nothing could be read: it says so, and the power now still stands", async (t) => {
  const { card } = mount(t, { stats: () => new Error("no"), day: () => new Error("no") });
  await settle();
  assert.match(words(card), /1,850 W now/);
  assert.match(words(card), /data could not be read/);
});
test("a sensor out of reach says so", async (t) => {
  const { card } = mount(t, { states: { ...STATES, "sensor.w": state("unavailable") } });
  await settle();
  assert.match(words(all(card, ".now")[0]), /^— no connection/);
});
test("all its parts are there before the first answer, so that it does not grow", async (t) => {
  const { card } = mount(t, { config: { stat: "sensor.kwh", rate: "sensor.w", voltage: "sensor.v" } });
  const count = () => ["svg", ".now", "[data-figure]", ".figs small", ".more", ".axis"].map((s) => all(card, s).length);
  const before = count();
  await settle();
  assert.deepEqual(count(), before);
});
test("after midnight the day begins anew", async (t) => {
  const { card, asked } = mount(t);
  await settle();
  t.mock.timers.tick(4 * HOUR + 60_000);
  await settle();
  assert.equal(asked.filter((m) => m.type.startsWith("history/")).at(-1).start_time, "2026-06-18T22:00:00.000Z");
  assert.ok(card.isConnected);
});
test("a night without answers: what was counted for another day, week or month does not stand under this one", async (t) => {
  const { card, home } = mount(t);
  await settle();
  home.stats = home.day = () => new Error("down");
  t.mock.timers.tick(4 * HOUR + 60_000);
  await settle();
  assert.deepEqual(["week", "month"].map((k) => figure(card, k)), ["This week 5.2 kWh", "This month 6.2 kWh"]);
  assert.doesNotMatch(figure(card, "today"), /\d/);
  assert.equal(words(all(card, ".now")[0]), "1,850 W now");
  t.mock.timers.tick(4 * 24 * HOUR);                                 // into Monday
  await settle();
  assert.doesNotMatch(figure(card, "week"), /\d/);
  assert.match(figure(card, "month"), /6\.2 kWh/);
});
test("a sensor that reports every second is a short line that keeps its peak", () => {
  const rows = Array.from({ length: 50_000 }, (_, i) => ({ t: i * 1000, v: i === 20_001 ? 3000 : 10 }));
  const { d, most } = powerPath(rows, 0, 50_000_000);
  assert.equal(most, 3000);
  assert.ok(d.length < 40_000);
  assert.match(d, /V0(\.0)?H/);
});

// ---- What it costs (SPEC-115)
const TV = "sensor.energy_meter_device_tv", COSTLY = { stat: `${TV}_energy`, rate: `${TV}_power` };
const priced = { [`${TV}_energy`]: U(12, "kWh"), [`${TV}_power`]: U(1800, "W"), [`${TV}_cost`]: state(5, { unit_of_measurement: "PLN", supply: "isle", complete: true }),
  [`${TV}_cost_rate`]: state(0.64, { unit_of_measurement: "PLN/h", supply: "isle" }), "sensor.energy_supply_isle_price": state(0.357, { unit_of_measurement: "PLN/kWh", mix: { grid: 30, solar: 70, battery: 0 } }) };
const costly = (m) => (m.period === "hour" ? { [`${TV}_energy`]: [row(FIRST, 1), row(MONDAY, 3)] } : { [`${TV}_energy`]: [row(MIDNIGHT, 2), LAST], [`${TV}_cost`]: [row(MIDNIGHT + 10 * HOUR, 0.7), LAST] });

test("the cost now stands beside the power, with one sentence about the price", async (t) => {
  const { card, push } = mount(t, { config: COSTLY, states: priced, stats: costly, language: "pl" });
  await settle();
  assert.equal(words(all(card, "[data-cost-now]")[0]), "0,64 zł/h");
  assert.equal(words(all(card, "[data-price]")[0]), "Prąd teraz 0,36 zł/kWh: 70 % ze słońca, 30 % z sieci");
  push({ "sensor.energy_supply_isle_price": state("unavailable"), [`${TV}_cost_rate`]: state("unavailable") });
  assert.equal(all(card, "[data-cost-now]").length + all(card, "[data-price]").length, 0);
});

test("each period has its cost below its kWh, and since when where it began later", async (t) => {
  const { card } = mount(t, { config: COSTLY, states: priced, stats: costly, language: "pl" });
  card.run = { label: "To pranie", kwh: 0.8, cost: 0.31 };
  await settle();
  assert.equal(figure(card, "run"), "To pranie 0,8 kWh 0,31 zł");
  assert.equal(figure(card, "today"), "Dziś 2,0 kWh 0,70 zł od 10:00");
  assert.equal(figure(card, "week"), "Ten tydzień 5,0 kWh 0,70 zł od 18 cze");
  card.run = { label: "To pranie", kwh: 0.8, cost: null };
  assert.equal(figure(card, "run"), "To pranie 0,8 kWh —");
});

test("without a cost there is no line for it", async (t) => {
  const { card } = mount(t);
  card.run = { label: "This wash", kwh: 0.8, cost: null };
  await settle();
  assert.equal(figure(card, "run"), "This wash 0.8 kWh");
  assert.equal(all(card, "[data-price], [data-cost]").length, 0);
});

// ---- How much of it came from the sun (SPEC-115)
const SUN = { ...priced, [`${TV}_energy_green`]: state(3, { unit_of_measurement: "kWh", complete: true }), [`${TV}_power_green`]: state(900, { unit_of_measurement: "W" }) };
const sunny = (m) => (m.period === "hour" ? { [`${TV}_energy`]: [row(FIRST, 1), row(MONDAY, 3)] } : { [`${TV}_energy`]: [row(MIDNIGHT, 1), row(MIDNIGHT + 10 * HOUR, 1), LAST], [`${TV}_energy_green`]: [row(MIDNIGHT + 10 * HOUR, 0.5), LAST] });
const sunOf = (card, key) => { const el = all(card, `[data-figure="${key}"] [data-sun]`)[0]; return el ? words(el) : null; };
const pct = (o) => { const all = Object.values(o).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round((100 * v) / all)])); };
const pieces = (card, key) => Object.fromEntries(all(card, `[data-figure="${key}"] [data-part]`).map((i) => [i.dataset.part, Math.round(Number(i.style.flexGrow))]));

test("under each cost the bar of its source and how much came from the sun", async (t) => {
  const { card } = mount(t, { config: COSTLY, states: SUN, stats: sunny, language: "pl" });
  card.run = { label: "To pranie", kwh: 0.8, cost: 0.31, green: 0.4 };
  await settle();
  assert.equal(sunOf(card, "run"), "50 % ze słońca");
  assert.deepEqual(pieces(card, "run"), pct({ sun: 0.4, grid: 0.4 }));
  assert.equal(sunOf(card, "today"), "50 % ze słońca, od 10:00");
  assert.deepEqual(pieces(card, "today"), pct({ sun: 0.5, grid: 0.5, unknown: 1 }));
  assert.equal(sunOf(card, "week"), "50 % ze słońca, od 18 cze");
  card.run = { label: "To pranie", kwh: 0.8, cost: 0.31, green: null };
  assert.equal(sunOf(card, "run"), "");
  card.run = { label: "To pranie", kwh: 0, cost: 0, green: 0 };
  assert.equal(sunOf(card, "run"), "", "nothing used, nothing said");
  assert.equal(all(card, '[data-figure="run"] .mix').length, 1, "its place stays");
  assert.equal(all(card, '[data-figure="run"] [data-part]').length, 0);
});

test("the place for the bar is there before its kWh are, so that the window does not grow", async (t) => {
  const { card } = mount(t, { config: COSTLY, states: SUN, stats: () => new Promise(() => {}), language: "pl" });
  await settle();
  assert.deepEqual(["today", "week", "month"].map((p) => all(card, `[data-figure="${p}"] .mix, [data-figure="${p}"] [data-sun]`).length), [2, 2, 2]);
});

test("without the sun's counter the window is as before", async (t) => {
  const { card } = mount(t, { config: COSTLY, states: priced, stats: costly, language: "pl" });
  card.run = { label: "To pranie", kwh: 0.8, cost: 0.31, green: null };
  await settle();
  assert.equal(all(card, "[data-sun], .mix").length, 0);
});
