// The Calendar page (`calendar`), as the v13 Dashboard's Calendar: today large with its events (the
// one on now carries a chip, the ones past are dimmed) and, when the config names a to-do list, the
// open items under them; the next six days on the right. The data logic is the classic agenda-card's
// (cards/lib/agenda-data.js): the calendar REST endpoint per calendar, every five minutes and on a
// change of a calendar entity; the clock moves "now" every minute from the events it has.
//
// Registered only with calendar entities in the card config. The to-do list shows only with a
// `calendar.todo` entity (a string or a list) in it.
import { registerPage } from "../shell/pages.js";
import { esc } from "../widgets/base.js";
import { formatDate, weekdayShort } from "../../lib/i18n.js";
import { calendarsOf, todosOf, fetchEvents, fetchTodoItems, eventsForDay, dayStart, addDays, hm } from "../../lib/agenda-data.js";

const DAYS = 7;
const REFRESH_MS = 5 * 60 * 1000;
// Calendar colours are the series tokens, so a theme changes them; a colour the config gives stays.
const PALETTE = ["var(--s1)", "var(--s3)", "var(--s2)", "var(--out)"];

const CSS = `
.cal { display: grid; grid-template-columns: minmax(0, 1fr) 384px; gap: var(--gap); height: 100%; min-height: 0; }
.cal[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.cal-card { min-width: 0; min-height: 0; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); color: var(--text); font-family: var(--font); overflow: hidden; }
.cal-today { display: flex; flex-direction: column; padding: 22px 24px; }
.cal .ct { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.cal .ct b { font-size: var(--t-title); font-weight: 600; white-space: nowrap; }
.cal .ct > span { font-size: var(--t-sub); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.cal .legend { margin-left: auto; display: flex; gap: 14px; font-size: var(--t-sub); color: var(--muted); }
.cal .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; }
.cal .dd { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.03em; margin: 6px 0 14px; }
.cal .evs { min-height: 0; overflow: hidden; }
.tev { display: grid; grid-template-columns: 96px 4px minmax(0, 1fr); column-gap: 16px; padding: 14px 0; border-top: 1px solid var(--line); align-items: center; }
.tev .tm { font-size: var(--v-xs); font-weight: 300; font-variant-numeric: tabular-nums; }
.tev .tm small { display: block; font-size: var(--t-cap); color: var(--muted); }
.tev .cb { align-self: stretch; border-radius: 2px; }
.tev b { display: block; font-size: var(--t-sheet); font-weight: 500; overflow-wrap: anywhere; }
.tev span.where { display: block; font-size: var(--t-body); color: var(--muted); margin-top: 3px; }
.tev.past { opacity: .45; }
.tev .nowchip { font-size: var(--t-cap); font-weight: 500; color: var(--bg); background: var(--tungsten); border-radius: 999px; padding: 3px 9px; margin-left: 10px; vertical-align: 4px; }
.cal .none { font-size: var(--t-body); color: var(--faint); }
.cal-todo { margin-top: auto; padding-top: 14px; border-top: 1px solid var(--line); }
.cal-todo:empty { display: none; }
.cal-todo .ti { display: flex; align-items: center; gap: 10px; font-size: var(--t-body); margin-top: 8px; }
.cal-todo .ti span { color: var(--muted); }
.cal-todo .ti i { width: 18px; height: 18px; border-radius: 6px; border: 1.8px solid var(--muted); flex: none; }
.cal-week { display: flex; flex-direction: column; padding: 8px 20px; }
.wd { flex: 1; display: grid; grid-template-columns: 54px minmax(0, 1fr); column-gap: 12px; align-items: center; border-top: 1px solid var(--line); min-height: 0; }
.wd:first-child { border-top: 0; }
.wd .dn { font-size: var(--t-body); color: var(--muted); line-height: 1.1; }
.wd .dn b { display: block; font-size: var(--t-sheet); font-weight: 400; color: var(--text); }
.wd .es { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.wd .e { display: flex; align-items: center; gap: 8px; font-size: var(--t-body); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd .e i { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.wd .e em { font-style: normal; color: var(--muted); font-variant-numeric: tabular-nums; }
`;

const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : new Date());
const cfgOf = (ctx) => ctx.config?.calendar ?? {};
export const calendarsFor = (ctx) => calendarsOf(cfgOf(ctx).entities, PALETTE);

// The events and to-do items each config last fetched: the header's sentence reads them.
const DATA = new WeakMap();
const dataOf = (ctx) => DATA.get(ctx.config ?? {}) ?? { events: [], items: [] };

// "Dinner with friends until 22:00" while one is on; else the next of today; else nothing planned.
export function sentence(ctx) {
  const now = nowOf(ctx);
  const today = eventsForDay(dataOf(ctx).events, dayStart(now));
  const timed = today.filter((e) => !e.wholeDay);
  const cur = timed.find((e) => e.start <= now && now < e.end);
  if (cur) return ctx.t("ng.calendar.sentence_now", { event: cur.summary || ctx.t("card.agenda.untitled"), time: hm(cur.end) });
  const next = timed.find((e) => e.start > now);
  if (next) return ctx.t("ng.calendar.sentence_next", { event: next.summary || ctx.t("card.agenda.untitled"), time: hm(next.start) });
  const whole = today.find((e) => e.wholeDay);
  return whole ? ctx.t("ng.calendar.sentence_allday", { event: whole.summary || ctx.t("card.agenda.untitled") }) : ctx.t("ng.calendar.sentence_none");
}

function todayHtml(ctx, events, now) {
  const day = dayStart(now);
  const next = addDays(day, 1);
  const rows = eventsForDay(events, day);
  if (!rows.length) return `<div class="none">${esc(ctx.t("card.agenda.empty"))}</div>`;
  return rows.map((e) => {
    const from = e.start > day ? e.start : null, to = e.end < next ? e.end : null;
    const tm = e.wholeDay ? esc(ctx.t("card.agenda.allDay")) : `${from ? hm(from) : "→"}${to ? `<small>${hm(to)}</small>` : ""}`;
    const cls = !e.wholeDay && e.end <= now ? " past" : !e.wholeDay && e.start <= now && now < e.end ? " now" : "";
    const chip = cls === " now" ? `<span class="nowchip">${esc(ctx.t("ng.calendar.now"))}</span>` : "";
    return `<div class="tev${cls}"><span class="tm">${tm}</span><span class="cb" style="background:${esc(e.color)}"></span>` +
      `<div><b>${esc(e.summary || ctx.t("card.agenda.untitled"))}${chip}</b>${e.location ? `<span class="where">${esc(e.location)}</span>` : ""}</div></div>`;
  }).join("");
}

function weekHtml(ctx, events, now) {
  const today = dayStart(now);
  const out = [];
  for (let i = 1; i < DAYS; i++) {
    const day = addDays(today, i);
    const evs = eventsForDay(events, day);
    const name = weekdayShort(ctx.hass, day, (h, k) => ctx.t(k));
    const list = evs.length ? evs.map((e) => `<span class="e"><i style="background:${esc(e.color)}"></i><em>${esc(e.wholeDay ? ctx.t("card.agenda.allDay") : e.start > day ? hm(e.start) : "→")}</em>${esc(e.summary || ctx.t("card.agenda.untitled"))}</span>`).join("")
      : `<span class="none">${esc(ctx.t("ng.calendar.nothing"))}</span>`;
    out.push(`<div class="wd"><span class="dn">${esc(name)}<b>${day.getDate()}</b></span><div class="es">${list}</div></div>`);
  }
  return out.join("");
}

export const CALENDAR = {
  title: (ctx) => ctx.t("ng.rail.calendar"),
  sentence,
  available: (ctx) => calendarsFor(ctx).length > 0,
  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "cal";
    root.innerHTML = `<div class="cal-card cal-today"><div class="ct"><b></b><span class="legend"></span></div><div class="dd"></div><div class="evs"></div><div class="cal-todo"></div></div>
      <div class="cal-card cal-week"></div>`;
    host.append(style, root);
    const $ = (s) => root.querySelector(s);
    const config = ctx.config ?? {};
    let alive = true, last = "";

    function draw() {
      const now = nowOf(ctx);
      const { events, items } = dataOf(ctx);
      const cals = calendarsFor(ctx);
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      $(".ct b").textContent = ctx.t("card.agenda.today");
      $(".legend").innerHTML = cals.length > 1 ? cals.map((c) => `<span><i style="background:${esc(c.color)}"></i>${esc(ctx.state(c.entity).attrs.friendly_name ?? c.entity)}</span>`).join("") : "";
      $(".dd").textContent = formatDate(ctx.hass, now, { weekday: "long", day: "numeric", month: "long" });
      $(".evs").innerHTML = todayHtml(ctx, events, now);
      $(".cal-week").innerHTML = weekHtml(ctx, events, now);
      const todos = todosOf(cfgOf(ctx).todo);
      $(".cal-todo").innerHTML = !todos.length ? "" : `<div class="ct"><b>${esc(ctx.t("ng.calendar.todo"))}</b></div>` +
        (items.length ? items.map((it) => `<div class="ti"><i></i>${esc(it.summary)}${it.due ? `<span> · ${esc(formatDate(ctx.hass, it.due, { day: "numeric", month: "short" }))}</span>` : ""}</div>`).join("")
          : `<div class="ti none">${esc(ctx.t("card.agenda.nothingToDo"))}</div>`);
    }

    async function refresh() {
      const cals = calendarsFor(ctx);
      if (!ctx.hass || !cals.length) return;
      const events = await fetchEvents(ctx.hass, cals, DAYS, nowOf(ctx));
      const items = await fetchTodoItems(ctx.hass, todosOf(cfgOf(ctx).todo));
      if (!alive) return;
      DATA.set(config, { events, items });
      draw();
      // The header's sentence follows the events: a full render when it changed.
      const s = sentence(ctx);
      if (s !== last) { last = s; ctx.refresh?.(); }
    }

    const refreshTimer = setInterval(refresh, REFRESH_MS);
    const clock = setInterval(() => { draw(); }, 60000);
    draw();
    refresh();
    const entities = () => [...calendarsFor(ctx).map((c) => c.entity), ...todosOf(cfgOf(ctx).todo)];
    return {
      update(c) {
        const before = entities().map((id) => ctx.hass?.states?.[id]);
        ctx = c;
        draw();
        // A calendar or to-do entity that changed means a new event: fetch again.
        if (entities().some((id, i) => c.hass?.states?.[id] !== before[i])) refresh();
      },
      destroy() { alive = false; clearInterval(refreshTimer); clearInterval(clock); host.replaceChildren(); },
      get entities() { return entities(); },
    };
  },
};

registerPage("calendar", CALENDAR);
