import { formatDate, language } from "./i18n.js";
import { formatCost, formatEnergy, loadRuns, readMeters, readPrice, runsEnergy } from "./energy-cost.js";

const ACTIVE = new Set(["running", "prepare", "pause"]);
const OUTCOMES = new Set(["finish", "failed"]);
const MINUTE_FACTORS = { min: 1, h: 60, s: 1 / 60, d: 1440 };
const IDLE_MS = 45_000;
const HOLD_REFRESH_MS = 15_000;
const HISTORY_LOOKBACK_MS = 30 * 24 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
// An entry from the printer's own history is the Recorder run of the same name ending this close to it.
const MATCH_MS = 30 * 60_000;
// Bambu Lab's print error "The task was canceled.": a stop from the printer, the app or Home
// Assistant ends the job as `failed`, and this code follows within seconds.
const CANCEL_CODE = "0300_400C";
const CANCEL_MS = 2 * 60_000;
let rotation = Promise.resolve();

function statusKey(value) {
  const state = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (ACTIVE.has(state) || OUTCOMES.has(state) || state === "idle") return state;
  if (state === "init" || state === "slicing") return "prepare";
  return "offline";
}

function numberReading(reading) {
  const value = reading?.state;
  if (typeof value !== "string" || !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function minutesText(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder}m`;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

// A duration's reading in minutes; null without one or in a unit we do not know.
export function minutesOf(reading) {
  const value = numberReading(reading);
  const unit = reading?.attributes?.unit_of_measurement || "min";
  return value === null || !Object.hasOwn(MINUTE_FACTORS, unit) ? null : value * MINUTE_FACTORS[unit];
}

function remainingTime(reading) {
  const minutes = minutesOf(reading);
  if (minutes === null) return null;

  // Home Assistant can represent a whole minute as a fractional hour with rounding noise.
  return minutesText(Math.ceil(minutes - 1e-9));
}

// An entity on the status entity's device: the configured one, else the one with this translation
// key (Bambu Lab's) or entity id suffix, from the frontend's registry.
// The registry is an object of its own until it changes, so each is looked for once.
const FOUND = new WeakMap();
function deviceEntity(hass, item, configured, key, suffix) {
  if (configured) return configured;
  const entities = hass?.entities;
  if (!entities) return null;
  const found = FOUND.get(entities) ?? new Map(), name = `${item.entity} ${key}`;
  if (!found.has(name)) FOUND.set(entities, found.set(name, onDevice(entities, item, key, suffix)));
  return found.get(name);
}
function onDevice(entities, item, key, suffix) {
  const device = entities[item.entity]?.device_id;
  if (!device) return null;
  const found = Object.values(entities).find((entry) => entry.device_id === device
    && (entry.translation_key === key || entry.entity_id?.endsWith(suffix)));
  return found?.entity_id ?? null;
}

// A live enum reading as Home Assistant words it; null when unknown or not reported.
export function stateWords(hass, reading) {
  const value = reading?.state;
  if (typeof value !== "string" || !value.trim() || ["unknown", "unavailable", "none"].includes(value)) return null;
  const text = hass.formatEntityState?.(reading);
  return text && text !== value ? text : value.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function printerSources(hass, item) {
  const p = item.printer ?? {};
  return {
    stage: deviceEntity(hass, item, p.stage, "stage", "_current_stage"),
    layer: deviceEntity(hass, item, p.layer, "current_layer", "_current_layer"),
    layers: deviceEntity(hass, item, p.layers, "total_layers", "_total_layer_count"),
    error: deviceEntity(hass, item, null, "print_error", "_print_error"),
  };
}

function cancelled(hass, item) {
  const reading = hass?.states?.[printerSources(hass, item).error];
  return reading?.state === "on" && reading.attributes?.code === CANCEL_CODE;
}

// What a print tells beside its status: {progress (0-100), stage, layer: [current, total]}, each null when not reported.
export function printReadings(hass, item) {
  const states = hass?.states, printer = printerSources(hass, item);
  const progress = numberReading(states?.[item.printer?.progress]), stage = states?.[printer.stage];
  const current = numberReading(states?.[printer.layer]), total = numberReading(states?.[printer.layers]);
  return {
    progress: progress !== null && progress <= 100 ? progress : null,
    stage: ["printing", "idle"].includes(stage?.state) ? null : stateWords(hass, stage),
    layer: current !== null && total ? [current, total] : null,
  };
}

// The tile's reading: status key, remaining time, progress (0-100) and, while active, the printer's
// stage in Home Assistant's words and the layer as [current, total] (each null when not reported).
export function printerStatus(hass, item) {
  const states = hass?.states;
  let key = statusKey(states?.[item.entity]?.state);
  if (key === "failed" && cancelled(hass, item)) key = "cancelled";
  if (!ACTIVE.has(key)) return { key, remaining: null, progress: null, stage: null, layer: null };

  return { key, remaining: remainingTime(states?.[item.printer?.remaining]), ...printReadings(hass, item) };
}

async function printerSerial(hass, item) {
  if (item.printer.serial?.trim()) return item.printer.serial.trim();
  const entry = await hass.callWS({ type: "config/entity_registry/get", entity_id: item.entity });
  if (entry?.platform !== "bambu_lab" || !entry.device_id) throw new Error("No Bambu Lab printer entity");
  const devices = await hass.callWS({ type: "config/device_registry/list" });
  const printer = devices.find(({ id }) => id === entry.device_id);
  const serial = printer?.identifiers?.find(([domain]) => domain === "bambu_lab")?.[1];
  if (!serial) throw new Error("No Bambu Lab printer serial");
  return serial;
}

function fileEntries(files) {
  if (!Array.isArray(files)) throw new Error("No printer history list");
  return files.flatMap((file) => {
    const name = file?.name ?? file?.filename;
    if (typeof name !== "string" || !name.trim()) return [];
    const { modified, status, started } = file;
    // The Bambu Lab cache reports its local wall time without an offset.
    const wallTime = typeof modified === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+$/.test(modified);
    const timestamp = typeof modified === "number" ? modified * 1000 : Date.parse(wallTime ? `${modified}Z` : modified);
    const start = typeof started === "number" ? new Date(started * 1000) : null;
    return [{ name, date: new Date(timestamp), wallTime: wallTime ? modified : null, status, start }];
  }).sort((a, b) => (Number(b.date) || 0) - (Number(a.date) || 0));
}

function recorderRows(rows = []) {
  return rows.map((row) => {
    const seconds = row.lc ?? row.lu;
    const time = typeof seconds === "number" ? seconds * 1000 : Date.parse(row.last_changed ?? row.last_updated);
    return { time, state: row.s ?? row.state, attributes: row.a ?? row.attributes };
  }).filter(({ time }) => Number.isFinite(time)).sort((a, b) => a.time - b.time);
}

function recorderStates(hass, entityIds, start, end, attributes = false) {
  return hass.callWS({
    type: "history/history_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    entity_ids: entityIds,
    minimal_response: !attributes,
    no_attributes: !attributes,
    significant_changes_only: false,
  });
}

// The Bambu Lab print error entity on the status entity's device, from the frontend's registry.
function errorEntity(hass, item) {
  const entities = hass.entities ?? {};
  const device = entities[item.entity]?.device_id;
  if (!device) return null;
  const found = Object.values(entities).find((entry) => entry.device_id === device
    && (entry.translation_key === "print_error" || entry.entity_id?.endsWith("_print_error")));
  return found?.entity_id ?? null;
}

// Times (ms) at which the printer reported a cancelled task; empty when they cannot be read.
async function cancelTimes(hass, item, start, end) {
  const entity = errorEntity(hass, item);
  if (!entity) return [];
  try {
    const result = await recorderStates(hass, [entity], start, end, true);
    return recorderRows(result?.[entity])
      .filter(({ state, attributes }) => state === "on" && attributes?.code === CANCEL_CODE)
      .map(({ time }) => time);
  } catch {
    return [];
  }
}

// The task name in force at `time` (rows in time order), or null when the task entity had none.
function taskAt(tasks, time) {
  let task;
  for (const row of tasks) {
    if (row.time > time) break;
    task = row.state;
  }
  return typeof task === "string" && task.trim() && !["unknown", "unavailable"].includes(task) ? task : null;
}

async function recorderHistory(hass, item) {
  const taskEntity = item.printer.task;
  const now = Date.now();
  const start = now - HISTORY_LOOKBACK_MS;
  const [result, cancels] = await Promise.all([
    recorderStates(hass, [item.entity, taskEntity], start, now),
    cancelTimes(hass, item, start, now),
  ]);
  const tasks = recorderRows(result?.[taskEntity]);
  const jobs = [];
  let active = false;
  let began = null;
  for (const { time, state } of recorderRows(result?.[item.entity])) {
    let status = statusKey(state);
    const task = taskAt(tasks, time);
    if (status === "failed" && cancels.some((at) => at >= time - 30_000 && at - time <= CANCEL_MS)) status = "cancelled";
    if (active && (OUTCOMES.has(status) || status === "cancelled") && task) {
      jobs.push({ name: task, modified: time / 1000, status, started: began / 1000 });
    }
    // Initialization may be followed by the terminal status of a previous job.
    const next = ACTIVE.has(status) && state.trim().toLowerCase() !== "init";
    if (next && !active) began = time;
    active = next;
  }
  return fileEntries(jobs);
}

async function readHistory(hass, item) {
  const { history_entity: historyEntity, task } = item.printer;
  if (historyEntity) return fileEntries(hass.states?.[historyEntity]?.attributes?.files);

  try {
    const serial = await printerSerial(hass, item);
    const result = await hass.callApi("GET", `bambu_lab/print_history?serial=${encodeURIComponent(serial)}`);
    const files = fileEntries(result?.files);
    if (files.length || !task) return files;
  } catch (error) {
    if (!task) throw error;
  }
  return recorderHistory(hass, item);
}

// A wall time read as UTC (the Bambu Lab cache's) as the instant it names in `timeZone`; twice,
// so a daylight-saving change between the two readings settles. Unchanged without a zone.
function zonedInstant(wallMs, timeZone) {
  if (!timeZone) return wallMs;
  try {
    const format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric",
      month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    const offset = (at) => {
      const part = Object.fromEntries(format.formatToParts(new Date(at)).map(({ type, value }) => [type, Number(value)]));
      return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) - Math.floor(at / 1000) * 1000;
    };
    const first = wallMs - offset(wallMs);
    return wallMs - offset(first);
  } catch {
    return wallMs;
  }
}

// Each entry's index into `runs`: the unclaimed run of the same name whose end is nearest the
// entry's date, within MATCH_MS. Recorder-derived entries are dated at their run's end.
function matchRuns(entries, runs) {
  const claimed = new Set();
  return entries.map(({ name, date }) => {
    let best = null;
    runs.forEach((run, i) => {
      const distance = Math.abs(run.to - date);
      if (run.name !== name || claimed.has(i) || !(distance <= MATCH_MS)) return;
      if (best === null || distance < Math.abs(runs[best].to - date)) best = i;
    });
    if (best !== null) claimed.add(best);
    return best;
  });
}

// Energy of each listed print (SPEC-066): null without a load for this printer or when Energy
// preferences cannot be read, {noMeter} when its meter is not in them (or Energy is not
// configured), else {results} aligned with `entries` (null: none).
async function printEnergy(hass, item, energy, entries, now = Date.now()) {
  const load = energy?.loads?.find((entry) => entry.activity === item.entity);
  if (!load) return null;
  const meters = await readMeters(hass, now);
  if (!meters) return null;
  const meter = meters.find(({ stat }) => stat === load.meter);
  if (!meter) return { noMeter: true };
  // Inference until checked on staging: the cache's wall time is Home Assistant's time zone.
  const timed = entries.map(({ name, date, wallTime }) => ({
    name, date: wallTime ? zonedInstant(Number(date), hass.config?.time_zone) : Number(date),
  }));
  const dates = timed.map(({ date }) => date).filter(Number.isFinite);
  const results = entries.map(() => null);
  const taskEntity = item.printer?.task;
  if (!dates.length || !taskEntity) return { results };
  const start = Math.max(now - HISTORY_LOOKBACK_MS, Math.min(...dates) - DAY_MS);
  const [price, runs, history] = await Promise.all([
    readPrice(hass, energy, hass.config?.currency),
    loadRuns(hass, load, start, now),
    recorderStates(hass, [taskEntity], start, now),
  ]);
  const tasks = recorderRows(history?.[taskEntity]);
  const named = runs.map((run) => ({ ...run, name: taskAt(tasks, run.to) }));
  const matches = matchRuns(timed, named);
  if (matches.every((index) => index === null)) return { results };
  // Only the matched runs are computed; runsEnergy still sees every run, for their neighbours.
  const wanted = new Set(matches.filter((index) => index !== null));
  const energies = await runsEnergy(hass, load, meter, price, runs, now, wanted);
  return { results: matches.map((index) => index === null || !energies[index] ? null
    : { ...energies[index], from: runs[index].from, to: runs[index].to }) };
}

// The sum of the runs that have energy, cost only when every part has one. It includes other
// devices when any part does (kind gross), else it is approximate when any part is.
function energyTotal(results) {
  const shown = results.filter(Boolean);
  if (!shown.length) return null;
  const gross = shown.some(({ kind }) => kind === "gross");
  const approximate = shown.some(({ kind, unpricedKwh }) => kind === "provisional" || kind === "estimate" || unpricedKwh > 0);
  const priced = shown.every(({ cost }) => typeof cost === "number");
  return {
    kwh: shown.reduce((sum, { kwh }) => sum + kwh, 0),
    cost: priced ? shown.reduce((sum, { cost }) => sum + cost, 0) : null,
    currency: shown[0].currency,
    kind: gross ? "gross" : approximate ? "estimate" : "net",
    unpricedKwh: shown.reduce((sum, { unpricedKwh }) => sum + (unpricedKwh || 0), 0),
  };
}


// Calendar day ("2026-12-07") and minutes since its midnight of `date` in `timeZone`.
function wallClock(date, timeZone) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(date).map(({ type, value }) => [type, value]));
    return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
  } catch {
    return null;
  }
}

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
const OUTCOME_WORDS = new Set(["failed", "cancelled"]);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const MARKUP = `
  <style>
    * { box-sizing: border-box; }
    dialog { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none;
      margin: 0; padding: clamp(14px, 3vw, 30px); border: 0; overscroll-behavior: contain;
      color: var(--primary-text-color, #182334); background: var(--primary-background-color, #eef2f7);
      font: 17px/1.4 system-ui, sans-serif; font-variant-numeric: tabular-nums; }
    dialog::backdrop { background: var(--primary-background-color, #151515); }
    header { position: sticky; inset-block-start: 0; z-index: 2; display: flex; flex-wrap: wrap;
      align-items: center; gap: 12px 24px; padding-block-end: 18px; background: var(--primary-background-color, #eef2f7); }
    h2, h3, p, ol { margin: 0; }
    h2 { font-size: clamp(22px, 4vw, 34px); font-weight: 600; }
    button { color: inherit; background: var(--card-background-color, #fff); font: inherit;
      padding: 10px 18px; min-height: 48px; border: 1px solid var(--divider-color, #ccc);
      border-radius: 12px; cursor: pointer; touch-action: manipulation; }
    button:focus-visible { outline: 3px solid var(--primary-color, #1769a4); outline-offset: 3px; }
    .sum { margin-inline-start: auto; display: flex; flex-wrap: wrap; gap: 8px 28px; }
    .figure { display: flex; flex-direction: column; align-items: flex-end; }
    .figure b { font-size: clamp(20px, 2.6vw, 28px); font-weight: 500; white-space: nowrap; }
    .figure span, .muted, .date, .day-total, .note, p { color: var(--secondary-text-color, #526074); }
    .figure span { font-size: 14px; }
    .panel { border: 1px solid var(--divider-color, #ccc); border-radius: 18px;
      padding: 6px clamp(12px, 2.5vw, 26px) 18px; background: var(--card-background-color, #fff); }
    .panel > p[role="status"] { padding-block-start: 12px; }
    section { padding-block-start: 18px; }
    .day-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; padding-block-end: 6px;
      border-block-end: 1px solid var(--divider-color, #ccc); }
    h3 { font-size: 21px; font-weight: 600; }
    .day-total { margin-inline-start: auto; font-size: 15px; }
    .axis { position: relative; height: 44px; margin: 12px 0 4px; }
    .track, .block, .grid { position: absolute; inset-block-start: 8px; height: 22px; }
    .track { inset-inline: 0; border-radius: 6px; background: color-mix(in srgb, currentColor 5%, transparent); }
    .grid { width: 1px; background: color-mix(in srgb, currentColor 8%, transparent); }
    .tick { position: absolute; inset-block-start: 34px; font-size: 12px; transform: translateX(-50%);
      color: var(--secondary-text-color, #526074); }
    .block { min-width: 4px; border-radius: 5px; background: var(--primary-color, #1769a4); }
    .block[data-status="failed"] { background: var(--error-color, #db4437); }
    .block[data-status="cancelled"] { background: repeating-linear-gradient(135deg,
      var(--secondary-text-color, #888) 0 5px, transparent 5px 10px); }
    ol { list-style: none; padding: 0; }
    li { display: grid; grid-template-columns: 12px minmax(0, 1fr) 7.5em 4.5em 7.5em 6.5em; column-gap: 18px;
      align-items: baseline; padding-block: 9px; }
    li + li { border-block-start: 1px solid var(--divider-color, #ccc); }
    .dot { width: 10px; height: 10px; border-radius: 50%; align-self: start; margin-block-start: 0.45em;
      background: var(--primary-color, #1769a4); }
    [data-status="failed"] .dot { background: var(--error-color, #db4437); }
    [data-status="cancelled"] .dot { background: transparent; border: 2px solid var(--secondary-text-color, #888); }
    .what { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; min-inline-size: 0; }
    .name { font-weight: 600; overflow-wrap: anywhere; }
    .status { font-size: 14px; color: var(--secondary-text-color, #526074); }
    [data-status="failed"] .status { color: var(--error-color, #db4437); }
    .num { text-align: end; white-space: nowrap; }
    .times { color: var(--secondary-text-color, #526074); }
    .energy small { display: block; font-size: 13px; white-space: normal; color: var(--secondary-text-color, #526074); }
    .note { margin-block-start: 12px; font-size: 15px; }
    @media (max-width: 720px) {
      li { display: flex; flex-wrap: wrap; gap: 2px 14px; }
      .what { flex: 1 1 calc(100% - 30px); }
      .times { margin-inline-start: 26px; }
      .num:empty { display: none; }
    }
    [hidden] { display: none; }
  </style>
  <dialog aria-labelledby="printer-history">
    <header>
      <button type="button" autofocus></button>
      <h2 id="printer-history"></h2>
      <div class="sum" hidden></div>
    </header>
    <div class="panel">
      <p role="status"></p>
      <div class="days" hidden></div>
    </div>
  </dialog>
`;

export function openPrinter({ getHass, item, lang, t, trigger, rotationHold, energy, onClose }) {
  const host = document.createElement("div");
  for (const name of ["data-own-tap", "data-own-swipe", "data-ramka-printer"]) host.setAttribute(name, "");
  const theme = getComputedStyle(trigger);
  for (const name of ["--primary-text-color", "--secondary-text-color", "--primary-color", "--error-color",
    "--primary-background-color", "--card-background-color", "--divider-color"]) {
    const value = theme.getPropertyValue(name);
    if (value) host.style.setProperty(name, value);
  }
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = MARKUP;
  const dialog = root.querySelector("dialog");
  const dismiss = root.querySelector("button");
  const notice = root.querySelector("p");
  const days = root.querySelector(".days");
  const sum = root.querySelector(".sum");
  const locale = () => lang ? { language: lang } : getHass();
  const label = (key) => t(locale(), `card.printer.${key}`);
  let closed = false;
  let idle;
  let lastHold;
  let held = false;

  function close(restore = true) {
    if (closed) return;
    closed = true;
    clearTimeout(idle);
    if (held && rotationHold?.timer) {
      rotation = rotation.then(() => getHass().callService("timer", "cancel", {
        entity_id: rotationHold.timer,
      })).catch(() => {});
    }
    window.removeEventListener("location-changed", navigation);
    window.removeEventListener("popstate", navigation);
    if (dialog.open) dialog.close?.();
    host.remove();
    onClose?.();
    if (restore && trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  const navigation = () => close(false);
  const renew = () => {
    clearTimeout(idle);
    idle = setTimeout(close, IDLE_MS);
    if (!rotationHold?.start || (lastHold !== undefined && Date.now() - lastHold < HOLD_REFRESH_MS)) return;
    lastHold = Date.now();
    rotation = rotation.then(() => {
      if (closed || !getHass().callService) return;
      held = true;
      return getHass().callService("script", rotationHold.start.replace(/^script\./, ""));
    }).catch(() => {});
  };

  // The cache's wall times are read as UTC; Recorder times in the zone the user's profile shows.
  const serverZone = () => getHass().locale?.time_zone === "server" ? getHass().config?.time_zone : undefined;
  const zoneOf = (entry) => entry.wallTime ? "UTC" : serverZone();
  const clockText = (date, timeZone) => formatDate(locale(), date, { hour: "2-digit", minute: "2-digit", timeZone });

  function dayTitle(day, timeZone, date) {
    const today = wallClock(new Date(), serverZone())?.day;
    const yesterday = wallClock(new Date(Date.now() - DAY_MS), serverZone())?.day;
    if (day === today) return label("today");
    if (day === yesterday) return label("yesterday");
    const weekday = formatDate(locale(), date, { weekday: "long", timeZone });
    return weekday.charAt(0).toLocaleUpperCase(language(locale())) + weekday.slice(1);
  }

  // Entries grouped by the calendar day they ended, newest first; undated entries last.
  function groupDays(files) {
    const groups = [];
    for (const [index, entry] of files.entries()) {
      const timeZone = zoneOf(entry);
      const dated = Number.isFinite(Number(entry.date));
      const end = dated ? wallClock(entry.date, timeZone) : null;
      const key = end?.day ?? "";
      let group = groups.find((candidate) => candidate.key === key);
      if (!group) groups.push(group = { key, timeZone, date: entry.date, entries: [] });
      group.entries.push({ entry, index, end });
    }
    return groups.sort((a, b) => (b.key || "0").localeCompare(a.key || "0"));
  }

  function axis(group) {
    const blocks = group.entries.flatMap(({ entry, end }) => {
      const start = entry.start && Number.isFinite(Number(entry.start)) ? wallClock(entry.start, group.timeZone) : null;
      if (!start || !end) return [];
      const from = start.day === end.day ? start.minutes : 0;
      const block = element("span", "block");
      block.dataset.status = entry.status ?? "";
      block.style.insetInlineStart = `${from / 14.4}%`;
      block.style.width = `${Math.max(0, end.minutes - from) / 14.4}%`;
      return [block];
    });
    if (!blocks.length) return null;
    const line = element("div", "axis");
    line.setAttribute("aria-hidden", "true");
    line.append(element("span", "track"));
    for (const hour of HOURS) {
      const grid = element("span", "grid");
      grid.style.insetInlineStart = `${hour / 0.24}%`;
      const tick = element("span", "tick", String(hour).padStart(2, "0"));
      tick.style.insetInlineStart = `${hour / 0.24}%`;
      line.append(grid, tick);
    }
    line.append(...blocks);
    return line;
  }

  function historyRow({ entry }) {
    const { name, date, wallTime, status, start } = entry;
    const timeZone = zoneOf(entry);
    const row = element("li");
    row.dataset.status = status ?? "";
    const what = element("div", "what");
    what.append(element("span", "name", name));
    if (OUTCOME_WORDS.has(status)) what.append(element("span", "status", label(status)));
    row.append(element("span", "dot"), what);
    const times = element("span", "num times");
    const ended = Number.isFinite(Number(date));
    const began = start && Number.isFinite(Number(start)) && ended && start <= date;
    if (ended) {
      const time = element("time", "", clockText(date, timeZone));
      time.dateTime = wallTime ?? date.toISOString();
      if (began) times.append(`${clockText(start, timeZone)}–`);
      times.append(time);
    }
    const duration = element("span", "num duration",
      began ? minutesText(Math.max(0, Math.round((date - start) / 60_000))) : "");
    row.append(times, duration, element("span", "num energy"), element("span", "num cost"));
    return row;
  }

  function renderHistory(files) {
    const rows = [];
    const sections = groupDays(files).map((group) => {
      const section = element("section");
      if (group.key) {
        const head = element("div", "day-head");
        head.append(element("h3", "", dayTitle(group.key, group.timeZone, group.date)),
          element("span", "date", formatDate(locale(), group.date, { day: "numeric", month: "long", timeZone: group.timeZone })),
          element("span", "day-total"));
        section.append(head);
        const line = axis(group);
        if (line) section.append(line);
      }
      const list = element("ol");
      list.setAttribute("role", "list");
      for (const part of group.entries) {
        const row = historyRow(part);
        rows[part.index] = row;
        list.append(row);
      }
      section.append(list);
      section.indices = group.entries.map(({ index }) => index);
      return section;
    });
    days.replaceChildren(...sections);
    return { rows, sections };
  }

  function figure(value, caption, className) {
    const box = element("div", `figure ${className}`);
    box.append(element("b", "", value), element("span", "", caption));
    return box;
  }

  const approx = ({ kind, unpricedKwh }) => kind === "provisional" || kind === "estimate" || unpricedKwh > 0;
  const energyText = (result) => {
    const text = formatEnergy(locale(), result.kwh);
    return text && approx(result) ? `≈ ${text}` : text;
  };

  function showEnergy({ noMeter, results }, { rows, sections }) {
    if (noMeter) {
      days.after(element("p", "note", t(locale(), "card.energy.noMeter")));
      return;
    }
    // "With other devices" goes on the rows only when some rows are without it; else the header says it once.
    const mixed = new Set(results.filter(Boolean).map(({ kind }) => kind === "gross")).size > 1;
    results.forEach((result, i) => {
      if (!result || !rows[i]) return;
      const text = energyText(result);
      if (!text) return;
      const cell = rows[i].querySelector(".energy");
      cell.textContent = text;
      if (mixed && result.kind === "gross") cell.append(element("small", "", t(locale(), "card.energy.withOthers")));
      const cost = formatCost(locale(), result.cost, result.currency);
      const costCell = rows[i].querySelector(".cost");
      costCell.textContent = cost || "—";
      costCell.classList.toggle("muted", !cost);
    });
    for (const section of sections) {
      const total = energyTotal(section.indices.map((i) => results[i]));
      const place = section.querySelector(".day-total");
      if (!total || !place) continue;
      place.textContent = [energyText(total), formatCost(locale(), total.cost, total.currency)].filter(Boolean).join(" ");
    }
    const total = energyTotal(results);
    const text = total ? energyText(total) : "";
    if (!text) return;
    const caption = total.kind === "gross" ? t(locale(), "card.energy.withOthers") : label("energy");
    sum.append(figure(text, caption, "total"));
    const cost = formatCost(locale(), total.cost, total.currency);
    if (cost) sum.append(figure(cost, label("cost"), "total-cost"));
  }

  root.querySelector("h2").textContent = label("history");
  dismiss.textContent = label("close");
  notice.textContent = label("loading");
  dismiss.addEventListener("click", () => close());
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
  for (const event of ["pointerdown", "keydown", "click", "scroll"]) dialog.addEventListener(event, renew);

  window.addEventListener("location-changed", navigation);
  window.addEventListener("popstate", navigation);
  document.body.append(host);
  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute("open", "");
  dismiss.focus({ preventScroll: true });
  renew();

  readHistory(getHass(), item).then((files) => {
    if (closed) return;
    if (!files.length) {
      notice.textContent = label("empty");
      return;
    }
    // A cache entry's end is a wall time read as UTC; its start (epoch seconds) moves to the same frame.
    const timeZone = getHass().config?.time_zone;
    const shown = files.map((entry) => entry.wallTime && entry.start
      ? { ...entry, start: new Date(Number(entry.start) + Number(entry.date) - zonedInstant(Number(entry.date), timeZone)) }
      : entry);
    const rendered = renderHistory(shown);
    sum.replaceChildren(figure(String(files.length), label("prints"), "count"));
    sum.hidden = false;
    days.hidden = false;
    notice.hidden = true;
    // Energy fills in afterwards; the list never waits on it, and a failed reading leaves it out.
    if (energy) printEnergy(getHass(), item, energy, files).then((found) => {
      if (!closed && found) showEnergy(found, rendered);
    }).catch(() => {});
  }).catch(() => {
    if (!closed) notice.textContent = label("error");
  });
  return { close };
}
