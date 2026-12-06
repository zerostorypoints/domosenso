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

// The HiFiSync pages' colours (the right half), from the Ramka's hifisync-context.js (SPEC-063
// "Portability layers", 2): ink, muted, line, the schematic's lines, fill and accent, the eyebrow,
// the room's floor and walls, and the background's two ends (a radial gradient there, a horizontal
// one here: LVGL's software renderer draws linear gradients cheaply).
static constexpr uint32_t H_INK = 0xF4ECDB;
static constexpr uint32_t H_MUTED = 0xB6C1CA;
static constexpr uint32_t H_LINE = 0x455764;
static constexpr uint32_t H_SCHEMATIC = 0xA6BBC5;
static constexpr uint32_t H_SCHEMATIC_SOFT = 0x698796;
static constexpr uint32_t H_FILL = 0x263945;
static constexpr uint32_t H_ACCENT = 0xEFAD7A;
static constexpr uint32_t H_EYEBROW = 0xA1BFCD;
static constexpr uint32_t H_FLOOR = 0x1D2A33;
static constexpr uint32_t H_WALL = 0x8096A2;
static constexpr uint32_t H_BG_OUTER = 0x151A20;
static constexpr uint32_t H_BG_INNER = 0x25333E;

}  // namespace esphome::bar_ui
