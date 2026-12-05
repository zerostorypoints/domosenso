#include "launcher.h"

#include <algorithm>
#include <cmath>
#include <cstring>

#include "esphome/core/log.h"

#include "palette.h"

namespace esphome::knob_ui {

static const char *const TAG = "knob.launcher";

// The ring: an entry is its icon over its full name in a box as wide as the name (BOX_PAD around
// it, at least BOX_MIN_W), BOX_H high. Each entry sits on its own spoke as far out as its box
// allows: the largest distance <= RING_R at which every corner stays within RIM_R of the centre
// (the screen is round, 180 px; the thin rim at 175). Far-out entries leave the centre free.
static constexpr int RING_R = 126;
static constexpr int RIM_R = 172;
static constexpr int BOX_H = 60;
static constexpr int BOX_PAD = 12;    // 6 px either side of the name, 2 of them the highlight's edge
static constexpr int BOX_MIN_W = 72;  // a finger's width, also for "Light"
static constexpr int BOX_MAX_W = 160;  // a name longer than any translation: cut beyond this
static constexpr int ICON_Y = -12;    // the 32 px icon over the 24 px name, 2 px inside the box
static constexpr int NAME_Y = 16;

// The centre: the preview's rows stacked top-down, each one line centred on the vertical axis,
// kept CENTRE_MARGIN clear of every entry's box and inside TEXT_R. A row is as wide as its text,
// at most CENTRE_MAX_W and what the ring leaves at its height ("…" beyond); where the ring leaves
// it less than it needs, it moves down (between two side entries the rows may skip to below
// them). The stack that is most compact and closest to the middle wins. What a row needs, in the
// order tried: its whole text (all rows); min(text, ROW_MIN_W), leaving rows out from the end;
// min(text, ROW_MIN_W_TIGHT), the same; that again with every row in the small font.
static constexpr int CENTRE_MARGIN = 4;
static constexpr int TEXT_R = 170;
static constexpr int CENTRE_MAX_W = 230;
static constexpr int ROW_MIN_W = 120;
static constexpr int ROW_MIN_W_TIGHT = 80;
static constexpr int ROW_GAP = 4;
// The message without an area (up to three lines) and its alert.
static constexpr int MESSAGE_W = 152;
static constexpr int CENTRE_D = 160;

static int text_width(const lv_font_t *font, const std::string &text) {
  if (text.empty())
    return 0;
  lv_point_t size;
  lv_text_get_size(&size, text.c_str(), font, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  return size.x;
}

// The largest distance (<= RING_R) at which a w x h box on the spoke at `angle` keeps its far
// corners inside RIM_R and stays CENTRE_MARGIN clear of the battery mark's place at the top (the
// 12 o'clock entry sits ~8 px lower for it).
static int radius_for(float angle, int w, int h) {
  for (int r = RING_R; r > 0; r--) {
    const float cx = r * cosf(angle), cy = r * sinf(angle);
    const float x = fabsf(cx) + w / 2.0f, y = fabsf(cy) + h / 2.0f;
    if (x * x + y * y > (float) (RIM_R * RIM_R))
      continue;
    const bool reserve = cx - w / 2.0f < Launcher::TOP_RESERVE_W / 2.0f + CENTRE_MARGIN &&
                         cx + w / 2.0f > -Launcher::TOP_RESERVE_W / 2.0f - CENTRE_MARGIN &&
                         cy - h / 2.0f < Launcher::TOP_RESERVE_Y2 + CENTRE_MARGIN;
    if (!reserve)
      return r;
  }
  return 0;
}

static void l_text(lv_obj_t *label, const std::string &text) {
  const char *now = lv_label_get_text(label);
  if (now == nullptr || strcmp(now, text.c_str()) != 0)
    lv_label_set_text(label, text.c_str());
}

static void l_show(lv_obj_t *obj, bool visible) {
  if (visible)
    lv_obj_remove_flag(obj, LV_OBJ_FLAG_HIDDEN);
  else
    lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
}

// A centred label, sized to its text.
static lv_obj_t *l_label(lv_obj_t *parent, const lv_font_t *font, uint32_t color, int y) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, font, 0);
  lv_obj_set_style_text_color(l, lv_color_hex(color), 0);
  lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
  lv_label_set_text(l, "");
  lv_obj_align(l, LV_ALIGN_CENTER, 0, y);
  return l;
}

// Tappable on its own: a tap, a hold and a swipe go to the owner's callback, not to the container.
static void l_tappable(lv_obj_t *obj, lv_event_cb_t cb, void *user) {
  lv_obj_add_flag(obj, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(obj, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_remove_flag(obj, LV_OBJ_FLAG_GESTURE_BUBBLE);
  lv_obj_add_event_cb(obj, cb, LV_EVENT_SHORT_CLICKED, user);
  lv_obj_add_event_cb(obj, cb, LV_EVENT_GESTURE, user);
  lv_obj_add_event_cb(obj, cb, LV_EVENT_PRESSED, user);  // the owner tells a tap from a slow swipe
  lv_obj_add_event_cb(obj, cb, LV_EVENT_RELEASED, user);
  lv_obj_add_event_cb(obj, cb, LV_EVENT_LONG_PRESSED, user);
}

void Launcher::build(lv_obj_t *cont, const lv_font_t *icons, const lv_font_t *small, const lv_font_t *medium,
                     lv_event_cb_t cb, void *user) {
  this->small_ = small;
  this->medium_ = medium;
  // The centre first: the entries lie over it and take their own taps. Its labels are the
  // container's (not the centre's), so a row placed beside an entry is not clipped.
  this->centre_ = lv_obj_create(cont);
  lv_obj_remove_style_all(this->centre_);
  lv_obj_set_style_radius(this->centre_, 24, 0);
  l_tappable(this->centre_, cb, user);
  for (size_t i = 0; i < CENTRE_ROWS; i++) {
    this->rows_[i] = l_label(cont, small, C_MUTED, 0);
    lv_label_set_long_mode(this->rows_[i], LV_LABEL_LONG_MODE_DOTS);
  }
  this->message_ = l_label(cont, small, C_MUTED, 0);
  lv_obj_set_width(this->message_, MESSAGE_W);
  lv_label_set_long_mode(this->message_, LV_LABEL_LONG_MODE_WRAP);

  for (size_t i = 0; i < MAX_ENTRIES; i++) {
    lv_obj_t *b = lv_obj_create(cont);
    lv_obj_remove_style_all(b);
    lv_obj_set_size(b, BOX_MIN_W, BOX_H);
    lv_obj_set_style_radius(b, 18, 0);
    lv_obj_set_style_bg_color(b, lv_color_hex(C_CHIP), 0);
    lv_obj_set_style_border_width(b, 2, 0);
    l_tappable(b, cb, user);
    this->boxes_[i] = b;
    this->icons_[i] = l_label(b, icons, C_TEXT, ICON_Y);
    this->names_[i] = l_label(b, small, C_MUTED, NAME_Y);
  }
}

void Launcher::set_entries(std::vector<LauncherEntry> entries) {
  if (entries.size() > MAX_ENTRIES)
    entries.resize(MAX_ENTRIES);
  this->entries_ = std::move(entries);
  this->set_pick(this->pick_);
}

void Launcher::set_pick(int pick) {
  const int n = this->entries_.size();
  this->pick_ = n > 0 ? std::max(0, std::min(n - 1, pick)) : 0;
}

void Launcher::set_centre(std::vector<CentreRow> rows, const std::string &message, const std::string &alert) {
  if (rows.size() > PREVIEW_ROWS)
    rows.resize(PREVIEW_ROWS);
  this->rows_text_ = std::move(rows);
  this->message_text_ = message;
  this->alert_text_ = alert;
}

void Launcher::render() {
  const size_t n = this->entries_.size();
  this->rect_count_ = 0;
  for (size_t i = 0; i < MAX_ENTRIES; i++) {
    lv_obj_t *b = this->boxes_[i];
    if (i >= n) {
      l_show(b, false);
      continue;
    }
    l_show(b, true);
    const LauncherEntry &e = this->entries_[i];
    const int name_w = text_width(this->small_, e.name);
    const int w = std::max(BOX_MIN_W, std::min(BOX_MAX_W, name_w + BOX_PAD));
    lv_obj_set_width(b, w);
    if (name_w + BOX_PAD > BOX_MAX_W) {
      lv_obj_set_size(this->names_[i], BOX_MAX_W - BOX_PAD, lv_font_get_line_height(this->small_));
      lv_label_set_long_mode(this->names_[i], LV_LABEL_LONG_MODE_DOTS);
    } else {
      lv_obj_set_size(this->names_[i], LV_SIZE_CONTENT, LV_SIZE_CONTENT);
      lv_label_set_long_mode(this->names_[i], LV_LABEL_LONG_MODE_WRAP);
    }
    // Clockwise from 12 o'clock, as the knob turns.
    const float angle = -static_cast<float>(M_PI) / 2 + 2 * static_cast<float>(M_PI) * i / n;
    const int r = radius_for(angle, w, BOX_H);
    const int x = (int) lroundf(r * cosf(angle)), y = (int) lroundf(r * sinf(angle));
    lv_obj_align(b, LV_ALIGN_CENTER, x, y);
    this->rects_[this->rect_count_++] = Rect{x - w / 2, y - BOX_H / 2, x + w - w / 2, y + BOX_H - BOX_H / 2};
    const bool hi = (int) i == this->pick_;
    // The highlight: a chip edged in the app's colour, the name in the text colour.
    lv_obj_set_style_bg_opa(b, hi ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_color(b, lv_color_hex(e.color), 0);
    lv_obj_set_style_border_opa(b, hi ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
    l_text(this->icons_[i], e.icon);
    // A calm ring: only the highlighted entry's icon takes its app's colour.
    lv_obj_set_style_text_color(this->icons_[i], lv_color_hex(hi ? e.color : e.icon_color), 0);
    l_text(this->names_[i], e.name);
    lv_obj_align(this->names_[i], LV_ALIGN_CENTER, 0, NAME_Y);
    lv_obj_set_style_text_color(this->names_[i], lv_color_hex(hi ? C_TEXT : C_MUTED), 0);
  }
  this->layout_centre_();
}

// The widest row centred on the vertical axis that fits between y and y + h: inside TEXT_R and
// CENTRE_MARGIN clear of every entry; 0 where an entry crosses the axis.
int Launcher::free_width_(int y, int h) const {
  const int cy = std::max(abs(y), abs(y + h));
  if (cy >= TEXT_R)
    return 0;
  int w = (int) (2 * sqrtf((float) (TEXT_R * TEXT_R - cy * cy)));
  for (size_t i = 0; i < this->rect_count_; i++) {
    const Rect &b = this->rects_[i];
    if (y >= b.y2 + CENTRE_MARGIN || y + h <= b.y1 - CENTRE_MARGIN)
      continue;
    if (b.x1 - CENTRE_MARGIN < 0 && b.x2 + CENTRE_MARGIN > 0)
      return 0;
    w = std::min(w, b.x1 > 0 ? 2 * (b.x1 - CENTRE_MARGIN) : -2 * (b.x2 + CENTRE_MARGIN));
  }
  return std::max(0, w);
}

// Places `n` rows top-down (`top` gets each row's top, centre-relative): the first at a start
// from high up to the middle, each next one ROW_GAP under the one before or, where the ring leaves
// it less than min(its width, min_w), further down. False: no start fits them all.
bool Launcher::place_rows_(const int *w, const int *h, size_t n, int min_w, int *top) const {
  int natural = 0;
  for (size_t i = 0; i < n; i++)
    natural += h[i] + (i > 0 ? ROW_GAP : 0);
  int best_score = -1;
  int tops[CENTRE_ROWS];
  // Starts down to 60 below the middle: with five entries the room can lie under the side ones.
  for (int start = -150; start <= 60; start += 2) {
    if (this->free_width_(start, h[0]) < std::min(w[0], min_w))
      continue;  // a later start places the first row where a scan from here would
    tops[0] = start;
    int y = start + h[0] + ROW_GAP;
    bool ok = true;
    for (size_t i = 1; i < n && ok; i++) {
      while (y + h[i] <= TEXT_R && this->free_width_(y, h[i]) < std::min(w[i], min_w))
        y += 2;
      ok = y + h[i] <= TEXT_R;
      tops[i] = y;
      y += h[i] + ROW_GAP;
    }
    if (!ok)
      continue;
    const int bottom = tops[n - 1] + h[n - 1];
    // Off the middle by a pixel costs 1, a pixel of spread between the rows 2.
    const int score = abs((start + bottom) / 2) + 2 * (bottom - start - natural);
    if (best_score < 0 || score < best_score) {
      best_score = score;
      std::copy(tops, tops + n, top);
    }
  }
  return best_score >= 0;
}

void Launcher::layout_centre_() {
  std::string key = this->message_text_ + "\x1f" + this->alert_text_;
  for (const auto &r : this->rows_text_)
    key += "\x1f" + r.text + (r.big ? "+" : "-") + std::to_string(r.color);
  for (size_t i = 0; i < this->rect_count_; i++) {
    const Rect &b = this->rects_[i];
    key += "\x1f" + std::to_string(b.x1) + "," + std::to_string(b.y1) + "," + std::to_string(b.x2) + "," +
           std::to_string(b.y2);
  }
  if (key == this->laid_out_)
    return;
  this->laid_out_ = key;

  // The rows to place: the preview's, then the alert (red).
  std::vector<CentreRow> rows;
  const bool text = this->message_text_.empty();
  if (text)
    rows = this->rows_text_;
  rows.erase(std::remove_if(rows.begin(), rows.end(), [](const CentreRow &r) { return r.text.empty(); }), rows.end());
  l_show(this->message_, !text);
  l_text(this->message_, this->message_text_);
  const bool alert = !this->alert_text_.empty();
  if (!text) {
    lv_obj_set_size(this->centre_, CENTRE_D, CENTRE_D);
    lv_obj_align(this->centre_, LV_ALIGN_CENTER, 0, 0);
    lv_obj_align(this->message_, LV_ALIGN_CENTER, 0, 0);
    for (size_t i = 0; i < CENTRE_ROWS; i++)
      l_show(this->rows_[i], alert && i == 0);
    if (alert) {
      // Under the message's (up to three) lines.
      lv_obj_set_style_text_font(this->rows_[0], this->small_, 0);
      lv_obj_set_style_text_color(this->rows_[0], lv_color_hex(C_OFFLINE), 0);
      lv_obj_set_size(this->rows_[0], MESSAGE_W, lv_font_get_line_height(this->small_));
      l_text(this->rows_[0], this->alert_text_);
      lv_obj_align(this->rows_[0], LV_ALIGN_CENTER, 0, 60);
    }
    return;
  }
  // Fewer preview rows until they fit, from the end; the alert always comes last.
  int w[CENTRE_ROWS], h[CENTRE_ROWS], top[CENTRE_ROWS];
  size_t n = 0;
  bool placed = false;
  const size_t all = std::min(rows.size(), PREVIEW_ROWS);
  struct Pass {
    int min_w;  // 0: the whole text
    bool small;
    size_t fewest;  // preview rows kept at least
  };
  const Pass passes[] = {{0, false, all}, {ROW_MIN_W, false, 1}, {ROW_MIN_W_TIGHT, false, 1}, {ROW_MIN_W_TIGHT, true, 0}};
  for (const Pass &pass : passes) {
    for (size_t k = all + 1; k-- > std::min(pass.fewest, all) && !placed;) {
      std::vector<CentreRow> tried(rows.begin(), rows.begin() + k);
      if (alert)
        tried.push_back(CentreRow{this->alert_text_, false, C_OFFLINE});
      n = tried.size();
      for (size_t i = 0; i < n; i++) {
        if (pass.small)
          tried[i].big = false;
        const lv_font_t *font = tried[i].big ? this->medium_ : this->small_;
        w[i] = std::min(CENTRE_MAX_W, text_width(font, tried[i].text));
        h[i] = lv_font_get_line_height(font);
      }
      placed = n == 0 || this->place_rows_(w, h, n, pass.min_w > 0 ? pass.min_w : CENTRE_MAX_W, top);
      if (placed)
        rows = std::move(tried);
    }
    if (placed)
      break;
  }
  if (!placed) {
    ESP_LOGW(TAG, "the centre has no room between %u entries", (unsigned) this->rect_count_);
    n = 0;
  }

  int x1 = 0, x2 = 0;
  for (size_t i = 0; i < CENTRE_ROWS; i++) {
    lv_obj_t *l = this->rows_[i];
    l_show(l, i < n);
    if (i >= n)
      continue;
    const int width = std::max(1, std::min(w[i], this->free_width_(top[i], h[i])));
    lv_obj_set_style_text_font(l, rows[i].big ? this->medium_ : this->small_, 0);
    lv_obj_set_style_text_color(l, lv_color_hex(rows[i].color), 0);
    // One pixel more than the text: DOTS must not cut a text that just fits.
    lv_obj_set_size(l, width + (width == w[i] ? 1 : 0), h[i]);
    l_text(l, rows[i].text);
    lv_obj_align(l, LV_ALIGN_TOP_MID, 0, 180 + top[i]);
    x1 = std::min(x1, -width / 2);
    x2 = std::max(x2, width - width / 2);
  }
  // The centre's tap area: the rows' box, a little larger (the entries over it take their own).
  if (n > 0) {
    const int y1 = top[0], y2 = top[n - 1] + h[n - 1];
    lv_obj_set_size(this->centre_, std::max(120, x2 - x1 + 24), y2 - y1 + 20);
    lv_obj_align(this->centre_, LV_ALIGN_TOP_MID, 0, 180 + y1 - 10);
  } else {
    lv_obj_set_size(this->centre_, 120, 80);
    lv_obj_align(this->centre_, LV_ALIGN_CENTER, 0, 0);
  }
}

int Launcher::entry_of(const lv_obj_t *obj) const {
  for (size_t i = 0; i < this->entries_.size() && i < MAX_ENTRIES; i++)
    if (obj == this->boxes_[i])
      return i;
  return -1;
}

}  // namespace esphome::knob_ui
