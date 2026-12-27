// The parts beside the chart: `now` (what the home uses and from which source), `today` (the day's
// counters and the use split by source) and `battery` (its level and whether it gives, charges or
// waits). Each is a module of its own ({mount}).
import { attach, esc, header, numberOf, onResize, value } from "./base.js";
import { el, size } from "./chart.js";
import { batteryNow, COLOR, flowHistory, mainOf, powerIds, powerText, sourcesOf, splitNow, todayBySource } from "./data.js";
import { amount } from "./level.js";

const BIG = `
.big { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.035em; line-height: 1; margin-top: 14px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.big small { font-size: var(--v-xs); color: var(--muted); letter-spacing: 0; margin-left: 4px; }
`;
const big = ({ v, unit }) => `${esc(v)}${unit ? `<small>${esc(unit)}</small>` : ""}`;

// What keeps a card's history: asked again as the chart asks, from the same cache.
function dayRows(draw) {
  let asked = null, rows = [];
  return {
    rows: () => rows,
    ask(ctx, now) {
      const ask = flowHistory(ctx.hass, ctx.flow, 24, now);
      if (ask === asked) return;
      asked = ask;
      ask.then((r) => { if (asked === ask) { rows = r; draw(); } });
    },
    stop() { asked = null; },
  };
}

export const now = {
  mount(host, ctx) {
    const flow = ctx.flow, sources = sourcesOf(flow);
    const body = attach(host, `${BIG}
.src { display: flex; flex-direction: column; gap: 16px; margin-top: 20px; }
.src .r { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; align-items: baseline; gap: 6px 10px; color: var(--muted); }
.src .r.main { color: var(--text); }
.src i { width: 10px; height: 10px; border-radius: 3px; align-self: center; }
.src .n { font-size: var(--t-body); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.src .r.main .n { font-weight: 600; }
.src .v { font-size: var(--v-xs); font-weight: 300; font-variant-numeric: tabular-nums; white-space: nowrap; }
.src .v small { font-size: var(--t-sub); color: var(--muted); margin-left: 3px; }
.src .bar { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: var(--chip); overflow: hidden; }
.src .bar b { display: block; height: 100%; border-radius: 3px; }`);
    body.innerHTML = `${header(ctx.t("card.flow.now"), ctx.t("card.flow.home_uses"))}<div class="big"></div><div class="src"></div>`;
    function update(c) {
      ctx = c;
      const s = splitNow(ctx), main = mainOf(s);
      body.querySelector(".big").innerHTML = big(powerText(s?.home, ctx));
      body.querySelector(".src").innerHTML = sources.map((k) => {
        const p = powerText(s?.[k], ctx);
        const share = s?.home > 0 ? (100 * s[k]) / s.home : 0;
        return `<div class="r${k === main ? " main" : ""}" data-source="${k}"><i style="background:${COLOR[k]}"></i><span class="n">${esc(ctx.t(`card.flow.from.${k}`))}</span>
          <span class="v">${big(p)}</span><div class="bar"><b style="width:${share.toFixed(0)}%;background:${COLOR[k]}"></b></div></div>`;
      }).join("");
    }
    update(ctx);
    return { update, destroy() { body.remove(); }, entities: powerIds(flow) };
  },
};

export const today = {
  mount(host, ctx, opts = {}) {
    const flow = ctx.flow, sources = sourcesOf(flow);
    const at = () => (opts.now?.() ?? new Date()).getTime();
    const items = ["used", "solar", "bought", "sold"].filter((k) => flow.today?.[k]);
    const body = attach(host, `
.kv { display: grid; grid-auto-flow: var(--energy-kv-flow, column); grid-template-columns: var(--energy-kv-columns, none); grid-auto-columns: minmax(0, 1fr); gap: 16px; margin-top: 12px; }
.kv span { display: block; font-size: var(--t-sub); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kv b { font-size: var(--v-s); font-weight: 300; letter-spacing: -0.03em; line-height: 1.15; font-variant-numeric: tabular-nums; white-space: nowrap; }
.kv small { font-size: var(--t-sub); color: var(--muted); margin-left: 4px; }
.mix { display: flex; gap: 2px; height: 6px; margin-top: 14px; flex: none; }
.mix i { border-radius: 3px; min-width: 2px; }
.mix-l { display: flex; gap: 6px 18px; margin-top: 6px; font-size: var(--t-cap); color: var(--muted); white-space: nowrap; overflow: hidden; }
.mix-l:empty, .mix:empty { display: none; }`);
    body.innerHTML = `${header(ctx.t("card.flow.today"), "")}<div class="kv"></div><div class="mix" aria-hidden="true"></div><div class="mix-l"></div>`;
    const day = dayRows(() => draw());
    function draw() {
      body.querySelector(".kv").innerHTML = items.map((k) => {
        const s = ctx.state(flow.today[k]);
        return `<div data-item="${k}"><span>${esc(ctx.t(`card.flow.${k}`))}</span><b>${esc(amount(ctx, numberOf(s), 1))}</b><small>${esc(s.attrs?.unit_of_measurement ?? "kWh")}</small></div>`;
      }).join("");
      const sum = todayBySource(day.rows(), at());
      const all = sources.reduce((a, k) => a + sum[k], 0);
      const shares = all > 0 ? sources.map((k) => ({ k, p: (100 * sum[k]) / all })).filter((x) => x.p >= 0.5) : [];
      body.querySelector(".mix").innerHTML = shares.map(({ k, p }) => `<i style="flex:${p.toFixed(1)} 1 0;background:${COLOR[k]}"></i>`).join("");
      body.querySelector(".mix-l").innerHTML = shares.map(({ k, p }) => `<span data-share="${k}">${esc(ctx.t(`card.flow.source.${k}`))} ${value(p, 0)} %</span>`).join("");
    }
    function update(c) { ctx = c; draw(); day.ask(ctx, at()); }
    update(ctx);
    return { update, destroy() { day.stop(); body.remove(); }, entities: items.map((k) => flow.today[k]) };
  },
};

// Below this the battery is waiting: an inverter reports a few watts either way at rest.
export const IDLE_W = 30;
export const batteryState = (w) => (w == null ? null : w > IDLE_W ? "gives" : w < -IDLE_W ? "charges" : "waits");

export const battery = {
  mount(host, ctx, opts = {}) {
    const flow = ctx.flow;
    const at = () => (opts.now?.() ?? new Date()).getTime();
    const body = attach(host, `${BIG}
svg.bl { display: block; width: 100%; flex: 1; min-height: 0; margin-top: 12px; overflow: visible; }`);
    body.innerHTML = `${header(ctx.t("card.flow.battery"), "")}<div class="big"></div><svg class="bl" role="img" aria-label="${esc(ctx.t("card.flow.level_day"))}"></svg>`;
    const svg = body.querySelector("svg.bl");
    const day = dayRows(() => draw());
    const stop = onResize(svg, () => draw());
    function draw() {
      svg.replaceChildren();
      const [W, H] = size(svg);
      const vals = day.rows().map((r) => r.level).filter((v) => v != null);
      if (!W || vals.length < 2) return;
      // The whole scale, 0 to 100 %: how full it is, not how much it moved.
      // Straight pieces: a smooth curve would swing past empty or full where the level jumps.
      const d = `M${vals.map((v, i) => `${((W * i) / (vals.length - 1)).toFixed(1)} ${(H - 2 - ((H - 4) * v) / 100).toFixed(1)}`).join(" L")}`;
      svg.append(el("line", { x1: 0, x2: W, y1: H - 1, y2: H - 1, class: "grid" }),
        el("path", { d: `${d} L${W} ${H} L0 ${H}Z`, fill: COLOR.battery, style: "opacity: var(--chart-fill-opacity)" }),
        el("path", { d, class: "ln", stroke: COLOR.battery }));
    }
    function update(c) {
      ctx = c;
      const level = flow.battery_level ? numberOf(ctx.state(flow.battery_level)) : null;
      const w = batteryNow(ctx), state = batteryState(w), p = powerText(w == null ? null : Math.abs(w), ctx);
      body.querySelector(".big").innerHTML = flow.battery_level ? big({ v: value(level, 0), unit: "%" }) : big(p);
      body.querySelector("[data-note]").textContent = !state ? "" : state === "waits" ? ctx.t("card.flow.waits") : ctx.t(`card.flow.${state}`, { power: `${p.v} ${p.unit}` });
      day.ask(ctx, at());
    }
    update(ctx);
    return { update, destroy() { day.stop(); stop(); body.remove(); }, entities: [flow.battery, flow.battery_level].filter(Boolean) };
  },
};
