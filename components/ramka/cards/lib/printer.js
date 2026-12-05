import { formatDate, language } from "./i18n.js";

const ACTIVE = new Set(["running", "prepare", "pause"]);
const OUTCOMES = new Set(["finish", "failed"]);
const MINUTE_FACTORS = { min: 1, h: 60, s: 1 / 60, d: 1440 };
const IDLE_MS = 45_000;
const HOLD_REFRESH_MS = 15_000;
const HISTORY_LOOKBACK_MS = 30 * 24 * 60 * 60_000;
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

function remainingTime(reading, locale) {
  const value = numberReading(reading);
  const unit = reading?.attributes?.unit_of_measurement || "min";
  if (value === null || !Object.hasOwn(MINUTE_FACTORS, unit)) return null;

  const minutes = Math.ceil(value * MINUTE_FACTORS[unit]);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  const format = (amount, unit) => new Intl.NumberFormat(locale, { style: "unit", unit }).format(amount);
  if (!hours) return format(remainder, "minute");
  return remainder ? `${format(hours, "hour")} ${format(remainder, "minute")}` : format(hours, "hour");
}

export function printerStatus(hass, item, locale = language(hass)) {
  const states = hass?.states;
  const key = statusKey(states?.[item.entity]?.state);
  if (!ACTIVE.has(key)) return { key, remaining: null, progress: null };

  const progress = numberReading(states?.[item.printer?.progress]);
  return {
    key,
    remaining: remainingTime(states?.[item.printer?.remaining], locale),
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

async function recorderHistory(hass, item) {
  const taskEntity = item.printer.task;
  const now = Date.now();
  const result = await hass.callWS({
    type: "history/history_during_period",
    start_time: new Date(now - HISTORY_LOOKBACK_MS).toISOString(),
    end_time: new Date(now).toISOString(),
    entity_ids: [item.entity, taskEntity],
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  });
  const tasks = recorderRows(result?.[taskEntity]);
  const jobs = [];
  let taskIndex = 0;
  let task;
  let active = false;
  for (const { time, state } of recorderRows(result?.[item.entity])) {
    while (tasks[taskIndex]?.time <= time) task = tasks[taskIndex++].state;
    const status = statusKey(state);
    const named = typeof task === "string" && task.trim() && !["unknown", "unavailable"].includes(task);
    if (active && OUTCOMES.has(status) && named) jobs.push({ name: task, modified: time / 1000, status });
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

export function openPrinter({ getHass, item, lang, t, trigger, rotationHold, onClose }) {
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
    list.replaceChildren(...files.map(historyRow));
    list.hidden = false;
    notice.hidden = true;
  }).catch(() => {
    if (!closed) notice.textContent = label("error");
  });
  return { close };
}
