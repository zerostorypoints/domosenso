// Where each machine's opening and display are: fractions of the picture's own width and height (a radius: of
// its width); w and h are the packed picture's pixels, box is the machine without the clear margin round it.
// A unit on the wall (`wall`) has its outlet as the window, and `part`, what tells it from afar: itself and the air below it.
// A cooking processor's window is in its bowl; `part` is the bowl.
// A TV (`screen`) has its screen as the window; `part` is the whole of it, with a little room.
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
  "speaker-closed": {"w": 880, "h": 1100, "glass": {"cx": 0.498, "cy": 0.4874, "r": 0.1905}, "box": [0.2678, 0.0482, 0.4634, 0.9027]},
};
// The middle of each spray arm, a fraction of the height of dishwasher-inside.
export const ARMS = [{"name": "dishwasher-arm-top", "y": 0.4072}, {"name": "dishwasher-arm-bottom", "y": 0.8887}];
