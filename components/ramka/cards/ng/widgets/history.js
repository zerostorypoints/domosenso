// The last 24 hours of some sensors as the Recorder's hourly statistics (mean, min, max), one
// call for all of them, kept for five minutes: every widget that asks for the same sensors within
// that time gets the same answer, and an Ambient screen asks the database at most every 5 min.
export const HOUR = 3600 * 1000;
export const MAX_AGE = 5 * 60 * 1000;
// After a failed read the same sensors are asked again only after this, so a flapping
// connection is not hammered with every update.
export const FAIL_AGE = 30 * 1000;

// HA replaces the hass facade on state updates. Its connection lives for the session.
export const sessionOf = hass => hass?.connection ?? hass;
export function sessionCache(store, hass, now) {
  const owner = sessionOf(hass);
  const user = hass.user?.id;
  if (store.get(owner)?.user !== user || !store.has(owner)) store.set(owner, { user, entries: new Map() });
  const { entries } = store.get(owner);
  for (const [key, value] of entries) if (now - value.at >= MAX_AGE) entries.delete(key);
  return entries;
}

const EMPTY_ROWS = Promise.resolve({});
let sessions = new WeakMap();
export const clearHistory = () => { sessions = new WeakMap(); };

const millis = (v) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN);
const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// Air sparks have no time axis. Only connect the last contiguous run.
function contiguous(rows, now) {
  if (!rows.length || now - rows.at(-1).t >= 2 * HOUR) return [];
  let i = rows.length - 1;
  while (i && rows[i].t - rows[i-1].t <= HOUR) i--;
  return rows.slice(i);
}

// Recorder may miss an hourly roll-up (e.g. during a restart) but retain almost
// all of its five-minute samples. Repair only completed, missing Air buckets.
// Never interpolate a reading or use a recovered hour to claim sustained high CO2.
async function repairAirHours(hass, query, result, start, end) {
  const missing = new Map();
  let first = end;
  for (const id of query.statistic_ids) {
    const rows = result?.[id];
    if (!Array.isArray(rows) || !rows.length) continue;
    const known = new Set(rows.filter(r => numeric(r.mean) != null).map(r => millis(r.start)));
    const holes = new Set();
    for (let t = start; t < end; t += HOUR) {
      if (known.has(t - HOUR) && !known.has(t)) holes.add(t);
    }
    if (!holes.size) continue;
    first = Math.min(first, ...holes);
    missing.set(id, holes);
  }
  if (!missing.size) return result;
  const fine = await hass.callWS({ ...query, statistic_ids: [...missing.keys()], period: "5minute",
    start_time: new Date(first).toISOString(), end_time: new Date(end).toISOString() });
  const merged = { ...result };
  const step = HOUR / 12;
  for (const [id, holes] of missing) {
    if (!Array.isArray(fine?.[id])) continue;
    const samples = new Map(fine[id].map(r => [millis(r.start), r]));
    for (const t of holes) {
      const points = Array.from({length:12}, (_,i) => samples.get(t + i * step))
        .filter(r => numeric(r?.mean) != null);
      if (points.length < 11) continue;
      const mean = points.reduce((sum,r) => sum + Number(r.mean), 0) / points.length;
      const extreme = key => points.every(r => numeric(r[key]) != null)
        ? Math[key](...points.map(r => Number(r[key]))) : null;
      merged[id] = [...merged[id], { start:t, mean, min:extreme("min"), max:extreme("max"), beforeGap:true }];
    }
  }
  return merged;
}

// {[id]: [{t, mean, min, max}]} in time order; an empty object when there is no callWS.
export function hourly(hass, ids, now = Date.now(), scope = {}) {
  ids = [...new Set(ids.filter(Boolean))].sort();
  if (!ids.length || typeof hass?.callWS !== "function") return EMPTY_ROWS;
  const cache = sessionCache(sessions, hass, now);
  const key = JSON.stringify([ids, scope]);
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const end = now;
  const start = Math.floor((now - 24 * HOUR) / HOUR) * HOUR;
  const query = {
    type: "recorder/statistics_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: ids,
    period: "hour",
    types: ["mean", "min", "max"],
  };
  const promise = Promise.resolve(hass.callWS(query)).then(result =>
    scope.starts ? repairAirHours(hass, query, result, start, Math.floor(now / HOUR) * HOUR)
      .catch(() => result) : result
  ).then((result) => Object.fromEntries(ids.map((id) => {
    const rows = (Array.isArray(result?.[id]) ? result[id] : [])
      .map((r) => ({ t: millis(r.start), mean: numeric(r.mean), min: numeric(r.min), max: numeric(r.max),
        ...(r.beforeGap ? { beforeGap: true } : {}) }))
      .filter((r) => Number.isFinite(r.t) && r.mean != null && r.t >= (scope.starts?.[id] ?? scope.fromMs ?? 0))
      .sort((a, b) => a.t - b.t);
    // Hourly means straddling an outage cannot prove a continuous run.
    const gap = scope.gaps?.[id]?.at(-1);
    const cutoff = scope.sparkBreaks ? scope.sparkBreaks[id] : gap;
    const run = cutoff == null ? rows : rows.filter(r => r.t > cutoff);
    // Keep chart points separate from the evidence for "high for N hours".
    if (gap != null) for (const r of run) if (r.t <= gap) r.beforeGap = true;
    return [id, scope.starts ? contiguous(run, now) : rows];
  })))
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
