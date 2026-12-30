// What the sun should give: five days, and the chosen one hour by hour. Beside today's forecast stands what the
// roof has given, so that anyone sees how far the forecast can be trusted. With the panels' `peak_power` a full
// bar is all they can give and the colour says the share too, the same on every day of the year. For a home whose energy inputs name
// `forecast`; the days after tomorrow come from its `later`.
//
// The switch over the tiles makes them weeks or months, and they go back in time by scrolling (SPEC-114): an outline is the
// forecast of the day's beginning, the fill what was made; a tapped bar says both.
//
// `weather` of the inputs adds each day's sky and says how much of it the clouds cover, `provider` names the source.
//
//   type: custom:energy-forecast-card
//   far: true     # across the room, where nobody touches it: without the switch
import { attach, esc, numberOf, themed } from "./lib/base.js";
import { define } from "./lib/context.js";
import { COLOR } from "./lib/data.js";
import { byDay, coming, FORECAST, LEVELS, level, lightOf, midnight, nearDay, SKY, skiesOf, skyOf, sunHours, ticks } from "./lib/forecast.js";
import { formatDate, weekdayShort } from "./lib/i18n.js";
import { amount } from "./lib/level.js";
import { byHour, compare, dayRecord, daysOf, FAILED, hourRecord, MADE, periodsOf, RETRY, TOLD, weekOf } from "./lib/solar-record.js";

const LEVEL = ["day", "week", "month"];

// Built as Air's page: tiles that begin at the left with a grey label, the chosen one outlined, over one chart card with
// its axis at the left. The type grows with the card, for a wall tablet is read from a few steps away.
const CSS = `
:host { padding: 0; overflow: visible; border-radius: 0; background: none; box-shadow: none;
  --f-cap: max(var(--t-sub), 1.7cqw); --f-sub: max(var(--t-body), 1.75cqw); --f-title: max(var(--t-title), 2.05cqw); --f-sum: max(var(--v-m), 5cqw); }
.fc { flex: 1; min-height: 0; display: grid; grid-template-rows: auto auto minmax(210px, 1fr) auto; gap: var(--gap); container-type: inline-size; font-variant-numeric: tabular-nums; }
.fc[data-far] { grid-template-rows: auto minmax(210px, 1fr) auto; }
.seg { justify-self: start; display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; }
.seg button { min-height: var(--energy-button, 38px); padding: 0 18px; border: 0; border-radius: 999px; background: none; color: var(--muted); font: inherit; font-size: var(--t-sub); cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--chip); color: var(--text); font-weight: 600; }
.seg button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
/* The tiles in sight share the width. The past lies to the left; a sliver of it shows that there is more. */
.days { display: grid; grid-auto-flow: column; --n: var(--wide); grid-auto-columns: calc((100% - (var(--n) - 1) * var(--gap)) / var(--n)); gap: var(--gap); overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
.days::-webkit-scrollbar { display: none; }
.days[data-more] { grid-auto-columns: calc((100% - 12px - var(--n) * var(--gap)) / var(--n)); -webkit-mask-image: linear-gradient(90deg, transparent, #000 12px); mask-image: linear-gradient(90deg, transparent, #000 12px); }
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
/* What was made stands in the outline of its forecast, or over it. */
.h .col .both { flex: none; position: relative; width: 100%; max-width: 64px; }
.h .col .both i { position: absolute; inset: auto 0 0; max-width: none; background: var(--full); border: 0; }
.h .col .both i[data-told] { background: none; border: 2px solid color-mix(in oklab, var(--full) 60%, var(--card-tone)); border-bottom: 0; }
.h[data-made] b { color: var(--text); }
/* A long number may lie on the next bar. */
.h .col > b { position: relative; z-index: 1; text-shadow: 0 0 2px var(--card-tone), 0 0 3px var(--card-tone), 0 0 4px var(--card-tone), 0 0 5px var(--card-tone); }
.h[data-tap] { cursor: pointer; } .h[data-on] { border-radius: 6px; background: var(--chip); }
.hours[data-many] { gap: 2px; } .hours[data-many] .h b { font-weight: 400; }
.key { display: flex; gap: 18px; margin-top: 8px; font-size: var(--f-cap); color: var(--muted); } .key span { display: flex; align-items: center; gap: 7px; }
.key i { width: 12px; height: 10px; border-radius: 2px; background: var(--full); } .key i[data-told] { background: none; border: 2px solid color-mix(in oklab, var(--full) 60%, var(--card-tone)); }
.key button { display: flex; align-items: center; gap: 7px; min-height: 44px; margin: -12px 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.key svg { width: 1em; height: 1em; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.zoom { flex: none; margin: -10px -8px -10px auto; width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 999px; background: none; color: var(--muted); cursor: pointer; align-self: center; }
.zoom[aria-pressed="true"] { background: var(--chip); color: var(--text); }
.zoom svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
:is(.key button, .zoom):focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 20px; font-size: var(--f-sub); color: var(--muted); }
.empty { font-size: var(--t-body); color: var(--muted); padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
/* The longest weekday, the Polish Monday, does not fit a fifth of an upright tablet, which has height to spare instead. */
/* A week over the end of a month has long dates: always under its number. */
.days[data-level="week"] .top { display: grid; grid-template-columns: minmax(0, 1fr); row-gap: 0; } .days[data-level="week"] :is(.name, .date) { grid-area: auto; white-space: nowrap; }
@container (max-width: 1240px) { .name .long { display: none; } .name .short { display: inline; } .days button { padding-inline: 14px; } }
@container (max-width: 1000px) { .top { display: grid; grid-template-columns: minmax(0, 1fr) auto; row-gap: 0; } .name { grid-area: 1 / 1 / 2 / 3; } .date { grid-area: 2 / 1; } }
@container (max-width: 1000px) { .hours[data-many] .h b { display: none; } }
@container (max-width: 860px) { .fc > * { --f-cap: max(var(--t-sub), 2.1cqw); --f-sub: max(var(--t-body), 2.4cqw); --f-title: max(var(--t-title), 2.7cqw); --f-sum: max(var(--v-s), 5.6cqw); } .unit { width: 100%; } }
@container (max-width: 640px) {
  .fc > * { --f-sum: var(--v-xs); --f-sub: var(--t-sub); --f-cap: var(--t-cap); }
  .p .ct span + span { display: none; }
  .seg { justify-self: stretch; } .seg button { flex: 1; min-height: 44px; padding: 0 6px; }
  .days { --gap: 8px; } .days { --n: var(--narrow); } .days button { padding: 10px 8px; } .plot { --axis: 3.7em; } .date { display: none; } [data-gone] .date { display: block; font-size: var(--t-cap); white-space: nowrap; min-height: 1.6em; } .days svg.i { grid-area: 2 / 1; margin: 0; }
  .h small { display: none; } .hours { gap: 3px; } .h[data-dense][data-odd] :is(span, b, svg) { visibility: hidden; }
}`;

const NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const GLASS = (on) => `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M7.5 10.5h6${on ? "" : "M10.5 7.5v6"}"/></svg>`;
const clock = (h) => `${String(h % 24).padStart(2, "0")}:00`;

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    let written = null;
    let chosen = null;     // the date of the tapped tile; null: the first day to come, the running week or month
    let shownLevel = "day";
    let tapped = null;     // the bar whose numbers are read: an hour, or a date
    let fromEnd = 0;       // how many tiles lie to the right of those in sight: the past may grow on the left
    let past_ = [], read_ = { date: null, rows: [] };
    let gone = false, again = null;
    let close = false;     // a day over the full height, not against what the panels can give
    const strip = () => body.querySelector(".days");
    const step = (el) => { const tile = el.firstElementChild; return tile ? tile.offsetWidth + (parseFloat(getComputedStyle(el).columnGap) || 0) : 0; };
    function place() {
      const el = strip();
      if (!el) return;
      el.scrollLeft = el.scrollWidth - el.clientWidth - fromEnd * step(el);
    }
    const onScroll = (e) => {
      const el = e.target;
      if (el !== strip() || !step(el)) return;
      fromEnd = Math.max(0, (el.scrollWidth - el.clientWidth - el.scrollLeft) / step(el));
    };
    body.addEventListener("scroll", onScroll, true);
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    sized?.observe(body);
    // The statistics arrive after the first drawing; what was read stays while they are asked again.
    const retry = () => { again ??= setTimeout(() => { again = null; if (!gone) draw(); }, RETRY); again.unref?.(); };
    function record(now, date) {
      dayRecord(ctx.hass, now).then((rows) => { if (rows === FAILED && !gone) return retry(); if (gone || rows === past_ || (!rows.length && past_.length)) return; past_ = rows; draw(); });
      if (date == null) return [];
      hourRecord(ctx.hass, date, now).then((rows) => {
        if (rows === FAILED && !gone) return retry();
        if (gone || (read_.date === date && (rows === read_.rows || !rows.length))) return;
        if (!rows.length && read_.date !== date) return;
        read_ = { date, rows }; draw();
      });
      return read_.date === date ? read_.rows : [];
    }
    const onClick = (e) => {
      const to = e.target.closest?.("button[data-level]");
      if (to) {
        shownLevel = to.dataset.level; chosen = tapped = null; fromEnd = 0;
        draw(); place();
        body.querySelector(`button[data-level="${shownLevel}"]`)?.focus?.();
        return;
      }
      if (e.target.closest?.("button[data-zoom]")) { close = !close; draw(); body.querySelector("button[data-zoom]")?.focus?.(); return; }
      const open = e.target.closest?.("button[data-open]");
      if (open) { host.dispatchEvent(Object.assign(new Event("hass-more-info", { bubbles: true, composed: true }), { detail: { entityId: open.dataset.open } })); return; }
      const bar = e.target.closest?.(".h[data-tap]");
      if (bar) { const at = Number(bar.dataset.tap); tapped = tapped === at ? null : at; draw(); return; }
      const button = e.target.closest?.("button[data-date]");
      if (!button) return;
      chosen = Number(button.dataset.date); tapped = null;
      draw();
      body.querySelector(`button[data-date="${chosen}"]`)?.focus?.();
    };
    body.addEventListener("click", onClick);

    // Written only when it changed; a new reading must not take the keyboard's place away.
    function put(html) {
      if (html === written) return;
      const at = written === null ? null : body.getRootNode().activeElement?.dataset, name = at && ["date", "level", "zoom", "open"].find((k) => k in at);
      const held = name && `button[data-${name}="${at[name]}"]`;
      body.innerHTML = written = html;
      place();
      if (held) body.querySelector(held)?.focus?.({ preventScroll: true });
    }

    const also = () => { const a = ctx.state(FORECAST).attrs; return [a.weather, a.source].filter(Boolean); };

    function draw() {
      const now = Date.now(), today = midnight(now), t = (k, v) => ctx.t(`card.forecast.${k}`, v), kwh = (v) => amount(ctx, v, 1);
      const attrs = ctx.state(FORECAST).attrs, all = byDay(attrs.hours, now), next = coming(all, now), made = ctx.state(MADE);
      const kept = byDay(ctx.state(TOLD).attrs.hours, now).find((d) => d.date === today);      // today's forecast as the day began
      const days = daysOf(past_, all, now, { made: numberOf(made), told: kept?.kwh });
      // Without a forecast there is still the past, if the statistics have one.
      if (!next.length && !(ctx.state(FORECAST).there && past_.some((r) => r.made != null))) {
        record(now);
        put(`<div class="empty">${esc(t(ctx.state(FORECAST).there ? "none" : "missing"))}</div>`);
        return;
      }
      const fmt = (d, options) => formatDate(ctx.hass, new Date(d), options), capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
      const dayMonth = { day: "2-digit", month: "2-digit" };
      // "-2.3 kWh (-61 %)", and "1.4 of 3.7 kWh".
      const signed = (v, digits) => { const n = amount(ctx, Math.abs(v), digits); return Number(Math.abs(v).toFixed(digits)) === 0 ? n : `${v < 0 ? "−" : "+"}${n}`; };
      const apart = (c) => `${signed(c.made - c.told, 1)} kWh (${signed((c.made / c.told - 1) * 100, 0)} %)`;
      const of = (c) => t("of", { made: kwh(c.made), kwh: kwh(c.told) });
      if (!made.there) shownLevel = "day";      // nothing counts the sun: no past, no weeks
      const parts = (shownLevel === "day" ? drawDay : drawPeriod)();
      const { tiles, title, notes, bars, key, foot, from, plot, zoom } = parts;
      // What a bar is made of; a tap opens Home Assistant's own chart of it, where one can zoom freely.
      const legend = (id, name, mark) => (ctx.config?.far || !ctx.state(id).there ? `<span>${mark}${esc(name)}</span>` : `<button type="button" data-open="${id}">${mark}${esc(name)}${NEXT}</button>`);
      const seg = ctx.config?.far || !made.there ? "" : `<div class="seg" role="group">${LEVEL.map((l) => `<button type="button" data-level="${l}" aria-pressed="${l === shownLevel}">${esc(t(`level.${l}`))}</button>`).join("")}</div>`;
      put(`<div class="fc" ${ctx.config?.far ? "data-far" : ""} style="--sun:${COLOR.solar};--full:${COLOR.solar}">${seg}<div class="days" data-strip data-level="${shownLevel}" ${tiles.length > 5 ? "data-more" : ""} style="--wide:${Math.max(1, Math.min(5, tiles.length))};--narrow:${Math.max(1, Math.min({ day: 5, week: 3, month: 4 }[shownLevel], tiles.length))}">${tiles.join("")}</div>
        <div class="p" ${plot}><div class="ct"><b>${esc(title)}</b>${notes.filter(Boolean).map((n) => `<span>${esc(n)}</span>`).join("")}${zoom && !ctx.config?.far ? `<button type="button" class="zoom" data-zoom aria-pressed="${close}" aria-label="${esc(t("zoom"))}">${GLASS(close)}</button>` : ""}</div>
          ${bars}${key ? `<div class="key">${legend(MADE, t("made"), "<i></i>")}${legend(TOLD, t("told"), "<i data-told></i>")}</div>` : ""}</div>
        <div class="foot"><span>${esc(foot)}</span>${from ? `<span>${esc(from)}</span>` : ""}</div></div>`);

      // The lines and the bars. A bar: {tap, label, name, made, told, ahead, past, sky, sun, dense}; `top` is the full height.
      function chart(list, top, lines, { many = false, skies = false, digits = 1 } = {}) {
        const kwh = (v) => amount(ctx, v, digits), of = (c) => t("of", { made: kwh(c.made), kwh: kwh(c.told) });
        const size = (v) => `calc((100% - var(--over)) * ${top > 0 ? (v / top).toFixed(4) : 0})`, share = (v, high) => (high > 0 ? ((v / high) * 100).toFixed(2) : 0);
        const said = (b) => [b.made != null && b.told != null ? `${of(b)}, ${signed(b.made - b.told, digits)}` : b.made != null ? `${kwh(b.made)} kWh` : b.ahead != null ? `${kwh(b.ahead)} ${b.unit}` : "—", b.sky && t(`sky.${b.sky.sky}`)].filter(Boolean).join(", ");
        const column = (b) => {
          if (b.made == null) return b.ahead == null ? "" : `<b>${esc(kwh(b.ahead))}</b><i style="${b.sun}height:${size(b.ahead)}"></i>`;
          const high = Math.max(b.made, b.told ?? 0);
          return `<b>${esc(kwh(b.made))}</b><div class="both" style="height:${size(high)}">${b.told == null ? "" : `<i data-told style="height:${share(b.told, high)}%"></i>`}<i style="height:${share(b.made, high)}%"></i></div>`;
        };
        const html = `<div class="plot">${lines}<div class="hours" ${many ? "data-many" : ""} role="img" aria-label="${esc(list.map((b) => `${b.name} ${said(b)}`).join("; "))}">${list.map((b, i) => `<div class="h" ${b.hour == null ? "" : `data-hour="${b.hour}"`} ${b.made == null && b.ahead == null ? "" : `data-tap="${b.tap}"`} ${b.tap === tapped ? "data-on" : ""} ${i % 2 ? "data-odd" : ""} ${b.dense ? "data-dense" : ""} ${b.made != null ? "data-made" : b.past ? "data-past" : ""} title="${esc(`${b.name}: ${said(b)}`)}"><div class="col">${column(b)}</div>${skies ? drawn(b.sky) || "<i></i>" : ""}<span>${b.label}</span></div>`).join("")}</div></div>`;
        const on = list.find((b) => b.tap === tapped && (b.made != null || b.ahead != null));
        return { html: html, read: on ? `${on.name}: ${said(on)}` : null };
      }
      function drawn(s) { return s ? `<svg class="i" viewBox="0 0 24 24" role="img" aria-label="${esc(t(`sky.${s.sky}`))}">${SKY[s.sky]}</svg>` : ""; }
      function line(kw, top, name, most) { const at = ((1 - kw / top) * 100).toFixed(1); return `<i ${most ? "data-most" : ""} style="top:${at}%"></i><span style="top:${at}%">${esc(name)}</span>`; }
      function tile({ date, on, gone: past, light = "", long, short, when, picture = "", sum, unit, part }) {
        return `<button type="button" data-date="${date}" aria-pressed="${on}" ${past ? "data-gone" : ""}${light}><span class="top"><span class="name"><i class="long">${esc(capital(long))}</i><i class="short">${esc(capital(short))}</i></span><span class="date">${esc(when)}</span>${picture}</span>
          <span class="val"><span class="sum">${esc(sum)}</span><span class="unit">${esc(unit)}</span></span>${part == null ? "" : `<span class="part"><i style="${part}"></i></span>`}</button>`;
      }

      function drawDay() {
        const first = next[0]?.date ?? Infinity, past = days.filter((d) => d.date < first && d.made != null), shown = [...past, ...next];
        const day = shown.find((d) => d.date === chosen) ?? next[0] ?? past.at(-1), best = Math.max(0, ...next.map((d) => d.kwh));
        const near = (d) => { const n = nearDay(d.date, now); return n == null ? (d.date === midnight(now, -1) ? t("yesterday") : null) : t(n ? "tomorrow" : "today"); };
        const name = (d) => near(d) ?? fmt(d.date, { weekday: "long" });
        const hourly = attrs.weather ? ctx.state(attrs.weather).attrs.hourly : null;
        const given = all.find((d) => d.date === day.date);      // the newest forecast of its hours, for today and later
        const skies = new Map(next.map((d) => [d, hourly ? skyOf(d, hourly) : null])), sky = given && hourly ? skyOf(given, hourly) : null;
        const light = (d) => { const s = skies.get(d); if (!s) return ""; const [a, b] = lightOf(s); return ` data-sky="${s.sky}" style="--glow:${themed(a)};--glow-2:${themed(b)}${a === b ? "" : ";--glow-2-k:22%"}"`; };
        const skyAt = given && hourly ? skiesOf(given, hourly) : [];
        // The hours that ended. Today's forecast of the morning is in the sensor, an older day's in the statistics.
        const rows = byHour(record(now, day.date <= today ? day.date : null)), hour = new Date(now).getHours();
        const ended = (h) => day.date < today || (day.date === today && h < hour);
        const cells = rows.map((r, h) => {
          const made = ended(h) ? r.made : null, told = day.date === today ? kept?.hours[h] ?? null : day.told != null ? r.told : null;
          return { made, told: made == null ? null : told, ahead: given ? given.hours[h] : null };
        });
        const lit = cells.map((c, h) => ((c.made ?? 0) > 0.049 || (c.told ?? 0) > 0 ? h : null)).filter((h) => h != null), range = sunHours(next);
        const span = [range?.[0], lit[0]].filter((h) => h != null), till = [range?.[1], lit.at(-1)].filter((h) => h != null);
        const seen = span.length ? cells.map((c, h) => ({ ...c, h })).slice(Math.min(...span), Math.max(...till) + 1) : [];
        const peak = Number(attrs.peak_power) / 1000, share = (v) => v / peak;
        // A full bar: what the panels can give in an hour, or without their power the best hour shown.
        const own = Math.max(0, ...cells.flatMap((c) => [c.made ?? 0, c.told ?? 0, c.ahead ?? 0]));
        const canZoom = peak > 0 && own > 0 && own < peak * 0.7, enlarged = canZoom && close;
        const top = enlarged ? own : Math.max(peak > 0 ? peak : 0, ...next.flatMap((d) => d.hours), own), limit = peak > 0 && !enlarged;
        const sun = (v) => (peak > 0 ? `--sun:${themed(LEVELS[level(share(v))])};` : "");
        // An hour's kWh is its mean kW, so the axis is in kW: round steps, and dashed what the panels can give at most.
        const steps = ticks(top).filter((x) => !limit || Math.abs(x - peak) > top * 0.12), last = steps.at(-1), fine = steps.some((x) => Math.abs(x * 10 - Math.round(x * 10)) > 1e-6) ? 2 : steps.some((x) => x % 1) && enlarged ? 1 : 0;
        const lines = top > 0 ? `<div class="lines" aria-hidden="true">${steps.map((x) => line(x, top, `${amount(ctx, x, fine || (x % 1 ? 1 : 0))}${limit || x !== last ? "" : " kW"}`)).join("")}${limit ? line(peak, top, `${kwh(peak)} kW`, true) : ""}</div>` : "";
        const hasSkies = seen.some((c) => skyAt[c.h]);
        const drawnBars = seen.length ? chart(seen.map((c) => ({ ...c, tap: c.h, hour: c.h, name: clock(c.h), label: `${clock(c.h).slice(0, 2)}<small>:00</small>`, unit: "kW", past: ended(c.h), sky: skyAt[c.h], sun: c.ahead == null ? "" : sun(c.ahead), dense: seen.length > 9 })), top, lines, { skies: hasSkies, digits: enlarged ? 2 : 1 }) : { html: "", read: null };
        // A day's bar is its best hour against the same power; without it the day against the best day. The past has no hours at hand.
        const part = (d) => Math.round((peak > 0 ? Math.min(1, share(Math.max(...d.hours))) : best > 0 ? d.kwh / best : 0) * 100);
        const sofar = day.date === today && next[0]?.date === today ? compare(cells) : null;
        const whole = day.made != null && day.told != null ? { made: day.made, told: day.told } : null;
        const until = sofar ? cells.findLastIndex((c) => c.made != null && c.told != null) + 1 : 0;
        // The whole day's forecast, hours gone by included, beside what was counted.
        const todays = all.find((d) => d.date === today);
        const foot = whole ? of(whole) : day.made != null && day.date !== today ? `${kwh(day.made)} kWh` : todays && made.there ? t("today_made", { made: made.available ? kwh(numberOf(made)) : "—", kwh: kwh(todays.kwh) }) : "";
        // Who says so and since when, as under the weather.
        const read = Date.parse(ctx.hass.states[attrs.source]?.last_updated ?? "");
        const from = whole ? t("told_at", { date: fmt(day.date, dayMonth) }) : day.made != null || !attrs.provider ? "" : [attrs.provider, Number.isFinite(read) && fmt(read, { ...dayMonth, hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ");
        return {
          tiles: shown.map((d) => (d.hours
            ? tile({ date: d.date, on: d === day, light: light(d), long: name(d), short: near(d) ?? fmt(d.date, { weekday: "short" }), when: fmt(d.date, dayMonth), picture: drawn(skies.get(d)), sum: kwh(d.kwh), unit: "kWh", part: `${sun(Math.max(...d.hours))}width:${part(d)}%` })
            : tile({ date: d.date, on: d === day, gone: true, long: name(d), short: d.date < today ? fmt(d.date, { weekday: "short" }) : name(d), when: fmt(d.date, dayMonth), sum: kwh(d.made), unit: d.told == null ? "kWh" : t("of_only", { kwh: kwh(d.told) }) }))),
          title: capital(name(day)), bars: drawnBars.html, plot: hasSkies ? "data-skies" : "", key: seen.some((c) => c.made != null), foot, from, zoom: canZoom,
          notes: drawnBars.read ? [drawnBars.read] : whole ? [apart(whole)] : [sofar && t("until", { time: clock(until), of: of(sofar) }), sky?.cloud != null && t("clouds", { cloud: Math.round(sky.cloud) })],
        };
      }

      function drawPeriod() {
        record(now);
        const list = periodsOf(shownLevel, days, now), it = list.find((p) => p.date === chosen) ?? list.at(-1), best = Math.max(0, ...list.map((p) => p.kwh));
        const week = shownLevel === "week";
        const range = (p) => { const [a, b] = [new Date(p.date), new Date(p.last)]; const day = { day: "numeric", month: "2-digit" }; return `${a.getMonth() === b.getMonth() ? a.getDate() : fmt(a, day)}–${fmt(b, day)}`; };
        const digits = (v) => (v < 99.95 ? 1 : 0), top = Math.max(0, ...it.days.flatMap((d) => [d.made ?? 0, d.told ?? 0, d.ahead ?? 0]));
        const steps = ticks(top);
        const lines = top > 0 ? `<div class="lines" aria-hidden="true">${steps.map((x, i) => line(x, top, `${amount(ctx, x, x % 1 ? 1 : 0)}${i === steps.length - 1 ? " kWh" : ""}`)).join("")}</div>` : "";
        const label = (d) => { const n = new Date(d.date).getDate(); return week ? `${esc(weekdayShort(ctx.hass, new Date(d.date), (_, k) => ctx.t(k)))} ${n}` : n === 1 || n % 5 === 0 ? n : "&nbsp;"; };
        const { html, read } = top > 0 ? chart(it.days.map((d) => ({ ...d, tap: d.date, name: fmt(d.date, { weekday: "short", ...dayMonth }), label: label(d), unit: "kWh", sun: `--sun:${themed(LEVELS[1])};` })), top, lines, { many: !week }) : { html: "", read: null };
        const c = compare(it.days), sum = `${it.known ? amount(ctx, it.kwh, 1) : "—"} kWh`;
        return {
          tiles: list.map((p) => {
            const n = weekOf(p.date).number, year = fmt(p.date, { year: "numeric" });
            return tile({ date: p.date, on: p === it, gone: true, long: week ? t("week", { n }) : fmt(p.date, { month: "long" }), short: week ? t("week_short", { n }) : fmt(p.date, { month: "short" }), when: week ? range(p) : year,
              sum: p.known ? amount(ctx, p.kwh, digits(p.kwh)) : "—", unit: p.kind ? t(p.kind) : "kWh", part: `width:${best > 0 ? Math.round((p.kwh / best) * 100) : 0}%` });
          }),
          title: capital(week ? t("week", { n: weekOf(it.date).number }) : fmt(it.date, { month: "long", year: "numeric" })),
          notes: read ? [read] : [week && range(it), it.kind ? `${sum} ${t(it.kind)}` : sum],
          bars: html, plot: "", key: it.days.some((d) => d.made != null),
          foot: !c ? "" : c.whole ? of(c) : c.since ? t("since", { date: fmt(c.first.date, dayMonth), of: of(c) }) : t("some_days", { n: c.count, all: c.of, of: of(c) }), from: c ? apart(c) : "",
        };
      }
    }
    draw();
    // Hours go by, and today becomes yesterday, without a new reading.
    const tick = setInterval(draw, 60e3);
    tick.unref?.();
    return { reads: also, update(c) { ctx = c; draw(); }, destroy() { gone = true; clearInterval(tick); clearTimeout(again); sized?.disconnect(); body.removeEventListener("scroll", onScroll, true); body.removeEventListener("click", onClick); body.remove(); } };
  },
};

define("energy-forecast-card", { reads: [FORECAST, MADE, TOLD], content, size: 8, description: "The sun's energy to come and gone by: days by hour, weeks and months by day, what was made beside its forecast" });
