// A fake `hass` for the browser check (tools/ramka_ng_browser_check.mjs): a state for every entity
// the card config names, demo values like the v13 prototype (21.7° inside, -0.3° outside, CO₂ up to
// 1240, a playing track, a photo from examples/demo-home/media). Fictional values; no network.

export const NOW = new Date(2026, 11, 6, 21, 13);

const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z", last_updated: "2026-12-06T20:00:00Z" });
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:00`;

const TEMPERATURE = ["21.7", "21.2", "20.9", "21.4", "19.8", "20.3", "19.5"];
const HUMIDITY = ["41", "44", "46", "40", "47", "45", "43"];
// The photo is served by the harness's own static server, from the repository root.
export const COVER = "/examples/demo-home/media/cover-glass-hours.png";
export const PHOTO = "/examples/demo-home/media/ambient-sea.jpg";

// The air readings beside CO₂, by the tile's name (PM2.5, VOC, NOx), and the tile an id is.
const READINGS = { "PM2.5": "0.4", VOC: "138", NOx: "1" };
const airTile = (config, id) => (config.air?.rooms ?? []).flatMap((r) => r.tiles ?? []).find((t) => t.entity === id)?.name;

// Today's and the coming days' events for the calendar REST call (`calendars/<id>?start=…`).
function calendarEvents(none) {
  const ev = (summary, d, h, m, hours) => ({ summary, start: { dateTime: new Date(2026, 11, d, h, m).toISOString() }, end: { dateTime: new Date(2026, 11, d, h + hours, m).toISOString() } });
  const later = [ev("Dentist", 9, 9, 0, 1), ev("Football practice", 10, 17, 30, 1)];
  if (none) return later;
  return [ev("Dinner with friends", 6, 19, 0, 3), ev("Night walk", 6, 22, 30, 1), ev("School run", 7, 8, 0, 1), ev("Piano lesson", 7, 17, 0, 1), ...later];
}

// Every entity id (domain.object) a config names, in any depth.
export function entityIds(config) {
  const ids = new Set();
  const walk = (v) => {
    if (typeof v === "string") { if (/^[a-z_]+\.[a-z0-9_]+$/.test(v)) ids.add(v); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(config);
  return [...ids];
}

// The helpers' values for one run, by key.
function helperValues(o) {
  return {
    ui: o.ui, page: o.page, placement: o.placement, back: "60", approach: "home", rotate: o.rotate === "on" ? "on" : "off",
    rotation: o.list || o.rotation || "overview,climate,air,photos", hidden: "", theme: o.theme, font: "geist", look: o.look || "sharp", frontend: "ramka-ng",
  };
}

export function statesFor(config, o) {
  const states = {};
  const helperIds = new Map(Object.entries(config.helpers ?? {}).map(([k, id]) => [id, k]));
  const values = helperValues(o);
  const rooms = config.rooms ?? [];
  for (const id of entityIds(config)) {
    if (helperIds.has(id)) { states[id] = st(values[helperIds.get(id)]); continue; }
    const [domain] = id.split(".");
    if (domain === "light") states[id] = st(id.endsWith("living_room") || id.endsWith("dining") ? "on" : "off", { brightness: 180 });
    else if (domain === "cover") states[id] = st("open", { current_position: 100 });
    else if (domain === "calendar") states[id] = st("on", { message: "Dinner with friends", start_time: local(new Date(2026, 11, 6, 19)), end_time: local(new Date(2026, 11, 6, 22)), all_day: false });
    else if (domain === "media_player") states[id] = st("playing", { media_title: "Glass Hours", media_artist: "The Quiet Meridian", media_album_name: "Glass Hours", entity_picture: COVER,
      media_position: 60, media_duration: 240, media_position_updated_at: "2026-12-06T20:13:00Z", volume_level: 0.4 });
    else if (domain === "plant") {
      const k = ["monstera", "ficus", "basil"].findIndex((n) => id.endsWith(n));
      const name = id.split(".")[1].replace(/^./, (c) => c.toUpperCase());
      states[id] = st(k === 2 ? "problem" : "ok", { friendly_name: name, moisture: [42, 55, 11][k] ?? 40, conductivity: [800, 1200, 300][k] ?? 800,
        brightness: [900, 1400, 600][k] ?? 900, temperature: 21 });
    } else if (domain === "weather") states[id] = st("fog", { temperature: -0.3, humidity: 96, temperature_unit: "°C" });
    else if (domain === "image") states[id] = st("2026-12-06T20:00:00", { entity_picture: PHOTO });
    else if (id === config.photo?.series) states[id] = st("Summer by the sea");
    else if (id === config.photo?.path) states[id] = st("Albums/2025-07-12 Summer by the sea/IMG_0001.jpg");
    else if (id === config.attention) states[id] = st(0, { items: [] });
    else if (id === config.air_limits?.raised) states[id] = st("800");
    else if (id === config.air_limits?.high) states[id] = st("1200");
    else if (domain === "input_button") states[id] = st("unknown");
    else if (id === config.climate?.outside?.temperature) states[id] = st("-3.4", { unit_of_measurement: "°C", device_class: "temperature" });
    else if (id === config.climate?.outside?.humidity) states[id] = st("89", { unit_of_measurement: "%", device_class: "humidity" });
    else if ((config.air?.rooms ?? []).some((r) => r.score?.entity === id)) states[id] = st("82");
    else if (domain === "sensor" && READINGS[airTile(config, id)] != null) states[id] = st(READINGS[airTile(config, id)]);
    else if (domain === "sensor") {
      const k = rooms.findIndex((r) => r.temperature === id || r.humidity === id);
      if (rooms.some((r) => r.temperature === id)) states[id] = st(TEMPERATURE[k % TEMPERATURE.length], { unit_of_measurement: "°C", device_class: "temperature" });
      else if (rooms.some((r) => r.humidity === id)) states[id] = st(HUMIDITY[k % HUMIDITY.length], { unit_of_measurement: "%", device_class: "humidity" });
      else if (rooms.some((r) => r.co2 === id)) states[id] = st(["1240", "710", "642"][rooms.filter((r) => r.co2).findIndex((r) => r.co2 === id) % 3], { unit_of_measurement: "ppm", device_class: "carbon_dioxide" });
      else states[id] = st("0");
    } else states[id] = st("on");
  }
  return states;
}

// A statistics answer for recorder/statistics_during_period: 24 hourly means around a value. CO₂
// (a value over 300) has a closed-room morning: a peak over 1200 around 9 o'clock, back to the
// value by the afternoon, each hour's max a little over its mean (the Air screen's patches).
function statistics(req, states) {
  const out = {};
  for (const id of req.statistic_ids ?? []) {
    const base = Number(states[id]?.state) || 21;
    out[id] = Array.from({ length: 24 }, (_, i) => {
      const start = NOW.getTime() - (24 - i) * 3600e3;
      const hour = new Date(start).getHours();
      const co2 = base > 300;
      const mean = co2 ? Math.min(base, 760) + 560 * Math.exp(-((hour - 9) ** 2) / 5) + 20 * Math.sin(i / 3) : base + Math.sin(i / 4) * 0.4;
      return { start, end: start + 3600e3, mean, min: mean - (co2 ? 40 : 0.5), max: mean + (co2 ? 60 : 0.5) };
    });
  }
  return out;
}

// A history answer for history/history_during_period (minimal rows {s, lu}), a point every 5 minutes
// ending at the current value: CO₂ climbs over the last three hours (the Air screen's "above … for"),
// the others wander around their value.
function history(req, states) {
  const out = {};
  const start = Date.parse(req.start_time), end = Date.parse(req.end_time);
  for (const id of req.entity_ids ?? []) {
    const base = Number(states[id]?.state);
    if (!Number.isFinite(base)) continue;
    const n = Math.max(1, Math.floor((end - start) / 300e3));
    out[id] = Array.from({ length: n + 1 }, (_, i) => {
      const t = start + i * 300e3, age = (end - t) / 3600e3;
      const v = base > 300 ? base - 320 * Math.min(1, age / 3) + 18 * Math.sin(i / 3) * Math.min(1, age) : base * (1 + 0.15 * Math.sin(i / 9));
      return { s: String(Math.round(v * 10) / 10), lu: t / 1000 };
    });
  }
  return out;
}

// Tomorrow's high and the next hours, for the Outside card.
function forecast(kind) {
  if (kind === "daily") {
    return Array.from({ length: 5 }, (_, i) => ({ datetime: new Date(2026, 11, 6 + i, 12).toISOString(), temperature: 1.5 + i, templow: -2 + i, condition: "cloudy" }));
  }
  return Array.from({ length: 24 }, (_, i) => ({ datetime: new Date(NOW.getTime() + i * 3600e3).toISOString(), temperature: -0.3 + Math.sin(i / 5), condition: "fog" }));
}

// The fictional floor plan the floorplan dashboard holds (metres), its seven rooms by area, and the
// area registry that places each entity in a room (Ambient's Plan screen).
const PLAN = { schema: 1, floors: [{ floor_id: null, rooms: [
  { area_id: "living_room", polygon: [[0, 0], [6.8, 0], [6.8, 6], [0, 6]] },
  { area_id: "dining", polygon: [[6.8, 0], [10.8, 0], [10.8, 3.8], [6.8, 3.8]] },
  { area_id: "kitchen", polygon: [[10.8, 0], [15.2, 0], [15.2, 3.8], [10.8, 3.8]] },
  { area_id: "hall", polygon: [[6.8, 3.8], [15.2, 3.8], [15.2, 6], [6.8, 6]] },
  { area_id: "bedroom", polygon: [[0, 6], [6, 6], [6, 11.4], [0, 11.4]] },
  { area_id: "kids_room", polygon: [[6, 6], [10.4, 6], [10.4, 11.4], [6, 11.4]] },
  { area_id: "office", polygon: [[10.4, 6], [15.2, 6], [15.2, 11.4], [10.4, 11.4]] },
] }] };
const PLANT_AREA = { monstera: "living_room", ficus: "office", basil: "kitchen" };
function registry(config) {
  const entities = {}, areas = {};
  const put = (id, area) => { if (id && area) entities[id] = { entity_id: id, area_id: area, device_id: null }; };
  for (const r of config.rooms ?? []) { put(r.temperature, r.id); put(r.humidity, r.id); put(r.co2, r.id === "home" ? "dining" : r.id); areas[r.id] = { area_id: r.id, name: r.name }; }
  for (const l of config.lights ?? []) put(l.entity, l.room);
  for (const [n, a] of Object.entries(PLANT_AREA)) put(`plant.${n}`, a);
  put(config.media?.player, "living_room");
  put("binary_sensor.balcony_door_contact", "living_room");
  return { entities, areas, devices: {} };
}

// The hass the app gets. A write to a helper changes its state and calls `onChange(hass)`, so the
// page can hand the app a fresh object (as Home Assistant does).
export function makeHass(config, o, onChange = () => {}) {
  const reg = registry(config);
  const make = (states) => ({
    language: "en", states, ...reg,
    hassUrl: (p) => p,
    callWS: (req) => Promise.resolve(req?.type === "recorder/statistics_during_period" ? statistics(req, states)
      : req?.type === "history/history_during_period" ? history(req, states)
      : req?.type === "lovelace/config" && req.url_path === "floorplan" ? { views: [{ cards: [{ type: "custom:floorplan-card", plan: PLAN }] }] } : {}),
    callApi: (method, path) => Promise.resolve(path.startsWith("calendars/") ? calendarEvents(o.calendar === "none") : {}),
    connection: { subscribeMessage: (cb, msg) => { cb({ forecast: forecast(msg.forecast_type) }); return Promise.resolve(() => {}); } },
    callService(domain, service, data) {
      const id = data?.entity_id;
      if (!id || !states[id]) return Promise.resolve();
      const value = service === "turn_on" ? "on" : service === "turn_off" ? "off" : data.value ?? data.option ?? states[id].state;
      const next = { ...states, [id]: st(value) };
      onChange(make(next));
      return Promise.resolve();
    },
  });
  return make(statesFor(config, o));
}
