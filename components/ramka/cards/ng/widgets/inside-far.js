// Inside across the room (v14 O2): the rooms' mean as the hero, today's range as the title's note
// ("19.7–21.5° today"), the day's mean curve as a soft area along the foot, and a tint of the mean
// from the top-left corner (widgets/climate-tint.js). The outside is its own card (widgets/sky.js).
// The card is the size container: the hero follows its height and width, so a short WebView
// shrinks it instead of cutting it off. A tap opens Climate.
//
//   opts: { rooms: [{id, name, temperature, humidity?}], showHumidity?: boolean, now?: () => Date }
import { attach, esc, header, value, numberOf } from "./base.js";
import { pathOf } from "./chart.js";
import { hourly, meanLine } from "./history.js";
import { tint, todayOf, curvePoints } from "./climate-tint.js";
import { rangeText } from "./climate-data.js";

const CSS = `
:host([data-far]) { padding: 20px 26px; container-type: size; container-name: card; }
.glow { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(90% 110% at 0% 0%, var(--glow), transparent 70%); }
svg.crv { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: min(calc(var(--h-scr-curve) * .7), 30cqh); pointer-events: none; }
svg.crv .ln { fill: none; stroke-width: 3px; vector-effect: non-scaling-stroke; }
.ct { position: relative; justify-content: space-between; }
.ct b { font-size: var(--t-title-far); font-weight: 400; color: var(--muted); line-height: 1.2; }
.ct span[data-note] { font-size: var(--t-note-far); color: var(--faint); }
.hero { position: relative; margin-top: 6px; white-space: nowrap; font-weight: 200; letter-spacing: -0.06em; line-height: 1; font-variant-numeric: tabular-nums;
  font-size: min(var(--v-in-far), calc(100cqh - 1.2 * var(--t-title-far) - 6px), calc((100cqw - 4px) / 2.3)); }
.inside-line { display:flex; align-items:center; gap:3cqw; justify-content:space-between; }
.inside-line .hero { font-weight:200; font-size:min(var(--v-in-far),calc(82cqh - var(--t-title-far)),25cqw); }
.rh { display:flex; align-items:center; gap:.18em; color:var(--out); font-size:min(10cqw,26cqh); letter-spacing:-.04em; font-weight:450; }
.rh[hidden] { display:none; }
.rh svg { width:.7em; fill:currentColor; }
.hero small { position: relative; top: -1.05em; font-size: .36em; color: var(--muted); letter-spacing: 0; margin-left: .04em; }
`;

const mean = (vs) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : null);

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "climate";
  host.dataset.far = "";
  const rooms = (opts.rooms ?? []).filter((r) => r.temperature);
  const ids = rooms.map((r) => r.temperature);
  const humidity = opts.showHumidity ? rooms.map(r => r.humidity).filter(Boolean) : [];
  const now = () => opts.now?.() ?? new Date();
  let rows = null, asked = null;
  body.innerHTML = `<i class="glow"></i>
    <svg class="crv" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0"/><stop offset="1" stop-opacity="0"/></linearGradient></defs><path class="ar" fill="url(#g)"/><path class="ln"/></svg>
    ${header(ctx.t("ng.ambient.inside"), "", false)}<div class="hero"></div>`;
  const q = (s) => body.querySelector(s);

  if (humidity.length) {
    const line = document.createElement("div");
    line.className = "inside-line";
    line.append(q(".hero"));
    line.insertAdjacentHTML("beforeend", '<div class="rh"><svg viewBox="0 0 20 26" aria-hidden="true"><path d="M10 1C7 6 1 12 1 16a9 9 0 0018 0C19 12 13 6 10 1Z"/></svg><span></span></div>');
    body.append(line);
  }

  const current = () => mean(ids.map((id) => numberOf(ctx.state(id))).filter((v) => v != null));

  function draw() {
    const v = current();
    if (humidity.length) {
      const rh = mean(humidity.map(id => numberOf(ctx.state(id))).filter(n => n != null));
      q(".rh").hidden = rh == null;
      q(".rh span").textContent = rh == null ? "" : value(rh) + "%";
      q(".rh").setAttribute("aria-label", ctx.t("ng.climate.humidity") + " " + q(".rh span").textContent);
    }
    const temperature = v != null && opts.showHumidity
      ? v.toLocaleString(ctx.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : value(v, 1);
    q(".hero").innerHTML = v == null ? "—" : `${esc(temperature)}<small>°</small>`;
    host.style.setProperty("--glow", tint(v, 0.26));
    // Today: the rooms' hourly means averaged, then the mean now.
    const line = rows ? meanLine(rows, ids) : [];
    const hours = rows ? [...new Set(ids.flatMap((id) => (rows[id] ?? []).map((r) => r.t)))].sort((a, b) => a - b) : [];
    const day = todayOf(hours.map((t, i) => ({ t, mean: line[i] })), v, now());
    const vals = day?.points.map((p) => p[1]) ?? [];
    q("[data-note]").textContent = vals.length > 1
      ? ctx.t("ng.ambient.range_today", { range: rangeText(ctx, Math.min(...vals), Math.max(...vals)) }) : "";
    const [ar, ln] = body.querySelectorAll("svg.crv path");
    const stops = body.querySelectorAll("svg.crv stop");
    if (vals.length < 2) { ar.removeAttribute("d"); ln.removeAttribute("d"); return; }
    const lo = Math.min(...vals) - 0.5, hi = Math.max(...vals) + 0.3;
    const d = pathOf(curvePoints(day.points, { x0: 0, x1: 100, y0: 6, y1: 37, lo, hi, h0: day.points[0][0], h1: day.points.at(-1)[0] }));
    ar.setAttribute("d", `${d} L100 40 L0 40Z`);
    ln.setAttribute("d", d);
    ln.style.stroke = tint(v, 0.85);
    stops[0].style.stopColor = tint(v);
    stops[0].style.stopOpacity = "0.3";
    stops[1].style.stopColor = tint(v);
  }

  function update(c) {
    ctx = c;
    draw();
    // The statistics, at most every 5 minutes (history.js keeps the answer); drawn when they arrive.
    const ask = hourly(ctx.hass, ids, now().getTime());
    if (ask !== asked) {
      asked = ask;
      ask.then((r) => { if (asked === ask) { rows = r; draw(); } });
    }
  }

  update(ctx);
  return { update, destroy() { body.remove(); }, entities: [...ids, ...humidity] };
}
