import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { all, state, words } from "./testing/home.mjs";
import { localOf } from "./lib/tariff.js";
import "./energy-tariff-card.js";

const HOUR = 3600e3, TZ = "Europe/Warsaw", at = (text, offset = "+01:00") => Date.parse(`${text}:00${offset}`);
const rate = (price, fixed, more) => ({ from: "2025-01-01", until: "2027-12-31", price, fixed, ...more });
const TWO = { id: "two", name: "Two", source: "invented, read 2026-12-01", zones: [{ id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }], rates: [rate({ dear: 1.2, cheap: 0.6 }, 30)] };
const ONE = { id: "one", name: "One", source: "invented", zones: [{ id: "all" }], rates: [rate({ all: 0.95 }, 10)] };
const tariffs = (more = {}) => state("two", { component: "energy", current: "two", currency: "PLN", clock: "wall", meter: { bought: "sensor.in" }, selling: { mode: "none" }, holidays: {}, list: [TWO, ONE], ...more });
// Working days buy `dear` at noon and `cheap` at midnight.
function meter(from, dear, cheap) {
  return async (m) => {
    const out = [];
    if (m.period !== "hour") return {};
    for (let t = Math.max(Date.parse(m.start_time), from); t < Date.parse(m.end_time); t += HOUR) { const l = localOf(t, TZ); out.push({ start: t, change: l.weekday > 5 ? 0 : l.hour === 12 ? dear : l.hour === 0 ? cheap : 0 }); }
    return Object.fromEntries(m.statistic_ids.map((id) => [id, out]));
  };
}
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
async function shown({ now = at("2026-12-16T10:20"), from = at("2025-12-01T00:00"), dear = 15, cheap = 5, language = "en", more = {}, states = {}, callWS } = {}) {
  mock.timers.reset(); mock.timers.enable({ apis: ["Date"], now });
  const card = document.createElement("energy-tariff-card");
  card.setConfig({ type: "custom:energy-tariff-card" });
  card.hass = card.given = { states: { "sensor.energy_tariffs": tariffs(more), ...states }, language, locale: { language }, connection: {}, config: { time_zone: TZ }, callWS: callWS ?? meter(from, dear, cheap) };
  document.body.append(card);
  await settle();
  return card;
}
const verdict = (card) => all(card, "[data-verdict]")[0]?.dataset.verdict;
afterEach(() => { mock.timers.reset(); document.body.replaceChildren(); });

test("a tariff that loses: what the other saves, and what to move", async () => {
  const card = await shown(), text = words(card);
  assert.equal(verdict(card), "loses");
  // 23 working days: 345 dear and 115 cheap kWh cost 513, one price 447.
  assert.match(text, /Two, December Not worth it 66 zł dearer than One/);
  assert.match(text, /forecast for 31 December/);
  assert.match(text, /Two Yours 513 zł/); assert.match(text, /One 447 zł −66 zł/);
  assert.match(text, /Dear hours 75 %/); assert.match(text, /limit 51 % 110 kWh to move to cheap hours/);
  assert.match(text, /without common fees/);
  assert.equal(all(card, ".day").length, 31);
  assert.equal(all(card, ".day[data-ahead]").length, 16);
});

test("the devices that took most in dear hours: kWh, and what cheap hours would have saved", async () => {
  const machine = (id, label, energy) => state("off", { component: "appliances", id, kind: "x", label, order: 1, readings: { energy } });
  const card = await shown({ states: { "sensor.appliances_washer": machine("washer", "Wash <b>", "sensor.w"), "sensor.appliances_lamp": machine("lamp", "Lamp", undefined) } });
  assert.match(words(card), /In dear hours in cheap ones Wash <b> 165\.0 kWh −99 zł/); // 11 working days so far
  assert.doesNotMatch(words(card), /Lamp/);
  assert.match(words(await shown({ dear: 0.1, cheap: 0.1, states: { "sensor.appliances_washer": machine("washer", "Wash", "sensor.w") } })), /Wash 1\.1 kWh −0\.66 zł/);
  assert.doesNotMatch(words(await shown()), /In dear hours/);
});

test("a tariff that pays has nothing over the limit", async () => {
  const card = await shown({ dear: 5, cheap: 15 });
  assert.equal(verdict(card), "pays");
  assert.match(words(card), /Worth it \d+ zł cheaper than One/); assert.match(words(card), /One \d+ zł \+\d+ zł/); assert.doesNotMatch(words(card), /kWh to move/);
});

test("no difference is no advice", async () => {
  const card = await shown({ dear: 10.4, cheap: 9.6 });
  assert.equal(verdict(card), "same");
  assert.match(words(card), /No difference as much as One/);
});

test("too few days: what was so far, and since when", async () => {
  const card = await shown({ from: at("2026-12-14T00:00") });
  assert.equal(verdict(card), "early");
  assert.match(words(card), /Too early to say so far this month, data since 14 December/);
  assert.equal(all(card, ".day[data-ahead]").length, 0);
});

test("a month of less than 28 known days is preliminary", async () => {
  assert.match(words(await shown({ from: at("2026-12-01T00:00") })), /preliminary/);
  assert.doesNotMatch(words(await shown()), /preliminary/);
});

test("expired prices name their last day and never tell to change", async () => {
  const old = [TWO, ONE].map((t) => ({ ...t, rates: [{ ...t.rates[0], until: "2026-12-31" }] }));
  const card = await shown({ now: at("2027-01-16T10:20"), more: { list: old } });
  assert.match(words(card), /prices up to 31 December 2026/);
  all(card, "[data-view=year]")[0].click();
  assert.match(words(card), /prices up to 31 December 2026/);
});

test("what is sold is said to be settled apart, or a store that begins empty", async () => {
  assert.match(words(await shown({ more: { selling: { mode: "net_billing" } } })), /sold energy is settled apart/);
  const metering = { meter: { bought: "sensor.in", sold: "sensor.out" }, selling: { mode: "net_metering", factor: 0.8, period_months: 1 } };
  assert.match(words(await shown({ more: metering })), /the store counts from zero/);
  assert.doesNotMatch(words(await shown({ more: { ...metering, selling: { ...metering.selling, store: { as_of: "2026-11-30", lots: [] } } } })), /counts from zero/);
});

test("an estimate is named above 2 %, not below", async () => {
  const gap = (hours) => async (m) => { const r = await meter(at("2025-12-01T00:00"), 15, 5)(m); const end = at("2026-12-15T13:00"); for (const id in r) r[id] = r[id].filter((x) => x.start >= end || x.start < end - hours * HOUR); return r; };
  assert.match(words(await shown({ callWS: async (m) => { const r = await gap(8)(m); for (const id in r) for (const x of r[id]) if (x.start === at("2026-12-15T13:00")) x.change = 15; return r; } })), /\d+ % estimated/);
  assert.doesNotMatch(words(await shown()), /estimated/);
});

test("a price that is not the tariff's is said", async () => {
  assert.match(words(await shown({ states: { "sensor.energy_price_now": state(0.9) } })), /the price now is not this tariff's/);
  assert.doesNotMatch(words(await shown({ states: { "sensor.energy_price_now": state(1.2) } })), /the price now is not/);
});

test("twelve months and back", async () => {
  const card = await shown();
  all(card, "[data-view=year]")[0].click();
  assert.match(words(card), /Not worth it \d+ zł dearer than One, 12 months at today's prices/);
  assert.equal(all(card, ".m").length, 12);
  assert.match(words(card), /December 2025/); assert.match(words(card), /Two cheaper One cheaper/);
  all(card, "[data-view=month]")[0].click();
  assert.match(words(card), /66 zł dearer than One/);
});

test("less than a year is too early for a change", async () => {
  const card = await shown({ from: at("2026-10-10T00:00", "+02:00") });
  all(card, "[data-view=year]")[0].click();
  assert.match(words(card), /\d+ zł dearer than One, at today's prices, data since 10 October 2026, too early to change/);
  assert.equal(all(card, ".m").length, 2);
});

test("a tapped tariff shows its zones, prices, fee, dates and source, and closes again", async () => {
  const card = await shown();
  all(card, "[data-tariff=two]")[0].click();
  const text = words(card);
  assert.match(text, /Dear: working days 6–21 1\.2000 zł\/kWh/); assert.match(text, /Cheap: other hours 0\.6000 zł\/kWh/);
  assert.match(text, /Fixed fee 30\.00 zł a month/); assert.match(text, /Source invented, read 2026-12-01/); assert.match(text, /Valid 01\/01\/2025–31\/12\/2027/);
  all(card, "[data-close]")[0].click();
  assert.match(words(card), /dearer than One/);
});

const view = (card) => all(card, "[data-view][aria-pressed=true]")[0].dataset.view, tap = (card, what) => all(card, what)[0].click();
const picked = async (more, ...taps) => { const card = await shown(more); for (const t of taps) { tap(card, t); await settle(); } return card; };

test("a tapped day of the month opens it; one to come only says its forecast", async () => {
  const card = await picked({}, '[data-day="2026-12-02"]');
  assert.equal(view(card), "day"); assert.match(words(card), /Two, Wednesday,? 2 December/);
  assert.equal(all(card, "[data-hour]").length, 24);
  const later = await picked({}, '[data-day="2026-12-21"]');
  assert.equal(view(later), "month"); assert.match(words(later), /21 December: 20\.0 kWh, dear 15\.0/);
});

test("a day: its costs with cents, its clock, its share", async () => {
  const card = await picked({}, '[data-day="2026-12-02"]'), text = words(card); // 15·1.2 + 5·0.6 + 30/31 = 21.97, 20·0.95 + 10/31 = 19.32
  assert.equal(verdict(card), "loses");
  assert.match(text, /2\.65 zł dearer than One/); assert.match(text, /Two Yours 21\.97 zł One 19\.32 zł −2\.65 zł/); assert.match(text, /Dear hours 75 %/);
  assert.equal(all(card, "svg.clock").length, 1);
});

test("every part of the legend has the colour of its part in the picture", async () => {
  const card = await shown(), css = [...card.shadowRoot.querySelectorAll("style")].map((x) => x.textContent).join("") || card.shadowRoot.adoptedStyleSheets.map((x) => [...x.cssRules].map((r) => r.cssText).join("")).join("");
  // A rule for each swatch would win over the part's own colour.
  assert.doesNotMatch(css.match(/\.key i \{[^}]*\}/)[0], /background/);
});

test("from day to day and week to week, not before the first reading nor past now", async () => {
  const card = await picked({ from: at("2026-12-01T00:00") }, "[data-view=day]");
  assert.match(words(card), /Two, Wednesday,? 16 December/);
  assert.equal(all(card, "[data-step='1']")[0].disabled, true);
  tap(card, "[data-step='-1']"); await settle();
  assert.match(words(card), /15 December/); assert.equal(all(card, "[data-step='1']")[0].disabled, false);
  tap(card, "[data-view=week]"); await settle();
  assert.match(words(card), /14 December – 20 December/);
  tap(card, "[data-step='-1']"); tap(card, "[data-step='-1']"); await settle();
  assert.match(words(card), /30 November – 6 December/);
  assert.equal(all(card, "[data-step='-1']")[0].disabled, true);
});

test("a week has its days, what each was better or worse, and opens them", async () => {
  const card = await picked({}, "[data-view=week]");
  assert.equal(all(card, ".wd").length, 7);
  assert.match(words(card), /zł to One/); assert.match(words(card), /Wed −2\.6|Wed −2\.7/);
  tap(card, '.wd[data-day="2026-12-15"]'); await settle();
  assert.match(words(card), /Two, Tuesday,? 15 December/);
  assert.equal(all(await picked({}, "[data-view=month]"), "[data-step]").length, 0);
});

test("what fed the home colours the hours, and a failed read leaves the costs", async () => {
  const flow = { "sensor.energy_home_power": state(0), "sensor.energy_solar_power": state(0) }, base = meter(at("2025-12-01T00:00"), 15, 5);
  const means = (value) => async (m) => { if (!m.types.includes("mean")) return base(m); if (value == null) throw new Error("gone"); const rows = []; for (let t = Date.parse(m.start_time); t < Date.parse(m.end_time); t += HOUR) rows.push({ start: t, mean: value }); return Object.fromEntries(m.statistic_ids.map((id) => [id, rows])); };
  const card = await picked({ states: flow, callWS: means(500) }, "[data-view=day]");
  assert.ok(all(card, '.clock [data-part="sun"]').length > 5); assert.match(words(card), /sun/); assert.doesNotMatch(words(card), /battery/);
  const failed = await picked({ states: flow, callWS: means(null) }, "[data-view=day]");
  assert.ok(all(failed, ".clock [data-unknown]").length > 5); assert.match(words(failed), /Two Yours [\d.]+ zł/);
});

test("a day that is not over and has no forecast gets no verdict", async () => {
  const card = await picked({ from: at("2026-12-14T00:00") }, "[data-view=day]");
  assert.equal(verdict(card), "early"); assert.match(words(card), /Too early to say/); assert.equal(all(card, "[data-limit]").length, 0);
  assert.match(words(card), /so far/); assert.match(words(card), /Two Yours [\d.]+ zł One [\d.]+ zł/); assert.match(words(card), /Dear hours \d+ %/);
  tap(card, "[data-step='-1']"); await settle();
  assert.equal(verdict(card), "loses");
});

test("until the first hour is over, day and week begin with yesterday, and today waits behind the arrow", async () => {
  for (const [now, view, before] of [["2026-12-14T00:20", "day", /Two, Sunday,? 13 December/], ["2026-12-14T01:03", "day", /Two, Sunday,? 13 December/], ["2026-12-14T00:20", "week", /Two, 7 December – 13 December/]]) {
    const base = meter(at("2026-12-12T00:00"), 15, 5), callWS = async (m) => Object.fromEntries(Object.entries(await base(m)).map(([id, rows]) => [id, rows.filter((r) => r.start < at("2026-12-14T00:00"))])); // an hour is counted some minutes after it
    const card = await picked({ now: at(now), callWS }, `[data-view=${view}]`);
    assert.match(words(card), before, `${now} ${view}`);
    tap(card, "[data-step='1']"); await settle();
    assert.match(words(card), /The first hour is not over yet/); assert.doesNotMatch(words(card), /No readings/);
    assert.ok(all(card, "[data-step='1']")[0].hasAttribute("disabled"));
    tap(card, "[data-step='-1']"); await settle();
    assert.match(words(card), before);
  }
});

test("a card that waited for today's first hour goes on with today, also the day after", async () => {
  const card = await picked({ now: at("2026-12-15T00:20"), from: at("2026-12-13T00:00") }, "[data-view=day]", "[data-step='1']");
  for (const [now, says] of [["2026-12-15T09:20", /Tuesday,? 15 December/], ["2026-12-16T09:20", /Wednesday,? 16 December/]]) { mock.timers.setTime(at(now)); card.hass = { ...card.given }; await settle(); assert.match(words(card), says); }
});

test("a meter silent for hours is not called the first hour", async () => {
  const base = meter(at("2026-12-12T00:00"), 15, 5), callWS = async (m) => Object.fromEntries(Object.entries(await base(m)).map(([id, rows]) => [id, rows.filter((r) => r.start < at("2026-12-13T20:00"))]));
  assert.match(words(await picked({ now: at("2026-12-14T09:20"), callWS }, "[data-view=day]")), /No readings/);
});

test("a running week without a forecast says up to which day it counts", async () => {
  const card = await picked({ from: at("2026-12-13T00:00") }, "[data-view=week]"); // Wednesday
  assert.equal(verdict(card), "loses"); assert.match(words(card), /dearer than One, counted to 15 December/);
  assert.doesNotMatch(words(await picked({}, "[data-view=week]")), /counted to/);
});

test("nothing of the home is taken for markup", async () => {
  const evil = { ...TWO, name: "<img src=x>", source: "<script>1</script>" }, card = await shown({ more: { list: [evil, ONE] } });
  assert.equal(all(card, "img, script").length, 0);
  all(card, "[data-tariff=two]")[0].click();
  assert.equal(all(card, "img, script").length, 0);
  assert.match(words(card), /<script>1<\/script>/);
});

test("without tariffs, and without readings, one line", async () => {
  const card = await shown({ states: { "sensor.energy_tariffs": undefined } });
  assert.equal(words(card), "No tariffs are set up");
  assert.equal(words(await shown({ callWS: async () => { throw new Error("gone"); } })), "No readings of the meter yet");
});

test("one price has neither dear hours nor something to move", async () => {
  const text = words(await shown({ more: { current: "one" }, dear: 2, cheap: 20 }));
  assert.match(text, /dearer than Two/); assert.doesNotMatch(text, /Dear hours|over the limit/);
});

test("in Polish", async () => {
  const text = words(await shown({ language: "pl" }));
  assert.match(text, /Nie opłaca się 66 zł drożej niż One/); assert.match(text, /prognoza na 31 grudnia/);
});

test("the chart of days is one control: the keys move the chosen day and the focus stays", async () => {
  const card = await shown(), chart = () => all(card, "[role=slider]")[0];
  assert.equal(all(card, ".days button").length, 0);
  assert.equal(chart().getAttribute("aria-valuemax"), "31");
  chart().focus();
  const press = (key) => chart().dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  press("Home");
  assert.equal(chart().getAttribute("aria-valuenow"), "1");
  assert.match(chart().getAttribute("aria-valuetext"), /^1 December|^December 1/);
  press("ArrowRight");
  assert.equal(chart().getAttribute("aria-valuenow"), "2");
  assert.equal(chart().getRootNode().activeElement, chart());
  press("End"); press("ArrowRight");
  assert.equal(chart().getAttribute("aria-valuenow"), "31");
  press("Enter"); assert.equal(chart().getAttribute("aria-valuenow"), "31", "a day to come does not open");
  press("Home"); press("Enter");
  assert.match(words(card), /Two, Tuesday,? 1 December/);
});

test("a zone of two seasons is named once for each, with its months", async () => {
  const zones = [{ id: "dear", months: [4, 5, 6, 7, 8, 9], days: ["working"], hours: [[6, 15]] }, { id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }];
  const card = await shown({ more: { list: [{ ...TWO, zones }, ONE] } });
  all(card, "[data-tariff=two]")[0].click();
  assert.match(words(card), /Dear: Apr–Sept? working days 6–15 1\.2000 zł\/kWh/);
  assert.match(words(card), /Dear: working days 6–21 1\.2000 zł\/kWh Cheap: other hours/);
});

test("a price that ends within the month is told before it ends", async () => {
  const card = await shown({ more: { list: [{ ...TWO, rates: [{ ...TWO.rates[0], until: "2026-12-20" }] }, ONE] } });
  assert.match(words(card), /prices up to 20 December 2026/);
});

test("a bill older than the readings is named instead of a verdict", async () => {
  const card = await shown({ more: { meter: { bought: "sensor.in", sold: "sensor.out" }, selling: { mode: "net_metering", factor: 0.8, period_months: 1, store: { as_of: "2025-06-30", lots: [] } } } });
  assert.equal(verdict(card), "early"); assert.match(words(card), /The bill is older than the readings/);
});
