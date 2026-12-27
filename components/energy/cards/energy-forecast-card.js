// What the sun should give: five days, and the chosen one hour by hour. Beside today's forecast stands what the
// roof has given, so that anyone sees how far the forecast can be trusted. With the panels' `peak_power` a full
// bar is all they can give and the colour says the share too, the same on every day of the year. For a home whose energy inputs name
// `forecast`; the days after tomorrow come from its `later`.
//
// `weather` of the inputs adds each day's sky and says how much of it the clouds cover, `provider` names the source.
//
//   type: custom:energy-forecast-card
import { attach, esc, numberOf, themed } from "./lib/base.js";
import { define } from "./lib/context.js";
import { COLOR } from "./lib/data.js";
import { byDay, coming, FORECAST, LEVELS, level, lightOf, nearDay, SKY, skiesOf, skyOf, sunHours, ticks } from "./lib/forecast.js";
import { formatDate } from "./lib/i18n.js";
import { amount } from "./lib/level.js";

const MADE = "sensor.energy_solar_today";

// Built as Air's page: tiles that begin at the left with a grey label, the chosen one outlined, over one chart card with
// its axis at the left. The type grows with the card, for a wall tablet is read from a few steps away.
const CSS = `
:host { padding: 0; overflow: visible; border-radius: 0; background: none; box-shadow: none;
  --f-cap: max(var(--t-sub), 1.7cqw); --f-sub: max(var(--t-body), 1.75cqw); --f-title: max(var(--t-title), 2.05cqw); --f-sum: max(var(--v-m), 5cqw); }
.fc { flex: 1; min-height: 0; display: grid; grid-template-rows: auto minmax(210px, 1fr) auto; gap: var(--gap); container-type: inline-size; font-variant-numeric: tabular-nums; }
.days { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: var(--gap); }
.days button { position: relative; overflow: hidden; font: inherit; color: inherit; text-align: left; cursor: pointer; min-width: 0; padding: 14px 18px 16px; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 6px; border: 2px solid transparent; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
.days button > * { position: relative; }
.days button[data-sky]::before { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(85% 75% at 0% 0%, color-mix(in oklab, var(--glow) 26%, transparent), transparent 70%), radial-gradient(70% 75% at 62% 0%, color-mix(in oklab, var(--glow-2) var(--glow-2-k, 0%), transparent), transparent 70%); }
.days button[aria-pressed="true"] { border-color: var(--text); }
.days button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.top { display: flex; align-items: center; gap: 0.4em; min-height: 2em; font-size: var(--f-sub); color: var(--muted); }
.name { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.name i { font-style: normal; } .name .short { display: none; }
.days svg.i { width: 2em; height: 2em; margin-inline-start: auto; color: var(--text); stroke-width: 1.3; }
.val { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.4em; }
.sum { font-size: var(--f-sum); font-weight: 300; line-height: 1.1; letter-spacing: -0.03em; } .unit { font-size: var(--f-sub); color: var(--muted); }
.part { height: 6px; border-radius: 3px; background: var(--chip); overflow: hidden; }
.part i { display: block; height: 100%; border-radius: 3px; background: var(--sun); }
.p { min-width: 0; min-height: 0; padding: 18px 20px 14px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); display: flex; flex-direction: column;
  --over: calc(var(--f-cap) * 1.25 + 4px); --under: calc(var(--f-cap) * 1.35 + 4px); }
.p[data-skies] { --under: calc(var(--f-cap) * 3.15 + 8px); }
.p .ct b { font-size: var(--f-title); } .p .ct span { font-size: var(--f-sub); }
/* The value over a bar and the hour under it take --over and --under: the lines know them. */
.plot { flex: 1; min-height: 0; margin-top: 8px; position: relative; display: grid; font-size: var(--f-cap); --axis: 4em; }
.lines { position: absolute; inset: var(--over) 0 var(--under); pointer-events: none; }
.lines i { position: absolute; inset-inline: var(--axis) 0; border-top: 1px solid var(--line); } .lines i[data-most] { border-top-style: dashed; border-color: var(--faint); }
.lines span { position: absolute; left: 0; transform: translateY(-50%); line-height: 1; color: var(--muted); white-space: nowrap; }
.hours { position: relative; min-height: 0; margin-inline-start: var(--axis); display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; }
.h { min-width: 0; min-height: 0; display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); gap: 4px; text-align: center; white-space: nowrap; color: var(--muted); }
.h b { font-weight: 500; color: var(--text); line-height: 1.25; } .h span { line-height: 1.35; } .h small { font-size: inherit; }
.p[data-skies] .h { grid-template-rows: minmax(0, 1fr) calc(var(--f-cap) * 1.8) auto; } .h svg.i { width: calc(var(--f-cap) * 1.8); height: calc(var(--f-cap) * 1.8); justify-self: center; stroke-width: 1.4; }
.h b, .h span { margin-inline: -12px; }
.h .col { min-height: 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; }
.h .col b { align-self: stretch; }
.h .col i { flex: none; width: 100%; max-width: 64px; min-height: 2px; border-radius: 4px 4px 0 0; background: var(--sun); }
.h[data-past] .col i { background: none; border: 2px solid var(--sun); border-bottom: 0; } .h[data-past] b { color: var(--muted); }
.foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 20px; font-size: var(--f-sub); color: var(--muted); }
.empty { font-size: var(--t-body); color: var(--muted); padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
/* The longest weekday, the Polish Monday, does not fit a fifth of an upright tablet, which has height to spare instead. */
@container (max-width: 1240px) { .name .long { display: none; } .name .short { display: inline; } .days button { padding-inline: 14px; } }
@container (max-width: 1000px) { .top { display: grid; grid-template-columns: minmax(0, 1fr) auto; row-gap: 0; } .name { grid-area: 1 / 1 / 2 / 3; } .date { grid-area: 2 / 1; } }
@container (max-width: 860px) { .fc > * { --f-cap: max(var(--t-sub), 2.1cqw); --f-sub: max(var(--t-body), 2.4cqw); --f-title: max(var(--t-title), 2.7cqw); --f-sum: max(var(--v-s), 5.6cqw); } .unit { width: 100%; } }
@container (max-width: 640px) {
  .fc > * { --f-sum: var(--v-xs); --f-sub: var(--t-sub); --f-cap: var(--t-cap); }
  .days { gap: 8px; } .days button { padding: 10px 8px; } .plot { --axis: 3.7em; } .date { display: none; } .days svg.i { grid-area: 2 / 1; margin: 0; }
  .h small { display: none; } .hours { gap: 3px; } .h[data-dense][data-odd] :is(span, b, svg) { visibility: hidden; }
}`;

const clock = (h) => `${String(h % 24).padStart(2, "0")}:00`;

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    let written = null;
    let chosen = null;     // the date of the tapped day; null: the first one
    const onClick = (e) => {
      const button = e.target.closest?.("button[data-date]");
      if (!button) return;
      chosen = Number(button.dataset.date);
      draw();
      body.querySelector(`button[data-date="${chosen}"]`)?.focus?.();
    };
    body.addEventListener("click", onClick);

    // Written only when it changed; a new reading must not take the keyboard's place away.
    function put(html) {
      if (html === written) return;
      const held = written === null ? null : body.getRootNode().activeElement?.dataset?.date;
      body.innerHTML = written = html;
      if (held) body.querySelector(`button[data-date="${held}"]`)?.focus?.();
    }

    const also = () => { const a = ctx.state(FORECAST).attrs; return [a.weather, a.source].filter(Boolean); };

    function draw() {
      const now = Date.now(), t = (k, v) => ctx.t(`card.forecast.${k}`, v), kwh = (v) => amount(ctx, v, 1);
      const all = byDay(ctx.state(FORECAST).attrs.hours, now), days = coming(all, now);
      if (!days.length) {
        put(`<div class="empty">${esc(t(ctx.state(FORECAST).there ? "none" : "missing"))}</div>`);
        return;
      }
      const day = days.find((d) => d.date === chosen) ?? days[0], best = Math.max(...days.map((d) => d.kwh));
      const near = (d) => { const n = nearDay(d.date, now); return n == null ? null : t(n ? "tomorrow" : "today"); };
      const weekday = (d, weekday) => formatDate(ctx.hass, new Date(d.date), { weekday });
      const name = (d) => near(d) ?? weekday(d, "long");
      const date = (d) => formatDate(ctx.hass, new Date(d.date), { day: "2-digit", month: "2-digit" });
      const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
      const attrs = ctx.state(FORECAST).attrs, hourly = attrs.weather ? ctx.state(attrs.weather).attrs.hourly : null;
      const skies = new Map(days.map((d) => [d, hourly ? skyOf(d, hourly) : null])), sky = skies.get(day);
      const light = (d) => { const s = skies.get(d); if (!s) return ""; const [a, b] = lightOf(s); return ` data-sky="${s.sky}" style="--glow:${themed(a)};--glow-2:${themed(b)}${a === b ? "" : ";--glow-2-k:22%"}"`; };
      const drawn = (s) => (s ? `<svg class="i" viewBox="0 0 24 24" role="img" aria-label="${esc(t(`sky.${s.sky}`))}">${SKY[s.sky]}</svg>` : "");
      const picture = (d) => drawn(skies.get(d)), byHour = hourly ? skiesOf(day, hourly) : [];
      const range = sunHours(days), peak = Number(ctx.state(FORECAST).attrs.peak_power) / 1000;
      // A full bar: what the panels can give in an hour, or without their power the best hour shown.
      const top = Math.max(peak > 0 ? peak : 0, ...days.flatMap((d) => d.hours));
      const past = (h) => nearDay(day.date, now) === 0 && h < new Date(now).getHours();
      const bars = range ? day.hours.map((v, h) => [h, v]).slice(range[0], range[1] + 1) : [];
      const share = (v) => (peak > 0 ? v / peak : null), sun = (v) => (peak > 0 ? `--sun:${themed(LEVELS[level(share(v))])};` : "");
      // An hour's kWh is its mean kW, so the axis is in kW: round steps, and dashed what the panels can give at most.
      const at = (kw, name, most) => `<i ${most ? "data-most" : ""} style="top:${((1 - kw / top) * 100).toFixed(1)}%"></i><span style="top:${((1 - kw / top) * 100).toFixed(1)}%">${esc(name)}</span>`;
      const steps = ticks(top).filter((x) => !(peak > 0) || Math.abs(x - peak) > top * 0.12), last = steps.at(-1);
      const lines = top > 0 ? `<div class="lines" aria-hidden="true">${steps.map((x) => at(x, `${amount(ctx, x, x % 1 ? 1 : 0)}${peak > 0 || x !== last ? "" : " kW"}`)).join("")}${peak > 0 ? at(peak, `${kwh(peak)} kW`, true) : ""}</div>` : "";
      // A day's bar is its best hour against the same power; without it the day against the best day.
      const part = (d) => Math.round((peak > 0 ? Math.min(1, share(Math.max(...d.hours))) : best > 0 ? d.kwh / best : 0) * 100);
      // The whole day's forecast, hours gone by included, beside what was counted.
      const today = all.find((d) => nearDay(d.date, now) === 0), made = ctx.state(MADE);
      const foot = today && made.there ? t("today_made", { made: made.available ? kwh(numberOf(made)) : "—", kwh: kwh(today.kwh) }) : "";
      // Who says so and since when, as under the weather.
      const read = Date.parse(ctx.hass.states[attrs.source]?.last_updated ?? "");
      const from = !attrs.provider ? "" : [attrs.provider, Number.isFinite(read) && formatDate(ctx.hass, new Date(read), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ");
      put(`<div class="fc" style="--sun:${COLOR.solar}"><div class="days">${days.map((d) => `<button type="button" data-date="${d.date}" aria-pressed="${d === day}"${light(d)}><span class="top"><span class="name"><i class="long">${esc(capital(name(d)))}</i><i class="short">${esc(capital(near(d) ?? weekday(d, "short")))}</i></span><span class="date">${esc(date(d))}</span>${picture(d)}</span>
          <span class="val"><span class="sum">${esc(kwh(d.kwh))}</span><span class="unit">kWh</span></span><span class="part"><i style="${sun(Math.max(...d.hours))}width:${part(d)}%"></i></span></button>`).join("")}</div>
        <div class="p" ${bars.some(([h]) => byHour[h]) ? "data-skies" : ""}><div class="ct"><b>${esc(capital(name(day)))}</b>${sky?.cloud == null ? "" : `<span>${esc(t("clouds", { cloud: Math.round(sky.cloud) }))}</span>`}</div>
          ${bars.length ? `<div class="plot">${lines}<div class="hours" role="img" aria-label="${esc(bars.map(([h, v]) => `${clock(h)} ${kwh(v)} kW${byHour[h] ? ` ${t(`sky.${byHour[h].sky}`)}` : ""}`).join(", "))}">${bars.map(([h, v], i) => `<div class="h" data-hour="${h}" ${i % 2 ? "data-odd" : ""} ${bars.length > 9 ? "data-dense" : ""} ${past(h) ? "data-past" : ""} title="${esc(`${clock(h)}: ${kwh(v)} kW${byHour[h] ? `, ${t(`sky.${byHour[h].sky}`)}` : ""}`)}"><div class="col"><b>${esc(kwh(v))}</b><i style="${sun(v)}height:calc((100% - var(--over)) * ${top > 0 ? (v / top).toFixed(4) : 0})"></i></div>${bars.some(([x]) => byHour[x]) ? drawn(byHour[h]) || "<i></i>" : ""}<span>${clock(h).slice(0, 2)}<small>:00</small></span></div>`).join("")}</div></div>` : ""}</div>
        <div class="foot"><span>${esc(foot)}</span>${from ? `<span>${esc(from)}</span>` : ""}</div></div>`);
    }
    draw();
    // Hours go by, and today becomes yesterday, without a new reading.
    const tick = setInterval(draw, 60e3);
    tick.unref?.();
    return { reads: also, update(c) { ctx = c; draw(); }, destroy() { clearInterval(tick); body.removeEventListener("click", onClick); body.remove(); } };
  },
};

define("energy-forecast-card", { reads: [FORECAST, MADE], content, size: 8, description: "The sun's energy to come: five days, one of them by hour, and today's forecast beside what was made" });
