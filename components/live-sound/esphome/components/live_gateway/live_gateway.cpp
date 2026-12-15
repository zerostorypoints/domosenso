#include "live_gateway.h"

#include <cinttypes>
#include <cmath>
#include <cstdio>
#include <cstring>

#include <driver/usb_serial_jtag.h>
#include <esp_wifi.h>

#include "esphome/core/hal.h"
#include "esphome/core/log.h"

namespace esphome {
namespace live_gateway {

static const char *const TAG = "live_gateway";
static constexpr uint32_t PUBLISH_MS = 10000;   // diagnostics: rates over the last 10 s
static constexpr uint32_t START_RETRY_MS = 2000;
static constexpr size_t USB_TX_BUFFER = 4096;   // about 8 type 2 records, 41 type 1 (99 bytes)

static LiveGateway *instance = nullptr;  // esp_now's receive callback takes no context

static void receive_cb(const esp_now_recv_info_t *info, const uint8_t *data, int size) {
  if (instance != nullptr)
    instance->on_receive(info, data, size);
}

void LiveGateway::setup() {
  instance = this;
  // The binary stream owns USB-Serial-JTAG: the logger is on UART0 (the package) and IDF's
  // secondary console is off (ESPHome's default without a USB logger), so no text mixes in.
  usb_serial_jtag_driver_config_t config{};
  config.tx_buffer_size = USB_TX_BUFFER;
  // Nothing is read, but IDF 5.5's driver refuses an RX buffer of 64 bytes or less
  // ("should larger than 64", ESP_ERR_INVALID_ARG): the component then failed at boot.
  config.rx_buffer_size = 128;
  const esp_err_t err = usb_serial_jtag_driver_install(&config);
  if (err != ESP_OK) {
    ESP_LOGE(TAG, "USB-Serial-JTAG driver install failed: %s", esp_err_to_name(err));
    this->mark_failed();
    return;
  }
  this->usb_ready_ = true;
  // ESP-NOW waits for Wi-Fi: it rides the station's channel, which the pinned BSSID decides.
  this->set_interval("start", START_RETRY_MS, [this]() { this->start_espnow_(); });
  this->set_interval("diagnostics", PUBLISH_MS, [this]() { this->publish_diagnostics_(); });
  this->last_publish_ms_ = millis();
}

void LiveGateway::start_espnow_() {
  if (this->espnow_started_)
    return;
  wifi_ap_record_t ap;
  if (esp_wifi_sta_get_ap_info(&ap) != ESP_OK)
    return;
  esp_err_t err = esp_now_init();
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "ESP-NOW init failed: %s", esp_err_to_name(err));
    return;
  }
  // IDF 5.4+ builds an ESP-NOW v2 stack, which receives packets up to 1470 bytes (type 2 is 439);
  // a v1 stack would truncate or drop anything over 250.
  uint32_t version = 0;
  esp_now_get_version(&version);
  if (version < 2)
    ESP_LOGW(TAG, "ESP-NOW v%" PRIu32 ": frames over 250 bytes (type 2) will not arrive", version);
  err = esp_now_register_recv_cb(receive_cb);
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "ESP-NOW receive callback failed: %s", esp_err_to_name(err));
    esp_now_deinit();
    return;
  }
  this->espnow_started_ = true;
  this->cancel_interval("start");
  ESP_LOGI(TAG, "ESP-NOW v%" PRIu32 " listening on channel %u", version, (unsigned) ap.primary);
}

void LiveGateway::on_receive(const esp_now_recv_info_t *info, const uint8_t *data, int size) {
  const uint32_t head = this->head_.load(std::memory_order_relaxed);
  const uint32_t tail = this->tail_.load(std::memory_order_acquire);
  if (size < 0 || (size_t) size > SLOT_PAYLOAD || head - tail >= RING_RECORDS) {
    this->drops_.fetch_add(1, std::memory_order_relaxed);
    return;
  }
  Slot &slot = this->ring_[head % RING_RECORDS];
  // Stamped on arrival, on the same TSF line as the boards' frame grid.
  slot.rx_tsf = (uint64_t) esp_wifi_get_tsf_time(WIFI_IF_STA);
  std::memcpy(slot.mac, info->src_addr, 6);
  slot.rssi = info->rx_ctrl != nullptr ? (int8_t) info->rx_ctrl->rssi : 0;
  slot.len = (uint16_t) size;
  std::memcpy(slot.data, data, (size_t) size);
  this->head_.store(head + 1, std::memory_order_release);
  this->enable_loop_soon_any_context();
}

// Writes what is left of the current record; true once it is all out.
bool LiveGateway::flush_pending_() {
  while (this->out_pos_ < this->out_len_) {
    const int n = usb_serial_jtag_write_bytes(this->out_ + this->out_pos_, this->out_len_ - this->out_pos_, 0);
    if (n <= 0)
      return false;  // the host is not reading: the TX buffer is full
    this->out_pos_ += (size_t) n;
  }
  this->out_len_ = this->out_pos_ = 0;
  return true;
}

void LiveGateway::loop() {
  if (!this->usb_ready_)
    return;
  if (!this->flush_pending_())
    return;  // retried on the next loop, which stays enabled
  uint32_t tail = this->tail_.load(std::memory_order_relaxed);
  while (tail != this->head_.load(std::memory_order_acquire)) {
    const Slot &slot = this->ring_[tail % RING_RECORDS];
    this->out_len_ = usb_record::encode_record(this->out_, slot.rx_tsf, slot.mac, slot.rssi, slot.data, slot.len);
    this->out_pos_ = 0;
    for (auto &board : this->boards_) {
      if (std::memcmp(board.mac.data(), slot.mac, 6) == 0) {
        board.count++;
        board.rssi_sum += slot.rssi;
        break;
      }
    }
    // The slot is copied into out_: free it before writing, so the Wi-Fi task can refill it.
    this->tail_.store(++tail, std::memory_order_release);
    if (!this->flush_pending_())
      return;
  }
  this->disable_loop();  // the next packet enables it again
}

void LiveGateway::publish_diagnostics_() {
  const uint32_t now = millis();
  const float seconds = (now - this->last_publish_ms_) / 1000.0f;
  this->last_publish_ms_ = now;
  for (auto &board : this->boards_) {
    if (board.frames != nullptr)
      board.frames->publish_state(seconds > 0 ? board.count / seconds : 0.0f);
    if (board.rssi != nullptr)
      board.rssi->publish_state(board.count > 0 ? (float) board.rssi_sum / board.count : NAN);
    board.count = 0;
    board.rssi_sum = 0;
  }
  const uint32_t drops = this->drops_.load(std::memory_order_relaxed);
  if (this->drops_sensor_ != nullptr && drops != this->published_drops_) {
    this->published_drops_ = drops;
    this->drops_sensor_->publish_state(drops);
  }
  wifi_ap_record_t ap;
  const bool associated = esp_wifi_sta_get_ap_info(&ap) == ESP_OK;
  const int channel = associated ? ap.primary : 0;
  if (this->channel_sensor_ != nullptr && channel != this->published_channel_) {
    this->published_channel_ = channel;
    this->channel_sensor_->publish_state(associated ? (float) channel : NAN);
  }
  char bssid[18] = "";
  if (associated)
    std::snprintf(bssid, sizeof(bssid), "%02x:%02x:%02x:%02x:%02x:%02x", ap.bssid[0], ap.bssid[1], ap.bssid[2],
                  ap.bssid[3], ap.bssid[4], ap.bssid[5]);
  if (this->bssid_sensor_ != nullptr && std::strcmp(bssid, this->published_bssid_) != 0) {
    std::memcpy(this->published_bssid_, bssid, sizeof(bssid));
    this->bssid_sensor_->publish_state(bssid);
  }
}

void LiveGateway::dump_config() {
  ESP_LOGCONFIG(TAG, "Live gateway: ring %u records of up to %u bytes, %u boards", (unsigned) RING_RECORDS,
                (unsigned) SLOT_PAYLOAD, (unsigned) this->boards_.size());
  for (const auto &board : this->boards_) {
    const uint8_t *m = board.mac.data();
    ESP_LOGCONFIG(TAG, "  board %02x:%02x:%02x:%02x:%02x:%02x", m[0], m[1], m[2], m[3], m[4], m[5]);
  }
}

}  // namespace live_gateway
}  // namespace esphome
