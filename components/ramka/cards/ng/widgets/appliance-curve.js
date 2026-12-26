// The power of a machine with a meter since its start, drawn as the Air page draws a reading: one thin line, the most and
// the least it drew beside it, the clock under it. Large cards and tiles (pages/appliances.js) share it; a small one is
// the line and its two numbers alone.
import { esc } from "./base.js";
import { clock } from "./appliance-data.js";
import { drawRun, timesOf } from "./appliance-run.js";

export const CURVE_CSS = `
.pwr { display: flex; flex-direction: column; min-width: 0; min-height: 0; --axis: 74px; }
.pwr[hidden] { display: none; }
.pwr :is(b, em) { font-weight: 400; font-style: normal; }
.pwr .plot { flex: 1; display: block; min-height: 0; position: relative; margin-left: var(--axis); }
.pwr .plot > :is(svg, .marks) { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: visible; }
.pwr .marks em { position: absolute; right: 100%; margin-right: 12px; transform: translateY(-50%); font-size: var(--t-sub); line-height: 1; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.pwr .ln { fill: none; stroke: var(--live); stroke-width: 2px; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.pwr .plot > i { position: absolute; left: 100%; top: var(--y); width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--live); }
`;
export const CURVE_HTML = '<span class="curve pwr" aria-hidden="true" hidden><span class="hd"></span><span class="plot"><span class="marks"></span><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path class="ln"/></svg><i></i></span><span class="when"></span></span>';

// What was written, not what stands there: a browser gives a hard space back as an entity.
const written = new WeakMap();
export function html(el, inner) { if (written.get(el) !== inner) { el.innerHTML = inner; written.set(el, inner); } }
export const clockHtml = (first, between, last) => `<b>${esc(first)}</b>${between.map(([word, x]) => `<b style="left:${x.toFixed(2)}%" class="at">${esc(word)}</b>`).join("")}<b>${esc(last)}</b>`;

// Draws the run; false, and nothing there, where it has no two readings.
export function writeCurve(ctx, el, run, m, now) {
  const reading = ctx.hass.states[m.readings.power], live = m.state === "done" ? NaN : parseFloat(reading?.state);
  // The run is up to a minute old: what is measured now closes the line.
  const unit = reading?.attributes?.unit_of_measurement ?? "", kilo = unit === "kW";
  const drawn = drawRun(run && Number.isFinite(live) ? { ...run, power: [...run.power, { t: run.to, v: live }] } : run, kilo ? .1 : 100);
  el.hidden = !drawn;
  if (!drawn) return false;
  const [head, plot, foot] = el.children, [marks, svg, dot] = plot.children, at = (t) => clock(ctx, new Date(t), now);
  html(head, esc(ctx.t("ng.appliances.room.curve")));
  html(marks, drawn.marks.map(({ v, y }) => `<em style="top:${y}%">${esc(`${v.toLocaleString(ctx.lang, { maximumFractionDigits: kilo ? 2 : v < 10 ? 1 : 0, useGrouping: false })}\u00a0${unit}`)}</em>`).join(""));
  svg.firstElementChild.setAttribute("d", drawn.line);
  dot.hidden = m.state === "done" || drawn.last === null;
  if (!dot.hidden) dot.style.setProperty("--y", `${drawn.last}%`);
  html(foot, clockHtml(at(run.from), timesOf(run).map(({ t, x }) => [at(t), x]), m.state === "done" ? at(run.to) : ctx.t("ng.appliances.room.now")));
  return true;
}
