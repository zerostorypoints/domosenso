#pragma once

#include <map>
#include <set>
#include <string>
#include <vector>

#include <lvgl.h>

#include "esphome/components/font/font.h"
#include "esphome/components/json/json_util.h"
#include "esphome/components/light/addressable_light.h"
#include "esphome/components/light/light_state.h"
#include "esphome/components/sensor/sensor.h"
#include "esphome/core/automation.h"
#include "esphome/core/component.h"
#include "esphome/core/preferences.h"
#ifdef USE_OTA_STATE_LISTENER
#include "esphome/components/ota/ota_backend.h"
#endif

#include "launcher.h"
#include "wheel.h"

namespace esphome::knob_ui {

// Protocol v2 (SPEC-059, the sofa remote: the knob's own room; the integration's const.py holds the
// same numbers).
static constexpr int PROTOCOL_VERSION = 2;
static constexpr size_t MAX_HOME = 16;       // Home's subpages: the overview, then the other rooms
static constexpr size_t MAX_SHORTCUTS = 24;  // the room's 12, then the apartment's 12
static constexpr size_t MAX_SCENES = 24;  // the picker scrolls
static constexpr size_t MAX_SOURCES = 8;
static constexpr size_t MAX_SCREENS = 8;  // a Screen app's pages (the integration cuts to these)
static constexpr size_t MAX_SCREEN_APPS = 3;  // Screen apps, one per screen (SPEC-059 amendment 26)
static constexpr size_t MAX_LABEL = 48;  // characters (code points), not bytes; source names arrive whole
// The largest model the knob takes; a larger one is refused and the previous one kept. The
// limits above give 3-8 KB for a real home; 32 KiB leaves room. The integration may warn above
// MODEL_WARN_BYTES.
static constexpr size_t MAX_MODEL_BYTES = 32768;
static constexpr size_t MODEL_WARN_BYTES = 24576;
// `hello` (kind hello, target PROTOCOL_VERSION): once per Home Assistant connection, HELLO_DELAY_MS
// after the connection or its state subscription, whichever is later (Home Assistant subscribes to
// the knob's events right after its states). HA's ESPHome integration keeps a knob with deep sleep
// available across a disconnect, so the integration learns of a reboot or a wake only from this.
// The safety net: HELLO_CHECK_MS after the connection, hello again, always (a knob that reconnects
// without a reboot keeps its old model, so a lost first hello would go unnoticed; the integration
// debounces hellos within 2 s, and this one is outside that). Then, while there is no model, every
// HELLO_RETRY_MS, at most HELLO_RETRIES times per connection.
static constexpr uint32_t HELLO_DELAY_MS = 1000;
static constexpr uint32_t HELLO_CHECK_MS = 5000;
static constexpr uint32_t HELLO_RETRY_MS = 30000;
static constexpr uint8_t HELLO_RETRIES = 10;
// The lowest backlight duty: dim level 1 % is this duty. 0.3 % (was 2 %, too bright at dim 1 %),
// accepted by the owner on the unit 2026-11-29. The LEDC runs at 20 kHz with 11 bits (80 MHz /
// 2^11 = 39 kHz is the highest frequency for 11 bits, 2^12 gives 19.5 kHz < 20 kHz), so a step is
// 1/2047 = 0.05 %; set_screen "duty:<per mille>" measures it.
static constexpr float BACKLIGHT_MIN_DUTY = 0.003f;

// One of Home's subpages: the overview (`_home`) or another room's summary.
struct HomeEntry {
  std::string id;
  std::string label;
};
struct Scene {
  std::string id;
  std::string label;
};
struct Shortcut {
  std::string id;  // the entity the integration runs
  std::string label;
  std::string icon;  // mdi:<name>; empty: the generic glyph
  bool confirm{false};
};
struct MediaValues {
  bool known{false};
  std::string state;  // Home Assistant's state: playing, paused, idle, off, unavailable...
  std::string title, artist, source;
  int volume{-1};  // 0-100, -1 unknown
  // The track's progress (Now playing's bar), seconds; -1: none (a stream, a player without it).
  // `position` is the one at `at_ms`; while playing the knob moves it on itself.
  int position{-1}, duration{-1};
  uint32_t at_ms{0};
};
// The room's sound level (the Media app's Sound subpage, values of `<room>/sound`): now and the
// last 15 minutes' min, avg and max, in `unit` (dB SPL with the board's calibration, else dBFS);
// NAN: no number.
struct SoundValues {
  bool known{false};
  float now{NAN}, min{NAN}, avg{NAN}, max{NAN};
  std::string unit;
  bool online{false};
};
// One of the Light app's targets (iteration 3a): the room's light, then its zones (Hue zones are
// light groups), each with its scenes; `on_scene` is the integration's (a tap "on" activates it).
struct LightTarget {
  std::string entity, label;
  std::vector<Scene> scenes;
  size_t pos{0};  // its place in the model's list: the values' `targets` are in that order
};
static constexpr size_t MAX_TARGETS = 6;
struct LightValues {
  int last_on{-1};  // the last brightness seen while on: an optimistic "on" shows it
  bool known{false};
  bool on{false};
  int brightness{0};  // 0-100; 0 while off
  std::string scene;
};

// One reading of a Climate & air screen, in the order the values sent them; NAN: no number now.
struct Reading {
  std::string key;  // temp, humidity, score, co2, pm2_5, voc, nox
  float value;
};
struct ClimateValues {
  bool known{false};
  std::vector<Reading> readings;
  std::string level;  // good | fair | poor, all readings (the ring); empty: no level
  std::string air_level;  // the air readings only (the verdict); empty: none sent
  std::map<std::string, std::string> levels;  // per reading, when the values carry `levels`
};

// The Screen app (values `screen` of `<room>/screen` and of the launcher): a screen that offers
// the screen contract (the catalog's Ramka). `state` is the screen it shows (an id of `screens`
// while it rotates), else off, controls, calendar or unavailable; `pausable`: the screen on now can
// be paused (false while the music holds the screen in takeover); `views`: the screen on now has
// views a swipe steps through.
struct ScreenEntry {
  std::string id, label, icon;  // icon: mdi:<name>; empty or outside the subset: the generic glyph
};
struct ScreenValues {
  bool known{false};
  std::string state;
  bool paused{false}, pausable{false}, views{false};
  std::vector<ScreenEntry> screens;
};

// A room's summary (key `summary` of `<room>/launcher` and of a Home room's `<area>/carousel`);
// NAN: not sent.
struct Summary {
  bool known{false};
  float temp{NAN}, humidity{NAN};
  std::string level;  // the room's Climate & air level; empty: none
  std::string air_level;  // its air readings' level ("● Air fair"); empty: none
  bool has_media{false};
  std::string media_state, media_title;
  bool has_light{false}, light_on{false};
  int brightness{-1};
};

// One pending event of the throttle: sent at most every SEND_INTERVAL_MS, the last value kept.
struct Pending {
  bool active{false};
  std::string area, view, kind, target;  // target: a turn's light target (its entity), else empty
  int value{0};
};

// Detents turned on a view whose values are not fresh, applied when its push arrives.
struct PendingTurn {
  bool active{false};
  std::string key;     // area/view
  std::string target;  // Light: the target the detents were turned on (another's push drops them)
  int delta{0};
  uint32_t since_ms{0};
};

// Where the knob is: the launcher or one of its apps. The ring shows the model's `apps`
// (Shortcuts, Media, Light, Screen, Home) in that order, Room before Home when the room has
// Climate & air.
enum class App : uint8_t { LAUNCHER, SHORTCUTS, MEDIA, LIGHT, ROOM, SCREEN, HOME };
static constexpr size_t APP_COUNT = 7;

// The last app (and Home's subpage, or which Screen app), kept across reboots for the start view
// "last".
struct LastView {
  char area[64];  // Home's subpage: an id of `home`; Screen: the screen's sensor
  uint8_t app;    // App
};

// What lies over an app: the input wheel (over Media's Controls), a light target's scene wheel
// (its scene line, iteration 3a) or a shortcut asking to confirm.
enum class Overlay : uint8_t { NONE, SOURCES, SCENES, CONFIRM };

// A toggle tap shown at once (optimistic) until a push confirms it: the delay is logged; a push
// that contradicts it within TOGGLE_HOLD_MS is held back, after that the knob asks again.
struct PendingToggle {
  bool active{false};
  bool expect_on{false};
  uint32_t since_ms{0};
};
// A second tap on the same target this soon after the first is ignored: Home Assistant toggles on
// the state it has, so a double tap could end where it began, or opposite to what shows.
static constexpr uint32_t TOGGLE_REPEAT_MS = 1000;

// One Screen app (SPEC-059 amendment 26): a screen the model's `screens` lists, by its sensor; its
// label (the app's name on the ring), its colour (the model's `tint`), its values and its own
// highlight and choice.
struct ScreenApp {
  std::string entity, label;
  uint32_t color{0};
  ScreenValues values;
  // The highlight a turn moves (an index of values.screens; -1: none) and the millis of its last
  // detent; 0: no choice pending. loop() sends the choice SCREEN_SETTLE_MS after the last detent.
  int pick{-1};
  uint32_t pick_at{0};
  // The choice sent last, until a push shows it (or TOGGLE_HOLD_MS): the highlight stays on it
  // rather than jumping back to a screen a push from before the choice still names.
  std::string sent;
  uint32_t sent_ms{0};
  PendingToggle toggle;  // a tap's pause or resume, shown at once (expect_on: paused)
};
enum class Screen : uint8_t { ACTIVE, DIM, OFF };

class KnobUI : public Component
#ifdef USE_OTA_STATE_LISTENER
    ,
                public ota::OTAGlobalStateListener
#endif
{
 public:
  void set_backlight(light::LightState *backlight) { this->backlight_ = backlight; }
  void set_battery(sensor::Sensor *battery) { this->battery_ = battery; }
  void set_ring(light::LightState *ring) { this->led_ring_ = ring; }
  void set_fonts(font::Font *small, font::Font *medium, font::Font *large, font::Font *icons) {
    this->font_small_ = small->get_lv_font();
    this->font_medium_ = medium->get_lv_font();
    this->font_large_ = large->get_lv_font();
    this->font_icons_ = icons->get_lv_font();
  }
  void add_on_input_callback(
      std::function<void(std::string, std::string, std::string, std::string, int)> &&callback) {
    this->input_callback_.add(std::move(callback));
  }
  void add_on_haptic_callback(std::function<void(int)> &&callback) { this->haptic_callback_.add(std::move(callback)); }
  void add_on_power_down_callback(std::function<void()> &&callback) {
    this->power_down_callback_.add(std::move(callback));
  }
  void add_on_panel_callback(std::function<void(bool)> &&callback) { this->panel_callback_.add(std::move(callback)); }

  // The battery, for the knob's own entities (ui.yaml): the trusted charge 0-100 (on_battery_'s
  // rules; NAN: none yet, or on the charger: the rail is then the charger's level), on the
  // charger (on USB or the rail rising: not "charging", which the knob cannot see), probably full
  // (on the charger 3 h without a break: an estimate), low (latched at <= 20 % until the charger
  // is seen or the estimate exceeds 30 %).
  float battery_percent() const { return this->percent_ >= 0 && !this->charging_ ? (float) this->percent_ : NAN; }
  bool battery_on_charger() const { return this->charging_; }
  bool battery_probably_full() const { return this->probably_full_; }
  bool battery_low() const { return this->low_; }
  static const char *reset_reason();
  // Deep sleep when empty (ui.yaml). early_boot, from an on_boot before any pin is set up: the
  // pins held in the last sleep are released, and a wake from the empty sleep is noted (Wi-Fi
  // then does not start until the battery is read). prepare_deep_sleep, right before
  // deep_sleep.enter: the outputs held at a safe level, the wake pins with the RTC's pull-ups.
  static void early_boot();
  static void prepare_deep_sleep();

  // The four API actions of the protocol.
  void set_model(const std::string &json);
  void set_values(const std::string &json);
  void set_settings(const std::string &json);
  void set_screen(const std::string &mode);
  // A Home Assistant client connected (protocol.yaml, api on_client_connected): hello is due.
  void client_connected();
  // One detent: +1 clockwise, -1 anticlockwise.
  void step(int delta);
  // The LED ring's frame, from its addressable_lambda effect.
  void render_ring(light::AddressableLight &it);

  void setup() override;
  void loop() override;
  void dump_config() override;
#ifdef USE_OTA_STATE_LISTENER
  void on_ota_global_state(ota::OTAState state, float progress, uint8_t error, ota::OTAComponent *component) override {
    const bool active = state == ota::OTA_STARTED || state == ota::OTA_IN_PROGRESS;
    if (active != this->ota_active_) {
      this->ota_active_ = active;
      this->apply_power_locks_();  // an OTA runs awake and fast
    }
  }
#endif
  float get_setup_priority() const override { return setup_priority::LATE; }

 protected:
  // -- model and values --
  int version_seen_{0};  // the `v` of the last model; != PROTOCOL_VERSION: "update the integration"
  bool model_ok_{false};
  bool settings_seen_{false};
  bool started_{false};  // the start view was applied once since boot
  std::map<std::string, std::string> strings_;
  // The knob's own room (empty: the device has no area, the launcher has Home only).
  std::string room_id_, room_label_;
  bool room_climate_{false};  // the Room app (the launcher's centre) has Climate & air
  std::vector<App> apps_;     // the ring, in the model's order
  std::string media_entity_;  // the room's player; empty: no Media app
  std::string sound_entity_;  // the room's sound level (an audio-sensor board); empty: no Sound subpage
  std::string sound_unit_;    // the model's unit, until the values bring theirs
  std::vector<std::string> sources_;  // whole names: select_source needs them
  std::vector<LightTarget> targets_;  // Light's subpages; empty: no Light app
  std::vector<Shortcut> shortcuts_;
  std::vector<HomeEntry> home_;
  // Values by area: the room's (launcher, media, light, climate) and Home's rooms' summaries.
  std::map<std::string, MediaValues> media_;
  std::map<std::string, SoundValues> sound_;
  std::vector<LightValues> light_;  // the room's, in the order of targets_ (Light is the room's own)
  PendingToggle toggles_[MAX_TARGETS];  // per light target (by its index in targets_)
  std::map<std::string, ClimateValues> climate_;
  std::map<std::string, Summary> summary_;
  // The Screen apps, in the model's order (amendment 26), and the one open (or last open): an
  // index of screen_apps_. apps_ lists App::SCREEN once per screen; app_screen_ says which.
  std::vector<ScreenApp> screen_apps_;
  std::vector<uint8_t> app_screen_;  // per apps_ entry: its screen (an index of screen_apps_)
  size_t screen_idx_{0};
  std::string ov_temp_, ov_air_, ov_playing_;

  // -- settings (the integration's defaults, until Home Assistant sends them) --
  uint32_t dim_after_s_{20};
  uint32_t off_after_s_{60};  // inactivity before the screen goes off; 0: never (amendment 17)
  uint32_t wifi_off_after_min_{15};  // inactivity before Wi-Fi goes off; 0: never (amendment 18)
  bool wifi_off_{false};       // knob_ui switched Wi-Fi off
  int wifi_ps_{-1};            // the modem sleep knob_ui last set (wifi_ps_type_t); -1: none yet
  // Light sleep (amendment 22): ESP-IDF power management, with locks knob_ui holds while it must
  // stay awake (no_sleep_lock_) or fast (cpu_lock_); light_sleep_ while both are released.
  void *no_sleep_lock_{nullptr};  // esp_pm_lock_handle_t
  void *cpu_lock_{nullptr};       // esp_pm_lock_handle_t
  bool pm_ok_{false};             // esp_pm_configure accepted the configuration
  bool no_sleep_held_{false};
  bool cpu_held_{false};
  bool light_sleep_{false};       // the wake pins are set for a GPIO wake (enter/leave_light_sleep_)
  uint32_t loop_interval_before_{16};
  light::LightState *led_ring_{nullptr};  // its RMT channel is off during a light sleep
  bool ring_disabled_{false};
  uint8_t ring_off_passes_{0};  // loop passes since the ring was turned off for a light sleep
  void set_ring_rmt_(bool on);
  void set_ring_light_(bool on);
  uint32_t wifi_ps_check_ms_{0};
  bool panel_asleep_{false};   // the display sent to sleep with the screen off (on_panel)
  bool reconnecting_{false};   // woken, Wi-Fi back on, Home Assistant not yet connected
  uint32_t wifi_change_ms_{0};  // when knob_ui last switched Wi-Fi off or on
  uint32_t charger_ms_{0};      // the last time seen on the charger (USB or charging): Wi-Fi off counts from it
  bool ota_active_{false};      // an OTA runs: Wi-Fi stays on
  // A focused view whose values do not come: the focus is re-sent once after FOCUS_RETRY_MS, and
  // after FOCUS_GIVE_UP_MS more its taps are unblocked (turns keep waiting for fresh values).
  uint32_t focus_ms_{0};
  uint8_t focus_retry_{0};
  std::string unblocked_key_;

  int dim_level_{10};
  int active_level_{40};
  std::string start_view_{"last"};
  int volume_step_{1};
  int brightness_step_{5};

  // -- where the knob is --
  App app_{App::LAUNCHER};
  // The app the launcher was opened from: a swipe down on the launcher goes back to it. LAUNCHER:
  // none (the launcher was the start view), a swipe down there does nothing.
  App from_{App::LAUNCHER};
  Overlay overlay_{Overlay::NONE};
  size_t home_idx_{0};  // Home's subpage
  // Media's, Light's and Room's subpage (Room: 0 Climate, 1 Air quality; Media: 0 Controls, 1 Now
  // playing, 2 Sound; Light: the target, 0 the room's light, then its zones);
  // kept while the launcher is open, so a swipe down back to the app returns to it.
  uint8_t sub_[APP_COUNT]{};
  int ring_pick_{0};    // the launcher's highlighted entry, an index of apps_
  // What each wheel entry stands for: a whole source name, a scene id or a shortcut's entity.
  std::vector<std::string> wheel_keys_;
  LastView last_{};
  ESPPreferenceObject last_pref_;
  std::string focus_area_, focus_view_;  // the last focus reported

  // -- time --
  Screen screen_{Screen::ACTIVE};
  uint32_t last_local_ms_{0};  // the last local value change, held against older pushes
  std::string last_local_key_;
  bool online_{false};
  uint32_t last_online_check_ms_{0};
  bool hello_pending_{false};      // this connection's hello is not sent yet
  bool hello_second_{false};       // the second hello (HELLO_CHECK_MS) is not sent yet
  uint32_t hello_at_ms_{0};        // the next hello (the first, or a retry) is due then
  uint8_t hello_retries_left_{0};  // retries left while there is no model
  Pending turn_, focus_;
  PendingTurn pending_;
  std::set<std::string> fresh_;  // area/view keys pushed since the last focus change
  int test_duty_{-1};            // per mille, from set_screen "duty:<n>"; -1 = off
  uint32_t test_duty_since_ms_{0};  // the duty mode ends by itself after TEST_DUTY_MS
  bool shield_pressed_{false};
  lv_point_t press_point_{0, 0};  // where the current touch began
  bool swipe_seen_{false};        // the current touch was a swipe (LVGL's gesture, or read as one)
  uint32_t toast_until_ms_{0};    // Now playing's volume box shows until then
  bool toast_shown_{false};
  uint32_t last_turn_send_ms_{0}, last_focus_send_ms_{0};

  // -- ring --
  int ring_value_{-1};
  uint32_t ring_until_ms_{0};
  bool on_usb_{false};
  bool usb_known_{false};
  uint32_t battery_arc_until_ms_{0};

  // -- battery (the rail's estimate; the charger's state is not readable) --
  static constexpr size_t RAIL_HISTORY = 21;  // every 30 s: 10 minutes
  float rail_avg_{NAN};
  bool rail_valid_{false};  // the last reading was plausible (a number >= 2.0 V)
  float rail_history_[RAIL_HISTORY]{};
  size_t rail_count_{0};
  uint32_t rail_history_ms_{0};
  bool rising_{false};  // the rail's trend says a charger is in
  bool jump_charger_{false};  // rising_ came from a jump of the rail (amendment 23)
  int8_t jump_dir_{0};        // the direction of the jump being counted: 1 up, -1 down
  uint8_t jump_count_{0};
  uint32_t low_report_until_ms_{0};  // Wi-Fi kept on to report low (LOW_REPORT_MS); 0: none
  int8_t default_tx_qdbm_{80};       // ESPHome's transmit power, restored when low clears
  bool charging_{false}, low_{false};  // charging_: on the charger (USB or a rising rail)
  int percent_{-1};          // the trusted percentage (on_battery_); -1: none yet
  bool probably_full_{false};  // on the charger PROBABLY_FULL_MS without a break
  bool after_settle_{false};   // the hold after the charger ended: the next sample may replace it
  uint8_t usb_count_{0};       // readings in a row past the USB threshold being tested
  uint32_t traffic_ms_{0};     // the last radio traffic (an event sent, a push received)
  float samples_[12]{};        // the battery's readings in the one load state (SAMPLE_WINDOW)
  uint32_t sample_count_{0};   // readings in the current stretch of that state
  bool on_charger_{false}, charged_{false};  // charged_: a real charge since the charger came
  uint32_t charger_since_ms_{0};
  uint32_t settle_until_ms_{0};  // after the charger, percent_ is held until then; 0: not settling
  uint32_t empty_since_ms_{0}, empty_shown_ms_{0};
  bool empty_shown_{false}, powering_down_{false};
  // Woken from the empty sleep: Wi-Fi stays off and input is ignored until the first plausible
  // reading says the battery is no longer empty (else the knob sleeps again).
  bool after_empty_{false};
  float wake_raw_[3]{};       // the last three raw readings since that wake (their median)
  uint32_t wake_raw_count_{0};
  float wake_min_v_{NAN};     // the lowest median since that wake
  uint8_t wake_rises_{0};     // medians in a row at least WAKE_RISE_V above it (a charger)
  // The last screen-state or Wi-Fi change: the rail moves with the load, so no rise near it counts.
  uint32_t load_change_ms_{0};

  // -- parts --
  light::LightState *backlight_{nullptr};
  sensor::Sensor *battery_{nullptr};
  const lv_font_t *font_small_{nullptr}, *font_medium_{nullptr}, *font_large_{nullptr}, *font_icons_{nullptr};
  CallbackManager<void(std::string, std::string, std::string, std::string, int)> input_callback_;
  CallbackManager<void(int)> haptic_callback_;
  CallbackManager<void()> power_down_callback_;
  CallbackManager<void(bool)> panel_callback_;

  // -- widgets --
  bool built_{false};
  lv_obj_t *scr_{nullptr};
  lv_obj_t *arc_{nullptr};
  lv_obj_t *top_{nullptr};      // the header: the app's icon and name in its colour
  lv_obj_t *offline_{nullptr};  // the "offline" mark
  lv_obj_t *dots_[MAX_HOME]{};  // the current app's subpages
  lv_obj_t *message_{nullptr};
  lv_obj_t *home_cont_{nullptr}, *c_title_{nullptr}, *c_big_{nullptr}, *c_line1_{nullptr}, *c_line2_{nullptr};
  // A room tile's first summary line: the grey part and the level part ("● Air fair") side by side.
  lv_obj_t *c_sum_grey_{nullptr}, *c_sum_level_{nullptr};
  lv_obj_t *media_cont_{nullptr}, *m_title_{nullptr}, *m_source_{nullptr}, *m_volume_{nullptr};  // a tap on m_source_: inputs
  lv_obj_t *m_buttons_[3]{}, *m_icons_[3]{};
  // Media's Now playing: the title and the artist (two lines each, then "…"), the state.
  lv_obj_t *np_cont_{nullptr}, *np_title_{nullptr}, *np_artist_{nullptr}, *np_state_{nullptr};
  lv_obj_t *np_toast_{nullptr}, *np_toast_value_{nullptr};  // the volume while turning
  // Now playing's progress: the bar (its rail and fill), the time played and the track's length.
  lv_obj_t *np_bar_{nullptr}, *np_fill_{nullptr}, *np_elapsed_{nullptr}, *np_total_{nullptr};
  uint32_t np_tick_ms_{0};
  // Media's Sound: the level now (large) and its unit, "min · avg · max", "Offline"; the wave.
  lv_obj_t *sound_cont_{nullptr}, *s_now_{nullptr}, *s_unit_{nullptr}, *s_stats_{nullptr}, *s_words_{nullptr},
      *s_state_{nullptr};
  lv_obj_t *wave_{nullptr};
  lv_timer_t *wave_timer_{nullptr};
  float wave_phase_{0}, wave_amp_{0};
  bool wave_logged_{false};  // the first frame of each visit to Sound is logged (DEBUG)
  static constexpr size_t WAVE_POINTS = 41;  // 40 segments, 7.4 px each
  lv_obj_t *light_cont_{nullptr}, *l_percent_{nullptr}, *l_off_{nullptr}, *l_scene_{nullptr};  // a tap on l_scene_: the target's scenes
  // Climate & air: the verdict, the temperature, the humidity, the air readings each with a dot.
  static constexpr size_t AIR_CELLS = 5;
  lv_obj_t *climate_cont_{nullptr}, *k_verdict_{nullptr}, *k_big_{nullptr}, *k_humidity_{nullptr};
  lv_obj_t *k_big_dot_{nullptr}, *k_humidity_dot_{nullptr};  // Climate: each value's level
  lv_obj_t *k_cells_[AIR_CELLS]{}, *k_dots_[AIR_CELLS]{};
  // The Screen app: the screen's icon and label, the state line, the screens as dots on the lower
  // rim; the message (off, controls, calendar) instead when the screen does not rotate.
  lv_obj_t *screen_cont_{nullptr}, *sc_icon_{nullptr}, *sc_label_{nullptr}, *sc_state_{nullptr},
      *sc_message_{nullptr};
  lv_obj_t *sc_dots_[MAX_SCREENS]{};
  lv_obj_t *ring_{nullptr};  // the thin rim of the views that show (Climate & air, the overview)
  lv_obj_t *wheel_cont_{nullptr};  // the Shortcuts app, the input wheel over Media, a target's scenes over Light
  Wheel wheel_;
  lv_obj_t *launcher_cont_{nullptr};
  Launcher launcher_;
  lv_obj_t *shield_{nullptr};  // catches the touch that only wakes a dimmed screen
  lv_obj_t *battery_mark_{nullptr};  // the battery icon and percentage (the launcher; every screen when low)
  lv_obj_t *empty_cont_{nullptr};    // "Connect the charger", over everything, before the power-down

  void build_();
  lv_obj_t *container_(lv_obj_t *parent, bool clickable);
  lv_obj_t *label_(lv_obj_t *parent, const lv_font_t *font, uint32_t color, int y, int width);
  void render_();
  void render_home_();
  void render_launcher_(const std::string &offline);
  void render_media_();
  void render_now_playing_();
  void render_progress_();  // the bar and its times, as of now
  void tick_progress_();    // once a second while a track plays on Now playing
  void render_sound_();
  void update_wave_timer_();
  float wave_target_() const;
  static void wave_tick_(lv_timer_t *timer);
  static void wave_draw_(lv_event_t *e);
  // `screen`: a Screen app's screen (an index of screen_apps_); -1: the one open.
  std::vector<CentreRow> preview_(App app, int screen = -1) const;
  void render_light_();
  void render_climate_();
  void render_screen_();
  void render_dots_(size_t count, size_t active, uint32_t color);
  void summary_lines_(const Summary &u, bool with_light, size_t title_points, std::string &grey, std::string &level,
                      std::string &line2) const;

  std::string area_() const;
  std::string view_name_() const;
  std::string str_(const char *key, const char *fallback) const;
  std::string state_text_(const std::string &state) const;
  std::string app_name_(App app, int screen = -1) const;
  const char *app_icon_(App app) const;
  uint32_t app_color_(App app, int screen = -1) const;
  bool app_present_(App app) const;
  size_t subpages_(App app) const;
  bool room_has_air_() const;
  // The Screen app: the screen rotates (its state one of its screens), the index of the screen it
  // shows (-1: none), the state line and the message for a state outside the rotation.
  bool screen_rotating_(const ScreenApp &a) const;
  int screen_current_(const ScreenApp &a) const;
  std::string screen_state_line_(const ScreenApp &a) const;
  std::string screen_message_(const ScreenApp &a) const;
  void send_screen_pick_(ScreenApp &a);
  void take_screen_values_(ScreenApp &app, JsonObjectConst scr, JsonArrayConst pages, uint32_t now);
  // The Screen app open (nullptr: none, or the model has no such screen).
  ScreenApp *screen_app_() { return this->screen_idx_ < this->screen_apps_.size() ? &this->screen_apps_[this->screen_idx_] : nullptr; }
  const ScreenApp *screen_app_() const {
    return this->screen_idx_ < this->screen_apps_.size() ? &this->screen_apps_[this->screen_idx_] : nullptr;
  }
  // The ring's entry `i` (an index of apps_): its app, and opening it (a Screen app: its screen).
  int entry_of_(App app) const;
  void enter_entry_(int entry, bool keep_pick);
  // Light's current target (its subpage) and its values; nullptr without one.
  const LightTarget *target_() const;
  LightValues *light_values_(size_t index);
  size_t target_idx_() const { return this->sub_[(int) App::LIGHT]; }

  void enter_app_(App app, bool keep_pick);
  void open_launcher_();
  void place_(App app, const std::string &home_area, bool keep_pick);
  void apply_start_view_(bool boot);
  void after_move_();
  void remember_();
  void report_focus_(bool now);
  void send_(Pending &slot, uint32_t &last_ms, bool force);
  void emit_(const std::string &area, const std::string &view, const std::string &kind, const std::string &target,
             int value);
  void haptic_(int effect) { this->haptic_callback_.call(effect); }

  void on_tap_(lv_obj_t *target);
  void on_hold_();
  void on_gesture_(lv_dir_t dir);
  void on_swipe_(lv_dir_t dir);
  bool moved_() const;
  void open_picker_(Overlay which);
  bool load_wheel_(bool keep_pick);
  void move_home_(int delta);
  void move_sub_(int delta);
  void select_pick_();
  void run_shortcut_();
  void turn_value_(int delta);

  void wake_(bool by_turn);
  void wake_wifi_();
  bool controls_ok_();
  void check_wifi_();
  void check_fresh_();
  void set_screen_(Screen screen);
  void apply_backlight_();
  void apply_wifi_power_save_();
  void setup_power_management_();
  void apply_power_locks_();
  void enter_light_sleep_();
  void leave_light_sleep_();
  void check_light_sleep_wake_();
  void end_test_duty_();
  void check_online_();
  void check_hello_();
  void check_battery_();
  void check_after_empty_();
  // The "Connect the charger" message, the power-down or the check after an empty sleep: turns
  // and touches are ignored.
  bool input_blocked_() const { return this->empty_shown_ || this->powering_down_ || this->after_empty_; }
  void on_battery_(float v);
  void render_battery_();
  void power_down_();

  static void event_cb_(lv_event_t *e);
};

class InputTrigger : public Trigger<std::string, std::string, std::string, std::string, int> {
 public:
  explicit InputTrigger(KnobUI *parent) {
    parent->add_on_input_callback(
        [this](std::string area, std::string view, std::string kind, std::string target, int value) {
          this->trigger(area, view, kind, target, value);
        });
  }
};

class PowerDownTrigger : public Trigger<> {
 public:
  explicit PowerDownTrigger(KnobUI *parent) {
    parent->add_on_power_down_callback([this]() { this->trigger(); });
  }
};

class PanelTrigger : public Trigger<bool> {
 public:
  explicit PanelTrigger(KnobUI *parent) {
    parent->add_on_panel_callback([this](bool asleep) { this->trigger(asleep); });
  }
};

class HapticTrigger : public Trigger<int> {
 public:
  explicit HapticTrigger(KnobUI *parent) {
    parent->add_on_haptic_callback([this](int effect) { this->trigger(effect); });
  }
};

}  // namespace esphome::knob_ui
