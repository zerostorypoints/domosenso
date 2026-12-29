import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOf, localOf, rateAt, zoneOf } from "./tariff.js";

const ZONE = "Europe/Warsaw", HOUR = 3600e3;
// Hours are named in the home's own time, wherever the test runs: summer time by hand.
const at = (text, offset = "+01:00") => Date.parse(`${text}:00${offset}`);
const setup = { timeZone: ZONE, clock: "wall", holidays: { dates: ["01-01", "12-25"], easter_days: [1, 60] } };
const two = { id: "two", zones: [{ id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }] };
const zone = (text, offset, more = {}, tariff = two) => zoneOf(tariff, at(text, offset), { ...setup, ...more });

test("a working day is dear from its first to before its last hour", () => {
  assert.deepEqual(["05:00", "06:00", "20:00", "21:00"].map((h) => zone(`2026-12-28T${h}`)), ["cheap", "dear", "dear", "cheap"]);
});

test("weekends and holidays are cheap, also those that move with Easter", () => {
  assert.equal(zone("2027-01-02T12:00"), "cheap");
  assert.equal(zone("2027-01-01T12:00"), "cheap");
  assert.equal(zone("2027-03-29T12:00", "+02:00"), "cheap");
  assert.equal(zone("2027-05-27T12:00", "+02:00"), "cheap");
  assert.equal(zone("2027-05-26T12:00", "+02:00"), "dear");
});

test("a holiday on a Sunday is a holiday, and a Saturday is its own kind", () => {
  const kind = (text) => kindOf(localOf(at(text), ZONE), setup.holidays);
  assert.deepEqual(["2027-12-25T12:00", "2027-01-03T12:00", "2027-01-02T12:00", "2027-01-04T12:00"].map(kind), ["holiday", "sunday", "saturday", "working"]);
});

test("a meter that stays on winter time has its zones an hour later in summer", () => {
  assert.equal(zone("2026-07-01T06:00", "+02:00", { clock: "winter" }), "cheap");
  assert.equal(zone("2026-07-01T21:00", "+02:00", { clock: "winter" }), "dear");
  assert.equal(zone("2026-12-28T06:00", "+01:00", { clock: "winter" }), "dear");
});

test("winter time is the standard time of a home south of the equator too", () => {
  assert.equal(localOf(Date.parse("2026-07-01T00:00:00Z"), "Australia/Sydney", "winter").hour, 10);
  assert.equal(localOf(Date.parse("2026-01-01T00:00:00Z"), "Australia/Sydney", "winter").hour, 10);
});

test("two blocks and months", () => {
  const blocks = { zones: [{ id: "dear", hours: [[6, 13], [15, 22]] }, { id: "cheap" }] };
  assert.deepEqual(["12:00", "13:00", "14:00", "15:00"].map((h) => zone(`2026-12-28T${h}`, "+01:00", {}, blocks)), ["dear", "cheap", "cheap", "dear"]);
  const summer = { zones: [{ id: "summer", months: [4, 5, 6, 7, 8, 9] }, { id: "rest" }] };
  assert.deepEqual([zone("2027-03-15T12:00", "+01:00", {}, summer), zone("2027-04-15T12:00", "+02:00", {}, summer)], ["rest", "summer"]);
});

test("a day has 23 hours in spring and 25 in autumn, each with a place", () => {
  const hours = (from, to) => { const out = []; for (let t = from; t < to; t += HOUR) out.push(localOf(t, ZONE)); return out; };
  const spring = hours(at("2027-03-28T00:00"), at("2027-03-29T00:00", "+02:00"));
  assert.equal(spring.length, 23);
  assert.ok(spring.every((l) => l.date === "2027-03-28") && !spring.some((l) => l.hour === 2));
  const autumn = hours(at("2026-10-25T00:00", "+02:00"), at("2026-10-26T00:00"));
  assert.equal(autumn.length, 25);
  assert.equal(autumn.filter((l) => l.hour === 2).length, 2);
});

test("the home's time counts, not the viewer's", () => {
  const before = process.env.TZ;
  try { process.env.TZ = "America/New_York"; assert.deepEqual(localOf(at("2026-12-28T00:00"), ZONE), { date: "2026-12-28", month: 12, hour: 0, weekday: 1 }); }
  finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});

test("a rate holds to the end of its last day, then the last one stands as expired", () => {
  const tariff = { rates: [{ from: "2026-02-01", until: "2026-06-30", fixed: 1 }, { from: "2026-07-01", until: "2026-12-31", fixed: 2 }] };
  const seen = (d) => { const r = rateAt(tariff, d); return r && [r.rate.fixed, r.expired]; };
  assert.deepEqual(["2026-01-31", "2026-06-30", "2026-07-01", "2026-12-31", "2027-01-01"].map(seen), [null, [1, false], [2, false], [2, false], [2, true]]);
});

test("a hole between two rates is bridged by the older one, said as expired", () => {
  const tariff = { rates: [{ from: "2026-01-01", until: "2026-03-31", fixed: 1 }, { from: "2026-05-01", until: "2026-12-31", fixed: 2 }] };
  assert.deepEqual([rateAt(tariff, "2026-04-15").rate.fixed, rateAt(tariff, "2026-04-15").expired], [1, true]);
});
