// The run of a machine (pages/appliances.js), from the Recorder's history: with a meter its power since the start and what
// it has used, read once a minute; of every machine that tells its phases what it did when, read every five minutes.
import { FAIL_AGE, MAX_AGE, sessionCache } from "./history.js";
import { sourceOf } from "./virtual-meter.js";

const FRESH = 60 * 1000;
// More points than this say nothing more in a card: they are averaged by time.
const MOST = 240;
let sessions = new WeakMap();
export const clearRuns = () => { sessions = new WeakMap(); };

const numeric = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const KWH = { Wh: .001, kWh: 1, MWh: 1000 };

// Which time a machine's run takes, in ms; null where there is none to show.
export function runOf(m, now) {
  if (!m.since || !["running", "paused", "done", "error"].includes(m.state)) return null;
  const from = m.since.getTime(), to = m.state === "done" ? m.finished?.getTime() : now.getTime();
  return to > from ? { from, to } : null;
}

// A counter's rise over its rows. One that begins anew counts from there; one that falls a little, or for one reading
// only, does not: its total since it was made would count as used.
const ANEW = .9;
export function risen(rows) {
  const told = rows.map((r) => r.v).filter((v) => v !== null).filter((v, i, all) => v !== all[i - 1]);
  if (!told.length) return null;
  let sum = 0, last = told[0];
  for (let i = 1; i < told.length; i++) {
    const v = told[i];
    if (v < last && (v >= last * ANEW || told[i + 1] >= last * ANEW)) continue;
    sum += v >= last ? v - last : v;
    last = v;
  }
  return sum;
}

// Rows [{t, v}] between two times, each value holding until the next; null is a time without a reading. An average hides
// a short peak: the most and the least stand in their places as they were.
export function thinned(rows, { from, to }) {
  const inside = rows.map((r) => ({ t: Math.max(from, r.t), v: r.v })).filter((r) => r.t <= to);
  if (inside.length <= MOST) return inside;
  const step = (to - from) / MOST, out = [];
  let most = null, least = null;
  for (let k = 0, i = 0; k < MOST; k++) {
    const a = from + k * step, b = a + step;
    let sum = 0, time = 0;
    while (i + 1 < inside.length && inside[i + 1].t <= a) i++;
    for (let j = i; j < inside.length && inside[j].t < b; j++) {
      const long = Math.min(b, inside[j + 1]?.t ?? to) - Math.max(a, inside[j].t);
      const { v } = inside[j];
      if (v === null || long <= 0) continue;
      sum += v * long; time += long;
      if (!most || v > most.v) most = { k, v };
      if (!least || v < least.v) least = { k, v };
    }
    out.push({ t: a, v: time ? sum / time : null });
  }
  if (!most || most.v === least.v) return out;
  out[most.k].v = most.v;
  if (least.k === most.k) out.splice(most.k + 1, 0, { t: out[most.k].t + step / 2, v: least.v }); else out[least.k].v = least.v;
  return out;
}

const LATE = 120e3;

// {power: [{t, v}], used (kWh, or null), cost (in its own currency, where `readings` has a counter for it; or null), green (the kWh of it from the sun, likewise), whole} of a run; null when it cannot be read. whole: it is over, and was read when
// the Recorder had all of it, so that nobody needs to read it again.
export function readRun(hass, m, now) {
  const span = runOf(m, now), { power, energy, cost, green } = m.readings;
  if (!span || (!power && !energy) || typeof hass?.callWS !== "function") return Promise.resolve(null);
  const at = now.getTime(), cache = sessionCache(sessions, hass, at), key = JSON.stringify([m.entity, span.from, m.state === "done" ? span.to : 0, power, energy, cost, green]);
  const hit = cache.get(key);
  if (hit && at - hit.at < (hit.failed ? FAIL_AGE : FRESH)) return hit.promise;
  const entry = { at, failed: false, promise: null };
  const read = async (ids) => {
    const result = await hass.callWS({ type: "history/history_during_period", start_time: new Date(span.from).toISOString(), end_time: new Date(span.to).toISOString(),
      entity_ids: ids.filter(Boolean), minimal_response: true, no_attributes: true, significant_changes_only: false });
    return ids.map((id) => ({ id, rows: (Array.isArray(result?.[id]) ? result[id] : []).map((r) => ({ t: (r.lu ?? r.lc) * 1000, v: numeric(r.s) })).filter((r) => Number.isFinite(r.t)) }));
  };
  entry.promise = Promise.resolve().then(async () => {
    let got = await read([power, energy, cost, green]);
    // A virtual meter (SPEC-115) that came after the run began: what it reads was there before it.
    if (got.some(({ id, rows }) => sourceOf(hass, id) && !(rows[0]?.t <= span.from + LATE))) {
      const before = await read([power, energy, cost, green].map((id) => sourceOf(hass, id) ?? id));
      if (before.some(({ rows }) => rows.length)) got = before;
    }
    const [watts, counter, paid, sunny] = got, factorOf = ({ id }) => KWH[hass.states?.[id]?.attributes?.unit_of_measurement], factor = factorOf(counter), rise = factor ? risen(counter.rows) : null;
    // A counter younger than the run knows only a part of it.
    const own = ({ rows }) => (rows[0]?.t <= span.from + LATE ? risen(rows) : null), lit = own(sunny);
    return { ...span, whole: m.state === "done" && at - span.to >= FRESH, power: thinned(watts.rows, span), used: rise === null ? null : rise * factor, cost: own(paid), green: lit === null || !factorOf(sunny) ? null : lit * factorOf(sunny) };
  }).catch(() => { entry.failed = true; return null; });
  cache.set(key, entry);
  return entry.promise;
}

// Round clock times within a run, four at most and none near its ends: [{t, x (percent)}].
export function timesOf({ from, to }) {
  const whole = to - from, step = [5, 10, 15, 30, 60, 120, 240, 480, 1440].map((n) => n * 60000).find((s) => whole / s <= 4.5) ?? whole;
  const zone = new Date(from).getTimezoneOffset() * 60000, out = [];
  for (let t = Math.ceil((from - zone) / step) * step + zone; t < to; t += step) {
    const x = ((t - from) / whole) * 100;
    if (x > 15 && x < 85) out.push({ t, x: +x.toFixed(2) });
  }
  return out;
}

// What a machine did when: [{from, to, key}] without a gap, key its phase, "paused", or null where it told none.
export function courseOf(rows, m, { from, to }) {
  const out = [];
  const add = (t, key) => {
    const last = out.at(-1);
    if (last && last.key === key) return;
    if (last) last.to = t;
    out.push({ from: t, to, key });
  };
  for (const r of rows) if (r.t <= to && !["unavailable", "unknown"].includes(r.state)) add(Math.max(from, r.t), r.key);
  if (!out.length) out.push({ from, to, key: null });
  out[0].from = from;
  // What it does this moment may be newer than what was read.
  if (m.state !== "done") add(to, keyOf(m.state, m.phase));
  return out.filter((s) => s.to > s.from || s === out.at(-1)).reduce((all, s) => {
    const last = all.at(-1);
    // A phase told for some seconds only is no part of its own.
    if (last && (last.key === s.key || (s.to - s.from < 20000 && s !== out.at(-1)))) last.to = s.to; else all.push(s);
    return all;
  }, []);
}
const keyOf = (state, phase) => (state === "paused" ? "paused" : phase ?? null);

// The rows of a machine's own sensor over its run: [{t, state, key}]; null when they cannot be read.
export function readCourse(hass, m, now) {
  const span = runOf(m, now);
  if (!span || typeof hass?.callWS !== "function") return Promise.resolve(null);
  const at = now.getTime(), cache = sessionCache(sessions, hass, at), key = JSON.stringify(["course", m.entity, span.from, m.state === "done"]);
  const hit = cache.get(key);
  if (hit && at - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({
    type: "history/history_during_period", start_time: new Date(span.from).toISOString(), end_time: new Date(span.to).toISOString(),
    entity_ids: [m.entity], minimal_response: false, no_attributes: false, significant_changes_only: false,
  })).then((result) => (Array.isArray(result?.[m.entity]) ? result[m.entity] : []).map((r) => ({ t: (r.lu ?? r.lc) * 1000, state: r.s, key: keyOf(r.s, r.a?.phase) })).filter((r) => Number.isFinite(r.t)))
    .catch(() => { entry.failed = true; return null; });
  cache.set(key, entry);
  return entry.promise;
}

// The run as one path in a box of 100 x 100: {line, marks, last}; marks are the most and the least it drew, [{v, y}], the
// least left out where it stands beside the most. Null under two readings. low: what fills the card at least, in the
// sensor's unit.
export function drawRun(run, low = 100) {
  const rows = run?.power ?? [], seen = rows.map((r) => r.v).filter((v) => v !== null);
  if (seen.length < 2) return null;
  // Little power stays low: the noise of a machine at rest must not fill the card.
  const most = Math.max(...seen), least = Math.max(0, Math.min(...seen)), top = Math.max(low, most);
  const X = (t) => +(((t - run.from) / (run.to - run.from)) * 100).toFixed(2), Y = (v) => +(100 - (Math.max(0, v) / top) * 100).toFixed(2);
  let line = "";
  rows.forEach((r, i) => {
    if (r.v === null) return;
    const end = X(rows[i + 1]?.t ?? run.to);
    line += rows[i - 1] && rows[i - 1].v !== null ? `V${Y(r.v)}H${end}` : `M${X(r.t)},${Y(r.v)}H${end}`;
  });
  return { line, marks: [most, least].map((v) => ({ v, y: Y(v) })).filter((m, i) => !i || m.y - Y(most) >= 40), last: rows.at(-1).v === null ? null : Y(rows.at(-1).v) };
}
