// Host test for spectrum_bands.h; prints "ok <name>" or "FAIL <name>: ..." per check.
#include "spectrum_bands.h"

#include <cmath>
#include <complex>
#include <cstdio>
#include <cstring>
#include <vector>

using namespace audio_spectrum;

static int failures = 0;
static void check(bool cond, const char *name, const char *detail = "") {
  if (cond) {
    std::printf("ok %s\n", name);
  } else {
    std::printf("FAIL %s: %s\n", name, detail);
    failures++;
  }
}

// Test-only radix-2 FFT; the firmware uses esp-dsp instead.
static void fft(std::vector<std::complex<double>> &a) {
  size_t n = a.size();
  for (size_t i = 1, j = 0; i < n; i++) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) std::swap(a[i], a[j]);
  }
  for (size_t len = 2; len <= n; len <<= 1) {
    double ang = -2 * M_PI / (double) len;
    std::complex<double> wl(std::cos(ang), std::sin(ang));
    for (size_t i = 0; i < n; i += len) {
      std::complex<double> w(1);
      for (size_t k = 0; k < len / 2; k++) {
        auto u = a[i + k], v = a[i + k + len / 2] * w;
        a[i + k] = u + v;
        a[i + k + len / 2] = u - v;
        w *= wl;
      }
    }
  }
}

// accumulate_bands as it was before the float sums (every bin in double): the reference the float
// sums are held to.
static void accumulate_bands_double(const float *power, const BandMap &map, size_t fft_size, double *band_ms) {
  const double norm = 1.0 / ((double) fft_size * (double) fft_size * (double) HANN_POWER);
  const size_t half = fft_size / 2;
  for (size_t i = 0; i < NUM_BANDS; i++) {
    double acc = 0;
    for (const BinWeight &bw : map.band(i)) {
      const double scale = (bw.bin == 0 || bw.bin == half) ? norm : 2.0 * norm;
      acc += (double) bw.weight * scale * (double) power[bw.bin];
    }
    band_ms[i] += acc;
  }
}

// The largest difference in dB between the float and the double band sums over `frames` power
// spectra from next(power).
template<typename Next> static double worst_float_db(const BandMap &map, size_t n, int frames, Next &&next) {
  std::vector<float> p(n / 2 + 1);
  double worst = 0;
  for (int f = 0; f < frames; f++) {
    next(p);
    double a[NUM_BANDS] = {}, b[NUM_BANDS] = {};
    accumulate_bands(p.data(), map, n, a);
    accumulate_bands_double(p.data(), map, n, b);
    for (size_t i = 0; i < NUM_BANDS; i++) {
      if (map.band(i).empty()) continue;
      if (!(b[i] > 0)) continue;
      worst = std::fmax(worst, std::fabs(10.0 * std::log10(a[i] / b[i])));
    }
  }
  return worst;
}

static void windowed_power(const std::vector<double> &x, size_t n, std::vector<float> &power) {
  std::vector<float> w(n);
  hann(w.data(), n);
  std::vector<std::complex<double>> a(n);
  for (size_t i = 0; i < n; i++) a[i] = x[i] * w[i];
  fft(a);
  power.assign(n / 2 + 1, 0.f);
  for (size_t k = 0; k <= n / 2; k++) power[k] = (float) std::norm(a[k]);
}

int main() {
  const size_t N = 8192;
  const float FS = 48000.f;
  const float df = FS / N;
  BandMap map(N, FS);

  {  // edges
    bool ok = true;
    char msg[160] = "";
    double lo = 1000.0 * std::pow(2.0, (-17 - 0.5) / 3.0), hi = 1000.0 * std::pow(2.0, (13 + 0.5) / 3.0);
    const auto &b = map.band(17);
    double blo = 1000.0 * std::pow(2.0, -0.5 / 3.0), bhi = 1000.0 * std::pow(2.0, 0.5 / 3.0);
    // Bins overlapping [891, 1122) at df = 5.86 Hz: first/last bin edges sit within one bin of the band.
    double first = b.front().bin * df, last = b.back().bin * df;
    if (!(first - 0.5 * df <= blo && first + 0.5 * df > blo && last - 0.5 * df < bhi && last + 0.5 * df >= bhi)) {
      ok = false;
      std::snprintf(msg, sizeof msg, "band 17 bins %u..%u", b.front().bin, b.back().bin);
    }
    std::vector<double> total(N / 2 + 1, 0.0);
    double sum = 0;
    for (size_t i = 0; i < NUM_BANDS; i++)
      for (const auto &bw : map.band(i)) {
        total[bw.bin] += bw.weight;
        sum += bw.weight;
      }
    for (double t : total)
      if (t > 1 + 1e-6) {
        ok = false;
        std::snprintf(msg, sizeof msg, "bin weight %g > 1", t);
      }
    // Weights add up to the covered span in bins (bin 0 lies below the first edge).
    if (std::fabs(sum - (hi - lo) / df) > 1e-3) {
      ok = false;
      std::snprintf(msg, sizeof msg, "weight sum %g vs %g", sum, (hi - lo) / df);
    }
    check(ok, "edges", msg);
  }

  {  // sine_1k
    std::vector<double> x(N);
    for (size_t n = 0; n < N; n++) x[n] = 16384.0 * std::sin(2 * M_PI * 1000.0 * n / 48000.0);
    std::vector<float> p;
    windowed_power(x, N, p);
    double ms[NUM_BANDS] = {0};
    accumulate_bands(p.data(), map, N, ms);
    size_t arg = 0;
    for (size_t i = 1; i < NUM_BANDS; i++)
      if (ms[i] > ms[arg]) arg = i;
    bool ok = arg == 17 && to_dbfs(ms[15]) <= to_dbfs(ms[17]) - 20 && to_dbfs(ms[19]) <= to_dbfs(ms[17]) - 20;
    check(ok, "sine_1k", "band 17 not dominant");
  }

  {  // parseval_white
    uint32_t s = 12345;
    double ms[NUM_BANDS] = {0};
    double energy = 0;
    const int frames = 32;
    for (int f = 0; f < frames; f++) {
      std::vector<double> x(N);
      for (size_t n = 0; n < N; n++) {
        s = s * 1664525u + 1013904223u;
        x[n] = ((s >> 8) / 16777216.0 * 2 - 1) * 8192.0;
        energy += x[n] * x[n];
      }
      std::vector<float> p;
      windowed_power(x, N, p);
      accumulate_bands(p.data(), map, N, ms);
    }
    double sum = 0;
    for (double m : ms) sum += m;
    // The bands skip < 17.8 Hz and > 22.4 kHz, which hold a share of white noise's energy.
    double lo = 1000.0 * std::pow(2.0, -17.5 / 3.0), hi = 1000.0 * std::pow(2.0, 13.5 / 3.0);
    double covered = (hi - lo) / (FS / 2);
    float got = to_dbfs(sum / frames), want = to_dbfs(energy / frames / N * covered);
    char msg[80];
    std::snprintf(msg, sizeof msg, "%.3f dBFS vs %.3f dBFS", got, want);
    check(std::fabs(got - want) < 0.1f, "parseval_white", msg);
  }

  {  // octaves
    double b[NUM_BANDS], o[NUM_OCTAVES];
    for (size_t i = 0; i < NUM_BANDS; i++) b[i] = i + 1;
    octaves_from_bands(b, o);
    check(o[0] == 9 && o[9] == 90, "octaves", "octave sums wrong");
  }

  {  // float_sums: the per-band float sums against the old double sums, within 1e-5 dB
    uint32_t s = 777;
    auto uniform = [&](std::vector<float> &p) {
      for (float &v : p) {
        s = s * 1664525u + 1013904223u;
        v = (float) ((s >> 8) / 16777216.0 * 1e12);
      }
    };
    auto white = [&](std::vector<float> &p) {
      const size_t n = (p.size() - 1) * 2;
      std::vector<double> x(n);
      for (size_t i = 0; i < n; i++) {
        s = s * 1664525u + 1013904223u;
        x[i] = ((s >> 8) / 16777216.0 * 2 - 1) * 8192.0;
      }
      windowed_power(x, n, p);
    };
    auto music = [&](std::vector<float> &p) {  // tones 60 dB over a quiet floor: wide ranges in a band
      const size_t n = (p.size() - 1) * 2;
      std::vector<double> x(n);
      for (size_t i = 0; i < n; i++) {
        s = s * 1664525u + 1013904223u;
        x[i] = ((s >> 8) / 16777216.0 * 2 - 1) * 10.0 + 12000.0 * std::sin(2 * M_PI * 997.0 * i / 48000.0) +
               3000.0 * std::sin(2 * M_PI * 61.0 * i / 48000.0) + 800.0 * std::sin(2 * M_PI * 7301.0 * i / 48000.0);
      }
      windowed_power(x, n, p);
    };
    const BandMap main4096(4096, 48000.0f), fine_full(4096, 6000.0f), fine_cut(4096, 6000.0f, 10);
    const double w[] = {worst_float_db(map, N, 8, white),           worst_float_db(map, N, 8, music),
                        worst_float_db(main4096, 4096, 64, uniform), worst_float_db(main4096, 4096, 16, white),
                        worst_float_db(main4096, 4096, 16, music),   worst_float_db(fine_full, 4096, 64, uniform),
                        worst_float_db(fine_cut, 4096, 64, uniform), worst_float_db(fine_full, 4096, 16, white)};
    double worst = 0;
    for (double v : w) worst = std::fmax(worst, v);
    char msg[200];
    std::snprintf(msg, sizeof msg, "worst %.2e dB (main 8192 white %.1e music %.1e; 4096 uniform %.1e white %.1e music %.1e; "
                                   "fine uniform %.1e cut %.1e white %.1e)", worst, w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7]);
    std::printf("float sums: %s\n", msg);
    check(worst <= 1e-5, "float_sums", msg);
  }

  {  // fine_cut: a map of thirds 0-9 only sums those thirds exactly as the full map, the rest to 0
    const BandMap full(4096, 6000.0f), cut(4096, 6000.0f, 10);
    bool ok = true;
    for (size_t i = 0; i < NUM_BANDS; i++) {
      const auto &a = full.band(i), &b = cut.band(i);
      if (i >= 10) {
        ok = ok && b.empty();
        continue;
      }
      ok = ok && a.size() == b.size();
      for (size_t k = 0; ok && k < a.size(); k++)
        ok = a[k].bin == b[k].bin && std::memcmp(&a[k].weight, &b[k].weight, sizeof(float)) == 0;
    }
    uint32_t s = 99;
    std::vector<float> p(4097);
    size_t used = 0, all = 0;
    for (size_t i = 0; i < NUM_BANDS; i++) {
      all += full.band(i).size();
      used += cut.band(i).size();
    }
    for (int f = 0; ok && f < 16; f++) {
      for (float &v : p) {
        s = s * 1664525u + 1013904223u;
        v = (float) ((s >> 8) / 16777216.0 * 1e10);
      }
      double a[NUM_BANDS] = {}, b[NUM_BANDS] = {};
      accumulate_bands(p.data(), full, 4096, a);
      accumulate_bands(p.data(), cut, 4096, b);
      ok = std::memcmp(a, b, 10 * sizeof(double)) == 0;
      for (size_t i = 10; i < NUM_BANDS; i++) ok = ok && b[i] == 0.0;
    }
    std::printf("fine map: %zu bins mapped, %zu of them in thirds 0-9\n", all, used);
    check(ok, "fine_cut", "thirds 0-9 differ, or a third above has bins");
  }

  {  // csv
    float v[NUM_BANDS];
    for (auto &d : v) d = -120.0f;
    char out[300];
    size_t n = format_csv(v, NUM_BANDS, out, sizeof out);
    bool ok = n == 216 && std::strncmp(out, "-120.0,-120.0", 13) == 0 && std::strlen(out) == 216;
    char small[10];
    std::memset(small, 'x', sizeof small);
    format_csv(v, NUM_BANDS, small, 10);
    ok = ok && std::strlen(small) <= 9;
    check(ok, "csv", "length or truncation wrong");
  }

  return failures ? 1 : 0;
}
