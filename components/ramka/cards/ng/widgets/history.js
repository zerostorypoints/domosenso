// The last 24 hours of some sensors as the Recorder's hourly statistics (mean, min, max), one
// call for all of them, kept for five minutes: every widget that asks for the same sensors within
// that time gets the same answer, and an Ambient screen asks the database at most every 5 min.
export const HOUR = 3600 * 1000;
export const MAX_AGE = 5 * 60 * 1000;
// After a failed read the same sensors are asked again only after this, so a flapping
// connection is not hammered with every update.
export const FAIL_AGE = 30 * 1000;

const cache = new Map();
export const clearHistory = () => cache.clear();

const millis = (v) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN);
const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// {[id]: [{t, mean, min, max}]} in time order; an empty object when there is no callWS.
export function hourly(hass, ids, now = Date.now()) {
  ids = [...new Set(ids.filter(Boolean))].sort();
  if (!ids.length || typeof hass?.callWS !== "function") return Promise.resolve({});
  const key = ids.join(",");
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const end = now;
  const start = Math.floor((now - 24 * HOUR) / HOUR) * HOUR;
  const promise = Promise.resolve(hass.callWS({
    type: "recorder/statistics_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: ids,
    period: "hour",
    types: ["mean", "min", "max"],
  })).then((result) => Object.fromEntries(ids.map((id) => [id,
    (Array.isArray(result?.[id]) ? result[id] : [])
      .map((r) => ({ t: millis(r.start), mean: numeric(r.mean), min: numeric(r.min), max: numeric(r.max) }))
      .filter((r) => Number.isFinite(r.t) && r.mean != null)
      .sort((a, b) => a.t - b.t)])))
    .catch(() => {
      entry.failed = true;   // asked again after FAIL_AGE, not with the next update
      return {};
    });
  const entry = { at: now, promise, failed: false };
  cache.set(key, entry);
  return promise;
}

// Several sensors' hourly means averaged hour by hour (a room without a reading that hour is left out).
export function meanLine(rows, ids) {
  const byHour = new Map();
  for (const id of ids) for (const r of rows[id] ?? []) {
    const b = byHour.get(r.t) ?? [];
    b.push(r.mean);
    byHour.set(r.t, b);
  }
  return [...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([, vs]) => vs.reduce((s, v) => s + v, 0) / vs.length);
}
