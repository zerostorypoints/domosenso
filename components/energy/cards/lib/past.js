// What electricity cost over the last day, from Home Assistant's own statistics of the price.
import { FAIL_AGE, HOUR, MAX_AGE, sessionCache } from "./history.js";
import { levels, PRICE } from "./level.js";

let sessions = new WeakMap();
const NOTHING = Promise.resolve([]);
// [{t, price}] in time order, a row per five minutes.
export function pastPrices(hass, now = Date.now()) {
  if (typeof hass?.callWS !== "function" || !hass.states?.[PRICE]) return NOTHING;
  const cache = sessionCache(sessions, hass, now), hit = cache.get(PRICE);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({ type: "recorder/statistics_during_period", start_time: new Date(now - 24 * HOUR).toISOString(),
    end_time: new Date(now).toISOString(), statistic_ids: [PRICE], period: "5minute", types: ["mean"] }))
    .then((r) => (Array.isArray(r?.[PRICE]) ? r[PRICE] : []).filter((x) => x.mean != null).map((x) => ({ t: typeof x.start === "number" ? x.start : Date.parse(x.start), price: Number(x.mean) }))
      .filter((x) => Number.isFinite(x.t) && Number.isFinite(x.price)).sort((a, b) => a.t - b.t))
    .catch(() => { entry.failed = true; return []; });
  cache.set(PRICE, entry);
  return entry.promise;
}
// The stretches in which electricity was dear: [{from, to}]. A price holds until the next row, an hour at most.
export function dearHours(ctx, rows, start, end) {
  const levelOf = levels(ctx, rows), out = [];
  rows.forEach((r, i) => {
    if (levelOf(r.price) !== "dear") return;
    const from = Math.max(start, r.t), to = Math.min(end, r.t + HOUR, rows[i + 1]?.t ?? end);
    if (!(to > from)) return;
    if (out.at(-1)?.to === from) out.at(-1).to = to; else out.push({ from, to });
  });
  return out;
}
