#pragma once

#include <string>
#include <vector>

#include <lvgl.h>

#include "rotation.h"

namespace esphome::bar_ui {

// The Room page's drawing (SPEC-063, "Room page"; 0.1.0 draws it from the model's numbers until
// HiFiSync stores a raster top view): the room seen from above, fitted into ROOM_BOX_W x
// ROOM_BOX_H keeping its aspect, the front wall at the top. Left and right speakers as squares,
// subwoofers as larger squares, the listening position as a ring, a line from each speaker to the
// ring, and the listeners as dots (values.listeners.people, room metres).
//
// Objects are made once per model (at most MAX_PLACEMENTS placements and MAX_PEOPLE dots); a
// values push only moves the dots that moved.
class RoomView {
 public:
  static constexpr int ROOM_BOX_X = 470;  // in the right half
  static constexpr int ROOM_BOX_Y = 12;
  static constexpr int ROOM_BOX_W = 470;
  static constexpr int ROOM_BOX_H = 400;
  static constexpr size_t MAX_PLACEMENTS = 8;
  static constexpr size_t MAX_PEOPLE = 3;  // the LD2450 reports up to three targets

  void build(lv_obj_t *parent, const lv_font_t *label_font);
  void set_visible(bool visible);
  // The room and its placements; a no-op when the room did not change.
  void set_room(const RoomModel &room, const std::map<std::string, std::string> &strings);
  // The placements of the focused turn drawn in the accent (none: -1 / empty).
  void set_focus(const std::vector<int> &placements);
  // The listeners' dots.
  void set_people(const std::vector<Person> &people);

 protected:
  bool to_px_(float x_m, float y_m, int &x, int &y) const;

  lv_obj_t *box_{nullptr}, *floor_{nullptr};
  lv_obj_t *marks_[MAX_PLACEMENTS]{}, *labels_[MAX_PLACEMENTS]{};
  lv_obj_t *lines_[2]{};
  lv_point_precise_t line_points_[2][2]{};  // lv_line keeps a pointer to its points
  lv_obj_t *dots_[MAX_PEOPLE]{};
  int dot_x_[MAX_PEOPLE]{}, dot_y_[MAX_PEOPLE]{};
  bool dot_shown_[MAX_PEOPLE]{};
  std::vector<int> focus_;
  std::string room_sig_;
  RoomModel room_;
  float scale_{0};
  int origin_x_{0}, origin_y_{0};
  int ring_r_{0};
  int label_h_{0};
};

}  // namespace esphome::bar_ui
