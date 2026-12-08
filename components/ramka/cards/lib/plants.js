// What a plant needs, read from Home Assistant (SPEC-022, SPEC-048): the plants of a card config
// (a list, or `discover`), their good bands, the readings and their age, the action of the day and
// the order the plants are shown in. Shared by the classic plants-card and Ramka NG's Plants page.
// No DOM. `tr(key, vars)` is the caller's translator for card.plants.* keys; `now` is epoch ms.
import { language } from "./i18n.js";

export const GAUGES = [
  { key: "brightness", label: "card.plants.gauge.sun", value: (a) => a.max_brightness ?? a.brightness },
  { key: "conductivity", label: "card.plants.gauge.fertiliser", value: (a) => a.conductivity },
  { key: "moisture", label: "card.plants.gauge.water", value: (a) => a.moisture },
];
export const STATE_ORDER = { need: 0, neutral: 1, good: 2 };
export const HOUR = 3600000;
export const DAY = 24 * HOUR;

export const objectId = (entity) => entity.slice(entity.indexOf(".") + 1);

// The plants: the config's list, or every plant.* the plants component marked (domosenso_plant).
export function plantsOf(hass, config) {
  if (!config.discover) return config.plants ?? [];
  return Object.keys(hass?.states ?? {})
    .filter((id) => id.startsWith("plant.") && hass.states[id].attributes.domosenso_plant)
    .sort()
    .map((id) => {
      const a = hass.states[id].attributes;
      return { ...(a.domosenso_bands || {}), entity: id, room: a.domosenso_room, rooms: a.domosenso_rooms,
               medium: a.domosenso_medium };
    });
}

export const isHydro = (hass, p) => (p.medium || hass.states[p.entity]?.attributes?.domosenso_medium) === "hydroculture";

export function moistureId(hass, p) {
  if (isHydro(hass, p)) return undefined;
  const s = hass.states[p.entity];
  return p.moisture || (s && s.attributes.sensors && s.attributes.sensors.moisture);
}

export function legacyHistory(hass, p) {
  const legacy = hass.states[p.entity]?.attributes?.domosenso_legacy_moisture_history;
  return legacy && typeof legacy.statistic_id === "string" && Number.isFinite(Date.parse(legacy.before)) ? legacy : null;
}

// The statistic ids a page of plants reads: each moisture sensor, and a sensor it replaced.
export const statisticIds = (hass, plants) =>
  [...new Set(plants.flatMap((p) => [moistureId(hass, p), legacyHistory(hass, p)?.statistic_id]).filter(Boolean))];

// The hourly moisture rows of a plant ({start, mean}), stitched to the sensor it replaced.
export function moistureRows(stats, hass, p) {
  const current = stats?.[moistureId(hass, p)] || [];
  const legacy = legacyHistory(hass, p);
  if (!legacy) return current;
  const before = Date.parse(legacy.before);
  const hour = Math.floor(before / HOUR) * HOUR;
  const old = stats?.[legacy.statistic_id] || [];
  const points = new Map(old.filter((x) => x.start < before && x.mean != null).map((x) => [x.start, x]));
  for (const row of current) if (row.start >= hour && row.mean != null) points.set(row.start, row);
  return [...points.values()].sort((a, b) => a.start - b.start);
}

export function readingStatus(hass, p) {
  const declared = hass.states[p.entity]?.attributes?.domosenso_reading_status;
  const status = hass.states[declared || `sensor.${objectId(p.entity)}_reading_status`]?.attributes;
  return status || (declared ? {} : null);
}

export function readingAge(report, limit, tr, now = Date.now()) {
  const at = Date.parse(report?.at);
  if (!Number.isFinite(at) || at > now) return { stale: true, text: tr("card.plants.noReading") };
  const minutes = Math.floor((now - at) / 60000);
  const stale = report.available !== true || minutes >= limit * 60;
  const key = minutes < 1 ? "ageNow" : minutes < 60 ? "ageMinutes" : minutes < 1440 ? "ageHours" : "ageDays";
  const count = minutes < 60 ? minutes : Math.floor(minutes / (minutes < 1440 ? 60 : 1440));
  const age = tr(`card.plants.${key}`, { count });
  return { stale, text: stale ? tr("card.plants.staleReading", { age }) : age };
}

export function readingLabels(hass, p, tr, now = Date.now()) {
  const status = readingStatus(hass, p);
  if (!status) return null;
  const { readings = {}, stale_hours: limit = 6 } = status;
  const labels = { temperature: ["card.plants.readingTemperature", "°C"], moisture: ["card.plants.gauge.water", "%"],
    brightness: ["card.plants.gauge.sun", "lx"], conductivity: ["card.plants.gauge.fertiliser", "µS/cm"] };
  return Object.fromEntries(Object.entries(labels).map(([key, [label, unit]]) => {
    const report = readings[key];
    const age = readingAge(report, limit, tr, now);
    const reading = Number.isFinite(report?.value) ? `${report.value.toLocaleString(language(hass), { maximumFractionDigits: 2 })} ${unit} · ` : "";
    return [key, { ...age, value: report?.value, summary: `${reading}${age.text}`, detail: `${tr(label)} · ${reading}${age.text}` }];
  }));
}

export function bands(config, p) {
  const d = { min_moisture: 15, max_moisture: 60, min_conductivity: 350, max_conductivity: 2000,
              min_brightness: 500, ...(config.defaults || {}), ...p };
  return {
    moisture: { lo: d.min_moisture, hi: d.max_moisture, top: d.max_moisture * 1.25, log: false },
    conductivity: { lo: d.min_conductivity, hi: d.max_conductivity, top: d.max_conductivity * 1.25, log: false },
    brightness: { lo: d.min_brightness, hi: Infinity, bottom: 100, top: d.min_brightness * 4, log: true },
  };
}

// Where a value sits on its bar, 0..100 %.
export function gaugePos(b, v) {
  const f = b.log
    ? (Math.log10(Math.max(v, b.bottom)) - Math.log10(b.bottom)) / (Math.log10(b.top) - Math.log10(b.bottom))
    : v / b.top;
  return Math.max(0, Math.min(100, f * 100));
}

// When it was watered, or when it will need water (that one wins when known).
export function plantMeta(hass, p, tr, now = Date.now()) {
  const id = objectId(p.entity);
  const inDays = parseFloat(hass.states[`sensor.${id}_water_in_days`]?.state);
  if (Number.isFinite(inDays)) {
    if (inDays < 1) return { inDays, text: tr("card.plants.waterToday") };
    if (inDays < 2) return { inDays, text: tr("card.plants.waterTomorrow") };
    return { inDays, text: tr("card.plants.waterIn", { count: Math.round(inDays) }) };
  }
  const at = Date.parse(hass.states[`sensor.${id}_last_watered`]?.state);
  if (!Number.isFinite(at)) return { inDays: null, text: "" };
  // Calendar days: watered at 23:00 is "yesterday" the next morning.
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((midnight(new Date(now)) - midnight(new Date(at))) / DAY);
  const key = ago <= 0 ? "wateredToday" : ago === 1 ? "wateredYesterday" : "wateredAgo";
  return { inDays: null, text: tr(`card.plants.${key}`, { count: ago }) };
}

// The actions, most urgent first: rank 0 water, 1 too wet, 2 something else to do, 3 nothing,
// 4 no reading; then the tile's state.
export function readPlant(hass, config, p, tr, now = Date.now()) {
  const s = hass.states[p.entity];
  const a = (s && s.attributes) || {};
  const b = bands(config, p);
  const v = Object.fromEntries(GAUGES.map((g) => [g.key, parseFloat(g.value(a))]));
  const peak = parseFloat(hass.states[`sensor.${objectId(p.entity)}_illuminance_max_24h`]?.state);
  if (Number.isFinite(peak)) v.brightness = peak;
  const readings = readingLabels(hass, p, tr, now);
  if (isHydro(hass, p)) return readHydro(a, b, v, readings, tr);
  const m = plantMeta(hass, p, tr, now);
  if (readings) {
    for (const g of GAUGES) {
      if (readings[g.key].stale || !Number.isFinite(v[g.key])) v[g.key] = readings[g.key].value;
    }
    if (readings.moisture.stale) return { a, b, v, m: { text: "" }, readings, rank: 4, state: "neutral", text: "" };
  }
  if (!Number.isFinite(v.moisture)) {
    return { a, b, v, m, readings, rank: 4, state: "neutral", text: tr("card.plants.noReading") };
  }
  const acts = [];
  let rank = 3;
  if (v.moisture < b.moisture.lo) { acts.push(tr("card.plants.water")); rank = 0; }
  else if (v.moisture > b.moisture.hi) { acts.push(tr("card.plants.dontWater")); rank = 1; }
  if (!readings?.brightness.stale && Number.isFinite(v.brightness) && v.brightness < b.brightness.lo) acts.push(tr("card.plants.moreLight"));
  if (!readings?.conductivity.stale && Number.isFinite(v.conductivity) && v.conductivity < b.conductivity.lo) acts.push(tr("card.plants.fertilise"));
  else if (!readings?.conductivity.stale && Number.isFinite(v.conductivity) && v.conductivity > b.conductivity.hi) acts.push(tr("card.plants.flush"));
  const temp = String(a.problem || "");
  if (!readings?.temperature.stale && temp.includes("temperature low")) acts.push(tr("card.plants.tooCold"));
  if (!readings?.temperature.stale && temp.includes("temperature high")) acts.push(tr("card.plants.tooWarm"));
  if (acts.length && rank === 3) rank = 2;
  const state = rank < 3 ? "need" : m.inDays != null && m.inDays <= 3 ? "neutral" : "good";
  return { a, b, v, m, readings, rank, state, text: acts.join(" · ") };
}

// Hydroculture: light and temperature only; the soil readings are left out, not shown as missing.
function readHydro(a, b, v, readings, tr) {
  const m = { inDays: null, text: tr("card.plants.hydroculture") };
  v.moisture = NaN;
  v.conductivity = NaN;
  if (readings && !Number.isFinite(v.brightness)) v.brightness = readings.brightness.value;
  const light = readings ? !readings.brightness.stale : true;
  if (!Number.isFinite(v.brightness) || !light) {
    return { a, b, v, m, readings, hydro: true, rank: 4, state: "neutral", text: tr("card.plants.noReading") };
  }
  const acts = [];
  if (v.brightness < b.brightness.lo) acts.push(tr("card.plants.moreLight"));
  const temp = String(a.problem || "");
  if (!readings?.temperature.stale && temp.includes("temperature low")) acts.push(tr("card.plants.tooCold"));
  if (!readings?.temperature.stale && temp.includes("temperature high")) acts.push(tr("card.plants.tooWarm"));
  const rank = acts.length ? 2 : 3;
  return { a, b, v, m, readings, hydro: true, rank, state: rank < 3 ? "need" : "good", text: acts.join(" · ") };
}

// Every plant with its reading: needs something, then neutral, then good; within that the most
// urgent action, then the driest against its threshold; no reading last.
export function plantRows(hass, config, tr, now = Date.now()) {
  const dryness = (r) => (Number.isFinite(r.v.moisture) ? r.v.moisture - r.b.moisture.lo : Infinity);
  return plantsOf(hass, config).map((p) => ({ p, r: readPlant(hass, config, p, tr, now) }))
    .sort((x, y) => STATE_ORDER[x.r.state] - STATE_ORDER[y.r.state] || x.r.rank - y.r.rank
      || (dryness(x.r) === dryness(y.r) ? 0 : dryness(x.r) < dryness(y.r) ? -1 : 1));
}

// The pages for `count` plants: tile pages of `per`, then (above four plants, unless `list` is
// false) list pages with the rows shared evenly (15 plants at 7 a page: 5, 5, 5).
export function plantPages(count, per, config = {}) {
  per = Math.max(1, Math.round(per));
  const tilePages = Math.ceil(count / per);
  const listPages = config.list !== false && count > 4
    ? Math.ceil(count / Math.max(1, Math.round(config.list_rows || 7))) : 0;
  return { per, tilePages, listPages, pages: tilePages + listPages, listRows: listPages ? Math.ceil(count / listPages) : 0 };
}

// The rows on page `page` of `rows`: {list, shown}.
export function pageRows(rows, page, layout) {
  if (page >= layout.tilePages) {
    const j = page - layout.tilePages;
    return { list: true, shown: rows.slice(j * layout.listRows, j * layout.listRows + layout.listRows) };
  }
  return { list: false, shown: rows.slice(page * layout.per, page * layout.per + layout.per) };
}

// The plant's name and room in the dashboard's language when given per language (plants
// component: domosenso_names, domosenso_rooms), else the friendly name and the room.
export const plantName = (hass, p, a) => (a.domosenso_names && a.domosenso_names[language(hass)]) || a.friendly_name || p.entity;
export const plantRoom = (hass, p) => (p.rooms && p.rooms[language(hass)]) || p.room || "";
