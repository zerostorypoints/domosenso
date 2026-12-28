// What each room uses, and by what (SPEC-113): a room's own entity of the component energy-meter, and under it the meters its devices share,
// with those devices, and its other devices. No sum is worked out here but what is left of a meter, and of the home.
import { TOLERANCE } from "./ranking.js";

const SUM = /^sensor\.energy_meter_area_(.+)_(power|energy)$/, METER = /^binary_sensor\.energy_meter_(.+)_online$/;
// An unavailable template sensor has lost its attributes: what the meter is stays known.
const known = new Map();

// {meters: [{id, label, area, behind, power, energy, sources, mismatch}], sums: Map(area -> {power, energy})}: the shared meters, and the rooms' entities that are there.
export function readRooms(hass) {
  const meters = [], sums = new Map(), states = hass?.states ?? {};
  for (const [entity, st] of Object.entries(states)) {
    const [, area, what] = entity.match(SUM) ?? [];
    // A meter of an older energy-meter may be called area_…; it has an id.
    if (area && st.attributes?.id == null) sums.set(area, { power: null, energy: null, ...sums.get(area), [what]: entity });
    const id = entity.match(METER)?.[1];
    if (!id) continue;
    if (st.attributes?.component === "energy-meter") known.set(entity, st.attributes);
    const a = known.get(entity);
    if (a?.role !== "shared" || !Array.isArray(a.sources)) continue;
    meters.push({ id, label: String(a.label ?? id), area: a.area == null ? null : String(a.area), behind: a.behind ?? null, power: a.power ?? null, energy: a.energy ?? null, sources: a.sources,
      mismatch: states[`binary_sensor.energy_meter_${id}_mismatch`]?.state === "on" });
  }
  return { meters, sums };
}

// The largest first; what is not known last, in the order given.
const largest = (items) => [...items].sort((a, b) => (b.value ?? -1) - (a.value ?? -1));

// `sums`: the areas with an entity. `sumOf(area, from)` -> {value, complete, since}; `read(node, from, to)` -> {value, since, until} or null; `home(from)` -> the home's use or
// null. `from`, `to`: null or absent for the whole period, else since and until when. `patient`: rooms above the home are not yet believed.
// {rooms: [{area, name, value, complete, since, share, rows}], bare: [{area, name, names}], unassigned: {value, share, since, incomplete}, excess}
// A row: {key, kind: meter | machine | rest, depth, name, value, share, since, until, machine, mismatch, elsewhere}.
export function rankRooms({ meters, machines, sums, sumOf, read, home, areaName, nameOf, patient = false }) {
  const by = new Map(), nodes = [];
  const add = (key, kind, one, name) => { const n = { key, kind, one, name, up: one.behind == null ? null : `meter:${one.behind}`, inside: [] }; by.set(key, n); nodes.push(n); };
  for (const m of meters) add(`meter:${m.id}`, "meter", m, m.label);
  for (const m of machines) add(`machine:${m.id}`, "machine", m, nameOf(m));
  // The meters around one, the nearest first; what is behind a meter that is not there stands alone, and a circle is an end.
  const around = (n) => { const out = []; for (let o = by.get(n.up); o && o !== n && !out.includes(o); o = by.get(o.up)) out.push(o); return out; };
  for (const n of nodes) {
    n.around = around(n);
    n.area = [n, ...n.around].map((o) => o.one.area).find((a) => a != null) ?? null;
    n.around[0]?.inside.push(n);
  }

  const share = (value, from) => { const whole = value == null ? null : home(from); return whole == null ? null : Math.round((100 * value) / (Math.max(whole, value) || 1)); };
  function rowsOf(area, from) {
    const said = new Map(nodes.map((n) => [n, null])), value = (n) => said.get(n)?.value ?? null;
    const row = (n, depth, more) => ({ key: n.key, kind: n.kind, depth, name: n.name, value: value(n), share: share(value(n), from), since: said.get(n)?.since ?? null, until: said.get(n)?.until ?? null,
      machine: n.kind === "machine" ? n.one : null, meter: n.kind === "meter" ? n.one : null, mismatch: !!n.one.mismatch, elsewhere: n.area !== area ? areaName(n.area) : null, ...more });
    const hear = (n) => { said.set(n, read(n.one, from)); n.inside.forEach(hear); };
    // Of each branch behind a meter the one nearest to it that says something, over the time in which the meter itself counted.
    const nearest = (n, { since, until }) => n.inside.flatMap((o) => {
      const v = since == null && until == null ? value(o) : read(o.one, since ?? from, until)?.value;
      return v == null ? nearest(o, { since, until }) : [v];
    });
    const ordered = (list) => largest(list.map((n) => ({ n, value: value(n) }))).map(({ n }) => n);
    const under = (n, depth) => {
      const out = [row(n, depth)], { since = null, until = null } = said.get(n) ?? {}, counted = nearest(n, { since, until });
      if (n.area !== area) return out;
      out.push(...ordered(n.inside).flatMap((o) => under(o, depth + 1)));
      if (value(n) != null && counted.length) {
        const left = Math.max(0, value(n) - counted.reduce((a, b) => a + b, 0));
        out.push({ key: `rest:${n.key}`, kind: "rest", depth: depth + 1, name: null, value: left, share: share(left, from), since, until, machine: null, meter: null, mismatch: false, elsewhere: null });
      }
      return out;
    };
    const tops = nodes.filter((n) => n.area === area && !n.around.some((o) => o.area === area));
    tops.forEach(hear);
    return ordered(tops).flatMap((n) => under(n, 1));
  }

  const areas = [...new Set([...nodes.map((n) => n.area).filter((a) => a != null), ...sums])], rooms = [], bare = [];
  for (const area of areas) {
    const sum = sums.includes(area) ? sumOf(area, null) : { value: null, complete: true, since: null }, rows = rowsOf(area, sum.since);
    if (sum.value != null || rows.some((r) => r.value != null)) rooms.push({ area, name: areaName(area), ...sum, share: share(sum.value, sum.since), rows });
    else bare.push({ area, name: areaName(area), names: rows.filter((r) => r.kind === "machine" && !r.elsewhere).map((r) => r.name) });
  }
  const since = rooms.reduce((a, r) => (r.since == null ? a : Math.max(a ?? r.since, r.since)), null), whole = home(since);
  const used = rooms.filter((r) => r.value != null).reduce((a, r) => a + (r.since === since ? r.value : sumOf(r.area, since).value ?? 0), 0);
  const excess = whole != null && used > whole * (1 + TOLERANCE), incomplete = whole == null || (excess && !patient), left = incomplete ? null : Math.max(0, whole - used);
  return { rooms: largest(rooms), bare, unassigned: { value: left, share: share(left, since), since, incomplete }, excess };
}
