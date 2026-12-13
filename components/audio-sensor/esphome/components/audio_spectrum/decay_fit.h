#pragma once
// Type 3, blind decay (SPEC-082 Amendment 3): the board waits for the music to let go and fits the
// fall. Std only, so the host test builds it unchanged.
//
// - Envelopes: octaves 16 Hz-16 kHz (11, index 0-10), a fourth-order band-pass each (two sections;
//   the 16, 31.5 and 63 Hz octaves on the 6 kHz decimated path, the rest at 48 kHz), one value every
//   10 ms: the mean square over at least one period of the band's lower edge, in dBFS. A board runs
//   only the octaves its microphone covers (board_type.h): 0-10 on the IM73D122, 1-9 elsewhere.
// - Event: a band held for at least 300 ms (within 3 dB of the hold's mean), then falling at least
//   20 dB within 2 s, the fall used only while it stays 10 dB or more above the band's background.
// - Fit: least squares on the dB envelope, EDT (0 to -10 dB) and T20 (-5 to -25 dB, when the
//   range reaches -25 dB), each as seconds to -60 dB. Rejected when r2 < 0.9 or the slope of the
//   fitted range's two halves differ by more than 30 % of its slope (a new note came in).
// - Per type-2 bin (coarse, 85 ms steps): the same rule and fit on a bin that is a clear peak.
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
constexpr float FLOOR_DB = 10.0f;      // the fall counts only this far above the background
// A rise this far above the fall's lowest frame is a new note: the fall ends before it. Wider than
// the hold's 3 dB: a 10 ms envelope of a band of music ripples by a few dB.
constexpr float RISE_DB = 6.0f;
constexpr float MIN_R2 = 0.9f;
constexpr float MAX_BEND = 0.3f;
constexpr int BEND_MIN_POINTS = 3;  // per half
// Per bin: a peak over the two bins either side (the Hann window's main lobe), within 40 dB of the
// frame's loudest bin; when the music stops every peak falls at once, so at most this many events
// a frame, the loudest.
constexpr int BIN_PEAK_SPAN = 2;
constexpr float BIN_CLEAR_DB = 40.0f;
constexpr size_t BIN_EVENTS_PER_FRAME = 4;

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
// order Butterworth band-pass with these edges is down about 20 dB one octave away (SPEC-082
// Amendment 3: one second-order section leaves a neighbour's tone at about -7 dB, and its fall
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

// How many 10 ms frames the envelope of octave j is the mean over: at least one period of the
// band's lower edge (f0 / sqrt 2), so a steady tone ripples by well under 0.5 dB (SPEC-082
// Amendment 3): 10 (100 ms) at 16 Hz, 5 at 31.5 Hz, 3 at 63 Hz, 2 at 125 Hz, 1 from 250 Hz up.
inline int octave_smooth_frames(int j) {
  const double period_ms = 1000.0 / (decay_octave_hz(j) / std::sqrt(2.0));
  return (int) std::ceil(period_ms / 10.0 - 1e-9);
}
constexpr int MAX_SMOOTH_FRAMES = 10;

// The octave envelopes of the board's range (the others are not computed). push48 takes the 48 kHz
// samples, push6 the decimator's outputs, each in order from the first; sink(band, db, end_index)
// gets one value every 10 ms per band: the mean square of the last octave_smooth_frames(band) 10 ms
// frames, end_index the 48 kHz sample (counted from the first push48 sample) that ends the newest.
class OctaveEnvelopes {
 public:
  explicit OctaveEnvelopes(BoardRange range = FULL_RANGE) : range_(range) {
    for (int j = 0; j < DECAY_OCTAVES; j++) {
      octave_sections(decay_octave_hz(j), j < DECAY_LOW_OCTAVES ? 6000.0 : 48000.0, this->f_[j]);
      this->smooth_[j] = octave_smooth_frames(j);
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
  // One band at a time: its coefficients and state stay in registers over the block.
  template<typename T, typename Index, typename Sink>
  void run_(int j, const T *in, size_t n, size_t frame, Index &&index, Sink &&sink) {
    Biquad &f = this->f_[j][0];
    Biquad &g = this->f_[j][1];
    const float fb0 = f.b0, fb2 = f.b2, fa1 = f.a1, fa2 = f.a2;
    const float gb0 = g.b0, gb2 = g.b2, ga1 = g.a1, ga2 = g.a2;
    float f1 = f.z1, f2 = f.z2, g1 = g.z1, g2 = g.z2, acc = this->acc_[j];
    size_t cnt = this->cnt_[j];
    for (size_t i = 0; i < n; i++) {
      const float x = (float) in[i];
      const float u = fb0 * x + f1;
      f1 = f2 - fa1 * u;
      f2 = fb2 * x - fa2 * u;
      const float y = gb0 * u + g1;
      g1 = g2 - ga1 * y;
      g2 = gb2 * u - ga2 * y;
      acc += y * y;
      if (++cnt == frame) {
        sink(j, this->smoothed_(j, acc / (float) frame), index(i));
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
  float ring_[DECAY_OCTAVES][MAX_SMOOTH_FRAMES]{};
  int pos_[DECAY_OCTAVES]{};
  int filled_[DECAY_OCTAVES]{};
  int64_t count48_{0};
  int64_t count6_{0};
};

// A band's background: L90 of its 10 ms envelope over the last 60 s, estimated cheaply as the
// 10th percentile of the last 60 seconds' own 10th percentiles (each of 100 frames). Steady noise
// gives the same value as the exact L90; music with quiet gaps in 10 % or more of a second gives
// the gaps' level, as the exact L90 would. NaN until the first full second. Type 4's L90 does not
// replace it: that one is broadband and A-weighted, and as an octave's floor it would sit above most
// octaves' quiet level. DecayDetector::set_background can still set a band's floor from outside.
class BandBackground {
 public:
  void push(float db) {
    this->sec_[this->sec_n_++] = db;
    if (this->sec_n_ < FRAMES) return;
    this->sec_n_ = 0;
    std::nth_element(this->sec_, this->sec_ + FRAMES / 10, this->sec_ + FRAMES);
    this->p10_[this->pos_] = this->sec_[FRAMES / 10];
    this->pos_ = (this->pos_ + 1) % SECONDS;
    if (this->count_ < SECONDS) this->count_++;
    std::memcpy(this->scratch_, this->p10_, sizeof(float) * (size_t) this->count_);
    const int k = this->count_ / 10;
    std::nth_element(this->scratch_, this->scratch_ + k, this->scratch_ + this->count_);
    this->l90_ = this->scratch_[k];
  }
  float l90() const { return this->l90_; }

 private:
  static constexpr int FRAMES = 100;   // one second of 10 ms frames
  static constexpr int SECONDS = 60;
  float sec_[FRAMES]{};
  int sec_n_{0};
  float p10_[SECONDS]{};
  float scratch_[SECONDS]{};
  int pos_{0};
  int count_{0};
  float l90_{NAN};
};

enum class DecayReject : uint8_t { NONE, NO_BACKGROUND, RANGE, SHORT, SLOPE, R2, BEND, COUNT };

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
// min_points: frames from the start to -20 dB at least (4 for bins: "over at least 4 frames").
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
  // EDT from the first falling frame: rel[0] is the hold's last top frame, still on the plateau,
  // and with it the line would bend over the knee (about 8 % long at T60 0.25 s with 10 ms frames).
  // Kept when only it and the -10 dB frame exist.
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

// One band's (or bin's) hold-then-fall state machine over its frames. CAP: frames kept, at least
// max_frames plus the lag between the hold's last top frame and the first falling one.
template<int CAP> class DecayTrack {
 public:
  enum class Step : uint8_t { NONE, EVENT, REJECTED };

  // floor: the level a fall must stay at or above (background + 10 dB); NaN = no background yet,
  // -inf = none needed. allow(top_frame, level) may refuse a fall's start (the bins' peak rule).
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
      const float mean = this->hold_sum_ / (float) this->hold_n_;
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
        why = DecayReject::NO_BACKGROUND;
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
  float hold_sum_{0};
  int hold_n_{0};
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
    if (this->count_ == 0) return false;
    e = this->q_[this->head_];
    this->head_ = (this->head_ + 1) % SIZE;
    this->count_--;
    return true;
  }
  uint32_t dropped() const { return this->dropped_; }

 private:
  static constexpr size_t SIZE = 16;
  DecayEvent q_[SIZE];
  size_t head_{0};
  size_t count_{0};
  uint32_t dropped_{0};
};

// The octave events. push_envelope takes each band's 10 ms frames in order (tsf_us: the frame's
// end in TSF µs, 0 without a clock); take() hands the events found, oldest first.
class DecayDetector {
 public:
  // -20 dB no sooner than the 4th frame (30 ms, a T60 of 90 ms): a faster drop is a step, not a
  // room, and the fit from the first falling frame would rest on two points.
  static constexpr DecayParams PARAMS{ENV_S, (int) (HOLD_S / ENV_S + 0.5f), (int) (FALL_S / ENV_S + 0.5f), 4};

  explicit DecayDetector(BoardRange range = FULL_RANGE) : range_(range) {
    for (int j = 0; j < DECAY_OCTAVES; j++) this->external_bg_[j] = NAN;
  }

  // Octaves outside the board's range are ignored: the board does not send them.
  void push_envelope(int band, float db, int64_t tsf_us) {
    if (band < 0 || band >= DECAY_OCTAVES || !this->range_.covers(band)) return;
    this->bg_[band].push(db);
    const float floor = this->background(band) + FLOOR_DB;  // NaN without a background
    DecayEvent ev;
    DecayReject why = DecayReject::NONE;
    float start_db = 0;
    const auto step = this->tracks_[band].push(db, tsf_us, floor, PARAMS, this->scratch_, ev, why, start_db,
                                               [](int64_t, float) { return true; });
    if (step == Track::Step::EVENT) {
      ev.kind = DECAY_KIND_OCTAVE;
      ev.band_or_bin = (int16_t) band;
      this->queue_.put(ev);
    } else if (step == Track::Step::REJECTED) {
      this->rejects_[(int) why]++;
    }
  }

  bool take(DecayEvent &e) { return this->queue_.take(e); }

  // The background a fall must stay 10 dB above, set from outside (nothing does today: type 4's
  // L90 is broadband); NaN hands the band back to its own estimate.
  void set_background(int band, float db) {
    if (band >= 0 && band < DECAY_OCTAVES) this->external_bg_[band] = db;
  }
  float background(int band) const {
    return std::isnan(this->external_bg_[band]) ? this->bg_[band].l90() : this->external_bg_[band];
  }

  uint32_t rejects(DecayReject why) const { return this->rejects_[(int) why]; }
  uint32_t dropped() const { return this->queue_.dropped(); }

 private:
  using Track = DecayTrack<256>;
  static_assert(256 > (int) (FALL_S / ENV_S + 0.5f) + 32, "room for the fall and the hold's lag");

  BoardRange range_;
  Track tracks_[DECAY_OCTAVES];
  BandBackground bg_[DECAY_OCTAVES];
  float external_bg_[DECAY_OCTAVES];
  float scratch_[256]{};
  DecayQueue queue_;
  uint32_t rejects_[(int) DecayReject::COUNT]{};
};

// The per-bin events (kind 1, coarse) from type 2's frames, one push per frame.
class BinDecayDetector {
 public:
  static constexpr float FRAME_S = (float) (BASS_EVERY_STEPS * 1024 / 8) / (float) BASS_RATE;  // 85.3 ms
  static constexpr DecayParams PARAMS{FRAME_S, 4, 23, 4};  // hold 341 ms, fall 1.96 s, 4 frames to -20 dB

  // level[i]: bin i + 1 in dBFS (bass_bin_dbfs); tsf_us: the window's centre in TSF µs, 0 without
  // a clock.
  void push_frame(const float *level, int64_t tsf_us) {
    float top = -200.0f;
    for (size_t i = 0; i < BASS_BINS; i++) {
      const float v = std::isfinite(level[i]) ? std::max(level[i], -200.0f) : -200.0f;
      this->lv_[i] = v;
      top = std::max(top, v);
    }
    const int64_t n = this->n_++;
    this->frame_max_[n % CAP] = top;
    size_t found = 0;
    for (size_t i = 0; i < BASS_BINS; i++) {
      auto allow = [this, i](int64_t top_n, float l0) {
        if (l0 < this->frame_max_[top_n % CAP] - BIN_CLEAR_DB) return false;
        const float v = this->tracks_[i].at(top_n);
        for (int d = -BIN_PEAK_SPAN; d <= BIN_PEAK_SPAN; d++) {
          const int k = (int) i + d;
          if (d == 0 || k < 0 || k >= (int) BASS_BINS) continue;
          if (this->tracks_[k].at(top_n) > v) return false;
        }
        return true;
      };
      DecayEvent ev;
      DecayReject why = DecayReject::NONE;
      float start_db = 0;
      const auto step =
          this->tracks_[i].push(this->lv_[i], tsf_us, -INFINITY, PARAMS, this->scratch_, ev, why, start_db, allow);
      if (step == Track::Step::EVENT) {
        ev.kind = DECAY_KIND_BIN;
        ev.band_or_bin = (int16_t) (i + 1);
        this->found_[found] = ev;
        this->found_db_[found] = start_db;
        found++;
      } else if (step == Track::Step::REJECTED) {
        this->rejects_[(int) why]++;
      }
    }
    // The loudest first, at most BIN_EVENTS_PER_FRAME.
    for (size_t k = 0; k < found && k < BIN_EVENTS_PER_FRAME; k++) {
      size_t best = k;
      for (size_t j = k + 1; j < found; j++)
        if (this->found_db_[j] > this->found_db_[best]) best = j;
      std::swap(this->found_[k], this->found_[best]);
      std::swap(this->found_db_[k], this->found_db_[best]);
      this->queue_.put(this->found_[k]);
    }
    if (found > BIN_EVENTS_PER_FRAME) this->capped_ += (uint32_t) (found - BIN_EVENTS_PER_FRAME);
  }

  bool take(DecayEvent &e) { return this->queue_.take(e); }
  uint32_t rejects(DecayReject why) const { return this->rejects_[(int) why]; }
  uint32_t capped() const { return this->capped_; }

 private:
  static constexpr int CAP = 32;
  using Track = DecayTrack<CAP>;
  static_assert(CAP > 23 + 4, "room for the fall and the hold's lag");

  Track tracks_[BASS_BINS];
  float lv_[BASS_BINS]{};
  float frame_max_[CAP]{};
  int64_t n_{0};
  float scratch_[CAP]{};
  DecayEvent found_[BASS_BINS];
  float found_db_[BASS_BINS]{};
  DecayQueue queue_;
  uint32_t rejects_[(int) DecayReject::COUNT]{};
  uint32_t capped_{0};
};

// Home Assistant's view (history, not live): reverberation = the median T20 of the last 20 events
// at 500 Hz and 1 kHz; bands = per octave the median T20 and median EDT of its last 20 events and
// the events counted since boot. Octaves outside the board's range are null throughout.
class ReverbStats {
 public:
  static constexpr int KEEP = 20;

  explicit ReverbStats(BoardRange range = FULL_RANGE) : range_(range) {}

  void add(const DecayEvent &e) {
    if (e.kind != DECAY_KIND_OCTAVE || e.band_or_bin < 0 || e.band_or_bin >= DECAY_OCTAVES ||
        !this->range_.covers(e.band_or_bin))
      return;
    Band &b = this->bands_[e.band_or_bin];
    b.count++;
    if (e.t20 > 0.0f) b.t20.add(e.t20);
    if (e.edt > 0.0f) b.edt.add(e.edt);
    if (e.t20 > 0.0f && (e.band_or_bin == REVERB_OCTAVE_LO || e.band_or_bin == REVERB_OCTAVE_HI))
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
