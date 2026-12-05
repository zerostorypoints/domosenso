#pragma once

#include <cstring>
#include <string>

// The MDI subset the knob draws: components/knob/icons.yaml, the same list as the icon fonts'
// glyphs in ui.yaml (tests/test_knob_render.py::test_icons_subset_matches_font).

namespace esphome::knob_ui {

struct IconGlyph {
  const char *name;  // mdi:<name>
  const char *glyph;  // its UTF-8
};

inline constexpr IconGlyph ICONS[] = {
    {"mdi:gesture-tap", "\U000F0741"},
    {"mdi:lightning-bolt", "\U000F140B"},
    {"mdi:music", "\U000F075A"},
    {"mdi:lightbulb", "\U000F0335"},
    {"mdi:thermometer", "\U000F050F"},
    {"mdi:home", "\U000F02DC"},
    {"mdi:monitor", "\U000F0379"},
    // The Screen app's screens (mdi:thermometer and mdi:music are above).
    {"mdi:air-filter", "\U000F0D43"},
    {"mdi:flower", "\U000F024A"},
    {"mdi:image", "\U000F02E9"},
    {"mdi:information", "\U000F02FC"},
    {"mdi:television", "\U000F0502"},
    {"mdi:movie", "\U000F0381"},
    {"mdi:movie-open", "\U000F0FCE"},
    {"mdi:popcorn", "\U000F0422"},
    {"mdi:cast", "\U000F0118"},
    {"mdi:speaker", "\U000F04C3"},
    {"mdi:radio", "\U000F0439"},
    {"mdi:volume-high", "\U000F057E"},
    {"mdi:volume-off", "\U000F0581"},
    {"mdi:play", "\U000F040A"},
    {"mdi:pause", "\U000F03E4"},
    {"mdi:stop", "\U000F04DB"},
    {"mdi:power", "\U000F0425"},
    {"mdi:power-plug", "\U000F06A5"},
    {"mdi:lamp", "\U000F06B5"},
    {"mdi:floor-lamp", "\U000F08DD"},
    {"mdi:ceiling-light", "\U000F0769"},
    {"mdi:led-strip-variant", "\U000F1051"},
    {"mdi:candle", "\U000F05E2"},
    {"mdi:palette", "\U000F03D8"},
    {"mdi:sofa", "\U000F04B9"},
    {"mdi:bed", "\U000F02E3"},
    {"mdi:sleep", "\U000F04B2"},
    {"mdi:weather-night", "\U000F0594"},
    {"mdi:weather-sunny", "\U000F0599"},
    {"mdi:fan", "\U000F0210"},
    {"mdi:air-conditioner", "\U000F001B"},
    {"mdi:water", "\U000F058C"},
    {"mdi:blinds", "\U000F00AC"},
    {"mdi:window-shutter", "\U000F111C"},
    {"mdi:curtains", "\U000F1846"},
    {"mdi:door", "\U000F081A"},
    {"mdi:lock", "\U000F033E"},
    {"mdi:lock-open", "\U000F033F"},
    {"mdi:garage", "\U000F06D9"},
    {"mdi:shield-home", "\U000F068A"},
    {"mdi:coffee", "\U000F0176"},
    {"mdi:silverware-fork-knife", "\U000F0A70"},
    {"mdi:alarm", "\U000F0020"},
    {"mdi:bell", "\U000F009A"},
    {"mdi:robot-vacuum", "\U000F070D"},
    {"mdi:washing-machine", "\U000F072A"},
    {"mdi:account", "\U000F0004"},
    {"mdi:gamepad-variant", "\U000F0297"},
    {"mdi:book-open-variant", "\U000F14F7"},
    {"mdi:home-export-outline", "\U000F0F9B"},
    {"mdi:home-import-outline", "\U000F0F9C"},
    {"mdi:battery", "\U000F0079"},
    {"mdi:battery-10", "\U000F007A"},
    {"mdi:battery-20", "\U000F007B"},
    {"mdi:battery-30", "\U000F007C"},
    {"mdi:battery-40", "\U000F007D"},
    {"mdi:battery-50", "\U000F007E"},
    {"mdi:battery-60", "\U000F007F"},
    {"mdi:battery-70", "\U000F0080"},
    {"mdi:battery-80", "\U000F0081"},
    {"mdi:battery-90", "\U000F0082"},
    {"mdi:battery-outline", "\U000F008E"},
    {"mdi:battery-alert", "\U000F0083"},
    {"mdi:battery-charging", "\U000F0084"},
};
// What a shortcut whose icon is outside the subset (or has none) draws.
inline constexpr const char *GENERIC_ICON = "mdi:gesture-tap";

// The glyph of an `mdi:<name>` icon as UTF-8, the generic one when the subset lacks it.
inline const char *icon_glyph(const std::string &mdi_name) {
  const char *generic = nullptr;
  for (const auto &icon : ICONS) {
    if (mdi_name == icon.name)
      return icon.glyph;
    if (strcmp(icon.name, GENERIC_ICON) == 0)
      generic = icon.glyph;
  }
  return generic;
}

}  // namespace esphome::knob_ui
