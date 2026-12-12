// Host test for clock_fit.h and frame_grid.h; prints "ok <name>" or "FAIL <name>: ..." per check.
#include "clock_fit.h"
#include "frame_grid.h"

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <random>

using namespace audio_spectrum;

static int failures = 0;
static void check(bool cond, const char *name, double value = 0) {
  if (cond) {
    std::printf("ok %s\n", name);
  } else {
    std::printf("FAIL %s: %.6f\n", name, value);
    failures++;
  }
}

static const double US_PER_SAMPLE = 1e6 / 48000.0;

int main() {
  std::mt19937 rng(7);

  // TSF against esp_timer: 20 ppm apart, a TSF 90 days old, read through the Wi-Fi driver: the
  // register is read 230-1300 us after the call starts (measured on a board), 230-260 us in a fifth.
  {
    std::uniform_real_distribution<double> wait(230, 1300);
    std::uniform_real_distribution<double> short_wait(230, 260);
    std::uniform_int_distribution<int> fifth(0, 4);
    LinearFit<256> fit(20000, 100, true);
    const double tsf0 = 90.0 * 86400e6;
    for (int i = 0; i < 300; i++) {
      const int64_t x = 5000000 + (int64_t) i * 100000;
      const double w = fifth(rng) == 0 ? short_wait(rng) : wait(rng);
      fit.add(x, (int64_t) std::llround(tsf0 + (x + w) * (1 + 20e-6)));
    }
    const double x = 5000000 + 299.0 * 100000;
    // The line sits on the shortest wait (230 us), which every board shares.
    const double err = fit.predict(x) - (tsf0 + (x + 230) * (1 + 20e-6));
    check(fit.valid(), "tsf fit valid");
    check(std::fabs(err) < 15, "tsf fit within 15 us of the shortest wait", err);
    check(std::fabs(fit.slope() - (1 + 20e-6)) < 1e-6, "tsf fit slope within 1 ppm", (fit.slope() - 1) * 1e6);
    const double back = fit.inverse(fit.predict(x)) - x;
    check(std::fabs(back) < 0.01, "tsf fit inverse", back);
    check(fit.add((int64_t) x + 100000, (int64_t) std::llround(tsf0 + (x + 100000) * (1 + 20e-6) + 50000)) == false,
          "jump restarts the line");
    check(!fit.valid() && fit.generation() == 1 && fit.count() == 1, "after a jump the line is new");
  }

  // esp_timer against the sample count: callbacks woken 0-2 ms late, a quarter of them on time.
  {
    std::uniform_real_distribution<double> late(0, 2000);
    std::uniform_int_distribution<int> on_time(0, 3);
    LinearFit<256> fit(5000, 50, true);
    const double true_us = US_PER_SAMPLE * (1 - 15e-6);
    for (int i = 0; i < 256; i++) {
      const int64_t idx = (int64_t) i * 9600;  // a pair every 200 ms
      const double delay = on_time(rng) == 0 ? 0 : late(rng);
      fit.add(idx, (int64_t) std::llround(1e6 + idx * true_us + delay));
    }
    const double idx = 255.0 * 9600;
    const double err = fit.predict(idx) - (1e6 + idx * true_us);
    check(std::fabs(err) < 30, "sample fit lower envelope within 30 us", err);
  }

  // The grid: a board 20 ppm fast, TSF old enough that doubles lose digits.
  {
    SampleClock c;
    c.valid = true;
    c.anchor_index = 123456789;
    c.anchor_tsf_us = 1e14;
    c.us_per_sample = US_PER_SAMPLE * (1 + 20e-6);
    int64_t end = c.anchor_index, k = -1;
    bool steps_ok = true, on_grid = true, consecutive = true;
    double worst = 0;
    for (int i = 0; i < 100000; i++) {  // 71 minutes of frames
      const Step s = next_step(c, end, k, 2048);
      if (i > 0 && (s.samples < 2047 || s.samples > 2049))
        steps_ok = false;
      if (k >= 0 && s.grid != k + 1)
        consecutive = false;
      end += s.samples;
      k = s.grid;
      const double off = c.tsf_at(end) - grid_tsf_us(k);
      if (std::fabs(off) > worst)
        worst = std::fabs(off);
      if (std::fabs(off) > c.us_per_sample / 2 + 0.05)  // doubles at TSF 1e14: 0.016 us
        on_grid = false;
    }
    check(steps_ok, "steps are a hop +-1 sample");
    check(consecutive, "grid indexes follow each other");
    check(on_grid, "frame ends within half a sample of the grid", worst);
  }

  // Two boards, other boot times and crystals: frame k ends at the same instant on both.
  {
    SampleClock a, b;
    a.valid = b.valid = true;
    a.anchor_index = 1000;
    a.anchor_tsf_us = 5e9;
    a.us_per_sample = US_PER_SAMPLE * (1 + 12e-6);
    b.anchor_index = 77777777;
    b.anchor_tsf_us = 5e9 + 1234.5;
    b.us_per_sample = US_PER_SAMPLE * (1 - 9e-6);
    int64_t ea = a.anchor_index, eb = b.anchor_index, ka = -1, kb = -1;
    for (int i = 0; i < 1000; i++) {
      Step s = next_step(a, ea, ka, 2048);
      ea += s.samples;
      ka = s.grid;
    }
    while (kb < ka) {
      Step s = next_step(b, eb, kb, 2048);
      eb += s.samples;
      kb = s.grid;
    }
    const double diff = a.tsf_at(ea) - b.tsf_at(eb);
    check(kb == ka, "both boards reach the same frame index");
    check(std::fabs(diff) <= US_PER_SAMPLE + 1e-3, "same frame within one sample on both boards", diff);
  }

  // A jump of the clock (a roam): the grid is found again at once, no giant step.
  {
    SampleClock c;
    c.valid = true;
    c.anchor_index = 0;
    c.anchor_tsf_us = 1e9;
    c.us_per_sample = US_PER_SAMPLE;
    int64_t end = 0, k = -1;
    for (int i = 0; i < 10; i++) {
      Step s = next_step(c, end, k, 2048);
      end += s.samples;
      k = s.grid;
    }
    c.anchor_tsf_us += 5e6;  // the TSF moved 5 s
    const Step s = next_step(c, end, k, 2048);
    check(s.samples >= 1 && s.samples <= 2048, "after a jump the step stays short", (double) s.samples);
    check(std::fabs(c.tsf_at(end + s.samples) - grid_tsf_us(s.grid)) <= US_PER_SAMPLE / 2 + 1e-3, "after a jump on the grid");
  }

  {
    SampleClock none;
    const Step s = next_step(none, 5000, 17, 2048);
    check(s.samples == 2048 && s.grid == -1, "without a clock a plain hop");
  }
  return failures ? 1 : 0;
}
