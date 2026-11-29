#include "knob_encoder.h"

#include <algorithm>

#include "esp_timer.h"
#include "esphome/core/log.h"

namespace esphome::knob_encoder {

static const char *const TAG = "knob_encoder";
#ifdef KNOB_ENCODER_TRACE
static constexpr size_t GROUP_MAX = 400;

// snprintf returns the length it wanted, not what it wrote: n never passes the buffer's last byte.
static size_t append(size_t size, size_t n, int wrote) {
  if (wrote < 0)
    return n;
  return std::min(n + (size_t) wrote, size - 1);
}
#endif  // KNOB_ENCODER_TRACE

// Both edges interrupt; the level is read right after the edge. A pulse starts at an edge to
// active from idle and ends at the next edge to idle. It gives one step when it has lasted
// min_pulse: at its end here, or earlier from loop() (check_running) while it still runs.
// An idle gap shorter than min_pulse inside a counted pulse (release chatter) does not start a
// new one.
void IRAM_ATTR Line::isr(Line *line) {
  const int64_t now = esp_timer_get_time();
  const bool active = line->pin.digital_read();
#ifdef KNOB_ENCODER_TRACE
  if (line->trace != nullptr)
    line->trace->record(line->label, active, now);
#endif
  portENTER_CRITICAL_ISR(&line->mux);
  if (active) {
    if (line->active_since_us < 0) {
      if (now - line->idle_since_us >= line->min_pulse_us)
        line->counted = false;  // a new pulse; else chatter of the counted one, which stays counted
      line->active_since_us = now;
    }
  } else if (line->active_since_us >= 0) {
    if (!line->counted) {
      if (now - line->active_since_us >= line->min_pulse_us) {
        line->counted = true;
        line->steps.fetch_add(1, std::memory_order_relaxed);
      } else {
        line->glitches.fetch_add(1, std::memory_order_relaxed);
      }
    }
    line->active_since_us = -1;
    line->idle_since_us = now;
  }
  portEXIT_CRITICAL_ISR(&line->mux);
}

void Line::check_running(int64_t now_us) {
  if (!this->pin.digital_read())
    return;
  portENTER_CRITICAL(&this->mux);
  if (this->active_since_us >= 0 && !this->counted && now_us - this->active_since_us >= this->min_pulse_us) {
    this->counted = true;
    this->steps.fetch_add(1, std::memory_order_relaxed);
  }
  portEXIT_CRITICAL(&this->mux);
}

void KnobEncoder::setup() {
  this->cw_pin_->setup();
  this->ccw_pin_->setup();
  this->cw_.pin = this->cw_pin_->to_isr();
  this->ccw_.pin = this->ccw_pin_->to_isr();
  this->cw_pin_->attach_interrupt(&Line::isr, &this->cw_, gpio::INTERRUPT_ANY_EDGE);
  this->ccw_pin_->attach_interrupt(&Line::isr, &this->ccw_, gpio::INTERRUPT_ANY_EDGE);
  this->cw_.label = 1;
  this->ccw_.label = 2;
#ifdef KNOB_ENCODER_TRACE
  if (this->tracing_) {
    this->trace_ = new Trace();  // NOLINT: lives as long as the firmware
    this->group_.reserve(GROUP_MAX);
    this->cw_.trace = this->trace_;
    this->ccw_.trace = this->trace_;
  }
#endif
  this->last_loop_ms_ = millis();
}

#ifdef KNOB_ENCODER_TRACE
// A burst ends when both lines were quiet this long; a longer burst is dumped in parts.
static constexpr int64_t GROUP_GAP_US = 40000;

void KnobEncoder::drain_trace_() {
  const uint32_t head = this->trace_->head.load(std::memory_order_acquire);
  uint32_t tail = this->trace_->tail.load(std::memory_order_relaxed);
  while (tail != head) {
    const Edge &e = this->trace_->edges[tail % Trace::SIZE];
    if (!this->group_.empty() && e.t_us - this->group_.back().t_us >= GROUP_GAP_US)
      this->dump_group_();
    this->group_.push_back(e);
    tail++;
    if (this->group_.size() >= GROUP_MAX)
      this->dump_group_();
  }
  this->trace_->tail.store(tail, std::memory_order_release);
  if (!this->group_.empty() && esp_timer_get_time() - this->group_.back().t_us >= GROUP_GAP_US)
    this->dump_group_();
}

// One burst as log lines: its edges ("1v" = line 1 became active, "2^" = line 2 back to idle) at
// microseconds from the burst's first edge, then each line's active pulses longer than 200 us.
void KnobEncoder::dump_group_() {
  if (this->group_.empty())
    return;
  const int64_t t0 = this->group_.front().t_us;
  const int64_t span = this->group_.back().t_us - t0;
  ESP_LOGI(TAG, "trace burst: %u edges, %lld us, dropped %u", (unsigned) this->group_.size(), (long long) span,
           (unsigned) this->trace_->dropped.load(std::memory_order_relaxed));
  char buf[200];
  size_t n = 0;
  for (size_t i = 0; i < this->group_.size(); i++) {
    const Edge &e = this->group_[i];
    n = append(sizeof(buf), n,
               snprintf(buf + n, sizeof(buf) - n, " %u%c%lld", e.line, e.active ? 'v' : '^', (long long) (e.t_us - t0)));
    if (n > sizeof(buf) - 24 || i + 1 == this->group_.size()) {
      ESP_LOGI(TAG, "trace edges:%s", buf);
      n = 0;
    }
  }
  for (uint8_t line = 1; line <= 2; line++) {
    n = 0;
    int64_t since = -1;
    for (const Edge &e : this->group_) {
      if (e.line != line)
        continue;
      if (e.active) {
        if (since < 0)
          since = e.t_us;
      } else if (since >= 0) {
        const int64_t len = e.t_us - since;
        if (len > 200 && n < sizeof(buf) - 24)
          n = append(sizeof(buf), n,
                     snprintf(buf + n, sizeof(buf) - n, " %lld@%lld", (long long) len, (long long) (since - t0)));
        since = -1;
      }
    }
    if (since >= 0 && n < sizeof(buf) - 24)
      n = append(sizeof(buf), n, snprintf(buf + n, sizeof(buf) - n, " open@%lld", (long long) (since - t0)));
    buf[n] = 0;
    ESP_LOGI(TAG, "trace line %u pulses (us@start):%s", line, n ? buf : " none");
  }
  this->group_.clear();
}
#endif  // KNOB_ENCODER_TRACE

void KnobEncoder::loop() {
  const uint32_t now = millis();
  const uint32_t gap = now - this->last_loop_ms_;
  this->last_loop_ms_ = now;
  if (gap > this->max_gap_ms_)
    this->max_gap_ms_ = gap;
#ifdef KNOB_ENCODER_TRACE
  if (this->trace_ != nullptr)
    this->drain_trace_();
#endif
  const int64_t now_us = esp_timer_get_time();
  this->cw_.check_running(now_us);
  this->ccw_.check_running(now_us);

  const uint32_t cw = this->cw_.steps.load(std::memory_order_relaxed);
  const uint32_t ccw = this->ccw_.steps.load(std::memory_order_relaxed);
  const uint32_t up = cw - this->cw_seen_;
  const uint32_t down = ccw - this->ccw_seen_;
  if (up == 0 && down == 0)
    return;
  this->cw_seen_ = cw;
  this->ccw_seen_ = ccw;
  // How late loop() ran and how many glitches were dropped: the numbers that tune min_pulse.
  ESP_LOGD(TAG, "+%u -%u (total +%u -%u, glitches %u/%u, longest loop gap %u ms)", (unsigned) up,
           (unsigned) down, (unsigned) cw, (unsigned) ccw,
           (unsigned) this->cw_.glitches.load(std::memory_order_relaxed),
           (unsigned) this->ccw_.glitches.load(std::memory_order_relaxed), (unsigned) this->max_gap_ms_);
  this->max_gap_ms_ = 0;
  // Steps of one direction first: both in one loop pass means a reversal faster than a loop, rare.
  for (uint32_t i = 0; i < up; i++)
    this->step_callback_.call(1);
  for (uint32_t i = 0; i < down; i++)
    this->step_callback_.call(-1);
}

void KnobEncoder::dump_config() {
  ESP_LOGCONFIG(TAG, "Knob encoder:");
  LOG_PIN("  Clockwise pin: ", this->cw_pin_);
  LOG_PIN("  Anticlockwise pin: ", this->ccw_pin_);
  ESP_LOGCONFIG(TAG, "  Minimum pulse: %u us", (unsigned) this->cw_.min_pulse_us);
  ESP_LOGCONFIG(TAG, "  Trace: %s", this->tracing_ ? "on" : "off");
}

}  // namespace esphome::knob_encoder
