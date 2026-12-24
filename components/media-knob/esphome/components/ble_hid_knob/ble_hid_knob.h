#pragma once
// A BLE HID volume knob on an ESPHome ble_client (SPEC-097). The timing and counting live in
// KnobLogic (knob_logic.h, host-tested); this node only moves bytes between Bluedroid and it.
#include "esphome/core/automation.h"
#include "esphome/core/component.h"
#include "esphome/components/ble_client/ble_client.h"
#include "esphome/components/binary_sensor/binary_sensor.h"
#include "esphome/components/sensor/sensor.h"
#include "knob_logic.h"
#include <cmath>
#include <string>
#include <vector>

namespace esphome::ble_hid_knob {
namespace espbt = esphome::esp32_ble_tracker;

class KnobActionTrigger final : public Trigger<std::string, float> {};

class BleHidKnob : public Component, public ble_client::BLEClientNode {
 public:
  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::DATA; }
  void gattc_event_handler(esp_gattc_cb_event_t event, esp_gatt_if_t gattc_if,
                           esp_ble_gattc_cb_param_t *param) override;

  // Home Assistant's view of the player: its volume (0..1, NaN = none) and whether it is on.
  void sync(float volume, bool on);
  // Fires `hello`: the board wants a sync (an API client connected; the knob need not be linked).
  void hello() { this->fire_("hello", NAN); }
  // Drops the bond and the link: the knob pairs afresh when it next wakes.
  void forget();
  void set_step(float percent) { this->logic_.set_step(percent); }
  void set_long_press(uint32_t ms) { this->logic_.set_long_press(ms); }
  void set_interval(uint32_t ms) { this->logic_.set_interval(ms); }

  void set_connected_sensor(binary_sensor::BinarySensor *s) { this->connected_ = s; }
  void set_link_interval_sensor(sensor::Sensor *s) { this->link_interval_ = s; }
  void add_on_action_trigger(KnobActionTrigger *t) { this->triggers_.push_back(t); }

 protected:
  void established_();
  void lost_();
  void fire_(const media_knob::Out &out);
  void fire_(const std::string &action, float level);

  media_knob::KnobLogic logic_;
  void check_link_();

  binary_sensor::BinarySensor *connected_{nullptr};
  sensor::Sensor *link_interval_{nullptr};
  uint32_t last_link_check_{0};
  uint16_t link_int_{0}, link_latency_{0};
  std::vector<KnobActionTrigger *> triggers_;
  std::vector<uint16_t> pending_;     // report handles whose notify registration is outstanding
  std::vector<uint16_t> subscribed_;  // report handles registered: the only notifies read
  bool linked_{false};
};

}  // namespace esphome::ble_hid_knob
