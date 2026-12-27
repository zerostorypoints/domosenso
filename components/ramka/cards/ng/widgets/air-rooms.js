// The Air page's rooms: CO₂ in every room with a sensor, in Home's order (the config's `rooms`),
// never sorted by value, so a place means one thing. Each row a name, its word (how long it has been
// high, from the hourly means) and the value; a value above the high limit is coral. A tap on a row
// shows that room's CO₂ in the tiles and the chart. Under the rows the footnote: the limits of the
// reading on the chart, the latest trend event with what it did, the air quality score.
//
//   opts: { src, room: () => id, onSelect(id), rows: () => hourly rows (history.js) or null,
//           note: () => string, now?: () => Date }
import { attach, esc, header, value, numberOf } from "./base.js";
import { limitsFor, levelOf, shown, highSince, entitiesOf } from "./air-data.js";
import { contact, ventilation } from "./ventilation.js";
import { HOUR } from "./history.js";

const CSS = `
.ct { flex-wrap: wrap; row-gap: 2px; }
.ct span[data-note] { white-space: normal; }
.rows { margin-top: 8px; display: flex; flex-direction: column; min-height: 0; overflow: auto; }
.aroom[hidden] { display: none; }
.aroom { display: flex; align-items: center; gap: 12px; padding: 13px 0; border: 0; border-top: 1px solid var(--line); background: none;
  color: var(--text); font: inherit; font-size: var(--t-body); text-align: left; cursor: pointer; width: 100%; -webkit-tap-highlight-color: transparent; }
.aroom .nm { min-width: 0; }
.aroom .nm { overflow: hidden; text-overflow: ellipsis; }
.aroom .sub { display: block; font-size: var(--t-cap); font-weight: 400; color: var(--muted); }
.aroom .sc { margin-left: auto; font-size: var(--v-xs); font-weight: 300; font-variant-numeric: tabular-nums; flex: none; }
.aroom[aria-pressed="true"] .nm { font-weight: 600; }
.aroom.high .sc, .aroom.high .sub { color: var(--alert); }
.vent { margin-top: auto; border-top: 1px solid var(--line); padding: 12px 0; font-size: var(--t-ctl); line-height: 1.45; color: var(--muted); }
.vent strong { display: block; font-weight: 600; color: var(--text); }
.vent:not([hidden]) + .note { margin-top: 0; }
.note { margin: 0; margin-top: auto; padding-top: 14px; border-top: 1px solid var(--line); font-size: var(--t-ctl); line-height: 1.45; color: var(--muted); }
.note:empty { display: none; }
:host([data-form="phone"]) .rows { overflow: visible; }
:host([data-form="phone"]) .aroom .nm { overflow-wrap: anywhere; }
`;

// "for an hour", "for 3 hours": the plural form of the language, from its own keys.
export function forHours(ctx, hours) {
  const cat = new Intl.PluralRules(ctx.lang).select(hours);
  const key = `ng.air.for_hours.${cat}`;
  const text = ctx.t(key, { count: hours });
  return text === key ? ctx.t("ng.air.for_hours.other", { count: hours }) : text;
}

// Whole hours a room's CO₂ has been above the high limit (0 below an hour or without history).
export function hoursHigh(rows, entity, high, nowMs, fromMs) {
  if (fromMs == null) return 0;
  const since = highSince(rows?.[entity]?.filter(r => r.t >= fromMs), high);
  return since == null || nowMs - rows[entity].at(-1).t >= 2 * HOUR ? 0 : Math.floor((nowMs - since) / HOUR);
}

export function roomWord(ctx, level, hours) {
  if (level === "high") return hours >= 1 ? ctx.t("ng.air.room_high_for", { duration: forHours(ctx, hours) }) : ctx.t("ng.ambient.air_high");
  return level ? ctx.t(level === "good" ? "ng.ambient.air_good" : "ng.ambient.air_raised") : "";
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const src = opts.src;
  const now = () => opts.now?.() ?? new Date();
  const stations = src.stations.filter(s => s.channels.some(c => c.kind !== "score"));
  const stationMode = stations.some(s => s.channels.some(c => c.named) || !s.channels.some(c => c.kind === "co2"));
  const caption = (s, channel) => {
    if (!s.room) return channel.label + " · " + ctx.t("ng.air.unplaced");
    return channel.roomName && channel.roomName !== channel.label ? channel.roomName + " · " + channel.label : channel.label;
  };
  body.innerHTML = `${header(ctx.t("ng.air.rooms"), ctx.t(stationMode ? "ng.air.stations" : "ng.air.rooms_sub"), false)}
    <div class="rows">${stations.map(s => `<button class="aroom" type="button" data-room="${esc(s.room ?? "")}" data-station="${esc(s.explicit ?? "")}" aria-pressed="false">`
      + `<span class="nm"><span class="caption"></span><span class="sub"></span></span><span class="sc"></span></button>`).join("")}</div><div class="vent" hidden></div><p class="note" data-air-note></p>`;
  const detail = body.querySelector(".vent");
  const vent = ventilation(detail);
  const rowsEl = [...body.querySelectorAll(".aroom")];
  body.querySelector(".rows").addEventListener("click", (e) => {
    const b = e.composedPath().find((n) => n?.dataset?.room != null);
    const target = stations[rowsEl.indexOf(b)];
    if (target && !b.hidden) opts.onSelect?.(target.room, target.key);
  });

  function update(c) {
    ctx = c;
    const limits = limitsFor(ctx, src, "co2");
    const rows = opts.rows?.() ?? null;
    const selection = opts.selection?.();
    // The rows were built once in Home's order; only their contents change.
    let selected = null;
    stations.forEach((r, i) => {
      const el = rowsEl[i];
      const visible = r.channels.filter(c => c.kind !== "score" && shown(ctx, c));
      el.hidden = !visible.length;
      el.querySelector(".caption").textContent = visible.length ? caption(r, visible[0]) : "";
      const channel = visible.find(c => c.kind === "co2");
      const co2 = channel?.entity;
      const v = co2 ? numberOf(ctx.state(co2)) : null;
      const level = levelOf(v, limits);
      el.classList.toggle("high", level === "high");
      el.setAttribute("aria-pressed", String(r.key === selection?.station && r.binding === selection.binding));
      el.querySelector(".sub").textContent = roomWord(ctx, level, level === "high" ? hoursHigh(rows, co2, limits.high, now().getTime(), channel.room && !channel.misplaced ? channel.fromMs : null) : 0);
      const item = contact(ctx, src.events, channel);
      if (item?.state === "gap" && level === "high") el.querySelector(".sub").textContent = ctx.t("ng.air.high");
      if (item?.state === "open") el.querySelector(".sub").textContent = ctx.t("ng.air.vent_now");
      if (el.getAttribute("aria-pressed") === "true") selected = item;
      el.querySelector(".sc").textContent = co2 ? value(v, 0) : "";
    });
    const target = selected && opts.detailHost?.();
    if (target && detail.parentNode !== target) target.append(detail);
    if (!target && detail.parentNode !== body) body.insertBefore(detail, body.querySelector(".note"));
    vent.update(ctx, selected, opts.data?.());
    body.querySelector(".note").textContent = opts.note?.() ?? "";
  }

  update(ctx);
  return {
    update,
    destroy() { vent.destroy(); detail.remove(); body.remove(); },
    entities: [...new Set([...entitiesOf(src), ...(ctx.config?.rooms ?? []).flatMap(r => [r.temperature, r.humidity]).filter(Boolean)])],
  };
}
