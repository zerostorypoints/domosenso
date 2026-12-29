// The devices with a meter of their own: those of Home Assistant's Energy settings and the machines of the component
// appliances; and the home's lifetime counters, from the same settings.
import { FAIL_AGE, MAX_AGE, sessionCache } from "./history.js";

let sessions = new WeakMap();
export const clearDevices = () => { sessions = new WeakMap(); };

const list = (v) => (Array.isArray(v) ? v : []);
const ids = (...v) => v.filter((id) => typeof id === "string" && id);

// What the home used = plus − minus; `sleeps`: the solar counters, whose silence at night means nothing. Without the grid's counters that is no total, so both stay empty.
function countersOf(sources) {
  const plus = [], minus = [], sleeps = [];
  let grid = false;
  for (const s of list(sources)) {
    if (s?.type === "grid") {
      const bought = ids(s.stat_energy_from, ...list(s.flow_from).map((f) => f?.stat_energy_from));
      grid ||= bought.length > 0;
      plus.push(...bought);
      minus.push(...ids(s.stat_energy_to, ...list(s.flow_to).map((f) => f?.stat_energy_to)));
    } else if (s?.type === "solar") {
      plus.push(...ids(s.stat_energy_from));
      sleeps.push(...ids(s.stat_energy_from));
    } else if (s?.type === "battery") {
      // In total, or by direction from the battery's point of view: `from_grid` then goes into the battery.
      const total = ids(s.stat_energy_from, s.stat_energy_to).length > 0;
      plus.push(...(total ? ids(s.stat_energy_from) : ids(s.stat_energy_to_home, s.stat_energy_to_grid)));
      minus.push(...(total ? ids(s.stat_energy_to) : ids(s.stat_energy_from_grid, s.stat_energy_from_solar)));
    }
  }
  return grid ? { plus, minus, sleeps } : { plus: [], minus: [], sleeps: [] };
}

const devicesOf = (hass, prefs) => list(prefs?.device_consumption).filter((d) => ids(d?.stat_consumption).length).map((d) => ({
  stat: d.stat_consumption, rate: d.stat_rate || null,
  name: d.name || hass.states?.[d.stat_consumption]?.attributes?.friendly_name || d.stat_consumption,
  within: d.included_in_stat || null,
}));

// {devices: [{stat, rate, name, within}], home: {plus, minus, sleeps}}; null when the settings cannot be read.
export function readDevices(hass, now = Date.now()) {
  if (typeof hass?.callWS !== "function") return Promise.resolve(null);
  const cache = sessionCache(sessions, hass, now), hit = cache.get("prefs");
  if (hit && now - hit.at < (hit.failed ? FAIL_AGE : MAX_AGE)) return hit.promise;
  const entry = { at: now, failed: false, promise: null };
  entry.promise = Promise.resolve().then(() => hass.callWS({ type: "energy/get_prefs" }))
    // Energy was never set up in this home: that is an answer, not a failure.
    .catch((e) => { if (e?.code === "not_found") return {}; throw e; })
    .then((prefs) => ({ devices: devicesOf(hass, prefs), home: countersOf(prefs?.energy_sources) }))
    .catch(() => { entry.failed = true; return null; });
  cache.set("prefs", entry);
  return entry.promise;
}

// ---- The machines of the component appliances: its sensors carry what they are.
const PREFIX = "sensor.appliances_";
// An unavailable template sensor has lost its attributes: what the machine is stays known until it is gone.
const known = new Map();
export const clearMachines = () => { known.clear(); sourceOf.clear(); };

// [{entity, id, kind, name (null: by its kind), state, phase, since, ends, starts, finished, runs, stat, rate, area, areaName, behind}], in their order.
// runs: whether it works in runs with an end. The sensor says so; one of `appliances` before 0.6.0 has `since` only then.
export function machinesOf(hass) {
  const found = [];
  for (const [entity, st] of Object.entries(hass?.states ?? {})) {
    if (!entity.startsWith(PREFIX)) continue;
    const here = st.attributes?.component === "appliances" && st.attributes.id != null;
    if (here) known.set(entity, st.attributes);
    const a = here ? st.attributes : st.state === "unavailable" ? known.get(entity) : null;
    if (!a) continue;
    const now = here ? a : {};
    found.push({ order: Number(a.order) || 0, m: {
      entity, id: String(a.id), kind: a.kind, name: a.label == null || a.label === "" ? null : String(a.label), state: here ? st.state : "offline",
      phase: now.phase ?? null, since: now.since ?? null, ends: now.ends ?? null, starts: now.starts ?? null, finished: now.finished ?? null,
      runs: typeof a.runs === "boolean" ? a.runs : "since" in a,
      stat: a.readings?.energy ?? null, rate: a.readings?.power ?? null,
      area: a.area == null ? null : String(a.area), areaName: a.area_name ?? null, behind: a.behind ?? null,
    } });
  }
  return found.sort((a, b) => a.order - b.order || (a.m.id < b.m.id ? -1 : 1)).map(({ m }) => m);
}

// What a machine is called: by its label, else by its kind, else, for a kind this version has no word for, by its id.
export function machineName(ctx, m) {
  if (m.name != null) return m.name;
  const key = `card.devices.machine.${m.kind}`, word = ctx.t(key);
  return word === key ? m.id : word;
}

// One list of both: the same counter, else the same power sensor, is the same device. The settings say what contains it; a machine keeps its own
// name (SPEC-112). A machine they do not have is added; without a counter (`stat` null) it has only a power, and nothing says whether another
// meter holds it already (the settings take no device without a counter): `apart`, ranked but not added up. So is a battery (`store`): what it takes is counted when it gives it back.
// plugOf(id): the device of an entity whose device has one counter and one power sensor; the settings may name the one and the machine the other.
// {rows: [{stat, rate, name, within, apart, store (only of a battery), machine (its id, or null), also: [names of other machines on this counter],
//   meters: true where the settings and the machine name different counters}], unmetered: [names]}
export function joined(devices, machines, nameOf, plugOf = () => null) {
  // Those with a counter first, so that the order of the machines decides nothing.
  const left = new Set([...machines.filter((m) => m.stat), ...machines.filter((m) => !m.stat)]), take = (test) => { const m = [...left].find(test); if (m) left.delete(m); return m; };
  const store = (m) => (m?.kind === "battery" ? { apart: true, store: true } : {});
  const byMeter = new Map(devices.map((d) => [d, take((m) => m.stat === d.stat)]));
  const rows = devices.map((d) => {
    const m = byMeter.get(d) ?? (d.rate ? take((one) => one.rate === d.rate) : plugOf(d.stat) ? take((one) => !one.stat && one.rate && plugOf(one.rate) === plugOf(d.stat)) : undefined);
    return { ...d, name: m ? nameOf(m) : d.name, rate: d.rate ?? m?.rate ?? null, apart: false, machine: m?.id ?? null, also: [], meters: !!m?.stat && m.stat !== d.stat, ...store(m) };
  });
  const unmetered = [];
  for (const m of left) {
    const same = rows.find((r) => (m.stat ? r.stat === m.stat : m.rate && (r.rate === m.rate || (!!plugOf(m.rate) && plugOf(m.rate) === plugOf(r.stat)))));
    if (same) same.also.push(nameOf(m));
    else if (m.stat || m.rate) rows.push({ stat: m.stat, rate: m.rate, name: nameOf(m), within: null, apart: !m.stat, machine: m.id, also: [], meters: false, ...store(m) });
    else unmetered.push(nameOf(m));
  }
  return { rows, unmetered };
}

// The plugs: entity -> its device, only where that has one counter and one power sensor; of a meter with several circuits nothing says which belong together.
export function plugs(hass) {
  const by = new Map();
  for (const [id, { device_id: device } = {}] of Object.entries(hass?.entities ?? {})) {
    const what = device && hass.states?.[id]?.attributes?.device_class;
    if (what !== "energy" && what !== "power") continue;
    if (!by.has(device)) by.set(device, { energy: [], power: [] });
    by.get(device)[what].push(id);
  }
  const of = new Map();
  for (const [device, { energy, power }] of by) if (energy.length === 1 && power.length === 1) for (const id of [...energy, ...power]) of.set(id, device);
  for (const [entity, source] of virtualMeters(hass)) if (of.has(source)) of.set(entity, of.get(source));
  return (id) => of.get(id) ?? null;
}

// ---- Virtual meters (SPEC-115): energy-meter gives each device a counter and a power of its own, and says in `source` what they read.
const VIRTUAL = /^sensor\.energy_meter_device_.+_(power|energy)$/;
const sourceOf = new Map();
// [[the virtual meter's entity, what it reads]]; one that is away has lost its attributes and is known from before.
function virtualMeters(hass) {
  const out = [];
  for (const [entity, st] of Object.entries(hass?.states ?? {})) {
    if (!VIRTUAL.test(entity)) continue;
    if (st.attributes?.component === "energy-meter") sourceOf.set(entity, st.attributes.source);
    if (sourceOf.get(entity)) out.push([entity, sourceOf.get(entity)]);
  }
  return out;
}
// (id) -> the virtual meter's entity for what it reads, else the id itself: the settings may still name the plug.
export function virtualOf(hass) {
  const by = new Map(virtualMeters(hass).map(([entity, source]) => [source, entity]));
  return (id) => by.get(id) ?? id;
}
