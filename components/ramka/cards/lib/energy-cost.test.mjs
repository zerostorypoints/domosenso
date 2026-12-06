import assert from "node:assert/strict";
import test from "node:test";
import {
  energyLine, formatCost, formatEnergy,
  loadRuns, median, meterForPower, meterRange, parsePriceUnit, priceSteps, prorate, rangeCost, readMeters,
  readPrice, runEnergy, runNet, runsEnergy, statisticsPeriod,
} from "./energy-cost.js";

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

test("priceSteps accepts numeric statistics means", () => {
  const steps = priceSteps([{ t: 0, s: 27 }, { t: H, s: NaN }], 0, 0.01);
  near(steps[0].price, 0.27);
  assert.equal(steps[1].price, null);
});

test("median reads string states", () => {
  assert.equal(median(["40", "unavailable", "", "60"]), 50);
});

test("rangeCost walks long sorted lists", () => {
  const Q = H / 4;
  const steps = Array.from({ length: 60 * 96 }, (_, i) => ({ from: i * Q, to: (i + 1) * Q, price: i % 2 ? 0.2 : 0.1 }));
  const buckets = Array.from({ length: 60 * 24 }, (_, i) => ({ start: i * H, change: 1 }));
  const r = rangeCost(buckets, steps);
  near(r.kwh, 1440);
  near(r.cost, 144);
  near(r.unpricedKwh, 0);
});

test("runNet estimate replaces an implausible gross or provisional result", () => {
  const estimate = { start_kwh: 0.025, per_hour_kwh: 0.12 };
  const gross = runNet({ grossKwh: 0.6, hours: 1.5, before: null, after: null, estimate });
  assert.deepEqual(gross.kind, "estimate");
  near(gross.kwh, 0.205);
  const provisional = runNet({ grossKwh: 0.6, hours: 1.5, before: 40, after: null, estimate });
  assert.equal(provisional.kind, "estimate");
  const grossOk = runNet({ grossKwh: 0.22, hours: 1.5, before: null, after: null, estimate });
  assert.deepEqual(grossOk, { kwh: 0.22, kind: "gross" });
  const provisionalOk = runNet({ grossKwh: 0.28, hours: 1.5, before: 40, after: null, estimate });
  assert.equal(provisionalOk.kind, "provisional");
  near(provisionalOk.kwh, 0.22);
});

// --- Home Assistant readers ---

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 1, 10, 0);

// A fake hass: handlers keyed on the websocket message type; every message is recorded.
function fakeHass(handlers, { states = {}, entities = {} } = {}) {
  const sent = [];
  return {
    sent,
    states,
    entities,
    connection: {},
    async callWS(msg) {
      sent.push(msg);
      const handler = handlers[msg.type];
      if (!handler) throw new Error(`unexpected ${msg.type}`);
      return handler(msg);
    },
  };
}

const PREFS = {
  energy_sources: [],
  device_consumption: [
    { stat_consumption: "sensor.desk_energy", name: "Desk" },
    { stat_consumption: "tibber:energy" },
  ],
};

test("readMeters keeps external statistics unlinked", async () => {
  const hass = fakeHass({ "energy/get_prefs": () => PREFS }, {
    entities: { "sensor.desk_energy": { device_id: "dev1" } },
  });
  const meters = await readMeters(hass, T0);
  assert.deepEqual(meters, [
    { stat: "sensor.desk_energy", name: "Desk", entity: "sensor.desk_energy", deviceId: "dev1", rate: null },
    { stat: "tibber:energy", name: "tibber:energy", entity: null, deviceId: null, rate: null },
  ]);
  await readMeters(hass, T0 + 59_000);
  assert.equal(hass.sent.length, 1, "cached for 60 s");
  await readMeters(hass, T0 + 61_000);
  assert.equal(hass.sent.length, 2);
});

test("readMeters tells a read error (null) from Energy not configured or without devices ([])", async () => {
  const broken = fakeHass({ "energy/get_prefs": () => { throw new Error("socket closed"); } });
  assert.equal(await readMeters(broken, T0), null);
  assert.equal(await readMeters(broken, T0 + 1), null);
  assert.equal(broken.sent.length, 2, "an error is not cached");
  const unset = fakeHass({ "energy/get_prefs": () => { throw { code: "not_found", message: "No prefs" }; } });
  assert.deepEqual(await readMeters(unset, T0), []);
  const empty = fakeHass({ "energy/get_prefs": () => ({ energy_sources: [], device_consumption: [] }) });
  assert.deepEqual(await readMeters(empty, T0), []);
});

test("readMeters carries the device's power statistic (stat_rate)", async () => {
  const hass = fakeHass({ "energy/get_prefs": () => ({ device_consumption: [
    { stat_consumption: "sensor.plug_ch1_energy", stat_rate: "sensor.plug_ch1_power" },
  ] }) }, { entities: { "sensor.plug_ch1_energy": { device_id: "plug" } } });
  assert.equal((await readMeters(hass, T0))[0].rate, "sensor.plug_ch1_power");
});

test("meterForPower prefers the meter whose stat_rate is the power entity", () => {
  const hass = fakeHass({}, {
    entities: { "sensor.ch1_power": { device_id: "plug" }, "sensor.ch2_power": { device_id: "plug" },
      "sensor.solo_power": {} },
  });
  const meters = [
    { stat: "sensor.ch1_energy", name: "1", entity: "sensor.ch1_energy", deviceId: "plug", rate: "sensor.ch1_power" },
    { stat: "sensor.ch2_energy", name: "2", entity: "sensor.ch2_energy", deviceId: "plug", rate: "sensor.ch2_power" },
    { stat: "sensor.solo_energy", name: "3", entity: "sensor.solo_energy", deviceId: null, rate: "sensor.solo_power" },
  ];
  assert.equal(meterForPower(hass, meters, "sensor.ch2_power"), meters[1]);
  assert.equal(meterForPower(hass, meters, "sensor.solo_power"), meters[2], "no device needed with stat_rate");
  assert.equal(meterForPower(hass, null, "sensor.ch2_power"), null);
});

test("meterForPower matches by device", () => {
  const hass = fakeHass({}, {
    entities: { "sensor.desk_power": { device_id: "dev1" }, "sensor.tv_power": { device_id: "dev2" } },
  });
  const meters = [
    { stat: "tibber:energy", name: "x", entity: null, deviceId: null },
    { stat: "sensor.desk_energy", name: "Desk", entity: "sensor.desk_energy", deviceId: "dev1" },
  ];
  assert.equal(meterForPower(hass, meters, "sensor.desk_power"), meters[1]);
  assert.equal(meterForPower(hass, meters, "sensor.tv_power"), null);
  assert.equal(meterForPower(hass, meters, "sensor.unknown"), null);
});

const grid = (...flowFrom) => ({ energy_sources: [{ type: "grid", flow_from: flowFrom, flow_to: [] }] });

test("readPrice prefers the configured entity", async () => {
  const hass = fakeHass({ "energy/get_prefs": () => { throw new Error("not asked"); } }, {
    states: { "sensor.tariff": { state: "27", attributes: { unit_of_measurement: "Rp./kWh" } } },
  });
  assert.deepEqual(await readPrice(hass, { price: "sensor.tariff" }, "CHF"),
    { entity: "sensor.tariff", currency: "CHF", factor: 0.01 });
});

test("readPrice falls back to the single grid price", async () => {
  const fixed = fakeHass({ "energy/get_prefs": () => grid({ stat_energy_from: "sensor.grid", number_energy_price: 0.3 }) });
  assert.deepEqual(await readPrice(fixed, undefined, "EUR"), { fixed: 0.3, currency: "EUR", factor: 1 });
  const entity = fakeHass(
    { "energy/get_prefs": () => grid({ stat_energy_from: "sensor.grid", entity_energy_price: "sensor.p" }) },
    { states: { "sensor.p": { state: "0.3", attributes: { unit_of_measurement: "EUR/kWh" } } } },
  );
  assert.deepEqual(await readPrice(entity, {}, "EUR"), { entity: "sensor.p", currency: "EUR", factor: 1 });
  const costOnly = fakeHass({ "energy/get_prefs": () => grid({ stat_energy_from: "sensor.grid", stat_cost: "sensor.c" }) });
  assert.equal(await readPrice(costOnly, {}, "EUR"), null);
});

// Since Energy storage minor version 3 (HA 2026.x) a grid source is one import/export pair with the
// price on the source itself; flow_from is gone.
const unified = (...sources) => ({ energy_sources: sources.map((s) => ({ type: "grid", stat_energy_to: null, ...s })) });

test("readPrice falls back to the single unified grid import", async () => {
  const entity = fakeHass(
    { "energy/get_prefs": () => unified({ stat_energy_from: "sensor.grid", entity_energy_price: "sensor.p", number_energy_price: null }) },
    { states: { "sensor.p": { state: "0.3", attributes: { unit_of_measurement: "EUR/kWh" } } } },
  );
  assert.deepEqual(await readPrice(entity, {}, "EUR"), { entity: "sensor.p", currency: "EUR", factor: 1 });
  const fixed = fakeHass({ "energy/get_prefs": () => unified(
    { stat_energy_from: "sensor.grid", entity_energy_price: null, number_energy_price: 0.3 },
    { stat_energy_from: null, stat_energy_to: "sensor.export", entity_energy_price: null, number_energy_price: null },
  ) });
  assert.deepEqual(await readPrice(fixed, {}, "EUR"), { fixed: 0.3, currency: "EUR", factor: 1 }, "an export-only source is no import");
});

test("readPrice gives null with two unified imports or one of each shape", async () => {
  const two = fakeHass({ "energy/get_prefs": () => unified(
    { stat_energy_from: "sensor.high", number_energy_price: 0.3 },
    { stat_energy_from: "sensor.low", number_energy_price: 0.2 },
  ) });
  assert.equal(await readPrice(two, {}, "EUR"), null);
  const mixed = fakeHass({ "energy/get_prefs": () => ({ energy_sources: [
    ...grid({ stat_energy_from: "sensor.a", number_energy_price: 0.3 }).energy_sources,
    ...unified({ stat_energy_from: "sensor.b", number_energy_price: 0.2 }).energy_sources,
  ] }) });
  assert.equal(await readPrice(mixed, {}, "EUR"), null);
});

test("readPrice gives null with two import prices", async () => {
  const hass = fakeHass({ "energy/get_prefs": () => grid(
    { stat_energy_from: "sensor.high", number_energy_price: 0.3 },
    { stat_energy_from: "sensor.low", number_energy_price: 0.2 },
  ) });
  assert.equal(await readPrice(hass, {}, "EUR"), null);
  const broken = fakeHass({ "energy/get_prefs": () => { throw new Error("x"); } });
  assert.equal(await readPrice(broken, {}, "EUR"), null);
});

test("statisticsPeriod picks the resolution by range length", () => {
  const D = 24 * H;
  assert.equal(statisticsPeriod(0, 2 * D), "5minute");
  assert.equal(statisticsPeriod(0, 2 * D + 1), "hour");
  assert.equal(statisticsPeriod(0, 60 * D), "hour");
  assert.equal(statisticsPeriod(0, 61 * D), "day");
});

const METER = { stat: "sensor.desk_energy", name: "Desk", entity: "sensor.desk_energy", deviceId: "dev1" };

test("meterRange uses 5minute for 1 day and hour for 7 days", async () => {
  const hass = fakeHass({
    "recorder/statistics_during_period": (msg) => ({
      [msg.statistic_ids[0]]: [{ start: T0, end: T0 + H, change: 1 }, { start: T0 + H, end: T0 + 2 * H, change: 2 }],
    }),
  });
  const day = await meterRange(hass, METER, { fixed: 0.3, currency: "EUR", factor: 1 }, T0, T0 + 24 * H);
  const stats = hass.sent.filter((m) => m.type === "recorder/statistics_during_period");
  assert.equal(stats[0].period, "5minute");
  assert.deepEqual(stats[0].types, ["change"]);
  assert.deepEqual(stats[0].units, { energy: "kWh" });
  assert.deepEqual(stats[0].statistic_ids, ["sensor.desk_energy"]);
  near(day.kwh, 3);
  near(day.cost, 0.9);
  assert.equal(day.currency, "EUR");
  near(day.unpricedKwh, 0);
  await meterRange(hass, METER, null, T0, T0 + 7 * 24 * H);
  assert.equal(hass.sent.at(-1).period, "hour");
});

test("meterRange prices from history and fills purged history from hourly means", async () => {
  const hass = fakeHass({
    "recorder/statistics_during_period": (msg) => {
      if (msg.statistic_ids[0] === "sensor.tariff") {
        assert.equal(msg.period, "hour");
        assert.deepEqual(msg.types, ["mean"]);
        return { "sensor.tariff": [{ start: T0, mean: 20 }] };
      }
      return { [msg.statistic_ids[0]]: [
        { start: T0, change: 1 }, { start: T0 + H, change: 1 }, { start: T0 + 2 * H, change: 1 },
      ] };
    },
    "history/history_during_period": (msg) => {
      assert.deepEqual(msg.entity_ids, ["sensor.tariff"]);
      assert.equal(msg.minimal_response, true);
      assert.equal(msg.no_attributes, true);
      return { "sensor.tariff": [{ s: "30", lu: (T0 + H) / 1000 }, { s: "unavailable", lu: (T0 + 2 * H) / 1000 }] };
    },
  });
  const r = await meterRange(hass, METER, { entity: "sensor.tariff", currency: "CHF", factor: 0.01 }, T0, T0 + 3 * H);
  near(r.kwh, 3);
  near(r.cost, 0.5);
  near(r.unpricedKwh, 1);
});

test("meterRange has no cost when nothing could be priced", async () => {
  const hass = fakeHass({
    "recorder/statistics_during_period": (msg) => (msg.types[0] === "mean"
      ? {} : { [msg.statistic_ids[0]]: [{ start: T0, change: 1 }] }),
    "history/history_during_period": () => ({}),
  });
  const r = await meterRange(hass, METER, { entity: "sensor.tariff", currency: "CHF", factor: 1 }, T0, T0 + H);
  near(r.kwh, 1);
  assert.equal(r.cost, null);
  near(r.unpricedKwh, 1);
});

test("loadRuns cuts runs from the activity history", async () => {
  const s = (state, t) => ({ s: state, lu: t / 1000 });
  const hass = fakeHass({
    "history/history_during_period": (msg) => {
      assert.deepEqual(msg.entity_ids, ["sensor.printer_status"]);
      return { "sensor.printer_status": [
        s("idle", T0), s(" Prepare", T0 + 10 * MIN), s("running", T0 + 15 * MIN), s("pause", T0 + 40 * MIN),
        s("RUNNING", T0 + 50 * MIN), s("finish", T0 + 90 * MIN), s("idle", T0 + 100 * MIN),
        s("running", T0 + 120 * MIN), s("failed", T0 + 130 * MIN), s("running", T0 + 150 * MIN),
      ] };
    },
  });
  const runs = await loadRuns(hass, { activity: "sensor.printer_status" }, T0, T0 + 200 * MIN);
  assert.deepEqual(runs, [
    { from: T0 + 10 * MIN, to: T0 + 90 * MIN, finished: true },
    { from: T0 + 120 * MIN, to: T0 + 130 * MIN, finished: true },
    { from: T0 + 150 * MIN, to: T0 + 200 * MIN, finished: false },
  ]);
});

// Power as Recorder returns it for a window: the state in force at its start, then the changes inside.
const clipped = (timeline) => (msg) => {
  const start = Date.parse(msg.start_time);
  const end = Date.parse(msg.end_time);
  const atStart = timeline.filter(([t]) => t <= start).at(-1);
  return [...(atStart ? [{ s: atStart[1], lu: start / 1000 }] : []),
    ...timeline.filter(([t]) => t > start && t < end).map(([t, s]) => ({ s, lu: t / 1000 }))];
};
// A shared-meter fixture: the meter's 5-minute buckets and the power entity on its device.
function runHass({ buckets, power, priceRows = [] }) {
  return fakeHass({
    "recorder/statistics_during_period": (msg) => {
      if (msg.types[0] === "mean") return {};
      return { [msg.statistic_ids[0]]: buckets };
    },
    "history/history_during_period": (msg) => {
      if (msg.entity_ids[0] === "sensor.desk_power") return { "sensor.desk_power": power(msg) };
      return { [msg.entity_ids[0]]: priceRows };
    },
  }, {
    entities: {
      "sensor.desk_energy": { device_id: "dev1" },
      "sensor.desk_voltage": { device_id: "dev1" },
      "sensor.desk_power": { device_id: "dev1" },
    },
    states: {
      "sensor.desk_voltage": { state: "230", attributes: { device_class: "voltage" } },
      "sensor.desk_power": { state: "50", attributes: { device_class: "power" } },
    },
  });
}

const LOAD = { id: "printer", activity: "sensor.printer_status" };
const PRICE = { fixed: 0.3, currency: "EUR", factor: 1 };
const fiveMin = (from, n, change) => Array.from({ length: n }, (_, i) => ({ start: from + i * 5 * MIN, change }));

test("runEnergy subtracts the before and after baselines", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const hass = runHass({
    buckets: fiveMin(T0, 12, 0.025),
    power: clipped([[T0 - H, "40"], [T0, "200"], [T0 + H + 30 * MIN, "60"]]),
  });
  const r = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 2 * H);
  assert.equal(r.kind, "net");
  near(r.kwh, 0.3 - 0.05);
  near(r.cost, 0.25 * 0.3);
  assert.equal(r.currency, "EUR");
  assert.equal(r.before, 40);
  const stats = hass.sent.find((m) => m.type === "recorder/statistics_during_period");
  assert.equal(stats.period, "5minute");
  const provisional = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + H + 20 * MIN);
  assert.equal(provisional.kind, "provisional");
  near(provisional.kwh, 0.3 - 0.04);
});

test("runEnergy prices the first bucket of a run that starts inside it", async () => {
  // A run starting at 2 minutes past the bucket: the bucket starts before the run, and the price
  // in force over the run must still price it (fixed, and from history read from the run's start).
  const run = { from: T0 + 2 * MIN, to: T0 + H, finished: true };
  const power = clipped([[T0 - H, "40"], [T0 + 2 * MIN, "200"], [T0 + H + 30 * MIN, "60"]]);
  const fixed = await runEnergy(runHass({ buckets: fiveMin(T0, 12, 0.025), power }), LOAD, METER, PRICE, run, T0 + 2 * H);
  assert.equal(fixed.unpricedKwh, 0);
  const history = runHass({ buckets: fiveMin(T0, 12, 0.025), power,
    priceRows: [{ s: "0.3", lu: (T0 + 2 * MIN) / 1000 }] });
  const fromHistory = await runEnergy(history, LOAD, METER,
    { entity: "sensor.tariff", currency: "EUR", factor: 1 }, run, T0 + 2 * H);
  assert.equal(fromHistory.unpricedKwh, 0);
  near(fromHistory.cost, fixed.cost);
});

test("runEnergy overlapping previous run reuses its baseline", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const previous = { from: T0 - H, to: T0 - 5 * MIN, finished: true, before: 20 };
  const hass = runHass({
    buckets: fiveMin(T0, 12, 0.025),
    power: clipped([[T0 - 2 * H, "150"], [T0 + H + 30 * MIN, "20"]]),
  });
  const r = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 2 * H, previous);
  assert.equal(r.kind, "net");
  assert.equal(r.before, 20);
  near(r.kwh, 0.3 - 0.02);
  const apart = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 2 * H, { ...previous, to: T0 - 11 * MIN });
  assert.equal(apart.before, 150);
});

test("runEnergy older than fine data uses estimate", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const hass = runHass({ buckets: [], power: () => [] });
  const estimate = { start_kwh: 0.025, per_hour_kwh: 0.12 };
  const r = await runEnergy(hass, { ...LOAD, estimate }, METER, PRICE, run, T0 + 20 * 24 * H);
  assert.equal(r.kind, "estimate");
  near(r.kwh, 0.145);
  near(r.cost, 0.145 * 0.3);
  assert.equal(await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 20 * 24 * H), null);
  const noPower = runHass({ buckets: fiveMin(T0, 12, 0.025), power: () => [] });
  assert.equal((await runEnergy(noPower, LOAD, METER, PRICE, run, T0 + 2 * H)).kind, "gross");
});

test("runEnergy without power history gives gross energy", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const hass = runHass({ buckets: fiveMin(T0, 12, 0.025), power: () => [] });
  const r = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 2 * H);
  assert.equal(r.kind, "gross");
  near(r.kwh, 0.3);
  near(r.cost, 0.09);
  assert.equal(r.before, null);
});

test("runEnergy takes no after-baseline when the next run starts within 45 minutes", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const hass = runHass({
    buckets: fiveMin(T0, 12, 0.025),
    power: clipped([[T0 - H, "40"], [T0 + H + 20 * MIN, "200"]]),
  });
  const next = { from: T0 + H + 20 * MIN, to: T0 + 2 * H, finished: true };
  const r = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 3 * H, undefined, next);
  assert.equal(r.kind, "provisional");
  near(r.kwh, 0.3 - 0.04);
  const later = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 3 * H, undefined, { ...next, from: T0 + H + 50 * MIN });
  assert.equal(later.kind, "net");
  near(later.kwh, 0.3 - 0.12);
});

test("runsEnergy walks runs in time order with the previous baseline and the next run", async () => {
  // Power was 40 W until T0, then 200 W: run b's own 10 minutes before would read 200 W.
  const hass = runHass({
    buckets: fiveMin(T0, 60, 0.025),
    power: () => [{ s: "40", lu: (T0 - 10 * MIN) / 1000 }, { s: "200", lu: T0 / 1000 }],
  });
  const a = { from: T0, to: T0 + H, finished: true };
  const b = { from: T0 + H + 5 * MIN, to: T0 + 2 * H, finished: true };
  const c = { from: T0 + 4 * H, to: T0 + 5 * H, finished: false };
  const [rc, rb, ra] = await runsEnergy(hass, LOAD, METER, PRICE, [c, b, a], T0 + 5 * H);
  assert.equal(ra.before, 40);
  assert.equal(ra.kind, "provisional");
  assert.equal(rb.before, 40);
  assert.equal(rc, null);
});

test("runEnergy prorates the end buckets and keeps cost null without a price", async () => {
  const run = { from: T0 + 2 * MIN, to: T0 + 13 * MIN, finished: true };
  const hass = runHass({
    buckets: fiveMin(T0, 3, 0.05),
    power: (msg) => [{ s: "unavailable", lu: Date.parse(msg.start_time) / 1000 }],
  });
  const r = await runEnergy(hass, LOAD, METER, null, run, T0 + H);
  assert.equal(r.kind, "gross");
  near(r.kwh, 0.03 + 0.05 + 0.03);
  assert.equal(r.cost, null);
  assert.equal(r.currency, null);
});

test("formatEnergy shows kWh with two decimals and whole Wh below 0.1 kWh", () => {
  assert.equal(formatEnergy("en", 0.05), "50 Wh");
  assert.equal(formatEnergy("pl", 0.214), "0,21 kWh");
  assert.equal(formatEnergy("en", 1.2), "1.20 kWh");
  assert.equal(formatEnergy({ language: "pl" }, 0.214), "0,21 kWh");
  assert.equal(formatEnergy({ locale: { language: "en" } }, 0), "0 Wh");
});

test("formatCost shows two decimals and the currency code as given", () => {
  assert.equal(formatCost("en", 0.0612, "CHF"), "0.06 CHF");
  assert.equal(formatCost("de-CH", 0.004, "CHF"), "< 0.01 CHF");
  assert.equal(formatCost("en", 0, "EUR"), "0.00 EUR");
  assert.equal(formatCost("pl", 1.5, "PLN"), "1,50 PLN");
});

test("energyLine joins energy and cost and marks provisional, estimated, partly unpriced and gross", () => {
  const t = (locale, key) => (key === "card.energy.withOthers" ? "with others" : key);
  const base = { kwh: 0.214, cost: 0.06, currency: "CHF" };
  assert.equal(energyLine("en", t, { ...base, kind: "net" }), "0.21 kWh · 0.06 CHF");
  assert.ok(energyLine("en", t, { ...base, kind: "estimate" }).startsWith("≈ "));
  assert.ok(energyLine("en", t, { ...base, kind: "provisional" }).startsWith("≈ "));
  assert.ok(energyLine("en", t, { ...base, kind: "net", unpricedKwh: 0.01 }).startsWith("≈ "));
  assert.ok(!energyLine("en", t, { ...base, kind: "net", unpricedKwh: 0 }).startsWith("≈"));
  assert.equal(energyLine("en", t, { ...base, kind: "gross" }), "0.21 kWh · 0.06 CHF with others");
  assert.equal(energyLine("en", t, { kwh: 0.5, cost: null, currency: null, kind: "net" }), "0.50 kWh");
});

const windowsOf = (hass, entity) => hass.sent
  .filter((m) => m.type === "history/history_during_period" && m.entity_ids[0] === entity)
  .map((m) => [Date.parse(m.start_time), Date.parse(m.end_time)]);

test("runEnergy reads power only in the 10 minutes before and minutes 30-45 after", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const hass = runHass({
    buckets: fiveMin(T0, 12, 0.025),
    power: clipped([[T0 - H, "40"], [T0, "200"], [T0 + H + 30 * MIN, "60"]]),
  });
  const r = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 2 * H);
  assert.equal(r.kind, "net");
  near(r.kwh, 0.3 - 0.05);
  assert.deepEqual(windowsOf(hass, "sensor.desk_power"),
    [[T0 - 10 * MIN, T0], [T0 + H + 30 * MIN, T0 + H + 45 * MIN]]);
  hass.sent.length = 0;
  const provisional = await runEnergy(hass, LOAD, METER, PRICE, run, T0 + H + 40 * MIN);
  assert.equal(provisional.kind, "provisional");
  assert.deepEqual(windowsOf(hass, "sensor.desk_power"), [[T0 - 10 * MIN, T0]], "no after read before it settles");
  hass.sent.length = 0;
  const previous = { from: T0 - H, to: T0 - 5 * MIN, finished: true, before: 20 };
  await runEnergy(hass, LOAD, METER, PRICE, run, T0 + 2 * H, previous);
  assert.deepEqual(windowsOf(hass, "sensor.desk_power"), [[T0 + H + 30 * MIN, T0 + H + 45 * MIN]],
    "a reused baseline needs no before read");
});

test("runEnergy older than the fine data reads no power history, and no price without an estimate", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const entityPrice = { entity: "sensor.tariff", currency: "CHF", factor: 1 };
  const hass = runHass({ buckets: [], power: () => [], priceRows: [{ s: "0.3", lu: T0 / 1000 }] });
  assert.equal(await runEnergy(hass, LOAD, METER, entityPrice, run, T0 + 20 * 24 * H), null);
  assert.deepEqual(hass.sent.map((m) => m.type), ["recorder/statistics_during_period"]);
  hass.sent.length = 0;
  const estimate = { start_kwh: 0.025, per_hour_kwh: 0.12 };
  const r = await runEnergy(hass, { ...LOAD, estimate }, METER, entityPrice, run, T0 + 20 * 24 * H);
  assert.equal(r.kind, "estimate");
  near(r.cost, 0.145 * 0.3);
  assert.deepEqual(windowsOf(hass, "sensor.desk_power"), []);
  assert.deepEqual(windowsOf(hass, "sensor.tariff"), [[T0, T0 + H]]);
});

test("runEnergy uses the meter's stat_rate as its power entity", async () => {
  const run = { from: T0, to: T0 + H, finished: true };
  const hass = runHass({ buckets: fiveMin(T0, 12, 0.025), power: () => [] });
  hass.entities["sensor.desk_ch2_power"] = { device_id: "dev1" };
  hass.states["sensor.desk_ch2_power"] = { state: "1", attributes: { device_class: "power" } };
  await runEnergy(hass, LOAD, { ...METER, rate: "sensor.desk_ch2_power" }, PRICE, run, T0 + 2 * H);
  const asked = hass.sent.filter((m) => m.type === "history/history_during_period").map((m) => m.entity_ids[0]);
  assert.deepEqual([...new Set(asked)], ["sensor.desk_ch2_power"]);
  hass.sent.length = 0;
  await runEnergy(hass, LOAD, { ...METER, rate: "external:power" }, PRICE, run, T0 + 2 * H);
  const fallback = hass.sent.filter((m) => m.type === "history/history_during_period").map((m) => m.entity_ids[0]);
  assert.deepEqual([...new Set(fallback)], ["sensor.desk_power"], "a statistic id that is no entity falls back to the device");
});

test("runsEnergy computes only the wanted runs and the overlapping runs before them", async () => {
  const hass = runHass({ buckets: fiveMin(T0 - 24 * H, 600, 0.025), power: clipped([[T0 - 48 * H, "40"]]) });
  const old = { from: T0 - 20 * H, to: T0 - 19 * H, finished: true };
  const a = { from: T0, to: T0 + H, finished: true };
  const b = { from: T0 + H + 5 * MIN, to: T0 + 2 * H, finished: true };
  const c = { from: T0 + 3 * H, to: T0 + 4 * H, finished: true };
  const runs = [old, a, b, c];
  const results = await runsEnergy(hass, LOAD, METER, PRICE, runs, T0 + 6 * H, new Set([2]));
  assert.equal(results[0], null);
  assert.equal(results[3], null);
  assert.ok(results[2], "the wanted run");
  assert.equal(results[1], null, "a predecessor computed only for its baseline is not returned");
  const stats = hass.sent.filter((m) => m.type === "recorder/statistics_during_period").map((m) => Date.parse(m.end_time));
  assert.deepEqual(stats, [a.to, b.to], "b overlaps a, so a is computed first; old and c are not read");
  assert.equal(results[2].kind, "net", "c starts 1 h after b ends, so b settles");
  assert.equal(results[2].before, 40);
});

test("formatEnergy rounds to Wh first and never prints NaN or a negative", () => {
  assert.equal(formatEnergy("en", 0.0996), "0.10 kWh");
  assert.equal(formatEnergy("en", 0.0994), "99 Wh");
  assert.equal(formatEnergy("en", -0.0001), "0 Wh");
  assert.equal(formatEnergy("en", -2), "0 Wh");
  assert.equal(formatEnergy("en", NaN), "");
  assert.equal(formatEnergy("en", Infinity), "");
  assert.equal(formatEnergy("en", undefined), "");
});

test("formatCost never prints NaN or -0.00", () => {
  assert.equal(formatCost("en", NaN, "CHF"), "");
  assert.equal(formatCost("en", -0.001, "CHF"), "0.00 CHF");
  assert.equal(energyLine("en", (l, k) => k, { kwh: NaN, cost: NaN, currency: "CHF", kind: "net" }), "");
  assert.equal(energyLine("en", (l, k) => k, { kwh: 0.5, cost: NaN, currency: "CHF", kind: "net" }), "0.50 kWh");
  assert.equal(energyLine("en", (l, k) => k, { kwh: NaN, cost: 0.2, currency: "CHF", kind: "net" }), "0.20 CHF");
});
