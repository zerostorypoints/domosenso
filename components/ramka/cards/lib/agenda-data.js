// The calendar's data logic, shared by the classic agenda-card and the NG Calendar page: the
// calendar REST fetch for a window of days, the to-do lists, and which events touch a given day.
// Pure but for the two fetches, which take the hass they are given.

export const COLORS = ["#4fc3f7", "#aed581", "#ffb74d", "#ce93d8", "#f06292", "#80cbc4"];

const pad = (n) => String(n).padStart(2, "0");
export const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
// Calendar days, not 24 h steps: the day the clocks go back is 25 h long, and today + 6 x 24 h
// then lands on that Sunday twice (seen on staging, 2026-10-20, for Sunday 2026-10-25).
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// The configured entities (a string, or {entity, color}) as {entity, color}; a palette colour by position.
export const calendarsOf = (entities, palette = COLORS) =>
  (entities ?? []).map((e, i) => (typeof e === "string" ? { entity: e, color: palette[i % palette.length] } : { color: palette[i % palette.length], ...e }));

// The to-do entities of a config value: none, one, or a list.
export const todosOf = (todo) => (!todo ? [] : Array.isArray(todo) ? todo : [todo]);

// HA's event: start/end are {dateTime} or {date} (all-day, end exclusive).
export function parseEvent(ev, cal) {
  const allDay = !!(ev.start && ev.start.date);
  const start = new Date(allDay ? ev.start.date + "T00:00:00" : ev.start.dateTime);
  const end = new Date(allDay ? ev.end.date + "T00:00:00" : ev.end.dateTime);
  if (isNaN(start) || isNaN(end)) return null;
  return { summary: ev.summary || "", location: ev.location || "", start, end, allDay, color: cal.color, calendar: cal.entity };
}

// The events of the calendars from today (start of day) for `days` days, soonest first. A calendar
// that fails to answer is absent this round; the next refresh retries.
export async function fetchEvents(hass, calendars, days, now = new Date()) {
  const start = dayStart(now);
  const end = addDays(start, days);
  const q = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
  const all = [];
  for (const cal of calendars) {
    try {
      const events = await hass.callApi("GET", `calendars/${cal.entity}?${q}`);
      for (const ev of events) all.push(parseEvent(ev, cal));
    } catch (e) {
      // absent this round
    }
  }
  return all.filter(Boolean).sort((a, b) => a.start - b.start);
}

// The open items of the to-do lists, dated first (soonest first); undated keep the list's order.
export async function fetchTodoItems(hass, entities) {
  const items = [];
  for (const entity of entities) {
    try {
      const res = await hass.callWS({ type: "todo/item/list", entity_id: entity });
      for (const it of res.items || []) if (it.status !== "completed") items.push({ summary: it.summary, due: it.due ? new Date(it.due) : null });
    } catch (e) {
      // absent this round
    }
  }
  return items.sort((a, b) => (a.due ? a.due : Infinity) - (b.due ? b.due : Infinity));
}

// The events that touch a given day, each with its time label for that day.
export function eventsForDay(events, day) {
  const next = addDays(day, 1);
  const out = [];
  for (const ev of events || []) {
    if (ev.end <= day || ev.start >= next) continue;
    const wholeDay = ev.allDay || (ev.start <= day && ev.end >= next);
    let time = "";
    if (!wholeDay) {
      const from = ev.start > day ? hm(ev.start) : "";
      const to = ev.end < next ? hm(ev.end) : "";
      time = from && to ? `${from}–${to}` : from ? `${from} →` : `→ ${to}`;
    }
    out.push({ ...ev, wholeDay, time, sortKey: wholeDay ? -1 : Math.max(ev.start, day) });
  }
  return out.sort((a, b) => a.sortKey - b.sortKey);
}
