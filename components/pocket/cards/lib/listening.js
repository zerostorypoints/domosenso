// Listening beside the media screen (SPEC-068): what Pocket's Media page reads of the media-screen
// component, and the figures its Lyrics, Sound and Week views draw. Plain ES module: no DOM.
//
//   mediaScreenOf(hass) -> {id, prefix, label, views, listening} | null
//       the home's media screen, found by its screen content sensor (component: media-screen, the
//       contract of SPEC-065 with media-screen's own prefix and views, SPEC-068); listening is the
//       attributes of sensor.<prefix>_listening ({} until media-screen 0.3.0)
//   SCREEN_VIEWS, optionOf(view), viewOf(option)   the screen's views and input_select options
//   screenViewOf(hass, screen) -> view id           the view the screen is set to
//   helperIds(prefix)                               the screen's helpers by role
//   statisticIds(listening) / statsStart(now)       what one statistics call asks for, and from when
//   allowance(rows, now) -> {days: [{date, share}], share}   the last seven days' share of the weekly
//       allowance (WHO-ITU H.870, the dose sensor's hourly change), today last; share their sum (a
//       rolling week, SPEC-068 open point: Apple's and H.870's presentation)
//   listeningWeek(stats, listening, hass, now) -> {hours, lastWeek, tracks, sources, quality, clock, genres}
//       genres: this week's hours per genre, the largest first ([{label, hours}]), from media-screen's
//       sensor.<prefix>_genre_hours (attribute week, valid while week_start is this Monday); [] without it
//   evenings / peakToday                           from the room level's hourly statistics

import { ALLOWANCE } from "./media-screen/dose.js";
import { evenings, sumChange, weekStart } from "./media-screen/week.js";
import { sourceColour } from "./media-screen/accents.js";

export { evenings };

// The screen's views in its own order (media-screen lib/rotation.js) and the options of its
// input_select (English, the helper's values).
export const SCREEN_VIEWS = ["now_playing", "lyrics", "room", "sound", "rhythm", "spectrum", "track_landscape", "key_spectrum", "boomy", "room_curve", "mood", "listening", "evening", "genres", "sound_map", "vinyl"];
const OPTIONS = { now_playing: "Now playing", lyrics: "Lyrics", room: "Room", sound: "Sound", rhythm: "Rhythm", spectrum: "Spectrum", track_landscape: "Track landscape", key_spectrum: "Key spectrum", boomy: "Boomy notes", room_curve: "Room curve", mood: "Mood", listening: "Listening", evening: "Evening", genres: "Genres", sound_map: "Sound map", vinyl: "Vinyl" };
export const optionOf = (view) => OPTIONS[view];
export const viewOf = (option) => Object.keys(OPTIONS).find((k) => OPTIONS[k] === option);

const DAY_MS = 86400000;
const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const num = (hass, id) => {
  const v = Number.parseFloat(hass?.states?.[id]?.state);
  return Number.isFinite(v) ? v : null;
};

export function mediaScreenOf(hass) {
  const ids = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("sensor.")).sort();
  for (const id of ids) {
    const a = hass.states[id].attributes ?? {};
    // A template sensor's attribute is rendered: Home Assistant holds the contract's 1 as "1".
    if (a.component !== "media-screen" || Number(a.screen_content) !== 1 || typeof a.prefix !== "string") continue;
    const listening = hass.states[`sensor.${a.prefix}_listening`]?.attributes ?? {};
    // With every view off the screen shows now playing (media-screen lib/rotation.js).
    const on = Array.isArray(a.views) ? a.views.filter((v) => SCREEN_VIEWS.includes(v)) : SCREEN_VIEWS;
    const views = on.length ? on : ["now_playing"];
    return { id, prefix: a.prefix, label: a.label || hass.states[id].state, views, listening };
  }
  return null;
}

export function helperIds(prefix) {
  return {
    view: `input_select.${prefix}_view`, rotation: `input_boolean.${prefix}_rotation`,
    rotationS: `input_number.${prefix}_rotation_s`, layout: `input_select.${prefix}_layout`,
    style: `input_select.${prefix}_background_style`, accent: `input_select.${prefix}_accent`,
    margin: `input_number.${prefix}_cover_margin`, lyricsOffset: `input_number.${prefix}_lyrics_offset`,
    grain: `input_boolean.${prefix}_grain`, viewSwitch: (v) => `input_boolean.${prefix}_view_${v}`,
    // SPEC-067 Amendment 2: the Sound map view's map, the Band map's octave, Live (only with its floorplan_area).
    soundMap: `input_select.${prefix}_sound_map`, soundOctave: `input_select.${prefix}_sound_octave`,
    soundLive: `input_boolean.${prefix}_sound_live`,
    // SPEC-087: the Modes map's look (Relief, Water, Wind).
    soundModesLook: `input_select.${prefix}_sound_modes_look`,
    scheme: `input_select.${prefix}_scheme`,
  };
}

export function screenViewOf(hass, screen) {
  return viewOf(hass?.states?.[helperIds(screen.prefix).view]?.state) ?? "now_playing";
}

// The statistics one call reads: the totals of the Week view, the dose of the allowance, the room
// level of the evenings and today's peak.
export function statisticIds(listening = {}) {
  const maps = [listening.sources, listening.quality].filter(isObject).flatMap((m) => Object.values(m));
  return [...new Set([listening.hearing_dose, listening.room_level, ...maps].filter((id) => typeof id === "string"))];
}

// From last week's Monday: the Week view compares with last week; the allowance's seven days and
// the evenings lie within it.
export function statsStart(now) {
  const start = weekStart(now);
  start.setDate(start.getDate() - 7);
  return start;
}

const dayStart = (now, back) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - back);
  return d;
};

export function allowance(rows, now) {
  const days = [];
  for (let k = 6; k >= 0; k--) {
    const from = dayStart(now, k).getTime();
    const to = dayStart(now, k - 1).getTime();
    const pa2h = sumChange((rows || []).filter((r) => r.start >= from && r.start < to));
    days.push({ date: new Date(from), share: (pa2h / ALLOWANCE) * 100 });
  }
  return { days, share: days.reduce((s, d) => s + d.share, 0) };
}

export function peakToday(rows, now) {
  const midnight = dayStart(now, 0).getTime();
  const today = (rows || []).filter((r) => r.start >= midnight && Number.isFinite(r.max));
  return today.length ? Math.max(...today.map((r) => r.max)) : null;
}

// The Week view: this week's hours (the hours sensor, else the sources' sum) and last week's (the
// sensor's last_period, a utility meter's, else the sources' sum); per source this week and last,
// each in the media screen's fixed colour; the quality shares; the week's listening by hour of day.
export function listeningWeek(stats, listening = {}, hass, now) {
  const monday = weekStart(now).getTime();
  const before = monday - 7 * DAY_MS;
  const rowsOf = (id) => stats?.[id] || [];
  const thisWeek = (id) => sumChange(rowsOf(id).filter((r) => r.start >= monday));
  const lastWeek = (id) => sumChange(rowsOf(id).filter((r) => r.start >= before && r.start < monday));
  const entries = (map) => (isObject(map) ? Object.entries(map).filter(([, id]) => typeof id === "string") : []);
  const colours = isObject(listening.colours) ? listening.colours : {};
  const sources = entries(listening.sources).map(([label, id], i) => ({
    label, id, hours: thisWeek(id), last: lastWeek(id), colour: sourceColour(label, i, colours) }));
  const quality = entries(listening.quality).map(([label, id]) => ({ label, id, hours: thisWeek(id) }));
  const sum = (list, key) => (list.length ? list.reduce((s, x) => s + x[key], 0) : null);
  const lastPeriod = Number.parseFloat(hass?.states?.[listening.hours_week]?.attributes?.last_period);
  const clock = Array.from({ length: 24 }, () => 0);
  for (const [, id] of entries(listening.sources)) {
    for (const r of rowsOf(id)) {
      if (r.start >= monday && Number.isFinite(r.change)) clock[new Date(r.start).getHours()] += r.change;
    }
  }
  const gh = typeof listening.genre_hours === "string" ? hass?.states?.[listening.genre_hours]?.attributes : null;
  const mondayText = (() => { const d = new Date(monday); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const genres = gh && isObject(gh.week) && gh.week_start === mondayText
    ? Object.entries(gh.week).map(([label, h]) => ({ label, hours: Number(h) })).filter((g) => g.hours > 0.05).sort((a, b) => b.hours - a.hours)
    : [];
  return {
    genres,
    hours: num(hass, listening.hours_week) ?? sum(sources, "hours"),
    lastWeek: Number.isFinite(lastPeriod) ? lastPeriod : sum(sources, "last"),
    tracks: num(hass, listening.tracks_week),
    sources, quality, clock: sources.length ? clock : null,
  };
}

// One call for every figure (hourly long-term statistics, allowed to a non-admin user): null when
// there is nothing to ask for or no connection; a failed call rejects.
export async function loadStats(hass, ids, now) {
  if (!ids.length || typeof hass?.callWS !== "function") return null;
  return hass.callWS({ type: "recorder/statistics_during_period", start_time: statsStart(now).toISOString(),
    statistic_ids: ids, period: "hour", types: ["mean", "min", "max", "change"] });
}
