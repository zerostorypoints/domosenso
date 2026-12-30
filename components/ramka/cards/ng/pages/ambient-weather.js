// Opt-in Ambient page. HA owns the hourly feed, timestamps are UTC seconds.
import { weatherIcon, icon } from "../shell/icons.js";
import { esc } from "../widgets/base.js";

const DAY = 86400000;
const hours = (n) => String(n).padStart(2, "0") + ":00";
const complete = (a) => a.length && a.every(Number.isFinite);
function condition(code) {
  if (!Number.isFinite(code)) return null;
  if (code >= 95) return "lightning";
  if (code >= 85 || (code >= 71 && code <= 77)) return "snowy";
  if ([57, 66, 67].includes(code)) return "snowy-rainy";
  if (code >= 51) return code === 65 || code === 82 ? "pouring" : "rainy";
  if (code >= 45) return "fog";
  return code === 3 ? "cloudy" : code ? "partlycloudy" : "sunny";
}

// The light in a day's corner is its sky's colour (the design system, Tiles and charts); a mixed day has a second one beside it.
const SUN = "var(--s2)", CLOUD = "var(--muted)", RAIN = "var(--s1)", SNOW = "var(--out)";
const LIGHT = { sunny: SUN, cloudy: CLOUD, fog: "var(--faint)", rainy: RAIN, pouring: RAIN, snowy: SNOW, lightning: "color-mix(in oklab, var(--s1) 60%, var(--alert))" };
export function lightOf(sky, sun = 0) {
  if (sky === "partlycloudy") return [SUN, CLOUD];
  if (sky === "snowy-rainy") return [SNOW, RAIN];
  const main = LIGHT[sky];
  return main ? [main, main !== SUN && main !== CLOUD && sun >= 1 / 3 ? SUN : main] : null;
}
const lit = day => { const l = lightOf(day.sky, day.sun); return l ? `data-sky="${day.sky}" style="--glow:${l[0]};--glow-2:${l[1]};--glow-2-k:${l[0] === l[1] ? 0 : 22}%"` : ""; };
// A partly cloudy day has the sun in its icon: beside a cloudy one the two must differ.
const picture = sky => sky === "partlycloudy" ? icon("weather") : weatherIcon(sky);

const validChance = value => Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;

// Open-Meteo timestamps mark interval ends. Step in elapsed time, then label in
// the home zone so that spring gaps and both occurrences of a repeated hour survive.
export function rollingHours(h, timeZone, now) {
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const first = Math.floor(now / 60000) * 60 - Number(clock.format(now).slice(-2)) * 60;
  const ends = new Map((Array.isArray(h?.time) ? h.time : []).map((t, i) => [t, validChance(h.precipitation_probability?.[i])]));
  return Array.from({ length: 12 }, (_, i) => {
    const second = first + i * 3600;
    return { label: clock.format(second * 1000), chance: ends.get(second + 3600) ?? null };
  });
}

export function forecastDays(h, timeZone, now) {
  // Local calendar keys keep both occurrences of a repeated hour on the same night.
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  function local(ms) {
    const p = Object.fromEntries(fmt.formatToParts(ms).map(v => [v.type, +v.value]));
    return { day: Date.UTC(p.year, p.month - 1, p.day), hour: p.hour };
  }
  const today = local(now).day;
  const rows = [];
  for (const [i, t] of (Array.isArray(h?.time) ? h.time : []).entries()) {
    if (!Number.isFinite(t)) continue;
    // The 09:00 probability and precipitation code describe 08:00–09:00.
    const next = h.time[i + 1] === t + 3600;
    const chance = next ? h.precipitation_probability?.[i + 1] : null;
    rows.push({ ...local(t * 1000), t, temp: h.temperature_2m?.[i],
      code: next ? h.weather_code?.[i + 1] : null,
      chance: validChance(chance) });
  }
  return Array.from({ length: 5 }, (_, i) => {
    const date = today + (i + 1) * DAY;
    const day = rows.filter(r => r.day === date && r.hour >= 8 && r.hour < 20);
    const night = rows.filter(r => (r.day === date && r.hour >= 20) || (r.day === date + DAY && r.hour < 8));
    const slots = Array.from({ length: 12 }, (_, k) => day.find(r => r.hour === k + 8)?.chance ?? null);
    const temps = day.map(r => r.temp), lows = night.map(r => r.temp);
    const fullNight = night[0]?.hour === 20 && night.at(-1)?.hour === 7 &&
      night.every((r, k) => !k || r.t === night[k - 1].t + 3600);
    const chance = complete(slots) ? Math.max(...slots) : null;
    const peak = slots.indexOf(chance);
    const code = day.find(r => r.hour === (chance > 0 ? peak + 8 : 13))?.code;
    // How much of the day the sun shows: a clear hour counts whole, a partly cloudy one half.
    const codes = day.map(r => r.code).filter(Number.isFinite);
    const sun = codes.length ? codes.reduce((sum, c) => sum + (c < 2 ? 1 : c === 2 ? .5 : 0), 0) / codes.length : 0;
    return { date: new Date(date), slots, sun, chance, peak, sky: condition(code),
      high: temps.length === 12 && complete(temps) ? Math.max(...temps) : null,
      low: fullNight && complete(lows) ? Math.min(...lows) : null };
  });
}

const CSS = `
.wx-shell{container-type:size;height:100%;width:100%;color:var(--text);font-variant-numeric:tabular-nums}
.wx-page{height:100%;display:grid;grid-template-rows:7% 56% 27% 5.5%;gap:1.5%;line-height:1.1}
.wx-line,.wx-footer,.wx-heading{display:flex;align-items:center;justify-content:space-between;gap:1cqw}
.wx-heading{font-size:min(2.4cqw,4.4cqh);font-weight:300;letter-spacing:-.02em}
.wx-heading span,.wx-line span,.wx-footer{font-size:min(1.7cqw,3.1cqh);color:var(--muted);font-weight:400;letter-spacing:0}
.wx-heading span{display:flex;gap:.6em;align-items:center}
.wx-week,.wx-hours{display:grid;grid-template-columns:repeat(var(--wx-days),minmax(0,1fr));gap:var(--gap)}
.wx-week [data-day],.wx-detail{background:var(--card-bg);color:inherit;box-shadow:var(--shadow-card);border-radius:var(--r-grid)}
.wx-week [data-day]{position:relative;overflow:hidden;border:2px solid transparent;font:inherit;display:flex;flex-direction:column;justify-content:space-evenly;align-items:center;padding:1cqh 0;cursor:pointer;min-height:0;touch-action:none}
.wx-week [data-day][aria-selected=true]{border-color:var(--text)}
.wx-week [data-day]>*{position:relative}
.wx-week [data-sky]:before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(85% 75% at 0% 0%,color-mix(in oklab,var(--glow) 26%,transparent),transparent 70%),radial-gradient(70% 75% at 62% 0%,color-mix(in oklab,var(--glow-2) var(--glow-2-k,0%),transparent),transparent 70%)}
.wx-day,.wx-night,.wx-hi,.wx-amount{display:flex;align-items:center;gap:.38em}
.wx-day{font-size:min(2.6cqw,5cqh);letter-spacing:-.01em;font-weight:600;text-transform:capitalize}
.wx-day span,.wx-line strong span{font:inherit;color:inherit}.wx-short{display:none}
.wx-date,.wx-night small,.wx-week .wx-label{font-size:min(1.63cqw,3.15cqh);color:var(--muted)}
.wx-hi{font-size:min(5.8cqw,11cqh);font-weight:300;letter-spacing:-.04em;line-height:1}
.wx-shell svg.i{width:1.18em;height:1.18em;flex:none}
.wx-shell .wx-symbol{font-size:min(4.4cqw,8.7cqh);font-weight:300;height:1.18em}
/* A line icon keeps its line when it is drawn large. */
.wx-shell .wx-symbol svg.i{stroke-width:1.2}
.wx-night{font-size:min(3cqw,5.9cqh);font-weight:300}
.wx-night small{font-weight:400}
.wx-night svg.i{color:var(--muted);width:.78em;height:.78em}
.wx-amount{font-size:min(2.1cqw,4cqh);color:var(--muted)}
.wx-wet,.wx-slot.wx-wet b{color:var(--out)}
.wx-detail{display:grid;grid-template-rows:30% 70%;padding:1cqh 1.65cqw 1.8cqh;min-height:0}
.wx-line{font-size:min(1.98cqw,3.7cqh)}
.wx-line strong{font-weight:600;display:flex;align-items:center;gap:1cqw}
.wx-line button{font:inherit;font-weight:600;line-height:1.15;padding:.22em .75em;cursor:pointer;border-radius:2em;border:1px solid var(--out);background:var(--chip);color:var(--out)}
.wx-line button[aria-pressed=true]{background:color-mix(in srgb,var(--out) 16%,var(--card-tone))}
.wx-hours .wx-midnight{border-inline-start:2px solid var(--out);padding-inline-start:.35cqw}
.wx-hours .wx-first{color:var(--out);font-weight:600}
.wx-hours{grid-template-columns:repeat(12,minmax(0,1fr));gap:.5cqw;padding-top:1cqh}
.wx-slot{display:grid;grid-template-rows:1fr auto;gap:1cqh;text-align:center;color:var(--muted);font-size:min(1.65cqw,3.1cqh)}
.wx-slot b{display:grid;place-items:center;position:relative;font-size:1.2em;isolation:isolate;border-radius:.6cqw;overflow:hidden;background:var(--chip);font-weight:400}
.wx-slot b:before{content:"";position:absolute;inset:auto 0 0;height:var(--amount);background:var(--out);opacity:.24;z-index:-1}
.wx-slot.wx-wet b{border-bottom:2px solid currentColor}
.wx-footer{font-size:min(1.48cqw,2.95cqh)}
@container (aspect-ratio < 1/1){
 .wx-page{grid-template-rows:7% 44% 34% 10.5%}
 .wx-hours{grid-template-columns:repeat(6,1fr)}
 .wx-long{display:none}.wx-short{display:inline}
 .wx-heading{font-size:max(var(--t-body),2.4cqw)}
 .wx-slot,.wx-line,.wx-footer,.wx-line span,.wx-heading span{font-size:max(var(--t-cap),2.5cqw)}
 .wx-day{font-size:max(var(--t-title),3.5cqw)}
 .wx-amount,.wx-date,.wx-week .wx-label,.wx-night small{font-size:max(var(--t-cap),2.6cqw)}
 .wx-hi{font-size:7cqw}.wx-night{font-size:4cqw;flex-direction:column}
 .wx-footer,.wx-line{flex-wrap:wrap}
}
.wx-simple .wx-page{grid-template-rows:8% 1fr 8%}
.wx-no-heading .wx-page{grid-template-rows:1fr 8%}
.wx-simple .wx-heading{justify-content:flex-end}
`;

export function forecastPage({ entity, city, now = Date.now, days: count = 5, current = true,
  night = true, precipitation = true }) {
  const offset = precipitation ? 1 : 0, views = count + offset;
  return {
    title: c => c.t("ng.ambient.forecast.title") + " · " + city,
    views: () => views,
    mount(host, ctx) {
      const root = document.createElement("div");
      root.className = "wx-shell";
      root.style.setProperty("--wx-days", count);
      root.classList.toggle("wx-simple", !precipitation);
      root.classList.toggle("wx-no-heading", !current && !precipitation);
      host.append(root);
      let index = -offset, signature;
      function render() {
        const feed = ctx.state(entity), weather = current && ctx.config.weather ? ctx.state(ctx.config.weather) : { attrs: {} };
        const zone = ctx.hass.config?.time_zone ?? "UTC";
        const instant = now();
        const key = [index, zone, feed.value, feed.attrs.last_fetch_ok, weather.value, weather.attrs.temperature, ctx.lang, Math.floor(instant / 60000)].join("|");
        if (key === signature) return;
        signature = key;
        const t = (k, vars) => esc(ctx.t(`ng.ambient.forecast.${k}`, vars));
        const sky = k => k ? esc(ctx.t(`ng.ambient.condition.${k}`)) : "—";
        const days = forecastDays(feed.attrs.hourly, zone, instant).slice(0, count);
        const percent = n => Number.isFinite(n) ? Math.round(n) + "%" : "—";
        const temp = n => Number.isFinite(n) ? Math.round(n) + "°" : "—";
        const when = (d, opts) => d.date.toLocaleDateString(ctx.lang, { ...opts, timeZone: "UTC" });
        // Both names, and the shape of the room picks one in CSS: the first draw may come before the page has a size.
        const dayName = d => `<span class="wx-long">${when(d, { weekday: "long" })}</span><span class="wx-short">${when(d, { weekday: "short" })}</span>`;
        const d = days[index], live = index === -1;
        const slots = live ? rollingHours(feed.attrs.hourly, zone, instant) :
          d.slots.map((chance, i) => ({ label: hours(i + 8), chance }));
        const values = slots.map(s => s.chance);
        const peak = complete(values) ? Math.max(...values) : null;
        const stamp = Date.parse(feed.value);
        const stale = feed.attrs.last_fetch_ok === false || now() - stamp > 5400000;
        const updated = Number.isFinite(stamp) ? (stale ? t("stale") + " " : "") + new Date(stamp).toLocaleString(ctx.lang,
          { timeZone: zone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : t("missing");
        const summary = peak == null ? t("partial") : peak > 0 ?
          t("peak", { time: slots[values.indexOf(peak)].label, chance: percent(peak) }) : t(live ? "dryWindow" : "dry");
        root.innerHTML = `<style>${CSS}</style><div class="wx-page">
          ${current || precipitation ? `<div class="wx-heading">${precipitation ? summary : ""}<span>${weather.available ? weatherIcon(weather.value) + sky(weather.value) + " · " + temp(weather.attrs.temperature) : ""}</span></div>` : ""}
          <div class="wx-week" role="tablist">${days.map((day, i) => `<div role="tab" tabindex="${Math.max(index, 0) === i ? 0 : -1}" data-day="${i}" ${lit(day)} aria-selected="${index === i}">
            <span class="wx-day">${dayName(day)}</span><span class="wx-date">${when(day, { day: "2-digit", month: "2-digit" })}</span>
            <span class="wx-symbol" role="img" aria-label="${sky(day.sky)}">${day.sky ? picture(day.sky) : "—"}</span>
            <span class="wx-label">${t("day")}</span><span class="wx-hi">${temp(day.high)}</span>
            ${night ? `<span class="wx-night">${icon("ambient")}<small>${t("night")}</small>${temp(day.low)}</span>` : ""}
            ${precipitation ? `<span class="wx-amount ${day.chance > 0 ? "wx-wet" : ""}">${day.chance > 0 ? icon("rain") : ""}${percent(day.chance)}</span>` : ""}</div>`).join("")}</div>
          ${precipitation ? `<div class="wx-detail"><div class="wx-line"><strong>
          <button type="button" data-now aria-pressed="${live}">${t("now")}</button>
          ${live ? t("window") : dayName(d) + " · " + sky(d.sky)}</strong><span>${t("hours")}</span></div>
          <div class="wx-hours">${slots.map(({chance:v, label}, i) => `<div class="wx-slot ${v > 0 ? "wx-wet" : ""} ${live && i === 0 ? "wx-first" : label === "00:00" ? "wx-midnight" : ""}"><b style="--amount:${v ?? 0}%">${percent(v)}</b>${label}</div>`).join("")}</div></div>` : ""}
          <div class="wx-footer"><span>${night ? t("range") : t("day") + " 08–20"}</span><span>Open-Meteo · ${updated}</span></div></div>`;
      }
      // Ambient delegates gestures starting on a button to that control. A tablist
      // keeps the global two-axis swipe navigation and supports keyboard selection.
      root.addEventListener("keydown", e => {
        if (!e.target.closest("[data-day]") || !["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        index = e.key === "Home" ? 0 : e.key === "End" ? count - 1 : (Number(e.target.closest("[data-day]").dataset.day) + count + (e.key === "ArrowRight" ? 1 : -1)) % count;
        render();
        root.querySelector('[aria-selected="true"]').focus();
        root.dispatchEvent(new CustomEvent("ramka-view", { bubbles: true }));
        ctx.refresh?.();
      });
      root.addEventListener("click", e => {
        const button = e.target.closest("[data-day],[data-now]");
        if (!button) return;
        e.stopPropagation();
        index = button.hasAttribute("data-now") ? -1 : Number(button.dataset.day);
        render();
        root.dispatchEvent(new CustomEvent("ramka-view", { bubbles: true }));
        ctx.refresh?.();
      });
      render();
      let timer;
      function schedule() {
        timer = setTimeout(() => { render(); schedule(); }, 60000 - now() % 60000);
      }
      schedule();
      return { entities: [entity, current && ctx.config.weather].filter(Boolean), view: () => index + offset,
        step(dir) { index = (index + offset + dir + views) % views - offset; render(); },
        update(c) { ctx = c; render(); }, destroy() { clearTimeout(timer); root.remove(); } };
    },
  };
}
