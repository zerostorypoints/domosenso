// The kinds of machine: all a view may know of them. `laundry`: a space of only such machines has
// their icon; `icon`: shell/icons.js; `picture`: whose pictures widgets/appliance.js shows; `inside` and `load`: what
// is behind the glass of the still one (appliance-still.js), and what a run puts in; `rim`: what tells the kind from
// afar is its opening (art/appliances/geometry.js), so much wider that its frame is in it; `words`: a phase that
// is called differently for this kind; `lift`: what is done is taken off, not out; `simple`: it is on or off and has no run, so nothing of it is waited for; `states`: its
// sensor's words as this page's, none of which a run has: a speaker that pauses keeps nobody waiting; `always`: it is
// never off, so nobody is told that it does not run; `types`: what differs for a sort of it that its sensor names (`type`).
const DRUM = { inside: ["drum"], load: "laundry", rim: 1.2 };
const COFFEE = { icon: "coffee_machine", laundry: false, picture: "coffee", inside: [], rim: 1, finished: true };
export const KINDS = {
  washer: { icon: "washer", laundry: true, picture: "washer", ...DRUM },
  dryer: { icon: "washer", laundry: true, picture: "dryer", ...DRUM },
  washer_dryer: { icon: "washer", laundry: true, picture: "washer", ...DRUM },
  dishwasher: { icon: "kitchen", laundry: false, picture: "dishwasher", inside: ["dishwasher-inside", "dishwasher-hubs"], rim: 1.06, words: { wash: "dishes" } },
  printer_3d: { icon: "printer_3d", laundry: false, picture: "printer", inside: ["printer-inside"], rim: 1, lift: true },
  // Its food lies in the window like the picture `food`, seen from above; `finished`: when it is done nothing has to be taken out.
  cooker: { icon: "cooker", laundry: false, picture: "cooker", inside: ["cooker-inside"], food: "cooker-food", rim: 1, finished: true },
  oven: { icon: "oven", laundry: false, picture: "oven", inside: ["oven-inside"], rim: 1, finished: true },
  hob: { icon: "hob", laundry: false, picture: "hob", inside: [], rim: 1, finished: true },
  kettle: { icon: "kettle", laundry: false, picture: "kettle", inside: ["kettle-inside"], rim: 1, finished: true },
  // On and warm: coffee is made in half a minute of the hour it may be on. Off is only off.
  coffee_machine: { ...COFFEE, types: { portafilter: { ...COFFEE, picture: "espresso" }, portafilter_grinder: { ...COFFEE, picture: "espresso-grinder" } } },
  // Always on: whether its compressor works now is no news, so it rests on every page and is not in Ambient.
  fridge: { icon: "fridge", laundry: false, picture: "fridge", inside: [], rim: 1, simple: true, always: true, states: { cooling: "chilling", idle: "at_rest" } },
  // Their thermostat switches them, some twenty times a day: the same as a fridge, so none of them comes forward as an air conditioner that heats does.
  floor_heating: { icon: "floor_heating", laundry: false, picture: "floor-heating", inside: [], rim: 1, simple: true, always: true, states: { heating: "warming", idle: "at_rest", off: "off" } },
  water_heater: { icon: "water_heater", laundry: false, picture: "water-heater", inside: ["water-heater-inside"], rim: 1, simple: true, always: true, states: { heating: "warming", idle: "at_rest" } },
  // It takes electricity and gives it back, all day and by itself: the same.
  battery: { icon: "battery_store", laundry: false, picture: "battery", inside: [], rim: 1, simple: true, always: true, states: { charging: "charging", discharging: "discharging", idle: "at_rest" } },
  speaker: { icon: "speaker", laundry: false, picture: "speaker", inside: ["speaker-woofer"], rim: 1.3, simple: true, states: { playing: "playing", paused: "stopped", ready: "quiet", off: "off" } },
  air_conditioner: { icon: "air_conditioner", laundry: false, picture: "air-conditioner", inside: [], rim: 1, simple: true,
    states: { off: "off", cool: "cooling", heat: "heating", dry: "drying", fan_only: "fan", auto: "auto", heat_cool: "auto" } },
  tv: { icon: "tv", laundry: false, picture: "tv", inside: [], rim: 1, simple: true, states: { on: "showing", off: "off" } },
};
// A kind that only a newer `appliances`, or the home's own list of devices, knows: by its name, with a plain icon (SPEC-112).
const PLAIN = { icon: "device", laundry: false, picture: null, inside: [], rim: 1, simple: true,
  states: { on: "showing", off: "off", ready: "ready", running: "running", paused: "stopped", done: "ready", error: "error", playing: "playing" } };
// The same with a run, where its sensor says so (`runs`); what is to be done at its end is not known.
const PLAIN_RUN = { ...PLAIN, simple: false, states: undefined, finished: true };
// of: a kind, or a machine.
export const kindOf = (of) => { const kind = of?.kind ?? of; if (Object.hasOwn(KINDS, kind)) { const { types } = KINDS[kind]; return types && Object.hasOwn(types, of?.type ?? "") ? types[of.type] : KINDS[kind]; } return of?.runs === true ? PLAIN_RUN : PLAIN; };
