#pragma once

#include <atomic>
#include <cstdint>
#include <vector>

#include "esphome/core/automation.h"
#include "esphome/core/component.h"
#include "esphome/core/hal.h"
#include "freertos/FreeRTOS.h"

namespace esphome::knob_encoder {

#ifdef KNOB_ENCODER_TRACE
// A raw-edge trace for finding the switches' real waveform (option `trace`): every edge of both
// lines, chatter included, written by the interrupts and read by loop(). Compiled only with
// `trace: true` (the codegen defines KNOB_ENCODER_TRACE): its ISR branch and buffer cost IRAM and
// 12 KB of RAM that a normal build keeps free.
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
#endif  // KNOB_ENCODER_TRACE

// One switch line of the knob. Its state is shared by the interrupt and loop() under `mux`.
//
// The signal, from a raw-edge trace on a unit: each detent is one active pulse on its direction's
// line, 4 ms (fast turn) to 80 ms (slow) long. When the pulse ends, the other line glitches for
// under 30 us about 0.2 ms later, and the line itself may chatter for under 1 ms. So a step is an
// active pulse that lasted `min_pulse`; anything shorter is a glitch.
struct Line {
  ISRInternalGPIOPin pin;
  int64_t min_pulse_us{1000};
  portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
  int64_t active_since_us{-1};  // the running pulse's start, -1 while the line is idle
  int64_t idle_since_us{0};     // the last edge to idle
  bool counted{false};          // the running (or just ended) pulse has given its step
  std::atomic<uint32_t> steps{0};    // pulses counted, ever (wraps; loop() takes differences)
  std::atomic<uint32_t> glitches{0}; // pulses dropped as shorter than min_pulse
  uint8_t label{0};                  // 1 or 2, for the trace
#ifdef KNOB_ENCODER_TRACE
  Trace *trace{nullptr};
#endif

  static void IRAM_ATTR isr(Line *line);
  // From loop(): counts a pulse still running after min_pulse, before it ends.
  void check_running(int64_t now_us);
};

class KnobEncoder : public Component {
 public:
  void set_cw_pin(InternalGPIOPin *pin) { this->cw_pin_ = pin; }
  void set_ccw_pin(InternalGPIOPin *pin) { this->ccw_pin_ = pin; }
  void set_min_pulse_us(uint32_t us) { this->cw_.min_pulse_us = this->ccw_.min_pulse_us = us; }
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

  bool tracing_{false};
#ifdef KNOB_ENCODER_TRACE
  void drain_trace_();
  void dump_group_();
  Trace *trace_{nullptr};
  std::vector<Edge> group_;  // the edges of one burst, dumped once both lines are quiet
#endif
};

class StepTrigger : public Trigger<int> {
 public:
  explicit StepTrigger(KnobEncoder *parent) {
    parent->add_on_step_callback([this](int delta) { this->trigger(delta); });
  }
};

}  // namespace esphome::knob_encoder
