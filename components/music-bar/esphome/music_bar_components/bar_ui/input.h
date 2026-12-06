#pragma once

#include <cstdint>

#include <lvgl.h>

namespace esphome::bar_ui {

class BarUI;

// The bar's touch (SPEC-063, "Touch"), read from LVGL's events on the halves:
//
// - left half: a tap is `tap/play`; a horizontal swipe is `tap/next` (towards the left) or
//   `tap/prev` (towards the right);
// - the volume row (the rail with its icon and percent): a drag sets the volume where the finger
//   is; a tap on its ends is -/+ volume_step. The value is absolute 0-100, limited locally like
//   Home Assistant's guard_volume: at most max_gesture away from the volume at the gesture's start,
//   never raised above the ceiling. The bar draws it at once; at most 5 `volume` events a second
//   reach Home Assistant, the last value always (trailing);
// - right half: a tap is `tap/page` and the rotation moves on at once;
// - any touch on a dimmed or dark screen only wakes it (BarUI::touch_begin): full brightness for
//   wake_s and a `wake` event; it does not play, skip or change the volume.
class Input {
 public:
  void build(BarUI *bar);
  // Sends the volume's trailing value when its interval passed.
  void loop();

 protected:
  static void left_event_(lv_event_t *e);
  static void volume_event_(lv_event_t *e);
  static void right_event_(lv_event_t *e);
  void volume_to_(int requested);
  void flush_volume_();
  static lv_point_t point_();

  BarUI *bar_{nullptr};
  lv_obj_t *volume_zone_{nullptr};
  // The gesture under way (one finger; the three areas never share a press).
  lv_point_t start_{};
  bool consumed_{false};  // a waking touch: nothing else happens until it is released
  bool dragging_{false};
  int start_volume_{-1};  // the volume when the gesture began (-1: unknown, no volume gesture)
  int gesture_volume_{-1};  // the last value of this gesture
  // The volume events' rate (at most one per VOLUME_INTERVAL_MS) and the trailing value.
  int pending_volume_{-1};
  int sent_volume_{-1};
  uint32_t sent_ms_{0};
  bool sent_any_{false};
};

// Home Assistant's guard_volume (domosenso_frame bar_runtime.py), applied by the bar first:
// lowering stops max_gesture below `start`; raising stops at the ceiling and max_gesture above
// `start`, and never lowers a volume already above the ceiling.
int guard_volume(int requested, int start, int ceiling, int max_gesture);

}  // namespace esphome::bar_ui
