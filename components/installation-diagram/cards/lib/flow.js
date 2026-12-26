// What flows in the installation now, and from which source. No DOM.
//
// A line is above zero from `from` to `to`. Its colour follows the flow back to the sources: what enters
// a block mixes in proportion and leaves it so, each phase for itself, so that a battery on one phase does
// not colour the circuits of the others. An inverter mixes all that enters it. What cannot be followed
// (a missing reading, a flow in a ring) has no colour; it is never guessed.
export const IDLE = 30;         // W: below it a line rests
export const SOURCES = ["grid", "solar", "battery"];
const UNIT = { kW: 1000, MW: 1e6 };
const DIES = ["grid", "meter", "loads", "junction", "inverter"];     // without the grid, unless backed_up

export const sensorOf = (id) => `sensor.installation_${id}_power`;

// {watts(entity), text(entity)} over Home Assistant's states; null without a reading.
export function readerOf(states) {
  const text = (id) => { const s = states?.[id]?.state; return s == null || s === "unavailable" || s === "unknown" ? null : s; };
  const watts = (id) => { const s = text(id), v = Number(s); return s == null || s === "" || !Number.isFinite(v) ? null : v * (UNIT[states[id].attributes?.unit_of_measurement] ?? 1); };
  return { text, watts, estimated: (id) => states?.[id]?.attributes?.certainty === "estimated" };
}

const idOf = (t) => t.entity ?? sensorOf(t.block);
function sum(power, read) {
  let all = 0;
  for (const t of power.sum) {
    const v = read.watts(idOf(t));
    if (v == null) return null;
    all += v * (t.factor ?? 1);
  }
  return power.min == null ? all : Math.max(power.min, all);
}
// true, false, or null without a reading.
function met(on, read) {
  const id = idOf(on);
  if (on.above == null) { const s = read.text(id); return s == null ? null : s === on.state; }
  const v = read.watts(id);
  return v == null ? null : v > on.above;
}

// {off: Set of block ids without power, lines: [{from, to, power, dashed, position, rest, shares, main, estimated}],
//  wires: [{phase, power, rest, shares, main, estimated}, for a line with `wires`],
//  unknown: Set of the blocks a switch of unknown position leads from}.
// `position` of a line with a contact: on, off or unknown, else null.
// `shares` {grid, solar, battery} add up to 1, or null; `estimated`: they or the power rest on an estimate.
export function picture({ blocks, lines }, read, outage = false) {
  const kind = Object.fromEntries(blocks.map((b) => [b.id, b.kind]));
  const off = new Set(outage ? blocks.filter((b) => !b.backed_up && DIES.includes(b.kind)).map((b) => b.id) : []);
  const unknown = new Set();
  const rows = lines.map((l) => {
    const dead = off.has(l.from) || off.has(l.to);
    const parts = l.phases ? Object.entries(l.phases) : [["", l.power]];
    const terms = parts.flatMap(([, p]) => p.sum);
    return {
      from: l.from, to: l.to, dead, wires: !!l.wires, contact: !!l.on_when, on: dead ? false : l.on_when ? met(l.on_when, read) : true, dashed: dead,
      flows: parts.map(([phase, p]) => ({ phase, v: dead ? 0 : sum(p, read) })),
      guess: !dead && (l.certainty === "estimated" || terms.some((t) => read.estimated(idOf(t)) && Math.abs(read.watts(idOf(t)) ?? 0) >= IDLE)),
    };
  });
  // A switch has one position; a line of its own with a condition is a contactor.
  const switches = {};
  lines.forEach((l, i) => { if (l.on_when && !rows[i].dead) (switches[l.switch ?? `line ${i}`] ??= []).push(i); });
  for (const at of Object.values(switches)) {
    const one = lines[at[0]].switch ? at.filter((i) => rows[i].on).length === 1 && at.every((i) => rows[i].on != null) : true;
    for (const i of at) {
      if (one && rows[i].on) continue;
      rows[i].dashed = true;
      if (one && rows[i].on === false) for (const f of rows[i].flows) f.v = 0;
      if (!one) { unknown.add(lines[i].from); rows[i].on = null; }
    }
  }

  // The mix that leaves a block on a phase, following flows above `least`: {shares, guess} or null.
  function mixer(least) {
    const known = new Map(), open = new Set();
    function leaving(id, phase) {
      if (SOURCES.includes(kind[id])) return { shares: Object.fromEntries(SOURCES.map((s) => [s, s === kind[id] ? 1 : 0])), guess: false };
      const pooled = kind[id] === "inverter" || phase === "", key = pooled ? id : `${id} ${phase}`;
      if (known.has(key)) return known.get(key);
      if (open.has(key)) return null;
      open.add(key);
      const into = [];
      const undivided = [];
      let whole = true;
      for (const r of rows) {
        if (r.from !== id && r.to !== id) continue;
        for (const f of r.flows) {
          if (!pooled && f.phase !== "" && f.phase !== phase) continue;
          if (f.v == null) { whole = false; continue; }
          const v = r.to === id ? f.v : -f.v;
          if (v <= least) continue;
          into.push([v, leaving(r.to === id ? r.from : r.to, f.phase), r.guess && v >= IDLE]);
          if (!pooled && f.phase === "") undivided.push(into.at(-1));
        }
      }
      open.delete(key);
      // Nobody knows which phase an undivided line feeds: beside another source it leaves the phase without a colour.
      const mixed = whole && undivided.every(([, m]) => into.every(([, n]) => alike(m, n))) ? mix(into) : null;
      known.set(key, mixed);
      return mixed;
    }
    return leaving;
  }
  const every = mixer(0), coarse = mixer(IDLE);

  return {
    off, unknown,
    lines: rows.map((r) => ({
      from: r.from, to: r.to, dashed: r.dashed, position: r.contact ? (r.on == null ? "unknown" : r.on ? "on" : "off") : null,
      ...carried(r, r.flows), ...(r.wires ? { wires: r.flows.map((f) => ({ phase: f.phase, ...carried(r, [f]) })) } : {}),
    })),
  };

  // What some phases of a line carry together.
  function carried(r, flows) {
    const power = flows.some((f) => f.v == null) ? null : flows.reduce((a, f) => a + f.v, 0);
    const line = { power, rest: power != null && Math.abs(power) < IDLE, shares: null, main: null, estimated: r.guess };
    if (power == null || line.rest) return line;
    // Phases may flow against each other; the line shows the direction of their sum.
    const along = flows.filter((f) => f.v * power > 0), start = power > 0 ? r.from : r.to;
    const of = (leaving) => mix(along.map((f) => [Math.abs(f.v), leaving(start, f.phase), false]));
    const m = of(every) ?? of(coarse);       // a few watts backwards must not close a ring
    if (!m) return line;
    return { ...line, shares: m.shares, main: SOURCES.reduce((a, b) => (m.shares[b] > m.shares[a] ? b : a)), estimated: r.guess || m.guess };
  }
}

const alike = (a, b) => !a || !b || SOURCES.every((s) => Math.abs(a.shares[s] - b.shares[s]) < 0.01);

function mix(parts) {
  const all = parts.reduce((a, [v]) => a + v, 0);
  if (!(all > 0) || parts.some(([, m]) => !m)) return null;
  return { shares: Object.fromEntries(SOURCES.map((s) => [s, parts.reduce((a, [v, m]) => a + v * m.shares[s], 0) / all])), guess: parts.some(([, m, g]) => g || m.guess) };
}
