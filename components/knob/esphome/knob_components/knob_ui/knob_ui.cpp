#include "knob_ui.h"

#include <algorithm>
#include <cmath>
#include <cstring>

#include "esphome/components/api/api_server.h"
#include "esphome/components/json/json_util.h"
#include "esphome/core/hal.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"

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

// The Ramka's colours (catalog components/ramka), the same colour for the same meaning:
// - volume and the accent (highlights, the picker's row): --primary-color of now-playing-card.js's
//   volume bar, which the Ramka's palette gives as blue, graph-color-1 #5b8def;
// - light brightness: amber, graph-color-2 #f5c542 (lib/colours.js "amber");
// - offline and errors: red, graph-color-3 #ff7a5c;
// - air levels (lib/climate-widgets.js THRESHOLD), for the Air view when it comes (no view draws
//   them yet): good green graph-color-9 #5be37a, fair #f5c542, poor #ff6b5c;
// - background black (the Ramka's dark mode, darker for the night), text the dark mode's primary
//   text #e1e1e1, secondary #9aa0a6 (plants-card.js --neutral).
static constexpr uint32_t C_BG = 0x000000;
static constexpr uint32_t C_TEXT = 0xE1E1E1;
static constexpr uint32_t C_MUTED = 0x9AA0A6;
static constexpr uint32_t C_CHIP = 0x1C1F24;
static constexpr uint32_t C_GREY = 0x3A3D42;
static constexpr uint32_t C_ACCENT = 0x5B8DEF;
static constexpr uint32_t C_MEDIA = 0x5B8DEF;
static constexpr uint32_t C_LIGHT = 0xF5C542;
static constexpr uint32_t C_OFFLINE = 0xFF7A5C;

static const char *const HOME_ID = "_home";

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
  this->last_pref_ = global_preferences->make_preference<LastView>(fnv1_hash("knob_last_view"));
  if (!this->last_pref_.load(&this->last_)) {
    memset(&this->last_, 0, sizeof(this->last_));
  }
  this->last_.area[sizeof(this->last_.area) - 1] = 0;
  this->last_.view[sizeof(this->last_.view) - 1] = 0;
  this->apply_backlight_();
}

void KnobUI::dump_config() {
  ESP_LOGCONFIG(TAG, "Knob UI (protocol v%d):", PROTOCOL_VERSION);
  ESP_LOGCONFIG(TAG, "  Model limit: %u bytes (warn above %u)", (unsigned) MAX_MODEL_BYTES,
                (unsigned) MODEL_WARN_BYTES);
  ESP_LOGCONFIG(TAG, "  Last view: '%s' '%s'", this->last_.area, this->last_.view);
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
  this->send_(this->turn_, this->last_turn_send_ms_, false);
  this->send_(this->focus_, this->last_focus_send_ms_, false);
  if (this->test_duty_ >= 0 && now - this->test_duty_since_ms_ >= TEST_DUTY_MS) {
    ESP_LOGI(TAG, "backlight test duty ended after %u s", (unsigned) (TEST_DUTY_MS / 1000));
    this->end_test_duty_();
  }
  if (this->screen_ == Screen::ACTIVE && this->dim_after_s_ > 0 && this->test_duty_ < 0 &&
      lv_display_get_inactive_time(nullptr) > this->dim_after_s_ * 1000)
    this->set_screen_(Screen::DIM);
}

void KnobUI::check_online_() {
  bool online = false;
#ifdef USE_API
  online = api::global_api_server != nullptr && api::global_api_server->is_connected_with_state_subscription();
#endif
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
  this->render_();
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
  const std::string keep_area = this->area_();
  const std::string keep_view = this->level_ == Level::ROOM ? this->view_name_() : "";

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
      if (view == "media" || view == "light")  // the views this firmware draws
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
  ESP_LOGI(TAG, "model v%d: %u carousel entries, lang %s", this->version_seen_, (unsigned) this->carousel_.size(),
           str_of(root["lang"]).c_str());

  this->model_ok_ = !this->carousel_.empty();
  this->overlay_ = Overlay::NONE;
  if (!this->started_ && this->model_ok_) {
    this->started_ = true;  // the first model since boot: the start view
    this->apply_start_view_(true);
  } else {
    this->go_to_(keep_area, keep_view);  // the same place, if the new model still has it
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
    // `player` and `player_state` (the state translated through the model's strings); an older
    // integration sends only `playing`, "<name> · <state>" untranslated.
    const std::string player = str_of(ov["player"]);
    const std::string player_state = str_of(ov["player_state"]);
    this->ov_playing_ = cut_label(player.empty() || player_state.empty()
                                      ? str_of(ov["playing"])
                                      : player + " · " + this->state_text_(player_state));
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
  ESP_LOGI(TAG, "settings: dim after %u s to %d%%, active %d%%, start %s, steps %d/%d", (unsigned) this->dim_after_s_,
           this->dim_level_, this->active_level_, this->start_view_.c_str(), this->volume_step_,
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
  // Values cached from an earlier visit may be stale: the next turn waits for this focus's push.
  this->fresh_.clear();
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
  const Entry *e = this->entry_ptr_();
  return e != nullptr ? e->id : std::string(HOME_ID);
}

std::string KnobUI::view_name_() const {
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

void KnobUI::go_to_(const std::string &area, const std::string &view) {
  this->overlay_ = Overlay::NONE;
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

void KnobUI::apply_start_view_(bool boot) {
  const std::string &start = this->start_view_;
  if (start == "last") {
    if (boot)
      this->go_to_(this->last_.area, this->last_.view);
  } else if (start == HOME_ID) {
    this->go_to_(HOME_ID, "");
  } else {
    const size_t slash = start.find('/');
    if (slash == std::string::npos) {
      ESP_LOGW(TAG, "start view '%s' is not last, _home or <area>/<view>", start.c_str());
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
  const std::string view = this->level_ == Level::ROOM ? this->view_name_() : "";
  if (area == this->last_.area && view == this->last_.view)
    return;
  memset(&this->last_, 0, sizeof(this->last_));
  strncpy(this->last_.area, area.c_str(), sizeof(this->last_.area) - 1);
  strncpy(this->last_.view, view.c_str(), sizeof(this->last_.view) - 1);
  this->last_pref_.save(&this->last_);  // written to flash with ESPHome's flash_write_interval
}

// --- input --------------------------------------------------------------------------------------

void KnobUI::step(int delta) {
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
    case Overlay::SCENES: {
      const std::string area = this->area_();
      const int n = this->overlay_ == Overlay::SOURCES ? this->sources_[area].size() : this->scenes_[area].size();
      this->pick_ = std::max(0, std::min(n - 1, this->pick_ + delta));
      this->render_();
      return;
    }
    case Overlay::NONE:
      break;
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
  // Online, a turn acts on Home Assistant's current value: until this view's push arrives, the
  // detents wait (PENDING_TURN_MS). Offline, the cached value moves locally; nothing is sent.
  if (this->online_ && this->fresh_.count(key) == 0) {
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
      this->overlay_ = Overlay::NONE;
      this->confirm_pending_ = false;
      this->render_();
    } else if (this->level_ == Level::ROOM) {
      this->level_ = Level::CAROUSEL;
      this->after_move_();
    }
    return;
  }
  if (this->overlay_ != Overlay::NONE)
    return;
  const int delta = dir == LV_DIR_LEFT ? 1 : dir == LV_DIR_RIGHT ? -1 : 0;
  if (delta == 0)
    return;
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

void KnobUI::on_tap_(lv_obj_t *target) {
  if (!this->model_ok_)
    return;
  const std::string area = this->area_();
  if (target == this->picker_cont_) {
    this->select_pick_();
  } else if (target == this->radial_cont_) {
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
    this->emit_(area, "media", "tap", "prev", 0);
  } else if (target == this->m_buttons_[1]) {
    this->emit_(area, "media", "tap", "play", 0);
  } else if (target == this->m_buttons_[2]) {
    this->emit_(area, "media", "tap", "next", 0);
  } else {
    for (size_t i = 0; i < MAX_RADIAL; i++) {
      if (target == this->r_items_[i] && i < this->radial_.size()) {
        if ((int) i != this->pick_)
          this->confirm_pending_ = false;
        this->pick_ = i;
        this->run_radial_();
        return;
      }
    }
  }
}

void KnobUI::on_long_press_() {
  if (!this->model_ok_ || this->overlay_ != Overlay::NONE || this->level_ != Level::ROOM ||
      this->view_name_() != "media")
    return;
  if (!this->sources_[this->area_()].empty())  // a player without a source list has no picker
    this->open_picker_(Overlay::SOURCES);
}

void KnobUI::open_radial_() {
  this->radial_.clear();
  const std::string area = this->area_();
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
  const std::string area = this->area_();
  this->overlay_ = which;
  this->pick_ = 0;
  if (which == Overlay::SOURCES) {
    const auto &list = this->sources_[area];
    auto it = std::find(list.begin(), list.end(), this->media_[area].source);
    if (it != list.end())
      this->pick_ = it - list.begin();
  } else {
    const auto &list = this->scenes_[area];
    for (size_t i = 0; i < list.size(); i++)
      if (list[i].id == this->light_[area].scene)
        this->pick_ = i;
  }
  this->render_();
}

void KnobUI::select_pick_() {
  const std::string area = this->area_();
  const std::string view = this->view_name_();
  if (this->overlay_ == Overlay::SOURCES) {
    const auto &list = this->sources_[area];
    if (this->pick_ < (int) list.size()) {
      this->emit_(area, view, "action", "source:" + list[this->pick_], 0);
      this->media_[area].source = list[this->pick_];
    }
  } else if (this->overlay_ == Overlay::SCENES) {
    const auto &list = this->scenes_[area];
    if (this->pick_ < (int) list.size()) {
      this->emit_(area, view, "action", list[this->pick_].id, 0);
      this->light_[area].scene = list[this->pick_].id;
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
      if (target == self->media_cont_)
        self->on_long_press_();
      break;
    case LV_EVENT_PRESSED:
      if (target == self->shield_) {
        self->shield_pressed_ = true;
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

  // Carousel: the Apartment entry shows the headline, a room its name and views.
  this->carousel_cont_ = this->container_(this->scr_, true);
  this->c_title_ = this->label_(this->carousel_cont_, this->font_medium_, C_TEXT, -70, 260);
  this->c_big_ = this->label_(this->carousel_cont_, this->font_large_, C_TEXT, -5, 0);
  this->c_line1_ = this->label_(this->carousel_cont_, this->font_small_, C_MUTED, 50, 250);
  this->c_line2_ = this->label_(this->carousel_cont_, this->font_small_, C_MUTED, 82, 230);

  // Media: title, artist, source, volume, the three buttons; a long press opens the input picker.
  this->media_cont_ = this->container_(this->scr_, true);
  lv_obj_add_event_cb(this->media_cont_, event_cb_, LV_EVENT_LONG_PRESSED, this);
  // Under the area's name: the title (one line) and the source (one short line), then the volume.
  this->m_title_ = this->label_(this->media_cont_, this->font_medium_, C_TEXT, -80, 240);
  this->m_source_ = this->label_(this->media_cont_, this->font_small_, C_MUTED, -48, 200);
  this->m_volume_ = this->label_(this->media_cont_, this->font_large_, C_TEXT, 14, 0);
  static const char *const ICONS[3] = {LV_SYMBOL_PREV, LV_SYMBOL_PLAY, LV_SYMBOL_NEXT};
  for (int i = 0; i < 3; i++) {
    lv_obj_t *b = lv_button_create(this->media_cont_);
    lv_obj_remove_style_all(b);
    lv_obj_set_size(b, 62, 62);
    lv_obj_align(b, LV_ALIGN_CENTER, (i - 1) * 78, 102);
    lv_obj_set_style_radius(b, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(b, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(b, lv_color_hex(C_CHIP), 0);
    lv_obj_set_style_bg_color(b, lv_color_hex(C_GREY), LV_STATE_PRESSED);
    lv_obj_remove_flag(b, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_remove_flag(b, LV_OBJ_FLAG_GESTURE_BUBBLE);
    lv_obj_add_flag(b, LV_OBJ_FLAG_EVENT_BUBBLE);  // a long press on a button still opens the picker
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_SHORT_CLICKED, this);
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_GESTURE, this);
    lv_obj_t *icon = lv_label_create(b);
    lv_obj_set_style_text_font(icon, &lv_font_montserrat_28, 0);
    lv_obj_set_style_text_color(icon, lv_color_hex(C_TEXT), 0);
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

  // Picker (inputs or scenes): five rows around the highlighted one; turn = highlight, tap = select.
  this->picker_cont_ = this->container_(this->scr_, true);
  lv_obj_set_style_bg_color(this->picker_cont_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->picker_cont_, LV_OPA_COVER, 0);
  this->p_header_ = this->label_(this->picker_cont_, this->font_small_, C_MUTED, -124, 200);
  for (int i = 0; i < 5; i++) {
    const bool mid = i == 2;
    lv_obj_t *r = this->label_(this->picker_cont_, mid ? this->font_medium_ : this->font_small_,
                               mid ? 0xFFFFFF : C_MUTED, (i - 2) * 46, mid ? 250 : 220);
    if (mid) {
      lv_obj_set_style_bg_opa(r, LV_OPA_COVER, 0);
      lv_obj_set_style_bg_color(r, lv_color_hex(C_ACCENT), 0);
      lv_obj_set_style_radius(r, 18, 0);
      lv_obj_set_style_pad_ver(r, 4, 0);
      lv_obj_set_style_pad_hor(r, 10, 0);
    }
    this->p_rows_[i] = r;
  }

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
    this->r_items_[i] = r;
  }
  this->r_center_ = this->label_(this->radial_cont_, this->font_medium_, C_TEXT, -12, 170);
  this->r_hint_ = this->label_(this->radial_cont_, this->font_small_, C_ACCENT, 28, 170);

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
  set_text(this->offline_, this->str_("offline", "Offline"));
  show(this->offline_, !this->online_);
  const bool views = this->model_ok_;
  const bool room = views && this->level_ == Level::ROOM;
  const std::string view = this->view_name_();
  show(this->message_, !views);
  show(this->carousel_cont_, views && !room);
  show(this->media_cont_, room && view == "media");
  show(this->light_cont_, room && view == "light");
  show(this->arc_, room);
  show(this->top_, room);
  show(this->picker_cont_, views && (this->overlay_ == Overlay::SOURCES || this->overlay_ == Overlay::SCENES));
  show(this->radial_cont_, views && this->overlay_ == Overlay::ACTIONS);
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
    set_text(this->top_, e->label);
    render_dots_(e->views.size(), this->view_);
    if (view == "media")
      this->render_media_();
    else
      this->render_light_();
  } else {
    render_dots_(this->carousel_.size(), this->entry_);
    this->render_carousel_();
  }
  if (this->overlay_ == Overlay::SOURCES || this->overlay_ == Overlay::SCENES)
    this->render_picker_();
  else if (this->overlay_ == Overlay::ACTIONS)
    this->render_radial_();
}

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
    show(this->c_line2_, true);
    lv_obj_align(this->c_line1_, LV_ALIGN_CENTER, 0, 50);
  } else {
    lv_obj_align(this->c_title_, LV_ALIGN_CENTER, 0, -16);
    std::string views;
    for (const auto &v : e->views)
      views += (views.empty() ? "" : " · ") + this->str_(v.c_str(), v == "media" ? "Media" : "Light");
    set_text(this->c_line1_, views);
    lv_obj_align(this->c_line1_, LV_ALIGN_CENTER, 0, 26);
    show(this->c_big_, false);
    show(this->c_line2_, false);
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

void KnobUI::render_picker_() {
  const std::string area = this->area_();
  std::vector<std::string> rows;
  if (this->overlay_ == Overlay::SOURCES) {
    set_text(this->p_header_, this->str_("inputs", "Input"));
    for (const auto &s : this->sources_[area])
      rows.push_back(cut_label(s));
  } else {
    set_text(this->p_header_, this->str_("scenes", "Scenes"));
    for (const auto &s : this->scenes_[area])
      rows.push_back(s.label);
  }
  for (int i = 0; i < 5; i++) {
    const int row = this->pick_ + i - 2;
    const bool there = row >= 0 && row < (int) rows.size();
    show(this->p_rows_[i], there);
    if (there)
      set_text(this->p_rows_[i], rows[row]);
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
