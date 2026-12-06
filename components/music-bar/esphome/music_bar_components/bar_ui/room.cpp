#include "room.h"

#include <algorithm>
#include <climits>
#include <cstdio>

#include "palette.h"

namespace esphome::bar_ui {

// Sizes in pixels (the mockup bar-room): speakers 36x46, subwoofers 52x52, the listeners' dots
// 34. The ring is the in-spot radius (0.5 m, the integration's default; the bar is not sent the
// home's value) at the room's scale, kept between RING_MIN and RING_MAX.
static constexpr int LABEL_SPACE = 34;  // above the room, for the speakers' letters
static constexpr int MARGIN = 8;
static constexpr int SPEAKER_W = 36, SPEAKER_H = 46;
static constexpr int SUB = 52;
static constexpr int DOT = 34;
static constexpr int RING_MIN = 18, RING_MAX = 44;
static constexpr float SPOT_RADIUS_M = 0.5f;
static constexpr int LABEL_W = 80;

static lv_obj_t *plain(lv_obj_t *parent) {
  lv_obj_t *o = lv_obj_create(parent);
  lv_obj_remove_style_all(o);
  lv_obj_set_clickable(o, false);
  lv_obj_set_scrollable(o, false);
  return o;
}

void RoomView::build(lv_obj_t *parent, const lv_font_t *label_font) {
  this->label_h_ = lv_font_get_line_height(label_font);
  this->box_ = plain(parent);
  lv_obj_set_pos(this->box_, ROOM_BOX_X, ROOM_BOX_Y);
  lv_obj_set_size(this->box_, ROOM_BOX_W, ROOM_BOX_H);
  lv_obj_set_hidden(this->box_, true);

  this->floor_ = plain(this->box_);
  lv_obj_set_style_bg_color(this->floor_, lv_color_hex(H_FLOOR), 0);
  lv_obj_set_style_bg_opa(this->floor_, LV_OPA_COVER, 0);
  lv_obj_set_style_border_color(this->floor_, lv_color_hex(H_WALL), 0);
  lv_obj_set_style_border_width(this->floor_, 2, 0);

  // Lines first: the speakers and the ring are drawn over their ends.
  for (auto &line : this->lines_) {
    line = lv_line_create(this->box_);
    lv_obj_set_style_line_color(line, lv_color_hex(H_SCHEMATIC_SOFT), 0);
    lv_obj_set_style_line_width(line, 2, 0);
    lv_obj_set_clickable(line, false);
    lv_obj_set_hidden(line, true);
  }
  for (size_t i = 0; i < MAX_PLACEMENTS; i++) {
    this->marks_[i] = plain(this->box_);
    lv_obj_set_hidden(this->marks_[i], true);
    lv_obj_t *l = lv_label_create(this->box_);
    lv_obj_set_style_text_font(l, label_font, 0);
    lv_obj_set_style_text_color(l, lv_color_hex(H_MUTED), 0);
    lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_size(l, LABEL_W, lv_font_get_line_height(label_font));
    lv_label_set_text(l, "");
    lv_obj_set_clickable(l, false);
    lv_obj_set_hidden(l, true);
    this->labels_[i] = l;
  }
  for (size_t i = 0; i < MAX_PEOPLE; i++) {
    lv_obj_t *d = plain(this->box_);
    lv_obj_set_size(d, DOT, DOT);
    lv_obj_set_style_radius(d, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(d, lv_color_hex(C_GOOD), 0);
    lv_obj_set_style_bg_opa(d, LV_OPA_COVER, 0);
    lv_obj_set_style_border_color(d, lv_color_hex(H_BG_OUTER), 0);
    lv_obj_set_style_border_width(d, 3, 0);
    lv_obj_set_hidden(d, true);
    this->dots_[i] = d;
  }
}

void RoomView::set_visible(bool visible) {
  if (this->box_ != nullptr && lv_obj_is_hidden(this->box_) == visible)
    lv_obj_set_hidden(this->box_, !visible);
}

bool RoomView::to_px_(float x_m, float y_m, int &x, int &y) const {
  if (!this->room_.known || this->scale_ <= 0 || std::isnan(x_m) || std::isnan(y_m))
    return false;
  x = std::max(0, std::min(ROOM_BOX_W, this->origin_x_ + (int) lroundf(x_m * this->scale_)));
  y = std::max(0, std::min(ROOM_BOX_H, this->origin_y_ + (int) lroundf(y_m * this->scale_)));
  return true;
}

void RoomView::set_room(const RoomModel &room, const std::map<std::string, std::string> &strings) {
  std::string sig;
  if (room.known) {
    char buf[64];
    snprintf(buf, sizeof(buf), "%.3f,%.3f", room.width, room.length);
    sig = buf;
    for (const auto &p : room.placements) {
      snprintf(buf, sizeof(buf), "|%.3f,%.3f", p.x, p.y);
      sig += p.role + buf;
    }
  }
  if (sig == this->room_sig_)
    return;
  this->room_sig_ = sig;
  this->room_ = room;
  if (!room.known) {
    this->scale_ = 0;
    lv_obj_set_hidden(this->floor_, true);
  } else {
    // Fit the room into the box keeping its aspect, the front wall (y = 0) at the top.
    const float avail_w = ROOM_BOX_W - 2 * MARGIN;
    const float avail_h = ROOM_BOX_H - LABEL_SPACE - MARGIN;
    this->scale_ = std::min(avail_w / room.width, avail_h / room.length);
    const int w = (int) lroundf(room.width * this->scale_);
    const int h = (int) lroundf(room.length * this->scale_);
    this->origin_x_ = (ROOM_BOX_W - w) / 2;
    this->origin_y_ = LABEL_SPACE + ((int) avail_h - h) / 2;
    lv_obj_set_pos(this->floor_, this->origin_x_, this->origin_y_);
    lv_obj_set_size(this->floor_, w, h);
    lv_obj_set_hidden(this->floor_, false);
  }
  this->ring_r_ = std::max(RING_MIN, std::min(RING_MAX, (int) lroundf(SPOT_RADIUS_M * this->scale_)));

  auto word = [&](const char *key, const char *fallback) {
    auto it = strings.find(key);
    return it != strings.end() && !it->second.empty() ? it->second : std::string(fallback);
  };
  const int seat = room.listening();
  int seat_x = 0, seat_y = 0;
  const bool seat_ok = seat >= 0 && this->to_px_(room.placements[seat].x, room.placements[seat].y, seat_x, seat_y);
  int line = 0;
  for (size_t i = 0; i < MAX_PLACEMENTS; i++) {
    lv_obj_t *mark = this->marks_[i];
    lv_obj_t *label = this->labels_[i];
    int x, y;
    if (i >= room.placements.size() || !this->to_px_(room.placements[i].x, room.placements[i].y, x, y)) {
      lv_obj_set_hidden(mark, true);
      lv_obj_set_hidden(label, true);
      continue;
    }
    const std::string &role = room.placements[i].role;
    int w, h;
    std::string text;
    if (role == "listening") {
      w = h = 2 * this->ring_r_;
      lv_obj_set_style_radius(mark, LV_RADIUS_CIRCLE, 0);
      lv_obj_set_style_bg_opa(mark, LV_OPA_TRANSP, 0);
      lv_obj_set_style_border_color(mark, lv_color_hex(H_ACCENT), 0);
      lv_obj_set_style_border_width(mark, 3, 0);
    } else {
      const bool sub = role == "subwoofer";
      w = sub ? SUB : SPEAKER_W;
      h = sub ? SUB : SPEAKER_H;
      lv_obj_set_style_radius(mark, sub ? 6 : 4, 0);
      lv_obj_set_style_bg_color(mark, lv_color_hex(H_FILL), 0);
      lv_obj_set_style_bg_opa(mark, LV_OPA_COVER, 0);
      lv_obj_set_style_border_color(mark, lv_color_hex(H_SCHEMATIC), 0);
      lv_obj_set_style_border_width(mark, 2, 0);
      text = role == "left" ? "L" : role == "right" ? "R" : sub ? word("sub", "sub") : "";
      // A line from each of the pair to the listening position.
      if (seat_ok && (role == "left" || role == "right") && line < 2) {
        this->line_points_[line][0] = {(lv_value_precise_t) x, (lv_value_precise_t) y};
        this->line_points_[line][1] = {(lv_value_precise_t) seat_x, (lv_value_precise_t) seat_y};
        lv_line_set_points(this->lines_[line], this->line_points_[line], 2);
        lv_obj_set_hidden(this->lines_[line], false);
        line++;
      }
    }
    lv_obj_set_size(mark, w, h);
    lv_obj_set_pos(mark, x - w / 2, y - h / 2);
    lv_obj_set_hidden(mark, false);
    lv_label_set_text(label, text.c_str());
    lv_obj_set_pos(label, x - LABEL_W / 2, y - h / 2 - this->label_h_ - 2);
    lv_obj_set_hidden(label, text.empty());
  }
  for (; line < 2; line++)
    lv_obj_set_hidden(this->lines_[line], true);
  // The new room's styles and the dots' places are drawn afresh.
  std::vector<int> focus;
  focus.swap(this->focus_);
  this->focus_ = {-1};
  this->set_focus(focus);
  for (size_t i = 0; i < MAX_PEOPLE; i++)
    this->dot_x_[i] = this->dot_y_[i] = INT_MIN;
}

void RoomView::set_focus(const std::vector<int> &placements) {
  if (placements == this->focus_)
    return;
  this->focus_ = placements;
  for (size_t i = 0; i < MAX_PLACEMENTS && i < this->room_.placements.size(); i++) {
    if (this->room_.placements[i].role == "listening")
      continue;
    const bool on = std::find(placements.begin(), placements.end(), (int) i) != placements.end();
    lv_obj_set_style_border_color(this->marks_[i], lv_color_hex(on ? H_ACCENT : H_SCHEMATIC), 0);
    lv_obj_set_style_border_width(this->marks_[i], on ? 3 : 2, 0);
  }
}

void RoomView::set_people(const std::vector<Person> &people) {
  for (size_t i = 0; i < MAX_PEOPLE; i++) {
    int x, y;
    const bool show = i < people.size() && this->to_px_(people[i].x, people[i].y, x, y);
    if (show && (x != this->dot_x_[i] || y != this->dot_y_[i])) {
      this->dot_x_[i] = x;
      this->dot_y_[i] = y;
      lv_obj_set_pos(this->dots_[i], x - DOT / 2, y - DOT / 2);
    }
    if (show != this->dot_shown_[i]) {
      this->dot_shown_[i] = show;
      lv_obj_set_hidden(this->dots_[i], !show);
    }
  }
}

}  // namespace esphome::bar_ui
