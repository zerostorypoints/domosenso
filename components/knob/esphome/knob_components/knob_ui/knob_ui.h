#pragma once

#include <map>
#include <set>
#include <string>
#include <vector>

#include <lvgl.h>

#include "esphome/components/font/font.h"
#include "esphome/components/light/addressable_light.h"
#include "esphome/components/light/light_state.h"
#include "esphome/components/sensor/sensor.h"
#include "esphome/core/automation.h"
#include "esphome/core/component.h"
#include "esphome/core/preferences.h"
#ifdef USE_OTA_STATE_LISTENER
#include "esphome/components/ota/ota_backend.h"
#endif

#include "wheel.h"

namespace esphome::knob_ui {

// Protocol v1 (SPEC-058; the integration's const.py holds the same numbers).
static constexpr int PROTOCOL_VERSION = 1;
static constexpr size_t MAX_CAROUSEL = 16;
static constexpr size_t MAX_ACTIONS = 12;
static constexpr size_t MAX_SCENES = 24;  // the picker scrolls
static constexpr size_t MAX_SOURCES = 8;
static constexpr size_t MAX_LABEL = 48;  // characters (code points), not bytes; source names arrive whole
// The largest model the knob takes; a larger one is refused and the previous one kept. The
// limits above give 3-8 KB for a real home; 32 KiB leaves room. The integration may warn above
// MODEL_WARN_BYTES.
static constexpr size_t MAX_MODEL_BYTES = 32768;
static constexpr size_t MODEL_WARN_BYTES = 24576;
static constexpr size_t MAX_CLIMATE_ROOMS = 16;  // the Climate & air lens
static constexpr size_t MAX_LIGHT_ROOMS = 16;    // the Lights mode
static constexpr size_t MAX_RADIAL = 12;  // the radial shows the room's actions, then _home's, this many
// The lowest backlight duty that still lights the screen: dim level 1 % is this duty (measured
// with set_screen "duty:<per mille>", README "Measured").
// Provisional 0.3 % (was 2 %, still too bright at dim 1 %): the owner finds the lowest visible duty
// with set_screen "duty:<per mille>". The LEDC runs at 20 kHz with 11 bits (80 MHz / 2^11 = 39 kHz
// is the highest frequency for 11 bits, 2^12 gives 19.5 kHz < 20 kHz), so a step is 1/2047 = 0.05 %.
static constexpr float BACKLIGHT_MIN_DUTY = 0.003f;

struct Entry {
  std::string id;
  std::string label;
  std::vector<std::string> views;  // "media", "light", "climate"
};
struct ClimateRoom {
  std::string id;
  std::string label;
  bool outside{false};
};
struct Scene {
  std::string id;
  std::string label;
};
struct Action {
  std::string id;
  std::string label;
  bool confirm{false};
};
struct MediaValues {
  bool known{false};
  std::string state;  // Home Assistant's state: playing, paused, idle, off, unavailable...
  std::string title, artist, source;
  int volume{-1};  // 0-100, -1 unknown
};
struct LightValues {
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

// A carousel tile's summary (values of `<area>/carousel`, key `summary`); NAN: not sent.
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
  std::string area, view, kind;
  int value{0};
};

// Detents turned on a view whose values are not fresh, applied when its push arrives.
struct PendingTurn {
  bool active{false};
  std::string key;  // area/view
  int delta{0};
  uint32_t since_ms{0};
};

// The menu's modes, in the menu's order (12, 3, 6 and 9 o'clock).
enum class Mode : uint8_t { ROOMS, CLIMATE, MEDIA, LIGHTS };
static constexpr size_t MENU_ITEMS = 4;

// The last mode, area and view, kept across reboots for the start view "last".
struct LastView {
  char area[64];
  char view[16];
  uint8_t mode;  // Mode
};

enum class Level : uint8_t { CAROUSEL, ROOM };
enum class Overlay : uint8_t { NONE, ACTIONS, SOURCES, SCENES, MENU };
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
  void set_fonts(font::Font *small, font::Font *medium, font::Font *large) {
    this->font_small_ = small->get_lv_font();
    this->font_medium_ = medium->get_lv_font();
    this->font_large_ = large->get_lv_font();
  }
  void add_on_input_callback(
      std::function<void(std::string, std::string, std::string, std::string, int)> &&callback) {
    this->input_callback_.add(std::move(callback));
  }
  void add_on_haptic_callback(std::function<void(int)> &&callback) { this->haptic_callback_.add(std::move(callback)); }

  // The four API actions of protocol v1.
  void set_model(const std::string &json);
  void set_values(const std::string &json);
  void set_settings(const std::string &json);
  void set_screen(const std::string &mode);
  // One detent: +1 clockwise, -1 anticlockwise.
  void step(int delta);
  // The LED ring's frame, from its addressable_lambda effect.
  void render_ring(light::AddressableLight &it);

  void setup() override;
  void loop() override;
  void dump_config() override;
#ifdef USE_OTA_STATE_LISTENER
  void on_ota_global_state(ota::OTAState state, float progress, uint8_t error, ota::OTAComponent *component) override {
    this->ota_active_ = state == ota::OTA_STARTED || state == ota::OTA_IN_PROGRESS;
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
  std::vector<Entry> carousel_;
  std::map<std::string, std::string> media_entity_;
  std::map<std::string, std::vector<std::string>> sources_;  // whole names: select_source needs them
  std::map<std::string, std::vector<Scene>> scenes_;
  std::map<std::string, std::vector<Action>> actions_;
  std::map<std::string, MediaValues> media_;
  std::map<std::string, LightValues> light_;
  std::map<std::string, ClimateValues> climate_;
  std::map<std::string, Summary> summary_;
  std::string ov_temp_, ov_air_, ov_playing_;
  // Step 2 (SPEC-058 amendment 15). An integration without `modes` offers only Rooms.
  bool modes_known_{false};
  std::set<std::string> modes_;
  std::vector<ClimateRoom> climate_rooms_;
  std::vector<std::string> light_rooms_;
  std::string media_area_, media_label_;  // the area `_media` stands for now, and its label

  // -- settings (the integration's defaults, until Home Assistant sends them) --
  uint32_t dim_after_s_{20};
  uint32_t off_after_s_{60};  // inactivity before the screen goes off; 0: never (amendment 17)
  uint32_t wifi_off_after_min_{60};  // inactivity before Wi-Fi goes off; 0: never (amendment 18)
  bool wifi_off_{false};       // knob_ui switched Wi-Fi off
  bool reconnecting_{false};   // woken, Wi-Fi back on, Home Assistant not yet connected
  uint32_t wifi_change_ms_{0};  // when knob_ui last switched Wi-Fi off or on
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
  Mode mode_{Mode::ROOMS};
  Level level_{Level::CAROUSEL};
  Overlay overlay_{Overlay::NONE};
  size_t entry_{0};
  size_t view_{0};
  size_t climate_idx_{0}, light_idx_{0};  // the screen of the Climate & air lens, of the Lights mode
  int pick_{0};       // the highlighted item of the radial
  int menu_pick_{-1};  // the highlighted item of the menu; -1: none can be chosen
  std::vector<std::string> wheel_keys_;  // what each wheel entry sends: a whole source name or a scene id
  bool confirm_pending_{false};
  std::vector<Action> radial_;
  LastView last_{};
  ESPPreferenceObject last_pref_;
  std::string focus_area_, focus_view_;  // the last focus reported

  // -- time --
  Screen screen_{Screen::ACTIVE};
  uint32_t last_local_ms_{0};  // the last local value change, held against older pushes
  std::string last_local_key_;
  bool online_{false};
  uint32_t last_online_check_ms_{0};
  Pending turn_, focus_;
  PendingTurn pending_;
  std::set<std::string> fresh_;  // area/view keys pushed since the last focus change
  int test_duty_{-1};            // per mille, from set_screen "duty:<n>"; -1 = off
  uint32_t test_duty_since_ms_{0};  // the duty mode ends by itself after TEST_DUTY_MS
  bool shield_pressed_{false};
  uint32_t last_turn_send_ms_{0}, last_focus_send_ms_{0};

  // -- ring --
  int ring_value_{-1};
  uint32_t ring_until_ms_{0};
  bool on_usb_{false};
  bool usb_known_{false};
  uint32_t battery_arc_until_ms_{0};

  // -- parts --
  light::LightState *backlight_{nullptr};
  sensor::Sensor *battery_{nullptr};
  const lv_font_t *font_small_{nullptr}, *font_medium_{nullptr}, *font_large_{nullptr};
  CallbackManager<void(std::string, std::string, std::string, std::string, int)> input_callback_;
  CallbackManager<void(int)> haptic_callback_;

  // -- widgets --
  bool built_{false};
  lv_obj_t *scr_{nullptr};
  lv_obj_t *arc_{nullptr};
  lv_obj_t *top_{nullptr};      // the area's name
  lv_obj_t *offline_{nullptr};  // the "offline" mark
  lv_obj_t *dots_[MAX_CAROUSEL]{};
  lv_obj_t *message_{nullptr};
  lv_obj_t *carousel_cont_{nullptr}, *c_title_{nullptr}, *c_big_{nullptr}, *c_line1_{nullptr}, *c_line2_{nullptr};
  // A room tile's first summary line: the grey part and the level part ("● Air fair") side by side.
  lv_obj_t *c_sum_grey_{nullptr}, *c_sum_level_{nullptr};
  lv_obj_t *media_cont_{nullptr}, *m_title_{nullptr}, *m_source_{nullptr}, *m_volume_{nullptr};  // a tap on m_source_: inputs
  lv_obj_t *m_buttons_[3]{}, *m_icons_[3]{};
  lv_obj_t *light_cont_{nullptr}, *l_percent_{nullptr}, *l_off_{nullptr}, *l_scene_{nullptr}, *l_hint_{nullptr};
  // Climate & air: the verdict, the temperature, the humidity, the air readings each with a dot.
  static constexpr size_t AIR_CELLS = 5;
  lv_obj_t *climate_cont_{nullptr}, *k_verdict_{nullptr}, *k_big_{nullptr}, *k_humidity_{nullptr};
  lv_obj_t *k_cells_[AIR_CELLS]{}, *k_dots_[AIR_CELLS]{};
  lv_obj_t *ring_{nullptr};  // the thin rim of the views that show (Climate & air, the overview)
  lv_obj_t *wheel_cont_{nullptr};
  Wheel wheel_;
  lv_obj_t *menu_cont_{nullptr}, *menu_items_[MENU_ITEMS]{};
  lv_obj_t *radial_cont_{nullptr}, *r_items_[MAX_RADIAL]{}, *r_center_{nullptr}, *r_hint_{nullptr};
  lv_obj_t *shield_{nullptr};  // catches the touch that only wakes a dimmed screen

  void build_();
  lv_obj_t *container_(lv_obj_t *parent, bool clickable);
  lv_obj_t *label_(lv_obj_t *parent, const lv_font_t *font, uint32_t color, int y, int width);
  void render_();
  void render_carousel_();
  void render_media_();
  void render_light_();
  void render_climate_();
  void render_radial_();
  void render_menu_();
  void render_dots_(size_t count, size_t active);

  const Entry *entry_ptr_() const;
  std::string area_() const;
  std::string view_name_() const;
  std::string str_(const char *key, const char *fallback) const;
  std::string state_text_(const std::string &state) const;
  std::string label_of_(const std::string &area) const;
  std::string sources_area_(const std::string &area) const;
  bool mode_has_(Mode mode) const;
  bool mode_enabled_(Mode mode) const;

  void go_to_(const std::string &area, const std::string &view);
  void restore_(Mode mode, const std::string &area, const std::string &view);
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
  void open_radial_();
  void open_picker_(Overlay which);
  bool load_wheel_(bool keep_pick);
  void open_menu_(bool keep);
  void enter_mode_(Mode mode);
  void move_lens_(int delta);
  void move_room_climate_(int delta);
  void select_pick_();
  void run_radial_();
  void turn_value_(int delta);

  void wake_(bool by_turn);
  void wake_wifi_();
  bool controls_ok_();
  void check_wifi_();
  void check_fresh_();
  void set_screen_(Screen screen);
  void apply_backlight_();
  void end_test_duty_();
  void check_online_();
  void check_battery_();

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

class HapticTrigger : public Trigger<int> {
 public:
  explicit HapticTrigger(KnobUI *parent) {
    parent->add_on_haptic_callback([this](int effect) { this->trigger(effect); });
  }
};

}  // namespace esphome::knob_ui
