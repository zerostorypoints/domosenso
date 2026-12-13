// Host test of the 48 -> 6 kHz decimator (SPEC-082 section 1a, Amendment 3 type 2): passband
// ripple, stopband, the delay its outputs stand for, and that the chunking of the input does not
// matter. Prints the cost of one hop's push (2 048 samples) on the host.
#include <chrono>
#include <cmath>
#include <complex>
#include <cstdio>
#include <vector>

#include "decimator.h"

using namespace audio_spectrum;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #cond); failures++; } } while (0)

// |H(f)| of the taps at 48 kHz, in dB.
static double response_db(const Decimator8 &d, double f) {
  std::complex<double> h = 0;
  for (size_t j = 0; j < Decimator8::TAPS; j++)
    h += (double) d.taps()[j] * std::polar(1.0, -2.0 * M_PI * f * (double) j / 48000.0);
  return 20.0 * std::log10(std::abs(h));
}

static std::vector<int16_t> sine(double f, double amp, size_t n, double phase = 0.3) {
  std::vector<int16_t> s(n);
  for (size_t i = 0; i < n; i++) s[i] = (int16_t) std::lround(amp * std::cos(2.0 * M_PI * f * (double) i / 48000.0 + phase));
  return s;
}

int main() {
  Decimator8 d;
  // Passband: DC to 250 Hz (bins 1-170 of type 2) flat within 0.1 dB, DC at unity.
  double lo = 1e9, hi = -1e9;
  for (double f = 0; f <= 250.0; f += 0.5) {
    const double r = response_db(d, f);
    lo = std::fmin(lo, r);
    hi = std::fmax(hi, r);
  }
  std::printf("passband 0-250 Hz: %.5f .. %.5f dB\n", lo, hi);
  CHECK(hi - lo < 0.1);
  CHECK(std::fabs(response_db(d, 0.0)) < 0.01);
  // Stopband: everything above the new Nyquist (3 kHz) at least 80 dB down.
  double worst = -1e9;
  for (double f = 3000.0; f <= 24000.0; f += 2.0) worst = std::fmax(worst, response_db(d, f));
  std::printf("stopband 3-24 kHz: worst %.1f dB\n", worst);
  CHECK(worst <= -80.0);

  // End to end: 6 000 outputs a second; output m is the input at Decimator8::input_index(m).
  {
    Decimator8 e;
    const double f = 100.0, amp = 20000.0;
    const auto in = sine(f, amp, 48000);
    std::vector<float> out(48000 / 8 + 1);
    size_t n_out = 0;
    e.push(in.data(), in.size(), out.data(), n_out);
    CHECK(n_out == 6000);
    double err = 0;
    for (size_t m = 100; m < n_out; m++) {  // past the filter's start-up
      const double want = amp * std::cos(2.0 * M_PI * f * (double) Decimator8::input_index((int64_t) m) / 48000.0 + 0.3);
      err = std::fmax(err, std::fabs((double) out[m] - want));
    }
    std::printf("100 Hz through: max error %.3f (int16 units)\n", err);
    CHECK(err < 2.0);
  }

  // Tones above 3 kHz leave at most -80 dB of their amplitude.
  for (double f : {3000.0, 4100.0, 6000.0, 11900.0, 18000.0, 23000.0}) {
    Decimator8 e;
    const double amp = 30000.0;
    const auto in = sine(f, amp, 48000);
    std::vector<float> out(6001);
    size_t n_out = 0;
    e.push(in.data(), in.size(), out.data(), n_out);
    double peak = 0;
    for (size_t m = 100; m < n_out; m++) peak = std::fmax(peak, std::fabs((double) out[m]));
    const double db = 20.0 * std::log10(peak / amp + 1e-12);
    std::printf("%.0f Hz: residue %.1f dB\n", f, db);
    CHECK(db <= -80.0);
  }

  // Chunk sizes do not change the result.
  {
    const auto in = sine(173.0, 12000.0, 20000);
    Decimator8 a, b;
    std::vector<float> oa(20000 / 8 + 1), ob(20000 / 8 + 1);
    size_t na = 0, nb = 0;
    a.push(in.data(), in.size(), oa.data(), na);
    size_t at = 0;
    const size_t sizes[] = {1, 7, 8, 9, 2047, 2049, 513, 3};
    for (size_t i = 0; at < in.size(); i++) {
      size_t take = sizes[i % 8];
      if (take > in.size() - at) take = in.size() - at;
      size_t got = 0;
      b.push(in.data() + at, take, ob.data() + nb, got);
      nb += got;
      at += take;
    }
    CHECK(na == 2500 && nb == 2500);
    bool same = true;
    for (size_t m = 0; m < na && m < nb; m++) same = same && oa[m] == ob[m];
    CHECK(same);
  }

  // Cost of one hop (2 048 samples, 256 outputs) on this host.
  {
    Decimator8 e;
    const auto in = sine(60.0, 10000.0, 2048);
    float out[257];
    const int reps = 2000;
    float sink = 0;
    const auto t0 = std::chrono::steady_clock::now();
    for (int r = 0; r < reps; r++) {
      size_t n = 0;
      e.push(in.data(), in.size(), out, n);
      sink += out[0];
    }
    const double us = std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - t0).count() / reps;
    std::printf("cost: %.1f us per hop push on the host (sink %.0f)\n", us, (double) sink * 0);
  }

  if (failures) return 1;
  std::printf("ok decimator\n");
  return 0;
}
