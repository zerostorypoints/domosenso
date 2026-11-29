#include "knob_ui.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "esphome/components/api/api_server.h"
#ifdef USE_WIFI
#include "esphome/components/wifi/wifi_component.h"
#endif
#include "esphome/components/json/json_util.h"
#include "esphome/core/hal.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"

#include "palette.h"

namespace esphome::knob_ui {

static const char *const TAG = "knob";

static constexpr uint32_t SEND_INTERVAL_MS = 200;  // at most 5 sends a second, the last value trailing
// A push from Home Assistant that arrives this soon after a local change of the same view carries
// the state before the change: the local value is kept (the next push confirms it).
static constexpr uint32_t LOCAL_HOLD_MS = 1500;
static constexpr uint32_t RING_TIMEOUT_MS = 2000;
static constexpr uint32_t BATTERY_ARC_MS = 3000;
// A turn on a view whose values are not fresh waits this long for Home Assistant's push, then
// acts on the pushed value (a waking turn, or one right after entering a view).
static constexpr uint32_t PENDING_TURN_MS = 1000;
static constexpr int MAX_DIM_AFTER_S = 86400;
static constexpr int MAX_WIFI_OFF_AFTER_MIN = 1440;
// A wake whose reconnect has not reached Home Assistant after this long shows "Offline" and switches
// Wi-Fi off again; the next input tries again.
static constexpr uint32_t RECONNECT_MS = 60000;
// No values for the focused view this long after the focus: the focus goes again, once.
static constexpr uint32_t FOCUS_RETRY_MS = 3000;
// Still none this long after that: a warning, and the view's taps unblock (turns do not).
static constexpr uint32_t FOCUS_GIVE_UP_MS = 5000;
// The development duty mode (set_screen "duty:<n>") ends by itself after this long, so a forgotten
// sweep does not leave the screen at a raw duty with dimming off.
static constexpr uint32_t TEST_DUTY_MS = 60000;
// The system rail: 4.39-4.41 V measured on USB, 4.06 V on battery (a full cell is 4.2 V).
static constexpr float USB_ON_V = 4.25f;
static constexpr float USB_OFF_V = 4.22f;
// Inference: a linear map of the cell voltage under load; good enough for an arc of 12 LEDs.
static constexpr float CELL_EMPTY_V = 3.30f;
static constexpr float CELL_FULL_V = 4.15f;
static constexpr size_t RING_LEDS = 12;  // 13 driven, 12 fitted

// DRV2605 library effects. No haptic per detent: the knob has its own mechanical click.
static constexpr int HAPTIC_END = 1;     // Strong Click 100%: a turn reaches 0 or 100
static constexpr int HAPTIC_ACTION = 2;  // Strong Click 60%: a quick action runs

static const char *const HOME_ID = "_home";
// The Media mode's pseudo-area: Home Assistant resolves it to the area whose player plays, else the
// last one used, else the first (SPEC-058 amendment 15).
static const char *const MEDIA_ID = "_media";

// The menu's modes as the model's `modes` names them, in Mode's order, and their labels' keys.
static const char *const MODE_NAMES[MENU_ITEMS] = {"rooms", "climate", "media", "lights"};
static const char *const MODE_KEYS[MENU_ITEMS] = {"menu_rooms", "menu_climate", "menu_media", "menu_lights"};
static const char *const MODE_FALLBACKS[MENU_ITEMS] = {"Rooms", "Climate & air", "Media", "Lights"};
// Where each item sits, clockwise from 12 o'clock.
static const int MENU_X[MENU_ITEMS] = {0, 104, 0, -104};
static const int MENU_Y[MENU_ITEMS] = {-108, 0, 108, 0};

// --- helpers ------------------------------------------------------------------------------------

static std::string str_of(JsonVariantConst v) {
  const char *s = v.as<const char *>();
  return s != nullptr ? std::string(s) : std::string();
}

// The first MAX_LABEL code points of a UTF-8 string.
static std::string cut_label(const std::string &s) {
  size_t points = 0;
  for (size_t i = 0; i < s.size(); i++) {
    if ((static_cast<uint8_t>(s[i]) & 0xC0) != 0x80) {
      if (points == MAX_LABEL)
        return s.substr(0, i);
      points++;
    }
  }
  return s;
}

// The first `points` code points of a UTF-8 string, "…" ending a cut one.
static std::string cut_points(const std::string &s, size_t points) {
  size_t seen = 0;
  for (size_t i = 0; i < s.size(); i++) {
    if ((static_cast<uint8_t>(s[i]) & 0xC0) != 0x80) {
      if (seen == points)
        return s.substr(0, i) + "…";
      seen++;
    }
  }
  return s;
}
// What the source line (220 px, Inter 20) holds before " ▼": an inference from the font's widths.
static constexpr size_t SOURCE_POINTS = 16;

// The level's colour as the Ramka draws it (lib/climate-widgets.js THRESHOLD); grey without one.
static uint32_t level_color(const std::string &level) {
  return level == "good" ? C_GOOD : level == "fair" ? C_FAIR : level == "poor" ? C_POOR : C_GREY;
}

static int clamp_percent(int v) { return std::max(0, std::min(100, v)); }

// A JSON number, rounded: Home Assistant may send 34 or 34.0.
static bool number_of(JsonVariantConst v, int &out) {
  if (!v.is<float>())
    return false;
  const float f = v.as<float>();
  if (std::isnan(f))
    return false;
  out = (int) lroundf(f);
  return true;
}

static void set_text(lv_obj_t *label, const std::string &text) {
  const char *now = lv_label_get_text(label);
  if (now == nullptr || strcmp(now, text.c_str()) != 0)
    lv_label_set_text(label, text.c_str());
}

static void show(lv_obj_t *obj, bool visible) {
  if (visible)
    lv_obj_remove_flag(obj, LV_OBJ_FLAG_HIDDEN);
  else
    lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
}

static bool player_inactive(const std::string &state) {
  return state == "off" || state == "unavailable" || state == "unknown" || state.empty();
}

// --- life cycle ---------------------------------------------------------------------------------

void KnobUI::setup() {
#ifdef USE_OTA_STATE_LISTENER
  ota::get_global_ota_callback()->add_global_state_listener(this);  // no Wi-Fi off during an OTA
#endif
  // A new key with the mode added: the old record (area and view only) is not read as this one.
  this->last_pref_ = global_preferences->make_preference<LastView>(fnv1_hash("knob_last_view_2"));
  if (!this->last_pref_.load(&this->last_)) {
    memset(&this->last_, 0, sizeof(this->last_));
  }
  this->last_.area[sizeof(this->last_.area) - 1] = 0;
  this->last_.view[sizeof(this->last_.view) - 1] = 0;
  if (this->last_.mode >= MENU_ITEMS)
    this->last_.mode = 0;
  this->apply_backlight_();
}

void KnobUI::dump_config() {
  ESP_LOGCONFIG(TAG, "Knob UI (protocol v%d):", PROTOCOL_VERSION);
  ESP_LOGCONFIG(TAG, "  Model limit: %u bytes (warn above %u)", (unsigned) MAX_MODEL_BYTES,
                (unsigned) MODEL_WARN_BYTES);
  ESP_LOGCONFIG(TAG, "  Last view: %s '%s' '%s'", MODE_NAMES[this->last_.mode], this->last_.area, this->last_.view);
}

void KnobUI::loop() {
  if (!this->built_) {
    if (lv_display_get_default() == nullptr)
      return;
    this->build_();
  }
  const uint32_t now = millis();
  if (now - this->last_online_check_ms_ >= 500) {
    this->last_online_check_ms_ = now;
    this->check_online_();
  }
  this->check_battery_();
  this->check_wifi_();
  this->check_fresh_();
  this->send_(this->turn_, this->last_turn_send_ms_, false);
  this->send_(this->focus_, this->last_focus_send_ms_, false);
  if (this->test_duty_ >= 0 && now - this->test_duty_since_ms_ >= TEST_DUTY_MS) {
    ESP_LOGI(TAG, "backlight test duty ended after %u s", (unsigned) (TEST_DUTY_MS / 1000));
    this->end_test_duty_();
  }
  // Active -> dim at dim_after_s -> off at off_after_s (0: never), to save the battery. An off at
  // or before the dim time skips the dim. Any touch or turn, or set_screen on, leaves both.
  if (this->test_duty_ < 0 && this->screen_ != Screen::OFF) {
    const uint32_t idle = lv_display_get_inactive_time(nullptr);
    const bool off_first = this->off_after_s_ > 0 && this->off_after_s_ <= this->dim_after_s_;
    if (this->off_after_s_ > 0 && idle > this->off_after_s_ * 1000) {
      ESP_LOGD(TAG, "screen off after %u s without a touch or turn", (unsigned) this->off_after_s_);
      this->set_screen_(Screen::OFF);
    } else if (this->screen_ == Screen::ACTIVE && this->dim_after_s_ > 0 && !off_first &&
               idle > this->dim_after_s_ * 1000) {
      this->set_screen_(Screen::DIM);
    }
  }
}

void KnobUI::check_online_() {
  bool online = false;
#ifdef USE_API
  online = api::global_api_server != nullptr && api::global_api_server->is_connected_with_state_subscription();
#endif
  if (online)
    this->reconnecting_ = false;  // also when the API outlived a Wi-Fi off: connected is connected
  if (online == this->online_)
    return;
  this->online_ = online;
  this->last_online_check_ms_ = millis();
  ESP_LOGI(TAG, "%s", online ? "online" : "offline: nothing is sent or queued until Home Assistant is back");
  // Nothing stale on reconnect: pending sends are dropped, and the cached values are not fresh.
  this->turn_.active = false;
  this->focus_.active = false;
  this->pending_.active = false;
  this->last_local_key_.clear();  // a turn made before the drop no longer holds back the next push
  this->focus_area_.clear();
  this->focus_view_.clear();
  this->fresh_.clear();
  if (online && this->model_ok_)
    this->report_focus_(true);  // Home Assistant learns where the knob is and pushes its values
  if (online)
    this->reconnecting_ = false;
  this->render_();
}

// Wi-Fi off after wifi_off_after_min without a touch or turn (battery); any input turns it on.
void KnobUI::check_wifi_() {
#ifdef USE_WIFI
  auto *wifi = wifi::global_wifi_component;
  if (wifi == nullptr)
    return;
  const uint32_t now = millis();
  const uint32_t idle = lv_display_get_inactive_time(nullptr);
  if (this->wifi_off_) {
    // An input since Wi-Fi went off (LVGL's inactivity is shorter than the time since): on again.
    if (idle < now - this->wifi_change_ms_)
      this->wake_wifi_();
    return;
  }
  // An OTA in progress counts as connected: Wi-Fi never goes off under it.
  if (this->reconnecting_ && !this->online_ && !this->ota_active_ && now - this->wifi_change_ms_ > RECONNECT_MS) {
    ESP_LOGW(TAG, "Home Assistant not reached %u s after the wake: Wi-Fi off again, the next input retries",
             (unsigned) (RECONNECT_MS / 1000));
    this->reconnecting_ = false;
    this->wifi_off_ = true;
    this->wifi_change_ms_ = now;
    wifi->disable();
    this->render_();  // "Offline"
    return;
  }
  if (this->wifi_off_after_min_ > 0 && !this->ota_active_ && idle > this->wifi_off_after_min_ * 60000) {
    ESP_LOGI(TAG, "Wi-Fi off after %u min without a touch or turn; any input turns it on",
             (unsigned) this->wifi_off_after_min_);
    this->wifi_off_ = true;
    this->wifi_change_ms_ = now;
    wifi->disable();
  }
#endif
}

void KnobUI::wake_wifi_() {
#ifdef USE_WIFI
  if (!this->wifi_off_ || wifi::global_wifi_component == nullptr)
    return;
  ESP_LOGI(TAG, "Wi-Fi on: woken");
  this->wifi_off_ = false;
  this->reconnecting_ = true;
  this->wifi_change_ms_ = millis();
  wifi::global_wifi_component->enable();
  this->render_();
#endif
}

void KnobUI::check_battery_() {
  if (this->battery_ == nullptr || !this->battery_->has_state())
    return;
  const float v = this->battery_->state;
  if (std::isnan(v))
    return;
  if (!this->usb_known_) {
    this->usb_known_ = true;
    this->on_usb_ = v > USB_ON_V;
    return;
  }
  if (!this->on_usb_ && v > USB_ON_V) {
    this->on_usb_ = true;
  } else if (this->on_usb_ && v < USB_OFF_V) {
    this->on_usb_ = false;
    this->battery_arc_until_ms_ = millis() + BATTERY_ARC_MS;
  }
}

// --- protocol: down -----------------------------------------------------------------------------

void KnobUI::set_model(const std::string &json) {
  this->check_online_();  // Home Assistant calls this right after connecting, before the next check
  ESP_LOGI(TAG, "set_model: %u bytes", (unsigned) json.size());
  if (json.size() > MAX_MODEL_BYTES) {
    ESP_LOGE(TAG, "model of %u bytes refused (limit %u); the previous one stays", (unsigned) json.size(),
             (unsigned) MAX_MODEL_BYTES);
    return;
  }
  if (json.size() > MODEL_WARN_BYTES)
    ESP_LOGW(TAG, "model of %u bytes is near the limit of %u", (unsigned) json.size(), (unsigned) MAX_MODEL_BYTES);
  JsonDocument doc = json::parse_json(json);
  JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) {
    ESP_LOGE(TAG, "model is not a JSON object; the previous one stays");
    return;
  }
  this->version_seen_ = root["v"] | 0;
  if (this->version_seen_ != PROTOCOL_VERSION) {
    ESP_LOGE(TAG, "model of protocol v%d, this firmware speaks v%d: update the integration", this->version_seen_,
             PROTOCOL_VERSION);
    this->model_ok_ = false;
    this->render_();
    return;
  }
  const Mode keep_mode = this->mode_;
  const std::string keep_area = this->area_();
  const std::string keep_view = this->mode_ != Mode::ROOMS || this->level_ == Level::ROOM ? this->view_name_() : "";
  const Overlay keep_overlay = this->overlay_;

  this->strings_.clear();
  for (JsonPairConst kv : root["strings"].as<JsonObjectConst>())
    this->strings_[kv.key().c_str()] = cut_label(str_of(kv.value()));
  this->carousel_.clear();
  for (JsonObjectConst e : root["carousel"].as<JsonArrayConst>()) {
    if (this->carousel_.size() >= MAX_CAROUSEL)
      break;
    Entry entry{str_of(e["id"]), cut_label(str_of(e["label"])), {}};
    if (entry.id.empty())
      continue;
    for (JsonVariantConst v : e["views"].as<JsonArrayConst>()) {
      const std::string view = str_of(v);
      if (view == "media" || view == "light" || view == "climate")  // the views this firmware draws
        entry.views.push_back(view);
    }
    this->carousel_.push_back(std::move(entry));
  }
  this->media_entity_.clear();
  this->sources_.clear();
  for (JsonPairConst kv : root["media"].as<JsonObjectConst>()) {
    this->media_entity_[kv.key().c_str()] = str_of(kv.value()["entity"]);
    auto &list = this->sources_[kv.key().c_str()];
    for (JsonVariantConst s : kv.value()["sources"].as<JsonArrayConst>())
      if (list.size() < MAX_SOURCES)
        list.push_back(str_of(s));  // whole: sent back in "source:<name>"; cut for display only
  }
  this->scenes_.clear();
  for (JsonPairConst kv : root["light"].as<JsonObjectConst>()) {
    auto &list = this->scenes_[kv.key().c_str()];
    for (JsonObjectConst s : kv.value()["scenes"].as<JsonArrayConst>())
      if (list.size() < MAX_SCENES)
        list.push_back(Scene{str_of(s["id"]), cut_label(str_of(s["label"]))});
  }
  this->actions_.clear();
  for (JsonPairConst kv : root["actions"].as<JsonObjectConst>()) {
    auto &list = this->actions_[kv.key().c_str()];
    for (JsonObjectConst a : kv.value().as<JsonArrayConst>())
      if (list.size() < MAX_ACTIONS && !str_of(a["id"]).empty())
        list.push_back(Action{str_of(a["id"]), cut_label(str_of(a["label"])), a["confirm"] | false});
  }
  // Step 2 (amendment 15): the menu's modes and what the lens and the Lights mode go through. An
  // integration without these keys offers only Rooms; unknown modes are ignored.
  this->modes_.clear();
  this->modes_known_ = root["modes"].is<JsonArrayConst>();
  for (JsonVariantConst m : root["modes"].as<JsonArrayConst>())
    this->modes_.insert(str_of(m));
  this->climate_rooms_.clear();
  for (JsonObjectConst r : root["climate_rooms"].as<JsonArrayConst>()) {
    if (this->climate_rooms_.size() >= MAX_CLIMATE_ROOMS)
      break;
    ClimateRoom room{str_of(r["id"]), cut_label(str_of(r["label"])), r["outside"] | false};
    if (!room.id.empty())
      this->climate_rooms_.push_back(std::move(room));
  }
  this->light_rooms_.clear();
  for (JsonVariantConst r : root["light_rooms"].as<JsonArrayConst>()) {
    const std::string id = str_of(r);
    // Only a room the model gives a light: the Lights mode turns model.light[<id>].
    if (this->light_rooms_.size() < MAX_LIGHT_ROOMS && !id.empty() && this->scenes_.count(id))
      this->light_rooms_.push_back(id);
  }
  ESP_LOGI(TAG, "model v%d: %u carousel entries, %u climate rooms, %u light rooms, modes %s, lang %s",
           this->version_seen_, (unsigned) this->carousel_.size(), (unsigned) this->climate_rooms_.size(),
           (unsigned) this->light_rooms_.size(), this->modes_known_ ? "sent" : "absent (Rooms only)",
           str_of(root["lang"]).c_str());

  this->model_ok_ = !this->carousel_.empty();
  this->overlay_ = Overlay::NONE;
  if (!this->started_ && this->model_ok_) {
    this->started_ = true;  // the first model since boot: the start view
    this->apply_start_view_(true);
  } else {
    this->restore_(keep_mode, keep_area, keep_view);  // the same place, if the new model still has it
    const bool same = this->area_() == keep_area && this->view_name_() == keep_view;
    if ((keep_overlay == Overlay::SOURCES || keep_overlay == Overlay::SCENES) && same) {
      // An open wheel stays open on its new list (the active amplifier may have changed), the
      // pick on the same entry when it is still there.
      this->overlay_ = keep_overlay;
      if (!this->load_wheel_(true))
        this->overlay_ = Overlay::NONE;
    } else if (keep_overlay == Overlay::MENU) {
      this->open_menu_(true);  // the items' state follows the new model
    }
  }
  this->focus_area_.clear();  // a new model: Home Assistant gets the focus again, and pushes its values
  this->after_move_();
}

void KnobUI::set_values(const std::string &json) {
  JsonDocument doc = json::parse_json(json);
  JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) {
    ESP_LOGW(TAG, "values are not a JSON object");
    return;
  }
  const std::string area = str_of(root["area"]);
  const std::string view = str_of(root["view"]);
  const uint32_t now = millis();
  // The local value wins over a push that may predate it (see LOCAL_HOLD_MS).
  const bool hold = this->last_local_key_ == area + "/" + view && now - this->last_local_ms_ < LOCAL_HOLD_MS;
  JsonObjectConst media = root["media"].as<JsonObjectConst>();
  if (!media.isNull()) {
    MediaValues &m = this->media_[area];
    m.known = true;
    m.state = str_of(media["state"]);
    m.title = str_of(media["title"]);
    m.artist = str_of(media["artist"]);
    m.source = str_of(media["source"]);
    if (!hold)
    {
      int volume;
      m.volume = number_of(media["volume"], volume) ? clamp_percent(volume) : -1;
    }
    if (area == MEDIA_ID) {
      // The area `_media` stands for: its sources are the input wheel's list.
      this->media_area_ = str_of(media["area"]);
      this->media_label_ = cut_label(str_of(media["area_label"]));
    }
  }
  JsonObjectConst climate = root["climate"].as<JsonObjectConst>();
  if (!climate.isNull()) {
    ClimateValues &c = this->climate_[area];
    c.known = true;
    c.readings.clear();
    c.level.clear();
    c.air_level.clear();
    c.levels.clear();
    for (JsonPairConst kv : climate) {
      const std::string key = kv.key().c_str();
      if (key == "level") {
        c.level = str_of(kv.value());  // null: no level
        continue;
      }
      if (key == "air_level") {
        c.air_level = str_of(kv.value());  // the air readings only; null or absent: no verdict
        continue;
      }
      if (key == "levels") {
        // Optional, per reading ({"co2": "good", ...}): each air row's dot; else the room's level.
        c.levels.clear();
        for (JsonPairConst lv : kv.value().as<JsonObjectConst>())
          c.levels[lv.key().c_str()] = str_of(lv.value());
        continue;
      }
      static const char *const READINGS[] = {"temp", "humidity", "score", "co2", "pm2_5", "voc", "nox"};
      if (std::find_if(std::begin(READINGS), std::end(READINGS), [&](const char *r) { return key == r; }) ==
          std::end(READINGS))
        continue;  // a reading this firmware does not draw
      c.readings.push_back(Reading{key, kv.value().is<float>() ? kv.value().as<float>() : NAN});
    }
  }
  JsonObjectConst light = root["light"].as<JsonObjectConst>();
  if (!light.isNull()) {
    LightValues &l = this->light_[area];
    l.known = true;
    l.scene = str_of(light["scene"]);
    if (!hold) {
      int brightness = 0;
      l.on = light["on"] | false;
      l.brightness = l.on && number_of(light["brightness"], brightness) ? clamp_percent(brightness) : 0;
    }
  }
  JsonObjectConst sum = root["summary"].as<JsonObjectConst>();
  if (!sum.isNull()) {
    Summary &u = this->summary_[area];
    u = Summary{};
    u.known = true;
    if (sum["temp"].is<float>())
      u.temp = sum["temp"].as<float>();
    if (sum["humidity"].is<float>())
      u.humidity = sum["humidity"].as<float>();
    u.level = str_of(sum["level"]);
    u.air_level = str_of(sum["air_level"]);
    JsonObjectConst sm = sum["media"].as<JsonObjectConst>();
    if (!sm.isNull()) {
      u.has_media = true;
      u.media_state = str_of(sm["state"]);
      u.media_title = str_of(sm["title"]);
    }
    JsonObjectConst sl = sum["light"].as<JsonObjectConst>();
    if (!sl.isNull()) {
      int b;
      u.has_light = true;
      u.light_on = sl["on"] | false;
      u.brightness = number_of(sl["brightness"], b) ? clamp_percent(b) : -1;
    }
  }
  JsonObjectConst ov = root["overview"].as<JsonObjectConst>();
  if (!ov.isNull()) {
    char buf[48];
    this->ov_temp_.clear();
    if (ov["temp"].is<float>()) {
      snprintf(buf, sizeof(buf), "%.1f°", ov["temp"].as<float>());
      this->ov_temp_ = buf;
    }
    std::string air;
    if (ov["co2"].is<float>()) {
      snprintf(buf, sizeof(buf), "CO₂ %.0f", ov["co2"].as<float>());
      air = buf;
    }
    if (ov["aq"].is<float>()) {
      snprintf(buf, sizeof(buf), "AQ %.0f", ov["aq"].as<float>());
      air += (air.empty() ? "" : " · ") + std::string(buf);
    }
    this->ov_air_ = air;
    // Only while a player plays or is paused: "<player> · <title or state>", `player` being the
    // room's label and `title` the track; idle, off, standby or unavailable: no line (the rows
    // below move up). An older integration sends only `playing`, "<name> · <state>" untranslated.
    const std::string player = str_of(ov["player"]);
    const std::string player_state = str_of(ov["player_state"]);
    const std::string title = str_of(ov["title"]);
    if (player.empty() || player_state.empty()) {
      this->ov_playing_ = cut_label(str_of(ov["playing"]));
    } else if (player_state == "playing" || player_state == "paused") {
      // Cut to what the 230 px line holds, so the ellipsis is ours (an inference from Inter 20).
      this->ov_playing_ = cut_points(player + " · " + (title.empty() ? this->state_text_(player_state) : title), 22);
    } else {
      this->ov_playing_.clear();
    }
  }
  const std::string key = area + "/" + view;
  this->fresh_.insert(key);
  ESP_LOGD(TAG, "values for %s%s: %.*s", key.c_str(), hold ? " (local value held)" : "",
           (int) std::min<size_t>(json.size(), 240), json.c_str());
  if (this->pending_.active && this->pending_.key == key) {
    const int delta = this->pending_.delta;
    const bool in_time = now - this->pending_.since_ms < PENDING_TURN_MS;
    this->pending_.active = false;
    if (in_time && key == this->area_() + "/" + this->view_name_()) {
      ESP_LOGD(TAG, "applying %d waiting detent(s) on %s", delta, key.c_str());
      this->turn_value_(delta);
    }
  }
  if ((this->overlay_ == Overlay::SOURCES || this->overlay_ == Overlay::SCENES) &&
      key == this->area_() + "/" + this->view_name_() && !this->load_wheel_(true))
    this->overlay_ = Overlay::NONE;  // the ✓ (and in Media mode the list) follow the push
  this->render_();  // also when turn_value_ ignored the detents (no volume, player off)
}

void KnobUI::set_settings(const std::string &json) {
  JsonDocument doc = json::parse_json(json);
  JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) {
    ESP_LOGW(TAG, "settings are not a JSON object");
    return;
  }
  if ((root["v"] | 0) != PROTOCOL_VERSION)
    ESP_LOGW(TAG, "settings of protocol v%d, this firmware speaks v%d", root["v"] | 0, PROTOCOL_VERSION);
  int n;
  if (number_of(root["dim_after_s"], n))
    this->dim_after_s_ = std::max(0, std::min(MAX_DIM_AFTER_S, n));
  if (number_of(root["off_after_s"], n))
    this->off_after_s_ = std::max(0, std::min(MAX_DIM_AFTER_S, n));
  if (number_of(root["wifi_off_after_min"], n))
    this->wifi_off_after_min_ = std::max(0, std::min(MAX_WIFI_OFF_AFTER_MIN, n));
  if (number_of(root["dim_level"], n))
    this->dim_level_ = clamp_percent(n);
  if (number_of(root["active_level"], n))
    this->active_level_ = std::max(1, clamp_percent(n));
  if (number_of(root["volume_step"], n))
    this->volume_step_ = std::max(1, std::min(20, n));
  if (number_of(root["brightness_step"], n))
    this->brightness_step_ = std::max(1, std::min(25, n));
  const std::string start = str_of(root["start_view"]);
  if (!start.empty())
    this->start_view_ = start;
  ESP_LOGI(TAG, "settings: dim after %u s to %d%%, off after %u s, Wi-Fi off after %u min, active %d%%, start %s, "
           "steps %d/%d", (unsigned) this->dim_after_s_, this->dim_level_, (unsigned) this->off_after_s_,
           (unsigned) this->wifi_off_after_min_, this->active_level_, this->start_view_.c_str(), this->volume_step_,
           this->brightness_step_);
  // The first settings after boot decide a fixed start view (the model came first, with "last").
  if (!this->settings_seen_ && this->model_ok_ && this->start_view_ != "last")
    this->apply_start_view_(true);
  this->settings_seen_ = true;
  this->apply_backlight_();
}

void KnobUI::set_screen(const std::string &mode) {
  ESP_LOGI(TAG, "set_screen: %s", mode.c_str());
  if (mode == "on") {
    lv_display_trigger_activity(nullptr);
    this->end_test_duty_();  // also when the screen is already active
    this->set_screen_(Screen::ACTIVE);
  } else if (mode == "dim") {
    this->set_screen_(Screen::DIM);
  } else if (mode == "off") {
    this->set_screen_(Screen::OFF);
  } else if (mode.rfind("duty:", 0) == 0) {
    // Development: a raw backlight duty in per mille, held until the next input or set_screen, at
    // most TEST_DUTY_MS.
    // For finding the lowest visible duty (README, "Measured"); the integration never sends it.
    char *end = nullptr;
    const long raw = strtol(mode.c_str() + 5, &end, 10);
    if (end == mode.c_str() + 5 || *end != '\0') {
      ESP_LOGW(TAG, "screen mode '%s' ignored: duty:<per mille 0-1000>", mode.c_str());
      return;
    }
    const int permille = (int) std::max(0L, std::min(1000L, raw));
    lv_display_trigger_activity(nullptr);
    this->set_screen_(Screen::ACTIVE);
    this->test_duty_ = permille;
    this->test_duty_since_ms_ = millis();
    this->apply_backlight_();
  } else {
    ESP_LOGW(TAG, "screen mode '%s' unknown (on, dim, off)", mode.c_str());
  }
}

// --- protocol: up -------------------------------------------------------------------------------

void KnobUI::emit_(const std::string &area, const std::string &view, const std::string &kind,
                   const std::string &target, int value) {
  this->check_online_();
  if (!this->online_)
    return;  // offline: nothing sent, nothing queued
  ESP_LOGD(TAG, "event %s %s/%s target=%s value=%d", kind.c_str(), area.c_str(), view.c_str(), target.c_str(), value);
  this->input_callback_.call(area, view, kind, target, value);
}

void KnobUI::send_(Pending &slot, uint32_t &last_ms, bool force) {
  if (!slot.active)
    return;
  this->check_online_();
  if (!slot.active)
    return;  // dropped by going offline
  if (!this->online_) {
    slot.active = false;
    return;
  }
  const uint32_t now = millis();
  if (!force && now - last_ms < SEND_INTERVAL_MS)
    return;  // the loop sends it when the interval is over, with the latest value
  slot.active = false;
  last_ms = now;
  this->emit_(slot.area, slot.view, slot.kind, "", slot.value);
}

void KnobUI::report_focus_(bool now) {
  const std::string area = this->area_();
  const std::string view = this->view_name_();
  if (area == this->focus_area_ && view == this->focus_view_)
    return;
  this->focus_area_ = area;
  this->focus_view_ = view;
  this->focus_ms_ = millis();
  this->focus_retry_ = 0;
  this->unblocked_key_.clear();
  // Values cached from an earlier visit may be stale: the next turn waits for this focus's push.
  this->fresh_.clear();
  // Detents waiting for this same view (a new model re-reports the focus) keep waiting.
  if (this->pending_.key != area + "/" + view)
    this->pending_.active = false;
  this->focus_.active = true;
  this->focus_.area = area;
  this->focus_.view = view;
  this->focus_.kind = "focus";
  this->focus_.value = 0;
  this->send_(this->focus_, this->last_focus_send_ms_, now);
}

// --- navigation ---------------------------------------------------------------------------------

const Entry *KnobUI::entry_ptr_() const {
  return this->entry_ < this->carousel_.size() ? &this->carousel_[this->entry_] : nullptr;
}

std::string KnobUI::area_() const {
  switch (this->mode_) {
    case Mode::CLIMATE:
      if (this->climate_idx_ < this->climate_rooms_.size())
        return this->climate_rooms_[this->climate_idx_].id;
      break;
    case Mode::MEDIA:
      return MEDIA_ID;
    case Mode::LIGHTS:
      if (this->light_idx_ < this->light_rooms_.size())
        return this->light_rooms_[this->light_idx_];
      break;
    case Mode::ROOMS:
      break;
  }
  const Entry *e = this->entry_ptr_();
  return e != nullptr ? e->id : std::string(HOME_ID);
}

std::string KnobUI::view_name_() const {
  switch (this->mode_) {
    case Mode::CLIMATE:
      return "climate";
    case Mode::MEDIA:
      return "media";
    case Mode::LIGHTS:
      return "light";
    case Mode::ROOMS:
      break;
  }
  const Entry *e = this->entry_ptr_();
  if (e == nullptr || e->id == HOME_ID)
    return "overview";
  if (this->level_ == Level::CAROUSEL || this->view_ >= e->views.size())
    return "carousel";
  return e->views[this->view_];
}

std::string KnobUI::str_(const char *key, const char *fallback) const {
  auto it = this->strings_.find(key);
  return it != this->strings_.end() && !it->second.empty() ? it->second : std::string(fallback);
}

std::string KnobUI::state_text_(const std::string &state) const {
  static const char *const KNOWN[] = {"playing", "paused", "idle",    "off",
                                      "on",      "standby", "buffering", "unavailable"};
  for (const char *k : KNOWN)
    if (state == k)
      return this->str_(k, k);
  return state;
}

std::string KnobUI::label_of_(const std::string &area) const {
  if (area == MEDIA_ID)
    return !this->media_label_.empty() ? this->media_label_ : this->str_("menu_media", "Media");
  for (const auto &e : this->carousel_)
    if (e.id == area)
      return e.label;
  for (const auto &r : this->climate_rooms_)
    if (r.id == area)
      return r.label;
  return area;
}

std::string KnobUI::sources_area_(const std::string &area) const {
  return area == MEDIA_ID ? this->media_area_ : area;
}

// A mode has something to show: the lens its rooms, Media a player, Lights its rooms.
bool KnobUI::mode_has_(Mode mode) const {
  switch (mode) {
    case Mode::ROOMS:
      return !this->carousel_.empty();
    case Mode::CLIMATE:
      return !this->climate_rooms_.empty();
    case Mode::MEDIA:
      return !this->media_entity_.empty();
    case Mode::LIGHTS:
      return !this->light_rooms_.empty();
  }
  return false;
}

// A menu item can be chosen: the model lists its mode and it has something in it (Review Focus 1:
// never an empty screen). Without `modes` (an integration before step 2) only Rooms: such an
// integration does not resolve `_media`.
bool KnobUI::mode_enabled_(Mode mode) const {
  if (!this->mode_has_(mode))
    return false;
  if (!this->modes_known_)
    return mode == Mode::ROOMS;
  return this->modes_.count(MODE_NAMES[(int) mode]) > 0;
}

void KnobUI::go_to_(const std::string &area, const std::string &view) {
  this->overlay_ = Overlay::NONE;
  this->mode_ = Mode::ROOMS;
  this->level_ = Level::CAROUSEL;
  this->entry_ = 0;
  this->view_ = 0;
  for (size_t i = 0; i < this->carousel_.size(); i++) {
    if (this->carousel_[i].id != area)
      continue;
    this->entry_ = i;
    const auto &views = this->carousel_[i].views;
    auto it = std::find(views.begin(), views.end(), view);
    if (area != HOME_ID && it != views.end()) {
      this->level_ = Level::ROOM;
      this->view_ = it - views.begin();
    }
    return;
  }
}

// The place in a mode; a mode that is gone or empty falls back to the carousel at `area`.
void KnobUI::restore_(Mode mode, const std::string &area, const std::string &view) {
  // A shorter carousel in a new model: the Rooms position stays inside it, for a later return.
  if (this->entry_ >= this->carousel_.size()) {
    this->entry_ = 0;
    this->view_ = 0;
  }
  if (const Entry *e = this->entry_ptr_(); e != nullptr && this->view_ >= e->views.size())
    this->view_ = 0;
  if (mode == Mode::ROOMS || !this->mode_enabled_(mode)) {
    this->go_to_(mode == Mode::ROOMS ? area : HOME_ID, view);
    return;
  }
  this->overlay_ = Overlay::NONE;
  this->mode_ = mode;
  if (mode == Mode::CLIMATE) {
    this->climate_idx_ = 0;
    for (size_t i = 0; i < this->climate_rooms_.size(); i++)
      if (this->climate_rooms_[i].id == area)
        this->climate_idx_ = i;
  } else if (mode == Mode::LIGHTS) {
    this->light_idx_ = 0;
    for (size_t i = 0; i < this->light_rooms_.size(); i++)
      if (this->light_rooms_[i] == area)
        this->light_idx_ = i;
  }
}

void KnobUI::apply_start_view_(bool boot) {
  const std::string &start = this->start_view_;
  if (start == "last") {
    if (boot)
      this->restore_((Mode) this->last_.mode, this->last_.area, this->last_.view);
  } else if (start == HOME_ID || start == "mode:rooms") {
    this->go_to_(HOME_ID, "");
  } else if (start.rfind("mode:", 0) == 0) {
    // A mode's first screen; a mode that is empty or unknown opens the overview.
    Mode mode = Mode::ROOMS;
    for (size_t i = 1; i < MENU_ITEMS; i++)
      if (start == std::string("mode:") + MODE_NAMES[i])
        mode = (Mode) i;
    if (mode == Mode::ROOMS)
      ESP_LOGW(TAG, "start view '%s' is not a mode this firmware knows", start.c_str());
    this->restore_(mode, "", "");
  } else {
    const size_t slash = start.find('/');
    if (slash == std::string::npos) {
      ESP_LOGW(TAG, "start view '%s' is not last, _home, mode:<mode> or <area>/<view>", start.c_str());
      return;
    }
    this->go_to_(start.substr(0, slash), start.substr(slash + 1));
  }
  this->after_move_();
}

void KnobUI::after_move_() {
  this->confirm_pending_ = false;
  this->remember_();
  // A trailing turn of the view just left goes now, with its own area and view.
  if (this->turn_.active && (this->turn_.area != this->area_() || this->turn_.view != this->view_name_()))
    this->send_(this->turn_, this->last_turn_send_ms_, true);
  this->report_focus_(false);
  this->render_();
}

void KnobUI::remember_() {
  if (!this->model_ok_)
    return;
  const std::string area = this->area_();
  const std::string view = this->mode_ != Mode::ROOMS || this->level_ == Level::ROOM ? this->view_name_() : "";
  const uint8_t mode = (uint8_t) this->mode_;
  if (area == this->last_.area && view == this->last_.view && mode == this->last_.mode)
    return;
  memset(&this->last_, 0, sizeof(this->last_));
  strncpy(this->last_.area, area.c_str(), sizeof(this->last_.area) - 1);
  strncpy(this->last_.view, view.c_str(), sizeof(this->last_.view) - 1);
  this->last_.mode = mode;
  this->last_pref_.save(&this->last_);  // written to flash with ESPHome's flash_write_interval
}

// --- input --------------------------------------------------------------------------------------

void KnobUI::step(int delta) {
  this->wake_wifi_();  // first: a turn made now is kept for the reconnect
  this->end_test_duty_();
  if (this->built_)
    lv_display_trigger_activity(nullptr);
  if (this->screen_ != Screen::ACTIVE)
    this->wake_(true);  // a turn wakes and acts at once
  if (!this->model_ok_)
    return;
  switch (this->overlay_) {
    case Overlay::ACTIONS: {
      const int n = this->radial_.size();
      if (n > 0)
        this->pick_ = ((this->pick_ + delta) % n + n) % n;
      this->confirm_pending_ = false;
      this->render_();
      return;
    }
    case Overlay::SOURCES:
    case Overlay::SCENES:
      this->wheel_.step(delta);
      this->render_();
      return;
    case Overlay::MENU: {
      // The next item that can be chosen, either way round; greyed ones are passed over.
      if (this->menu_pick_ < 0)
        return;
      const int dir = delta > 0 ? 1 : -1;
      for (int moves = std::abs(delta); moves > 0; moves--) {
        for (int i = 1; i <= (int) MENU_ITEMS; i++) {
          const int next = ((this->menu_pick_ + dir * i) % (int) MENU_ITEMS + (int) MENU_ITEMS) % (int) MENU_ITEMS;
          if (this->mode_enabled_((Mode) next)) {
            this->menu_pick_ = next;
            break;
          }
        }
      }
      this->render_();
      return;
    }
    case Overlay::NONE:
      break;
  }
  if (this->mode_ == Mode::CLIMATE) {
    this->move_lens_(delta);  // a view that shows: turning moves to the next room
    return;
  }
  if (this->mode_ == Mode::MEDIA || this->mode_ == Mode::LIGHTS) {
    this->turn_value_(delta);
    return;
  }
  if (this->level_ == Level::ROOM && this->view_name_() == "climate") {
    this->move_room_climate_(delta);
    return;
  }
  if (this->level_ == Level::CAROUSEL) {
    const int n = this->carousel_.size();
    const int next = std::max(0, std::min(n - 1, (int) this->entry_ + delta));
    if (next != (int) this->entry_) {
      this->entry_ = next;
      this->after_move_();
    }
    return;
  }
  this->turn_value_(delta);
}

void KnobUI::turn_value_(int delta) {
  const std::string area = this->area_();
  const std::string view = this->view_name_();
  const std::string key = area + "/" + view;
  this->check_online_();  // online_ is polled every 500 ms: a silent drop is seen here at once
  // Not connected (offline, or Wi-Fi coming back after a wake): controls are blocked, the value
  // does not move and nothing is kept (SPEC-058 amendment 18, the owner's rule).
  if (!this->online_) {
    ESP_LOGD(TAG, "turn on %s ignored: not connected", key.c_str());
    return;
  }
  // Online, a turn acts on Home Assistant's current value: until this view's push arrives, the
  // detents wait (PENDING_TURN_MS).
  if (this->fresh_.count(key) == 0) {
    if (!this->pending_.active || this->pending_.key != key) {
      this->pending_.active = true;
      this->pending_.key = key;
      this->pending_.delta = 0;
    }
    this->pending_.since_ms = millis();  // from the last detent: a long turn keeps them all
    this->pending_.delta += delta;
    ESP_LOGD(TAG, "turn on %s waits for its values (%d detent(s))", key.c_str(), this->pending_.delta);
    return;
  }

  int old_value, new_value;
  if (view == "media") {
    MediaValues &m = this->media_[area];
    // Unknown volume: no blind jump from 0. Off or unavailable: the arc is grey, a turn does nothing.
    if (!m.known || m.volume < 0 || player_inactive(m.state)) {
      ESP_LOGD(TAG, "turn on %s/media ignored: %s", area.c_str(),
               !m.known ? "no values yet" : m.volume < 0 ? "volume unknown" : "player off or unavailable");
      return;
    }
    old_value = m.volume;
    new_value = clamp_percent(old_value + delta * this->volume_step_);
    m.volume = new_value;
  } else if (view == "light") {
    LightValues &l = this->light_[area];
    if (!l.known) {
      ESP_LOGD(TAG, "turn on %s/light ignored: no values yet", area.c_str());
      return;
    }
    old_value = l.brightness;
    new_value = clamp_percent(old_value + delta * this->brightness_step_);
    l.brightness = new_value;
    l.on = new_value > 0;
  } else {
    return;
  }
  const uint32_t now = millis();
  this->ring_value_ = new_value;
  this->ring_until_ms_ = now + RING_TIMEOUT_MS;
  if (new_value == old_value) {
    this->render_();
    return;  // against the end: nothing new to send
  }
  if (new_value == 0 || new_value == 100)
    this->haptic_(HAPTIC_END);
  this->last_local_ms_ = now;
  this->last_local_key_ = area + "/" + view;
  this->turn_.active = true;
  this->turn_.area = area;
  this->turn_.view = view;
  this->turn_.kind = "turn";
  this->turn_.value = new_value;
  this->send_(this->turn_, this->last_turn_send_ms_, false);
  this->render_();
}

// The Climate & air lens: the next or previous room, stopping at the ends as the carousel does.
void KnobUI::move_lens_(int delta) {
  const int n = this->climate_rooms_.size();
  const int next = std::max(0, std::min(n - 1, (int) this->climate_idx_ + delta));
  if (n > 0 && next != (int) this->climate_idx_) {
    this->climate_idx_ = next;
    this->after_move_();
  }
}

// A room's Climate & air view in Rooms shows: turning moves to the next room that has one, in the
// carousel's order, staying on Climate & air.
void KnobUI::move_room_climate_(int delta) {
  int at = this->entry_;
  const int dir = delta > 0 ? 1 : -1;
  for (int moves = std::abs(delta); moves > 0; moves--) {
    for (int i = at + dir; i >= 0 && i < (int) this->carousel_.size(); i += dir) {
      const auto &views = this->carousel_[i].views;
      if (std::find(views.begin(), views.end(), "climate") != views.end()) {
        at = i;
        break;
      }
    }
  }
  if (at == (int) this->entry_)
    return;
  this->entry_ = at;
  const auto &views = this->carousel_[at].views;
  this->view_ = std::find(views.begin(), views.end(), "climate") - views.begin();
  this->after_move_();
}

void KnobUI::on_gesture_(lv_dir_t dir) {
  lv_indev_wait_release(lv_indev_active());  // no tap at the end of a swipe
  ESP_LOGD(TAG, "swipe %s on %s/%s, overlay %d", dir == LV_DIR_TOP ? "up" : dir == LV_DIR_BOTTOM ? "down"
                : dir == LV_DIR_LEFT ? "left" : "right", this->area_().c_str(), this->view_name_().c_str(),
           (int) this->overlay_);
  if (!this->model_ok_ || this->screen_ != Screen::ACTIVE)
    return;
  if (dir == LV_DIR_TOP) {
    if (this->overlay_ == Overlay::NONE)
      this->open_radial_();
    return;
  }
  if (dir == LV_DIR_BOTTOM) {
    if (this->overlay_ != Overlay::NONE) {
      this->overlay_ = Overlay::NONE;  // the menu, a wheel or the quick actions close
      this->confirm_pending_ = false;
      this->render_();
    } else if (this->mode_ == Mode::ROOMS && this->level_ == Level::ROOM) {
      this->level_ = Level::CAROUSEL;
      this->after_move_();
    } else {
      this->open_menu_(false);  // back from a mode's top level, or from the carousel: the menu
    }
    return;
  }
  if (this->overlay_ != Overlay::NONE)
    return;
  const int delta = dir == LV_DIR_LEFT ? 1 : dir == LV_DIR_RIGHT ? -1 : 0;
  if (delta == 0)
    return;
  if (this->mode_ == Mode::LIGHTS) {
    // Turning sets the brightness here, so the room changes by swipe.
    const int n = this->light_rooms_.size();
    const int next = std::max(0, std::min(n - 1, (int) this->light_idx_ + delta));
    if (n > 0 && next != (int) this->light_idx_) {
      this->light_idx_ = next;
      this->after_move_();
    }
    return;
  }
  if (this->mode_ != Mode::ROOMS)
    return;  // Climate & air moves by turning, Media has one screen
  if (this->level_ == Level::ROOM) {
    const int n = this->entry_ptr_() != nullptr ? this->entry_ptr_()->views.size() : 0;
    const int next = std::max(0, std::min(n - 1, (int) this->view_ + delta));
    if (next != (int) this->view_) {
      this->view_ = next;
      this->after_move_();
    }
  } else {
    const int n = this->carousel_.size();
    const int next = std::max(0, std::min(n - 1, (int) this->entry_ + delta));
    if (next != (int) this->entry_) {
      this->entry_ = next;
      this->after_move_();
    }
  }
}

// Controls act only when connected and the view's values have arrived since (fresh): after a
// reconnect the knob first gets Home Assistant's state. Navigation does not need it.
bool KnobUI::controls_ok_() {
  this->check_online_();  // online_ is polled every 500 ms: a silent drop is seen here at once
  const std::string key = this->area_() + "/" + this->view_name_();
  const bool ok = this->online_ && (this->fresh_.count(key) > 0 || this->unblocked_key_ == key);
  if (!ok)
    ESP_LOGD(TAG, "control on %s/%s ignored: %s", this->area_().c_str(), this->view_name_().c_str(),
             this->online_ ? "values not fresh yet" : "not connected");
  return ok;
}

// The focused view's values should follow its focus: if they do not (a lost event, an older
// integration), the focus goes again once, then the view's taps unblock with a warning.
void KnobUI::check_fresh_() {
  if (!this->online_ || !this->model_ok_ || this->focus_area_.empty())
    return;
  const std::string key = this->focus_area_ + "/" + this->focus_view_;
  if (this->fresh_.count(key) > 0 || this->unblocked_key_ == key || this->focus_.active)
    return;
  const uint32_t now = millis();
  if (this->focus_retry_ == 0 && now - this->focus_ms_ > FOCUS_RETRY_MS) {
    ESP_LOGD(TAG, "no values for %s %u ms after its focus: sending it again", key.c_str(),
             (unsigned) (now - this->focus_ms_));
    this->focus_area_.clear();
    this->report_focus_(true);
    this->focus_retry_ = 1;
  } else if (this->focus_retry_ == 1 && now - this->focus_ms_ > FOCUS_GIVE_UP_MS) {
    ESP_LOGW(TAG, "no values for %s after two focus events: its taps act on the cached state", key.c_str());
    this->unblocked_key_ = key;
    this->focus_retry_ = 2;
  }
}

void KnobUI::on_tap_(lv_obj_t *target) {
  if (!this->model_ok_)
    return;
  const std::string area = this->area_();
  if (target == this->menu_cont_) {
    if (this->menu_pick_ >= 0)
      this->enter_mode_((Mode) this->menu_pick_);
    return;
  }
  for (size_t i = 0; i < MENU_ITEMS; i++) {
    if (target == this->menu_items_[i]) {
      if (this->mode_enabled_((Mode) i))  // a greyed item does nothing
        this->enter_mode_((Mode) i);
      return;
    }
  }
  if (target == this->wheel_cont_) {
    if (this->controls_ok_())
      this->select_pick_();
  } else if (target == this->m_source_) {
    if (!this->sources_[this->sources_area_(area)].empty())  // a player without a source list has no wheel
      this->open_picker_(Overlay::SOURCES);
  } else if (target == this->radial_cont_) {
    if (this->controls_ok_())
      this->run_radial_();
  } else if (target == this->carousel_cont_) {
    const Entry *e = this->entry_ptr_();
    if (e != nullptr && e->id != HOME_ID && !e->views.empty()) {
      this->level_ = Level::ROOM;
      this->view_ = 0;
      this->emit_(area, e->views[0], "tap", "enter", 0);
      this->after_move_();
    }
  } else if (target == this->light_cont_) {
    if (!this->scenes_[area].empty())
      this->open_picker_(Overlay::SCENES);
  } else if (target == this->m_buttons_[0]) {
    if (this->controls_ok_())
      this->emit_(area, "media", "tap", "prev", 0);
  } else if (target == this->m_buttons_[1]) {
    if (this->controls_ok_())
      this->emit_(area, "media", "tap", "play", 0);
  } else if (target == this->m_buttons_[2]) {
    if (this->controls_ok_())
      this->emit_(area, "media", "tap", "next", 0);
  } else {
    for (size_t i = 0; i < MAX_RADIAL; i++) {
      if (target == this->r_items_[i] && i < this->radial_.size()) {
        if ((int) i != this->pick_)
          this->confirm_pending_ = false;
        this->pick_ = i;
        if (this->controls_ok_())
          this->run_radial_();
        return;
      }
    }
  }
}

// Hold anywhere: the menu. Also over a wheel or the quick actions, which it replaces.
void KnobUI::on_hold_() {
  if (!this->model_ok_ || this->overlay_ == Overlay::MENU)
    return;
  this->open_menu_(false);
}

// `keep`: a new model while the menu is open keeps the highlight while its item can still be chosen.
void KnobUI::open_menu_(bool keep) {
  this->overlay_ = Overlay::MENU;
  this->confirm_pending_ = false;
  if (keep && this->menu_pick_ >= 0 && this->mode_enabled_((Mode) this->menu_pick_)) {
    this->render_();
    return;
  }
  // The highlight starts on the mode the knob is in, else on the first that can be chosen.
  this->menu_pick_ = -1;
  if (this->mode_enabled_(this->mode_)) {
    this->menu_pick_ = (int) this->mode_;
  } else {
    for (size_t i = 0; i < MENU_ITEMS && this->menu_pick_ < 0; i++)
      if (this->mode_enabled_((Mode) i))
        this->menu_pick_ = i;
  }
  ESP_LOGD(TAG, "menu: highlight %s", this->menu_pick_ >= 0 ? MODE_NAMES[this->menu_pick_] : "none (no mode)");
  this->render_();
}

void KnobUI::enter_mode_(Mode mode) {
  if (!this->mode_enabled_(mode))
    return;
  // The room the knob shows now, so the lens and Lights open on it when they have it.
  const std::string here = this->mode_ == Mode::MEDIA ? this->media_area_ : this->area_();
  ESP_LOGD(TAG, "menu: %s (from %s)", MODE_NAMES[(int) mode], here.c_str());
  this->overlay_ = Overlay::NONE;
  if (mode == Mode::ROOMS) {
    // Today's carousel, on the room the knob showed when it has one.
    const Mode was = this->mode_;
    this->mode_ = Mode::ROOMS;
    this->level_ = Level::CAROUSEL;
    if (was != Mode::ROOMS)
      for (size_t i = 0; i < this->carousel_.size(); i++)
        if (this->carousel_[i].id == here)
          this->entry_ = i;
  } else if (this->mode_ != mode) {
    const size_t keep_climate = this->climate_idx_, keep_light = this->light_idx_;
    this->restore_(mode, here, "");
    // A room the mode lacks: the screen it showed last.
    if (mode == Mode::CLIMATE && this->climate_rooms_[this->climate_idx_].id != here &&
        keep_climate < this->climate_rooms_.size())
      this->climate_idx_ = keep_climate;
    if (mode == Mode::LIGHTS && this->light_rooms_[this->light_idx_] != here && keep_light < this->light_rooms_.size())
      this->light_idx_ = keep_light;
  }
  this->after_move_();
}

void KnobUI::open_radial_() {
  this->radial_.clear();
  // In Media mode, the actions of the room `_media` stands for.
  const std::string area = this->sources_area_(this->area_());
  if (area != HOME_ID)
    for (const auto &a : this->actions_[area])
      if (this->radial_.size() < MAX_RADIAL)
        this->radial_.push_back(a);
  for (const auto &a : this->actions_[HOME_ID])
    if (this->radial_.size() < MAX_RADIAL)
      this->radial_.push_back(a);
  if (this->radial_.empty()) {
    // No quick actions for this area or the apartment: no empty ring (no haptic either: haptics
    // are for the ends of a range and a quick action that runs).
    ESP_LOGD(TAG, "no quick actions for %s", area.c_str());
    return;
  }
  this->overlay_ = Overlay::ACTIONS;
  this->pick_ = 0;
  this->confirm_pending_ = false;
  this->render_();
}

void KnobUI::open_picker_(Overlay which) {
  this->overlay_ = which;
  if (!this->load_wheel_(false))
    this->overlay_ = Overlay::NONE;
  this->render_();
}

// Fills the wheel from the current list: the inputs of the area's player (in Media mode, of the
// area `_media` stands for) or the area's scenes. `keep_pick`: the pick stays on the same entry when
// the new list still has it (a new model or values while the wheel is open), else it starts on the
// current one. False when the list is empty.
bool KnobUI::load_wheel_(bool keep_pick) {
  const std::string area = this->area_();
  const int was = this->wheel_.pick();
  const std::string keep = keep_pick && was < (int) this->wheel_keys_.size() ? this->wheel_keys_[was] : "";
  this->wheel_keys_.clear();
  std::vector<std::string> labels;
  int current = -1;
  if (this->overlay_ == Overlay::SOURCES) {
    for (const auto &s : this->sources_[this->sources_area_(area)]) {
      if (s == this->media_[area].source)
        current = labels.size();
      this->wheel_keys_.push_back(s);  // whole: select_source needs the exact name
      labels.push_back(cut_label(s));
    }
  } else {
    for (const auto &s : this->scenes_[area]) {
      if (s.id == this->light_[area].scene)
        current = labels.size();
      this->wheel_keys_.push_back(s.id);
      labels.push_back(s.label);
    }
  }
  if (labels.empty())
    return false;
  int pick = current >= 0 ? current : 0;
  if (!keep.empty()) {
    auto it = std::find(this->wheel_keys_.begin(), this->wheel_keys_.end(), keep);
    if (it != this->wheel_keys_.end())
      pick = it - this->wheel_keys_.begin();
  }
  const bool sources = this->overlay_ == Overlay::SOURCES;
  this->wheel_.set(sources ? this->str_("inputs", "Input") : this->str_("scenes", "Scenes"), std::move(labels), current,
                   pick);
  this->wheel_.set_hint(this->str_("wheel_hint", "turn to choose · tap to select"));
  return true;
}

void KnobUI::select_pick_() {
  this->check_online_();
  const std::string area = this->area_();
  const std::string view = this->view_name_();
  const int pick = this->wheel_.pick();
  if (pick >= 0 && pick < (int) this->wheel_keys_.size()) {
    const std::string &key = this->wheel_keys_[pick];
    // Home Assistant checks the name against the player's list of now (Review Focus 4).
    if (this->overlay_ == Overlay::SOURCES) {
      this->emit_(area, view, "action", "source:" + key, 0);
      this->media_[area].source = key;
    } else if (this->overlay_ == Overlay::SCENES) {
      this->emit_(area, view, "action", key, 0);
      this->light_[area].scene = key;
    }
  }
  this->overlay_ = Overlay::NONE;
  this->render_();
}

void KnobUI::run_radial_() {
  if (this->pick_ >= (int) this->radial_.size())
    return;
  const Action &a = this->radial_[this->pick_];
  if (a.confirm && !this->confirm_pending_) {
    this->confirm_pending_ = true;  // a second tap runs it
    this->render_();
    return;
  }
  this->emit_(this->area_(), this->view_name_(), "action", a.id, 0);
  this->haptic_(HAPTIC_ACTION);
  this->confirm_pending_ = false;
  this->overlay_ = Overlay::NONE;
  this->render_();
}

// --- screen -------------------------------------------------------------------------------------

void KnobUI::wake_(bool by_turn) {
  if (this->screen_ == Screen::ACTIVE)
    return;
  this->set_screen_(Screen::ACTIVE);
  if (this->start_view_ != "last" && this->model_ok_)
    this->apply_start_view_(false);
}

void KnobUI::set_screen_(Screen screen) {
  if (screen == this->screen_)
    return;
  this->screen_ = screen;
  this->test_duty_ = -1;
  // The shield catches the waking touch. Active: it goes, except under a finger still on it (that
  // touch only wakes; the shield goes on its release).
  if (this->shield_ != nullptr && (screen != Screen::ACTIVE || !this->shield_pressed_))
    show(this->shield_, screen != Screen::ACTIVE);
  if (screen != Screen::ACTIVE) {
    this->overlay_ = Overlay::NONE;
    this->confirm_pending_ = false;
    this->render_();
  }
  ESP_LOGD(TAG, "screen %s", screen == Screen::ACTIVE ? "active" : screen == Screen::DIM ? "dim" : "off");
  this->apply_backlight_();
}

void KnobUI::apply_backlight_() {
  if (this->backlight_ == nullptr)
    return;
  auto call = this->backlight_->make_call();
  if (this->test_duty_ >= 0) {
    call.set_state(this->test_duty_ > 0);
    if (this->test_duty_ > 0)
      call.set_brightness(this->test_duty_ / 1000.0f);
    call.set_transition_length(0);
    call.perform();
    ESP_LOGI(TAG, "backlight test duty %.1f%%", this->test_duty_ / 10.0f);
    return;
  }
  if (this->screen_ == Screen::OFF) {
    call.set_state(false);
  } else {
    // Level 1-100 % maps onto the visible duty range: 1 % is the lowest duty still lit
    // (BACKLIGHT_MIN_DUTY), 100 % full. The backlight light has no gamma (hardware.yaml).
    const int level = this->screen_ == Screen::ACTIVE ? this->active_level_ : this->dim_level_;
    call.set_state(level > 0);
    if (level > 0)
      call.set_brightness(BACKLIGHT_MIN_DUTY + (1.0f - BACKLIGHT_MIN_DUTY) * (level - 1) / 99.0f);
  }
  call.set_transition_length(this->screen_ == Screen::ACTIVE ? 150 : 800);
  call.perform();
}

// --- ring ---------------------------------------------------------------------------------------

void KnobUI::render_ring(light::AddressableLight &it) {
  const uint32_t now = millis();
  for (int i = 0; i < it.size(); i++)
    it[i] = Color::BLACK;
  const size_t leds = std::min<size_t>(RING_LEDS, it.size());
  if (this->ring_value_ >= 0 && (int32_t) (this->ring_until_ms_ - now) > 0) {
    // The value under the knob: an arc of the 12 LEDs, at least one while above 0.
    size_t lit = (this->ring_value_ * leds + 50) / 100;
    if (this->ring_value_ > 0 && lit == 0)
      lit = 1;
    for (size_t i = 0; i < lit; i++)
      it[i] = Color(96, 60, 16);
    return;
  }
  if ((int32_t) (this->battery_arc_until_ms_ - now) > 0 && this->battery_ != nullptr &&
      !std::isnan(this->battery_->state)) {
    const float part = (this->battery_->state - CELL_EMPTY_V) / (CELL_FULL_V - CELL_EMPTY_V);
    const size_t lit = std::max<size_t>(1, std::min<size_t>(leds, (size_t) lroundf(part * leds)));
    for (size_t i = 0; i < lit; i++)
      it[i] = Color(16, 72, 32);
    return;
  }
  if (this->on_usb_) {
    // On USB: a slow, dim breath of the whole ring (4 s), never fully dark.
    const float phase = (now % 4000) / 4000.0f;
    const float b = 0.5f - 0.5f * cosf(phase * 2.0f * static_cast<float>(M_PI));
    const uint8_t level = 2 + (uint8_t) (b * 20);
    for (size_t i = 0; i < leds; i++)
      it[i] = Color(level, (uint8_t) (level * 6 / 10), (uint8_t) (level / 5));
  }
}

// --- widgets ------------------------------------------------------------------------------------

void KnobUI::end_test_duty_() {
  if (this->test_duty_ < 0)
    return;
  this->test_duty_ = -1;
  this->apply_backlight_();
}

void KnobUI::event_cb_(lv_event_t *e) {
  auto *self = static_cast<KnobUI *>(lv_event_get_user_data(e));
  auto *target = static_cast<lv_obj_t *>(lv_event_get_current_target(e));
  if (lv_event_get_code(e) == LV_EVENT_PRESSED)
    self->end_test_duty_();
  switch (lv_event_get_code(e)) {
    case LV_EVENT_GESTURE:
      // Once per swipe: a media button's gesture also bubbles to its container.
      if (target == lv_event_get_target(e))
        self->on_gesture_(lv_indev_get_gesture_dir(lv_indev_active()));
      break;
    case LV_EVENT_SHORT_CLICKED:
      // A tap after a long press or a swipe is not sent as SHORT_CLICKED.
      if (target != self->shield_ && self->screen_ == Screen::ACTIVE)
        self->on_tap_(target);
      break;
    case LV_EVENT_LONG_PRESSED:
      // Hold anywhere (the touchscreen's long_press_time, ui.yaml): the menu. A media button's
      // hold bubbles to its container; a second call while the menu is open does nothing.
      if (self->screen_ == Screen::ACTIVE)
        self->on_hold_();
      break;
    case LV_EVENT_PRESSED:
      if (target == self->shield_) {
        self->shield_pressed_ = true;
        self->wake_wifi_();  // Wi-Fi back first, if it was off
        self->wake_(false);  // a touch while dimmed only wakes
      }
      break;
    case LV_EVENT_RELEASED:
    case LV_EVENT_PRESS_LOST:
      if (target == self->shield_) {
        self->shield_pressed_ = false;
        if (self->screen_ == Screen::ACTIVE)
          show(self->shield_, false);
      }
      break;
    default:
      break;
  }
}

lv_obj_t *KnobUI::container_(lv_obj_t *parent, bool clickable) {
  lv_obj_t *c = lv_obj_create(parent);
  lv_obj_remove_style_all(c);
  lv_obj_set_size(c, 360, 360);
  lv_obj_align(c, LV_ALIGN_CENTER, 0, 0);
  lv_obj_remove_flag(c, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_remove_flag(c, LV_OBJ_FLAG_GESTURE_BUBBLE);  // the swipe lands here, not on the screen
  if (clickable) {
    lv_obj_add_flag(c, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(c, event_cb_, LV_EVENT_SHORT_CLICKED, this);
    lv_obj_add_event_cb(c, event_cb_, LV_EVENT_GESTURE, this);
    lv_obj_add_event_cb(c, event_cb_, LV_EVENT_LONG_PRESSED, this);  // hold anywhere: the menu
  } else {
    lv_obj_remove_flag(c, LV_OBJ_FLAG_CLICKABLE);
  }
  return c;
}

lv_obj_t *KnobUI::label_(lv_obj_t *parent, const lv_font_t *font, uint32_t color, int y, int width) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, font, 0);
  lv_obj_set_style_text_color(l, lv_color_hex(color), 0);
  lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
  if (width > 0) {
    // One line, ellipsised: DOTS only cuts a label of fixed height, else it wraps and grows.
    lv_obj_set_size(l, width, lv_font_get_line_height(font));
    lv_label_set_long_mode(l, LV_LABEL_LONG_MODE_DOTS);
  }
  lv_label_set_text(l, "");
  lv_obj_align(l, LV_ALIGN_CENTER, 0, y);
  return l;
}

void KnobUI::build_() {
  this->built_ = true;
  // The dark default theme: any object not styled here (a widget LVGL creates itself) stays dark.
  lv_display_t *disp = lv_display_get_default();
  lv_display_set_theme(disp, lv_theme_default_init(disp, lv_color_hex(C_ACCENT), lv_color_hex(C_LIGHT), true,
                                                   this->font_small_));
  this->scr_ = lv_screen_active();
  lv_obj_set_style_bg_color(this->scr_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->scr_, LV_OPA_COVER, 0);
  lv_obj_remove_flag(this->scr_, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_event_cb(this->scr_, event_cb_, LV_EVENT_GESTURE, this);

  this->arc_ = lv_arc_create(this->scr_);
  lv_obj_set_size(this->arc_, 344, 344);
  lv_obj_align(this->arc_, LV_ALIGN_CENTER, 0, 0);
  lv_arc_set_bg_angles(this->arc_, 135, 45);
  lv_arc_set_range(this->arc_, 0, 100);
  lv_obj_remove_style(this->arc_, nullptr, LV_PART_KNOB);
  lv_obj_remove_flag(this->arc_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_style_arc_width(this->arc_, 12, LV_PART_MAIN);
  lv_obj_set_style_arc_width(this->arc_, 12, LV_PART_INDICATOR);
  lv_obj_set_style_arc_color(this->arc_, lv_color_hex(0x202020), LV_PART_MAIN);

  // The thin rim of the views that show: tinted by the room's level, neutral without one.
  this->ring_ = lv_obj_create(this->scr_);
  lv_obj_remove_style_all(this->ring_);
  lv_obj_set_size(this->ring_, 350, 350);
  lv_obj_align(this->ring_, LV_ALIGN_CENTER, 0, 0);
  lv_obj_set_style_radius(this->ring_, LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_border_width(this->ring_, 2, 0);
  lv_obj_set_style_border_color(this->ring_, lv_color_hex(C_RAIL), 0);
  lv_obj_remove_flag(this->ring_, LV_OBJ_FLAG_CLICKABLE);

  // Carousel: the Apartment entry shows the headline, a room its name and views.
  this->carousel_cont_ = this->container_(this->scr_, true);
  this->c_title_ = this->label_(this->carousel_cont_, this->font_medium_, C_TEXT, -70, 260);
  this->c_big_ = this->label_(this->carousel_cont_, this->font_large_, C_TEXT, -5, 0);
  this->c_line1_ = this->label_(this->carousel_cont_, this->font_small_, C_MUTED, 50, 250);
  this->c_line2_ = this->label_(this->carousel_cont_, this->font_small_, C_MUTED, 82, 230);
  // Content-sized, placed together by render_carousel_; the level part takes the level's colour.
  this->c_sum_grey_ = this->label_(this->carousel_cont_, this->font_small_, C_MUTED, 26, 0);
  this->c_sum_level_ = this->label_(this->carousel_cont_, this->font_small_, C_MUTED, 26, 0);

  // Media: title, source, volume, the three buttons; a tap on the source line opens the input wheel.
  this->media_cont_ = this->container_(this->scr_, true);
  // Under the area's name: the title (one line) and the source (one short line, "▼"), then the volume.
  this->m_title_ = this->label_(this->media_cont_, this->font_medium_, C_TEXT, -80, 240);
  this->m_source_ = this->label_(this->media_cont_, this->font_small_, C_MUTED, -48, 220);
  lv_obj_add_flag(this->m_source_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_ext_click_area(this->m_source_, 12);  // a finger, not a 24 px line
  lv_obj_remove_flag(this->m_source_, LV_OBJ_FLAG_GESTURE_BUBBLE);
  lv_obj_add_event_cb(this->m_source_, event_cb_, LV_EVENT_SHORT_CLICKED, this);
  lv_obj_add_event_cb(this->m_source_, event_cb_, LV_EVENT_GESTURE, this);
  lv_obj_add_event_cb(this->m_source_, event_cb_, LV_EVENT_LONG_PRESSED, this);
  this->m_volume_ = this->label_(this->media_cont_, this->font_large_, C_TEXT, 14, 0);
  static const char *const ICONS[3] = {LV_SYMBOL_PREV, LV_SYMBOL_PLAY, LV_SYMBOL_NEXT};
  for (int i = 0; i < 3; i++) {
    lv_obj_t *b = lv_button_create(this->media_cont_);
    lv_obj_remove_style_all(b);
    lv_obj_set_size(b, 62, 62);
    lv_obj_align(b, LV_ALIGN_CENTER, (i - 1) * 78, 102);
    // Quiet: a thin grey icon without a circle; a press lights it up.
    lv_obj_remove_flag(b, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_remove_flag(b, LV_OBJ_FLAG_GESTURE_BUBBLE);
    lv_obj_add_flag(b, LV_OBJ_FLAG_EVENT_BUBBLE);  // a hold on a button still opens the menu
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_SHORT_CLICKED, this);
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_GESTURE, this);
    // The icon inherits the button's text colour, so the pressed state reaches it.
    lv_obj_set_style_text_color(b, lv_color_hex(C_MUTED), 0);
    lv_obj_set_style_text_color(b, lv_color_hex(C_TEXT), LV_STATE_PRESSED);
    lv_obj_t *icon = lv_label_create(b);
    lv_obj_set_style_text_font(icon, &lv_font_montserrat_28, 0);
    lv_label_set_text(icon, ICONS[i]);
    lv_obj_center(icon);
    this->m_buttons_[i] = b;
    this->m_icons_[i] = icon;
  }

  // Light: brightness of the area's light, the active scene; a tap opens the scene picker.
  this->light_cont_ = this->container_(this->scr_, true);
  this->l_percent_ = this->label_(this->light_cont_, this->font_large_, C_TEXT, -10, 0);
  this->l_off_ = this->label_(this->light_cont_, this->font_medium_, C_MUTED, -10, 200);
  this->l_scene_ = this->label_(this->light_cont_, this->font_small_, C_LIGHT, 50, 240);
  this->l_hint_ = this->label_(this->light_cont_, this->font_small_, C_MUTED, 92, 200);

  // Climate & air: the level (the Ramka's colours) over the temperature, then humidity and air.
  this->climate_cont_ = this->container_(this->scr_, true);
  // A view that shows: no value arc (mockup 2026-11-28-climate-view, approved by the owner).
  this->k_verdict_ = this->label_(this->climate_cont_, this->font_small_, C_MUTED, -92, 220);
  this->k_big_ = this->label_(this->climate_cont_, this->font_large_, C_TEXT, -40, 0);
  this->k_humidity_ = this->label_(this->climate_cont_, this->font_small_, C_MUTED, 12, 240);
  for (size_t i = 0; i < AIR_CELLS; i++) {
    this->k_cells_[i] = this->label_(this->climate_cont_, this->font_small_, C_TEXT, 0, 0);
    lv_obj_t *d = lv_obj_create(this->climate_cont_);
    lv_obj_remove_style_all(d);
    lv_obj_set_size(d, 8, 8);
    lv_obj_set_style_radius(d, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(d, LV_OPA_COVER, 0);
    lv_obj_remove_flag(d, LV_OBJ_FLAG_CLICKABLE);
    this->k_dots_[i] = d;
  }

  this->top_ = this->label_(this->scr_, this->font_small_, C_MUTED, -124, 200);
  for (size_t i = 0; i < MAX_CAROUSEL; i++) {
    lv_obj_t *d = lv_obj_create(this->scr_);
    lv_obj_remove_style_all(d);
    lv_obj_set_size(d, 6, 6);
    lv_obj_set_style_radius(d, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(d, LV_OPA_COVER, 0);
    lv_obj_remove_flag(d, LV_OBJ_FLAG_CLICKABLE);
    this->dots_[i] = d;
  }

  // The wheel (inputs or scenes): turn = highlight, wrapping; tap = select.
  this->wheel_cont_ = this->container_(this->scr_, true);
  lv_obj_set_style_bg_color(this->wheel_cont_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->wheel_cont_, LV_OPA_COVER, 0);
  this->wheel_.build(this->wheel_cont_, this->font_small_, this->font_medium_);

  // Radial actions: the quick actions around the rim; turn = highlight, tap = run.
  this->radial_cont_ = this->container_(this->scr_, true);
  lv_obj_set_style_bg_color(this->radial_cont_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->radial_cont_, LV_OPA_COVER, 0);
  for (size_t i = 0; i < MAX_RADIAL; i++) {
    lv_obj_t *r = this->label_(this->radial_cont_, this->font_small_, C_TEXT, 0, 92);
    lv_obj_set_style_bg_opa(r, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(r, 12, 0);
    lv_obj_set_style_pad_ver(r, 3, 0);
    lv_obj_set_style_pad_hor(r, 6, 0);
    lv_obj_add_flag(r, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(r, LV_OBJ_FLAG_GESTURE_BUBBLE);
    lv_obj_add_event_cb(r, event_cb_, LV_EVENT_SHORT_CLICKED, this);
    lv_obj_add_event_cb(r, event_cb_, LV_EVENT_GESTURE, this);
    lv_obj_add_event_cb(r, event_cb_, LV_EVENT_LONG_PRESSED, this);
    this->r_items_[i] = r;
  }
  this->r_center_ = this->label_(this->radial_cont_, this->font_medium_, C_TEXT, -12, 170);
  this->r_hint_ = this->label_(this->radial_cont_, this->font_small_, C_ACCENT, 28, 170);

  // The menu (hold anywhere): the four modes at 12, 3, 6 and 9 o'clock; turn = highlight, tap = go.
  // The side items wrap onto two lines ("Climate &\nair"), the rim is narrow there.
  this->menu_cont_ = this->container_(this->scr_, true);
  lv_obj_set_style_bg_color(this->menu_cont_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->menu_cont_, LV_OPA_COVER, 0);
  for (size_t i = 0; i < MENU_ITEMS; i++) {
    lv_obj_t *m = lv_label_create(this->menu_cont_);
    lv_obj_set_style_text_font(m, this->font_small_, 0);
    lv_obj_set_style_text_align(m, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_bg_opa(m, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(m, 14, 0);
    lv_obj_set_style_pad_ver(m, 5, 0);
    lv_obj_set_style_pad_hor(m, 10, 0);
    const bool side = MENU_Y[i] == 0;
    // The labels are short words (menu_rooms, menu_media); only the side ones need a fixed width.
    lv_obj_set_width(m, side ? 128 : LV_SIZE_CONTENT);
    lv_label_set_long_mode(m, LV_LABEL_LONG_MODE_WRAP);
    lv_label_set_text(m, "");
    lv_obj_align(m, LV_ALIGN_CENTER, MENU_X[i], MENU_Y[i]);
    lv_obj_add_flag(m, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_ext_click_area(m, 10);
    lv_obj_remove_flag(m, LV_OBJ_FLAG_GESTURE_BUBBLE);
    lv_obj_add_event_cb(m, event_cb_, LV_EVENT_SHORT_CLICKED, this);
    lv_obj_add_event_cb(m, event_cb_, LV_EVENT_GESTURE, this);
    this->menu_items_[i] = m;
  }

  this->message_ = this->label_(this->scr_, this->font_small_, C_MUTED, 0, 240);
  lv_label_set_long_mode(this->message_, LV_LABEL_LONG_MODE_WRAP);
  this->offline_ = this->label_(this->scr_, this->font_small_, C_OFFLINE, -150, 180);

  // Over everything: catches the touch that wakes a dimmed screen, so it does not act.
  this->shield_ = lv_obj_create(lv_layer_top());
  lv_obj_remove_style_all(this->shield_);
  lv_obj_set_size(this->shield_, 360, 360);
  lv_obj_add_flag(this->shield_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(this->shield_, LV_OBJ_FLAG_GESTURE_BUBBLE);
  lv_obj_remove_flag(this->shield_, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_event_cb(this->shield_, event_cb_, LV_EVENT_PRESSED, this);
  lv_obj_add_event_cb(this->shield_, event_cb_, LV_EVENT_RELEASED, this);
  lv_obj_add_event_cb(this->shield_, event_cb_, LV_EVENT_PRESS_LOST, this);
  show(this->shield_, this->screen_ != Screen::ACTIVE);

  this->render_();
}

// --- drawing ------------------------------------------------------------------------------------

void KnobUI::render_dots_(size_t count, size_t active) {
  const int spacing = 12;
  const int x0 = -(int) (count - 1) * spacing / 2;
  for (size_t i = 0; i < MAX_CAROUSEL; i++) {
    lv_obj_t *d = this->dots_[i];
    if (i >= count || count < 2) {
      show(d, false);
      continue;
    }
    show(d, true);
    lv_obj_align(d, LV_ALIGN_CENTER, x0 + (int) i * spacing, 150);
    lv_obj_set_style_bg_color(d, lv_color_hex(i == active ? C_TEXT : C_GREY), 0);
  }
}

void KnobUI::render_() {
  if (!this->built_)
    return;
  // While Wi-Fi comes back after a wake: "Connecting…"; else "Offline".
  set_text(this->offline_, this->reconnecting_ ? this->str_("connecting", "Connecting…")
                                               : this->str_("offline", "Offline"));
  show(this->offline_, !this->online_);
  const bool views = this->model_ok_;
  // A screen of one area and view: a room's view in Rooms, or any screen of the other modes.
  const bool room = views && (this->mode_ != Mode::ROOMS || this->level_ == Level::ROOM);
  const std::string view = this->view_name_();
  show(this->message_, !views);
  show(this->carousel_cont_, views && !room);
  show(this->media_cont_, room && view == "media");
  show(this->light_cont_, room && view == "light");
  show(this->climate_cont_, room && view == "climate");
  // The value arc only where turning sets a value; the views that show get the thin ring.
  const Entry *here = this->entry_ptr_();
  const bool overview = views && !room && here != nullptr && here->id == HOME_ID;
  show(this->arc_, room && view != "climate");
  show(this->ring_, (room && view == "climate") || overview);
  if (overview) {
    lv_obj_set_style_border_color(this->ring_, lv_color_hex(C_RAIL), 0);
    lv_obj_set_style_border_opa(this->ring_, LV_OPA_COVER, 0);
  }
  show(this->top_, room);
  show(this->wheel_cont_, views && (this->overlay_ == Overlay::SOURCES || this->overlay_ == Overlay::SCENES));
  show(this->radial_cont_, views && this->overlay_ == Overlay::ACTIONS);
  show(this->menu_cont_, views && this->overlay_ == Overlay::MENU);
  if (!views) {
    render_dots_(0, 0);
    if (this->version_seen_ != 0 && this->version_seen_ != PROTOCOL_VERSION) {
      char buf[96];
      snprintf(buf, sizeof(buf), "Update the integration\n(model v%d, knob v%d)", this->version_seen_,
               PROTOCOL_VERSION);
      set_text(this->message_, buf);
    } else {
      set_text(this->message_, this->online_ ? "Waiting for Home Assistant" : "Knob");
    }
    return;
  }
  const Entry *e = this->entry_ptr_();
  if (room) {
    // The dots: a room's views in Rooms, the rooms of the lens and of Lights; Media has one screen.
    switch (this->mode_) {
      case Mode::ROOMS:
        set_text(this->top_, e->label);
        render_dots_(e->views.size(), this->view_);
        break;
      case Mode::CLIMATE:
        set_text(this->top_, this->label_of_(this->area_()));
        render_dots_(this->climate_rooms_.size(), this->climate_idx_);
        break;
      case Mode::MEDIA:
        set_text(this->top_, this->label_of_(MEDIA_ID));
        render_dots_(0, 0);
        break;
      case Mode::LIGHTS:
        set_text(this->top_, this->label_of_(this->area_()));
        render_dots_(this->light_rooms_.size(), this->light_idx_);
        break;
    }
    if (view == "media")
      this->render_media_();
    else if (view == "climate")
      this->render_climate_();
    else
      this->render_light_();
  } else {
    render_dots_(this->carousel_.size(), this->entry_);
    this->render_carousel_();
  }
  if (this->overlay_ == Overlay::SOURCES || this->overlay_ == Overlay::SCENES)
    this->wheel_.render();
  else if (this->overlay_ == Overlay::ACTIONS)
    this->render_radial_();
  else if (this->overlay_ == Overlay::MENU)
    this->render_menu_();
}

// The step between two small lines of a carousel tile (Inter 20 is 24 px high).
static constexpr int SUMMARY_ROW = 30;

void KnobUI::render_carousel_() {
  const Entry *e = this->entry_ptr_();
  if (e == nullptr)
    return;
  set_text(this->c_title_, e->label);
  if (e->id == HOME_ID) {
    lv_obj_align(this->c_title_, LV_ALIGN_CENTER, 0, -72);
    set_text(this->c_big_, this->ov_temp_.empty() ? "–" : this->ov_temp_);
    set_text(this->c_line1_, this->ov_air_);
    set_text(this->c_line2_, this->ov_playing_);
    show(this->c_big_, true);
    show(this->c_sum_grey_, false);
    show(this->c_sum_level_, false);
    // Each line the overview has gets the next row below the number: the room tiles move these
    // labels, so every row is placed here again (two lines never share a y).
    int y = 50;
    for (lv_obj_t *line : {this->c_line1_, this->c_line2_}) {
      const bool there = lv_label_get_text(line)[0] != '\0';
      show(line, there);
      if (there) {
        lv_obj_align(line, LV_ALIGN_CENTER, 0, y);
        y += SUMMARY_ROW;
      }
    }
  } else {
    // A discreet summary of the room in two lines (values `summary` for `<area>/carousel`), only
    // the parts it has; nothing until it arrives (an integration without it shows the name only).
    lv_obj_align(this->c_title_, LV_ALIGN_CENTER, 0, -16);
    const Summary &u = this->summary_[e->id];
    char buf[24];
    std::string grey, level, line2;
    if (!std::isnan(u.temp)) {
      snprintf(buf, sizeof(buf), "%.1f°", u.temp);
      grey = buf;
    }
    if (!u.air_level.empty()) {
      // "● Air fair": its own label in the level's colour, after the grey part. The air level, not
      // the room's (a warm room with good air is not "Air poor"); the level word in its lower-case
      // form after the air word (`level_*_lc`, the strings' own: no case mapping of UTF-8 here).
      const std::string key = "level_" + u.air_level;
      const std::string air = this->str_("air", "");
      const std::string word = this->str_(key.c_str(), u.air_level.c_str());
      level = "● " + (air.empty() ? word : air + " " + this->str_((key + "_lc").c_str(), word.c_str()));
      if (!grey.empty())
        grey += " ·";
    } else if (!std::isnan(u.humidity)) {
      snprintf(buf, sizeof(buf), "%.0f %%", u.humidity);
      grey += (grey.empty() ? "" : " · ") + std::string(buf);
    }
    // Only a player that plays or is paused (discreet: idle, off, standby show nothing): the title,
    // else the state (Inter has no ♪: plain text). Its budget leaves room for "☀ NN %".
    if (u.has_media && (u.media_state == "playing" || u.media_state == "paused")) {
      const std::string text = !u.media_title.empty() ? u.media_title : this->state_text_(u.media_state);
      line2 = cut_points(text, u.has_light ? 11 : 18);
    }
    if (u.has_light) {
      std::string light = "☀ ";
      if (u.light_on && u.brightness >= 0) {
        snprintf(buf, sizeof(buf), "%d %%", u.brightness);
        light += buf;
      } else {
        light += u.light_on ? this->str_("on", "On") : this->str_("state_off", this->str_("off", "Off").c_str());
      }
      line2 += (line2.empty() ? "" : " · ") + light;
    }
    // Line 1: the grey part and the level part, centred together.
    set_text(this->c_sum_grey_, grey);
    set_text(this->c_sum_level_, level);
    lv_obj_set_style_text_color(this->c_sum_level_, lv_color_hex(level_color(u.air_level)), 0);
    show(this->c_sum_grey_, !grey.empty());
    show(this->c_sum_level_, !level.empty());
    // The rows from the top: line 1 (if any), then line 2 (if any), never on the same y.
    const int y1 = 26;
    const int y2 = grey.empty() && level.empty() ? y1 : y1 + SUMMARY_ROW;
    lv_obj_update_layout(this->c_sum_grey_);
    lv_obj_update_layout(this->c_sum_level_);
    const int wg = grey.empty() ? 0 : lv_obj_get_width(this->c_sum_grey_);
    const int wl = level.empty() ? 0 : lv_obj_get_width(this->c_sum_level_);
    const int gap = wg > 0 && wl > 0 ? 6 : 0;
    const int left = -(wg + gap + wl) / 2;
    lv_obj_align(this->c_sum_grey_, LV_ALIGN_CENTER, left + wg / 2, y1);
    lv_obj_align(this->c_sum_level_, LV_ALIGN_CENTER, left + wg + gap + wl / 2, y1);
    set_text(this->c_line2_, line2);
    lv_obj_align(this->c_line2_, LV_ALIGN_CENTER, 0, y2);
    show(this->c_big_, false);
    show(this->c_line1_, false);  // the overview's lines are not a room's
    show(this->c_line2_, !line2.empty());
  }
}

void KnobUI::render_media_() {
  const MediaValues &m = this->media_[this->area_()];
  const bool inactive = player_inactive(m.state);
  lv_obj_set_style_arc_color(this->arc_, lv_color_hex(inactive || m.volume < 0 ? C_GREY : C_MEDIA),
                             LV_PART_INDICATOR);
  lv_arc_set_value(this->arc_, std::max(0, m.volume));
  // The title, else the artist, else the state; off or unavailable: the state only. The source
  // without its device prefix ("Amplifier · TV" -> "TV"), on its own line.
  std::string title = inactive ? "" : (!m.title.empty() ? m.title : m.artist);
  if (title.empty())
    title = m.known ? this->state_text_(m.state) : "";
  std::string source = inactive ? "" : m.source;
  const size_t dot = source.rfind(" · ");
  if (dot != std::string::npos)
    source = source.substr(dot + strlen(" · "));
  // The source line opens the input wheel: "▼" marks it, "Input ▼" when no source is known.
  if (!this->sources_[this->sources_area_(this->area_())].empty())
    // Cut before the marker, so the line's ellipsis never takes the "▼".
    source = cut_points(source.empty() ? this->str_("inputs", "Input") : source, SOURCE_POINTS) + " ▼";
  set_text(this->m_title_, title);
  set_text(this->m_source_, source);
  set_text(this->m_volume_, m.volume >= 0 ? std::to_string(m.volume) : "–");
  lv_obj_set_style_text_color(this->m_volume_, lv_color_hex(inactive ? C_GREY : C_TEXT), 0);
  set_text(this->m_icons_[1], m.state == "playing" ? LV_SYMBOL_PAUSE : LV_SYMBOL_PLAY);
}

void KnobUI::render_light_() {
  const std::string area = this->area_();
  const LightValues &l = this->light_[area];
  lv_obj_set_style_arc_color(this->arc_, lv_color_hex(l.on ? C_LIGHT : C_GREY), LV_PART_INDICATOR);
  lv_arc_set_value(this->arc_, l.brightness);
  const bool lit = l.known && l.on;
  show(this->l_percent_, lit || !l.known);
  show(this->l_off_, l.known && !l.on);
  set_text(this->l_percent_, l.known ? std::to_string(l.brightness) + "%" : "–");
  set_text(this->l_off_, this->str_("off", "Off"));
  std::string scene;
  if (lit)
    for (const auto &s : this->scenes_[area])
      if (s.id == l.scene)
        scene = s.label;
  set_text(this->l_scene_, scene);
  set_text(this->l_hint_, this->scenes_[area].empty() ? "" : this->str_("scenes", "Scenes"));
}

static std::string reading_text(const Reading &r) {
  char buf[32];
  const bool none = std::isnan(r.value);
  if (r.key == "temp")
    snprintf(buf, sizeof(buf), none ? "–" : "%.1f°", r.value);
  else if (r.key == "humidity")
    snprintf(buf, sizeof(buf), none ? "– %%" : "%.0f %%", r.value);
  else if (r.key == "score")
    snprintf(buf, sizeof(buf), none ? "AQ –" : "AQ %.0f", r.value);
  else if (r.key == "co2")
    snprintf(buf, sizeof(buf), none ? "CO₂ –" : "CO₂ %.0f", r.value);
  else if (r.key == "pm2_5")
    snprintf(buf, sizeof(buf), none ? "PM2.5 –" : "PM2.5 %.0f", r.value);
  else if (r.key == "voc")
    snprintf(buf, sizeof(buf), none ? "VOC –" : "VOC %.0f", r.value);
  else
    snprintf(buf, sizeof(buf), none ? "NOx –" : "NOx %.0f", r.value);
  return buf;
}

// Climate & air (a view that shows): the verdict "● <air level>" in its colour when the room has
// air readings and an `air_level`; the temperature big (else the humidity); "NN % <humidity>"; the
// air readings in rows of three and two, each with a dot in its own level's colour (`levels`), else
// the room's. The thin ring takes the room's overall `level` colour at 40 %, neutral without one.
void KnobUI::render_climate_() {
  const ClimateValues &c = this->climate_[this->area_()];
  if (c.level.empty() || level_color(c.level) == C_GREY) {
    lv_obj_set_style_border_color(this->ring_, lv_color_hex(C_RAIL), 0);
    lv_obj_set_style_border_opa(this->ring_, LV_OPA_COVER, 0);
  } else {
    lv_obj_set_style_border_color(this->ring_, lv_color_hex(level_color(c.level)), 0);
    lv_obj_set_style_border_opa(this->ring_, LV_OPA_40, 0);
  }
  const Reading *big = nullptr, *humidity = nullptr;
  std::vector<const Reading *> air;
  for (const auto &r : c.readings) {
    if (r.key == "temp")
      big = &r;
    else if (r.key == "humidity")
      humidity = &r;
    else
      air.push_back(&r);
  }
  if (big == nullptr) {
    big = humidity;  // no temperature: the humidity is the big number
    humidity = nullptr;
  }
  // The verdict is the air's (`air_level`): temperature and humidity have their own lines.
  const bool verdict = !c.air_level.empty() && !air.empty();
  show(this->k_verdict_, verdict);
  if (verdict) {
    const std::string key = "level_" + c.air_level;
    set_text(this->k_verdict_, "● " + this->str_(key.c_str(), c.air_level.c_str()));
    lv_obj_set_style_text_color(this->k_verdict_, lv_color_hex(level_color(c.air_level)), 0);
  }
  show(this->k_big_, big != nullptr || !c.known);
  set_text(this->k_big_, big != nullptr ? reading_text(*big) : "–");
  show(this->k_humidity_, humidity != nullptr);
  if (humidity != nullptr) {
    // "40 %", and the word when the model's strings carry one (`humidity`).
    const std::string word = this->str_("humidity", "");
    set_text(this->k_humidity_, reading_text(*humidity) + (word.empty() ? "" : " " + word));
  }
  // Rows of three, then two, centred; a cell is the dot, then the reading.
  static const int ROW_Y[2] = {50, 82};
  static const int COLS_3[3] = {-100, 0, 100};
  static const int COLS_2[2] = {-52, 52};
  const size_t n = std::min(air.size(), AIR_CELLS);
  for (size_t i = 0; i < AIR_CELLS; i++) {
    const bool there = i < n;
    show(this->k_cells_[i], there);
    show(this->k_dots_[i], there);
    if (!there)
      continue;
    const size_t row = i < 3 ? 0 : 1;
    const size_t in_row = row == 0 ? std::min<size_t>(n, 3) : n - 3;
    const size_t col = row == 0 ? i : i - 3;
    const int x = in_row == 3 ? COLS_3[col] : in_row == 2 ? COLS_2[col] : 0;
    set_text(this->k_cells_[i], reading_text(*air[i]));
    lv_obj_align(this->k_cells_[i], LV_ALIGN_CENTER, x + 7, ROW_Y[row]);
    lv_obj_update_layout(this->k_cells_[i]);
    lv_obj_align_to(this->k_dots_[i], this->k_cells_[i], LV_ALIGN_OUT_LEFT_MID, -6, 0);
    auto own = c.levels.find(air[i]->key);
    const std::string &level = own != c.levels.end() ? own->second : c.level;
    lv_obj_set_style_bg_color(this->k_dots_[i], lv_color_hex(level_color(level)), 0);
  }
}

void KnobUI::render_menu_() {
  for (size_t i = 0; i < MENU_ITEMS; i++) {
    lv_obj_t *m = this->menu_items_[i];
    set_text(m, this->str_(MODE_KEYS[i], MODE_FALLBACKS[i]));
    const bool on = (int) i == this->menu_pick_;
    const bool enabled = this->mode_enabled_((Mode) i);
    lv_obj_set_style_bg_color(m, lv_color_hex(on ? C_ACCENT : C_CHIP), 0);
    lv_obj_set_style_text_color(m, lv_color_hex(on ? 0x000000 : enabled ? C_TEXT : C_GREY), 0);
  }
}

void KnobUI::render_radial_() {
  const size_t n = this->radial_.size();
  for (size_t i = 0; i < MAX_RADIAL; i++) {
    lv_obj_t *r = this->r_items_[i];
    if (i >= n) {
      show(r, false);
      continue;
    }
    show(r, true);
    set_text(r, this->radial_[i].label);
    // Clockwise from the top, as the knob turns.
    const float angle = -static_cast<float>(M_PI) / 2 + 2 * static_cast<float>(M_PI) * i / n;
    lv_obj_align(r, LV_ALIGN_CENTER, (int) lroundf(124 * cosf(angle)), (int) lroundf(124 * sinf(angle)));
    const bool hi = (int) i == this->pick_;
    lv_obj_set_style_bg_color(r, lv_color_hex(hi ? C_ACCENT : C_CHIP), 0);
    lv_obj_set_style_text_color(r, lv_color_hex(hi ? 0xFFFFFF : C_TEXT), 0);
  }
  if (n == 0) {
    set_text(this->r_center_, "–");
    set_text(this->r_hint_, "");
    return;
  }
  const Action &a = this->radial_[std::min<size_t>(this->pick_, n - 1)];
  set_text(this->r_center_, a.label);
  set_text(this->r_hint_, this->confirm_pending_ ? this->str_("confirm", "Confirm") : "");
}

}  // namespace esphome::knob_ui
