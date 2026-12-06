import { formatDate, language } from "./i18n.js";
import { energyLine, loadRuns, readMeters, readPrice, runsEnergy } from "./energy-cost.js";

const ACTIVE = new Set(["running", "prepare", "pause"]);
const OUTCOMES = new Set(["finish", "failed"]);
const MINUTE_FACTORS = { min: 1, h: 60, s: 1 / 60, d: 1440 };
const IDLE_MS = 45_000;
const HOLD_REFRESH_MS = 15_000;
const HISTORY_LOOKBACK_MS = 30 * 24 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
// An entry from the printer's own history is the Recorder run of the same name ending this close to it.
const MATCH_MS = 30 * 60_000;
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

function remainingTime(reading) {
  const value = numberReading(reading);
  const unit = reading?.attributes?.unit_of_measurement || "min";
  if (value === null || !Object.hasOwn(MINUTE_FACTORS, unit)) return null;

  // Home Assistant can represent a whole minute as a fractional hour with rounding noise.
  const minutes = Math.ceil(value * MINUTE_FACTORS[unit] - 1e-9);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder}m`;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

export function printerStatus(hass, item) {
  const states = hass?.states;
  const key = statusKey(states?.[item.entity]?.state);
  if (!ACTIVE.has(key)) return { key, remaining: null, progress: null };

  const progress = numberReading(states?.[item.printer?.progress]);
  return {
    key,
    remaining: remainingTime(states?.[item.printer?.remaining]),
    progress: progress !== null && progress <= 100 ? progress : null,
  };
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
    const { modified, status } = file;
    // The Bambu Lab cache reports its local wall time without an offset.
    const wallTime = typeof modified === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+$/.test(modified);
    const timestamp = typeof modified === "number" ? modified * 1000 : Date.parse(wallTime ? `${modified}Z` : modified);
    return [{ name, date: new Date(timestamp), wallTime: wallTime ? modified : null, status }];
  }).sort((a, b) => (Number(b.date) || 0) - (Number(a.date) || 0));
}

function recorderRows(rows = []) {
  return rows.map((row) => {
    const seconds = row.lc ?? row.lu;
    const time = typeof seconds === "number" ? seconds * 1000 : Date.parse(row.last_changed ?? row.last_updated);
    return { time, state: row.s ?? row.state };
  }).filter(({ time }) => Number.isFinite(time)).sort((a, b) => a.time - b.time);
}

function recorderStates(hass, entityIds, start, end) {
  return hass.callWS({
    type: "history/history_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    entity_ids: entityIds,
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  });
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
  const result = await recorderStates(hass, [item.entity, taskEntity], now - HISTORY_LOOKBACK_MS, now);
  const tasks = recorderRows(result?.[taskEntity]);
  const jobs = [];
  let active = false;
  for (const { time, state } of recorderRows(result?.[item.entity])) {
    const status = statusKey(state);
    const task = taskAt(tasks, time);
    if (active && OUTCOMES.has(status) && task) jobs.push({ name: task, modified: time / 1000, status });
    // Initialization may be followed by the terminal status of a previous job.
    active = ACTIVE.has(status) && state.trim().toLowerCase() !== "init";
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
  return { results: matches.map((index) => index === null ? null : energies[index]) };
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

const MARKUP = `
  <style>
    * { box-sizing: border-box; }
    dialog { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none;
      margin: 0; padding: clamp(14px, 3vw, 30px); border: 0; overscroll-behavior: contain;
      color: var(--primary-text-color, #182334); background: var(--primary-background-color, #eef2f7);
      font: 17px/1.4 system-ui, sans-serif; }
    dialog::backdrop { background: var(--primary-background-color, #151515); }
    header, li, .details { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 16px; }
    header { position: sticky; inset-block-start: 0; z-index: 1; align-items: center; padding-block-end: 14px;
      background: var(--primary-background-color, #eef2f7); }
    h2, p, ol { margin: 0; }
    h2 { font-size: clamp(22px, 4vw, 36px); }
    button { color: inherit; background: var(--card-background-color, #fff); font: inherit;
      padding: 10px 14px; min-height: 48px; border: 1px solid var(--divider-color, #ccc);
      border-radius: 12px; cursor: pointer; touch-action: manipulation; }
    button:focus-visible { outline: 3px solid var(--primary-color, #1769a4); outline-offset: 3px; }
    .panel { max-inline-size: 960px; border: 1px solid var(--divider-color, #ccc); border-radius: 18px;
      padding: clamp(12px, 2.5vw, 22px); background: var(--card-background-color, #fff); }
    ol { list-style: none; padding: 0; }
    li { justify-content: space-between; padding-block: 12px; }
    li:first-child { padding-block-start: 0; }
    li:last-child { padding-block-end: 0; }
    li + li { border-block-start: 1px solid var(--divider-color, #ccc); }
    .name { min-inline-size: 0; font-weight: 650; overflow-wrap: anywhere; }
    .details, p { color: var(--secondary-text-color, #526074); }
    .details { font-size: 15px; }
    .status { font-weight: 650; }
    .total { font-size: 15px; color: var(--secondary-text-color, #526074); }
    .note { margin-block-start: 12px; font-size: 15px; }
    [hidden] { display: none; }
  </style>
  <dialog aria-labelledby="printer-history">
    <header>
      <button type="button" autofocus></button>
      <h2 id="printer-history"></h2>
    </header>
    <div class="panel">
      <p role="status"></p>
      <ol role="list" hidden></ol>
    </div>
  </dialog>
`;

export function openPrinter({ getHass, item, lang, t, trigger, rotationHold, energy, onClose }) {
  const host = document.createElement("div");
  for (const name of ["data-own-tap", "data-own-swipe", "data-ramka-printer"]) host.setAttribute(name, "");
  const theme = getComputedStyle(trigger);
  for (const name of ["--primary-text-color", "--secondary-text-color", "--primary-color",
    "--primary-background-color", "--card-background-color", "--divider-color"]) {
    const value = theme.getPropertyValue(name);
    if (value) host.style.setProperty(name, value);
  }
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = MARKUP;
  const dialog = root.querySelector("dialog");
  const dismiss = root.querySelector("button");
  const notice = root.querySelector("p");
  const list = root.querySelector("ol");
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

  function historyRow({ name, date, wallTime, status }) {
    const row = document.createElement("li");
    const title = document.createElement("span");
    title.className = "name";
    title.textContent = name;
    row.append(title);
    const details = document.createElement("div");
    details.className = "details";
    if (OUTCOMES.has(status)) {
      const outcome = document.createElement("span");
      outcome.className = "status";
      outcome.textContent = label(status);
      details.append(outcome);
    }
    if (Number.isFinite(Number(date))) {
      const time = document.createElement("time");
      time.dateTime = wallTime ?? date.toISOString();
      const serverTimeZone = getHass().locale?.time_zone === "server" ? getHass().config?.time_zone : undefined;
      time.textContent = formatDate(locale(), date, {
        day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
        timeZone: wallTime ? "UTC" : serverTimeZone,
      });
      details.append(time);
    }
    if (details.childElementCount) row.append(details);
    return row;
  }

  function showEnergy({ noMeter, results }, rows) {
    if (noMeter) {
      const note = document.createElement("p");
      note.className = "note";
      note.textContent = t(locale(), "card.energy.noMeter");
      list.after(note);
      return;
    }
    results.forEach((result, i) => {
      const text = result ? energyLine(locale(), t, result) : "";
      if (!text) return;
      let details = rows[i].querySelector(".details");
      if (!details) {
        details = document.createElement("div");
        details.className = "details";
        rows[i].append(details);
      }
      const line = document.createElement("span");
      line.className = "energy";
      line.textContent = text;
      details.append(line);
    });
    const total = energyTotal(results);
    const totalText = total ? energyLine(locale(), t, total) : "";
    if (!totalText) return;
    const summary = document.createElement("div");
    summary.className = "details total";
    const caption = document.createElement("span");
    caption.className = "status";
    caption.textContent = t(locale(), "card.energy.total");
    const amount = document.createElement("span");
    amount.textContent = totalText;
    summary.append(caption, amount);
    root.querySelector("header").append(summary);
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
    const rows = files.map(historyRow);
    list.replaceChildren(...rows);
    list.hidden = false;
    notice.hidden = true;
    // Energy fills in afterwards; the list never waits on it, and a failed reading leaves it out.
    if (energy) printEnergy(getHass(), item, energy, files).then((found) => {
      if (!closed && found) showEnergy(found, rows);
    }).catch(() => {});
  }).catch(() => {
    if (!closed) notice.textContent = label("error");
  });
  return { close };
}
