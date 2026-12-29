// Does the home's tariff pay, and what to change so that it does (SPEC-116). Everything is found by working out the costs again with other hours,
// so it holds for any zones and for net metering alike.
import { HOUR } from "./history.js";
import { billOld, firstDay } from "./net-metering.js";
import { outlook } from "./outlook.js";
import { earlier, estimatedShare } from "./tariff-cost.js";
import { cheapest, costIn, daysFrom, daysIn, hoursOf, limitOf, metered, PART, thresholdIn, verdictOf, zonesByPrice } from "./tariff-period.js";
import { localOf, rateAt, zoneOf } from "./tariff.js";

const LEAST = 5;                       // a difference below this, or 2 % of the cost, is none
const REACH = 0.5;                     // more than half of the dear energy still to come is not moved by anybody
const YEAR = 12, STEPS = 24;
const GUESS = 0.25;                    // a month estimated by more than that is not a whole one

// `more` kWh over the hours that `fits` names, by what they have; evenly when they have nothing. null without such an hour.
function add(rows, more, fits) {
  const mine = rows.filter(fits), all = mine.reduce((s, r) => s + r.bought, 0);
  if (!mine.length) return null;
  return rows.map((r) => (fits(r) ? { ...r, bought: r.bought + (all > 0 ? more * r.bought / all : more / mine.length) } : r));
}

// The smallest x in (0, high] at which `loses(x)` turns, by halving; `loses(0)` and `loses(high)` differ.
function turn(high, loses) {
  const first = loses(0);
  let low = 0;
  for (let i = 0; i < STEPS; i++) { const middle = (low + high) / 2; if (loses(middle) === first) low = middle; else high = middle; }
  return high;
}

export function monthOf(rows, setup, now, solar = {}) {
  const start = Math.floor(now / HOUR) * HOUR, today = localOf(start, setup.timeZone).date, month = today.slice(0, 7), begin = firstDay(setup);
  const read = hoursOf(rows).filter((r) => r.t < start), date = (r) => localOf(r.t, setup.timeZone).date;
  const { rows: filled, ready, early } = outlook(read, setup, now, solar);
  // What a meter silent until now left out is filled as the hours to come are.
  const known = [...read, ...filled.filter((r) => r.t < start)], coming = filled.filter((r) => r.t >= start), old = metered(setup) && billOld(read, setup);
  const measured = known.filter((r) => { const d = date(r); return d.slice(0, 7) === month && (!metered(setup) || !begin || d >= begin); });
  const present = setup.list.find((t) => t.id === setup.current), last = `${month}-${daysIn(month)}`, daysLeft = daysIn(month) - Number(today.slice(8)) + 1;
  // A month known only from some day on is compared from then on.
  const from = measured[0]?.t ?? start, since = measured.length ? date(measured[0]) : null, first = since ?? today;
  const past = metered(setup) ? known : measured, end = coming.length ? coming.at(-1).t + HOUR : start;
  const costs = (rest, whole) => setup.list.map((t) => (old ? null : costIn(t, setup, whole ? [...past, ...rest] : past, { from, to: whole ? end : start, days: daysFrom(first, whole ? last : today) })));
  const soFar = costs([], false), atEnd = ready ? costs(coming, true) : null, shown = atEnd ?? soFar;
  const own = setup.list.indexOf(present), choice = shown.map((c, i) => ({ i, value: c?.total ?? null }));
  const best = cheapest(choice.filter((c) => c.i !== own)), mine = choice[own].value;
  const gap = mine != null && best && (measured.length || ready) ? mine - best.value : null, verdict = ready ? verdictOf(gap, mine, PART, LEAST) : null;
  const zones = zonesByPrice(present, today), energy = {};
  for (const r of [...measured, ...coming]) { const z = zoneOf(present, r.t, setup); energy[z] = (energy[z] ?? 0) + r.bought; }
  const all = Object.values(energy).reduce((s, v) => s + v, 0);

  // Each day: what was bought in the dearest zone and in the others; null for a tariff of one zone. Today counts with what is still forecast; without
  // a forecast its rest is not known, nor what it bears.
  const days = new Map();
  for (const r of [...measured, ...coming]) { const d = date(r); if (!days.has(d)) days.set(d, []); days.get(d).push(r); }
  const list = [...days].map(([d, hours]) => {
    const isDear = (r) => zones.length > 0 && zoneOf(present, r.t, setup) === zones[0], sum = (rows) => rows.reduce((s, r) => s + r.bought, 0);
    const dear = zones.length ? sum(hours.filter(isDear)) : null, limit = d >= today && !ready ? null : limitOf(setup, d, hours);
    return { date: d, dear, rest: sum(hours.filter((r) => !isDear(r))), ahead: ready && d >= today, limit, over: limit == null ? 0 : Math.max(0, dear - limit) };
  });

  // Whether the present tariff costs more than the best other one, with other hours to come.
  const loses = (rest) => { const v = costs(rest, true).map((c) => c?.total ?? null); return v[own] > Math.min(...v.filter((x, i) => i !== own && x != null)); };
  const inZone = (id) => (r) => zoneOf(present, r.t, setup) === id;
  let move = null;
  if (verdict === "loses" && zones.length) {
    const dear = inZone(zones[0]), cheap = inZone(zones.at(-1)), left = coming.filter(dear).reduce((s, r) => s + r.bought, 0);
    const moved = (part) => add(coming.map((r) => (dear(r) ? { ...r, bought: r.bought * (1 - part) } : r)), part * left, cheap);
    const possible = left > 0 && moved(REACH) && !loses(moved(REACH));
    const kwh = possible ? turn(REACH, (x) => loses(moved(x))) * left : null;
    move = possible ? { kwh, perDay: kwh / daysLeft } : "none";
  }
  const share = zones.length && all > 0 ? (energy[zones[0]] ?? 0) / all : null;
  const threshold = verdict ? thresholdIn(setup, shown, all, today) : null;
  return {
    costs: setup.list.map((t, i) => ({ id: t.id, name: t.name, soFar: soFar[i]?.total ?? null, atEnd: atEnd?.[i]?.total ?? null })),
    best: best ? setup.list[best.i].id : null, gap, verdict, ready, early, since,
    share, threshold, over: threshold != null && share != null ? Math.max(0, share - threshold) * all : move?.kwh ?? null,
    days: list, energy: all, move, daysLeft, estimatedShare: estimatedShare(measured), billOld: old,
    expired: shown.reduce((e, c) => earlier(e, c?.expired ?? null), null),
  };
}

// The whole months gone by, twelve at most, each at today's prices: what the same use would cost from now on.
export function yearOf(rows, setup, now) {
  const today = localOf(now, setup.timeZone).date, known = hoursOf(rows), old = metered(setup) && billOld(known, setup), begin = metered(setup) ? firstDay(setup) : null, months = new Map();
  for (const r of known) {
    const d = localOf(r.t, setup.timeZone).date;
    if (d.slice(0, 7) >= today.slice(0, 7) || (begin && d < begin)) continue;
    if (!months.has(d.slice(0, 7))) months.set(d.slice(0, 7), []);
    months.get(d.slice(0, 7)).push(r);
  }
  const own = setup.list.findIndex((t) => t.id === setup.current), sums = setup.list.map(() => 0);
  const list = [...months].slice(-YEAR).map(([month, hours]) => {
    const first = localOf(hours[0].t, setup.timeZone), last = localOf(hours.at(-1).t, setup.timeZone).date;
    const span = { from: hours[0].t, to: hours.at(-1).t + HOUR, days: daysFrom(first.date, last), asOf: today };
    const costs = setup.list.map((t) => (old ? null : costIn(t, setup, metered(setup) ? known : hours, span)?.total ?? null));
    costs.forEach((c, i) => { sums[i] = c == null || sums[i] == null ? null : sums[i] + c; });
    return { month, costs, whole: first.date.endsWith("-01") && first.hour === 0 && Number(last.slice(8)) === daysIn(month) && estimatedShare(hours) <= GUESS, hours };
  });
  const since = known.length ? localOf(known[0].t, setup.timeZone).date : null;
  const best = list.length ? cheapest(sums.map((value, i) => ({ i, value })).filter((c) => c.i !== own)) : null;
  const sum = best && sums[own] != null ? sums[own] - best.value : null, verdict = verdictOf(sum, sums[own], PART, LEAST);
  const whole = list.filter((m) => m.whole).length, at = [own, best?.i].filter((i) => i != null).map((i) => rateAt(setup.list[i], today));
  const expired = at.reduce((e, x) => earlier(e, x?.expired ? x.rate.until : null), null);
  return {
    months: list.map((m) => ({ month: m.month, gap: sum == null ? null : m.costs[own] - m.costs[best.i], whole: m.whole })),
    sum, verdict, best: best ? setup.list[best.i].id : null, whole, since, expired, billOld: old, estimatedShare: estimatedShare(list.flatMap((m) => m.hours)),
    change: whole >= YEAR && !expired && verdict === "loses" ? setup.list[best.i].id : null,
  };
}
