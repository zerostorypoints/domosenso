import { test } from "node:test";
import assert from "node:assert/strict";
import { localOf } from "./tariff.js";
import { outlook } from "./outlook.js";

const HOUR = 3600e3, near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const setup = { timeZone: "Europe/Warsaw", clock: "wall", holidays: { dates: ["11-11"] } };
const at = (text, offset = "+01:00") => Date.parse(`${text}:00${offset}`);
const sum = (rows) => rows.reduce((s, r) => s + r.bought, 0);
// Every hour of the days before `now`; of(local) says what a day used, all of it at noon.
function history(now, from, of) {
  const rows = [];
  for (let t = from; t < now; t += HOUR) { const l = localOf(t, "Europe/Warsaw"); rows.push({ t, bought: l.hour === 12 ? of(l) : 0, sold: 0 }); }
  return rows;
}
const byKind = (l) => (l.weekday > 5 || l.date === "2026-11-11" ? 20 : 10);
const NOW = at("2026-11-19T00:00"), FROM = at("2026-10-01T00:00", "+02:00");

test("the rest of the month is as the days of its kind were", () => {
  const o = outlook(history(NOW, FROM, byKind), setup, NOW, {});
  near(sum(o.rows), 8 * 10 + 4 * 20);
  assert.deepEqual([o.ready, o.early, o.rows.length], [true, false, 12 * 24]);
  assert.equal(o.rows[0].t, NOW);
});

test("the last five days of the kind count, never today", () => {
  const now = at("2026-11-19T18:00");
  // Thu 12, Fri 13, Mon 16, Tue 17, Wed 18 are the last five; the 10th used far more, and today too.
  const rows = history(now, FROM, (l) => ({ "2026-11-12": 1, "2026-11-13": 2, "2026-11-16": 3, "2026-11-17": 4, "2026-11-18": 5, "2026-11-19": 900 })[l.date] ?? 100);
  const friday = outlook(rows, setup, now, {}).rows.filter((r) => localOf(r.t, setup.timeZone).date === "2026-11-20");
  near(sum(friday), 3);
});

test("no day older than six weeks", () => {
  const rows = history(NOW, at("2026-09-01T00:00", "+02:00"), byKind).filter((r) => r.t < at("2026-10-07T00:00", "+02:00"));
  const o = outlook(rows, setup, NOW, {});
  assert.deepEqual([o.ready, o.rows], [false, []]);
});

test("a day with a forecast is as the days with the nearest one", () => {
  const kept = new Map([["2026-10-15", 6.1], ["2026-10-16", 5.9], ["2026-10-19", 6.2], ["2026-10-20", 5.8], ["2026-10-21", 6], ["2026-11-16", 20], ["2026-11-17", 20], ["2026-11-18", 20]]);
  const rows = history(NOW, FROM, (l) => (l.date.startsWith("2026-10") ? 1 : 50));
  const day = (d, solar) => sum(outlook(rows, setup, NOW, solar).rows.filter((r) => localOf(r.t, setup.timeZone).date === d));
  near(day("2026-11-20", { kept, ahead: new Map([["2026-11-20", 6]]) }), 1);
  near(day("2026-11-23", { kept, ahead: new Map([["2026-11-20", 6]]) }), 50);
  near(day("2026-11-20", { kept: new Map([["2026-10-15", 6], ["2026-10-16", 6]]), ahead: new Map([["2026-11-20", 6]]) }), (2 * 1 + 3 * 50) / 5);
});

test("without panels nothing changes", () => {
  const rows = history(NOW, FROM, byKind);
  assert.deepEqual(outlook(rows, setup, NOW, { kept: new Map(), ahead: new Map([["2026-11-20", 6]]) }), outlook(rows, setup, NOW, {}));
});

test("two working days are too few, and three with two free ones enough but early", () => {
  const o = (from) => outlook(history(at("2026-11-23T00:00"), at(from), byKind), setup, at("2026-11-23T00:00"), {});
  assert.deepEqual([o("2026-11-19T00:00").ready, o("2026-11-19T00:00").rows], [false, []]);
  assert.deepEqual([o("2026-11-18T00:00").ready, o("2026-11-18T00:00").early], [true, true]);
});

test("a day the meter did not see whole is not taken", () => {
  assert.equal(outlook(history(at("2026-11-23T00:00"), at("2026-11-18T09:00"), byKind), setup, at("2026-11-23T00:00"), {}).ready, false);
});

test("the running hour is there whole, and every hour of a day of 25", () => {
  const now = at("2026-10-25T00:20", "+02:00"), o = outlook(history(now, at("2026-09-01T00:00", "+02:00"), () => 24), setup, now, {});
  assert.equal(o.rows[0].t, at("2026-10-25T00:00", "+02:00"));
  assert.equal(o.rows.at(-1).t, at("2026-10-31T23:00"));
  assert.equal(o.rows.length, 25 + 6 * 24);
});

test("what is sold is forecast as well", () => {
  const rows = history(NOW, FROM, byKind).map((r) => ({ ...r, sold: r.bought / 2 }));
  near(outlook(rows, setup, NOW, {}).rows.reduce((s, r) => s + r.sold, 0), 80);
});

test("asked for a later day, the forecast goes past the month's end", () => {
  const TZ = "Europe/Warsaw", H = 3600e3, now = Date.parse("2026-12-29T10:00:00+01:00"), rows = [];
  for (let t = now - 30 * 24 * H; t < now; t += H) rows.push({ t, bought: 1, sold: 0 });
  const of = (more) => outlook(rows, { timeZone: TZ, holidays: {} }, now, more).rows.at(-1).t;
  assert.equal(of({}), Date.parse("2026-12-31T23:00:00+01:00"));
  assert.equal(of({ until: "2027-01-03" }), Date.parse("2027-01-03T23:00:00+01:00"));
});
