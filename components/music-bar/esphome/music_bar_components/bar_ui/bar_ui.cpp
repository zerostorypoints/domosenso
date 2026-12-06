#include "bar_ui.h"

#include <algorithm>
#include <cmath>
#include <cstring>

#include "esphome/components/api/api_server.h"
#include "esphome/core/hal.h"
#include "esphome/core/log.h"

#include "palette.h"

namespace esphome::bar_ui {

static const char *const TAG = "bar";

static constexpr uint32_t TICK_MS = 200;  // the progress is checked this often; it redraws per second

static std::string str_of(JsonVariantConst v) {
  const char *s = v.as<const char *>();
  return s != nullptr ? std::string(s) : std::string();
}

// A JSON number, rounded, inside [lo, hi]; false when absent or not a number.
static bool int_in(JsonVariantConst v, int lo, int hi, int &out) {
  if (!v.is<float>())
    return false;
  const float f = v.as<float>();
  if (!std::isfinite(f))
    return false;
  out = std::max(lo, std::min(hi, (int) lroundf(f)));
  return true;
}

// --- configuration ------------------------------------------------------------------------------

void BarUI::set_ha_url(const std::string &url) {
  this->ha_url_ = url;
  while (!this->ha_url_.empty() && this->ha_url_.back() == '/')
    this->ha_url_.pop_back();
  this->now_playing_.set_base_url(this->ha_url_);
}

void BarUI::set_fonts(font::Font *title_xl, font::Font *title_l, font::Font *title_m, font::Font *title_s,
                      font::Font *artist, font::Font *album, font::Font *small, font::Font *glyph) {
  this->fonts_.title[0] = title_xl->get_lv_font();
  this->fonts_.title[1] = title_l->get_lv_font();
  this->fonts_.title[2] = title_m->get_lv_font();
  this->fonts_.title[3] = title_s->get_lv_font();
  this->fonts_.artist = artist->get_lv_font();
  this->fonts_.album = album->get_lv_font();
  this->fonts_.small = small->get_lv_font();
  this->fonts_.glyph = glyph->get_lv_font();
}

// --- life cycle ---------------------------------------------------------------------------------

void BarUI::setup() {
  if (this->cover_ != nullptr)
    this->now_playing_.set_cover_image(this->cover_);
  this->apply_backlight_();
}

void BarUI::dump_config() {
  ESP_LOGCONFIG(TAG, "Music bar UI (protocol v%d, class %s):", PROTOCOL_VERSION, SCREEN_CLASS);
  ESP_LOGCONFIG(TAG, "  Model limit: %u bytes (warn above %u)", (unsigned) MAX_MODEL_BYTES,
                (unsigned) MODEL_WARN_BYTES);
  ESP_LOGCONFIG(TAG, "  Home Assistant URL: %s",
                this->ha_url_.empty() ? "from the API client's address" : this->ha_url_.c_str());
}

void BarUI::loop() {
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
  this->check_hello_();
  if (now - this->tick_ms_ >= TICK_MS) {
    this->tick_ms_ = now;
    if (this->screen_ != ScreenMode::OFF)
      this->now_playing_.tick();
  }
}

void BarUI::build_() {
  this->built_ = true;
  lv_display_t *disp = lv_display_get_default();
  lv_display_set_theme(disp, lv_theme_default_init(disp, lv_color_hex(C_ACCENT), lv_color_hex(C_ACCENT), true,
                                                   this->fonts_.small));
  lv_obj_t *scr = lv_screen_active();
  lv_obj_set_style_bg_color(scr, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);
  lv_obj_set_scrollable(scr, false);

  // The frame's two halves (SPEC-063, "Screens": 960 | 960). Each is a plain container its owner
  // fills: the left now playing, the right the rotation (Task 9).
  for (lv_obj_t **half : {&this->left_, &this->right_}) {
    lv_obj_t *c = lv_obj_create(scr);
    lv_obj_remove_style_all(c);
    lv_obj_set_size(c, HALF_W, HALF_H);
    lv_obj_set_pos(c, half == &this->left_ ? 0 : HALF_W, 0);
    lv_obj_set_scrollable(c, false);
    lv_obj_set_clickable(c, false);
    *half = c;
  }
  this->now_playing_.build(this->left_, this->fonts_);

  // "Offline" while Home Assistant is not connected: the last content stays (SPEC-063, "States").
  this->offline_ = lv_label_create(scr);
  lv_obj_set_style_text_font(this->offline_, this->fonts_.small, 0);
  lv_obj_set_style_text_color(this->offline_, lv_color_hex(C_OFFLINE), 0);
  lv_obj_align(this->offline_, LV_ALIGN_TOP_RIGHT, -24, 12);
  lv_label_set_text(this->offline_, "");

  // A model this firmware cannot read: the message over everything.
  this->message_ = lv_label_create(scr);
  lv_obj_set_size(this->message_, 2 * HALF_W, HALF_H);
  lv_obj_set_pos(this->message_, 0, 0);
  lv_obj_set_style_bg_color(this->message_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->message_, LV_OPA_COVER, 0);
  lv_obj_set_style_text_font(this->message_, this->fonts_.artist, 0);
  lv_obj_set_style_text_color(this->message_, lv_color_hex(C_TEXT), 0);
  lv_obj_set_style_text_align(this->message_, LV_TEXT_ALIGN_CENTER, 0);
  lv_obj_set_style_pad_top(this->message_, (HALF_H - lv_font_get_line_height(this->fonts_.artist)) / 2, 0);
  lv_label_set_text(this->message_, "");
  lv_obj_set_hidden(this->message_, true);

  this->now_playing_.show(this->player_, this->strings_);
  this->render_message_();
}

void BarUI::render_message_() {
  if (!this->built_)
    return;
  if (this->version_seen_ != 0 && this->version_seen_ != PROTOCOL_VERSION) {
    char buf[96];
    snprintf(buf, sizeof(buf), "Update the integration (model v%d, bar v%d)", this->version_seen_, PROTOCOL_VERSION);
    lv_label_set_text(this->message_, buf);
    lv_obj_set_hidden(this->message_, false);
  } else {
    lv_obj_set_hidden(this->message_, true);
  }
  lv_label_set_text(this->offline_, this->online_ ? "" : this->str("offline", "Offline").c_str());
}

std::string BarUI::str(const char *key, const char *fallback) const {
  auto it = this->strings_.find(key);
  return it != this->strings_.end() && !it->second.empty() ? it->second : std::string(fallback);
}

// --- protocol: down -----------------------------------------------------------------------------

void BarUI::set_model(const std::string &json) {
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
    this->render_message_();
    return;
  }
  const std::string cls = str_of(root["class"]);
  if (cls != SCREEN_CLASS)
    ESP_LOGW(TAG, "model for class '%s', this bar is %s: drawn as %s", cls.c_str(), SCREEN_CLASS, SCREEN_CLASS);
  this->lang_ = str_of(root["lang"]);
  this->strings_.clear();
  for (JsonPairConst kv : root["strings"].as<JsonObjectConst>())
    this->strings_[kv.key().c_str()] = str_of(kv.value());
  this->model_right_(root);
  this->model_ok_ = true;
  this->hello_retries_left_ = 0;
  ESP_LOGD(TAG, "model: lang %s, %u strings", this->lang_.c_str(), (unsigned) this->strings_.size());
  if (this->built_)
    this->now_playing_.show(this->player_, this->strings_);  // the state words may have changed
  this->render_message_();
}

void BarUI::set_values(const std::string &json) {
  JsonDocument doc = json::parse_json(json);
  JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) {
    ESP_LOGW(TAG, "values are not a JSON object");
    return;
  }
  parse_player(root["player"].as<JsonObjectConst>(), this->player_);
  ESP_LOGV(TAG, "values: %s '%s'", this->player_.state.c_str(), this->player_.title.c_str());
  this->values_right_(root);
  if (this->built_)
    this->now_playing_.show(this->player_, this->strings_);
}

void BarUI::set_settings(const std::string &json) {
  JsonDocument doc = json::parse_json(json);
  JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) {
    ESP_LOGW(TAG, "settings are not a JSON object");
    return;
  }
  // Another version is logged but still applied: settings are flat numbers with defaults, each
  // read only if present and clamped, so a newer or older integration cannot break the screen with
  // them (unlike the model, whose shape the drawing depends on).
  if ((root["v"] | 0) != PROTOCOL_VERSION)
    ESP_LOGW(TAG, "settings of protocol v%d, this firmware speaks v%d", root["v"] | 0, PROTOCOL_VERSION);
  Settings &s = this->settings_;
  // The ranges of domosenso_frame's bar_config.GROUPS: a value outside is clamped, not refused.
  int_in(root["dim_level"], 0, 100, s.dim_level);
  int_in(root["wake_s"], 1, 3600, s.wake_s);
  int_in(root["off_hold_s"], 0, 86400, s.off_hold_s);
  int_in(root["volume_step"], 1, 20, s.volume_step);
  int_in(root["max_gesture"], 1, 100, s.max_gesture);
  int_in(root["ceiling"], 0, 100, s.ceiling);
  int_in(root["component_s"], 1, 60, s.component_s);
  int_in(root["overview_s"], 1, 60, s.overview_s);
  ESP_LOGI(TAG, "settings: dim %d%%, wake %d s, off hold %d s, volume step %d, max %d, ceiling %d, dwell %d/%d s",
           s.dim_level, s.wake_s, s.off_hold_s, s.volume_step, s.max_gesture, s.ceiling, s.component_s, s.overview_s);
  this->apply_backlight_();
}

void BarUI::set_screen(const std::string &mode) {
  ESP_LOGI(TAG, "set_screen: %s", mode.c_str());
  if (mode == "on")
    this->screen_ = ScreenMode::ON;
  else if (mode == "dim")
    this->screen_ = ScreenMode::DIM;
  else if (mode == "off")
    this->screen_ = ScreenMode::OFF;
  else {
    ESP_LOGW(TAG, "screen mode '%s' unknown (on, dim, off)", mode.c_str());
    return;
  }
  this->apply_backlight_();
}

// The backlight for the mode: on full, dim at dim_level, off dark. What the dimmed screen shows
// (the last played) and a touch's wake are the next task's.
void BarUI::apply_backlight_() {
  if (this->backlight_ == nullptr)
    return;
  auto call = this->backlight_->make_call();
  if (this->screen_ == ScreenMode::OFF || (this->screen_ == ScreenMode::DIM && this->settings_.dim_level == 0)) {
    call.set_state(false);
  } else {
    call.set_state(true);
    call.set_brightness(this->screen_ == ScreenMode::ON ? 1.0f : this->settings_.dim_level / 100.0f);
  }
  call.set_transition_length(0);
  call.perform();
}

// --- protocol: up -------------------------------------------------------------------------------

void BarUI::emit(const std::string &kind, const std::string &target, int value) {
  this->check_online_();
  if (!this->online_)
    return;  // offline: nothing sent, nothing queued
  ESP_LOGD(TAG, "event %s target=%s value=%d", kind.c_str(), target.c_str(), value);
  this->input_callback_.call(kind, target, value);
}

void BarUI::check_online_() {
  bool online = false;
#ifdef USE_API
  online = api::global_api_server != nullptr && api::global_api_server->is_connected_with_state_subscription();
#endif
  if (online == this->online_)
    return;
  this->online_ = online;
  this->last_online_check_ms_ = millis();
  ESP_LOGI(TAG, "%s", online ? "online" : "offline: nothing is sent until Home Assistant is back");
  if (online && this->hello_pending_)
    this->hello_at_ms_ = millis() + HELLO_DELAY_MS;  // events reach Home Assistant once it subscribed
  this->render_message_();
}

void BarUI::client_connected(const std::string &address) {
  ESP_LOGD(TAG, "Home Assistant connected from %s: hello in %u ms", address.c_str(), (unsigned) HELLO_DELAY_MS);
  this->hello_pending_ = true;
  this->hello_second_ = true;
  this->hello_at_ms_ = millis() + HELLO_DELAY_MS;
  this->hello_retries_left_ = HELLO_RETRIES;
  if (this->ha_url_.empty() && !address.empty()) {
    // The API client is Home Assistant; its web server listens on the same address (a container
    // install's default port). A device file sets ha_url when it does not.
    const bool v6 = address.find(':') != std::string::npos;
    char port[8];
    snprintf(port, sizeof(port), "%d", HA_DEFAULT_PORT);
    this->now_playing_.set_base_url(std::string("http://") + (v6 ? "[" : "") + address + (v6 ? "]" : "") + ":" +
                                    port);
  }
}

// The hello of this connection, a second one at HELLO_CHECK_MS, then the retries while the bar
// has no model.
void BarUI::check_hello_() {
  if (!this->hello_pending_ && !this->hello_second_ && this->hello_retries_left_ == 0)
    return;
  if ((int32_t) (millis() - this->hello_at_ms_) < 0)
    return;
  this->check_online_();  // fresh, not the last 500 ms poll; a new subscription moves hello_at_ms_
  const uint32_t now = millis();
  if (!this->online_ || (int32_t) (now - this->hello_at_ms_) < 0)
    return;  // still due: sent once Home Assistant subscribed
  if (this->hello_pending_) {
    this->hello_pending_ = false;
    this->hello_at_ms_ = now + HELLO_CHECK_MS - HELLO_DELAY_MS;
  } else if (this->hello_second_) {
    this->hello_second_ = false;
    this->hello_at_ms_ = now + HELLO_RETRY_MS;
    if (this->model_ok_)
      this->hello_retries_left_ = 0;
    else if (this->hello_retries_left_ > 0)
      this->hello_retries_left_--;
    ESP_LOGD(TAG, "hello again, %u s after the connection", (unsigned) (HELLO_CHECK_MS / 1000));
  } else if (this->model_ok_) {
    this->hello_retries_left_ = 0;  // the model came: no more retries on this connection
    return;
  } else {
    this->hello_retries_left_--;
    this->hello_at_ms_ = now + HELLO_RETRY_MS;
    ESP_LOGW(TAG, "no model yet: hello again (%u retries left)", (unsigned) this->hello_retries_left_);
  }
  this->emit("hello", std::to_string(PROTOCOL_VERSION), 0);
}

// --- the right half (Task 9) --------------------------------------------------------------------

// The model's system and room, the values' readings, listeners and last_played: read by the
// rotation, the Room page and the dimmed screen. Until then the right half stays empty.
void BarUI::model_right_(JsonObjectConst root) {}
void BarUI::values_right_(JsonObjectConst root) {}

}  // namespace esphome::bar_ui
