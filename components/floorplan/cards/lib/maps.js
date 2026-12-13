// The maps of the plants, climate and light layers (SPEC-028 Amendment 7) and the radio layer's
// Wi-Fi maps (SPEC-044): which maps a layer has, each map's 24-hour figure, a point's reading
// entities, the heat drawn inside each room and the lamps. Pure: no DOM, so `node --test` covers it
// directly.

import { pointInPolygon } from "./geometry.js";
import { BANDS } from "./wifi.js";

// Per layer its maps, the first the default, each with the figure "24 h" shows: a plant suffers
// from its coldest hour and its driest soil and needs its brightest (light is zero every night); a
// room is judged by its mean, its air by its worst CO2. Lamps have no 24-hour figure.
export const MAPS = {
  plants: [["illuminance", "max"], ["temperature", "min"], ["moisture", "min"]],
  climate: [["temperature", "mean"], ["humidity", "mean"], ["carbon_dioxide", "max"]],
  light: [["illuminance", "max"], ["lamps", null]],
  // Predictions, with no 24-hour figure; only the bands some access point serves are offered.
  radio: [["wifi_24", null], ["wifi_5", null], ["wifi_6", null], ["serving", null], ["confidence", null],
    ["traffic_heat", null], ["traffic_links", null]],
  // Live sound over the rooms with an audio sensor (lib/sound.js); no 24-hour figure.
  media: [["spl", null], ["loudness", null], ["effect", null], ["bass", null], ["band", null], ["tone", null], ["live", null]],
};

// The band of a Wi-Fi map (a map id is a translation key: no dot in it).
export const BAND_OF = { wifi_24: "2.4", wifi_5: "5", wifi_6: "6" };

// Fixed, so two days compare. Ramps run low to high.
export const SCALES = {
  temperature: { lo: 17, hi: 24, unit: "°C", digits: 1, ramp: ["#2c7bb6", "#abd9e9", "#ffffbf", "#fdae61", "#d7191c"] },
  humidity: { lo: 30, hi: 60, unit: "%", digits: 0, ramp: ["#8c510a", "#d8b365", "#f6e8c3", "#5ab4ac", "#01665e"] },
  moisture: { lo: 10, hi: 50, unit: "%", digits: 0, ramp: ["#8c510a", "#d8b365", "#f6e8c3", "#5ab4ac", "#01665e"] },
  carbon_dioxide: { lo: 400, hi: 1400, unit: "ppm", digits: 0, ramp: ["#1a9850", "#91cf60", "#fee08b", "#fc8d59", "#d73027"] },
  illuminance: { lo: 0, hi: 20000, unit: "lx", digits: 0, log: true, ramp: ["#1b1f3a", "#3b3f75", "#a07a2a", "#f2c14e", "#fff3b0"] },
  // Logarithmic by decade (0.1 to 1000 Mbit/s); a sequential ramp, pale to deep orange.
  mbps: { lo: 0.1, hi: 1000, unit: "Mbit/s", digits: 2, log: "decade", marks: [1, 10, 100], ramp: ["#fff1de", "#fdd0a2", "#fd8d3c", "#d94801", "#7f2704"] },
  // Marks: -67 dBm, the usual floor for calls, and -75 dBm.
  dbm: { lo: -90, hi: -30, unit: "dBm", digits: 0, marks: [-67, -75], ramp: ["#d7191c", "#fdae61", "#ffffbf", "#a6d96a", "#1a9641"] },
};

// What a label lists, in this order before the shown map's reading moves to the front.
const PLANT_READINGS = ["temperature", "illuminance", "moisture"];
const ROOM_READINGS = ["temperature", "humidity", "carbon_dioxide", "illuminance"];
// A plant entity names its sensors by these keys (the plant integration's `sensors` attribute).
const PLANT_KEYS = { temperature: "temperature", brightness: "illuminance", moisture: "moisture" };

export const STEP_M = 0.15;      // the heat grid's cell

export const mapsOf = (layer) => MAPS[layer] ?? null;

// The figure a layer's rule gives a reading on its labels: the map's own, else the mean.
export function ruleOf(layer, cls) {
  return MAPS[layer]?.find(([c]) => c === cls)?.[1] ?? "mean";
}

// A point's reading entities by device class: its own sensors, a plant's named sensors.
export function readingIds(hass, entityIds) {
  const out = {};
  for (const id of entityIds) {
    const st = hass.states?.[id];
    if (id.startsWith("plant.")) {
      for (const [key, cls] of Object.entries(PLANT_KEYS)) {
        const sensor = st?.attributes?.sensors?.[key];
        if (sensor && !out[cls]) out[cls] = sensor;
      }
      continue;
    }
    const cls = st?.attributes?.device_class;
    if (SCALES[cls] && !out[cls]) out[cls] = id;
  }
  return out;
}

// The readings a label lists: a plant's three, any other point's room readings; the light layer
// light only. The shown map's reading first.
export function labelClasses(layer, isPlant, shown) {
  const list = layer === "light" ? ["illuminance"] : isPlant ? PLANT_READINGS : ROOM_READINGS;
  return [...list].sort((a, b) => (b === shown) - (a === shown));
}

// One figure from hourly statistics rows ({mean, min, max}): the lowest min, the highest max or the
// mean of the means; undefined without rows.
export function figure(rows, rule) {
  const vals = (rows || []).map((r) => r?.[rule]).filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!vals.length) return undefined;
  if (rule === "min") return Math.min(...vals);
  if (rule === "max") return Math.max(...vals);
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

// A state's number, or undefined.
export function nowValue(hass, id) {
  const v = Number.parseFloat(hass.states?.[id]?.state);
  return Number.isFinite(v) ? v : undefined;
}

export function formatValue(cls, v) {
  const s = SCALES[cls];
  return `${v.toFixed(s.digits)} ${s.unit}`;
}

const hex = (c) => [16, 8, 0].map((s) => (parseInt(c.slice(1), 16) >> s) & 255);

// A value's colour on its scale's ramp, clamped to the ends.
export function colourAt(cls, v) {
  const s = SCALES[cls];
  let t = s.log === "decade"
    ? (Math.log10(Math.max(s.lo, Math.min(s.hi, v))) - Math.log10(s.lo)) / (Math.log10(s.hi) - Math.log10(s.lo))
    : s.log ? Math.log1p(Math.max(0, v)) / Math.log1p(s.hi) : (v - s.lo) / (s.hi - s.lo);
  t = Math.max(0, Math.min(1, t)) * (s.ramp.length - 1);
  const i = Math.min(s.ramp.length - 2, Math.floor(t));
  const [a, b] = [hex(s.ramp[i]), hex(s.ramp[i + 1])];
  const f = t - i;
  return `rgb(${a.map((x, k) => Math.round(x * (1 - f) + b[k] * f)).join(",")})`;
}

// The heat inside each room from that room's own samples ([{at: [x, y], value, id?}]), by inverse
// distance squared on a STEP_M grid: walls stop it, no room borrows another's readings, except the
// rooms of one open space (`groups`: lists of room indices), which share theirs in a straight line.
// `bases` (per room index, optional) is the room's own sensor as Home Assistant names it for the
// area: {id, value}. A room with one takes its value everywhere, and each other sample only pulls
// the cells within SPOT_M of it towards its own value: a sensor on an amplifier or at a vent is a
// spot, not the room. A room of an open space without one takes its group's. A base whose value
// is null (the sensor is unavailable) hatches the room: the other samples are not the room either.
// Returns {cells: [{x, y, value, room}], empty: [room index]} (a room without a sample is hatched).
export function heat(rooms, samples, step = STEP_M, groups = [], bases = []) {
  const cells = [];
  const empty = [];
  const groupOf = new Map(groups.flatMap((g) => g.map((i) => [i, g])));
  const inRoom = rooms.map((poly) => samples.filter((s) => pointInPolygon(s.at, poly)));
  rooms.forEach((poly, i) => {
    const members = groupOf.get(i) ?? [i];
    const own = members.flatMap((j) => inRoom[j] ?? []);
    const base = baseOf(bases, i, members);
    if (base === null || (base === undefined && !own.length)) {
      empty.push(i);
      return;
    }
    const spots = base === undefined ? [] : own.filter((s) => !base.ids.has(s.id));
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    for (let x = Math.min(...xs); x < Math.max(...xs); x += step) {
      for (let y = Math.min(...ys); y < Math.max(...ys); y += step) {
        const c = [x + step / 2, y + step / 2];
        if (!pointInPolygon(c, poly)) continue;
        cells.push({ x, y, value: base === undefined ? spread(own, c) : spot(base.value, spots, c), room: i });
      }
    }
  });
  return { cells, empty };
}

export const SPOT_M = 1.2;       // m: how far a sensor that is not the room's own warms or cools it

// A room's base: its own sensor's, else the mean of its open space's (undefined: none named; null:
// named, but none has a value). `ids`: every room sensor of the open space, which is no spot.
function baseOf(bases, i, members) {
  const named = (bases[i] !== undefined ? [i] : members).map((j) => bases[j]).filter((b) => b !== undefined);
  if (!named.length) return undefined;
  const known = named.filter((b) => typeof b.value === "number");
  if (!known.length) return null;
  const ids = new Set(members.map((j) => bases[j]?.id).filter(Boolean));
  return { value: known.reduce((sum, b) => sum + b.value, 0) / known.length, ids };
}

// Inverse distance squared over the samples: the room as the sensors in it describe it.
function spread(own, c) {
  let num = 0;
  let den = 0;
  for (const s of own) {
    const w = 1 / ((s.at[0] - c[0]) ** 2 + (s.at[1] - c[1]) ** 2 + 0.05);
    num += s.value * w;
    den += w;
  }
  return num / den;
}

// The base, pulled towards the nearest strong spot: full at the sensor, nothing at SPOT_M.
function spot(base, spots, c) {
  let best = 0;
  let value = base;
  for (const s of spots) {
    const d = Math.hypot(s.at[0] - c[0], s.at[1] - c[1]);
    const w = d < SPOT_M ? (1 - d / SPOT_M) ** 2 : 0;
    if (w > best) {
      best = w;
      value = base + w * (s.value - base);
    }
  }
  return value;
}

// The area field that names a room's own sensor of a reading, on the maps that use one: the
// climate layer's temperature and humidity (Home Assistant has no such field for the others).
export function areaSensorField(layer, cls) {
  if (layer !== "climate") return null;
  return { temperature: "temperature_entity_id", humidity: "humidity_entity_id" }[cls] ?? null;
}

// Each device's lamp: its first `light` entity that is not a group (a group's state lists its
// members in `entity_id`). Built with the registry, not per drawing.
export function lampIndex(hass) {
  const out = new Map();
  for (const id of Object.keys(hass.entities || {}).sort()) {
    const did = hass.entities[id].device_id;
    if (!id.startsWith("light.") || !did || out.has(did)) continue;
    if (Array.isArray(hass.states?.[id]?.attributes?.entity_id)) continue;
    out.set(did, id);
  }
  return out;
}

// The lamp of the first of `deviceIds` that has one: {on, brightness 0-100}, or null.
export function lampOf(hass, index, deviceIds) {
  for (const did of deviceIds) {
    const st = index.has(did) && hass.states?.[index.get(did)];
    if (!st) continue;
    const on = st.state === "on";
    return { on, brightness: on ? Math.round(((st.attributes?.brightness ?? 255) / 255) * 100) : 0 };
  }
  return null;
}

// ---- Wi-Fi maps (SPEC-044) ----

// The access points the prediction draws, in its order: each floor's `access_points` whose point
// stands on that floor at a position someone placed. {key, floorId, bands}; no `bands`: every band.
const AP_CACHE = new WeakMap();     // plan -> its access points: an edit makes a new plan
export function accessPoints(doc) {
  if (doc && AP_CACHE.has(doc)) return AP_CACHE.get(doc);
  const out = new Map();
  for (const f of doc?.floors ?? []) {
    for (const ap of f.access_points ?? []) {
      const key = ap.device_id ?? ap.entity_id;
      const placed = (f.points ?? []).some((p) => p.placed !== false && (p.device_id ?? p.entity_id) === key);
      if (placed) out.set(key, { key, floorId: f.floor_id, bands: ap.bands ?? BANDS });
    }
  }
  const list = [...out.values()];
  if (doc) AP_CACHE.set(doc, list);
  return list;
}

export const offeredBands = (doc) => BANDS.filter((b) => accessPoints(doc).some((ap) => ap.bands.includes(b)));

// The radio layer's traffic maps (SPEC-047): no band, no prediction.
export const TRAFFIC_MAPS = ["traffic_heat", "traffic_links"];

// The radio layer's maps for those bands: a map each, then Serving and Confidence; none without a band.
// With `traffic` the two traffic maps follow, even with no band.
export function radioMaps(bands, traffic = false) {
  const wifi = bands.length
    ? MAPS.radio.filter(([id]) => !TRAFFIC_MAPS.includes(id) && (!BAND_OF[id] || bands.includes(BAND_OF[id]))) : [];
  return traffic ? [...wifi, ...MAPS.radio.filter(([id]) => TRAFFIC_MAPS.includes(id))] : wifi;
}

// An access point's bands in band order, "2.4 · 5"; `number` formats each (a decimal comma).
export const bandsText = (bands, number = (b) => b) => BANDS.filter((b) => bands.includes(b)).map(number).join(" · ");

// The Serving map's colour of the i-th access point: categorical, so neighbours tell apart.
const SERVING = ["#1f77b4", "#ff7f0e", "#9467bd", "#17becf", "#e377c2", "#8c564b", "#bcbd22", "#7f7f7f"];
export const servingColour = (i) => SERVING[i % SERVING.length];

// The Confidence map's fills (SPEC-044 S2): high beside a reading of the serving access point, medium
// where the fit moved what the spot's path depends on, low where only priors apply.
export const CONFIDENCE = { high: "#08519c", medium: "#6baed6", low: "#deebf7" };   // blues: not the dBm ramp
