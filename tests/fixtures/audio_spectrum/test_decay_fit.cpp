// Host test of type 3, blind decay (SPEC-082 Amendment 3): the octave envelopes, the event rule,
// the EDT/T20 fit, the noise floor, the filter-ringing floor, the Home Assistant statistics and the
// frame (the firmware sends octaves only; kind 1 is reserved, with one hand-built vector for
// decoders). With a path argument it also writes the shared type 3 vectors the browser parser
// decodes.
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <random>
#include <string>
#include <vector>

#include "board_type.h"
#include "decay_fit.h"
#include "decay_frame.h"
#include "decimator.h"
#include "live_frame.h"

using namespace audio_spectrum;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #cond); failures++; } } while (0)

static bool within(double got, double want, double rel) { return std::fabs(got - want) <= rel * std::fabs(want); }

// ---- the envelope script: levels in dB per 10 ms frame, fed to push_envelope ------------------

struct Script {
  std::vector<float> db;
  void hold(float level, double seconds) {
    for (int i = 0, n = (int) std::lround(seconds * 100.0); i < n; i++) db.push_back(level);
  }
  // From `from` down at 60 dB per t60 seconds until `floor`, which it then stays at for `after` s.
  void decay(float from, double t60, float floor, double after) {
    for (int i = 1;; i++) {
      const float v = from - (float) (60.0 * (i * 0.01) / t60);
      if (v <= floor) break;
      db.push_back(v);
    }
    hold(floor, after);
  }
};

static const int64_t T0 = 1000000000000LL;  // a TSF µs value as a board sees it

static std::vector<DecayEvent> run_script(DecayDetector &d, int band, const Script &s, float noise_db, unsigned seed) {
  std::mt19937 rng(seed);
  std::normal_distribution<float> n(0.0f, noise_db);
  std::vector<DecayEvent> out;
  for (size_t i = 0; i < s.db.size(); i++) {
    d.push_envelope(band, s.db[i] + (noise_db > 0 ? n(rng) : 0.0f), T0 + (int64_t) i * 10000);
    DecayEvent e;
    while (d.take(e)) out.push_back(e);
  }
  return out;
}

// Quiet lead-in (the background, long enough for the noise floor's first window), a held level, the decay to the background, quiet after.
static Script note(float level, double hold_s, double t60, float background) {
  Script s;
  s.hold(background, 5.0);  // the noise floor's first 5 s window
  s.hold(level, hold_s);
  s.decay(level, t60, background, 1.0);
  return s;
}

static void test_t60_table() {
  for (int band : {5, 6}) {  // 500 Hz, 1 kHz
    for (double t60 : {0.25, 0.5, 1.0, 1.5}) {
      DecayDetector d;
      const Script s = note(-10.0f, 0.5, t60, -70.0f);
      const auto ev = run_script(d, band, s, 0.3f, (unsigned) (t60 * 1000) + band);
      CHECK(ev.size() == 1);
      if (ev.empty()) continue;
      const DecayEvent &e = ev[0];
      std::printf("  octave %d T60 %.2f: T20 %.3f EDT %.3f r2 %.3f range %.1f\n", band, t60, e.t20, e.edt, e.r2,
                  e.range_db);
      CHECK(e.kind == DECAY_KIND_OCTAVE && e.band == band);
      CHECK(within(e.t20, t60, 0.05));
      CHECK(within(e.edt, t60, 0.10));
      CHECK(e.r2 >= 0.9f);
      CHECK(e.range_db >= 25.0f && e.range_db <= 61.0f);
      // The fall starts at the end of the hold (frame 549 ends it: 5 s lead-in + 0.5 s), where the
      // EDT line leaves the hold's level: within a frame or two with 0.3 dB of noise.
      const int64_t want = T0 + 549 * 10000;
      CHECK(std::llabs(e.start_tsf - want) <= 20000);
    }
  }
}

static void test_short_decays_not_bent() {
  int events = 0, bent = 0, within5 = 0;
  for (unsigned seed = 100; seed < 140; seed++) {
    DecayDetector d;
    const auto ev = run_script(d, 6, note(-10.0f, 0.5, 0.25, -70.0f), 0.3f, seed);
    events += (int) ev.size();
    bent += (int) d.rejects(DecayReject::BEND);
    for (const DecayEvent &e : ev) within5 += within(e.t20, 0.25, 0.05) ? 1 : 0;
  }
  std::printf("  T60 0.25 s, 0.3 dB noise, 40 seeds: %d events, %d bent, %d T20 within 5 %%\n", events, bent,
              within5);
  CHECK(bent == 0);
  CHECK(events == 40);
  CHECK(within5 >= 38);
}

static void test_second_note_rejected() {
  // A louder note comes in when the fall is at -12 dB: the fall ends short of 20 dB.
  {
    DecayDetector d;
    Script s;
    s.hold(-70, 5.0);
    s.hold(-10, 0.5);
    for (int i = 1; i <= 10; i++) s.db.push_back(-10.0f - 1.2f * i);  // T60 0.5 s, to -22 dBFS
    s.hold(-5, 0.2);
    const auto ev = run_script(d, 6, s, 0.3f, 7);
    CHECK(ev.empty());
    CHECK(d.rejects(DecayReject::RANGE) >= 1);
  }
  // A note holds the fall at -12 dB for 150 ms, then it falls on: the slope bends.
  {
    DecayDetector d;
    Script s;
    s.hold(-70, 5.0);
    s.hold(-10, 0.5);
    for (int i = 1; i <= 10; i++) s.db.push_back(-10.0f - 1.2f * i);
    s.hold(-22, 0.15);
    s.decay(-22, 0.5, -70, 1.0);
    const auto ev = run_script(d, 6, s, 0.3f, 8);
    CHECK(ev.empty());
    CHECK(d.rejects(DecayReject::BEND) + d.rejects(DecayReject::R2) >= 1);
  }
}

static void test_hold() {
  {
    DecayDetector d;
    const auto ev = run_script(d, 6, note(-10, 0.25, 0.5, -70), 0.3f, 11);
    CHECK(ev.empty());  // held 250 ms: no event
  }
  {
    DecayDetector d;
    const auto ev = run_script(d, 6, note(-10, 0.32, 0.5, -70), 0.3f, 12);
    CHECK(ev.size() == 1);  // 320 ms: an event
  }
}

static void test_background_floor() {
  // Held 25 dB over the background: the fall reaches the background + 10 dB after 15 dB.
  {
    DecayDetector d;
    const auto ev = run_script(d, 6, note(-10, 0.5, 0.5, -35), 0.3f, 13);
    CHECK(ev.empty());
    CHECK(d.rejects(DecayReject::RANGE) >= 1);
  }
  // 38 dB over it: 28 dB of fall above the floor, an event with T20.
  {
    DecayDetector d;
    const auto ev = run_script(d, 6, note(-10, 0.5, 0.5, -48), 0.3f, 14);
    CHECK(ev.size() == 1);
    if (!ev.empty()) {
      CHECK(ev[0].t20 > 0.0f);
      CHECK(ev[0].range_db >= 25.0f && ev[0].range_db <= 29.0f);
    }
  }
  // 32 dB over it: 22 dB, an event without T20 (the range does not allow -25 dB).
  {
    DecayDetector d;
    const auto ev = run_script(d, 6, note(-10, 0.5, 0.5, -42), 0.0f, 15);
    CHECK(ev.size() == 1);
    if (!ev.empty()) {
      CHECK(ev[0].t20 == 0.0f);
      CHECK(within(ev[0].edt, 0.5, 0.05));
    }
  }
  // No floor yet: a note and its fall within 4.9 s, one window short of the first 5 s, give no
  // event; the same script with a floor gives one, so this pins the window's edge.
  {
    Script s;
    s.hold(-70, 3.4);
    s.hold(-10, 0.5);
    s.decay(-10, 0.5, -70, 0.5);
    CHECK(s.db.size() < (size_t) NoiseFloor::FRAMES && s.db.size() >= 485);
    DecayDetector d;
    CHECK(run_script(d, 6, s, 0.0f, 16).empty());
    CHECK(std::isnan(d.noise_floor(6)));
    DecayDetector with_floor;
    with_floor.set_noise_floor(6, -70.0f);
    CHECK(run_script(with_floor, 6, s, 0.0f, 16).size() == 1);
  }
}

static void test_noise_floor() {
  constexpr int SEC = 100;                 // 10 ms frames a second
  constexpr int WIN = NoiseFloor::FRAMES;  // a 5 s window
  CHECK(WIN == 5 * SEC && NoiseFloor::WINDOWS == 120);
  // Steady: the level itself, from the first full window.
  {
    NoiseFloor b;
    CHECK(std::isnan(b.value()));
    for (int i = 0; i < WIN - 1; i++) b.push(-40.0f);
    CHECK(std::isnan(b.value()));  // not yet a full window
    b.push(-40.0f);
    CHECK(std::fabs(b.value() + 40.0f) < 1e-4f);
  }
  // A window's level is its energy mean (Leq), not its quietest frames: half the frames at -40 and
  // half at -60 read -43 (10 log10 of the mean of 1e-4 and 1e-6), not -60.
  {
    NoiseFloor b;
    for (int i = 0; i < WIN; i++) b.push(i % 2 ? -40.0f : -60.0f);
    CHECK(std::fabs(b.value() - 10.0f * std::log10(0.5f * (1e-4f + 1e-6f))) < 1e-3f);
  }
  // Music most of the time, a quiet 5 s now and then (one window in five): the quiet level. Quiet
  // seconds that do not fill a window are not enough: the window's Leq is the music's.
  {
    NoiseFloor b;
    std::mt19937 rng(3);
    std::uniform_real_distribution<float> u(0.0f, 1.0f);
    for (int w = 0; w < 60; w++)
      for (int i = 0; i < WIN; i++) b.push(w % 5 == 4 ? -50.0f + u(rng) : -20.0f + 6.0f * u(rng));
    CHECK(b.value() < -48.5f && b.value() > -50.5f);
    NoiseFloor c;
    for (int w = 0; w < 60; w++)
      for (int i = 0; i < WIN; i++) c.push(i < SEC ? -50.0f : -20.0f);  // 1 quiet second in each 5
    CHECK(c.value() > -22.0f);
  }
  // Frames at -140 (digital silence) are left out of a window's Leq; a window of nothing else is not
  // counted at all.
  {
    NoiseFloor b;
    for (int i = 0; i < WIN; i++) b.push(i < 150 ? -140.0f : -50.0f);
    CHECK(std::fabs(b.value() + 50.0f) < 1e-3f);
    for (int i = 0; i < 3 * WIN; i++) b.push(-140.0f);
    CHECK(std::fabs(b.value() + 50.0f) < 1e-3f);
    NoiseFloor silent;
    for (int i = 0; i < 3 * WIN; i++) silent.push(-140.0f);
    CHECK(std::isnan(silent.value()));
    // A window needs NoiseFloor::MIN_COUNTED (250) counted frames: one low frame in silence does not
    // lower the floor, 250 do.
    for (int i = 0; i < WIN; i++) b.push(i == 0 ? -90.0f : -140.0f);
    CHECK(std::fabs(b.value() + 50.0f) < 1e-3f);
    for (int i = 0; i < WIN; i++) b.push(i < NoiseFloor::MIN_COUNTED - 1 ? -90.0f : -140.0f);
    CHECK(std::fabs(b.value() + 50.0f) < 1e-3f);
    for (int i = 0; i < WIN; i++) b.push(i < NoiseFloor::MIN_COUNTED ? -90.0f : -140.0f);
    CHECK(std::fabs(b.value() + 90.0f) < 1e-3f);
  }
  // Sustained music does not raise it: ten minutes at -60, then the music (-30): while a quiet
  // window is among the last 120, the floor stays. Once they leave it, it rises at most 3 dB a
  // minute (0.25 dB a window).
  {
    NoiseFloor b;
    for (int i = 0; i < 600 * SEC; i++) b.push(-60.0f);
    for (int i = 0; i < 595 * SEC; i++) b.push(-30.0f);
    std::printf("  floor after 10 min quiet + 9:55 of music: %.2f dB\n", b.value());
    CHECK(std::fabs(b.value() + 60.0f) < 1e-3f);
    for (int i = 0; i < 5 * 60 * SEC; i++) b.push(-30.0f);
    std::printf("  ... 5 min later: %.2f dB (3 dB a minute: -45)\n", b.value());
    CHECK(b.value() > -45.3f && b.value() < -44.7f);
    for (int i = 0; i < 6 * 60 * SEC; i++) b.push(-30.0f);
    CHECK(std::fabs(b.value() + 30.0f) < 1e-3f);  // caught up, never above the candidate
    // It falls at once: one quiet window is enough.
    for (int i = 0; i < WIN; i++) b.push(-55.0f);
    CHECK(std::fabs(b.value() + 55.0f) < 1e-3f);
  }
  // DecayDetector's floor can be set from outside; NaN hands the band back to its own estimate.
  {
    DecayDetector d;
    for (int i = 0; i < NoiseFloor::FRAMES; i++) d.push_envelope(6, -70.0f, i * 10000);
    CHECK(std::fabs(d.noise_floor(6) + 70.0f) < 1e-4f);
    d.set_noise_floor(6, -36.0f);
    CHECK(d.noise_floor(6) == -36.0f);
    Script s;
    s.hold(-10, 0.5);
    s.decay(-10, 0.5, -70, 1.0);
    const auto ev = run_script(d, 6, s, 0.0f, 17);
    CHECK(ev.empty());  // the floor is -26 dB: 16 dB of fall
    d.set_noise_floor(6, NAN);
    CHECK(std::fabs(d.noise_floor(6) + 70.0f) < 1e-4f);
  }
}

// ---- I1: sustained music does not raise the floor ------------------------------------------------

// Three minutes of steady music in the band (within a dB of -20 dBFS), then it stops (T60 0.5 s)
// to the room's quiet -70: one event. A floor that followed the music (its own 10th percentile)
// would sit above the hold and reject the stop.
static void test_music_then_stop() {
  for (int band : {2, 5, 6}) {
    DecayDetector d;
    Script s;
    s.hold(-70.0f, 5.0);
    s.hold(-20.0f, 180.0);
    s.decay(-20.0f, 0.5, -70.0f, 2.0);
    const auto ev = run_script(d, band, s, 0.5f, 31 + band);
    std::printf("  3 min of music then a stop, octave %d: %zu event(s)", band, ev.size());
    if (!ev.empty()) std::printf(", T20 %.3f EDT %.3f", ev[0].t20, ev[0].edt);
    std::printf("\n");
    CHECK(ev.size() == 1);
    if (!ev.empty()) CHECK(within(ev[0].t20, 0.5, 0.05));
  }
}

// ---- the whole chain: audio through the octave envelopes into the detector ---------------------

// A tone at f held, then decaying with t60; white noise under it at noise_dbfs. Through the
// decimator for the low octaves, as the worker does. Returns the events of `band`.
static std::vector<DecayEvent> chain(double f, double t60, int band, double *seconds_per_hop = nullptr,
                                     Microphone mic = Microphone::IM73D122, std::vector<DecayEvent> *all = nullptr,
                                     uint32_t *filter_rejects = nullptr) {
  OctaveEnvelopes env(board_range(mic));
  Decimator8 dec;
  DecayDetector d(board_range(mic));
  std::mt19937 rng(21);
  std::normal_distribution<double> noise(0.0, 32768.0 * std::pow(10.0, -66.0 / 20.0));
  const double fs = 48000.0;
  const double amp = 32768.0 * std::pow(10.0, -10.0 / 20.0);
  const int64_t lead = (int64_t) (5.0 * fs), held = (int64_t) (0.6 * fs), total = lead + held + (int64_t) (3.0 * fs);
  std::vector<DecayEvent> out;
  std::vector<int16_t> buf(2048);
  std::vector<float> dec_out(2048 / 8 + 1);
  double busy = 0;
  int hops = 0;
  for (int64_t start = 0; start < total; start += 2048) {
    for (int i = 0; i < 2048; i++) {
      const int64_t k = start + i;
      double a = 0;
      if (k >= lead) {
        const double t = (double) (k - lead - held) / fs;
        a = amp * (t <= 0 ? 1.0 : std::pow(10.0, -3.0 * t / t60));
      }
      const double v = a * std::sin(2.0 * M_PI * f * (double) k / fs) + noise(rng);
      buf[i] = (int16_t) std::lround(std::fmax(-32768.0, std::fmin(32767.0, v)));
    }
    const auto t1 = std::chrono::steady_clock::now();
    size_t n = 0;
    dec.push(buf.data(), buf.size(), dec_out.data(), n);
    auto sink = [&](int b, float db, int64_t end_index) {
      d.push_envelope(b, db, T0 + (int64_t) std::llround((double) end_index * 1e6 / fs));
    };
    env.push48(buf.data(), buf.size(), sink);
    env.push6(dec_out.data(), n, sink);
    DecayEvent e;
    while (d.take(e)) {
      if (all != nullptr) all->push_back(e);
      if (e.band == band) out.push_back(e);
    }
    busy += std::chrono::duration<double>(std::chrono::steady_clock::now() - t1).count();
    hops++;
  }
  if (seconds_per_hop != nullptr) *seconds_per_hop = busy / hops;
  if (filter_rejects != nullptr) *filter_rejects = d.rejects(DecayReject::FILTER);
  return out;
}

// The noise floor of real filtered noise: ten minutes of white noise through the decimator and the
// octave envelopes. In the low octaves the 10 ms envelope swings widely (16 Hz: about 0.75 of
// bandwidth-time per frame), so a floor from near-minima would sit 20-35 dB under the noise, and the
// minimum of 1 s Leqs 3-5 dB under it at 16 Hz; the minimum of 5 s Leqs stays within 2 dB of the
// noise's mean level.
static void test_noise_floor_of_noise() {
  const auto t1 = std::chrono::steady_clock::now();
  OctaveEnvelopes env(board_range(Microphone::IM73D122));
  Decimator8 dec;
  DecayDetector d(board_range(Microphone::IM73D122));
  // White noise at about -47 dBFS broadband (about -80 dBFS in the 16 Hz octave), from a fast
  // xorshift: the sum of two uniforms, Gaussian enough once band-passed.
  uint32_t x = 2463534242u;
  auto uniform = [&x]() {
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    return (float) x * (1.0f / 4294967296.0f) - 0.5f;
  };
  const float scale = 146.0f * 2.449f;  // rms of the sum of two uniforms on [-0.5, 0.5): 1/sqrt(6)
  const int64_t total = (int64_t) 48000 * 600, settle = (int64_t) 48000 * 5;
  double energy[DECAY_OCTAVES]{};
  int64_t frames[DECAY_OCTAVES]{};
  int64_t at = 0;  // first sample of the hop being fed
  std::vector<int16_t> buf(2048);
  std::vector<float> dec_out(2048 / 8 + 1);
  for (; at < total; at += 2048) {
    for (int i = 0; i < 2048; i++) buf[i] = (int16_t) std::lround(scale * (uniform() + uniform()));
    size_t n = 0;
    dec.push(buf.data(), buf.size(), dec_out.data(), n);
    auto sink = [&](int b, float db, int64_t stamped_index) {
      if (at >= settle) {
        energy[b] += std::pow(10.0, db / 10.0);
        frames[b]++;
      }
      d.push_envelope(b, db, T0 + (int64_t) std::llround((double) stamped_index * 1e6 / 48000.0));
    };
    env.push48(buf.data(), buf.size(), sink);
    env.push6(dec_out.data(), n, sink);
  }
  const double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t1).count();
  // With this fixed seed octave 0 (16 Hz) reads 1.6 dB under the mean. The statistic itself spreads
  // about 1.3-2.0 dB there (30 min offline sweep): a later failure near 2 dB points to that
  // sensitivity first, not necessarily to a regression.
  std::printf("  10 min of noise (%.2f s), floor - mean:", secs);
  for (int j : {0, 1, 2}) {
    const double mean = 10.0 * std::log10(energy[j] / (double) frames[j]);
    std::printf(" octave %d %+.1f dB (mean %.1f)", j, d.noise_floor(j) - mean, mean);
    CHECK(d.noise_floor(j) >= mean - 2.0);
    CHECK(d.noise_floor(j) <= mean + 0.5);
  }
  std::printf("\n");
}

// I2: a tone that stops at once leaves only the band-pass's own ringing: no octave may report it
// as a room's decay.
static void test_filter_ringing_rejected() {
  // The floor is twice the slowest pole pair's T60 of the octave's own band-pass, from the float
  // coefficients it runs: about 1.0 s at 16 Hz, 0.51 s at 31.5 Hz, 0.26 s at 63 Hz, 0.13 s at
  // 125 Hz, halving with each octave up.
  std::printf("  filter floor per octave (s):");
  for (int j = 0; j < DECAY_OCTAVES; j++) std::printf(" %.3f", octave_t60_floor(j));
  std::printf("\n");
  CHECK(octave_t60_floor(0) > 0.95 && octave_t60_floor(0) < 1.1);
  CHECK(octave_t60_floor(1) > 0.47 && octave_t60_floor(1) < 0.55);
  CHECK(octave_t60_floor(2) > 0.23 && octave_t60_floor(2) < 0.28);
  CHECK(octave_t60_floor(3) > 0.115 && octave_t60_floor(3) < 0.14);
  // Up to 4 kHz; the bilinear transform's warping near Nyquist changes 8 and 16 kHz's bandwidths.
  for (int j = 1; j <= 8; j++) CHECK(within(octave_t60_floor(j), octave_t60_floor(j - 1) / 2, 0.05));
  for (int j = 0; j < DECAY_OCTAVES; j++) {
    const auto ev = chain(decay_octave_hz(j), 0.001, j);
    std::printf("  instant stop at %.2f Hz: %zu event(s)", decay_octave_hz(j), ev.size());
    if (!ev.empty()) std::printf(", T20 %.3f EDT %.3f", ev[0].t20, ev[0].edt);
    std::printf("\n");
    CHECK(ev.empty());
  }
}

static void test_chain() {
  struct Case { double f, t60; int band; };
  // Octave j is 1 kHz x 2^(j - 6): 0 = 16 Hz (15.625), 10 = 16 kHz; 0-2 from the 6 kHz path.
  for (const Case c : {Case{1000.0, 0.25, 6}, Case{1000.0, 0.5, 6}, Case{1000.0, 1.0, 6}, Case{500.0, 0.25, 5},
                       Case{500.0, 1.5, 5}, Case{62.5, 1.0, 2}, Case{62.5, 0.5, 2}, Case{125.0, 0.5, 3},
                       Case{125.0, 0.25, 3}, Case{31.25, 1.0, 1}, Case{4000.0, 0.25, 8},
                       Case{15.625, 1.5, 0}, Case{16000.0, 0.5, 10}}) {
    const auto ev = chain(c.f, c.t60, c.band);
    CHECK(ev.size() == 1);
    if (ev.empty()) continue;
    std::printf("  chain %.1f Hz T60 %.2f: octave %d T20 %.3f EDT %.3f r2 %.3f range %.1f\n", c.f, c.t60, c.band,
                ev[0].t20, ev[0].edt, ev[0].r2, ev[0].range_db);
    CHECK(within(ev[0].t20, c.t60, 0.05));
    CHECK(within(ev[0].edt, c.t60, 0.05));
  }
  // Per octave through the real filters (SPEC-082 Amendment 3): T20 within 5 % just above the
  // octave's filter floor (10 % above it; from 250 Hz up, where the floor is under 0.07 s, at the
  // 0.25 s the 10 ms envelope resolves), EDT within 10 % there; and the fall's start within 25 ms of the tone's stop, the band-pass's
  // delay and the smoothing taken out. Just below the floor (90 % of it): no event.
  for (int j = 0; j < DECAY_OCTAVES; j++) {
    const double f = decay_octave_hz(j), floor = octave_t60_floor(j);
    const double above = j <= 3 ? 1.1 * floor : 0.25;
    const auto ev = chain(f, above, j);
    CHECK(ev.size() == 1);
    if (!ev.empty()) {
      const double start_ms = (double) (ev[0].start_tsf - (T0 + 5600000)) / 1000.0;
      std::printf("  octave %d floor %.3f s: T60 %.3f gives T20 %.3f EDT %.3f, start %+.1f ms\n", j, floor, above,
                  ev[0].t20, ev[0].edt, start_ms);
      CHECK(within(ev[0].t20, above, 0.05));
      CHECK(within(ev[0].edt, above, 0.10));
      CHECK(std::fabs(start_ms) <= 25.0);
    }
    uint32_t filter_rejects = 0;
    const auto below = chain(f, 0.9 * floor, j, nullptr, Microphone::IM73D122, nullptr, &filter_rejects);
    std::printf("  octave %d T60 %.3f (under the floor): %zu event(s), %u rejected as filter ringing\n", j,
                0.9 * floor, below.size(), filter_rejects);
    CHECK(below.empty());
    if (j <= 3) CHECK(filter_rejects >= 1);  // the fit alone would have taken it
    // At the floor itself and 2 % above it. Through the chain T20 and EDT read a few % short, so a
    // true T60 within a few % of the floor may read under it and be rejected (measured: rejected at
    // 1.0x in octaves 0-3 and at 1.02x in 0-2; 1.05x gives an event in all four). Either outcome is
    // allowed; what is never allowed is an event under the floor or one off by more than 5 %.
    if (j <= 3) {
      for (const double k : {1.0, 1.02}) {
        uint32_t rejects = 0;
        const auto at = chain(f, k * floor, j, nullptr, Microphone::IM73D122, nullptr, &rejects);
        std::printf("  octave %d T60 %.3f (%.2fx the floor): %zu event(s), %u rejected as filter ringing\n", j,
                    k * floor, k, at.size(), rejects);
        CHECK(at.size() <= 1);
        if (at.empty()) {
          CHECK(rejects >= 1);
        } else {
          CHECK(within(at[0].t20, k * floor, 0.05));
          CHECK(at[0].t20 >= floor && at[0].edt >= floor);
        }
      }
    }
  }
  // The octave filters at their centres: a steady tone reads its own RMS (sine: peak - 3 dB).
  float last[DECAY_OCTAVES];
  for (int j = 0; j < DECAY_OCTAVES; j++) {
    const double f = decay_octave_hz(j);
    std::vector<int16_t> buf(48000);
    for (size_t k = 0; k < buf.size(); k++)
      buf[k] = (int16_t) std::lround(3276.8 * std::sin(2.0 * M_PI * f * (double) k / 48000.0));  // -20 dBFS peak
    std::vector<float> dec_out(48000 / 8 + 1);
    size_t n = 0;
    Decimator8 d8;
    d8.push(buf.data(), buf.size(), dec_out.data(), n);
    // The power mean of the second half: a 10 ms frame holds less than a period of the lowest
    // octaves, so a single frame ripples.
    double sum = 0;
    int count = 0;
    auto sink = [&](int b, float db, int64_t end_index) {
      if (b == j && end_index >= 24000) {
        sum += std::pow(10.0, db / 10.0);
        count++;
      }
    };
    OctaveEnvelopes e2;
    e2.push48(buf.data(), buf.size(), sink);
    e2.push6(dec_out.data(), n, sink);
    const float got = count > 0 ? (float) (10.0 * std::log10(sum / count)) : NAN;
    last[j] = got;
    CHECK(std::fabs(got - (-23.01f)) < 0.3f);
  }
  // Neighbours: a tone at one octave's centre is down 18 dB or more in the octaves either side
  // (fourth order; one section left it at about -7 dB). And the ripple of a steady tone.
  for (int j = 0; j < DECAY_OCTAVES; j++) {
    const double f = decay_octave_hz(j);
    std::vector<int16_t> buf(96000);
    for (size_t k = 0; k < buf.size(); k++)
      buf[k] = (int16_t) std::lround(3276.8 * std::sin(2.0 * M_PI * f * (double) k / 48000.0));
    std::vector<float> dec_out(buf.size() / 8 + 1);
    size_t n = 0;
    Decimator8 d8;
    d8.push(buf.data(), buf.size(), dec_out.data(), n);
    double sum[DECAY_OCTAVES] = {};
    int count[DECAY_OCTAVES] = {};
    float lo = 1e9f, hi = -1e9f;
    auto sink = [&](int b, float db, int64_t end_index) {
      if (end_index < 48000) return;  // past the filters' and smoothing's start
      sum[b] += std::pow(10.0, db / 10.0);
      count[b]++;
      if (b == j) {
        lo = std::fmin(lo, db);
        hi = std::fmax(hi, db);
      }
    };
    OctaveEnvelopes e2;
    e2.push48(buf.data(), buf.size(), sink);
    e2.push6(dec_out.data(), n, sink);
    const double own = 10.0 * std::log10(sum[j] / count[j]);
    std::printf("  tone at %.2f Hz: own %.2f dB, ripple %.2f..%+.2f dB", f, own, lo - own, hi - own);
    CHECK(hi - own < 0.5 && own - lo < 0.5);
    for (int b : {j - 1, j + 1}) {
      if (b < 0 || b >= DECAY_OCTAVES) continue;
      const double other = 10.0 * std::log10(sum[b] / count[b]);
      std::printf(", octave %d %.1f dB", b, other - own);
      CHECK(other - own <= -18.0);
    }
    std::printf("\n");
  }
  std::printf("  smoothing (10 ms frames) per octave:");
  {
    OctaveEnvelopes e3;
    for (int j = 0; j < DECAY_OCTAVES; j++) {
      std::printf(" %d", e3.smooth_frames(j));
      CHECK(octave_smooth_frames(j) <= MAX_SMOOTH_FRAMES);  // the ring holds them
    }
    CHECK(e3.smooth_frames(0) * 10 >= 90);   // >= 90 ms at 16 Hz
    CHECK(e3.smooth_frames(1) * 10 >= 45);   // >= 45 ms at 31.5 Hz
  }
  std::printf("\n");
  std::printf("  octave levels of a -20 dBFS sine at each centre:");
  for (int j = 0; j < DECAY_OCTAVES; j++) std::printf(" %.2f", last[j]);
  std::printf("\n");
  CHECK(decay_octave_hz(0) == 15.625 && decay_octave_hz(10) == 16000.0 && DECAY_OCTAVES == 11);
  double per_hop = 0;
  chain(1000.0, 0.5, 6, &per_hop);
  std::printf("  cost per hop (2048 samples: decimator, 11 octave envelopes, detector): %.1f us\n", per_hop * 1e6);
  double per_hop_other = 0;
  chain(1000.0, 0.5, 6, &per_hop_other, Microphone::OTHER);
  std::printf("  the same with octaves 1-9 (ES8311): %.1f us\n", per_hop_other * 1e6);

  // An ES8311 (any other microphone) board covers octaves 1-9 only: the 16 Hz and 16 kHz decays
  // give no event at index 0 or 10, while the same board still finds 31.5 Hz and 8 kHz.
  {
    const BoardRange r = board_range(Microphone::OTHER);
    CHECK(r.first_octave == 1 && r.last_octave == 9 && !r.covers(0) && !r.covers(10) && r.covers(5));
    const BoardRange p = board_range(Microphone::IM73D122);
    CHECK(p.first_octave == 0 && p.last_octave == 10 && p.covers(0) && p.covers(10));
    for (const Case c : {Case{15.625, 1.0, 0}, Case{16000.0, 0.5, 10}}) {
      std::vector<DecayEvent> all;
      chain(c.f, c.t60, c.band, nullptr, Microphone::OTHER, &all);
      for (const DecayEvent &e : all) CHECK(e.band != 0 && e.band != 10);
    }
    CHECK(chain(31.25, 1.0, 1, nullptr, Microphone::OTHER).size() == 1);
    CHECK(chain(8000.0, 0.25, 9, nullptr, Microphone::OTHER).size() == 1);
    // Pushed by hand, the uncovered octaves are ignored too.
    DecayDetector d(r);
    const auto ev = run_script(d, 0, note(-10.0f, 0.5, 1.0, -70.0f), 0.0f, 1);
    CHECK(ev.empty());
  }
}

// ---- fit edge cases ------------------------------------------------------------------------------

static void test_fit() {
  std::vector<float> rel;
  for (int i = 0; i < 60; i++) rel.push_back(-120.0f * 0.01f * i);  // T60 0.5 s, to -70.8 dB
  DecayFit f = fit_decay(rel.data(), (int) rel.size(), 0.01f, 3);
  CHECK(f.why == DecayReject::NONE);
  CHECK(within(f.t20, 0.5, 1e-4) && within(f.edt, 0.5, 1e-4) && f.r2 > 0.9999f);
  f = fit_decay(rel.data(), 15, 0.01f, 3);  // to -16.8 dB
  CHECK(f.why == DecayReject::RANGE);
  std::vector<float> up(30, 0.0f);
  for (int i = 0; i < 30; i++) up[i] = (i < 2) ? 0.0f : -30.0f + 0.1f * i;  // a step down, then rising
  f = fit_decay(up.data(), 30, 0.01f, DecayDetector::PARAMS.min_points);
  CHECK(f.why != DecayReject::NONE);
  // Two slopes (a quieter note sustains under the fall): straight enough for r2, bent halves.
  std::vector<float> bent;
  for (int i = 0; i < 13; i++) bent.push_back(-1.2f * i);
  for (int i = 1; i < 60; i++) bent.push_back(-14.4f - 0.5f * i);
  f = fit_decay(bent.data(), (int) bent.size(), 0.01f, 3);
  std::printf("  two slopes: r2 %.3f\n", f.r2);
  CHECK(f.r2 >= 0.9f);
  CHECK(f.why == DecayReject::BEND);
  // A short fall whose first half by level has only 2 points: no bend test, a straight-enough fit.
  const float short_fall[] = {0.0f, -5.5f, -7.0f, -12.0f, -21.0f};
  f = fit_decay(short_fall, 5, 0.01f, DecayDetector::PARAMS.min_points);
  CHECK(f.why == DecayReject::NONE);
}

// M1: a band held for ten hours (a quiet room's high octave) keeps its mean: the fall after it is
// measured against the hold's true level, not a sum that float rounding has moved.
static void test_long_hold() {
  DecayTrack<256> t;
  const DecayParams &p = DecayDetector::PARAMS;
  float scratch[256];
  DecayEvent ev;
  DecayReject why = DecayReject::NONE;
  float start_db = 0;
  auto allow = [](int64_t, float) { return true; };
  const int64_t frames = 10LL * 3600 * 100;
  for (int64_t i = 0; i < frames; i++)
    t.push(i % 2 ? -100.2f : -100.4f, 0, -INFINITY, p, scratch, ev, why, start_db, allow);
  DecayTrack<256>::Step step = DecayTrack<256>::Step::NONE;
  for (int i = 1; i <= 200 && step == DecayTrack<256>::Step::NONE; i++)
    step = t.push(-100.3f - 1.2f * (float) i, 0, -INFINITY, p, scratch, ev, why, start_db, allow);
  std::printf("  10 h held at -100.3 dB: the hold's level %.3f dB\n", start_db);
  CHECK(step == DecayTrack<256>::Step::EVENT);
  CHECK(std::fabs(start_db + 100.3f) < 0.02f);
  CHECK(within(ev.t20, 0.5, 0.05));
}

// M9: an event the radio refused is kept and sent again; take() hands it once.
static void test_queue() {
  DecayQueue q;
  DecayEvent e, got;
  CHECK(!q.peek(got));
  e.band = 3;
  q.put(e);
  e.band = 4;
  q.put(e);
  CHECK(q.peek(got) && got.band == 3);
  CHECK(q.peek(got) && got.band == 3);  // a refused send: still there
  q.pop();
  CHECK(q.peek(got) && got.band == 4);
  q.pop();
  CHECK(!q.peek(got) && !q.take(got));
  for (int i = 0; i < 20; i++) q.put(e);
  CHECK(q.dropped() == 4);
  q.clear();
  CHECK(!q.take(got));

  // The outbox: a refused send takes no sequence number, stays for the next frame, and is dropped
  // after DecayOutbox::TRIES refusals, so the queue is never held.
  DecayOutbox out;
  std::vector<std::pair<int, uint16_t>> sent;  // (band, seq) of the frames that went out
  bool radio = true;
  auto send = [&](const DecayEvent &ev, uint16_t seq) {
    if (radio) sent.push_back({ev.band, seq});
    return radio;
  };
  for (int b : {1, 2}) {
    e.band = (int16_t) b;
    out.put(e);
  }
  out.send(send);
  CHECK(sent.size() == 2 && sent[0] == std::make_pair(1, (uint16_t) 0) && sent[1] == std::make_pair(2, (uint16_t) 1));
  // The radio refuses event 3 twice, then takes it: it goes out with the next number.
  e.band = 3;
  out.put(e);
  e.band = 4;
  out.put(e);
  radio = false;
  out.send(send);
  out.send(send);
  CHECK(sent.size() == 2 && out.seq() == 2);
  radio = true;
  out.send(send);
  CHECK(sent.size() == 4 && sent[2] == std::make_pair(3, (uint16_t) 2) && sent[3] == std::make_pair(4, (uint16_t) 3));
  CHECK(out.given_up() == 0);
  // Refused on every frame: after TRIES frames the event is dropped and the next one is tried.
  e.band = 5;
  out.put(e);
  e.band = 6;
  out.put(e);
  radio = false;
  for (int i = 0; i < DecayOutbox::TRIES; i++) out.send(send);
  CHECK(out.given_up() == 1 && out.seq() == 4);
  radio = true;
  out.send(send);
  CHECK(sent.size() == 5 && sent[4] == std::make_pair(6, (uint16_t) 4));
  // clear() (the live path went down) also forgets the tries.
  e.band = 7;
  out.put(e);
  radio = false;
  out.send(send);
  out.send(send);
  out.clear();
  out.put(e);
  out.send(send);
  out.send(send);
  CHECK(out.given_up() == 1);  // two tries since the clear, not four
}

// ---- Home Assistant statistics ------------------------------------------------------------------

static void test_reverb_stats() {
  ReverbStats s;
  CHECK(std::isnan(s.reverberation()));
  char json[256];
  size_t n = s.format_bands(json, sizeof(json));
  std::printf("  empty bands (%zu chars): %s\n", n, json);
  CHECK(std::string(json) ==
        "{\"t20\":[null,null,null,null,null,null,null,null,null,null,null],"
        "\"edt\":[null,null,null,null,null,null,null,null,null,null,null],\"n\":[0,0,0,0,0,0,0,0,0,0,0]}");
  // An ES8311 board: the octaves it does not cover are null in n too.
  ReverbStats es(board_range(Microphone::OTHER));
  n = es.format_bands(json, sizeof(json));
  CHECK(std::string(json) ==
        "{\"t20\":[null,null,null,null,null,null,null,null,null,null,null],"
        "\"edt\":[null,null,null,null,null,null,null,null,null,null,null],\"n\":[null,0,0,0,0,0,0,0,0,0,null]}");
  auto ev = [](int band, float t20, float edt) {
    DecayEvent e;
    e.band = (int16_t) band;
    e.t20 = t20;
    e.edt = edt;
    return e;
  };
  // 25 events at 500 Hz and 1 kHz: the last 20 count (0.40 ... 0.59 after 5 older 2.0 s).
  for (int i = 0; i < 5; i++) s.add(ev(5, 2.0f, 2.0f));
  for (int i = 0; i < 20; i++) s.add(ev(i % 2 ? 5 : 6, 0.40f + 0.01f * i, 0.3f));
  s.add(ev(3, 9.0f, 9.0f));      // another octave: not in the sensor
  s.add(ev(6, 0.0f, 0.8f));      // no T20: not in the sensor
  DecayEvent reserved = ev(4, 9.0f, 9.0f);
  reserved.kind = 1;             // kind 1 is reserved (no per-bin decays): ignored
  s.add(reserved);
  CHECK(std::fabs(s.reverberation() - 0.495f) < 1e-4f);
  n = s.format_bands(json, sizeof(json));
  std::printf("  bands: %s\n", json);
  CHECK(n == std::strlen(json));
  // Octaves in order 16 ... 16k: 125 Hz is index 3, 500 Hz 5, 1 kHz 6.
  CHECK(std::string(json) ==
        "{\"t20\":[null,null,null,9.00,null,0.55,0.49,null,null,null,null],"
        "\"edt\":[null,null,null,9.00,null,0.30,0.30,null,null,null,null],\"n\":[0,0,0,1,0,15,11,0,0,0,0]}");
  // An ES8311 board ignores events of octaves it does not cover.
  es.add(ev(0, 1.0f, 1.0f));
  es.add(ev(10, 1.0f, 1.0f));
  es.add(ev(1, 1.0f, 1.0f));
  n = es.format_bands(json, sizeof(json));
  CHECK(std::string(json) ==
        "{\"t20\":[null,1.00,null,null,null,null,null,null,null,null,null],"
        "\"edt\":[null,1.00,null,null,null,null,null,null,null,null,null],\"n\":[null,1,0,0,0,0,0,0,0,0,null]}");
  CHECK(json[0] == '{' && json[n - 1] == '}');
  // Worst case: every octave long and counted beyond 99 999: still under Home Assistant's 255.
  ReverbStats w;
  for (int b = 0; b < DECAY_OCTAVES; b++)
    for (int i = 0; i < 100100; i++) w.add(ev(b, 123.456f, 123.456f));
  n = w.format_bands(json, sizeof(json));
  std::printf("  worst bands (%zu chars): %s\n", n, json);
  CHECK(n > 0 && n < 255);
  CHECK(n == 221);  // 11 x "99.99" twice and 11 x "99999"
  // Published on a change of 0.02 s; the first value always.
  CHECK(reverb_due(0.5f, NAN));
  CHECK(!reverb_due(NAN, 0.5f));
  CHECK(!reverb_due(0.51f, 0.5f));
  CHECK(reverb_due(0.52f, 0.5f));
  CHECK(reverb_due(0.48f, 0.5f));
  // The bands: a median T20 or EDT moving 0.02 s (or appearing) is due; the count alone is not.
  float t20[DECAY_OCTAVES], edt[DECAY_OCTAVES], last_t20[DECAY_OCTAVES], last_edt[DECAY_OCTAVES];
  ReverbStats b;
  b.medians(t20, edt);
  for (int j = 0; j < DECAY_OCTAVES; j++) last_t20[j] = last_edt[j] = NAN;
  CHECK(!bands_due(t20, edt, last_t20, last_edt));  // nothing yet
  b.add(ev(3, 0.50f, 0.40f));
  b.medians(t20, edt);
  CHECK(bands_due(t20, edt, last_t20, last_edt));   // the first value
  std::memcpy(last_t20, t20, sizeof(t20));
  std::memcpy(last_edt, edt, sizeof(edt));
  b.add(ev(3, 0.0f, 0.0f));                         // counted, no value: the medians stay
  b.add(ev(3, 0.50f, 0.40f));
  b.medians(t20, edt);
  CHECK(!bands_due(t20, edt, last_t20, last_edt));
  b.add(ev(3, 0.53f, 0.40f));                       // T20 median 0.50 (3 values): still not
  b.medians(t20, edt);
  CHECK(!bands_due(t20, edt, last_t20, last_edt));
  b.add(ev(3, 0.60f, 0.40f));                       // 0.515: moved 0.015, not yet
  b.add(ev(3, 0.60f, 0.40f));                       // 0.53: moved 0.03
  b.medians(t20, edt);
  CHECK(bands_due(t20, edt, last_t20, last_edt));
  std::memcpy(last_t20, t20, sizeof(t20));
  b.add(ev(7, 0.0f, 0.25f));                        // another octave's first EDT
  b.medians(t20, edt);
  CHECK(bands_due(t20, edt, last_t20, last_edt));
}

// ---- the frame -----------------------------------------------------------------------------------

static void test_frame() {
  DecayEvent e;
  e.band = 5;
  e.start_tsf = 0x0123456789abLL;
  e.edt = 0.4876f;
  e.t20 = 0.5124f;
  e.r2 = 0.987f;
  e.range_db = 31.6f;
  uint8_t out[64];
  std::memset(out, 0xee, sizeof(out));
  encode_live_header(out, 3, 513, 184723202, 0x89abcdefu, 0x01);
  CHECK(encode_decay(out, e) == 35);
  CHECK(out[35] == 0xee);  // nothing past the frame
  DecayFrame f;
  CHECK(decode_decay(out, 35, f));
  CHECK(f.seq == 513 && f.grid == 184723202 && f.send_tsf == 0x89abcdefu && f.flags == 1);
  CHECK(f.kind == 0 && f.index == 5 && f.start_tsf_us == 0x0123456789abULL);
  CHECK(f.edt_ms == 488 && f.t20_ms == 512 && f.r2 == 252 && f.range_db == 32);
  CHECK(!decode_decay(out, 34, f));
  out[3] = 2;
  CHECK(!decode_decay(out, 35, f));
  out[3] = 3;
  CHECK(decode_decay(out, 40, f));  // a longer payload: fields a later version adds
  // Clamps: absent T20 is 0, a present value never 0, long ones at 65 535, negatives 0.
  CHECK(decay_ms_field(0.0f) == 0 && decay_ms_field(NAN) == 0 && decay_ms_field(0.0001f) == 1);
  CHECK(decay_ms_field(99.0f) == 65535);
  CHECK(decay_byte(300.0f) == 255 && decay_byte(-1.0f) == 0);
  e.start_tsf = -5;
  encode_decay(out, e);
  CHECK(decode_decay(out, 35, f) && f.start_tsf_us == 0);
}

// ---- shared vectors ------------------------------------------------------------------------------

static void write_vectors(const char *path) {
  struct V { uint16_t seq; int64_t grid; uint32_t send_tsf; uint8_t flags; DecayEvent e; };
  std::vector<V> v(4);
  v[0] = {7, 184723202, 2309737967u, 1, {}};
  v[0].e.band = 6;  // 1 kHz
  v[0].e.start_tsf = 3940760917333LL;
  v[0].e.edt = 0.4876f;
  v[0].e.t20 = 0.5124f;
  v[0].e.r2 = 0.9871f;
  v[0].e.range_db = 31.6f;
  v[1] = {65535, -1, 1234u, 0, {}};  // no clock: grid -1, start 0, no T20
  v[1].e.band = 0;  // 16 Hz (IM73D122 boards only)
  v[1].e.start_tsf = 0;
  v[1].e.edt = 1.2346f;
  v[1].e.t20 = 0.0f;
  v[1].e.r2 = 0.9123f;
  v[1].e.range_db = 22.2f;
  v[2] = {300, 184723300, 4294967295u, 1, {}};
  v[2].e.band = 10;  // 16 kHz (IM73D122 boards only)
  v[2].e.start_tsf = 3940761134933LL;
  v[2].e.edt = 0.7333f;
  v[2].e.t20 = 0.8017f;
  v[2].e.r2 = 1.0f;
  v[2].e.range_db = 41.4f;
  // Kind 1 (a type-2 bin) is reserved: the firmware never sends it. Built by hand so that a decoder
  // proves it still reads one; marked "reserved" in the JSON.
  v[3] = {301, 184723300, 4294967295u, 1, {}};
  v[3].e.kind = 1;
  v[3].e.band = 205;  // a type-2 bin index
  v[3].e.start_tsf = 3940761134933LL;
  v[3].e.edt = 0.7333f;
  v[3].e.t20 = 0.8017f;
  v[3].e.r2 = 1.0f;
  v[3].e.range_db = 41.4f;
  std::FILE *f = std::fopen(path, "w");
  if (f == nullptr) { std::printf("FAIL cannot write %s\n", path); failures++; return; }
  std::fprintf(f, "[\n");
  for (size_t i = 0; i < v.size(); i++) {
    uint8_t out[LIVE_TYPE3];
    encode_live_header(out, 3, v[i].seq, v[i].grid, v[i].send_tsf, v[i].flags);
    const size_t len = encode_decay(out, v[i].e);
    DecayFrame d;
    CHECK(decode_decay(out, len, d));
    std::fprintf(f, "  {\"hex\": \"");
    for (size_t k = 0; k < len; k++) std::fprintf(f, "%02x", out[k]);
    std::fprintf(f, "\",\n    \"type\": 3, \"seq\": %u, \"grid\": %lld, \"send_tsf\": %u, \"flags\": %u,\n", d.seq,
                 (long long) d.grid, d.send_tsf, d.flags);
    std::fprintf(f,
                 "    \"kind\": %u, \"index\": %u, \"start_tsf_us\": %llu, \"edt_ms\": %u, \"t20_ms\": %u, "
                 "\"r2\": %.17g, \"range_db\": %u%s}%s\n",
                 d.kind, d.index, (unsigned long long) d.start_tsf_us, d.edt_ms, d.t20_ms, (double) d.r2 / 255.0,
                 d.range_db, d.kind == 1 ? ",\n    \"reserved\": \"decoder test only\"" : "",
                 i + 1 < v.size() ? "," : "");
  }
  std::fprintf(f, "]\n");
  std::fclose(f);
}

// ---- the envelope loop's shape (cpu-load-analysis F2) ------------------------------------------

// OctaveEnvelopes as it was before its loop was split at the frame boundary: the frame check and
// the sink inside the per-sample loop. The reference the split loop is held to, bit for bit.
struct OldEnvelopes {
  Biquad f[DECAY_OCTAVES][2];
  float acc[DECAY_OCTAVES]{};
  size_t cnt[DECAY_OCTAVES]{};
  int smooth[DECAY_OCTAVES]{};
  int64_t delay[DECAY_OCTAVES]{};
  float ring[DECAY_OCTAVES][MAX_SMOOTH_FRAMES]{};
  int pos[DECAY_OCTAVES]{};
  int filled[DECAY_OCTAVES]{};
  int64_t count48 = 0, count6 = 0;
  OldEnvelopes() {
    for (int j = 0; j < DECAY_OCTAVES; j++) {
      octave_sections(decay_octave_hz(j), octave_rate(j), f[j]);
      smooth[j] = std::min(octave_smooth_frames(j), MAX_SMOOTH_FRAMES);
      delay[j] = (int64_t) std::llround(octave_delay_s(j) * 48000.0);
    }
  }
  float smoothed(int j, float frame_ms) {
    ring[j][pos[j]] = frame_ms;
    pos[j] = (pos[j] + 1) % smooth[j];
    if (filled[j] < smooth[j]) filled[j]++;
    float sum = 0.0f;
    for (int k = 0; k < filled[j]; k++) sum += ring[j][k];
    return env_db(sum / (float) filled[j]);
  }
  static void store(Biquad &q, float z1, float z2) {
    q.z1 = std::fabs(z1) < 1e-15f ? 0.0f : z1;
    q.z2 = std::fabs(z2) < 1e-15f ? 0.0f : z2;
  }
  template<typename T, typename Index, typename Sink>
  void run(int j, const T *in, size_t n, size_t frame, Index &&index, Sink &&sink) {
    Biquad &F = f[j][0];
    Biquad &G = f[j][1];
    const float fb0 = F.b0, fb2 = F.b2, fa1 = F.a1, fa2 = F.a2;
    const float gb0 = G.b0, gb2 = G.b2, ga1 = G.a1, ga2 = G.a2;
    float f1 = F.z1, f2 = F.z2, g1 = G.z1, g2 = G.z2, a = acc[j];
    size_t c = cnt[j];
    for (size_t i = 0; i < n; i++) {
      const float x = (float) in[i];
      const float u = fb0 * x + f1;
      f1 = f2 - fa1 * u;
      f2 = fb2 * x - fa2 * u;
      const float y = gb0 * u + g1;
      g1 = g2 - ga1 * y;
      g2 = gb2 * u - ga2 * y;
      a += y * y;
      if (++c == frame) {
        sink(j, smoothed(j, a / (float) frame), index(i) - delay[j]);
        a = 0.0f;
        c = 0;
      }
    }
    store(F, f1, f2);
    store(G, g1, g2);
    acc[j] = a;
    cnt[j] = c;
  }
  template<typename Sink> void push48(const int16_t *in, size_t n, Sink &&sink) {
    for (int j = DECAY_LOW_OCTAVES; j < DECAY_OCTAVES; j++)
      run(j, in, n, ENV_48K, [&](size_t i) { return count48 + (int64_t) i; }, sink);
    count48 += (int64_t) n;
  }
  template<typename Sink> void push6(const float *in, size_t n, Sink &&sink) {
    for (int j = 0; j < DECAY_LOW_OCTAVES; j++)
      run(j, in, n, ENV_6K, [&](size_t i) { return Decimator8::input_index(count6 + (int64_t) i); }, sink);
    count6 += (int64_t) n;
  }
};

struct EnvCall {
  int band;
  float db;
  int64_t index;
  bool operator==(const EnvCall &o) const {
    return band == o.band && index == o.index && std::memcmp(&db, &o.db, sizeof(float)) == 0;
  }
};

// The split loop gives the same sink calls, bit for bit, as the old loop, and the same for any read
// chunk size: 1, 7, 480 (one frame), 481 and 2048 (the worker's hop) samples at 48 kHz.
static void test_envelope_split() {
  // 3 s of music-like sound (noise, a bass tone, a mid tone), then 1 s of a fall.
  const size_t N = 4 * 48000;
  std::mt19937 rng(11);
  std::normal_distribution<float> noise(0.0f, 300.0f);
  std::vector<int16_t> in(N);
  for (size_t i = 0; i < N; i++) {
    const double t = (double) i / 48000.0;
    const double g = t < 3.0 ? 1.0 : std::exp(-(t - 3.0) * 6.9);
    const double v = g * (noise(rng) + 4000.0 * std::sin(2 * M_PI * 47.0 * t) + 2500.0 * std::sin(2 * M_PI * 1100.0 * t)) +
                     noise(rng) * 0.01;
    in[i] = (int16_t) std::lround(std::max(-32768.0, std::min(32767.0, v)));
  }
  Decimator8 dec;
  std::vector<float> d6(N / 8 + 1);
  size_t n6 = 0;
  dec.push(in.data(), N, d6.data(), n6);

  auto run_new = [&](size_t chunk) {
    std::vector<EnvCall> calls;
    OctaveEnvelopes env(FULL_RANGE);
    auto sink = [&](int band, float db, int64_t index) { calls.push_back({band, db, index}); };
    const size_t chunk6 = std::max<size_t>(1, chunk / 8);
    for (size_t i = 0, k = 0; i < N; i += chunk) {
      const size_t m = std::min(chunk, N - i);
      env.push48(in.data() + i, m, sink);
      // The decimator's outputs of this chunk, as the worker hands them on.
      const size_t until = std::min(n6, (i + m) / 8);
      while (k < until) {
        const size_t q = std::min(chunk6, until - k);
        env.push6(d6.data() + k, q, sink);
        k += q;
      }
    }
    return calls;
  };
  auto run_old = [&](size_t chunk) {
    std::vector<EnvCall> calls;
    OldEnvelopes env;
    auto sink = [&](int band, float db, int64_t index) { calls.push_back({band, db, index}); };
    const size_t chunk6 = std::max<size_t>(1, chunk / 8);
    for (size_t i = 0, k = 0; i < N; i += chunk) {
      const size_t m = std::min(chunk, N - i);
      env.push48(in.data() + i, m, sink);
      const size_t until = std::min(n6, (i + m) / 8);
      while (k < until) {
        const size_t q = std::min(chunk6, until - k);
        env.push6(d6.data() + k, q, sink);
        k += q;
      }
    }
    return calls;
  };
  // Calls arrive per push, band by band: compare per band, in order.
  auto by_band = [](const std::vector<EnvCall> &c) {
    std::vector<std::vector<EnvCall>> b(DECAY_OCTAVES);
    for (const EnvCall &e : c) b[e.band].push_back(e);
    return b;
  };
  const auto ref = by_band(run_new(2048));
  size_t frames = 0;
  for (const auto &b : ref) frames += b.size();
  CHECK(frames >= 11 * 390);
  for (size_t chunk : {(size_t) 1, (size_t) 7, (size_t) 480, (size_t) 481, (size_t) 2048}) {
    const auto got = by_band(run_new(chunk)), old = by_band(run_old(chunk));
    CHECK(got == old);  // the split loop against the old one, same chunks
    CHECK(got == ref);  // any chunk size against the hop
  }
  std::printf("envelope split loop: %zu frames, identical to the old loop and across chunk sizes\n", frames);
}

int main(int argc, char **argv) {
  test_envelope_split();
  test_fit();
  test_t60_table();
  test_short_decays_not_bent();
  test_second_note_rejected();
  test_hold();
  test_background_floor();
  test_noise_floor();
  test_chain();
  test_filter_ringing_rejected();
  test_music_then_stop();
  test_noise_floor_of_noise();
  test_long_hold();
  test_queue();
  test_reverb_stats();
  test_frame();
  if (argc > 1) write_vectors(argv[1]);
  if (failures == 0) std::printf("ok decay fit\n");
  return failures == 0 ? 0 : 1;
}
