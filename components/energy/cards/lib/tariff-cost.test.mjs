import { test } from "node:test";
import assert from "node:assert/strict";
import { costOf, netted, spreadGaps } from "./tariff-cost.js";

const HOUR = 3600e3, near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const setup = { timeZone: "Europe/Warsaw", clock: "wall", holidays: {} };
const at = (text) => Date.parse(`${text}:00+01:00`);
const row = (t, bought, sold = 0) => ({ t, bought, sold });
const rate = (price, fixed, more = {}) => ({ from: "2026-01-01", until: "2026-12-31", price, fixed, ...more });
const zoned = (...rates) => ({ id: "two", zones: [{ id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }], rates });
const flat = (...rates) => ({ id: "one", zones: [{ id: "all" }], rates });
const TWO = zoned(rate({ dear: 1.2, cheap: 0.6 }, 30)), ONE = flat(rate({ all: 0.95 }, 10));
const month = (n = 31) => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, inMonth: 31 }));
// Monday 7 December 2026: noon is dear, midnight cheap.
const DEAR = at("2026-12-07T12:00"), CHEAP = at("2026-12-07T00:00");

test("a month costs its energy by zone and the fixed fee", () => {
  const rows = [row(CHEAP, 190), row(DEAR, 310)];
  const two = costOf(rows, TWO, setup, { days: month() }), one = costOf(rows, ONE, setup, { days: month() });
  near(two.total, 516); near(one.total, 485);
  assert.deepEqual([two.energy, one.energy], [{ dear: 310, cheap: 190 }, { all: 500 }]);
  assert.equal(two.expired, null);
});

test("the fixed fee is by days", () => {
  near(costOf([], TWO, setup, { days: month(10) }).fixed, 30 * 10 / 31, 1e-9);
});

test("a price that changes within the month holds from its day, or one day's price for all", () => {
  const tariff = flat(rate({ all: 1 }, 31, { until: "2026-12-15" }), rate({ all: 2 }, 62, { from: "2026-12-16" }));
  const rows = [row(at("2026-12-15T23:00"), 1), row(at("2026-12-16T00:00"), 1)];
  const own = costOf(rows, tariff, setup, { days: month() });
  near(own.total, 3 + 15 * 1 + 16 * 2);
  near(costOf(rows, tariff, setup, { days: month(), asOf: "2026-12-20" }).total, 4 + 62);
});

test("a price after its last day is used and said to have expired", () => {
  const c = costOf([row(at("2027-01-04T12:00"), 10)], ONE, setup, { days: [] });
  near(c.total, 9.5); assert.equal(c.expired, "2026-12-31");
});

test("an hour before the first price has no cost", () => {
  assert.equal(costOf([row(at("2025-12-31T12:00"), 1)], ONE, setup, { days: [] }), null);
  assert.equal(costOf([], ONE, setup, { days: [{ date: "2025-12-31", inMonth: 31 }] }), null);
});

test("what a silent meter counted at once is spread over the hours it was silent", () => {
  const rows = spreadGaps([row(CHEAP + HOUR, 1), row(CHEAP + 5 * HOUR, 4, 8)]);
  assert.deepEqual(rows.map((r) => [(r.t - CHEAP) / HOUR, r.bought, r.sold, !!r.estimated]), [[1, 1, 0, false], [2, 1, 2, true], [3, 1, 2, true], [4, 1, 2, true], [5, 1, 2, true]]);
  near(costOf(rows, ONE, setup, { days: [] }).estimatedShare, 0.8, 1e-9);
});

test("without energy no share is estimated", () => {
  assert.equal(costOf([], ONE, setup, { days: [] }).estimatedShare, 0);
});

// An even spread says nothing of the hour: the night's purchases would vanish in the noon's sales.
test("within an hour bought and sold are set against each other, but not where they are only estimated", () => {
  assert.deepEqual(netted([row(0, 1.5, 2), row(HOUR, 2, 0.5), { ...row(2 * HOUR, 1, 1), estimated: true }]),
    [row(0, 0, 0.5), row(HOUR, 1.5, 0), { ...row(2 * HOUR, 1, 1), estimated: true }]);
});
