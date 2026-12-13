#pragma once
// 48 kHz -> 6 kHz for the fine bass path (SPEC-082 section 1a, Amendment 3 type 2). Std only, so
// the host test builds it unchanged.
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace audio_spectrum {

// A linear-phase low-pass FIR (Kaiser-windowed sinc) evaluated only at every 8th input. 97 taps,
// as section 1a asks: less than 0.1 dB ripple to 250 Hz (and to 300 Hz, type 2's top bin: host
// test) and 80 dB or more above 3 kHz, which 32 taps cannot give over a 250 Hz - 3 kHz transition. About 6 000 x 97 multiply-adds a second.
class Decimator8 {
 public:
  static constexpr size_t FACTOR = 8;
  static constexpr size_t TAPS = 97;
  // The filter's delay in input samples: (TAPS - 1) / 2, a whole 6 outputs.
  static constexpr int64_t DELAY = (TAPS - 1) / 2;

  Decimator8() {
    // Cut-off midway in the 250 Hz - 3 kHz transition; beta 8.6 gives about 86 dB of stopband.
    const double fc = 1625.0 / 48000.0;
    const double beta = 8.6;
    double h[TAPS];
    double sum = 0;
    for (size_t j = 0; j < TAPS; j++) {
      const double m = (double) j - (double) DELAY;
      const double sinc = m == 0 ? 2.0 * fc : std::sin(2.0 * M_PI * fc * m) / (M_PI * m);
      const double r = m / (double) DELAY;
      const double w = bessel_i0(beta * std::sqrt(1.0 - r * r)) / bessel_i0(beta);
      h[j] = sinc * w;
      sum += h[j];
    }
    // Unity gain at DC: the decimated samples stay in int16 units, so the band maths' dBFS hold.
    for (size_t j = 0; j < TAPS; j++) this->taps_[j] = (float) (h[j] / sum);
    this->reset();
  }

  void reset() {
    for (size_t j = 0; j < 2 * TAPS; j++) this->hist_[j] = 0.0f;
    this->pos_ = 0;
    this->phase_ = 0;
  }

  // Takes n input samples; writes one output per 8 inputs to out (room for n / 8 + 1) and their
  // count to n_out. Output m (counted from the first push) uses inputs up to 8m + 7.
  void push(const int16_t *in, size_t n, float *out, size_t &n_out) {
    n_out = 0;
    for (size_t i = 0; i < n; i++) {
      // Every sample twice, TAPS apart: the last TAPS samples are always contiguous at pos_.
      const float v = (float) in[i];
      this->hist_[this->pos_] = v;
      this->hist_[this->pos_ + TAPS] = v;
      if (++this->pos_ == TAPS) this->pos_ = 0;
      if (++this->phase_ < FACTOR) continue;
      this->phase_ = 0;
      // Symmetric taps: the oldest-first history times the taps in the same order.
      const float *x = this->hist_ + this->pos_;
      float acc = 0.0f;
      for (size_t j = 0; j < TAPS; j++) acc += this->taps_[j] * x[j];
      out[n_out++] = acc;
    }
  }

  // The input sample (counted from the first push) that output m stands for: the filter's centre.
  static constexpr int64_t input_index(int64_t m) { return (int64_t) FACTOR * m + (int64_t) FACTOR - 1 - DELAY; }

  const float *taps() const { return this->taps_; }

 private:
  static double bessel_i0(double x) {
    double sum = 1.0, term = 1.0;
    for (int k = 1; k < 50; k++) {
      term *= (x / (2.0 * k)) * (x / (2.0 * k));
      sum += term;
      if (term < 1e-12 * sum) break;
    }
    return sum;
  }

  float taps_[TAPS];
  float hist_[2 * TAPS];
  size_t pos_{0};
  size_t phase_{0};
};

}  // namespace audio_spectrum
