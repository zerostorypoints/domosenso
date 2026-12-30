// A fictional installation for the tests and the screenshots: two meters, a hybrid inverter with a battery
// on L2, an ordinary three-phase inverter, and solar panels switched between the two by hand.
const e = (entity, factor) => (factor ? { entity, factor } : { entity });
const sum = (...terms) => ({ sum: terms });
const phases = (id, sign) => Object.fromEntries([1, 2, 3].map((i) => [`l${i}`, sum(e(`sensor.${id}_l${i}`, sign))]));
const both = (i) => sum(e(`sensor.main_l${i}`), e(`sensor.green_l${i}`));
const third = { min: 0, sum: [e("sensor.green_l1", 0.5), e("sensor.green_l3", 0.5)] };

export const DIAGRAM = {
  blocks: [
    { id: "grid", kind: "grid", at: [0, 1], powered: true },
    { id: "main", kind: "meter", label: "Main meter", at: [1, 1], powered: true, readings: ["sensor.main_volts"] },
    { id: "green", kind: "meter", label: "Green meter", at: [2, 1], powered: true },
    { id: "string", kind: "inverter", label: "String inverter", at: [2, 0], powered: true },
    { id: "solar", kind: "solar", at: [3, 0], powered: true },
    { id: "hybrid", kind: "inverter", label: "Hybrid inverter", at: [3, 1], backed_up: true, powered: true, readings: ["sensor.losses"] },
    { id: "battery", kind: "battery", at: [4, 1], powered: true, level: "sensor.level" },
    { id: "house", kind: "junction", at: [1.5, 1], powered: false },
    { id: "rest", kind: "loads", label: "Rest of the home", at: [0.5, 2], items: ["other circuits"], powered: true },
    { id: "workshop", kind: "loads", label: "Workshop", at: [1.5, 2.5], items: ["saw", "compressor", "heater"], powered: true },
    { id: "backed", kind: "loads", label: "On in an outage", at: [3, 2], items: ["fridge", "router", "lights"], backed_up: true, powered: true },
  ],
  lines: [
    { from: "grid", to: "main", phases: phases("main") },
    { from: "main", to: "house", phases: phases("main") },
    { from: "green", to: "house", phases: phases("green") },
    { from: "house", to: "workshop", phases: { l2: both(2) } },
    { from: "house", to: "rest", phases: { l1: both(1), l3: both(3) }, via: [[1.5, 1.5], [0.5, 1.5]] },
    { from: "hybrid", to: "green", phases: { l2: sum(e("sensor.port", -1)) } },
    { from: "string", to: "green", phases: { l1: third, l2: third, l3: third }, certainty: "estimated", on_when: { block: "string", above: 50 } },
    { from: "solar", to: "hybrid", power: sum(e("sensor.pv")), switch: "pv", on_when: { entity: "sensor.pv", above: 50 } },
    { from: "solar", to: "string", power: sum({ block: "string" }), switch: "pv", on_when: { block: "string", above: 50 } },
    { from: "battery", to: "hybrid", power: sum({ block: "battery" }) },
    { from: "hybrid", to: "backed", power: sum({ block: "backed" }) },
  ],
};

// The same home as an electrician draws it: three wires where there are three phases, the hybrid inverter on
// L2 behind the contactor of the ordinary one, the wires through the meters from north to south, a bus below
// the two from which the workshop hangs, and the hybrid's current transformer on L2 before it.
const AT = { grid: [0, 1], main: [0, 2.5], green: [1.5, 2.5], string: [1.5, 1], solar: [2, 0], hybrid: [2.5, 1], battery: [3.5, 1], rest: [0, 4], workshop: [1, 4], backed: [2.5, 4] };
export const WIRED = {
  blocks: [
    ...DIAGRAM.blocks.filter((b) => b.kind !== "junction").map((b) => ({ ...b, at: AT[b.id], ...(b.kind === "solar" ? { peak: 5200 } : {}) })),
    ...[["bus_main", [0, 3.25]], ["tap_workshop", [1, 3.25]], ["bus_green", [1.5, 3.25]], ["behind", [1.5, 2]]].map(([id, at]) => ({ id, kind: "junction", at, powered: false })),
  ],
  lines: [
    { from: "grid", to: "main", wires: true, phases: phases("main") },
    { from: "main", to: "bus_main", wires: true, phases: phases("main") },
    { from: "bus_main", to: "tap_workshop", wires: true, ct: "l2", phases: { l1: sum(e("sensor.green_l1", -1)), l2: sum(e("sensor.main_l2")), l3: sum(e("sensor.green_l3", -1)) } },
    { from: "green", to: "bus_green", wires: true, phases: phases("green") },
    { from: "bus_green", to: "tap_workshop", wires: true, phases: phases("green") },
    { from: "behind", to: "green", wires: true, phases: phases("green") },
    { from: "string", to: "behind", wires: true, phases: { l1: third, l2: third, l3: third }, certainty: "estimated", on_when: { block: "string", above: 50 } },
    { from: "hybrid", to: "behind", via: [[2, 1], [2, 2]], phases: { l2: sum(e("sensor.port", -1)) } },
    { from: "tap_workshop", to: "workshop", wires: true, phases: { l2: sum({ block: "workshop" }) } },
    { from: "bus_main", to: "rest", wires: true, phases: { l1: both(1), l3: both(3) } },
    { from: "solar", to: "hybrid", via: [[2.5, 0]], power: sum(e("sensor.pv")), switch: "pv", on_when: { entity: "sensor.pv", above: 50 } },
    { from: "solar", to: "string", via: [[1.5, 0]], power: sum({ block: "string" }), switch: "pv", on_when: { block: "string", above: 50 } },
    ...DIAGRAM.lines.slice(-2),
  ],
};

// The panels at the right, one changeover contact above the hybrid inverter, and the day in the room at the left.
const CHANGED = { solar: [3.5, 0] };
export const CHANGEOVER = {
  blocks: WIRED.blocks.map((b) => ({ ...b, at: CHANGED[b.id] ?? b.at })),
  lines: WIRED.lines.map(({ via, ...l }) => (l.switch ? l : { ...l, ...(via ? { via } : {}) })),
  switches: { pv: { at: [2.5, 0] } },
  today: { at: [0, 0], used: "sensor.used", bought: "sensor.bought", solar: "sensor.sun", zones: { entity: "sensor.zones", names: [{ zone: "dear", name: "Day" }, { zone: "cheap", name: "Night" }] } },
};
const kwh = (state, more = {}) => ({ state: String(state), attributes: { unit_of_measurement: "kWh", ...more } });
export const DAY = { "sensor.used": kwh(12.4), "sensor.bought": kwh(10), "sensor.sun": kwh(3.2), "sensor.zones": kwh(10, { zones: { dear: 6, cheap: 4 } }) };

// States from the meters' phases and the inverter's readings; null: no reading.
export function statesOf({ main = [0, 0, 0], green = [0, 0, 0], port = 0, out = 0, pv = 0, battery = 0, level = 64, outage = false } = {}, diagram = DIAGRAM) {
  const w = (v, more = {}) => ({ state: v == null || Number.isNaN(v) ? "unavailable" : String(v), attributes: { unit_of_measurement: "W", ...more } });
  const m = main ?? [null, null, null], g = green ?? [null, null, null], wired = diagram !== DIAGRAM;
  const add = (...vs) => (vs.some((v) => v == null) ? null : vs.reduce((a, b) => a + b, 0));
  const string = add(g[0], g[2]) == null ? null : Math.max(0, 1.5 * (g[0] + g[2]));
  const block = (id, v, certainty) => [`sensor.installation_${id}_power`, w(v, { certainty })];
  return {
    ...Object.fromEntries([...m.map((v, i) => [`sensor.main_l${i + 1}`, w(v)]), ...g.map((v, i) => [`sensor.green_l${i + 1}`, w(v)])]),
    "sensor.port": w(port), "sensor.pv": w(pv), "sensor.level": { state: String(level), attributes: { unit_of_measurement: "%" } },
    "sensor.losses": w(58, { friendly_name: "Inverter losses" }), "sensor.main_volts": { state: "236.2", attributes: { unit_of_measurement: "V", friendly_name: "Voltage L1" } },
    ...Object.fromEntries([
      block("grid", add(...m), "measured"), block("main", add(...m), "measured"), block("green", add(...g), "measured"), block("string", string, "estimated"),
      block("hybrid", out, "measured"), block("solar", outage ? pv : string == null ? null : pv + string, string >= 30 ? "estimated" : "measured"), block("battery", battery, "measured"),
      block("backed", add(port, out), "calculated"), block("workshop", wired ? add(m[1], -port, 0.5 * g[0], 0.5 * g[2]) : add(m[1], g[1]), "calculated"), block("rest", add(m[0], m[2], g[0], g[2]), "calculated"),
    ]),
    "sensor.installation_diagram": { state: outage ? "outage" : "on_grid", attributes: { component: "installation-diagram", diagram } },
  };
}
export const SCENES = {
  night: { main: [60, 2200, 4], green: [0, -190, 0], port: 190, out: -60 },
  sun: { main: [120, -700, 130], green: [0, 1200, 0], port: -1200, out: 1330, pv: 2600, battery: -1200 },
  string: { main: [-700, -100, -690], green: [800, 610, 800], port: 190, out: -60 },
  battery: { main: [300, 100, 200], green: [0, 700, 0], port: -700, out: 830, battery: 880 },
  outage: { main: null, green: null, port: 0, out: 130, battery: 190, outage: true },
};
