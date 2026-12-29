// Which zone of a tariff an hour lies in, and which price holds on its day (SPEC-116). Everything is in the home's own time
// zone, not the viewer's: the electricity meter does not care where somebody looks from.
const HOUR = 3600e3, DAY = 24 * HOUR;

// One formatter per time zone: to build one costs more than to work out a day with it.
const formats = new Map();
function wallOf(t, timeZone) {
  if (!formats.has(timeZone)) formats.set(timeZone, new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }));
  const p = Object.fromEntries(formats.get(timeZone).formatToParts(t).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}
const offsetAt = (t, timeZone) => wallOf(t, timeZone) - Math.floor(t / 60e3) * 60e3;

// Standard time is the smaller offset of the year, north and south of the equator.
const standards = new Map();
function standardOffset(t, timeZone) {
  const year = new Date(t).getUTCFullYear(), key = `${timeZone} ${year}`;
  if (!standards.has(key)) standards.set(key, Math.min(offsetAt(Date.UTC(year, 0, 15), timeZone), offsetAt(Date.UTC(year, 6, 15), timeZone)));
  return standards.get(key);
}

// {date, month, hour, weekday (1 is Monday)} of a moment. `winter`: by a clock that is never put forward.
// A year's hours are asked for again with every tariff and every trial of the advice, so they are kept.
const KEPT = 20000;
const places = new Map();
export function localOf(t, timeZone, clock = "wall") {
  const key = `${clock} ${timeZone}`;
  if (!places.has(key)) places.set(key, new Map());
  const kept = places.get(key), hit = kept.get(t);
  if (hit) return hit;
  const d = new Date(clock === "winter" ? t + standardOffset(t, timeZone) : wallOf(t, timeZone));
  const local = Object.freeze({ date: d.toISOString().slice(0, 10), month: d.getUTCMonth() + 1, hour: d.getUTCHours(), weekday: d.getUTCDay() || 7 });
  if (kept.size >= KEPT) kept.clear();
  kept.set(t, local);
  return local;
}

// Easter Sunday, the anonymous Gregorian algorithm.
function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

export function kindOf(local, holidays) {
  const { dates = [], easter_days: days = [] } = holidays ?? {};
  if (dates.includes(local.date.slice(5)) || (days.length && days.includes((Date.parse(local.date) - easter(Number(local.date.slice(0, 4)))) / DAY))) return "holiday";
  return local.weekday === 7 ? "sunday" : local.weekday === 6 ? "saturday" : "working";
}

// The id of the first zone that fits; the last has no condition.
export function zoneOf(tariff, t, setup) {
  const local = localOf(t, setup.timeZone, setup.clock), kind = kindOf(local, setup.holidays);
  return tariff.zones.find((z) => (!z.months || z.months.includes(local.month)) && (!z.days || z.days.includes(kind))
    && (!z.hours || z.hours.some(([from, to]) => from <= local.hour && local.hour < to))).id;
}

// {rate, expired}: the newest rate that has begun; expired after its last day. null before the first.
export function rateAt(tariff, date) {
  const rate = tariff.rates.findLast((r) => r.from <= date);
  return rate ? { rate, expired: date > rate.until } : null;
}

// A zone is there once for each of its seasons; its id is one.
export const zoneIds = (tariff) => [...new Set(tariff.zones.map((z) => z.id))];
