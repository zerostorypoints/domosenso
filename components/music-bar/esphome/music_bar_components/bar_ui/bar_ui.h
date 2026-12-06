#pragma once

#include <map>
#include <string>

#include <lvgl.h>

#include "esphome/components/font/font.h"
#include "esphome/components/json/json_util.h"
#include "esphome/components/light/light_state.h"
#include "esphome/components/online_image/online_image.h"
#include "esphome/components/time/real_time_clock.h"
#include "esphome/core/automation.h"
#include "esphome/core/component.h"

#include "input.h"
#include "now_playing.h"
#include "rotation.h"

namespace esphome::bar_ui {

// Protocol v1 of the music bar (SPEC-063, "Protocol"; domosenso_frame's bar_model.py and
// bar_runtime.py hold the other end). The bar's layout class; a model of another class is drawn
// anyway (the content does not depend on the class) and logged.
static constexpr int PROTOCOL_VERSION = 1;
static constexpr const char *SCREEN_CLASS = "bar-1920x480";
// The largest model the bar takes; a larger one is refused and the previous one kept (as
// SPEC-059). Home Assistant cuts its model to fit before sending (bar_model._cut).
static constexpr size_t MAX_MODEL_BYTES = 32768;
static constexpr size_t MODEL_WARN_BYTES = 24576;
// `hello` (kind hello, target the protocol version): HELLO_DELAY_MS after Home Assistant
// connected and subscribed, again HELLO_CHECK_MS after the connection (a lost first hello would
// leave a reconnected bar with its old model unnoticed), then every HELLO_RETRY_MS while no model
// came, at most HELLO_RETRIES times per connection (the knob's scheme, SPEC-059).
static constexpr uint32_t HELLO_DELAY_MS = 1000;
static constexpr uint32_t HELLO_CHECK_MS = 5000;
static constexpr uint32_t HELLO_RETRY_MS = 30000;
static constexpr uint8_t HELLO_RETRIES = 10;
// Home Assistant's port when the bar derives its URL from the API connection (no ha_url).
static constexpr int HA_DEFAULT_PORT = 8123;
// Without Home Assistant this long, a lit screen dims (SPEC-063 "States": last content, the
// "offline" mark, then dim).
static constexpr uint32_t OFFLINE_DIM_MS = 60000;
// While woken by touch (whatever Home Assistant's mode is meanwhile), each touch keeps the screen
// lit for wake_s after it and sends `wake` again at most this often (Home Assistant restarts its
// wake_s on each).
static constexpr uint32_t WAKE_RESEND_MS = 5000;
// version_seen_ of a model whose `v` is missing or not an integer.
static constexpr int VERSION_NOT_INTEGER = -2147483647 - 1;

// bar_set_settings (bar_runtime.settings): the home's values, these defaults until they come
// (the plan's Global Constraints).
struct Settings {
  int dim_level{40};      // % backlight when dimmed
  int wake_s{30};         // a touch keeps the screen on this long
  int off_hold_s{120};    // dimmed this long after the last listener left (Home Assistant decides)
  int volume_step{1};     // a tap on the volume bar's ends
  int max_gesture{10};    // the largest change one gesture makes
  int ceiling{60};        // the bar never raises the volume above this
  int component_s{3};     // the System page's dwell per component
  int overview_s{4};      // the System page's overview dwell
};

enum class ScreenMode : uint8_t { ON, DIM, OFF };

class BarUI : public Component {
 public:
  void set_backlight(light::LightState *backlight) { this->backlight_ = backlight; }
  void set_clock(time::RealTimeClock *clock) { this->now_playing_.set_clock(clock); }
  void set_cover(online_image::OnlineImage *cover) { this->cover_ = cover; }
  void set_ha_url(const std::string &url);
  void set_fonts(font::Font *title_xl, font::Font *title_l, font::Font *title_m, font::Font *title_s,
                 font::Font *artist, font::Font *album, font::Font *small, font::Font *glyph);
  void set_right_fonts(font::Font *label, font::Font *serif);
  void add_on_input_callback(std::function<void(std::string, std::string, int)> &&callback) {
    this->input_callback_.add(std::move(callback));
  }

  // The four API actions of the protocol (protocol.yaml).
  void set_model(const std::string &json);
  void set_values(const std::string &json);
  void set_settings(const std::string &json);
  void set_screen(const std::string &mode);
  // An API client connected (api on_client_connected): hello is due. `address` is the client's IP;
  // without ha_url the cover's HA-relative URL is fetched from it on HA_DEFAULT_PORT, but only when
  // `info` starts with "Home Assistant" (an `esphome logs` client keeps the base it had).
  void client_connected(const std::string &info, const std::string &address);

  // One event esphome.bar_input {bar, kind, target, value}; only while Home Assistant is
  // connected (nothing is queued offline). Kinds: hello, tap, volume, wake, screen.
  void emit(const std::string &kind, const std::string &target, int value);

  // A touch began (Input): true when it only wakes the screen (dimmed or dark: full brightness
  // for wake_s and a `wake` event) and must do nothing else.
  bool touch_begin();
  // A tap on the right half: `tap/page` and the rotation moves on at once.
  void page_tap();

  bool online() const { return this->online_; }
  bool model_ok() const { return this->model_ok_; }
  const Settings &settings() const { return this->settings_; }
  ScreenMode screen_mode() const { return this->screen_; }
  // What the screen shows now: Home Assistant's mode, a touch's wake, the offline dim.
  ScreenMode screen_shown() const { return this->shown_; }
  const std::map<std::string, std::string> &strings() const { return this->strings_; }
  std::string str(const char *key, const char *fallback) const;
  lv_obj_t *left_half() const { return this->left_; }
  lv_obj_t *right_half() const { return this->right_; }
  NowPlaying &now_playing() { return this->now_playing_; }

  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::LATE; }

 protected:
  // The right half's share of the model and the values (system, room; readings, listeners,
  // last_played).
  void model_right_(JsonObjectConst root);
  void values_right_(JsonObjectConst root);
  void render_right_();
  // The left half's content: the player, or the last played track while nothing plays.
  PlayerValues left_values_() const;
  ScreenMode effective_() const;
  void update_screen_();

  void build_();
  void render_message_();
  void check_online_();
  void check_hello_();
  void apply_backlight_();

  // -- model, values, settings --
  int version_seen_{0};         // the `v` of the last model (VERSION_NOT_INTEGER: missing or not an integer)
  bool version_refused_{false};  // that `v` is not the integer PROTOCOL_VERSION: "Update the integration"
  bool model_ok_{false};
  std::map<std::string, std::string> strings_;
  std::string lang_;
  Settings settings_;
  PlayerValues player_;
  PlayerValues last_played_;
  RightModel right_model_;
  RightValues right_values_;
  Playlist playlist_;

  // -- connection --
  bool online_{false};
  uint32_t last_online_check_ms_{0};
  bool hello_pending_{false};
  bool hello_second_{false};
  uint32_t hello_at_ms_{0};
  uint8_t hello_retries_left_{0};
  std::string ha_url_;  // from the device file; empty: derived from the API client's address

  // -- screen --
  ScreenMode screen_{ScreenMode::ON};  // Home Assistant's (set_screen)
  ScreenMode shown_{ScreenMode::ON};   // applied: with a touch's wake and the offline dim
  uint32_t wake_until_{0};             // 0: no wake
  uint32_t wake_sent_ms_{0};
  uint32_t offline_since_{0};          // 0: online
  bool waking_{false};                 // the screen comes back because of a touch

  // -- parts --
  light::LightState *backlight_{nullptr};
  online_image::OnlineImage *cover_{nullptr};
  NowPlayingFonts fonts_;
  RightFonts right_fonts_;
  CallbackManager<void(std::string, std::string, int)> input_callback_;
  uint32_t tick_ms_{0};

  // -- widgets --
  bool built_{false};
  lv_obj_t *left_{nullptr}, *right_{nullptr};  // 960x480 each, side by side
  lv_obj_t *offline_{nullptr};  // the "Offline" mark, top right
  lv_obj_t *message_{nullptr};  // "Update the integration" over everything
  NowPlaying now_playing_;
  RightHalf right_view_;
  Input input_;
};

class InputTrigger : public Trigger<std::string, std::string, int> {
 public:
  explicit InputTrigger(BarUI *parent) {
    parent->add_on_input_callback(
        [this](std::string kind, std::string target, int value) { this->trigger(kind, target, value); });
  }
};

}  // namespace esphome::bar_ui
