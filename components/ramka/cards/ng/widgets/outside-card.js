// Outside, from the weather service: the value large, the condition with tomorrow's high, and the
// coming hours. Ambient's card while no room sensor is mapped.
//
//   opts: { weather: weather entity, hours?: 5, step?: 3 (hours between them), now?: () => Date }
import { formatDate } from "../../lib/i18n.js";
import { attach, esc, header, value } from "./base.js";
import { watchForecast, tomorrowHigh, comingHours } from "./forecast.js";

const CSS = `
.fbig { margin-top: 10px; font-size: var(--v-hero); font-weight: 200; letter-spacing: -0.05em; line-height: .95; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sub { font-size: var(--t-body); color: var(--muted); margin-top: 6px; }
.hours { margin-top: auto; padding-top: 12px; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; text-align: center; font-size: var(--t-sub); color: var(--muted); font-variant-numeric: tabular-nums; }
.hours b { display: block; font-size: var(--v-xs); font-weight: 300; color: var(--text); margin-top: 4px; }
`;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const now = () => opts.now?.() ?? new Date();
  let daily = null, hourly = null;
  body.innerHTML = `${header(ctx.t("ng.ambient.outside"), ctx.t("ng.ambient.from_weather"), false)}
    <span class="fbig" data-v></span><div class="sub" data-wx></div><div class="hours"></div>`;
  const q = (s) => body.querySelector(s);
  const stops = [
    watchForecast(ctx.hass, opts.weather, "daily", (f) => { daily = f; update(ctx); }),
    watchForecast(ctx.hass, opts.weather, "hourly", (f) => { hourly = f; update(ctx); }),
  ];

  function update(c) {
    ctx = c;
    const w = ctx.state(opts.weather);
    const t = w.available ? Number(w.attrs.temperature) : NaN;
    q("[data-v]").textContent = Number.isFinite(t) ? `${value(t, 1)}°` : "—";
    let wx = "";
    if (w.available) {
      const key = `ng.ambient.condition.${w.value}`;
      const condition = ctx.t(key) === key ? w.value : ctx.t(key);
      const high = tomorrowHigh(daily, now());
      wx = high == null ? condition : ctx.t("ng.ambient.wx_tomorrow", { condition, temp: `${value(high, 0)}°` });
    }
    q("[data-wx]").textContent = wx;
    const hours = w.available ? comingHours(hourly, opts.hours ?? 5, opts.step ?? 3, now()) : [];
    q(".hours").innerHTML = hours.map((h) =>
      `<div>${esc(formatDate(ctx.hass, h.at, { hour: "2-digit", minute: "2-digit" }))}<b>${value(h.temperature, 0)}°</b></div>`).join("");
  }

  update(ctx);
  return {
    update,
    destroy() { stops.forEach((s) => s()); body.remove(); },
    entities: [opts.weather].filter(Boolean),
  };
}
