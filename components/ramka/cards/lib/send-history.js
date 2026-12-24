// Recorder is the archive. Never render arbitrary action data, device names or messages.
export const DAY = 86400000;
const LIMIT = 50;
export function sendRows(history, from, to) {
  const attempts = new Map();
  for (const row of history ?? []) {
    const r = (row?.a ?? row?.attributes)?.record;
    if (!r || !["water", "silent", "new"].includes(r.topic)
        || !["mobile", "persistent", "notify"].includes(r.channel)
        || !["attempt", "returned"].includes(r.stage)
        || !Number.isInteger(r.count) || r.count < 1 || r.count > 9999
        || typeof r.attempt !== "string" || !/^(water|silent|new)-\d{8,24}(-(mobile|persistent|notify))?$/.test(r.attempt)) continue;
    if (typeof r.at !== "string" || !r.attempt.startsWith(r.topic + "-")) continue;
    const at = Date.parse(r.at);
    if (!Number.isFinite(at) || at < from || at > to) continue;
    const {attempt, topic, channel, count} = r;
    const key = [attempt, topic, channel].join("/");
    const entry = attempts.get(key) ?? {attempt, topic, channel, count, at, stage: "attempt"};
    // A restored HA state can repeat a stage. Keep the event's timestamp.
    entry.at = Math.min(entry.at, at);
    if (r.stage === "returned") {
      entry.stage = "returned";
      entry.returned = at;
    } else entry.started = at;
    attempts.set(key, entry);
  }
  return [...attempts.values()].sort((a, b) => b.at - a.at);
}

export async function readSends(hass, id, from, to) {
  const history = await hass.callWS({
    type: "history/history_during_period", entity_ids: [id],
    start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(),
    include_start_time_state: false, significant_changes_only: false,
    minimal_response: false, no_attributes: false,
  });
  const rows = sendRows(history?.[id], from, to);
  return {rows: rows.slice(0, LIMIT), truncated: rows.length > LIMIT};
}
