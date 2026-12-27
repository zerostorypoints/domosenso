// The kinds of machine: all a view may know of them. `laundry`: a space of only such machines is called
// Laundry; `icon`: shell/icons.js; `picture`: whose pictures widgets/appliance.js shows; `inside` and `load`: what
// is behind the glass of the still one (appliance-still.js), and what a run puts in; `rim`: what tells the kind from
// afar is its opening (art/appliances/geometry.js), so much wider that its frame is in it; `words`: a phase that
// is called differently for this kind; `simple`: it is on or off and has no run, so nothing of it is waited for; `states`: its
// sensor's words as this page's, none of which a run has: a speaker that pauses keeps nobody waiting.
const DRUM = { inside: ["drum"], load: "laundry", rim: 1.2 };
export const KINDS = {
  washer: { icon: "washer", laundry: true, picture: "washer", ...DRUM },
  dryer: { icon: "washer", laundry: true, picture: "dryer", ...DRUM },
  washer_dryer: { icon: "washer", laundry: true, picture: "washer", ...DRUM },
  dishwasher: { icon: "kitchen", laundry: false, picture: "dishwasher", inside: ["dishwasher-inside", "dishwasher-hubs"], rim: 1.06, words: { wash: "dishes" } },
  speaker: { icon: "speaker", laundry: false, picture: "speaker", inside: ["speaker-woofer"], rim: 1.3, simple: true, states: { playing: "playing", paused: "stopped", ready: "quiet", off: "off" } },
  air_conditioner: { icon: "air_conditioner", laundry: false, picture: "air-conditioner", inside: [], rim: 1, simple: true,
    states: { off: "off", cool: "cooling", heat: "heating", dry: "drying", fan_only: "fan", auto: "auto", heat_cool: "auto" } },
  tv: { icon: "tv", laundry: false, picture: "tv", inside: [], rim: 1, simple: true, states: { on: "showing", off: "off" } },
};
