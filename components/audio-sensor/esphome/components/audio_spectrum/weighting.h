#pragma once
// Frequency weightings at 48 kHz for type 4's levels (SPEC-082 Amendment 3). Std only, so the host
// test builds it unchanged.
//
// - A and C: IEC 61672-1's analogue poles (20.6, 107.7, 737.9 and 12 194 Hz) by the bilinear
//   transform, 0 dB at 1 kHz: within 0.05 dB of the analogue curve from 10 Hz to 4 kHz; above, the
//   transform's squeeze towards 24 kHz pulls the curve down (A: -1.2 dB at 10 kHz, -2.7 dB at
//   12.5 kHz, -6.2 dB at 16 kHz), inside IEC 61672's class 1 limits. Pre-warping the poles moves
//   that error into the 2-10 kHz octaves, where music has its energy, so they are not pre-warped.
// - K: ITU-R BS.1770-4's two sections at 48 kHz (high shelf, RLB high-pass), its coefficients as
//   published. The loudness formula's -0.691 dB (K_OFFSET_DB) cancels K's +0.691 dB at 997 Hz.
#include <cmath>
#include <complex>

// Forced inline: at -Os GCC kept the sections out of line, seven calls a sample, each loading and
// storing its state in the caller's object (in PSRAM on the board).
#if defined(__GNUC__) || defined(__clang__)
#define AUDIO_SPECTRUM_ALWAYS_INLINE __attribute__((always_inline))
#else
#define AUDIO_SPECTRUM_ALWAYS_INLINE
#endif

namespace audio_spectrum {

constexpr float K_OFFSET_DB = -0.691f;

// One second-order section, direct form II transposed. Float: the S3 has no double FPU, and this
// runs seven times a sample.
struct WeightingSection {
  float b0{1}, b1{0}, b2{0}, a1{0}, a2{0};
  float z1{0}, z2{0};

  AUDIO_SPECTRUM_ALWAYS_INLINE inline float process(float x) {
    const float y = this->b0 * x + this->z1;
    this->z1 = this->b1 * x - this->a1 * y + this->z2;
    this->z2 = this->b2 * x - this->a2 * y;
    return y;
  }
  // The section's complex gain at f, from the float coefficients it runs with.
  std::complex<double> response(double f, double fs) const {
    const std::complex<double> zi = std::polar(1.0, -2.0 * M_PI * f / fs);
    return ((double) this->b0 + (double) this->b1 * zi + (double) this->b2 * zi * zi) /
           (1.0 + (double) this->a1 * zi + (double) this->a2 * zi * zi);
  }
};

template<int N> struct Weighting {
  WeightingSection s[N];

  AUDIO_SPECTRUM_ALWAYS_INLINE inline float process(float x) {
    for (int i = 0; i < N; i++) x = this->s[i].process(x);
    return x;
  }
  void reset() {
    for (int i = 0; i < N; i++) this->s[i].z1 = this->s[i].z2 = 0.0f;
  }
  double gain_db(double f, double fs) const {
    std::complex<double> g = 1.0;
    for (int i = 0; i < N; i++) g *= this->s[i].response(f, fs);
    return 20.0 * std::log10(std::abs(g));
  }
};

using AWeighting = Weighting<3>;
using CWeighting = Weighting<2>;
using KWeighting = Weighting<2>;

// IEC 61672-1 Annex E: the weightings' pole frequencies, Hz.
constexpr double IEC_F1 = 20.598997;
constexpr double IEC_F2 = 107.65265;
constexpr double IEC_F3 = 737.86223;
constexpr double IEC_F4 = 12194.217;

// The analogue section (B2 s^2 + B1 s + B0) / (s^2 + A1 s + A0) by the bilinear transform at fs.
inline WeightingSection bilinear_section(double B2, double B1, double B0, double A1, double A0, double fs) {
  const double k = 2.0 * fs;
  const double d0 = k * k + A1 * k + A0;
  WeightingSection q;
  q.b0 = (float) ((B2 * k * k + B1 * k + B0) / d0);
  q.b1 = (float) ((2.0 * B0 - 2.0 * B2 * k * k) / d0);
  q.b2 = (float) ((B2 * k * k - B1 * k + B0) / d0);
  q.a1 = (float) ((2.0 * A0 - 2.0 * k * k) / d0);
  q.a2 = (float) ((k * k - A1 * k + A0) / d0);
  return q;
}

inline double angular(double f) { return 2.0 * M_PI * f; }

// Scales the first section so the cascade is 0 dB at 1 kHz.
template<int N> inline void normalise_1k(Weighting<N> &w, double fs) {
  const float g = (float) std::pow(10.0, -w.gain_db(1000.0, fs) / 20.0);
  w.s[0].b0 *= g;
  w.s[0].b1 *= g;
  w.s[0].b2 *= g;
}

// A: s^4 / ((s + w1)^2 (s + w2)(s + w3)(s + w4)^2), as s^2/(s + w1)^2, s^2/((s + w2)(s + w3)) and
// w4^2/(s + w4)^2.
inline AWeighting a_weighting(double fs) {
  const double w1 = angular(IEC_F1), w2 = angular(IEC_F2), w3 = angular(IEC_F3), w4 = angular(IEC_F4);
  AWeighting a;
  a.s[0] = bilinear_section(1, 0, 0, 2 * w1, w1 * w1, fs);
  a.s[1] = bilinear_section(1, 0, 0, w2 + w3, w2 * w3, fs);
  a.s[2] = bilinear_section(0, 0, w4 * w4, 2 * w4, w4 * w4, fs);
  normalise_1k(a, fs);
  return a;
}

// C: s^2 / ((s + w1)^2 (s + w4)^2).
inline CWeighting c_weighting(double fs) {
  const double w1 = angular(IEC_F1), w4 = angular(IEC_F4);
  CWeighting c;
  c.s[0] = bilinear_section(1, 0, 0, 2 * w1, w1 * w1, fs);
  c.s[1] = bilinear_section(0, 0, w4 * w4, 2 * w4, w4 * w4, fs);
  normalise_1k(c, fs);
  return c;
}

// K at 48 kHz only: BS.1770-4 Table 1 (the shelf) and Table 2 (the RLB high-pass).
inline KWeighting k_weighting() {
  KWeighting k;
  k.s[0].b0 = 1.53512485958697f;
  k.s[0].b1 = -2.69169618940638f;
  k.s[0].b2 = 1.19839281085285f;
  k.s[0].a1 = -1.69065929318241f;
  k.s[0].a2 = 0.73248077421585f;
  k.s[1].b0 = 1.0f;
  k.s[1].b1 = -2.0f;
  k.s[1].b2 = 1.0f;
  k.s[1].a1 = -1.99004745483398f;
  k.s[1].a2 = 0.99007225036621f;
  return k;
}

}  // namespace audio_spectrum
