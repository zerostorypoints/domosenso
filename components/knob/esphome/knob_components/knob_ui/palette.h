#pragma once

#include <cstdint>

namespace esphome::knob_ui {

// The Ramka's colours (catalog components/ramka), the same colour for the same meaning:
// - volume and the accent (highlights, the wheel's band): --primary-color of now-playing-card.js's
//   volume bar, which the Ramka's palette gives as blue, graph-color-1 #5b8def;
// - light brightness: amber, graph-color-2 #f5c542 (lib/colours.js "amber");
// - offline and errors: red, graph-color-3 #ff7a5c;
// - Climate & air levels (lib/climate-widgets.js THRESHOLD): good green graph-color-9 #5be37a,
//   fair #f5c542, poor the Ramka red #ff7a5c (lib/colours.js; #ff6b5c is only a fallback);
// - background black (the Ramka's dark mode, darker for the night), text the dark mode's primary
//   text #e1e1e1, secondary #9aa0a6 (plants-card.js --neutral).
static constexpr uint32_t C_BG = 0x000000;
static constexpr uint32_t C_TEXT = 0xE1E1E1;
static constexpr uint32_t C_MUTED = 0x9AA0A6;
static constexpr uint32_t C_CHIP = 0x1C1F24;
static constexpr uint32_t C_GREY = 0x3A3D42;
static constexpr uint32_t C_RAIL = 0x2B2F36;
static constexpr uint32_t C_ACCENT = 0x5B8DEF;
static constexpr uint32_t C_MEDIA = 0x5B8DEF;
static constexpr uint32_t C_LIGHT = 0xF5C542;
static constexpr uint32_t C_OFFLINE = 0xFF7A5C;
static constexpr uint32_t C_GOOD = 0x5BE37A;
static constexpr uint32_t C_FAIR = 0xF5C542;
static constexpr uint32_t C_POOR = 0xFF7A5C;

// The apps' colours (the header, the value arc, the dots, the launcher's icons): Shortcuts the
// accent, Media and Light their values' colours, Home the text, Screen purple (the Ramka's series
// colour graph-color-5 #b388ff, lib/colours.js "purple": every colour above is taken by an app or a
// level). Room takes its air level's colour (C_GOOD, C_FAIR, C_POOR; C_TEXT without one), so it is
// not a constant here.
static constexpr uint32_t C_SHORTCUTS = C_ACCENT;
static constexpr uint32_t C_SCREEN = 0xB388FF;
static constexpr uint32_t C_HOME = C_TEXT;

}  // namespace esphome::knob_ui
