// The kinds of machine: all a view may know of them. `laundry`: a space of only such machines is called
// Laundry; `icon`: shell/icons.js; `picture`: whose pictures widgets/appliance.js shows; `inside` and `load`: what
// is behind the glass of the still one (appliance-still.js), and what a run puts in; `rim`: what tells the kind from
// afar is its opening (art/appliances/geometry.js), so much wider that its frame is in it; `words`: a phase that
// is called differently for this kind.
const DRUM = { inside: ["drum"], load: "laundry", rim: 1.2 };
export const KINDS = {
  washer: { icon: "washer", laundry: true, picture: "washer", ...DRUM },
  dryer: { icon: "washer", laundry: true, picture: "dryer", ...DRUM },
  washer_dryer: { icon: "washer", laundry: true, picture: "washer", ...DRUM },
  dishwasher: { icon: "kitchen", laundry: false, picture: "dishwasher", inside: ["dishwasher-inside", "dishwasher-hubs"], rim: 1.06, words: { wash: "dishes" } },
};
