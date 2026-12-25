// The kinds of machine: all a view may know of them. `laundry`: a space of only such machines is called
// Laundry; `icon`: shell/icons.js; `picture`: whose pictures widgets/appliance.js shows; `words`: a phase that
// is called differently for this kind.
export const KINDS = {
  washer: { icon: "washer", laundry: true, picture: "washer" },
  dryer: { icon: "washer", laundry: true, picture: "dryer" },
  washer_dryer: { icon: "washer", laundry: true, picture: "washer" },
  dishwasher: { icon: "kitchen", laundry: false, picture: "dishwasher", words: { wash: "dishes" } },
};
