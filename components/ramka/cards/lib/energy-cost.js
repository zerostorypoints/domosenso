// Energy and cost of metered devices (SPEC-066): pure maths first, then the readers that fetch
// Home Assistant's Energy preferences, statistics and history. No rounding here: callers round
// only for display, so sums of parts stay consistent. Times are epoch milliseconds.

import { language } from "./i18n.js";

// Number formats follow the card language; a plain tag such as "de-CH" is used as given. SI unit symbols are not text.
const NUMBER_LOCALES = { en: "en-GB", de: "de-CH", pl: "pl-PL" };
const KWH = "kWh";
const WH = "Wh";
const tagOf = (locale) => typeof locale === "string" ? locale : NUMBER_LOCALES[language(locale)];
const fixed = (locale, value, digits) => new Intl.NumberFormat(tagOf(locale), {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
}).format(value);

// kWh with two decimals; whole Wh below 100 Wh, decided after rounding to Wh (0.0996 kWh reads
// "0.10 kWh"). Negative energy reads 0; a non-number gives "" so callers can leave it out.
export function formatEnergy(locale, kwh) {
  if (typeof kwh !== "number" || !Number.isFinite(kwh)) return "";
  const wh = Math.max(0, Math.round(kwh * 1000));
  return wh < 100 ? `${fixed(locale, wh, 0)} ${WH}` : `${fixed(locale, Math.max(0, kwh), 2)} ${KWH}`;
}

// Two decimals and the currency code as the price entity gives it; a non-zero cost below 0.005 reads "< 0.01".
// A negative cost reads 0 (no "-0.00"); a non-number gives "".
export function formatCost(locale, cost, currency) {
  if (typeof cost !== "number" || !Number.isFinite(cost)) return "";
  const value = Math.max(0, cost);
  const shown = value > 0 && value < 0.005 ? `< ${fixed(locale, 0.01, 2)}` : fixed(locale, value, 2);
  return `${shown} ${currency}`;
}

// "0.21 kWh \u00b7 0.06 CHF"; prefixed "\u2248 " when provisional, estimated or partly unpriced. A
// part that cannot be shown is left out; "" when neither can.
export function energyLine(locale, t, { kwh, cost, currency, kind, unpricedKwh }) {
  const approximate = kind === "provisional" || kind === "estimate" || unpricedKwh > 0;
  const parts = [formatEnergy(locale, kwh), formatCost(locale, cost, currency)].filter(Boolean);
  if (!parts.length) return "";
  let line = parts.join(" \u00b7 ");
  if (kind === "gross") line += ` ${t(locale, "card.energy.withOthers")}`;
  return approximate ? `\u2248 ${line}` : line;
}

const ENERGY_FACTOR = { kWh: 1, MWh: 0.001, Wh: 1000 };
// Subunits of the home currency; the price is divided by 100 to reach the currency.
const SUBUNITS = new Set(["ct", "c", "Rp.", "Rp", "\u00f6re", "gr"]);
const ISO_CURRENCY = /^[A-Z]{3}$/;

// "<money>/<energy>" → currency and the factor that turns the entity's number into currency per kWh.
export function parsePriceUnit(unit, haCurrency) {
  const [money, energy, ...rest] = String(unit ?? "").split("/").map((part) => part.trim());
  if (rest.length || !money || !Object.hasOwn(ENERGY_FACTOR, energy)) return null;
  if (ISO_CURRENCY.test(money)) return { currency: money, factor: ENERGY_FACTOR[energy] };
  if (SUBUNITS.has(money) && haCurrency) return { currency: haCurrency, factor: ENERGY_FACTOR[energy] * 0.01 };
  return null;
}

// A state text or a statistics mean; empty text and non-numbers ("unavailable") are no value.
const numberOf = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const priceOf = (state, factor) => {
  const value = numberOf(state);
  return value === null ? null : value * factor;
};

// History rows (sorted by time) → intervals in which one price holds; null where it is unknown.
export function priceSteps(rows, start, factor) {
  const steps = [];
  if (!rows.length || start < rows[0].t) {
    steps.push({ from: start, to: rows.length ? rows[0].t : Infinity, price: null });
  }
  rows.forEach((row, i) => {
    steps.push({ from: row.t, to: i + 1 < rows.length ? rows[i + 1].t : Infinity, price: priceOf(row.s, factor) });
  });
  return steps;
}

// Each bucket is priced at the step in force at its start; both lists in time order. Counters can step back (meter
// replaced, reset), so a negative change is ignored rather than refunded.
export function rangeCost(buckets, steps) {
  let kwh = 0;
  let cost = 0;
  let unpricedKwh = 0;
  // Both lists are in time order, so one index walks the steps (cheap for 60 days of hours
  // against a 15-minute tariff).
  let j = 0;
  for (const bucket of buckets) {
    const change = Math.max(0, bucket.change);
    while (j < steps.length && bucket.start >= steps[j].to) j += 1;
    const step = j < steps.length && bucket.start >= steps[j].from ? steps[j] : null;
    kwh += change;
    if (step && step.price !== null) cost += change * step.price;
    else unpricedKwh += change;
  }
  return { kwh, cost: steps.some((s) => s.price !== null) ? cost : null, unpricedKwh };
}

// Cuts the buckets that straddle [from, to) to the time share inside it; buckets outside drop out.
export function prorate(buckets, from, to, bucketMs) {
  const out = [];
  for (const bucket of buckets) {
    const overlap = Math.min(bucket.start + bucketMs, to) - Math.max(bucket.start, from);
    if (overlap > 0) out.push({ start: bucket.start, change: bucket.change * Math.min(1, overlap / bucketMs) });
  }
  return out;
}

export function median(values) {
  const sorted = values.map(numberOf).filter((v) => v !== null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Energy of one run of a load that shares a meter: gross window energy minus what the other
// devices drew (baseline power × hours). A home-supplied estimate replaces an implausible result.
export function runNet({ grossKwh, hours, before, after, estimate }) {
  let result = { kwh: grossKwh, kind: "gross" };
  if (before !== null && before !== undefined) {
    const complete = after !== null && after !== undefined;
    const baseline = complete ? (before + after) / 2 : before;
    const net = grossKwh - (baseline * hours) / 1000;
    if (net > 0) result = { kwh: net, kind: complete ? "net" : "provisional" };
  }
  if (estimate) {
    const expected = estimate.start_kwh + estimate.per_hour_kwh * hours;
    const tolerance = estimate.tolerance ?? 0.4;
    if (Number.isFinite(expected) && expected > 0 && Math.abs(result.kwh - expected) / expected > tolerance) {
      return { kwh: expected, kind: "estimate" };
    }
  }
  return result;
}

// --- Home Assistant readers ---

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const FIVE_MIN = 5 * MIN;
const METERS_TTL = MIN;
const metersCache = new WeakMap();

// A time Home Assistant gives: seconds (compressed history: lu, lc), milliseconds (statistics)
// or an ISO string (older answers).
function millis(value, unit) {
  if (typeof value === "number") return unit === "s" ? value * 1000 : value;
  const t = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(t) ? null : t;
}

const isoOf = (t) => new Date(t).toISOString();

// Recorder history of entities as {t, s} rows in time order; the first row is the state in force
// at the start of the window.
async function historyRows(hass, entityId, start, end) {
  const result = await hass.callWS({
    type: "history/history_during_period",
    start_time: isoOf(start),
    end_time: isoOf(end),
    entity_ids: [entityId],
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  });
  const rows = Array.isArray(result?.[entityId]) ? result[entityId] : [];
  return rows.map((row) => ({
    t: row.lu != null ? millis(row.lu, "s") : row.lc != null ? millis(row.lc, "s")
      : millis(row.last_updated ?? row.last_changed),
    s: row.s ?? row.state,
  })).filter((row) => row.t !== null).sort((a, b) => a.t - b.t);
}

async function statisticRows(hass, statisticId, start, end, period, type) {
  const result = await hass.callWS({
    type: "recorder/statistics_during_period",
    start_time: isoOf(start),
    end_time: isoOf(end),
    statistic_ids: [statisticId],
    period,
    types: [type],
    ...(type === "change" ? { units: { energy: "kWh" } } : {}),
  });
  const rows = Array.isArray(result?.[statisticId]) ? result[statisticId] : [];
  return rows.map((row) => ({ start: millis(row.start), value: row[type] }))
    .filter((row) => row.start !== null).sort((a, b) => a.start - b.start);
}

const energyBuckets = (rows) => rows.map((row) => ({ start: row.start, change: numberOf(row.value) ?? 0 }));

// Statistics resolution for a range: 5-minute up to 2 days, hourly up to 60 days, daily beyond.
export function statisticsPeriod(start, end) {
  const length = end - start;
  if (length <= 2 * DAY) return "5minute";
  if (length <= 60 * DAY) return "hour";
  return "day";
}

const isEntityId = (id) => typeof id === "string" && id !== "" && !id.includes(":");

// The metered devices of Energy preferences: {stat, name, entity, deviceId, rate}. An external
// statistic ("tibber:energy") has no entity and no device; `rate` is the entry's power statistic
// (`stat_rate`), or null. [] when Energy is not configured (Home Assistant answers not_found "No
// prefs") or lists no device; null when the preferences cannot be read (any other error), so a
// caller can tell "no meter" from "unknown". Cached per connection for 60 s; an error is not cached.
export async function readMeters(hass, now = Date.now()) {
  const key = hass?.connection;
  const cached = key && typeof key === "object" ? metersCache.get(key) : undefined;
  if (cached && now - cached.at < METERS_TTL) return cached.meters;
  let prefs;
  try {
    prefs = await hass.callWS({ type: "energy/get_prefs" });
  } catch (error) {
    if (error?.code !== "not_found") return null;
    prefs = null;
  }
  const list = Array.isArray(prefs?.device_consumption) ? prefs.device_consumption : [];
  const meters = list.filter((d) => typeof d?.stat_consumption === "string" && d.stat_consumption).map((d) => {
    const stat = d.stat_consumption;
    const entity = isEntityId(stat) ? stat : null;
    const deviceId = (entity && hass.entities?.[entity]?.device_id) || null;
    const name = d.name || (entity && hass.states?.[entity]?.attributes?.friendly_name) || stat;
    const rate = typeof d.stat_rate === "string" && d.stat_rate ? d.stat_rate : null;
    return { stat, name, entity, deviceId, rate };
  });
  if (key && typeof key === "object") metersCache.set(key, { at: now, meters });
  return meters;
}

// The meter of a power entity: the one whose power statistic (`stat_rate`) is that entity, which
// tells the channels of a multi-channel device apart; else the meter on the same Home Assistant
// device. Null when none matches or `meters` is null.
export function meterForPower(hass, meters, powerEntity) {
  if (!Array.isArray(meters)) return null;
  const byRate = meters.find((meter) => meter.rate === powerEntity);
  if (byRate) return byRate;
  const deviceId = hass?.entities?.[powerEntity]?.device_id;
  if (!deviceId) return null;
  return meters.find((meter) => meter.deviceId === deviceId) ?? null;
}

// The grid imports of Energy preferences in both shapes Home Assistant has used: the legacy grid
// source with a `flow_from` list (each entry one import), and the unified grid source of storage
// minor version 3 (HA 2026.x migrates to it), where the source itself is one import when it has
// `stat_energy_from` and carries the prices. Same reading as pocket's lib/energy.js
// energySources(), copied rather than imported because components do not share files.
function gridImports(prefs) {
  const sources = Array.isArray(prefs?.energy_sources) ? prefs.energy_sources : [];
  return sources.filter((s) => s?.type === "grid").flatMap((s) => [
    ...(Array.isArray(s.flow_from) ? s.flow_from.filter((f) => f && typeof f === "object") : []),
    ...(typeof s.stat_energy_from === "string" && s.stat_energy_from ? [s] : []),
  ]);
}

function entityPrice(hass, entity, haCurrency) {
  const unit = parsePriceUnit(hass?.states?.[entity]?.attributes?.unit_of_measurement, haCurrency);
  return unit ? { entity, ...unit } : null;
}

// The price: the home's `energy.price` entity, else the grid's price when the grid has exactly one
// import and it carries an entity or a fixed price; otherwise (or on any error) null.
export async function readPrice(hass, energyConfig, haCurrency) {
  try {
    if (energyConfig?.price) return entityPrice(hass, energyConfig.price, haCurrency);
    const prefs = await hass.callWS({ type: "energy/get_prefs" });
    const imports = gridImports(prefs);
    if (imports.length !== 1) return null;
    const [flow] = imports;
    if (flow.entity_energy_price) return entityPrice(hass, flow.entity_energy_price, haCurrency);
    if (Number.isFinite(flow.number_energy_price) && haCurrency) {
      return { fixed: flow.number_energy_price, currency: haCurrency, factor: 1 };
    }
    return null;
  } catch {
    return null;
  }
}

// Price steps over [start, end): the entity's history, and before the history begins (purged)
// its hourly mean statistics. Null without a price or when the price cannot be read.
export async function readPriceSteps(hass, price, start, end) {
  if (!price) return null;
  if (price.fixed !== undefined) return [{ from: start, to: Infinity, price: price.fixed * price.factor }];
  try {
    const rows = await historyRows(hass, price.entity, start, end);
    const firstT = rows.length ? rows[0].t : end;
    let older = [];
    if (firstT > start) {
      const means = await statisticRows(hass, price.entity, start, firstT, "hour", "mean");
      older = means.filter((row) => row.start < firstT).map((row) => ({ t: row.start, s: row.value }));
    }
    return priceSteps([...older, ...rows], start, price.factor);
  } catch {
    return null;
  }
}

// Cost from priced buckets: null without steps, and null when no energy at all was priced, so a
// caller never shows such a cost as 0.
function costOf(buckets, steps) {
  const r = rangeCost(buckets, steps ?? []);
  const cost = !steps || (r.kwh > 0 && r.unpricedKwh >= r.kwh) ? null : r.cost;
  return { kwh: r.kwh, cost, unpricedKwh: r.unpricedKwh };
}

// Energy and cost of a meter over [start, end) from long-term statistics. Null when the
// statistics cannot be read; cost null without a price.
export async function meterRange(hass, meter, price, start, end) {
  let buckets;
  try {
    buckets = energyBuckets(await statisticRows(hass, meter.stat, start, end, statisticsPeriod(start, end), "change"));
  } catch {
    return null;
  }
  const steps = await readPriceSteps(hass, price, start, end);
  return { ...costOf(buckets, steps), currency: price?.currency ?? null };
}

const stateSet = (list, fallback) => new Set((list ?? fallback).map((s) => String(s).trim().toLowerCase()));

// Runs of a load from its activity entity's history: from the first active state to the next
// finished state (pauses included). A run still going at `end` ends there, finished: false.
// Callers pass min(end, now) as `end`, so a run still going ends at the present, not in the future.
export async function loadRuns(hass, load, start, end) {
  const active = stateSet(load.active, ["prepare", "running", "pause"]);
  const finished = stateSet(load.finished, ["finish", "failed"]);
  let rows;
  try {
    rows = await historyRows(hass, load.activity, start, end);
  } catch {
    return [];
  }
  const runs = [];
  let from = null;
  for (const { t, s } of rows) {
    const state = String(s ?? "").trim().toLowerCase();
    if (from === null && active.has(state)) from = Math.max(t, start);
    else if (from !== null && finished.has(state)) {
      runs.push({ from, to: t, finished: true });
      from = null;
    }
  }
  if (from !== null) runs.push({ from, to: end, finished: false });
  return runs;
}

// The meter's power entity: its Energy-preferences power statistic (`stat_rate`) when that is an
// entity id, else the first entity on the meter's device whose state has device_class power.
function powerEntityOf(hass, meter) {
  if (isEntityId(meter?.rate)) return meter.rate;
  const deviceId = meter?.deviceId;
  if (!deviceId) return null;
  return Object.keys(hass.entities ?? {}).find((id) => hass.entities[id]?.device_id === deviceId
    && hass.states?.[id]?.attributes?.device_class === "power") ?? null;
}

// Median power over [a, b): the state in force at a and every change inside.
function medianPower(rows, a, b) {
  const values = [];
  let atStart;
  for (const row of rows) {
    if (row.t <= a) atStart = row.s;
    else if (row.t < b) values.push(row.s);
  }
  if (atStart !== undefined) values.push(atStart);
  return median(values);
}

// Energy and cost of one run of a load on a shared meter (SPEC-066, "Loads on a shared meter").
// `previous` is the run before it, with the `before` baseline its own runEnergy returned: when
// the 10 minutes before this run overlap that run's window, its baseline is reused. `now` decides
// whether the after-baseline (minutes 30-45 after the end) exists yet. `next` is the run after
// it, if any: when it starts before 45 minutes have passed, there is no after-baseline (those
// minutes belong to the next run).
// Result {kwh, cost, currency, kind, unpricedKwh, before}; kind net, provisional, gross or
// estimate. Missing power history only means no baseline (kind gross). A run older than the fine
// data (no 5-minute statistics covering it: purged) gets the load's estimate, or null without
// one; null also when the statistics cannot be read.
// Reads, in order and only when used: the 5-minute statistics; then the price (also for an
// estimate); then power in [from - 10 min, from) unless the previous run's baseline is reused, and
// in [to + 30 min, to + 45 min) once settled. A failed power read only means no baseline.
export async function runEnergy(hass, load, meter, price, run, now = Date.now(), previous = undefined, next = undefined) {
  const { from, to } = run;
  const hours = (to - from) / HOUR;
  const estimate = load?.estimate;
  const currency = price?.currency ?? null;
  const expected = estimate ? estimate.start_kwh + estimate.per_hour_kwh * hours : null;
  let stats;
  try {
    stats = await statisticRows(hass, meter.stat, Math.floor(from / FIVE_MIN) * FIVE_MIN, to, "5minute", "change");
  } catch {
    return null;
  }
  if (!(stats.length > 0 && stats[0].start <= from)) {
    if (!(Number.isFinite(expected) && expected > 0)) return null;
    const steps = await readPriceSteps(hass, price, from, to);
    return { ...costOf([{ start: to, change: expected }], steps), currency, kind: "estimate", before: null };
  }
  const buckets = prorate(energyBuckets(stats), from, to, FIVE_MIN);
  const power = powerEntityOf(hass, meter);
  const overlaps = previous && previous.before !== undefined && previous.to + 10 * MIN > from;
  const settled = now >= to + 45 * MIN && !(next && next.from < to + 45 * MIN);
  const window = async (a, b) => {
    try {
      return medianPower(await historyRows(hass, power, a, b), a, b);
    } catch {
      return null;
    }
  };
  const [steps, ownBefore, after] = await Promise.all([
    readPriceSteps(hass, price, from, to),
    power && !overlaps ? window(from - 10 * MIN, from) : null,
    power && settled ? window(to + 30 * MIN, to + 45 * MIN) : null,
  ]);
  const before = overlaps ? previous.before : ownBefore;
  const grossKwh = buckets.reduce((sum, b) => sum + Math.max(0, b.change), 0);
  const result = runNet({ grossKwh, hours, before, after, estimate });
  // Spread the run energy over the buckets in proportion to their gross energy. The first bucket
  // starts before the run; its share inside the run is priced at the run's start.
  const priced = result.kind !== "gross" && grossKwh <= 0
    ? [{ start: to, change: result.kwh }]
    : buckets.map((b) => ({ start: Math.max(b.start, from),
      change: result.kind === "gross" ? b.change : (Math.max(0, b.change) * result.kwh) / grossKwh }));
  const { cost, unpricedKwh } = costOf(priced, steps);
  return { kwh: result.kwh, cost, currency, kind: result.kind, unpricedKwh, before };
}

// Energy of a load's runs, walked in time order: each run gets the run before it (with the
// baseline its own result carried) and the run after it. A run still going (finished: false)
// has no energy yet, null. Results come in the order of `runs`.
// `wanted` (a Set of indices into `runs`) limits the work: only those runs get a result (others
// null), and the only other runs computed are the ones whose baseline a wanted run reuses: the
// chain of runs before it that each end less than 10 minutes before the next starts. `runs`
// stays the full list, so every run still sees its true neighbours. Without `wanted`, every run.
export async function runsEnergy(hass, load, meter, price, runs, now = Date.now(), wanted = undefined) {
  const order = runs.map((_, i) => i).sort((a, b) => runs[a].from - runs[b].from);
  const results = runs.map(() => null);
  const needed = new Set();
  order.forEach((i, k) => {
    if (wanted && !wanted.has(i)) return;
    needed.add(i);
    for (let j = k; j > 0 && runs[order[j - 1]].to + 10 * MIN > runs[order[j]].from; j -= 1) needed.add(order[j - 1]);
  });
  let previous;
  for (const [k, i] of order.entries()) {
    const run = runs[i];
    if (!needed.has(i)) {
      previous = undefined;
      continue;
    }
    const next = k + 1 < order.length ? runs[order[k + 1]] : undefined;
    const result = run.finished === false ? null : await runEnergy(hass, load, meter, price, run, now, previous, next);
    if (!wanted || wanted.has(i)) results[i] = result;
    previous = result ? { ...run, before: result.before } : undefined;
  }
  return results;
}
