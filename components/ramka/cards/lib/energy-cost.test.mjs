import assert from "node:assert/strict";
import test from "node:test";
import { median, parsePriceUnit, priceSteps, prorate, rangeCost, runNet } from "./energy-cost.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const H = 3_600_000;

test("parsePriceUnit reads currency and scale to currency per kWh", () => {
  assert.deepEqual(parsePriceUnit("CHF/kWh", "EUR"), { currency: "CHF", factor: 1 });
  assert.deepEqual(parsePriceUnit("EUR/MWh", "EUR"), { currency: "EUR", factor: 0.001 });
  assert.deepEqual(parsePriceUnit("Rp./kWh", "CHF"), { currency: "CHF", factor: 0.01 });
  assert.deepEqual(parsePriceUnit("ct/kWh", "EUR"), { currency: "EUR", factor: 0.01 });
  assert.deepEqual(parsePriceUnit("CHF/Wh", "CHF"), { currency: "CHF", factor: 1000 });
  assert.equal(parsePriceUnit("€/kWh", "EUR"), null);
  assert.equal(parsePriceUnit("EUR", "EUR"), null);
  assert.equal(parsePriceUnit("EUR/kW", "EUR"), null);
});

test("priceSteps turns history rows into a step function", () => {
  const steps = priceSteps(
    [{ t: 100, s: "0.27" }, { t: 200, s: "unavailable" }, { t: 300, s: "" }, { t: 400, s: "34" }],
    50,
    0.01,
  );
  assert.equal(steps.length, 5);
  assert.deepEqual(steps[0], { from: 50, to: 100, price: null });
  near(steps[1].price, 0.0027);
  assert.equal(steps[2].price, null);
  assert.equal(steps[3].price, null);
  assert.equal(steps[4].to, Infinity);
  near(steps[4].price, 0.34);
  assert.equal(steps[1].to, steps[2].from);
});

test("priceSteps with no rows is one unpriced step", () => {
  assert.deepEqual(priceSteps([], 5, 1), [{ from: 5, to: Infinity, price: null }]);
});

test("rangeCost prices each bucket at the step in force at its start", () => {
  const steps = [
    { from: 0, to: 6 * H, price: 0.27 },
    { from: 6 * H, to: Infinity, price: 0.34 },
  ];
  const r = rangeCost([{ start: 5 * H, change: 0.5 }, { start: 6 * H, change: 0.5 }], steps);
  near(r.kwh, 1);
  near(r.cost, 0.305);
  near(r.unpricedKwh, 0);
});

test("rangeCost leaves unavailable price buckets unpriced", () => {
  const steps = [
    { from: 0, to: 1 * H, price: null },
    { from: 1 * H, to: Infinity, price: 0.2 },
  ];
  const r = rangeCost([{ start: 0, change: 0.4 }, { start: 1 * H, change: 1 }], steps);
  near(r.kwh, 1.4);
  near(r.cost, 0.2);
  near(r.unpricedKwh, 0.4);
});

test("rangeCost has no cost when no step has a price", () => {
  const b = [{ start: 0, change: 1 }];
  assert.equal(rangeCost(b, []).cost, null);
  assert.equal(rangeCost(b, [{ from: 0, to: Infinity, price: null }]).cost, null);
  near(rangeCost(b, []).unpricedKwh, 1);
});

test("negative bucket change counts as zero", () => {
  const r = rangeCost(
    [{ start: 0, change: -0.3 }, { start: 1, change: 0.5 }],
    [{ from: 0, to: Infinity, price: 0.2 }],
  );
  near(r.kwh, 0.5);
  near(r.cost, 0.1);
});

test("prorate cuts end buckets by time share", () => {
  const MIN = 60_000;
  const out = prorate([{ start: 0, change: 0.06 }], 3 * MIN, 10 * MIN, 5 * MIN);
  assert.equal(out.length, 1);
  near(out[0].change, 0.024);
  const both = prorate(
    [{ start: 0, change: 0.06 }, { start: 5 * MIN, change: 0.1 }, { start: 10 * MIN, change: 0.05 }],
    3 * MIN,
    7 * MIN,
    5 * MIN,
  );
  assert.deepEqual(both.map((b) => b.start), [0, 5 * MIN]);
  near(both[0].change, 0.024);
  near(both[1].change, 0.04);
});

test("median", () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
});

test("runNet subtracts the mean of before and after", () => {
  const r = runNet({ grossKwh: 0.3, hours: 1.5, before: 60, after: 40 });
  near(r.kwh, 0.225);
  assert.equal(r.kind, "net");
});

test("runNet is provisional without an after baseline", () => {
  const r = runNet({ grossKwh: 0.3, hours: 1.5, before: 60, after: null });
  near(r.kwh, 0.21);
  assert.equal(r.kind, "provisional");
});

test("runNet falls back to gross without a baseline or when net is not positive", () => {
  const big = runNet({ grossKwh: 0.3, hours: 1.5, before: 300, after: 300 });
  assert.deepEqual(big, { kwh: 0.3, kind: "gross" });
  const none = runNet({ grossKwh: 0.3, hours: 1.5, before: null, after: 50 });
  assert.deepEqual(none, { kwh: 0.3, kind: "gross" });
});

test("runNet replaces an implausible result with the estimate", () => {
  const estimate = { start_kwh: 0.025, per_hour_kwh: 0.12 };
  const r = runNet({ grossKwh: 0.3, hours: 1.5, before: 0, after: 0, estimate });
  near(r.kwh, 0.205);
  assert.equal(r.kind, "estimate");
  const ok = runNet({ grossKwh: 0.3, hours: 1.5, before: 0, after: 0, estimate: { ...estimate, tolerance: 0.6 } });
  near(ok.kwh, 0.3);
  assert.equal(ok.kind, "net");
});
