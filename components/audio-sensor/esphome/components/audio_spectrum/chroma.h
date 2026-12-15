#pragma once
// Chroma, the 12 pitch classes of the live type 1 frame (SPEC-092 section 3a). Std only, so the host
// test builds it unchanged.
//
// Each FFT bin from 200 Hz to 5 kHz belongs to the pitch class of its nearest equal-tempered
// semitone (A4 = 440 Hz; C = 0 ... A = 9 ... B = 11), weighted by its distance from that semitone's
// centre: 1 at 0 cents, falling linearly to 0 at +-50 cents. Bins under 400 Hz are about a
// semitone wide (11.7 Hz bins at 4096 points and 48 kHz), so each smears into its neighbours: they
// count half (inference, tuned on test tones). The table is built once at boot, like BandMap.
//
// Chroma v2 (SPEC-092 Amendment "chroma v2"): each bin counts only what it stands above its local
// floor, the mean magnitude of the bins within +-12 % of its frequency (about +-2 semitones, at
// least +-2 bins). Broadband sound (drums, breath, the room) has no pitch, and in v1 it summed into
// every class alike and drowned the notes: live music read only 5-10 % off flat on 2026-12-15. A
// simulation of the map on chords in pink noise gave 2-3 times the contrast at 0-10 dB SNR (the
// amendment's table). The classes are then scaled to the unwhitened sum, so the "no value" floor
// below still reads the sound's level, not its tonality. Frames carry LIVE_FLAG_CHROMA_V2.
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace audio_spectrum {

constexpr size_t NUM_CHROMA = 12;
constexpr double CHROMA_LO_HZ = 200.0;
constexpr double CHROMA_HI_HZ = 5000.0;
constexpr double CHROMA_HALF_BELOW_HZ = 400.0;
// "No value": a 12-class sum under the peak-bin magnitude of a sine at -80 dBFS on the bands'
// scale (to_dbfs: mean square against 32768^2, so a full-scale sine is -3 dBFS). That sine's
// amplitude is 32768 x sqrt(2) x 1e-4 int16 units; a periodic Hann has a coherent gain of 0.5, so
// its peak bin is amplitude x N / 4 in the raw FFT's units: 4 745 at N = 4096. A steady tone at
// -80 dBFS from 400 Hz to 4.8 kHz sums to 0.63-1.68 times this, by where it falls between bins and
// semitones (host test), so a lone tone reads as no value somewhere between about -84 and
// -76 dBFS. Noise spread over the whole band at the same total level sums lower in 200 Hz - 5 kHz
// and reads as no value sooner.
constexpr double CHROMA_FLOOR_DBFS = -80.0;
inline double chroma_floor_sum(size_t fft_size) {
  return 32768.0 * std::sqrt(2.0) * std::pow(10.0, CHROMA_FLOOR_DBFS / 20.0) * (double) fft_size / 4.0;
}
// The floor for the firmware's 4096-point FFT, as a constant for the frame encoder (host test:
// equal to chroma_floor_sum(4096) within 0.1).
constexpr size_t CHROMA_FFT = 4096;
constexpr float CHROMA_NO_VALUE_SUM = 4745.3f;
// The whitening's local floor: the mean over +-max(2, round(0.12 x k)) bins around bin k.
constexpr double CHROMA_WHITEN_HALF = 0.12;
constexpr size_t CHROMA_WHITEN_MIN_HALF = 2;

// Pitch class (C = 0, A = 9) and weight of frequency f in Hz.
inline void chroma_of(double f, uint8_t &cls, float &weight) {
  const double midi = 69.0 + 12.0 * std::log2(f / 440.0);
  const double n = std::round(midi);
  const double cents = 100.0 * (midi - n);
  int c = (int) n % 12;
  if (c < 0) c += 12;
  cls = (uint8_t) c;
  double w = 1.0 - std::fabs(cents) / 50.0;
  weight = (float) (w < 0.0 ? 0.0 : w);
}

class ChromaMap {
 public:
  // Bins whose centre lies in [CHROMA_LO_HZ, CHROMA_HI_HZ]: 18..426 (409 bins) at 4096 and 48 kHz.
  // The whitening reads up to 2..51 bins past either end: bins 16..477.
  ChromaMap(size_t fft_size, float sample_rate) {
    const double df = (double) sample_rate / (double) fft_size;
    this->first_ = (size_t) std::ceil(CHROMA_LO_HZ / df);
    size_t last = (size_t) std::floor(CHROMA_HI_HZ / df);
    if (last > fft_size / 2 - 1) last = fft_size / 2 - 1;
    this->lo_ = this->first_;
    this->hi_ = last;
    for (size_t k = this->first_; k <= last; k++) {
      const double f = (double) k * df;
      uint8_t c;
      float w;
      chroma_of(f, c, w);
      if (f < CHROMA_HALF_BELOW_HZ) w *= 0.5f;
      size_t h = (size_t) std::lround(CHROMA_WHITEN_HALF * (double) k);
      if (h < CHROMA_WHITEN_MIN_HALF) h = CHROMA_WHITEN_MIN_HALF;
      if (h > k - 1) h = k - 1;                       // never bin 0 (DC)
      if (k + h > fft_size / 2) h = fft_size / 2 - k;
      if (k - h < this->lo_) this->lo_ = k - h;
      if (k + h > this->hi_) this->hi_ = k + h;
      this->cls_.push_back(c);
      this->weight_.push_back(w);
      this->half_.push_back((uint8_t) h);
    }
    this->mag_.assign(this->hi_ - this->lo_ + 1, 0.0f);
  }

  // Adds each class's chroma into out[class] and returns the unwhitened sum, sum of weight x
  // sqrt(re^2 + im^2). fft holds the complex spectrum interleaved (re, im per bin, bin order), before
  // the power pass overwrites it. whiten false is v1 (each bin's whole magnitude; tests and the
  // amendment's comparison). With whiten, the classes are scaled so that they sum to the unwhitened
  // sum, which the frame's "no value" floor reads; a spectrum with nothing above its floor (not
  // seen outside tests) gives 12 equal classes. out is not cleared.
  float accumulate(const float *fft_interleaved, float out[NUM_CHROMA], bool whiten = true) {
    for (size_t k = this->lo_; k <= this->hi_; k++) {
      const float re = fft_interleaved[2 * k], im = fft_interleaved[2 * k + 1];
      this->mag_[k - this->lo_] = std::sqrt(re * re + im * im);
    }
    float raw[NUM_CHROMA] = {}, white[NUM_CHROMA] = {};
    const size_t n = this->cls_.size();
    for (size_t i = 0; i < n; i++) {
      const size_t j = this->first_ + i - this->lo_;
      const float m = this->mag_[j], w = this->weight_[i];
      raw[this->cls_[i]] += w * m;
      if (!whiten) continue;
      const size_t h = this->half_[i];
      float s = 0.0f;
      for (size_t q = j - h; q <= j + h; q++) s += this->mag_[q];
      const float above = m - s / (float) (2 * h + 1);
      if (above > 0.0f) white[this->cls_[i]] += w * above;
    }
    float raw_sum = 0.0f, white_sum = 0.0f;
    for (size_t c = 0; c < NUM_CHROMA; c++) {
      raw_sum += raw[c];
      white_sum += white[c];
    }
    if (!whiten) {
      for (size_t c = 0; c < NUM_CHROMA; c++) out[c] += raw[c];
    } else if (white_sum > 0.0f) {
      const float scale = raw_sum / white_sum;
      for (size_t c = 0; c < NUM_CHROMA; c++) out[c] += white[c] * scale;
    } else {
      for (size_t c = 0; c < NUM_CHROMA; c++) out[c] += raw_sum / (float) NUM_CHROMA;
    }
    return raw_sum;
  }

  size_t first_bin() const { return this->first_; }
  size_t bins() const { return this->cls_.size(); }
  size_t lowest_read() const { return this->lo_; }
  size_t highest_read() const { return this->hi_; }
  uint8_t cls(size_t i) const { return this->cls_[i]; }
  float weight(size_t i) const { return this->weight_[i]; }
  size_t half(size_t i) const { return this->half_[i]; }

 private:
  size_t first_{0}, lo_{0}, hi_{0};
  std::vector<uint8_t> cls_;
  std::vector<float> weight_;
  std::vector<uint8_t> half_;
  std::vector<float> mag_;  // scratch: the magnitudes of bins lo_..hi_
};

}  // namespace audio_spectrum
