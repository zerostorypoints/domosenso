import { test } from "node:test";
import assert from "node:assert/strict";
import { localOf } from "./tariff.js";
import { limitOf, periodOf, spanOf } from "./tariff-period.js";

const HOUR = 3600e3, TZ = "Europe/Warsaw", near = (a, b, by = 1e-6) => assert.ok(a != null && Math.abs(a - b) <= by, `${a} is not ${b}`);
const at = (text, offset = "+01:00") => Date.parse(`${text}:00${offset}`);
const rate = (price, fixed, more) => ({ from: "2025-01-01", until: "2027-12-31", price, fixed, ...more });
// Four dear hours a working day; a day of a month of 31 days bears 1.00 of the fixed fee.
const TWO = { id: "two", name: "Two", zones: [{ id: "dear", days: ["working"], hours: [[6, 10]] }, { id: "cheap" }], rates: [rate({ dear: 1, cheap: 0.5 }, 31)] };
const one = (price, fixed = 0, id = "one") => ({ id, name: id, zones: [{ id: "all" }], rates: [rate({ all: price }, fixed)] });
const setupOf = (more) => ({ timeZone: TZ, clock: "wall", holidays: {}, current: "two", selling: { mode: "none" }, list: [TWO, one(0.8)], currency: "PLN", ...more });
// The hours of a day: `dear` from 6 on, one number or one for each hour, and `cheap` at midnight.
function day(date, { cheap = 0, dear = 0 }) {
  const by = [].concat(dear), rows = [];
  for (let t = at(`${date}T00:00`) - 2 * HOUR; t < at(`${date}T00:00`) + 27 * HOUR; t += HOUR) {
    const l = localOf(t, TZ);
    if (l.date === date) rows.push({ t, bought: l.hour === 0 ? cheap : by[l.hour - 6] ?? 0, sold: 0 });
  }
  return rows;
}
const MONDAY = "2026-12-28", limit = (setup, kwh, date = MONDAY) => limitOf(setup, date, day(date, kwh));

test("the dear kWh a day bears", () => near(limit(setupOf(), { cheap: 10, dear: 3 }), 10)); // (10·0.30 − 1.00) / 0.20
test("too little cheap energy bears none", () => near(limit(setupOf(), { cheap: 2, dear: 3 }), 0));
test("a day without a dear hour has no limit", () => assert.equal(limit(setupOf(), { cheap: 10 }, "2026-12-27"), null));
test("the cheapest tariff of one price decides", () => near(limit(setupOf({ list: [TWO, one(0.8), one(0.7, 0, "low")] }), { cheap: 10, dear: 3 }), 10 / 3)); // (10·0.20 − 1.00) / 0.30
test("the fixed fee of a day goes by its own month", () => near(limitOf(setupOf(), "2026-11-30", day("2026-11-30", { cheap: 10, dear: 3 })), (3 - 31 / 30) / 0.2));
test("no limit without a tariff of one price, with one at present, under net metering, or where a dear hour is no dearer", () => {
  const all = [{ list: [TWO] }, { current: "one" }, { selling: { mode: "net_metering", factor: 0.8 } }, { list: [TWO, one(1.1)] }];
  for (const more of all) assert.equal(limit(setupOf(more), { cheap: 10, dear: 3 }), null, JSON.stringify(more));
});

// Hours from one day to before another, by of(date): {cheap, dear}.
function hours(from, to, of) {
  const rows = [];
  for (let t = Date.parse(`${from}T12:00:00Z`); t < Date.parse(`${to}T12:00:00Z`); t += 24 * HOUR) { const date = new Date(t).toISOString().slice(0, 10); rows.push(...day(date, of(date))); }
  return rows.filter((r, i) => i === 0 || r.t > rows[i - 1].t);
}
const LATER = at("2027-02-01T00:30"), some = (d) => ({ cheap: 10, dear: d === MONDAY ? [3, 1, 1, 1] : 2 });
const period = (view, date, { rows = hours("2026-12-01", "2027-01-20", some), setup = setupOf(), now = LATER, sources = null } = {}) => periodOf(rows, setup, now, {}, { ...spanOf(view, date), sources });

test("a week is Monday to Sunday", () => {
  assert.deepEqual(["2026-12-28", "2026-12-31", "2027-01-03"].map((d) => spanOf("week", d)), Array(3).fill({ from: "2026-12-28", to: "2027-01-03" }));
  assert.deepEqual(spanOf("day", MONDAY), { from: MONDAY, to: MONDAY });
});

test("an hour's limit is the day's, evenly over its dear hours", () => {
  const p = period("day", MONDAY), [d] = p.days; // 10 / 4 = 2.5
  near(d.limit, 10); assert.deepEqual([d.dear, d.rest, d.over, d.hours.length], [6, 10, 0, 24]);
  near(d.hours[6].over, 0.5); assert.deepEqual([d.hours[6].dear, d.hours[7].over, d.hours[0].dear, d.hours[0].over], [true, 0, false, 0]);
});

test("a day's costs, difference and verdict", () => {
  const p = period("day", MONDAY); // 6·1 + 10·0.5 + 1 = 12; 16·0.8 = 12.8
  near(p.costs[0].total, 12); near(p.costs[1].total, 12.8); near(p.gap, -0.8); near(p.days[0].gap, -0.8);
  assert.deepEqual([p.verdict, p.best, p.one, p.over], ["pays", "one", "one", 0]); near(p.share, 6 / 16);
});

test("over the limit the kWh to move are said, and moved they make both equal", () => {
  const rows = day(MONDAY, { cheap: 5, dear: 5 }), p = period("day", MONDAY, { rows });
  assert.equal(p.verdict, "loses");
  const dear = 5 - p.over, cheap = 5 + p.over;
  near(dear * 1 + cheap * 0.5 + 1, 10 * 0.8);
});

test("a day's difference below 1 % is none", () => {
  const gap = (dear) => period("day", MONDAY, { rows: day(MONDAY, { cheap: 10, dear }) });
  assert.deepEqual([gap(9.6).verdict, gap(8.5).verdict], ["same", "pays"]); // 0.08 of 15.6, 0.3 of 14.5
});

test("a week over New Year takes each day's own month, and adds up", () => {
  const w = period("week", MONDAY), sum = w.days.reduce((s, d) => s + period("day", d.date).costs[0].total, 0);
  assert.equal(w.days.length, 7); near(w.costs[0].total, sum);
  const leap = [{ ...TWO, rates: [rate({ dear: 1, cheap: 0.5 }, 31, { until: "2026-12-31" }), rate({ dear: 2, cheap: 1 }, 31, { from: "2027-01-01" })] }, one(0.8)];
  near(period("week", MONDAY, { setup: setupOf({ list: leap }) }).costs[0].total, sum + w.days.slice(4).reduce((s, d) => s + d.dear + d.rest * 0.5, 0));
});

test("a running day is filled with the forecast, and says so", () => {
  const now = at("2026-12-28T07:10"), p = period("day", MONDAY, { rows: hours("2026-12-01", "2026-12-28", () => ({ cheap: 10, dear: 2 })).concat(day(MONDAY, { cheap: 10, dear: 2 }).filter((r) => r.t < at("2026-12-28T07:00"))), now });
  assert.deepEqual([p.ahead, p.days[0].ahead, p.days[0].hours.length, p.days[0].hours[6].ahead, p.days[0].hours[7].ahead], [true, true, 24, false, true]);
  assert.ok(p.days[0].limit > 0 && p.verdict);
});

test("a running day without a forecast has its hours, no limit and no verdict", () => {
  const now = at("2026-12-28T07:10"), p = period("day", MONDAY, { rows: day(MONDAY, { cheap: 10, dear: 2 }).filter((r) => r.t < at("2026-12-28T07:00")), now });
  assert.deepEqual([p.verdict, p.gap, p.days[0].limit, p.days[0].gap, p.days[0].hours.length, p.threshold, p.over, p.soFar], [null, null, null, null, 7, null, null, true]);
  near(p.costs[0].total, 5 + 2 + 1); near(p.share, 2 / 12); assert.equal(p.one, "one");
});

test("a running week without a forecast compares its whole days only", () => {
  const now = at("2026-12-30T07:10"), rows = hours("2026-12-28", "2026-12-31", some).filter((r) => r.t < at("2026-12-30T07:00")), p = period("week", MONDAY, { rows, now });
  near(p.costs[0].total, period("day", MONDAY).costs[0].total + period("day", "2026-12-29").costs[0].total);
  assert.deepEqual([p.days.length, p.ahead, p.to, p.soFar], [3, false, "2026-12-29", false]);
});

test("a day gone by whose last hours are missing gets no verdict yet, and its week leaves it out", () => {
  const now = at("2026-12-29T10:20"), rows = hours("2026-12-28", "2026-12-29", some).filter((r) => r.t < at("2026-12-28T09:00")), p = period("day", MONDAY, { rows, now });
  assert.deepEqual([p.verdict, p.soFar, p.days[0].limit, p.days[0].hours.length], [null, true, null, 9]);
  const week = periodOf(hours("2026-12-21", "2026-12-28", some).filter((r) => r.t < at("2026-12-27T09:00")), setupOf(), now, {}, spanOf("week", "2026-12-27"));
  assert.deepEqual([week.to, week.soFar, week.days.at(-1).gap], ["2026-12-26", false, null]); assert.ok(week.verdict);
});

test("the sources of an hour, and an hour nobody read", () => {
  const six = at("2026-12-28T06:00"), sources = new Map([[six, { solar: 0.4, battery: 0.2, grid: 3 }]]), h = period("day", MONDAY, { sources }).days[0].hours;
  assert.deepEqual([h[6].solar, h[6].battery, h[6].known, h[7].solar, h[7].known], [0.4, 0.2, true, 0, false]);
  assert.ok(period("day", MONDAY).days[0].hours.every((x) => x.known && x.solar === 0));
});

test("days of 23 and of 25 hours", () => {
  const of = (date) => { const rows = []; for (let t = Date.parse(`${date}T00:00:00Z`) - 12 * HOUR; t < Date.parse(`${date}T00:00:00Z`) + 36 * HOUR; t += HOUR) rows.push({ t, bought: 1, sold: 0 }); return period("day", date, { rows }).days[0]; };
  assert.deepEqual([of("2026-03-29"), of("2026-10-25")].map((d) => [d.hours.length, d.rest]), [[23, 23], [25, 25]]);
});

test("net metering has costs and a share, and no limit", () => {
  const p = period("day", MONDAY, { setup: setupOf({ selling: { mode: "net_metering", factor: 0.8, period_months: 1 } }) });
  assert.ok(p.costs.every((c) => c.total > 0) && p.share > 0);
  assert.deepEqual([p.days[0].limit, p.days[0].gap, p.threshold, p.over], [null, null, null, null]);
});

test("a time without readings", () => assert.deepEqual([period("day", "2025-05-05").days, period("day", "2025-05-05").verdict, period("day", "2025-05-05").energy], [[], null, 0]));
