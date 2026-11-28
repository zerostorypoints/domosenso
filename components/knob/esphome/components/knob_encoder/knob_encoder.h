#pragma once

#include <atomic>
#include <cstdint>
#include <vector>

#include "esphome/core/automation.h"
#include "esphome/core/component.h"
#include "esphome/core/hal.h"

namespace esphome::knob_encoder {

// A raw-edge trace for finding the switches' real waveform (option `trace`): every edge of both
// lines, chatter included, written by the interrupts and read by loop(). Off in a normal build.
struct Edge {
  int64_t t_us;
  uint8_t line;  // 1 = cw_pin, 2 = ccw_pin
  bool active;   // the level read right after the edge
};

struct Trace {
  static constexpr uint32_t SIZE = 1024;
  Edge edges[SIZE];
  std::atomic<uint32_t> head{0};     // written by the interrupts (same level: they never nest)
  std::atomic<uint32_t> tail{0};     // written by loop()
  std::atomic<uint32_t> dropped{0};  // edges lost to a full buffer

  void IRAM_ATTR record(uint8_t line, bool active, int64_t t_us) {
    const uint32_t h = this->head.load(std::memory_order_relaxed);
    if (h - this->tail.load(std::memory_order_acquire) >= SIZE) {
      this->dropped.fetch_add(1, std::memory_order_relaxed);
      return;
    }
    this->edges[h % SIZE] = Edge{t_us, line, active};
    this->head.store(h + 1, std::memory_order_release);
  }
};

// One switch line of the knob, written by its interrupt only.
struct Line {
  ISRInternalGPIOPin pin;
  uint32_t debounce_us{8000};
  int64_t last_edge_us{0};          // the last edge of either kind: the line is quiet since then
  volatile bool level{false};       // read at the last edge: active or idle
  std::atomic<uint32_t> steps{0};   // debounced pulses, ever (wraps; loop() takes differences)
  std::atomic<uint32_t> chatter{0}; // edges dropped as chatter
  uint8_t label{0};                 // 1 or 2, for the trace
  Trace *trace{nullptr};

  static void IRAM_ATTR isr(Line *line);
};

class KnobEncoder : public Component {
 public:
  void set_cw_pin(InternalGPIOPin *pin) { this->cw_pin_ = pin; }
  void set_ccw_pin(InternalGPIOPin *pin) { this->ccw_pin_ = pin; }
  void set_debounce_us(uint32_t us) { this->cw_.debounce_us = this->ccw_.debounce_us = us; }
  void set_trace(bool trace) { this->tracing_ = trace; }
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

  void drain_trace_();
  void dump_group_();
  bool tracing_{false};
  Trace *trace_{nullptr};
  std::vector<Edge> group_;  // the edges of one burst, dumped once both lines are quiet
};

class StepTrigger : public Trigger<int> {
 public:
  explicit StepTrigger(KnobEncoder *parent) {
    parent->add_on_step_callback([this](int delta) { this->trigger(delta); });
  }
};

}  // namespace esphome::knob_encoder
