#pragma once

// The launcher ring's geometry, without LVGL: where each entry's box goes. A host test
// (tests/test_knob_ring.py) compiles this header and lays out the longest app names of every
// language on rings of up to 8 entries.

#include <cmath>
#include <cstddef>
#include <vector>

namespace esphome::knob_ui::ring {

// An entry is its icon over its full name in a box as wide as the name (BOX_PAD around it, at
// least BOX_MIN_W, at most BOX_MAX_W), BOX_H high. Each entry sits on its own spoke as far out as
// its box allows: the largest distance <= RING_R at which every corner stays within RIM_R of the
// centre (the screen is round, 180 px; the thin rim at 175). Far-out entries leave the centre free.
static constexpr int RING_R = 126;
static constexpr int RIM_R = 172;
static constexpr int BOX_H = 60;
static constexpr int BOX_PAD = 12;     // 6 px either side of the name, 2 of them the highlight's edge
static constexpr int BOX_MIN_W = 72;   // a finger's width, also for "Light"
static constexpr int BOX_MAX_W = 160;  // a name longer than any translation: cut beyond this
// Where the ring has no room for every name (several Screen apps, SPEC-059 amendment 26), the
// screens' boxes narrow step by step (their labels cut with "…") until it fits: SCREEN_BOX_STEPS,
// the last one always fits (tests/test_knob_ring.py). App names are never cut.
static constexpr int SCREEN_BOX_STEPS[] = {BOX_MAX_W, 140, 120, 100};
// Kept free at the top edge for the owner's battery mark (centre-relative, the mark's 24 px line
// from y -176): no entry's box comes into it, nor within MARGIN of it.
static constexpr int TOP_RESERVE_W = 88, TOP_RESERVE_Y1 = -176, TOP_RESERVE_Y2 = -152;
static constexpr int MARGIN = 4;
// Two boxes closer than this count as touching: the solver moves them apart.
static constexpr int GAP = 2;
static constexpr float PI = 3.14159265358979f;

struct Box {
  int x1, y1, x2, y2;
};

// The box width for a name `name_w` px wide, at most `max_w`.
inline int box_width(int name_w, int max_w = BOX_MAX_W) {
  const int w = name_w + BOX_PAD;
  return w < BOX_MIN_W ? BOX_MIN_W : w > max_w ? max_w : w;
}

// The largest distance (<= RING_R) at which a w x h box on the spoke at `angle` keeps its far
// corners inside RIM_R and stays MARGIN clear of the battery mark's place at the top (the 12
// o'clock entry sits ~8 px lower for it).
inline int radius_for(float angle, int w, int h) {
  for (int r = RING_R; r > 0; r--) {
    const float cx = r * cosf(angle), cy = r * sinf(angle);
    const float x = fabsf(cx) + w / 2.0f, y = fabsf(cy) + h / 2.0f;
    if (x * x + y * y > (float) (RIM_R * RIM_R))
      continue;
    const bool reserve = cx - w / 2.0f < TOP_RESERVE_W / 2.0f + MARGIN && cx + w / 2.0f > -TOP_RESERVE_W / 2.0f - MARGIN &&
                         cy - h / 2.0f < TOP_RESERVE_Y2 + MARGIN;
    if (!reserve)
      return r;
  }
  return 0;
}

// The box of a w px wide entry on the spoke at `angle`, centre-relative.
inline Box box_at(float angle, int w) {
  const int r = radius_for(angle, w, BOX_H);
  const int x = (int) lroundf(r * cosf(angle)), y = (int) lroundf(r * sinf(angle));
  return Box{x - w / 2, y - BOX_H / 2, x + w - w / 2, y + BOX_H - BOX_H / 2};
}

inline bool touch(const Box &a, const Box &b) {
  const int dx = (a.x2 < b.x2 ? a.x2 : b.x2) - (a.x1 > b.x1 ? a.x1 : b.x1);
  const int dy = (a.y2 < b.y2 ? a.y2 : b.y2) - (a.y1 > b.y1 ? a.y1 : b.y1);
  return dx > -GAP && dy > -GAP;
}

// Whether no two of the boxes touch (any two: a wide box can reach past its neighbour).
inline bool apart(const std::vector<Box> &boxes) {
  for (size_t i = 0; i < boxes.size(); i++)
    for (size_t j = i + 1; j < boxes.size(); j++)
      if (touch(boxes[i], boxes[j]))
        return false;
  return true;
}

// The spokes for boxes of widths `w`, clockwise from 12 o'clock: evenly spread, then (wide names
// near the top, a full ring) neighbours that touch are moved apart a step at a time, the first
// entry staying at 12 o'clock, until no two boxes touch (true) or ITERATIONS passes (false: the
// last spokes). A ring where nothing touches keeps its even spread.
inline bool angles(const std::vector<int> &w, std::vector<float> &a) {
  static constexpr int ITERATIONS = 400;
  static constexpr float STEP = 0.01f;       // radians a touching pair moves apart per pass
  static constexpr float MIN_APART = 0.05f;  // radians: the order never changes
  const size_t n = w.size();
  a.assign(n, 0.0f);
  for (size_t i = 0; i < n; i++)
    a[i] = -PI / 2 + 2 * PI * i / n;
  std::vector<Box> boxes(n);
  for (int pass = 0; pass < ITERATIONS; pass++) {
    for (size_t i = 0; i < n; i++)
      boxes[i] = box_at(a[i], w[i]);
    if (apart(boxes))
      return true;
    const size_t pairs = n > 2 ? n : n == 2 ? 1 : 0;  // each neighbour pair once, the last with the first
    for (size_t i = 0; i < pairs; i++) {
      const size_t j = (i + 1) % n;
      if (!touch(boxes[i], boxes[j]))
        continue;
      if (j == 0) {
        a[i] -= STEP;
      } else if (i == 0) {
        a[j] += STEP;
      } else {
        a[i] -= STEP / 2;
        a[j] += STEP / 2;
      }
    }
    for (size_t i = 1; i < n; i++) {
      const float lo = a[i - 1] + MIN_APART, hi = -PI / 2 + 2 * PI - MIN_APART * (n - i);
      a[i] = a[i] < lo ? lo : a[i] > hi ? hi : a[i];
    }
  }
  return false;
}

// The ring for names `name_w` px wide (`cut`: a screen's label, which may narrow): each box's width
// and spoke. The screens' boxes take the widest of SCREEN_BOX_STEPS at which the ring fits.
struct Layout {
  std::vector<int> widths;
  std::vector<float> angles;
};
inline Layout layout(const std::vector<int> &name_w, const std::vector<bool> &cut) {
  Layout out;
  for (int max_w : SCREEN_BOX_STEPS) {
    out.widths.resize(name_w.size());
    for (size_t i = 0; i < name_w.size(); i++)
      out.widths[i] = box_width(name_w[i], cut[i] ? max_w : BOX_MAX_W);
    if (angles(out.widths, out.angles))
      break;
  }
  return out;
}

}  // namespace esphome::knob_ui::ring
