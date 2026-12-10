#pragma once

#include <cmath>
#include <cstdint>
#include <map>
#include <string>
#include <vector>

#include <lvgl.h>

#include "esphome/components/json/json_util.h"

#include "now_playing.h"

namespace esphome::bar_ui {

// The right half of the bar (SPEC-063, "Right half: rotation"): the HiFiSync System page (each
// component in turn) and the Room page (the room, its placements and the listeners), in the order
// and with the dwell of the Ramka's MusicPlaylist (components/ramka/cards/lib/hifisync-music.js).
// Without a system in the model, the "HA only" page: the player's own readings, large.

// --- the model's and the values' share (domosenso_frame bar_model.build_model / build_values) ---

// model.system.components[]: one per part ("<id>:<index>"), in the rack order, quantity expanded.
struct SysComponent {
  std::string key, id, label, role;  // label "" when the model was cut (bar_model._cut)
  std::string drawing;               // the HiFiSync catalog's SVG URL; "" none
  int index{0};
};
// model.room.placements[]: left, right, subwoofer..., listening last; metres in the room's frame
// (x across, y from the front wall).
struct Placement {
  std::string role;
  float x{0}, y{0};
  float rotation{NAN};  // degrees; NAN: none
};
struct RoomModel {
  bool known{false};
  float width{0}, length{0};
  std::vector<Placement> placements;
  int listening() const;  // index of the listening placement, -1 none
};
struct RightModel {
  bool system{false};
  std::string system_name;
  std::vector<SysComponent> components;
  RoomModel room;
};
// values.readings: {component: [{label, value, state}]}; value "" when unavailable.
struct Reading {
  std::string label, value;
};
struct Person {
  float x{0}, y{0}, distance{NAN};
};
// values.listeners: {count, in_spot, people} | null. in_spot and people are null without the
// radar's pose and a room with a listening placement.
struct ListenersValues {
  bool known{false};
  int count{0};
  int in_spot{-1};  // -1: null
  std::vector<Person> people;
};
struct RightValues {
  std::map<std::string, std::vector<Reading>> readings;
  ListenersValues listeners;
};

void parse_right_model(JsonObjectConst root, RightModel &out);
void parse_right_values(JsonObjectConst root, RightValues &out);

// --- the playlist (pure logic, no drawing) ------------------------------------------------------

enum class Page : uint8_t { READINGS, SYSTEM, ROOM };  // READINGS: no system ("HA only")

// One turn of a page: a component, or a pair/group of speakers or subwoofers of one component
// (hifisync-music.js componentTurns). `members` index model components (System) or room
// placements (Room).
struct Turn {
  std::string key, role, label, component_id;
  std::vector<int> members;
};

class Playlist {
 public:
  // The model changed: pages and turns again; the page and focus stay where they can (update()).
  void update(const RightModel &model, uint32_t now);
  void set_dwell(int overview_s, int component_s);
  // Time passed: true when the page or the focus moved.
  bool tick(uint32_t now);
  // A tap on the right half: the next component or page at once. True when something moved.
  bool advance(uint32_t now);
  // The dimmed screen: the Room page's overview (else the current page's), no rotation, until
  // release() starts the dwell again.
  bool hold(uint32_t now);
  void release(uint32_t now);
  // The current turn lasts at least ms from now: a long heading is still scrolling.
  void extend(uint32_t ms, uint32_t now);

  Page page() const { return this->page_; }
  int focus() const { return this->focus_; }  // -1: the overview
  const std::vector<Turn> &turns() const;
  const Turn *focused() const;
  bool rotating() const { return this->pages_.size() > 0 && !this->held_; }
  // The dwell of the current turn, seconds (the footer's "3 s").
  int dwell_s() const { return this->focus_ >= 0 ? this->component_s_ : this->overview_s_; }

 protected:
  void begin_(int index, uint32_t now);
  void step_(uint32_t now);

  std::vector<Page> pages_;
  std::vector<Turn> system_turns_, room_turns_;
  Page page_{Page::READINGS};
  int focus_{-1};
  bool has_deadline_{false};
  uint32_t deadline_{0};
  bool held_{false};
  std::string system_sig_, room_sig_;
  int overview_s_{4}, component_s_{3};
};

std::vector<Turn> system_turns(const std::vector<SysComponent> &components);
std::vector<Turn> room_turns(const RoomModel &room, const std::vector<SysComponent> &components);

// --- the drawing --------------------------------------------------------------------------------

struct RightFonts {
  const lv_font_t *label{nullptr};  // eyebrow, cell labels, footer (22 px)
  const lv_font_t *serif{nullptr};  // the heading (HiFiSync's serif, 64 px)
  const lv_font_t *role{nullptr};   // the role line (30 px)
  const lv_font_t *value{nullptr};  // cell values (38 px)
};

class RoomView;
class DrawingView;

// What the right half reads from the rest of the bar to draw a page.
struct RightContext {
  const RightModel *model;
  const RightValues *values;
  const PlayerValues *player;
  const std::map<std::string, std::string> *strings;
  bool decimal_comma;  // de, pl
  bool ready;          // a model came: until then the half stays empty
};

class RightHalf {
 public:
  void build(lv_obj_t *parent, const RightFonts &fonts);
  // Draws the playlist's page and focus with this content. Only what changed is touched.
  void render(const Playlist &playlist, const RightContext &ctx);
  // Once per newly shown heading that scrolls: how long its turn needs (ms); else 0.
  uint32_t take_scroll_ms();
  // The model's drawing URLs (the components'), for the drawings' cache.
  void set_drawing_urls(const std::vector<std::string> &urls);
  // In the LVGL thread, each loop: shows a finished drawing; true when the page must be drawn
  // again (its drawing failed: text only).
  bool drawing_loop();

 protected:
  static constexpr size_t MAX_CELLS = 8;
  static constexpr size_t MAX_DOTS = 12;

  std::string str_(const char *key, const char *fallback) const;
  void copy_(const std::string &eyebrow, const std::string &heading, const std::string &role, int width);
  void cells_(const std::vector<std::pair<std::string, std::string>> &cells, int width);
  void footer_(const std::string &left, int count, int current, const std::string &right);
  void render_system_(const Playlist &playlist);
  void render_room_(const Playlist &playlist);
  void render_readings_();

  RightFonts fonts_;
  RightContext ctx_{};
  lv_obj_t *root_{nullptr};
  lv_obj_t *eyebrow_{nullptr}, *heading_{nullptr}, *role_{nullptr}, *rule_{nullptr};
  lv_obj_t *heading_clip_{nullptr};  // the heading's two lines; a longer heading scrolls inside
  int scroll_lines_{0}, scroll_line_h_{0};
  uint32_t scroll_ms_{0};
  bool scroll_new_{false};
  lv_obj_t *cell_label_[MAX_CELLS]{}, *cell_value_[MAX_CELLS]{};
  lv_obj_t *footer_rule_{nullptr}, *footer_left_{nullptr}, *footer_right_{nullptr};
  lv_obj_t *dots_[MAX_DOTS]{};
  RoomView *room_{nullptr};
  DrawingView *drawing_{nullptr};
  // What was laid out last: the heading's text and width, the cells' texts and width, the dots.
  std::string heading_shown_;
  int copy_w_{-1};
  int cells_y_{0};  // the cells' first row, below the rule (set by copy_)
  std::string cells_shown_;
  int dots_count_{-1}, dots_current_{-2};
};

// Shared helpers of the right half.
std::string upper_utf8(const std::string &text);
// Runs of spaces as one, the ends trimmed: model names can carry a doubled space.
std::string single_spaced(const std::string &text);
// A heading with `lines` lines beyond the two shown scrolls in steps of one line (SPEC-063 "Right
// half"): the time its turn needs, ms, and its offset t ms after it was shown (0 or less, px).
uint32_t heading_scroll_ms(int lines);
int heading_scroll_y(uint32_t t, int lines, int line);
// Metres as the Ramka's measurements: "2.31 m" (two decimals), below 1 m in cm ("75 cm").
std::string metres_text(float metres, bool decimal_comma, bool cm_below_1m);

}  // namespace esphome::bar_ui
