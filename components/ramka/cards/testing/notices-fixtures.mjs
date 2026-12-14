export const HUB = "sensor.domosenso_notices", MODE = "input_select.ramka_mode", SCREEN = "sensor.ramka_screen";
export const CONFIG = { notices: HUB, notices_respond: "script.domosenso_notice_respond", notices_strings: "/local/domosenso/notices/<lang>.json",
  surface: "ramka", mode: MODE, keep: "script.ramka_show_controls", open: "script.ramka_notice_open", screens: SCREEN, sheets: ["warnings"] };
export const STRINGS = {
  en: { "climate-air": { "notice.co2_high.title": "CO₂ is high in {room}", "notice.co2_high.short": "{room} CO₂ {value}", "notice.co2_high.body": "{room}: {value} ppm, limit {limit}." },
    plants: { "notice.dry.title": "{plant} needs water", "notice.dry.short": "{plant} needs water", "notice.dry.body": "Moisture {value} %." },
    weather: { "notice.warning.title": "{event}", "notice.warning.short": "{event}", "notice.warning.body": "Official weather warning: {event}.", "notice.warning.because.red": "Red warning" } },
  pl: { "climate-air": { "notice.co2_high.title": "Wysokie CO₂: {room}", "notice.co2_high.short": "{room} CO₂ {value}", "notice.co2_high.body": "{room}: {value} ppm, limit {limit}." },
    plants: { "notice.dry.title": "Podlej: {plant}", "notice.dry.short": "Podlej: {plant}", "notice.dry.body": "Wilgotność {value} %." },
    weather: { "notice.warning.title": "{event}", "notice.warning.short": "{event}", "notice.warning.body": "Oficjalne ostrzeżenie pogodowe: {event}." } },
};
// A notice as the hub serves it. opts: key (the id's subject part), attention, severity, vars, text, page, sheet, hub, cls.
export function notice(kind, { key, attention = "glance", severity = "warning", vars = {}, text, page, sheet, hub = {}, cls = "condition", ...rest } = {}) {
  const name = kind.split(".")[1];
  return { notice: 1, id: key ? `${kind}/${key}` : kind, kind, class: cls, status: "active", revision: 1, severity, attention, certainty: "observed",
    since: "2026-12-11T08:00:00+01:00", updated: "2026-12-11T08:30:00+01:00",
    text: text ?? { title_key: `notice.${name}.title`, body_key: `notice.${name}.body`, short_key: `notice.${name}.short`, vars },
    actions: page ? [{ id: "open", type: "open", page, ...(sheet ? { sheet } : {}) }] : [],
    hub: { attention, hidden: false, hidden_until: null, acknowledged: false, stale: false, ...hub }, ...rest };
}
export const CO2 = notice("climate-air.co2_high", { key: "room:living_room", vars: { room: "Living room", value: 1420, limit: 1200 }, page: "air" });
export const DRY = notice("plants.dry", { key: "plant:fern", severity: "info", vars: { plant: "Fern", value: 12 }, page: "plants" });
export const RED = notice("weather.warning", { attention: "interrupt", severity: "critical", vars: { event: "Severe thunderstorm", level: "red" }, page: "climate", sheet: "warnings", because: ["red"] });
export const SMOKE = notice("demo-sensor.smoke", { key: "device:hall_detector", attention: "alarm", severity: "critical", text: { title: "Smoke in the hall", body: "The hall detector reports smoke." } });
const RESPONSES = ["presented", "acknowledge", "snooze", "dismiss", "useful", "not_useful", "wrong", "mute", "answer", "restore"];
// A hass with the hub. opts: notices, mode, lang, responses (null: a hub of 0.1.0), index (null: no kinds_index), hub (false: no hub entity), extra (states).
export function hass({ notices = [], mode = "ambient", lang = "en", responses = RESPONSES, index = 7, hub = true, extra = {} } = {}) {
  const calls = [];
  const states = { [MODE]: { state: mode, attributes: {} },
    [SCREEN]: { state: mode, attributes: { screens: ["climate", "air", "plants", "photos", "status"].map((id) => ({ id, label: id, icon: "mdi:circle" })) } }, ...extra };
  if (hub) states[HUB] = { state: String(notices.filter((x) => !x.hub?.hidden).length),
    attributes: { component: "notices", notices, dropped: [], ...(index == null ? {} : { kinds_index: index }), ...(responses ? { responses } : {}) } };
  return { language: lang, locale: { language: lang }, config: { time_zone: "UTC" }, states, calls,
    callService(domain, service, data) { calls.push([domain, service, data]); return this.reply ? this.reply(domain, service, data) : Promise.resolve(); } };
}
// Answers the strings files from STRINGS; returns a function that puts the real fetch back.
export function stubFetch(files = STRINGS) {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => { const lang = /\/([a-z]{2})\.json/.exec(String(u))?.[1]; return files[lang] ? { ok: true, json: async () => files[lang] } : { ok: false, status: 404, json: async () => ({}) }; };
  return () => { globalThis.fetch = real; };
}
