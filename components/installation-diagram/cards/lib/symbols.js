// The symbol of each kind of block, after the signs of electrical diagrams (IEC 60617), in a square of 44:
// an integrating meter with its strip and Wh, a converter with its diagonal between = and ~, cells as long
// and short plates, a contact that is open or closed. The grid's pylon, the panel under its sun and the
// home's house are no such signs, but everybody reads them.
export const SYMBOL = {
  grid: '<circle cx="22" cy="22" r="20.5"/><path d="M19 7h6l6 28M19 7l-6 28M12.5 15.500h19M11 21h22M17.300 15.500L29 27.500M26.700 15.500L15 27.500M15 27.500L31 35M29 27.500L13 35"/>',
  meter: '<rect x="4" y="5" width="36" height="34" rx="2"/><path d="M4 15h36"/><text x="22" y="33" text-anchor="middle">Wh</text>',
  inverter: '<rect x="4" y="4" width="36" height="36" rx="2"/><path d="M4 40L40 4M9 12h10M9 17h10M23 31.500c2.300-6 4.700-6 7 0s4.700 6 7 0"/>',
  solar: '<path d="M11 20h24l6 20H5zM8 30h30M19 20l-3 20M27 20l3 20"/><circle cx="12" cy="8" r="3.5"/><path d="M12 .8v.4M12 14.8v.4M4.8 8h.4M18.8 8h.4M7 3l.3.3M17 13l-.3-.3M7 13l.3-.3M17 3l-.3.3"/>',
  battery: '<path d="M1 22h9M10 7v30M26 7v30M34 22h9"/><path class="thick" d="M18 14v16M34 14v16"/>',
  loads: '<path d="M3 21L22 5l19 16M8 17v22h28V17"/><path class="full" d="M24 17l-8 11h5.500l-1.500 8l8-11h-5.500z"/>',
};
// A contact on a line that runs from left to right, around its middle.
export const CONTACT = { on: "M-13 0H13", off: "M-13 0L10 -9", unknown: "M-13 0L10 -9" };
