// Two electricity meters: the grid's, and one between the home and its own sources (the green one). What
// each gives the home, now and over the last 24 hours.
//
// Only the sources can sell and only the grid can feed them backwards, so two signed readings are enough:
// what the green meter gives beyond what is sold is the home's, and so is what the grid gives beyond what
// the sources take. The battery's energy counts as green, whatever charged it.
import { HOUR, MAX_AGE, FAIL_AGE, sessionCache } from "./history.js";
import { means } from "./data.js";

export const METERS = "sensor.energy_meters", GRID = "sensor.energy_grid_power", GREEN = "sensor.energy_green_power";
const SOLAR = "sensor.energy_solar_power", BATTERY = "sensor.energy_battery_power";
const STEP = HOUR / 12;
const IDLE = 30;         // W: below it the green meter gives nothing that has to be split
const over = (v) => Math.max(0, v ?? 0);

// Readings in W, green above zero while it gives, battery too. {grid, solar, battery}: the home's use by
// source; sold, taken; gave: {solar, battery}, all the green meter gave. null without both meters.
export function feed({ grid, green, solar, battery }) {
  if (grid == null || green == null) return null;
  const given = over(green), taken = over(-green), sold = over(-grid), read = over(solar) + over(battery);
  // The battery gave no more than it is read to give; what no inverter reads is another one's sun.
  const byBattery = read ? (Math.min(given, read) * over(battery)) / read : 0;
  const own = over(given - sold), part = given ? byBattery / given : 0;
  return { grid: over(over(grid) - taken), solar: own * (1 - part), battery: own * part, sold, taken, gave: { solar: given - byBattery, battery: byBattery } };
}

let sessions = new WeakMap();
export const clearMeters = () => { sessions = new WeakMap(); };
const NOTHING = Promise.resolve([]);

// The five-minute rows of the last 24 hours, each {t, ...feed}; asked for at most every five minutes. A row without a
// reading of the battery counts only while the green meter gives nothing: an inverter that is off at night must not
// take the grid's hours away.
export function feedHistory(hass, now = Date.now()) {
  if (typeof hass?.callWS !== "function") return NOTHING;
  const ids = [GRID, GREEN, SOLAR, BATTERY].filter((id) => hass.states[id]);
  const before = {};
  for (const id of ids) {
    const a = hass.states[id].attributes;
    if (a?.source) before[id] = { id: a.source, sign: a.sign === -1 ? -1 : 1 };
  }
  const cache = sessionCache(sessions, hass, now), key = ids.join();
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at: now, failed: false, promise: null };
  entry.promise = means(hass, ids, before, 24, now).then((rows) => rows
    .filter(([, r]) => r[GRID] != null && r[GREEN] != null && (r[BATTERY] != null || !ids.includes(BATTERY) || r[GREEN] < IDLE))
    .map(([t, r]) => ({ t, ...feed({ grid: r[GRID], green: r[GREEN], solar: r[SOLAR], battery: r[BATTERY] }) })),
  ).catch(() => { entry.failed = true; return []; });
  cache.set(key, entry);
  return entry.promise;
}

const KEYS = ["grid", "solar", "battery", "sold"];
const kwh = (w) => (w * STEP) / HOUR / 1000;

// kWh since midnight: {grid, solar, battery, sold, gave: {solar, battery}}; null without a row of today.
export function sinceMidnight(rows, now) {
  const d = new Date(now), midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const list = rows.filter((r) => r.t >= midnight);
  if (!list.length) return null;
  const sum = (get) => kwh(list.reduce((a, r) => a + get(r), 0));
  return { ...Object.fromEntries(KEYS.map((k) => [k, sum((r) => r[k])])), gave: { solar: sum((r) => r.gave.solar), battery: sum((r) => r.gave.battery) } };
}

// kWh of each clock hour that has rows: [{t, grid, solar, battery, sold}].
export function byHour(rows) {
  const out = new Map();
  for (const r of rows) {
    const t = new Date(r.t).setMinutes(0, 0, 0);
    if (!out.has(t)) out.set(t, { t, grid: 0, solar: 0, battery: 0, sold: 0 });
    for (const k of KEYS) out.get(t)[k] += kwh(r[k]);
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}
