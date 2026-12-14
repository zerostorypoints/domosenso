// Host test for onsets.h; prints "ok <name>" or "FAIL <name>: ..." per check.
#include "onsets.h"

#include <cmath>
#include <cstdio>
#include <cstring>
#include <random>
#include <vector>

using namespace audio_spectrum;

static int failures = 0;
static void check(bool cond, const char *name, double value = 0) {
  if (cond) {
    std::printf("ok %s\n", name);
  } else {
    std::printf("FAIL %s: %.3f\n", name, value);
    failures++;
  }
}

// The board's maths, slowly: Hann window, DFT, power per bin.
static void power_of(const int16_t *x, float *power) {
  const double pi = 3.14159265358979323846;
  for (size_t k = 0; k < ONSET_BINS; k++) {
    double re = 0, im = 0;
    for (size_t n = 0; n < ONSET_FFT; n++) {
      const double w = 0.5 - 0.5 * std::cos(2 * pi * n / ONSET_FFT);
      re += x[n] * w * std::cos(2 * pi * k * n / ONSET_FFT);
      im -= x[n] * w * std::sin(2 * pi * k * n / ONSET_FFT);
    }
    power[k] = (float) (re * re + im * im);
  }
}

int main() {
  OnsetDetector det(48000);
  check(det.lo(0) == 1 && det.hi(0) == 2, "kick band is bin 1", (double) det.hi(0));
  check(det.hi(3) == ONSET_BINS, "top band reaches Nyquist");

  // 60 blocks of quiet noise, a click (8 samples at -6 dBFS) in blocks 10, 25 and 40.
  std::mt19937 rng(3);
  std::normal_distribution<double> noise(0, 30);
  const int blocks = 60;
  std::vector<int16_t> audio(blocks * ONSET_FFT);
  for (auto &s : audio)
    s = (int16_t) noise(rng);
  const int clicks[] = {10, 25, 40};
  for (int c : clicks)
    for (int i = 0; i < 8; i++)
      audio[c * ONSET_FFT + 200 + i] = (int16_t) (i % 2 ? -16000 : 16000);

  float power[ONSET_BINS], flux[NUM_ONSET_BANDS];
  std::vector<float> top(blocks);
  OnsetPeaks peaks;
  for (int b = 0; b < blocks; b++) {
    power_of(&audio[b * ONSET_FFT], power);
    det.block(power, flux);
    top[b] = flux[3];
    peaks.add(flux, 1000 + b);
  }
  int found = 0, false_hits = 0;
  for (int b = 1; b < blocks; b++) {
    const bool is_click = b == 10 || b == 25 || b == 40;
    if (top[b] > 6) {
      if (is_click)
        found++;
      else
        false_hits++;
    }
  }
  check(found == 3, "each click found", found);
  check(false_hits == 0, "no hit without a click", false_hits);
  check(peaks.step[3] == 1010 || peaks.step[3] == 1025 || peaks.step[3] == 1040, "peak keeps its step",
        (double) peaks.step[3]);

  // Silence after silence: no flux at all.
  OnsetDetector quiet(48000);
  std::memset(power, 0, sizeof(power));
  quiet.block(power, flux);
  quiet.block(power, flux);
  check(flux[0] == 0 && flux[3] == 0, "silence gives no flux");

  OnsetPeaks p;
  const float f[NUM_ONSET_BANDS] = {1.25f, 0, 12.5f, 3};
  p.add(f, 42);
  char out[96];
  format_onsets(p, out, sizeof(out));
  check(std::strcmp(out, "42,1.2,42,0.0,42,12.5,42,3.0") == 0 || std::strcmp(out, "42,1.3,42,0.0,42,12.5,42,3.0") == 0,
        "csv format");
  std::printf("%s\n", out);
  return failures ? 1 : 0;
}
