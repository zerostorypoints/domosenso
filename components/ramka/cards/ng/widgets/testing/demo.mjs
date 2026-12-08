// The demo home of the v13 prototype as a hass for the widgets' tests: four rooms, the office's CO₂
// above the high limit, fog outside. Fictional values.
import "../../../testing/dom-env.mjs";
import { makeContext } from "../../core/context.js";

export const ROOMS = [
  { id: "living", name: "Living room", temperature: "sensor.living_t", humidity: "sensor.living_h", co2: "sensor.living_co2" },
  { id: "bedroom", name: "Bedroom", temperature: "sensor.bed_t", co2: "sensor.bed_co2" },
  { id: "office", name: "Office", temperature: "sensor.office_t", co2: "sensor.office_co2" },
  { id: "hallway", name: "Hallway", temperature: "sensor.hall_t" },
];
export const LIMITS = { raised: "input_number.r_air_co2_raised", high: "input_number.r_air_co2_high" };
export const NOW = new Date(2026, 11, 6, 21, 13);

const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z" });
export const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:00`;

export function demoStates() {
  return {
    "sensor.living_t": st("22.0"), "sensor.living_h": st("39"), "sensor.living_co2": st("642"),
    "sensor.bed_t": st("21.8"), "sensor.bed_co2": st("710"),
    "sensor.office_t": st("21.4"), "sensor.office_co2": st("1240"),
    "sensor.hall_t": st("20.6"),
    "input_number.r_air_co2_raised": st("800"), "input_number.r_air_co2_high": st("1200"),
    "weather.home": st("fog", { temperature: -0.3 }),
    "image.r_photo": st("2026-12-06T20:00:00", { entity_picture: "/api/image_proxy/image.r_photo?token=x" }),
    "input_text.r_photo": st("Albums/2025-07-12 Summer by the sea/IMG_0001.jpg"),
    "calendar.family": st("on", { message: "Dinner with friends", start_time: local(new Date(2026, 11, 6, 19)), end_time: local(new Date(2026, 11, 6, 22)), all_day: false }),
    "media_player.living": st("playing", { media_title: "Slow Tide", media_artist: "The Quiet Meridian", entity_picture: "/api/media_player_proxy/x",
      media_position: 60, media_duration: 240, media_position_updated_at: "2026-12-06T20:13:00Z" }),
  };
}

// Statistics for every asked id: 24 hourly means around the current value.
export function statsFor(ids, base = {}) {
  const out = {};
  for (const id of ids) {
    const b = base[id] ?? 21;
    out[id] = Array.from({ length: 24 }, (_, i) => ({ start: NOW.getTime() - (24 - i) * 3600e3, mean: b + Math.sin(i / 4) * 0.4, min: b - 0.5, max: b + 0.5 }));
  }
  return out;
}

export function demoHass(over = {}, { calls = [], forecasts = {} } = {}) {
  const states = { ...demoStates(), ...over };
  for (const k of Object.keys(states)) if (states[k] === undefined) delete states[k];
  return {
    language: "en", states,
    hassUrl: (p) => `http://ha.local${p}`,
    callWS: (req) => { calls.push(req); return Promise.resolve(statsFor(req.statistic_ids)); },
    connection: {
      subscribeMessage: (cb, msg) => {
        calls.push(msg);
        const f = forecasts[msg.forecast_type];
        if (f) cb({ forecast: f });
        return Promise.resolve(() => calls.push({ unsubscribed: msg.forecast_type }));
      },
    },
  };
}

export const ctxOf = (hass) => makeContext({ hass, config: {}, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });

// A host in the document with a layout size for its SVGs (the test DOM has no layout).
export function hostOf(w = 320, h = 90) {
  for (const proto of [window.SVGElement.prototype, window.Element.prototype]) {
    Object.defineProperty(proto, "clientWidth", { configurable: true, get() { return this.localName === "svg" ? w : 0; } });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get() { return this.localName === "svg" ? h : 0; } });
  }
  const host = document.createElement("div");
  document.body.append(host);
  return host;
}

// The visible text, a space between the texts of separate nodes ("21.4<small>°</small>" stays "21.4°").
export function text(host) {
  const walker = document.createTreeWalker(host.shadowRoot.querySelector(".w"), 4);
  const parts = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.textContent);
  return parts.join(" ").replace(/\s+/g, " ").replace(/ °/g, "°").trim();
}
export const tick = () => new Promise((r) => setTimeout(r, 0));

export const HOURLY = Array.from({ length: 24 }, (_, i) => ({ datetime: new Date(NOW.getTime() + (i + 1) * 3600e3 - 13 * 60e3).toISOString(), temperature: -1 - (i % 4) }));
export const DAILY = [
  { datetime: new Date(2026, 11, 6, 12).toISOString(), temperature: 1 },
  { datetime: new Date(2026, 11, 7, 12).toISOString(), temperature: 2 },
];
