#pragma once
// Where each spectrum frame ends on the boards' shared time line (SPEC-082 Amendment 2), std only
// so a host test compiles it without ESPHome. Every board cuts its frames on the same grid of TSF
// instants, one frame hop apart, so frame k is the same 85 ms of sound on every board.
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace audio_spectrum {

// A hop is 2048 samples at 48 kHz: 128 000 / 3 µs. Grid instants are k × that, from TSF 0.
inline constexpr double GRID_HOP_US = 128000.0 / 3.0;
// Onset steps are a quarter hop (512 samples, 10.7 ms).
inline constexpr int64_t STEPS_PER_HOP = 4;

inline double grid_tsf_us(int64_t k) { return (double) k * 128000.0 / 3.0; }
// The first grid instant strictly after tsf_us.
inline int64_t grid_index_after(double tsf_us) { return (int64_t) std::floor(tsf_us / GRID_HOP_US) + 1; }

// The board's sample count against TSF: one straight line, refreshed by loop() from the two fits.
struct SampleClock {
  bool valid{false};
  int64_t anchor_index{0};   // a sample count near now
  double anchor_tsf_us{0};   // its TSF time
  double us_per_sample{0};   // TSF µs per sample (1e6 / 48 000 plus the crystals' error)

  double tsf_at(int64_t index) const { return this->anchor_tsf_us + this->us_per_sample * (double) (index - this->anchor_index); }
  double index_at(double tsf_us) const {
    return (double) this->anchor_index + (tsf_us - this->anchor_tsf_us) / this->us_per_sample;
  }
};

struct Step {
  int64_t samples;  // how many new samples the next frame takes in
  int64_t grid;     // the grid index its end lands on; -1 without a clock
};

// The next frame's step. end_index counts the samples the frames have taken in so far; prev_grid
// is the last frame's grid index, -1 after a start, a lost clock or a jump. Normally the step is
// one hop give or take a sample (the crystals' drift); after a jump the grid is found again.
inline Step next_step(const SampleClock &clock, int64_t end_index, int64_t prev_grid, int64_t hop) {
  if (!clock.valid || clock.us_per_sample <= 0)
    return {hop, -1};
  auto samples_to = [&](int64_t k) { return (int64_t) std::llround(clock.index_at(grid_tsf_us(k))) - end_index; };
  int64_t k = prev_grid >= 0 ? prev_grid + 1 : -1;
  int64_t n = k >= 0 ? samples_to(k) : 0;
  if (k < 0 || n < hop / 2 || n > 2 * hop) {
    // Start, or the clock moved under us: the first grid instant after the newest sample.
    k = grid_index_after(clock.tsf_at(end_index));
    n = samples_to(k);
  }
  while (n < 1) {
    k++;
    n = samples_to(k);
  }
  return {n, k};
}

}  // namespace audio_spectrum
