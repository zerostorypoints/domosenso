#include "knob_encoder.h"

#include "esp_timer.h"
#include "esphome/core/log.h"

namespace esphome::knob_encoder {

static const char *const TAG = "knob_encoder";

// Both edges interrupt. The first edge after the line was quiet for the debounce time leaves the
// level the line settled at: from idle it is a press, one step; from active a release. Edges
// sooner than that are chatter. The settled level is the one read at the burst's last edge, after
// which the line kept still, so a read in the middle of chatter never decides a step.
void IRAM_ATTR Line::isr(Line *line) {
  const int64_t now = esp_timer_get_time();
  const bool quiet = now - line->last_edge_us >= line->debounce_us;
  const bool settled_active = line->level;
  line->last_edge_us = now;
  line->level = line->pin.digital_read();
  if (!quiet) {
    line->chatter.fetch_add(1, std::memory_order_relaxed);
  } else if (!settled_active) {
    line->steps.fetch_add(1, std::memory_order_relaxed);
  }
}

void KnobEncoder::setup() {
  this->cw_pin_->setup();
  this->ccw_pin_->setup();
  this->cw_.pin = this->cw_pin_->to_isr();
  this->ccw_.pin = this->ccw_pin_->to_isr();
  this->cw_.level = this->cw_pin_->digital_read();
  this->ccw_.level = this->ccw_pin_->digital_read();
  this->cw_pin_->attach_interrupt(&Line::isr, &this->cw_, gpio::INTERRUPT_ANY_EDGE);
  this->ccw_pin_->attach_interrupt(&Line::isr, &this->ccw_, gpio::INTERRUPT_ANY_EDGE);
  this->last_loop_ms_ = millis();
}

void KnobEncoder::loop() {
  const uint32_t now = millis();
  const uint32_t gap = now - this->last_loop_ms_;
  this->last_loop_ms_ = now;
  if (gap > this->max_gap_ms_)
    this->max_gap_ms_ = gap;

  const uint32_t cw = this->cw_.steps.load(std::memory_order_relaxed);
  const uint32_t ccw = this->ccw_.steps.load(std::memory_order_relaxed);
  const uint32_t up = cw - this->cw_seen_;
  const uint32_t down = ccw - this->ccw_seen_;
  if (up == 0 && down == 0)
    return;
  this->cw_seen_ = cw;
  this->ccw_seen_ = ccw;
  // How late loop() ran and how much chatter was dropped: the numbers that tune the debounce.
  ESP_LOGD(TAG, "+%u -%u (total +%u -%u, chatter %u/%u, longest loop gap %u ms)", (unsigned) up,
           (unsigned) down, (unsigned) cw, (unsigned) ccw,
           (unsigned) this->cw_.chatter.load(std::memory_order_relaxed),
           (unsigned) this->ccw_.chatter.load(std::memory_order_relaxed), (unsigned) this->max_gap_ms_);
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
  ESP_LOGCONFIG(TAG, "  Debounce: %u ms", (unsigned) (this->cw_.debounce_us / 1000));
}

}  // namespace esphome::knob_encoder
