#include "ble_hid_knob.h"
#include "esphome/core/hal.h"
#include "esphome/core/log.h"
#include <esp_gap_ble_api.h>
#include <algorithm>
#include <cstring>

namespace esphome::ble_hid_knob {

static const char *const TAG = "ble_hid_knob";
static const uint16_t HID_SERVICE = 0x1812;
static const uint16_t HID_REPORT = 0x2A4D;
static const uint16_t BATTERY_SERVICE = 0x180F;
static const uint16_t BATTERY_LEVEL = 0x2A19;

static bool known_usage(uint16_t u) {
  return u == 0x0000 || u == 0xE9 || u == 0xEA || u == 0xCD || u == 0xE2 || u == 0xB0 || u == 0xB1;
}

void BleHidKnob::setup() {
  if (this->connected_ != nullptr)
    this->connected_->publish_initial_state(false);
}

void BleHidKnob::dump_config() {
  ESP_LOGCONFIG(TAG, "BLE HID knob:");
  LOG_BINARY_SENSOR("  ", "Connected", this->connected_);
  LOG_SENSOR("  ", "Link interval", this->link_interval_);
  if (this->link_int_ != 0)
    ESP_LOGCONFIG(TAG, "  Link now: interval %.2f ms, latency %u", this->link_int_ * 1.25f, this->link_latency_);
}

void BleHidKnob::loop() {
  this->fire_(this->logic_.loop(millis()));
  this->check_link_();
}

// The link's current timing, read every 5 s while linked: it settles after the knob answers the
// update asked for in established_(), and the knob may change it later. Logged and published on
// change, so it is visible long after the connect (which happens seconds after a boot).
void BleHidKnob::check_link_() {
  uint32_t now = millis();
  if (!this->linked_ || now - this->last_link_check_ < 5000)
    return;
  this->last_link_check_ = now;
  esp_gap_conn_params_t p{};
  if (esp_ble_get_current_conn_params(this->parent()->get_remote_bda(), &p) != ESP_OK)
    return;
  if (p.interval == this->link_int_ && p.latency == this->link_latency_)
    return;
  this->link_int_ = p.interval;
  this->link_latency_ = p.latency;
  ESP_LOGI(TAG, "link now: interval %.2f ms, latency %u, timeout %u ms", p.interval * 1.25f, p.latency,
           p.timeout * 10u);
  if (this->link_interval_ != nullptr)
    this->link_interval_->publish_state(p.interval * 1.25f);
}

void BleHidKnob::sync(float volume, bool on) {
  ESP_LOGD(TAG, "sync volume=%.2f on=%d", volume, on);
  this->logic_.sync(volume, on, millis());
}

void BleHidKnob::forget() {
  ESP_LOGI(TAG, "forgetting the knob's bond");
  esp_ble_remove_bond_device(this->parent()->get_remote_bda());
  this->parent()->disconnect();
}

void BleHidKnob::fire_(const media_knob::Out &out) {
  switch (out.action) {
    case media_knob::Action::VOLUME: this->fire_("volume", out.level); break;
    case media_knob::Action::PLAY_PAUSE: this->fire_("play_pause", NAN); break;
    case media_knob::Action::POWER: this->fire_("power", NAN); break;
    case media_knob::Action::NONE: break;
  }
}

void BleHidKnob::fire_(const std::string &action, float level) {
  ESP_LOGD(TAG, "action %s level=%.2f", action.c_str(), level);
  for (auto *t : this->triggers_)
    t->trigger(action, level);
}

// Subscribed to every input report: the knob is ready. `hello` asks Home Assistant for a sync.
void BleHidKnob::established_() {
  this->node_state = espbt::ClientState::ESTABLISHED;
  this->linked_ = true;
  if (this->connected_ != nullptr)
    this->connected_->publish_state(true);
  // Ask for a short connection interval (7.5-15 ms): Bluedroid's default for a plain ble_client is
  // 30-50 ms, a wait every report pays. Slave latency 4 lets the knob skip events while idle; a
  // report still goes at the next event. The knob may refuse; it keeps its own then.
  esp_ble_conn_update_params_t p = {};
  memcpy(p.bda, this->parent()->get_remote_bda(), sizeof(esp_bd_addr_t));
  p.min_int = 6;
  p.max_int = 12;
  p.latency = 4;
  p.timeout = 400;
  esp_err_t err = esp_ble_gap_update_conn_params(&p);
  ESP_LOGI(TAG, "link: asked for interval 7.5-15 ms, latency 4 (%s)", err == ESP_OK ? "sent" : esp_err_to_name(err));
  this->fire_("hello", NAN);
}

void BleHidKnob::lost_() {
  this->pending_.clear();
  this->subscribed_.clear();
  this->logic_.disconnected();
  if (this->linked_)
    ESP_LOGI(TAG, "knob disconnected");
  this->linked_ = false;
  this->link_int_ = 0;
  this->link_latency_ = 0;
  if (this->connected_ != nullptr)
    this->connected_->publish_state(false);
}

void BleHidKnob::gattc_event_handler(esp_gattc_cb_event_t event, esp_gatt_if_t gattc_if,
                                     esp_ble_gattc_cb_param_t *param) {
  auto *client = this->parent();
  switch (event) {
    case ESP_GATTC_CONNECT_EVT:
      // The link's timing is the floor of the knob's latency: a report waits for the next
      // connection event. Logged to compare with the update asked for once subscribed.
      ESP_LOGI(TAG, "link: interval %.2f ms, latency %u, timeout %u ms",
               param->connect.conn_params.interval * 1.25f, param->connect.conn_params.latency,
               param->connect.conn_params.timeout * 10u);
      break;
    case ESP_GATTC_OPEN_EVT:
      // A HID device sends reports only over an encrypted link: bond (Just Works) on every open.
      if (param->open.status == ESP_GATT_OK)
        client->pair();
      break;
    case ESP_GATTC_DISCONNECT_EVT:
    case ESP_GATTC_CLOSE_EVT:
      this->lost_();
      break;
    case ESP_GATTC_SEARCH_CMPL_EVT: {
      this->pending_.clear();
      this->subscribed_.clear();
      if (auto *bat = client->get_service(BATTERY_SERVICE)) {
        if (!bat->parsed)
          bat->parse_characteristics();
        for (auto *chr : bat->characteristics)
          if (chr->uuid == espbt::ESPBTUUID::from_uint16(BATTERY_LEVEL))
            ESP_LOGI(TAG, "knob offers Battery Level (0x180F/0x2A19), handle 0x%x", chr->handle);
      }
      auto *svc = client->get_service(HID_SERVICE);
      if (svc == nullptr) {
        ESP_LOGW(TAG, "the device has no HID service (0x1812)");
        this->node_state = espbt::ClientState::ESTABLISHED;
        break;
      }
      if (!svc->parsed)
        svc->parse_characteristics();
      for (auto *chr : svc->characteristics) {
        if (chr->uuid == espbt::ESPBTUUID::from_uint16(HID_REPORT) &&
            (chr->properties & ESP_GATT_CHAR_PROP_BIT_NOTIFY)) {
          if (client->register_for_notify(chr->handle) == ESP_OK)
            this->pending_.push_back(chr->handle);
        }
      }
      if (this->pending_.empty()) {
        ESP_LOGW(TAG, "no HID input report to subscribe to");
        this->node_state = espbt::ClientState::ESTABLISHED;
      }
      break;
    }
    case ESP_GATTC_REG_FOR_NOTIFY_EVT: {
      if (this->pending_.empty())
        break;
      auto h = param->reg_for_notify.handle;
      this->pending_.erase(std::remove(this->pending_.begin(), this->pending_.end(), h), this->pending_.end());
      if (param->reg_for_notify.status == ESP_GATT_OK)
        this->subscribed_.push_back(h);
      else
        ESP_LOGW(TAG, "notify registration for report 0x%x failed, status %d", h, param->reg_for_notify.status);
      if (!this->pending_.empty())
        break;
      if (this->subscribed_.empty()) {
        // Nothing to listen to: free the parent's cache, but the knob is not usable, so no hello.
        ESP_LOGW(TAG, "no HID input report could be subscribed");
        this->node_state = espbt::ClientState::ESTABLISHED;
        break;
      }
      this->established_();
      break;
    }
    case ESP_GATTC_NOTIFY_EVT: {
      if (param->notify.conn_id != client->get_conn_id() || param->notify.value_len != 2 ||
          std::find(this->subscribed_.begin(), this->subscribed_.end(), param->notify.handle) == this->subscribed_.end())
        break;
      uint16_t usage = param->notify.value[0] | (param->notify.value[1] << 8);
      if (!known_usage(usage))
        ESP_LOGD(TAG, "usage 0x%04x ignored", usage);
      this->fire_(this->logic_.on_usage(usage, millis()));
      break;
    }
    default:
      break;
  }
}

}  // namespace esphome::ble_hid_knob
