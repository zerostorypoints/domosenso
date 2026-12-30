// The outside on its sky (v14): a card whose background is the condition's sky at this time of day
// (design/tokens.js SKY), white text on it: "Outside" with the condition's icon, the value large,
// the condition, tomorrow's high. The overview across the room shows it beside Inside (O2); the
// Climate screen's Outside tile (pages/ambient-climate.js) uses the same sky and readings.
//
//   opts: { weather?: weather entity, outside?: sensor id, far?: bool, now?: () => Date }
import { attach, esc, value, numberOf } from "./base.js";
import { weatherIcon } from "../shell/icons.js";
import { watchForecast, tomorrowOf } from "./forecast.js";

export const SKIES = ["clear-day", "clear-night", "cloudy-day", "cloudy-night", "rain", "snow", "fog", "dusk"];

const WET = { rainy: "rain", pouring: "rain", lightning: "rain", "lightning-rainy": "rain", hail: "rain", snowy: "snow", "snowy-rainy": "snow", fog: "fog" };
const CLEAR = new Set(["sunny", "clear-night"]);

// The sky of a condition: rain, snow and fog keep theirs; a clear or cloudy sky follows the time of
// day (dusk when the sun is near the horizon, clear only when the weather says so).
export function skyKind(condition, { night = false, dusk = false } = {}) {
  if (WET[condition]) return WET[condition];
  if (dusk && (CLEAR.has(condition) || condition === "partlycloudy")) return "dusk";
  if (CLEAR.has(condition)) return night || condition === "clear-night" ? "clear-night" : "clear-day";
  return night ? "cloudy-night" : "cloudy-day";
}

// The time of day: Home Assistant's sun (below the horizon, or within a few degrees of it), else
// the hour (night before 7 and from 19).
export function skyOf(ctx, condition) {
  const sun = ctx.state?.("sun.sun");
  const el = Number(sun?.attrs?.elevation);
  if (sun?.available) {
    const night = sun.value === "below_horizon";
    return skyKind(condition, { night, dusk: Number.isFinite(el) && el > -6 && el < 8 });
  }
  const h = (ctx.now?.() ?? new Date()).getHours();
  return skyKind(condition, { night: h < 7 || h >= 19 });
}

// The outside now: its sensor, else the weather service's temperature; the condition in words.
export function outsideNow(ctx) {
  const o = ctx.config?.climate?.outside;
  const id = ctx.config?.weather;
  const w = id ? ctx.state(id) : null;
  const t = o?.temperature ? numberOf(ctx.state(o.temperature))
    : w?.available && Number.isFinite(Number(w.attrs.temperature)) ? Number(w.attrs.temperature) : null;
  let condition = "";
  if (w?.available) {
    const key = `ng.ambient.condition.${w.value}`;
    condition = ctx.t(key) === key ? w.value : ctx.t(key);
  }
  return { t, condition, state: w?.available ? w.value : null, has: !!(o?.temperature || id) };
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// Today's low and high from a daily forecast, or null.
export function todayLowHigh(daily, now = new Date()) {
  const day = (daily ?? []).find((d) => sameDay(new Date(d.datetime), now));
  const lo = Number(day?.templow), hi = Number(day?.temperature);
  return day && day.templow != null && Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : null;
}

// The skies as CSS: a host (or tile) with data-sky="<kind>" stands on that sky.
export const skyCss = (sel) => SKIES.map((k) => `${sel.replace("&", k)} { background: var(--sky-${k}); }`).join("\n");

const CSS = `
:host { color: var(--on-sky); box-shadow: var(--shadow-card), var(--sky-edge); container-type: size; container-name: sky; }
${skyCss(':host([data-sky="&"])')}
.sk-hd { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: var(--t-title); color: var(--on-sky-muted); white-space: nowrap; }
.sk-hd svg.i { width: 1.15em; height: 1.15em; }
.sk-v { font-size: min(var(--v-l), 26cqw); font-weight: 250; letter-spacing: -0.045em; line-height: 1; margin-top: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sk-v small { font-size: .42em; vertical-align: .9em; color: var(--on-sky-faint); letter-spacing: 0; margin-left: .04em; }
.sk-c { font-size: var(--t-body); margin-top: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sk-t { font-size: var(--t-sub); color: var(--on-sky-muted); margin-top: 4px; white-space: nowrap; display: flex; align-items: center; gap: .3em; }
.sk-t svg.i { width: 1.5em; height: 1.5em; flex: none; color: var(--on-sky); }
.sk-t:empty, .sk-c:empty { display: none; }
:host([data-far]) { padding: 20px 24px; }
:host([data-far]) .sk-hd { font-size: var(--t-title-far); }
/* Across the room the weather icon is as large as the card allows, in its top right corner; the
   value's room (below) does not count it. */
:host([data-far]) { position: relative; }
:host([data-far]) .sk-hd [data-icon] { position: absolute; top: 16px; right: 18px; display: flex; }
:host([data-far]) .sk-hd svg.i { width: max(1.4em, min(30cqw, 34cqh, 96px)); height: auto; aspect-ratio: 1; stroke-width: 1.6; }
/* Across the room the value follows the card (its content box): its width (five characters) and
   what its height leaves after the title, the condition and tomorrow. */
:host([data-far]) .sk-v { font-size: min(var(--v-sky-far), calc(100cqw / 2.4), calc(100cqh - 1.2 * var(--t-title-far) - 1.3 * var(--t-label-far) - 1.2 * var(--t-note-far) - 24px)); margin-top: 10px; }
/* The condition and tomorrow stand apart from the value: at the card's foot when it has the room,
   never closer than 18 px. */
:host([data-far]) .sk-c { font-size: var(--t-label-far);  line-height: 1.3; }
:host([data-far]) .sk-v + .sk-c { margin-top: auto; padding-top: 18px; }
:host([data-far]) .sk-t { font-size: var(--t-note-far); margin-top: 8px; line-height: 1.2; }
:host([data-far]) .sk-hd, :host([data-far]) .sk-v, :host([data-far]) .sk-c, :host([data-far]) .sk-t { flex: none; }
/* The compact overview still needs tomorrow. Keep the icon in the header flow,
   reserve two lines for the condition and give the remaining height to the value. */
@container sky (max-width: 310px) or (max-height: 230px) {
  :host([data-far]) .sk-hd { font-size: clamp(16px, 9cqw, 22px); line-height: 1.15; gap: 4px; }
  :host([data-far]) .sk-hd [data-icon] { position: static; }
  :host([data-far]) .sk-hd svg.i { width: min(17cqw, 32px); }
  :host([data-far]) .sk-v { margin-top: 3px; font-size: min(var(--v-sky-far), 24cqw, 30cqh); }
  :host([data-far]) .sk-v + .sk-c { padding: 3px 0 .1em; white-space: normal; line-height: 1.12;
    font-size: clamp(15px, min(9cqw, 11cqh), var(--t-label-far)); }
  :host([data-far]) .sk-t { margin-top: 4px; font-size: min(var(--t-note-far), 10cqh, 9cqw); }
  :host([data-far]) .sk-t svg.i { width: 1.15em; height: 1.15em; }
}
@container sky (max-height: 140px) {
  :host([data-far]) .sk-hd svg.i { width: 22px; }
  :host([data-far]) .sk-v { font-size: min(21cqw, 26cqh); }
  :host([data-far]) .sk-t { display: none; }
}
`;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "climate";
  if (opts.far) host.dataset.far = "";
  const now = () => opts.now?.() ?? new Date();
  let daily = null;
  body.innerHTML = `<div class="sk-hd"><span>${esc(ctx.t("ng.ambient.outside"))}</span><span data-icon></span></div>
    <div class="sk-v"></div><div class="sk-c"></div><div class="sk-t"></div>`;
  const q = (s) => body.querySelector(s);
  const stop = watchForecast(ctx.hass, opts.weather, "daily", (f) => { daily = f; update(ctx); });

  function update(c) {
    ctx = c;
    const cx = { ...ctx, now, config: { ...(ctx.config ?? {}), weather: opts.weather ?? ctx.config?.weather, climate: { outside: opts.outside ? { temperature: opts.outside } : ctx.config?.climate?.outside } } };
    const o = outsideNow(cx);
    host.dataset.sky = skyOf(cx, o.state);
    q("[data-icon]").innerHTML = weatherIcon(o.state);
    q(".sk-v").innerHTML = o.t == null ? "—" : `${esc(value(o.t, 1))}<small>°</small>`;
    q(".sk-c").textContent = o.condition;
    // Tomorrow: its weather's icon, then "Tomorrow 6°".
    const tm = tomorrowOf(daily, now());
    q(".sk-t").innerHTML = tm == null ? "" : `${tm.condition ? weatherIcon(tm.condition) : ""}<span>${esc(ctx.t("ng.ambient.tomorrow_line", { temp: `${value(tm.temp, 0)}°` }))}</span>`;
  }

  update(ctx);
  return {
    update,
    destroy() { stop(); body.remove(); },
    entities: [opts.weather, opts.outside, "sun.sun"].filter(Boolean),
  };
}
