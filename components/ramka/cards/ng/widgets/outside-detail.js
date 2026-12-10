// The Climate page's Outside: the temperature large (the outside sensor, else the weather service),
// the condition beside the title, then how it feels, the humidity, the wind and (when the home has
// a sensor for it) the air pressure; under them one sentence about frost from the hourly forecast.
//
//   opts: { weather?: weather entity, outside?: {temperature?, humidity?}, pressure?: sensor,
//           now?: () => Date }
import { formatDate } from "../../lib/i18n.js";
import { attach, esc, header, value, numberOf } from "./base.js";
import { watchForecast } from "./forecast.js";
import { HOUR } from "./history.js";

const CSS = `
.big { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.035em; line-height: 1; margin-top: 14px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.big small { font-size: var(--v-xs); color: var(--muted); letter-spacing: 0; margin-left: 4px; }
.facts { margin-top: 14px; display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: var(--t-ctl); color: var(--muted); }
.facts span { white-space: nowrap; }
.facts [hidden], .note[hidden] { display: none; }
.facts b { color: var(--text); font-weight: 500; font-variant-numeric: tabular-nums; }
.note { font-size: var(--t-ctl); color: var(--muted); margin-top: 10px; line-height: 1.35; }
`;

const NIGHT_FROM = 18, NIGHT_TO = 9;   // a frost between these hours of the coming night is "tonight"

// The frost sentence for the next 24 hours of an hourly forecast (the hour under way included): the
// lowest hour, named tonight, today or tomorrow when it is at or below zero; "" without a forecast.
export function frostText(ctx, hourly, now = new Date()) {
  const from = now.getTime() - HOUR / 2, end = now.getTime() + 24 * HOUR;
  const hours = (hourly ?? []).map((h) => ({ at: new Date(h.datetime), t: Number(h.temperature) }))
    .filter((h) => Number.isFinite(h.t) && h.at.getTime() > from && h.at.getTime() <= end);
  if (!hours.length) return "";
  const low = hours.reduce((a, b) => (b.t < a.t ? b : a));
  const temp = `${value(low.t, 0)}°`;
  if (low.t > 0) return ctx.t("ng.climate.no_frost", { temp });
  const time = formatDate(ctx.hass, low.at, { hour: "2-digit", minute: "2-digit" });
  // The coming night ends at NIGHT_TO the next morning (this morning when it is still night now).
  const morning = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= NIGHT_TO ? 1 : 0), NIGHT_TO).getTime();
  const h = low.at.getHours();
  const tonight = low.at.getTime() < morning && (h >= NIGHT_FROM || h < NIGHT_TO);
  const today = low.at.toDateString() === now.toDateString();
  return ctx.t(tonight ? "ng.climate.frost_tonight" : today ? "ng.climate.frost_today" : "ng.climate.frost_tomorrow", { temp, time });
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const outside = opts.outside ?? {};
  const now = () => opts.now?.() ?? new Date();
  let hourly = null;

  const fact = (key, label) => `<span data-f="${key}">${esc(label)} <b></b></span>`;
  body.innerHTML = `${header(ctx.t("ng.climate.outside"), "", false)}<div class="big"></div>
    <div class="facts">${fact("feels", ctx.t("ng.climate.feels"))}${fact("hum", ctx.t("ng.climate.humidity"))}${fact("wind", ctx.t("ng.climate.wind"))}${fact("press", ctx.t("ng.climate.pressure"))}</div>
    <div class="note"></div>`;
  const q = (s) => body.querySelector(s);

  const sensor = (id) => (id ? numberOf(ctx.state(id)) : null);
  function setFact(key, text) {
    const f = q(`[data-f="${key}"]`);
    f.hidden = text == null;
    f.querySelector("b").textContent = text ?? "";
  }

  function update(c) {
    ctx = c;
    const w = opts.weather ? ctx.state(opts.weather) : null;
    const attr = (k) => (w?.available && Number.isFinite(Number(w.attrs[k])) ? Number(w.attrs[k]) : null);
    const t = outside.temperature ? sensor(outside.temperature) : attr("temperature");
    q(".big").innerHTML = t == null ? "—" : `${value(t, 1)}<small>°</small>`;
    let condition = "";
    if (w?.available) {
      const key = `ng.ambient.condition.${w.value}`;
      condition = ctx.t(key) === key ? w.value : ctx.t(key);
    }
    q("[data-note]").textContent = condition;
    const feels = attr("apparent_temperature");
    setFact("feels", feels == null ? null : `${value(feels, 0)}°`);
    const hum = outside.humidity ? sensor(outside.humidity) : attr("humidity");
    setFact("hum", hum == null ? null : `${value(hum, 0)} %`);
    const wind = attr("wind_speed");
    setFact("wind", wind == null ? null : `${value(wind, 0)} ${w.attrs.wind_speed_unit ?? "km/h"}`);
    const press = opts.pressure ? sensor(opts.pressure) : null;
    setFact("press", press == null ? null : `${value(press, 0)} ${ctx.state(opts.pressure).attrs.unit_of_measurement ?? "hPa"}`);
    const note = w?.available ? frostText(ctx, hourly, now()) : "";
    q(".note").textContent = note;
    q(".note").hidden = !note;
  }

  update(ctx);
  // After the first draw: a forecast already known calls back at once.
  const stop = watchForecast(ctx.hass, opts.weather, "hourly", (f) => { hourly = f; update(ctx); });
  return {
    update,
    destroy() { stop(); body.remove(); },
    entities: [opts.weather, outside.temperature, outside.humidity, opts.pressure].filter(Boolean),
  };
}
