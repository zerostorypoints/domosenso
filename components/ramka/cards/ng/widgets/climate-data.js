// What the Climate page's widgets share: the rooms it shows (the settings page's widgets through
// cards/lib/climate-widgets.js, else the card config's rooms), their series colours, a week of the
// Recorder's hourly statistics and the way a range is written.
//
// The week is one call for the whole series set (the rooms' temperatures and the outside), kept for
// five minutes as history.js keeps the 24 hours: the chart and the rooms list ask for the same set
// and share the answer, the 24 h / 7 days switch only slices it, and a hass update never asks again
// within that time. A failed read is asked again after 30 s.
import { readWidget, hasReading } from "../../lib/climate-widgets.js";
import { HOUR, MAX_AGE, FAIL_AGE } from "./history.js";
import { value } from "./base.js";

export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

// The series colours, in the rooms' order: the three series tokens, then mixes of tokens (never a
// raw colour, so a theme changes them with its tokens), then again from the first.
export const SERIES = [
  "var(--s1)", "var(--s2)", "var(--s3)",
  "color-mix(in oklab, var(--s1) 55%, var(--alert))",
  "color-mix(in oklab, var(--s3) 55%, var(--s2))",
  "color-mix(in oklab, var(--s1) 50%, var(--s3))",
  "color-mix(in oklab, var(--s2) 55%, var(--alert))",
  "color-mix(in oklab, var(--s3) 50%, var(--muted))",
];
export const seriesColor = (i) => SERIES[i % SERIES.length];

const cache = new Map();
export const clearWeek = () => cache.clear();

const millis = (v) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN);
const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// {[id]: [{t, mean, min, max}]} for the last seven days, hour by hour, in time order; an empty
// object when there is no callWS or nothing to ask.
export function weekly(hass, ids, now = Date.now()) {
  ids = [...new Set(ids.filter(Boolean))].sort();
  if (!ids.length || typeof hass?.callWS !== "function") return Promise.resolve({});
  const key = ids.join(",");
  const hit = cache.get(key);
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const start = Math.floor((now - WEEK) / HOUR) * HOUR;
  const entry = { at: now, promise: null, failed: false };
  entry.promise = Promise.resolve(hass.callWS({
    type: "recorder/statistics_during_period",
    start_time: new Date(start).toISOString(),
    end_time: new Date(now).toISOString(),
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
  cache.set(key, entry);
  return entry.promise;
}

// The series set the chart and the rooms list ask for: every room's temperature and the outside's.
export const seriesIds = (rooms, outside) => [...rooms.map((r) => r.temperature), outside?.temperature].filter(Boolean);

// The lowest and highest of a series' hours since `from`, with the value now; null without any.
export function spanOf(rows, from, now) {
  const hours = (rows ?? []).filter((r) => r.t >= from);
  const lows = [...hours.map((r) => r.min ?? r.mean), now].filter((v) => v != null);
  const highs = [...hours.map((r) => r.max ?? r.mean), now].filter((v) => v != null);
  return lows.length ? [Math.min(...lows), Math.max(...highs)] : null;
}

// A temperature range: "21.2–22.6°", or "−4.1 to 6.8°" when it starts below zero (a dash after a
// minus reads as one more minus).
export function rangeText(ctx, lo, hi, digits = 1) {
  const vars = { lo: value(lo, digits), hi: value(hi, digits) };
  return ctx.t(lo < 0 ? "ng.climate.range_to" : "ng.climate.range", vars);
}

// How many of the settings page's places count: `slots` as a number or an entity's state, 1 to 20;
// all without one (as rooms-card and line-style-card read it).
function slotsOf(slots, states, all) {
  const n = typeof slots === "number" ? slots : parseInt(slots && states?.[slots]?.state, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.round(n), 20) : all;
}

const deviceClass = (states, id) => (id ? states?.[id]?.attributes?.device_class : undefined);

// The settings page's widgets as rooms, null while the entity holds no temperature among them. A
// Temperature widget is a room (its second reading the humidity); a Custom widget only when its
// main sensor is a temperature (anything else would squash the temperature axis); Air quality
// widgets are the Air page's.
function widgetRooms(widgets, states) {
  const list = widgets?.entity ? states?.[widgets.entity]?.attributes?.rooms : null;
  if (!Array.isArray(list)) return null;
  const rooms = list.slice(0, slotsOf(widgets.slots, states, list.length))
    .map((entry) => readWidget(entry, states)).filter(hasReading)
    .filter((w) => w.type === "temperature" || (w.type === "custom" && deviceClass(states, w.main) === "temperature"))
    .map((w) => ({
      name: w.label || w.main,
      temperature: w.main,
      humidity: w.extra && (w.type === "temperature" || deviceClass(states, w.extra) === "humidity") ? w.extra : null,
    }));
  return rooms.length ? rooms : null;
}

// The Climate page's rooms, each {name, temperature, humidity, color}, in order.
export function climateRooms(climate, states) {
  const rooms = widgetRooms(climate?.widgets, states)
    ?? (climate?.rooms ?? []).filter((r) => r?.temperature)
      .map((r) => ({ name: String(r.name ?? r.temperature), temperature: r.temperature, humidity: r.humidity || null }));
  return rooms.map((r, i) => ({ ...r, color: seriesColor(i) }));
}
