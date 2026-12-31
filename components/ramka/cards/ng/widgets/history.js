// Hourly statistics and availability transitions are batched by visible source set.
import { historyRowsOf } from "../../lib/air-trend-data.js";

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
  for (const [key, value] of entries) if (now - value.at >= (value.keep ?? MAX_AGE)) entries.delete(key);
  return entries;
}

// Keep one previous answer across a refresh, never across users or source/range changes.
// A failed retry must not extend the lifetime of the last good sample indefinitely.
export function cachedRead(store, hass, now, key, empty, read, onFallback) {
  const cache = sessionCache(store, hass, now);
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at: now, keep: 2 * MAX_AGE };
  entry.promise = (async () => {
    try {
      entry.value = await read(entry);
      if (!entry.incomplete) {
        entry.saved = now;
        return entry.value;
      }
    } catch {
      // A transport failure and a partial reply both need a short retry.
    }
    entry.failed = true;
    if (now - hit?.saved < 2 * MAX_AGE) {
      entry.saved = hit.saved;
      entry.value = onFallback ? onFallback(hit.value) : hit.value;
    }
    return entry.value ?? empty;
  })();
  cache.set(key, entry);
  return entry.promise;
}

const EMPTY_ROWS = Promise.resolve({});
let sessions = new WeakMap();
export const clearHistory = () => { sessions = new WeakMap(); };

const millis = (v) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN);
const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// Hourly means can exist on both sides of an outage within the same hour.
// State transitions, unlike the means, survive a reload with their actual times.
function interruptions(states, start, end) {
  const gaps = [];
  let from;
  for (const { t, s } of states) {
    if (t > end) break;
    if (s === "unknown" || s === "unavailable") from ??= Math.max(t, start);
    else if (from != null && numeric(s) != null) {
      if (t >= from) gaps.push([from, t]);
      from = null;
    }
  }
  if (from != null) gaps.push([from, end]);
  return gaps;
}

function markGaps(rows, gaps, now) {
  for (const [from, to] of gaps) {
    // Even a brief loss resets exposure. Only full hours after recovery count.
    const end = to ?? now;
    for (const row of rows) if (row.t < end || row.t === from) row.beforeGap = true;
    if (end - from <= 60000) continue;
    rows = rows.filter(r => r.t < from || r.t + HOUR > end);
    const left = rows.findLast(r => r.t < from);
    if (left) left.breakAfter = true;
    // Paired Climate plots bucket starts, while sparks use midpoints.
    for (const r of rows) {
      const middle = r.t + HOUR / 2;
      // A second interruption in the same bucket must not extend the line across the first.
      if (r.t < from && middle > from) r.plotAt = Math.min(r.plotAt ?? from, from);
      else if (r.t >= from && r.t < end) r.plotAt = end;
    }
  }
  return rows;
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
    let recording = false;
    for (let t = start; t < end; t += HOUR) {
      if (known.has(t)) recording = true;
      else if (recording) holes.add(t);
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

// Apply new gaps to cached readings. Stale Air rows cannot confirm uninterrupted high CO₂.
function staleRows(series, gaps, now, air) {
  return Object.fromEntries(Object.entries(series).map(([id, rows]) =>
    [id, markGaps(rows.map(row => air ? { ...row, beforeGap: true } : { ...row }), gaps.get(id) ?? [], now)]));
}

// {[id]: [{t, mean, min, max}]} in time order; an empty object when there is no callWS.
export function hourly(hass, ids, now = Date.now(), scope = {}, store = sessions) {
  ids = [...new Set(ids.filter(Boolean))].sort();
  if (!ids.length || typeof hass?.callWS !== "function") return EMPTY_ROWS;
  const key = JSON.stringify([ids, scope]);
  const end = now;
  const start = scope.days ? now - scope.days * 24 * HOUR : Math.floor(now / HOUR) * HOUR - 24 * HOUR;
  const query = {
    type: "recorder/statistics_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: ids,
    period: "hour",
    types: ["mean", "min", "max"],
  };
  const air = !!scope.starts;
  // A new outage can arrive even if statistics for another sensor fail.
  const trackGaps = air || (scope.climate && hass.states);
  const freshGaps = new Map();
  return cachedRead(store, hass, now, key, {}, async entry => {
    // Bound the detailed read even on Climate's week view. The optional
    // reads must never wipe a previously known break when just one fails.
    const [stats, states] = await Promise.all([
      (async () => hass.callWS(query))().catch(error => {
        if (!trackGaps) throw error;
        entry.incomplete = true;
        return {};
      }),
      trackGaps
        ? historyRowsOf(hass, ids, end - 24 * HOUR, end).catch(() => { entry.incomplete = true; return {}; })
        : {},
    ]);
    const result = air
      ? await repairAirHours(hass, query, stats, start, Math.floor(now / HOUR) * HOUR)
        .catch(() => { entry.incomplete = true; return stats; })
      : stats;
    return Object.fromEntries(ids.map(id => {
      const since = Math.max(start, scope.starts?.[id] ?? scope.fromMs ?? 0);
      const rows = (Array.isArray(result?.[id]) ? result[id] : [])
        .map(r => ({ t: millis(r.start), mean: numeric(r.mean), min: numeric(r.min), max: numeric(r.max),
          ...(r.beforeGap ? { beforeGap: true } : {}) }))
        .filter(r => r.t >= since && r.t <= now && r.mean != null)
        .sort((a, b) => a.t - b.t);
      const observed = scope.outages?.[id] ?? (scope.gaps?.[id] ?? []).map(t => [t, t]);
      const history = states[id] ?? [];
      const gaps = interruptions(history, since, now);
      for (const [from, to] of observed) {
        // A later visit can confirm recovery long after the first recorded reading.
        const back = to == null ? null : history.find(p => p.t > from && p.t < to && numeric(p.s) != null);
        gaps.push([from, back?.t ?? to]);
      }
      if (entry.incomplete) freshGaps.set(id, gaps);
      if (air && entry.incomplete) for (const row of rows) row.beforeGap = true;
      return [id, markGaps(rows, gaps, now)];
    }));
  }, trackGaps ? series => staleRows(series, freshGaps, now, air) : undefined);
}

// Keep the timestamps until the last drawing step. A live reading cannot close
// a missing completed hour or reconnect the two sides of an observed loss.
export function hourPoints(rows = [], live, now) {
  const points = rows.map(r => [r.plotAt ?? r.t + Math.min(HOUR, now - r.t) / 2, r.mean]);
  if (live != null) points.push([now, live]);
  for (let i = 1; i < points.length; i++) {
    const prev = rows[i-1];
    if (prev.breakAfter || (rows[i] ? rows[i].t - prev.t > HOUR : now - prev.t >= 2 * HOUR))
      points[i].push(true);
  }
  return points;
}

// Several sensors' hourly means averaged hour by hour (a room without a reading that hour is left out).
export function meanRows(rows, ids) {
  const byHour = new Map();
  for (const id of ids) for (const r of rows[id] ?? []) {
    const b = byHour.get(r.t) ?? [];
    b.push(r);
    byHour.set(r.t, b);
  }
  return [...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([t, group]) => ({
    t, mean: group.reduce((s, r) => s + r.mean, 0) / group.length,
    breakAfter: group.every(r => r.breakAfter),
    // If every room reports a break, the shared outage starts when the last
    // room drops out. A shared recovery starts with the first room back.
    plotAt: group.every(r => r.plotAt != null && !!r.breakAfter === !!group[0].breakAfter)
      ? (group[0].breakAfter ? Math.max : Math.min)(...group.map(r => r.plotAt)) : undefined,
  }));
}
