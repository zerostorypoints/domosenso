#include "input.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>

#include "esphome/core/hal.h"
#include "esphome/core/log.h"

#include "bar_ui.h"

namespace esphome::bar_ui {

static const char *const TAG = "bar.input";

// A press that moved less than TAP_MAX in both directions is a tap; a horizontal move of at least
// SWIPE_MIN, twice its vertical one, is a swipe. A drag on the volume starts after DRAG_MIN.
static constexpr int TAP_MAX = 30;
static constexpr int SWIPE_MIN = 80;
static constexpr int DRAG_MIN = 12;
// The volume row's touch area: its height around the rail, and the share of the rail at each end
// where a tap steps the volume.
static constexpr int VOLUME_ZONE_H = 70;
static constexpr float VOLUME_END_SHARE = 0.18f;
// At most 5 volume events a second; the bar keeps drawing its own value this long after the last
// change, then the values' volume (Home Assistant's answer) again.
static constexpr uint32_t VOLUME_INTERVAL_MS = 200;
static constexpr uint32_t VOLUME_HOLD_MS = 2000;

int guard_volume(int requested, int start, int ceiling, int max_gesture) {
  int result;
  if (requested <= start)
    result = std::max(requested, start - max_gesture);
  else
    result = std::max(start, std::min({requested, ceiling, start + max_gesture}));
  return std::max(0, std::min(100, result));
}

lv_point_t Input::point_() {
  lv_point_t p{0, 0};
  lv_indev_t *indev = lv_indev_active();
  if (indev != nullptr)
    lv_indev_get_point(indev, &p);  // the frame's coordinates (LVGL applies the rotation)
  return p;
}

static void make_touchable(lv_obj_t *obj) {
  lv_obj_set_clickable(obj, true);
  lv_obj_set_press_lock(obj, true);  // a swipe that leaves the half still ends on it
  lv_obj_set_click_focusable(obj, false);
  lv_obj_set_scrollable(obj, false);
}

void Input::build(BarUI *bar) {
  this->bar_ = bar;
  lv_obj_t *left = bar->left_half();
  lv_obj_t *right = bar->right_half();
  make_touchable(left);
  make_touchable(right);
  lv_obj_add_event_cb(left, Input::left_event_, LV_EVENT_ALL, this);
  lv_obj_add_event_cb(right, Input::right_event_, LV_EVENT_ALL, this);

  // The volume row: a transparent area over the icon, the rail and the percent, on top of the
  // left half (a press there is the volume's, not play/pause).
  NowPlaying &np = bar->now_playing();
  lv_obj_update_layout(left);
  lv_obj_t *icon = np.volume_icon(), *rail = np.volume_rail(), *pct = np.volume_pct();
  const int x1 = lv_obj_get_x(icon);
  const int x2 = lv_obj_get_x(pct) + lv_obj_get_width(pct);
  const int cy = lv_obj_get_y(rail) + lv_obj_get_height(rail) / 2;
  this->volume_zone_ = lv_obj_create(left);
  lv_obj_remove_style_all(this->volume_zone_);
  lv_obj_set_pos(this->volume_zone_, x1, cy - VOLUME_ZONE_H / 2);
  lv_obj_set_size(this->volume_zone_, x2 - x1, VOLUME_ZONE_H);
  make_touchable(this->volume_zone_);
  lv_obj_add_event_cb(this->volume_zone_, Input::volume_event_, LV_EVENT_ALL, this);
}

void Input::left_event_(lv_event_t *e) {
  auto *self = static_cast<Input *>(lv_event_get_user_data(e));
  const lv_event_code_t code = lv_event_get_code(e);
  if (code == LV_EVENT_PRESSED) {
    self->start_ = point_();
    self->consumed_ = self->bar_->touch_begin();
  } else if (code == LV_EVENT_RELEASED) {
    if (self->consumed_)
      return;
    const lv_point_t p = point_();
    const int dx = p.x - self->start_.x, dy = p.y - self->start_.y;
    if (abs(dx) >= SWIPE_MIN && abs(dx) >= 2 * abs(dy)) {
      self->bar_->emit("tap", dx < 0 ? "next" : "prev", 0);
    } else if (abs(dx) < TAP_MAX && abs(dy) < TAP_MAX) {
      self->bar_->emit("tap", "play", 0);
    } else {
      ESP_LOGV(TAG, "left half: a move of %d, %d is neither a tap nor a swipe", dx, dy);
    }
  }
}

void Input::volume_event_(lv_event_t *e) {
  auto *self = static_cast<Input *>(lv_event_get_user_data(e));
  const lv_event_code_t code = lv_event_get_code(e);
  NowPlaying &np = self->bar_->now_playing();
  if (code == LV_EVENT_PRESSED) {
    self->start_ = point_();
    self->consumed_ = self->bar_->touch_begin();
    self->dragging_ = false;
    self->start_volume_ = np.volume_now();
    self->gesture_volume_ = self->start_volume_;
    self->sent_volume_ = -1;  // a new gesture may send the value the last one ended on
    return;
  }
  if (self->consumed_ || self->start_volume_ < 0)
    return;  // waking, or the player has no volume
  if (code != LV_EVENT_PRESSING && code != LV_EVENT_RELEASED && code != LV_EVENT_PRESS_LOST)
    return;
  const lv_point_t p = point_();
  lv_area_t rail;
  lv_obj_get_coords(np.volume_rail(), &rail);
  const int rail_w = std::max(1, (int) lv_area_get_width(&rail));
  if (code == LV_EVENT_PRESSING) {
    if (!self->dragging_ && abs(p.x - self->start_.x) >= DRAG_MIN)
      self->dragging_ = true;
    if (self->dragging_)
      self->volume_to_((int) lroundf((p.x - rail.x1) * 100.0f / rail_w));
    return;
  }
  // Released (or slid off the row): a drag's last value goes out (trailing); a tap on an end
  // steps the volume.
  if (!self->dragging_ && code == LV_EVENT_RELEASED && abs(p.x - self->start_.x) < TAP_MAX &&
      abs(p.y - self->start_.y) < TAP_MAX) {
    const int step = self->bar_->settings().volume_step;
    const int end = (int) (rail_w * VOLUME_END_SHARE);
    if (p.x <= rail.x1 + end)
      self->volume_to_(self->start_volume_ - step);
    else if (p.x >= rail.x2 - end)
      self->volume_to_(self->start_volume_ + step);
  }
  self->dragging_ = false;
}

void Input::volume_to_(int requested) {
  const Settings &s = this->bar_->settings();
  const int volume = guard_volume(requested, this->start_volume_, s.ceiling, s.max_gesture);
  if (volume == this->gesture_volume_)
    return;  // unchanged (also a step at the ceiling or at 0)
  this->gesture_volume_ = volume;
  this->bar_->now_playing().preview_volume(volume, VOLUME_HOLD_MS);
  this->pending_volume_ = volume;
  this->flush_volume_();
}

void Input::flush_volume_() {
  if (this->pending_volume_ < 0)
    return;
  const uint32_t now = millis();
  if (this->sent_any_ && now - this->sent_ms_ < VOLUME_INTERVAL_MS)
    return;  // the trailing value goes out from loop()
  const int volume = this->pending_volume_;
  this->pending_volume_ = -1;
  if (volume == this->sent_volume_)
    return;
  this->sent_volume_ = volume;
  this->sent_ms_ = now;
  this->sent_any_ = true;
  this->bar_->emit("volume", "", volume);
}

void Input::loop() { this->flush_volume_(); }

void Input::right_event_(lv_event_t *e) {
  auto *self = static_cast<Input *>(lv_event_get_user_data(e));
  const lv_event_code_t code = lv_event_get_code(e);
  if (code == LV_EVENT_PRESSED) {
    self->start_ = point_();
    self->consumed_ = self->bar_->touch_begin();
  } else if (code == LV_EVENT_RELEASED && !self->consumed_) {
    const lv_point_t p = point_();
    if (abs(p.x - self->start_.x) < TAP_MAX && abs(p.y - self->start_.y) < TAP_MAX)
      self->bar_->page_tap();
  }
}

}  // namespace esphome::bar_ui
