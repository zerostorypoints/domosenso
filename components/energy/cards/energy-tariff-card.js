// Does the home's electricity tariff pay (SPEC-116), for a day, a week, a month and twelve months: what it costs beside the others the home may
// have, which hours and devices are over what it bears, and how the month will end. A tapped tariff shows its zones, prices and source, a tapped day itself.
// For a home whose energy inputs name `tariffs`. The card only holds the state: the costs come from lib/tariff-advice.js and lib/tariff-period.js,
// the readings from lib/tariff-data.js, the pictures from lib/tariff-draw.js.
//
//   type: custom:energy-tariff-card
import { attach, esc } from "./lib/base.js";
import { define } from "./lib/context.js";
import { machineName, machinesOf } from "./lib/device-list.js";
import { FORECAST } from "./lib/forecast.js";
import { HOUR } from "./lib/history.js";
import { formatDate, weekdayShort } from "./lib/i18n.js";
import { amount, moneyUnit, PRICE } from "./lib/level.js";
import { RETRY } from "./lib/solar-record.js";
import { localOf, rateAt, zoneIds } from "./lib/tariff.js";
import { monthOf, yearOf } from "./lib/tariff-advice.js";
import { dearest, priceDiffers, readHours, readSolar, readSources, readUses, setupOf, TARIFFS } from "./lib/tariff-data.js";
import { barsHtml, clockSvg, PICTURE_CSS, shareHtml, weekHtml } from "./lib/tariff-draw.js";
import { daysIn, periodOf, spanOf } from "./lib/tariff-period.js";

const VIEWS = ["day", "week", "month", "year"], GUESSED = 0.02;

const CSS = `
:host { padding: 0; overflow: visible; border-radius: 0; background: none; box-shadow: none;
  --f-cap: max(var(--t-sub), 1.45cqw); --f-sub: max(var(--t-body), 1.6cqw); --f-title: max(var(--t-title), 1.8cqw);
  --pale: color-mix(in oklab, var(--s1) 38%, var(--card-tone)); container-type: inline-size; }
.tc { display: grid; gap: var(--gap); font-variant-numeric: tabular-nums; }
.seg { justify-self: start; display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; }
.seg button { min-height: var(--energy-button, 38px); padding: 0 18px; border: 0; border-radius: 999px; background: none; color: var(--muted); font: inherit; font-size: var(--t-sub); cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--chip); color: var(--text); font-weight: 600; }
:is(button, .days):focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.two { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: var(--gap); } .two > :only-child { grid-column: 1 / -1; }
.p { min-width: 0; padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); position: relative; }
.cap { font-size: var(--f-sub); color: var(--muted); } .note { font-size: var(--f-cap); color: var(--muted); margin-top: 6px; }
.big { font-size: var(--v-l); font-weight: 300; line-height: 1.1; letter-spacing: -0.03em; word-spacing: -0.12em; } .big[data-words] { font-size: var(--v-m); font-weight: 300; word-spacing: 0; }
.u { font-size: var(--f-sub); font-weight: 400; letter-spacing: 0; color: var(--muted); }
.bars { display: grid; align-content: center; gap: 6px; }
.t { display: grid; grid-template: "n b v d" auto / minmax(5.5em, auto) minmax(0, 1fr) auto minmax(4.6em, auto); gap: 6px 16px; align-items: center; width: 100%; min-height: 44px; padding: 0; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; font-size: var(--f-title); text-align: left; cursor: pointer; }
.t .n { grid-area: n; overflow-wrap: anywhere; } .t small { display: block; font-size: var(--f-cap); color: var(--muted); } .t .v { grid-area: v; font-weight: 500; white-space: nowrap; } .t .d { grid-area: d; text-align: right; white-space: nowrap; font-size: var(--f-sub); color: var(--muted); }
.bar { grid-area: b; display: flex; height: 16px; border-radius: 5px; background: var(--chip); overflow: hidden; } .bar i { background: var(--s1); } .bar i + i { background: var(--pale); }
.ct { flex-wrap: wrap; } .ct b { font-size: var(--f-title); } .ct span { font-size: var(--f-cap); }
.key { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-inline-start: auto; font-size: var(--f-cap); color: var(--muted); } .key i { display: inline-block; width: 12px; height: 12px; margin-inline-end: 6px; border-radius: 3px; vertical-align: -1px; } .key [data-other] { background: var(--s1); } .key [data-own] { background: var(--s3); } .key i[data-part="unknown"] { background: var(--faint); }
.top { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; } .step { display: flex; gap: 6px; } .step button { width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 50%; background: var(--chip); color: var(--text); cursor: pointer; } .step button:disabled { opacity: 0.35; cursor: default; }
.main { display: grid; grid-template-columns: minmax(0, 8fr) minmax(0, 5fr); gap: var(--gap); align-items: stretch; } .main > :only-child { grid-column: 1 / -1; } .side { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: var(--gap); align-content: start; }
.picture { display: grid; align-content: center; } .chart { display: flex; flex-direction: column; }
.dv { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 7px 14px; padding: 10px 0; border-top: 1px solid var(--line); font-size: var(--f-title); align-items: baseline; } .dv > :nth-child(n + 2) { white-space: nowrap; } .dv b { font-weight: 500; overflow-wrap: anywhere; } .dv em { font-style: normal; color: var(--muted); min-width: 4.6em; text-align: right; }
.dv .bar { grid-area: auto; grid-column: 1 / -1; height: 7px; } .dv[data-head] { padding-top: 0; border-top: 0; font-size: var(--f-sub); color: var(--muted); }
.kv { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-top: 1px solid var(--line); font-size: var(--f-title); } .kv:first-child { border-top: 0; } .kv span { min-width: 0; overflow-wrap: anywhere; } .kv span:last-child { color: var(--muted); text-align: right; }
.p .kvs { margin-top: 8px; }
.m { display: grid; grid-template-columns: minmax(8em, auto) minmax(0, 1fr) 6em; gap: 16px; align-items: center; padding: 7px 0; border-top: 1px solid var(--line); font-size: var(--f-title); } .m:first-of-type { border-top: 0; } .m > b { font-weight: 500; text-align: right; white-space: nowrap; }
.pm { position: relative; height: 12px; } .pm::after { content: ""; position: absolute; inset-block: -4px; left: 50%; width: 1px; background: var(--faint); } .pm i { position: absolute; inset-block: 0; left: 50%; border-radius: 3px; background: var(--s1); } .pm i[data-own] { left: auto; right: 50%; background: var(--s3); }
.x { position: absolute; top: 12px; right: 12px; width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 50%; background: var(--chip); color: var(--text); cursor: pointer; }
.empty { padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); font-size: var(--t-body); color: var(--muted); }
@container (max-width: 700px) {
  .two, .main { display: contents; } :is(.picture, .chart) { order: 1; } .bars { order: 2; } .side { order: 3; } .top .key { margin-inline-start: 0; }
  .t { grid-template: "n v d" auto "b b b" auto / minmax(0, 1fr) auto auto; padding-block: 6px; }
  .seg { width: 100%; } .seg button { flex: 1; min-height: 44px; padding: 0 6px; } .m { grid-template-columns: 6.5em minmax(0, 1fr) auto; gap: 10px; }
}
${PICTURE_CSS}`;

// A day as "2026-12-31", said without any clock.
const dated = (ctx, date, options) => formatDate(ctx.hass, new Date(`${date.length === 7 ? `${date}-01` : date}T12:00:00Z`), { ...options, timeZone: "UTC" });
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const DAY = { day: "numeric", month: "long" };
const icon = (d) => `<svg class="i" viewBox="0 0 24 24"><path d="${d}"/></svg>`;

export const content = {
  mount(host, first) {
    const body = attach(host, CSS);
    let ctx = first, gone = false, timer = null, written = null, view = "month", open = null, day = null, on = null;
    let read = null, solar = {}, asked = 0, made = { key: [], month: null, year: null }, period = { key: [], value: null };
    // What fed the home and what the devices used, for the days `key` names.
    let feeds = { key: null, by: null, uses: new Map() };

    const todayOf = (setup) => localOf(Date.now(), setup.timeZone).date;
    // Today has nothing to show before its first hour is over and counted, unless a forecast fills it.
    const waits = (setup) => {
      const now = Date.now(), { date, hour } = localOf(now, setup.timeZone), last = hour < 2 && read?.rows.at(-1);
      return !!last && localOf(last.t, setup.timeZone).date === localOf(now - (hour + 1) * HOUR, setup.timeZone).date && !periodOf(read.rows, setup, now, solar, { from: date, to: date }).days.length;
    };
    // Without a chosen day the last one that has something to show; today itself is chosen only while it waits.
    const shownDay = (setup) => day ?? (waits(setup) ? localOf(Date.now() - 2 * HOUR, setup.timeZone).date : todayOf(setup));
    const chosen = (setup, date) => (date < todayOf(setup) ? date : waits(setup) ? todayOf(setup) : null);
    // The days shown, and those read for them: a day is read with its week.
    const daysShown = (setup) => { const today = todayOf(setup); return view === "month" ? { from: `${today.slice(0, 8)}01`, to: today } : spanOf(view, shownDay(setup)); };
    const daysRead = (setup) => (view === "month" ? daysShown(setup) : spanOf("week", shownDay(setup)));
    function load() {
      const setup = setupOf(ctx.hass), now = Date.now(), turn = ++asked;
      if (!setup) return;
      if (day && day === todayOf(setup) && !waits(setup)) { day = null; draw(); }
      const span = daysRead(setup), key = `${span.from} ${span.to}`, none = view === "year";
      Promise.all([readHours(ctx.hass, setup, now), readSolar(ctx.hass, now), none ? null : readSources(ctx.hass, setup, span, now), none ? null : readUses(ctx.hass, setup, span, now)]).then(([hours, sun, sources, uses]) => {
        if (gone || turn !== asked) return;
        // The same readings give new maps each time; only another content is a change.
        const same = (a, b) => JSON.stringify([...(a?.kept ?? []), ...(a?.ahead ?? [])]) === JSON.stringify([...b.kept, ...b.ahead]);
        if (!same(solar, sun)) solar = sun;
        read = hours;
        if (!none) feeds = { key, by: sources.by, uses };
        if ((hours.failed || sources?.failed) && timer === null) timer = setTimeout(() => { timer = null; load(); }, RETRY);
        draw();
      });
    }
    function worked(setup, now) {
      const key = [setup, read.rows, solar, Math.floor(now / HOUR)];
      if (!key.every((v, i) => v === made.key[i])) made = { key, month: monthOf(read.rows, setup, now, solar), year: null };
      return made;
    }
    // A day or a week. Until its sources are read the grid is drawn alone.
    function periodIn(setup, now) {
      const { from, to } = daysShown(setup), span = daysRead(setup), sources = feeds.key === `${span.from} ${span.to}` ? feeds.by : null, key = [setup, read.rows, solar, Math.floor(now / HOUR), from, to, sources];
      if (!key.every((v, i) => v === period.key[i])) period = { key, value: periodOf(read.rows, setup, now, solar, { from, to, sources }) };
      return period.value;
    }
    // Written only when it changed; what had the focus keeps it.
    function put(html, focus = null) {
      if (html === written) return;
      const held = focus ?? (written === null ? null : body.getRootNode().activeElement?.dataset?.key);
      body.innerHTML = written = html;
      if (held) body.querySelector(`[data-key="${quoted(held)}"]`)?.focus?.();
    }

    function draw(focus) {
      const t = (k, v) => ctx.t(`card.tariff.${k}`, v), setup = setupOf(ctx.hass), line = (k) => put(`<div class="empty">${esc(t(k))}</div>`);
      if (!setup) return line("missing");
      if (!read) return;
      if (!read.rows.length) return line("no_data");
      const now = Date.now(), today = localOf(now, setup.timeZone).date, short = view === "day" || view === "week", results = worked(setup, now), m = results.month, p = short ? periodIn(setup, now) : null;
      if (view === "year") results.year ??= yearOf(read.rows, setup, now);
      const y = results.year, unit = moneyUnit(ctx, setup.currency), name = (id) => setup.list.find((x) => x.id === id)?.name ?? "", own = name(setup.current);
      const digits = view === "day" ? 2 : 0, money = (v, n = digits) => `${amount(ctx, v, n)}${v == null ? "" : ` ${unit}`}`, whole = (v) => amount(ctx, v, 0), percent = (v) => amount(ctx, v * 100, 0);
      const list = (parts) => esc(parts.filter(Boolean).join(", "));
      const past = (r) => r.expired && t("prices_to", { date: dated(ctx, r.expired, { ...DAY, year: "numeric" }) }), guessed = (r) => r.estimatedShare > GUESSED && t("estimated", { share: percent(r.estimatedShare) });
      const early = (r) => t(r.billOld ? "bill_old" : "early");
      const seg = `<div class="seg" role="group">${VIEWS.map((v) => `<button type="button" data-key="view ${v}" data-view="${v}" aria-pressed="${v === view}">${esc(t(v))}</button>`).join("")}</div>`;
      // What "same" is depends on the time; that nothing is to be seen of the difference is said as such.
      const head = (state, cap, value, notes) => `<div class="p" data-verdict="${state}"><div class="cap">${esc(cap)}</div><div class="big" data-words>${esc(value)}</div><div class="note">${list(notes)}</div></div>`;
      const verdict = (cap, r, notes) => (!r.verdict ? head("early", cap, early(r), notes)
        : head(r.verdict, cap, t(r.verdict), [r.verdict === "same" ? t("as_much", { name: name(r.best) }) : t(r.gap > 0 ? "dearer_than" : "cheaper_than", { money: money(Math.abs(r.gap)), name: name(r.best) }), ...notes]));
      const kwh = (v) => amount(ctx, v, 1), signed = (v, n = digits) => { const text = money(Math.abs(v), n); return `${text === money(0, n) ? "" : v > 0 ? "+" : "−"}${text}`; };
      const say = { t: (k, v) => (k === "to_one" ? (p.one ? t(k, { unit, name: name(p.one) }) : "") : t(k, v)), kwh, money: kwh, date: (d) => dated(ctx, d, DAY), weekday: (d) => weekdayShort(ctx.hass, new Date(`${d}T12:00:00`), (_, k) => ctx.t(k)) };
      const tapped = setup.list.find((x) => x.id === open);
      put(`<div class="tc">${top()}${tapped ? details(tapped) : view === "year" ? year() : short ? days() : month()}</div>`, focus);

      function top() {
        const parts = tapped || view === "year" ? [] : p ? ["cheap", "dear", "over", "battery", "sun", "unknown"].filter((k) => p.days.some((d) => d.hours.some((h) => (k === "cheap" ? !h.dear : k === "dear" ? h.dear : k === "over" ? h.over > 0 : k === "sun" ? h.solar > 0.0005 : k === "unknown" ? !h.known : h[k] > 0.0005))))
          : m.share == null ? [] : ["cheap", "dear", ...(m.days.some((d) => d.over > 0) ? ["over"] : [])];
        const { from, to } = daysShown(setup), first = localOf(read.rows[0].t, setup.timeZone).date;
        const step = short && !tapped ? `<div class="step"><button type="button" data-step="-1" data-key="step -1" aria-label="${esc(t("back"))}" ${from <= first ? "disabled" : ""}>${icon("M15 5l-7 7 7 7")}</button><button type="button" data-step="1" data-key="step 1" aria-label="${esc(t("on"))}" ${to >= today ? "disabled" : ""}>${icon("M9 5l7 7-7 7")}</button></div>` : "";
        return `<div class="top">${seg}${step}${parts.length ? `<div class="key">${parts.map((k) => `<span><i data-part="${k}"></i>${esc(t(k))}</span>`).join(" ")}</div>` : ""}</div>`;
      }

      // The tariffs, the present one first in the list's order: what each costs, and how much more or less than the present one.
      function tariffs(costs, said) {
        const high = Math.max(0.01, ...costs.flatMap((c) => [c.soFar ?? 0, c.atEnd ?? 0])) * 1.05, width = (v) => Math.max(0, (v / high) * 100).toFixed(1), mine = costs.find((c) => c.id === setup.current), of = (c) => c.atEnd ?? c.soFar;
        const rows = [mine, ...costs.filter((c) => c !== mine)].map((c) => `<button type="button" class="t" data-key="tariff ${esc(c.id)}" data-tariff="${esc(c.id)}"><span class="n">${esc(c.name)}${c === mine ? ` <small>${esc(t("yours"))}</small>` : ""}</span>
          <span class="bar"><i style="width:${width(Math.min(c.soFar ?? 0, c.atEnd ?? Infinity))}%"></i>${c.atEnd == null ? "" : `<i style="width:${width(c.atEnd - (c.soFar ?? 0))}%"></i>`}</span> <span class="v">${esc(money(of(c)))}</span> <span class="d">${c === mine || of(c) == null || of(mine) == null ? "" : esc(signed(of(c) - of(mine)))}</span></button>`).join(" ");
        return `<div class="p bars">${rows}<div class="note">${list(said)}</div></div>`;
      }
      function common(r) { return [t("no_common"), setup.selling.mode === "net_billing" && t("sold_apart"), setup.selling.mode === "net_metering" && !setup.selling.store && t("store_empty"), guessed(r), priceDiffers(ctx.hass, setup, now) && t("price_differs")]; }

      // Beside the picture: the share of dear hours, and the devices that took most in them.
      function beside(r) {
        const cards = [], read_ = daysRead(setup), known = machinesOf(ctx.hass);
        if (r.share != null) cards.push(`<div class="p"><div class="cap">${esc(t("dear_hours"))}</div><div class="big">${percent(r.share)} <span class="u">%</span></div>${shareHtml(r.share, r.threshold, say)}${r.over >= 0.05 ? `<div class="note">${esc(t("over_kwh", { kwh: r.over < 10 ? kwh(r.over) : whole(r.over) }))}</div>` : ""}</div>`);
        const named = feeds.key === `${read_.from} ${read_.to}` ? dearest(feeds.uses, known, feeds.by, setup, daysShown(setup)) : [];
        if (named.length) cards.push(`<div class="p"><div class="dv" data-head><span>${esc(t("in_dear"))}</span><span></span> <em>${esc(t("in_cheap"))}</em></div>${named.map((d) => `<div class="dv"><b>${esc(machineName(ctx, known.find((x) => x.id === d.id)))}</b> <span>${esc(kwh(d.kwh))} kWh</span> <em>${esc(signed(-d.saving, short || d.saving < 10 ? 2 : 0))}</em><span class="bar"><i style="width:${((100 * d.kwh) / named[0].kwh).toFixed(1)}%"></i></span></div>`).join("")}</div>`);
        return cards.length ? `<div class="side">${cards.join("")}</div>` : "";
      }

      function month() {
        const begun = m.since && !m.since.endsWith("-01") ? t("since", { date: dated(ctx, m.since, DAY) }) : null, end = `${today.slice(0, 8)}${daysIn(today)}`;
        const notes = [m.ready ? t("outlook", { date: dated(ctx, end, DAY) }) : t("so_far"), m.ready && m.early && t("rough"), begun, past(m)];
        const picture = barsHtml(m.days, say, on), at = m.days.find((d) => d.date === on);
        const told = at ? `${say.date(at.date)}: ${kwh((at.dear ?? 0) + at.rest)} kWh${at.dear == null ? "" : `, ${t("dear")} ${kwh(at.dear)}`}${at.over > 0 ? `, ${t("over")} ${kwh(at.over)}` : ""}` : `${whole(m.energy)} kWh`;
        return `<div class="two">${verdict(`${own}, ${dated(ctx, today, { month: "long" })}`, m, notes)}${tariffs(m.costs, common(m))}</div>
          <div class="main">${picture ? `<div class="p chart"><div class="ct"><b>${esc(t("bought"))}</b> <span>${esc(told)}</span></div>${picture}</div>` : ""}${beside(m)}</div>`;
      }

      function days() {
        const { from, to } = daysShown(setup), cap = view === "day" ? dated(ctx, from, { weekday: "long", ...DAY }) : `${dated(ctx, from, DAY)} – ${dated(ctx, to, DAY)}`;
        if (!p.days.length) return `<div class="empty">${esc(t(waits(setup) ? "first_hour" : "no_data"))}</div>`;
        const begun = p.days[0].date > from ? t("since", { date: dated(ctx, p.days[0].date, DAY) }) : null;
        return `<div class="two">${verdict(`${own}, ${cap}`, p, [p.soFar && t("until_now"), p.ahead && t("outlook", { date: dated(ctx, p.to, DAY) }), !p.soFar && p.to < to && t("counted_to", { date: dated(ctx, p.to, DAY) }), begun, past(p)])}${tariffs(p.costs.map((c) => ({ ...c, soFar: c.total, atEnd: null })), common(p))}</div>
          <div class="main"><div class="p picture">${view === "day" ? clockSvg(p.days[0], say) : weekHtml(p.days, say)}</div>${beside(p)}</div>`;
      }

      function year() {
        const notes = [y.whole >= 12 ? t("today_prices") : t("at_today"), y.whole < 12 && y.since && t("since", { date: dated(ctx, y.since, { ...DAY, year: "numeric" }) }), y.whole < 12 && t("too_early_change"), guessed(y), past(y)];
        if (!y.verdict) return head("early", own, early(y), notes);
        const most = Math.max(0.01, ...y.months.map((x) => Math.abs(x.gap ?? 0)));
        return `${verdict(own, { ...y, gap: y.sum }, notes)}<div class="p">${y.months.map((x) => `<div class="m"><span>${esc(capital(dated(ctx, x.month, { month: "long", year: "numeric" })))}</span> <span class="pm"><i ${x.gap < 0 ? "data-own" : ""} style="width:${((Math.abs(x.gap) / most) * 48).toFixed(1)}%"></i></span> <b>${esc(signed(x.gap))}</b></div>`).join("")}
          <div class="key note"><span><i data-own></i>${esc(t("cheaper", { name: own }))}</span> <span><i data-other></i>${esc(t("cheaper", { name: name(y.best) }))}</span></div></div>`;
      }

      function details(tariff) {
        const at = rateAt(tariff, today)?.rate ?? tariff.rates.at(-1), cost = (p ?? m).costs.find((c) => c.id === tariff.id), n = zoneIds(tariff).length, order = Object.values(at.price);
        const label = (z) => z.name ?? (n === 1 ? t("zone_all") : n === 2 ? t(at.price[z.id] === Math.max(...order) ? "zone_dear" : "zone_cheap") : z.id);
        // Months in a row as "Apr–Sep", also over the new year.
        const months = (list) => {
          const starts = list.filter((x) => !list.includes(x === 1 ? 12 : x - 1)), short = (x) => dated(ctx, `2026-${String(x).padStart(2, "0")}`, { month: "short" });
          return starts.map((a) => { let b = a; while (list.includes((b % 12) + 1) && (b % 12) + 1 !== a) b = (b % 12) + 1; return a === b ? short(a) : `${short(a)}–${short(b)}`; }).join(", ");
        };
        const when = (z) => [z.months && months(z.months), z.days?.map((d) => t(`days.${d}`)).join(", "), z.hours?.map(([a, b]) => `${a}–${b}`).join(", ")].filter(Boolean).join(" ") || (n > 1 ? t("others") : "");
        const date = (d) => dated(ctx, d, { day: "2-digit", month: "2-digit", year: "numeric" });
        return `<div class="p"><button type="button" class="x" data-close data-key="close" aria-label="${esc(t("close"))}">${icon("M6 6l12 12M18 6L6 18")}</button>
          <div class="cap">${esc([tariff.name, tariff.id === setup.current && t("yours")].filter(Boolean).join(", "))}</div><div class="big">${esc(amount(ctx, cost?.atEnd ?? cost?.soFar ?? cost?.total, digits))} <span class="u">${esc(unit)}</span></div></div>
          <div class="p">${pairs([...tariff.zones.map((z) => [[label(z), when(z)].filter(Boolean).join(": "), `${amount(ctx, at.price[z.id], 4)} ${unit}/kWh`]), [t("fixed"), `${amount(ctx, at.fixed, 2)} ${unit} ${t("a_month")}`],
    [t("valid"), `${date(at.from)}–${date(at.until)}`], [t("source"), tariff.source]])}</div>`;
      }
    }

    const dateOf = () => { const setup = setupOf(ctx.hass); return setup && todayOf(setup); };
    // Another view or other days: what fed the home then has to be read.
    function go(next, date, focus) { view = next; day = date; open = on = null; draw(focus); load(); }
    function openDay(date, focus) { const today = dateOf(); if (date > today) { on = on === date ? null : date; draw("days"); } else go("day", chosen(setupOf(ctx.hass), date), focus); }
    const onClick = (e) => {
      const at = e.target.closest?.("button, .day")?.dataset;
      if (!at) return;
      if (at.view) go(at.view, ["day", "week"].includes(at.view) && ["day", "week"].includes(view) ? day : null, at.key);
      else if (at.step) {
        const setup = setupOf(ctx.hass), { from, to } = spanOf(view, shownDay(setup)), t = Date.parse(`${at.step > 0 ? to : from}T12:00:00Z`) + at.step * 24 * HOUR, date = new Date(t).toISOString().slice(0, 10);
        go(view, chosen(setup, date), at.key);
      } else if (at.tariff) { open = at.tariff; draw("close"); } else if (at.close != null) { const back = `tariff ${open}`; open = null; draw(back); } else if (at.day) openDay(at.day, "view day");
    };
    // The days are one control: 31 buttons would each be too narrow for a finger.
    const onKey = (e) => {
      const chart = e.target.closest?.(".days"), list = chart && [...chart.children].map((x) => x.dataset.day), now = Number(chart?.getAttribute("aria-valuenow")) - 1;
      const next = chart && { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, Home: 0, End: list.length - 1 }[e.key];
      if (chart && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (list[now] <= dateOf()) openDay(list[now], "view day"); return; }
      if (next == null) return;
      e.preventDefault();
      on = list[Math.max(0, Math.min(list.length - 1, next))];
      draw("days");
    };
    body.addEventListener("keydown", onKey);
    body.addEventListener("click", onClick);
    draw(); load();
    return {
      update(next) { ctx = next; draw(); load(); },
      // Hours pass without an entity of this card changing.
      keep(next) { ctx = next; load(); },
      destroy() { gone = true; clearTimeout(timer); body.removeEventListener("click", onClick); body.removeEventListener("keydown", onKey); },
    };
  },
};
const pairs = (rows) => rows.map(([a, b]) => `<div class="kv"><span>${esc(a)}</span> <span>${esc(b)}</span></div>`).join("");
const quoted = (s) => s.replace(/["\\]/g, "\\$&");

define("energy-tariff-card", { reads: [TARIFFS, PRICE, FORECAST], content, size: 10, description: "Does the electricity tariff pay, and what to change" });
