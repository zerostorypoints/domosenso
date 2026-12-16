// The Air page's chart: the selected reading over the last 4 or 24 hours, its raised and high limits
// as dashed lines (the high one only where it fits the scale), and the trend events of that reading
// (the card config's `air.trend_events`, lib/air-trend-data.js) as bands with their time and length.
// Drawn in the SVG's own pixel size; the line is amber above the raised limit and coral above the high one (a gradient with hard stops at the limits).
//
//   opts: { src, reading: () => tile (air-data.js tilesOf) or null, hours: () => 4 | 24,
//           onData?(data), now?: () => Date }
// The history is asked through airSeries: at most once per 5 minutes per series set, never per update.
import { formatDate } from "../../lib/i18n.js";
import { attach, esc, value, onResize } from "./base.js";
import { el, size, levelPaint } from "./chart.js";
import { airSeries, scaleOf, limitsFor, entitiesOf } from "./air-data.js";
import { nameOf } from "./air-readings.js";

const CSS = `
.ct .legend { margin-left: auto; display: flex; gap: 14px; font-size: var(--t-sub); color: var(--muted); white-space: nowrap; flex: none; }
.ct .legend:empty { display: none; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; background: color-mix(in oklab, var(--s1) 40%, transparent); }
.prompt { margin: auto; font-size: var(--t-body); color: var(--muted); }
.prompt:not([hidden]) + svg.ach { display: none; }
svg.ach { display: block; width: 100%; flex: 1; min-height: 0; overflow: visible; margin-top: 10px; }
.ev { fill: color-mix(in oklab, var(--s1) 22%, transparent); }
svg text.ev-l { fill: var(--muted); }
.thr { stroke: var(--faint); stroke-dasharray: 3 5; stroke-width: 1.3; }
.thr.high { stroke: var(--alert); opacity: .8; }
svg text.thr-l { fill: var(--muted); }
svg text.thr-l.high { fill: var(--alert); }
`;

const X0 = 44, PAD_R = 8, Y0 = 8, AXIS = 26;
// At most one point per this many pixels across: a day of raw history stays a light path.
const PX = 3;

// The points of each unbroken stretch, thinned to one mean per bucket of PX pixels.
export function stretches(points, start, end, width) {
  const n = Math.max(1, Math.floor(width / PX));
  const out = [];
  let cur = [], bucket = null, sum = 0, count = 0, tsum = 0;
  const flush = () => { if (count) cur.push({ t: tsum / count, v: sum / count }); sum = count = tsum = 0; };
  for (const p of points) {
    if (p.t > end) break;
    if (p.v == null) { flush(); if (cur.length) out.push(cur); cur = []; bucket = null; continue; }
    const t = Math.max(p.t, start);
    const b = Math.min(n - 1, Math.floor(((t - start) / (end - start)) * n));
    if (b !== bucket) { flush(); bucket = b; }
    sum += p.v; tsum += t; count += 1;
  }
  flush();
  if (cur.length) out.push(cur);
  return out;
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const now = () => opts.now?.() ?? new Date();
  body.innerHTML = `<div class="ct"><b data-title></b><span data-note></span><div class="legend"></div></div><div class="prompt" role="status" hidden></div><svg class="ach" role="img"></svg>`;
  const svg = body.querySelector("svg.ach");
  let data = null, dataKey = null, asked = null, reading = null, hours = 4;

  let failed = false;
  function draw() {
    svg.replaceChildren();
    const [W, H] = size(svg);
    if (!W || !reading) return;
    const X1 = W - PAD_R, Y1 = H - AXIS;
    // The axis ends now; a history up to 5 minutes old (airSeries) still fills it, the reading's
    // current value closes the line.
    const end = now().getTime();
    const start = end - hours * 3600e3;
    const points = [...(data?.points ?? [])];
    if (reading.value != null) points.push({ t: end, v: reading.value });
    const limits = limitsFor(ctx, opts.src, reading.kind);
    const { lo, hi, showHigh } = scaleOf(reading.kind, points.map((p) => p.v), limits);
    const X = (t) => X0 + ((X1 - X0) * (t - start)) / (end - start);
    const Y = (v) => Y1 - ((Y1 - Y0) * (v - lo)) / (hi - lo);

    // The events first, under everything: a band per "open" stretch, the latest one labelled.
    const bands = (data?.pair?.display === "bands" ? data.intervals : []).filter((i) => i.state === "open");
    bands.forEach((b, i) => {
      const x = X(Math.max(b.from, start)), w = Math.max(3, X(Math.min(b.to, end)) - x);
      svg.append(el("rect", { x, y: Y0, width: w, height: Y1 - Y0, rx: 4, class: "ev" }));
      if (i === bands.length - 1) {
        const label = ctx.t("ng.air.event", { label: data.pair.label, time: formatDate(ctx.hass, new Date(b.from), { hour: "2-digit", minute: "2-digit" }),
          minutes: Math.max(1, Math.round((b.to - b.from) / 60000)) });
        svg.append(el("text", { x: Math.min(x + 8, X1 - 8), y: Y0 + 16, class: "ev-l", "text-anchor": x + 8 > X1 - 160 ? "end" : "start" }, label));
      }
    });
    for (const f of [0.25, 0.5, 0.75]) {
      const v = lo + (hi - lo) * f;
      svg.append(el("line", { x1: X0, x2: X1, y1: Y(v), y2: Y(v), class: "grid" }), el("text", { x: 0, y: Y(v) + 4 }, value(v, hi - lo < 10 ? 1 : 0)));
    }
    const lines = [["raised", limits.raised, "", "ng.air.limit_raised"], ...(showHigh ? [["high", limits.high, " high", "ng.air.limit_high"]] : [])];
    for (const [k, v, cls, key] of lines) {
      if (!(v > lo && v < hi)) continue;
      svg.append(el("line", { x1: X0, x2: X1, y1: Y(v), y2: Y(v), class: `thr${cls}`, "data-limit": k }),
        el("text", { x: X0 + 8, y: Y(v) - 6, class: `thr-l${cls}` }, ctx.t(key, { value: value(v, reading.digits) })));
    }
    for (let i = 0; i <= 4; i++) {
      const t = start + ((end - start) * i) / 4;
      const label = i === 4 ? ctx.t("ng.ambient.now") : formatDate(ctx.hass, new Date(t), { hour: "2-digit", minute: "2-digit" });
      svg.append(el("text", { x: X0 + ((X1 - X0) * i) / 4, y: H - 2, "text-anchor": i === 4 ? "end" : i ? "middle" : "start" }, label));
    }
    const color = reading.level === "high" ? "var(--alert)" : "var(--s1)";
    // The line takes the colour of the value: normal, amber above the raised limit, coral above the high one.
    const paint = levelPaint(svg, Y, { lo, hi, raised: limits.raised, high: limits.high, base: "var(--s1)" });
    for (const s of stretches(points, start, end, X1 - X0)) {
      const d = s.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(" ");
      // A move alone paints nothing. A zero-length segment draws the round cap.
      svg.append(el("path", { d: s.length === 1 ? d + " l0 0" : d, class: "ln", stroke: paint }));
    }
    if (reading.value != null) svg.append(el("circle", { cx: X1, cy: Y(reading.value), r: 5, fill: color }));
  }

  function update(c) {
    ctx = c;
    reading = opts.reading?.() ?? null;
    const prompt = body.querySelector(".prompt");
    prompt.hidden = !!reading;
    prompt.textContent = reading ? "" : ctx.t("ng.air.choose");
    hours = opts.hours?.() ?? 4;
    body.querySelector("[data-title]").textContent = reading ? nameOf(ctx, reading) : "";
    const note = () => {
      const range = ctx.t(hours === 24 ? "ng.air.last_24h" : "ng.air.last_4h");
      body.querySelector("[data-note]").textContent = !reading ? "" : failed
        ? ctx.t("ng.air.history_missing") : ctx.t("ng.air.source_history") + " · " + range;
    };
    svg.setAttribute("aria-label", reading ? ctx.t("ng.air.chart_label", { reading: nameOf(ctx, reading), hours }) : "");
    const scope = opts.scope?.();
    const request = { binding: reading?.binding, epoch: scope?.epoch, gaps: scope?.gaps?.[reading?.entity], fromMs: scope?.starts?.[reading?.entity] ?? reading?.fromMs };
    const ask = reading ? airSeries(ctx.hass, reading.entity, opts.src.events, hours, now().getTime(), request) : null;
    if (ask !== asked) {
      failed = false;
      asked = ask;
      // The same series asked again (every 5 minutes) keeps drawing what it had until the answer is in;
      // another reading or range has nothing to show yet.
      const key = reading ? JSON.stringify([reading.entity, hours, request, opts.src.events]) : null;
      if (key !== dataKey) {
        data = null;
        dataKey = key;
        body.querySelector(".legend").replaceChildren();
        opts.onData?.(null, reading);
      }
      ask?.then((d) => {
        if (asked !== ask || scope !== opts.scope?.() || !opts.reading?.()) return;
        data = d;
        failed = !d?.points?.length;
        note();
        dataKey = key;
        const legend = body.querySelector(".legend");
        legend.innerHTML = d?.pair?.display === "bands" ? `<span><i></i>${esc(ctx.t("ng.air.legend", { label: d.pair.label }))}</span>` : "";
        draw();
        opts.onData?.(d, reading);
      });
      if (!ask) body.querySelector(".legend").innerHTML = "";
    }
    note();
    draw();
  }

  update(ctx);
  const stopResize = onResize(svg, draw);
  return {
    update,
    destroy() { asked = null; stopResize(); body.remove(); },
    entities: entitiesOf(opts.src),
  };
}
