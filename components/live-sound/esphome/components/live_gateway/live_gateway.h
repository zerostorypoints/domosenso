#pragma once
// The live-sound gateway (SPEC-084 section 3): every ESP-NOW packet it hears goes out on
// USB-Serial-JTAG as one binary record (usb_record.h), with its receive TSF, the sender's MAC and
// RSSI. The Wi-Fi task only copies into a ring; loop() encodes and writes.
#include <array>
#include <atomic>
#include <cstdint>
#include <vector>

#include <esp_now.h>

#include "esphome/core/component.h"
#include "esphome/components/sensor/sensor.h"
#include "esphome/components/text_sensor/text_sensor.h"

#include "usb_record.h"

namespace esphome {
namespace live_gateway {

// 64 records, each slot sized for the largest frame: type 2 is 439 bytes (SPEC-082 Amendment 3);
// 512 leaves room for fields a later version adds at a payload's end. A larger packet is dropped
// and counted. 64 x 528 bytes = about 33 KB of internal RAM.
static constexpr size_t RING_RECORDS = 64;
static constexpr size_t SLOT_PAYLOAD = 512;

struct Slot {
  uint64_t rx_tsf;
  uint8_t mac[6];
  int8_t rssi;
  uint16_t len;
  uint8_t data[SLOT_PAYLOAD];
};

struct Board {
  std::array<uint8_t, 6> mac;
  sensor::Sensor *frames;
  sensor::Sensor *rssi;
  uint32_t count{0};
  int32_t rssi_sum{0};
};

class LiveGateway : public Component {
 public:
  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::AFTER_WIFI; }

  void add_board(std::array<uint8_t, 6> mac, sensor::Sensor *frames, sensor::Sensor *rssi) {
    this->boards_.push_back(Board{mac, frames, rssi});
  }
  void set_channel_sensor(sensor::Sensor *s) { this->channel_sensor_ = s; }
  void set_drops_sensor(sensor::Sensor *s) { this->drops_sensor_ = s; }
  void set_bssid_sensor(text_sensor::TextSensor *s) { this->bssid_sensor_ = s; }

  // Wi-Fi task: one received packet.
  void on_receive(const esp_now_recv_info_t *info, const uint8_t *data, int size);

 protected:
  void start_espnow_();
  void publish_diagnostics_();
  bool flush_pending_();

  // Single producer (the Wi-Fi task) and single consumer (loop()): head and tail only grow.
  Slot ring_[RING_RECORDS];
  std::atomic<uint32_t> head_{0};
  std::atomic<uint32_t> tail_{0};
  std::atomic<uint32_t> drops_{0};

  // The record being written to USB; a partial write continues on the next loop().
  uint8_t out_[usb_record::record_size(SLOT_PAYLOAD)];
  size_t out_len_{0};
  size_t out_pos_{0};

  bool usb_ready_{false};
  bool espnow_started_{false};
  uint32_t last_publish_ms_{0};
  uint32_t published_drops_{UINT32_MAX};
  int published_channel_{-1};
  char published_bssid_[18]{};

  std::vector<Board> boards_;
  sensor::Sensor *channel_sensor_{nullptr};
  sensor::Sensor *drops_sensor_{nullptr};
  text_sensor::TextSensor *bssid_sensor_{nullptr};
};

}  // namespace live_gateway
}  // namespace esphome
