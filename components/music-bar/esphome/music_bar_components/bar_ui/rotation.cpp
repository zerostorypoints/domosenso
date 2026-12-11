#include "rotation.h"

#include <algorithm>
#include <cstdio>
#include <cstring>

#include "palette.h"
#include "room.h"
#include "drawing.h"

namespace esphome::bar_ui {

// --- parsing ------------------------------------------------------------------------------------

static std::string str_of(JsonVariantConst v) {
  const char *s = v.as<const char *>();
  return s != nullptr ? std::string(s) : std::string();
}

static float float_of(JsonVariantConst v) {
  if (!v.is<float>())
    return NAN;
  const float f = v.as<float>();
  return std::isfinite(f) ? f : NAN;
}

int RoomModel::listening() const {
  for (size_t i = 0; i < this->placements.size(); i++) {
    if (this->placements[i].role == "listening")
      return (int) i;
  }
  return -1;
}

void parse_right_model(JsonObjectConst root, RightModel &out) {
  out = RightModel{};
  JsonObjectConst system = root["system"].as<JsonObjectConst>();
  if (!system.isNull()) {
    out.system = true;
    out.system_name = str_of(system["name"]);
    for (JsonObjectConst c : system["components"].as<JsonArrayConst>()) {
      SysComponent part;
      part.key = str_of(c["key"]);
      part.id = str_of(c["id"]);
      part.label = str_of(c["label"]);
      part.role = str_of(c["role"]);
      part.drawing = str_of(c["drawing"]);
      part.index = c["index"] | 0;
      out.components.push_back(std::move(part));
    }
  }
  JsonObjectConst room = root["room"].as<JsonObjectConst>();
  if (!room.isNull()) {
    const float w = float_of(room["widthM"]), l = float_of(room["lengthM"]);
    if (w > 0 && l > 0) {
      out.room.known = true;
      out.room.width = w;
      out.room.length = l;
      for (JsonObjectConst p : room["placements"].as<JsonArrayConst>()) {
        Placement place;
        place.role = str_of(p["role"]);
        place.x = float_of(p["xM"]);
        place.y = float_of(p["yM"]);
        place.rotation = float_of(p["rotationDeg"]);
        if (std::isnan(place.x) || std::isnan(place.y))
          continue;
        out.room.placements.push_back(std::move(place));
      }
    }
  }
}

void parse_right_values(JsonObjectConst root, RightValues &out) {
  out = RightValues{};
  for (JsonPairConst group : root["readings"].as<JsonObjectConst>()) {
    std::vector<Reading> &list = out.readings[group.key().c_str()];
    for (JsonObjectConst r : group.value().as<JsonArrayConst>()) {
      Reading reading;
      reading.label = str_of(r["label"]);
      reading.value = str_of(r["state"]) == "ok" ? str_of(r["value"]) : std::string();
      list.push_back(std::move(reading));
    }
  }
  JsonObjectConst l = root["listeners"].as<JsonObjectConst>();
  if (!l.isNull()) {
    ListenersValues &out_l = out.listeners;
    out_l.known = l["count"].is<int>();
    out_l.count = std::max(0, l["count"] | 0);
    out_l.in_spot = l["in_spot"].is<int>() ? std::max(0, l["in_spot"].as<int>()) : -1;
    for (JsonObjectConst p : l["people"].as<JsonArrayConst>()) {
      Person person;
      person.x = float_of(p["x_m"]);
      person.y = float_of(p["y_m"]);
      person.distance = float_of(p["distance_to_spot_m"]);
      if (!std::isnan(person.x) && !std::isnan(person.y))
        out_l.people.push_back(person);
    }
  }
}

// --- turns (hifisync-music.js systemParts / roomParts / componentTurns) -------------------------

static bool pairable(const std::string &role) { return role == "speaker" || role == "subwoofer"; }

std::vector<Turn> system_turns(const std::vector<SysComponent> &components) {
  // The model's components are already in the rack order with the quantity expanded
  // (bar_model.system_parts); speakers and subwoofers of one component make one turn.
  std::vector<Turn> turns;
  for (size_t i = 0; i < components.size(); i++) {
    const SysComponent &c = components[i];
    const std::string key = pairable(c.role) ? "group:" + c.role + ":" + c.id : c.key;
    auto it = std::find_if(turns.begin(), turns.end(), [&](const Turn &t) { return t.key == key; });
    if (it == turns.end()) {
      turns.push_back(Turn{key, c.role, c.label, c.id, {}});
      it = turns.end() - 1;
    }
    it->members.push_back((int) i);
  }
  return turns;
}

std::vector<Turn> room_turns(const RoomModel &room, const std::vector<SysComponent> &components) {
  // left, right, subwoofers (the listening position is not a turn); each matched to the system's
  // speakers (left the first, right the second) and subwoofers (in order), as the Ramka's.
  auto order = [](const std::string &role) { return role == "left" ? 0 : role == "right" ? 1 : role == "subwoofer" ? 2 : -1; };
  std::vector<int> speakers, subwoofers, positions;
  for (size_t i = 0; i < components.size(); i++) {
    if (components[i].role == "speaker")
      speakers.push_back((int) i);
    else if (components[i].role == "subwoofer")
      subwoofers.push_back((int) i);
  }
  for (size_t i = 0; i < room.placements.size(); i++) {
    if (order(room.placements[i].role) >= 0)
      positions.push_back((int) i);
  }
  std::stable_sort(positions.begin(), positions.end(),
                   [&](int a, int b) { return order(room.placements[a].role) < order(room.placements[b].role); });
  int occurrences[3] = {0, 0, 0};
  std::vector<Turn> turns;
  for (int p : positions) {
    const std::string &placement_role = room.placements[p].role;
    const bool sub = placement_role == "subwoofer";
    const int occurrence = occurrences[order(placement_role)]++;
    const size_t index = sub ? occurrence : order(placement_role);
    const std::vector<int> &pool = sub ? subwoofers : speakers;
    const int matched = index < pool.size() ? pool[index] : -1;
    const std::string role = matched >= 0 ? components[matched].role : (sub ? "subwoofer" : "speaker");
    const std::string id = matched >= 0 ? components[matched].id : "";
    const std::string key = pairable(role) ? "group:" + role + ":" + id
                                           : "position:" + placement_role + ":" + std::to_string(occurrence);
    auto it = std::find_if(turns.begin(), turns.end(), [&](const Turn &t) { return t.key == key; });
    if (it == turns.end()) {
      turns.push_back(Turn{key, role, matched >= 0 ? components[matched].label : "", id, {}});
      it = turns.end() - 1;
    }
    it->members.push_back(p);
  }
  return turns;
}

// --- the playlist -------------------------------------------------------------------------------

static const std::vector<Turn> NO_TURNS;

const std::vector<Turn> &Playlist::turns() const {
  if (this->page_ == Page::SYSTEM)
    return this->system_turns_;
  if (this->page_ == Page::ROOM)
    return this->room_turns_;
  return NO_TURNS;
}

const Turn *Playlist::focused() const {
  const auto &turns = this->turns();
  return this->focus_ >= 0 && this->focus_ < (int) turns.size() ? &turns[this->focus_] : nullptr;
}

void Playlist::set_dwell(int overview_s, int component_s) {
  this->overview_s_ = std::max(1, overview_s);
  this->component_s_ = std::max(1, component_s);
}

void Playlist::update(const RightModel &model, uint32_t now) {
  const Turn *was = this->focused();
  const std::string previous = was != nullptr ? was->key : std::string();
  const Page previous_page = this->page_;
  this->pages_.clear();
  if (model.system && !model.components.empty())
    this->pages_.push_back(Page::SYSTEM);
  if (model.room.known)
    this->pages_.push_back(Page::ROOM);
  this->system_turns_ = system_turns(model.components);
  this->room_turns_ = model.room.known ? room_turns(model.room, model.components) : std::vector<Turn>{};

  std::string system_sig = model.system ? model.system_name : std::string();
  for (const auto &c : model.components)
    system_sig += "|" + c.key;
  std::string room_sig;
  if (model.room.known) {
    char buf[48];
    snprintf(buf, sizeof(buf), "%.3f,%.3f", model.room.width, model.room.length);
    room_sig = buf;
    for (const auto &p : model.room.placements) {
      snprintf(buf, sizeof(buf), "|%.3f,%.3f,", p.x, p.y);
      room_sig += p.role + buf;
    }
  }
  const bool system_changed = system_sig != this->system_sig_;
  const bool room_changed = room_sig != this->room_sig_;
  this->system_sig_ = system_sig;
  this->room_sig_ = room_sig;

  if (this->pages_.empty()) {
    this->page_ = Page::READINGS;
    this->focus_ = -1;
    this->has_deadline_ = false;
    return;
  }
  const bool listed = std::find(this->pages_.begin(), this->pages_.end(), this->page_) != this->pages_.end();
  if (!listed || previous_page == Page::READINGS) {
    this->page_ = this->pages_.front();  // the first model, or the page went away
    this->begin_(-1, now);
  } else if (system_changed && this->pages_.front() == Page::SYSTEM) {
    this->page_ = Page::SYSTEM;  // another system: from its overview (the Ramka's)
    this->begin_(-1, now);
  } else if (this->page_ == Page::ROOM && room_changed) {
    this->begin_(-1, now);
  } else if (!previous.empty()) {
    const auto &turns = this->turns();
    auto it = std::find_if(turns.begin(), turns.end(), [&](const Turn &t) { return t.key == previous; });
    if (it == turns.end())
      this->begin_(-1, now);
    else
      this->focus_ = (int) (it - turns.begin());
  }
  if (this->held_) {
    this->held_ = false;
    this->hold(now);
  }
}

void Playlist::begin_(int index, uint32_t now) {
  this->focus_ = index;
  const int dwell = index >= 0 ? this->component_s_ : this->overview_s_;
  this->deadline_ = now + (uint32_t) dwell * 1000;
  this->has_deadline_ = !this->pages_.empty() && !this->held_;
}

void Playlist::step_(uint32_t now) {
  auto it = std::find(this->pages_.begin(), this->pages_.end(), this->page_);
  const size_t at = it == this->pages_.end() ? 0 : (size_t) (it - this->pages_.begin()) + 1;
  // One page only: its overview again, then its components.
  this->page_ = this->pages_[at % this->pages_.size()];
  this->begin_(-1, now);
}

void Playlist::extend(uint32_t ms, uint32_t now) {
  if (ms == 0 || !this->has_deadline_)
    return;
  if ((int32_t) (now + ms - this->deadline_) > 0)
    this->deadline_ = now + ms;
}

bool Playlist::tick(uint32_t now) {
  if (this->held_ || !this->has_deadline_ || (int32_t) (now - this->deadline_) < 0)
    return false;
  return this->advance(now);
}

bool Playlist::advance(uint32_t now) {
  if (this->pages_.empty())
    return false;
  this->held_ = false;
  if (this->focus_ + 1 >= (int) this->turns().size())
    this->step_(now);
  else
    this->begin_(this->focus_ + 1, now);
  return true;
}

bool Playlist::hold(uint32_t /*now*/) {
  if (this->held_)
    return false;
  this->held_ = true;
  this->has_deadline_ = false;
  const bool room = std::find(this->pages_.begin(), this->pages_.end(), Page::ROOM) != this->pages_.end();
  const Page target = room ? Page::ROOM : this->page_;
  const bool changed = target != this->page_ || this->focus_ != -1;
  this->page_ = target;
  this->focus_ = -1;
  return changed;
}

void Playlist::release(uint32_t now) {
  if (!this->held_)
    return;
  this->held_ = false;
  if (!this->pages_.empty())
    this->begin_(this->focus_, now);
}

// --- helpers ------------------------------------------------------------------------------------

// Upper case for the eyebrow: ASCII, Latin-1 and Latin Extended-A (German and Polish letters);
// anything else as it is.
std::string upper_utf8(const std::string &text) {
  std::string out;
  out.reserve(text.size());
  for (size_t i = 0; i < text.size();) {
    const unsigned char c = text[i];
    if (c < 0x80) {
      out += (char) ((c >= 'a' && c <= 'z') ? c - 32 : c);
      i++;
      continue;
    }
    if ((c & 0xE0) == 0xC0 && i + 1 < text.size()) {
      uint32_t cp = ((c & 0x1F) << 6) | (text[i + 1] & 0x3F);
      if (cp >= 0xE0 && cp <= 0xFE && cp != 0xF7)
        cp -= 0x20;
      else if (cp == 0xFF)
        cp = 0x178;
      else if (cp >= 0x100 && cp <= 0x17F) {
        // Pairs: upper even, lower odd, except 0x139..0x148 and 0x179..0x17E (upper odd).
        const bool odd_upper = (cp >= 0x139 && cp <= 0x148) || (cp >= 0x179 && cp <= 0x17E);
        const bool lower = odd_upper ? (cp % 2 == 0) : (cp % 2 == 1);
        if (lower && cp != 0x131 && cp != 0x138 && cp != 0x149 && cp != 0x17F)
          cp -= 1;
      }
      out += (char) (0xC0 | (cp >> 6));
      out += (char) (0x80 | (cp & 0x3F));
      i += 2;
      continue;
    }
    out += (char) c;
    i++;
  }
  return out;
}

std::string metres_text(float metres, bool decimal_comma, bool cm_below_1m) {
  if (std::isnan(metres))
    return "–";
  char buf[24];
  if (cm_below_1m && fabsf(metres) < 1.0f) {
    snprintf(buf, sizeof(buf), "%d cm", (int) lroundf(metres * 100.0f));
    return buf;
  }
  snprintf(buf, sizeof(buf), "%.2f m", metres);
  if (decimal_comma) {
    char *dot = strchr(buf, '.');
    if (dot != nullptr)
      *dot = ',';
  }
  return buf;
}

static std::string angle_text(float degrees, bool decimal_comma) {
  float a = fmodf(degrees + 540.0f, 360.0f);  // the Ramka's signedAngle
  if (a < 0)
    a += 360.0f;
  a -= 180.0f;
  char buf[24];
  const float r = roundf(a * 10.0f) / 10.0f;
  if (r == floorf(r))
    snprintf(buf, sizeof(buf), "%.0f°", r);
  else
    snprintf(buf, sizeof(buf), "%.1f°", r);
  std::string out = buf;
  if (decimal_comma) {
    const size_t dot = out.find('.');
    if (dot != std::string::npos)
      out[dot] = ',';
  }
  return out;
}

static std::string replace_all(std::string text, const std::string &from, const std::string &to) {
  for (size_t at = text.find(from); at != std::string::npos; at = text.find(from, at + to.size()))
    text.replace(at, from.size(), to);
  return text;
}

// The Ramka's card.hifisync words (translations/en.json), English fallbacks; a model string of the
// same key wins.
static const char *role_fallback(const std::string &key) {
  static const std::map<std::string, const char *> WORDS = {
      {"speaker_pair", "Pair of speakers"}, {"subwoofer_pair", "Pair of subwoofers"}, {"speakers", "Speakers"},
      {"subwoofers", "Subwoofers"},        {"speaker", "Speaker"},                    {"subwoofer", "Subwoofer"},
      {"amplifier", "Amplifier"},          {"source", "Source"},                      {"dac", "DAC"},
      {"processor", "Processor"},          {"headphone_amp", "Headphone amplifier"},  {"headphones", "Headphones"},
      {"other", "Component"}};
  auto it = WORDS.find(key);
  return it != WORDS.end() ? it->second : "Component";
}

// --- the drawing --------------------------------------------------------------------------------

// Layout of the right half (960x480, the mockups' bar-system/bar-room/bar-plain): the copy column
// from X0, the room's drawing in RoomView's box on the right, the footer under a rule.
// heading-scroll-begin
// Still for HEADING_HOLD_MS, then one line up in HEADING_STEP_MS and still again, until the last
// two lines show; they stay HEADING_END_MS before the turn may end. Between steps the heading
// rests on whole lines.
static constexpr uint32_t HEADING_HOLD_MS = 1500, HEADING_STEP_MS = 450, HEADING_END_MS = 2000;

uint32_t heading_scroll_ms(int lines) {
  if (lines <= 0)
    return 0;
  return HEADING_HOLD_MS + (uint32_t) lines * HEADING_STEP_MS + (uint32_t) (lines - 1) * HEADING_HOLD_MS +
         HEADING_END_MS;
}

int heading_scroll_y(uint32_t t, int lines, int line) {
  if (lines <= 0 || t < HEADING_HOLD_MS)
    return 0;
  t -= HEADING_HOLD_MS;
  const uint32_t period = HEADING_STEP_MS + HEADING_HOLD_MS;
  const uint32_t step = t / period;
  if (step >= (uint32_t) lines)
    return -lines * line;
  const uint32_t in = t % period;
  float f = in >= HEADING_STEP_MS ? 1.0f : (float) in / HEADING_STEP_MS;
  f = f * f * (3 - 2 * f);  // ease in and out
  return -(int) ((step + f) * line + 0.5f);
}

std::string single_spaced(const std::string &text) {
  std::string out;
  out.reserve(text.size());
  for (char c : text) {
    if (c == ' ' && (out.empty() || out.back() == ' '))
      continue;
    out += c;
  }
  if (!out.empty() && out.back() == ' ')
    out.pop_back();
  return out;
}
// heading-scroll-end

static constexpr int X0 = 45;
static constexpr int FULL_W = HALF_W - 2 * X0;  // 870: System without a drawing, and readings
static constexpr int ROOM_COPY_W = RoomView::ROOM_BOX_X - X0 - 25;  // 400
static constexpr int EYEBROW_Y = 56;
static constexpr int HEADING_Y = 86;
static constexpr int FOOTER_Y = 420;
static constexpr int FOOTER_TEXT_Y = 434;
static constexpr int CELL_GAP = 36;
static constexpr int DOT = 10, DOT_GAP = 12, DOTS_CX = 530;

static void set_text(lv_obj_t *label, const std::string &text) {
  const char *now = lv_label_get_text(label);
  if (now == nullptr || strcmp(now, text.c_str()) != 0)
    lv_label_set_text(label, text.c_str());
}

static int text_width(const lv_font_t *font, const std::string &text, int letter_space = 0) {
  lv_point_t size;
  lv_text_get_size(&size, text.c_str(), font, letter_space, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  return size.x;
}

static lv_obj_t *label(lv_obj_t *parent, const lv_font_t *font, uint32_t color) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, font, 0);
  lv_obj_set_style_text_color(l, lv_color_hex(color), 0);
  lv_label_set_long_mode(l, LV_LABEL_LONG_MODE_DOTS);
  lv_obj_set_size(l, 10, lv_font_get_line_height(font));
  lv_label_set_text(l, "");
  lv_obj_set_clickable(l, false);
  return l;
}

static lv_obj_t *box(lv_obj_t *parent, uint32_t color, int x, int y, int w, int h, int radius) {
  lv_obj_t *o = lv_obj_create(parent);
  lv_obj_remove_style_all(o);
  lv_obj_set_pos(o, x, y);
  lv_obj_set_size(o, w, h);
  lv_obj_set_style_radius(o, radius, 0);
  lv_obj_set_style_bg_color(o, lv_color_hex(color), 0);
  lv_obj_set_style_bg_opa(o, LV_OPA_COVER, 0);
  lv_obj_set_clickable(o, false);
  lv_obj_set_scrollable(o, false);
  return o;
}

void RightHalf::build(lv_obj_t *parent, const RightFonts &fonts) {
  this->fonts_ = fonts;
  this->root_ = parent;
  lv_obj_set_style_bg_color(parent, lv_color_hex(H_BG_OUTER), 0);
  lv_obj_set_style_bg_grad_color(parent, lv_color_hex(H_BG_INNER), 0);
  lv_obj_set_style_bg_grad_dir(parent, LV_GRAD_DIR_HOR, 0);
  lv_obj_set_style_bg_opa(parent, LV_OPA_COVER, 0);

  this->room_ = new RoomView();  // NOLINT: lives as long as the screen
  this->room_->build(parent, fonts.label);
  this->drawing_ = new DrawingView();  // NOLINT: lives as long as the screen
  this->drawing_->build(parent);

  this->eyebrow_ = label(parent, fonts.label, H_EYEBROW);
  lv_obj_set_style_text_letter_space(this->eyebrow_, 3, 0);
  lv_obj_set_pos(this->eyebrow_, X0, EYEBROW_Y);
  this->heading_clip_ = lv_obj_create(parent);
  lv_obj_remove_style_all(this->heading_clip_);
  lv_obj_set_scrollable(this->heading_clip_, false);
  lv_obj_set_clickable(this->heading_clip_, false);
  lv_obj_set_pos(this->heading_clip_, X0, HEADING_Y);
  this->heading_ = label(this->heading_clip_, fonts.serif, H_INK);
  this->role_ = label(parent, fonts.role, H_MUTED);
  this->rule_ = box(parent, H_LINE, X0, 0, FULL_W, 1, 0);
  for (size_t i = 0; i < MAX_CELLS; i++) {
    this->cell_label_[i] = label(parent, fonts.label, H_MUTED);
    this->cell_value_[i] = label(parent, fonts.value, H_INK);
  }
  this->footer_rule_ = box(parent, H_LINE, 0, FOOTER_Y, HALF_W, 1, 0);
  this->footer_left_ = label(parent, fonts.label, H_MUTED);
  lv_obj_set_pos(this->footer_left_, X0, FOOTER_TEXT_Y);
  lv_obj_set_width(this->footer_left_, 340);  // clear of the dots
  this->footer_right_ = label(parent, fonts.label, H_MUTED);
  lv_obj_set_style_text_align(this->footer_right_, LV_TEXT_ALIGN_RIGHT, 0);
  lv_obj_set_pos(this->footer_right_, HALF_W - X0 - 120, FOOTER_TEXT_Y);
  lv_obj_set_width(this->footer_right_, 120);
  const int dots_y = FOOTER_TEXT_Y + (lv_font_get_line_height(fonts.label) - DOT) / 2;
  for (size_t i = 0; i < MAX_DOTS; i++) {
    this->dots_[i] = box(parent, H_SCHEMATIC_SOFT, 0, dots_y, DOT, DOT, LV_RADIUS_CIRCLE);
    lv_obj_set_hidden(this->dots_[i], true);
  }
}

std::string RightHalf::str_(const char *key, const char *fallback) const {
  if (this->ctx_.strings != nullptr) {
    auto it = this->ctx_.strings->find(key);
    if (it != this->ctx_.strings->end() && !it->second.empty())
      return it->second;
  }
  return fallback;
}

// The eyebrow, the heading (serif, two lines; a longer one scrolls) and the role; the cells start
// below them.
void RightHalf::copy_(const std::string &eyebrow_text, const std::string &heading_text, const std::string &role,
                      int width) {
  const std::string eyebrow = single_spaced(eyebrow_text), heading = single_spaced(heading_text);
  set_text(this->eyebrow_, eyebrow);
  set_text(this->role_, role);
  const bool role_shown = !role.empty();
  if (heading == this->heading_shown_ && width == this->copy_w_ &&
      lv_obj_is_hidden(this->role_) == !role_shown)
    return;
  this->heading_shown_ = heading;
  this->copy_w_ = width;
  const int line = lv_font_get_line_height(this->fonts_.serif);
  lv_point_t size;
  lv_text_get_size(&size, heading.c_str(), this->fonts_.serif, 0, 0, width, LV_TEXT_FLAG_NONE);
  const int height = std::max(line, std::min((int) size.y, 2 * line));
  lv_anim_delete(this->heading_, nullptr);
  lv_obj_set_size(this->heading_clip_, width, height);
  lv_obj_set_pos(this->heading_, 0, 0);
  this->scroll_lines_ = ((int) size.y - height + line - 1) / line;
  this->scroll_line_h_ = line;
  this->scroll_ms_ = heading_scroll_ms(this->scroll_lines_);
  this->scroll_new_ = this->scroll_ms_ > 0;
  if (this->scroll_lines_ > 0) {
    // The whole text wrapped; the clip box shows two lines of it.
    lv_label_set_long_mode(this->heading_, LV_LABEL_LONG_MODE_WRAP);
    lv_obj_set_size(this->heading_, width, size.y);
    lv_anim_t a;
    lv_anim_init(&a);
    lv_anim_set_var(&a, this->heading_);
    lv_anim_set_user_data(&a, this);
    lv_anim_set_values(&a, 0, (int32_t) (this->scroll_ms_ - HEADING_END_MS));
    lv_anim_set_duration(&a, this->scroll_ms_ - HEADING_END_MS);
    lv_anim_set_path_cb(&a, lv_anim_path_linear);  // the value is the time; the steps are eased
    // Again from the top once the turn would have ended: the held (dimmed) screen keeps one turn.
    lv_anim_set_repeat_count(&a, LV_ANIM_REPEAT_INFINITE);
    lv_anim_set_repeat_delay(&a, HEADING_END_MS + 1000);
    lv_anim_set_custom_exec_cb(&a, [](lv_anim_t *anim, int32_t t) {
      auto *self = (RightHalf *) lv_anim_get_user_data(anim);
      lv_obj_set_y(self->heading_, heading_scroll_y((uint32_t) t, self->scroll_lines_, self->scroll_line_h_));
    });
    lv_anim_start(&a);
  } else {
    lv_label_set_long_mode(this->heading_, LV_LABEL_LONG_MODE_DOTS);
    lv_obj_set_size(this->heading_, width, height);
  }
  set_text(this->heading_, heading);
  lv_obj_set_width(this->eyebrow_, width);
  int y = HEADING_Y + height + 4;
  lv_obj_set_hidden(this->role_, !role_shown);
  if (role_shown) {
    lv_obj_set_pos(this->role_, X0, y);
    lv_obj_set_width(this->role_, width);
    y += lv_font_get_line_height(this->fonts_.role);
  }
  lv_obj_set_pos(this->rule_, X0, y + 14);
  lv_obj_set_width(this->rule_, width);
  this->cells_y_ = y + 14 + 15;
  this->cells_shown_.clear();  // the cells move with the copy
}

// Label over value, side by side, wrapping into a second row while it fits above the footer.
void RightHalf::cells_(const std::vector<std::pair<std::string, std::string>> &cells, int width) {
  std::string sig = std::to_string(width) + "@" + std::to_string(this->cells_y_);
  for (const auto &c : cells)
    sig += "\x1f" + c.first + "\x1e" + c.second;
  if (sig == this->cells_shown_)
    return;
  this->cells_shown_ = sig;
  const int label_h = lv_font_get_line_height(this->fonts_.label);
  const int value_h = lv_font_get_line_height(this->fonts_.value);
  const int row_h = label_h + 2 + value_h + 12;
  int x = X0, y = this->cells_y_;
  size_t shown = 0;
  for (size_t i = 0; i < MAX_CELLS; i++) {
    bool show = i < cells.size();
    if (show) {
      const int w = std::min(width, std::max(text_width(this->fonts_.label, cells[i].first),
                                             text_width(this->fonts_.value, cells[i].second)));
      if (x > X0 && x + w > X0 + width) {
        x = X0;
        y += row_h;
      }
      show = y + label_h + 2 + value_h <= FOOTER_Y - 4;
      if (show) {
        lv_obj_set_pos(this->cell_label_[i], x, y);
        lv_obj_set_width(this->cell_label_[i], w);
        lv_obj_set_pos(this->cell_value_[i], x, y + label_h + 2);
        lv_obj_set_width(this->cell_value_[i], w);
        set_text(this->cell_label_[i], cells[i].first);
        set_text(this->cell_value_[i], cells[i].second);
        x += w + CELL_GAP;
        shown++;
      }
    }
    lv_obj_set_hidden(this->cell_label_[i], !show);
    lv_obj_set_hidden(this->cell_value_[i], !show);
  }
  lv_obj_set_hidden(this->rule_, shown == 0);
}

// "System · 2 of 5", a dot per turn (the overview first, the current one in the accent), the dwell.
void RightHalf::footer_(const std::string &left, int count, int current, const std::string &right) {
  set_text(this->footer_left_, left);
  set_text(this->footer_right_, right);
  if (count > (int) MAX_DOTS || count < 2)
    count = 0;
  if (count != this->dots_count_) {
    this->dots_count_ = count;
    this->dots_current_ = -2;
    const int span = count * DOT + (count - 1) * DOT_GAP;
    for (int i = 0; i < (int) MAX_DOTS; i++) {
      lv_obj_set_hidden(this->dots_[i], i >= count);
      if (i < count)
        lv_obj_set_x(this->dots_[i], DOTS_CX - span / 2 + i * (DOT + DOT_GAP));
    }
  }
  if (current != this->dots_current_) {
    for (int i = 0; i < count; i++) {
      const bool on = i == current;
      const bool was = i == this->dots_current_;
      if (on != was || this->dots_current_ == -2)
        lv_obj_set_style_bg_color(this->dots_[i], lv_color_hex(on ? H_ACCENT : H_SCHEMATIC_SOFT), 0);
    }
    this->dots_current_ = current;
  }
}

void RightHalf::set_drawing_urls(const std::vector<std::string> &urls) {
  if (this->drawing_ != nullptr)
    this->drawing_->set_urls(urls);
}

bool RightHalf::drawing_loop() { return this->drawing_ != nullptr && this->drawing_->loop(); }

void RightHalf::render(const Playlist &playlist, const RightContext &ctx) {
  if (this->root_ == nullptr)
    return;
  this->ctx_ = ctx;
  this->room_->set_visible(ctx.ready && playlist.page() == Page::ROOM);
  if (!ctx.ready || playlist.page() != Page::SYSTEM)
    this->drawing_->want("");
  if (!ctx.ready) {
    this->copy_("", "", "", FULL_W);
    this->cells_({}, FULL_W);
    this->footer_("", 0, 0, "");
    return;
  }
  switch (playlist.page()) {
    case Page::SYSTEM:
      this->render_system_(playlist);
      break;
    case Page::ROOM:
      this->render_room_(playlist);
      break;
    default:
      this->render_readings_();
      break;
  }
}

// The turn's dwell, or the time its scrolling heading needs when that is longer.
static std::string dwell_text(const Playlist &playlist, uint32_t scroll_ms) {
  if (!playlist.rotating())
    return std::string();
  const int s = std::max(playlist.dwell_s(), (int) ((scroll_ms + 999) / 1000));
  return std::to_string(s) + " s";
}

uint32_t RightHalf::take_scroll_ms() {
  const uint32_t ms = this->scroll_new_ ? this->scroll_ms_ : 0;
  this->scroll_new_ = false;
  return ms;
}

static std::string turn_position(const Playlist &playlist, const std::string &of) {
  return std::to_string(playlist.focus() + 1) + " " + of + " " + std::to_string(playlist.turns().size());
}

void RightHalf::render_system_(const Playlist &playlist) {
  const RightModel &m = *this->ctx_.model;
  const std::string system = this->str_("system", "System");
  const int count = (int) playlist.turns().size() + 1;
  const Turn *turn = playlist.focused();
  if (turn == nullptr) {
    this->drawing_->want("");
    this->copy_(upper_utf8(system), m.system_name.empty() ? system : m.system_name, "", FULL_W);
    this->cells_({}, FULL_W);
    this->footer_(system + " · " + this->str_("overview_system", "Whole system"), count, 0, dwell_text(playlist, this->scroll_ms_));
    return;
  }
  // The role (hifisync-context.js show()): a pair or group of speakers, else the role's word; a
  // numbered part when one component has several (two DACs: "DAC · 2").
  const size_t members = turn->members.size();
  std::string key;
  if (members > 1 && pairable(turn->role))
    key = members == 2 ? turn->role + "_pair" : turn->role + "s";
  else
    key = turn->role;
  std::string role = this->str_(("role_" + key).c_str(), role_fallback(key));
  int quantity = 0;
  for (const auto &c : m.components)
    quantity += c.id == turn->component_id ? 1 : 0;
  if (members == 1 && quantity > 1 && !pairable(turn->role))
    role += " · " + std::to_string(m.components[turn->members[0]].index + 1);
  const std::string eyebrow = upper_utf8(m.system_name.empty() ? system : system + " · " + m.system_name);
  // The component's drawing beside the copy (SPEC-063 "Component drawings"), where the Room page
  // has its top view; without one, or when it failed, the copy takes the whole width.
  const std::string url = turn->members.empty() ? std::string() : m.components[turn->members[0]].drawing;
  const int width = this->drawing_->want(url) ? ROOM_COPY_W : FULL_W;
  this->copy_(eyebrow, turn->label.empty() ? role : turn->label, turn->label.empty() ? "" : role, width);
  // The component's live readings, where the home bound entities to it (bars.readings.<id>).
  std::vector<std::pair<std::string, std::string>> cells;
  auto it = this->ctx_.values->readings.find(turn->component_id);
  if (it != this->ctx_.values->readings.end()) {
    for (const auto &r : it->second)
      cells.emplace_back(r.label, r.value.empty() ? "–" : r.value);
  }
  this->cells_(cells, width);
  this->footer_(system + " · " + turn_position(playlist, this->str_("of", "of")), count, playlist.focus() + 1,
                dwell_text(playlist, this->scroll_ms_));
}

void RightHalf::render_room_(const Playlist &playlist) {
  const RightModel &m = *this->ctx_.model;
  const ListenersValues &l = this->ctx_.values->listeners;
  const bool comma = this->ctx_.decimal_comma;
  this->room_->set_room(m.room, *this->ctx_.strings);
  this->room_->set_people(l.people);
  const std::string room = this->str_("room", "Room");
  const int count = (int) playlist.turns().size() + 1;
  const Turn *turn = playlist.focused();
  std::vector<std::pair<std::string, std::string>> cells;
  if (turn == nullptr) {
    // The overview: the listeners (SPEC-063 "Room page": the count, how many sit in the listening
    // spot, each one's distance from it).
    this->room_->set_focus({});
    // "N on the sofa" only while someone is counted, as the Ramka's Room page.
    const std::string heading =
        l.known && l.count >= 1
            ? replace_all(this->str_("listeners_count", "{count} on the sofa"), "{count}", std::to_string(l.count))
            : room;
    this->copy_(upper_utf8(l.known ? room + " · " + this->str_("listeners", "Listeners") : room), heading, "",
                ROOM_COPY_W);
    if (l.known && l.in_spot >= 0)
      cells.emplace_back(this->str_("in_spot", "At the listening spot"), std::to_string(l.in_spot));
    std::string distances;
    for (const auto &p : l.people) {
      if (!std::isnan(p.distance))
        distances += (distances.empty() ? "" : " · ") + metres_text(p.distance, comma, true);
    }
    if (!distances.empty())
      cells.emplace_back(this->str_("from_spot", "From the spot"), distances);
    this->cells_(cells, ROOM_COPY_W);
    this->footer_(room + " · " + this->str_("plan", "Top view"), count, 0, dwell_text(playlist, this->scroll_ms_));
    return;
  }
  // A speaker pair or the subwoofers: the Ramka's measurements, one value per position.
  this->room_->set_focus(turn->members);
  const size_t members = turn->members.size();
  const std::string key = members > 1 ? (members == 2 ? turn->role + "_pair" : turn->role + "s") : turn->role;
  const std::string role = this->str_(("role_" + key).c_str(), role_fallback(key));
  this->copy_(upper_utf8(room), turn->label.empty() ? role : turn->label, turn->label.empty() ? "" : role,
              ROOM_COPY_W);
  const int seat = m.room.listening();
  std::string listener, front, side, angle;
  bool angles = true;
  for (int index : turn->members) {
    const Placement &p = m.room.placements[index];
    const std::string sep = listener.empty() && front.empty() ? "" : " · ";
    if (seat >= 0) {
      const Placement &s = m.room.placements[seat];
      listener += sep + metres_text(hypotf(p.x - s.x, p.y - s.y), comma, false);
    }
    front += sep + metres_text(p.y, comma, false);
    side += sep + metres_text(std::min(p.x, m.room.width - p.x), comma, false);
    if (std::isnan(p.rotation))
      angles = false;
    else
      angle += sep + angle_text(p.rotation, comma);
  }
  if (seat >= 0)
    cells.emplace_back(this->str_("listener", "To listening position"), listener);
  cells.emplace_back(this->str_("front_wall", "To front wall"), front);
  cells.emplace_back(this->str_("side_wall", "To nearest side wall"), side);
  if (angles)
    cells.emplace_back(this->str_("angle", "Toe-in"), angle);
  this->cells_(cells, ROOM_COPY_W);
  this->footer_(room + " · " + turn_position(playlist, this->str_("of", "of")), count, playlist.focus() + 1,
                dwell_text(playlist, this->scroll_ms_));
}

// "HA only" (no HiFiSync system): the player's own readings, large (mockup bar-plain), then the
// readings the home bound to components.
void RightHalf::render_readings_() {
  const PlayerValues &p = *this->ctx_.player;
  std::vector<std::pair<std::string, std::string>> cells;
  if (!p.source.empty())
    cells.emplace_back(this->str_("input", "Input"), p.source);
  std::string signal;
  for (const auto &d : p.details)
    signal += (signal.empty() ? "" : " / ") + detail_text(d);
  if (!signal.empty())
    cells.emplace_back(this->str_("signal", "Signal"), signal);
  if (!p.quality.empty())
    cells.emplace_back(this->str_("quality", "Quality"), quality_text(p.quality, *this->ctx_.strings));
  if (p.volume >= 0)
    cells.emplace_back(this->str_("volume", "Volume"), std::to_string(p.volume));
  for (const auto &group : this->ctx_.values->readings) {
    for (const auto &r : group.second)
      cells.emplace_back(r.label, r.value.empty() ? "–" : r.value);
  }
  this->copy_(upper_utf8(this->str_("player", "Player")), this->str_("readings", "Readings"), "", FULL_W);
  this->cells_(cells, FULL_W);
  this->footer_("", 0, 0, "");
}

}  // namespace esphome::bar_ui
