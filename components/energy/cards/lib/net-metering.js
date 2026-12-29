// A tariff under net metering (SPEC-116): what a home gave to the grid covers later purchases, less the share the seller keeps.
// The rule is that of the Polish sellers who settle by zones: the own zone first, then what no zone claims, then other zones one to one,
// the oldest first, for twelve months. A lot is what one month gave, in kWh before the seller's share: {month, zone (null: any), kwh}.
import { earlier, estimatedShare, feesOf } from "./tariff-cost.js";
import { localOf, rateAt, zoneOf } from "./tariff.js";

const LIFE = 12, NOTHING = 1e-9;
const monthNumber = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const nextDay = (date) => new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10);
// The same day some months on, or that month's last.
function monthsOn(date, n) {
  const m = monthNumber(date) + n, y = Math.floor(m / 12), last = new Date(Date.UTC(y, (m % 12) + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m % 12, Math.min(Number(date.slice(8)), last))).toISOString().slice(0, 10);
}

// The store of a bill is known only if the readings begin with the day after it: what was bought and given between them would be missing.
export const billOld = (rows, setup) => {
  const begin = firstDay(setup);
  return !!begin && rows.length > 0 && localOf(rows[0].t, setup.timeZone).date > nextDay(begin);
};

// The first day the calculation knows: the one after the bill. null without a bill.
export const firstDay = (setup) => (setup.selling.store ? nextDay(setup.selling.store.as_of) : null);

// Zones are served in `order`; what stays to pay by zone, and what stays in store.
export function settle({ bought, lots, factor, order }) {
  const left = lots.map((l) => ({ ...l })).sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0)), billable = { ...bought };
  const use = (zone, fits) => {
    for (const lot of left) {
      if (!(billable[zone] > NOTHING)) return;
      if (!fits(lot)) continue;
      const taken = Math.min(billable[zone], lot.kwh * factor);
      billable[zone] -= taken; lot.kwh -= taken / factor;
    }
  };
  const zones = order.filter((z) => z in billable);
  for (const zone of zones) use(zone, (l) => l.zone === zone);
  for (const zone of zones) use(zone, (l) => l.zone == null);
  for (const zone of zones) use(zone, () => true);
  return { billable, lots: left.filter((l) => l.kwh > NOTHING) };
}

// As costOf, for the hours from `from` to `to`. `rows` are netted and reach back to the bill, for the store is what they left in it.
// A stretch within a billing period costs what the settlement grew by in it, which is below zero when a surplus covers earlier purchases.
export function netMeteringCost(rows, tariff, setup, { from, to, days, asOf = null }) {
  const { factor, period_months: months, store } = setup.selling, begin = firstDay(setup);
  const known = rows.map((r) => ({ r, date: localOf(r.t, setup.timeZone).date })).filter(({ r, date }) => r.t < to && (!begin || date >= begin));
  const fees = feesOf(days, tariff, asOf), energy = Object.fromEntries(tariff.zones.map((z) => [z.id, 0]));
  if (!fees) return null;
  const inside = known.filter(({ r }) => r.t >= from).map(({ r }) => r);
  for (const r of inside) energy[zoneOf(tariff, r.t, setup)] += r.bought;
  let { expired } = fees, total = fees.fixed;
  if (known.length) {
    // Without a bill the periods are the calendar's.
    const first = known[0].date;
    let start = begin ?? `${first.slice(0, 4)}-${String(Math.floor((Number(first.slice(5, 7)) - 1) / months) * months + 1).padStart(2, "0")}-01`;
    const anchor = start;
    let lots = (store?.lots ?? []).map((l) => ({ month: l.month, zone: tariff.id === setup.current ? l.zone ?? null : null, kwh: l.kwh }));
    // What a period's hours up to `end` cost, and the store after them.
    const settled = (hours, end) => {
      const bought = {}, money = {}, given = new Map();
      let onAll = 0, last = null;
      for (const { r, date } of hours) {
        if (r.t >= end) break;
        // Before the tariff's first price only the store matters: its zones and their order.
        const at = rateAt(tariff, asOf ?? date) ?? (r.t < from ? { rate: tariff.rates[0], expired: false } : null);
        if (!at) return null;
        const zone = zoneOf(tariff, r.t, setup), all = at.rate.on_all ?? 0, key = `${date.slice(0, 7)} ${zone}`;
        last = at.rate;
        if (r.t >= from && at.expired) expired = earlier(expired, at.rate.until);
        bought[zone] = (bought[zone] ?? 0) + r.bought; money[zone] = (money[zone] ?? 0) + r.bought * (at.rate.price[zone] - all); onAll += r.bought * all;
        if (r.sold > 0) given.set(key, { month: date.slice(0, 7), zone, kwh: (given.get(key)?.kwh ?? 0) + r.sold });
      }
      if (!last) return { cost: 0, lots };
      const alive = lots.filter((l) => monthNumber(l.month) + LIFE >= monthNumber(start));
      const s = settle({ bought, lots: [...alive, ...given.values()], factor, order: Object.keys(last.price).sort((a, b) => last.price[b] - last.price[a]) });
      const cost = onAll + Object.keys(bought).reduce((sum, z) => sum + (bought[z] > 0 ? money[z] * s.billable[z] / bought[z] : 0), 0);
      return { cost, lots: s.lots };
    };
    for (let n = 1, i = 0; i < known.length; n++) {
      const end = monthsOn(anchor, n * months), hours = [];
      while (i < known.length && known[i].date < end) hours.push(known[i++]);
      const whole = settled(hours, to), before = settled(hours, from);
      if (!whole || !before) return null;
      total += whole.cost - before.cost; lots = whole.lots; start = end;
    }
  }
  return { total, energy, fixed: fees.fixed, expired, estimatedShare: estimatedShare(inside) };
}
