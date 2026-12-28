import { test } from "node:test";
import assert from "node:assert/strict";
import { firstDay, netMeteringCost, settle } from "./net-metering.js";

const near = (a, b, by = 0.001) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const at = (text) => Date.parse(`${text}:00+01:00`);
const row = (text, bought, sold = 0) => ({ t: at(text), bought, sold });
const zones = [{ id: "day", hours: [[6, 22]] }, { id: "night" }];
const rates = (price, more) => [{ from: "2025-01-01", until: "2027-12-31", price, on_all: 0.0127, fixed: 10, ...more }];
const TWO = { id: "two", zones, rates: rates({ day: 1.0127, night: 0.5127 }) }, ONE = { id: "one", zones: [{ id: "all" }], rates: rates({ all: 0.8127 }) };
const setupOf = (store, more = {}) => ({ timeZone: "Europe/Warsaw", clock: "wall", holidays: {}, current: "two", selling: { mode: "net_metering", factor: 0.8, period_months: 1, ...(store && { store }), ...more } });
const lot = (month, zone, kwh) => ({ month, zone, kwh });

test("the example of a Polish seller: the own zone first, the rest one to one", () => {
  const r = settle({ bought: { day: 200, night: 300 }, lots: [lot("2022-03", "day", 600), lot("2022-03", "night", 100)], factor: 0.8, order: ["day", "night"] });
  near(r.billable.day, 0); near(r.billable.night, 0);
  assert.equal(r.lots.length, 1);
  assert.equal(r.lots[0].zone, "day"); near(r.lots[0].kwh, 75);
});

test("the oldest is used first", () => {
  const r = settle({ bought: { day: 80 }, lots: [lot("2026-05", "day", 100), lot("2026-03", "day", 100)], factor: 0.8, order: ["day"] });
  assert.deepEqual(r.lots.map((l) => l.month), ["2026-05"]);
});

test("what no zone claims goes before another zone's", () => {
  const r = settle({ bought: { day: 80 }, lots: [lot("2026-03", "night", 100), lot("2026-05", null, 100)], factor: 0.8, order: ["day", "night"] });
  assert.deepEqual(r.lots.map((l) => l.zone), ["night"]);
});

test("too little covers the dearest zone and leaves the rest to pay", () => {
  const r = settle({ bought: { day: 100, night: 100 }, lots: [lot("2026-03", null, 100)], factor: 0.8, order: ["day", "night"] });
  near(r.billable.day, 20); near(r.billable.night, 100); assert.equal(r.lots.length, 0);
});

const store = { as_of: "2026-12-31", lots: [lot("2026-01", "day", 1000)] };
const span = (from, to) => ({ from: at(from), to: at(to), days: [] });

test("what was given back lives for twelve months after its own", () => {
  const rows = [row("2027-01-10T12:00", 100), row("2027-02-10T12:00", 100)], setup = setupOf(store);
  near(netMeteringCost(rows, TWO, setup, span("2027-01-01T00:00", "2027-02-01T00:00")).total, 1.27);
  near(netMeteringCost(rows, TWO, setup, span("2027-02-01T00:00", "2027-03-01T00:00")).total, 101.27);
});

test("covered energy still pays the fees that hold for all of it, and the fixed ones", () => {
  const big = { as_of: "2026-12-31", lots: [lot("2026-12", "day", 1000)] };
  const c = netMeteringCost([row("2027-01-10T12:00", 500)], TWO, setupOf(big), { from: at("2027-01-01T00:00"), to: at("2027-02-01T00:00"), days: [{ date: "2027-01-01", inMonth: 1 }] });
  near(c.total, 6.35 + 10); assert.deepEqual(c.energy, { day: 500, night: 0 }); assert.equal(c.expired, null);
});

test("the parts of a billing period add up to it, and a later surplus covers an earlier purchase", () => {
  const rows = [row("2027-01-10T12:00", 100), row("2027-02-10T12:00", 0, 125)], setup = setupOf({ as_of: "2026-12-31", lots: [] }, { period_months: 2 });
  const cost = (a, b) => netMeteringCost(rows, TWO, setup, span(a, b)).total;
  near(cost("2027-01-01T00:00", "2027-02-01T00:00"), 101.27);
  near(cost("2027-02-01T00:00", "2027-03-01T00:00"), -100);
  near(cost("2027-01-01T00:00", "2027-03-01T00:00"), 1.27);
});

test("a surplus covers purchases of a later period, in the store's own month", () => {
  const rows = [row("2027-01-10T12:00", 0, 125), row("2027-02-10T12:00", 100)];
  near(netMeteringCost(rows, TWO, setupOf({ as_of: "2026-12-31", lots: [] }), span("2027-02-01T00:00", "2027-03-01T00:00")).total, 1.27);
});

test("without a store it begins empty with the first hour", () => {
  near(netMeteringCost([row("2027-01-10T12:00", 100)], TWO, setupOf(null), span("2027-01-01T00:00", "2027-02-01T00:00")).total, 101.27);
  assert.equal(firstDay(setupOf(null)), null);
});

test("nothing before the bill is counted, also when it ends within a month", () => {
  const setup = setupOf({ as_of: "2027-01-14", lots: [] });
  assert.equal(firstDay(setup), "2027-01-15");
  near(netMeteringCost([row("2027-01-14T12:00", 100), row("2027-01-15T12:00", 100)], TWO, setup, span("2027-01-01T00:00", "2027-02-01T00:00")).total, 101.27);
});

test("in another tariff the energy of the bill fits any zone", () => {
  const nightly = { as_of: "2026-12-31", lots: [lot("2026-12", "night", 125)] };
  near(netMeteringCost([row("2027-01-10T12:00", 100)], ONE, setupOf(nightly), span("2027-01-01T00:00", "2027-02-01T00:00")).total, 1.27);
});

test("an hour before the first price has no cost", () => {
  const late = { ...ONE, rates: rates({ all: 1 }, { from: "2027-06-01" }) };
  assert.equal(netMeteringCost([row("2027-01-10T12:00", 100)], late, setupOf(store), span("2027-01-01T00:00", "2027-02-01T00:00")), null);
});
