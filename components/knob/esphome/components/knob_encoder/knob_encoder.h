#pragma once

#include <atomic>
#include <cstdint>

#include "esphome/core/automation.h"
#include "esphome/core/component.h"
#include "esphome/core/hal.h"

namespace esphome::knob_encoder {

// One switch line of the knob, written by its interrupt only.
struct Line {
  ISRInternalGPIOPin pin;
  uint32_t debounce_us{8000};
  int64_t last_edge_us{0};          // the last edge of either kind: the line is quiet since then
  volatile bool level{false};       // read at the last edge: active or idle
  std::atomic<uint32_t> steps{0};   // debounced pulses, ever (wraps; loop() takes differences)
  std::atomic<uint32_t> chatter{0}; // edges dropped as chatter

  static void IRAM_ATTR isr(Line *line);
};

class KnobEncoder : public Component {
 public:
  void set_cw_pin(InternalGPIOPin *pin) { this->cw_pin_ = pin; }
  void set_ccw_pin(InternalGPIOPin *pin) { this->ccw_pin_ = pin; }
  void set_debounce_us(uint32_t us) { this->cw_.debounce_us = this->ccw_.debounce_us = us; }
  void add_on_step_callback(std::function<void(int)> &&callback) { this->step_callback_.add(std::move(callback)); }

  void setup() override;
  void loop() override;
  void dump_config() override;
  // After the other hardware: a later pin setup() of the same GPIO would disable its interrupt.
  float get_setup_priority() const override { return setup_priority::HARDWARE - 1.0f; }

 protected:
  InternalGPIOPin *cw_pin_{nullptr};
  InternalGPIOPin *ccw_pin_{nullptr};
  Line cw_;
  Line ccw_;
  uint32_t cw_seen_{0};
  uint32_t ccw_seen_{0};
  uint32_t last_loop_ms_{0};
  uint32_t max_gap_ms_{0};  // the longest time between two loop() calls since the last log line
  CallbackManager<void(int)> step_callback_;
};

class StepTrigger : public Trigger<int> {
 public:
  explicit StepTrigger(KnobEncoder *parent) {
    parent->add_on_step_callback([this](int delta) { this->trigger(delta); });
  }
};

}  // namespace esphome::knob_encoder
