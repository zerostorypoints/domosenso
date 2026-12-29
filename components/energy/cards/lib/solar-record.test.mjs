import { test } from "node:test";
import assert from "node:assert/strict";
import { byHour, compare, dayRecord, daysOf, hourRecord, MADE, periodsOf, TOLD, weekOf } from "./solar-record.js";

const d = (y, m, day, h = 0) => new Date(y, m - 1, day, h).getTime();
const rec = (t, made, told = null) => ({ t, made, told });

test("weeks are the calendar's, over a new year and a change of the clock", () => {
  const number = (...a) => weekOf(d(...a)).number;
  assert.deepEqual([number(2026, 12, 27), number(2026, 12, 28), number(2027, 1, 3), number(2027, 1, 4), number(2024, 12, 30), number(2026, 3, 29), number(2026, 3, 30)], [52, 53, 53, 1, 1, 13, 14]);
  assert.equal(weekOf(d(2026, 10, 25)).monday, d(2026, 10, 19));
  const [week] = periodsOf("week", daysOf([rec(d(2026, 10, 25), 2)], [], d(2026, 11, 10)), d(2026, 11, 10));
  assert.deepEqual([week.days.length, week.last, week.kwh], [7, d(2026, 10, 25), 2]);
});

test("a forecast kept as 0 is none, and only days with both are compared", () => {
  const days = daysOf([rec(d(2026, 12, 25), 1, 0), rec(d(2026, 12, 26), 2, 4), rec(d(2026, 12, 27), 1)], [], d(2026, 12, 28, 9));
  assert.deepEqual(days.map((x) => x.told), [null, 4, null]);
  const c = compare(days);
  assert.deepEqual([c.made, c.told, c.first.date, c.whole], [2, 4, d(2026, 12, 26), false]);
  assert.equal(compare([days[0]]), null);
});

test("the running week adds the forecast only when it reaches its end", () => {
  const now = d(2026, 12, 29, 9), ahead = (n) => Array.from({ length: n }, (_, i) => ({ date: d(2026, 12, 29 + i), kwh: 2, left: 2 }));
  const last = (n) => periodsOf("week", daysOf([rec(d(2026, 12, 28), 1)], ahead(n), now, { made: 0.5 }), now).at(-1);
  assert.deepEqual([last(6).kind, last(6).kwh], ["ahead", 13]);
  assert.deepEqual([last(3).kind, last(3).kwh], ["so_far", 1.5]);
});

test("the hour that comes twice adds up", () => {
  const first = d(2026, 10, 25, 1) + 3600e3, rows = byHour([rec(first, 1), rec(first + 3600e3, 1)]);
  assert.equal(rows.reduce((s, r) => s + (r.made ?? 0), 0), 2);
});

test("the running week and month are always there, and one the read cuts is left out", () => {
  const sunday = d(2026, 6, 14, 22), next = [{ date: d(2026, 6, 15), kwh: 2, left: 2 }];
  const [week, ...more] = periodsOf("week", daysOf([], next, sunday), sunday);
  assert.deepEqual([week.date, week.known, more.length], [d(2026, 6, 8), false, 0]);
  const now = d(2026, 12, 29, 9), rows = Array.from({ length: 400 }, (_, i) => rec(d(2026, 12, 29 - 400 + i), 1)), days = daysOf(rows, [], now);
  assert.deepEqual([periodsOf("month", days, now)[0].date, periodsOf("month", days, now)[0].kwh], [d(2025, 12, 1), 31]);
  assert.ok(periodsOf("week", days, now).slice(0, -1).every((p) => p.kwh === 7));
});

test("a running week the forecast does not reach the end of is unknown without a counter", () => {
  const now = d(2026, 6, 17, 9), ahead = [17, 18].map((n) => ({ date: d(2026, 6, n), kwh: 2, left: 2 }));
  for (const level of ["week", "month"]) assert.deepEqual(periodsOf(level, daysOf([], ahead, now), now).map((p) => [p.kind, p.known]), [["so_far", false]]);
});

test("only the day the forecast's counter came loses its part, not the oldest day read", async () => {
  const now = d(2026, 12, 29, 9), told = async (from) => {
    const rows = [0, 1].map((n) => ({ start: from + n * 24 * 3600e3, change: 3 }));
    return (await dayRecord({ states: { [MADE]: {} }, callWS: async () => ({ [MADE]: rows, [TOLD]: rows }) }, now)).map((r) => r.told);
  };
  assert.deepEqual(await told(d(2026, 12, 20)), [null, 3]);
  assert.deepEqual(await told(new Date(2026, 11, 29 - 400).getTime()), [3, 3]);
});

test("an hour missing for good is not asked for again and again", async () => {
  let calls = 0;
  const hass = { states: { [MADE]: {} }, callWS: async () => { calls += 1; return {}; } }, today = d(2026, 6, 15);
  for (const s of [0, 60, 120]) await hourRecord(hass, today, d(2026, 6, 15, 11) + 20 * 60e3 + s * 1000);
  assert.equal(calls, 1);
  for (const s of [0, 60]) await hourRecord(hass, today, d(2026, 6, 15, 12) + (30 + s) * 1000);
  assert.equal(calls, 3);
});
