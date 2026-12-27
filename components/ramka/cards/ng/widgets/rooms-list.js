// The Climate page's Rooms: each room's temperature now, large, with its humidity and this week's
// range under the name, a bar in its series colour. The rooms only: the outside has its own card on
// the page (outside-detail.js) and its band in the chart. The week comes from climate-data.js with
// the chart's series set (one call shared by both, so `outside` is passed for its id).
//
//   opts: { rooms: [{name, temperature, humidity?, color}], outside?: {temperature?}, now?: () => Date }
import { attach, esc, header, value, numberOf } from "./base.js";
import { weekly, seriesIds, spanOf, rangeText, WEEK } from "./climate-data.js";

const CSS = `
:host { padding: 8px 20px; }
/* Narrow, the note wraps under the title; a room's line wraps between its parts, never inside one. */
.ct { padding: 12px 0 4px; flex-wrap: wrap; row-gap: 2px; }
.ct span[data-note] { white-space: normal; }
.rows { flex: 1; display: grid; grid-auto-rows: minmax(0, 1fr); min-height: 0; }
:host([data-orient="portrait"]) .rows { grid-template-columns: 1fr 1fr; column-gap: 28px; grid-auto-rows: auto; }
.rm { display: grid; grid-template-columns: 4px minmax(0, 1fr) auto; grid-template-rows: auto auto; column-gap: 14px; align-items: center; align-content: center;
  border-top: 1px solid var(--line); padding: 10px 0; min-height: 0; }
.rm:first-child { border-top: 0; }
:host([data-orient="portrait"]) .rm:nth-child(2) { border-top: 0; }
.bar { grid-row: 1 / 3; align-self: stretch; margin: 6px 0; border-radius: 2px; }
.n { font-size: var(--t-lead); align-self: end; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.h { font-size: var(--t-sub); color: var(--muted); align-self: start; margin-top: 4px; white-space: normal; min-width: 0; }
.h .nw { white-space: nowrap; }
.v { grid-row: 1 / 3; grid-column: 3; font-size: var(--v-m); font-weight: 300; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.v small { font-size: var(--v-xs); color: var(--muted); letter-spacing: 0; }
:host([data-form="phone"]) .rows { flex: none; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); column-gap: 28px; }
:host([data-form="phone"]) .v { font-size: var(--v-s); font-weight: 300; }
:host([data-form="phone"]) .n { white-space: normal; }
`;

// A room's line: its humidity and its range, each kept whole (a range may break after its dash
// otherwise), joined as the language joins them.
const nw = (s) => `<span class="nw">${esc(s)}</span>`;
function lineHtml(ctx, { humidity, range }) {
  if (!(humidity && range)) return humidity || range ? nw(humidity || range) : "";
  const marked = ctx.t("ng.climate.with_humidity", { humidity: "\u0001", range: "\u0002" });
  return esc(marked).replace("\u0001", nw(humidity)).replace("\u0002", nw(range));
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const rooms = (opts.rooms ?? []).filter((r) => r.temperature);
  const ids = seriesIds(rooms, opts.outside);
  const now = () => opts.now?.() ?? new Date();
  let rows = null, asked = null;

  const row = (color, name) => `<div class="rm"><span class="bar" style="background:${esc(color)}"></span><span class="n">${esc(name)}</span><span class="v"></span><span class="h"></span></div>`;
  body.innerHTML = `${header(ctx.t("ng.climate.rooms"), ctx.t("ng.climate.rooms_sub"), false)}<div class="rows">${
    rooms.map((r) => row(r.color, r.name)).join("")}</div>`;
  const items = [...body.querySelectorAll(".rm")];

  const sensor = (id) => (id ? numberOf(ctx.state(id)) : null);
  function fill(item, t, h, id) {
    item.querySelector(".v").innerHTML = t == null ? "—" : `${value(t, 1)}<small>°</small>`;
    const span = id && rows ? spanOf(rows[id], now().getTime() - WEEK, t) : null;
    const parts = { humidity: h == null ? "" : `${value(h, 0)} %`, range: span ? rangeText(ctx, span[0], span[1]) : "" };
    item.querySelector(".h").innerHTML = lineHtml(ctx, parts);
  }

  function draw() {
    rooms.forEach((r, i) => fill(items[i], sensor(r.temperature), sensor(r.humidity), r.temperature));
  }

  function update(c) {
    ctx = c;
    host.dataset.orient = ctx.size?.orientation ?? "landscape";
    draw();
    const ask = weekly(ctx.hass, ids, now().getTime());
    if (ask !== asked) {
      asked = ask;
      ask.then((r) => { if (asked === ask) { rows = r; draw(); } });
    }
  }

  update(ctx);
  return {
    update,
    destroy() { body.remove(); },
    entities: rooms.flatMap((r) => [r.temperature, r.humidity]).filter(Boolean),
  };
}
