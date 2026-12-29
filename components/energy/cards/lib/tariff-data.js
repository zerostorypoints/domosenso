// What the tariff card reads from Home Assistant (SPEC-116): the tariffs, a year of the grid meter's hours, the solar forecasts, what fed
// the home in each hour, and what each device used.
import { flowOf, powerIds, means, split } from "./data.js";
import { machinesOf } from "./device-list.js";
import { FORECAST } from "./forecast.js";
import { HOUR, MAX_AGE, sessionOf } from "./history.js";
import { dayRecord, RETRY } from "./solar-record.js";
import { localOf, rateAt, zoneOf } from "./tariff.js";
import { zonesByPrice } from "./tariff-period.js";

export const TARIFFS = "sensor.energy_tariffs";
const PRICE = "sensor.energy_price_now";
const BACK = 400 * 24 * HOUR, SAME = 0.0005;

// One setup for one set of attributes, so that who keeps results by it need not compare.
const setups = new WeakMap();
export function setupOf(hass) {
  const a = hass?.states?.[TARIFFS]?.attributes;
  if (!a?.meter?.bought || !Array.isArray(a.list) || !a.list.some((t) => t.id === a.current)) return null;
  const timeZone = hass.config?.time_zone ?? "UTC";
  if (setups.get(a)?.timeZone !== timeZone) setups.set(a, {
    bought: a.meter.bought, sold: a.meter.sold ?? null, clock: a.clock ?? "wall", current: a.current, selling: a.selling ?? { mode: "none" },
    holidays: a.holidays ?? {}, list: a.list, timeZone, currency: a.currency,
  });
  return setups.get(a);
}

const numbers = (list) => (Array.isArray(list) ? list : []).map((x) => ({ t: typeof x.start === "number" ? x.start : Date.parse(x.start), v: x.change == null ? NaN : Number(x.change) }))
  .filter(({ t, v }) => Number.isFinite(t) && Number.isFinite(v)).map(({ t, v }) => ({ t, v: Math.max(0, v) }));
const ask = (hass, ids, from, to) => hass.callWS({ type: "recorder/statistics_during_period", start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(),
  statistic_ids: ids, period: "hour", types: ["change"], units: { energy: "kWh" } });

let stores = new WeakMap();
function storeOf(hass, key) {
  const owner = sessionOf(hass), user = hass.user?.id;
  if (stores.get(owner)?.user !== user || !stores.has(owner)) stores.set(owner, { user, kept: new Map() });
  const { kept } = stores.get(owner);
  if (!kept.has(key)) kept.set(key, { at: -Infinity, failed: false, busy: null, value: null });
  return kept.get(key);
}
// `value` is what the last read gave, the same object until a newer read brings something else.
function refresh(entry, now, read) {
  if (entry.busy) return entry.busy;
  if (now - entry.at < (entry.failed ? RETRY : MAX_AGE)) return Promise.resolve(entry.value);
  entry.at = now;
  entry.busy = Promise.resolve().then(() => read(entry.value)).then((value) => { entry.failed = false; entry.value = value; }, () => { entry.failed = true; entry.value = entry.value && { ...entry.value, failed: true }; })
    .then(() => { entry.busy = null; return entry.value; });
  return entry.busy;
}

// {rows, failed}: every full hour of the last 400 days that the meter has, oldest first. After the first read only the hours since the last one are asked.
export async function readHours(hass, setup, now) {
  const ids = [setup.bought, setup.sold].filter(Boolean), to = Math.floor(now / HOUR) * HOUR;
  const value = typeof hass?.callWS !== "function" ? null : await refresh(storeOf(hass, `hours ${ids.join(" ")}`), now, async (last) => {
    const rows = last?.rows ?? [], from = rows.length ? rows.at(-1).t : to - BACK, r = await ask(hass, ids, from, to), at = new Map();
    for (const [id, name] of [[setup.bought, "bought"], [setup.sold, "sold"]]) for (const { t, v } of id ? numbers(r?.[id]) : []) {
      if (t < from || t >= to) continue;
      if (!at.has(t)) at.set(t, { t, bought: 0, sold: 0 });
      at.get(t)[name] = v;
    }
    const fresh = [...at.values()].sort((a, b) => a.t - b.t);
    if (last && !last.failed && (!fresh.length || (fresh.length === 1 && fresh[0].t === from))) return last;
    return { rows: fresh.length ? [...rows.filter((x) => x.t < fresh[0].t), ...fresh] : rows, failed: false };
  });
  return value ?? { rows: [], failed: true };
}

// {kept, ahead}: Map(date, kWh) of the forecasts the days gone by began with, and of those for today and later.
export async function readSolar(hass, now) {
  const kept = new Map(), ahead = new Map(), timeZone = hass?.config?.time_zone ?? "UTC", date = (t) => localOf(t, timeZone).date;
  for (const r of await dayRecord(hass, now)) if (r.told > 0) kept.set(date(r.t), r.told);
  const rows = hass?.states?.[FORECAST]?.attributes?.hours;
  for (const r of Array.isArray(rows) ? rows : []) {
    const t = Number(r?.start) * 1000, kwh = Number(r?.kwh);
    if (r?.start == null || r?.kwh == null || !Number.isFinite(t) || !Number.isFinite(kwh)) continue;
    ahead.set(date(t), (ahead.get(date(t)) ?? 0) + kwh);
  }
  return { kept, ahead };
}

// Whether the price the rest of the home reckons with is not that of the present tariff.
export function priceDiffers(hass, setup, now) {
  const text = hass?.states?.[PRICE]?.state, price = text == null || text === "" ? NaN : Number(text);
  const tariff = setup.list.find((t) => t.id === setup.current), at = rateAt(tariff, localOf(now, setup.timeZone).date);
  return Number.isFinite(price) && !!at && Math.abs(at.rate.price[zoneOf(tariff, now, setup)] - price) > SAME;
}

// The first moment of a day where the home is.
function beginOf(date, timeZone) {
  let t = Date.parse(`${date}T00:00:00Z`) - 15 * HOUR;
  while (localOf(t, timeZone).date < date) t += HOUR;
  return t;
}
// The full hours of the days `from` to `to` that are over: [first moment, last].
function boundsOf({ from, to }, timeZone, now) {
  let end = beginOf(to, timeZone);
  while (localOf(end, timeZone).date === to) end += HOUR;
  return [beginOf(from, timeZone), Math.min(end, Math.floor(now / HOUR) * HOUR)];
}

// {by, failed}: what fed the home in each hour, in kWh: Map(hour, {home, solar, battery, grid, spare}), `spare` what the sun had left over;
// null for a home that has only the grid. An hour not in it was not read.
export async function readSources(hass, setup, span, now) {
  const flow = flowOf(hass), [from, to] = boundsOf(span, setup.timeZone, now);
  if (!flow || (!flow.solar && !flow.battery)) return { by: null, failed: false };
  if (typeof hass.callWS !== "function" || to <= from) return { by: new Map(), failed: false };
  const ids = powerIds(flow), value = await refresh(storeOf(hass, `sources ${from} ${span.to} ${ids.join(" ")}`), now, async () => {
    const rows = await means(hass, ids, flow.before, (to - from) / HOUR, to, HOUR);
    return { failed: false, by: new Map(rows.filter(([, r]) => ids.every((id) => r[id] != null)).map(([t, r]) => {
      const sun = r[flow.solar] ?? 0, s = split(r[flow.home], sun, r[flow.battery] ?? 0);
      return [t, { home: s.home / 1000, solar: s.solar / 1000, battery: s.battery / 1000, grid: s.grid / 1000, spare: Math.max(0, sun - s.solar) / 1000 }];
    })) };
  });
  return value ?? { by: new Map(), failed: true };
}

// Map(id, [{t, kwh}]): the hours of every device of the home's list that has a counter.
export async function readUses(hass, setup, span, now) {
  const list = machinesOf(hass).filter((m) => m.stat), ids = [...new Set(list.map((m) => m.stat))], [from, to] = boundsOf(span, setup.timeZone, now);
  if (!ids.length || typeof hass?.callWS !== "function" || to <= from) return new Map();
  const value = await refresh(storeOf(hass, `uses ${from} ${span.to} ${ids.join(" ")}`), now, async () => {
    const r = await ask(hass, ids, from, to);
    return { rows: new Map(ids.filter((id) => Array.isArray(r?.[id])).map((id) => [id, numbers(r[id]).map(({ t, v }) => ({ t, kwh: v }))])) };
  });
  return new Map(list.filter((m) => value?.rows.has(m.stat)).map((m) => [m.id, value.rows.get(m.stat)]));
}

const NAMED = 3, LITTLE = 0.05;
// The devices that took most from the grid in dear hours: [{id, kwh, saving}], `saving` what the same kWh would have cost less in the cheapest hours.
// A device's part of the grid is that of the whole home in the hour; the battery takes what the sun had left over, then the grid.
export function dearest(uses, machines, by, setup, { from, to }) {
  const present = setup.list.find((t) => t.id === setup.current), days = new Map();
  const dayOf = (date) => { if (!days.has(date)) { const ids = zonesByPrice(present, date), price = rateAt(present, date)?.rate.price; days.set(date, ids.length ? { dear: ids[0], less: price[ids[0]] - price[ids.at(-1)] } : null); } return days.get(date); };
  return machines.filter((m) => uses.has(m.id)).map((m) => {
    let kwh = 0, saving = 0;
    for (const r of uses.get(m.id)) {
      const { date } = localOf(r.t, setup.timeZone), day = date >= from && date <= to ? dayOf(date) : null, source = by?.get(r.t);
      if (!day || (by && !source) || zoneOf(present, r.t, setup) !== day.dear) continue;
      const bought = !by ? r.kwh : m.kind === "battery" ? Math.max(0, r.kwh - source.spare) : source.home > 0 ? r.kwh * source.grid / source.home : 0;
      kwh += bought; saving += bought * day.less;
    }
    return { id: m.id, kwh, saving };
  }).filter((d) => d.kwh >= LITTLE).sort((a, b) => b.kwh - a.kwh).slice(0, NAMED);
}
