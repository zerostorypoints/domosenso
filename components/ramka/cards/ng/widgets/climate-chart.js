// The Climate page's Temperature chart: the rooms as series on top, the outside in its own band
// below on the same time axis (their peaks line up honestly), the last 24 hours or the last 7 days
// as the page's switch says (ctx.route.sub "week"; anything else is 24 h). Drawn at the SVG's own
// pixel size, so strokes and text keep their real size.
//
//   opts: { rooms: [{name, temperature, color}], outside?: {temperature}, now?: () => Date }
//
// The data is the week of hourly statistics from climate-data.js (one call per series set at most
// every 5 minutes, shared with the rooms list); the switch slices it, the value now ends each line.
import { formatDate, weekdayShort } from "../../lib/i18n.js";
import { attach, esc, header, value, numberOf, onResize } from "./base.js";
import { el, range, size } from "./chart.js";
import { HOUR } from "./history.js";
import { weekly, seriesIds } from "./climate-data.js";

const CSS = `
.ct { flex-wrap: wrap; row-gap: 6px; }
.legend { margin-left: auto; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 14px; font-size: var(--t-sub); color: var(--muted); min-width: 0; }
.legend span { white-space: nowrap; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
svg.tc { display: block; width: 100%; flex: 1; min-height: 0; overflow: visible; margin-top: 10px; }
svg .ol { fill: var(--muted); }
`;

// Ticks on a nice step, at most about `n` + 1 of them inside [lo, hi].
export function ticks(lo, hi, n = 3) {
  const raw = (hi - lo) / (n + 1);
  const step = [0.5, 1, 2, 5, 10, 20].find((s) => s >= raw) ?? 50;
  const out = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Math.round(t * 10) / 10 + 0);
  return { step, ticks: out };
}

// How many ticks a band of `px` height holds: a label every 24 px at the closest, three at most.
export const tickCount = (px) => Math.max(1, Math.min(3, Math.floor(px / 24) - 1));

// A smooth curve through [x, y] points (Catmull-Rom as chart.js's path); a gap of more than
// `gap` px between two points starts a new piece, so a sensor that was away draws no false line.
export function curve(pts, gap = Infinity) {
  const f = (v) => v.toFixed(1);
  const pieces = [];
  let piece = [];
  for (const p of pts) {
    if (piece.length && p[0] - piece[piece.length - 1][0] > gap) { pieces.push(piece); piece = []; }
    piece.push(p);
  }
  if (piece.length) pieces.push(piece);
  return pieces.filter((ps) => ps.length > 1).map((ps) => {
    let d = `M${f(ps[0][0])} ${f(ps[0][1])}`;
    for (let i = 1; i < ps.length; i++) {
      const [p0, p1, p2, p3] = [ps[i - 2] || ps[i - 1], ps[i - 1], ps[i], ps[i + 1] || ps[i]];
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
    }
    return d;
  }).join(" ");
}

export const spanHours = (ctx) => (ctx.route?.sub === "week" ? 168 : 24);

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const rooms = (opts.rooms ?? []).filter((r) => r.temperature);
  const outId = opts.outside?.temperature ?? null;
  const ids = seriesIds(rooms, opts.outside);
  const now = () => opts.now?.() ?? new Date();
  let rows = null, asked = null;

  const legend = [...rooms.map((r) => `<span><i style="background:${esc(r.color)}"></i>${esc(r.name)}</span>`),
    ...(outId ? [`<span><i style="background:var(--out)"></i>${esc(ctx.t("ng.climate.outside_below"))}</span>`] : [])].join("");
  body.innerHTML = `${header(ctx.t("ng.climate.temperature"), "", false)}<svg class="tc" role="img"></svg>`;
  body.querySelector(".ct").insertAdjacentHTML("beforeend", `<div class="legend">${legend}</div>`);
  const svg = body.querySelector("svg.tc");
  const stopResize = onResize(svg, () => draw());

  // A series' points since `start`: each hour's mean at the middle of its hour, then the value now.
  function points(id, start, end) {
    const pts = (rows?.[id] ?? []).filter((r) => r.t + HOUR > start).map((r) => [Math.max(start, r.t + HOUR / 2), r.mean]);
    const v = numberOf(ctx.state(id));
    return v == null ? pts : [...pts, [end, v]];
  }

  function draw() {
    svg.replaceChildren();
    const [W, H] = size(svg);
    if (!W) return;
    const hours = spanHours(ctx);
    const end = now().getTime();
    const start = end - hours * HOUR;
    const inside = rooms.map((r) => ({ color: r.color, pts: points(r.temperature, start, end) }));
    const out = outId ? points(outId, start, end) : [];
    const hasOut = out.length > 1;
    const X0 = 34, X1 = W - 8, Y0 = 8, Y1 = hasOut ? Math.round((H - 26) * 0.64) : H - 26, O0 = Y1 + 26, O1 = H - 26;
    const X = (t) => X0 + ((X1 - X0) * (t - start)) / (end - start);
    const gap = ((X1 - X0) * 3 * HOUR) / (end - start);   // more than three hours without a value

    const all = inside.flatMap((s) => s.pts.map((p) => p[1]));
    if (all.length) {
      const [lo, hi] = range(all, 0.08, 2);
      const Y = (v) => Y1 - ((Y1 - Y0) * (v - lo)) / (hi - lo);
      const { step, ticks: ts } = ticks(lo, hi, tickCount(Y1 - Y0));
      for (const t of ts) svg.append(el("line", { x1: X0, x2: X1, y1: Y(t), y2: Y(t), class: "grid" }), el("text", { x: 0, y: Y(t) + 4 }, `${value(t, step < 1 ? 1 : 0)}°`));
      inside.forEach((s) => { s.d = curve(s.pts.map(([t, v]) => [X(t), Y(v)]), gap); });
    }
    let od = "";
    if (hasOut) {
      const [olo, ohi] = range(out.map((p) => p[1]), 0.1, 6);
      const OY = (v) => O1 - ((O1 - O0) * (v - olo)) / (ohi - olo);
      const { step, ticks: ts } = ticks(olo, ohi, tickCount(O1 - O0));
      for (const t of ts) svg.append(el("line", { x1: X0, x2: X1, y1: OY(t), y2: OY(t), class: "grid" }), el("text", { x: 0, y: OY(t) + 4 }, `${value(t, step < 1 ? 1 : 0)}°`));
      svg.append(el("text", { x: X0, y: O0 - 8, class: "ol" }, ctx.t("ng.climate.outside")));
      od = curve(out.map(([t, v]) => [X(t), OY(v)]), gap);
    }
    axis(H, start, end, X, Y0, hasOut ? O1 : Y1);
    if (od) {
      // The soft fill under one unbroken line; a line with gaps is drawn without it.
      if (od.lastIndexOf("M") === 0) {
        svg.append(el("path", { d: `${od} L${X(out[out.length - 1][0]).toFixed(1)} ${O1} L${X(out[0][0]).toFixed(1)} ${O1}Z`, fill: "var(--out)", style: "opacity: var(--chart-fill-opacity)", class: "oa" }));
      }
      svg.append(el("path", { d: od, class: "ln", stroke: "var(--out)", "stroke-width": 2 }));
    }
    // The first room is drawn last, on top.
    for (const s of [...inside].reverse()) if (s.d) svg.append(el("path", { d: s.d, class: "ln", stroke: s.color }));
  }

  // Seven days: a line at each midnight and the day's short name in the middle of its part. 24 hours:
  // a line every six hours, the hours under them and "now" at the end.
  function axis(H, start, end, X, top, bottom) {
    if (spanHours(ctx) > 24) {
      const midnight = (t, add = 0) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime(); };
      for (let day = midnight(start); day < end; day = midnight(day, 1)) {
        const next = midnight(day, 1);
        if (day > start) svg.append(el("line", { x1: X(day), x2: X(day), y1: top, y2: bottom, class: "grid" }));
        const a = X(Math.max(day, start)), b = X(Math.min(next, end));
        if (b - a > 28) svg.append(el("text", { x: (a + b) / 2, y: H - 2, "text-anchor": "middle" }, weekdayShort(ctx.hass, new Date(day), (h, k) => ctx.t(k))));
      }
      return;
    }
    for (let i = 0; i <= 4; i++) {
      const t = start + i * 6 * HOUR;
      if (i > 0 && i < 4) svg.append(el("line", { x1: X(t), x2: X(t), y1: top, y2: bottom, class: "grid" }));
      const label = i === 4 ? ctx.t("ng.climate.now") : formatDate(ctx.hass, new Date(Math.round(t / HOUR) * HOUR), { hour: "2-digit", minute: "2-digit" });
      svg.append(el("text", { x: X(t), y: H - 2, "text-anchor": i === 4 ? "end" : i ? "middle" : "start" }, label));
    }
  }

  function update(c) {
    ctx = c;
    const week = spanHours(ctx) > 24;
    body.querySelector("[data-note]").textContent = ctx.t(week ? "ng.climate.last_week" : "ng.climate.last_day");
    svg.setAttribute("aria-label", ctx.t(week ? "ng.climate.chart_week" : "ng.climate.chart_day"));
    draw();
    // The week, at most every 5 minutes per series set (climate-data.js keeps the answer).
    const ask = weekly(ctx.hass, ids, now().getTime());
    if (ask !== asked) {
      asked = ask;
      ask.then((r) => { if (asked === ask) { rows = r; draw(); } });
    }
  }

  update(ctx);
  return {
    update,
    destroy() { stopResize(); body.remove(); },
    entities: ids,
  };
}
