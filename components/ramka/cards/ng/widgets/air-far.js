// Air across the room (v14 O2): the Dashboard Home's Air card (co2-bars near the sofa) scaled up
// for distance: "Air" with the status as its grey note, one large value with its unit ("ppm CO₂"),
// a calm sparkline of the last 24 hours with a soft fill, the raised limit dashed and a dot at now.
// Colour is state: only a value above the high limit turns coral. With several rooms the headline
// is the worst (the highest CO₂) room: its value, its name in the note ("raised · Office"), its
// sparkline, and the range across the rooms as a second note ("640–1240 ppm"). The card is the size
// container: the value follows its height, and a short card leaves out the sparkline first (the
// cq units measure its content box).
//
//   opts: { rooms: [{id, name, co2?}], limits?: {raised, high} (input_number ids), now?: () => Date }
import { attach, esc, header, value, numberOf, limitsOf, co2Level, onResize, roomName, CO2_SCALE } from "./base.js";
import { spark } from "./chart.js";
import { overviewAir } from "./air-data.js";
import { hourly, hourPoints } from "./history.js";

const CSS = `
:host([data-far]) { padding: 20px 30px 8px 28px; container-type: size; container-name: card; --spark: 58px; }
.ct b { font-size: var(--t-title-far); font-weight: 500; line-height: 1.2; }
.ct span[data-note] { font-size: var(--t-title-far); }
.ct span[data-range] { margin-left: auto; font-size: var(--t-note-far); color: var(--faint); }
.ct span[data-range]:empty { display: none; }
.ct span[data-range]:not(:empty) + .go { margin-left: 0; }
.ct .go svg.i { width: 28px; height: 28px; }
.score { display: flex; align-items: baseline; gap: 14px; margin-top: 8px; white-space: nowrap; }
.score b { font-weight: 250; letter-spacing: -0.05em; line-height: 1; font-variant-numeric: tabular-nums;
  font-size: min(var(--v-air-far), calc(100cqh - 1.2 * var(--t-title-far) - var(--spark) - 2px), 30cqw); }
.score span { font-size: var(--t-label-far); color: var(--muted); }
.score.high b { color: var(--alert); }
svg.spark { position: absolute; left: 0; right: 0; bottom: 8px; width: 100%; height: calc(var(--spark) - 8px); overflow: visible; }
svg.spark .ln { stroke-width: 2.5px; }
svg.spark circle { r: 6px; stroke: var(--card-tone); stroke-width: 3px; }
@container card (max-width: 660px) {
  .ct { gap: 8px; }
  .ct b, .ct span[data-note] { font-size: min(var(--t-title-far), 4cqw); }
  .ct span[data-range] { flex: none; font-size: min(var(--t-note-far), 3.5cqw); }
}
/* A short card: the value first, no sparkline. */
@container card (max-height: 170px) { svg.spark { display: none; } .score b { --spark: 0px; } }
`;


export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "air";
  host.dataset.far = "";
  const rooms = (opts.rooms ?? []).filter((r) => r.co2);
  const access = overviewAir(ctx, opts.rooms ?? []);
  let lastScope;
  const limitIds = [opts.limits?.raised, opts.limits?.high, ...access.switches].filter(Boolean);
  const now = () => opts.now?.() ?? new Date();
  let rows = null, asked = null, worst = null;
  body.innerHTML = `${header(ctx.t("ng.rail.air"), "")}
    <div class="score"><b></b><span>${esc(ctx.t("ng.ambient.ppm_co2"))}</span></div>
    <svg class="spark" preserveAspectRatio="none" role="img"></svg>`;
  body.querySelector(".ct .go").insertAdjacentHTML("beforebegin", "<span data-range></span>");
  const q = (s) => body.querySelector(s);
  const svg = q("svg.spark");
  const stopResize = onResize(svg, () => draw());

  // Prefer the highest live value. With only one visible source its
  // history is still unambiguous when the current reading drops out.
  function worstRoom() {
    let best = null, bestV = -Infinity;
    const visible = [];
    for (const r of rooms) {
      if (!access.visible(ctx, r)) continue;
      visible.push(r);
      const v = numberOf(ctx.state(r.co2));
      if (v != null && v > bestV) { best = r; bestV = v; }
    }
    return best ?? (visible.length === 1 ? visible[0] : null);
  }

  function draw() {
    if (!worst || !access.visible(ctx,worst)) { svg.replaceChildren(); return; }
    const { raised, high } = limitsOf(ctx, opts.limits);
    const v = numberOf(ctx.state(worst.co2));
    const points = hourPoints(rows?.[worst.co2], v, now().getTime());
    const vals = points.map(p => p[1]);
    svg.setAttribute("aria-label", ctx.t("ng.ambient.chart_co2", { limit: raised }));
    spark(svg, vals, co2Level(v, { raised, high }) === "high" ? "var(--alert)" : "var(--s3)",
      { points, levels: { raised, high, base: "var(--s3)" }, lo: CO2_SCALE.lo, hi: Math.max(900, ...vals.map((x) => x + 100)), limit: raised });
    if (v == null) svg.querySelector("circle")?.remove();
  }

  function update(c) {
    ctx = c;
    const scope = access.scope(ctx);
    if (scope !== lastScope) { rows = null; asked = null; lastScope = scope; }
    const limits = limitsOf(ctx, opts.limits);
    const next = worstRoom();
    if (next !== worst) { worst = next; rows = null; asked = null; }
    const v = worst ? numberOf(ctx.state(worst.co2)) : null;
    const level = co2Level(v, limits);
    // No status word (the value's colour is the status); with several rooms the worst one past a
    // limit is named, so the value has its room.
    const past = level === "raised" || level === "high";
    q("[data-note]").textContent = rooms.length > 1 && worst && past ? roomName(worst) : "";
    const vals = rooms.filter(r => access.visible(ctx,r)).map((r) => numberOf(ctx.state(r.co2))).filter((x) => x != null);
    q("[data-range]").textContent = rooms.length > 1 && vals.length > 1
      ? ctx.t("ng.ambient.ppm_range", { lo: value(Math.min(...vals), 0), hi: value(Math.max(...vals), 0) }) : "";
    q(".score").classList.toggle("high", level === "high");
    q(".score b").textContent = value(v, 0);
    draw();
    // The worst room's 24 hours, at most every 5 minutes (history.js keeps the answer).
    const ask = worst ? hourly(ctx.hass, [worst.co2], now().getTime(), lastScope) : null;
    if (ask && ask !== asked) {
      asked = ask;
      const room = worst;
      ask.then((r) => { if (asked === ask && worst === room && lastScope === access.scope(ctx)) { rows = r; draw(); } });
    }
  }

  update(ctx);
  return {
    update,
    destroy() { asked = null; stopResize(); body.remove(); },
    entities: [...rooms.map((r) => r.co2), ...limitIds],
  };
}
