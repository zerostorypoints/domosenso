// What electricity costs: today large with the two weeks before as bars, per hour now, this week and
// this month, and the value of what was sold. Without fixed fees, and the card says so.
//
//   type: custom:energy-cost-card
//
// The days come from the statistics of sensor.energy_cost_today. The meters of the week and the month
// begin with the installation; where the statistics reach further back, their days are added up instead.
import { attach, esc, header, numberOf } from "./lib/base.js";
import { define } from "./lib/context.js";
import { before, daysOf, midnight, today as todayOf } from "./lib/days.js";
import { formatDate } from "./lib/i18n.js";
import { amount, moneyUnit } from "./lib/level.js";

const RATE = "sensor.energy_cost_rate", MAIN = "sensor.energy_main_source", TODAY = "sensor.energy_cost_today";
const ITEMS = [["today", TODAY], ["week", "sensor.energy_cost_week"], ["month", "sensor.energy_cost_month"], ["sold", "sensor.energy_sold_value_week"]];
const SOURCES = ["solar", "battery", "grid"];
const SHOWN = 14;

const CSS = `
:host { justify-content: center; }
.lead { display: flex; align-items: flex-end; gap: 28px; margin-top: 12px; }
.lead .hist { flex: 1; min-width: 0; }
.lead b { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.04em; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.lead span, .items span { display: block; font-size: var(--t-sub); color: var(--muted); overflow-wrap: anywhere; }
.lead > [data-item] { white-space: nowrap; }
.lead > [data-item] span { margin-bottom: 6px; }
.lead .axis span { font-size: var(--t-cap); color: var(--faint); }
.bars { display: flex; align-items: flex-end; gap: 3px; height: 48px; }
.bars i { flex: 1 1 0; min-width: 2px; border-radius: 2px 2px 0 0; background: var(--s1); opacity: .4; }
.bars i[data-day="today"] { opacity: 1; }
.axis { display: flex; justify-content: space-between; font-size: var(--t-cap); color: var(--muted); margin-top: 4px; }
.items { display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); align-items: end; gap: 8px 14px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.items span { display: block; font-size: var(--t-sub); color: var(--muted); overflow-wrap: anywhere; }
.items b { font-size: var(--v-xs); font-weight: 300; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.lead small, .items small { font-size: var(--t-sub); color: var(--muted); }
.foot { margin-top: 8px; font-size: var(--t-cap); color: var(--muted); }
.empty { color: var(--muted); font-size: var(--t-body); margin-top: 10px; }`;

// The meters begin with the installation, not with the week: a start that is not a midnight is said.
function countedSince(ctx) {
  const reset = ctx.state(ITEMS[1][1]).attrs.last_reset;
  const d = reset ? new Date(reset) : null;
  if (!d || Number.isNaN(d.getTime()) || (d.getHours() === 0 && d.getMinutes() === 0)) return "";
  return ctx.t("card.cost.counted", { time: formatDate(ctx.hass, d, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) });
}

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    let rows = [], asked = null, dead = false;
    function draw() {
      const c = ctx, now = new Date(), rate = c.state(RATE), main = c.state(MAIN).value, days = before(rows, now), today = todayOf(c, TODAY, rows, now);
      const starts = { week: midnight(now, (now.getDay() + 6) % 7), month: new Date(now.getFullYear(), now.getMonth(), 1).getTime() };
      // The days' sum where they reach back to the period's first day; else null, and the meter stands.
      const summed = (k) => (starts[k] && today != null && days.length && (days[0].t <= starts[k] || starts[k] === midnight(now))
        ? days.filter((d) => d.t >= starts[k]).reduce((a, d) => a + d.v, today) : null);
      const cell = (k, label, v, unit) => `<div data-item="${k}"><span>${esc(label)}</span>
        <b>${esc(amount(c, v, 2))}</b> <small>${esc(moneyUnit(c, unit))}</small></div>`;
      const unitOf = (s) => s.attrs.unit_of_measurement;
      const cells = [
        // Sold energy nobody has given a price is not worth 0.00: it is left out.
        ...ITEMS.filter(([k, id]) => c.state(id).there && !(k === "sold" && c.state("sensor.energy_sell_value").attrs.mode === "none")).map(([k, id]) => cell(k, c.t(`card.cost.${k}`), (k === "today" ? today : summed(k)) ?? numberOf(c.state(id)), unitOf(c.state(id)))),
        ...(rate.there ? [cell("rate", [c.t("card.cost.now"), SOURCES.includes(main) ? c.t(`card.cost.from.${main}`) : ""].filter(Boolean).join(" "), numberOf(rate), unitOf(rate))] : []),
      ];
      let bars = "";
      if (days.length && today != null) {
        const by = new Map(days.map((d) => [new Date(d.t).toDateString(), d.v]));
        const shown = Array.from({ length: SHOWN }, (_, i) => { const t = midnight(now, SHOWN - 1 - i); return { t, v: i === SHOWN - 1 ? today : by.get(new Date(t).toDateString()) ?? 0, last: i === SHOWN - 1 }; });
        const top = Math.max(...shown.map((d) => d.v), 0.01);
        bars = `<div class="hist"><div class="bars" role="img" aria-label="${esc(c.t("card.cost.days"))}">${shown.map((d) =>
          `<i data-day="${d.last ? "today" : new Date(d.t).getDate()}" style="height:${Math.max(3, (100 * d.v) / top).toFixed(0)}%" title="${esc(`${formatDate(c.hass, new Date(d.t), { day: "numeric", month: "short" })}: ${amount(c, d.v, 2)}`)}"></i>`).join("")}</div>
          <div class="axis"><span>${esc(formatDate(c.hass, new Date(shown[0].t), { day: "numeric", month: "short" }))}</span><span>${esc(c.t("card.cost.top", { money: `${amount(c, top, 2)} ${moneyUnit(c, unitOf(c.state(TODAY)))}` }))}</span><span>${esc(c.t("card.flow.today"))}</span></div></div>`;
      }
      const counted = summed("week") == null ? countedSince(c) : "";
      const note = c.t(c.state("sensor.energy_home_power").attrs.measured_by === "inverter" ? "card.cost.estimate" : "card.cost.fees");
      body.innerHTML = header(c.t("card.cost.title"), cells.length ? note : "")
        + (cells.length ? `<div class="lead">${cells[0]}${bars}</div>${cells.length > 1 ? `<div class="items">${cells.slice(1).join("")}</div>` : ""}${counted ? `<div class="foot">${esc(counted)}</div>` : ""}` : `<div class="empty">${esc(c.t("card.cost.missing"))}</div>`);
    }
    function update(c) {
      ctx = c;
      const ask = daysOf(c.hass, TODAY);
      if (ask !== asked) { asked = ask; ask.then((r) => { if (!dead && asked === ask && (r.length || rows.length)) { rows = r; draw(); } }); }
      draw();
    }
    update(ctx);
    return { update, destroy() { dead = true; body.remove(); } };
  },
};

define("energy-cost-card", { reads: [RATE, MAIN, "sensor.energy_price_now", ...ITEMS.map(([, id]) => id)], content, size: 3, description: "What electricity costs now, today and in the days before" });
