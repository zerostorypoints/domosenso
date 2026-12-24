// The Ramka's state lives in Home Assistant helpers (config.helpers: {ui, page, placement, back,
// approach, rotate, rotation, hidden, theme, font, look, frontend?}). The store reads them and writes
// them back by the helper's domain. A write shows at once (optimistic) and its own echo, the
// helper still holding the old value for a moment, does not undo it; a different new value, an
// automation's, does.
// With config.preview (the preview dashboard binds the real screen's helpers) a write stays local:
// no service call, and the local value is kept for the card's life, so a preview never moves the tablet.
import { parseRoute, formatRoute } from "./route.js";

const ECHO_MS = 2000;
const list = (v) => (v ? String(v).split(",").map((x) => x.trim()).filter(Boolean) : []);

export function createStore(config, { now = Date.now } = {}) {
  const helpers = config?.helpers ?? {};
  const preview = config?.preview === true;
  const local = {};        // preview only: key -> the value written here
  const pending = {};      // key -> {value: raw string, from: raw state at write time, at}

  const raw = (hass, key) => {
    const s = helpers[key] && hass?.states?.[helpers[key]];
    if (!s || s.state === "unknown" || s.state === "unavailable") return null;
    return String(s.state);
  };
  // The helper's text, with a pending write of ours standing in for it while it is fresh.
  const value = (hass, key) => {
    if (preview && key in local) return local[key];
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
    const domain = id.split(".")[0];
    pending[key] = { value: text, from: raw(hass, key), at: now() };
    if (domain === "input_boolean") hass.callService(domain, text === "on" ? "turn_on" : "turn_off", { entity_id: id });
    else if (domain === "input_text") hass.callService(domain, "set_value", { entity_id: id, value: text });
    else hass.callService(domain, "select_option", { entity_id: id, option: text });
  }

  return {
    read(hass) {
      const missing = Object.entries(helpers)
        .filter(([k, id]) => k !== "photo_mode" && k !== "event_preview" && id && !hass?.states?.[id])
        .map(([, id]) => id);
      const previewMode = value(hass, "event_preview");
      return {
        ui: value(hass, "ui") ?? "",
        route: parseRoute(value(hass, "page")),
        placement: value(hass, "placement") ?? "",
        back: value(hass, "back") ?? "",
        approach: value(hass, "approach") ?? "",
        event_preview: ["show", "hide"].includes(previewMode) ? previewMode : "follow_rotation",
        photo_mode: value(hass, "photo_mode") === "interleaved" ? "interleaved" : "separate",
        rotate: value(hass, "rotate") === "on",
        rotation: list(value(hass, "rotation")),
        hidden: list(value(hass, "hidden")),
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
