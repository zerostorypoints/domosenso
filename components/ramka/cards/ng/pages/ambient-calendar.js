// Ambient's Calendar screen (`ambient-calendar`, the rotation's `calendar`): built to be read from
// across the room. Today's next events large, at most three (the time, or "now" for the one on, and
// the title), then one line for tomorrow ("Tomorrow: 09:00 Dentist, 18:00 Football"). With nothing
// left today: a large "Nothing planned today" (or "Nothing more today") and the next event's day.
// The data is the Calendar page's (cards/lib/agenda-data.js), fetched every five minutes and on a
// change of a calendar entity; a tap opens the Calendar page.
import { registerPage } from "../shell/pages.js";
import { esc } from "../widgets/base.js";
import { formatDate } from "../../lib/i18n.js";
import { fetchEvents, eventsForDay, dayStart, addDays, hm } from "../../lib/agenda-data.js";
import { calendarsFor } from "./calendar.js";

export const MAX_EVENTS = 3;
// Far enough ahead to name the next event's day when today and tomorrow are empty.
const DAYS = 14;
const REFRESH_MS = 5 * 60 * 1000;

const CSS = `
.acal { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 18px; padding: 26px 30px; overflow: hidden; cursor: pointer;
  border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); color: var(--text); font-family: var(--font); }
.acal-evs { display: flex; flex-direction: column; gap: 6px; min-height: 0; flex: 1 1 auto; justify-content: center; }
.acal-ev { display: grid; grid-template-columns: auto 6px minmax(0, 1fr); column-gap: 22px; align-items: center; padding: 12px 0; border-top: 1px solid var(--line); }
.acal-ev:first-child { border-top: 0; }
.acal-ev .tm { font-size: var(--t-scr-time); font-weight: 300; font-variant-numeric: tabular-nums; color: var(--muted); white-space: nowrap; min-width: 3.2em; }
.acal-ev.now .tm { color: var(--tungsten); font-weight: 500; }
.acal-ev .cb { align-self: stretch; border-radius: 3px; }
.acal-ev b { font-size: var(--t-scr-event); font-weight: 500; letter-spacing: -0.02em; line-height: 1.15; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: break-word; }
.acal-none { font-size: var(--t-scr-big); font-weight: 300; letter-spacing: -0.03em; line-height: 1.1; margin: auto 0 0; }
.acal-next { font-size: var(--t-scr-line); line-height: 1.3; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: none; }
.acal-none + .acal-next { margin-bottom: auto; }
`;

const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : new Date());
const untitled = (ctx, e) => e.summary || ctx.t("card.agenda.untitled");
const at = (ctx, e, day) => (e.wholeDay ? ctx.t("ng.ambient.cal_all_day") : e.start > day ? hm(e.start) : "→");

// The events each config last fetched.
const DATA = new WeakMap();

function html(ctx, events, now) {
  const today = dayStart(now), tomorrow = addDays(today, 1);
  const all = eventsForDay(events, today);
  const left = all.filter((e) => e.wholeDay || e.end > now).slice(0, MAX_EVENTS);
  const rows = left.map((e) => {
    const on = !e.wholeDay && e.start <= now && now < e.end;
    const tm = on ? ctx.t("ng.calendar.now") : at(ctx, e, today);
    return `<div class="acal-ev${on ? " now" : ""}"><span class="tm">${esc(tm)}</span><span class="cb" style="background:${esc(e.color)}"></span><b>${esc(untitled(ctx, e))}</b></div>`;
  }).join("");
  const next = eventsForDay(events, tomorrow);
  let line;
  if (next.length) line = ctx.t("ng.ambient.cal_tomorrow", { events: next.map((e) => `${at(ctx, e, tomorrow)} ${untitled(ctx, e)}`).join(", ") });
  else if (left.length) line = ctx.t("ng.ambient.cal_tomorrow_none");
  else {
    const later = events.filter((e) => e.start >= addDays(today, 2)).sort((a, b) => a.start - b.start)[0];
    line = later
      ? ctx.t("ng.ambient.cal_next", { day: formatDate(ctx.hass, later.start, { weekday: "long", day: "numeric", month: "long" }), event: `${at(ctx, later, dayStart(later.start))} ${untitled(ctx, later)}` })
      : ctx.t("ng.ambient.cal_tomorrow_none");
  }
  const none = all.length ? ctx.t("ng.ambient.cal_no_more") : ctx.t("ng.calendar.sentence_none");
  return `${left.length ? `<div class="acal-evs">${rows}</div>` : `<div class="acal-none">${esc(none)}</div>`}<div class="acal-next">${esc(line)}</div>`;
}

export const AMBIENT_CALENDAR = {
  available: (ctx) => calendarsFor(ctx).length > 0,
  title: (ctx) => ctx.t("ng.rail.calendar"),
  sentence: (ctx) => formatDate(ctx.hass, nowOf(ctx), { weekday: "long", day: "numeric", month: "long" }),
  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "acal";
    root.dataset.go = "calendar";
    host.append(style, root);
    const config = ctx.config ?? {};
    let alive = true;

    const draw = () => { root.innerHTML = html(ctx, DATA.get(config) ?? [], nowOf(ctx)); };
    async function refresh() {
      const cals = calendarsFor(ctx);
      if (!ctx.hass || !cals.length || typeof ctx.hass.callApi !== "function") return;
      const events = await fetchEvents(ctx.hass, cals, DAYS, nowOf(ctx));
      if (!alive) return;
      DATA.set(config, events);
      draw();
    }

    const refreshTimer = setInterval(refresh, REFRESH_MS);
    const clock = setInterval(draw, 60000);
    draw();
    refresh();
    const entities = () => calendarsFor(ctx).map((c) => c.entity);
    return {
      update(c) {
        const before = entities().map((id) => ctx.hass?.states?.[id]);
        ctx = c;
        draw();
        if (entities().some((id, i) => c.hass?.states?.[id] !== before[i])) refresh();
      },
      destroy() { alive = false; clearInterval(refreshTimer); clearInterval(clock); host.replaceChildren(); },
      get entities() { return entities(); },
    };
  },
};

registerPage("ambient-calendar", AMBIENT_CALENDAR);
