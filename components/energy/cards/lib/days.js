// What a day's counter came to on each day, from Home Assistant's own statistics; today included.
import { numberOf } from "./base.js";
import { FAIL_AGE, MAX_AGE, sessionCache } from "./history.js";

const ASKED = 32;
export const midnight = (d, back = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();

let sessions = new WeakMap();
const NOTHING = Promise.resolve([]);
// [{t, v}] in time order over the last month.
export function daysOf(hass, id, now = new Date()) {
  if (typeof hass?.callWS !== "function" || !hass.states?.[id]) return NOTHING;
  const cache = sessionCache(sessions, hass, now.getTime()), key = `${id} ${midnight(now)}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at: now.getTime(), failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({ type: "recorder/statistics_during_period", start_time: new Date(midnight(now, ASKED)).toISOString(),
    end_time: now.toISOString(), statistic_ids: [id], period: "day", types: ["change"] }))
    .then((r) => (Array.isArray(r?.[id]) ? r[id] : []).map((x) => ({ t: typeof x.start === "number" ? x.start : Date.parse(x.start), v: Math.max(0, Number(x.change)) }))
      .filter((x) => Number.isFinite(x.t) && Number.isFinite(x.v)).sort((a, b) => a.t - b.t))
    .catch(() => { entry.failed = true; return []; });
  cache.set(key, entry);
  return entry.promise;
}
export const before = (rows, now = new Date()) => rows.filter((d) => d.t < midnight(now));
export const yesterday = (rows, now = new Date()) => rows.find((d) => d.t === midnight(now, 1))?.v ?? null;
// Today: the counter, unless it began in the middle of the day; then the statistics may know more of it.
export function today(ctx, id, rows, now = new Date()) {
  const s = ctx.state(id), v = numberOf(s), from = Date.parse(s.attrs.last_reset ?? "");
  if (v == null || !(from > midnight(now) + 60e3)) return v;
  return Math.max(v, rows.find((d) => d.t === midnight(now))?.v ?? 0);
}
