// Whether now is a good moment for the washing or the dishwasher, large enough to read from across the
// kitchen. A tap turns the card over: each load's reason and the coming prices as bars.
//
//   type: custom:energy-advice-card
//
// The verdicts are worked out by sensor.energy_advice; this card only says them. Each has its own
// symbol and words, so its colour is never the only sign.
import { attach, esc, header, value, ROWS_CSS, rowHtml } from "./lib/base.js";
import { define } from "./lib/context.js";
import { machineName } from "./lib/device-list.js";
import { formatDate } from "./lib/i18n.js";
import { busy, doingWords, runningIds, runningOf } from "./lib/running.js";
import { adviceOf, amount, levelNow, moneyUnit, TONE } from "./lib/level.js";

const ADVICE = "sensor.energy_advice", APPLIANCES = "sensor.energy_appliances", PRICE = "sensor.energy_price_now", AHEAD = "sensor.energy_price_ahead";
const VERDICTS = ["now", "wait", "any", "unknown"];
const REASONS = ["sun", "cheap_zone", "dear_zone", "battery", "flat", "missing"];
const NAMED = ["dishwasher", "washer", "dryer", "oven", "coffee", "climate"];
const DAY = 24 * 3600e3;

const SYMBOL = {
  now: '<circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5l3 3 6-6.5"/>',
  wait: '<circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2.5"/>',
  any: '<path d="M4 9h16M4 15h16"/>',
  unknown: '<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.1-1.5 2.3M12 18.2v.1"/>',
};

const CSS = `
.face { display: flex; flex-direction: column; flex: 1; min-height: 0; cursor: pointer; outline-offset: 6px; }
.front { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 32px; flex: 1; margin-top: 8px; }
.head { display: flex; align-items: center; gap: 18px; flex: 6 1 340px; min-width: 0; }
.head svg { width: 30px; height: 30px; flex: none; align-self: flex-start; margin-top: 3px; fill: none; stroke: var(--tone); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.head b { display: block; font-size: var(--v-s); font-weight: 300; letter-spacing: -0.03em; line-height: 1.12; }
.head span { display: block; font-size: var(--t-body); color: var(--muted); margin-top: 8px; }
${ROWS_CSS}
.rows { flex: 1 1 250px; }
.back { display: flex; flex-wrap: wrap; gap: 14px 32px; flex: 1; margin-top: 10px; }
.why { display: grid; align-content: start; gap: 6px; flex: 1 1 260px; font-size: var(--t-body); }
.why .n { color: var(--muted); }
.prices { display: flex; flex-direction: column; flex: 1 1 260px; min-height: 96px; }
.bars { display: flex; align-items: flex-end; gap: 2px; flex: 1; min-height: 56px; }
.bars i { background: var(--s1); border-radius: 2px 2px 0 0; min-width: 1px; }
.axis { display: flex; justify-content: space-between; gap: 12px; font-size: var(--t-cap); color: var(--muted); margin-top: 4px; }
.empty { color: var(--muted); font-size: var(--t-body); margin-top: 10px; }`;

const clock = (ctx, d) => formatDate(ctx.hass, d, { hour: "2-digit", minute: "2-digit" });
const later = (d) => { const n = new Date(); return d >= new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1); };
const startOf = (load) => { const d = load.start ? new Date(load.start) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

function loadsOf(ctx) {
  const s = ctx.state(ADVICE);
  const all = runningOf(ctx), of = (id) => all.find((a) => a.id === id);
  return Array.isArray(s.attrs.loads) ? s.attrs.loads.filter((l) => l && VERDICTS.includes(l.verdict)).map((l) => { const a = of(l.id); return { ...l, label: l.label ?? a?.label ?? null, kind: a?.kind ?? null, busy: busy(a), doing: doingWords(ctx, a) }; }) : [];
}
// The first load that can start now, else the earliest wait, else any time, else not known.
function leading(loads) {
  const waits = loads.filter((l) => l.verdict === "wait").sort((a, b) => (startOf(a) ?? Infinity) - (startOf(b) ?? Infinity));
  return loads.find((l) => l.verdict === "now") ?? waits[0] ?? loads.find((l) => l.verdict === "any") ?? loads[0];
}
const nameOf = (ctx, l) => l.label ?? (NAMED.includes(l.id) ? ctx.t(`card.advice.load.${l.id}`) : l.kind ? machineName(ctx, { id: l.id, kind: l.kind }) : l.id);
const reasonOf = (ctx, l) => (REASONS.includes(l.reason) ? ctx.t(`card.advice.reason.${l.reason}`) : "");

function savingOf(ctx, l) {
  if (!(l.saving >= 0.05)) return "";
  const money = `${amount(ctx, l.saving, 2)} ${moneyUnit(ctx, String(ctx.state(PRICE).attrs.unit_of_measurement ?? "").split("/")[0])}`.trim();
  return ctx.t(l.verdict === "now" ? "card.advice.saves_up_to" : "card.advice.saves", { money });
}
// No time is better than now: what is left to say is what electricity costs now, or what helps.
function anyTime(ctx, l, level) {
  if (l.reason === "sun" || l.reason === "battery") return ctx.t(`card.advice.anytime.${l.reason}`);
  return ctx.t(level === "cheap" || level === "dear" ? `card.advice.anytime.${level}` : "card.advice.any");
}
function headline(ctx, l, level) {
  if (l.verdict === "any") return anyTime(ctx, l, level);
  if (l.verdict !== "wait") return ctx.t(`card.advice.${l.verdict}`);
  const start = startOf(l);
  if (!start) return ctx.t("card.advice.wait_open");
  const time = clock(ctx, start);
  return ctx.t("card.advice.wait", { time: later(start) ? ctx.t("card.advice.tomorrow", { time }) : time });
}
function shortly(ctx, l, level) {
  if (l.busy) return l.doing;
  if (l.verdict === "any" && level && level !== "flat") return ctx.t(`card.now.load.${adviceOf(ctx, l, level).key}`);
  if (l.verdict !== "wait") return ctx.t(`card.advice.row.${l.verdict}`);
  const start = startOf(l);
  if (!start) return ctx.t("card.advice.row.wait_open");
  return ctx.t(later(start) ? "card.advice.row.tomorrow" : "card.advice.row.wait", { time: clock(ctx, start) });
}

function front(ctx, loads) {
  // The headline is about a load that can still be started.
  const free = loads.filter((l) => !l.busy);
  // Nothing left to start: what the first one does stands in the place of the advice.
  const lead = free.length ? leading(free) : { ...loads[0], verdict: "any", reason: null, saving: null };
  const level = levelNow(ctx)?.level;
  const why = [lead.verdict === "any" ? "" : reasonOf(ctx, lead), savingOf(ctx, lead)].filter(Boolean).join(" · ");
  const tone = (l) => (l.busy ? "none" : adviceOf(ctx, l, level).tone);
  return `<div class="front"><div class="head" data-verdict="${lead.verdict}" style="--tone:${TONE[tone(lead)]}"><svg viewBox="0 0 24 24" aria-hidden="true">${SYMBOL[lead.verdict]}</svg>
    <div><b>${esc(lead.busy ? [nameOf(ctx, lead), lead.doing].join(" ") : headline(ctx, lead, level))}</b><span>${esc(why)}</span></div></div>
    <div class="rows">${loads.map((l) => rowHtml({ name: nameOf(ctx, l), value: shortly(ctx, l, level), tone: TONE[tone(l)], more: `data-load="${esc(l.id)}" data-tone="${tone(l)}"` })).join("")}</div></div>`;
}

function back(ctx, loads) {
  const now = Date.now();
  const raw = ctx.state(AHEAD).attrs.prices;
  const slots = (Array.isArray(raw) ? raw : []).map((p) => ({ from: Math.max(now, Date.parse(p?.start)), to: Math.min(now + DAY, Date.parse(p?.end)), price: Number(p?.price) }))
    .filter((p) => p.to > p.from && Number.isFinite(p.price));
  let prices = "";
  if (slots.length) {
    const all = slots.map((p) => p.price), top = Math.max(...all, 0.0001);
    const unit = ctx.state(PRICE).attrs.unit_of_measurement ?? "";
    prices = `<div class="prices"><div class="bars" role="img" aria-label="${esc(ctx.t("card.advice.prices"))}">${
      slots.map((p) => `<i data-price="${p.price}" style="flex:${((p.to - p.from) / 60e3).toFixed(0)} 1 0;height:${Math.max(2, (100 * p.price) / top).toFixed(0)}%"></i>`).join("")}</div>
      <div class="axis"><span>${esc(clock(ctx, new Date(slots[0].from)))}</span><span>${esc(`${amount(ctx, Math.min(...all), 2)} – ${amount(ctx, Math.max(...all), 2)} ${moneyUnit(ctx, unit)}`)}</span><span>${esc(clock(ctx, new Date(slots.at(-1).to)))}</span></div></div>`;
  }
  return `<div class="back"><div class="why">${loads.map((l) => `<div><span class="n">${esc(nameOf(ctx, l))}:</span> ${
    esc([shortly(ctx, l), reasonOf(ctx, l), savingOf(ctx, l)].filter(Boolean).join(", "))}</div>`).join("")}</div>${prices}</div>`;
}

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    let open = false;
    const turn = (e) => {
      if (!e.target.closest?.("[role=button]") || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      open = !open;
      draw();
      if (e.type === "keydown") body.querySelector(".face")?.focus();
    };
    body.addEventListener("click", turn);
    body.addEventListener("keydown", turn);
    function draw() {
      const loads = loadsOf(ctx);
      const title = header(ctx.t("card.advice.title"), "");
      body.innerHTML = loads.length
        ? `<div class="face" role="button" tabindex="0" aria-expanded="${open}" aria-label="${esc(ctx.t("card.advice.details"))}">${title}${open ? back(ctx, loads) : front(ctx, loads)}</div>`
        : `${title}<div class="empty">${esc(ctx.t("card.advice.missing"))}</div>`;
    }
    draw();
    return { reads: () => runningIds(ctx), update(c) { ctx = c; draw(); }, destroy() { body.remove(); } };
  },
};

define("energy-advice-card", { reads: [ADVICE, APPLIANCES, PRICE, AHEAD], content, size: 3, description: "Whether now is a good moment for the washing or the dishwasher" });
