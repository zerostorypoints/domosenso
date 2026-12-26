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
export const clearMachines = () => known.clear();

// [{entity, id, kind, name (null: by its kind), state, phase, since, ends, starts, finished, stat, rate}], in their order.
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
      stat: a.readings?.energy ?? null, rate: a.readings?.power ?? null,
    } });
  }
  return found.sort((a, b) => a.order - b.order || (a.m.id < b.m.id ? -1 : 1)).map(({ m }) => m);
}

// One list of both: the same counter, else the same power sensor, is the same device. The settings name it and say what
// contains it; a machine they do not have is added. `machine`: its id, or null.
export function joined(devices, machines, nameOf) {
  const left = new Set(machines), take = (test) => { const m = [...left].find(test); if (m) left.delete(m); return m; };
  const byMeter = new Map(devices.map((d) => [d, take((m) => m.stat === d.stat)]));
  const rows = devices.map((d) => {
    const m = byMeter.get(d) ?? (d.rate ? take((one) => one.rate === d.rate) : undefined);
    return { ...d, rate: d.rate ?? m?.rate ?? null, machine: m?.id ?? null };
  });
  const seen = new Set(rows.map((r) => r.stat));
  for (const m of left) {
    if (!m.stat || seen.has(m.stat)) continue;
    seen.add(m.stat);
    rows.push({ stat: m.stat, rate: m.rate, name: nameOf(m), within: null, machine: m.id });
  }
  return rows;
}
