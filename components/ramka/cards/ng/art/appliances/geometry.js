// Where each machine's opening and display are: fractions of the picture's own width and height (a radius: of
// its width); w and h are the packed picture's pixels, box is the machine without the clear margin round it.
// A unit on the wall (`wall`) has its outlet as the window, and `part`, what tells it from afar: itself and the air below it.
// A cooking processor's window is in its bowl; `part` is the bowl.
// A TV (`screen`) has its screen as the window; `part` is the whole of it, with a little room.
// A hob is seen from above: its window is the glow of one zone, `pot` the pot on it. `spout`: where a kettle steams. A coffee machine's window is the niche below its outlet, `cup` the picture of the cup in it, with its handle and shadow; an espresso machine's `part` is its portafilter with the cup, with its grinder beside it (`pair`: two devices, so neither is cut by a tile's edge) both of them. `shut`: a fridge, of which only the display is lit.
// A floor heating (`mat`) is seen from above; its window is the opening in the tiles, exactly under its glowing cable.
// A 3D printer's window is its glass door. `print`: the rail's height in the picture of its chamber, and of the bed, the head and the print, which are cut to what is seen of them, width by height, the plate's upper edge and the nozzle's tip.
// Written by the script that packs the pictures; not edited by hand.
export const GEOMETRY = {
  "washer-closed": {"w": 880, "h": 1100, "glass": {"cx": 0.5, "cy": 0.4816, "r": 0.2778}, "display": [0.5361, 0.0758, 0.3354, 0.0895], "box": [0.1074, 0.048, 0.7915, 0.9027]},
  "washer-open": {"w": 1320, "h": 1100, "glass": {"cx": 0.6667, "cy": 0.4816, "r": 0.1852}, "display": [0.6908, 0.0758, 0.2236, 0.0895], "box": [0.0309, 0.048, 0.9017, 0.9027]},
  "dryer-closed": {"w": 880, "h": 1100, "glass": {"cx": 0.5, "cy": 0.4816, "r": 0.2778}, "display": [0.5361, 0.0758, 0.3354, 0.0895], "box": [0.1064, 0.048, 0.7925, 0.9]},
  "dryer-open": {"w": 1320, "h": 1100, "glass": {"cx": 0.6667, "cy": 0.4816, "r": 0.1852}, "display": [0.6908, 0.0758, 0.2236, 0.0895], "box": [0.04, 0.048, 0.8926, 0.9]},
  "dishwasher-closed": {"w": 880, "h": 1100, "window": [0.2119, 0.3066, 0.5815, 0.4066], "display": [0.5356, 0.077, 0.3345, 0.0898], "box": [0.1069, 0.048, 0.7915, 0.9027]},
  "air-conditioner-closed": {"w": 880, "h": 1100, "wall": true, "window": [0.0483, 0.3398, 0.9034, 0.0418], "display": [0.8033, 0.2926, 0.1308, 0.0281], "box": [0.04, 0.17, 0.92, 0.2214], "part": [0.02, 0.02, 0.96, 0.54]},
  "tv-closed": {"w": 880, "h": 1100, "screen": true, "window": [0.0477, 0.5191, 0.9034, 0.4064], "box": [0.0398, 0.5127, 0.9205, 0.4382], "part": [0.02, 0.49, 0.96, 0.48]},
  "cooker-closed": {"w": 880, "h": 1100, "window": [0.3359, 0.168, 0.2847, 0.375], "display": [0.1353, 0.6785, 0.5527, 0.1559], "box": [0.0664, 0.0398, 0.8662, 0.9211], "part": [0.09, 0.03, 0.88, 0.62]},
  "oven-closed": {"w": 880, "h": 1100, "window": [0.1406, 0.4995, 0.7183, 0.3066], "display": [0.4843, 0.3088, 0.4043, 0.07], "box": [0.0705, 0.28, 0.8591, 0.6709], "part": [0.0585, 0.268, 0.8831, 0.6949]},
  "hob-closed": {"w": 880, "h": 1100, "window": [0.1028, 0.4283, 0.37, 0.296], "pot": [0.0775, 0.445, 0.4207, 0.2626], "display": [0.1598, 0.7242, 0.6799, 0.0618], "box": [0.0705, 0.2218, 0.8591, 0.5955], "part": [0.0585, 0.2098, 0.8831, 0.6195]},
  "kettle-closed": {"w": 880, "h": 1100, "window": [0.3176, 0.2734, 0.2857, 0.4472], "spout": [0.1554, 0.2361], "display": [0.2025, 0.8109, 0.5132, 0.0949], "box": [0.1136, 0.17, 0.7727, 0.7809], "part": [0.05, 0.1, 0.9, 0.7059]},
  "coffee-closed": {"w": 880, "h": 1100, "window": [0.22, 0.52, 0.56, 0.4], "cup": [0.3504, 0.6572, 0.3658, 0.2195], "display": [0.2659, 0.1742, 0.4683, 0.1286], "box": [0.175, 0.0491, 0.65, 0.9018], "part": [0.06, 0.36, 0.88, 0.6]},
  "espresso-closed": {"w": 880, "h": 1100, "window": [0.2464, 0.6403, 0.5002, 0.2392], "cup": [0.3845, 0.7245, 0.2744, 0.1646], "display": [0.2999, 0.3804, 0.3966, 0.0948], "box": [0.0705, 0.3018, 0.8591, 0.6491], "part": [0.33, 0.5, 0.54, 0.432]},
  "espresso-grinder-closed": {"w": 880, "h": 1100, "pair": true, "window": [0.3858, 0.608, 0.4432, 0.2864], "cup": [0.4841, 0.7215, 0.3022, 0.1813], "display": [0.3952, 0.4054, 0.3849, 0.0782], "box": [0.0705, 0.3455, 0.8591, 0.6055], "part": [0.0585, 0.3335, 0.8831, 0.6195]},
  "fridge-closed": {"w": 880, "h": 1100, "shut": true, "window": [0.4432, 0.2182, 0.1122, 0.047], "display": [0.4432, 0.2182, 0.1122, 0.047], "box": [0.2727, 0.0509, 0.4534, 0.9], "part": [0.12, 0.03, 0.76, 0.72]},
  "floor-heating-closed": {"w": 880, "h": 1100, "mat": true, "window": [0.1592, 0.3413, 0.6834, 0.4136], "display": [0.2453, 0.7907, 0.5085, 0.0625], "box": [0.0705, 0.1945, 0.8591, 0.6864], "part": [0.0585, 0.1825, 0.8831, 0.7104]},
  "water-heater-closed": {"w": 880, "h": 1100, "window": [0.3994, 0.274, 0.2007, 0.4498], "display": [0.3232, 0.1672, 0.3526, 0.0692], "box": [0.2443, 0.0482, 0.5114, 0.9027], "part": [0.16, 0.245, 0.68, 0.54]},
  "battery-closed": {"w": 880, "h": 1100, "store": true, "window": [0.3172, 0.285, 0.3665, 0.5213], "display": [0.2952, 0.1341, 0.4096, 0.0784], "box": [0.2477, 0.0509, 0.5045, 0.9], "part": [0.12, 0.03, 0.76, 0.72]},
  "printer-closed": {"w": 880, "h": 1100, "print": {"rail": 0.1772, "bed": {"ratio": 10.051, "top": 0.0}, "head": {"ratio": 0.699, "tip": 0.5008}, "print": {"ratio": 0.724}}, "window": [0.1508, 0.3142, 0.6912, 0.5123], "display": [0.286, 0.1922, 0.4281, 0.0756], "box": [0.1, 0.1747, 0.8, 0.7763], "part": [0.088, 0.1627, 0.824, 0.8003]},
  "speaker-closed": {"w": 880, "h": 1100, "glass": {"cx": 0.498, "cy": 0.4874, "r": 0.1905}, "box": [0.2678, 0.0482, 0.4634, 0.9027]},
};
// The middle of each spray arm, a fraction of the height of dishwasher-inside.
export const ARMS = [{"name": "dishwasher-arm-top", "y": 0.4072}, {"name": "dishwasher-arm-bottom", "y": 0.8887}];
