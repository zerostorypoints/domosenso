#include "launcher.h"

#include <algorithm>
#include <cmath>
#include <cstring>

#include "palette.h"

namespace esphome::knob_ui {

// The ring: entry centres at most RING_R from the screen's centre. An entry is its icon over its
// name over its state, in a box whose every corner stays within RIM_R of the centre (the screen is
// round, 180 px): the radius shrinks per entry count until all boxes fit (radius_for).
static constexpr int RING_R = 126;
static constexpr int RIM_R = 172;
static constexpr int BOX_W = 92;
static constexpr int BOX_H = 84;
// The centre: inside the ring (its inner edge is RING_R - BOX_W / 2 = 80 px from the centre at
// 3 and 9 o'clock).
static constexpr int CENTRE_D = 160;
static constexpr int CENTRE_W = 152;  // the centre's lines

// The largest ring radius (<= RING_R) at which `n` entries, the first at 12 o'clock, keep their
// boxes' far corners inside RIM_R: 1 and 2 entries 123 px, 4 entries 120 px, 3 and 5 entries
// 110 px.
static int radius_for(size_t n) {
  for (int r = RING_R; r > BOX_H; r--) {
    bool fits = true;
    for (size_t i = 0; i < n && fits; i++) {
      const float angle = -static_cast<float>(M_PI) / 2 + 2 * static_cast<float>(M_PI) * i / n;
      const float x = fabsf(r * cosf(angle)) + BOX_W / 2.0f, y = fabsf(r * sinf(angle)) + BOX_H / 2.0f;
      fits = x * x + y * y <= (float) (RIM_R * RIM_R);
    }
    if (fits)
      return r;
  }
  return BOX_H;
}

static void l_text(lv_obj_t *label, const std::string &text) {
  const char *now = lv_label_get_text(label);
  if (now == nullptr || strcmp(now, text.c_str()) != 0)
    lv_label_set_text(label, text.c_str());
}

static void l_show(lv_obj_t *obj, bool visible) {
  if (visible)
    lv_obj_remove_flag(obj, LV_OBJ_FLAG_HIDDEN);
  else
    lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
}

// A centred label; width > 0: one line of that width, ellipsised (DOTS needs a fixed height).
static lv_obj_t *l_label(lv_obj_t *parent, const lv_font_t *font, uint32_t color, int y, int width) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, font, 0);
  lv_obj_set_style_text_color(l, lv_color_hex(color), 0);
  lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
  if (width > 0) {
    lv_obj_set_size(l, width, lv_font_get_line_height(font));
    lv_label_set_long_mode(l, LV_LABEL_LONG_MODE_DOTS);
  }
  lv_label_set_text(l, "");
  lv_obj_align(l, LV_ALIGN_CENTER, 0, y);
  return l;
}

// Tappable on its own: a tap, a hold and a swipe go to the owner's callback, not to the container.
static void l_tappable(lv_obj_t *obj, lv_event_cb_t cb, void *user) {
  lv_obj_add_flag(obj, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(obj, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_remove_flag(obj, LV_OBJ_FLAG_GESTURE_BUBBLE);
  lv_obj_add_event_cb(obj, cb, LV_EVENT_SHORT_CLICKED, user);
  lv_obj_add_event_cb(obj, cb, LV_EVENT_GESTURE, user);
  lv_obj_add_event_cb(obj, cb, LV_EVENT_LONG_PRESSED, user);
}

void Launcher::build(lv_obj_t *cont, const lv_font_t *icons, const lv_font_t *small, const lv_font_t *medium,
                     lv_event_cb_t cb, void *user) {
  // The centre first: the entries lie over its edge and take their own taps.
  this->centre_ = lv_obj_create(cont);
  lv_obj_remove_style_all(this->centre_);
  lv_obj_set_size(this->centre_, CENTRE_D, CENTRE_D);
  lv_obj_set_style_radius(this->centre_, LV_RADIUS_CIRCLE, 0);
  lv_obj_align(this->centre_, LV_ALIGN_CENTER, 0, 0);
  l_tappable(this->centre_, cb, user);
  this->label_ = l_label(this->centre_, medium, C_TEXT, -40, CENTRE_W);
  this->grey_ = l_label(this->centre_, small, C_MUTED, -6, 0);
  this->level_ = l_label(this->centre_, small, C_MUTED, -6, 0);
  this->playing_ = l_label(this->centre_, small, C_MUTED, 26, CENTRE_W);
  this->message_ = l_label(this->centre_, small, C_MUTED, 0, 0);
  lv_obj_set_width(this->message_, CENTRE_W);
  lv_label_set_long_mode(this->message_, LV_LABEL_LONG_MODE_WRAP);
  this->alert_ = l_label(this->centre_, small, C_OFFLINE, 26, CENTRE_W);

  for (size_t i = 0; i < MAX_ENTRIES; i++) {
    lv_obj_t *b = lv_obj_create(cont);
    lv_obj_remove_style_all(b);
    lv_obj_set_size(b, BOX_W, BOX_H);
    lv_obj_set_style_radius(b, 18, 0);
    lv_obj_set_style_bg_color(b, lv_color_hex(C_CHIP), 0);
    lv_obj_set_style_border_width(b, 2, 0);
    l_tappable(b, cb, user);
    this->boxes_[i] = b;
    this->icons_[i] = l_label(b, icons, C_TEXT, -22, 0);
    this->names_[i] = l_label(b, small, C_MUTED, 8, BOX_W - 8);
    this->states_[i] = l_label(b, small, C_MUTED, 29, BOX_W - 8);
  }
}

void Launcher::set_entries(std::vector<LauncherEntry> entries) {
  if (entries.size() > MAX_ENTRIES)
    entries.resize(MAX_ENTRIES);
  this->entries_ = std::move(entries);
  this->set_pick(this->pick_);
}

void Launcher::set_pick(int pick) {
  const int n = this->entries_.size();
  this->pick_ = n > 0 ? std::max(0, std::min(n - 1, pick)) : 0;
}

void Launcher::set_centre(const std::string &label, const std::string &grey, const std::string &level,
                          uint32_t level_color, const std::string &playing, const std::string &message,
                          const std::string &alert) {
  const bool text = message.empty();
  l_show(this->message_, !text);
  l_text(this->message_, message);
  l_text(this->alert_, alert);
  l_show(this->alert_, !alert.empty());
  for (lv_obj_t *l : {this->label_, this->grey_, this->level_, this->playing_})
    l_show(l, text);
  if (!text) {
    lv_obj_align(this->alert_, LV_ALIGN_CENTER, 0, 60);  // under the message's (up to three) lines
    return;
  }
  l_text(this->label_, label);
  l_text(this->grey_, grey);
  l_text(this->level_, level);
  lv_obj_set_style_text_color(this->level_, lv_color_hex(level_color), 0);
  l_text(this->playing_, playing);
  l_show(this->grey_, !grey.empty());
  l_show(this->level_, !level.empty());
  l_show(this->playing_, !playing.empty() && alert.empty());
  // "22.1° · ● Air good" on one line, centred together; too wide for the centre: two lines.
  lv_obj_update_layout(this->grey_);
  lv_obj_update_layout(this->level_);
  const int wg = grey.empty() ? 0 : lv_obj_get_width(this->grey_);
  const int wl = level.empty() ? 0 : lv_obj_get_width(this->level_);
  const int gap = wg > 0 && wl > 0 ? 6 : 0;
  int y = -6;
  if (wg + gap + wl <= CENTRE_W) {
    const int left = -(wg + gap + wl) / 2;
    lv_obj_align(this->grey_, LV_ALIGN_CENTER, left + wg / 2, y);
    lv_obj_align(this->level_, LV_ALIGN_CENTER, left + wg + gap + wl / 2, y);
  } else {
    lv_obj_align(this->grey_, LV_ALIGN_CENTER, 0, y);
    y += 26;
    lv_obj_align(this->level_, LV_ALIGN_CENTER, 0, y);
  }
  if (!grey.empty() || !level.empty())
    y += 32;
  lv_obj_align(this->playing_, LV_ALIGN_CENTER, 0, y);
  lv_obj_align(this->alert_, LV_ALIGN_CENTER, 0, y);
}

void Launcher::render() {
  const size_t n = this->entries_.size();
  const int radius = radius_for(n);
  for (size_t i = 0; i < MAX_ENTRIES; i++) {
    lv_obj_t *b = this->boxes_[i];
    if (i >= n) {
      l_show(b, false);
      continue;
    }
    l_show(b, true);
    const LauncherEntry &e = this->entries_[i];
    // Clockwise from 12 o'clock, as the knob turns.
    const float angle = -static_cast<float>(M_PI) / 2 + 2 * static_cast<float>(M_PI) * i / n;
    lv_obj_align(b, LV_ALIGN_CENTER, (int) lroundf(radius * cosf(angle)), (int) lroundf(radius * sinf(angle)));
    const bool hi = (int) i == this->pick_;
    // The highlight: a chip edged in the app's colour, the name in the text colour.
    lv_obj_set_style_bg_opa(b, hi ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_color(b, lv_color_hex(e.color), 0);
    lv_obj_set_style_border_opa(b, hi ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
    l_text(this->icons_[i], e.icon);
    lv_obj_set_style_text_color(this->icons_[i], lv_color_hex(e.color), 0);
    l_text(this->names_[i], e.name);
    lv_obj_set_style_text_color(this->names_[i], lv_color_hex(hi ? C_TEXT : C_MUTED), 0);
    l_text(this->states_[i], e.state);
    l_show(this->states_[i], !e.state.empty());
  }
}

int Launcher::entry_of(const lv_obj_t *obj) const {
  for (size_t i = 0; i < this->entries_.size() && i < MAX_ENTRIES; i++)
    if (obj == this->boxes_[i])
      return i;
  return -1;
}

}  // namespace esphome::knob_ui
