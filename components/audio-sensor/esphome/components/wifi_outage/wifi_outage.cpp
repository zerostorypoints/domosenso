#include "wifi_outage.h"

#include "esphome/core/hal.h"
#include "esphome/components/wifi/wifi_component.h"
#include "esphome/core/log.h"

#include <esp_attr.h>
#include <esp_event.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <esp_wifi.h>
#include <esp_heap_caps.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

namespace esphome {
namespace wifi_outage {

static const char *const TAG = "wifi_outage";

// Kept over a software restart (reboot_timeout's esp_restart, a watchdog, a crash); random after
// power-on, which the magic number tells.
RTC_NOINIT_ATTR static ::wifi_outage::Log rtc_log;
// The event loop task writes, loop() reads: short critical sections around both.
static portMUX_TYPE log_lock = portMUX_INITIALIZER_UNLOCKED;
static volatile bool got_back = false;
// The watch task asks, the main loop restarts Wi-Fi (the wifi component is not thread-safe).
static volatile bool wifi_restart_asked = false;

static ::wifi_outage::Reset reset_of(esp_reset_reason_t r) {
  using ::wifi_outage::Reset;
  switch (r) {
    case ESP_RST_POWERON: return Reset::POWER_ON;
    case ESP_RST_SW: return Reset::SOFTWARE;
    case ESP_RST_PANIC: return Reset::PANIC;
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT: return Reset::WATCHDOG;
    case ESP_RST_BROWNOUT: return Reset::BROWNOUT;
    default: return Reset::OTHER;
  }
}

static uint32_t now_ms() { return (uint32_t) (esp_timer_get_time() / 1000); }

void WifiOutageComponent::on_event_(void *arg, const char *base, int32_t id, void *data) {
  if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
    const auto *d = static_cast<wifi_event_sta_disconnected_t *>(data);
    portENTER_CRITICAL(&log_lock);
    ::wifi_outage::on_disconnect(rtc_log, now_ms(), d->reason);
    portEXIT_CRITICAL(&log_lock);
  } else if (base == WIFI_EVENT && id == WIFI_EVENT_SCAN_DONE) {
    // the count only: ESPHome reads (and frees) the records itself
    uint16_t aps = 0;
    esp_wifi_scan_get_ap_num(&aps);
    portENTER_CRITICAL(&log_lock);
    ::wifi_outage::on_scan_done(rtc_log, aps);
    portEXIT_CRITICAL(&log_lock);
  } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
    portENTER_CRITICAL(&log_lock);
    const bool ended = ::wifi_outage::on_got_ip(rtc_log, now_ms());
    portEXIT_CRITICAL(&log_lock);
    if (ended) got_back = true;
  }
}

void WifiOutageComponent::setup() {
  const auto reset = reset_of(esp_reset_reason());
  portENTER_CRITICAL(&log_lock);
  ::wifi_outage::on_boot(rtc_log, reset);
  portEXIT_CRITICAL(&log_lock);
  esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, &WifiOutageComponent::on_event_, this);
  esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_SCAN_DONE, &WifiOutageComponent::on_event_, this);
  esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, &WifiOutageComponent::on_event_, this);
  // Low priority, small stack: one tick a second, independent of the main loop.
  xTaskCreate(&WifiOutageComponent::watch_task_, "wifi_outage", 3072, this, 1, nullptr);
}

void WifiOutageComponent::watch_task_(void *arg) {
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(1000));
    const uint32_t now = now_ms();
    portENTER_CRITICAL(&log_lock);
    ::wifi_outage::on_watch(rtc_log, now, heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
    const auto action = ::wifi_outage::decide(rtc_log, now);
    if (action == ::wifi_outage::Action::RESTART_WIFI) ::wifi_outage::mark_wifi_asked(rtc_log, now);
    if (action == ::wifi_outage::Action::RESTART_BOARD) ::wifi_outage::mark_board_restart(rtc_log, now);
    portEXIT_CRITICAL(&log_lock);
    if (action == ::wifi_outage::Action::RESTART_WIFI) {
      ESP_LOGW(TAG, "Wi-Fi does not come back: restarting Wi-Fi");
      wifi_restart_asked = true;
    } else if (action == ::wifi_outage::Action::RESTART_BOARD) {
      ESP_LOGW(TAG, "Wi-Fi still down a minute after its restart: restarting the board");
      vTaskDelay(pdMS_TO_TICKS(100));
      esp_restart();
    }
  }
}

void WifiOutageComponent::loop() {
  const uint32_t now = millis();
  if (now - this->last_tick_ms_ >= 1000) {
    this->last_tick_ms_ = now;
    portENTER_CRITICAL(&log_lock);
    ::wifi_outage::on_loop(rtc_log, now_ms());
    portEXIT_CRITICAL(&log_lock);
  }
  if (wifi_restart_asked) {
    wifi_restart_asked = false;
    auto *wifi = wifi::global_wifi_component;
    if (wifi != nullptr && !wifi->is_disabled()) {
      // the wifi component's own off and on: its state machine stays in step, the radio and the
      // supplicant start clean
      wifi->disable();
      this->set_timeout("wifi_on", 1000, [wifi]() { wifi->enable(); });
      portENTER_CRITICAL(&log_lock);
      ::wifi_outage::mark_wifi_done(rtc_log);
      portEXIT_CRITICAL(&log_lock);
    }
  }
  if (now - this->last_rssi_ms_ >= 10000) {
    this->last_rssi_ms_ = now;
    wifi_ap_record_t ap;
    if (esp_wifi_sta_get_ap_info(&ap) == ESP_OK) {
      portENTER_CRITICAL(&log_lock);
      ::wifi_outage::on_rssi(rtc_log, ap.rssi);
      portEXIT_CRITICAL(&log_lock);
    }
  }
  if (got_back) {
    got_back = false;
    this->publish_pending_ = true;
  }
  if (this->publish_pending_) {
    this->publish_pending_ = false;
    this->publish_();
  }
}

void WifiOutageComponent::publish_() {
  ::wifi_outage::Log copy;
  portENTER_CRITICAL(&log_lock);
  copy = rtc_log;
  portEXIT_CRITICAL(&log_lock);
  char text[256];
  ::wifi_outage::format(copy.last, text, sizeof(text));
  if (copy.last.disconnects) ESP_LOGW(TAG, "Last outage: %s", text);
  if (this->last_outage_sensor_ != nullptr) this->last_outage_sensor_->publish_state(text);
  if (this->disconnects_sensor_ != nullptr) this->disconnects_sensor_->publish_state(copy.total_disconnects);
  if (this->restarts_sensor_ != nullptr) this->restarts_sensor_->publish_state(copy.restarts_offline);
}

void WifiOutageComponent::dump_config() {
  ESP_LOGCONFIG(TAG, "Wi-Fi outage recorder: boot %u since power-on, %u outages ended by a restart",
                (unsigned) rtc_log.boots, (unsigned) rtc_log.restarts_offline);
}

}  // namespace wifi_outage
}  // namespace esphome
