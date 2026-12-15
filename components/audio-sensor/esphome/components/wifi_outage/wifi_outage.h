#pragma once

#include "esphome/core/component.h"
#include "esphome/components/sensor/sensor.h"
#include "esphome/components/text_sensor/text_sensor.h"

#include "outage_log.h"

namespace esphome {
namespace wifi_outage {

// Records each Wi-Fi outage (disconnect reasons, scans, recovery, how it ended) in RTC memory that a
// software restart keeps, publishes the newest finished one once the board is back, and recovers:
// Wi-Fi restarted by the main loop, the board restarted by a watch task of its own (outage_log.h).
class WifiOutageComponent : public Component {
 public:
  void setup() override;
  void loop() override;
  void dump_config() override;
  // After wifi, which creates the default event loop the handlers go on; the first connect has not
  // happened yet, so no disconnect is missed.
  float get_setup_priority() const override { return setup_priority::AFTER_WIFI; }

  void set_last_outage_sensor(text_sensor::TextSensor *s) { this->last_outage_sensor_ = s; }
  void set_disconnects_sensor(sensor::Sensor *s) { this->disconnects_sensor_ = s; }
  void set_restarts_sensor(sensor::Sensor *s) { this->restarts_sensor_ = s; }

 protected:
  static void on_event_(void *arg, const char *base, int32_t id, void *data);
  static void watch_task_(void *arg);
  void publish_();

  text_sensor::TextSensor *last_outage_sensor_{nullptr};
  sensor::Sensor *disconnects_sensor_{nullptr};
  sensor::Sensor *restarts_sensor_{nullptr};
  uint32_t last_tick_ms_{0};
  uint32_t last_rssi_ms_{0};
  bool publish_pending_{true};
};

}  // namespace wifi_outage
}  // namespace esphome
