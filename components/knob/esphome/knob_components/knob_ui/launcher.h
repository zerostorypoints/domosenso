#pragma once

#include <string>
#include <vector>

#include <lvgl.h>

#include "ring_layout.h"

namespace esphome::knob_ui {

// One entry of the launcher's ring: an app's icon and its full name; the app's state is the
// icon's brightness (iteration 2: no state text, the owner saw "Shortc… 1" and "♪ The…" cut;
// iteration 3: white or dimmed grey, the app's colour only on the highlighted entry).
struct LauncherEntry {
  std::string icon;     // the glyph, UTF-8 (icons.h)
  std::string name;     // never cut: the entry is as wide as its name
  uint32_t color;       // the app's colour (palette.h): the highlight's edge and icon
  uint32_t icon_color;  // the icon when not highlighted: white, or dimmed grey while its app is idle (off, not playing)
  bool cut{false};      // a screen's label (the owner names it): cut with "…" where the ring has no room (ring_layout.h)
};

// One row of the centre's preview: one line, cut with "…" where the ring leaves less room.
struct CentreRow {
  std::string text;
  bool big{false};  // the medium font (the preview's headline), else the small one
  uint32_t color;
};

// The launcher (the sofa remote): the apps on a ring, the first at 12 o'clock and the rest
// clockwise, spread evenly (on a full ring, touching neighbours moved apart: ring_layout.h); the centre previews the highlighted app (iteration 2 change: turning
// moves the highlight and the preview). The owner (KnobUI) keeps the highlight (a turn moves it
// entry by entry, wrapping), what each entry stands for, writes the preview and acts on a tap.
class Launcher {
 public:
  // Five apps and up to three Screen apps (SPEC-059 amendment 26).
  static constexpr size_t MAX_ENTRIES = 8;
  // Kept free at the top edge for the owner's battery mark (ring_layout.h): no entry's box comes
  // into it.
  static constexpr int TOP_RESERVE_Y1 = ring::TOP_RESERVE_Y1;
  static constexpr size_t PREVIEW_ROWS = 4;
  static constexpr size_t CENTRE_ROWS = PREVIEW_ROWS + 1;  // and the alert

  // Draws into `cont`, a full-screen container the owner created. The entries and the centre are
  // tappable on their own: `cb` gets their taps, holds and swipes with `user`.
  void build(lv_obj_t *cont, const lv_font_t *icons, const lv_font_t *small, const lv_font_t *medium,
             lv_event_cb_t cb, void *user);
  void set_entries(std::vector<LauncherEntry> entries);
  void set_pick(int pick);
  int pick() const { return this->pick_; }
  size_t size() const { return this->entries_.size(); }
  // The preview (at most PREVIEW_ROWS, the most important first: rows that find no room are left
  // out from the end). `message` instead (no area): the rows are hidden. `alert` ("Offline", in
  // red) goes under the rows, or under the message, and is never left out.
  void set_centre(std::vector<CentreRow> rows, const std::string &message, const std::string &alert);
  void render();
  // The entry `obj` is (-1: none); the centre.
  int entry_of(const lv_obj_t *obj) const;
  lv_obj_t *centre() const { return this->centre_; }

 protected:
  struct Rect {
    int x1, y1, x2, y2;
  };
  void layout_centre_();
  bool place_rows_(const int *w, const int *h, size_t n, int min_w, int *top) const;
  int free_width_(int y, int h) const;

  const lv_font_t *small_{nullptr}, *medium_{nullptr};
  std::vector<LauncherEntry> entries_;
  int pick_{0};
  // The boxes the entries take on the screen (centre-relative), for the centre's layout.
  Rect rects_[MAX_ENTRIES]{};
  size_t rect_count_{0};
  std::vector<CentreRow> rows_text_;
  std::string message_text_, alert_text_;
  std::string laid_out_;  // what the centre was laid out for: it is laid out again only on a change
  lv_obj_t *boxes_[MAX_ENTRIES]{}, *icons_[MAX_ENTRIES]{}, *names_[MAX_ENTRIES]{};
  lv_obj_t *centre_{nullptr}, *rows_[CENTRE_ROWS]{}, *message_{nullptr};
};

}  // namespace esphome::knob_ui
