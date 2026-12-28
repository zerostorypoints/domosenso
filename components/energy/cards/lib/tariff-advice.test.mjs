import { test } from "node:test";
import assert from "node:assert/strict";
import { localOf } from "./tariff.js";
import { monthOf, yearOf } from "./tariff-advice.js";

const HOUR = 3600e3, TZ = "Europe/Warsaw", near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const at = (text, offset = "+01:00") => Date.parse(`${text}:00${offset}`);
const rate = (price, fixed, more) => ({ from: "2025-01-01", until: "2027-12-31", price, on_all: 0.01, fixed, ...more });
const zones = [{ id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }];
const TWO = { id: "two", name: "Two", zones, rates: [rate({ dear: 1.2, cheap: 0.6 }, 30)] };
const ONE = { id: "one", name: "One", zones: [{ id: "all" }], rates: [rate({ all: 0.95 }, 10)] };
const setupOf = (more) => ({ timeZone: TZ, clock: "wall", holidays: {}, current: "two", selling: { mode: "none" }, list: [TWO, ONE], currency: "PLN", ...more });
// Every hour of a time; dear energy lies at noon and cheap at midnight, both on working days only, as of(local) says.
function hours(from, to, of) {
  const rows = [];
  for (let t = from; t < to; t += HOUR) { const l = localOf(t, TZ), [dear = 0, cheap = 0] = l.weekday < 6 ? of(l) : []; rows.push({ t, bought: l.hour === 12 ? dear : l.hour === 0 ? cheap : 0, sold: 0 }); }
  return rows;
}
// December 2026 has 23 working days. Before its first hour all of it is still to come.
const FIRST = at("2026-12-01T00:00");
const ahead = (dear, cheap, setup = setupOf()) => monthOf(hours(at("2026-10-01T00:00", "+02:00"), FIRST, () => [dear / 23, cheap / 23]), setup, FIRST, {});

test("a tariff that loses says what to move so that it pays", () => {
  const m = ahead(310, 190);
  near(m.gap, 31); near(m.share, 0.62, 1e-6); near(m.threshold, 0.5167, 0.001);
  assert.deepEqual([m.verdict, m.best, m.ready, m.early, m.expired, m.daysLeft], ["loses", "one", true, false, null, 31]);
  near(m.move.kwh, 51.67, 0.1); near(m.move.perDay, m.move.kwh / 31);
  assert.deepEqual(m.costs.map((c) => [c.id, c.name]), [["two", "Two"], ["one", "One"]]);
  near(m.costs[0].atEnd, 516); near(m.costs[1].atEnd, 485);
});

test("too little dear energy left is out of reach", () => {
  const last = at("2026-12-31T00:00");
  const m = monthOf(hours(at("2026-10-01T00:00", "+02:00"), last, (l) => (l.date === "2026-12-01" ? [190, 190] : l.date >= "2026-12-24" ? [20, 0] : [0, 0])), setupOf(), last, {});
  near(m.share, 0.62, 1e-6);
  assert.deepEqual([m.verdict, m.move, m.daysLeft], ["loses", "none", 1]);
});

test("a small difference is none: 5, or 2 % of the cost", () => {
  const flat = (fixed) => ahead(250, 250, setupOf({ current: "a", list: [{ ...ONE, id: "a", rates: [rate({ all: 1 }, fixed)] }, { ...ONE, id: "b", rates: [rate({ all: 1 }, 0)] }] }));
  assert.deepEqual([flat(7).verdict, flat(12).verdict, flat(7).move], ["same", "loses", null]);
  near(flat(7).gap, 7);
});

test("one price has nothing to move", () => {
  const m = ahead(100, 400, setupOf({ current: "one" }));
  assert.deepEqual([m.verdict, m.best, m.move, m.share, m.threshold], ["loses", "two", null, null, null]);
});

test("no threshold with net metering, nor between two tariffs with zones", () => {
  assert.equal(ahead(310, 190, setupOf({ selling: { mode: "net_metering", factor: 0.8, period_months: 1 } })).threshold, null);
  assert.equal(ahead(310, 190, setupOf({ list: [TWO, { ...TWO, id: "x", rates: [rate({ dear: 1, cheap: 0.6 }, 10)] }] })).threshold, null);
});

test("before enough days are known only what was is compared, without a verdict", () => {
  const now = at("2026-12-29T12:30"), m = monthOf(hours(at("2026-12-28T00:00"), at("2026-12-29T12:00"), () => [10, 10]), setupOf(), now, {});
  assert.deepEqual([m.ready, m.verdict, m.move, m.costs[0].atEnd, m.since], [false, null, null, null, "2026-12-28"]);
  near(m.costs[0].soFar, 10 * 1.2 + 20 * 0.6 + 30 * 2 / 31);
  near(m.gap, m.costs[0].soFar - m.costs[1].soFar);
});

test("what is so far and what is to come make the month", () => {
  const now = at("2026-12-16T10:20"), m = monthOf(hours(at("2026-10-01T00:00", "+02:00"), at("2026-12-16T10:00"), () => [10, 10]), setupOf(), now, {});
  near(m.costs[1].atEnd, 23 * 20 * 0.95 + 10);
  near(m.costs[1].soFar, (11 * 20 + 10) * 0.95 + 10 * 16 / 31);
});

test("a price past its last day is said", () => {
  assert.equal(ahead(310, 190, setupOf({ list: [TWO, { ...ONE, rates: [rate({ all: 0.95 }, 10, { until: "2026-11-30" })] }] })).expired, "2026-11-30");
});

test("what a silent meter made up is told as a share", () => {
  const rows = hours(at("2026-10-01T00:00", "+02:00"), FIRST + 20 * HOUR, () => [10, 0]).filter((r) => r.t < FIRST + 9 * HOUR || r.t > FIRST + 12 * HOUR);
  near(monthOf([...rows.filter((r) => r.t < FIRST + 13 * HOUR), { t: FIRST + 13 * HOUR, bought: 10, sold: 0 }], setupOf(), FIRST + 14 * HOUR, {}).estimatedShare, 1, 0.001);
});

const year = (from, setup = setupOf(), now = at("2027-01-10T12:00")) => yearOf(hours(from, now, () => [10, 5]), setup, now);

test("only a whole year says to change", () => {
  const twelve = year(at("2025-12-31T00:00")), eleven = year(at("2026-01-02T00:00"));
  assert.deepEqual([twelve.whole, twelve.change, twelve.best, twelve.months.length], [12, "one", "one", 12]);
  assert.deepEqual([eleven.whole, eleven.change, eleven.since], [11, null, "2026-01-02"]);
  assert.deepEqual([eleven.months[0].month, eleven.months[0].whole, eleven.months.at(-1).month], ["2026-01", false, "2026-12"]);
  near(twelve.sum, twelve.months.reduce((s, m) => s + m.gap, 0));
});

test("an expired price never says to change", () => {
  const y = year(at("2025-12-31T00:00"), setupOf({ list: [TWO, { ...ONE, rates: [rate({ all: 0.95 }, 10, { until: "2026-12-31" })] }] }));
  assert.deepEqual([y.whole, y.change, y.expired], [12, null, "2026-12-31"]);
});

test("a year is priced as today, so an alternative needs no old prices", () => {
  const today = setupOf({ list: [TWO, { ...ONE, rates: [rate({ all: 0.95 }, 10, { from: "2027-01-01" })] }] });
  assert.deepEqual(year(at("2025-12-31T00:00"), today), year(at("2025-12-31T00:00")));
});

test("a tariff that pays over the year is kept", () => {
  const now = at("2027-01-10T12:00"), y = yearOf(hours(at("2025-12-31T00:00"), now, () => [1, 20]), setupOf(), now);
  assert.deepEqual([y.change, y.verdict], [null, "pays"]);
});

test("without readings, or with one tariff, there is nothing to compare", () => {
  const none = monthOf([], setupOf(), FIRST, {}), alone = ahead(310, 190, setupOf({ list: [TWO] }));
  assert.deepEqual([none.verdict, none.since, none.gap], [null, null, null]);
  assert.deepEqual([alone.verdict, alone.best, alone.gap], [null, null, null]);
  assert.deepEqual([yearOf([], setupOf(), FIRST).months, yearOf([], setupOf(), FIRST).change], [[], null]);
});

test("the days of the month, what is dear and the rest, today and later as forecast", () => {
  const bare = ({ date, dear, rest, ahead }) => ({ date, dear, rest, ahead });
  const now = at("2026-12-16T10:20"), m = monthOf(hours(at("2026-10-01T00:00", "+02:00"), at("2026-12-16T10:00"), () => [10, 4]), setupOf(), now, {});
  assert.deepEqual([m.days.length, bare(m.days[0]), bare(m.days[4]), m.days[15].ahead, m.days[30].date], [31, { date: "2026-12-01", dear: 10, rest: 4, ahead: false }, { date: "2026-12-05", dear: 0, rest: 0, ahead: false }, true, "2026-12-31"]);
  near(m.days[30].dear, 10); near(m.energy, 23 * 14);
  assert.equal(ahead(100, 400, setupOf({ current: "one" })).days[0].dear, null);
});

test("a zone whose hours change with the season stays one zone", () => {
  const split = [{ id: "dear", months: [4, 5, 6, 7, 8, 9], days: ["working"], hours: [[6, 21]] }, { id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }];
  const m = ahead(310, 190, setupOf({ list: [{ ...TWO, zones: split }, ONE] })), plain = ahead(310, 190);
  assert.deepEqual([m.gap, m.share, m.threshold, m.move], [plain.gap, plain.share, plain.threshold, plain.move]);
  assert.ok(m.threshold > 0.5);
});

test("the limit of dear hours belongs to the days that are known", () => {
  const now = at("2026-12-28T12:00"), m = monthOf(hours(at("2026-12-26T00:00"), now, () => [10, 10]), setupOf(), now, {});
  assert.deepEqual([m.ready, m.threshold], [false, null]);
  // Known from the 20th on: the fees of twelve days, not of the month.
  const later = at("2027-01-31T00:00"), k = monthOf(hours(at("2027-01-20T00:00"), later, () => [10, 10]), setupOf(), later, {});
  assert.equal(k.ready, true);
  near(k.threshold, (0.95 - 20 * (12 / 31) / k.energy - 0.6) / 0.6, 1e-6);
});

test("a meter silent until now makes the month no cheaper, and the guess is told", () => {
  const now = at("2026-12-18T12:00"), all = hours(at("2026-10-01T00:00", "+02:00"), now, () => [10, 10]);
  const whole = monthOf(all, setupOf(), now, {}), silent = monthOf(all.filter((r) => r.t < at("2026-12-14T00:00")), setupOf(), now, {});
  near(silent.costs[0].atEnd, whole.costs[0].atEnd); near(silent.costs[1].atEnd, whole.costs[1].atEnd);
  assert.equal(whole.estimatedShare, 0); near(silent.estimatedShare, 80 / 280, 0.05);
});

test("a meter silent since before the month still has the whole month", () => {
  const now = at("2026-12-03T12:00"), all = hours(at("2026-10-01T00:00", "+02:00"), now, () => [10, 10]);
  const m = monthOf(all.filter((r) => r.t < at("2026-11-29T00:00")), setupOf(), now, {});
  near(m.costs[0].atEnd, monthOf(all, setupOf(), now, {}).costs[0].atEnd); assert.equal(m.since, "2026-12-01");
});

test("the hour whose reading is not there yet is no guess to tell", () => {
  const now = at("2026-12-01T02:05"), rows = hours(at("2026-10-01T00:00", "+02:00"), at("2026-12-01T01:00"), () => [10, 10]);
  assert.equal(monthOf(rows, setupOf(), now, {}).estimatedShare, 0);
});

test("a home that sells loses nothing of a silent meter's energy", () => {
  // Every night 14 bought, every noon 14 sold; silent for two days, then all at once.
  const now = at("2026-12-11T00:00"), rows = [];
  for (let t = at("2026-10-01T00:00", "+02:00"); t < now; t += HOUR) { const h = localOf(t, TZ).hour; rows.push({ t, bought: h === 0 ? 14 : 0, sold: h === 12 ? 14 : 0 }); }
  const back = at("2026-12-07T00:00"), gone = rows.filter((r) => r.t <= at("2026-12-04T23:00") || r.t > back);
  const m = monthOf([...gone, { t: back, bought: 42, sold: 28 }].sort((a, b) => a.t - b.t), setupOf(), now, {}), whole = monthOf(rows, setupOf(), now, {});
  near(m.costs[1].soFar, whole.costs[1].soFar, 0.01); near(m.costs[1].atEnd, whole.costs[1].atEnd, 0.01);
  assert.ok(m.estimatedShare > 0.25);
});

const SELLS = (more) => ({ mode: "net_metering", factor: 0.8, period_months: 1, ...more });
test("a bill older than the first reading gives no verdict, and says so", () => {
  const store = { as_of: "2026-06-30", lots: [{ month: "2026-06", kwh: 2000 }] }, now = at("2026-12-20T00:00"), rows = hours(at("2026-11-01T00:00"), now, () => [10, 10]);
  const setup = setupOf({ selling: SELLS({ store }) }), m = monthOf(rows, setup, now, {}), y = yearOf(rows, setup, now);
  assert.deepEqual([m.billOld, m.verdict, m.gap, m.costs[0].atEnd, y.billOld, y.verdict, y.change], [true, null, null, null, true, null, null]);
  near(m.energy, 23 * 20);
  const fine = monthOf(rows, setupOf({ selling: SELLS({ store: { as_of: "2026-10-31", lots: [] } }) }), now, {});
  assert.deepEqual([fine.billOld, fine.verdict != null], [false, true]);
});

test("readings from before the first price still fill the store", () => {
  const rates = (t) => ({ ...t, rates: t.rates.map((r) => ({ ...r, from: "2026-11-15" })) }), now = at("2026-12-20T00:00");
  const m = monthOf(hours(at("2026-10-01T00:00", "+02:00"), now, () => [10, 10]), setupOf({ selling: SELLS(), list: [rates(TWO), rates(ONE)] }), now, {});
  assert.ok(m.costs[0].atEnd > 0); assert.ok(m.verdict);
});

test("a month mostly estimated is not whole, and the year tells the share", () => {
  const now = at("2027-01-10T12:00"), all = hours(at("2025-12-31T00:00"), now, () => [10, 5]), from = at("2026-07-06T00:00", "+02:00"), to = at("2026-07-27T00:00", "+02:00");
  const y = yearOf([...all.filter((r) => r.t < from), { t: to, bought: 225, sold: 0 }, ...all.filter((r) => r.t > to)], setupOf(), now);
  assert.deepEqual([y.whole, y.change, y.months.find((m) => m.month === "2026-07").whole], [11, null, false]);
  assert.ok(y.estimatedShare > 0.04 && y.estimatedShare < 0.08);
  assert.equal(year(at("2025-12-31T00:00")).estimatedShare, 0);
});

test("a day of the month says what it bears and what is over", () => {
  const rows = hours(at("2026-12-01T00:00"), at("2026-12-10T00:00"), (l) => (l.date === "2026-12-07" ? [20, 10] : [2, 10]));
  const m = monthOf(rows, setupOf(), at("2026-12-10T00:00"), {}), day = (date) => m.days.find((d) => d.date === date);
  const bears = (10 * 0.35 - 20 / 31) / 0.25;
  near(day("2026-12-07").limit, bears); near(day("2026-12-07").over, 20 - bears); assert.equal(day("2026-12-08").over, 0);
  assert.deepEqual([day("2026-12-06").limit, day("2026-12-06").over], [null, 0]);
});

test("a running day whose rest nobody forecasts has no limit", () => {
  const now = at("2026-12-07T13:00"), m = monthOf(hours(at("2026-12-04T00:00"), now, () => [20, 10]), setupOf(), now, {});
  assert.deepEqual([m.ready, m.days.at(-1).date, m.days.at(-1).limit], [false, "2026-12-07", null]);
});

test("what is over in the month is what has to move", () => {
  near(ahead(310, 190).over, 51.67, 0.1); assert.equal(ahead(150, 350).over, 0); assert.equal(ahead(100, 400, setupOf({ current: "one" })).over, null);
});

test("the limit of the share is that of the cheapest tariff of one price, also where one with zones is cheaper still", () => {
  const cheaper = { ...TWO, id: "x", rates: [rate({ dear: 0.5, cheap: 0.5 }, 0)] }, m = ahead(310, 190, setupOf({ list: [TWO, cheaper, ONE] }));
  assert.equal(m.best, "x"); near(m.threshold, 0.5167, 0.001); near(m.over, 51.67, 0.1);
});
