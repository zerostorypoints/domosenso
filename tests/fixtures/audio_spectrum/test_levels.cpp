// Host test of type 4, levels and background (SPEC-082 Amendment 3): the A, C and K weightings, the
// 1 s levels, LCpeak and crest, momentary loudness, L90 of 60 s, hum, the clip count, the 10 s Home
// Assistant values and the frame. With a path argument it also writes the shared type 4 vectors the
// browser parser decodes; with "bench" it times the levels' work per second of audio.
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <random>
#include <string>
#include <vector>

#include "levels.h"
#include "levels_frame.h"
#include "live_frame.h"
#include "weighting.h"

using namespace audio_spectrum;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #cond); failures++; } } while (0)

static constexpr double FS = 48000.0;

// ---- weightings -------------------------------------------------------------------------------

// IEC 61672-1:2013 Table 3: nominal frequency, A and C weighting (dB), class 1 acceptance limits
// (+, -; 99 = no lower limit). Checked at the exact base-10 frequencies 1000 x 10^(n/10).
struct IecRow { double nominal; int n; double a, c, plus, minus; };
static const IecRow IEC[] = {
    {10, -20, -70.4, -14.3, 3.5, 99}, {12.5, -19, -63.4, -11.2, 3.0, 99}, {16, -18, -56.7, -8.5, 2.5, 4.5},
    {20, -17, -50.5, -6.2, 2.5, 2.5},  {25, -16, -44.7, -4.4, 2.5, 2.0},   {31.5, -15, -39.4, -3.0, 2.0, 2.0},
    {40, -14, -34.6, -2.0, 1.5, 1.5},  {50, -13, -30.2, -1.3, 1.5, 1.5},   {63, -12, -26.2, -0.8, 1.5, 1.5},
    {80, -11, -22.5, -0.5, 1.5, 1.5},  {100, -10, -19.1, -0.3, 1.5, 1.5},  {125, -9, -16.1, -0.2, 1.5, 1.5},
    {160, -8, -13.4, -0.1, 1.5, 1.5},  {200, -7, -10.9, 0.0, 1.5, 1.5},    {250, -6, -8.6, 0.0, 1.4, 1.4},
    {315, -5, -6.6, 0.0, 1.4, 1.4},    {400, -4, -4.8, 0.0, 1.4, 1.4},     {500, -3, -3.2, 0.0, 1.4, 1.4},
    {630, -2, -1.9, 0.0, 1.4, 1.4},    {800, -1, -0.8, 0.0, 1.4, 1.4},     {1000, 0, 0.0, 0.0, 1.1, 1.1},
    {1250, 1, 0.6, 0.0, 1.4, 1.4},     {1600, 2, 1.0, -0.1, 1.6, 1.6},     {2000, 3, 1.2, -0.2, 1.6, 1.6},
    {2500, 4, 1.3, -0.3, 1.6, 1.6},    {3150, 5, 1.2, -0.5, 1.6, 1.6},     {4000, 6, 1.0, -0.8, 1.6, 1.6},
    {5000, 7, 0.5, -1.3, 2.1, 2.1},    {6300, 8, -0.1, -2.0, 2.1, 2.6},    {8000, 9, -1.1, -3.0, 2.1, 3.1},
    {10000, 10, -2.5, -4.4, 2.6, 3.6}, {12500, 11, -4.3, -6.2, 3.0, 6.0},  {16000, 12, -6.6, -8.5, 3.5, 17.0},
    {20000, 13, -9.3, -11.2, 4.0, 99},
};

// The analogue IEC weightings (Annex E), the 1 kHz normalisation included.
static double iec_a_db(double f) {
  const double f1 = 20.598997, f2 = 107.65265, f3 = 737.86223, f4 = 12194.217;
  auto ra = [&](double x) {
    const double x2 = x * x;
    return f4 * f4 * x2 * x2 / ((x2 + f1 * f1) * std::sqrt((x2 + f2 * f2) * (x2 + f3 * f3)) * (x2 + f4 * f4));
  };
  return 20.0 * std::log10(ra(f) / ra(1000.0));
}
static double iec_c_db(double f) {
  const double f1 = 20.598997, f4 = 12194.217;
  auto rc = [&](double x) { const double x2 = x * x; return f4 * f4 * x2 / ((x2 + f1 * f1) * (x2 + f4 * f4)); };
  return 20.0 * std::log10(rc(f) / rc(1000.0));
}

// The RMS gain in dB of a weighting run on a sine, measured after it settled (whole periods).
template<int N> static double measured_db(Weighting<N> w, double f, double seconds = 1.0) {
  w.reset();
  const int settle = (int) FS / 2;
  const int periods = (int) std::max(1.0, std::floor(f * seconds));
  const int n = (int) std::lround(periods * FS / f);
  double in = 0, out = 0;
  for (int i = 0; i < settle + n; i++) {
    const double x = 1000.0 * std::sin(2.0 * M_PI * f * i / FS);
    const double y = w.process((float) x);
    if (i >= settle) { in += x * x; out += y * y; }
  }
  return 10.0 * std::log10(out / in);
}

static void test_a_and_c_weighting() {
  const AWeighting a = a_weighting(FS);
  const CWeighting c = c_weighting(FS);
  double worst_a = 0, worst_c = 0;
  for (const IecRow &r : IEC) {
    const double f = 1000.0 * std::pow(10.0, r.n / 10.0);
    const double ga = a.gain_db(f, FS), gc = c.gain_db(f, FS);
    const double da = ga - r.a, dc = gc - r.c;
    if (!(da <= r.plus && da >= -r.minus)) std::printf("  A at %g Hz: %.2f dB, table %.1f\n", r.nominal, ga, r.a);
    if (!(dc <= r.plus && dc >= -r.minus)) std::printf("  C at %g Hz: %.2f dB, table %.1f\n", r.nominal, gc, r.c);
    CHECK(da <= r.plus && da >= -r.minus);
    CHECK(dc <= r.plus && dc >= -r.minus);
    // Where the bilinear transform does not bend the curve: the analogue formula within 0.05 dB
    // up to 4 kHz (the table itself is rounded to 0.1 dB).
    if (r.nominal >= 10 && r.nominal <= 4000) {
      worst_a = std::max(worst_a, std::fabs(ga - iec_a_db(f)));
      worst_c = std::max(worst_c, std::fabs(gc - iec_c_db(f)));
    }
  }
  std::printf("  A, C against the analogue curve 10 Hz-4 kHz: worst %.3f dB, %.3f dB; at 10/12.5/16 kHz A %.2f %.2f %.2f\n",
              worst_a, worst_c, a.gain_db(1000.0 * std::pow(10.0, 1.0), FS), a.gain_db(1000.0 * std::pow(10.0, 1.1), FS),
              a.gain_db(1000.0 * std::pow(10.0, 1.2), FS));
  CHECK(worst_a < 0.05 && worst_c < 0.05);
  CHECK(std::fabs(a.gain_db(1000.0, FS)) < 0.001 && std::fabs(c.gain_db(1000.0, FS)) < 0.001);
  // The float sections as they run: a sine in, its RMS out, as the analytic gain says.
  for (double f : {31.6227766, 100.0, 1000.0, 3981.07, 10000.0}) {
    CHECK(std::fabs(measured_db(a, f) - a.gain_db(f, FS)) < 0.02);
    CHECK(std::fabs(measured_db(c, f) - c.gain_db(f, FS)) < 0.02);
  }
}

// ITU-R BS.1770-4's K weighting at 48 kHz: its published coefficients against the filters they
// come from (a high shelf and the RLB high-pass, the parameters as derived from the standard's
// coefficients), its +0.691 dB at 997 Hz that the -0.691 of the loudness formula cancels, and the
// shelf's +4 dB above 2 kHz.
static void test_k_weighting() {
  const KWeighting k = k_weighting();
  const double shelf_g = 3.999843853973347, shelf_f = 1681.974450955533, shelf_q = 0.7071752369554196;
  const double hp_f = 38.13547087602444, hp_q = 0.5003270373238773;
  double K = std::tan(M_PI * shelf_f / FS);
  const double vh = std::pow(10.0, shelf_g / 20.0), vb = std::pow(vh, 0.4996667741545416);
  double a0 = 1.0 + K / shelf_q + K * K;
  const double s1[5] = {(vh + vb * K / shelf_q + K * K) / a0, 2.0 * (K * K - vh) / a0,
                        (vh - vb * K / shelf_q + K * K) / a0, 2.0 * (K * K - 1.0) / a0, (1.0 - K / shelf_q + K * K) / a0};
  K = std::tan(M_PI * hp_f / FS);
  a0 = 1.0 + K / hp_q + K * K;
  const double s2[5] = {1.0, -2.0, 1.0, 2.0 * (K * K - 1.0) / a0, (1.0 - K / hp_q + K * K) / a0};
  const WeightingSection *s = k.s;
  const double got1[5] = {s[0].b0, s[0].b1, s[0].b2, s[0].a1, s[0].a2};
  const double got2[5] = {s[1].b0, s[1].b1, s[1].b2, s[1].a1, s[1].a2};
  for (int i = 0; i < 5; i++) {
    CHECK(std::fabs(got1[i] - s1[i]) < 1e-6);
    CHECK(std::fabs(got2[i] - s2[i]) < 1e-6);
  }
  const double at997 = k.gain_db(997.0, FS);
  std::printf("  K at 997 Hz %.3f dB, 20 Hz %.2f, 100 Hz %.2f, 10 kHz %.2f\n", at997, k.gain_db(20.0, FS),
              k.gain_db(100.0, FS), k.gain_db(10000.0, FS));
  CHECK(std::fabs(at997 + K_OFFSET_DB) < 0.005);
  CHECK(std::fabs(k.gain_db(10000.0, FS) - 4.0) < 0.1);
  CHECK(std::fabs(measured_db(k, 997.0) - at997) < 0.02);
  // The RLB high-pass (38 Hz, Q 0.5): about -1.1 dB at 100 Hz, -13 dB at 20 Hz.
  CHECK(k.gain_db(20.0, FS) < -12.0 && k.gain_db(100.0, FS) > -1.5 && k.gain_db(100.0, FS) < -0.8);
}

// ---- 1 s levels -------------------------------------------------------------------------------

static std::vector<int16_t> sine(double f, double amplitude, double seconds, double phase = 0.0) {
  std::vector<int16_t> v((size_t) std::lround(seconds * FS));
  for (size_t i = 0; i < v.size(); i++) {
    double x = amplitude * std::sin(2.0 * M_PI * f * (double) i / FS + phase);
    x = std::round(x);
    v[i] = (int16_t) (x > 32767 ? 32767 : (x < -32768 ? -32768 : x));
  }
  return v;
}

static void push_all(Levels &lv, const std::vector<int16_t> &s, std::vector<LevelsSecond> &out) {
  // Odd chunks, as the worker's reads come.
  size_t i = 0, chunk = 1000;
  while (i < s.size()) {
    const size_t n = std::min(chunk, s.size() - i);
    lv.push(s.data() + i, n);
    LevelsSecond sec;
    while (lv.take(sec)) out.push_back(sec);
    i += n;
    chunk = chunk == 1000 ? 2048 : (chunk == 2048 ? 333 : 1000);
  }
}

static void test_levels_of_a_sine() {
  Levels lv;
  std::vector<LevelsSecond> out;
  // A 1 kHz sine at -20 dBFS peak: -23.01 dB in every weighting (0 dB at 1 kHz), peak -20 dB.
  const double amp = 32768.0 * 0.1;
  push_all(lv, sine(1000.0, amp, 3.0), out);
  CHECK(out.size() == 3);
  const LevelsSecond &s = out.back();
  std::printf("  1 kHz -20 dBFS peak: LAeq %.2f LCeq %.2f LCpeak %.2f loudness %.2f (max %.2f) L90 %.2f clips %u\n",
              s.laeq, s.lceq, s.lcpeak, s.loudness, s.loudness_max, s.l90, s.clips);
  CHECK(std::fabs(s.laeq - -23.01f) < 0.05f);
  CHECK(std::fabs(s.lceq - -23.01f) < 0.05f);
  CHECK(std::fabs(s.lcpeak - -20.0f) < 0.05f);
  CHECK(std::fabs((s.lcpeak - s.lceq) - 3.01f) < 0.05f);  // a sine's crest
  // Loudness: K at 1 kHz is +0.69 dB, the formula's -0.691 takes it back off.
  CHECK(std::fabs(s.loudness - -23.01f) < 0.05f);
  CHECK(std::fabs(s.loudness_max - s.loudness) < 0.05f);
  CHECK(std::fabs(s.l90 - s.laeq) < 0.01f);
  CHECK(s.clips == 0);

  // A at 100 Hz: -19.1 dB below C (-0.3); the 1 s Leq takes it.
  Levels lv2;
  out.clear();
  push_all(lv2, sine(100.0, amp, 2.0), out);
  CHECK(out.size() == 2);
  CHECK(std::fabs((out[1].laeq - out[1].lceq) - (-19.1f - -0.3f)) < 0.2f);

  // Silence: no value is a number that looks real; -inf dB, no clips.
  Levels lv3;
  out.clear();
  push_all(lv3, std::vector<int16_t>(48000, 0), out);
  CHECK(out.size() == 1 && std::isinf(out[0].laeq) && out[0].laeq < 0 && out[0].clips == 0);
}

// The momentary loudness: the 400 ms ending at the second's end; its maximum over the second at
// every 100 ms step.
static void test_momentary() {
  Levels lv;
  std::vector<LevelsSecond> out;
  std::vector<int16_t> s = sine(1000.0, 3276.8, 1.0);
  // A 300 ms burst 14 dB louder (5 x) at 200-500 ms: the maximum sees it, the 400 ms that end the second
  // do not.
  for (size_t i = 9600; i < 9600 + 14400; i++) s[i] = (int16_t) std::lround(5.0 * 3276.8 * std::sin(2.0 * M_PI * 1000.0 * i / FS));
  push_all(lv, s, out);
  CHECK(out.size() == 1);
  std::printf("  burst: loudness at the end %.2f, max %.2f\n", out[0].loudness, out[0].loudness_max);
  CHECK(std::fabs(out[0].loudness - -23.01f) < 0.1f);
  // 300 of 400 ms at 25 x the power: 10 log10((3 x 25 + 1) / 4) = +12.79 dB above.
  CHECK(std::fabs(out[0].loudness_max - (-23.01f + 12.79f)) < 0.1f);
}

static void test_clips() {
  Levels lv;
  std::vector<LevelsSecond> out;
  // A sine twice full scale, clamped: count the samples at +-full scale.
  std::vector<int16_t> s = sine(997.0, 65536.0, 1.0);
  uint32_t want = 0;
  for (int16_t v : s) want += (v == 32767 || v == -32768) ? 1 : 0;
  push_all(lv, s, out);
  std::printf("  clipped sine: %u clips (%u at full scale)\n", out.empty() ? 0 : out[0].clips, want);
  CHECK(out.size() == 1 && out[0].clips == want && want > 30000);
  // Just below full scale: none.
  Levels lv2;
  out.clear();
  push_all(lv2, sine(997.0, 32766.0, 1.0), out);
  CHECK(out.size() == 1 && out[0].clips == 0);
}

// ---- L90 ----------------------------------------------------------------------------------------

static void test_l90() {
  Background bg;
  CHECK(std::isnan(bg.l90()));
  bg.push(50.0f);
  CHECK(bg.l90() == 50.0f);
  // 1..60 in a scrambled order: the 10th percentile of 60 values is the 7th lowest (6 below it).
  for (int i = 0; i < 60; i++) bg.push((float) (1 + (i * 37) % 60));
  std::printf("  L90 of 1..60: %.1f\n", bg.l90());
  CHECK(bg.l90() == 7.0f);
  // Only the last 60 count: 1..100 leaves 41..100.
  Background last;
  for (int i = 1; i <= 100; i++) last.push((float) i);
  CHECK(last.l90() == 47.0f);
  // A loud minute with more than 10 % quiet seconds: L90 is the quiet level.
  Background m;
  for (int i = 0; i < 60; i++) m.push(i % 8 == 3 ? 30.0f : 70.0f);
  CHECK(m.l90() == 30.0f);
  for (int i = 0; i < 60; i++) m.push(i % 20 == 3 ? 30.0f : 70.0f);  // 5 %: no longer
  CHECK(m.l90() == 70.0f);
  // Through Levels: a steady level's L90 is that level; then louder seconds do not move it at once.
  Levels lv;
  std::vector<LevelsSecond> out;
  push_all(lv, sine(1000.0, 3276.8, 10.0), out);
  push_all(lv, sine(1000.0, 32768.0 * 0.5, 2.0), out);
  CHECK(out.size() == 12);
  CHECK(std::fabs(out[11].l90 - -23.01f) < 0.05f && out[11].laeq > -10.0f);
}

// ---- hum ----------------------------------------------------------------------------------------

// Power per bin of a 4096-point Hann FFT of x (6 kHz), bins 0..HUM_TOP, by a direct DFT.
static void power_bins(const std::vector<double> &x, size_t start, std::vector<float> &power) {
  const size_t n = 4096;
  power.assign(Hum::TOP_BIN + 1, 0.0f);
  for (size_t k = 0; k <= Hum::TOP_BIN; k++) {
    double re = 0, im = 0;
    for (size_t i = 0; i < n; i++) {
      const double w = 0.5 - 0.5 * std::cos(2.0 * M_PI * (double) i / (double) n);
      const double v = x[start + i] * w;
      re += v * std::cos(2.0 * M_PI * (double) (k * i) / (double) n);
      im -= v * std::sin(2.0 * M_PI * (double) (k * i) / (double) n);
    }
    power[k] = (float) (re * re + im * im);
  }
}

static void test_hum() {
  CHECK(Hum::bin(0) == 34 && Hum::bin(1) == 68 && Hum::bin(2) == 102);
  // 50 Hz (amplitude A) in white noise (sigma) at 6 kHz: the tone's bin over a noise bin is
  // (A N / 4)^2 / (sigma^2 x 3N/8) = A^2 N / (6 sigma^2) for N = 4096 (Hann: sum w = N/2, sum w^2 = 3N/8).
  const double amp = 100.0, sigma = 100.0;
  const double want50 = 10.0 * std::log10(amp * amp * 4096.0 / (6.0 * sigma * sigma));
  std::mt19937 rng(7);
  std::normal_distribution<double> noise(0.0, sigma);
  const size_t frames = 12, hop = 512;
  std::vector<double> x(4096 + frames * hop);
  for (size_t i = 0; i < x.size(); i++) x[i] = amp * std::sin(2.0 * M_PI * 50.0 * (double) i / 6000.0) + noise(rng);
  Hum hum;
  float out[3];
  CHECK(!hum.take(out));  // no frame: nothing
  std::vector<float> power;
  for (size_t f = 0; f < frames; f++) {
    power_bins(x, f * hop, power);
    hum.add_frame(power.data());
  }
  CHECK(hum.take(out));
  std::printf("  hum 50/100/150: %.2f %.2f %.2f dB (50 Hz expected %.2f)\n", out[0], out[1], out[2], want50);
  CHECK(std::fabs(out[0] - want50) < 1.0);
  // Noise alone at 100 and 150 Hz: the largest of three bins over the mean of four, a few dB.
  CHECK(out[1] > -3.0f && out[1] < 6.0f && out[2] > -3.0f && out[2] < 6.0f);
  CHECK(!hum.take(out));  // taken: the next second starts empty

  // Mains far off (50.4 Hz, its third harmonic at 151.2 Hz, 0.8 bins from the nominal bin): still
  // found, within the noise estimate's spread and the Hann window's scalloping.
  for (size_t i = 0; i < x.size(); i++) x[i] = amp * std::sin(2.0 * M_PI * 151.2 * (double) i / 6000.0) + noise(rng);
  for (size_t f = 0; f < frames; f++) {
    power_bins(x, f * hop, power);
    hum.add_frame(power.data());
  }
  CHECK(hum.take(out));
  std::printf("  hum at 151.2 Hz: %.2f dB\n", out[2]);
  CHECK(std::fabs(out[2] - want50) < 2.0f);
}

// ---- the 10 s values for Home Assistant ----------------------------------------------------------

static LevelsSecond second(float laeq, float lceq, float lcpeak, float loud, float loud_max, float l90, uint32_t clips) {
  LevelsSecond s;
  s.laeq = laeq;
  s.lceq = lceq;
  s.lcpeak = lcpeak;
  s.loudness = loud;
  s.loudness_max = loud_max;
  s.l90 = l90;
  s.clips = clips;
  return s;
}

static void test_ten_seconds() {
  LevelsTen ten;
  TenSeconds t;
  const float hum[3] = {10.0f, 20.0f, 5.0f};
  const float offset = 100.0f;
  for (int i = 0; i < 9; i++) {
    // LCpeak -30 except second 4 (-12); LCeq -40 throughout; loudness max -35 except second 6 (-25).
    CHECK(!ten.add(second(-45.0f, -40.0f, i == 4 ? -12.0f : -30.0f, -41.0f, i == 6 ? -25.0f : -35.0f, -50.0f + i, i == 2 ? 7 : 0),
                   hum, offset, t));
  }
  const float hum10[3] = {12.0f, NAN, 5.0f};
  CHECK(ten.add(second(-45.0f, -40.0f, -30.0f, -41.0f, -35.0f, -42.0f, 3), hum10, offset, t));
  std::printf("  10 s: c_peak %.1f crest %.1f loudness %.1f background %.1f hum %.1f clipping %u\n", t.c_peak, t.crest,
              t.loudness, t.background, t.hum, t.clipping);
  CHECK(std::fabs(t.c_peak - 88.0f) < 1e-4f);      // the 10 s maximum, in dB SPL
  CHECK(std::fabs(t.crest - 28.0f) < 1e-3f);       // that peak over the 10 s LCeq (60 dB SPL)
  CHECK(std::fabs(t.loudness - 75.0f) < 1e-4f);    // the largest momentary loudness
  CHECK(std::fabs(t.background - 58.0f) < 1e-4f);  // the newest L90
  // Hum: the loudest harmonic of the 10 s means; a second without a value does not count.
  CHECK(std::fabs(t.hum - 20.0f) < 1e-4f);
  CHECK(t.clipping == 10);
  // The next 10 s start afresh.
  for (int i = 0; i < 9; i++) CHECK(!ten.add(second(-45, -40, -30, -41, -35, -50, 0), hum, offset, t));
  CHECK(ten.add(second(-45, -40, -30, -41, -35, -50, 0), hum, offset, t));
  CHECK(std::fabs(t.c_peak - 70.0f) < 1e-4f && t.clipping == 0);
  // No hum value in 10 s: NaN, not a number that looks real.
  const float none[3] = {NAN, NAN, NAN};
  for (int i = 0; i < 10; i++) ten.add(second(-45, -40, -30, -41, -35, -50, 0), none, offset, t);
  CHECK(std::isnan(t.hum));
}

// ---- the frame -----------------------------------------------------------------------------------

static void test_frame() {
  CHECK(LIVE_TYPE4 == 41 && LEVELS_PAYLOAD == 22);
  LevelsValues v;
  v.laeq = 62.34f; v.lceq = 70.05f; v.lcpeak = 91.26f; v.crest = 21.21f; v.loudness = 63.0f; v.l90 = 41.95f;
  v.hum50 = 12.3f; v.hum100 = -1.25f; v.hum150 = NAN; v.clips = 70000; v.spl_offset = 93.27f;
  uint8_t out[LIVE_TYPE4];
  encode_live_header(out, 4, 513, 1234567, 99u, 0x01);
  CHECK(encode_levels(out, v) == 41);
  CHECK(out[3] == 4);
  // laeq at 19: 623 = 0x026f.
  CHECK(out[19] == 0x6f && out[20] == 0x02);
  LevelsFrame f;
  CHECK(decode_levels(out, 41, f));
  CHECK(f.seq == 513 && f.grid == 1234567 && f.flags == 1);
  CHECK(f.laeq == 623 && f.lceq == 701 && f.lcpeak == 913 && f.crest == 212 && f.loudness == 630 && f.l90 == 420);
  CHECK(f.hum50 == 123 && f.hum100 == -13 && f.hum150 == LEVELS_NO_VALUE);
  CHECK(f.clips == 65535 && f.spl_offset == 933);
  // Out of range and silence: the field's ends; NaN is the one "no value".
  CHECK(db10_field(-INFINITY) == -32767 && db10_field(INFINITY) == 32767 && db10_field(5000.0f) == 32767);
  CHECK(db10_field(NAN) == LEVELS_NO_VALUE && db10_field(-0.04f) == 0 && db10_field(-0.05f) == -1);
  // Too short, another type: refused; longer (a later field): read.
  CHECK(!decode_levels(out, 40, f));
  uint8_t longer[48] = {};
  std::memcpy(longer, out, 41);
  CHECK(decode_levels(longer, 48, f) && f.spl_offset == 933);
  out[3] = 3;
  CHECK(!decode_levels(out, 41, f));
}

// The values a second turns into for the frame: SPL by the offset for levels, as they are for crest
// and hum, the offset carried; an unknown offset (NaN, Home Assistant not connected) is 0.
static void test_values() {
  const LevelsSecond s = second(-40.0f, -35.0f, -20.0f, -38.0f, -30.0f, -45.0f, 4);
  const float hum[3] = {6.0f, NAN, 1.0f};
  LevelsValues v = levels_values(s, hum, 90.0f);
  CHECK(v.laeq == 50.0f && v.lceq == 55.0f && v.lcpeak == 70.0f && v.crest == 15.0f && v.loudness == 52.0f);
  CHECK(v.l90 == 45.0f && v.hum50 == 6.0f && std::isnan(v.hum100) && v.clips == 4 && v.spl_offset == 90.0f);
  v = levels_values(s, hum, NAN);
  CHECK(v.laeq == -40.0f && v.spl_offset == 0.0f);
}

// ---- shared vectors ------------------------------------------------------------------------------

static void write_vectors(const char *path) {
  struct V { uint16_t seq; int64_t grid; uint32_t send_tsf; uint8_t flags; LevelsValues v; };
  std::vector<V> vs(3);
  vs[0] = {11, 184723202, 2309737967u, 1, {}};
  vs[0].v = {54.36f, 61.04f, 83.71f, 22.67f, 55.12f, 38.95f, 3.2f, 7.84f, 1.06f, 0, 94.3f};
  vs[1] = {65535, -1, 1234u, 0, {}};  // no clock, no offset yet (dBFS), no hum value yet, clips
  vs[1].v = {-31.2f, -24.66f, -0.04f, 24.62f, -30.05f, -48.33f, NAN, NAN, NAN, 1234, 0.0f};
  vs[2] = {300, 184723300, 4294967295u, 1, {}};  // silence-ish, a negative hum, the offset's sign
  vs[2].v = {18.0f, 25.5f, 40.25f, 14.75f, 17.0f, 17.9f, -2.5f, 0.0f, 31.0f, 65535, -3.5f};
  std::FILE *f = std::fopen(path, "w");
  if (f == nullptr) { std::printf("FAIL cannot write %s\n", path); failures++; return; }
  auto db = [&](int16_t raw) {
    if (raw == LEVELS_NO_VALUE) { std::fprintf(f, "null"); return; }
    std::fprintf(f, "%.1f", (double) raw / 10.0);
  };
  std::fprintf(f, "[\n");
  for (size_t i = 0; i < vs.size(); i++) {
    uint8_t out[LIVE_TYPE4];
    encode_live_header(out, 4, vs[i].seq, vs[i].grid, vs[i].send_tsf, vs[i].flags);
    const size_t len = encode_levels(out, vs[i].v);
    LevelsFrame d;
    CHECK(decode_levels(out, len, d));
    std::fprintf(f, "  {\"hex\": \"");
    for (size_t k = 0; k < len; k++) std::fprintf(f, "%02x", out[k]);
    std::fprintf(f, "\",\n    \"type\": 4, \"seq\": %u, \"grid\": %lld, \"send_tsf\": %u, \"flags\": %u,\n    ", d.seq,
                 (long long) d.grid, d.send_tsf, d.flags);
    const char *names[9] = {"laeq", "lceq", "lcpeak", "crest", "loudness", "l90", "hum50", "hum100", "hum150"};
    const int16_t vals[9] = {d.laeq, d.lceq, d.lcpeak, d.crest, d.loudness, d.l90, d.hum50, d.hum100, d.hum150};
    for (int k = 0; k < 9; k++) {
      std::fprintf(f, "\"%s\": ", names[k]);
      db(vals[k]);
      std::fprintf(f, ", ");
    }
    std::fprintf(f, "\"clips\": %u, \"spl_offset\": %.1f}%s\n", d.clips, (double) d.spl_offset / 10.0,
                 i + 1 < vs.size() ? "," : "");
  }
  std::fprintf(f, "]\n");
  std::fclose(f);
}

// ---- cost ----------------------------------------------------------------------------------------

static void bench() {
  std::vector<int16_t> s = sine(440.0, 8000.0, 10.0);
  std::mt19937 rng(3);
  std::uniform_int_distribution<int> d(-2000, 2000);
  for (auto &v : s) v = (int16_t) (v + d(rng));
  Levels lv;
  LevelsSecond sec;
  const auto t0 = std::chrono::steady_clock::now();
  for (size_t i = 0; i < s.size(); i += 2048) {
    lv.push(s.data() + i, std::min<size_t>(2048, s.size() - i));
    while (lv.take(sec)) {}
  }
  const auto t1 = std::chrono::steady_clock::now();
  Hum hum;
  std::vector<float> power(Hum::TOP_BIN + 1, 1.0f);
  float out[3];
  for (int i = 0; i < 1200; i++) {
    hum.add_frame(power.data());
    if (i % 12 == 11) hum.take(out);
  }
  const auto t2 = std::chrono::steady_clock::now();
  std::printf("  bench (host): levels %.1f us per second of audio, hum %.2f us per frame (last laeq %.1f)\n",
              std::chrono::duration<double, std::micro>(t1 - t0).count() / 10.0,
              std::chrono::duration<double, std::micro>(t2 - t1).count() / 1200.0, sec.laeq);
}

// Task 3c review minors: an unavailable offset must not drop the levels to dBFS (a 100 dB dip in the
// history), and a harmonic over silent neighbours has no ratio.
static void test_robustness() {
  CHECK(std::isnan(spl_offset_update(NAN, NAN)));          // nothing known yet
  CHECK(spl_offset_update(NAN, 98.5f) == 98.5f);
  CHECK(spl_offset_update(98.5f, NAN) == 98.5f);           // Home Assistant unavailable: keep it
  CHECK(spl_offset_update(98.5f, INFINITY) == 98.5f);
  CHECK(spl_offset_update(98.5f, 97.0f) == 97.0f);
  Hum hum;
  std::vector<float> power(Hum::TOP_BIN + 1, 0.0f);
  for (int h = 0; h < Hum::HARMONICS; h++) power[Hum::bin(h)] = 5.0f;  // a peak, no neighbour noise
  hum.add_frame(power.data());
  float out[3];
  CHECK(hum.take(out));
  for (int h = 0; h < Hum::HARMONICS; h++) CHECK(std::isnan(out[h]));
}

// ---- the levels loop's shape (cpu-load-analysis F3) ---------------------------------------------

// Levels as it was before its loop was split at the 100 ms block: the sections called per sample on
// the object's own state, the block check inside the loop. The reference the split loop is held to.
class OldLevels {
 public:
  OldLevels() : a_(a_weighting(LEVEL_RATE)), c_(c_weighting(LEVEL_RATE)), k_(k_weighting()) {}
  void push(const int16_t *in, size_t n) {
    for (size_t i = 0; i < n; i++) {
      const int16_t raw = in[i];
      if (raw >= 32767 || raw <= -32768) this->clips_++;
      const float x = (float) raw;
      const float a = this->a_.process(x);
      const float c = this->c_.process(x);
      const float k = this->k_.process(x);
      this->block_a_ += a * a;
      this->block_c_ += c * c;
      this->block_k_ += k * k;
      const float ac = std::fabs(c);
      if (ac > this->peak_) this->peak_ = ac;
      if (++this->n_ == LEVEL_BLOCK) this->end_block_();
    }
  }
  bool take(LevelsSecond &out) {
    if (!this->ready_) return false;
    out = this->done_;
    this->ready_ = false;
    return true;
  }
  std::vector<float> blocks;  // every block's A, C and K sums and the peak so far, in order

 private:
  void end_block_() {
    blocks.insert(blocks.end(), {this->block_a_, this->block_c_, this->block_k_, this->peak_});
    this->n_ = 0;
    this->sec_a_ += this->block_a_;
    this->sec_c_ += this->block_c_;
    this->k_ms_[this->k_pos_] = (double) this->block_k_ / LEVEL_BLOCK;
    this->k_pos_ = (this->k_pos_ + 1) % MOMENTARY_BLOCKS;
    if (this->k_count_ < MOMENTARY_BLOCKS) this->k_count_++;
    this->block_a_ = this->block_c_ = this->block_k_ = 0.0f;
    if (this->k_count_ == MOMENTARY_BLOCKS) {
      double ms = 0;
      for (int i = 0; i < MOMENTARY_BLOCKS; i++) ms += this->k_ms_[i];
      this->momentary_ = ms_dbfs(ms / MOMENTARY_BLOCKS) + K_OFFSET_DB;
      if (std::isnan(this->momentary_max_) || this->momentary_ > this->momentary_max_)
        this->momentary_max_ = this->momentary_;
    }
    if (++this->blocks_ == LEVEL_BLOCKS) this->end_second_();
  }
  void end_second_() {
    this->blocks_ = 0;
    LevelsSecond s;
    s.laeq = ms_dbfs(this->sec_a_ / LEVEL_RATE);
    s.lceq = ms_dbfs(this->sec_c_ / LEVEL_RATE);
    s.lcpeak = this->peak_ > 0.0f ? 20.0f * std::log10(this->peak_ / 32768.0f) : -INFINITY;
    s.loudness = this->momentary_;
    s.loudness_max = this->momentary_max_;
    s.clips = this->clips_;
    this->bg_.push(s.laeq);
    s.l90 = this->bg_.l90();
    this->done_ = s;
    this->ready_ = true;
    this->sec_a_ = this->sec_c_ = 0.0;
    this->peak_ = 0.0f;
    this->clips_ = 0;
    this->momentary_max_ = NAN;
  }
  AWeighting a_;
  CWeighting c_;
  KWeighting k_;
  float block_a_{0}, block_c_{0}, block_k_{0};
  float peak_{0};
  int n_{0};
  int blocks_{0};
  double sec_a_{0}, sec_c_{0};
  double k_ms_[MOMENTARY_BLOCKS]{};
  int k_pos_{0};
  int k_count_{0};
  float momentary_{NAN};
  float momentary_max_{NAN};
  uint32_t clips_{0};
  Background bg_;
  LevelsSecond done_;
  bool ready_{false};
};

static bool same_second(const LevelsSecond &a, const LevelsSecond &b) {
  return std::memcmp(&a.laeq, &b.laeq, 4) == 0 && std::memcmp(&a.lceq, &b.lceq, 4) == 0 &&
         std::memcmp(&a.lcpeak, &b.lcpeak, 4) == 0 && std::memcmp(&a.loudness, &b.loudness, 4) == 0 &&
         std::memcmp(&a.loudness_max, &b.loudness_max, 4) == 0 && std::memcmp(&a.l90, &b.l90, 4) == 0 &&
         a.clips == b.clips;
}

// The split loop gives the same seconds, bit for bit, as the old loop, and the same for any read
// chunk size: 1, 7, 2048 (the worker's hop), 4799, 4800 (one block) and 4801 samples.
static void test_levels_split() {
  // 12 s: noise, tones, a few clipped samples, a quiet stretch with a fall.
  const size_t N = 12 * 48000;
  std::mt19937 rng(5);
  std::normal_distribution<float> noise(0.0f, 500.0f);
  std::vector<int16_t> in(N);
  for (size_t i = 0; i < N; i++) {
    const double t = (double) i / FS;
    const double g = t < 8.0 ? 1.0 : std::exp(-(t - 8.0) * 3.0);
    double v = g * (noise(rng) + 9000.0 * std::sin(2 * M_PI * 63.0 * t) + 6000.0 * std::sin(2 * M_PI * 2500.0 * t));
    if (i % 50000 == 17) v = 40000.0;
    in[i] = (int16_t) std::lround(std::max(-32768.0, std::min(32767.0, v)));
  }
  auto run_new = [&](size_t chunk) {
    Levels lv;
    std::vector<LevelsSecond> out;
    for (size_t i = 0; i < N; i += chunk) {
      lv.push(in.data() + i, std::min(chunk, N - i));
      LevelsSecond s;
      while (lv.take(s)) out.push_back(s);
    }
    return out;
  };
  auto run_old = [&](size_t chunk, std::vector<float> *blocks = nullptr) {
    OldLevels lv;
    std::vector<LevelsSecond> out;
    for (size_t i = 0; i < N; i += chunk) {
      lv.push(in.data() + i, std::min(chunk, N - i));
      LevelsSecond s;
      while (lv.take(s)) out.push_back(s);
    }
    if (blocks) *blocks = lv.blocks;
    return out;
  };
  auto same = [](const std::vector<LevelsSecond> &a, const std::vector<LevelsSecond> &b) {
    if (a.size() != b.size()) return false;
    for (size_t i = 0; i < a.size(); i++)
      if (!same_second(a[i], b[i])) return false;
    return true;
  };
  std::vector<float> ref_blocks;
  const auto ref = run_old(2048, &ref_blocks);
  CHECK(ref.size() == 12);
  uint32_t clips = 0;
  for (const LevelsSecond &s : ref) clips += s.clips;
  CHECK(clips > 0);
  for (size_t chunk : {(size_t) 1, (size_t) 7, (size_t) 2048, (size_t) 4799, (size_t) 4800, (size_t) 4801}) {
    std::vector<float> blocks;
    const auto old = run_old(chunk, &blocks);
    CHECK(same(run_new(chunk), old));  // the split loop against the old one, same chunks
    CHECK(same(old, ref));             // and the old loop never depended on the chunks
    CHECK(blocks.size() == ref_blocks.size() &&
          std::memcmp(blocks.data(), ref_blocks.data(), blocks.size() * sizeof(float)) == 0);
  }
  std::printf("  levels split loop: %zu seconds (%zu blocks), identical to the old loop and across chunk sizes\n",
              ref.size(), ref_blocks.size() / 4);
}

int main(int argc, char **argv) {
  test_levels_split();
  test_robustness();
  test_a_and_c_weighting();
  test_k_weighting();
  test_levels_of_a_sine();
  test_momentary();
  test_clips();
  test_l90();
  test_hum();
  test_ten_seconds();
  test_frame();
  test_values();
  if (argc > 1 && std::string(argv[1]) == "bench") bench();
  else if (argc > 1) write_vectors(argv[1]);
  if (failures == 0) std::printf("ok levels\n");
  return failures == 0 ? 0 : 1;
}
