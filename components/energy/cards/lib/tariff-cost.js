// What the hours of a meter cost in one tariff (SPEC-116). A row is one hour: {t, bought, sold, estimated?}, in kWh.
import { HOUR } from "./history.js";
import { localOf, rateAt, zoneOf } from "./tariff.js";

// When the meter was silent, Home Assistant puts all it counted meanwhile into the hour it came back. In one zone that would be wrong.
export function spreadGaps(rows) {
  const out = [];
  for (const r of rows) {
    const last = out.at(-1), hours = last ? Math.round((r.t - last.t) / HOUR) : 1;
    if (hours <= 1) { out.push(r); continue; }
    for (let i = hours - 1; i >= 0; i--) out.push({ t: r.t - i * HOUR, bought: r.bought / hours, sold: r.sold / hours, estimated: true });
  }
  return out;
}

// Operators settle a home that sells by the hour's difference. Hours that are only a gap's even share stay as they are: the night's purchases
// would vanish in the noon's sales. Under net metering both sides then enter the store, which costs the seller's share of them.
export const netted = (rows) => rows.map((r) => (r.estimated ? r : { ...r, bought: Math.max(0, r.bought - r.sold), sold: Math.max(0, r.sold - r.bought) }));

// The earlier of two last days of expired prices; null: none.
export const earlier = (a, b) => (a && b ? (a < b ? a : b) : a ?? b);

// The fixed fees of `days` [{date, inMonth}]: {fixed, expired (the last day of the oldest price used past it, or null)}, null when one has no price.
export function feesOf(days, tariff, asOf) {
  let fixed = 0, expired = null;
  for (const { date, inMonth } of days) {
    const at = rateAt(tariff, asOf ?? date);
    if (!at) return null;
    fixed += at.rate.fixed / inMonth; if (at.expired) expired = earlier(expired, at.rate.until);
  }
  return { fixed, expired };
}

export function estimatedShare(rows) {
  let all = 0, guessed = 0;
  for (const r of rows) { all += r.bought; if (r.estimated) guessed += r.bought; }
  return all > 0 ? guessed / all : 0;
}

// {total, energy (kWh by zone), fixed, expired, estimatedShare}, or null when an hour lies before the tariff's first price.
// `asOf`: one day whose prices hold for everything.
export function costOf(rows, tariff, setup, { days, asOf = null }) {
  const fees = feesOf(days, tariff, asOf), energy = Object.fromEntries(tariff.zones.map((z) => [z.id, 0]));
  if (!fees) return null;
  let money = 0, { expired } = fees;
  for (const r of rows) {
    const at = rateAt(tariff, asOf ?? localOf(r.t, setup.timeZone).date);
    if (!at) return null;
    const zone = zoneOf(tariff, r.t, setup);
    energy[zone] += r.bought; money += r.bought * at.rate.price[zone]; if (at.expired) expired = earlier(expired, at.rate.until);
  }
  return { total: money + fees.fixed, energy, fixed: fees.fixed, expired, estimatedShare: estimatedShare(rows) };
}
