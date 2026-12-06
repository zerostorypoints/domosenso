#pragma once

#include <cstdint>

namespace esphome::bar_ui {

// The Ramka's colours, the same values as the knob (components/knob/esphome/knob_components/
// knob_ui/palette.h; SPEC-063 "Portability layers", 2): background black, text the dark mode's
// primary text, muted the secondary text, the chip and rail greys, the accent blue of
// now-playing-card's bars (graph-color-1), red for offline and errors.
static constexpr uint32_t C_BG = 0x000000;
static constexpr uint32_t C_TEXT = 0xE1E1E1;
static constexpr uint32_t C_MUTED = 0x9AA0A6;
static constexpr uint32_t C_CHIP = 0x1C1F24;
static constexpr uint32_t C_GREY = 0x3A3D42;
static constexpr uint32_t C_RAIL = 0x2B2F36;
static constexpr uint32_t C_ACCENT = 0x5B8DEF;
static constexpr uint32_t C_MEDIA = 0x5B8DEF;
static constexpr uint32_t C_OFFLINE = 0xFF7A5C;
static constexpr uint32_t C_GOOD = 0x5BE37A;
static constexpr uint32_t C_FAIR = 0xF5C542;
static constexpr uint32_t C_POOR = 0xFF7A5C;

}  // namespace esphome::bar_ui
