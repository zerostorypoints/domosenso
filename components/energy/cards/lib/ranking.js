// The devices in order, each with its part of the home's use, and what has no meter of its own.
// No DOM and no Home Assistant: the card gives the readings (device-list.js, device-sums.js).
import { spanOf, sumIn } from "./device-sums.js";
import { shares } from "./shares.js";

export const TOLERANCE = 0.05, EXCESS_MS = 60_000, ORDER_MS = 30_000;
// Less than what the card prints as 0: half a watt, 0.05 kWh.
const REST_W = 0.5, REST_KWH = 0.05;
const KINDS = ["on", "zero", "offline", "no_power", "no_data"];

const sum = (values) => values.reduce((a, b) => a + b, 0);
const numbered = (rows) => { let n = 0; return rows.map((r) => ({ ...r, place: r.kind === "on" ? ++n : null })); };

// A device's outer meters, the nearest first; a circle of names is an end.
function outerOf(devices) {
  const by = new Map(devices.map((d) => [d.stat, d]));
  return (d) => {
    const out = [];
    for (let o = by.get(d.within); o && o !== d && !out.includes(o); o = by.get(o.within)) out.push(o);
    return out;
  };
}

// `read`: stat -> what the device used (null: not known); `own`: the part of it that no outer meter counted,
// which is set against `home` (null: not known). `patient`: an excess is not yet believed. `parts`: false when
// home and rows cover different times. `silent(d)`: some of its use is in the remainder.
function against({ devices, rows, read, own, home, patient = false, parts = true, since = null, until = null, silent }) {
  const counted = devices.filter((d) => own.get(d.stat) != null), used = sum(counted.map((d) => own.get(d.stat)));
  const excess = home != null && used > home * (1 + TOLERANCE), incomplete = excess && !patient;
  const known = home != null && !incomplete, left = known ? Math.max(0, home - used) : null, part = new Map();
  let share = null;
  if (known && parts) {
    const all = shares([...counted.map((d) => own.get(d.stat)), left]), whole = Math.max(home, used);
    for (const d of devices) if (!d.store) part.set(d.stat, whole > 0 && read.get(d.stat) != null ? Math.round((100 * read.get(d.stat)) / whole) : 0);
    // Those that stand alone add up to 100 with the remainder.
    counted.forEach((d, i) => { if (own.get(d.stat) === read.get(d.stat)) part.set(d.stat, all[i]); });
    share = all.at(-1);
  }
  const names = new Map(devices.map((d) => [d.stat, d.name])), order = [...rows].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (b.value ?? 0) - (a.value ?? 0));
  return {
    rows: numbered(order.map((r) => ({ ...r, within: names.get(r.within) ?? null, share: r.kind === "on" ? part.get(r.stat) ?? null : null }))),
    rest: { value: left, share, since, until, incomplete, includes: devices.filter(silent).map((d) => d.name) },
    excess,
  };
}

// A device `apart` is in its place, and its use stays in the remainder or in the meter that holds it. A `store` (a battery) has no part of the home's use.
// `watts(rate)` -> W or null; `excessMs`: how long the devices have been above the home.
export function rankNow({ devices, watts, homeWatts, excessMs }) {
  const read = new Map(devices.map((d) => { const w = d.rate ? watts(d.rate) : null; return [d.stat, w == null ? null : Math.max(0, w)]; }));
  const outer = outerOf(devices), covered = (d) => outer(d).some((o) => read.get(o.stat) != null);
  const rows = devices.map((d) => {
    const value = read.get(d.stat);
    return { stat: d.stat, name: d.name, within: d.within, kind: value == null ? (d.rate ? "offline" : "no_power") : value < REST_W ? "zero" : "on", value, since: null, until: null };
  });
  return against({ devices, rows, read, own: new Map(devices.map((d) => [d.stat, d.apart || covered(d) ? null : read.get(d.stat)])), home: homeWatts == null ? null : Math.max(0, homeWatts),
    patient: excessMs < EXCESS_MS, silent: (d) => !d.apart && read.get(d.stat) == null && !covered(d) });
}

// What a meter counted in a period: {value (kWh, or null), since, until}, the times only where it did not count all of it.
export function countedIn({ start, end, rows: data }, stat) {
  const rows = data.get(stat) ?? [], span = spanOf(rows, start, end);
  return { value: sumIn(rows, start, end), since: span && span.from > start ? span.from : null, until: span && span.to < end ? span.to : null };
}

// From when to when each of the home's counters counted; null for one that did not.
const spansOf = (home, { start, end, rows }) => [...home.plus, ...home.minus].map((s) => {
  const of = rows.get(s) ?? [], span = spanOf(of, start, end);
  // A solar counter is silent at night because nothing is made, not because something is missing.
  return home.sleeps.includes(s) && of.length ? { from: span?.from ?? start, to: end } : span;
});
// What the home used from a moment on; null when one of its counters did not count all of that time.
export function homeSince(home, sums, from) {
  const spans = spansOf(home, sums), total = (stats) => sum(stats.map((s) => sumIn(sums.rows.get(s) ?? [], from, sums.end) ?? 0));
  return spans.length && spans.every((s) => s && s.from <= from && s.to >= sums.end) ? Math.max(0, total(home.plus) - total(home.minus)) : null;
}

export function rankPeriod({ devices, home, sums: { start, end, rows: data } }) {
  const of = (stat) => data.get(stat) ?? [];
  const rows = devices.map((d) => {
    const { value, since, until } = countedIn({ start, end, rows: data }, d.stat);
    return { stat: d.stat, name: d.name, within: d.within, kind: value == null ? "no_data" : value < REST_KWH ? "zero" : "on", value, since, until };
  });
  // The home and the devices are set against each other only while all of the home's counters counted.
  const spans = spansOf(home, { start, end, rows: data });
  let from = start, to = end, whole = spans.length > 0 && !spans.includes(null);
  if (whole) {
    from = Math.max(...spans.map((s) => s.from));
    to = Math.min(...spans.map((s) => s.to));
    if (from >= to) [from, to, whole] = [start, end, false];
  }
  const total = (stats) => sum(stats.map((s) => sumIn(of(s), from, to) ?? 0));
  const outer = outerOf(devices), counts = new Map(devices.map((d) => [d.stat, spanOf(of(d.stat), from, to)]));
  const around = (d) => outer(d).map((o) => counts.get(o.stat)).filter(Boolean);
  const alone = (d) => { const spans = around(d); return sumIn(of(d.stat).filter((r) => !spans.some((s) => r.t >= s.from && r.t < s.to)), from, to); };
  // The times a device did not count, unless an outer meter did.
  const silent = (d) => {
    if (d.apart) return false;
    const span = counts.get(d.stat), gaps = span ? [[from, span.from], [span.to, to]].filter(([a, b]) => b > a) : [[from, to]];
    return gaps.some(([a, b]) => !around(d).some((s) => s.from <= a && s.to >= b));
  };
  const { rows: ranked, rest } = against({ devices, rows, read: new Map(devices.map((d) => [d.stat, sumIn(of(d.stat), from, to)])), own: new Map(devices.map((d) => [d.stat, d.apart ? null : alone(d)])),
    home: whole ? Math.max(0, total(home.plus) - total(home.minus)) : null, parts: from === start && to === end, since: from > start ? from : null, until: to < end ? to : null, silent });
  return { rows: ranked, rest };
}

// The order shown stays for 30 seconds, so that rows do not jump; the values stay live. `held`: {stats, at} of the last change.
export function holdOrder(held, rows, now) {
  const stats = rows.map((r) => r.stat), same = held?.stats.length === stats.length && held.stats.every((s) => stats.includes(s));
  if (!same || (now - held.at >= ORDER_MS && held.stats.some((s, i) => s !== stats[i]))) return { rows: numbered(rows), held: { stats, at: now } };
  return { rows: numbered(held.stats.map((s) => rows[stats.indexOf(s)])), held };
}
