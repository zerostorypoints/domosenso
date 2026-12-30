// The Ramka's state lives in Home Assistant helpers (config.helpers: {ui, page, placement, back,
// approach, rotate, rotation, hidden, overview_hidden, theme, font, look, frontend?, energy_details?, appliances_mode?, appliances_motion?}). The store reads them and writes
// them back by the helper's domain. A write shows at once (optimistic) and its own echo, the
// helper still holding the old value for a moment, does not undo it; a different new value, an
// automation's, does.
// With config.preview (the preview dashboard binds the real screen's helpers) a write stays local:
// no service call, and the local value is kept for the card's life, so a preview never moves the tablet.
// With config.local (a screen several devices open) the page, the mode and the settings belong to the
// device: they live in its localStorage, nothing is written to the home and no other device is followed.
// A setting this device never changed is the home's; page and mode start at the Dashboard's Home.
// `frontend` stays the home's: it decides which Ramka the screen's address opens.
import { parseRoute, formatRoute } from "./route.js";

const ECHO_MS = 2000;
const list = (v) => (v ? String(v).split(",").map((x) => x.trim()).filter(Boolean) : []);

// Storage can be blocked (private mode) or hold something else: the screen then works from memory.
function load(key) {
  try {
    const v = JSON.parse(window.localStorage.getItem(key));
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string")) : {};
  } catch { return {}; }
}
function save(key, values) {
  try { window.localStorage.setItem(key, JSON.stringify(values)); } catch { /* kept in memory */ }
}

// Helpers a home may not have yet: their first option stands in, and their absence is no fault.
const OPTIONAL = new Set(["photo_mode", "photo_title", "photo_date", "photo_ink", "photo_vignette", "photo_exif", "photo_shadow", "event_preview", "energy_details", "music_mode", "appliances_mode", "appliances_motion", "overview_hidden"]);

export function createStore(config, { now = Date.now } = {}) {
  const helpers = config?.helpers ?? {};
  const preview = config?.preview === true;
  const own = !preview && config?.local === true;
  const KEY = `ramka-ng-state:${config?.prefix ?? ""}:${config?.screen?.id ?? ""}`;
  const START = { ui: "dashboard", page: "home" };
  const local = own ? load(KEY) : {};        // preview and local: key -> the value written here
  const pending = {};      // key -> {value: raw string, from: raw state at write time, at}

  const raw = (hass, key) => {
    const s = helpers[key] && hass?.states?.[helpers[key]];
    if (!s || s.state === "unknown" || s.state === "unavailable") return null;
    return String(s.state);
  };
  // The helper's text, with a pending write of ours standing in for it while it is fresh.
  const value = (hass, key) => {
    if ((preview || (own && key !== "frontend")) && key in local) return local[key];
    if (own && key in START) return START[key];
    const r = raw(hass, key);
    const p = pending[key];
    if (!p) return r;
    if (r === p.value || r !== p.from || now() - p.at > ECHO_MS) { delete pending[key]; return r; }
    return p.value;
  };

  function write(hass, key, text) {
    const id = helpers[key];
    if (!id) return;
    if (preview) { local[key] = text; return; }
    if (own && key !== "frontend") { local[key] = text; save(KEY, local); return; }
    const domain = id.split(".")[0];
    pending[key] = { value: text, from: raw(hass, key), at: now() };
    if (domain === "input_boolean") hass.callService(domain, text === "on" ? "turn_on" : "turn_off", { entity_id: id });
    else if (domain === "input_text") hass.callService(domain, "set_value", { entity_id: id, value: text });
    else hass.callService(domain, "select_option", { entity_id: id, option: text });
  }

  return {
    read(hass) {
      const missing = Object.entries(helpers)
        .filter(([k, id]) => !OPTIONAL.has(k) && id && !hass?.states?.[id])
        .map(([, id]) => id);
      const oneOf = (key, options) => { const v = value(hass, key); return options.includes(v) ? v : options[0]; };
      return {
        ui: value(hass, "ui") ?? "",
        route: parseRoute(value(hass, "page")),
        placement: value(hass, "placement") ?? "",
        back: value(hass, "back") ?? "",
        back_own: (own || preview) && "back" in local,      // chosen on this very device
        approach: value(hass, "approach") ?? "",
        photo_mode: value(hass, "photo_mode") === "interleaved" ? "interleaved" : "separate",
        photo_title: raw(hass, "photo_title") == null ? "on" : oneOf("photo_title", ["on", "off"]),
        photo_date: raw(hass, "photo_date") == null ? "on" : oneOf("photo_date", ["on", "off"]),
        photo_ink: raw(hass, "photo_ink") == null ? "light" : oneOf("photo_ink", ["light", "auto", "dark"]),
        photo_vignette: raw(hass, "photo_vignette") == null ? "standard" : oneOf("photo_vignette", ["standard", "subtle", "off"]),
        photo_exif: raw(hass, "photo_exif") == null ? "off" : oneOf("photo_exif", ["off", "on"]),
        photo_shadow: raw(hass, "photo_shadow") == null ? "standard" : oneOf("photo_shadow", ["standard", "subtle", "off"]),
        rotate: value(hass, "rotate") === "on",
        energy_details: value(hass, "energy_details") === "on",
        music_mode: oneOf("music_mode", ["home", "takeover", "rotation", "off"]),
        appliances_mode: oneOf("appliances_mode", ["list", "active", "takeover"]),
        appliances_motion: oneOf("appliances_motion", ["full", "calm", "still"]),
        rotation: list(value(hass, "rotation")),
        hidden: list(value(hass, "hidden")),
        // The parts left out of the overview. Until the list is written, the older choice to hide the event holds.
        overview_hidden: value(hass, "overview_hidden") == null && value(hass, "event_preview") === "hide" ? ["calendar"] : list(value(hass, "overview_hidden")),
        theme: value(hass, "theme") ?? "",
        font: value(hass, "font") ?? "",
        look: value(hass, "look") ?? "",
        frontend: helpers.frontend ? value(hass, "frontend") : null,
        missing,
      };
    },
    setUi: (hass, ui) => write(hass, "ui", ui),
    go: (hass, route) => write(hass, "page", typeof route === "string" ? route : formatRoute(route)),
    setOption(hass, key, v) {
      write(hass, key, typeof v === "boolean" ? (v ? "on" : "off") : Array.isArray(v) ? v.join(",") : String(v));
    },
  };
}
