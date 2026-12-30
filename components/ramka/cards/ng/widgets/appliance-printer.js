// The chamber of a 3D printer, for the moving picture (appliance.js) and the still one (appliance-still.js), SPEC-121.
//
// The nozzle stays at one height. The bed sinks below it as the print grows, and the print is cut at the nozzle: what is
// seen of it is what is printed, by the printer's own percent. Lengths are fractions of the window's width and height.
import { GEOMETRY } from "../art/appliances/geometry.js";
import { grown } from "../design/appliance-motion.js";

const geo = GEOMETRY["printer-closed"], P = geo.print, [, , W, H] = geo.window;
const ASPECT = W * geo.w / (H * geo.h);
const NOZZLE = .345, TALL = .55;   // where the nozzle is, and how tall the whole print is: its foot ends just above the floor
const HEAD = .26, BED = .8;        // the head's height, the bed's width
const headWide = HEAD * P.head.ratio / ASPECT, printWide = TALL * P.print.ratio / ASPECT, bedHigh = BED * ASPECT / P.bed.ratio;
const REACH = printWide * .42;     // how far from the middle the head goes over the print

const pct = (v) => `${+(v * 100).toFixed(2)}%`;
const at = (x, y, w, h) => ({ left: pct(x), top: pct(y), width: pct(w), height: pct(h) });
// Where the parts lie while the bed is at its lowest and the head is in the middle.
export const PLACES = {
  bed: at((1 - BED) / 2, NOZZLE + TALL - P.bed.top * bedHigh, BED, bedHigh),
  print: at((1 - printWide) / 2, NOZZLE, printWide, TALL),
  head: at(.5 - headWide * P.head.tip, NOZZLE - HEAD, headWide, HEAD),
};
// How the bed with its print stands, and what is seen of the print; how far the head is from the middle (appliance-motion.js, `head`).
export const liftOf = (machine) => `translateY(${pct((grown(machine).bed - 1) * TALL)})`;
export const cutOf = (machine) => `inset(${pct(1 - grown(machine).print)} -2% 0 -2%)`;
export const headAt = (head) => `translateX(${(head * REACH / headWide * 100).toFixed(2)}%)`;

export const PRINTER_CSS = `
.chamber { left: 0; top: 50%; width: 100%; height: auto; aspect-ratio: 1; transform: translateY(-50%); }
.lift { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
`;
// A new percent comes once in minutes: the bed goes there by itself, without the loop.
export const PRINTER_MOVES = `
.lift { transition: transform .9s ease; } .print { transition: clip-path .9s ease; } .head { will-change: transform; }
`;
