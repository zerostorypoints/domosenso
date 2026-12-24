import { formatCost, readPrice, readPriceSteps } from "./energy-cost.js";

const DUTY = "dishwasher_duty";
const MINUTE = 60_000;
const HISTORY_LOOKBACK = 48 * 60 * MINUTE;
const METRICS = ["program", "duration", "water", "energy", "phase"];

export async function readDishwasherEntry(hass, config) {
  const entity = await hass.callWS({
    type: "config/entity_registry/get",
    entity_id: config.claimable,
  });
  if (entity?.platform !== DUTY || !entity.config_entry_id || !entity.device_id) {
    throw new Error("The claimable entity must belong to a Dishwasher Duty device");
  }
  return { id: entity.config_entry_id, deviceId: entity.device_id };
}

export async function readDishwasherCycles(hass, entry) {
  if (!entry?.id) throw new Error("A Dishwasher Duty config entry is required");
  const { response } = await hass.callWS({
    type: "call_service",
    domain: DUTY,
    service: "get_statistics",
    service_data: { config_entry_id: entry.id },
    return_response: true,
  });
  if (!Array.isArray(response?.timeline)) throw new Error("Dishwasher Duty returned no timeline");
  const actions = Array.isArray(response.cycle_actions) ? response.cycle_actions : [];
  const rows = response.timeline;
  if ((response.total_cycles != null && response.total_cycles !== rows.length) ||
      rows.some((row) => !row?.cycle_id || !Number.isFinite(Date.parse(row.finished_timestamp)) ||
        (row.status === "claimed" && (!Number.isFinite(Date.parse(row.claimed_at)) || !row.claimers?.length)))) {
    throw new Error("Dishwasher Duty returned an incomplete timeline");
  }
  return rows
    .map((cycle) => actions.length ? { ...cycle, cycle_actions: actions } : cycle)
    .sort(newestFirst);
}

const newestFirst = (a, b) => Date.parse(b.finished_timestamp) - Date.parse(a.finished_timestamp);

export function dishwasherPeople(hass, entry) {
  if (!entry?.deviceId) return [];
  const people = new Map();
  for (const [entityId, entity] of Object.entries(hass?.entities ?? {})) {
    if (!entityId.startsWith("sensor.") || entity?.platform !== DUTY ||
        entity.device_id !== entry.deviceId) continue;
    const id = hass?.states?.[entityId]?.attributes?.person;
    if (typeof id !== "string" || !/^person\.[a-z0-9_]+$/.test(id)) continue;
    const name = hass.states[id]?.attributes?.friendly_name || hass.entities[id]?.name ||
      id.slice("person.".length).replaceAll("_", " ");
    people.set(id, { id, name });
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, hass.language));
}

export function dishwasherMonthlyRace(people, cycles, now, timeZone, month) {
  const date = dishwasherDayFormatter(timeZone);
  const selected = month ?? date.format(now).slice(0, 7);
  const scores = new Map(people.map((person) => [person.id, { ...person, count: 0, last: null, rank: null }]));
  for (const cycle of cycles) {
    const recorded = Date.parse(cycle.claimed_at);
    if (!Number.isFinite(recorded) || recorded > now) continue;
    const day = cycle.unloaded_on ?? date.format(recorded);
    const recordedMonth = day.slice(0, 7);
    if (recordedMonth > selected) continue;
    for (const id of new Set(cycle.claimers)) {
      const score = scores.get(id);
      if (!score) continue;
      if (recordedMonth === selected) score.count += 1;
      if (score.last === null || day > (score.lastDay ?? date.format(score.last)) ||
          (day === (score.lastDay ?? date.format(score.last)) && recorded > score.last)) {
        score.last = recorded;
        if (cycle.unloaded_on) score.lastDay = day;
        else delete score.lastDay;
      }
    }
  }
  const standings = [...scores.values()].sort((a, b) => b.count - a.count);
  standings.forEach((person, index) => {
    if (person.count > 0) {
      const previous = standings[index - 1];
      person.rank = person.count === previous?.count ? previous.rank : index + 1;
    }
  });
  return standings;
}

// Count participations, not fractional credits. A pending share has no recorded month yet.
export function dishwasherSummary(hass, cycles, now) {
  const latest = cycles?.[0];
  if (latest?.status !== "claimed" || !latest.claimed_at) return "";
  const people = (latest.claimers ?? []).map((id) => ({
    id, name: hass.states[id]?.attributes?.friendly_name ?? id.split(".").pop(),
  }));
  const counts = new Map(dishwasherMonthlyRace(people, cycles, now, hass.config?.time_zone)
    .map(({ id, count }) => [id, count]));
  return people.map(({ id, name }) => `${name} · ${counts.get(id)}`).join(", ");
}

export function dishwasherDayFormatter(timeZone) {
  return new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
}

export function dishwasherCalendar(cycles, month, timeZone) {
  const date = dishwasherDayFormatter(timeZone);
  const [year, number] = month.split("-").map(Number);
  const offset = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const days = Array.from({ length: new Date(Date.UTC(year, number, 0)).getUTCDate() }, (_, index) => ({
    key: `${month}-${String(index + 1).padStart(2, "0")}`, number: index + 1, cycles: [], scores: new Map(),
  }));
  let firstMonth = month;
  for (const cycle of cycles) {
    const recorded = Date.parse(cycle.claimed_at);
    const time = Number.isFinite(recorded) ? recorded : Date.parse(cycle.finished_timestamp);
    if (!Number.isFinite(time)) continue;
    const key = Number.isFinite(recorded) && cycle.unloaded_on || date.format(time);
    const cycleMonth = key.slice(0, 7);
    if (cycleMonth < firstMonth) firstMonth = cycleMonth;
    if (cycleMonth !== month) continue;
    const day = days[Number(key.slice(8)) - 1];
    day.cycles.push({ cycle, time });
    if (Number.isFinite(recorded)) {
      for (const id of new Set(cycle.claimers)) day.scores.set(id, (day.scores.get(id) ?? 0) + 1);
    }
  }
  return { offset, firstMonth, days: days.map(({ key, number: day, cycles: entries, scores }) => {
    const high = Math.max(0, ...scores.values());
    return { key, day, cycles: entries.sort((a, b) => b.time - a.time).map(({ cycle }) => cycle),
      leaders: [...scores].filter(([, count]) => count === high).map(([id]) => id) };
  }) };
}

export function dishwasherCycleAction(hass, config, cycle) {
  const finished = Date.parse(cycle?.finished_timestamp);
  if (!Number.isFinite(finished) || cycle.status !== "unclaimed" || cycle.claimers?.length) return null;
  const claimable = hass?.states?.[config.claimable];
  const services = hass?.services?.[DUTY];

  if (claimable?.state === "on") {
    const openTimestamp = claimable.attributes?.claim_open_since;
    const openSince = Date.parse(openTimestamp);
    if (!Number.isFinite(openSince) || finished > openSince) return null;
    if (finished === openSince) {
      const liveId = claimable.attributes?.cycle_id;
      const expectedId = cycle.cycle_id ?? cycle.expectedId;
      if (liveId && expectedId && liveId !== expectedId) return null;
      return cycle.finished_timestamp === openTimestamp && services?.claim && !claimable.attributes?.current_claimers?.length &&
        !isRunning(hass?.states?.[config.entity]?.state, config) ? "claim" : null;
    }
  } else {
    // Statistics can reach the client before the corresponding claimable update.
    const seen = Date.parse(claimable?.last_updated ?? claimable?.last_changed);
    if (claimable?.state !== "off" || !Number.isFinite(seen) || finished > seen) return null;
  }

  return services?.claim_past_cycle && cycle.cycle_id ? "claim_past_cycle" : null;
}

// An exact selection stays pinned after the window moves. A live placeholder may
// acquire an ID only from one unambiguous row for that same window.
export function resolveDishwasherCycle(hass, config, cycles, target) {
  const gate = hass?.states?.[config.claimable]?.attributes;
  const stamp = target?.finished_timestamp;
  const id = target?.cycle_id || target?.expectedId || (gate?.claim_open_since === stamp && gate?.cycle_id);
  const rows = cycles.filter((row) => row.finished_timestamp === stamp);
  if (!rows.length) {
    if (target?.cycle_id) return null;
    return id ? { ...target, expectedId: id } : target;
  }
  const matching = id ? rows.filter((row) => row.cycle_id === id) : rows;
  return matching.length === 1 ? matching[0] : null;
}

export function pendingDishwasherCycles(hass, config, statistics) {
  const timeline = Array.isArray(statistics) ? statistics : statistics?.timeline;
  const cycles = Array.isArray(timeline) ? timeline : [];
  const finished = hass?.states?.[config.claimable]?.attributes?.claim_open_since;
  // The live entity can publish the new window before a statistics refresh reaches the card.
  const live = resolveDishwasherCycle(hass, config, cycles,
    { finished_timestamp: finished, status: "unclaimed", claimers: [] });
  return {
    current: dishwasherCycleAction(hass, config, live) === "claim" ? live : null,
    older: cycles.filter((cycle) => dishwasherCycleAction(hass, config, cycle) === "claim_past_cycle").sort(newestFirst),
  };
}

function readableState(value) {
  const state = typeof value === "string" ? value.trim()
    : Number.isFinite(value) ? String(value) : "";
  return state && !["unknown", "unavailable"].includes(state.toLowerCase()) ? state : undefined;
}

function isRunning(value, config) {
  return readableState(value)?.toLowerCase() === (config.running_state ?? "in_use").trim().toLowerCase();
}

function formatReading(state, attributes) {
  const unit = attributes?.unit_of_measurement;
  return unit && Number.isFinite(Number(state)) ? `${state} ${unit}` : state;
}

export function liveDishwasherMeasurements(hass, config, cycle) {
  const source = hass?.states?.[config.entity]?.state;
  const claimable = hass?.states?.[config.claimable];
  if (!cycle?.finished_timestamp || claimable?.state !== "on" ||
      cycle.finished_timestamp !== claimable.attributes?.claim_open_since ||
      !readableState(source) || isRunning(source, config)) return {};

  const result = {};
  for (const key of METRICS) {
    const entity = hass.states[config[key]];
    if (key === "program" && !isProgram(readableState(entity?.state))) continue;
    const value = formatReading(readableState(entity?.state), entity?.attributes);
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function millis(seconds, iso) {
  return Number.isFinite(seconds) ? Math.floor(seconds * 1000) : Date.parse(iso);
}

function historyRows(rows, from, to) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    time: millis(row.lu ?? row.lc, row.last_updated ?? row.last_changed),
    changed: millis(row.lc, row.last_changed),
    state: readableState(row.s ?? row.state),
    attributes: row.a ?? row.attributes,
  })).filter(({ time }) => time >= from && time <= to).sort((a, b) => a.time - b.time);
}

function findRun(rows, config, from, finished) {
  let started;
  let lastRun;
  for (const row of rows) {
    if (!row.state) continue; // Duty ignores temporary unknown and unavailable states.
    if (isRunning(row.state, config)) {
      started ??= Number.isFinite(row.changed) ? row.changed : row.time;
    } else if (started !== undefined) {
      lastRun = { started, ended: row.time, after: lastRun?.ended ?? from };
      started = undefined;
    }
  }
  // Recorder times the sensor transition. Duty timestamps it after processing the event.
  if (started !== undefined || !lastRun || lastRun.started < from ||
      lastRun.ended <= lastRun.started || finished - lastRun.ended > MINUTE) return null;
  return lastRun;
}

// Values an appliance reports when no program is selected, as after a cycle ends (Miele: no_program).
const NO_PROGRAM = new Set(["no_program", "none"]);
const isProgram = (state) => state !== undefined && !NO_PROGRAM.has(state.toLowerCase());

// The program is usually chosen before the start, so its row can precede the run; the newest
// selection since the previous run ended is the one this run used.
function programReading(rows) {
  return rows.findLast(({ state }) => isProgram(state))?.state;
}

function measurement(rows) {
  const row = rows.findLast(({ state }) => state !== undefined);
  return formatReading(row?.state, row?.attributes);
}

export async function readDishwasherMeasurements(hass, config, cycle) {
  const finished = Date.parse(cycle?.finished_timestamp);
  if (!config.entity || !Number.isFinite(finished)) return {};
  const mappings = METRICS.filter((key) => config[key]);
  const entityIds = [...new Set([config.entity, ...mappings.map((key) => config[key])])];
  const from = finished - HISTORY_LOOKBACK;
  let history;
  try {
    history = await hass.callWS({
      type: "history/history_during_period",
      entity_ids: entityIds,
      start_time: new Date(from).toISOString(),
      end_time: new Date(finished + 1).toISOString(),
      include_start_time_state: false,
      significant_changes_only: false,
      minimal_response: false,
      no_attributes: false,
    });
  } catch {
    return {};
  }

  const run = findRun(historyRows(history?.[config.entity], from, finished), config, from, finished);
  if (!run) return {};

  const result = {};
  for (const key of mappings) {
    const value = key === "program"
      ? programReading(historyRows(history?.[config[key]], run.after, finished))
      : measurement(historyRows(history?.[config[key]], run.started, finished));
    if (value !== undefined) result[key] = value;
  }
  result.duration ??= `${Math.max(1, Math.round((run.ended - run.started) / MINUTE))} min`;
  return result;
}

const TO_KWH = { kWh: 1, Wh: 0.001, MWh: 1000 };
const HOUR = 60 * 60_000;

// Energy readings are "<number> <unit>" (formatReading); a reading without a known unit has no cost.
function kwhOfReading(reading) {
  const match = /^\s*([-+]?\d+(?:\.\d+)?)\s+(\S+)\s*$/.exec(String(reading ?? ""));
  if (!match || !Object.hasOwn(TO_KWH, match[2])) return null;
  const kwh = Number(match[1]) * TO_KWH[match[2]];
  return Number.isFinite(kwh) && kwh >= 0 ? kwh : null;
}

// Cost text of runs (SPEC-066): each run's reported energy times the price in force at its end.
// `runs` is [{reading, end}] (end in epoch ms); the result is aligned with it, null where there
// is no price, no readable energy or the price is unknown then. One price read covers all runs.
export async function dishwasherRunCosts(hass, energyConfig, locale, runs) {
  const known = runs.map((run) => ({ ...run, kwh: kwhOfReading(run.reading) }));
  const ends = known.filter(({ kwh, end }) => kwh !== null && Number.isFinite(end)).map(({ end }) => end);
  if (!ends.length) return runs.map(() => null);
  const price = await readPrice(hass, energyConfig, hass.config?.currency);
  const steps = await readPriceSteps(hass, price, Math.min(...ends) - HOUR, Math.max(...ends) + 1);
  if (!steps) return runs.map(() => null);
  return known.map(({ kwh, end }) => {
    if (kwh === null || !Number.isFinite(end)) return null;
    const step = steps.find(({ from, to }) => end >= from && end < to);
    return typeof step?.price === "number" ? (formatCost(locale, kwh * step.price, price.currency) || null) : null;
  });
}
