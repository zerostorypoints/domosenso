// Inside: the home's temperature as the hero value, the outside beside it, the last 24 hours
// under it. Across the room it is the mean of the rooms; near the sofa (`room` given) it is that
// room, with its humidity, today's range and a chart with the hours.
//
//   opts: { rooms: [{id, name, temperature, humidity?}], weather?, room?: id, outside?: sensor id,
//           far?: bool, now?: () => Date }
//
// `far` (Ambient's overview across the room): the title alone, no note; the far sizes, fitted to
// the card; the condition on its own line, tomorrow under it only when it fits.
import { formatDate } from "../../lib/i18n.js";
import { band, COMFORT } from "../../lib/climate-widgets.js";
import { attach, esc, header, value, numberOf, onResize, roomName } from "./base.js";
import { el, fade, path, range, size, spark } from "./chart.js";
import { hourly, meanLine, HOUR } from "./history.js";
import { watchForecast, tomorrowHigh } from "./forecast.js";

const CSS = `
.fv { display: flex; align-items: flex-end; gap: 32px; margin-top: 8px; min-width: 0; }
.fbig { font-size: var(--v-hero); font-weight: 200; letter-spacing: -0.05em; line-height: .95; font-variant-numeric: tabular-nums; white-space: nowrap; }
.fbig small { font-size: var(--v-s); font-weight: 300; color: var(--muted); letter-spacing: 0; }
.fbig.near { line-height: 1; margin-top: 14px; }
.fout { padding-bottom: 8px; min-width: 0; }
.fout span, .fout em { display: block; font-size: var(--t-sub); color: var(--muted); font-style: normal; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fout b { display: block; font-size: var(--v-s); font-weight: 300; letter-spacing: -0.02em; margin: 2px 0; font-variant-numeric: tabular-nums; }
.facts { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: var(--t-body); color: var(--muted); }
.facts b { color: var(--text); font-weight: 500; font-variant-numeric: tabular-nums; }
.facts [hidden] { display: none; }
/* Across the room (far): the title alone, the hero and the outside large, the 24 hours a thin band.
   The card is the size container and a grid: the title over the hero on the left, the outside on
   the right beside both, the 24 hours across the foot. The hero takes what the card's height leaves
   after the title and the band (at most --v-hero-far) and what its column's width holds; the
   outside's value what is left beside the hero for it; so a short screen (a Companion WebView
   under its bars) shrinks them instead of cutting them off. Whether "tomorrow" and the band are
   shown is measured (fit() below). */
:host([data-far]) { padding: 16px 22px; container-type: size; container-name: card;
  display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto minmax(0, 1fr); column-gap: 28px; align-content: start;
  --far-title: max(var(--t-title-far) * 1.1, var(--t-sub) * 1.25); --far-band: 32px; }
:host([data-far]) .ct { grid-area: 1 / 1; }
/* The chevron right after the title: the right edge of the title's row is the outside's. */
:host([data-far]) .ct .go { margin-left: 0; }
:host([data-far]) .ct b { font-size: var(--t-title-far); line-height: 1.1; }
:host([data-far]) .fv { display: contents; }
:host([data-far]) .fhero { grid-area: 2 / 1; align-self: end; min-width: 0; container-type: inline-size; }
:host([data-far]) .fbig { display: block; font-size: min(var(--v-hero-far), calc((100cqh - var(--far-title) - var(--far-band)) / .88), 50cqw);
  letter-spacing: -0.055em; line-height: .88; }
:host([data-far]) .fbig small { font-size: .385em; }
:host([data-far]) .fout { grid-area: 1 / 2 / 3 / 3; align-self: end; padding-bottom: 6px; }
:host([data-far]) .fout b { font-size: min(var(--v-out-far), calc(100cqh - var(--far-band) - 2.3 * var(--t-label-far) - 14px));
  line-height: 1; margin: 4px 0; }
:host([data-far]) .fout span, :host([data-far]) .fout em { font-size: var(--t-label-far); line-height: 1.15; overflow: visible; }
:host([data-far]) .fout em { white-space: nowrap; }
:host([data-far]) svg.spark { grid-area: 3 / 1 / 4 / 3; height: calc(100% - 8px); max-height: 36px; margin-top: 8px; align-self: start; }
:host([data-far]) .ln { stroke-width: 1.4px; }
/* A card too short for a band of its minimum: no band, the hero takes its place. */
@container card (max-height: 140px) {
  :host([data-far]) svg.spark { display: none; }
  .fbig { --far-band: 0px; }
}
[hidden] { display: none !important; }
svg.spark, svg.chart { display: block; width: 100%; flex: 1; min-height: 0; margin-top: 10px; overflow: visible; }
svg.chart { margin-top: 12px; }
`;

// The 24 hours' band is never thinner than this; below it the card leaves it out.
export const SPARK_MIN = 24;

// Across the room, what the card shows besides the hero, from its layout (px): `room` is the height
// beside the title and the hero, `outside` the outside block without tomorrow, `tomorrow` one more
// line, `spark` the height left for the band. Tomorrow only when the block still fits beside the
// hero; the band only from SPARK_MIN; nothing is ever cut.
export function farFit({ room, outside, tomorrow, spark }) {
  return { tomorrow: outside + tomorrow <= room + 0.5, spark: spark >= SPARK_MIN };
}

const mean = (vs) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : null);

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "climate";
  if (opts.far) host.dataset.far = "";
  const rooms = (opts.rooms ?? []).filter((r) => r.temperature);
  const room = opts.room ? rooms.find((r) => r.id === opts.room) ?? null : null;
  const near = !!opts.room;
  const ids = near ? (room ? [room.temperature] : []) : rooms.map((r) => r.temperature);
  const now = () => opts.now?.() ?? new Date();
  let rows = null, asked = null, daily = null, line = [];

  body.innerHTML = near
    ? `${header(ctx.t("ng.rail.climate"), "")}
       <div class="fbig" data-v></div>
       <div class="facts"><span data-hum>${esc(ctx.t("ng.ambient.humidity"))} <b></b></span><span data-today hidden>${esc(ctx.t("ng.ambient.today"))} <b></b></span><span>${esc(ctx.t("ng.ambient.outside"))} <b data-out></b></span></div>
       <svg class="chart" role="img"></svg>`
    : `${header(ctx.t("ng.ambient.inside"), "")}
       <div class="fv"><span class="fhero"><span class="fbig" data-v></span></span>
         <span class="fout"><span>${esc(ctx.t("ng.ambient.outside"))}</span><b data-out></b><em data-wx></em>${opts.far ? "<em data-tm></em>" : ""}</span></div>
       <svg class="spark" preserveAspectRatio="none" role="img"></svg>`;
  if (near) body.querySelector(".fbig").classList.add("near");
  const q = (s) => body.querySelector(s);
  const svg = q("svg.spark, svg.chart");

  const stopForecast = watchForecast(ctx.hass, opts.weather, "daily", (f) => { daily = f; outside(); });
  const stopResize = onResize(svg, () => draw());
  const stopFit = opts.far ? onResize(host, () => fit()) : () => {};

  function current() {
    const vs = ids.map((id) => numberOf(ctx.state(id))).filter((v) => v != null);
    return near ? vs[0] ?? null : mean(vs);
  }

  function outside() {
    const w = opts.weather ? ctx.state(opts.weather) : null;
    const t = w?.available ? Number(w.attrs.temperature) : NaN;
    q("[data-out]").textContent = Number.isFinite(t) ? `${value(t, 1)}°` : "—";
    const wx = q("[data-wx]");
    if (!wx) return;
    if (!w?.available) { wx.textContent = ""; return; }
    const key = `ng.ambient.condition.${w.value}`;
    const condition = ctx.t(key) === key ? w.value : ctx.t(key);
    const high = tomorrowHigh(daily, now());
    const temp = high == null ? null : `${value(high, 0)}°`;
    if (opts.far) {
      // Across the room the condition alone on its line, tomorrow on its own when it fits (fit()).
      wx.textContent = condition;
      q("[data-tm]").textContent = temp == null ? "" : ctx.t("ng.ambient.wx_tomorrow_only", { temp });
      fit();
      return;
    }
    wx.textContent = temp == null ? condition : ctx.t("ng.ambient.wx_tomorrow", { condition, temp });
  }

  // Across the room: tomorrow's line and the 24 hours are shown only when they fit the card as it
  // is laid out now (farFit). Without a layout yet (no size) both stay.
  function fit() {
    if (!opts.far || !host.isConnected || !host.getBoundingClientRect) return;
    const card = host.getBoundingClientRect();
    if (!card.height) return;
    const tm = q("[data-tm]"), fout = q(".fout"), hero = q(".fhero");
    tm.hidden = true;
    svg.removeAttribute("hidden");
    const cs = getComputedStyle(host);
    const top = card.top + parseFloat(cs.paddingTop), bottom = card.bottom - parseFloat(cs.paddingBottom);
    const heroBottom = hero.getBoundingClientRect().bottom;
    const verdict = farFit({
      room: heroBottom - top,
      outside: fout.getBoundingClientRect().height,
      tomorrow: tm.textContent ? parseFloat(getComputedStyle(q("[data-wx]")).lineHeight) : Infinity,
      spark: Math.min(36, bottom - heroBottom - 8),
    });
    tm.hidden = !verdict.tomorrow;
    svg.toggleAttribute("hidden", !verdict.spark);
  }

  function draw() {
    if (!near) {
      svg.setAttribute("aria-label", ctx.t("ng.ambient.chart_inside"));
      spark(svg, line, "var(--s1)");
      return;
    }
    svg.setAttribute("aria-label", ctx.t("ng.ambient.chart_room", { room: room ? roomName(room) : "" }));
    drawRoom();
  }

  // The room's 24 hours on top with a soft fill; the outside in its own band below when a sensor
  // for it is given; the hours under both.
  function drawRoom() {
    svg.replaceChildren();
    const [W, H] = size(svg);
    if (!W || line.length < 2) return;
    const out = opts.outside ? (rows?.[opts.outside] ?? []).map((r) => r.mean) : [];
    const X0 = 34, X1 = W, Y0 = 6, Y1 = out.length > 1 ? Math.round(H * 0.62) : H - 22, O0 = Y1 + 22, O1 = H - 22;
    const [lo, hi] = range(line, 0.12, 1);
    const Y = (v) => Y1 - ((Y1 - Y0) * (v - lo)) / (hi - lo);
    for (const f of [0.25, 0.75]) {
      const t = Math.round((lo + (hi - lo) * f) * 2) / 2;
      svg.append(el("line", { x1: X0, x2: X1, y1: Y(t), y2: Y(t), class: "grid" }), el("text", { x: 0, y: Y(t) + 4 }, `${value(t, 1)}°`));
    }
    const d = path(line, X0, X1, Y0, Y1, lo, hi);
    svg.append(el("path", { d: `${d} L${X1} ${Y1} L${X0} ${Y1}Z`, fill: fade(svg, "var(--s1)") }), el("path", { d, class: "ln", stroke: "var(--s1)" }));
    if (out.length > 1) {
      const [olo, ohi] = range(out, 0.1, 4);
      svg.append(el("text", { x: 0, y: O0 + 10 }, ctx.t("ng.ambient.outside")),
        el("path", { d: path(out, X0, X1, O0, O1, olo, ohi), class: "ln", stroke: "var(--out)", "stroke-width": 1.8, opacity: 0.9 }));
    }
    const end = now().getTime();
    for (let i = 0; i <= 4; i++) {
      const at = new Date(Math.round((end - 24 * HOUR + i * 6 * HOUR) / HOUR) * HOUR);
      const label = i === 4 ? ctx.t("ng.ambient.now") : formatDate(ctx.hass, at, { hour: "2-digit", minute: "2-digit" });
      svg.append(el("text", { x: X0 + ((X1 - X0) * i) / 4, y: H - 2, "text-anchor": i === 4 ? "end" : i ? "middle" : "start" }, label));
    }
  }

  // The line: the hourly means, then the value now.
  function lineOf(v) {
    const means = rows ? (near ? (rows[ids[0]] ?? []).map((r) => r.mean) : meanLine(rows, ids)) : [];
    return v == null ? means : [...means, v];
  }

  function today(v) {
    const span = q("[data-today]");
    if (!span) return;
    const n = now();
    const midnight = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    const todays = rows ? (rows[ids[0]] ?? []).filter((r) => r.t >= midnight) : [];
    const lows = [...todays.map((r) => r.min ?? r.mean), v].filter((x) => x != null);
    const highs = [...todays.map((r) => r.max ?? r.mean), v].filter((x) => x != null);
    span.hidden = !todays.length;
    if (todays.length) span.querySelector("b").textContent = `${value(Math.min(...lows), 1)}–${value(Math.max(...highs), 1)}°`;
  }

  function update(c) {
    ctx = c;
    const v = current();
    q("[data-v]").innerHTML = v == null ? "—" : `${value(v, 1)}<small>°</small>`;
    if (near) {
      const comfort = band(v, COMFORT.temp_low, COMFORT.temp_high);
      q("[data-note]").textContent = comfort ? ctx.t("ng.ambient.climate_sub", { comfort: ctx.t(`ng.ambient.comfort.${comfort}`) }) : "";
      const h = room?.humidity ? numberOf(ctx.state(room.humidity)) : null;
      q("[data-hum]").hidden = !room?.humidity;
      q("[data-hum] b").textContent = h == null ? "—" : `${value(h, 0)} %`;
      today(v);
    } else {
      q("[data-note]").textContent = opts.far ? "" : rooms.length === 1
        ? ctx.t("ng.ambient.inside_one", { room: roomName(rooms[0]) })
        : ctx.t("ng.ambient.inside_avg", { count: rooms.length });
    }
    outside();
    line = lineOf(v);
    draw();
    // The statistics, at most every 5 minutes (history.js keeps the answer); drawn when they arrive.
    const statIds = [...ids, ...(near && opts.outside ? [opts.outside] : [])];
    const ask = hourly(ctx.hass, statIds, now().getTime());
    if (ask !== asked) {
      asked = ask;
      ask.then((r) => {
        if (asked !== ask) return;
        rows = r;
        const v2 = current();
        line = lineOf(v2);
        if (near) today(v2);
        draw();
      });
    }
  }

  update(ctx);
  return {
    update,
    destroy() { stopForecast(); stopResize(); stopFit(); body.remove(); },
    entities: [...ids, ...(near && room?.humidity ? [room.humidity] : []), ...(opts.weather ? [opts.weather] : [])],
  };
}
