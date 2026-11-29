#pragma once

#include <string>
#include <vector>

#include <lvgl.h>

namespace esphome::knob_ui {

// One entry of the launcher's ring: an app's icon, name and short live state.
struct LauncherEntry {
  std::string icon;   // the glyph, UTF-8 (icons.h)
  std::string name;
  std::string state;  // "5", "40 %", "Off", a title fragment; empty: none
  uint32_t color;     // the app's colour (palette.h)
};

// The launcher (the sofa remote, step 1): the apps on a ring, the first at 12 o'clock and the rest
// clockwise, spread evenly; the room's status in the centre. The owner (KnobUI) keeps the
// highlight (a turn moves it entry by entry, wrapping), what each entry stands for, and acts on a
// tap.
class Launcher {
 public:
  static constexpr size_t MAX_ENTRIES = 6;

  // Draws into `cont`, a full-screen container the owner created. The entries and the centre are
  // tappable on their own: `cb` gets their taps, holds and swipes with `user`.
  void build(lv_obj_t *cont, const lv_font_t *icons, const lv_font_t *small, const lv_font_t *medium,
             lv_event_cb_t cb, void *user);
  void set_entries(std::vector<LauncherEntry> entries);
  void set_pick(int pick);
  int pick() const { return this->pick_; }
  size_t size() const { return this->entries_.size(); }
  // The room's status: its name, the grey part ("22.1°") and the level part ("● Air good", in
  // `level_color`) on one line when they fit, and what plays. `message` instead (no area): the
  // other lines are hidden. `alert` ("Offline", in red) takes the playing line's place, or goes
  // under the message.
  void set_centre(const std::string &label, const std::string &grey, const std::string &level, uint32_t level_color,
                  const std::string &playing, const std::string &message, const std::string &alert);
  void render();
  // The entry `obj` is (-1: none); the centre.
  int entry_of(const lv_obj_t *obj) const;
  lv_obj_t *centre() const { return this->centre_; }

 protected:
  std::vector<LauncherEntry> entries_;
  int pick_{0};
  lv_obj_t *boxes_[MAX_ENTRIES]{}, *icons_[MAX_ENTRIES]{}, *names_[MAX_ENTRIES]{}, *states_[MAX_ENTRIES]{};
  lv_obj_t *centre_{nullptr}, *label_{nullptr}, *grey_{nullptr}, *level_{nullptr}, *playing_{nullptr},
      *message_{nullptr}, *alert_{nullptr};
};

}  // namespace esphome::knob_ui
