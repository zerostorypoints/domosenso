// The plots already use statistics. Only the contact needs raw Recorder history.
import { eventsOf, eventIntervals, historyRowsOf } from "../../lib/air-trend-data.js";
import { bandLegend } from "./air-data.js";
import { el } from "./chart.js";
import { FAIL_AGE, HOUR, sessionCache } from "./history.js";

const sessions = new WeakMap(), requests = new WeakMap();

// Shared by charts whose last measurements can differ. Read the contact
// through the present and clip the intervals separately for each plot.
function contacts(hass, sources, days, now) {
  const cache = sessionCache(sessions, hass, now);
  const live = sources.map(id => hass.states?.[id]);
  const key = JSON.stringify([days, sources, live.map(s => [s?.state, s?.last_changed])]);
  const hit = cache.get(key);
  if (hit && (!hit.failed || now - hit.at < FAIL_AGE)) return hit.promise;
  const entry = { at: now };
  entry.promise = historyRowsOf(hass, sources, now - days * 24 * HOUR, now).then(rows => {
    // Recorder can lag the state change. Keep the known transition, even for an outage.
    sources.forEach((id, i) => {
      const t = Date.parse(live[i]?.last_changed);
      if (t <= now && t > (rows[id].at(-1)?.t ?? -Infinity)) {
        rows[id].push({ t, s: live[i].state });
        entry.failed = true;
      }
    });
    return rows;
  }).catch(() => { entry.failed = true; return null; });
  cache.set(key, entry);
  return entry.promise;
}

// The caller redraws the curve and supplies its actual time bounds, including partial days.
export function drawBands(svg, label, ctx, events, id, start, end, days) {
  requests.delete(label);
  label.textContent = "";
  label.removeAttribute("title");
  const pair = eventsOf(events, id);
  if (!svg || pair?.display !== "bands" || !(end > start) || !pair.sources.every(k => ctx.hass.states?.[k])) return;
  const request = {};
  requests.set(label, request);
  contacts(ctx.hass, pair.sources, days, Number(ctx.now?.() ?? Date.now())).then(rows => {
    if (!rows || requests.get(label) !== request) return;
    const open = eventIntervals(pair, rows, start, end).filter(i => i.state === "open");
    if (!open.length) return;
    label.textContent = bandLegend(ctx, pair);
    label.title = label.textContent;
    for (const { from, to } of open.reverse()) {
      svg.prepend(el("rect", { x: (from - start) * 100 / (end - start) + "%",
        width: (to - from) * 100 / (end - start) + "%", height: "100%",
        fill: "var(--s1)", "fill-opacity": .26, stroke: "var(--s1)", "stroke-opacity": .6,
        "vector-effect": "non-scaling-stroke" }));
    }
  });
}
