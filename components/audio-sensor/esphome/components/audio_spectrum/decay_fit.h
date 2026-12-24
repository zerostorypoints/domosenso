#pragma once
// Type 3, blind decay (SPEC-082 Amendment 3): the board waits for the music to let go and fits the
// fall. Std only, so the host test builds it unchanged.
//
// - Envelopes: octaves 16 Hz-16 kHz (11, index 0-10), a fourth-order band-pass each (two sections,
//   -3 dB edges at f0 x 2^(+-1/3), the 16 kHz octave's upper edge at 18 kHz; the 16, 31.5 and 63 Hz
//   octaves on the 6 kHz decimated path, the rest at 48 kHz), one value every 10 ms: the mean square
//   over at least one period of the band's lower edge, in dBFS, stamped with the instant it stands
//   for (the band-pass's delay and half the smoothing taken out). A board runs only the octaves its
//   microphone covers (board_type.h): 0-10 on the IM73D122, 1-9 elsewhere.
// - Event: a band held for at least 300 ms (within 3 dB of the hold's mean), then falling at least
//   20 dB within 2 s, the fall used only while it stays 10 dB or more above the band's noise floor
//   (the lowest 5 s Leq of the last 10 minutes, rising at most 3 dB a minute, so sustained music
//   does not raise it).
// - Fit: least squares on the dB envelope, EDT (0 to -10 dB, from the first frame below the hold)
//   and T20 (-5 to -25 dB, when the range reaches -25 dB), each as seconds to -60 dB. Rejected when
//   r2 < 0.9, when the slope of the fitted range's two halves differ by more than 30 % of its slope
//   (a new note came in), or when either value is under twice the octave's band-pass's own T60
//   (its ringing, not the room's).
// - Octaves only: no per-bin decays (type 3 kind 1 is reserved). Type 2's 683 ms window smears a
//   fall to about T60 1.2 s, longer than most rooms' modes.
#include <algorithm>
#include <cmath>
#include <complex>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>

#include "bass_frame.h"
#include "board_type.h"
#include "decay_frame.h"
#include "decimator.h"

namespace audio_spectrum {

constexpr int DECAY_OCTAVES = 11;      // 16 Hz-16 kHz
constexpr int DECAY_LOW_OCTAVES = 3;   // 16, 31.5 and 63 Hz from the 6 kHz path
constexpr size_t ENV_48K = 480;        // 10 ms at 48 kHz: one envelope value per band
constexpr size_t ENV_6K = 60;          // 10 ms at 6 kHz
constexpr float ENV_S = 0.01f;
// The Home Assistant sensor's octaves: 500 Hz and 1 kHz.
constexpr int REVERB_OCTAVE_LO = 5;
constexpr int REVERB_OCTAVE_HI = 6;
// The whole range: what a board without a stated microphone (the host tests) runs.
constexpr BoardRange FULL_RANGE = board_range(Microphone::IM73D122);

// The event rule.
constexpr float HOLD_DB = 3.0f;        // held: within 3 dB of the hold's mean
constexpr float TOP_DB = 1.0f;         // the fall starts after the hold's last frame within 1 dB of its mean
constexpr float HOLD_S = 0.3f;
constexpr float FALL_S = 2.0f;
constexpr float FALL_MIN_DB = 20.0f;
constexpr float T20_RANGE_DB = 25.0f;
constexpr float FLOOR_DB = 10.0f;      // the fall counts only this far above the noise floor
// A rise this far above the fall's lowest frame is a new note: the fall ends before it. Wider than
// the hold's 3 dB: a 10 ms envelope of a band of music ripples by a few dB.
constexpr float RISE_DB = 6.0f;
constexpr float MIN_R2 = 0.9f;
constexpr float MAX_BEND = 0.3f;
constexpr int BEND_MIN_POINTS = 3;  // per half
// A fit under this many times the band-pass's own T60 measures the filter's ringing (SPEC-082
// Amendment 3).
constexpr double FILTER_FLOOR_FACTOR = 2.0;

// Octave j's centre: 1 kHz x 2^(j - 6), 15.625 Hz-16 kHz (nominal 16, 31.5 ... 16k).
inline double decay_octave_hz(int j) { return 1000.0 * std::pow(2.0, (double) (j - 6)); }

// dBFS of a mean square in int16 units, as to_dbfs; -140 for silence.
inline float env_db(float mean_square) {
  if (!(mean_square > 0.0f)) return -140.0f;
  const float db = 10.0f * std::log10(mean_square / (32768.0f * 32768.0f));
  return db < -140.0f ? -140.0f : db;
}

// One second-order section, direct form II transposed, b1 = 0 (a band-pass section).
struct Biquad {
  float b0{0}, b2{0}, a1{0}, a2{0};
  float z1{0}, z2{0};
};

// The -3 dB edges of each octave filter: a third of an octave either side of the centre. A fourth-
// order Butterworth band-pass with these edges leaves a tone at a neighbouring octave's centre 18 dB
// or more down (SPEC-082 Amendment 3; one second-order section left it at about -7 dB, and its fall
// would count as an event there too); flat at the centre, 0 dB there.
constexpr double OCTAVE_EDGE_OCT = 1.0 / 3.0;
// The 16 kHz octave's upper edge (20.2 kHz by the rule above) is held at 18 kHz: that close to
// Nyquist the bilinear transform's pre-warping stretches the analogue band to almost two octaves,
// and an 8 kHz tone would leak in at about -16 dB; with 18 kHz it is down 19.4 dB (host test), like
// the other octaves' neighbours. The IM73D122 is 3 dB down at 19 kHz anyway.
constexpr double OCTAVE_TOP_EDGE_HZ = 18000.0;

// Octave j's band-pass as two cascaded sections: the analogue fourth-order Butterworth band-pass
// (a second-order low-pass prototype shifted to f0), bilinear with pre-warped edges, each section
// one conjugate pole pair over s, then scaled so the cascade is exactly 0 dB at f0.
inline void octave_sections(double f0, double fs, Biquad out[2]) {
  const double k = 2.0 * fs;
  const double w1 = k * std::tan(M_PI * f0 * std::pow(2.0, -OCTAVE_EDGE_OCT) / fs);
  const double hi = std::min(f0 * std::pow(2.0, OCTAVE_EDGE_OCT), OCTAVE_TOP_EDGE_HZ);
  const double w2 = k * std::tan(M_PI * hi / fs);
  const double w0 = std::sqrt(w1 * w2), bw = w2 - w1;
  // The prototype's upper pole e^(j 3pi/4) gives two band-pass poles; their conjugates come from
  // the lower one. Each section: s / (s^2 - 2 Re(p) s + |p|^2).
  const std::complex<double> p = std::polar(1.0, 3.0 * M_PI / 4.0) * (bw / 2.0);
  const std::complex<double> r = std::sqrt(p * p - w0 * w0);
  const std::complex<double> poles[2] = {p + r, p - r};
  std::complex<double> gain = 1.0;
  const std::complex<double> z = std::polar(1.0, 2.0 * M_PI * f0 / fs);
  for (int i = 0; i < 2; i++) {
    const double a = -2.0 * poles[i].real(), b = std::norm(poles[i]);
    const double d0 = k * k + a * k + b;
    Biquad &q = out[i];
    q.b0 = (float) (k / d0);
    q.b2 = (float) (-k / d0);
    q.a1 = (float) ((2.0 * b - 2.0 * k * k) / d0);
    q.a2 = (float) ((k * k - a * k + b) / d0);
    const std::complex<double> zi = 1.0 / z;
    gain *= ((double) q.b0 + (double) q.b2 * zi * zi) / (1.0 + (double) q.a1 * zi + (double) q.a2 * zi * zi);
  }
  // 0 dB at the centre: half the correction on each section.
  const float g = (float) (1.0 / std::sqrt(std::abs(gain)));
  for (int i = 0; i < 2; i++) {
    out[i].b0 *= g;
    out[i].b2 *= g;
  }
}

// The rate octave j's band-pass runs at.
inline double octave_rate(int j) { return j < DECAY_LOW_OCTAVES ? 6000.0 : 48000.0; }

// How many 10 ms frames the envelope of octave j is the mean over: at least one period of the
// band's lower edge (f0 / sqrt 2), so a steady tone ripples by well under 0.5 dB (SPEC-082
// Amendment 3): 10 (100 ms) at 16 Hz, 5 at 31.5 Hz, 3 at 63 Hz, 2 at 125 Hz, 1 from 250 Hz up.
inline int octave_smooth_frames(int j) {
  const double period_ms = 1000.0 / (decay_octave_hz(j) / std::sqrt(2.0));
  return (int) std::ceil(period_ms / 10.0 - 1e-9);
}
constexpr int MAX_SMOOTH_FRAMES = 10;  // octave 0's; the envelopes' rings hold this many

// The T60 of octave j's band-pass's own ringing: its slowest pole pair's, from the float
// coefficients it runs (a section's poles have |p|^2 = a2, so 60 dB takes -6 / log10(a2) samples).
// About 0.51 s at 16 Hz, halving with each octave up.
inline double octave_filter_t60(int j) {
  Biquad f[2];
  const double fs = octave_rate(j);
  octave_sections(decay_octave_hz(j), fs, f);
  double t60 = 0;
  for (const Biquad &q : f) t60 = std::max(t60, -6.0 / std::log10((double) q.a2) / fs);
  return t60;
}

// The shortest T60 octave j reports: twice its band-pass's own (SPEC-082 Amendment 3). Below it the
// fall measured is mostly the filter's: through the whole chain a T20 lands within 5 % just above
// it, and a stop that only rings the filter would read about 0.3 s at 16 Hz (host test).
inline double octave_t60_floor(int j) { return FILTER_FLOOR_FACTOR * octave_filter_t60(j); }

// How late octave j's envelope is against the sound it measures, in s: the band-pass's group delay
// at f0 (from its float coefficients) plus half its smoothing (the mean of the last frames stands
// for their middle). About 112 ms at 16 Hz, 6 ms at 1 kHz.
inline double octave_delay_s(int j) {
  Biquad f[2];
  const double fs = octave_rate(j), f0 = decay_octave_hz(j);
  octave_sections(f0, fs, f);
  auto phase = [&](double hz) {
    const std::complex<double> zi = std::polar(1.0, -2.0 * M_PI * hz / fs);
    std::complex<double> h = 1.0;
    for (const Biquad &q : f)
      h *= ((double) q.b0 + (double) q.b2 * zi * zi) / (1.0 + (double) q.a1 * zi + (double) q.a2 * zi * zi);
    return std::arg(h);
  };
  const double df = f0 * 1e-4;
  const double group = -(phase(f0 + df) - phase(f0 - df)) / (2.0 * M_PI * 2.0 * df);
  const int smooth = std::min(octave_smooth_frames(j), MAX_SMOOTH_FRAMES);
  return group + 0.5 * smooth * (double) ENV_S;
}

// The octave envelopes of the board's range (the others are not computed). push48 takes the 48 kHz
// samples, push6 the decimator's outputs, each in order from the first; sink(band, db, index) gets
// one value every 10 ms per band: the mean square of the last octave_smooth_frames(band) 10 ms
// frames, index the 48 kHz sample (counted from the first push48 sample) it stands for: the newest
// frame's end less octave_delay_s(band), so a fall's start lands where the sound stopped.
class OctaveEnvelopes {
 public:
  explicit OctaveEnvelopes(BoardRange range = FULL_RANGE) : range_(range) {
    for (int j = 0; j < DECAY_OCTAVES; j++) {
      octave_sections(decay_octave_hz(j), octave_rate(j), this->f_[j]);
      this->smooth_[j] = std::min(octave_smooth_frames(j), MAX_SMOOTH_FRAMES);
      this->delay_[j] = (int64_t) std::llround(octave_delay_s(j) * 48000.0);
    }
  }

  template<typename Sink> void push48(const int16_t *in, size_t n, Sink &&sink) {
    for (int j = DECAY_LOW_OCTAVES; j < DECAY_OCTAVES; j++)
      if (this->range_.covers(j))
        this->run_(j, in, n, ENV_48K, [&](size_t i) { return this->count48_ + (int64_t) i; }, sink);
    this->count48_ += (int64_t) n;
  }

  template<typename Sink> void push6(const float *in, size_t n, Sink &&sink) {
    for (int j = 0; j < DECAY_LOW_OCTAVES; j++)
      if (this->range_.covers(j))
        this->run_(j, in, n, ENV_6K,
                   [&](size_t i) { return Decimator8::input_index(this->count6_ + (int64_t) i); }, sink);
    this->count6_ += (int64_t) n;
  }

  int smooth_frames(int j) const { return this->smooth_[j]; }

 private:
  // One band at a time: its coefficients and state stay in registers over the block. The inner loop
  // runs to the next 10 ms frame's end and holds only the filter: with the sink's call and the
  // 64-bit index inside it, -Os spilled every coefficient and state to the stack on each sample.
  // The same operations in the same order as one loop with the frame check per sample.
  template<typename T, typename Index, typename Sink>
  void run_(int j, const T *in, size_t n, size_t frame, Index &&index, Sink &&sink) {
    Biquad &f = this->f_[j][0];
    Biquad &g = this->f_[j][1];
    const float fb0 = f.b0, fb2 = f.b2, fa1 = f.a1, fa2 = f.a2;
    const float gb0 = g.b0, gb2 = g.b2, ga1 = g.a1, ga2 = g.a2;
    float f1 = f.z1, f2 = f.z2, g1 = g.z1, g2 = g.z2, acc = this->acc_[j];
    size_t cnt = this->cnt_[j];
    size_t i = 0;
    while (i < n) {
      const size_t take = std::min(n - i, frame - cnt);
      const T *p = in + i;
      for (size_t k = 0; k < take; k++) {
        const float x = (float) p[k];
        const float u = fb0 * x + f1;
        f1 = f2 - fa1 * u;
        f2 = fb2 * x - fa2 * u;
        const float y = gb0 * u + g1;
        g1 = g2 - ga1 * y;
        g2 = gb2 * u - ga2 * y;
        acc += y * y;
      }
      i += take;
      cnt += take;
      if (cnt == frame) {
        // The frame ended on sample i - 1 of this push.
        sink(j, this->smoothed_(j, acc / (float) frame), index(i - 1) - this->delay_[j]);
        acc = 0.0f;
        cnt = 0;
      }
    }
    store(f, f1, f2);
    store(g, g1, g2);
    this->acc_[j] = acc;
    this->cnt_[j] = cnt;
  }

  // The mean of the band's last smooth_ frames, in dBFS; fewer at the start.
  float smoothed_(int j, float frame_ms) {
    float *ring = this->ring_[j];
    ring[this->pos_[j]] = frame_ms;
    this->pos_[j] = (this->pos_[j] + 1) % this->smooth_[j];
    if (this->filled_[j] < this->smooth_[j]) this->filled_[j]++;
    float sum = 0.0f;
    for (int k = 0; k < this->filled_[j]; k++) sum += ring[k];
    return env_db(sum / (float) this->filled_[j]);
  }

  // Digital silence lets the state decay into denormals, slow on some FPUs: flush them.
  static void store(Biquad &f, float z1, float z2) {
    f.z1 = std::fabs(z1) < 1e-15f ? 0.0f : z1;
    f.z2 = std::fabs(z2) < 1e-15f ? 0.0f : z2;
  }

  BoardRange range_;
  Biquad f_[DECAY_OCTAVES][2];
  float acc_[DECAY_OCTAVES]{};
  size_t cnt_[DECAY_OCTAVES]{};
  int smooth_[DECAY_OCTAVES]{};
  int64_t delay_[DECAY_OCTAVES]{};  // 48 kHz samples
  float ring_[DECAY_OCTAVES][MAX_SMOOTH_FRAMES]{};
  int pos_[DECAY_OCTAVES]{};
  int filled_[DECAY_OCTAVES]{};
  int64_t count48_{0};
  int64_t count6_{0};
};

// A band's noise floor (SPEC-082 Amendment 3): the lowest of the last 10 minutes' 5 s Leqs
// (consecutive windows, each the energy mean of its 500 envelope frames; 120 of them), allowed to
// rise at most 3 dB a minute. It falls at once. Why 5 s: in the low octaves the 10 ms envelope of
// noise swings widely (16 Hz: about 0.75 of bandwidth-time per frame). A per-second 10th
// percentile's minimum sits 20-35 dB under the noise; even a 1 s Leq spreads several dB in a narrow
// low band, and the minimum of 600 of them reads 3-5 dB low at 16 Hz. The minimum of 5 s Leqs stays
// about 2 dB under the noise or closer. Frames at -140 (env_db's floor: digital silence) are left out
// of a window's Leq, and a window with fewer than MIN_COUNTED other frames is not counted at all: a
// few frames between stretches of silence would otherwise set the floor. Windows not counted do not
// age the ring, so the 10 minutes and the 3 dB a minute count counted windows, not wall time.
// Sustained music does not raise the floor while a quiet 5 s is in the window, and after ten minutes
// of music without one it creeps up slowly, so the stop after a long passage still counts. NaN until
// the first counted window: no event in a board's first 5 s of sound. Type 4's L90 does not
// replace it: that one is broadband and A-weighted, and as an octave's floor it would sit above
// most octaves' quiet level. DecayDetector::set_noise_floor can still set a band's floor from
// outside.
class NoiseFloor {
 public:
  static constexpr int FRAMES = 500;     // one window: 5 s of 10 ms frames
  static constexpr int MIN_COUNTED = FRAMES / 2;  // frames above SILENCE_DB for a window to count
  static constexpr int WINDOWS = 120;    // 10 minutes
  static constexpr float RISE_DB_PER_WINDOW = 3.0f / 60.0f * 5.0f;  // 3 dB a minute
  static constexpr float SILENCE_DB = -140.0f;  // env_db's floor

  void push(float db) {
    if (db > SILENCE_DB) {
      this->sum_ += std::pow(10.0f, db / 10.0f);
      this->n_++;
    }
    if (++this->frames_ < FRAMES) return;
    const int n = this->n_;
    const float sum = this->sum_;
    this->frames_ = this->n_ = 0;
    this->sum_ = 0.0f;
    if (n < MIN_COUNTED) return;  // mostly digital silence: not counted
    this->leq_[this->pos_] = 10.0f * std::log10(sum / (float) n);
    this->pos_ = (this->pos_ + 1) % WINDOWS;
    if (this->count_ < WINDOWS) this->count_++;
    float lowest = this->leq_[0];
    for (int i = 1; i < this->count_; i++) lowest = std::min(lowest, this->leq_[i]);
    if (std::isnan(this->value_) || lowest <= this->value_)
      this->value_ = lowest;
    else
      this->value_ = std::min(lowest, this->value_ + RISE_DB_PER_WINDOW);
  }
  float value() const { return this->value_; }

 private:
  float sum_{0.0f};  // the window's energy so far, in mean-square units relative to full scale
  int n_{0};         // frames above SILENCE_DB in it
  int frames_{0};    // frames in it
  float leq_[WINDOWS]{};
  int pos_{0};
  int count_{0};
  float value_{NAN};
};

// FILTER: under the octave's filter floor (octave_t60_floor).
enum class DecayReject : uint8_t { NONE, NO_FLOOR, RANGE, SHORT, SLOPE, R2, BEND, FILTER, COUNT };

struct DecayFit {
  DecayReject why{DecayReject::NONE};
  float edt{0};
  float t20{0};    // 0 when the range did not reach -25 dB
  float r2{0};
  float range{0};
  float t0{0};     // s after rel[0] where the EDT line crosses 0 dB: the fall's start
};

struct DecayLine {
  double slope{0}, icept{0}, r2{0};
};

// Least squares of y[a..b] (inclusive) against i x dt.
inline DecayLine fit_decay_line(const float *y, int a, int b, double dt) {
  DecayLine l;
  const int n = b - a + 1;
  if (n < 2) return l;
  double sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (int i = a; i <= b; i++) {
    const double x = (double) i * dt;
    sx += x;
    sy += y[i];
    sxx += x * x;
    sxy += x * y[i];
  }
  const double den = n * sxx - sx * sx;
  if (!(den > 0)) return l;
  l.slope = (n * sxy - sx * sy) / den;
  l.icept = (sy - l.slope * sx) / n;
  const double mean = sy / n;
  double tot = 0, res = 0;
  for (int i = a; i <= b; i++) {
    const double e = y[i] - (l.icept + l.slope * (double) i * dt);
    tot += (y[i] - mean) * (y[i] - mean);
    res += e * e;
  }
  l.r2 = tot > 0 ? 1.0 - res / tot : 0.0;
  return l;
}

inline int first_at_or_below(const float *y, int a, int m, float v) {
  for (int i = a; i < m; i++)
    if (y[i] <= v) return i;
  return -1;
}

// The fit of one fall: rel[0..m) in dB against the hold's level, one frame of frame_s apart.
// min_points: frames from the start to -20 dB at least.
inline DecayFit fit_decay(const float *rel, int m, float frame_s, int min_points) {
  DecayFit f;
  float lo = 0.0f;
  for (int i = 0; i < m; i++) lo = std::min(lo, rel[i]);
  f.range = -lo;
  if (m < 2 || f.range < FALL_MIN_DB) {
    f.why = DecayReject::RANGE;
    return f;
  }
  const double dt = frame_s;
  const int i20 = first_at_or_below(rel, 0, m, -FALL_MIN_DB);
  const int i10 = first_at_or_below(rel, 0, m, -10.0f);
  if (i20 + 1 < min_points || i10 < 1) {
    f.why = DecayReject::SHORT;
    return f;
  }
  // EDT from the first frame below the hold (SPEC-082 Amendment 3): rel[0] is the hold's last top
  // frame, still on the plateau, and with it the line would bend over the knee (about 8 % long at
  // T60 0.25 s with 10 ms frames). Kept when only it and the -10 dB frame exist.
  const int e0 = i10 >= 2 ? 1 : 0;
  const DecayLine edt = fit_decay_line(rel, e0, i10, dt);
  if (!(edt.slope < 0)) {
    f.why = DecayReject::SLOPE;
    return f;
  }
  f.edt = (float) (-60.0 / edt.slope);
  f.t0 = (float) (-edt.icept / edt.slope);
  DecayLine main = edt;
  int a = e0, b = i10;
  float split = -5.0f;
  if (f.range >= T20_RANGE_DB) {
    const int i5 = first_at_or_below(rel, 0, m, -5.0f);
    const int i25 = first_at_or_below(rel, 0, m, -T20_RANGE_DB);
    if (i5 >= 0 && i25 - i5 + 1 >= 3) {
      const DecayLine t = fit_decay_line(rel, i5, i25, dt);
      if (!(t.slope < 0)) {
        f.why = DecayReject::SLOPE;
        return f;
      }
      f.t20 = (float) (-60.0 / t.slope);
      main = t;
      a = i5;
      b = i25;
      split = -15.0f;
    }
  }
  f.r2 = (float) main.r2;
  if (main.r2 < MIN_R2) {
    f.why = DecayReject::R2;
    return f;
  }
  // The halves of the fitted range by level (-5 to -15, -15 to -25 dB): a note that holds the fall
  // for a while flattens one of them. Only with 3 points or more in each half (they share the
  // split point): a 2-point slope of a short real decay is mostly the envelope's noise.
  int s = first_at_or_below(rel, a, b + 1, split);
  s = std::max(a + 1, std::min(b - 1, s));
  if (s - a + 1 >= BEND_MIN_POINTS && b - s + 1 >= BEND_MIN_POINTS) {
    const DecayLine h1 = fit_decay_line(rel, a, s, dt);
    const DecayLine h2 = fit_decay_line(rel, s, b, dt);
    if (std::fabs(h1.slope - h2.slope) > MAX_BEND * std::fabs(main.slope)) {
      f.why = DecayReject::BEND;
      return f;
    }
  }
  return f;
}

struct DecayParams {
  float frame_s;
  int hold_frames;  // held at least this many frames
  int max_frames;   // the fall is looked at over this many frames after its start (2 s)
  int min_points;
};

// One band's hold-then-fall state machine over its frames. CAP: frames kept, at least
// max_frames plus the lag between the hold's last top frame and the first falling one.
template<int CAP> class DecayTrack {
 public:
  enum class Step : uint8_t { NONE, EVENT, REJECTED };

  // floor: the level a fall must stay at or above (noise floor + 10 dB); NaN = no floor yet, -inf =
  // none needed. allow(top_frame, level) may refuse a fall's start.
  // On EVENT fills ev's times and fit and start_db (the hold's level); on REJECTED, why.
  template<typename Allow>
  Step push(float x, int64_t tsf, float floor, const DecayParams &p, float *scratch, DecayEvent &ev, DecayReject &why,
            float &start_db, Allow &&allow) {
    const int64_t n = this->n_++;
    this->hist_[n % CAP] = x;
    if (!this->falling_) {
      if (this->hold_n_ == 0) {
        this->begin_hold_(x, n, tsf);
        return Step::NONE;
      }
      const float mean = (float) (this->hold_sum_ / (double) this->hold_n_);
      if (std::fabs(x - mean) <= HOLD_DB) {
        this->hold_sum_ += x;
        this->hold_n_++;
        if (x >= mean - TOP_DB) {
          this->top_n_ = n;
          this->top_tsf_ = tsf;
        }
        return Step::NONE;
      }
      const bool held = this->top_n_ - this->hold_start_ + 1 >= p.hold_frames;
      if (!(x < mean - HOLD_DB) || !held || n - this->top_n_ >= CAP - p.max_frames - 1 ||
          !allow(this->top_n_, mean)) {
        this->begin_hold_(x, n, tsf);
        return Step::NONE;
      }
      if (std::isnan(floor)) {
        this->begin_hold_(x, n, tsf);
        why = DecayReject::NO_FLOOR;
        return Step::REJECTED;
      }
      this->falling_ = true;
      this->l0_ = mean;
      this->min_ = x;
    }
    // Falling: frames top_n_ .. n.
    bool end = false;
    int64_t last = n;
    if (x > this->min_ + RISE_DB || !(x >= floor)) {
      end = true;
      last = n - 1;
    } else {
      this->min_ = std::min(this->min_, x);
      end = n - this->top_n_ >= p.max_frames;
    }
    if (!end) return Step::NONE;
    this->falling_ = false;
    const int m = (int) (last - this->top_n_ + 1);
    for (int i = 0; i < m; i++) scratch[i] = this->hist_[(this->top_n_ + i) % CAP] - this->l0_;
    const DecayFit fit = fit_decay(scratch, m, p.frame_s, p.min_points);
    const int64_t start_tsf = this->top_tsf_;
    start_db = this->l0_;
    this->begin_hold_(x, n, tsf);
    if (fit.why != DecayReject::NONE) {
      why = fit.why;
      return Step::REJECTED;
    }
    ev.start_tsf = start_tsf > 0 ? start_tsf + (int64_t) std::llround((double) fit.t0 * 1e6) : 0;
    ev.edt = fit.edt;
    ev.t20 = fit.t20;
    ev.r2 = fit.r2;
    ev.range_db = fit.range;
    return Step::EVENT;
  }

  // Frame n's level; n within the last CAP frames.
  float at(int64_t n) const { return this->hist_[n % CAP]; }

 private:
  void begin_hold_(float x, int64_t n, int64_t tsf) {
    this->hold_sum_ = x;
    this->hold_n_ = 1;
    this->hold_start_ = n;
    this->top_n_ = n;
    this->top_tsf_ = tsf;
  }

  float hist_[CAP]{};
  int64_t n_{0};
  bool falling_{false};
  // Double: a quiet band can hold for hours (360 000 frames an hour), and a float sum that large
  // rounds each frame by several dB. One soft-double add a frame per band is cheap.
  double hold_sum_{0};
  int64_t hold_n_{0};
  int64_t hold_start_{0};
  int64_t top_n_{0};
  int64_t top_tsf_{0};
  float l0_{0};
  float min_{0};
};

// A small queue of events from the worker's feed to its send point.
class DecayQueue {
 public:
  bool put(const DecayEvent &e) {
    if (this->count_ == SIZE) {
      this->dropped_++;
      return false;
    }
    this->q_[(this->head_ + this->count_) % SIZE] = e;
    this->count_++;
    return true;
  }
  bool take(DecayEvent &e) {
    if (!this->peek(e)) return false;
    this->pop();
    return true;
  }
  // The oldest, left in place (a send the radio refused tries again); pop() removes it.
  bool peek(DecayEvent &e) const {
    if (this->count_ == 0) return false;
    e = this->q_[this->head_];
    return true;
  }
  void pop() {
    if (this->count_ == 0) return;
    this->head_ = (this->head_ + 1) % SIZE;
    this->count_--;
  }
  void clear() { this->head_ = this->count_ = 0; }
  uint32_t dropped() const { return this->dropped_; }

 private:
  static constexpr size_t SIZE = 16;
  DecayEvent q_[SIZE];
  size_t head_{0};
  size_t count_{0};
  uint32_t dropped_{0};
};

// Type 3's events on their way to the radio (SPEC-082 Amendment 3). send() goes through them oldest
// first, one try each per frame, while the radio takes them. Only a frame that went out takes a
// sequence number, so a gap at the receiver is a frame lost on the air, not a refusal. An event the
// radio refuses TRIES times (one try per frame) is dropped, so a radio that keeps refusing never
// holds the queue. clear() while the live path is down.
class DecayOutbox {
 public:
  static constexpr int TRIES = 3;

  void put(const DecayEvent &e) { this->q_.put(e); }
  void clear() {
    this->q_.clear();
    this->tries_ = 0;
  }
  // send(event, seq) -> whether the radio took the frame.
  template<typename Send> void send(Send &&send) {
    DecayEvent e;
    while (this->q_.peek(e)) {
      if (send(e, this->seq_)) {
        this->seq_++;
        this->tries_ = 0;
        this->q_.pop();
        continue;
      }
      if (++this->tries_ >= TRIES) {
        this->q_.pop();
        this->tries_ = 0;
        this->given_up_++;
      }
      return;
    }
  }
  uint16_t seq() const { return this->seq_; }
  uint32_t given_up() const { return this->given_up_; }  // refused TRIES times, dropped
  uint32_t dropped() const { return this->q_.dropped(); }  // the queue was full

 private:
  DecayQueue q_;
  uint16_t seq_{0};
  uint8_t tries_{0};
  uint32_t given_up_{0};
};

// The octave events. push_envelope takes each band's 10 ms frames in order (tsf_us: the frame's
// end in TSF µs, 0 without a clock); take() hands the events found, oldest first.
class DecayDetector {
 public:
  // -20 dB no sooner than the 4th frame (30 ms, a T60 of 90 ms): a faster drop is a step, not a
  // room, and the fit from the first falling frame would rest on two points.
  static constexpr DecayParams PARAMS{ENV_S, (int) (HOLD_S / ENV_S + 0.5f), (int) (FALL_S / ENV_S + 0.5f), 4};

  explicit DecayDetector(BoardRange range = FULL_RANGE) : range_(range) {
    for (int j = 0; j < DECAY_OCTAVES; j++) {
      this->external_floor_[j] = NAN;
      this->min_t60_[j] = (float) octave_t60_floor(j);
    }
  }

  // Octaves outside the board's range are ignored: the board does not send them.
  void push_envelope(int band, float db, int64_t tsf_us) {
    if (band < 0 || band >= DECAY_OCTAVES || !this->range_.covers(band)) return;
    this->floor_[band].push(db);
    const float floor = this->noise_floor(band) + FLOOR_DB;  // NaN without a floor yet
    DecayEvent ev;
    DecayReject why = DecayReject::NONE;
    float start_db = 0;
    const auto step = this->tracks_[band].push(db, tsf_us, floor, PARAMS, this->scratch_, ev, why, start_db,
                                               [](int64_t, float) { return true; });
    if (step == Track::Step::EVENT) {
      // The band-pass's own ringing: either value under the octave's floor.
      const float min_t60 = this->min_t60_[band];
      if (ev.edt < min_t60 || (ev.t20 > 0.0f && ev.t20 < min_t60)) {
        this->rejects_[(int) DecayReject::FILTER]++;
        return;
      }
      ev.kind = DECAY_KIND_OCTAVE;
      ev.band = (int16_t) band;
      this->queue_.put(ev);
    } else if (step == Track::Step::REJECTED) {
      this->rejects_[(int) why]++;
    }
  }

  bool take(DecayEvent &e) { return this->queue_.take(e); }

  // The noise floor a fall must stay 10 dB above, set from outside (nothing does today: type 4's
  // L90 is broadband); NaN hands the band back to its own estimate.
  void set_noise_floor(int band, float db) {
    if (band >= 0 && band < DECAY_OCTAVES) this->external_floor_[band] = db;
  }
  float noise_floor(int band) const {
    return std::isnan(this->external_floor_[band]) ? this->floor_[band].value() : this->external_floor_[band];
  }

  uint32_t rejects(DecayReject why) const { return this->rejects_[(int) why]; }
  uint32_t dropped() const { return this->queue_.dropped(); }

 private:
  using Track = DecayTrack<256>;
  static_assert(256 > (int) (FALL_S / ENV_S + 0.5f) + 32, "room for the fall and the hold's lag");

  BoardRange range_;
  Track tracks_[DECAY_OCTAVES];
  NoiseFloor floor_[DECAY_OCTAVES];
  float external_floor_[DECAY_OCTAVES];
  float min_t60_[DECAY_OCTAVES];  // octave_t60_floor
  float scratch_[256]{};
  DecayQueue queue_;
  uint32_t rejects_[(int) DecayReject::COUNT]{};
};

// Home Assistant's view (history, not live): reverberation = the median T20 of the last 20 events
// at 500 Hz and 1 kHz; bands = per octave the median T20 and median EDT of its last 20 events and
// the events counted since boot. Octaves outside the board's range are null throughout.
class ReverbStats {
 public:
  static constexpr int KEEP = 20;

  explicit ReverbStats(BoardRange range = FULL_RANGE) : range_(range) {}

  void add(const DecayEvent &e) {
    if (e.kind != DECAY_KIND_OCTAVE || e.band < 0 || e.band >= DECAY_OCTAVES ||
        !this->range_.covers(e.band))
      return;
    Band &b = this->bands_[e.band];
    b.count++;
    if (e.t20 > 0.0f) b.t20.add(e.t20);
    if (e.edt > 0.0f) b.edt.add(e.edt);
    if (e.t20 > 0.0f && (e.band == REVERB_OCTAVE_LO || e.band == REVERB_OCTAVE_HI))
      this->pool_.add(e.t20);
  }

  // NaN before the first such event.
  float reverberation() const { return this->pool_.median(); }

  // Each octave's median T20 and EDT of its last 20 events; NaN without one.
  void medians(float t20[DECAY_OCTAVES], float edt[DECAY_OCTAVES]) const {
    for (int j = 0; j < DECAY_OCTAVES; j++) {
      t20[j] = this->bands_[j].t20.median();
      edt[j] = this->bands_[j].edt.median();
    }
  }

  // {"t20":[...],"edt":[...],"n":[...]}, the eleven octaves 16 Hz-16 kHz in order: seconds with two
  // decimals (null without a value), n the events counted since boot (null for an octave the board
  // does not cover). Under Home Assistant's 255 characters even at the clamps (99.99 s, 99 999
  // events): 221. 0 if cap is too small.
  size_t format_bands(char *out, size_t cap) const {
    size_t len = 0;
    auto put = [&](const char *fmt, auto... args) {
      if (len >= cap) return;
      const int w = std::snprintf(out + len, cap - len, fmt, args...);
      len = (w < 0 || (size_t) w >= cap - len) ? cap : len + (size_t) w;
    };
    auto seconds = [&](const char *key, bool t20) {
      put("\"%s\":[", key);
      for (int j = 0; j < DECAY_OCTAVES; j++) {
        const float v = t20 ? this->bands_[j].t20.median() : this->bands_[j].edt.median();
        if (std::isnan(v)) {
          put("%snull", j ? "," : "");
        } else {
          put("%s%.2f", j ? "," : "", (double) std::min(v, 99.99f));
        }
      }
      put("%s", "]");
    };
    put("%s", "{");
    seconds("t20", true);
    put("%s", ",");
    seconds("edt", false);
    put("%s", ",\"n\":[");
    for (int j = 0; j < DECAY_OCTAVES; j++) {
      if (this->range_.covers(j))
        put("%s%u", j ? "," : "", (unsigned) std::min<uint32_t>(this->bands_[j].count, 99999));
      else
        put("%snull", j ? "," : "");
    }
    put("%s", "]}");
    if (len >= cap) {
      if (cap > 0) out[0] = '\0';
      return 0;
    }
    return len;
  }

 private:
  struct Last {
    float v[KEEP]{};
    int n{0};
    int pos{0};
    void add(float x) {
      this->v[this->pos] = x;
      this->pos = (this->pos + 1) % KEEP;
      if (this->n < KEEP) this->n++;
    }
    float median() const {
      if (this->n == 0) return NAN;
      float s[KEEP];
      std::memcpy(s, this->v, sizeof(float) * (size_t) this->n);
      std::sort(s, s + this->n);
      return this->n % 2 ? s[this->n / 2] : 0.5f * (s[this->n / 2 - 1] + s[this->n / 2]);
    }
  };
  struct Band {
    Last t20, edt;
    uint32_t count{0};
  };
  BoardRange range_;
  Band bands_[DECAY_OCTAVES];
  Last pool_;
};

// Published when it moved by 0.02 s or more (and the first value); the caller keeps it to once a
// minute.
inline bool reverb_due(float value, float last_published) {
  if (std::isnan(value)) return false;
  if (std::isnan(last_published)) return true;
  return std::fabs(value - last_published) >= 0.02f - 1e-4f;
}

// The bands: due when any octave's median T20 or EDT moved by 0.02 s or more, or got its first
// value. The counts alone never make them due.
inline bool bands_due(const float t20[DECAY_OCTAVES], const float edt[DECAY_OCTAVES],
                      const float last_t20[DECAY_OCTAVES], const float last_edt[DECAY_OCTAVES]) {
  for (int j = 0; j < DECAY_OCTAVES; j++) {
    if (reverb_due(t20[j], last_t20[j]) || reverb_due(edt[j], last_edt[j])) return true;
  }
  return false;
}

}  // namespace audio_spectrum
