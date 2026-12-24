#pragma once
// The knob's timing and counting, without ESPHome or IDF: the BLE node feeds it HID usages and
// reads back at most one event per call.
#include <cstdint>

namespace media_knob {

enum class Action { NONE, VOLUME, PLAY_PAUSE, POWER };

struct Out {
  Action action;
  float level;
};

// The default send interval; the package sets its own (number Knob send interval).
static constexpr uint32_t THROTTLE_MS = 200;
static constexpr uint32_t SYNC_HOLD_MS = 1500;

class KnobLogic {
 public:
  void set_step(float percent) {
    int s = static_cast<int>(percent + 0.5f);
    step_ = s < 1 ? 1 : s;
  }
  void set_long_press(uint32_t ms) { long_press_ms_ = ms; }
  // The shortest gap between two volume sends, 50..1000 ms.
  void set_interval(uint32_t ms) { interval_ms_ = ms < 50 ? 50 : (ms > 1000 ? 1000 : ms); }

  // The player's volume (0..1) and on/off. Within SYNC_HOLD_MS of a local turn the volume is the
  // player's echo of our own send and is dropped; on/off always applies.
  // A NaN volume (the player has none yet) keeps the count we have.
  void sync(float volume, bool on, uint32_t now) {
    on_ = on;
    if (volume != volume) return;
    if (has_turned_ && now - last_turn_ < SYNC_HOLD_MS) return;
    int v = static_cast<int>(volume * 100.0f + 0.5f);
    vol_ = v < 0 ? 0 : (v > 100 ? 100 : v);
    has_volume_ = true;
  }

  // One HID report: a consumer usage, 0 = release.
  Out on_usage(uint16_t usage, uint32_t now) {
    switch (usage) {
      case 0xE9: return turn(+step_, now);
      case 0xEA: return turn(-step_, now);
      case 0xCD:
      case 0xE2:
      case 0xB0:
      case 0xB1:
        if (!pressed_) {
          pressed_ = true;
          fired_ = false;
          press_start_ = now;
        }
        return none();
      case 0x0000: {
        bool short_press = pressed_ && !fired_;
        pressed_ = false;
        if (short_press && on_) return {Action::PLAY_PAUSE, 0.0f};
        return none();
      }
      default: return none();
    }
  }

  // Called every main loop: the long-press timer, then the throttle's trailing send.
  Out loop(uint32_t now) {
    if (pressed_ && !fired_ && now - press_start_ >= long_press_ms_) {
      fired_ = true;
      return {Action::POWER, 0.0f};
    }
    if (pending_ && now - last_send_ >= interval_ms_) return send(now);
    return none();
  }

  // A press must not outlive the link: a stale press would fire power later. A trailing send
  // is dropped too: the turn it carries happened on a link that is gone.
  void disconnected() {
    pressed_ = false;
    fired_ = false;
    pending_ = false;
  }

 private:
  static Out none() { return {Action::NONE, 0.0f}; }

  Out turn(int delta, uint32_t now) {
    if (!has_volume_ || !on_) return none();
    int v = vol_ + delta;
    v = v < 0 ? 0 : (v > 100 ? 100 : v);
    // At the end of the range: nothing changed, so nothing to send and nothing to mark pending.
    if (v == vol_) return none();
    vol_ = v;
    has_turned_ = true;
    last_turn_ = now;
    if (!has_sent_ || now - last_send_ >= interval_ms_) return send(now);
    pending_ = vol_ != sent_vol_;
    return none();
  }

  Out send(uint32_t now) {
    pending_ = false;
    has_sent_ = true;
    last_send_ = now;
    sent_vol_ = vol_;
    return {Action::VOLUME, vol_ / 100.0f};
  }

  int step_ = 1;
  uint32_t long_press_ms_ = 800;
  uint32_t interval_ms_ = THROTTLE_MS;
  int vol_ = 0, sent_vol_ = -1;
  bool has_volume_ = false, on_ = false;
  bool has_turned_ = false, has_sent_ = false, pending_ = false;
  uint32_t last_turn_ = 0, last_send_ = 0;
  bool pressed_ = false, fired_ = false;
  uint32_t press_start_ = 0;
};

}  // namespace media_knob
