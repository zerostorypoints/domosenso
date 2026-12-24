import assert from "node:assert/strict";
import test from "node:test";

import {
  dishwasherCalendar, dishwasherCycleAction, resolveDishwasherCycle, dishwasherPeople, dishwasherMonthlyRace, liveDishwasherMeasurements, pendingDishwasherCycles,
  readDishwasherCycles, readDishwasherEntry, readDishwasherMeasurements,
} from "./dishwasher-data.js";

const config = { entity: "sensor.wash_state", claimable: "binary_sensor.unload", cycles: "sensor.washes" };
const old = { cycle_id: "old", finished_timestamp: "2026-12-01T15:00:00Z", status: "unclaimed", claimers: [] };
const current = { cycle_id: "current", finished_timestamp: "2026-12-02T15:00:00Z", status: "unclaimed", claimers: [] };
const next = { cycle_id: "next", finished_timestamp: "2026-12-03T15:00:00Z", status: "unclaimed", claimers: [] };
const services = { dishwasher_duty: { claim: {}, claim_past_cycle: {} } };

test("calendar follows the HA recording day, shows daily ties and retains pending washes", () => {
  const recorded = (cycle_id, claimed_at, ...claimers) => ({
    cycle_id, claimed_at, claimers, finished_timestamp: "2026-11-22T12:00:00Z",
  });
  const pending = { ...old, finished_timestamp: "2026-12-04T09:00:00Z" };
  const cycles = [
    pending,
    recorded("a", "2026-11-30T23:35:00Z", "person.alex", "person.bo", "person.bo"),
    recorded("b", "2026-12-01T08:35:00Z", "person.cam"),
    recorded("c", "2026-12-04T08:35:00Z", "person.bo"),
    recorded("d", "2026-12-04T07:35:00Z", "person.bo", "person.cam"),
  ];
  const calendar = dishwasherCalendar(cycles, "2026-12", "Europe/Zurich");
  assert.equal(calendar.offset, 1);
  assert.equal(calendar.days.length, 31);
  assert.deepEqual(calendar.days[0].leaders, ["person.alex", "person.bo", "person.cam"]);
  assert.deepEqual(calendar.days[3].leaders, ["person.bo"]);
  assert.deepEqual(calendar.days[3].cycles.map(({ cycle_id }) => cycle_id), ["old", "c", "d"]);
  assert.deepEqual(calendar.days[2].leaders, []);
  assert.equal(dishwasherCalendar([], "2024-02", "UTC").days.length, 29);
});

test("the monthly race uses HA's local month, keeps previous check-in dates and shares ranks", () => {
  const people = ["Alex", "Bo", "Cam", "Dani", "Eli"].map((name) => ({ id: name, name }));
  const claims = (claimed_at, ...claimers) => ({ claimed_at, claimers });
  const cycles = [
    claims("2026-10-16T11:00:00Z", "Dani"),
    claims("2026-10-31T22:59:59Z", "Cam"),
    claims("2026-10-31T23:00:00Z", "Alex", "Bo", "Bo", "visitor"),
    claims("2026-11-01T10:00:00Z", "Alex", "Bo", "Cam"),
    claims("2026-11-02T16:00:00Z", "Alex"),
    claims("2026-11-04T10:00:00Z", "Dani"),
    claims("oops", "Eli"),
  ];
  const now = new Date("2026-11-03T12:00:00Z");
  const race = dishwasherMonthlyRace(people, cycles, now, "Europe/Zurich");
  assert.deepEqual(race.map(({ name, count, rank }) => [name, count, rank]),
    [["Alex", 3, 1], ["Bo", 2, 2], ["Cam", 1, 3], ["Dani", 0, null], ["Eli", 0, null]]);
  assert.equal(race[3].last, Date.parse("2026-10-16T11:00:00Z"));
  assert.equal(race[4].last, null);
  const tie = dishwasherMonthlyRace(people, cycles.slice(0, 4), now, "Europe/Zurich");
  assert.deepEqual(tie.map(({ rank }) => rank), [1, 1, 3, null, null]);
  const newMonth = dishwasherMonthlyRace(people, cycles, new Date("2026-11-30T23:00:00Z"), "Europe/Zurich");
  assert.ok(newMonth.every(({ rank }) => rank === null));
});

test("January can show December's podium without including January activity", () => {
  const person = { id: "person.alex", name: "Alex" };
  const claims = ["2026-12-31T22:59:59Z", "2026-12-31T23:00:00Z"].map((claimed_at) => ({
    claimed_at, claimers: [person.id],
  }));
  const now = new Date("2027-01-03T14:00:00Z");
  const zone = "Europe/Zurich";
  const [december] = dishwasherMonthlyRace([person], claims, now, zone, "2026-12");
  assert.deepEqual(december, { ...person, count: 1, rank: 1, last: Date.parse(claims[0].claimed_at) });
  const [january] = dishwasherMonthlyRace([person], claims, now, zone);
  assert.deepEqual(january, { ...person, count: 1, rank: 1, last: Date.parse(claims[1].claimed_at) });
});

function liveClaim(state, cycle, claimers = []) {
  return { services, states: {
    [config.claimable]: { state, last_updated: "2026-12-02T15:00:00.001Z", attributes: {
      claim_open_since: cycle?.finished_timestamp, current_claimers: claimers,
    } },
  } };
}

test("resolve Duty entry from the configured claimable entity", async () => {
  const hass = { callWS: async ({ type, entity_id }) => {
    if (type === "config/entity_registry/get" && entity_id === config.claimable) {
      return { platform: "dishwasher_duty", config_entry_id: "configured-entry", device_id: "washer" };
    }
    throw new Error("Entity registry entry not found");
  } };
  assert.deepEqual(await readDishwasherEntry(hass, config), { id: "configured-entry", deviceId: "washer" });
  for (const row of [
    { platform: "other_integration", config_entry_id: "other-entry", device_id: "unrelated" },
    { platform: "dishwasher_duty", config_entry_id: "incomplete", device_id: null },
  ]) {
    await assert.rejects(readDishwasherEntry({ callWS: async () => row }, config));
  }
});

test("use person names for this device's Duty credit sensors only", async () => {
  const hass = {
    entities: {
      "sensor.alex_credits": { device_id: "washer", platform: "dishwasher_duty" },
      "sensor.duplicate_credits": { device_id: "washer", platform: "dishwasher_duty" },
      "button.alex_claim": { device_id: "washer", platform: "dishwasher_duty" },
      "sensor.other_washer": { device_id: "second", platform: "dishwasher_duty" },
      "sensor.other_integration": { device_id: "washer", platform: "other_integration" },
    },
    states: {
      "sensor.alex_credits": { attributes: { person: "person.alex" } },
      "sensor.duplicate_credits": { attributes: { person: "person.alex" } },
      "button.alex_claim": { attributes: { person: "person.other" } },
      "sensor.other_washer": { attributes: { person: "person.other" } },
      "sensor.other_integration": { attributes: { person: "person.other" } },
      "person.alex": { attributes: { friendly_name: "Alex Example" } },
    },
  };
  assert.deepEqual(dishwasherPeople(hass, { id: "first", deviceId: "washer" }), [
    { id: "person.alex", name: "Alex Example" },
  ]);
  assert.deepEqual(dishwasherPeople({ states: hass.states }, { id: "first", deviceId: "washer" }), []);
});

test("request and sort statistics for the selected entry", async () => {
  const hass = { callWS: async (message) => ({ response: { timeline:
    message.type === "call_service" && message.domain === "dishwasher_duty" &&
      message.service === "get_statistics" && message.service_data?.config_entry_id === "configured-entry" &&
      message.return_response ? [old, next, current] : [],
  } }) };
  assert.deepEqual(await readDishwasherCycles(hass, { id: "configured-entry" }), [next, current, old]);
});

test("route only the exact live cycle through the current claim service", async () => {
  const hass = liveClaim("on", current);
  assert.equal(dishwasherCycleAction(hass, config, { ...current, cycle_id: undefined }), "claim");
  assert.equal(dishwasherCycleAction(hass, config, old), "claim_past_cycle");
  assert.equal(dishwasherCycleAction(hass, config, next), null);
  assert.equal(dishwasherCycleAction(liveClaim("on", undefined), config, current), null);
  assert.equal(dishwasherCycleAction(liveClaim("unavailable", current), config, old), null);
  const first = { ...current, finished_timestamp: "2026-12-02T15:00:00.123100+00:00" };
  const second = { ...next, finished_timestamp: "2026-12-02T15:00:00.123200+00:00" };
  assert.equal(dishwasherCycleAction(liveClaim("on", first), config, second), null);
});

test("keep a completed cycle read-only while the live claim sensor catches up", async () => {
  assert.equal(dishwasherCycleAction(liveClaim("off"), config, next), null);
  assert.equal(dishwasherCycleAction(liveClaim("off"), config, current), "claim_past_cycle");
  assert.equal(dishwasherCycleAction(liveClaim("off"), config, { ...current, cycle_id: "" }), null);
  const released = { ...liveClaim("on", current), services: { dishwasher_duty: { claim: {} } } };
  assert.equal(dishwasherCycleAction(released, config, old), null);
  assert.equal(dishwasherCycleAction(released, config, current), "claim");
});

test("list pending assignable cycles and respect live and recorded claims", async () => {
  const claimed = { ...old, cycle_id: "claimed", status: "claimed", claimers: ["person.alex"] };
  const inCoClaim = { ...old, cycle_id: "co-claimed", claimers: ["person.alex"] };
  assert.deepEqual(pendingDishwasherCycles(liveClaim("on", current), config, [old, next, claimed, inCoClaim, current]), {
    current, older: [old],
  });
  assert.deepEqual(pendingDishwasherCycles(liveClaim("on", current, ["person.alex"]), config, [current, old]), {
    current: null, older: [old],
  });
  const live = liveClaim("on", current);
  const { cycle_id, ...liveCycle } = current;
  assert.deepEqual(pendingDishwasherCycles(live, config, [old]), { current: liveCycle, older: [old] });
  assert.deepEqual(pendingDishwasherCycles(live, config, null), { current: liveCycle, older: [] });
  assert.deepEqual(pendingDishwasherCycles(live, config, [
    { ...current, status: "claimed", claimers: ["person.alex"] },
  ]), { current: null, older: [] });
});

const metricConfig = {
  ...config, program: "sensor.wash_program", phase: "sensor.wash_phase", duration: "sensor.wash_duration",
  water: "sensor.wash_water", energy: "sensor.wash_energy",
};
function historyRow(state, time, units) {
  return { s: state, lu: Date.parse(time) / 1000, a: units ? { unit_of_measurement: units } : {} };
}
const run = [
  historyRow("finished", "2026-12-01T15:00:00Z"),
  historyRow(" In_Use ", "2026-12-02T13:38:00Z"),
  historyRow("unavailable", "2026-12-02T14:10:00Z"),
  historyRow("in_use", "2026-12-02T14:12:00Z"),
  historyRow("finished", "2026-12-02T14:59:59.800Z"),
];

test("show live readings only for the open finished cycle before another run starts", async () => {
  const hass = liveClaim("on", current);
  hass.states[config.entity] = { state: "program_ended" };
  hass.states[metricConfig.program] = { state: "Eco" };
  hass.states[metricConfig.water] = { state: "9.2", attributes: { unit_of_measurement: "L" } };
  hass.states[metricConfig.phase] = { state: "unavailable" };
  assert.deepEqual(liveDishwasherMeasurements(hass, metricConfig, current), { program: "Eco", water: "9.2 L" });
  assert.deepEqual(liveDishwasherMeasurements(hass, metricConfig, old), {});
  hass.states[config.entity] = { state: "in_use" };
  assert.deepEqual(liveDishwasherMeasurements(hass, metricConfig, current), {});
});

test("read measurements recorded during the selected run with their historical units", async () => {
  const recorded = {
    [config.entity]: run,
    [metricConfig.program]: [
      historyRow("Intensive", "2026-12-02T11:50:00Z"),
      historyRow("Eco", "2026-12-02T13:38:20Z"),
      historyRow("Quick", "2026-12-02T16:10:00Z"),
    ],
    [metricConfig.phase]: [historyRow("idle phase retained from prior run", "2026-12-01T14:40:00Z")],
    [metricConfig.duration]: [historyRow("82", "2026-12-02T14:59:59Z", "min")],
    [metricConfig.water]: [historyRow("9.2", "2026-12-02T14:59:59Z", "L")],
    [metricConfig.energy]: [
      historyRow("0.63", "2026-12-02T14:59:59Z", "kWh"),
      historyRow("17.4", "2026-12-02T16:20:00Z", "kWh"),
    ],
  };
  const hass = {
    states: { [metricConfig.water]: { state: "20", attributes: { unit_of_measurement: "gal" } } },
    callWS: async ({ type, entity_ids, end_time, no_attributes }) => {
      assert.equal(type, "history/history_during_period");
      assert.ok(Date.parse(end_time) <= Date.parse(current.finished_timestamp) + 1);
      assert.equal(Boolean(no_attributes), false);
      return Object.fromEntries(entity_ids.map((id) => [id, recorded[id]]));
    },
  };
  assert.deepEqual(await readDishwasherMeasurements(hass, metricConfig, current), {
    program: "Eco", duration: "82 min", water: "9.2 L", energy: "0.63 kWh",
  });
});

test("the program is the one chosen for the run, not the appliance's idle value after it", async () => {
  const hass = liveClaim("on", current);
  hass.states[config.entity] = { state: "program_ended" };
  hass.states[metricConfig.program] = { state: "no_program" };
  assert.deepEqual(liveDishwasherMeasurements(hass, metricConfig, current), {});

  // Chosen before the start, so its only row precedes the run; the appliance resets it at the end.
  const recorded = {
    [config.entity]: run,
    [metricConfig.program]: [
      historyRow("Quick", "2026-12-01T14:00:00Z"),
      historyRow("No_Program", "2026-12-01T15:00:00Z"),
      historyRow("Eco", "2026-12-02T13:30:00Z"),
      historyRow("no_program", "2026-12-02T14:59:59Z"),
    ],
  };
  const recorder = { states: {}, callWS: async ({ entity_ids }) =>
    Object.fromEntries(entity_ids.map((id) => [id, recorded[id]])) };
  assert.equal((await readDishwasherMeasurements(recorder, metricConfig, current)).program, "Eco");
  recorded[metricConfig.program] = [historyRow("none", "2026-12-02T13:40:00Z")];
  assert.equal((await readDishwasherMeasurements(recorder, metricConfig, current)).program, undefined);
  // A selection from before the previous run ended belongs to that run.
  recorded[config.entity] = [historyRow("in_use", "2026-12-01T13:00:00Z"), ...run];
  recorded[metricConfig.program] = [historyRow("Quick", "2026-12-01T12:55:00Z")];
  assert.equal((await readDishwasherMeasurements(recorder, metricConfig, current)).program, undefined);
});

test("calculate elapsed minutes when no duration sensor reports", async () => {
  const hass = { callWS: async () => ({
    [config.entity]: run.map((row) => ({ ...row, s: row.s.trim().toLowerCase() === "in_use" ? "washing" : row.s })),
    [metricConfig.duration]: [historyRow("unavailable", "2026-12-02T14:59:59Z")],
  }) };
  assert.deepEqual(await readDishwasherMeasurements(hass, { ...metricConfig, running_state: "washing" }, current), {
    duration: "82 min",
  });
});

test("omit measurements when Recorder cannot identify the selected run", async () => {
  const telemetry = [historyRow("Eco", "2026-12-02T13:38:20Z")];
  for (const source of [undefined, run.slice(0, -1), run.slice(0, 1)]) {
    const hass = { callWS: async () => ({ [config.entity]: source, [metricConfig.program]: telemetry }) };
    assert.deepEqual(await readDishwasherMeasurements(hass, metricConfig, current), {});
  }
  const disabledRecorder = { callWS: async () => { throw new Error("Recorder unavailable"); } };
  assert.deepEqual(await readDishwasherMeasurements(disabledRecorder, metricConfig, current), {});
});

test("the latest duty summary counts a shared unload once per person and never assigns an empty run", async () => {
  const { dishwasherSummary } = await import("./dishwasher-data.js");
  const now = new Date("2026-12-01T01:00:00Z");
  const hass = { config: { time_zone: "Europe/Zurich" }, states: {
    "person.alex": { attributes: { friendly_name: "Alex" } },
    "person.lee": { attributes: { friendly_name: "Lee" } },
  }};
  const run = { status: "claimed", claimers: ["person.alex", "person.lee"], claimed_at: "2026-11-30T23:10:00Z" };
  assert.equal(typeof dishwasherSummary, "function");
  assert.equal(dishwasherSummary(hass, [run, { ...run, claimers: ["person.lee"] }], now), "Alex · 1, Lee · 2");
  assert.equal(dishwasherSummary(hass, [{ status: "empty", claimers: [] }, run], now), "");
});

test("an incomplete ledger cannot be mistaken for a zero monthly score", async () => {
  const hass = { callWS: async () => ({ response: { total_cycles: 8, timeline: [current] } }) };
  await assert.rejects(readDishwasherCycles(hass, { id: "entry" }));
});

test("a live timestamp shared by two runs requires the matching live ID", () => {
  const hass = liveClaim("on", current);
  const other = {...current, cycle_id: "another"};
  assert.equal(pendingDishwasherCycles(hass, config, [other, current]).current, null);
  hass.states[config.claimable].attributes.cycle_id = current.cycle_id;
  assert.equal(pendingDishwasherCycles(hass, config, [other, current]).current, current);
  assert.equal(dishwasherCycleAction(hass, config, other), null);
});

test("a live placeholder preserves the original ID until its row arrives", () => {
  const hass = liveClaim("on", current);
  hass.states[config.claimable].attributes.cycle_id = "expected";
  const placeholder = pendingDishwasherCycles(hass, config, []).current;
  hass.states[config.claimable].attributes.cycle_id = current.cycle_id;
  assert.equal(resolveDishwasherCycle(hass, config, [current], placeholder), null);
  assert.equal(dishwasherCycleAction(hass, config, placeholder), null);
});

test("backfill can credit the wash day without moving an overnight unload to the previous month", async () => {
  const {dishwasherCalendar,dishwasherMonthlyRace} = await import("./dishwasher-data.js");
  const overnight={finished_timestamp:"2026-02-28T22:45:00Z",claimed_at:"2026-03-01T06:20:00Z",claimers:["person.alex"],status:"claimed"};
  const backfill={...overnight,unloaded_on:"2026-02-28",claimers:["person.sam"]};
  const rows=[overnight,backfill], people=rows.map(r=>({id:r.claimers[0]}));
  const zone="Europe/Berlin";
  const feb=dishwasherCalendar(rows,"2026-02",zone);
  assert.deepEqual(feb.days[27].cycles,[backfill]);
  assert.deepEqual(dishwasherCalendar(rows,"2026-03",zone).days[0].cycles,[overnight]);
  for(const [month,id] of [["2026-02","person.sam"],["2026-03","person.alex"]]){
    const podium=dishwasherMonthlyRace(people,rows,new Date("2026-03-02"),zone,month);
    assert.equal(podium[0].id,id);
    assert.deepEqual(podium.map(p=>p.count),[1,0]);
  }
});
