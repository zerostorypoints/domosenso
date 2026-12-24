// What the home used, stacked by the source that gave it, over 24 hours or 7 days (the card's `hours`).
// The band under it shows the main source of each moment, so "when was it the grid" reads without
// comparing heights. Drawn at the SVG's own pixel size.
//
//   opts: { now?: () => Date }
import { formatDate, weekdayShort } from "./i18n.js";
import { attach, esc, header, value, onResize } from "./base.js";
import { el, size } from "./chart.js";
import { HOUR } from "./history.js";
import { buckets, COLOR, flowHistory, mainOf, sourcesOf } from "./data.js";

const CSS = `
.ct { flex-wrap: wrap; row-gap: 6px; }
.legend { margin-left: auto; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 14px; font-size: var(--t-sub); color: var(--muted); min-width: 0; }
.legend span { white-space: nowrap; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
svg.ec { display: block; width: 100%; flex: 1; min-height: 0; overflow: visible; margin-top: 10px; }
`;

const REST = 30;       // W
const BAND = 6;        // the main source's band
export const spanHours = (ctx) => (ctx.config?.hours === 168 ? 168 : 24);

// Up to three round steps below the highest value, in W.
export function wattTicks(top) {
  const step = [100, 200, 500, 1000, 2000, 5000, 10000, 20000].find((s) => top / s <= 3.5) ?? 50000;
  const out = [];
  for (let v = step; v <= top; v += step) out.push(v);
  return out;
}

// Neighbouring rows with the same main source as one stretch; a gap in the rows ends a stretch.
export function stretches(rows, step) {
  const out = [];
  for (const r of rows) {
    const source = mainOf(r);
    const last = out.at(-1);
    if (last && last.source === source && r.t - last.to < step) last.to = r.t + step;
    else out.push({ source, from: r.t, to: r.t + step });
  }
  return out.filter((s) => s.source);
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const now = () => opts.now?.() ?? new Date();
  const sources = sourcesOf(ctx.flow);
  let rows = [], asked = null;
  body.innerHTML = `${header(ctx.t("card.flow.chart"), "")}<svg class="ec" role="img"></svg>`;
  body.querySelector(".ct").insertAdjacentHTML("beforeend", `<div class="legend">${
    sources.map((s) => `<span><i style="background:${COLOR[s]}"></i>${esc(ctx.t(`card.flow.source.${s}`))}</span>`).join("")}</div>`);
  const svg = body.querySelector("svg.ec");
  const stop = onResize(svg, () => draw());

  function draw() {
    svg.replaceChildren();
    const [W, H] = size(svg);
    if (!W) return;
    const hours = spanHours(ctx), end = now().getTime(), start = end - hours * HOUR;
    const step = hours > 24 ? HOUR : HOUR / 4;
    const data = buckets(rows, step).filter((r) => r.t + step > start);
    const X0 = 48, X1 = W - 8, B1 = H - 24, B0 = B1 - BAND, Y0 = 8, Y1 = B0 - 8;
    const X = (t) => X0 + ((X1 - X0) * (Math.min(end, Math.max(start, t)) - start)) / (end - start);
    const top = Math.max(200, ...data.map((r) => r.home)) * 1.05;
    const Y = (v) => Y1 - ((Y1 - Y0) * v) / top;
    const f = (v) => v.toFixed(1);
    for (const v of wattTicks(top)) {
      svg.append(el("line", { x1: X0, x2: X1, y1: Y(v), y2: Y(v), class: "grid" }),
        el("text", { x: 0, y: Y(v) + 4 }, v >= 1000 ? `${value(v / 1000, v % 1000 ? 1 : 0)} kW` : `${v} W`));
    }
    axis(H, start, end, X, Y0, B1);
    // One piece per unbroken run of rows, so a time without readings stays empty.
    const runs = [];
    for (const r of data) {
      const last = runs.at(-1);
      if (last && r.t - last.at(-1).t <= step) last.push(r); else runs.push([r]);
    }
    for (const run of runs) {
      let base = run.map(() => 0);
      for (const s of sources) {
        const tops = run.map((r, i) => base[i] + r[s]);
        // Each row holds its value for its whole step: the average of that time, not a slope to the next.
        const up = run.map((r, i) => `${f(X(r.t))} ${f(Y(tops[i]))} L${f(X(r.t + step))} ${f(Y(tops[i]))}`).join(" L");
        const down = run.map((r, i) => `${f(X(r.t + step))} ${f(Y(base[i]))} L${f(X(r.t))} ${f(Y(base[i]))}`).reverse().join(" L");
        if (run.some((r) => r[s] > 0)) svg.append(el("path", { d: `M${up} L${down}Z`, fill: COLOR[s], "data-source": s, style: "fill-opacity: var(--exceed-fill-opacity)" }));
        // The line on top only where the source gave more than an inverter reports at rest.
        const line = run.map((r, i) => (r[s] > REST ? `M${f(X(r.t))} ${f(Y(tops[i]))}H${f(X(r.t + step))}${run[i + 1]?.[s] > REST ? `V${f(Y(tops[i + 1]))}` : ""}` : "")).join("");
        if (line) svg.append(el("path", { d: line, class: "ln", stroke: COLOR[s] }));
        base = tops;
      }
    }
    for (const s of stretches(data, step)) {
      const a = X(s.from), b = X(s.to);
      svg.append(el("rect", { x: f(a), y: B0, width: f(Math.max(1, b - a)), height: BAND, rx: 2, fill: COLOR[s.source], "data-main": s.source }));
    }
  }

  function axis(H, start, end, X, top, bottom) {
    if (spanHours(ctx) > 24) {
      const midnight = (t, add = 0) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime(); };
      for (let day = midnight(start); day < end; day = midnight(day, 1)) {
        if (day > start) svg.append(el("line", { x1: X(day), x2: X(day), y1: top, y2: bottom, class: "grid" }));
        const a = X(day), b = X(midnight(day, 1));
        if (b - a > 28) svg.append(el("text", { x: (a + b) / 2, y: H - 2, "text-anchor": "middle" }, weekdayShort(ctx.hass, new Date(day), (h, k) => ctx.t(k))));
      }
      return;
    }
    for (let i = 0; i <= 4; i++) {
      const t = start + i * 6 * HOUR;
      if (i > 0 && i < 4) svg.append(el("line", { x1: X(t), x2: X(t), y1: top, y2: bottom, class: "grid" }));
      const label = i === 4 ? ctx.t("card.flow.at_now") : formatDate(ctx.hass, new Date(t), { hour: "2-digit", minute: "2-digit" });
      svg.append(el("text", { x: X(t), y: H - 2, "text-anchor": i === 4 ? "end" : i ? "middle" : "start" }, label));
    }
  }

  function update(c) {
    ctx = c;
    const week = spanHours(ctx) > 24;
    body.querySelector("[data-note]").textContent = ctx.t(week ? "card.flow.last_week" : "card.flow.last_day");
    svg.setAttribute("aria-label", ctx.t(week ? "card.flow.chart_week" : "card.flow.chart_day"));
    draw();
    const ask = flowHistory(ctx.hass, ctx.flow, spanHours(ctx), now().getTime());
    if (ask !== asked) {
      asked = ask;
      ask.then((r) => { if (asked === ask) { rows = r; draw(); } });
    }
  }

  update(ctx);
  // The history is asked for at most every five minutes: any reading's change is the occasion.
  return { update, destroy() { asked = null; stop(); body.remove(); }, entities: [ctx.flow?.home].filter(Boolean) };
}
