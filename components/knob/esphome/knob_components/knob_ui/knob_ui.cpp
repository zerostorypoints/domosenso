#include "knob_ui.h"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "esphome/components/api/api_server.h"
#ifdef USE_WIFI
#include "esphome/components/wifi/wifi_component.h"
#include "esp_wifi.h"
#endif
#include "esphome/components/json/json_util.h"
#include "esphome/core/hal.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"

#include "driver/gpio.h"
#include "driver/rtc_io.h"
#include "esp_attr.h"
#include "esp_sleep.h"
#include "esp_system.h"
#include "esp_pm.h"
#ifdef KNOB_UI_RMT_RING
#include "driver/rmt_tx.h"
#include "esphome/components/esp32_rmt_led_strip/led_strip.h"
#endif
#include "hal/gpio_ll.h"
#include "esphome/core/application.h"

#include "icons.h"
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
// The progress row: the bar NP_BAR_W wide, the times NP_TIME_GAP beside it. The row (about
// 44 + 8 + 120 + 8 + 44 = 224 px at most, "1:23:45" wider) stays inside the arc where the stack can
// put it (half-width 125 at y +-100).
static constexpr int NP_BAR_W = 120;
static constexpr int NP_BAR_H = 6;
static constexpr int NP_TIME_GAP = 8;
// No values for the focused view this long after the focus: the focus goes again, once.
static constexpr uint32_t FOCUS_RETRY_MS = 3000;
// Still none this long after that: a warning, and the view's taps unblock (turns do not).
static constexpr uint32_t FOCUS_GIVE_UP_MS = 5000;
// The development duty mode (set_screen "duty:<n>") ends by itself after this long, so a forgotten
// sweep does not leave the screen at a raw duty with dimming off.
static constexpr uint32_t TEST_DUTY_MS = 60000;
// The system rail (devices/guition-jc3636k718c.md: the ETA6003's SYS after the switch, not the
// cell): 4.39-4.41 V on USB, but 4.22 V on USB with a near-full cell; 4.06 V on battery (a full
// cell is 4.2 V, 4.15-4.2 V under the knob's load right after the charger; inference). On USB:
// at least USB_ON_V on USB_ON_READINGS readings in a row (the first reading at boot decides
// alone); off it: below USB_OFF_V on USB_OFF_READINGS in a row. Blind spot: a just-charged cell
// that stays at USB_OFF_V or more on battery reads as on the charger until it sags below.
static constexpr float USB_ON_V = 4.20f;
static constexpr float USB_OFF_V = 4.19f;
static constexpr uint8_t USB_ON_READINGS = 3;   // 15 s
static constexpr uint8_t USB_OFF_READINGS = 2;  // 10 s
static constexpr size_t RING_LEDS = 12;  // 13 driven, 12 fitted

// The battery's charge from the rail: the rail is the cell under the knob's load (the switch and
// the divider in between), an estimate. A typical Li-ion discharge curve under a light load
// (inference: the README's 4.06 V on battery with a full cell reads ~91 %); 3.30 V is 0 %, well above the 2.56 V brown-out of 2026-11-29. Linear between the points.
static const float CURVE_V[] = {3.30f, 3.50f, 3.62f, 3.68f, 3.72f, 3.75f, 3.79f, 3.84f, 3.90f, 3.97f, 4.05f, 4.15f};
static const int CURVE_P[] = {0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100};
static constexpr float RAIL_MIN_V = 2.0f;  // below: not a reading (a loose pin, the ADC at reset)
static constexpr float RAIL_EMA = 0.2f;    // per 5 s reading: ~25 s to settle
static constexpr uint32_t RAIL_HISTORY_MS = 30000;
// Charging: the rail above USB_ON_V (USB with a nearly full cell), or rising. 2026-11-29: on USB
// right after running flat the rail read 3.81 V, below USB_ON_V. A cell on battery also rises
// when its load drops (the screen off, Wi-Fi off: it relaxes by 20 mV and more within minutes), so
// a rise counts only when it is sustained and far from a load change: rising starts when the
// averaged rail rose at least RISE_V in each of the last two 2-minute windows and no screen-state
// or Wi-Fi change happened since LOAD_QUIET_MS before the older window began (9 minutes in all).
// It ends on a fall of RISE_V over one window that began LOAD_QUIET_MS after the last load change
// (unplugged; a charger's rail also sags when the load grows, e.g. Wi-Fi coming on), or after 10
// minutes with less than STEADY_V of rise (a charging cell rises). USB above USB_ON_V is seen at
// once either way. An unplug right after a load change is seen up to ~7 minutes late, which
// delays a power-down by as much.
static constexpr float RISE_V = 0.020f;
static constexpr float STEADY_V = 0.005f;
static constexpr size_t RISE_WINDOW = 4;  // history points (30 s apart): 2 minutes
static constexpr uint32_t LOAD_QUIET_MS = 5 * 60000;
// Low latches at LOW_PERCENT and clears only when charging is seen or the estimate exceeds
// LOW_CLEAR_PERCENT (a few percent are ~10 mV of rail, which the load alone moves).
// Amendment 23: empty at 15 % (10 before). At about 14 % on the rail at rest a wake (the screen,
// Wi-Fi's reconnect) reset the knob on 2026-12-01 before the power-down came; low comes earlier
// with it, so there is still a day's standby between the two.
static constexpr int LOW_PERCENT = 25, LOW_CLEAR_PERCENT = 35, EMPTY_PERCENT = 15;
// Low and off the charger: Wi-Fi transmits at most LOW_TX_QDBM (quarter dBm: 15 dBm; ESPHome's
// default is 20), which lowers the radio's current peaks on a weak cell. The default comes back on
// the charger or when low clears.
static constexpr int8_t LOW_TX_QDBM = 60;
// Low reached while Wi-Fi is off (asleep): Wi-Fi comes on for this long so Home Assistant learns
// it (Battery low, the percentage), then goes off again; the screen stays off.
static constexpr uint32_t LOW_REPORT_MS = 120000;
// A charger plugged in or pulled out moves the rail at once by far more than any load change
// (2026-12-01: 3.58 V -> 4.05 V in one reading with a flat cell): a reading at least JUMP_V above
// (below) the average, JUMP_READINGS in a row, is the charger coming (going).
static constexpr float JUMP_V = 0.15f;
static constexpr uint8_t JUMP_READINGS = 2;
static constexpr float CHARGER_MIN_V = 3.95f;
// After a boot with the rail at BOOT_AMBIGUOUS_V or more, the rail cannot tell a full cell on
// battery from a flat one on a charger (4.05-4.11 V on 2026-12-01): no percentage is sampled until
// the trend had BOOT_TREND_MS to show a charger.
static constexpr float BOOT_AMBIGUOUS_V = 4.0f;
static constexpr uint32_t BOOT_TREND_MS = 10 * 60000;
static constexpr uint32_t EMPTY_AFTER_MS = 30000;  // at or below EMPTY_PERCENT this long: the message
static constexpr uint32_t EMPTY_SHOW_MS = 10000;   // the message this long, then the power-down
// The trusted percentage (percent_: shown, published, and what low and empty use). The rail
// cannot see the cell on the charger, and on battery it sags 20-60 mV with the load (inference),
// several percent in the curve's flat middle (2026-11-29 on the unit: 36 %, 100 % on USB, 74 %
// just unplugged and falling). So:
// - on the charger (on USB, or the rail rising) nothing is estimated: Home Assistant gets
//   unknown, the launcher the charger glyph alone, and percent_ keeps the last on-battery value;
// - the percentage is sampled in one load state only: the screen dimmed or off and no traffic
//   (an event sent, a push received, a Wi-Fi or screen change) for SAMPLE_QUIET_MS. Its value is
//   the curve at the mean of up to SAMPLE_WINDOW readings of the current stretch in that state
//   (at least SAMPLE_MIN). Between samples it holds;
// - on battery percent_ only falls;
// - after the charger, the value from before it is held for SETTLE_MS (unknown if there was
//   none). The first sample after that replaces it, also upwards, only after a real charge (on
//   USB at least CHARGED_USB_MS, or the rail at CHARGED_V or more while rising); otherwise it may
//   only lower it;
// - the one exception to the load state: a loaded estimate at or below EMPTY_PERCENT lowers
//   percent_ at once, so the power-down still comes during a long session.
static constexpr uint32_t SETTLE_MS = 10 * 60000;
static constexpr uint32_t CHARGED_USB_MS = 30 * 60000;
static constexpr float CHARGED_V = 4.15f;
static constexpr uint32_t SAMPLE_QUIET_MS = 10000;
static constexpr uint8_t SAMPLE_WINDOW = 12;  // a minute of readings
static constexpr uint8_t SAMPLE_MIN = 3;
// "Probably full": on the charger this long without a break (an estimate: the charger's own done
// state is not readable; a cell of up to ~1000 mAh charges in that time at ~0.45 A; inference).
static constexpr uint32_t PROBABLY_FULL_MS = 3 * 3600000;
// Woken from the empty sleep and still empty: the message, and the rail watched this long for a
// charger (a rise), then sleep again. No plausible reading this long after boot: the knob starts
// as usual (nothing decided on no reading).
static constexpr uint32_t EMPTY_AGAIN_WATCH_MS = 90000;  // room for the charger check below (~45 s at best)
// The charger check after that wake (on_battery_): from WAKE_SETTLE_MS after boot, medians of
// three readings, WAKE_RISE_READINGS in a row at least WAKE_RISE_V above the lowest one.
static constexpr uint32_t WAKE_SETTLE_MS = 10000;
static constexpr float WAKE_RISE_V = 0.030f;
static constexpr uint8_t WAKE_RISE_READINGS = 4;
static constexpr uint32_t EMPTY_AGAIN_WAIT_MS = 15000;
// Deep sleep (prepare_deep_sleep): the outputs held, so nothing floats while the chip sleeps. The
// backlight (GPIO21) low; the touch controller's reset (GPIO8) and the display's (GPIO17) high, so
// neither is held in reset with an undefined touch interrupt on a wake pin. The wake pins: the
// encoder's lines and the touch interrupt. Not GPIO0, the LED ring's data line: it is also BOOT, a
// strapping pin, and one held low at a wake risks download mode (a knob stuck awake at full draw);
// a floating data line at worst lights an LED by noise.
static const gpio_num_t SLEEP_LOW_PINS[] = {GPIO_NUM_21};
static const gpio_num_t SLEEP_HIGH_PINS[] = {GPIO_NUM_8, GPIO_NUM_17};
static const gpio_num_t WAKE_PINS[] = {GPIO_NUM_1, GPIO_NUM_2, GPIO_NUM_7};
// Light sleep (amendment 22). The CPU runs between 80 and 160 MHz (the APB stays at 80 MHz, so the
// backlight's LEDC, the ring's RMT, I2C and the display's SPI keep their clocks): 160 while the
// screen is active (amendment 23: 240 before; two thirds of the power for a screen that redraws
// little), 80 while dimmed. With the screen off and the knob off the charger it light-
// sleeps between beacons and loop passes; the main loop then runs every LIGHT_SLEEP_LOOP_MS
// (sockets and the API still wake it at once). A turn or a touch wakes it by GPIO: while asleep
// the wake pins' interrupts are off (a level interrupt would fire for the whole pulse) and a
// light-sleep exit callback notes which line woke it; the loop then gives the wake turn as a step.
static constexpr int PM_MAX_MHZ = 160;
static constexpr int PM_MIN_MHZ = 80;
static constexpr uint32_t LIGHT_SLEEP_LOOP_MS = 500;
static constexpr uint32_t SHIELD_AFTER_WAKE_MS = 400;
static std::atomic<uint32_t> s_wake_pins{0};  // bit n: GPIOn was low at a light-sleep wake
// Bit 31 of s_wake_pins: a GPIO wake whose line was already high again when the CPU ran (a short
// touch pulse, a fast detent): it still wakes the knob, without a step.
static constexpr uint32_t WAKE_BY_GPIO = 1U << 31;
// Pins that keep their state through a light sleep (gpio_sleep_sel_dis); IDF floats the others.
// The wake lines (inputs with their pull-ups), the display's and the touch's resets (high), the
// display's chip select (high), the backlight (low) and the ring's data line (low: a floating one
// lights LEDs by noise).
static const gpio_num_t LIGHT_SLEEP_KEEP_PINS[] = {GPIO_NUM_0,  GPIO_NUM_1,  GPIO_NUM_2,  GPIO_NUM_7,
                                                   GPIO_NUM_8,  GPIO_NUM_12, GPIO_NUM_17, GPIO_NUM_21};
// Kept in RTC memory across deep sleep (cleared at power-on): the last sleep was the empty one.
static RTC_DATA_ATTR bool s_empty_sleep = false;
static bool s_after_empty = false;  // this boot is a wake from it (early_boot)

static int text_width_of(const lv_font_t *font, const char *text) {
  lv_point_t size;
  lv_text_get_size(&size, text, font, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  return size.x;
}

static float battery_percent_of(float v) {
  const size_t n = sizeof(CURVE_V) / sizeof(CURVE_V[0]);
  if (v <= CURVE_V[0])
    return 0;
  for (size_t i = 1; i < n; i++)
    if (v <= CURVE_V[i])
      return CURVE_P[i - 1] + (CURVE_P[i] - CURVE_P[i - 1]) * (v - CURVE_V[i - 1]) / (CURVE_V[i] - CURVE_V[i - 1]);
  return 100;
}

// The battery glyph for a charge: tenths, "outline" below 10 %, charging its own.
static const char *battery_glyph(int percent, bool charging) {
  if (charging)
    return icon_glyph("mdi:battery-charging");
  if (percent >= 95)
    return icon_glyph("mdi:battery");
  if (percent < 10)
    return icon_glyph("mdi:battery-outline");
  char name[24];
  snprintf(name, sizeof(name), "mdi:battery-%d", percent / 10 * 10);
  return icon_glyph(name);
}

// DRV2605 library effects. No haptic per detent: the knob has its own mechanical click.
static constexpr int HAPTIC_END = 1;     // Strong Click 100%: a turn reaches 0 or 100
static constexpr int HAPTIC_ACTION = 2;  // Strong Click 60%: a shortcut runs

// A touch that moved farther than TAP_SLOP_PX from its press is neither a tap nor a hold; one
// released at least SWIPE_MIN_PX along an axis that LVGL did not report as a gesture is read as a
// swipe that way. Inference: a finger
// tap on the 1.8" screen moves a few pixels; a deliberate swipe moves 50 or more.
static constexpr int TAP_SLOP_PX = 20;
static constexpr int SWIPE_MIN_PX = 40;
// Sound's wave: one sine line behind the numbers, half the Media colour's opacity, 1.5 periods
// across WAVE_W, tapering to nothing at both ends; its amplitude follows the level (WAVE_AMP_MIN at
// 40 dB / -70 dBFS and below, so a quiet room still shows a gentle wave, WAVE_AMP_MAX at 90 dB /
// -10 dBFS), eased per frame; the phase moves slowly. At 15 % and 2 px (iteration 2b) the owner
// saw nothing on the unit. The box (296 x 90 at WAVE_Y -10: y -55..35) keeps its corners
// (148, 55) 158 px out, inside the value arc's inner edge (160 px).
static constexpr int WAVE_W = 296;
static constexpr int WAVE_Y = -10;
static constexpr int WAVE_AMP_MIN = 8;
static constexpr int WAVE_AMP_MAX = 40;
static constexpr int WAVE_WIDTH = 3;
static constexpr uint32_t WAVE_FRAME_MS = 70;  // about 14 frames a second, only while Sound shows
static constexpr float WAVE_PHASE_STEP = 0.12f;  // radians per frame: a period in about 3.7 s
static constexpr lv_opa_t WAVE_OPA = 128;  // 50 %
// A toggle shown at once is held against pushes that contradict it this long (Hue answers in well
// under a second, measured: the DEBUG line "toggle of ... confirmed after <n> ms").
static constexpr uint32_t TOGGLE_HOLD_MS = 3000;
// Now playing's volume box stays this long after the last detent.
static constexpr uint32_t VOLUME_TOAST_MS = 1500;

static const char *const HOME_ID = "_home";
// The view of Home's overview (the integration's HOME_VIEW); Home's rooms are `<area>/carousel`.
static const char *const OVERVIEW_VIEW = "overview";

// The apps in App's order: the names the model's `apps` and the start view (`app:<name>`) use,
// their strings' keys and fallbacks, and their icons (icons.yaml).
// Screen's name is the screen's own label (the model's `screen.label`), APP_KEYS' only a fallback.
static const char *const APP_NAMES[APP_COUNT] = {"launcher", "shortcuts", "media", "light", "room", "screen", "home"};
static const char *const APP_KEYS[APP_COUNT] = {"",         "app_shortcuts", "app_media", "app_light",
                                                "app_room", "app_screen",    "app_home"};
static const char *const APP_FALLBACKS[APP_COUNT] = {"", "Shortcuts", "Media", "Light", "Room", "Screen", "Home"};
static const char *const APP_ICONS[APP_COUNT] = {"mdi:home",        "mdi:lightning-bolt", "mdi:music", "mdi:lightbulb",
                                                 "mdi:thermometer", "mdi:monitor",        "mdi:home"};
// The view each app reports in its focus (Home: OVERVIEW_VIEW or "carousel", by subpage).
static const char *const APP_VIEWS[APP_COUNT] = {"launcher", "shortcuts", "media", "light",
                                                 "climate",  "screen",    "carousel"};
// The Screen app: the view its events and values name, and the time after the last detent before
// the highlighted screen is asked for (one call, never one per detent).
static const char *const SCREEN_VIEW = "screen";
static constexpr uint32_t SCREEN_SETTLE_MS = 200;
// Its screens as dots on the lower rim: SCREEN_DOT px each, SCREEN_DOT_DEG apart, centred on 6
// o'clock at SCREEN_DOT_R from the centre (inside the rim at 175, below the state line).
static constexpr int SCREEN_DOT = 12;
static constexpr int SCREEN_DOT_R = 140;
static constexpr float SCREEN_DOT_DEG = 11.0f;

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
  this->setup_power_management_();
  // A new key whenever App's numbers or the record's meaning move (v1's record was a mode, an area
  // and a view; _4: Screen before Home; _5: the Screen app's sensor in `area`), so an old record is
  // not read as another app.
  this->last_pref_ = global_preferences->make_preference<LastView>(fnv1_hash("knob_last_view_5"));
  if (!this->last_pref_.load(&this->last_)) {
    memset(&this->last_, 0, sizeof(this->last_));
  }
  this->last_.area[sizeof(this->last_.area) - 1] = 0;
  if (this->last_.app >= APP_COUNT)
    this->last_.app = 0;
  if (this->battery_ != nullptr)
    this->battery_->add_on_state_callback([this](float v) { this->on_battery_(v); });
  if (s_after_empty) {
    // early_boot kept Wi-Fi from starting: check_after_empty_ starts it, or the knob sleeps again.
    this->after_empty_ = true;
    this->wifi_off_ = true;
    this->wifi_change_ms_ = millis();
    ESP_LOGW(TAG, "woken from the empty sleep: Wi-Fi waits for the battery's reading");
  }
  this->apply_backlight_();
}

// Why the chip last started (amendment 23), for the Last reset entity: a brown-out (the supply
// dipped, e.g. a weak cell under a radio peak) tells apart from a power-on, a watchdog or a crash.
const char *KnobUI::reset_reason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "power on";
    case ESP_RST_EXT: return "external pin";
    case ESP_RST_SW: return "software restart";
    case ESP_RST_PANIC: return "crash";
    case ESP_RST_INT_WDT: return "interrupt watchdog";
    case ESP_RST_TASK_WDT: return "task watchdog";
    case ESP_RST_WDT: return "other watchdog";
    case ESP_RST_DEEPSLEEP: return "deep sleep wake";
    case ESP_RST_BROWNOUT: return "brown-out";
    case ESP_RST_SDIO: return "SDIO";
    case ESP_RST_USB: return "USB";
    case ESP_RST_JTAG: return "JTAG";
    case ESP_RST_EFUSE: return "eFuse error";
    case ESP_RST_PWR_GLITCH: return "power glitch";
    case ESP_RST_CPU_LOCKUP: return "CPU lockup";
    default: return "unknown";
  }
}

void KnobUI::early_boot() {
  for (gpio_num_t pin : SLEEP_LOW_PINS)
    gpio_hold_dis(pin);
  for (gpio_num_t pin : SLEEP_HIGH_PINS)
    gpio_hold_dis(pin);
#if !SOC_GPIO_SUPPORT_HOLD_SINGLE_IO_IN_DSLP
  gpio_deep_sleep_hold_dis();
#endif
  s_after_empty = s_empty_sleep && esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT1;
  s_empty_sleep = false;
#ifdef USE_WIFI
  if (s_after_empty && wifi::global_wifi_component != nullptr)
    wifi::global_wifi_component->set_enable_on_boot(false);
#endif
}

static void hold_level(gpio_num_t pin, int level) {
  gpio_set_level(pin, level);
  gpio_set_direction(pin, GPIO_MODE_OUTPUT);  // also takes the pin from its peripheral (LEDC, RMT)
  gpio_set_pull_mode(pin, GPIO_FLOATING);
  gpio_set_level(pin, level);
  gpio_hold_en(pin);
}

void KnobUI::prepare_deep_sleep() {
  s_empty_sleep = true;
  for (gpio_num_t pin : SLEEP_LOW_PINS)
    hold_level(pin, 0);
  for (gpio_num_t pin : SLEEP_HIGH_PINS)
    hold_level(pin, 1);
#if !SOC_GPIO_SUPPORT_HOLD_SINGLE_IO_IN_DSLP
  gpio_deep_sleep_hold_en();
#endif
  // ext1 needs the RTC's own pull-ups (the GPIO ones are off in deep sleep), so the RTC
  // peripherals stay powered. A wake pin already low would wake the knob at once, again and again
  // (a stuck line): it is left out of this sleep.
  esp_sleep_pd_config(ESP_PD_DOMAIN_RTC_PERIPH, ESP_PD_OPTION_ON);
  uint64_t mask = 0;
  for (gpio_num_t pin : WAKE_PINS) {
    if (gpio_get_level(pin) == 0) {
      ESP_LOGW(TAG, "GPIO%d is low before the sleep: not a wake pin this time", (int) pin);
      continue;
    }
    rtc_gpio_pullup_en(pin);
    rtc_gpio_pulldown_dis(pin);
    mask |= 1ULL << pin;
  }
  if (mask != 0)
    esp_sleep_enable_ext1_wakeup(mask, ESP_EXT1_WAKEUP_ANY_LOW);
  else
    ESP_LOGW(TAG, "every wake pin is low: only the power switch wakes the knob");
}

// A reading of the rail (every 5 s): the average, its trend, the charge, low.
void KnobUI::on_battery_(float v) {
  const uint32_t now = millis();
  if (std::isnan(v) || v < RAIL_MIN_V) {
    this->rail_valid_ = false;  // nothing decided on it: no power-down, the last estimate stays
    return;
  }
  this->rail_valid_ = true;
  if (this->after_empty_ && now >= WAKE_SETTLE_MS) {
    // After the empty sleep: a charger shows as a rise of the rail. Not the first WAKE_SETTLE_MS
    // (the backlight and display start-up sag and recover), each reading the median of the last
    // three (ADC noise), measured against the lowest median since: WAKE_RISE_READINGS in a row
    // at least WAKE_RISE_V above it count.
    this->wake_raw_[this->wake_raw_count_ % 3] = v;
    this->wake_raw_count_++;
    if (this->wake_raw_count_ >= 3) {
      const float a = this->wake_raw_[0], b = this->wake_raw_[1], c = this->wake_raw_[2];
      const float median = std::max(std::min(a, b), std::min(std::max(a, b), c));
      if (std::isnan(this->wake_min_v_) || median < this->wake_min_v_) {
        this->wake_min_v_ = median;
        this->wake_rises_ = 0;
      } else if (median >= this->wake_min_v_ + WAKE_RISE_V) {
        this->wake_rises_++;
      } else {
        this->wake_rises_ = 0;
      }
    }
  }
  // The charger plugged in or pulled out: a jump of the rail (JUMP_V), seen at once.
  // A charger's rail is at CHARGER_MIN_V or more even with a flat cell: a jump up that ends below
  // it is a load change, and a charger seen by a jump ends when the rail drops below it. Not in
  // the first WAKE_SETTLE_MS after boot (the backlight's and display's start-up sag recovers).
  if (this->jump_charger_ && v < CHARGER_MIN_V) {
    ESP_LOGI(TAG, "the rail fell to %.2f V: the charger went", v);
    this->rising_ = this->jump_charger_ = false;
    this->battery_arc_until_ms_ = now + BATTERY_ARC_MS;
  }
  if (!std::isnan(this->rail_avg_) && !this->on_usb_ && now >= WAKE_SETTLE_MS) {
    const float d = v - this->rail_avg_;
    const int dir = d >= JUMP_V && v >= CHARGER_MIN_V ? 1 : d <= -JUMP_V ? -1 : 0;
    if (dir != 0 && dir == this->jump_dir_) {
      if (++this->jump_count_ >= JUMP_READINGS) {
        const bool in = dir > 0;
        if (in != this->rising_)
          ESP_LOGI(TAG, "the rail jumped %+.2f V: the charger %s", d, in ? "came" : "went");
        this->rising_ = in;
        this->jump_charger_ = in;
        if (!in)
          this->battery_arc_until_ms_ = now + BATTERY_ARC_MS;
        this->rail_avg_ = v;  // the new level at once, not the average's 25 s
        this->rail_count_ = 0;  // the trend starts again from it
        this->jump_count_ = 0;
        this->jump_dir_ = 0;
      }
    } else {
      this->jump_dir_ = dir;
      this->jump_count_ = dir != 0 ? 1 : 0;
    }
  }
  this->rail_avg_ = std::isnan(this->rail_avg_) ? v : this->rail_avg_ + RAIL_EMA * (v - this->rail_avg_);
  if (this->rail_count_ == 0 || now - this->rail_history_ms_ >= RAIL_HISTORY_MS) {
    this->rail_history_ms_ = now;
    if (this->rail_count_ == RAIL_HISTORY)
      std::copy(this->rail_history_ + 1, this->rail_history_ + RAIL_HISTORY, this->rail_history_);
    else
      this->rail_count_++;
    this->rail_history_[this->rail_count_ - 1] = this->rail_avg_;
    const size_t n = this->rail_count_;
    const float *h = this->rail_history_;
    const bool fall_quiet = now - this->load_change_ms_ >= LOAD_QUIET_MS + RISE_WINDOW * RAIL_HISTORY_MS;
    if (n > RISE_WINDOW && fall_quiet && h[n - 1] - h[n - 1 - RISE_WINDOW] <= -RISE_V) {
      this->rising_ = false;
      this->jump_charger_ = false;
    } else if (n > 2 * RISE_WINDOW) {
      const bool quiet = now - this->load_change_ms_ >= LOAD_QUIET_MS + 2 * RISE_WINDOW * RAIL_HISTORY_MS;
      const float recent = h[n - 1] - h[n - 1 - RISE_WINDOW];
      const float older = h[n - 1 - RISE_WINDOW] - h[n - 1 - 2 * RISE_WINDOW];
      if (quiet && recent >= RISE_V && older >= RISE_V)
        this->rising_ = true;
    }
    // Ten minutes without a rise: not charging. Not after a jump in: a flat cell's rail on the
    // charger rises too slowly for it; the jump out or the fall above ends that one.
    if (n == RAIL_HISTORY && !this->jump_charger_ && this->rail_history_[n - 1] - this->rail_history_[0] < STEADY_V)
      this->rising_ = false;
  }
  const int before = this->percent_;
  const bool was_charger = this->charging_, was_full = this->probably_full_, was_low = this->low_;
  // On USB (USB_* above).
  if (!this->usb_known_) {
    this->usb_known_ = true;
    this->on_usb_ = v >= USB_ON_V;
  } else if (!this->on_usb_) {
    this->usb_count_ = v >= USB_ON_V ? this->usb_count_ + 1 : 0;
    if (this->usb_count_ >= USB_ON_READINGS) {
      this->on_usb_ = true;
      this->usb_count_ = 0;
    }
  } else {
    this->usb_count_ = v < USB_OFF_V ? this->usb_count_ + 1 : 0;
    if (this->usb_count_ >= USB_OFF_READINGS) {
      this->on_usb_ = false;
      this->usb_count_ = 0;
      this->rising_ = false;  // the rise was USB's
      this->jump_charger_ = false;
      this->battery_arc_until_ms_ = now + BATTERY_ARC_MS;
    }
  }
  const bool usb = this->on_usb_;
  // charging_ means "on the charger": on USB or the rail rising. The knob cannot see whether the
  // cell takes a charge or is full (the charger's state is not readable).
  this->charging_ = usb || this->rising_;
  if (this->charging_) {
    // On the charger: nothing estimated, percent_ keeps the last on-battery value.
    if (!this->on_charger_) {
      this->on_charger_ = true;
      this->charger_since_ms_ = now;
      this->charged_ = false;
    }
    if ((usb && now - this->charger_since_ms_ >= CHARGED_USB_MS) || (!usb && this->rail_avg_ >= CHARGED_V))
      this->charged_ = true;
    this->probably_full_ = now - this->charger_since_ms_ >= PROBABLY_FULL_MS;
    this->sample_count_ = 0;
  } else {
    this->probably_full_ = false;
    if (this->on_charger_) {
      this->on_charger_ = false;
      this->settle_until_ms_ = (now + SETTLE_MS) | 1;
      ESP_LOGI(TAG, "off the charger%s: holding %d %% for %u min", this->charged_ ? " (charged)" : "",
               this->percent_, (unsigned) (SETTLE_MS / 60000));
    }
    const bool settling = this->settle_until_ms_ != 0 && (int32_t) (now - this->settle_until_ms_) < 0;
    if (!settling && this->settle_until_ms_ != 0) {
      this->settle_until_ms_ = 0;
      this->after_settle_ = true;  // the next sample may replace the held value
    }
    // The one load state (dimmed or off, no traffic): a sample of the mean of its readings.
    const bool quiet = this->screen_ != Screen::ACTIVE && now - this->load_change_ms_ >= SAMPLE_QUIET_MS &&
                       now - this->traffic_ms_ >= SAMPLE_QUIET_MS;
    // Just booted on a high rail: maybe a flat cell on a charger; the trend decides first.
    const bool ambiguous = this->percent_ < 0 && now < BOOT_TREND_MS && this->rail_avg_ >= BOOT_AMBIGUOUS_V;
    if (settling || !quiet || ambiguous) {
      this->sample_count_ = 0;  // the stretch ends; the value holds
    } else {
      this->samples_[this->sample_count_ % SAMPLE_WINDOW] = v;
      this->sample_count_++;
      const uint8_t n = std::min<uint32_t>(this->sample_count_, SAMPLE_WINDOW);
      if (n >= SAMPLE_MIN) {
        float sum = 0;
        for (uint8_t i = 0; i < n; i++)
          sum += this->samples_[i];
        const int p = (int) lroundf(battery_percent_of(sum / n));
        if (this->percent_ < 0 || (this->after_settle_ && this->charged_))
          this->percent_ = p;  // nothing trusted yet, or a real charge: the sample as it is
        else
          this->percent_ = std::min(this->percent_, p);  // on battery the charge only falls
        if (this->after_settle_) {
          this->after_settle_ = false;
          this->charged_ = false;
        }
      }
    }
    // Near empty the load state is not waited for: the power-down must come in a long session.
    const int loaded = (int) lroundf(battery_percent_of(this->rail_avg_));
    if (!settling && loaded <= EMPTY_PERCENT && (this->percent_ < 0 || loaded < this->percent_))
      this->percent_ = loaded;
  }
  if (this->charging_ || this->percent_ > LOW_CLEAR_PERCENT)
    this->low_ = false;
  else if (this->percent_ >= 0 && this->percent_ <= LOW_PERCENT)
    this->low_ = true;
  if (this->low_ && !was_low && this->wifi_off_ && !this->after_empty_) {
    // Asleep with Wi-Fi off: Home Assistant would learn it only at the next touch.
    ESP_LOGI(TAG, "battery low with Wi-Fi off: Wi-Fi on for %u s to report it", (unsigned) (LOW_REPORT_MS / 1000));
    this->low_report_until_ms_ = (now + LOW_REPORT_MS) | 1;
    this->wake_wifi_();
  }
  if (this->charging_ != was_charger || this->probably_full_ != was_full || this->low_ != was_low)
    ESP_LOGI(TAG, "battery %d %% (rail %.2f V)%s%s%s", this->percent_, this->rail_avg_,
             this->charging_ ? ", on the charger" : "", this->probably_full_ ? ", probably full" : "",
             this->low_ ? ", low" : "");
  if (this->percent_ != before || this->charging_ != was_charger || this->probably_full_ != was_full ||
      this->low_ != was_low)
    this->render_();
}

void KnobUI::dump_config() {
  ESP_LOGCONFIG(TAG, "Knob UI (protocol v%d):", PROTOCOL_VERSION);
  ESP_LOGCONFIG(TAG, "  Model limit: %u bytes (warn above %u)", (unsigned) MAX_MODEL_BYTES,
                (unsigned) MODEL_WARN_BYTES);
  ESP_LOGCONFIG(TAG, "  Last app: %s '%s'", APP_NAMES[this->last_.app], this->last_.area);
  ESP_LOGCONFIG(TAG, "  Last reset: %s", reset_reason());
  if (this->pm_ok_)
    ESP_LOGCONFIG(TAG, "  Power management: %d-%d MHz, light sleep with the screen off (now: %s, %s)", PM_MIN_MHZ,
                  PM_MAX_MHZ, this->cpu_held_ ? "fast" : "slow", this->light_sleep_ ? "light sleep" : "awake");
  else
    ESP_LOGCONFIG(TAG, "  Power management: off");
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
  this->check_hello_();
  this->check_battery_();  // first: USB is known before check_after_empty_ judges the battery
  this->check_after_empty_();
  // A toggle no push confirmed: the knob asks for its values again (the focus), which shows the
  // light's state.
  bool expired = false;
  for (auto &t : this->toggles_)
    if (t.active && now - t.since_ms >= TOGGLE_HOLD_MS) {
      t.active = false;
      expired = true;
    }
  for (ScreenApp &a : this->screen_apps_)
    if (a.toggle.active && now - a.toggle.since_ms >= TOGGLE_HOLD_MS) {
      a.toggle.active = false;
      expired = true;
    }
  if (expired) {
    ESP_LOGD(TAG, "toggle not confirmed after %u ms: asking for the values again", (unsigned) TOGGLE_HOLD_MS);
    if (this->online_ && this->model_ok_) {
      this->focus_area_.clear();
      this->report_focus_(true);
    }
  }
  if (this->toast_shown_ && (int32_t) (now - this->toast_until_ms_) >= 0) {
    this->toast_shown_ = false;
    lv_obj_fade_out(this->np_toast_, 300, 0);
  }
  this->check_light_sleep_wake_();
  this->check_wifi_();
  this->check_fresh_();
  this->tick_progress_();
  for (size_t i = 0; i < this->screen_apps_.size(); i++) {
    ScreenApp &a = this->screen_apps_[i];
    // A Screen app's choice, once the wheel has settled (SCREEN_SETTLE_MS without a detent).
    if (a.pick_at != 0 && now - a.pick_at >= SCREEN_SETTLE_MS)
      this->send_screen_pick_(a);
    // A choice the screen never showed (it refused it, so no push came): after TOGGLE_HOLD_MS the
    // highlight goes back to the screen on now.
    if (!a.sent.empty() && a.pick_at == 0 &&
        (int32_t) (now - a.sent_ms) >= (int32_t) TOGGLE_HOLD_MS) {  // sent this loop: not yet
      ESP_LOGD(TAG, "screen choice %s on %s not shown after %u ms", a.sent.c_str(), a.entity.c_str(),
               (unsigned) TOGGLE_HOLD_MS);
      a.sent.clear();
      a.pick = this->screen_current_(a);
      if (this->app_ == App::SCREEN && i == this->screen_idx_)
        this->render_();
    }
  }
  this->send_(this->turn_, this->last_turn_send_ms_, false);
  this->send_(this->focus_, this->last_focus_send_ms_, false);
  if (this->test_duty_ >= 0 && now - this->test_duty_since_ms_ >= TEST_DUTY_MS) {
    ESP_LOGI(TAG, "backlight test duty ended after %u s", (unsigned) (TEST_DUTY_MS / 1000));
    this->end_test_duty_();
  }
  // Active -> dim at dim_after_s -> off at off_after_s (0: never), to save the battery. An off at
  // or before the dim time skips the dim. Any touch or turn, or set_screen on, leaves both.
  // Not while "Connect the charger" shows: it stays readable until the power-down.
  if (this->test_duty_ < 0 && this->screen_ != Screen::OFF && !this->empty_shown_) {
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
  if (online && this->hello_pending_)
    this->hello_at_ms_ = millis() + HELLO_DELAY_MS;  // events reach Home Assistant once it subscribed
  this->render_();
}

void KnobUI::client_connected() {
  this->traffic_ms_ = millis();  // radio traffic: no battery sample for a while
  ESP_LOGD(TAG, "Home Assistant connected: hello in %u ms", (unsigned) HELLO_DELAY_MS);
  this->hello_pending_ = true;
  this->hello_second_ = true;
  this->hello_at_ms_ = millis() + HELLO_DELAY_MS;
  this->hello_retries_left_ = HELLO_RETRIES;
}

// The hello of this connection, a second one at HELLO_CHECK_MS, then the retries while the knob
// has no model (HELLO_* in knob_ui.h).
void KnobUI::check_hello_() {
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
    // The second hello, also with a model (a stale one after a reconnect without a reboot).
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
  this->emit_("", "", "hello", std::to_string(PROTOCOL_VERSION), 0);
  if (this->screen_ == Screen::OFF)
    this->emit_("", "", "screen", "off", 0);  // Home Assistant takes a connected knob as lit
}

// Wi-Fi off after wifi_off_after_min (default 15) without a touch or turn (battery); any input
// turns it on.
// On the charger (USB or charging) Wi-Fi stays on, and comes back on if it was off; the timer
// counts again from the moment the knob leaves the charger (the owner's rule).
void KnobUI::check_wifi_() {
#ifdef USE_WIFI
  auto *wifi = wifi::global_wifi_component;
  if (wifi == nullptr)
    return;
  const uint32_t now = millis();
  const uint32_t idle = lv_display_get_inactive_time(nullptr);
  if (this->after_empty_)
    return;  // check_after_empty_ decides (a touch now must not start Wi-Fi on an empty cell)
  if (now - this->wifi_ps_check_ms_ >= 1000) {
    this->wifi_ps_check_ms_ = now;
    this->apply_wifi_power_save_();  // after a reconnect, and when the charger comes or goes
    this->apply_power_locks_();      // the charger, an OTA
  }
  const bool charger = this->on_usb_ || this->charging_;
  if (charger)
    this->charger_ms_ = now;  // the last moment on the charger: the timer starts from it
  if (this->wifi_off_) {
    // An input since Wi-Fi went off (LVGL's inactivity is shorter than the time since), or the
    // charger: on again.
    if (charger) {
      ESP_LOGI(TAG, "on the charger: Wi-Fi on");
      this->wake_wifi_();
    } else if (idle < now - this->wifi_change_ms_) {
      this->wake_wifi_();
    }
    return;
  }
  // The only thing that switches Wi-Fi off (the owner's rule): this long since the last input and
  // since the knob left the charger, never on it, never during an OTA. A reconnect that takes
  // long keeps trying (ESPHome's own retries).
  const uint32_t off_ms = this->wifi_off_after_min_ * 60000;
  const bool reporting = this->low_report_until_ms_ != 0 && (int32_t) (now - this->low_report_until_ms_) < 0;
  if (!reporting)
    this->low_report_until_ms_ = 0;
  if (this->wifi_off_after_min_ > 0 && !this->ota_active_ && !charger && !reporting && idle > off_ms &&
      now - this->charger_ms_ > off_ms) {
    ESP_LOGI(TAG, "Wi-Fi off after %u min without a touch or turn; any input turns it on",
             (unsigned) this->wifi_off_after_min_);
    this->wifi_off_ = true;
    this->wifi_change_ms_ = now;
    this->load_change_ms_ = now;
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
  this->load_change_ms_ = this->wifi_change_ms_;
  wifi::global_wifi_component->enable();
  this->render_();
#endif
}

// --- power management (amendment 22) --------------------------------------------------------------

#ifdef KNOB_UI_RMT_RING
// The ring's RMT channel is a protected member of a final class: read through the explicit-
// instantiation rule (access checks do not apply to the names in an explicit instantiation).
namespace {
using RingOutput = esphome::esp32_rmt_led_strip::ESP32RMTLEDStripLightOutput;
rmt_channel_handle_t RingOutput::*ring_channel_member();
template<rmt_channel_handle_t RingOutput::*M> struct RingChannelAccess {
  friend rmt_channel_handle_t RingOutput::*ring_channel_member() { return M; }
};
template struct RingChannelAccess<&RingOutput::channel_>;
}  // namespace
#endif

// The ring's driver holds a no-light-sleep lock while its channel is enabled: off for a light
// sleep (after its last frame), on again before the next write.
void KnobUI::set_ring_rmt_(bool on) {
#ifdef KNOB_UI_RMT_RING
  if (this->led_ring_ == nullptr || on != this->ring_disabled_)
    return;
  auto *out = static_cast<RingOutput *>(this->led_ring_->get_output());
  rmt_channel_handle_t ch = out->*ring_channel_member();
  if (ch == nullptr)
    return;
  if (on) {
    this->ring_disabled_ = rmt_enable(ch) != ESP_OK;
  } else {
    rmt_tx_wait_all_done(ch, 100);
    this->ring_disabled_ = rmt_disable(ch) == ESP_OK;
  }
#endif
}

// The ring's effect sends a frame at every update, even a dark one, and a frame to a stopped
// channel blocks the loop for a second: the ring is off (no effect, no frames) for a light sleep,
// its channel stops a couple of passes later, and both come back before the next frame.
void KnobUI::set_ring_light_(bool on) {
#ifdef KNOB_UI_RMT_RING
  if (this->led_ring_ == nullptr)
    return;
  if (on) {
    this->set_ring_rmt_(true);
    auto call = this->led_ring_->turn_on();
    call.set_brightness(1.0f);
    call.set_effect("Knob");
    call.set_transition_length(0);
    call.set_save(false);
    call.perform();
  } else {
    this->ring_off_passes_ = 0;
    auto call = this->led_ring_->turn_off();
    call.set_transition_length(0);
    call.set_save(false);
    call.perform();
  }
#endif
}

// Runs in the idle task right after each light sleep, interrupts off (so only IRAM code: the pins
// are read from the register): notes the wake lines that are low and wakes the main loop, which
// would otherwise sleep on to its next pass. A timer or Wi-Fi wake finds every line high.
static IRAM_ATTR esp_err_t on_light_sleep_exit(int64_t sleep_time_us, void *arg) {
  if (sleep_time_us <= 0)
    return ESP_OK;  // the sleep was refused: no wake to read
  // The wake cause, not the lines' levels alone: by the time the CPU runs (it was powered down) a
  // touch's pulse or a fast detent may be over.
  const bool by_gpio = esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_GPIO;
  // The wake lines one by one, not WAKE_PINS: a const array may sit in flash.
  uint32_t low = 0;
  if (gpio_ll_get_level(&GPIO, GPIO_NUM_1) == 0)
    low |= 1U << GPIO_NUM_1;
  if (gpio_ll_get_level(&GPIO, GPIO_NUM_2) == 0)
    low |= 1U << GPIO_NUM_2;
  if (gpio_ll_get_level(&GPIO, GPIO_NUM_7) == 0)
    low |= 1U << GPIO_NUM_7;
  if (low == 0 && !by_gpio)
    return ESP_OK;
  s_wake_pins.fetch_or(low | (by_gpio ? WAKE_BY_GPIO : 0), std::memory_order_relaxed);
  esphome::App.wake_loop_isrsafe(nullptr);
  return ESP_OK;
}

void KnobUI::setup_power_management_() {
  esp_pm_config_t config = {};
  config.max_freq_mhz = PM_MAX_MHZ;
  config.min_freq_mhz = PM_MIN_MHZ;
  config.light_sleep_enable = true;
  esp_err_t err = esp_pm_configure(&config);
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "power management off: esp_pm_configure: %s", esp_err_to_name(err));
    return;
  }
  esp_pm_lock_handle_t no_sleep = nullptr, cpu = nullptr;
  if (esp_pm_lock_create(ESP_PM_NO_LIGHT_SLEEP, 0, "knob_awake", &no_sleep) != ESP_OK ||
      esp_pm_lock_create(ESP_PM_CPU_FREQ_MAX, 0, "knob_fast", &cpu) != ESP_OK) {
    ESP_LOGW(TAG, "power management off: no locks");
    return;
  }
  for (gpio_num_t pin : LIGHT_SLEEP_KEEP_PINS)
    gpio_sleep_sel_dis(pin);
  this->no_sleep_lock_ = no_sleep;
  this->cpu_lock_ = cpu;
  // Awake and fast until apply_power_locks_ decides otherwise.
  esp_pm_lock_acquire(no_sleep);
  esp_pm_lock_acquire(cpu);
  this->no_sleep_held_ = this->cpu_held_ = true;
  esp_pm_sleep_cbs_register_config_t cbs = {};
  cbs.exit_cb = on_light_sleep_exit;
  esp_pm_light_sleep_register_cbs(&cbs);
  this->pm_ok_ = true;
  ESP_LOGI(TAG, "power management: %d-%d MHz, light sleep with the screen off", PM_MIN_MHZ, PM_MAX_MHZ);
}

// Active, or on the charger: 240 MHz and awake (as before). Dimmed: 80 MHz, awake (the dimmed
// backlight's PWM needs the clock). Off, off the charger: light sleep. Never during an OTA, nor
// while "Connect the charger" shows or the knob powers down.
void KnobUI::apply_power_locks_() {
  if (!this->pm_ok_)
    return;
  const bool charger = this->on_usb_ || this->charging_;
  const bool busy = this->ota_active_ || this->empty_shown_ || this->powering_down_ || this->after_empty_ ||
                    !this->built_ || this->test_duty_ >= 0;
  const bool fast = charger || busy || this->screen_ == Screen::ACTIVE;
  const bool awake = fast || this->screen_ != Screen::OFF;
  auto *cpu = static_cast<esp_pm_lock_handle_t>(this->cpu_lock_);
  auto *no_sleep = static_cast<esp_pm_lock_handle_t>(this->no_sleep_lock_);
  if (fast != this->cpu_held_) {
    fast ? esp_pm_lock_acquire(cpu) : esp_pm_lock_release(cpu);
    this->cpu_held_ = fast;
  }
  if (awake && !this->no_sleep_held_) {
    esp_pm_lock_acquire(no_sleep);
    this->no_sleep_held_ = true;
    this->leave_light_sleep_();
  } else if (!awake && this->no_sleep_held_) {
    this->enter_light_sleep_();
    esp_pm_lock_release(no_sleep);
    this->no_sleep_held_ = false;
  }
}

void KnobUI::enter_light_sleep_() {
  if (this->light_sleep_)
    return;
  s_wake_pins.store(0, std::memory_order_relaxed);
  for (gpio_num_t pin : WAKE_PINS) {
    gpio_intr_disable(pin);  // the encoder's and the touch's own interrupts wait (no level storm)
    if (gpio_get_level(pin) == 0)
      continue;  // a line already low would wake the knob again and again
    gpio_wakeup_enable(pin, GPIO_INTR_LOW_LEVEL);
  }
  esp_sleep_enable_gpio_wakeup();
  this->loop_interval_before_ = esphome::App.get_loop_interval();
  esphome::App.set_loop_interval(LIGHT_SLEEP_LOOP_MS);
  this->set_ring_light_(false);
  this->light_sleep_ = true;
  ESP_LOGD(TAG, "light sleep: on (a turn or a touch wakes the knob)");
}

void KnobUI::leave_light_sleep_() {
  if (!this->light_sleep_)
    return;
  this->light_sleep_ = false;
  this->set_ring_light_(true);
  esphome::App.set_loop_interval(this->loop_interval_before_);
  for (gpio_num_t pin : WAKE_PINS) {
    gpio_wakeup_disable(pin);  // it also resets the pin's interrupt type: set it again
    gpio_set_intr_type(pin, pin == GPIO_NUM_7 ? GPIO_INTR_NEGEDGE : GPIO_INTR_ANYEDGE);
    gpio_intr_enable(pin);
  }
  ESP_LOGD(TAG, "light sleep: off");
}

// A turn or a touch woke the knob from light sleep: the turn's detent is a step (the encoder's
// interrupt was off), a touch only wakes.
void KnobUI::check_light_sleep_wake_() {
  uint32_t pins = s_wake_pins.exchange(0, std::memory_order_relaxed);
  if (!this->light_sleep_)
    return;
  // The ring's last frame (dark) went out on an earlier pass: its channel can stop now.
  if (!this->ring_disabled_ && ++this->ring_off_passes_ >= 2)
    this->set_ring_rmt_(false);
  // A line low at this pass (a held finger, a slow detent) wakes too, should the GPIO wake be missed.
  for (gpio_num_t pin : WAKE_PINS)
    if (gpio_get_level(pin) == 0)
      pins |= 1U << pin;
  if (pins == 0)
    return;
  ESP_LOGD(TAG, "woken from light sleep by GPIO mask 0x%x", (unsigned) pins);
  this->wake_wifi_();
  if (pins & (1U << GPIO_NUM_1)) {
    this->step(1);  // wakes the screen, which takes the locks back
  } else if (pins & (1U << GPIO_NUM_2)) {
    this->step(-1);
  } else if (!this->input_blocked_()) {
    // A touch only wakes, as on a dimmed screen: the shield stays for that finger (its interrupt
    // was off, so LVGL has not seen the press yet) and goes on its release, or after
    // SHIELD_AFTER_WAKE_MS if the finger was already gone.
    if (this->built_)
      lv_display_trigger_activity(nullptr);
    this->shield_pressed_ = true;
    this->wake_(false);
    this->set_timeout("shield_after_wake", SHIELD_AFTER_WAKE_MS, [this]() {
      lv_indev_t *touch = lv_indev_get_next(nullptr);
      const bool down = touch != nullptr && lv_indev_get_state(touch) == LV_INDEV_STATE_PRESSED;
      if (!down && this->shield_pressed_) {
        this->shield_pressed_ = false;
        if (this->screen_ == Screen::ACTIVE)
          show(this->shield_, false);
      }
    });
  }
  this->apply_power_locks_();  // also when the screen stayed off (a blocked input)
}

void KnobUI::check_battery_() {
  if (this->battery_ == nullptr || !this->battery_->has_state())
    return;
  const float v = this->battery_->state;
  if (std::isnan(v))
    return;
  // USB and the charger are decided per reading, in on_battery_.
  if (this->after_empty_)
    return;  // check_after_empty_ decides after an empty sleep
  // Empty: at or below EMPTY_PERCENT, not charging, on a plausible reading, for EMPTY_AFTER_MS:
  // "Connect the charger" for EMPTY_SHOW_MS, then a clean power-down (before the brown-out boot
  // loop of 2026-11-29). Only seeing the charger in between cancels it (on battery the trusted
  // percentage does not rise).
  const uint32_t now = millis();
  const bool empty = this->rail_valid_ && !this->charging_ && this->percent_ >= 0 && this->percent_ <= EMPTY_PERCENT;
  if (!empty) {
    this->empty_since_ms_ = 0;
    if (this->empty_shown_ && !this->powering_down_) {
      ESP_LOGI(TAG, "battery no longer empty: the power-down is cancelled");
      this->empty_shown_ = false;
      this->render_();
    }
    return;
  }
  if (this->empty_since_ms_ == 0)
    this->empty_since_ms_ = now | 1;
  if (!this->empty_shown_ && now - this->empty_since_ms_ >= EMPTY_AFTER_MS) {
    ESP_LOGW(TAG, "battery empty (%d %%, rail %.2f V): \"Connect the charger\", power-down in %u s", this->percent_,
             this->rail_avg_, (unsigned) (EMPTY_SHOW_MS / 1000));
    this->empty_shown_ = true;
    this->empty_shown_ms_ = now;
    if (this->built_)
      lv_display_trigger_activity(nullptr);
    this->set_screen_(Screen::ACTIVE);
    this->render_();
  }
  if (this->empty_shown_ && !this->powering_down_ && now - this->empty_shown_ms_ >= EMPTY_SHOW_MS)
    this->power_down_();
}

// Woken from the empty sleep (Wi-Fi off, input ignored). It runs as usual, Wi-Fi started, as soon
// as one of these holds: USB (a rail above USB_ON_V), the estimate above EMPTY_PERCENT (a charger
// with a flat cell usually reads well above it), or the rail rising (on_battery_: a charger below
// USB_ON_V; then charging).
// Still empty with none of these: "Connect the charger" while the rail is watched for
// EMPTY_AGAIN_WATCH_MS, then sleep again.
void KnobUI::check_after_empty_() {
  if (!this->after_empty_ || this->powering_down_ || !this->built_)
    return;
  const uint32_t now = millis();
  const bool rose = this->wake_rises_ >= WAKE_RISE_READINGS;
  // The loaded estimate decides here (lower than the idle one: on the safe side); the trusted
  // percentage needs the dimmed load state, which this wake does not reach.
  const bool known = this->rail_valid_ && !std::isnan(this->rail_avg_);
  const int loaded = known ? (int) lroundf(battery_percent_of(this->rail_avg_)) : -1;
  if (this->on_usb_ || rose || loaded > EMPTY_PERCENT) {
    if (rose && !this->on_usb_) {
      this->rising_ = true;  // a charger below USB_ON_V: on the charger (the trend's rules end it)
      this->charging_ = true;
      this->low_ = false;
    }
    ESP_LOGI(TAG, "battery ~%d %% loaded (rail %.2f V)%s after the empty sleep: starting Wi-Fi", loaded,
             this->rail_avg_, this->on_usb_ ? ", USB" : rose ? ", rail rising (a charger)" : "");
    this->after_empty_ = false;
    this->empty_shown_ = false;
    this->wake_wifi_();
    this->render_();
    return;
  }
  if (this->empty_shown_) {
    if (now - this->empty_shown_ms_ >= EMPTY_AGAIN_WATCH_MS) {
      ESP_LOGW(TAG, "still empty after %u s, the rail not rising: sleeping again",
               (unsigned) (EMPTY_AGAIN_WATCH_MS / 1000));
      this->power_down_();
    }
    return;
  }
  if (known) {
    ESP_LOGW(TAG, "still empty after the sleep (~%d %% loaded, rail %.2f V): watching the rail for a charger", loaded,
             this->rail_avg_);
    this->empty_shown_ = true;
    this->empty_shown_ms_ = now;
    lv_display_trigger_activity(nullptr);
    this->set_screen_(Screen::ACTIVE);
    this->render_();
    return;
  }
  if (now >= EMPTY_AGAIN_WAIT_MS) {
    ESP_LOGW(TAG, "no plausible battery reading after the empty sleep: starting as usual");
    this->after_empty_ = false;
    this->wake_wifi_();
  }
}

// The ring goes dark and the backlight off first (WS2812s keep their last colour while powered),
// then on_power_down (ui.yaml: the display and the haptic driver to sleep, prepare_deep_sleep,
// deep sleep).
void KnobUI::power_down_() {
  ESP_LOGW(TAG, "powering down: deep sleep until a turn or a touch");
  this->powering_down_ = true;
  if (this->backlight_ != nullptr) {
    auto call = this->backlight_->turn_off();
    call.set_transition_length(0);
    call.perform();
  }
  this->set_timeout("power_down", 300, [this]() { this->power_down_callback_.call(); });
}

// --- protocol: down -----------------------------------------------------------------------------

void KnobUI::set_model(const std::string &json) {
  this->traffic_ms_ = millis();  // radio traffic: no battery sample for a while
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
  const App keep_app = this->app_;
  const App keep_from = this->from_;
  // The Screen app open, by its sensor: the new model's index of the same screen.
  const std::string keep_screen = this->screen_app_() != nullptr ? this->screen_app_()->entity : "";
  const std::string keep_home = this->home_idx_ < this->home_.size() ? this->home_[this->home_idx_].id : "";
  const Overlay keep_overlay = this->overlay_;

  this->strings_.clear();
  for (JsonPairConst kv : root["strings"].as<JsonObjectConst>())
    this->strings_[kv.key().c_str()] = cut_label(str_of(kv.value()));
  // The knob's own room; null: the device has no area (the launcher has Home only).
  JsonObjectConst room = root["room"].as<JsonObjectConst>();
  this->room_id_ = room.isNull() ? "" : str_of(room["id"]);
  this->room_label_ = room.isNull() ? "" : cut_label(str_of(room["label"]));
  this->room_climate_ = !this->room_id_.empty() && (room["climate"] | false);
  JsonObjectConst media = root["media"].as<JsonObjectConst>();
  this->media_entity_ = media.isNull() ? "" : str_of(media["entity"]);
  this->sources_.clear();
  for (JsonVariantConst s : media["sources"].as<JsonArrayConst>())
    if (this->sources_.size() < MAX_SOURCES)
      this->sources_.push_back(str_of(s));  // whole: sent back in "source:<name>"; cut for display only
  // Sound: only with a media key and a board in the room (a Media subpage).
  JsonObjectConst sound = root["sound"].as<JsonObjectConst>();
  this->sound_entity_ = sound.isNull() || this->media_entity_.empty() ? "" : str_of(sound["entity"]);
  this->sound_unit_ = sound.isNull() ? "" : str_of(sound["unit"]);
  JsonObjectConst light = root["light"].as<JsonObjectConst>();
  // Light's targets (iteration 3a): the room's light, then its zones, each with its scenes. Each
  // keeps its place in the model's list (`pos`), which the values follow; one without an entity is
  // left out, a scene without an id too. The values and the subpage follow the entity, not the
  // index: a zone added, removed or moved does not show another light's state.
  const std::string shown = this->target_() != nullptr ? this->target_()->entity : "";
  std::vector<LightTarget> old_targets = std::move(this->targets_);
  std::vector<LightValues> old_values = std::move(this->light_);
  this->targets_.clear();
  this->light_.clear();
  size_t pos = 0;
  for (JsonObjectConst t : light["targets"].as<JsonArrayConst>()) {
    const size_t here = pos++;
    if (this->targets_.size() >= MAX_TARGETS || str_of(t["entity"]).empty())
      continue;
    LightTarget target{str_of(t["entity"]), cut_label(str_of(t["label"])), {}, here};
    for (JsonObjectConst s : t["scenes"].as<JsonArrayConst>())
      if (target.scenes.size() < MAX_SCENES && !str_of(s["id"]).empty())
        target.scenes.push_back(Scene{str_of(s["id"]), cut_label(str_of(s["label"]))});
    LightValues values{};
    for (size_t i = 0; i < old_targets.size() && i < old_values.size(); i++)
      if (old_targets[i].entity == target.entity)
        values = old_values[i];
    if (target.entity == shown)
      this->sub_[(int) App::LIGHT] = this->targets_.size();  // the same light stays on screen
    this->targets_.push_back(std::move(target));
    this->light_.push_back(values);
  }
  for (auto &t : this->toggles_)
    t.active = false;
  this->shortcuts_.clear();
  for (JsonObjectConst a : root["shortcuts"].as<JsonArrayConst>())
    if (this->shortcuts_.size() < MAX_SHORTCUTS && !str_of(a["id"]).empty())
      this->shortcuts_.push_back(
          Shortcut{str_of(a["id"]), cut_label(str_of(a["label"])), str_of(a["icon"]), a["confirm"] | false});
  // The Screen apps (amendment 26): one per screen of the model's `screens`, in its order; an
  // integration from before sends one `screen` (purple). A screen the knob had keeps its values,
  // its highlight and its choice pending; a new one starts without values (its push follows the
  // focus).
  std::vector<ScreenApp> screens;
  if (!this->room_id_.empty()) {
    auto add = [&](JsonObjectConst e, const std::string &tint) {
      const std::string entity = str_of(e["entity"]);
      if (entity.empty() || screens.size() >= MAX_SCREEN_APPS ||
          std::any_of(screens.begin(), screens.end(), [&](const ScreenApp &s) { return s.entity == entity; }))
        return;
      ScreenApp app;
      for (ScreenApp &old : this->screen_apps_)
        if (old.entity == entity)
          app = std::move(old);
      app.entity = entity;
      app.label = cut_label(str_of(e["label"]));
      app.color = screen_tint(tint);
      app.toggle.active = false;  // a new model: its push confirms nothing held from before
      screens.push_back(std::move(app));
    };
    JsonArrayConst listed = root["screens"].as<JsonArrayConst>();
    if (!listed.isNull()) {
      for (JsonObjectConst e : listed)
        add(e, str_of(e["tint"]));
    } else if (!root["screen"].isNull()) {
      add(root["screen"].as<JsonObjectConst>(), "purple");
    }
  }
  this->screen_apps_ = std::move(screens);
  this->screen_idx_ = 0;
  for (size_t i = 0; i < this->screen_apps_.size(); i++)
    if (this->screen_apps_[i].entity == keep_screen)
      this->screen_idx_ = i;
  if (!keep_screen.empty() && (this->screen_apps_.empty() || this->screen_apps_[this->screen_idx_].entity != keep_screen))
    this->screen_idx_ = this->screen_apps_.size();  // the open screen went: Screen is not present
  this->home_.clear();
  for (JsonObjectConst e : root["home"].as<JsonArrayConst>()) {
    if (this->home_.size() >= MAX_HOME)
      break;
    HomeEntry entry{str_of(e["id"]), cut_label(str_of(e["label"]))};
    if (!entry.id.empty())
      this->home_.push_back(std::move(entry));
  }
  // The ring: the apps the model lists that this firmware draws and that have something behind
  // them, once each, in the model's order. Room is a ring entry when the room has Climate & air
  // (iteration 2 change): where the model lists it, else before Home (else last).
  // `screen` stands for every Screen app, one entry each in the model's order.
  this->apps_.clear();
  this->app_screen_.clear();
  for (JsonVariantConst v : root["apps"].as<JsonArrayConst>()) {
    const std::string name = str_of(v);
    for (size_t i = (size_t) App::SHORTCUTS; i < APP_COUNT; i++) {
      const App app = (App) i;
      if (name != APP_NAMES[i] || std::find(this->apps_.begin(), this->apps_.end(), app) != this->apps_.end())
        continue;
      if (app == App::SCREEN) {
        for (size_t k = 0; k < this->screen_apps_.size() && this->apps_.size() < Launcher::MAX_ENTRIES; k++) {
          this->apps_.push_back(app);
          this->app_screen_.push_back(k);
        }
        continue;
      }
      const bool has = app == App::SHORTCUTS ? !this->shortcuts_.empty()
                       : app == App::MEDIA   ? !this->media_entity_.empty()
                       : app == App::LIGHT   ? !this->targets_.empty()
                       : app == App::ROOM    ? this->room_climate_
                                             : !this->home_.empty();
      if (has && this->apps_.size() < Launcher::MAX_ENTRIES) {
        this->apps_.push_back(app);
        this->app_screen_.push_back(0);
      }
    }
  }
  if (this->room_climate_ && this->apps_.size() < Launcher::MAX_ENTRIES &&
      std::find(this->apps_.begin(), this->apps_.end(), App::ROOM) == this->apps_.end()) {
    // Before the first Screen app, else before Home (else last).
    auto at = std::find(this->apps_.begin(), this->apps_.end(), App::SCREEN);
    if (at == this->apps_.end())
      at = std::find(this->apps_.begin(), this->apps_.end(), App::HOME);
    this->app_screen_.insert(this->app_screen_.begin() + (at - this->apps_.begin()), 0);
    this->apps_.insert(at, App::ROOM);
  }
  ESP_LOGI(TAG, "model v%d: room %s%s, %u apps, %u shortcuts, %u Home pages, lang %s", this->version_seen_,
           this->room_id_.empty() ? "(none)" : this->room_id_.c_str(), this->room_climate_ ? " (climate)" : "",
           (unsigned) this->apps_.size(), (unsigned) this->shortcuts_.size(), (unsigned) this->home_.size(),
           str_of(root["lang"]).c_str());

  this->model_ok_ = !this->home_.empty();  // Home always has the overview
  this->overlay_ = Overlay::NONE;
  if (!this->started_ && this->model_ok_) {
    this->started_ = true;  // the first model since boot: the start view
    this->apply_start_view_(true);
  } else {
    // The same place, if the new model still has it; else the launcher.
    // The Shortcuts wheel keeps its pick on the same shortcut when it is still there.
    this->place_(keep_app, keep_home, true);
    this->from_ = this->app_present_(keep_from) ? keep_from : App::LAUNCHER;
    if ((keep_overlay == Overlay::SOURCES || keep_overlay == Overlay::SCENES) && this->app_ == keep_app) {
      // An open input wheel stays open on its new list (the active amplifier may have changed),
      // the pick on the same entry when it is still there; so does a light target's open scene
      // wheel, on its target's new scene list. A shortcut waiting to confirm is cancelled.
      // (Shortcuts reloads its wheel in place_.)
      this->overlay_ = keep_overlay;
      if (!this->load_wheel_(true))
        this->overlay_ = Overlay::NONE;
    }
  }
  this->focus_area_.clear();  // a new model: Home Assistant gets the focus again, and pushes its values
  this->after_move_();
}

void KnobUI::set_values(const std::string &json) {
  this->traffic_ms_ = millis();  // radio traffic: no battery sample for a while
  JsonDocument doc = json::parse_json(json);
  JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) {
    ESP_LOGW(TAG, "values are not a JSON object");
    return;
  }
  const std::string area = str_of(root["area"]);
  const std::string view = str_of(root["view"]);
  const uint32_t now = millis();
  // The local value wins over a push that may predate it (see LOCAL_HOLD_MS): a turn in Media or
  // Light, also when the push is the launcher's, which carries the same player's and light's values.
  const bool recent = now - this->last_local_ms_ < LOCAL_HOLD_MS;
  const bool hold_media = recent && this->last_local_key_ == area + "/media";
  // Light: per target (`<area>/light/<entity>`).
  const bool hold_light = recent && this->last_local_key_.rfind(area + "/light/", 0) == 0;
  const bool hold = hold_media || hold_light;
  JsonObjectConst media = root["media"].as<JsonObjectConst>();
  if (!media.isNull()) {
    MediaValues &m = this->media_[area];
    m.known = true;
    m.state = str_of(media["state"]);
    m.title = str_of(media["title"]);
    m.artist = str_of(media["artist"]);
    m.source = str_of(media["source"]);
    if (!hold_media) {
      int volume;
      m.volume = number_of(media["volume"], volume) ? clamp_percent(volume) : -1;
    }
    // Only Now playing's values carry the progress; the other views' pushes leave it.
    if (view == "now_playing") {
      int position, duration;
      if (number_of(media["position"], position) && number_of(media["duration"], duration) && duration > 0) {
        m.position = std::max(0, std::min(duration, position));
        m.duration = duration;
        m.at_ms = now;
      } else {
        m.position = m.duration = -1;
      }
    }
  }
  JsonObjectConst sound = root["sound"].as<JsonObjectConst>();
  if (!sound.isNull()) {
    SoundValues &v = this->sound_[area];
    v.known = true;
    auto num = [](JsonVariantConst x) { return x.is<float>() ? x.as<float>() : NAN; };
    v.now = num(sound["now"]);
    v.min = num(sound["min"]);
    v.avg = num(sound["avg"]);
    v.max = num(sound["max"]);
    v.unit = str_of(sound["unit"]);
    v.online = sound["online"] | false;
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
  // Light's targets, in the model's order (the room's own: Light is the room's app).
  JsonArrayConst targets = root["light"]["targets"].as<JsonArrayConst>();
  if (!targets.isNull() && area == this->room_id_) {
    size_t p = 0;
    for (JsonObjectConst t : targets) {
      const size_t here = p++;
      size_t i = 0;
      while (i < this->targets_.size() && this->targets_[i].pos != here)
        i++;
      if (i >= this->targets_.size() || i >= this->light_.size())
        continue;  // a place the knob left out (no entity) or beyond its targets
      LightValues &l = this->light_[i];
      l.known = true;
      l.scene = str_of(t["scene"]);
      int brightness = 0;
      const bool on = t["on"] | false;
      const int level = on && number_of(t["brightness"], brightness) ? clamp_percent(brightness) : 0;
      const bool held = hold_light && this->last_local_key_ == area + "/light/" + this->targets_[i].entity;
      bool take = !held;
      PendingToggle &tg = this->toggles_[i];
      if (tg.active) {
        if (on == tg.expect_on) {
          ESP_LOGD(TAG, "toggle of %s confirmed by Home Assistant after %u ms", this->targets_[i].entity.c_str(),
                   (unsigned) (now - tg.since_ms));
          tg.active = false;
        } else if (now - tg.since_ms < TOGGLE_HOLD_MS) {
          take = false;  // the push predates the tap: the optimistic state stays
        } else {
          ESP_LOGD(TAG, "toggle of %s not confirmed after %u ms: the light's state shows",
                   this->targets_[i].entity.c_str(), (unsigned) (now - tg.since_ms));
          tg.active = false;
        }
      }
      if (take) {
        l.on = on;
        l.brightness = level;
      }
      if (on && level > 0)
        l.last_on = level;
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
  // The Screen apps' values (view screen, and the launcher's for its previews): the room's own,
  // each by its sensor (`screens`); an integration from before sends the first one as `screen`.
  if (area == this->room_id_ && !this->screen_apps_.empty()) {
    JsonArrayConst listed = root["screens"].as<JsonArrayConst>();
    if (!listed.isNull()) {
      for (JsonObjectConst e : listed) {
        const std::string entity = str_of(e["entity"]);
        for (ScreenApp &app : this->screen_apps_)
          if (app.entity == entity)
            this->take_screen_values_(app, e, e["pages"].as<JsonArrayConst>(), now);
      }
    } else if (!root["screen"].isNull()) {
      JsonObjectConst e = root["screen"].as<JsonObjectConst>();
      this->take_screen_values_(this->screen_apps_[0], e, e["screens"].as<JsonArrayConst>(), now);
    }
  }
  // Room's Air quality went with its last air reading: back to Climate.
  if (this->app_ == App::ROOM && this->sub_[(int) App::ROOM] >= this->subpages_(App::ROOM)) {
    this->sub_[(int) App::ROOM] = 0;
    this->after_move_();
  }
  const std::string key = area + "/" + view;
  this->fresh_.insert(key);
  ESP_LOGD(TAG, "values for %s%s: %.*s", key.c_str(), hold ? " (local value held)" : "",
           (int) std::min<size_t>(json.size(), 240), json.c_str());
  if (this->pending_.active && this->pending_.key == key) {
    const int delta = this->pending_.delta;
    const bool in_time = now - this->pending_.since_ms < PENDING_TURN_MS;
    this->pending_.active = false;
    // Light: only on the target they were turned on (a swipe to another drops them).
    const LightTarget *t = this->app_ == App::LIGHT ? this->target_() : nullptr;
    const bool same_target = this->pending_.target == (t != nullptr ? t->entity : "");
    if (in_time && same_target && key == this->area_() + "/" + this->view_name_()) {
      ESP_LOGD(TAG, "applying %d waiting detent(s) on %s", delta, key.c_str());
      this->turn_value_(delta);
    }
  }
  // The ✓ follows the push (the input wheel, a light target's scene wheel).
  if (key == this->area_() + "/" + this->view_name_()) {
    if ((this->overlay_ == Overlay::SOURCES || this->overlay_ == Overlay::SCENES) && !this->load_wheel_(true))
      this->overlay_ = Overlay::NONE;
  }
  this->render_();  // also when turn_value_ ignored the detents (no volume, player off)
}

void KnobUI::set_settings(const std::string &json) {
  this->traffic_ms_ = millis();  // radio traffic: no battery sample for a while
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
  this->traffic_ms_ = millis();  // the battery's sample waits for a quiet radio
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
  this->emit_(slot.area, slot.view, slot.kind, slot.target, slot.value);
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

// The area and view of the focus: the room's (`<room>/<app's view>`), Home's subpage (`_home/overview`
// or `<area>/carousel`); without a room the launcher stands on the overview.
std::string KnobUI::area_() const {
  if (this->app_ == App::HOME)
    return this->home_idx_ < this->home_.size() ? this->home_[this->home_idx_].id : std::string(HOME_ID);
  return this->room_id_.empty() ? std::string(HOME_ID) : this->room_id_;
}

std::string KnobUI::view_name_() const {
  if (this->app_ == App::HOME)
    return this->area_() == HOME_ID ? OVERVIEW_VIEW : "carousel";
  if (this->room_id_.empty())
    return OVERVIEW_VIEW;
  // Media's subpages report views of their own (media, now_playing, sound; the integration
  // answers now_playing as media); every Light subpage reports light. Turns and taps name media
  // or light.
  if (this->app_ == App::MEDIA)
    return this->sub_[(int) App::MEDIA] == 0 ? "media" : this->sub_[(int) App::MEDIA] == 1 ? "now_playing" : "sound";
  if (this->app_ == App::LIGHT)
    return "light";  // every target: the integration answers with all of them
  if (this->app_ == App::ROOM)
    return this->sub_[(int) App::ROOM] == 0 ? "climate" : "air";  // air: answered with the climate values
  return APP_VIEWS[(int) this->app_];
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

std::string KnobUI::app_name_(App app, int screen) const {
  const size_t k = screen < 0 ? this->screen_idx_ : (size_t) screen;
  if (app == App::SCREEN && k < this->screen_apps_.size() && !this->screen_apps_[k].label.empty())
    return this->screen_apps_[k].label;  // the screen's own name ("Ramka")
  return this->str_(APP_KEYS[(int) app], APP_FALLBACKS[(int) app]);
}

const char *KnobUI::app_icon_(App app) const { return icon_glyph(APP_ICONS[(int) app]); }

uint32_t KnobUI::app_color_(App app, int screen) const {
  switch (app) {
    case App::SHORTCUTS:
      return C_SHORTCUTS;
    case App::MEDIA:
      return C_MEDIA;
    case App::LIGHT:
      return C_LIGHT;
    case App::ROOM: {
      // The room's air level: its Climate & air values, else the launcher's summary.
      std::string level;
      if (auto c = this->climate_.find(this->room_id_); c != this->climate_.end())
        level = c->second.air_level;
      if (auto u = this->summary_.find(this->room_id_); level.empty() && u != this->summary_.end())
        level = u->second.air_level;
      const uint32_t color = level_color(level);
      return color == C_GREY ? C_TEXT : color;
    }
    case App::SCREEN: {
      // Each Screen app its own colour (the model's `tint`).
      const size_t k = screen < 0 ? this->screen_idx_ : (size_t) screen;
      return k < this->screen_apps_.size() ? this->screen_apps_[k].color : C_SCREEN;
    }
    case App::HOME:
      return C_HOME;
    case App::LAUNCHER:
      break;
  }
  return C_TEXT;
}

// An app can be opened: on the ring (the model lists it), Room when the room has Climate & air.
bool KnobUI::app_present_(App app) const {
  if (app == App::LAUNCHER)
    return true;
  if (app == App::ROOM)
    return this->room_climate_;
  if (app == App::SCREEN && this->screen_app_() == nullptr)
    return false;  // the Screen app open went with the model
  return std::find(this->apps_.begin(), this->apps_.end(), app) != this->apps_.end();
}

// The ring's entry of `app` (a Screen app: the one open); 0 when the ring lacks it.
int KnobUI::entry_of_(App app) const {
  for (size_t i = 0; i < this->apps_.size(); i++)
    if (this->apps_[i] == app && (app != App::SCREEN || this->app_screen_[i] == this->screen_idx_))
      return i;
  return 0;
}

// Opens the ring's entry `entry`: its app, a Screen app on its own screen.
void KnobUI::enter_entry_(int entry, bool keep_pick) {
  if (entry < 0 || entry >= (int) this->apps_.size())
    return;
  if (this->apps_[entry] == App::SCREEN)
    this->screen_idx_ = this->app_screen_[entry];
  this->enter_app_(this->apps_[entry], keep_pick);
}

// The dots: Home's rooms; Media Controls, then Now playing (the owner's order, on the unit), then
// Sound with a board; Light its targets, the room's light then its zones.
size_t KnobUI::subpages_(App app) const {
  switch (app) {
    case App::HOME:
      return this->home_.size();
    case App::MEDIA:
      return this->sound_entity_.empty() ? 2 : 3;  // Sound with an audio-sensor board in the room
    case App::LIGHT:
      return std::max<size_t>(1, this->targets_.size());  // the room's light, then its zones
    case App::ROOM:
      return this->room_has_air_() ? 2 : 1;
    default:
      return 1;
  }
}

const LightTarget *KnobUI::target_() const {
  return this->target_idx_() < this->targets_.size() ? &this->targets_[this->target_idx_()] : nullptr;
}

LightValues *KnobUI::light_values_(size_t index) {
  return index < this->light_.size() ? &this->light_[index] : nullptr;
}

// Room's Air quality subpage: when the room's climate values (of `climate` or `air`, kept per area)
// carry an air reading (score, co2, pm2_5, voc or nox). The model says only that the room has
// Climate & air; until its values arrive Room has one subpage.
bool KnobUI::room_has_air_() const {
  auto it = this->climate_.find(this->room_id_);
  if (it == this->climate_.end())
    return false;
  for (const auto &r : it->second.readings)
    if (r.key != "temp" && r.key != "humidity")
      return true;
  return false;
}

// One Screen app's values: its state, flags and pages (`pages`; an older integration's `screens`).
void KnobUI::take_screen_values_(ScreenApp &app, JsonObjectConst scr, JsonArrayConst pages, uint32_t now) {
  ScreenValues &s = app.values;
  // The highlighted screen's id, to find it again in the new list.
  const std::string picked = app.pick >= 0 && app.pick < (int) s.screens.size() ? s.screens[app.pick].id : "";
  s.known = true;
  s.state = str_of(scr["state"]);
  s.views = scr["views"] | false;
  s.pausable = scr["pausable"] | false;  // an older integration without it: not pausable
  const bool paused = scr["paused"] | false;
  s.screens.clear();
  for (JsonObjectConst e : pages)
    if (s.screens.size() < MAX_SCREENS && !str_of(e["id"]).empty())
      s.screens.push_back(ScreenEntry{str_of(e["id"]), cut_label(str_of(e["label"])), str_of(e["icon"])});
  // A tap's pause or resume shows until a push confirms it, as Light's tap does.
  PendingToggle &tg = app.toggle;
  bool take = true;
  if (tg.active) {
    if (paused == tg.expect_on) {
      ESP_LOGD(TAG, "pause of %s confirmed after %u ms", app.entity.c_str(), (unsigned) (now - tg.since_ms));
      tg.active = false;
    } else if (now - tg.since_ms < TOGGLE_HOLD_MS) {
      take = false;  // the push predates the tap
    } else {
      tg.active = false;
    }
  }
  if (take)
    s.paused = paused;
  // The choice sent last, until the screen shows it (or TOGGLE_HOLD_MS): the highlight stays.
  if (!app.sent.empty() && (s.state == app.sent || now - app.sent_ms >= TOGGLE_HOLD_MS))
    app.sent.clear();
  auto index_of = [&](const std::string &id) {
    for (size_t i = 0; i < s.screens.size(); i++)
      if (s.screens[i].id == id)
        return (int) i;
    return -1;
  };
  if (app.pick_at != 0) {
    // A choice pending: the highlight keeps its screen while the list still has it; else it goes
    // back to the current one and the choice is dropped.
    const int keep = index_of(picked);
    if (keep >= 0) {
      app.pick = keep;
    } else {
      ESP_LOGD(TAG, "screen choice %s dropped: no longer offered", picked.c_str());
      app.pick_at = 0;
      app.pick = this->screen_current_(app);
    }
  } else if (!app.sent.empty() && index_of(app.sent) >= 0) {
    app.pick = index_of(app.sent);
  } else {
    app.sent.clear();
    app.pick = this->screen_current_(app);
  }
}

// A Screen app: the screen rotates while its state is one of its screens (off, controls,
// calendar and unavailable are not); the screen it shows, an index of its screens.
int KnobUI::screen_current_(const ScreenApp &a) const {
  const ScreenValues &s = a.values;
  for (size_t i = 0; i < s.screens.size(); i++)
    if (s.screens[i].id == s.state)
      return i;
  return -1;
}

bool KnobUI::screen_rotating_(const ScreenApp &a) const { return a.values.known && this->screen_current_(a) >= 0; }

// The state line: "Rotation" or "Paused" with its glyph; the music in takeover (not paused and not
// pausable: not a rotation step there) "Music while it plays". The music's turn in rotation
// (pausable) reads like any page.
std::string KnobUI::screen_state_line_(const ScreenApp &a) const {
  const ScreenValues &s = a.values;
  if (s.state == "music" && !s.paused && !s.pausable)
    return std::string(icon_glyph("mdi:music")) + " " + this->str_("screen_music_plays", "Music while it plays");
  return s.paused ? std::string(icon_glyph("mdi:pause")) + " " + this->str_("screen_paused", "Paused")
                  : std::string(icon_glyph("mdi:play")) + " " + this->str_("screen_running", "Rotation");
}

// A state outside the rotation: off, its controls, its calendar; anything else (unavailable,
// unknown, a screen missing from the list) "Unavailable"; "–" before any values.
std::string KnobUI::screen_message_(const ScreenApp &a) const {
  const std::string &state = a.values.state;
  if (!a.values.known)
    return "–";
  if (state == "off" || state == "controls" || state == "calendar") {
    const std::string key = "screen_" + state;
    return this->str_(key.c_str(), state.c_str());
  }
  return this->str_("unavailable", "Unavailable");
}

// The highlighted screen, asked for once the wheel settled; nothing when it is the one showing.
void KnobUI::send_screen_pick_(ScreenApp &a) {
  a.pick_at = 0;
  const ScreenValues &s = a.values;
  if (!this->screen_rotating_(a) || a.pick < 0 || a.pick >= (int) s.screens.size())
    return;
  const std::string &id = s.screens[a.pick].id;
  // Against the choice sent last while no push shows it yet: a quick turn back to the screen the
  // stale values still call current is a choice to send.
  if (id == (a.sent.empty() ? s.state : a.sent))
    return;
  this->check_online_();
  if (!this->online_)
    return;  // emit_ would drop it: no choice is held as sent
  // The target names its screen (amendment 26): screen:<id>@<sensor>.
  this->emit_(this->room_id_, SCREEN_VIEW, "action", std::string("screen:") + id + "@" + a.entity, 0);
  a.sent = id;
  a.sent_ms = millis();
}

// Stands on `app` (the launcher when the model lacks it) and, in Home, on the subpage of
// `home_area` (else the one it showed, within the new list). Media and Light start on their first
// subpage unless `keep_pick` (back from the launcher, a new model). No focus, no drawing.
void KnobUI::place_(App app, const std::string &home_area, bool keep_pick) {
  this->overlay_ = Overlay::NONE;
  this->app_ = this->app_present_(app) ? app : App::LAUNCHER;
  for (size_t i = 0; i < APP_COUNT; i++)
    if (!keep_pick && (App) i == this->app_)
      this->sub_[i] = 0;
    else if (this->sub_[i] >= this->subpages_((App) i))
      this->sub_[i] = 0;  // the subpage went (a zone removed, Sound or Air quality gone)
  for (size_t i = 0; i < this->home_.size(); i++)
    if (this->home_[i].id == home_area)
      this->home_idx_ = i;
  if (this->home_idx_ >= this->home_.size())
    this->home_idx_ = 0;
  if (this->app_ == App::LAUNCHER)
    this->ring_pick_ = std::min<int>(this->ring_pick_, std::max<int>(0, (int) this->apps_.size() - 1));
  if (this->app_ == App::SHORTCUTS)
    this->load_wheel_(keep_pick);
}

// Opens an app from the launcher; `keep_pick`: back to it by a swipe down, the Shortcuts wheel on
// the entry it showed.
void KnobUI::enter_app_(App app, bool keep_pick) {
  if (!this->app_present_(app))
    return;
  ESP_LOGD(TAG, "app %s", APP_NAMES[(int) app]);
  this->place_(app, "", keep_pick);
  this->after_move_();
}

// Hold anywhere, or a swipe down in an app: the launcher, the highlight on the app it came from.
// Closes any overlay and cancels a shortcut waiting to confirm.
void KnobUI::open_launcher_() {
  if (this->app_ == App::LAUNCHER) {
    if (this->overlay_ != Overlay::NONE) {
      this->overlay_ = Overlay::NONE;
      this->render_();
    }
    return;
  }
  this->from_ = this->app_;
  this->ring_pick_ = this->entry_of_(this->app_);
  ESP_LOGD(TAG, "launcher (from %s)", APP_NAMES[(int) this->from_]);
  this->place_(App::LAUNCHER, "", false);
  this->after_move_();
}

// The start view: `last` (the app used last, kept across reboots; only at boot), `launcher`, or
// `app:<shortcuts|media|light|room|home>`; a known app the model lacks opens the launcher, any other
// value (an unknown app included) reads as `last`.
void KnobUI::apply_start_view_(bool boot) {
  const std::string &start = this->start_view_;
  App app = App::LAUNCHER;  // stays LAUNCHER: not an app:<app> this firmware knows
  for (size_t i = (size_t) App::SHORTCUTS; i < APP_COUNT; i++)
    if (start == std::string("app:") + APP_NAMES[i])
      app = (App) i;
  // A Screen app: `app:screen:<sensor>` (amendment 26), `app:screen` the first; a sensor the model
  // lacks opens the launcher.
  static const std::string SCREEN_START = "app:screen:";
  if (app == App::SCREEN) {
    this->screen_idx_ = 0;
  } else if (start.compare(0, SCREEN_START.size(), SCREEN_START) == 0) {
    app = App::SCREEN;
    this->screen_idx_ = this->screen_apps_.size();
    for (size_t k = 0; k < this->screen_apps_.size(); k++)
      if (this->screen_apps_[k].entity == start.substr(SCREEN_START.size()))
        this->screen_idx_ = k;
  }
  if (start == "launcher") {
    this->place_(App::LAUNCHER, "", false);
    this->from_ = App::LAUNCHER;  // a launcher that is the start view: a swipe down does nothing
  } else if (app != App::LAUNCHER) {
    if (!this->app_present_(app))
      ESP_LOGD(TAG, "start view '%s': the model has no such app, the launcher", start.c_str());
    this->place_(app, HOME_ID, false);  // Home starts on the overview
    if (this->app_ == App::LAUNCHER)
      this->from_ = App::LAUNCHER;
  } else if (boot) {
    if (start != "last")
      ESP_LOGW(TAG, "start view '%s' is not last, launcher or a known app:<app>: read as last", start.c_str());
    if ((App) this->last_.app == App::SCREEN) {
      // "Last" names the Screen app by its sensor: a screen the model lacks opens the launcher.
      this->screen_idx_ = this->screen_apps_.size();
      for (size_t k = 0; k < this->screen_apps_.size(); k++)
        if (this->screen_apps_[k].entity == this->last_.area)
          this->screen_idx_ = k;
    }
    this->place_((App) this->last_.app, this->last_.area, false);
  }
  this->after_move_();
}

void KnobUI::after_move_() {
  this->remember_();
  // A trailing turn of the view just left goes now, with its own area and view.
  const LightTarget *t = this->app_ == App::LIGHT ? this->target_() : nullptr;
  if (this->turn_.active && (this->turn_.area != this->area_() || this->turn_.view != this->view_name_() ||
                             this->turn_.target != (t != nullptr ? t->entity : "")))
    this->send_(this->turn_, this->last_turn_send_ms_, true);
  this->report_focus_(false);
  this->render_();
}

// `last` remembers the last app, not the launcher: a hold to change apps does not overwrite it, and
// a knob that never left the launcher keeps what was stored.
void KnobUI::remember_() {
  if (!this->model_ok_ || this->app_ == App::LAUNCHER)
    return;
  const uint8_t app = (uint8_t) this->app_;
  const std::string area = this->app_ == App::HOME     ? this->area_()
                           : this->app_ == App::SCREEN ? (this->screen_app_() != nullptr ? this->screen_app_()->entity : "")
                                                       : "";
  if (app == this->last_.app && area == this->last_.area)
    return;
  memset(&this->last_, 0, sizeof(this->last_));
  strncpy(this->last_.area, area.c_str(), sizeof(this->last_.area) - 1);
  this->last_.app = app;
  this->last_pref_.save(&this->last_);  // written to flash with ESPHome's flash_write_interval
}

// --- input --------------------------------------------------------------------------------------

void KnobUI::step(int delta) {
  if (this->input_blocked_())
    return;  // "Connect the charger", then the power-down: no turn acts (nor wakes Wi-Fi)
  this->wake_wifi_();  // first: a turn made now is kept for the reconnect
  this->end_test_duty_();
  if (this->built_)
    lv_display_trigger_activity(nullptr);
  if (this->screen_ != Screen::ACTIVE)
    this->wake_(true);  // a turn wakes and acts at once
  if (!this->model_ok_)
    return;
  switch (this->overlay_) {
    case Overlay::SOURCES:
    case Overlay::SCENES:
      this->wheel_.step(delta);
      this->render_();
      return;
    case Overlay::CONFIRM:
      this->overlay_ = Overlay::NONE;  // a turn cancels the confirm and moves on
      break;
    case Overlay::NONE:
      break;
  }
  switch (this->app_) {
    case App::LAUNCHER: {
      // The highlight, entry by entry, wrapping.
      const int n = this->apps_.size();
      if (n > 0)
        this->ring_pick_ = ((this->ring_pick_ + delta) % n + n) % n;
      this->render_();
      return;
    }
    case App::SHORTCUTS:
      this->wheel_.step(delta);
      this->render_();
      return;
    case App::MEDIA:
      this->turn_value_(delta);  // the volume, on Now playing and on Controls
      return;
    case App::LIGHT:
      this->turn_value_(delta);  // the current target's brightness
      return;
    case App::HOME:
      this->move_home_(delta);  // an app without a value: the next subpage
      return;
    case App::ROOM:
      this->move_sub_(delta);  // no value: the next subpage (Climate, Air quality)
      return;
    case App::SCREEN: {
      // The highlight through the screens at once, stopping at the ends; loop() asks for it once
      // the wheel settles. Off, in its controls or its calendar: nothing; nor before this view's
      // values arrived (offline, or a list from an earlier visit).
      ScreenApp *a = this->screen_app_();
      if (a == nullptr)
        return;
      const int n = a->values.screens.size();
      if (!this->screen_rotating_(*a) || n == 0 || !this->controls_ok_())
        return;
      const int from = a->pick >= 0 ? a->pick : this->screen_current_(*a);
      const int next = std::max(0, std::min(n - 1, from + delta));
      if (next == from)
        return;  // against the end
      if (next == 0 || next == n - 1)
        this->haptic_(HAPTIC_END);
      a->pick = next;
      a->pick_at = std::max<uint32_t>(1, millis());  // 0 means none pending
      this->render_();
      return;
    }
  }
}

void KnobUI::turn_value_(int delta) {
  const std::string area = this->area_();
  // Freshness is the focused view's (media, now_playing or sound; light); the event and the local hold name the
  // value's view (media, light), which the integration acts on.
  const std::string key = area + "/" + this->view_name_();
  const std::string view = this->app_ == App::MEDIA ? "media" : this->app_ == App::LIGHT ? "light" : "";
  this->check_online_();  // online_ is polled every 500 ms: a silent drop is seen here at once
  // Not connected (offline, or Wi-Fi coming back after a wake): controls are blocked, the value
  // does not move and nothing is kept (SPEC-059 amendment 18, the owner's rule).
  if (!this->online_) {
    ESP_LOGD(TAG, "turn on %s ignored: not connected", key.c_str());
    return;
  }
  // Online, a turn acts on Home Assistant's current value: until this view's push arrives, the
  // detents wait (PENDING_TURN_MS).
  const LightTarget *waiting_on = this->app_ == App::LIGHT ? this->target_() : nullptr;
  const std::string waiting_target = waiting_on != nullptr ? waiting_on->entity : "";
  if (this->fresh_.count(key) == 0) {
    if (!this->pending_.active || this->pending_.key != key || this->pending_.target != waiting_target) {
      this->pending_.active = true;
      this->pending_.key = key;
      this->pending_.target = waiting_target;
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
    LightValues *l = this->light_values_(this->target_idx_());
    if (l == nullptr || !l->known) {
      ESP_LOGD(TAG, "turn on %s/light ignored: no values yet", area.c_str());
      return;
    }
    old_value = l->brightness;
    new_value = clamp_percent(old_value + delta * this->brightness_step_);
    l->brightness = new_value;
    l->on = new_value > 0;
    if (new_value > 0)
      l->last_on = new_value;
    if (this->target_idx_() < MAX_TARGETS)
      this->toggles_[this->target_idx_()].active = false;  // a turn after its tap: its value shows now
  } else {
    return;
  }
  const uint32_t now = millis();
  this->ring_value_ = new_value;
  this->ring_until_ms_ = now + RING_TIMEOUT_MS;
  if (this->app_ == App::MEDIA && this->sub_[(int) App::MEDIA] >= 1) {
    // Now playing and Sound have no volume of their own: a box with it over the title, until VOLUME_TOAST_MS
    // after the last detent (loop fades it). Not clickable: the next turn and taps go through.
    this->toast_until_ms_ = now + VOLUME_TOAST_MS;
    if (!this->toast_shown_ && this->np_toast_ != nullptr) {
      this->toast_shown_ = true;
      lv_anim_delete(this->np_toast_, nullptr);
      lv_obj_set_style_opa(this->np_toast_, LV_OPA_COVER, 0);
    }
  }
  if (new_value == old_value) {
    this->render_();
    return;  // against the end: nothing new to send
  }
  if (new_value == 0 || new_value == 100)
    this->haptic_(HAPTIC_END);
  // Light: the target's entity, in the event and in the hold (one target's push is not held for
  // another's turn).
  const LightTarget *target = view == "light" ? this->target_() : nullptr;
  const std::string entity = target != nullptr ? target->entity : "";
  if (this->turn_.active && this->turn_.target != entity)
    this->send_(this->turn_, this->last_turn_send_ms_, true);  // another target's trailing turn first
  this->last_local_ms_ = now;
  this->last_local_key_ = area + "/" + view + (entity.empty() ? "" : "/" + entity);
  this->turn_.active = true;
  this->turn_.area = area;
  this->turn_.view = view;
  this->turn_.target = entity;
  this->turn_.kind = "turn";
  this->turn_.value = new_value;
  this->send_(this->turn_, this->last_turn_send_ms_, false);
  this->render_();
}

// Media's or Light's next or previous subpage (a swipe), stopping at the ends.
void KnobUI::move_sub_(int delta) {
  const int n = this->subpages_(this->app_);
  uint8_t &sub = this->sub_[(int) this->app_];
  const int next = std::max(0, std::min(n - 1, (int) sub + delta));
  if (next == (int) sub)
    return;
  sub = next;
  this->after_move_();
}

// Home's next or previous subpage, stopping at the ends.
void KnobUI::move_home_(int delta) {
  const int n = this->home_.size();
  const int next = std::max(0, std::min(n - 1, (int) this->home_idx_ + delta));
  if (n > 0 && next != (int) this->home_idx_) {
    this->home_idx_ = next;
    this->after_move_();
  }
}

// One gesture grammar everywhere: down = one level up (overlay -> app -> launcher; on the launcher
// back to the app it came from), left and right = the app's subpages, up = nothing.
void KnobUI::on_gesture_(lv_dir_t dir) {
  lv_indev_wait_release(lv_indev_active());  // no tap at the end of a swipe
  this->swipe_seen_ = true;
  this->on_swipe_(dir);
}

// The current touch moved farther than a tap does (or was a swipe): no tap, no hold.
bool KnobUI::moved_() const {
  if (this->swipe_seen_)
    return true;
  lv_indev_t *indev = lv_indev_active();
  if (indev == nullptr)
    return false;
  lv_point_t p;
  lv_indev_get_point(indev, &p);
  const int dx = p.x - this->press_point_.x, dy = p.y - this->press_point_.y;
  return dx * dx + dy * dy > TAP_SLOP_PX * TAP_SLOP_PX;
}

void KnobUI::on_swipe_(lv_dir_t dir) {
  ESP_LOGD(TAG, "swipe %s on %s/%s, overlay %d", dir == LV_DIR_TOP ? "up" : dir == LV_DIR_BOTTOM ? "down"
                : dir == LV_DIR_LEFT ? "left" : "right", this->area_().c_str(), this->view_name_().c_str(),
           (int) this->overlay_);
  if (!this->model_ok_ || this->screen_ != Screen::ACTIVE)
    return;
  if (dir == LV_DIR_TOP)
    return;  // kept free on purpose: no event, nothing moves
  if (dir == LV_DIR_BOTTOM) {
    if (this->overlay_ != Overlay::NONE) {
      this->overlay_ = Overlay::NONE;  // a wheel closes, a shortcut waiting to confirm is cancelled
      this->render_();
    } else if (this->app_ != App::LAUNCHER) {
      this->open_launcher_();
    } else if (this->from_ != App::LAUNCHER && this->app_present_(this->from_)) {
      this->enter_app_(this->from_, true);
    }
    return;
  }
  if (this->overlay_ != Overlay::NONE)
    return;
  const int delta = dir == LV_DIR_LEFT ? 1 : dir == LV_DIR_RIGHT ? -1 : 0;
  if (delta == 0)
    return;
  if (this->app_ == App::HOME)
    this->move_home_(delta);
  else if (this->app_ == App::MEDIA || this->app_ == App::LIGHT || this->app_ == App::ROOM)
    this->move_sub_(delta);
  else if (this->app_ == App::SCREEN && this->screen_app_() != nullptr && this->screen_rotating_(*this->screen_app_()) &&
           this->screen_app_()->values.views && this->controls_ok_())
    // Screen has one subpage: left and right step the screen's own views (the next photo, plants
    // page, air room), sent with its sensor; without views nothing.
    this->emit_(this->room_id_, SCREEN_VIEW, "swipe",
                std::string(dir == LV_DIR_LEFT ? "left" : "right") + "@" + this->screen_app_()->entity, 0);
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
  if (this->app_ == App::LAUNCHER) {
    // An entry opens its app; the centre (the highlighted app's preview), or a tap anywhere else,
    // opens the highlighted one.
    const int entry = this->launcher_.entry_of(target);
    if (entry >= 0 && entry < (int) this->apps_.size()) {
      this->ring_pick_ = entry;
      this->enter_entry_(entry, false);
    } else if (this->ring_pick_ < (int) this->apps_.size()) {
      this->enter_entry_(this->ring_pick_, false);
    }
    return;
  }
  if (target == this->wheel_cont_) {
    if (this->overlay_ == Overlay::SOURCES || this->overlay_ == Overlay::SCENES) {
      if (this->controls_ok_())
        this->select_pick_();
    } else if (this->app_ == App::SHORTCUTS && this->controls_ok_()) {
      this->run_shortcut_();
    }
  } else if (target == this->m_source_) {
    if (!this->sources_.empty())  // a player without a source list has no wheel
      this->open_picker_(Overlay::SOURCES);
  } else if (target == this->l_scene_) {
    const LightTarget *t = this->target_();
    if (t != nullptr && !t->scenes.empty())  // a target without scenes has no line
      this->open_picker_(Overlay::SCENES);
  } else if (target == this->light_cont_) {
    // The current target on or off (the integration: off, or its scene for "on", else its last
    // state). The screen changes at once; the next push confirms it (toggles_).
    const LightTarget *t = this->target_();
    LightValues *l = this->light_values_(this->target_idx_());
    PendingToggle *pending = this->target_idx_() < MAX_TARGETS ? &this->toggles_[this->target_idx_()] : nullptr;
    if (pending != nullptr && pending->active && millis() - pending->since_ms < TOGGLE_REPEAT_MS) {
      ESP_LOGD(TAG, "second tap on %s within %u ms ignored", t != nullptr ? t->entity.c_str() : "?",
               (unsigned) TOGGLE_REPEAT_MS);
    } else if (pending != nullptr && t != nullptr && l != nullptr && l->known && this->controls_ok_()) {
      if (this->turn_.active)
        this->send_(this->turn_, this->last_turn_send_ms_, true);  // a trailing turn goes first
      this->last_local_key_.clear();  // the next push carries the toggle: nothing held against it
      this->emit_(area, "light", "tap", "toggle:" + t->entity, 0);
      l->on = !l->on;
      l->brightness = l->on ? (l->last_on > 0 ? l->last_on : 100) : 0;
      *pending = PendingToggle{true, l->on, millis()};
      this->render_();
    }
  } else if (target == this->screen_cont_ && this->screen_app_() != nullptr) {
    // Screen: a choice still settling goes at once (and the tap does nothing more); else pause or
    // resume, shown at once until a push confirms it. Not while the screen does not rotate, nor
    // on a running screen that cannot be paused (the music in takeover): nothing is sent.
    ScreenApp &a = *this->screen_app_();
    PendingToggle &tg = a.toggle;
    if (a.pick_at != 0) {
      this->send_screen_pick_(a);
    } else if (tg.active && millis() - tg.since_ms < TOGGLE_REPEAT_MS) {
      ESP_LOGD(TAG, "second tap on the screen within %u ms ignored", (unsigned) TOGGLE_REPEAT_MS);
    } else if (this->screen_rotating_(a) && (a.values.paused || a.values.pausable) && this->controls_ok_()) {
      ScreenValues &s = a.values;
      this->emit_(area, SCREEN_VIEW, "tap", "play@" + a.entity, 0);
      s.paused = !s.paused;
      tg = PendingToggle{true, s.paused, millis()};
      this->render_();
    }
  } else if (target == this->np_cont_) {
    // Now playing: a tap plays or pauses.
    if (this->controls_ok_())
      this->emit_(area, "media", "tap", "play", 0);
  } else if (target == this->m_buttons_[0]) {
    if (this->controls_ok_())
      this->emit_(area, "media", "tap", "prev", 0);
  } else if (target == this->m_buttons_[1]) {
    if (this->controls_ok_())
      this->emit_(area, "media", "tap", "play", 0);
  } else if (target == this->m_buttons_[2]) {
    if (this->controls_ok_())
      this->emit_(area, "media", "tap", "next", 0);
  }
}

// Hold anywhere: the launcher, closing any overlay.
void KnobUI::on_hold_() {
  if (this->model_ok_)
    this->open_launcher_();
}

void KnobUI::open_picker_(Overlay which) {
  this->overlay_ = which;
  if (!this->load_wheel_(false))
    this->overlay_ = Overlay::NONE;
  this->render_();
}

// Fills the wheel: the room player's inputs, the current light target's scenes (the overlays),
// else the shortcuts (the Shortcuts app), each with an icon. `keep_pick`: the pick stays on the same entry when the
// new list still has it (a new model or values while the wheel is open), else it starts on the
// current one. False when the list is empty.
bool KnobUI::load_wheel_(bool keep_pick) {
  const int was = this->wheel_.pick();
  const std::string keep = keep_pick && was < (int) this->wheel_keys_.size() ? this->wheel_keys_[was] : "";
  this->wheel_keys_.clear();
  std::vector<std::string> labels;
  int current = -1;
  std::string title;
  uint32_t color;
  if (this->overlay_ == Overlay::SOURCES) {
    const std::string &source = this->media_[this->room_id_].source;
    for (const auto &s : this->sources_) {
      if (s == source)
        current = labels.size();
      this->wheel_keys_.push_back(s);  // whole: select_source needs the exact name
      labels.push_back(cut_label(s));
    }
    title = this->str_("inputs", "Input");
    color = C_MEDIA;
  } else if (this->overlay_ == Overlay::SCENES) {
    const LightTarget *t = this->target_();
    if (t == nullptr)
      return false;
    const std::string scene = this->light_values_(this->target_idx_())->scene;
    for (const auto &s : t->scenes) {
      if (s.id == scene)
        current = labels.size();
      this->wheel_keys_.push_back(s.id);
      labels.push_back(s.label);
    }
    title = std::string(this->app_icon_(App::LIGHT)) + " " + this->str_("scenes", "Scenes");
    color = C_LIGHT;
  } else {
    for (const auto &s : this->shortcuts_) {
      this->wheel_keys_.push_back(s.id);
      labels.push_back(std::string(icon_glyph(s.icon)) + "  " + s.label);
    }
    title = std::string(this->app_icon_(App::SHORTCUTS)) + " " + this->app_name_(App::SHORTCUTS);
    color = C_SHORTCUTS;
  }
  if (labels.empty())
    return false;
  int pick = current >= 0 ? current : 0;
  if (!keep.empty()) {
    auto it = std::find(this->wheel_keys_.begin(), this->wheel_keys_.end(), keep);
    if (it != this->wheel_keys_.end())
      pick = it - this->wheel_keys_.begin();
  }
  this->wheel_.set(title, std::move(labels), current, pick);
  this->wheel_.set_color(color);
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
      this->light_values_(this->target_idx_())->scene = key;
    }
  }
  this->overlay_ = Overlay::NONE;
  this->render_();
}

// A tap in Shortcuts runs the highlighted one; one that asks to confirm shows "Confirm" first and
// runs on a second tap (a turn, a swipe down or a hold cancels).
void KnobUI::run_shortcut_() {
  const int pick = this->wheel_.pick();
  if (pick < 0 || pick >= (int) this->wheel_keys_.size())
    return;
  const std::string &id = this->wheel_keys_[pick];
  auto it = std::find_if(this->shortcuts_.begin(), this->shortcuts_.end(), [&](const Shortcut &s) { return s.id == id; });
  if (it == this->shortcuts_.end())
    return;
  if (it->confirm && this->overlay_ != Overlay::CONFIRM) {
    this->overlay_ = Overlay::CONFIRM;
    this->render_();
    return;
  }
  this->emit_(this->area_(), this->view_name_(), "action", id, 0);
  this->haptic_(HAPTIC_ACTION);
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
  const Screen before = this->screen_;
  this->screen_ = screen;
  this->load_change_ms_ = millis();  // the rail follows the load: no rise near this counts
  this->test_duty_ = -1;
  // The shield catches the waking touch. Active: it goes, except under a finger still on it (that
  // touch only wakes; the shield goes on its release).
  if (this->shield_ != nullptr && (screen != Screen::ACTIVE || !this->shield_pressed_))
    show(this->shield_, screen != Screen::ACTIVE);
  if (screen != Screen::ACTIVE) {
    this->overlay_ = Overlay::NONE;  // a wheel closes, a shortcut waiting to confirm is cancelled
    this->render_();
  }
  this->update_wave_timer_();  // the wave runs only on an active screen
  ESP_LOGD(TAG, "screen %s", screen == Screen::ACTIVE ? "active" : screen == Screen::DIM ? "dim" : "off");
  // The display sleeps while the screen is off (a few mA); awake again before the backlight.
  const bool asleep = screen == Screen::OFF;
  if (asleep != this->panel_asleep_) {
    this->panel_asleep_ = asleep;
    this->panel_callback_.call(asleep);
  }
  this->apply_backlight_();
  this->apply_wifi_power_save_();
  this->apply_power_locks_();
  // Home Assistant stops the once-a-second pushes (Sound's level) while nobody can see them.
  if (screen == Screen::OFF || before == Screen::OFF)
    this->emit_("", "", "screen", screen == Screen::OFF ? "off" : "on", 0);
}

// Modem sleep (WIFI_PS_MIN_MODEM) while the screen is dimmed or off and the knob is off the
// charger: the radio wakes for each beacon instead of listening all the time. A push from Home
// Assistant may then wait one beacon interval (about 0.1-0.3 s); what the knob sends goes at once.
// Active, or on the charger: no power save, as before. ESPHome sets its own mode (none,
// knob.yaml) on every connect, so the actual mode is checked once a second (check_wifi_).
void KnobUI::apply_wifi_power_save_() {
#ifdef USE_WIFI
  if (this->wifi_off_ || wifi::global_wifi_component == nullptr || !wifi::global_wifi_component->is_connected())
    return;
  const bool charger = this->on_usb_ || this->charging_;
  // Low and off the charger: a lower transmit power (LOW_TX_QDBM), else the one ESPHome set.
  int8_t tx = 0;
  if (esp_wifi_get_max_tx_power(&tx) == ESP_OK) {
    const bool low_tx = this->low_ && !charger;
    if (!low_tx && tx != LOW_TX_QDBM)
      this->default_tx_qdbm_ = tx;
    const int8_t want_tx = low_tx ? std::min<int8_t>(LOW_TX_QDBM, this->default_tx_qdbm_) : this->default_tx_qdbm_;
    if (want_tx > 0 && tx != want_tx && esp_wifi_set_max_tx_power(want_tx) == ESP_OK)
      ESP_LOGI(TAG, "Wi-Fi transmit power: %.1f dBm%s", want_tx / 4.0f, low_tx ? " (battery low)" : "");
  }
  const wifi_ps_type_t want = this->screen_ == Screen::ACTIVE || charger ? WIFI_PS_NONE : WIFI_PS_MIN_MODEM;
  wifi_ps_type_t now;
  if (esp_wifi_get_ps(&now) == ESP_OK && now == want)
    return;
  if (esp_wifi_set_ps(want) == ESP_OK) {
    if ((int) want != this->wifi_ps_)
      ESP_LOGD(TAG, "Wi-Fi power save: %s", want == WIFI_PS_NONE ? "none" : "modem sleep");
    this->wifi_ps_ = (int) want;
  }
#endif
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
  if (this->powering_down_)
    return;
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
  // On unplugging: the trusted percentage, as the launcher shows it (none known: no arc).
  if ((int32_t) (this->battery_arc_until_ms_ - now) > 0 && this->percent_ >= 0) {
    const size_t lit = std::max<size_t>(1, std::min<size_t>(leds, (size_t) ((this->percent_ * leds + 50) / 100)));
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
  if (self->input_blocked_()) {
    // "Connect the charger", then the power-down: no touch acts (a shield's release still counts).
    const auto code = lv_event_get_code(e);
    if ((code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST) && target == self->shield_)
      self->shield_pressed_ = false;
    return;
  }
  if (lv_event_get_code(e) == LV_EVENT_PRESSED)
    self->end_test_duty_();
  switch (lv_event_get_code(e)) {
    case LV_EVENT_GESTURE:
      // Once per swipe: a media button's gesture also bubbles to its container.
      if (target == lv_event_get_target(e))
        self->on_gesture_(lv_indev_get_gesture_dir(lv_indev_active()));
      break;
    case LV_EVENT_SHORT_CLICKED:
      // LVGL sends SHORT_CLICKED at every release that was not a long press and did not scroll;
      // nothing here scrolls, so a swipe too slow or too short for LVGL's gesture (its velocity
      // and distance limits) ended as a tap: on a scene wheel it chose a scene, on Light it toggled. A
      // release this far from its press is never a tap (RELEASED, before this, read it as a swipe).
      if (target != self->shield_ && self->screen_ == Screen::ACTIVE && !self->moved_())
        self->on_tap_(target);
      break;
    case LV_EVENT_LONG_PRESSED:
      // Hold anywhere (the touchscreen's long_press_time, ui.yaml): the launcher; a finger that
      // moved is a slow swipe, not a hold. A media button's hold bubbles to its container; a
      // second call while the launcher is open does nothing.
      if (self->screen_ == Screen::ACTIVE && !self->moved_())
        self->on_hold_();
      break;
    case LV_EVENT_PRESSED:
      // Where a touch began: its release decides tap or swipe (SHORT_CLICKED above).
      if (target == lv_event_get_target(e)) {
        lv_indev_get_point(lv_indev_active(), &self->press_point_);
        self->swipe_seen_ = false;
      }
      if (target == self->shield_) {
        self->shield_pressed_ = true;
        self->wake_wifi_();  // Wi-Fi back first, if it was off
        self->wake_(false);  // a touch while dimmed only wakes
      }
      break;
    case LV_EVENT_RELEASED:
    case LV_EVENT_PRESS_LOST:
      // A swipe LVGL did not report as a gesture (too slow): read by its direction, once (a
      // button's release bubbles to its container).
      if (lv_event_get_code(e) == LV_EVENT_RELEASED && target == lv_event_get_target(e) && target != self->shield_ &&
          !self->swipe_seen_ && self->screen_ == Screen::ACTIVE) {
        lv_point_t p;
        lv_indev_get_point(lv_indev_active(), &p);
        const int dx = p.x - self->press_point_.x, dy = p.y - self->press_point_.y;
        if (std::max(abs(dx), abs(dy)) >= SWIPE_MIN_PX) {
          self->swipe_seen_ = true;
          ESP_LOGD(TAG, "a slow swipe (%d, %d): read as a swipe", dx, dy);
          self->on_swipe_(abs(dx) > abs(dy) ? (dx > 0 ? LV_DIR_RIGHT : LV_DIR_LEFT)
                                            : (dy > 0 ? LV_DIR_BOTTOM : LV_DIR_TOP));
        }
      }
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
    lv_obj_add_event_cb(c, event_cb_, LV_EVENT_PRESSED, this);
    lv_obj_add_event_cb(c, event_cb_, LV_EVENT_RELEASED, this);
    lv_obj_add_event_cb(c, event_cb_, LV_EVENT_LONG_PRESSED, this);  // hold anywhere: the launcher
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

  // Home: the overview shows the headline, a room its name and summary.
  this->home_cont_ = this->container_(this->scr_, true);
  this->c_title_ = this->label_(this->home_cont_, this->font_medium_, C_TEXT, -70, 260);
  this->c_big_ = this->label_(this->home_cont_, this->font_large_, C_TEXT, -5, 0);
  this->c_line1_ = this->label_(this->home_cont_, this->font_small_, C_MUTED, 50, 250);
  this->c_line2_ = this->label_(this->home_cont_, this->font_small_, C_MUTED, 82, 230);
  // Content-sized, placed together by render_home_; the level part takes the level's colour.
  this->c_sum_grey_ = this->label_(this->home_cont_, this->font_small_, C_MUTED, 26, 0);
  this->c_sum_level_ = this->label_(this->home_cont_, this->font_small_, C_MUTED, 26, 0);

  // Media: title, source, volume, the three buttons; a tap on the source line opens the input wheel.
  this->media_cont_ = this->container_(this->scr_, true);
  // Under the header: the title (one line) and the source (one short line, "▼"), then the volume.
  this->m_title_ = this->label_(this->media_cont_, this->font_medium_, C_TEXT, -80, 240);
  this->m_source_ = this->label_(this->media_cont_, this->font_small_, C_MUTED, -48, 220);
  lv_obj_add_flag(this->m_source_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_ext_click_area(this->m_source_, 12);  // a finger, not a 24 px line
  lv_obj_remove_flag(this->m_source_, LV_OBJ_FLAG_GESTURE_BUBBLE);
  lv_obj_add_event_cb(this->m_source_, event_cb_, LV_EVENT_SHORT_CLICKED, this);
  lv_obj_add_event_cb(this->m_source_, event_cb_, LV_EVENT_GESTURE, this);
  lv_obj_add_event_cb(this->m_source_, event_cb_, LV_EVENT_PRESSED, this);
  lv_obj_add_event_cb(this->m_source_, event_cb_, LV_EVENT_RELEASED, this);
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
    lv_obj_add_flag(b, LV_OBJ_FLAG_EVENT_BUBBLE);  // a hold on a button still opens the launcher
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_SHORT_CLICKED, this);
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_GESTURE, this);
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_PRESSED, this);
    lv_obj_add_event_cb(b, event_cb_, LV_EVENT_RELEASED, this);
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

  // Media's Now playing: the title and the artist in the medium font, two lines each then "…",
  // and the state; placed by render_now_playing_. NP_W keeps a two-line block's corners inside the
  // value arc (inner radius 160) wherever the stack puts it.
  this->np_cont_ = this->container_(this->scr_, true);
  for (lv_obj_t **l : {&this->np_title_, &this->np_artist_}) {
    *l = this->label_(this->np_cont_, this->font_medium_, l == &this->np_title_ ? C_TEXT : C_MUTED, 0, 0);
    lv_label_set_long_mode(*l, LV_LABEL_LONG_MODE_DOTS);
  }
  this->np_state_ = this->label_(this->np_cont_, this->font_small_, C_MUTED, 0, 240);
  // The progress under the state, as the Ramka's now-playing card has it: a rail, its fill in the
  // Media colour, the time played left of it and the track's length right of it.
  this->np_bar_ = lv_obj_create(this->np_cont_);
  this->np_fill_ = lv_obj_create(this->np_bar_);
  for (lv_obj_t *o : {this->np_bar_, this->np_fill_}) {
    lv_obj_remove_style_all(o);
    lv_obj_set_style_radius(o, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(o, lv_color_hex(o == this->np_bar_ ? C_RAIL : C_MEDIA), 0);
    lv_obj_set_style_bg_opa(o, LV_OPA_COVER, 0);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_CLICKABLE);  // a tap anywhere plays or pauses
    lv_obj_remove_flag(o, LV_OBJ_FLAG_SCROLLABLE);
  }
  lv_obj_set_size(this->np_bar_, NP_BAR_W, NP_BAR_H);
  lv_obj_set_size(this->np_fill_, 0, NP_BAR_H);
  lv_obj_align(this->np_fill_, LV_ALIGN_LEFT_MID, 0, 0);
  this->np_elapsed_ = this->label_(this->np_cont_, this->font_small_, C_MUTED, 0, 0);
  this->np_total_ = this->label_(this->np_cont_, this->font_small_, C_MUTED, 0, 0);
  // Media's Sound: the wave behind, the level large with its unit, min · avg · max, the state.
  // The big number's 77 px line at y -26 (-64..13), the unit under it (12..36), the numbers at
  // 60 (48..72), their words at 86 (74..98), the state at 116 (104..128): inside the arc (inner
  // radius 160) and above the dots (147).
  this->sound_cont_ = this->container_(this->scr_, true);
  this->wave_ = lv_obj_create(this->sound_cont_);
  lv_obj_remove_style_all(this->wave_);
  lv_obj_set_size(this->wave_, WAVE_W, 2 * (WAVE_AMP_MAX + WAVE_WIDTH + 2));  // the line's whole swing
  lv_obj_align(this->wave_, LV_ALIGN_CENTER, 0, WAVE_Y);
  lv_obj_remove_flag(this->wave_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(this->wave_, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_event_cb(this->wave_, wave_draw_, LV_EVENT_DRAW_MAIN, this);
  this->s_now_ = this->label_(this->sound_cont_, this->font_large_, C_TEXT, -26, 0);
  this->s_unit_ = this->label_(this->sound_cont_, this->font_small_, C_MUTED, 24, 0);
  this->s_stats_ = this->label_(this->sound_cont_, this->font_small_, C_TEXT, 60, 250);
  this->s_words_ = this->label_(this->sound_cont_, this->font_small_, C_MUTED, 86, 230);
  this->s_state_ = this->label_(this->sound_cont_, this->font_small_, C_OFFLINE, 116, 180);
  this->wave_timer_ = lv_timer_create(wave_tick_, WAVE_FRAME_MS, this);
  lv_timer_pause(this->wave_timer_);

  // The volume box over Now playing and Sound while turning: the number large, in white (the owner's call).
  this->np_toast_ = lv_obj_create(this->scr_);
  lv_obj_remove_style_all(this->np_toast_);
  lv_obj_set_size(this->np_toast_, 150, 104);
  lv_obj_align(this->np_toast_, LV_ALIGN_CENTER, 0, 0);
  lv_obj_set_style_radius(this->np_toast_, 28, 0);
  lv_obj_set_style_bg_color(this->np_toast_, lv_color_hex(C_CHIP), 0);
  lv_obj_set_style_bg_opa(this->np_toast_, LV_OPA_COVER, 0);
  lv_obj_set_style_border_width(this->np_toast_, 2, 0);
  lv_obj_set_style_border_color(this->np_toast_, lv_color_hex(C_TEXT), 0);
  lv_obj_set_style_opa(this->np_toast_, LV_OPA_TRANSP, 0);
  lv_obj_remove_flag(this->np_toast_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(this->np_toast_, LV_OBJ_FLAG_SCROLLABLE);
  this->np_toast_value_ = this->label_(this->np_toast_, this->font_large_, C_TEXT, 0, 0);

  // Light: brightness of the room's light, the active scene; a tap turns it on or off.
  this->light_cont_ = this->container_(this->scr_, true);
  this->l_percent_ = this->label_(this->light_cont_, this->font_large_, C_TEXT, -10, 0);
  this->l_off_ = this->label_(this->light_cont_, this->font_medium_, C_MUTED, -10, 200);
  // The scene line: the target's active scene (else "Scenes") and "▼"; a tap opens its wheel.
  this->l_scene_ = this->label_(this->light_cont_, this->font_small_, C_LIGHT, 50, 220);
  lv_obj_add_flag(this->l_scene_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_ext_click_area(this->l_scene_, 12);  // a finger, not a 24 px line
  lv_obj_remove_flag(this->l_scene_, LV_OBJ_FLAG_GESTURE_BUBBLE);
  lv_obj_add_event_cb(this->l_scene_, event_cb_, LV_EVENT_SHORT_CLICKED, this);
  lv_obj_add_event_cb(this->l_scene_, event_cb_, LV_EVENT_GESTURE, this);
  lv_obj_add_event_cb(this->l_scene_, event_cb_, LV_EVENT_PRESSED, this);
  lv_obj_add_event_cb(this->l_scene_, event_cb_, LV_EVENT_RELEASED, this);
  lv_obj_add_event_cb(this->l_scene_, event_cb_, LV_EVENT_LONG_PRESSED, this);

  // Climate & air: the level (the Ramka's colours) over the temperature, then humidity and air.
  this->climate_cont_ = this->container_(this->scr_, true);
  // A view that shows: no value arc (mockup 2026-11-28-climate-view, approved by the owner).
  this->k_verdict_ = this->label_(this->climate_cont_, this->font_medium_, C_MUTED, -52, 240);
  this->k_big_ = this->label_(this->climate_cont_, this->font_large_, C_TEXT, -40, 0);
  this->k_humidity_ = this->label_(this->climate_cont_, this->font_large_, C_TEXT, 40, 0);
  for (lv_obj_t **d : {&this->k_big_dot_, &this->k_humidity_dot_}) {
    *d = lv_obj_create(this->climate_cont_);
    lv_obj_remove_style_all(*d);
    lv_obj_set_size(*d, 12, 12);
    lv_obj_set_style_radius(*d, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(*d, LV_OPA_COVER, 0);
    lv_obj_remove_flag(*d, LV_OBJ_FLAG_CLICKABLE);
  }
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

  // Screen: the highlighted screen's icon over its name, the state line; the screens as dots on the
  // lower rim (render_screen_ places them); a tap pauses or resumes, a swipe steps its views.
  this->screen_cont_ = this->container_(this->scr_, true);
  this->sc_icon_ = this->label_(this->screen_cont_, this->font_icons_, C_SCREEN, -52, 0);
  this->sc_label_ = this->label_(this->screen_cont_, this->font_medium_, C_TEXT, -8, 250);
  this->sc_state_ = this->label_(this->screen_cont_, this->font_small_, C_MUTED, 34, 250);
  this->sc_message_ = this->label_(this->screen_cont_, this->font_medium_, C_MUTED, 0, 240);
  lv_label_set_long_mode(this->sc_message_, LV_LABEL_LONG_MODE_WRAP);
  lv_obj_set_height(this->sc_message_, LV_SIZE_CONTENT);
  for (size_t i = 0; i < MAX_SCREENS; i++) {
    lv_obj_t *d = lv_obj_create(this->screen_cont_);
    lv_obj_remove_style_all(d);
    lv_obj_set_size(d, SCREEN_DOT, SCREEN_DOT);
    lv_obj_set_style_radius(d, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(d, LV_OPA_COVER, 0);
    lv_obj_set_style_border_width(d, 2, 0);
    lv_obj_remove_flag(d, LV_OBJ_FLAG_CLICKABLE);
    this->sc_dots_[i] = d;
  }

  this->top_ = this->label_(this->scr_, this->font_small_, C_MUTED, -124, 200);
  for (size_t i = 0; i < MAX_HOME; i++) {
    lv_obj_t *d = lv_obj_create(this->scr_);
    lv_obj_remove_style_all(d);
    lv_obj_set_size(d, 6, 6);
    lv_obj_set_style_radius(d, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(d, LV_OPA_COVER, 0);
    lv_obj_remove_flag(d, LV_OBJ_FLAG_CLICKABLE);
    this->dots_[i] = d;
  }

  // The launcher (hold anywhere): the apps on a ring, the room's status in the centre.
  this->launcher_cont_ = this->container_(this->scr_, true);
  this->launcher_.build(this->launcher_cont_, this->font_icons_, this->font_small_, this->font_medium_, event_cb_,
                        this);

  // The wheel (the Shortcuts app; the inputs over Media, a target's scenes over Light): turn = highlight,
  // wrapping; tap = run or select.
  this->wheel_cont_ = this->container_(this->scr_, true);
  lv_obj_set_style_bg_color(this->wheel_cont_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->wheel_cont_, LV_OPA_COVER, 0);
  this->wheel_.build(this->wheel_cont_, this->font_small_, this->font_medium_);
  // The dots in front of the wheel (its hint ends at y 144, the dots sit at 150); no overlay shows
  // them today, render_dots_ hides them under one.
  for (size_t i = 0; i < MAX_HOME; i++)
    lv_obj_move_foreground(this->dots_[i]);

  this->message_ = this->label_(this->scr_, this->font_small_, C_MUTED, 0, 240);
  lv_label_set_long_mode(this->message_, LV_LABEL_LONG_MODE_WRAP);
  this->offline_ = this->label_(this->scr_, this->font_small_, C_OFFLINE, -150, 180);
  // The battery mark: "<glyph> 62 %", content-sized; placed by render_battery_.
  this->battery_mark_ = this->label_(this->scr_, this->font_small_, C_MUTED, 0, 0);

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

  // "Connect the charger" over everything (also the shield) before the power-down.
  this->empty_cont_ = lv_obj_create(lv_layer_top());
  lv_obj_remove_style_all(this->empty_cont_);
  lv_obj_set_size(this->empty_cont_, 360, 360);
  lv_obj_set_style_bg_color(this->empty_cont_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->empty_cont_, LV_OPA_COVER, 0);
  lv_obj_remove_flag(this->empty_cont_, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_t *glyph = this->label_(this->empty_cont_, this->font_icons_, C_OFFLINE, -44, 0);
  lv_label_set_text(glyph, icon_glyph("mdi:battery-alert"));
  lv_obj_t *words = this->label_(this->empty_cont_, this->font_medium_, C_TEXT, 16, 0);
  lv_obj_set_width(words, 240);
  lv_label_set_long_mode(words, LV_LABEL_LONG_MODE_WRAP);
  lv_obj_set_user_data(this->empty_cont_, words);
  show(this->empty_cont_, false);

  this->render_();
}

// --- drawing ------------------------------------------------------------------------------------

// The dots count the current app's subpages, hidden when it has one; the current one in the app's
// colour.
void KnobUI::render_dots_(size_t count, size_t active, uint32_t color) {
  const int spacing = 12;
  const int x0 = -(int) (count - 1) * spacing / 2;
  for (size_t i = 0; i < MAX_HOME; i++) {
    lv_obj_t *d = this->dots_[i];
    if (i >= count || count < 2) {
      show(d, false);
      continue;
    }
    show(d, true);
    lv_obj_align(d, LV_ALIGN_CENTER, x0 + (int) i * spacing, 150);
    lv_obj_set_style_bg_color(d, lv_color_hex(i == active ? color : C_GREY), 0);
  }
}

void KnobUI::render_() {
  if (!this->built_)
    return;
  this->update_wave_timer_();
  // While Wi-Fi comes back after a wake: "Connecting…"; else "Offline".
  set_text(this->offline_, this->reconnecting_ ? this->str_("connecting", "Connecting…")
                                               : this->str_("offline", "Offline"));
  // On the launcher the mark is the centre's last row (the ring leaves no free rim).
  const std::string offline = this->online_ ? "" : lv_label_get_text(this->offline_);
  show(this->offline_, !this->online_ && !(this->model_ok_ && this->app_ == App::LAUNCHER));
  this->render_battery_();
  const bool views = this->model_ok_;
  const App app = this->app_;
  const bool now_playing = views && app == App::MEDIA && this->sub_[(int) App::MEDIA] == 1;
  const bool wheel = views && (app == App::SHORTCUTS || this->overlay_ == Overlay::SOURCES ||
                               this->overlay_ == Overlay::SCENES);
  show(this->message_, !views);
  show(this->launcher_cont_, views && app == App::LAUNCHER);
  show(this->home_cont_, views && app == App::HOME);
  const bool sound = views && app == App::MEDIA && this->sub_[(int) App::MEDIA] == 2;
  show(this->np_cont_, now_playing);
  show(this->sound_cont_, sound);
  show(this->np_toast_, now_playing || sound);
  show(this->media_cont_, views && app == App::MEDIA && !now_playing && !sound);
  show(this->light_cont_, views && app == App::LIGHT);
  show(this->climate_cont_, views && app == App::ROOM);
  show(this->screen_cont_, views && app == App::SCREEN);
  // The value arc only where turning sets a value (under a wheel a turn moves the wheel); the
  // views that show get the thin ring.
  const bool overview = views && app == App::HOME && this->area_() == HOME_ID;
  show(this->arc_, views && (app == App::MEDIA || app == App::LIGHT) && this->overlay_ == Overlay::NONE);
  show(this->ring_, views && (app == App::ROOM || app == App::LAUNCHER || overview));
  if (overview || app == App::LAUNCHER) {
    lv_obj_set_style_border_color(this->ring_, lv_color_hex(C_RAIL), 0);
    lv_obj_set_style_border_opa(this->ring_, LV_OPA_COVER, 0);
  }
  // The header: the app's icon and name in its colour; the Shortcuts wheel's counter is its own
  // header.
  show(this->top_, views && app != App::LAUNCHER && !wheel);
  show(this->wheel_cont_, wheel);
  if (!views) {
    render_dots_(0, 0, C_TEXT);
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
  const uint32_t color = this->app_color_(app);
  if (app != App::LAUNCHER) {
    // Light: the target's name after the app's ("Light · Sofa").
    const LightTarget *t = app == App::LIGHT ? this->target_() : nullptr;
    set_text(this->top_, std::string(this->app_icon_(app)) + " " + this->app_name_(app) +
                             (t != nullptr && !t->label.empty() ? " · " + t->label : ""));
    lv_obj_set_style_text_color(this->top_, lv_color_hex(color), 0);
  }
  // No dots under an overlay: its swipes do not change the subpage.
  render_dots_(this->overlay_ == Overlay::NONE ? this->subpages_(app) : 0,
               app == App::HOME ? this->home_idx_ : this->sub_[(int) app], color);
  switch (app) {
    case App::LAUNCHER:
      this->render_launcher_(offline);
      break;
    case App::MEDIA:
      this->render_media_();  // also the arc, on both subpages
      if (now_playing)
        this->render_now_playing_();
      if (sound)
        this->render_sound_();
      break;
    case App::LIGHT:
      this->render_light_();
      break;
    case App::ROOM:
      this->render_climate_();
      break;
    case App::SCREEN:
      this->render_screen_();
      break;
    case App::HOME:
      this->render_home_();
      break;
    case App::SHORTCUTS:
      break;  // the wheel
  }
  if (wheel) {
    const bool confirm = this->overlay_ == Overlay::CONFIRM;
    this->wheel_.set_hint(confirm ? this->str_("confirm", "Confirm") : this->str_("wheel_hint", "turn to choose · tap to select"),
                          confirm ? C_SHORTCUTS : C_MUTED);
    this->wheel_.render();
  }
}

// The step between two small lines of a Home tile (Inter 20 is 24 px high).
static constexpr int SUMMARY_ROW = 30;

// A room's summary as lines: the grey part ("22.1° ·", or the humidity without an air level), the
// level part ("● Air fair", in the air level's colour) and what plays (only while playing or
// paused: the title, else the state; `title_points` long), then the light ("☀ NN %") when asked.
void KnobUI::summary_lines_(const Summary &u, bool with_light, size_t title_points, std::string &grey,
                            std::string &level, std::string &line2) const {
  char buf[24];
  grey.clear();
  level.clear();
  line2.clear();
  if (!std::isnan(u.temp)) {
    snprintf(buf, sizeof(buf), "%.1f°", u.temp);
    grey = buf;
  }
  if (!u.air_level.empty()) {
    // The air level, not the room's (a warm room with good air is not "Air poor"); the level word
    // in its lower-case form after the air word (`level_*_lc`, the strings' own: no case mapping of
    // UTF-8 here).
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
  // Only a player that plays or is paused (discreet: idle, off, standby show nothing).
  if (u.has_media && (u.media_state == "playing" || u.media_state == "paused")) {
    const std::string text = !u.media_title.empty() ? u.media_title : this->state_text_(u.media_state);
    line2 = cut_points(text, with_light && u.has_light ? 11 : title_points);
  }
  if (with_light && u.has_light) {
    std::string light = "☀ ";
    if (u.light_on && u.brightness >= 0) {
      snprintf(buf, sizeof(buf), "%d %%", u.brightness);
      light += buf;
    } else {
      light += u.light_on ? this->str_("on", "On") : this->str_("state_off", this->str_("off", "Off").c_str());
    }
    line2 += (line2.empty() ? "" : " · ") + light;
  }
}

// The launcher: each app's icon and full name on the ring, its state as the icon's colour (Media
// while playing, Light while on; grey otherwise), the highlighted app's preview in the centre (the
// values of `<room>/launcher`).
void KnobUI::render_launcher_(const std::string &offline) {
  std::vector<LauncherEntry> entries;
  // A calm ring (iteration 3, SPEC-059 amendment 25): every icon white, the state as brightness
  // (Media playing and Light on white, else dimmed grey); only the highlighted entry takes its
  // app's colour (Launcher::render).
  for (size_t i = 0; i < this->apps_.size(); i++) {
    const App a = this->apps_[i];
    const int screen = a == App::SCREEN ? this->app_screen_[i] : -1;
    const uint32_t color = this->app_color_(a, screen);
    uint32_t icon = C_TEXT;
    if (a == App::MEDIA) {
      auto m = this->media_.find(this->room_id_);
      icon = m != this->media_.end() && m->second.known && m->second.state == "playing" ? C_TEXT : C_MUTED;
    } else if (a == App::LIGHT) {
      // On while any target (the room's light or a zone) is on.
      const bool any = std::any_of(this->light_.begin(), this->light_.end(),
                                   [](const LightValues &l) { return l.known && l.on; });
      icon = any ? C_TEXT : C_MUTED;
    }
    // A screen's label may be cut where the ring has no room for it (ring_layout.h); app names never.
    entries.push_back(LauncherEntry{this->app_icon_(a), this->app_name_(a, screen), color, icon, a == App::SCREEN});
  }
  this->launcher_.set_entries(std::move(entries));
  this->launcher_.set_pick(this->ring_pick_);
  if (this->room_id_.empty()) {
    this->launcher_.set_centre({}, this->str_("no_area", "Assign the knob to an area in Home Assistant"), offline);
  } else {
    const bool on_ring = this->ring_pick_ < (int) this->apps_.size();
    const App pick = on_ring ? this->apps_[this->ring_pick_] : App::LAUNCHER;
    this->launcher_.set_centre(this->preview_(pick, on_ring && pick == App::SCREEN ? this->app_screen_[this->ring_pick_] : -1),
                               "", offline);
  }
  this->launcher_.render();
}

// The highlighted app's preview, the most important row first (the launcher leaves rows out from
// the end where the ring has no room): Shortcuts its first three; Media the player's state and
// its volume (no title or artist: Now playing has them); Light the brightness or "Off" and the scene; Room the temperature and the
// air level; Home the apartment's temperature and air (the `overview` key, which `<room>/launcher`
// carries as `_home/overview` does; set_values reads it from any view, so an older integration
// without it leaves the last received).
std::vector<CentreRow> KnobUI::preview_(App app, int screen) const {
  std::vector<CentreRow> rows;
  char buf[32];
  switch (app) {
    case App::SHORTCUTS:
      for (size_t i = 0; i < this->shortcuts_.size() && i < 3; i++)
        rows.push_back(CentreRow{std::string(icon_glyph(this->shortcuts_[i].icon)) + " " + this->shortcuts_[i].label,
                                 false, i == 0 ? C_TEXT : C_MUTED});
      break;
    case App::MEDIA: {
      auto it = this->media_.find(this->room_id_);
      if (it == this->media_.end() || !it->second.known) {
        rows.push_back(CentreRow{"–", true, C_MUTED});
        break;
      }
      const MediaValues &m = it->second;
      rows.push_back(CentreRow{this->state_text_(m.state), true, m.state == "playing" ? C_MEDIA : C_MUTED});
      if (!player_inactive(m.state) && m.volume >= 0) {
        snprintf(buf, sizeof(buf), "%d", m.volume);
        rows.push_back(CentreRow{std::string(icon_glyph("mdi:volume-high")) + " " + buf, false, C_MUTED});
      }
      break;
    }
    case App::LIGHT: {
      // The room's target (the first): its level or "Off" and its scene; "+N zones on".
      if (this->light_.empty() || !this->light_[0].known) {
        rows.push_back(CentreRow{"–", true, C_MUTED});
        break;
      }
      const LightValues &l = this->light_[0];
      if (!l.on) {
        rows.push_back(CentreRow{this->str_("off", "Off"), true, C_MUTED});
      } else {
        snprintf(buf, sizeof(buf), "%d %%", l.brightness);
        rows.push_back(CentreRow{buf, true, C_LIGHT});
        for (const auto &s : this->targets_[0].scenes)
          if (s.id == l.scene)
            rows.push_back(CentreRow{s.label, false, C_MUTED});
      }
      int zones = 0;
      for (size_t i = 1; i < this->light_.size(); i++)
        zones += this->light_[i].known && this->light_[i].on ? 1 : 0;
      if (zones > 0) {
        // "<zones on>: N", not "+N <zones on>": a number before the noun needs plurals (pl "+1 strefy").
        snprintf(buf, sizeof(buf), ": %d", zones);
        rows.push_back(CentreRow{this->str_("zones_on", "zones on") + buf, false, C_LIGHT});
      }
      break;
    }
    case App::ROOM: {
      auto u = this->summary_.find(this->room_id_);
      if (u == this->summary_.end() || !u->second.known) {
        rows.push_back(CentreRow{"–", true, C_MUTED});
        break;
      }
      std::string grey, level, line2;
      this->summary_lines_(u->second, false, 0, grey, level, line2);
      // The temperature alone on top ("22.1°", without the " ·" that joins it to the level).
      if (!std::isnan(u->second.temp)) {
        snprintf(buf, sizeof(buf), "%.1f°", u->second.temp);
        rows.push_back(CentreRow{buf, true, C_TEXT});
      } else if (!grey.empty()) {
        rows.push_back(CentreRow{grey, true, C_TEXT});  // the humidity
      }
      if (!level.empty())
        rows.push_back(CentreRow{level, false, level_color(u->second.air_level)});
      if (rows.empty())
        rows.push_back(CentreRow{"–", true, C_MUTED});
      break;
    }
    case App::SCREEN: {
      // The screen it shows (its icon and name) and Rotation or Paused; else off, controls,
      // calendar.
      const size_t k = screen < 0 ? this->screen_idx_ : (size_t) screen;
      if (k >= this->screen_apps_.size())
        break;
      const ScreenApp &a = this->screen_apps_[k];
      if (!this->screen_rotating_(a)) {
        rows.push_back(CentreRow{this->screen_message_(a), true, C_MUTED});
        break;
      }
      const ScreenEntry &e = a.values.screens[this->screen_current_(a)];
      rows.push_back(CentreRow{std::string(icon_glyph(e.icon)) + " " + e.label, true, C_TEXT});
      rows.push_back(CentreRow{this->screen_state_line_(a), false, a.values.paused ? C_MUTED : a.color});
      break;
    }
    case App::HOME:
      rows.push_back(CentreRow{this->ov_temp_.empty() ? "–" : this->ov_temp_, true, this->ov_temp_.empty() ? C_MUTED : C_TEXT});
      if (!this->ov_air_.empty())
        rows.push_back(CentreRow{this->ov_air_, false, C_MUTED});
      break;
    case App::LAUNCHER:
      break;
  }
  return rows;
}

// Screen: the highlighted screen (the one showing, or the one a turn picked) large with its name,
// the state line; the screens as dots on the lower rim, the one showing filled, the highlight
// outlined. Not rotating: its message alone.
void KnobUI::render_screen_() {
  const ScreenApp *a = this->screen_app_();
  if (a == nullptr)
    return;
  const ScreenValues &s = a->values;
  const uint32_t color = a->color;
  const bool rotating = this->screen_rotating_(*a);
  show(this->sc_icon_, rotating);
  show(this->sc_label_, rotating);
  show(this->sc_state_, rotating);
  show(this->sc_message_, !rotating);
  const int n = rotating ? std::min<int>(s.screens.size(), MAX_SCREENS) : 0;
  const int current = this->screen_current_(*a);
  const int pick = a->pick >= 0 && a->pick < n ? a->pick : current;
  for (int i = 0; i < (int) MAX_SCREENS; i++) {
    lv_obj_t *d = this->sc_dots_[i];
    if (i >= n || n < 2) {
      show(d, false);
      continue;
    }
    show(d, true);
    // Clockwise from left to right along the bottom: the first screen on the left.
    const float deg = 90.0f + ((n - 1) / 2.0f - i) * SCREEN_DOT_DEG;
    const float rad = deg * (float) M_PI / 180.0f;
    lv_obj_align(d, LV_ALIGN_CENTER, (int) lroundf(SCREEN_DOT_R * cosf(rad)), (int) lroundf(SCREEN_DOT_R * sinf(rad)));
    const bool filled = i == current;
    const bool outlined = i == pick && pick != current;
    lv_obj_set_style_bg_color(d, lv_color_hex(filled ? color : outlined ? C_BG : C_GREY), 0);
    lv_obj_set_style_border_color(d, lv_color_hex(outlined || filled ? color : C_GREY), 0);
  }
  if (!rotating) {
    set_text(this->sc_message_, this->screen_message_(*a));
    return;
  }
  const ScreenEntry &e = s.screens[pick];
  set_text(this->sc_icon_, icon_glyph(e.icon));
  lv_obj_set_style_text_color(this->sc_icon_, lv_color_hex(color), 0);
  set_text(this->sc_label_, e.label);
  // The highlight differs from the screen showing: its name in the app's colour until it shows.
  lv_obj_set_style_text_color(this->sc_label_, lv_color_hex(pick != current ? color : C_TEXT), 0);
  set_text(this->sc_state_, this->screen_state_line_(*a));
  lv_obj_set_style_text_color(this->sc_state_, lv_color_hex(s.paused ? C_MUTED : color), 0);
}

// Home: the overview (`_home`), then another room's summary (values `summary` of `<area>/carousel`),
// only the parts it has; nothing until it arrives.
void KnobUI::render_home_() {
  if (this->home_idx_ >= this->home_.size())
    return;
  const HomeEntry &e = this->home_[this->home_idx_];
  set_text(this->c_title_, e.label);
  if (e.id == HOME_ID) {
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
    return;
  }
  lv_obj_align(this->c_title_, LV_ALIGN_CENTER, 0, -16);
  const Summary &u = this->summary_[e.id];
  std::string grey, level, line2;
  this->summary_lines_(u, true, 18, grey, level, line2);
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
  if (!this->sources_.empty())
    // Cut before the marker, so the line's ellipsis never takes the "▼".
    source = cut_points(source.empty() ? this->str_("inputs", "Input") : source, SOURCE_POINTS) + " ▼";
  set_text(this->m_title_, title);
  set_text(this->m_source_, source);
  set_text(this->m_volume_, m.volume >= 0 ? std::to_string(m.volume) : "–");
  lv_obj_set_style_text_color(this->m_volume_, lv_color_hex(inactive ? C_GREY : C_TEXT), 0);
  set_text(this->m_icons_[1], m.state == "playing" ? LV_SYMBOL_PAUSE : LV_SYMBOL_PLAY);
  set_text(this->np_toast_value_, m.volume >= 0 ? std::to_string(m.volume) : "–");
}

// Light: the current target's brightness (the arc and the number) or "Off", and its scene line
// (the active scene, else "Scenes", with "▼"; none without scenes).
void KnobUI::render_light_() {
  const LightTarget *t = this->target_();
  const LightValues none{};
  const LightValues *lp = this->light_values_(this->target_idx_());
  const LightValues &l = lp != nullptr ? *lp : none;
  lv_obj_set_style_arc_color(this->arc_, lv_color_hex(l.on ? C_LIGHT : C_GREY), LV_PART_INDICATOR);
  lv_arc_set_value(this->arc_, l.brightness);
  const bool lit = l.known && l.on;
  show(this->l_percent_, lit || !l.known);
  show(this->l_off_, l.known && !l.on);
  set_text(this->l_percent_, l.known ? std::to_string(l.brightness) + "%" : "–");
  set_text(this->l_off_, this->str_("off", "Off"));
  const bool scenes = t != nullptr && !t->scenes.empty();
  show(this->l_scene_, scenes);
  if (scenes) {
    std::string scene;
    if (lit)
      for (const auto &s : t->scenes)
        if (s.id == l.scene)
          scene = s.label;
    // Cut before the marker, so the line's ellipsis never takes the "▼".
    set_text(this->l_scene_, cut_points(scene.empty() ? this->str_("scenes", "Scenes") : scene, SOURCE_POINTS) + " ▼");
  }
}

// Now playing's blocks: NP_W wide, two lines of the medium font at most, then "…".
static constexpr int NP_W = 240;
static constexpr int NP_GAP = 8;

// Seconds as m:ss, h:mm:ss from an hour.
static std::string track_time(int s) {
  char buf[16];
  s = std::max(0, s);
  if (s >= 3600)
    snprintf(buf, sizeof(buf), "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60);
  else
    snprintf(buf, sizeof(buf), "%d:%02d", s / 60, s % 60);
  return buf;
}

// A block of `text` NP_W wide: as many lines as it takes, at most two (DOTS cuts the second);
// returns its height (0 when empty).
static int np_block(lv_obj_t *label, const std::string &text, const lv_font_t *font) {
  set_text(label, text);
  show(label, !text.empty());
  if (text.empty())
    return 0;
  lv_point_t size;
  lv_text_get_size(&size, text.c_str(), font, 0, 0, NP_W, LV_TEXT_FLAG_NONE);
  const int line = lv_font_get_line_height(font);
  const int h = std::max(line, std::min(2 * line, (int) size.y));
  lv_obj_set_size(label, NP_W, h);
  return h;
}

// Media's Now playing: the title and the artist on their own lines (two each, then "…"), the
// state under them ("Playing" in the Media colour); off, unavailable, or nothing to name: the state
// word alone, in the middle. A track of known length adds the progress row under the state. The
// stack is centred between the header (y -112) and the dots (147): at most 2 x 34 + 8 + 2 x 34 + 8 +
// 24 + 8 + 24 = 208 px, so -104..104, every corner inside the arc (a 240 px block at y -104 reaches
// radius 159).
void KnobUI::render_now_playing_() {
  const MediaValues &m = this->media_[this->area_()];
  const bool inactive = player_inactive(m.state);
  const bool named = !inactive && (!m.title.empty() || !m.artist.empty());
  const std::string state = m.known ? this->state_text_(m.state) : "–";
  int h[4] = {0, 0, 0, 0};
  // The progress row only with a track named and a length known (a stream has none).
  const bool progress = named && m.duration > 0;
  show(this->np_bar_, progress);
  show(this->np_elapsed_, progress);
  show(this->np_total_, progress);
  if (named) {
    h[0] = np_block(this->np_title_, m.title.empty() ? m.artist : m.title, this->font_medium_);
    h[1] = np_block(this->np_artist_, m.title.empty() ? "" : m.artist, this->font_medium_);
    h[2] = np_block(this->np_state_, state, this->font_small_);
    h[3] = progress ? lv_font_get_line_height(this->font_small_) : 0;
    lv_obj_set_style_text_font(this->np_state_, this->font_small_, 0);
  } else {
    // The state word, not empty space (Review Focus 4): in the medium font, alone.
    h[0] = np_block(this->np_title_, "", this->font_medium_);
    h[1] = np_block(this->np_artist_, "", this->font_medium_);
    lv_obj_set_style_text_font(this->np_state_, this->font_medium_, 0);
    h[2] = np_block(this->np_state_, state, this->font_medium_);
  }
  lv_obj_set_style_text_color(this->np_state_, lv_color_hex(m.state == "playing" ? C_MEDIA : C_MUTED), 0);
  int total = 0, blocks = 0;
  for (int v : h)
    if (v > 0) {
      total += v;
      blocks++;
    }
  total += NP_GAP * std::max(0, blocks - 1);
  int y = -total / 2;
  lv_obj_t *labels[3] = {this->np_title_, this->np_artist_, this->np_state_};
  for (int i = 0; i < 3; i++) {
    if (h[i] == 0)
      continue;
    lv_obj_align(labels[i], LV_ALIGN_TOP_MID, 0, 180 + y);
    y += h[i] + NP_GAP;
  }
  if (progress) {
    lv_obj_align(this->np_bar_, LV_ALIGN_TOP_MID, 0, 180 + y + (h[3] - NP_BAR_H) / 2);
    this->render_progress_();
  }
}

void KnobUI::render_progress_() {
  const MediaValues &m = this->media_[this->area_()];
  if (m.duration <= 0)
    return;
  int position = m.position;
  if (m.state == "playing")
    position += (int) ((millis() - m.at_ms) / 1000);
  position = std::max(0, std::min(m.duration, position));
  const int fill = (int) ((int64_t) NP_BAR_W * position / m.duration);
  lv_obj_set_width(this->np_fill_, fill > 0 ? std::max(fill, NP_BAR_H) : 0);  // round from the start
  set_text(this->np_elapsed_, track_time(position));
  set_text(this->np_total_, track_time(m.duration));
  lv_obj_align_to(this->np_elapsed_, this->np_bar_, LV_ALIGN_OUT_LEFT_MID, -NP_TIME_GAP, 0);
  lv_obj_align_to(this->np_total_, this->np_bar_, LV_ALIGN_OUT_RIGHT_MID, NP_TIME_GAP, 0);
}

// The bar moves on once a second while a track plays and Now playing shows on a lit screen.
void KnobUI::tick_progress_() {
  const uint32_t now = millis();
  if (now - this->np_tick_ms_ < 1000)
    return;
  this->np_tick_ms_ = now;
  if (!this->built_ || !this->model_ok_ || this->app_ != App::MEDIA || this->sub_[(int) App::MEDIA] != 1 ||
      this->screen_ == Screen::OFF)
    return;
  const MediaValues &m = this->media_[this->area_()];
  if (m.state == "playing" && m.duration > 0)
    this->render_progress_();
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

// Room (a view that shows), two subpages. Climate: the temperature big (else the humidity), the
// humidity big under it, each with a dot in its own level's colour. Air quality: the verdict
// "● <air level>" in its colour when the room has an `air_level`, the air readings in rows of three
// and two, each with a dot in its own level's colour (`levels`), else the room's. The thin ring
// takes the room's overall `level` colour at 40 %, neutral without one.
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
  // Two subpages (iteration 2c): Climate, the temperature and the humidity large, each with a dot
  // in its own level's colour (`levels`; none without one); Air quality, the verdict "● Good" (the
  // air readings' `air_level`) over the readings in rows of three and two.
  const bool air_page = this->sub_[(int) App::ROOM] == 1;
  auto own_level = [&](const Reading *r, lv_obj_t *dot, lv_obj_t *label) {
    auto it = r != nullptr ? c.levels.find(r->key) : c.levels.end();
    const bool there = it != c.levels.end() && level_color(it->second) != C_GREY;
    show(dot, there && !air_page);
    if (there) {
      lv_obj_set_style_bg_color(dot, lv_color_hex(level_color(it->second)), 0);
      lv_obj_update_layout(label);
      lv_obj_align_to(dot, label, LV_ALIGN_OUT_LEFT_MID, -10, 0);
    }
  };
  show(this->k_big_, !air_page && (big != nullptr || !c.known));
  set_text(this->k_big_, big != nullptr ? reading_text(*big) : "–");
  // With the humidity: the temperature over it; alone: in the middle.
  lv_obj_align(this->k_big_, LV_ALIGN_CENTER, 0, humidity != nullptr ? -42 : 0);
  show(this->k_humidity_, !air_page && humidity != nullptr);
  if (humidity != nullptr)
    set_text(this->k_humidity_, reading_text(*humidity));
  own_level(big, this->k_big_dot_, this->k_big_);
  own_level(humidity, this->k_humidity_dot_, this->k_humidity_);
  const bool verdict = air_page && !c.air_level.empty() && !air.empty();
  show(this->k_verdict_, verdict);
  if (verdict) {
    const std::string key = "level_" + c.air_level;
    set_text(this->k_verdict_, "● " + this->str_(key.c_str(), c.air_level.c_str()));
    lv_obj_set_style_text_color(this->k_verdict_, lv_color_hex(level_color(c.air_level)), 0);
  }
  // Rows of three, then two, centred; a cell is the dot, then the reading.
  // Under the verdict (medium, y -52): rows at -2 and 34, the widest cell's corner ~150 px out.
  static const int ROW_Y[2] = {-2, 34};
  static const int COLS_3[3] = {-100, 0, 100};
  static const int COLS_2[2] = {-52, 52};
  const size_t n = air_page ? std::min(air.size(), AIR_CELLS) : 0;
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

// --- Media's Sound -------------------------------------------------------------------------------

static std::string sound_number(float v) {
  if (std::isnan(v))
    return "–";
  char buf[16];
  snprintf(buf, sizeof(buf), "%.1f", v);
  return buf;
}

// The level now, large, with its unit under it ("dB", or "dBFS" without the board's calibration);
// the last 15 minutes' "min · avg · max" over those words; "Offline" while the board has no state.
void KnobUI::render_sound_() {
  const SoundValues &v = this->sound_[this->area_()];
  const bool live = v.known && v.online;
  set_text(this->s_now_, live ? sound_number(v.now) : "–");
  lv_obj_set_style_text_color(this->s_now_, lv_color_hex(live ? C_TEXT : C_GREY), 0);
  set_text(this->s_unit_, !v.unit.empty() ? v.unit : this->sound_unit_);
  set_text(this->s_stats_, v.known ? sound_number(v.min) + " · " + sound_number(v.avg) + " · " + sound_number(v.max)
                                   : "");
  // The words under the numbers, the strings' own when the model carries them (sound_min...).
  set_text(this->s_words_, v.known ? this->str_("sound_min", "min") + " · " + this->str_("sound_avg", "avg") + " · " +
                                         this->str_("sound_max", "max")
                                   : "");
  set_text(this->s_state_, v.known && !v.online ? this->str_("offline", "Offline") : "");
  show(this->s_state_, v.known && !v.online);
}

// The wave's amplitude for the level now (0: no level, offline).
float KnobUI::wave_target_() const {
  auto it = this->sound_.find(this->area_());
  if (it == this->sound_.end() || !it->second.known || !it->second.online || std::isnan(it->second.now))
    return 0;
  const bool fs = (it->second.unit.empty() ? this->sound_unit_ : it->second.unit) == "dBFS";
  const float lo = fs ? -70.0f : 40.0f, hi = fs ? -10.0f : 90.0f;
  const float part = std::max(0.0f, std::min(1.0f, (it->second.now - lo) / (hi - lo)));
  return WAVE_AMP_MIN + part * (WAVE_AMP_MAX - WAVE_AMP_MIN);
}

// The wave's timer runs only while Sound shows on an active screen; elsewhere it costs nothing.
void KnobUI::update_wave_timer_() {
  if (this->wave_timer_ == nullptr)
    return;
  const bool run = this->model_ok_ && this->app_ == App::MEDIA && this->sub_[(int) App::MEDIA] == 2 &&
                   this->screen_ == Screen::ACTIVE;
  if (run) {
    lv_timer_resume(this->wave_timer_);
  } else {
    lv_timer_pause(this->wave_timer_);
    this->wave_amp_ = 0;  // every entry to Sound swells in from a flat line
    this->wave_logged_ = false;
  }
}

void KnobUI::wave_tick_(lv_timer_t *timer) {
  auto *self = static_cast<KnobUI *>(lv_timer_get_user_data(timer));
  const float target = self->wave_target_();
  const float before = self->wave_amp_;
  self->wave_amp_ += (target - self->wave_amp_) * 0.2f;  // eased: a level jump swells over ~1 s
  if (self->wave_amp_ < 0.3f && target == 0 && before < 0.3f)
    return;  // flat and staying flat: nothing to redraw
  self->wave_phase_ += WAVE_PHASE_STEP;
  if (self->wave_phase_ > 2 * static_cast<float>(M_PI))
    self->wave_phase_ -= 2 * static_cast<float>(M_PI);
  lv_obj_invalidate(self->wave_);  // only its box is drawn again
}

void KnobUI::wave_draw_(lv_event_t *e) {
  auto *self = static_cast<KnobUI *>(lv_event_get_user_data(e));
  lv_obj_t *obj = static_cast<lv_obj_t *>(lv_event_get_current_target(e));
  lv_area_t a;
  lv_obj_get_coords(obj, &a);
  const float cy = (a.y1 + a.y2) / 2.0f, w = (float) lv_area_get_width(&a);
  // Local: lv_draw_line copies the points into its draw task (LVGL 9.5).
  lv_point_precise_t pts[WAVE_POINTS];
  const size_t n = WAVE_POINTS - 1;
  for (size_t i = 0; i <= n; i++) {
    const float t = (float) i / n;
    const float taper = sinf(static_cast<float>(M_PI) * t);
    pts[i].x = (lv_value_precise_t) (a.x1 + t * (w - 1));
    pts[i].y = (lv_value_precise_t) lroundf(
        cy + self->wave_amp_ * taper * sinf(self->wave_phase_ + t * 3.0f * static_cast<float>(M_PI)));
  }
  lv_draw_line_dsc_t dsc;
  lv_draw_line_dsc_init(&dsc);
  dsc.color = lv_color_hex(C_MEDIA);
  dsc.width = WAVE_WIDTH;
  dsc.opa = WAVE_OPA;
  // No round caps: LVGL draws a polyline as two-point segments that keep the flags, so each of
  // the 39 joints would get two extra caps, dots 2-3x darker on a 15 % line. The taper already
  // ends it at nothing.
  dsc.round_start = 0;
  dsc.round_end = 0;
  dsc.points = pts;
  dsc.point_cnt = WAVE_POINTS;
  lv_draw_line(lv_event_get_layer(e), &dsc);
  if (!self->wave_logged_) {
    self->wave_logged_ = true;
    ESP_LOGD(TAG, "Sound wave drawn: amplitude %.1f px (target %.1f), box %dx%d at (%d, %d), timer %s",
             self->wave_amp_, self->wave_target_(), (int) lv_area_get_width(&a), (int) lv_area_get_height(&a),
             (int) a.x1, (int) a.y1, lv_timer_get_paused(self->wave_timer_) ? "paused" : "running");
  }
}

// --- battery ---------------------------------------------------------------------------------------

// The battery mark: on the launcher always, at its top edge (the place Launcher keeps free); on
// every other screen only when low, at the "Offline" mark's height beside it. Red when low, the
// charging glyph while charging. "Connect the charger" over everything while empty.
void KnobUI::render_battery_() {
  if (this->empty_cont_ != nullptr) {
    show(this->empty_cont_, this->empty_shown_);
    if (this->empty_shown_)
      set_text(static_cast<lv_obj_t *>(lv_obj_get_user_data(this->empty_cont_)),
               this->str_("battery_empty", "Connect the charger"));
  }
  const bool launcher = this->model_ok_ && this->app_ == App::LAUNCHER;
  // On the charger the glyph alone, also with no trusted value yet.
  const bool charger = this->on_usb_ || this->charging_;
  const bool there = (this->percent_ >= 0 || charger) && (launcher || this->low_);
  show(this->battery_mark_, there);
  if (!there) {
    lv_obj_align(this->offline_, LV_ALIGN_CENTER, 0, -150);
    return;
  }
  char buf[48];
  // On the charger: the glyph alone (the rail is the charger's level then, not the cell's
  // charge): the charger glyph, the full one once probably full.
  if (charger)
    snprintf(buf, sizeof(buf), "%s", this->probably_full_ ? icon_glyph("mdi:battery") : battery_glyph(this->percent_, true));
  else
    snprintf(buf, sizeof(buf), "%s %d %%", battery_glyph(this->percent_, false), this->percent_);
  set_text(this->battery_mark_, buf);
  lv_obj_set_style_text_color(this->battery_mark_, lv_color_hex(this->low_ ? C_OFFLINE : C_MUTED), 0);
  if (launcher) {
    lv_obj_align(this->battery_mark_, LV_ALIGN_TOP_MID, 0, 180 + Launcher::TOP_RESERVE_Y1);
    return;
  }
  // Beside "Offline" when both show (the offline mark is centred alone otherwise).
  const bool offline = !lv_obj_has_flag(this->offline_, LV_OBJ_FLAG_HIDDEN);
  lv_obj_update_layout(this->battery_mark_);
  const int wb = lv_obj_get_width(this->battery_mark_);
  if (offline) {
    const int wo = text_width_of(this->font_small_, lv_label_get_text(this->offline_));
    lv_obj_align(this->offline_, LV_ALIGN_CENTER, -(wb + 10) / 2, -150);
    lv_obj_align(this->battery_mark_, LV_ALIGN_CENTER, (wo + 10) / 2, -150);
  } else {
    lv_obj_align(this->offline_, LV_ALIGN_CENTER, 0, -150);
    lv_obj_align(this->battery_mark_, LV_ALIGN_CENTER, 0, -150);
  }
}

}  // namespace esphome::knob_ui
