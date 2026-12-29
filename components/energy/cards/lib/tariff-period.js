// A time in the home's tariff (SPEC-116): what it costs, how much dear electricity a day bears before a tariff of one price is cheaper, and what a
// day and a week are made of, hour by hour.
import { HOUR } from "./history.js";
import { billOld, firstDay, netMeteringCost } from "./net-metering.js";
import { outlook } from "./outlook.js";
import { costOf, earlier, estimatedShare, feesOf, netted, spreadGaps } from "./tariff-cost.js";
import { localOf, rateAt, zoneIds, zoneOf } from "./tariff.js";

export const metered = (setup) => setup.selling.mode === "net_metering";
export const hoursOf = (rows) => netted(spreadGaps(rows));
export const daysIn = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
// The days of a month from one to another, as costOf takes them.
export function daysFrom(from, to) {
  const inMonth = daysIn(from), out = [];
  for (let d = Number(from.slice(8)); d <= Number(to.slice(8)); d++) out.push({ date: `${from.slice(0, 8)}${String(d).padStart(2, "0")}`, inMonth });
  return out;
}

// What the hours from `from` to `to` cost in a tariff; under net metering the hours before them fill the store.
export function costIn(tariff, setup, rows, span) {
  return metered(setup) ? netMeteringCost(rows, tariff, setup, span) : costOf(rows.filter((r) => r.t >= span.from && r.t < span.to), tariff, setup, span);
}

export const PART = 0.02;                // a month's or a year's difference below this part of the cost is none
// `least`: a difference below it is none either.
export const verdictOf = (gap, cost, part = PART, least = 0) => (gap == null ? null : Math.abs(gap) < Math.max(least, part * cost) ? "same" : gap > 0 ? "loses" : "pays");
export const cheapest = (list) => list.filter((c) => c.value != null).reduce((a, b) => (a && a.value <= b.value ? a : b), null);

// The zones of the present tariff by what they cost today, the dearest first; one alone has nothing to choose.
export function zonesByPrice(tariff, date) {
  const at = rateAt(tariff, date);
  const ids = zoneIds(tariff);
  return at && ids.length > 1 ? ids.sort((a, b) => at.rate.price[b] - at.rate.price[a]) : [];
}

// The share of dear energy at which a tariff of two zones costs what one price does; `fees`: the fixed ones of both, for the same days as `energy`.
function thresholdOf(present, other, energy, fees, date) {
  const a = rateAt(present, date)?.rate, b = rateAt(other, date)?.rate;
  if (!a || !b || zoneIds(present).length !== 2 || zoneIds(other).length !== 1 || !(energy > 0)) return null;
  const [cheap, dear] = Object.values(a.price).sort((x, y) => x - y), [one] = Object.values(b.price);
  const share = (one + (fees[1] - fees[0]) / energy - cheap) / (dear - cheap);
  return share > 0 && share < 1 ? share : null;
}

// The same against the cheapest tariff of one price; `costs` as costIn gives them, in the list's order.
export function thresholdIn(setup, costs, energy, date) {
  const own = setup.list.findIndex((t) => t.id === setup.current);
  const one = metered(setup) || !costs[own] ? null : cheapest(setup.list.map((t, i) => ({ i, value: i !== own && zoneIds(t).length === 1 ? costs[i]?.total ?? null : null })));
  return one ? thresholdOf(setup.list[own], setup.list[one.i], energy, [costs[own].fixed, costs[one.i].fixed], date) : null;
}

// Beside each day's kWh in the dearest zone: how many it bears there before the cheapest tariff of one price costs the same, its other kWh and a
// day's part of the fixed fees as they are. null: nothing to bear (no dear hour, one price at present, no other of one price, or net metering).
export function limitOf(setup, date, rows) {
  const present = setup.list.find((t) => t.id === setup.current), [dear] = zonesByPrice(present, date), at = rateAt(present, date)?.rate, day = [{ date, inMonth: daysIn(date.slice(0, 7)) }];
  if (metered(setup) || !dear || !rows.some((r) => zoneOf(present, r.t, setup) === dear)) return null;
  const all = rows.reduce((s, r) => s + r.bought, 0), ones = setup.list.filter((t) => t !== present && zoneIds(t).length === 1 && rateAt(t, date))
    .map((t) => { const { rate } = rateAt(t, date), price = Object.values(rate.price)[0], fee = feesOf(day, t).fixed; return { price, fee, value: all * price + fee }; });
  const one = cheapest(ones);
  if (!one || at.price[dear] <= one.price) return null;
  const spare = rows.reduce((s, r) => { const z = zoneOf(present, r.t, setup); return s + (z === dear ? 0 : r.bought * (one.price - at.price[z])); }, one.fee - feesOf(day, present).fixed);
  return Math.max(0, spare / (at.price[dear] - one.price));
}

const DAY = 24 * HOUR, CLOSE = 0.01;     // a day's or a week's difference below this part of the cost is none
const shifted = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);

// The days, first and last, of the "day" or the "week" (Monday to Sunday) that `date` lies in.
export function spanOf(view, date) {
  if (view !== "week") return { from: date, to: date };
  const from = shifted(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
  return { from, to: shifted(from, 6) };
}
function datesOf(from, to) {
  const out = [];
  for (let d = from; d <= to; d = shifted(d, 1)) out.push({ date: d, inMonth: daysIn(d.slice(0, 7)) });
  return out;
}

// The days `from` to `to` in every tariff, and each hour by its source. What is still to come is forecast; without a forecast only whole days are
// compared. `sources`: Map(hour, {solar, battery}) in kWh, null for a home that has only the grid.
// {costs: [{id, name, total}], best, one (the cheapest of one price), gap, verdict, share, threshold, over, energy, ahead, soFar, to (the last day compared), days: [{date, dear, rest, limit, over, gap, ahead, hours}]};
// a day's gap is to the cheapest tariff of one price. An hour: {t, hour, dear, bought, over, solar, battery, known, ahead}.
export function periodOf(rows, setup, now, solar, { from, to, sources = null }) {
  const start = Math.floor(now / HOUR) * HOUR, local = (t) => localOf(t, setup.timeZone), today = local(start).date;
  const read = hoursOf(rows).filter((r) => r.t < start), begin = metered(setup) ? firstDay(setup) : null, old = metered(setup) && billOld(read, setup);
  const { rows: filled, ready } = to < today ? { rows: [], ready: true } : outlook(read, setup, now, { ...solar, until: to });
  const past = [...read, ...filled], last = past.findLast((r) => local(r.t).date <= to), ending = last && local(last.t);
  // The last day with all its hours: a meter that fell silent, or whose last hour is not there yet, leaves its day open.
  const whole = !ending ? to : ending.hour === 23 ? ending.date : shifted(ending.date, -1);
  const present = setup.list.find((t) => t.id === setup.current), own = setup.list.indexOf(present), by = new Map();
  for (const r of past) { const d = local(r.t).date; if (d >= from && d <= to && (!begin || d >= begin)) { if (!by.has(d)) by.set(d, []); by.get(d).push(r); } }
  const costsOf = (hours, first, last) => setup.list.map((t) => (old || !hours.length ? null : costIn(t, setup, past, { from: hours[0].t, to: hours.at(-1).t + HOUR, days: datesOf(first, last) })));
  const ones = setup.list.map((t, i) => i !== own && zoneIds(t).length === 1);

  const days = [...by].map(([date, hours]) => {
    const dearest = zonesByPrice(present, date)[0], isDear = (r) => dearest != null && zoneOf(present, r.t, setup) === dearest, known = date <= whole;
    const sum = (test) => hours.reduce((s, r) => s + (test(r) ? r.bought : 0), 0), dear = dearest == null ? null : sum(isDear), limit = known ? limitOf(setup, date, hours) : null;
    const each = limit == null ? Infinity : limit / hours.filter(isDear).length, costs = known && !metered(setup) ? costsOf(hours, date, date) : [];
    const one = cheapest(costs.map((c, i) => ({ value: ones[i] ? c?.total ?? null : null })));
    return {
      date, dear, rest: sum((r) => !isDear(r)), limit, over: limit == null ? 0 : Math.max(0, dear - limit), gap: one && costs[own] ? costs[own].total - one.value : null, ahead: date >= today && ready,
      hours: hours.map((r) => {
        const source = sources?.get(r.t), ahead = r.t >= start;
        return { t: r.t, hour: local(r.t).hour, dear: isDear(r), bought: r.bought, over: isDear(r) ? Math.max(0, r.bought - each) : 0, solar: source?.solar ?? 0, battery: source?.battery ?? 0, known: !sources || ahead || !!source, ahead };
      }),
    };
  });

  // A running day alone has nothing whole: what it cost so far is said, without a verdict.
  const done = days.filter((d) => d.date <= whole), soFar = !done.length && days.length > 0, compared = soFar ? days : done, end = soFar ? days.at(-1).date : whole;
  const inside = compared.flatMap((d) => by.get(d.date)), costs = costsOf(inside, compared[0]?.date, end);
  const best = cheapest(costs.map((c, i) => ({ i, value: i === own ? null : c?.total ?? null }))), mine = costs[own]?.total ?? null, gap = best && mine != null && !soFar ? mine - best.value : null;
  const one = cheapest(costs.map((c, i) => ({ i, value: ones[i] ? c?.total ?? null : null })));
  const energy = days.reduce((s, d) => s + (d.dear ?? 0) + d.rest, 0), all = compared.reduce((s, d) => s + (d.dear ?? 0) + d.rest, 0);
  const share = all > 0 && compared.some((d) => d.dear != null) ? compared.reduce((s, d) => s + (d.dear ?? 0), 0) / all : null, threshold = soFar ? null : thresholdIn(setup, costs, all, end);
  return {
    costs: setup.list.map((t, i) => ({ id: t.id, name: t.name, total: costs[i]?.total ?? null })), best: best ? setup.list[best.i].id : null, one: one ? setup.list[one.i].id : null, gap, verdict: verdictOf(gap, mine, CLOSE),
    share, threshold, over: threshold == null || share == null ? null : Math.max(0, share - threshold) * all, energy, ahead: ready && to >= today, soFar, to: end, days,
    billOld: old, expired: costs.reduce((e, c) => earlier(e, c?.expired ?? null), null), estimatedShare: estimatedShare(inside),
  };
}
