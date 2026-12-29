// The hours of the month still to come (SPEC-116): each is the mean of the same hour on the last days of its kind. The meter sees only what the
// home's own sources did not cover, so panels are in it already; where the sun is forecast, the days whose forecast was nearest are taken.
// Forecast is compared with forecast, so an error it always makes cancels out.
import { HOUR } from "./history.js";
import { kindOf, localOf } from "./tariff.js";

const DAYS = 5, BACK = 42, WHOLE = 23;
const LATE = 2 * HOUR;                 // a reading comes some minutes after its hour; only a longer silence is a guess worth telling
const NEED = { working: 3, free: 2 }, SURE = 28;

// `until`: the last day to forecast, else the month's.
// {rows, ready, early}: rows from the hour after the last reading on, those a silent meter left out marked `estimated`. `kept` and `ahead` are Map(date, kWh): what was forecast for days gone by, and for days to come.
export function outlook(rows, setup, now, { kept = new Map(), ahead = new Map(), until = null } = {}) {
  const local = (t) => localOf(t, setup.timeZone), kindAt = (l) => (kindOf(l, setup.holidays) === "working" ? "working" : "free");
  const running = Math.floor(now / HOUR) * HOUR, start = rows.length ? Math.min(running, rows.at(-1).t + HOUR) : running, today = local(running), days = new Map();
  for (const r of rows) {
    const l = local(r.t);
    if (l.date >= today.date || r.estimated) continue;
    if (!days.has(l.date)) days.set(l.date, { date: l.date, kind: kindAt(l), hours: [] });
    days.get(l.date).hours.push({ hour: l.hour, bought: r.bought, sold: r.sold });
  }
  const whole = [...days.values()].filter((d) => d.hours.length >= WHOLE).reverse();
  const recent = whole.filter((d) => Date.parse(today.date) - Date.parse(d.date) <= BACK * 24 * HOUR);
  const like = { working: recent.filter((d) => d.kind === "working"), free: recent.filter((d) => d.kind === "free") };
  const ready = like.working.length >= NEED.working && like.free.length >= NEED.free, early = whole.length < SURE;
  if (!ready) return { rows: [], ready, early };

  const chosen = (date, kind) => {
    const sun = ahead.get(date);
    if (sun == null) return like[kind].slice(0, DAYS);
    const off = (d) => Math.abs(kept.get(d.date) - sun);
    const known = like[kind].filter((d) => kept.has(d.date)).sort((a, b) => off(a) - off(b));
    return [...known, ...like[kind].filter((d) => !kept.has(d.date))].slice(0, DAYS);
  };
  const means = new Map();
  const meansOf = (l) => {
    if (!means.has(l.date)) {
      const sums = Array.from({ length: 24 }, () => ({ bought: 0, sold: 0, n: 0 }));
      for (const d of chosen(l.date, kindAt(l))) for (const h of d.hours) { const s = sums[h.hour]; s.bought += h.bought; s.sold += h.sold; s.n++; }
      means.set(l.date, sums.map(({ bought, sold, n }) => (n ? { bought: bought / n, sold: sold / n } : { bought: 0, sold: 0 })));
    }
    return means.get(l.date)[l.hour];
  };
  const out = [];
  for (let t = start, l = local(t); until ? l.date <= until : l.date.slice(0, 7) <= today.date.slice(0, 7); t += HOUR, l = local(t)) out.push({ t, ...meansOf(l), ...(t < running - LATE && { estimated: true }) });
  return { rows: out, ready, early };
}
