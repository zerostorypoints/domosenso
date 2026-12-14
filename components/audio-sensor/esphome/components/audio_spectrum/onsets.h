#pragma once
// Hits shorter than a frame (SPEC-082 Amendment 2): a spectral flux per 512-sample block in four
// bands, std only so a host test compiles it without ESPHome. The flux of a band is the mean rise
// in dB of its bins against the block before, rises only: a new note or a drum hit, not a fade.
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>

namespace audio_spectrum {

inline constexpr size_t ONSET_FFT = 512;
inline constexpr size_t ONSET_BINS = ONSET_FFT / 2 + 1;
inline constexpr size_t NUM_ONSET_BANDS = 4;
// Band edges in Hz: kick and bass, low mids, voice and snare body, cymbals and attack.
inline constexpr float ONSET_EDGES_HZ[NUM_ONSET_BANDS + 1] = {0.0f, 150.0f, 800.0f, 4000.0f, 24000.0f};
// A full-scale sine through a 512-point Hann window peaks at (32768 × 512 / 4)² in one bin; bins
// more than 90 dB under it count as that floor, so silence and self-noise give no flux. Float
// throughout: the S3's FPU is single precision, and a double log10 per bin (in software) tripled
// the worker's load on a board.
inline constexpr float ONSET_FLOOR = (float) ((32768.0 * ONSET_FFT / 4.0) * (32768.0 * ONSET_FFT / 4.0) * 1e-9);

class OnsetDetector {
 public:
  explicit OnsetDetector(float sample_rate) {
    const float bin_hz = sample_rate / (float) ONSET_FFT;
    for (size_t b = 0; b < NUM_ONSET_BANDS; b++) {
      // Bin 0 (DC) belongs to no band.
      size_t lo = (size_t) std::ceil(ONSET_EDGES_HZ[b] / bin_hz);
      size_t hi = (size_t) std::ceil(ONSET_EDGES_HZ[b + 1] / bin_hz);
      if (lo < 1)
        lo = 1;
      if (hi > ONSET_BINS || b == NUM_ONSET_BANDS - 1)
        hi = ONSET_BINS;  // the top band keeps the Nyquist bin
      if (hi <= lo)
        hi = lo + 1;
      this->lo_[b] = lo;
      this->hi_[b] = hi;
    }
  }

  // power: ONSET_BINS powers of one windowed block. out: the flux per band in dB.
  void block(const float *power, float out[NUM_ONSET_BANDS]) {
    for (size_t b = 0; b < NUM_ONSET_BANDS; b++) {
      float rise = 0;
      for (size_t k = this->lo_[b]; k < this->hi_[b]; k++) {
        const float p = power[k] > ONSET_FLOOR ? power[k] : ONSET_FLOOR;
        const float db = 10.0f * log10f(p);
        if (this->have_prev_ && db > this->prev_db_[k])
          rise += db - this->prev_db_[k];
        this->prev_db_[k] = db;
      }
      out[b] = this->have_prev_ ? rise / (float) (this->hi_[b] - this->lo_[b]) : 0.0f;
    }
    this->have_prev_ = true;
  }

  void reset() { this->have_prev_ = false; }
  size_t lo(size_t b) const { return this->lo_[b]; }
  size_t hi(size_t b) const { return this->hi_[b]; }

 private:
  size_t lo_[NUM_ONSET_BANDS]{};
  size_t hi_[NUM_ONSET_BANDS]{};
  float prev_db_[ONSET_BINS]{};
  bool have_prev_{false};
};

// The strongest flux per band since the last publish, with the step it ended on.
struct OnsetPeaks {
  float flux[NUM_ONSET_BANDS]{};
  int64_t step[NUM_ONSET_BANDS]{-1, -1, -1, -1};
  bool any{false};

  void add(const float f[NUM_ONSET_BANDS], int64_t s) {
    for (size_t b = 0; b < NUM_ONSET_BANDS; b++) {
      if (!this->any || f[b] > this->flux[b]) {
        this->flux[b] = f[b];
        this->step[b] = s;
      }
    }
    this->any = true;
  }
  void reset() { *this = OnsetPeaks{}; }
};

// "step,flux" per band, steps on the quarter-hop grid (-1 without a clock), flux to 0.1 dB.
inline size_t format_onsets(const OnsetPeaks &p, char *out, size_t size) {
  size_t len = 0;
  for (size_t b = 0; b < NUM_ONSET_BANDS && len < size; b++) {
    const int n = std::snprintf(out + len, size - len, "%s%lld,%.1f", b ? "," : "", (long long) p.step[b],
                                (double) p.flux[b]);
    if (n < 0)
      break;
    len += (size_t) n;
  }
  return len < size ? len : size - 1;
}

}  // namespace audio_spectrum
