#include "wheel.h"

#include <algorithm>
#include <cstdio>
#include <cstring>

#include "palette.h"

namespace esphome::knob_ui {

// Row centres, from the top: the band holds the middle one. The outer rows stay clear of the
// header above and the two-line hint below, inside the round screen.
static const int ROW_Y[Wheel::ROWS] = {-80, -42, 0, 42, 80};
static constexpr int RAIL_X = 148;  // the rail at the right rim: |y| <= 70 stays on the screen there
static constexpr int RAIL_H = 140;
static constexpr int THUMB_MIN_H = 16;

static lv_obj_t *wheel_label(lv_obj_t *parent, const lv_font_t *font, uint32_t color, int y, int width) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, font, 0);
  lv_obj_set_style_text_color(l, lv_color_hex(color), 0);
  lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
  // One line, ellipsised: DOTS only cuts a label of fixed height.
  lv_obj_set_size(l, width, lv_font_get_line_height(font));
  lv_label_set_long_mode(l, LV_LABEL_LONG_MODE_DOTS);
  lv_label_set_text(l, "");
  lv_obj_align(l, LV_ALIGN_CENTER, 0, y);
  return l;
}

static void wheel_text(lv_obj_t *label, const std::string &text) {
  const char *now = lv_label_get_text(label);
  if (now == nullptr || strcmp(now, text.c_str()) != 0)
    lv_label_set_text(label, text.c_str());
}

static void wheel_show(lv_obj_t *obj, bool visible) {
  if (visible)
    lv_obj_remove_flag(obj, LV_OBJ_FLAG_HIDDEN);
  else
    lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
}

static lv_obj_t *wheel_box(lv_obj_t *parent, int w, int h, uint32_t color) {
  lv_obj_t *b = lv_obj_create(parent);
  lv_obj_remove_style_all(b);
  lv_obj_set_size(b, w, h);
  lv_obj_set_style_radius(b, LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_bg_opa(b, LV_OPA_COVER, 0);
  lv_obj_set_style_bg_color(b, lv_color_hex(color), 0);
  lv_obj_remove_flag(b, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(b, LV_OBJ_FLAG_SCROLLABLE);
  return b;
}

void Wheel::build(lv_obj_t *cont, const lv_font_t *small, const lv_font_t *medium) {
  // The band behind the middle row: the accent, faint, with a thin edge (the mockup's picker A).
  this->band_ = lv_obj_create(cont);
  lv_obj_remove_style_all(this->band_);
  lv_obj_set_size(this->band_, 292, 46);
  lv_obj_align(this->band_, LV_ALIGN_CENTER, 0, 0);
  lv_obj_set_style_radius(this->band_, 23, 0);
  lv_obj_set_style_bg_opa(this->band_, LV_OPA_20, 0);
  lv_obj_set_style_bg_color(this->band_, lv_color_hex(C_ACCENT), 0);
  lv_obj_set_style_border_width(this->band_, 1, 0);
  lv_obj_set_style_border_color(this->band_, lv_color_hex(C_ACCENT), 0);
  lv_obj_set_style_border_opa(this->band_, LV_OPA_60, 0);
  lv_obj_remove_flag(this->band_, LV_OBJ_FLAG_CLICKABLE);

  this->header_ = wheel_label(cont, small, C_MUTED, -122, 220);
  for (int i = 0; i < ROWS; i++) {
    const bool mid = i == ROWS / 2;
    this->rows_[i] = wheel_label(cont, mid ? medium : small, mid ? C_TEXT : (i == 0 || i == ROWS - 1) ? C_GREY : C_MUTED,
                                 ROW_Y[i], mid ? 256 : 236);
  }
  this->hint_ = lv_label_create(cont);
  lv_obj_set_style_text_font(this->hint_, small, 0);
  lv_obj_set_style_text_color(this->hint_, lv_color_hex(C_MUTED), 0);
  lv_obj_set_style_text_align(this->hint_, LV_TEXT_ALIGN_CENTER, 0);
  lv_obj_set_width(this->hint_, 236);
  lv_label_set_long_mode(this->hint_, LV_LABEL_LONG_MODE_WRAP);
  lv_label_set_text(this->hint_, "");
  lv_obj_align(this->hint_, LV_ALIGN_CENTER, 0, 120);

  this->rail_ = wheel_box(cont, 3, RAIL_H, C_RAIL);
  lv_obj_align(this->rail_, LV_ALIGN_CENTER, RAIL_X, 0);
  this->thumb_ = wheel_box(cont, 5, THUMB_MIN_H, C_ACCENT);
}

void Wheel::set(const std::string &title, std::vector<std::string> labels, int current, int pick) {
  this->title_ = title;
  this->labels_ = std::move(labels);
  const int n = this->labels_.size();
  this->current_ = current >= 0 && current < n ? current : -1;
  this->pick_ = n > 0 ? std::max(0, std::min(n - 1, pick)) : 0;
}

void Wheel::set_hint(const std::string &hint, uint32_t color) {
  std::string text = hint;
  const size_t dot = text.find(" · ");
  if (dot != std::string::npos)
    text.replace(dot, strlen(" · "), "\n");
  wheel_text(this->hint_, text);
  lv_obj_set_style_text_color(this->hint_, lv_color_hex(color), 0);
}

void Wheel::set_color(uint32_t color) {
  lv_obj_set_style_text_color(this->header_, lv_color_hex(color), 0);
  lv_obj_set_style_bg_color(this->band_, lv_color_hex(color), 0);
  lv_obj_set_style_border_color(this->band_, lv_color_hex(color), 0);
  lv_obj_set_style_bg_color(this->thumb_, lv_color_hex(color), 0);
}

void Wheel::step(int delta) {
  const int n = this->labels_.size();
  if (n > 0)
    this->pick_ = ((this->pick_ + delta) % n + n) % n;  // wraps at both ends
}

void Wheel::render() {
  const int n = this->labels_.size();
  char counter[32];
  snprintf(counter, sizeof(counter), " · %d / %d", n > 0 ? this->pick_ + 1 : 0, n);
  wheel_text(this->header_, this->title_ + counter);
  // A short list shows each entry once: n = 1 only the middle, 2 the middle and the next, 3 one
  // either side, 4 one above and two below; five or more fill the rows, wrapping.
  const int lo = n >= ROWS ? -ROWS / 2 : -(n - 1) / 2;
  const int hi = n >= ROWS ? ROWS / 2 : n / 2;
  for (int i = 0; i < ROWS; i++) {
    const int offset = i - ROWS / 2;
    const bool there = n > 0 && offset >= lo && offset <= hi;
    wheel_show(this->rows_[i], there);
    if (!there)
      continue;
    const int row = ((this->pick_ + offset) % n + n) % n;
    wheel_text(this->rows_[i], row == this->current_ ? this->labels_[row] + " ✓" : this->labels_[row]);
  }
  // The rail: where the pick sits in the whole list.
  wheel_show(this->rail_, n > 1);
  wheel_show(this->thumb_, n > 1);
  if (n > 1) {
    const int h = std::max(THUMB_MIN_H, RAIL_H / n);
    lv_obj_set_height(this->thumb_, h);
    const int top = -RAIL_H / 2 + (RAIL_H - h) * this->pick_ / (n - 1);
    lv_obj_align(this->thumb_, LV_ALIGN_CENTER, RAIL_X, top + h / 2);
  }
}

}  // namespace esphome::knob_ui
