// Host tests of knob_logic.h: prints "ok <name>" per passing test, "FAIL <name>: <why>" otherwise.
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "knob_logic.h"

using namespace media_knob;

static int failures = 0;
static int tests = 0;

#define RUN(test) \
  do {            \
    tests++;      \
    test();       \
  } while (0)

static bool is(const Out &o, Action a, float level = -1.0f) {
  if (o.action != a) return false;
  return level < 0.0f || std::fabs(o.level - level) < 0.001f;
}

#define CHECK(name, cond)                                  \
  do {                                                     \
    if (!(cond)) { std::printf("FAIL %s: %s\n", name, #cond); failures++; } \
  } while (0)

static void turn_without_sync_sends_nothing() {
  KnobLogic k;
  CHECK(__func__, is(k.on_usage(0xE9, 0), Action::NONE));
  CHECK(__func__, is(k.loop(300), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void first_turn_sends_at_once() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  CHECK(__func__, is(k.on_usage(0xE9, 2000), Action::VOLUME, 0.31f));
  std::printf("ok %s\n", __func__);
}

static void throttle_trailing() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xE9, 2000);
  CHECK(__func__, is(k.on_usage(0xE9, 2050), Action::NONE));
  CHECK(__func__, is(k.on_usage(0xE9, 2100), Action::NONE));
  CHECK(__func__, is(k.on_usage(0xE9, 2150), Action::NONE));
  CHECK(__func__, is(k.loop(2199), Action::NONE));
  CHECK(__func__, is(k.loop(2200), Action::VOLUME, 0.34f));
  CHECK(__func__, is(k.loop(2400), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void interval_setting() {
  KnobLogic k;
  k.set_interval(100);
  k.sync(0.30f, true, 0);
  CHECK(__func__, is(k.on_usage(0xE9, 2000), Action::VOLUME, 0.31f));
  CHECK(__func__, is(k.on_usage(0xE9, 2050), Action::NONE));
  CHECK(__func__, is(k.loop(2099), Action::NONE));
  CHECK(__func__, is(k.loop(2100), Action::VOLUME, 0.32f));
  CHECK(__func__, is(k.on_usage(0xE9, 2200), Action::VOLUME, 0.33f));
  // Out of range: clamped to 50..1000 ms.
  KnobLogic lo;
  lo.set_interval(5);
  lo.sync(0.30f, true, 0);
  lo.on_usage(0xE9, 2000);
  CHECK(__func__, is(lo.on_usage(0xE9, 2020), Action::NONE));
  CHECK(__func__, is(lo.loop(2050), Action::VOLUME, 0.32f));
  std::printf("ok %s\n", __func__);
}

static void release_reports_ignored() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xE9, 2000);
  CHECK(__func__, is(k.on_usage(0x0000, 2010), Action::NONE));
  CHECK(__func__, is(k.loop(2300), Action::NONE));
  CHECK(__func__, is(k.on_usage(0xE9, 2400), Action::VOLUME, 0.32f));
  std::printf("ok %s\n", __func__);
}

static void volume_clamped() {
  // At the end of the range a detent that changes nothing sends nothing and leaves nothing pending.
  KnobLogic k;
  k.sync(0.99f, true, 0);
  int sends = 0;
  Out last{Action::NONE, 0};
  for (int i = 0; i < 5; i++) {
    Out o = k.on_usage(0xE9, 2000 + 300 * i);
    if (o.action != Action::NONE) { last = o; sends++; }
  }
  CHECK(__func__, sends == 1);
  CHECK(__func__, is(last, Action::VOLUME, 1.00f));
  CHECK(__func__, is(k.loop(4000), Action::NONE));
  KnobLogic d;
  d.set_step(5);
  d.sync(0.01f, true, 0);
  CHECK(__func__, is(d.on_usage(0xEA, 2000), Action::VOLUME, 0.00f));
  CHECK(__func__, is(d.on_usage(0xEA, 2050), Action::NONE));
  CHECK(__func__, is(d.loop(2300), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void clamp_keeps_earlier_pending() {
  // A detent at the end after one still waiting for the throttle: that one still goes out.
  KnobLogic k;
  k.sync(0.98f, true, 0);
  CHECK(__func__, is(k.on_usage(0xE9, 2000), Action::VOLUME, 0.99f));
  CHECK(__func__, is(k.on_usage(0xE9, 2050), Action::NONE));
  CHECK(__func__, is(k.on_usage(0xE9, 2100), Action::NONE));
  CHECK(__func__, is(k.loop(2200), Action::VOLUME, 1.00f));
  std::printf("ok %s\n", __func__);
}

static void turn_back_clears_pending() {
  // Back to the value sent last within the throttle: nothing new to send.
  KnobLogic k;
  k.sync(0.30f, true, 0);
  CHECK(__func__, is(k.on_usage(0xE9, 2000), Action::VOLUME, 0.31f));
  CHECK(__func__, is(k.on_usage(0xE9, 2050), Action::NONE));
  CHECK(__func__, is(k.on_usage(0xEA, 2100), Action::NONE));
  CHECK(__func__, is(k.loop(2300), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void step_change_mid_turn() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  CHECK(__func__, is(k.on_usage(0xE9, 2000), Action::VOLUME, 0.31f));
  k.set_step(5);
  CHECK(__func__, is(k.on_usage(0xE9, 2050), Action::NONE));
  CHECK(__func__, is(k.loop(2200), Action::VOLUME, 0.36f));
  std::printf("ok %s\n", __func__);
}

static void turn_ignored_when_off() {
  KnobLogic k;
  k.sync(0.30f, false, 0);
  CHECK(__func__, is(k.on_usage(0xE9, 2000), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void sync_ignored_within_hold() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xE9, 2000);
  k.sync(0.20f, true, 3000);
  CHECK(__func__, is(k.on_usage(0xE9, 3100), Action::VOLUME, 0.32f));
  std::printf("ok %s\n", __func__);
}

static void sync_applied_after_hold() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xE9, 2000);
  k.sync(0.20f, true, 3600);
  CHECK(__func__, is(k.on_usage(0xE9, 3700), Action::VOLUME, 0.21f));
  std::printf("ok %s\n", __func__);
}

static void sync_within_hold_still_applies_on() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xE9, 2000);
  k.sync(0.20f, false, 2500);
  CHECK(__func__, is(k.on_usage(0xE9, 2900), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void short_press() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  CHECK(__func__, is(k.on_usage(0xE2, 0), Action::NONE));
  CHECK(__func__, is(k.on_usage(0, 300), Action::PLAY_PAUSE));
  std::printf("ok %s\n", __func__);
}

static void short_press_when_off() {
  KnobLogic k;
  k.sync(0.30f, false, 0);
  k.on_usage(0xE2, 0);
  CHECK(__func__, is(k.on_usage(0, 300), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void long_press_fires_while_held() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xCD, 0);
  CHECK(__func__, is(k.loop(799), Action::NONE));
  CHECK(__func__, is(k.loop(800), Action::POWER));
  CHECK(__func__, is(k.loop(900), Action::NONE));
  CHECK(__func__, is(k.on_usage(0, 1500), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void long_press_custom() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.set_long_press(1200);
  k.on_usage(0xB0, 0);
  CHECK(__func__, is(k.loop(800), Action::NONE));
  CHECK(__func__, is(k.loop(1200), Action::POWER));
  std::printf("ok %s\n", __func__);
}

static void long_press_when_off() {
  KnobLogic k;
  k.sync(0.30f, false, 0);
  k.on_usage(0xB1, 0);
  CHECK(__func__, is(k.loop(800), Action::POWER));
  std::printf("ok %s\n", __func__);
}

static void disconnect_cancels_press() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xCD, 0);
  k.disconnected();
  CHECK(__func__, is(k.loop(900), Action::NONE));
  CHECK(__func__, is(k.on_usage(0, 1000), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void disconnect_drops_pending_send() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.on_usage(0xE9, 2000);
  k.on_usage(0xE9, 2050);
  k.disconnected();
  CHECK(__func__, is(k.loop(2300), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void sync_ignores_nan_volume() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  k.sync(NAN, true, 100);
  CHECK(__func__, is(k.on_usage(0xE9, 2000), Action::VOLUME, 0.31f));
  KnobLogic f;
  f.sync(NAN, true, 0);
  CHECK(__func__, is(f.on_usage(0xE9, 2000), Action::NONE));
  std::printf("ok %s\n", __func__);
}

static void unknown_usage_ignored() {
  KnobLogic k;
  k.sync(0.30f, true, 0);
  CHECK(__func__, is(k.on_usage(0x0123, 2000), Action::NONE));
  CHECK(__func__, is(k.on_usage(0, 2100), Action::NONE));
  std::printf("ok %s\n", __func__);
}

int main() {
  RUN(turn_without_sync_sends_nothing);
  RUN(first_turn_sends_at_once);
  RUN(throttle_trailing);
  RUN(release_reports_ignored);
  RUN(volume_clamped);
  RUN(turn_ignored_when_off);
  RUN(sync_ignored_within_hold);
  RUN(sync_applied_after_hold);
  RUN(sync_within_hold_still_applies_on);
  RUN(short_press);
  RUN(short_press_when_off);
  RUN(long_press_fires_while_held);
  RUN(long_press_custom);
  RUN(long_press_when_off);
  RUN(disconnect_cancels_press);
  RUN(unknown_usage_ignored);
  RUN(disconnect_drops_pending_send);
  RUN(sync_ignores_nan_volume);
  RUN(clamp_keeps_earlier_pending);
  RUN(turn_back_clears_pending);
  RUN(step_change_mid_turn);
  RUN(interval_setting);
  std::printf("total %d\n", tests);
  return failures ? 1 : 0;
}
