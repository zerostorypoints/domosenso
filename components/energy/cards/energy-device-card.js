// All that one device tells about electricity: the power now and the day's line, the kWh of today, this week and this
// month, counted as in energy-devices-card, and voltage, current and the meter where they are named (SPEC-105).
//
//   type: custom:energy-device-card
//   stat: sensor.oven_energy        # its energy counter
//   rate: sensor.oven_power         # its power sensor; one of the two is needed
//   voltage: sensor.oven_voltage    # optional
//   current: sensor.oven_current    # optional
//   max: 3500                       # optional: its full power in W; the card then says how much of it is drawn now
//   typical: true                   # optional: `max` is usual for such a device, not its own; the card then says `about`
//
// A host that knows a run of the device sets the property `run` = {label, kwh, cost, green}; null takes the figure away.
// The card is a part of a window: it has no title and no frame of its own.
import { attach, esc, numberOf } from "./lib/base.js";
import { define } from "./lib/context.js";
import { BATTERY, costOf, mixText, money, priceOf } from "./lib/cost.js";
import { hoursOf, powerPath, readDay, WATTS } from "./lib/day-power.js";
import { periodStart, readSums } from "./lib/device-sums.js";
import { barHtml, greenOf, MIX_CSS, partsOf, shareText } from "./lib/green.js";
import { formatDate, language } from "./lib/i18n.js";
import { amount } from "./lib/level.js";
import { countedIn } from "./lib/ranking.js";

const PERIODS = ["today", "week", "month"];
const TICK = 10_000;
const CLOCK = { hour: "2-digit", minute: "2-digit" }, DATE = { day: "numeric", month: "short" };

const CSS = `${MIX_CSS}
:host { padding: 0; border-radius: 0; background: none; box-shadow: none; overflow: visible; container-type: inline-size; }
button { border: 0; padding: 0; background: none; color: inherit; font: inherit; text-align: left; }
button[data-entity] { cursor: pointer; }
button > * { pointer-events: none; }
.now { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; min-height: 48px; }
.now b { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.now b + b { margin-left: .2em; }
.now span { font-size: var(--t-body); color: var(--muted); }
.part { height: 4px; margin-top: 8px; border-radius: 2px; background: var(--line); overflow: hidden; }
.part i { display: block; height: 100%; border-radius: 2px; background: var(--s1); }
.plot { height: 110px; margin-top: 10px; border: solid var(--line); border-width: 1px 0; }
.plot svg { display: block; width: 100%; height: 100%; overflow: visible; }
.plot path { fill: none; stroke: var(--s1); stroke-width: 2px; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.axis { position: relative; display: flex; justify-content: space-between; margin-top: 6px; font-size: var(--t-sub); color: var(--muted); }
.axis .at { position: absolute; transform: translateX(-50%); }
.figs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--line); }
.fig { min-width: 0; min-height: 44px; padding-left: 16px; border-left: 1px solid var(--line); }
.fig:first-child { padding-left: 0; border-left: 0; }
.fig > span, .fig > small { display: block; font-size: var(--t-sub); color: var(--muted); }
.fig b { display: block; font-size: var(--v-xs); font-weight: 300; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.fig b i { font-style: normal; font-size: var(--t-sub); letter-spacing: 0; color: var(--muted); }
.fig small { min-height: 1.3em; }
.fig em { display: block; font-style: normal; font-size: var(--t-body); font-variant-numeric: tabular-nums; white-space: nowrap; }
.fig > .mix { display: flex; min-height: 6px; max-width: calc(100% - 12px); margin: 6px 0 4px; } .fig .mix i { height: 6px; border-radius: 3px; }
.fig .sun { display: block; min-height: 1.3em; font-size: var(--t-sub); color: var(--muted); }
.price { margin-bottom: 6px; font-size: var(--t-body); color: var(--muted); }
.more { display: flex; flex-wrap: wrap; gap: 0 26px; margin-top: 12px; border-top: 1px solid var(--line); }
.more button { min-height: 44px; font-size: var(--t-body); color: var(--muted); }
.more b { font-weight: 400; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.old { min-height: 1.3em; font-size: var(--t-sub); color: var(--muted); }
@container (max-width: 480px) {
  .figs { grid-auto-flow: row; grid-template-columns: 1fr 1fr; row-gap: 12px; }
  .fig:nth-child(odd) { padding-left: 0; border-left: 0; }
}`;

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS), { stat, rate } = ctx.config;
    const sums = {};                    // period -> the last good answer
    let day = null, live = [], dead = false, last = null, failed = false, good = null, drawn = null;

    const zone = () => ctx.hass.config?.time_zone;
    const t = (key, vars) => ctx.t(`card.device.${key}`, vars);
    const moment = (ms, how) => formatDate(ctx.hass, new Date(ms), { ...how, timeZone: zone() });
    const watts = () => { const s = ctx.state(rate), n = numberOf(s); return n == null ? null : n * (WATTS[s.attrs.unit_of_measurement] ?? 1); };
    const entity = (id) => (id && ctx.state(id).there ? ` data-entity="${esc(id)}"` : " tabindex=\"-1\"");

    async function load() {
      const now = Date.now();
      const [read, ...counted] = await Promise.all([rate ? readDay(ctx.hass, rate, now) : null, ...(stat ? PERIODS.map((p) => readSums(ctx.hass, [stat, costOf(ctx.hass, stat), greenOf(ctx.hass, stat)].filter(Boolean), p, now)) : [])]);
      if (dead) return;
      if (read && read !== day) { day = read; live = live.filter((r) => r.t > read.at); }
      counted.forEach((c, i) => { if (c) sums[PERIODS[i]] = c; });
      // Without an answer the last one stays, as long as it is about this day, week or month.
      for (const p of PERIODS) if (sums[p] && sums[p].start !== periodStart(p, now, zone())) delete sums[p];
      if (day && day.from !== periodStart("today", now, zone())) day = null;
      failed = (!!rate && !read) || counted.includes(null);
      if (!failed) good = Math.min(...[read?.at, ...counted.map((c) => c?.end)].filter(Number.isFinite));
      draw();
    }

    // Beside the power what it costs an hour; the sentence below says why.
    function costNow() {
      const id = costOf(ctx.hass, rate), n = id ? numberOf(ctx.state(id)) : null, m = n == null ? null : money(ctx, n, ctx.state(id).attrs.unit_of_measurement);
      return m ? `<b data-cost-now>${esc(m.value)} ${esc(m.unit)}</b>` : "";
    }
    const priceHtml = () => { const text = mixText(ctx, costOf(ctx.hass, rate) ?? costOf(ctx.hass, stat)); return text && `<div class="price" data-price>${esc(text)}</div>`; };
    // A cost below its kWh; nothing where this device has none.
    function costHtml(value, complete = true) {
      const id = costOf(ctx.hass, stat);
      if (!id) return "";
      const m = money(ctx, value, ctx.state(id).attrs.unit_of_measurement);
      return `<em data-cost>${m.unit && !complete ? "~" : ""}${esc([m.value, m.unit].filter(Boolean).join(" "))}</em>`;
    }
    // Where it came from: the bar of its source, and the sun's part in words; nothing where this device has no such counter, and only their place while they are not known. `late`: since when it was counted.
    function sunHtml(value, green, since, late = "") {
      if (!greenOf(ctx.hass, stat)) return "";
      const parts = partsOf({ value, green, since }), text = shareText(ctx, parts);
      return `${text ? barHtml(ctx, parts, value) : '<span class="mix"></span>'}<span class="sun" data-sun>${esc([text, text && late].filter(Boolean).join(", "))}</span>`;
    }
    function powerHtml() {
      const now = Date.now(), w = watts();
      // The day read is up to five minutes old: what is measured since closes the line.
      if (!last || last.v !== w) live.push(last = { t: now, v: w });
      // Midnight is only known with the day read; before that the line is empty, its place is kept.
      const from = day?.from ?? now, { d, most } = powerPath(day ? [...day.rows, ...live.filter((r) => r.t >= from), { t: now, v: w }] : [], from, now);
      const note = w == null ? ctx.t("card.devices.offline") : most == null ? t("now") : t("now_most", { value: `${amount(ctx, most, 0)} W` });
      // Below 1 % nothing is said: the device rests.
      const { max } = ctx.config, part = max && w != null ? Math.round(w / max * 100) : 0, share = part >= 1 ? Math.min(100, part) : null;
      return `<button type="button" class="now"${entity(rate)}><b>${esc(amount(ctx, w, 0))}${w == null ? "" : " W"}</b>${costNow()}<span>${esc(note)}</span>${share == null ? "" : `<span data-share>${esc(t(ctx.config.typical ? "of_typical" : "of_full", { share: new Intl.NumberFormat(language(ctx.hass), { style: "percent" }).format(share / 100), value: `${amount(ctx, max, 0)} W` }))}</span>`}</button>${priceHtml()}${share == null ? "" : `<div class="part" aria-hidden="true"><i style="width:${share}%"></i></div>`}
        <div class="plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg></div>
        <div class="axis" aria-hidden="true"><span>${day ? esc(moment(from, CLOCK)) : "&nbsp;"}</span>${day ? hoursOf(from, now).map(({ t: at, x }) => `<span class="at" style="left:${x.toFixed(2)}%">${esc(moment(at, CLOCK))}</span>`).join("") : ""}<span>${esc(t("axis_now"))}</span></div>`;
    }
    const figure = (key, label, kwh, note, id, cost) => `<button type="button" class="fig" data-figure="${key}"${entity(id)}><span>${esc(label)}</span><b>${esc(amount(ctx, kwh, 1))}${kwh == null ? "" : " <i>kWh</i>"}</b>${cost}<small>${esc(note)}</small></button>`;
    function figuresHtml() {
      const run = ctx.props.run;
      return `<div class="figs">${run ? figure("run", run.label, run.kwh, "", stat, costHtml(run.cost ?? null) + sunHtml(run.kwh, run.green ?? null, run.kwh)) : ""}${PERIODS.map((p) => {
        const c = sums[p] ? countedIn(sums[p], stat) : null, how = p === "today" ? CLOCK : DATE;
        const note = !c ? "" : c.value == null ? ctx.t("card.devices.no_data") : [c.since == null ? "" : ctx.t("card.devices.since", { time: moment(c.since, how) }),
          c.until == null ? "" : ctx.t("card.devices.until", { time: moment(c.until, p === "today" ? CLOCK : { ...DATE, ...CLOCK }) })].filter(Boolean).join(", ");
        // The cost began later than the kWh: it says since when, unless the kWh do already.
        const paid = costOf(ctx.hass, stat), spent = sums[p] && paid ? countedIn(sums[p], paid) : null, late = spent?.since != null && spent.since > (c?.since ?? sums[p].start) ? ctx.t("card.devices.since", { time: moment(spent.since, how) }) : "";
        const sun = greenOf(ctx.hass, stat), green = sums[p] && sun ? countedIn(sums[p], sun) : null, begun = green?.since ?? sums[p]?.start, told = Math.max(c?.since ?? 0, spent?.since ?? 0, sums[p]?.start ?? 0);
        const sunny = !green ? sunHtml(null, null, null) : sunHtml(c?.value ?? null, green.value, green.value == null ? null : countedIn({ ...sums[p], start: begun, end: green.until ?? sums[p].end }, stat).value, begun > told ? ctx.t("card.devices.since", { time: moment(begun, how) }) : "");
        return figure(p, t(p), c?.value ?? null, [note, late].filter(Boolean).join(", "), stat, costHtml(spent?.value ?? null, !paid || ctx.state(paid).attrs.complete !== false) + sunny);
      }).join("")}</div>`;
    }
    function moreHtml() {
      const items = [["voltage", ctx.config.voltage, 0], ["current", ctx.config.current, 1], ["meter", stat, 1]].map(([key, id, digits]) => {
        const s = id && ctx.state(id), n = s && numberOf(s);
        return n == null ? "" : `<button type="button"${entity(id)}>${esc(t(key))} <b>${esc(amount(ctx, n, digits))} ${esc(s.attrs.unit_of_measurement ?? "")}</b></button>`;
      }).join("");
      return items && `<div class="more">${items}</div>`;
    }
    function draw() {
      const nothing = failed && !day && !Object.keys(sums).length;
      const old = nothing ? ctx.t("card.devices.unreadable") : failed && good != null ? t("old", { time: moment(good, CLOCK) }) : "";
      const html = `${rate ? powerHtml() : priceHtml()}${stat ? figuresHtml() : ""}${moreHtml()}<div class="old" data-old${old ? "" : " hidden"}>${esc(old)}</div>`;
      if (html === drawn) return;
      const focused = [...body.querySelectorAll("button")].indexOf(body.getRootNode().activeElement);
      body.innerHTML = drawn = html;
      if (focused >= 0) body.querySelectorAll("button")[focused]?.focus();
    }

    body.addEventListener("click", (e) => {
      const entityId = e.target.closest("[data-entity]")?.dataset.entity;
      if (entityId) host.dispatchEvent(Object.assign(new Event("hass-more-info", { bubbles: true, composed: true }), { detail: { entityId } }));
    });
    const timer = setInterval(() => { draw(); load(); }, TICK);
    timer.unref?.();
    draw();
    load();
    return {
      reads: () => [stat, rate, costOf(ctx.hass, rate), priceOf(ctx.hass, costOf(ctx.hass, rate) ?? costOf(ctx.hass, stat)), BATTERY, ctx.config.voltage, ctx.config.current].filter(Boolean),
      update(c) { ctx = c; draw(); },
      keep(c) { ctx = c; },
      destroy() { dead = true; clearInterval(timer); body.remove(); },
    };
  },
};

define("energy-device-card", {
  reads: [], props: ["run"],
  config(c) {
    if (!c.stat && !c.rate) throw new Error("energy-device-card: stat or rate is needed");
    if (c.max !== undefined && !(c.max > 0)) throw new Error("energy-device-card: max is a power in W");
    return c;
  },
  content, size: 5, description: "One device: its power now and today, its energy today, this week and this month",
});
