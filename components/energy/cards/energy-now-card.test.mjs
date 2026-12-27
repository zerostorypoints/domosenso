import { test } from "node:test";
import assert from "node:assert/strict";
import { advice, all, load, mountCard, power, state, words } from "./testing/home.mjs";
import "./energy-now-card.js";

const NOW = new Date(2026, 5, 15, 16, 0).getTime();
const at = (days, h) => new Date(2026, 5, 15 + days, h).toISOString();
const home = (home_, solar, battery, grid, level = 50) => ({
  "sensor.energy_home_power": power(home_), "sensor.energy_solar_power": power(solar), "sensor.energy_battery_power": power(battery),
  "sensor.energy_grid_power": power(grid), "sensor.energy_battery_level": state(level, { unit_of_measurement: "%" }) });
const price = (now, slots, attrs = {}) => ({
  "sensor.energy_price_now": state(now, { unit_of_measurement: "PLN/kWh", cheap_below: 0.7, ...attrs }),
  "sensor.energy_price_ahead": state(9, { prices: slots.map(([a, b, p]) => ({ start: a, end: b, price: p })) }) });
const lines = (card) => all(card, "[data-flow]").map((e) => e.dataset.flow);
const show = (t, states, config, language = "pl") => { t.mock.timers.enable({ apis: ["Date"], now: NOW }); return mountCard("energy-now-card", states, { language, config }); };
const COUNTED = { "sensor.energy_cost_today": state(6.40, { unit_of_measurement: "PLN" }), "sensor.energy_used_today": state(12.5, { unit_of_measurement: "kWh" }), "sensor.energy_cost_rate": state(0.21, { unit_of_measurement: "PLN/h" }) };
const DEAR = price(1.10, [[at(0, 16), at(0, 21), 1.10], [at(0, 21), at(1, 6), 0.50]]);

const appliances = (...on) => state(on.length, { component: "energy", appliances: ["washer", "dryer", "oven"].map((id) => ({ id, label: id === "oven" ? "Piekarnik" : null, running: on.includes(id), since: on.includes(id) ? new Date(2026, 5, 15, 15, 20).toISOString() : null, finished: null })) });

test("sun charges the battery and sells: three lines, the battery says it charges", (t) => {
  const card = show(t, home(900, 3900, -2100, -900, 72));
  assert.deepEqual(lines(card), ["solar_home", "solar_battery", "solar_grid"]);
  assert.match(words(card), /ładuje się 2,1 kW/);
  assert.match(words(card), /900 W oddaje do sieci/);
  assert.match(words(card), /72 ?%/);
});
test("grid alone: one line, a resting battery waits", (t) => {
  const card = show(t, home(2100, 0, 5, 2100));
  assert.deepEqual(lines(card), ["grid_home"]);
  assert.match(words(card), /czeka/);
});
test("a battery charging at night shows the line from the grid", (t) =>
  assert.deepEqual(lines(show(t, home(600, 0, -1400, 2000))), ["grid_home", "grid_battery"]));
test("a home without a battery or sun has no such node; no reading gives the empty line", (t) => {
  const { "sensor.energy_home_power": h, "sensor.energy_grid_power": g } = home(600, 0, 0, 600);
  const card = show(t, { "sensor.energy_home_power": h, "sensor.energy_grid_power": g });
  assert.deepEqual(all(card, "[data-node]").map((e) => e.dataset.node).sort(), ["grid", "home"]);
  assert.match(words(mountCard("energy-now-card", {}, { language: "pl" })), /Nie ma jeszcze odczytów/);
});
test("a dear hour says so, what it costs and when it gets cheaper; the loads wait in the same words", (t) => {
  const card = show(t, { ...home(1800, 0, 0, 1800), ...DEAR, "sensor.energy_advice": advice(load("washer", "wait", { start: at(0, 21), reason: "dear_zone" }), load("dishwasher", "any", { reason: "flat" })) });
  assert.match(words(card), /Drogi prąd 1,10 zł\/kWh · taniej od 21:00/);
  assert.match(words(card), /poczekaj do 21:00 prąd będzie tańszy Pralka Zmywarka ?$/);
  assert.deepEqual([all(card, "[data-lead=wait]").length, ...all(card, "[data-load]").map((e) => e.dataset.tone)], [1, "dear", "none"]);
});
test("a cheap price that lasts as long as the list leaves the loads quiet", (t) => {
  const card = show(t, { ...home(1800, 0, 0, 1800), ...price(0.50, [[at(0, 16), at(2, 0), 0.50]]), "sensor.energy_advice": advice(load("washer", "any")) });
  assert.match(words(card), /Tani prąd 0,50 zł\/kWh/);
  assert.equal(all(card, "[data-load]")[0].dataset.tone, "none");
  assert.match(words(card), /śmiało, jest tanio/);
});
test("without fixed levels the price is compared with the coming ones; one price all day is neither", (t) => {
  const own = { cheap_below: undefined };
  assert.match(words(show(t, { ...home(900, 0, 0, 900), ...price(0.3, [[at(0, 16), at(0, 20), 0.3], [at(0, 20), at(0, 23), 0.9]], own) })), /Tani prąd/);
  assert.match(words(mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...price(0.3, [[at(0, 16), at(0, 20), 0.3]], own) }, { language: "pl" })), /Stała cena/);
});
test("when the sun carries the home, the electricity is its own", (t) =>
  assert.match(words(show(t, { ...home(900, 3000, 0, -2100), ...DEAR })), /Własny prąd Sieć 1,10 zł\/kWh/));
test("a home without a price shows the picture alone", () =>
  assert.deepEqual(all(mountCard("energy-now-card", home(900, 0, 0, 900)), "[data-part]").map((e) => e.dataset.part), ["flow"]));
test("an appliance that runs says so and since when; one that does not keeps its advice or stays away", (t) => {
  const loads = advice(load("washer", "any"), load("dishwasher", "any"));
  const cheap = { ...home(900, 0, 0, 900), ...price(0.50, [[at(0, 16), at(2, 0), 0.50]]), "sensor.energy_advice": loads };
  const card = show(t, { ...cheap, "sensor.energy_appliances": appliances("washer", "oven") });
  assert.match(words(card), /działają 2 urządzenia Pralka działa Piekarnik działa Zmywarka/);
  assert.deepEqual(all(card, "[data-running]").map((e) => [e.dataset.load, e.dataset.tone]), [["washer", "none"], ["oven", "none"]]);
  assert.match(words(mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...DEAR, "sensor.energy_appliances": appliances("dryer") }, { language: "pl" })), /działa Suszarka · od 15:20/);
  assert.match(words(mountCard("energy-now-card", { ...home(900, 3000, 0, -2100), ...DEAR, "sensor.energy_appliances": appliances("dryer") }, { language: "pl" })), /działa Suszarka · od 15:20/);
  assert.equal(all(mountCard("energy-now-card", { ...cheap, "sensor.energy_appliances": appliances() }), "[data-running]").length, 0);
});
test("every part has its title, as every card of Ramka", (t) => {
  const card = show(t, { ...home(900, 0, 0, 900), ...DEAR, ...COUNTED, "sensor.energy_advice": advice(load("washer", "any")) });
  assert.deepEqual(all(card, "[data-part]").map((e) => e.querySelector(".ct b").textContent), ["Skąd jest prąd", "Cena prądu", "Urządzenia"]);
});
test("coral is for the dear electricity the home buys now; a price to wait out is amber", async (t) => {
  const { TONE } = await import("./lib/level.js");
  assert.deepEqual([TONE.stop, TONE.dear].map((c) => /--alert/.test(c)), [true, false]);
  const headline = (states) => all(mountCard("energy-now-card", states, { language: "pl" }), ".state")[0].getAttribute("style");
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  assert.match(headline({ ...home(900, 0, 0, 900), ...DEAR }), /--alert/);
  assert.match(headline({ ...home(900, 3000, 0, -2100), ...DEAR }), /--good/);
});
test("the picture is lit by the source, the price by what a kWh costs the home", (t) => {
  const CHEAP = price(0.50, [[at(0, 16), at(2, 0), 0.50]]);
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const lights = (states) => { const c = mountCard("energy-now-card", { ...states, ...(states["sensor.energy_price_now"] ? COUNTED : {}) }); return ["flow", "today"].map((k) => all(c, `[data-part=${k}]`)[0]?.dataset.glow); };
  assert.deepEqual(lights({ ...home(900, 3000, 0, -2100), ...DEAR }), ["solar", "own"]);
  assert.deepEqual(lights({ ...home(900, 0, 900, 0), ...DEAR }), ["battery", "own"]);
  assert.deepEqual(lights({ ...home(900, 0, 0, 900), ...CHEAP }), ["grid", "cheap"]);
  assert.deepEqual(lights({ ...home(900, 0, 0, 900), ...DEAR }), ["grid", "dear"]);
  assert.deepEqual(lights({ ...home(1000, 700, 0, 300), ...DEAR }), ["solar", "mixed"], "0.33 a kWh is cheap, whatever the grid asks");
  assert.deepEqual(lights({ ...home(1000, 200, 0, 800), ...DEAR }), ["grid", "dear"], "0.95 a kWh is not");
  assert.deepEqual(lights(home(900, 0, 0, 900)), ["grid", undefined]);
  assert.deepEqual(lights({}), [undefined, undefined]);
});
test("part of the electricity being the home's own colours the price, and never changes the number", (t) => {
  const card = show(t, { ...home(1000, 700, 0, 300), ...DEAR, ...COUNTED, "sensor.energy_appliances": appliances("washer") });
  assert.match(words(card), /Mieszany Sieć 1,10 zł\/kWh/);
  const look = (states) => { const p = all(mountCard("energy-now-card", { ...states, ...DEAR, ...COUNTED }), "[data-part=today]")[0]; return [p.dataset.glow, Number(p.getAttribute("style").match(/--glow-k:(\d+)%/)[1]), p.querySelector(".state").getAttribute("style")]; };
  const [own, most, half] = [look(home(1000, 3000, 0, -2000)), look(home(1000, 800, 0, 200)), look(home(1000, 500, 0, 500))];
  assert.deepEqual([own[0], most[0], half[0]], ["own", "mixed", "mixed"]);
  assert.ok(own[1] > most[1] && most[1] > half[1], "the more of it is the home's own, the greener");
  assert.equal(new Set([own[2], most[2], half[2]]).size, 3);
});
test("the price says itself in three numbers and a chart, the picture today's use and its sources", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const day = (d) => new Date(2026, 5, d).getTime();
  const callWS = async (m) => (m.period === "day" ? { [m.statistic_ids[0]]: [{ start: day(14), change: m.statistic_ids[0].includes("cost") ? 20.52 : 19.2 }, { start: day(15), change: 1 }] }
    : { "sensor.energy_home_power": [2, 1].map((h) => ({ start: NOW - h * 3600e3, mean: 1000 * h })), "sensor.energy_solar_power": [2, 1].map((h) => ({ start: NOW - h * 3600e3, mean: 0 })), "sensor.energy_battery_power": [2, 1].map((h) => ({ start: NOW - h * 3600e3, mean: 0 })) });
  const card = mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...DEAR, ...COUNTED }, { language: "pl", callWS });
  await new Promise((r) => setImmediate(r));
  const part = (k) => all(card, `[data-part=${k}]`)[0].textContent.replace(/\s+/g, " ");
  assert.match(part("today"), /^Cena prądu ?Drogi prąd ?1,10 ?zł\/kWh · taniej od 21:00 ?6,40 ?zł dziś ?Zużycie 24 h ?Sieć ?2 kW ?1 ?0 ?18:00 ?00:00 ?06:00 ?12:00 ?$/, "no more words than these");
  assert.match(part("flow"), /12,5 ?kWh dziś/);
  assert.deepEqual(all(card, "[data-from]").map((e) => e.dataset.from), ["grid"], "where it came from is a bar");
  assert.match(part("flow"), /dziś ?100%/, "with each share under it");
  assert.ok(all(card, "[data-part=today] [data-source=grid]").length > 0);
  assert.match(words(card), /Dom teraz · 0,21 zł\/h/);
});
test("a load that is done says so for an hour, then the advice is back", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const done = (min) => words(mountCard("energy-now-card", { ...home(900, 0, 0, 900), "sensor.energy_advice": advice(load("washer", "now")),
    "sensor.energy_appliances": state(0, { appliances: [{ id: "washer", label: null, running: false, since: null, finished: new Date(NOW - min * 60e3).toISOString() }] }) }, { language: "pl" }));
  assert.match(done(5), /gotowe Pralka · 5 min temu/);
  assert.match(done(0), /gotowe Pralka · przed chwilą/);
  assert.doesNotMatch(done(61), /gotowe/);
});
test("every appliance has its picture, and one that runs turns", (t) => {
  const card = show(t, { ...home(900, 0, 0, 900), "sensor.energy_advice": advice(load("washer", "any"), load("dryer", "any"), load("dishwasher", "any")), "sensor.energy_appliances": appliances("washer") });
  assert.equal(new Set(all(card, "[data-load] svg").map((e) => e.innerHTML)).size, 3);
  assert.equal(all(card, "[data-load=dishwasher] svg.app").length, 1);
  assert.deepEqual(all(card, "[data-load]").map((e) => e.querySelectorAll(".turn").length), [1, 0, 0]);
  const done = mountCard("energy-now-card", { ...home(900, 0, 0, 900), "sensor.energy_appliances": state(0, { appliances: [{ id: "dryer", label: null, running: false, since: null, finished: new Date(NOW - 60e3).toISOString() }] }) });
  assert.equal(all(done, "[data-load] .check").length, 1, "done is ticked");
});
test("a source that gives next to nothing draws no line along the chart's foot", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const series = (vs) => vs.map((mean, i) => ({ start: NOW - (vs.length - i) * 3600e3, mean }));
  const callWS = async (m) => (m.period === "day" ? {} : { "sensor.energy_home_power": series([2000, 2000]), "sensor.energy_solar_power": series([1000, 5]), "sensor.energy_battery_power": series([0, 0]) });
  const card = mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...DEAR, ...COUNTED }, { language: "pl", callWS });
  await new Promise((r) => setImmediate(r));
  assert.equal(all(card, "[data-part=today] [data-source=solar] + .ln")[0].getAttribute("d").match(/M/g).length, 1);
});
const HOURS = 3600e3;
function dayCard(prices, states = {}) {
  const series = (vs) => vs.map((mean, i) => ({ start: NOW - (vs.length - i) * HOURS, mean }));
  const callWS = async (m) => (m.period === "day" ? {} : m.statistic_ids[0] === "sensor.energy_price_now" ? { "sensor.energy_price_now": series(prices) }
    : { "sensor.energy_home_power": series([2000, 2000, 2000]), "sensor.energy_solar_power": series([0, 0, 0]), "sensor.energy_battery_power": series([0, 0, 0]) });
  return mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...COUNTED, "sensor.energy_price_now": state(0.50, { unit_of_measurement: "PLN/kWh", cheap_below: 0.7 }), ...states }, { language: "pl", callWS });
}
test("the chart says what it shows, and a strip marks the hours when electricity was dear", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const card = dayCard([0.50, 1.10, 0.50]);
  await new Promise((r) => setImmediate(r));
  const part = all(card, "[data-part=today]")[0];
  assert.match(part.textContent.replace(/\s+/g, " "), /Zużycie 24 h ?Sieć ?Drogi prąd/);
  const strips = [...part.querySelectorAll("[data-dear]")];
  assert.equal(strips.length, 1);
  assert.ok(Math.abs(parseFloat(strips[0].style.left) - 100 * 22 / 24) < 0.1);
  assert.ok(Math.abs(parseFloat(strips[0].style.width) - 100 / 24) < 0.1);
});
test("a day without dear hours has no strip", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const card = dayCard([0.50, 0.50, 0.50]);
  await new Promise((r) => setImmediate(r));
  assert.equal(all(card, "[data-dear]").length, 0);
});
const CHEAP = price(0.50, [[at(0, 16), at(2, 0), 0.50]]);
const LIST = (...items) => ({ "sensor.energy_appliances": state(0, { appliances: items.map(([id, more = {}]) => ({ id, label: null, running: false, since: null, finished: null, phase: null, ...more })) }) });
const RUNS = (phase = null) => ({ running: true, since: new Date(2026, 5, 15, 15, 20).toISOString(), phase });
const part = (states) => { const c = mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...states }, { language: "pl", config: { parts: ["loads"] } }); return { text: words(c), lead: all(c, "[data-lead]")[0]?.dataset.lead ?? null, tones: all(c, "[data-load]").map((e) => e.dataset.tone), chips: all(c, ".chip").map((e) => [e.dataset.load, e.textContent.trim()]) }; };
const three = (verdict, more) => ({ "sensor.energy_advice": advice(...["washer", "dryer", "dishwasher"].map((id) => load(id, verdict, more))) });

test("the appliances' one sentence: wait before what runs, what runs before what is done, and a smile when nothing speaks against it", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const wait = part({ ...DEAR, ...three("wait", { start: at(0, 21), reason: "dear_zone" }), ...LIST(["dryer", RUNS("dry")]) });
  assert.match(wait.text, /^Urządzenia poczekaj do 21:00 prąd będzie tańszy Suszarka suszy Pralka Zmywarka/);
  assert.deepEqual([wait.lead, wait.tones], ["wait", ["stop", "dear", "dear"]], "what runs on dear electricity is the warning's colour");
  const runs = part({ ...CHEAP, ...three("any"), ...LIST(["dryer", RUNS("dry")], ["washer", { finished: new Date(NOW - 5 * 60e3).toISOString() }]) });
  assert.match(runs.text, /^Urządzenia suszy Suszarka · od 15:20 Pralka gotowe/);
  assert.equal(runs.lead, "runs");
  const calm = part({ ...CHEAP, ...three("any") });
  assert.deepEqual([calm.lead, calm.tones], ["cheap", ["none", "none", "none"]]);
  assert.match(calm.text, /śmiało, jest tanio/);
  assert.match(part({ ...home(900, 3000, 0, -2100), ...DEAR, ...three("now") }).text, /śmiało, prąd własny/);
  assert.equal(part({ ...DEAR, ...three("any") }).lead, null, "no smile while electricity is dear");
});
test("with many appliances the ones at rest are pictures alone, with their names for a screen reader", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const many = part({ ...CHEAP, ...three("any"), ...LIST(["oven", RUNS()], ["coffee", RUNS()], ["climate", RUNS("cooling")]) });
  assert.match(many.text, /działają 3 urządzenia/);
  assert.deepEqual(many.chips, [["oven", "Piekarnik"], ["coffee", "Ekspres"], ["climate", "Klimatyzacja"], ["washer", ""], ["dryer", ""], ["dishwasher", ""]]);
  assert.deepEqual(part({ ...CHEAP, ...three("any") }).chips.map((c) => c[1]), ["Pralka", "Suszarka", "Zmywarka"]);
});
test("while something runs or is done, a smile in the corner says that the others may start too; never while electricity is dear", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const corner = (states) => all(mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...states }, { language: "pl", config: { parts: ["loads"] } }), "[data-state]").map((e) => [e.dataset.state, e.getAttribute("aria-label")]);
  assert.deepEqual(corner({ ...CHEAP, ...three("any"), ...LIST(["dryer", RUNS("dry")]) }), [["cheap", "śmiało, jest tanio"]]);
  assert.deepEqual(corner({ ...home(900, 3000, 0, -2100), ...DEAR, ...three("now"), ...LIST(["dryer", RUNS("dry")]) }), [["own", "śmiało, prąd własny"]]);
  assert.deepEqual(corner({ ...CHEAP, ...three("any") }), [], "the sentence says it already");
  assert.deepEqual(corner({ ...DEAR, ...three("any"), ...LIST(["dryer", RUNS("dry")]) }), []);
});
test("several appliances at once are counted, on dear electricity in the warning's colour", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const ids = ["washer", "dryer", "oven", "coffee", "climate"], on = (n, states = CHEAP) => part({ ...states, ...LIST(...ids.slice(0, n).map((id) => [id, RUNS()])) });
  assert.match(on(1).text, /działa Pralka · od 15:20/);
  assert.match(on(4).text, /działają 4 urządzenia/);
  assert.match(on(5).text, /działa 5 urządzeń/);
  assert.equal(on(5).chips.length, 5, "each is still named below");
  assert.deepEqual(on(2, DEAR).tones, ["stop", "stop"]);
});
test("what runs says until when, once that is known; an end that has passed is no news", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const at_ = (min) => part({ ...CHEAP, ...LIST(["dryer", { ...RUNS("dry"), ends: new Date(NOW + min * 60e3).toISOString() }]) }).text;
  assert.match(at_(65), /suszy Suszarka · do 17:05/);
  assert.match(at_(-3), /suszy Suszarka · od 15:20/);
});

test("a battery or a sun without its reading: no line, no light and no warning is guessed", (t) => {
  const gone = state("unavailable", { unit_of_measurement: "W" });
  const card = show(t, { ...home(900, 0, 0, 0), "sensor.energy_battery_power": gone, ...DEAR, "sensor.energy_advice": advice(load("washer", "any")) });
  assert.deepEqual(lines(card), [], "900 W from a grid that says 0 W would be a guess");
  assert.deepEqual(all(card, "[data-share]"), []);
  assert.deepEqual(all(card, "[data-glow]"), []);
  assert.match(words(card), /1,10 zł\/kWh/, "the grid's price is known");
  const sunless = mountCard("energy-now-card", { ...home(900, 0, 300, 600), "sensor.energy_solar_power": gone }, { language: "pl" });
  assert.deepEqual(lines(sunless), []);
});

test("the tariff's price stands still while the battery gives a few watts", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const rate = (battery) => words(mountCard("energy-now-card", { ...home(400, 0, battery, 400 - battery), ...CHEAP, ...COUNTED }, { language: "pl" })).match(/([\d,]+) zł\/kWh/)[1];
  assert.deepEqual([0, 25, 60, 200].map(rate), ["0,50", "0,50", "0,50", "0,50"]);
});
test("the day's chart has a scale in kW, the hours and a legend of what it draws", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const series = (vs) => vs.map((mean, i) => ({ start: NOW - (vs.length - i) * HOURS, mean }));
  const callWS = async (m) => (m.period === "day" ? {} : { "sensor.energy_home_power": series([2900, 1000]), "sensor.energy_solar_power": series([800, 0]), "sensor.energy_battery_power": series([0, 0]) });
  const card = mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...CHEAP, ...COUNTED }, { language: "pl", callWS });
  await new Promise((r) => setImmediate(r));
  const said = (s) => all(card, s).map((e) => e.textContent.trim());
  assert.deepEqual(said("[data-y]"), ["3 kW", "2", "1", "0"]);
  assert.deepEqual(said("[data-x]"), ["18:00", "00:00", "06:00", "12:00"]);
  assert.ok(Math.abs(parseFloat(all(card, "[data-x]")[0].style.left) - 100 * 2 / 24) < 0.1, "16:00 is the left edge");
  assert.deepEqual(all(card, "[data-key]").map((e) => [e.dataset.key, e.textContent.trim()]), [["solar", "Słońce"], ["grid", "Sieć"]], "the battery gave nothing");
});
test("every appliance wears its state: wait, may start, runs, done", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const marks = (states) => Object.fromEntries(all(mountCard("energy-now-card", { ...home(900, 0, 0, 900), ...states }, { language: "pl", config: { parts: ["loads"] } }), "[data-load]").map((e) => [e.dataset.load, e.querySelector("[data-mark]")?.dataset.mark ?? null]));
  const mixed = { "sensor.energy_advice": advice(load("washer", "any"), load("dryer", "any"), load("dishwasher", "any")), ...LIST(["washer", RUNS("wash")], ["dryer", { finished: new Date(NOW - 5 * 60e3).toISOString() }]) };
  assert.deepEqual(marks({ ...CHEAP, ...mixed }), { washer: "runs", dryer: "done", dishwasher: "go" });
  assert.deepEqual(marks({ ...DEAR, ...three("wait", { start: at(0, 21) }) }), { washer: "wait", dryer: "wait", dishwasher: "wait" });
  assert.deepEqual(marks({ ...DEAR, ...three("any") }), { washer: "any", dryer: "any", dishwasher: "any" }, "no tick on dear electricity");
  assert.deepEqual(marks({ ...DEAR, ...three("unknown") }), { washer: "unknown", dryer: "unknown", dishwasher: "unknown" });
});
test("a wait says why, and an appliance that waits for another hour names it", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const both = { "sensor.energy_advice": advice(load("washer", "wait", { start: at(0, 18), reason: "sun" }), load("dryer", "wait", { start: at(0, 21), reason: "dear_zone" })) };
  assert.match(part({ ...DEAR, ...both }).text, /poczekaj do 18:00 będzie słońce Pralka Suszarka do 21:00/);
});

test("a new reading keeps the part that scrolls on a phone, so nobody is thrown back to the top", () => {
  const card = mountCard("energy-now-card", home(900, 0, 0, 900)), part = card.shadowRoot.querySelector(".now"), before = part.innerHTML;
  card.hass = { ...card._hass, states: { ...card._hass.states, ...home(1234, 0, 0, 1234) } };
  assert.notEqual(part.innerHTML, before);
  assert.ok(card.shadowRoot.querySelector(".now") === part);
});
