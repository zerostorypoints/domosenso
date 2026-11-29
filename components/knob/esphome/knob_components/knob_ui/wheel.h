#pragma once

#include <string>
#include <vector>

#include <lvgl.h>

namespace esphome::knob_ui {

// The wheel the Shortcuts app, the input picker and the scene picker share (SPEC-059 amendment 16):
// five rows around a highlight band in the middle, ✓ on the current entry, a counter
// "<title> · n / total" above, a scroll rail on the right and a hint below. Turning moves the pick and wraps at the ends; the
// owner (KnobUI) keeps what each row stands for and acts on a tap.
class Wheel {
 public:
  static constexpr int ROWS = 5;

  // Draws into `cont`, a full-screen container the owner created (it routes the events).
  void build(lv_obj_t *cont, const lv_font_t *small, const lv_font_t *medium);
  // A new list. `current` (-1: none) carries ✓; `pick` is the highlighted entry (clamped).
  void set(const std::string &title, std::vector<std::string> labels, int current, int pick);
  // The hint under the list; " · " breaks it onto two lines, the rim is narrow there.
  void set_hint(const std::string &hint, uint32_t color);
  // The app's colour: the counter's text, the band and the rail's thumb.
  void set_color(uint32_t color);
  void step(int delta);
  int pick() const { return this->pick_; }
  size_t size() const { return this->labels_.size(); }
  void render();

 protected:
  std::string title_;
  std::vector<std::string> labels_;
  int current_{-1};
  int pick_{0};

  lv_obj_t *band_{nullptr}, *header_{nullptr}, *hint_{nullptr}, *rail_{nullptr}, *thumb_{nullptr};
  lv_obj_t *rows_[ROWS]{};
};

}  // namespace esphome::knob_ui
