// Ramka and Pocket accept the same state rules. Each release includes its Recorder adapter
// because Home Assistant can install either component on its own.

const HOUR = 3600 * 1000;
const STATES = {
  bands: ["open", "closed", "gap"],
  track: ["preparing", "printing", "paused", "idle", "gap"],
};

export const EVENT_RANGES = { "4h": 4 * HOUR, "24h": 24 * HOUR };
// A power meter's chart also looks back a week and a month (SPEC-066); those ranges plot the
// Recorder's hourly means, which outlive its purged history.
export const POWER_RANGES = { ...EVENT_RANGES, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR };
const HISTORY_LIMIT = 24 * HOUR;

export function eventsOf(config, measurement) {
  if (!Array.isArray(config)) return null;
  const pair = config.find((item) => item?.measurement === measurement);
  const states = Object.hasOwn(STATES, pair?.display) ? STATES[pair.display] : null;
  if (!states || typeof pair.label !== "string" || !pair.label.trim() || !Array.isArray(pair.rules)) return null;
  const rules = pair.rules.flatMap((rule) => {
    if (!states.includes(rule?.state) || rule.state === "gap" || !rule.when) return [];
    const conditions = Object.entries(rule.when);
    if (!conditions.length || !conditions.every(([id, values]) =>
      /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/.test(id) && id !== measurement &&
      Array.isArray(values) && values.length && values.every((value) => typeof value === "string"))) return [];
    return [{ state: rule.state, conditions }];
  });
  if (!rules.length) return null;
  const sources = [...new Set(rules.flatMap(({ conditions }) => conditions.map(([id]) => id)))];
  return { label: pair.label, display: pair.display, rules, sources };
}

export function airEventState(pair, stateOf) {
  const rule = pair.rules.find(({ conditions }) => conditions.every(([id, values]) => {
    const state = stateOf(id);
    return state !== "unknown" && state !== "unavailable" && values.includes(state);
  }));
  return rule?.state ?? "gap";
}

export async function airHistory(hass, measurement, pair, start, end) {
  const rows = await historyRowsOf(hass, [measurement, ...(pair?.sources ?? [])], start, end);
  return { points: numericPoints(rows[measurement]), intervals: pair ? eventIntervals(pair, rows, start, end) : [] };
}

// A range up to 24 hours reads the Recorder's history; a longer one the hourly mean statistics
// of the measurement, with the event sources' history for its bands or track.
export async function trendHistory(hass, measurement, pair, start, end) {
  if (end - start <= HISTORY_LIMIT) return airHistory(hass, measurement, pair, start, end);
  const [points, rows] = await Promise.all([
    hourlyMeans(hass, measurement, start, end),
    pair ? historyRowsOf(hass, pair.sources, start, end) : null,
  ]);
  return { points, intervals: pair ? eventIntervals(pair, rows, start, end) : [] };
}

// Hourly means as chart points; an hour without a mean (no recording) breaks the line.
async function hourlyMeans(hass, statisticId, start, end) {
  const result = await hass.callWS({
    type: "recorder/statistics_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: [statisticId],
    period: "hour",
    types: ["mean"],
  });
  const rows = (Array.isArray(result?.[statisticId]) ? result[statisticId] : [])
    .map((row) => ({ t: millis(row.start), v: numeric(row.mean) }))
    .filter((p) => p.t != null).sort((a, b) => a.t - b.t);
  const points = [];
  rows.forEach((point, i) => {
    points.push(point);
    const next = rows[i + 1]?.t ?? end;
    if (point.v != null && next > point.t + HOUR) points.push({ t: point.t + HOUR, v: null });
  });
  return points;
}

export function eventIntervals(pair, rows, start, end) {
  const changes = pair.sources.flatMap((id) => rows[id]
    .filter(({ t }) => t < end).map(({ t, s }) => ({ id, t, s })))
    .sort((a, b) => a.t - b.t);
  const intervals = [];
  const latest = new Map();
  let i = 0;
  let from = start;
  while (from < end) {
    while (changes[i]?.t <= from) {
      const { id, s } = changes[i++];
      latest.set(id, s);
    }
    const to = changes[i]?.t ?? end;
    const state = airEventState(pair, (id) => latest.get(id));
    const previous = intervals.at(-1);
    if (previous?.state === state) previous.to = to;
    else intervals.push({ state, from, to });
    from = to;
  }
  return intervals;
}

const numeric = (state) => {
  if (typeof state === "number") return Number.isFinite(state) ? state : null;
  if (typeof state !== "string" || state.trim() === "") return null;
  const n = Number(state);
  return Number.isFinite(n) ? n : null;
};

// A time Home Assistant gives: seconds (the compressed websocket states: lu, lc), milliseconds
// (statistics since 2023.3) or an ISO string (older answers, the REST shape).
function millis(value, unit) {
  if (typeof value === "number") return unit === "s" ? value * 1000 : value;
  if (typeof value === "string") {
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

// The recorder's rows of some entities, each as {t, s}: when it changed and its state text; one
// call for all of them.
export async function historyRowsOf(hass, entityIds, start, end) {
  const result = await hass.callWS({
    type: "history/history_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    entity_ids: entityIds,
    minimal_response: true,
    no_attributes: true,
  });
  return Object.fromEntries(entityIds.map((entityId) => {
    const rows = Array.isArray(result?.[entityId]) ? result[entityId] : [];
    return [entityId, rows.map((row) => ({
      t: row.lu != null ? millis(row.lu, "s") : row.lc != null ? millis(row.lc, "s")
        : millis(row.last_updated ?? row.last_changed),
      s: row.s ?? row.state,
    })).filter((p) => p.t != null).sort((a, b) => a.t - b.t)];
  }));
}

function numericPoints(rows) {
  return rows.map(({ t, s }) => ({ t, v: numeric(s) }));
}

// The points of a long series that a line W units wide can show: per unit across, the first, the
// lowest, the highest and the last number in time order; a gap (null) is kept, so the line still
// breaks there.
function thin(series, start, end) {
  const out = [];
  let bucket = null;
  let first = null;
  let low = null;
  let high = null;
  let last = null;
  const close = () => {
    if (first) out.push(...[...new Set([first, low, high, last])].sort((a, b) => a.t - b.t));
    first = low = high = last = null;
  };
  for (const p of series) {
    if (p.v == null) {
      close();
      bucket = null;
      if (out.length && out[out.length - 1].v != null) out.push(p);
      continue;
    }
    const at = Math.min(PLOT_WIDTH - 1, Math.max(0, Math.floor(((p.t - start) / (end - start)) * PLOT_WIDTH)));
    if (at !== bucket) {
      close();
      bucket = at;
    }
    if (!first) first = low = high = p;
    if (p.v < low.v) low = p;
    if (p.v > high.v) high = p;
    last = p;
  }
  close();
  return out;
}

export const PLOT_WIDTH = 640;
export const PLOT_HEIGHT = 200;
const round = (n) => Math.round(n * 10) / 10;
export const timePosition = (t, start, end) => Math.min(1, Math.max(0, (t - start) / (end - start)));

export function airPlot(points, start, end) {
  let min = Infinity;
  let max = -Infinity;
  let hasGaps = false;
  for (const { t, v } of points) {
    if (t > end) continue;
    if (v == null) { hasGaps = true; continue; }
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  if (!Number.isFinite(min)) return null;
  const pad = Math.max(1, (max - min) * .08);
  const floor = min >= 0 ? Math.max(0, min - pad) : min - pad;
  const ceiling = max + pad;
  const series = points.length > 2 * PLOT_WIDTH ? thin(points, start, end) : points;
  const x = (t) => round(timePosition(t, start, end) * PLOT_WIDTH);
  let path = "";
  let y = null;
  for (const point of series) {
    if (point.t > end) break;
    if (point.v == null) {
      if (y != null) path += `L${x(point.t)} ${y} `;
      y = null;
      continue;
    }
    const previous = y;
    y = round(PLOT_HEIGHT * (ceiling - point.v) / (ceiling - floor));
    path += previous == null ? `M${x(point.t)} ${y} ` : `H${x(point.t)} V${y} `;
  }
  if (y != null && series.at(-1).t < end) path += `L${PLOT_WIDTH} ${y}`;
  return { path: path.trim(), floor, ceiling, min, max, hasGaps };
}
