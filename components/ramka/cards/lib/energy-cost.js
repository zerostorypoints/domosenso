// Pure energy and cost maths (SPEC-066). No Home Assistant access and no rounding here:
// callers round only for display, so sums of parts stay consistent.

const ENERGY_FACTOR = { kWh: 1, MWh: 0.001, Wh: 1000 };
// Subunits of the home currency; the price is divided by 100 to reach the currency.
const SUBUNITS = new Set(["ct", "c", "Rp.", "Rp", "\u00f6re", "gr"]);
const ISO_CURRENCY = /^[A-Z]{3}$/;

// "<money>/<energy>" → currency and the factor that turns the entity's number into currency per kWh.
export function parsePriceUnit(unit, haCurrency) {
  const [money, energy, ...rest] = String(unit ?? "").split("/").map((part) => part.trim());
  if (rest.length || !money || !Object.hasOwn(ENERGY_FACTOR, energy)) return null;
  if (ISO_CURRENCY.test(money)) return { currency: money, factor: ENERGY_FACTOR[energy] };
  if (SUBUNITS.has(money) && haCurrency) return { currency: haCurrency, factor: ENERGY_FACTOR[energy] * 0.01 };
  return null;
}

const priceOf = (state, factor) => {
  if (typeof state !== "string" || state.trim() === "") return null;
  const value = Number(state);
  return Number.isFinite(value) ? value * factor : null;
};

// History rows (sorted by time) → intervals in which one price holds; null where it is unknown.
export function priceSteps(rows, start, factor) {
  const steps = [];
  if (!rows.length || start < rows[0].t) {
    steps.push({ from: start, to: rows.length ? rows[0].t : Infinity, price: null });
  }
  rows.forEach((row, i) => {
    steps.push({ from: row.t, to: i + 1 < rows.length ? rows[i + 1].t : Infinity, price: priceOf(row.s, factor) });
  });
  return steps;
}

// Each bucket is priced at the step in force at its start. Counters can step back (meter
// replaced, reset), so a negative change is ignored rather than refunded.
export function rangeCost(buckets, steps) {
  let kwh = 0;
  let cost = 0;
  let unpricedKwh = 0;
  for (const bucket of buckets) {
    const change = Math.max(0, bucket.change);
    const step = steps.find((s) => bucket.start >= s.from && bucket.start < s.to);
    kwh += change;
    if (step && step.price !== null) cost += change * step.price;
    else unpricedKwh += change;
  }
  return { kwh, cost: steps.some((s) => s.price !== null) ? cost : null, unpricedKwh };
}

// Cuts the buckets that straddle [from, to) to the time share inside it; buckets outside drop out.
export function prorate(buckets, from, to, bucketMs) {
  const out = [];
  for (const bucket of buckets) {
    const overlap = Math.min(bucket.start + bucketMs, to) - Math.max(bucket.start, from);
    if (overlap > 0) out.push({ start: bucket.start, change: bucket.change * Math.min(1, overlap / bucketMs) });
  }
  return out;
}

export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Energy of one run of a load that shares a meter: gross window energy minus what the other
// devices drew (baseline power × hours). A home-supplied estimate replaces an implausible result.
export function runNet({ grossKwh, hours, before, after, estimate }) {
  let result = { kwh: grossKwh, kind: "gross" };
  if (before !== null && before !== undefined) {
    const complete = after !== null && after !== undefined;
    const baseline = complete ? (before + after) / 2 : before;
    const net = grossKwh - (baseline * hours) / 1000;
    if (net > 0) result = { kwh: net, kind: complete ? "net" : "provisional" };
  }
  if (estimate) {
    const expected = estimate.start_kwh + estimate.per_hour_kwh * hours;
    const tolerance = estimate.tolerance ?? 0.4;
    if (Number.isFinite(expected) && expected > 0 && Math.abs(result.kwh - expected) / expected > tolerance) {
      return { kwh: expected, kind: "estimate" };
    }
  }
  return result;
}
