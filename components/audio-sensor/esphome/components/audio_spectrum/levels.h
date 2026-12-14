#pragma once
// Type 4, levels and background (SPEC-082 Amendment 3). Std only, so the host test builds it
// unchanged.
//
// - Every second of 48 kHz samples: LAeq and LCeq (1 s), LCpeak (the largest C-weighted sample),
//   momentary loudness (BS.1770 K weighting, the mean square of the newest 400 ms, -0.691 dB, so a
//   1 kHz tone reads its level as the others do: dB, not LUFS), the largest momentary value at each
//   100 ms step of the second (for Home Assistant), the clipped samples (at +-full scale), and
//   L90: the 10th percentile of the last 60 LAeq values. All in dBFS here (the mean square over
//   full scale squared, as the spectrum's thirds); the worker adds the home's SPL offset.
// - Hum: the 50, 100 and 150 Hz bins of type 2's 4096-point FFT at 6 kHz (1.46 Hz bins) over the
//   mean of four neighbours, in dB, from the power summed over a second's frames.
// - Every 10 s (LevelsTen) the values Home Assistant gets.
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>

#include "weighting.h"

namespace audio_spectrum {

constexpr int LEVEL_RATE = 48000;
constexpr int LEVEL_BLOCK = 4800;      // 100 ms: the momentary loudness's step (BS.1770)
constexpr int LEVEL_BLOCKS = 10;       // a second
constexpr int MOMENTARY_BLOCKS = 4;    // 400 ms
constexpr int L90_SECONDS = 60;
constexpr int TEN_SECONDS = 10;        // Home Assistant's period

// dBFS of a mean square in int16 units; -inf for silence.
inline float ms_dbfs(double mean_square) {
  if (!(mean_square > 0.0)) return -INFINITY;
  return (float) (10.0 * std::log10(mean_square / (32768.0 * 32768.0)));
}

struct LevelsSecond {
  float laeq{NAN};
  float lceq{NAN};
  float lcpeak{NAN};
  float loudness{NAN};      // the 400 ms ending with the second
  float loudness_max{NAN};  // the largest of the second's 100 ms steps
  float l90{NAN};
  uint32_t clips{0};
};

// L90 of the last 60 values: the 10th percentile (the value with a tenth of them below it). With
// fewer, of those there are; NaN before the first.
class Background {
 public:
  void push(float db) {
    this->ring_[this->pos_] = db;
    this->pos_ = (this->pos_ + 1) % L90_SECONDS;
    if (this->count_ < L90_SECONDS) this->count_++;
    std::memcpy(this->scratch_, this->ring_, sizeof(float) * (size_t) this->count_);
    const int k = this->count_ / 10;
    std::nth_element(this->scratch_, this->scratch_ + k, this->scratch_ + this->count_);
    this->l90_ = this->scratch_[k];
  }
  float l90() const { return this->l90_; }

 private:
  float ring_[L90_SECONDS]{};
  float scratch_[L90_SECONDS]{};
  int pos_{0};
  int count_{0};
  float l90_{NAN};
};

// The 1 s levels. push() takes the 48 kHz samples in order; take() hands each finished second once.
// Sums run in float per 100 ms block (4 800 squares, about 1e-4 relative) and in double across
// blocks: double arithmetic is software on the S3, ten times a second is cheap, per sample is not.
class Levels {
 public:
  Levels() : a_(a_weighting(LEVEL_RATE)), c_(c_weighting(LEVEL_RATE)), k_(k_weighting()) {}

  // The inner loop runs to the next 100 ms block's end with the filters, sums and peak in locals
  // (registers; the object lives in PSRAM on the board); the block's double arithmetic follows it.
  // The same operations in the same order as one loop with the block check per sample.
  void push(const int16_t *in, size_t n) {
    size_t i = 0;
    while (i < n) {
      const size_t take = std::min(n - i, (size_t) (LEVEL_BLOCK - this->n_));
      AWeighting a = this->a_;
      CWeighting c = this->c_;
      KWeighting k = this->k_;
      float block_a = this->block_a_, block_c = this->block_c_, block_k = this->block_k_;
      float peak = this->peak_;
      uint32_t clips = this->clips_;
      const int16_t *p = in + i;
      for (size_t m = 0; m < take; m++) {
        const int16_t raw = p[m];
        if (raw >= 32767 || raw <= -32768) clips++;
        const float x = (float) raw;
        const float ya = a.process(x);
        const float yc = c.process(x);
        const float yk = k.process(x);
        block_a += ya * ya;
        block_c += yc * yc;
        block_k += yk * yk;
        const float ac = std::fabs(yc);
        if (ac > peak) peak = ac;
      }
      this->a_ = a;
      this->c_ = c;
      this->k_ = k;
      this->block_a_ = block_a;
      this->block_c_ = block_c;
      this->block_k_ = block_k;
      this->peak_ = peak;
      this->clips_ = clips;
      i += take;
      this->n_ += (int) take;
      if (this->n_ == LEVEL_BLOCK) this->end_block_();
    }
  }

  bool take(LevelsSecond &out) {
    if (!this->ready_) return false;
    out = this->done_;
    this->ready_ = false;
    return true;
  }
  // Seconds finished while the one before was still not taken (the worker fell a second behind).
  uint32_t overwritten() const { return this->overwritten_; }

 private:
  void end_block_() {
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
    if (this->ready_) this->overwritten_++;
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
  uint32_t overwritten_{0};
};

// Hum from type 2's power spectra (bin k = k x 6000/4096 Hz, power in any unit: only ratios count).
// Each harmonic's bin is the largest of the three nearest its nominal frequency (mains drifts by up
// to 0.2 Hz, its third harmonic by three times that); its four neighbours are the bins 3 and 4 away
// on either side, outside the Hann window's main lobe (2 bins), so the tone does not raise them.
class Hum {
 public:
  static constexpr int HARMONICS = 3;
  static constexpr int SPAN = 4;
  static constexpr size_t bin(int h) { return (size_t) ((double) (h + 1) * 50.0 * 4096.0 / 6000.0 + 0.5); }
  static constexpr size_t TOP_BIN = 102 + SPAN;  // the highest bin add_frame reads

  // power[k]: bin k's power, k = 0...TOP_BIN at least.
  void add_frame(const float *power) {
    for (int h = 0; h < HARMONICS; h++) {
      const size_t k = bin(h);
      for (int j = -SPAN; j <= SPAN; j++) this->acc_[h][j + SPAN] += power[k + j];
    }
    this->frames_++;
  }

  // dB above the neighbours per harmonic, of the frames since the last take; false without one.
  // NaN for a harmonic whose bins, or whose neighbours, are all silent.
  bool take(float out[HARMONICS]) {
    if (this->frames_ == 0) return false;
    for (int h = 0; h < HARMONICS; h++) {
      const float *a = this->acc_[h];
      const float peak = std::max(a[SPAN - 1], std::max(a[SPAN], a[SPAN + 1]));
      const float noise = (a[0] + a[1] + a[2 * SPAN - 1] + a[2 * SPAN]) / 4.0f;
      if (!(peak > 0.0f)) {
        out[h] = NAN;
      } else {
        // Silent neighbours give no ratio: no value, not +inf (which the frame would clamp to
        // 3276.7 dB and Home Assistant would record).
        out[h] = noise > 0.0f ? 10.0f * std::log10(peak / noise) : NAN;
      }
    }
    std::memset(this->acc_, 0, sizeof(this->acc_));
    this->frames_ = 0;
    return true;
  }

 private:
  float acc_[HARMONICS][2 * SPAN + 1]{};
  uint32_t frames_{0};
};
static_assert(Hum::bin(0) == 34 && Hum::bin(2) == 102, "TOP_BIN assumes the 150 Hz bin is 102");

// What the frame carries for one second: dB SPL for the levels (dBFS + the offset), crest and hum as
// they are, and the offset used.
struct LevelsValues {
  float laeq{NAN}, lceq{NAN}, lcpeak{NAN}, crest{NAN}, loudness{NAN}, l90{NAN};
  float hum50{NAN}, hum100{NAN}, hum150{NAN};
  uint32_t clips{0};
  float spl_offset{0};
};

// The SPL offset's next value from Home Assistant: a non-finite one (the input_number unavailable,
// Home Assistant restarting) keeps the last finite one, so the levels do not drop to dBFS.
inline float spl_offset_update(float last, float value) { return std::isfinite(value) ? value : last; }

// offset: the home's SPL offset; NaN (not known yet) applies 0, and the frame says so.
inline LevelsValues levels_values(const LevelsSecond &s, const float hum[3], float offset) {
  const float off = std::isnan(offset) ? 0.0f : offset;
  LevelsValues v;
  v.laeq = s.laeq + off;
  v.lceq = s.lceq + off;
  v.lcpeak = s.lcpeak + off;
  v.crest = s.lcpeak - s.lceq;
  v.loudness = s.loudness + off;
  v.l90 = s.l90 + off;
  v.hum50 = hum[0];
  v.hum100 = hum[1];
  v.hum150 = hum[2];
  v.clips = s.clips;
  v.spl_offset = off;
  return v;
}

// Home Assistant's values, every 10 s (SPEC-082 Amendment 3): LCpeak the 10 s maximum; crest that
// maximum over the 10 s LCeq; loudness the largest momentary value; background the newest L90; hum
// the loudest harmonic of the 10 s means (seconds without a value left out); clipping the clipped
// samples of the 10 s. dB SPL by the offset as for the frame.
struct TenSeconds {
  float c_peak{NAN}, crest{NAN}, loudness{NAN}, background{NAN}, hum{NAN};
  uint32_t clipping{0};
};

class LevelsTen {
 public:
  // True when this second completes 10; out then holds them.
  bool add(const LevelsSecond &s, const float hum[3], float offset, TenSeconds &out) {
    const float off = std::isnan(offset) ? 0.0f : offset;
    if (s.lcpeak > this->peak_) this->peak_ = s.lcpeak;
    this->lceq_ms_ += std::pow(10.0, (double) s.lceq / 10.0);
    if (!std::isnan(s.loudness_max) && (std::isnan(this->loudness_) || s.loudness_max > this->loudness_))
      this->loudness_ = s.loudness_max;
    this->background_ = s.l90;
    for (int h = 0; h < 3; h++) {
      if (std::isnan(hum[h])) continue;
      this->hum_sum_[h] += hum[h];
      this->hum_n_[h]++;
    }
    this->clips_ += s.clips;
    if (++this->n_ < TEN_SECONDS) return false;

    out.c_peak = this->peak_ + off;
    out.crest = this->peak_ - (float) (10.0 * std::log10(this->lceq_ms_ / this->n_));
    out.loudness = this->loudness_ + off;
    out.background = this->background_ + off;
    out.hum = NAN;
    for (int h = 0; h < 3; h++) {
      if (this->hum_n_[h] == 0) continue;
      const float mean = this->hum_sum_[h] / (float) this->hum_n_[h];
      if (std::isnan(out.hum) || mean > out.hum) out.hum = mean;
    }
    out.clipping = this->clips_;
    *this = LevelsTen();
    return true;
  }

 private:
  float peak_{-INFINITY};
  double lceq_ms_{0};
  float loudness_{NAN};
  float background_{NAN};
  float hum_sum_[3]{};
  int hum_n_[3]{};
  uint32_t clips_{0};
  int n_{0};
};

}  // namespace audio_spectrum
