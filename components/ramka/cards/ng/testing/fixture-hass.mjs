// A fake `hass` for the browser check (tools/ramka_ng_browser_check.mjs): a state for every entity
// the card config names, demo values like the v13 prototype (21.7° inside, -0.3° outside, CO₂ up to
// 1240, a playing track, a photo from examples/demo-home/media). Fictional values; no network.
import { SCENES, WIRED, statesOf as wiringOf } from "../../../../installation-diagram/cards/testing/home.mjs";

export const NOW = new Date(2026, 11, 6, 21, 13);

const iso = (minutes) => new Date(NOW.getTime() + minutes * 60e3).toISOString();
// Keep the readings fresh relative to the harness's local clock in every time zone.
const reported = iso(-13);
const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: reported, last_updated: reported });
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

// The notices hub's list (SPEC-077), in its order (attention, severity, since): an active CO₂ notice,
// a stale wind notice, a snoozed plant (hidden until), a dismissed door (hidden, no until) and a quiet
// (silent) dishwasher. Texts come from fixture-notices.<lang>.json, which make_fixture.py writes.
const hubOf = (o = {}) => ({ attention: "glance", hidden: false, hidden_until: null, acknowledged: false, stale: false, ...o });
const noticeOf = (id, severity, since, open, vars, hub, more = {}) => {
  const kind = id.split("/")[0];
  const name = kind.split(".")[1];
  return {
    notice: 1, id, kind, class: "condition", status: "active", revision: 1, since: iso(since), updated: iso(-1),
    time: { stale_after: iso(hub.stale ? -5 : 9) }, severity, attention: "glance", certainty: "observed", group: kind,
    subject: { type: id.includes("/") ? id.split("/")[1].split(":")[0] : "home", id: id.includes("/") ? id.split(":")[1] : "home" },
    text: { title_key: `notice.${name}.title`, body_key: `notice.${name}.body`, short_key: `notice.${name}.short`, vars },
    actions: [{ id: "open", type: "open", ...open }], hub: hubOf(hub), ...more,
  };
};
export const NOTICES = [
  noticeOf("climate-air.co2_high/room:living_room", "warning", -133, { page: "air" }, { room: "Living room", value: 1240, limit: 1200 }, {}),
  noticeOf("weather.wind", "warning", -43, { page: "climate", sheet: "warnings" }, { value: 64 }, { stale: true }, { because: ["strong"] }),
  noticeOf("plants.dry/plant:monstera", "info", -300, { page: "plants" }, { plant: "Monstera", room: "Living room", value: 11, limit: 15 },
    { hidden: true, hidden_until: iso(12) }),
  noticeOf("ramka.contact_open/device:terrace_door", "info", -25, { page: "status" }, { name: "Terrace door", minutes: 10 }, { hidden: true }),
  noticeOf("ramka.dishwasher_rinse_aid/device:dishwasher", "info", -90, { page: "status" }, {}, { attention: "silent" }),
];
export const NOTICES_INDEX = 7;

// The browser scenes' hub variants (harness ?notices=hub&hub=<variant>; the names in the card's
// language, ?lang=en|pl), a fictional home. Without a variant the hub lists NOTICES (the node tests').
//   centre: three active notices from three components (CO₂ in the living room; the wind, stale; a
//           plant whose long name makes a long title), one quiet (the dishwasher's rinse aid) and one
//           hidden (the terrace door, dismissed: hidden until it ends);
//   one:    the CO₂ notice alone (the outline has its accessible name);
//   bell:   the terrace door alone, hidden (no pill: the Dashboard's bell).
export const SCENE_PLACES = {
  en: { room: "Living room", plant: "Monstera deliciosa by the south window of the living room", door: "Terrace door" },
  pl: { room: "Pokój dzienny", plant: "Monstera dziurawa przy południowym oknie w pokoju dziennym", door: "Drzwi tarasowe" },
};
export const SCENE_VARIANTS = ["centre", "one", "bell"];
export function sceneNotices(variant, lang = "en") {
  const p = SCENE_PLACES[lang] ?? SCENE_PLACES.en;
  const co2 = noticeOf("climate-air.co2_high/room:living_room", "warning", -133, { page: "air" }, { room: p.room, value: 1240, limit: 1200 }, {});
  const wind = noticeOf("weather.wind", "warning", -43, { page: "climate", sheet: "warnings" }, { value: 64 }, { stale: true }, { because: ["strong"] });
  const plant = noticeOf("plants.dry/plant:monstera", "info", -300, { page: "plants" }, { plant: p.plant, room: p.room, value: 11, limit: 15 }, {});
  const dishwasher = noticeOf("ramka.dishwasher_rinse_aid/device:dishwasher", "info", -90, { page: "status" }, {}, { attention: "silent" });
  const door = noticeOf("ramka.contact_open/device:terrace_door", "info", -25, { page: "status" }, { name: p.door, minutes: 10 }, { hidden: true });
  if (variant === "centre") return [co2, wind, plant, dishwasher, door];
  if (variant === "one") return [co2];
  if (variant === "bell") return [door];
  return NOTICES;
}

// The weather component's entities behind the wind notice (the `warnings` sheet): the wind strong,
// and two official warnings of different levels, most severe first, in the feed's language.
const EVENTS = { en: ["Gale-force gusts on exposed ridges", "Heavy rain"], pl: ["Wichura w terenie odsłoniętym", "Intensywne opady deszczu"] };
export function sceneWeather(lang = "en") {
  const [gusts, rain] = EVENTS[lang] ?? EVENTS.en;
  const w = (type, level, event, hours) => ({ type, level, severity: level === "orange" ? "severe" : "moderate", event, headline: event,
    onset: iso(-60), expires: iso(hours * 60) });
  return {
    "sensor.weather_wind_level": st("strong", { speed: 38, gust: 64, direction: "W", judged: 64 }),
    "sensor.weather_warnings": st(2, { warnings: [w("wind", "orange", gusts, 3), w("rain", "yellow", rain, 26)] }),
  };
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
    photo_title: "on", photo_date: "on", photo_ink: o.photoScene ? "auto" : "light", photo_vignette: o.photoScene ? "subtle" : "standard",
    photo_exif: o.photoShadow ? "on" : "off", photo_shadow: o.photoShadow || "standard",
    photo_mode: o.ambientC && o.ambientC !== "separate" ? "interleaved" : "separate", event_preview: o.ambientC ? "show" : "follow_rotation",
    rotation: o.list || o.rotation || "overview,climate,air,photos", hidden: "", overview_hidden: o.ovhidden || "", theme: o.theme, font: o.font || "geist", look: o.look || "sharp", energy_details: o.details ? "on" : "off", appliances_mode: o.aplmode || "list", appliances_motion: o.motion || "full", frontend: "ramka-ng",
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
    else if (id === config.photo?.path) states[id] = st(o.photoShadow ? "0.jpg" : "Albums/2025-07-12 Summer by the sea/IMG_0001.jpg");
    else if (id === config.attention) states[id] = st(0, { items: [] });
    // `notices: "none"`: a home without the hub (the card stays in legacy mode).
    else if (id === config.notices) {
      const notices = sceneNotices(o.hub, o.lang);
      if (o.notices !== "none") states[id] = st(notices.filter((n) => !n.hub.hidden).length, { component: "notices", notices, dropped: [], kinds_index: NOTICES_INDEX });
    } else if (id === config.notices_respond) states[id] = st("off");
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
  if (o.notices === "hub" && o.hub === "centre") Object.assign(states, sceneWeather(o.lang));
  if (o.energy) Object.assign(states, sceneEnergy(o.energy), deviceStates());
  if (o.installation) Object.assign(states, wiringOf(SCENES[o.installation], WIRED));
  if (o.machines) Object.assign(states, sceneMachines(o.machines, o.lang));
  if (o.ambientC) {
    states[config.photos.albums] = st(1,{chosen:[o.ambientC === "empty" ? "Missing" : "Sea"]});
    states[config.photos.seconds] = st(10);
    states["sensor.dish_cycles"] = st(2);
    states["sensor.dish"] = st("program_ended");
    states["binary_sensor.duty"] = st("on");
    const printer = config.status.items.find(t => t.printer);
    states[printer.entity] = st("running");
    states[printer.printer.remaining] = st(67,{unit_of_measurement:"min"});
    states[printer.printer.progress] = st(42,{unit_of_measurement:"%"});
    config.status.items.filter(t=>t.history).forEach((t,i) => {
      states[t.entity] = st([83,127][i] ?? 8,{unit_of_measurement:"W"});
    });
    states["timer.kitchen"] = st("paused",{remaining:"0:04:12"});
    states["calendar.family"] = st("on",{message:o.lang === "pl" ? "Kolacja z przyjaciółmi" : "Dinner with friends", start_time:iso(30),end_time:iso(90)});
  }
  return states;
}

// What energy-meter makes of a machine's plug (SPEC-115): a power and a counter of its own, which the machine's sensor names instead of the plug's.
const VIRTUAL = /^sensor\.energy_meter_(device|sockets)_/;
function virtual(states) {
  for (const { attributes: a } of Object.values(states)) {
    if (a?.component !== "appliances" || !a.readings) continue;
    a.readings = Object.fromEntries(Object.entries(a.readings).map(([role, source]) => {
      if (!["power", "energy"].includes(role) || !states[source]) return [role, source];
      const own = `sensor.energy_meter_device_${a.id}_${role}`;
      states[own] = { ...states[source], attributes: { ...states[source].attributes, component: "energy-meter", id: a.id, source } };
      return [role, own];
    }));
  }
}
// The Recorder's answer about a virtual meter is that about its source.
async function bySource(req, states, answer) {
  const key = req.entity_ids ? "entity_ids" : "statistic_ids", ids = req[key] ?? [], of = (id) => (VIRTUAL.test(id) && states[id]?.attributes?.source) || id;
  const got = await answer({ ...req, [key]: [...new Set(ids.map(of))] }, states);
  return Object.fromEntries(ids.filter((id) => got[of(id)]).map((id) => [id, got[of(id)]]));
}

// The component appliances' sensors (SPEC-101) of a fictional home, by scene: `pair` (washer and dryer in one
// space, the dishwasher in the kitchen: two spaces), `done`, `open`, `kitchen` (a plug's dishwasher alone), `one`,
// `three`, `four`, `home`, `homeopen`, `homebig` and `homefull` (whole homes of 4, 4, 10 and 14 devices), `unassigned`, `rest`, `fault`, `long` (a label of 28 letters, a program with a long name), `spaces` (five),
// `lost3` (three, one without contact), `resting` (one of two works), `power` (one switched on, one off, one on a plug that tells it is on), `elevens` and `elevens3` (two and three machines with 11 min and 1 h 11 min left: many ones),
// `room-<n>-<on>` (n machines in the kitchen, the first <on> of them active in every way there is; `roomlong-<n>-<on>`: with long names; `-late` after it: what works ends the next day; `-open`: what stands has its door open; `-watts`: what is active has a meter),
// `device` (a washer, a dishwasher and a speaker with all a device's window can show),
// `sockets...` (a kitchen whose sockets share a meter),
// `smart-<state>` (a washer with its buttons, settings and a plug's readings, and a dryer; `smart-remote`: ready, remote control off at the machine).
const ROOM_NAMES = { bathroom: ["Bathroom", "Bad", "Łazienka"], kitchen: ["Kitchen", "Küche", "Kuchnia"], cellar: ["Cellar", "Keller", "Piwnica"], garage: ["Garage", "Garage", "Garaż"], attic: ["Attic", "Estrich", "Poddasze"], living: ["Living room", "Wohnzimmer", "Pokój dzienny"] };
const PLUG = { power: "sensor.dishwasher_plug_power", voltage: "sensor.dishwasher_plug_voltage", energy: "sensor.dishwasher_plug_energy" };
const COTTON = ["Cotton", "Baumwolle", "Bawełna"], SPIN = ["1200 rpm", "1200 U/min", "1200 obr./min"];
export const MACHINE_SCENES = ["floor", "tank", "heats", "heatsrest", "bathroom", "pair", "done", "open", "kitchen", "one", "three", "four", "unassigned", "rest", "fault", "long", "spaces", "elevens", "elevens3", "lost3", "resting", "power", "speaker", "speakerlong", "speakerquiet", "tv", "tvhome", "tvoff", "tvaway", "tvbeside", "tvmany", "cooker", "cookerdone", "oven", "hob", "kettle", "coffee", "espresso", "grinder", "fridge", "cookall", "cookrest", "kitchenbusy", "kitchennew", "nodata", "nodatamany", "sockets", "socketshome", "socketsless", "socketslong", "strange", "air", "airheat", "airoff", "airnew", "airbeside", "living", "home", "homeopen", "homebig", "homefull", "dayhome", "dayrest",
  "room-4-1", "room-6-3", "room-6-5", "room-8-2", "room-8-3", "room-9-0", "room-12-4", "room-16-5", "room-20-14", "roomlong-6-2", "roomlong-6-3", "room-12-0", "room-14-14", "room-14-14-open", "roomlong-12-4", "roomlong-12-12-late", "roomlong-13-12-late", "roomlong-6-5-late", "roomlong-20-14-late",
  "smart-ready", "smart-delayed", "smart-running", "smart-paused", "smart-error", "smart-remote", "device"];
// `<scene>-paid`: the same where the home counts what electricity costs (SPEC-115); `<scene>-sunny`: and how much of it came from the sun, as an evening on the
// battery would have it: the shared meter and its room in a mix, of the devices one all from the sun, one half, one not.
const SUNNY = [.5, 1, 0], MIXED = .6;
const sunnyPart = (stem) => (!stem.includes("_device_") ? MIXED : stem.endsWith("_dishwasher") ? SUNNY[0] : SUNNY[[...stem].reduce((n, c) => n + c.charCodeAt(0), 0) % 3]);
export function sceneMachines(scene, lang = "en") {
  if (scene.endsWith("-sunny")) {
    const out = sceneMachines(`${scene.slice(0, -6)}-paid`, lang);
    for (const [id, one] of Object.entries(out)) {
      const [, stem] = id.match(/^(sensor\.energy_meter_.+)_(power|energy)$/) ?? [];
      if (stem) out[`${id}_green`] = st((Number(one.state) * sunnyPart(stem)).toFixed(3), { unit_of_measurement: one.attributes.unit_of_measurement, component: "energy-meter", supply: "home", complete: true });
    }
    out["sensor.energy_home_green"] = st(58, { unit_of_measurement: "%" });
    out["sensor.energy_supply_home_price"] = st("0.28", { unit_of_measurement: "PLN/kWh", mix: { grid: 40, solar: 0, battery: 60 } });
    out["sensor.energy_battery_content_price"] = st("0.17", { unit_of_measurement: "PLN/kWh", green: 60 });
    return out;
  }
  if (!scene.endsWith("-paid")) return machinesIn(scene, lang);
  const out = machinesIn(scene.slice(0, -5), lang), shared = out["binary_sensor.energy_meter_sockets_online"]?.attributes;
  // The component names a shared meter's own sensors after its id.
  if (shared) for (const k of ["power", "energy"]) { const id = `sensor.energy_meter_sockets_${k}`; out[id] = { ...out[shared[k]], attributes: { ...out[shared[k]].attributes, component: "energy-meter", source: shared[k] } }; shared[k] = id; }
  const PRICE = 1.19, rate = (w) => st((w / 1000 * PRICE).toFixed(3), { unit_of_measurement: "PLN/h", supply: "home" });
  for (const [id, one] of Object.entries(out)) {
    const own = id.match(/^(sensor\.energy_meter_.+)_(power|energy)$/);
    if (own) out[own[2] === "power" ? `${own[1]}_cost_rate` : `${own[1]}_cost`] = own[2] === "power" ? { ...rate(Number(one.state)), attributes: { ...rate(0).attributes, ...(one.attributes.complete != null && { complete: one.attributes.complete }) } }
      : st((Number(one.state) * .8).toFixed(2), { unit_of_measurement: "PLN", device_class: "monetary", state_class: "total", supply: "home", complete: true });
  }
  if (shared) out["sensor.energy_cost_rate"] = rate(2600);
  out["sensor.energy_supply_home_price"] = st("0.36", { unit_of_measurement: "PLN/kWh", mix: { grid: 30, solar: 70, battery: 0 } });
  return out;
}
function machinesIn(scene, lang) {
  const L = Math.max(0, ["en", "de", "pl"].indexOf(lang)), out = {};
  let order = 0;
  const add = (id, kind, state, area, more = {}, settings = []) => {
    const controls = Object.fromEntries(settings.map((v, i) => [["program", "temperature", "spin"][i], `select.${id}_${["program", "temperature", "spin"][i]}`]));
    Object.entries(controls).forEach(([, entity], i) => { out[entity] = st(settings[i]); });
    out[`sensor.appliances_${id}`] = st(state, { component: "appliances", id, kind, label: null, order: ++order, phase: null, since: null, ends: null, starts: null, finished: null, door: null,
      contact: true, powered: state === "offline" ? null : state !== "off", remote: null, controls, area, area_name: area && ROOM_NAMES[area][L], readings: {}, ...more });
  };
  const load = [COTTON[L], "40°", SPIN[L]];
  const washing = { since: iso(-71), ends: iso(24), phase: "rinse", door: "closed" }, drying = { since: iso(-26), ends: iso(84), phase: "dry", door: "closed" };
  const waits = { since: iso(-140), finished: iso(-31), door: "closed" }, dishes = { since: iso(-42) };
  const washer = (state, area, more, id = "washer") => add(id, "washer", state, area, more, load), dryer = (state, area, more, id = "dryer") => add(id, "dryer", state, area, more, [COTTON[L]]);
  const dishwasher = (state, area, more) => add("dishwasher", "dishwasher", state, area, more);
  const crowd = /^room(long)?-(\d+)-(\d+)(-late|-open|-watts)?$/.exec(scene);
  if (["kitchen", "power"].includes(scene)) out["sensor.dishwasher_plug_voltage"] = st("231", { unit_of_measurement: "V" });
  const speaker = (state, title, artist = "The Quiet Meridian") => {
    add("speaker", "speaker", state, "living", { player: "media_player.sofa" });
    out["media_player.sofa"] = st({ ready: "idle" }[state] ?? state, { friendly_name: "Sofa", volume_level: .18, is_volume_muted: false, ...(title && { media_title: title, media_artist: artist, source: "Spotify Connect" }) });
  };
  // A TV: its title is there to prove that no surface tells it.
  const tv = (state, more = {}, own = {}) => {
    add("tv", "tv", { unavailable: "offline" }[state] ?? state, "living", { player: "media_player.tv", contact: state !== "unavailable", ...own });
    out["media_player.tv"] = st(state, state === "unavailable" ? { friendly_name: "TV" } : { friendly_name: "TV", device_class: "tv", supported_features: 24381 | 128, source_list: ["Apple TV", "Disney+", "HDMI 2", "Live TV", "Media player", "Netflix", "YouTube"],
      ...(state === "on" && { source: "Netflix", media_title: "A Private Film", volume_level: .15, is_volume_muted: false }), ...more });
  };
  // An air conditioner with a counter of its energy and no meter of its power.
  const air = (state, more = {}) => {
    add("air_conditioner", "air_conditioner", state, "living", { climate: "climate.living_room", last_mode: state === "off" ? "cool" : state, readings: { energy: "sensor.ac_energy", humidity: "sensor.ac_humidity", compressor: "sensor.ac_compressor" }, ...more });
    out["climate.living_room"] = st(state, { friendly_name: "Air conditioner", hvac_modes: ["auto", "cool", "dry", "fan_only", "heat", "off"], supported_features: 425, current_temperature: 25.5, temperature: state === "heat" ? 23 : 22, min_temp: 16, max_temp: 30, target_temp_step: .5,
      fan_mode: "auto", fan_modes: ["auto", "low", "medium", "high"], swing_modes: ["off", "vertical"], swing_mode: "off" });
    out["sensor.ac_energy"] = st("184.2", { unit_of_measurement: "kWh", device_class: "energy", state_class: "total_increasing" });
    out["sensor.ac_humidity"] = st("52", { unit_of_measurement: "%", device_class: "humidity" });
    out["sensor.ac_compressor"] = st(state === "off" ? "0" : "38", { unit_of_measurement: "Hz", device_class: "frequency", friendly_name: "Compressor" });
  };
  if (crowd) {
    const on = Number(crowd[3]), kinds = ["washer", "dryer", "dishwasher"], seen = {};
    const words = { washer: ["Washing machine", "Waschmaschine", "Pralka"], dryer: ["Dryer", "Tumbler", "Suszarka"], dishwasher: ["Dishwasher", "Geschirrspüler", "Zmywarka"] };
    const does = [["running", { ...washing, phase: "wash" }], ["done", waits], ["running", { ...dishes, phase: "wash", ends: iso(65) }], ["running", { ...washing, phase: "spin", ends: iso(8) }], ["running", drying],
      ["error", { since: iso(-20) }], ["delayed", { starts: iso(150) }], ["paused", { since: iso(-20) }], ["running", dishes], ["running", { ...washing, contact: false }]];
    for (let i = 0; i < Number(crowd[2]); i++) {
      const kind = kinds[i % 3], n = seen[kind] = (seen[kind] ?? 0) + 1, [state, more] = i < on ? does[i % does.length] : [["ready", "off", "ready", "off", "offline"][i % 5], {}];
      // Each kind does what it can do.
      const phase = { dryer: { wash: "dry", rinse: "dry", spin: "cool" }, dishwasher: { spin: "rinse" } }[kind]?.[more.phase] ?? more.phase;
      const label = crowd[1] ? `${words[kind][L]} ${["Einliegerwohnung", "Gästewohnung", "Waschküche"][i % 3]} ${n}` : `${words[kind][L]}${n > 1 ? ` ${n}` : ""}`;
      if (crowd[4] === "-late") for (const k of ["ends", "starts"]) if (more[k]) more[k] = iso(11 * 60 + 11);
      const meter = crowd[4] === "-watts" && i < on ? `sensor.${kind}_${n}_meter_power` : null;
      if (meter) out[meter] = st(state === "done" ? "1" : { washer: "184", dryer: "655", dishwasher: "1910" }[kind], { unit_of_measurement: "W" });
      add(`${kind}${n > 1 ? `_${n}` : ""}`, kind, state, "kitchen", { label, ...(meter && { readings: { power: meter } }), ...more, ...(phase && { phase }), ...(crowd[4] === "-open" && state !== "running" && { door: "open" }) }, i < on && kind === "washer" ? load : []);
    }
  }
  else if (scene === "kitchen") { dishwasher("running", "kitchen", { ...dishes, readings: PLUG, power_max: 2200 });
    out["sensor.dishwasher_plug_power"] = st("1960", { unit_of_measurement: "W" }); out["sensor.dishwasher_plug_energy"] = st(["0.4", "0.4", "0,4"][L], { unit_of_measurement: "kWh" }); }
  else if (scene === "power") { washer("ready", "kitchen", { door: "closed" }); dryer("off", "kitchen", { door: "closed" }); dishwasher("ready", "kitchen", { readings: PLUG });
    out["sensor.dishwasher_plug_power"] = st("1", { unit_of_measurement: "W" }); }
  else if (scene === "speaker") speaker("playing", "Glass Hours");
  else if (scene === "speakerlong") speaker("paused", "Symphony No. 9 in D minor, Op. 125: IV. Finale, Ode to Joy (Live from the Old Town Hall)", "The Radio Symphony Orchestra and the City Choir");
  else if (scene === "speakerquiet") speaker("ready");
  else if (scene === "tv") { tv("on", {}, { readings: { power: "sensor.tv_power" } }); out["sensor.tv_power"] = st("96", { unit_of_measurement: "W", device_class: "power" }); }
  else if (scene === "tvhome") tv("on", { source: undefined, is_volume_muted: true });
  else if (scene === "tvoff") tv("off");
  else if (scene === "tvaway") tv("unavailable");
  else if (scene === "tvbeside") { speaker("playing", "Glass Hours"); tv("on", { source: "Media player" }); air("cool"); washer("ready", "living", { door: "closed" }); }
  else if (scene === "tvmany") { speaker("playing", "Glass Hours"); tv("on", { source: "Media player" }); air("cool"); washer("running", "living", washing); dryer("running", "living", drying); dishwasher("off", "living"); }
  else if (scene === "cooker") add("cooker", "cooker", "running", "kitchen", { since: iso(-25), contact: true, powered: null, readings: { power: PLUG.power } });
  else if (scene === "cookerdone") { add("cooker", "cooker", "done", "kitchen", { since: iso(-50), finished: iso(-6), contact: true, powered: null }); dishwasher("off"); }
  // An oven, a hob, a kettle, a coffee machine and a fridge, by their power: one alone, all at work, all at rest or done, and a whole kitchen.
  else if (["oven", "hob", "kettle", "coffee", "espresso", "grinder", "fridge", "cookall", "cookrest", "kitchenbusy"].includes(scene)) {
    const plain = { contact: true, powered: null }, rest = scene === "cookrest", only = (k) => scene === k || ["cookall", "cookrest"].includes(scene);
    const watts = (id, w) => { out[`sensor.${id}_power`] = st(String(w), { unit_of_measurement: "W" }); return { readings: { power: `sensor.${id}_power` }, power_max: { oven: 3500, hob: 7200, kettle: 2200, coffee_machine: 1700, fridge: 120 }[id], power_typical: id === "coffee_machine" }; };
    if (scene === "kitchenbusy") { dishwasher("running", "kitchen", dishes); add("cooker", "cooker", "no_data", "kitchen", { contact: null, powered: null }); add("oven", "oven", "running", "kitchen", { ...plain, since: iso(-35), ...watts("oven", 2150) }); add("fridge", "fridge", "cooling", "kitchen", { ...plain, runs: false, ...watts("fridge", 84) }); add("hob", "hob", "ready", "kitchen", { ...plain, ...watts("hob", 1) }); add("kettle", "kettle", "ready", "kitchen", { ...plain, ...watts("kettle", 0) }); }
    if (only("oven")) add("oven", "oven", rest ? "done" : "running", "kitchen", { ...plain, since: iso(-35), ...(rest && { finished: iso(-6) }), ...watts("oven", rest ? 3 : 2150) });
    if (only("hob")) add("hob", "hob", rest ? "ready" : "running", "kitchen", { ...plain, ...(!rest && { since: iso(-12) }), ...watts("hob", rest ? 1 : 1480) });
    if (only("kettle")) add("kettle", "kettle", rest ? "done" : "running", "kitchen", { ...plain, since: iso(-2), ...(rest && { finished: iso(-1) }), ...watts("kettle", rest ? 0 : 2010) });
    if (["coffee", "espresso", "grinder", "kitchenbusy"].includes(scene)) add("coffee_machine", "coffee_machine", "running", "kitchen", { ...plain, type: { coffee: "automatic", grinder: "portafilter_grinder" }[scene] ?? "portafilter", since: iso(-18), ...watts("coffee_machine", 910) });
    if (only("fridge")) add("fridge", "fridge", rest ? "idle" : "cooling", "kitchen", { ...plain, runs: false, ...(rest && { door: "open" }), ...watts("fridge", rest ? 3 : 84) });
  }
  // What a thermostat switches in a bathroom, by its power: at work, at rest, and beside the washer and the dryer.
  else if (["floor", "tank", "heats", "heatsrest", "bathroom"].includes(scene)) {
    const heat = (kind, max, on) => { const w = on ? max - 60 : 1; out[`sensor.${kind}_power`] = st(String(w), { unit_of_measurement: "W" }); add(kind, kind, on ? "heating" : "idle", "bathroom", { contact: true, powered: null, runs: false, readings: { power: `sensor.${kind}_power` }, power_max: max }); };
    if (scene === "bathroom") { washer("running", "bathroom", washing); dryer("ready", "bathroom"); }
    if (scene !== "tank") heat("floor_heating", 1400, scene !== "heatsrest");
    if (scene !== "floor") heat("water_heater", 2000, scene !== "heatsrest" && scene !== "bathroom");
  }
  // A 3D printer that prepares, prints, waits in a pause and is done; beside a washer; and what the overview names: a wash and a print to take out, a dishwasher with a fault.
  else if (scene.startsWith("printer") || scene === "attention") {
    const state = { printer: "running", printerprepare: "running", printerpause: "paused", printerdone: "done", printerhome: "running", printeroff: "ready", attention: "done" }[scene], on = state === "running", preparing = scene === "printerprepare";
    const ids = { entity: "status", progress: "progress", remaining: "remaining", layer: "layer", layers: "layers", stage: "stage", task: "task" }, print = Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, `sensor.printer_${v}`]));
    const say = (k, v, more = {}) => { out[print[k]] = st(v, more); };
    say("entity", on ? "running" : "pause"); say("progress", preparing ? "0" : "62", { unit_of_measurement: "%" }); say("remaining", "1.4", { unit_of_measurement: "h" }); say("layer", preparing ? "0" : "130"); say("layers", "210");
    say("stage", preparing ? "heatbed_preheating" : "printing"); say("task", ["Vase with ribs, 0.2 mm", "Vase mit Rippen, 0,2 mm", "Wazon z żebrami, 0,2 mm"][L]);
    for (const r of ["pause", "resume", "stop"]) out[`button.printer_${r}`] = st("unknown");
    add("printer", "printer_3d", state, scene === "printerhome" ? "bathroom" : "living", { contact: true, powered: null, since: iso(-130), phase: on ? (preparing ? "prepare" : "print") : null, print, ...(on && { ends: iso(84) }), ...(state === "done" && { finished: iso(-12) }),
      controls: Object.fromEntries(["pause", "resume", "stop"].map((r) => [r, `button.printer_${r}`])) });
    if (scene === "printerhome") { washer("running", "bathroom", washing); dryer("ready", "bathroom"); }
    if (scene === "attention") { washer("done", "bathroom", waits); dishwasher("error", "kitchen", { since: iso(-20) }); }
  }
  // A battery that charges, one that gives, and one at rest beside a washer that runs.
  else if (["battery", "batterygives", "batteryhome"].includes(scene)) {
    const w = { battery: [1800, -1800], batterygives: [0, 640], batteryhome: [0, 0] }[scene];
    out["sensor.taken_power"] = st(String(w[0]), { unit_of_measurement: "W" }); out["sensor.flow_power"] = st(String(w[1]), { unit_of_measurement: "W" });
    add("battery", "battery", { battery: "charging", batterygives: "discharging", batteryhome: "idle" }[scene], "bathroom", { contact: true, powered: null, runs: false, readings: { power: "sensor.taken_power", flow: "sensor.flow_power", level: "sensor.store_level" } });
    out["sensor.store_level"] = st({ battery: "62", batterygives: "38", batteryhome: "9" }[scene], { unit_of_measurement: "%" });
    if (scene === "batteryhome") washer("running", "bathroom", washing);
  }
  // The day a kitchen is entered: one plug, and six that nothing tells the work of.
  else if (scene === "kitchennew") { dishwasher("ready", "kitchen"); for (const k of ["cooker", "oven", "hob", "kettle", "coffee_machine", "fridge"]) add(k, k, "no_data", "kitchen", { contact: null, powered: null, ...(k === "coffee_machine" && { type: "portafilter" }) }); }
  // A kitchen whose sockets share a meter (SPEC-117): the dishwasher has its own plug behind it, the others have none; `socketshome`: the washing room too, which
  // has no sum; `socketsless`: the sum misses one of its meters; `socketslong`: a room with a long name.
  else if (scene.startsWith("sockets")) {
    const W = { unit_of_measurement: "W", device_class: "power", state_class: "measurement" }, KWH = { unit_of_measurement: "kWh", device_class: "energy", state_class: "total_increasing" }, nothing = { contact: null, powered: null };
    const long = scene === "socketslong" && { area_name: ["Kitchen and dining room", "Küche mit Esszimmer oben", "Kuchnia z jadalnią na górze"][L] }, put = (id, kind, state, more) => add(id, kind, state, "kitchen", { ...long, ...more });
    put("dishwasher", "dishwasher", "running", { ...dishes, phase: "wash", readings: PLUG, power_max: 2200, behind: "sockets" });
    for (const k of ["cooker", "oven", "hob", "kettle", "coffee_machine", "fridge"]) put(k, k, "no_data", { ...nothing, ...(["cooker", "kettle", "coffee_machine"].includes(k) && { behind: "sockets" }), ...(k === "coffee_machine" && { type: "portafilter" }) });
    if (scene === "socketshome") { washer("running", "bathroom", { ...washing, readings: { power: "sensor.washer_meter_power", energy: "sensor.washer_meter_energy" } }); dryer("ready", "bathroom", { door: "closed" }); out["sensor.washer_meter_power"] = st("184", W); out["sensor.washer_meter_energy"] = st("91", KWH); }
    out[PLUG.power] = st("1800", W); out[PLUG.voltage] = st("231", { unit_of_measurement: "V" }); out[PLUG.energy] = st("120", KWH);
    out["binary_sensor.energy_meter_sockets_online"] = st("on", { component: "energy-meter", id: "sockets", role: "shared", label: ["Sockets", "Steckdosen", "Gniazdka"][L], area: "kitchen", behind: null, power: "sensor.metered_sockets_power", energy: "sensor.metered_sockets_energy", sources: ["sensor.metered_sockets_energy"] });
    out["sensor.energy_home_power"] = st("2600", W); out["sensor.metered_sockets_power"] = st("1950", W); out["sensor.metered_sockets_energy"] = st("300", KWH);
    out["sensor.energy_meter_area_kitchen_power"] = st("1950", { ...W, complete: scene !== "socketsless" }); out["sensor.energy_meter_area_kitchen_energy"] = st("300", { ...KWH, complete: true });
  }
  // A device nothing tells the work of, beside one that does, and among many; and a kind this version has never heard of.
  else if (scene === "nodata") { dishwasher("running", "kitchen", { since: iso(-40), phase: "wash" }); add("cooker", "cooker", "no_data", "kitchen", { contact: null, powered: null }); }
  else if (scene === "nodatamany") { washer("running", "kitchen", washing); dryer("off", "kitchen"); dishwasher("ready", "kitchen"); add("cooker", "cooker", "no_data", "kitchen", { contact: null, powered: null }); add("robot", "vacuum", "no_data", "kitchen", { contact: null, powered: null }); }
  else if (scene === "strange") { add("robot", "vacuum", "on", "kitchen", { label: "Robot" }); dishwasher("off"); }
  else if (scene === "air") air("cool");
  else if (scene === "airheat") air("heat");
  else if (scene === "airoff") air("off");
  else if (scene === "airnew") air("off", { last_mode: null });
  else if (scene === "airbeside") { air("cool"); washer("running", "living", washing); dryer("ready", "living", { door: "closed" }); }
  // A speaker beside a machine, and a whole home: the bathroom, the kitchen and the living room.
  else if (scene === "living") { speaker("playing", "Glass Hours"); washer("running", "living", washing); }
  else if (scene === "home") { washer("running", "bathroom", washing); dryer("done", "bathroom", waits); speaker("playing", "Glass Hours"); dishwasher("running", "kitchen", { ...dishes, readings: PLUG });
    out["sensor.dishwasher_plug_power"] = st("1960", { unit_of_measurement: "W" }); out["sensor.dishwasher_plug_voltage"] = st("231", { unit_of_measurement: "V" }); }
  // The door open and nothing running, a load to take out and a long title: pictures and words of every width.
  else if (scene === "homeopen") { washer("ready", "bathroom", { door: "open" }); dryer("ready", "bathroom", { door: "open" }); dishwasher("done", "kitchen", { ...waits, readings: PLUG }); speaker("playing", "The Long Way Out of the Valley", "The Quiet Meridian");
    out["sensor.dishwasher_plug_power"] = st("0", { unit_of_measurement: "W" }); out["sensor.dishwasher_plug_voltage"] = st("225", { unit_of_measurement: "V" }); }
  else if (scene === "homebig") { washer("running", "bathroom", washing); dryer("done", "bathroom", waits); dishwasher("running", "kitchen", dishes); speaker("playing", "Glass Hours"); washer("ready", "cellar", {}, "washer_2"); dryer("running", "cellar", drying, "dryer_2"); dryer("off", "cellar", {}, "dryer_3"); washer("off", "attic", {}, "washer_3"); washer("delayed", "garage", { starts: iso(150) }, "washer_4"); dryer("ready", "garage", {}, "dryer_4"); }
  // Every device with a meter, for the shape of its last 24 hours: one at work, one done, and what rests.
  else if (scene === "dayhome" || scene === "dayrest") {
    const rest = scene === "dayrest", own = (id, w) => { out[`sensor.${id}_power`] = st(String(w), { unit_of_measurement: "W" }); return { readings: { power: `sensor.${id}_power` } }; }, plain = { contact: true, powered: null };
    add("coffee_machine", "coffee_machine", rest ? "ready" : "running", "kitchen", { ...plain, type: "portafilter_grinder", ...(!rest && { since: iso(-18) }), ...own("coffee_machine", rest ? 2 : 910) });
    washer(rest ? "off" : "done", "bathroom", { ...(!rest && waits), ...own("washer", 0) }); dryer("off", "bathroom", own("dryer", 0)); dishwasher("off", "kitchen", own("dishwasher", 0));
    add("kettle", "kettle", "ready", "kitchen", { ...plain, ...own("kettle", 0) }); add("hob", "hob", "ready", "kitchen", { ...plain, ...own("hob", 1) }); tv("off", {}, own("tv", 11)); speaker("ready");
  }
  // Fourteen devices in six rooms.
  else if (scene === "homefull") { washer("running", "bathroom", washing); dryer("done", "bathroom", waits); dishwasher("running", "kitchen", dishes); speaker("playing", "Glass Hours"); washer("ready", "cellar", {}, "washer_2"); dryer("running", "cellar", drying, "dryer_2"); dryer("off", "cellar", {}, "dryer_3"); washer("off", "attic", {}, "washer_3"); washer("delayed", "garage", { starts: iso(150) }, "washer_4"); dryer("ready", "garage", {}, "dryer_4"); washer("running", "kitchen", { ...washing, phase: "wash" }, "washer_5"); dryer("error", "garage", { since: iso(-20) }, "dryer_5"); washer("paused", "attic", { since: iso(-20) }, "washer_6"); dryer("ready", "attic", { door: "closed" }, "dryer_6"); }
  else if (scene === "one") washer("running", "bathroom", { ...washing, phase: "wash", ends: iso(84) });
  else if (scene === "three") { washer("running", "kitchen", { ...washing, phase: "wash" }); dryer("done", "kitchen", waits); dishwasher("running", "kitchen", { ...dishes, phase: "wash", ends: iso(65) }); }
  else if (scene === "four") { washer("running", "bathroom", { ...washing, phase: "spin" }); dryer("running", "bathroom", drying); washer("ready", "bathroom", { door: "closed" }, "washer_2"); dryer("off", "bathroom", {}, "dryer_2"); }
  else if (scene === "unassigned") { dishwasher("running", "kitchen", dishes); washer("delayed", null, { starts: iso(150), door: "closed" }); dryer("ready", null, { door: "closed" }); }
  else if (scene === "spaces") { washer("running", "bathroom", washing); dishwasher("done", "kitchen", waits); dryer("ready", "cellar", {}); washer("paused", "garage", washing, "washer_2"); dryer("off", "attic", {}, "dryer_2"); }
  else if (scene === "resting") { washer("running", "bathroom", washing); dryer("ready", "bathroom", { door: "closed" }); }
  else if (scene === "lost3") { washer("running", "bathroom", { ...washing, contact: false }); dryer("running", "bathroom", drying); washer("ready", "bathroom", { door: "closed" }, "washer_2"); }
  else if (scene.startsWith("elevens")) { washer("running", "bathroom", { ...washing, ends: iso(11) }); dryer("running", "bathroom", { ...drying, ends: iso(71) }); if (scene === "elevens3") washer("running", "bathroom", { ...washing, ends: iso(671) }, "washer_2"); }
  else if (scene.startsWith("smart-") || scene === "device") {
    const state = scene === "device" ? "ready" : scene.slice(6), run = { since: iso(-71), door: "closed" };
    washer(state === "remote" ? "ready" : state, "bathroom", { door: "closed", remote: state !== "remote", ...({ delayed: { starts: iso(150) }, running: washing, paused: run, error: run }[state]),
      readings: { power: "sensor.washer_plug_power", energy: "sensor.washer_plug_energy", water: "sensor.washer_water" } });
    dryer("ready", "bathroom", { door: "closed" });
    Object.assign(out["sensor.appliances_washer"].attributes.controls, { delay: "number.washer_delay" }, Object.fromEntries(["start", "pause", "resume", "stop"].map((r) => [r, `button.washer_${r}`])));
    for (const r of ["start", "pause", "resume", "stop"]) out[`button.washer_${r}`] = st("unknown");
    const spins = [800, 1000, 1200, 1400].map((n) => SPIN[L].replace("1200", n));
    out["select.washer_program"] = st(COTTON[L], { options: [COTTON[L], "Eco 40-60", ...[["Synthetics", "Wool", "Delicates", "Quick 20 min"], ["Pflegeleicht", "Wolle", "Feinwäsche", "Kurz 20 min"], ["Syntetyki", "Wełna", "Delikatne", "Szybkie 20 min"]][L]] });
    out["select.washer_temperature"] = st("40°", { options: ["20°", "30°", "40°", "60°", "90°"] });
    out["select.washer_spin"] = st(SPIN[L], { options: spins });
    out["number.washer_delay"] = st(0, { min: 0, max: 12, step: 1, unit_of_measurement: "h" });
    out["sensor.washer_plug_power"] = st(state === "running" ? "412" : "2", { unit_of_measurement: "W" }); out["sensor.washer_plug_energy"] = st(["0.6", "0.6", "0,6"][L], { unit_of_measurement: "kWh" });
    out["sensor.washer_water"] = st("38", { unit_of_measurement: "l" });
    if (scene === "device") {
      const last = { since: iso(-200), finished: iso(-90) }, meters = (id, w) => {
        for (const [k, v, unit] of [["power", w, "W"], ["energy", "120", "kWh"], ["voltage", "231", "V"], ["current", (w / 231).toFixed(2), "A"]]) out[`sensor.metered_${id}_${k}`] = st(v, { unit_of_measurement: unit });
        return Object.fromEntries(["power", "energy", "voltage", "current"].map((k) => [k, `sensor.metered_${id}_${k}`]));
      };
      Object.assign(out["sensor.appliances_washer"].attributes, { state: "ready", last_run: last, readings: { ...meters("washer_meter", 2), water: "sensor.washer_water", temperature: "sensor.washer_temperature" } });
      out["sensor.washer_temperature"] = st("23.4", { unit_of_measurement: "°C" });
      dishwasher("running", "kitchen", { ...dishes, label: L === 1 ? "Geschirrspüler Einliegerwohnung Untergeschoss" : null, power_max: 2200, readings: meters("dishwasher_plug", 1960) });
      speaker("playing", "Glass Hours");
      Object.assign(out["sensor.appliances_speaker"].attributes, { controls: { bass: "number.sofa_bass", treble: "number.sofa_treble", loudness: "switch.sofa_loudness" }, readings: { ...meters("speaker_plug", 9), temperature: "sensor.washer_temperature" } });
      Object.assign(out, { "number.sofa_bass": st(2, { min: -10, max: 10, step: 1 }), "number.sofa_treble": st(0, { min: -10, max: 10, step: 1 }), "switch.sofa_loudness": st("on") });
    }
  }
  else if (scene === "long") { washer("running", "bathroom", { ...washing, phase: "drain", ends: null, label: "Waschmaschine Gästewohnung 1" }, "washer"); dryer("done", "bathroom", { ...waits, label: "Tumbler Einliegerwohnung UG1", finished: iso(-60 * 9) });
    out["select.washer_program"] = st("Baumwolle Eco 40-60 mit Vorwäsche und Extraspülen"); }
  else {
    if (scene === "fault") washer("error", "bathroom", { since: iso(-71), door: "closed" }); else if (scene === "rest") washer("ready", "bathroom", { door: "closed" });
    else if (scene === "open") washer("done", "bathroom", { ...waits, door: "open" }); else if (scene === "done") washer("done", "bathroom", waits); else washer("running", "bathroom", washing);
    if (scene === "done") dryer("running", "bathroom", drying); else if (scene === "rest") dryer("off", "bathroom"); else if (scene === "fault") dryer("paused", "bathroom", drying); else dryer("done", "bathroom", waits);
    dishwasher("ready", "kitchen", { door: "closed" });
  }
  virtual(out);
  return out;
}

// The component energy's sensors (SPEC-100) of a fictional home in one of four moments: `sun` (the
// roof charges the battery and sells), `mix` (a dear evening from all three), `night` (cheap grid),
// `battery` (a dear evening from the battery).
const ENERGY = { sun: [900, 3900, -2100, -900, 72, 0.31], mix: [1800, 300, 600, 900, 64, 0.31], night: [2100, 0, 0, 2100, 22, 0.14], battery: [1200, 0, 1200, 0, 81, 0.31], dear: [2100, 0, 0, 2100, 22, 0.31] };
export function sceneEnergy(moment) {
  // "many": a night with more appliances than the list names.
  const many = moment === "many"; if (many) moment = "night";
  const [home, solar, battery, grid, level, price] = ENERGY[moment] ?? ENERGY.mix;
  const w = (v, source, more = {}) => st(v, { unit_of_measurement: "W", component: "energy", source, sign: 1, ...more });
  const money = (v, unit = "EUR") => st(v, { unit_of_measurement: unit, last_reset: iso(-60 * 20) });
  const kwh = (v) => st(v, { unit_of_measurement: "kWh" });
  const from = { solar: Math.min(home, solar) };
  from.battery = Math.min(home - from.solar, Math.max(0, battery)); from.grid = home - from.solar - from.battery;
  const hour = (h) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate(), h);
  // Dear from 6 to 21, cheap at night; the list begins with the running hour.
  const prices = Array.from({ length: 26 }, (_, i) => { const a = hour(NOW.getHours() + i), h = a.getHours();
    return { start: a.toISOString(), end: hour(NOW.getHours() + i + 1).toISOString(), price: moment === "night" ? (i < 9 ? 0.14 : 0.31) : i === 0 ? price : h >= 6 && h < 21 ? 0.31 : 0.14 }; });
  const wait = prices.find((p) => p.price < price)?.start ?? null;
  const load = (id) => ({ id, label: null, saving: null, since: NOW.toISOString(), start: null,
    ...(moment === "sun" ? { verdict: "now", reason: "sun" } : moment === "night" ? { verdict: "any", reason: "flat" } : moment === "battery" ? { verdict: "any", reason: "battery" } : { verdict: "wait", reason: "dear_zone", start: wait, saving: id === "washer" ? 0.14 : 0.17 }) });
  const main = Object.entries(from).sort((a, b) => b[1] - a[1])[0][0];
  // The second meter: what the inverter gives the home and the grid, or takes for the battery.
  const green = home - grid, total = (v) => st(v, { unit_of_measurement: "kWh" }), of3 = (id, vs, unit) => vs.map((v, i) => [`sensor.${id}_${i + 1}`, st(v, { unit_of_measurement: unit })]);
  const by3 = (id) => [1, 2, 3].map((i) => `sensor.${id}_${i}`);
  const reads = (id) => ({ ...Object.fromEntries([["currents", "a"], ["apparent", "va"], ["reactive", "var"], ["factors", "pf"]].map(([k, s]) => [k, by3(`${id}_${s}`)])),
    ...Object.fromEntries(["apparent_total", "reactive_total", "factor_total", "frequency", "demand_max", "neutral_max", "reactive_in_total", "reactive_out_total"].map((k) => [k, `sensor.${id}_${k}`])) });
  const values = (id, ws, most) => {
    const va = ws.map((v) => Math.abs(v) * 1.1), sum = (vs) => vs.reduce((a, b) => a + b, 0), one = (k, v, unit) => [`sensor.${id}_${k}`, st(v, { unit_of_measurement: unit })];
    return Object.fromEntries([...of3(`${id}_a`, va.map((v) => v / 232), "A"), ...of3(`${id}_va`, va, "VA"), ...of3(`${id}_var`, ws.map((v) => -0.45 * v), "var"), ...of3(`${id}_pf`, ws.map((v) => (v ? Math.sign(v) * 0.91 : 1)), ""),
      one("apparent_total", sum(va), "VA"), one("reactive_total", -0.45 * sum(ws), "var"), one("factor_total", 0.87, ""), one("frequency", 50.01, "Hz"), one("demand_max", most, "W"), one("neutral_max", 17, "A"), one("reactive_in_total", 800, "kvarh"), one("reactive_out_total", 1200, "kvarh")]);
  };
  return {
    "sensor.energy_home_power": w(home, "sensor.load", { measured_by: "inverter" }), "sensor.energy_solar_power": w(solar, "sensor.pv"), "sensor.energy_battery_power": w(battery, "sensor.bat"),
    "sensor.energy_grid_power": w(grid, "sensor.grid"), "sensor.energy_battery_level": st(level, { unit_of_measurement: "%" }), "sensor.energy_main_source": st(main),
    ...Object.fromEntries(Object.entries(from).map(([k, v]) => [`sensor.energy_home_from_${k}`, w(v)])),
    "sensor.energy_green_power": w(green, "sensor.green"), "sensor.energy_green_given_today": kwh(8.9), "sensor.energy_green_taken_today": kwh(1.8),
    "sensor.energy_meters": st(grid > Math.max(0, green) ? "grid" : "green", { component: "energy",
      grid: { bought_total: "sensor.meter_in", sold_total: "sensor.meter_out", phases: by3("meter_w"), voltages: by3("meter_v"), ...reads("meter") }, green: { given_total: "sensor.green_out", taken_total: "sensor.green_in", phases: by3("green_w"), voltages: by3("meter_v"), ...reads("green") } }),
    ...values("meter", [210, grid - 420, 210], -4000), ...values("green", [0, green, 0], 5000),
    "sensor.meter_in": total(12000.5), "sensor.meter_out": total(3000), "sensor.green_out": total(5000), "sensor.green_in": total(1000.5),
    ...Object.fromEntries([...of3("meter_w", [210, grid - 420, 210], "W"), ...of3("meter_v", [236.2, 231.7, 234.1], "V"), ...of3("green_w", [0, green, 0], "W")]),
    "sensor.energy_used_today": kwh(14.2), "sensor.energy_solar_today": kwh(9.1), "sensor.energy_bought_today": kwh(6.3), "sensor.energy_sold_today": kwh(1.4),
    "sensor.energy_price_now": st(price, { unit_of_measurement: "EUR/kWh", cheap_below: 0.2 }), "sensor.energy_price_ahead": st(26, { prices }),
    "sensor.energy_cost_rate": st((Math.max(0, grid) * price / 1000).toFixed(2), { unit_of_measurement: "EUR/h" }), "sensor.energy_cost_today": money(1.62),
    "sensor.energy_cost_week": money(1.62), "sensor.energy_cost_month": money(1.62), "sensor.energy_sold_value_week": money(0),
    "sensor.energy_appliances": st(moment === "sun" ? 0 : 1, { component: "energy", appliances: [["washer", moment !== "sun", null], ["dryer", false, moment === "sun" ? null : iso(-5)],
      ...(many ? [["oven", true, null], ["climate", true, null], ["coffee", false, iso(-12)]] : [])]
      .map(([id, running, finished]) => ({ id, label: null, running, phase: running ? { washer: "spin", climate: "cooling" }[id] ?? null : null, since: running ? iso(-53) : null, ends: running && id === "washer" ? iso(22) : null, finished })) }),
    // Six days of sun, the third a dull one; the days are long as in summer in the sunny scene, else short.
    "sensor.energy_solar_forecast": st(9.6, { component: "energy", unit_of_measurement: "kWh", peak_power: 2600, provider: "Open-Meteo", source: "sensor.energy_solar_forecast", weather: "sensor.sky", hours: [0.8, 1, 0.22, 0.65, 0.9, 0.4].flatMap((share, d) => Array.from({ length: 24 }, (_, h) => {
      const [from, to] = moment === "sun" ? [5, 21] : [8, 16], arc = h >= from && h < to ? Math.sin((Math.PI * (h + 0.5 - from)) / (to - from)) : 0;
      return { start: Math.round(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + d, h).getTime() / 1000), kwh: Number((2.4 * share * arc).toFixed(3)) };
    })) }),
    // Two invented tariffs, the dearer one the home's.
    "sensor.energy_tariffs": st("two", { component: "energy", current: "two", currency: "EUR", clock: "wall", meter: { bought: "sensor.tariff_meter" }, selling: { mode: "net_billing" }, holidays: { dates: ["12-25"], easter_days: [] }, list: [
      { id: "two", name: "Duo", source: "invented", zones: [{ id: "dear", days: ["working"], hours: [[6, 21]] }, { id: "cheap" }], rates: [{ from: "2026-01-01", until: "2026-12-31", price: { dear: 0.34, cheap: 0.2 }, fixed: 12 }] },
      { id: "one", name: "Uno", source: "invented", zones: [{ id: "all" }], rates: [{ from: "2026-01-01", until: "2026-12-31", price: { all: 0.26 }, fixed: 6 }] }] }),
    "sensor.sky": st("on", { hourly: (() => { const days = [[1, 15], [2, 40], [61, 98], [3, 80], [0, 5], [71, 100], [45, 90]], each = (f) => days.flatMap((d, i) => Array.from({ length: 24 }, (_, h) => f(d, i, h)));
      return { time: each((d, i, h) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + i, h).getTime() / 1000), weather_code: each(([code], i, h) => (i === 1 ? (h < 11 ? 3 : h < 14 ? 1 : 2) : code)), cloud_cover: each(([, cloud], i, h) => (i === 1 ? (h < 11 ? 90 : h < 14 ? 10 : 45) : cloud)) }; })() }),
    "sensor.energy_advice": st("wait", { component: "energy", loads: [load("washer"), load("dryer"), load("dishwasher")] }),
  };
}
// The devices of the Energy settings (SPEC-104): fictional; one silent, one inside another, one whose meter
// began yesterday, one without a power sensor. [id, names, W, kWh of an hour, within]
const DEVICES = [["oven", ["Oven", "Backofen", "Piekarnik"], 760, 0.11], ["heat_pump", ["Hot water heat pump", "Warmwasser-Wärmepumpe im Heizungskeller", "Pompa ciepła do wody"], 540, 0.31],
  ["rack", ["Media rack", "Medienschrank", "Szafka RTV"], 138, 0.09], ["tv", ["Television", "Fernseher", "Telewizor"], 92, 0.04, "rack"], ["washer", ["Washer", "Waschmaschine", "Pralka"], 0, 0.05],
  ["freezer", ["Freezer", "Gefrierschrank", "Zamrażarka"], null, 0.03], ["pump", ["Garden pump", "Gartenpumpe", "Pompa ogrodowa"], undefined, 0.02]];
const own = (id, k) => `sensor.metered_${id}_${k}`;
const energyPrefs = (lang) => ({ energy_sources: [{ type: "grid", stat_energy_from: own("grid", "in"), stat_energy_to: own("grid", "out") }],
  device_consumption: DEVICES.map(([id, names, w, , within]) => ({ stat_consumption: own(id, "energy"), name: names[["en", "de", "pl"].indexOf(lang)] ?? names[0],
    ...(w !== undefined && { stat_rate: own(id, "power") }), ...(within && { included_in_stat: own(within, "energy") }) })) });
const deviceStates = () => Object.fromEntries(DEVICES.flatMap(([id, , w]) => [[own(id, "energy"), st("120", { unit_of_measurement: "kWh" })],
  ...(w === undefined ? [] : [[own(id, "power"), st(w ?? "unavailable", { unit_of_measurement: "W" })]])]));
function deviceStatistics(req, id) {
  const step = req.period === "5minute" ? 300e3 : 3600e3, hour = { [own("grid", "in")]: 0.9, [own("grid", "out")]: 0.06 }[id] ?? DEVICES.find(([d]) => id === own(d, "energy"))?.[3] ?? { [own("dishwasher_plug", "energy")]: 0.06, [own("washer_meter", "energy")]: 0.05, [own("speaker_plug", "energy")]: 0.01, [own("sockets", "energy")]: 0.1, "sensor.dishwasher_plug_energy": 0.06, "sensor.washer_meter_energy": 0.05, "sensor.energy_meter_area_kitchen_energy": 0.1 }[id] ?? 0;
  const from = Math.max(Date.parse(req.start_time), id === own("washer", "energy") ? NOW.getTime() - 20 * 3600e3 : 0), out = [];
  for (let t = from; t < Date.parse(req.end_time); t += step) out.push({ start: t, end: t + step, change: (hour * step) / 3600e3 });
  return out;
}

// Their statistics: a home with a sunny noon and a busy evening, five weeks back.
function energyStatistics(req, id) {
  const step = { "5minute": 300e3, hour: 3600e3, day: 24 * 3600e3 }[req.period] ?? 3600e3;
  const first = new Date(req.start_time), end = req.end_time ? Date.parse(req.end_time) : NOW.getTime();
  first.setMinutes(0, 0, 0); if (req.period === "day") first.setHours(0);
  const out = [];
  let sum = 0;
  for (let t = first.getTime(); t < end; t += step) {
    const h = new Date(t).getHours(), n = Math.floor(t / 3600e3);
    const solar = Math.max(0, 3200 * Math.sin((Math.PI * (h - 7)) / 10)) * (h > 7 && h < 17 ? 1 : 0) * (0.6 + 0.4 * Math.sin(n / 24)), home = 700 + 500 * Math.abs(Math.sin(n * 1.7)) + (h > 16 && h < 22 ? 1400 : 0);
    const bySun = Math.min(home, solar), byBattery = h > 16 && h < 23 ? (home - bySun) * 0.6 : 0;
    const mean = { "sensor.energy_price_now": h >= 6 && h < 22 ? 0.31 : 0.14, "sensor.energy_home_power": home, "sensor.energy_solar_power": solar, "sensor.energy_home_from_solar": bySun, "sensor.energy_home_from_battery": byBattery,
      "sensor.energy_home_from_grid": home - bySun - byBattery, "sensor.energy_battery_level": 55 + 30 * Math.sin((h - 10) / 4), "sensor.energy_battery_power": byBattery || -Math.max(0, solar - home) / 2,
      "sensor.energy_green_power": bySun + byBattery + Math.max(0, solar - home) / 2 - (h < 4 ? 900 : 0), "sensor.energy_grid_power": home - bySun - byBattery - Math.max(0, solar - home) / 2 + (h < 4 ? 900 : 0) }[id] ?? 400;
    const change = req.period === "day" && id === "sensor.energy_used_today" ? 17 + 4 * Math.sin(n / 24 * 2.3) : req.period === "day" ? 1.4 + 1.1 * Math.abs(Math.sin(n / 24 * 2.3)) : 0.1;
    out.push({ start: t, end: t + step, mean, min: mean * 0.8, max: mean * 1.2, change, sum: sum += change, state: sum });
  }
  return out;
}

// The grid's meter by the hour: more on working days between 6 and 21.
function meterHours(req) {
  const out = [];
  for (let t = Date.parse(req.start_time); t < Date.parse(req.end_time); t += 3600e3) {
    const d = new Date(t), dear = d.getDay() % 6 !== 0 && d.getHours() >= 6 && d.getHours() < 21;
    out.push({ start: t, end: t + 3600e3, change: (dear ? 0.95 : 0.35) * (1 + 0.3 * Math.sin(d.getDate() * 2.3)) });
  }
  return out;
}

// What one counter counted in a period, for recorder/statistic_during_period: a day of the home, or of a device.
const statistics24 = async (req, states) => ({ change: req.statistic_id === "sensor.energy_cost_today" ? 18.66
  : (await bySource({ ...req.fixed_period, period: "hour", statistic_ids: [req.statistic_id] }, states, statistics))[req.statistic_id]?.reduce((n, r) => n + r.change, 0) });

// What a device drew in the last 24 hours, in five-minute means: [hours ago, minutes, W, W it idles at between its heating].
const DAYS = { coffee: [[14.2, 35, 620, 90], [11, 20, 540, 90], [5.4, 15, 600, 90]], washer: [[8.5, 25, 2050], [8, 65, 140], [1.4, 20, 1980], [1.05, 50, 160]], dryer: [[6.8, 110, 640, 420]], dish: [[21, 20, 1800], [20.6, 60, 60], [19.6, 15, 1750]],
  kettle: [[14.4, 5, 1500], [10.1, 5, 1300], [5.6, 5, 1700], [3, 5, 1200]], tv: [[23.9, 170, 130], [2.5, 45, 120]] };
function dayOfPower(id, watts) {
  const runs = Object.entries(DAYS).find(([k]) => id.includes(k))?.[1] ?? [], end = NOW.getTime();
  return Array.from({ length: 287 }, (_, i) => {
    const start = end - (287 - i) * 300e3, ago = (end - start) / 3600e3, run = runs.find(([h, min]) => ago <= h && ago > h - min / 60);
    const mean = run ? (run[3] && i % 3 ? run[3] : run[2] * (1 + .04 * Math.sin(i))) : watts > 20 && ago < .3 ? watts : Math.min(watts, 1);
    return { start, end: start + 300e3, mean };
  });
}

// A statistics answer for recorder/statistics_during_period: 24 hourly means around a value. CO₂
// (a value over 300) has a closed-room morning: a peak over 1200 around 9 o'clock, back to the
// value by the afternoon, each hour's max a little over its mean (the Air screen's patches).
function statistics(req, states) {
  const out = {};
  for (const id of req.statistic_ids ?? []) {
    if (req.period === "5minute" && /_power$/.test(id)) { out[id] = dayOfPower(id, Number(states[id]?.state) || 0); continue; }
    // How much of it came from the sun: counted for four days only.
    if (/^sensor\.energy_meter_.+_energy_green$/.test(id)) {
      const kwh = id.replace(/_green$/, ""), from = states[kwh]?.attributes?.source ?? (kwh.includes("_area_") ? "sensor.metered_sockets_energy" : kwh);
      out[id] = deviceStatistics(req, from).filter((r) => r.end > NOW.getTime() - 98 * 3600e3).map((r) => ({ ...r, change: r.change * sunnyPart(kwh.replace(/_energy$/, "")) }));
      continue;
    }
    // What it cost: known for two days only.
    if (/^sensor\.energy_meter_.+_cost$/.test(id)) {
      const kwh = id.replace(/_cost$/, "_energy"), from = states[kwh]?.attributes?.source ?? (kwh.includes("_area_") ? "sensor.metered_sockets_energy" : kwh);
      out[id] = deviceStatistics(req, from).filter((r) => r.end > NOW.getTime() - 50 * 3600e3).map((r) => ({ ...r, change: r.change * .8 }));
      continue;
    }
    if (/^sensor\.(metered_|dishwasher_plug_energy|washer_meter_energy|energy_meter_area_)/.test(id)) { out[id] = deviceStatistics(req, id); continue; }
    if (id === "sensor.tariff_meter") { out[id] = meterHours(req); continue; }
    if (id.startsWith("sensor.energy_")) { out[id] = energyStatistics(req, id); continue; }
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
    // A machine's own sensor, with its phases as they followed one another.
    if (id.startsWith("sensor.appliances_") && states[id]?.attributes?.since) {
      const { kind, phase } = states[id].attributes, live = phase ?? null;
      const course = kind === "dryer" ? [[0, null], [.1, "dry"]] : kind === "washer" ? [[0, null], [.05, "wash"], [.62, "drain"], [.66, live]] : [[0, live]];
      out[id] = course.map(([x, key]) => ({ s: "running", a: { phase: key }, lu: (start + x * (end - start)) / 1000 }));
      continue;
    }
    if (/^sensor\.energy_meter_device_.+_energy_green$/.test(id)) {
      const kwh = id.replace(/_green$/, ""), plug = states[kwh]?.attributes?.source, part = sunnyPart(kwh.replace(/_energy$/, ""));
      out[id] = (history({ ...req, entity_ids: [plug] }, states)[plug] ?? []).map((r) => ({ ...r, s: (Number(r.s) * part).toFixed(3) }));
      continue;
    }
    // What a device's run cost, by the counter of its plug.
    if (/^sensor\.energy_meter_device_.+_cost$/.test(id)) {
      const plug = states[id.replace(/_cost$/, "_energy")]?.attributes?.source;
      out[id] = (history({ ...req, entity_ids: [plug] }, states)[plug] ?? []).map((r) => ({ ...r, s: (Number(r.s) * .8).toFixed(3) }));
      continue;
    }
    // A dishwasher's plug: it heats twice, and its counter rises with that.
    if (/(dishwasher_plug|_meter)_(power|energy)$/.test(id)) {
      const heats = /washer_\d+_meter/.test(id) && !id.includes("dish") ? (x) => x > .06 && x < .28 : id.includes("dryer") ? (x) => x > .04 && x % .3 < .24 : (x) => (x > .07 && x < .33) || x > .64, power = id.endsWith("power");
      let used = 12.4;
      out[id] = Array.from({ length: 85 }, (_, i) => {
        const x = i / 84, w = heats(x) ? 1900 + 40 * Math.sin(i * 1.7) : 70 + 12 * Math.sin(i);
        used += (w / 1000) * (end - start) / 3600e3 / 84;
        return { s: power ? String(Math.round(w)) : used.toFixed(2), lu: (start + x * (end - start)) / 1000 };
      });
      continue;
    }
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

// The hass the app gets. A write to a helper changes its state and calls `onChange(hass)`, so the
// page can hand the app a fresh object (as Home Assistant does).
export function makeHass(config, o, onChange = () => {}) {
  // A helper echo updates states in the same HA session. A new connection would
  // remount the current screen on every settings click and restart the slideshow.
  const connection = { subscribeMessage: (cb, msg) => { cb({ forecast: forecast(msg.forecast_type) }); return Promise.resolve(() => {}); } };
  const make = (states) => ({
    language: o.lang || "en", states,
    hassUrl: (p) => p,
    config: { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    callWS: (req) => Promise.resolve(req?.type === "energy/get_prefs" ? energyPrefs(o.lang) : req?.type === "recorder/statistics_during_period" ? bySource(req, states, statistics)
      : req?.type === "recorder/statistic_during_period" ? statistics24(req, states)
      : req?.type === "history/history_during_period" ? bySource(req, states, history) : {}),
    callApi: (method, path) => Promise.resolve(path.startsWith("calendars/") ? calendarEvents(o.calendar === "none") : {}),
    connection,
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
