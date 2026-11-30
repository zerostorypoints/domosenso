import { historyRowsOf, numericPoints } from "./history.js";

const HOUR = 3600 * 1000;
const STATES = {
  bands: ["open", "closed", "gap"],
  track: ["preparing", "printing", "paused", "idle", "gap"],
};

export const EVENT_RANGES = { "4h": 4 * HOUR, "24h": 24 * HOUR };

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
  return { label: pair.label, display: pair.display, states, rules, sources };
}

export async function pairedHistory(hass, measurement, pair, start, end) {
  const rows = await historyRowsOf(hass, [measurement, ...pair.sources], start, end);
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
      latest.set(id, s === "unavailable" || s === "unknown" ? null : s);
    }
    const to = changes[i]?.t ?? end;
    const rule = pair.rules.find(({ conditions }) => conditions.every(([id, values]) => values.includes(latest.get(id))));
    const state = rule?.state ?? "gap";
    const previous = intervals.at(-1);
    if (previous?.state === state) previous.to = to;
    else intervals.push({ state, from, to });
    from = to;
  }
  return { points: numericPoints(rows[measurement]), intervals };
}
