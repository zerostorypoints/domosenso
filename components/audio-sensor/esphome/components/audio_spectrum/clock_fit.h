#pragma once
// A straight line through the newest (x, y) pairs of two clocks, std only so a host test compiles it
// without ESPHome (SPEC-082 Amendment 2). Two lines make the boards' shared time line: the access
// point's TSF against esp_timer, and esp_timer against the microphone's sample count.
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace audio_spectrum {

template<size_t N> class LinearFit {
 public:
  // jump_us: a pair this far off the line is a jump of one clock (a roam, a dropped DMA buffer), not
  // noise: the line starts again from it. min_pairs: how many pairs make a valid line.
  // lower_envelope: y is only ever late (a callback woken after its samples landed), never early,
  // so the line is shifted down to touch the earliest pair instead of running through their mean.
  LinearFit(double jump_us, size_t min_pairs, bool lower_envelope)
      : jump_us_(jump_us), min_pairs_(min_pairs < 2 ? 2 : (min_pairs > N ? N : min_pairs)),
        lower_envelope_(lower_envelope) {}

  // Returns false when the pair broke the line and started a new one (generation() counts them).
  bool add(int64_t x, int64_t y) {
    if (this->count_ > 0 && x <= this->newest_x_)
      return true;  // not newer: a repeat, nothing to learn
    bool kept = true;
    if (this->valid() && std::fabs((double) y - this->predict((double) x)) > this->jump_us_) {
      this->reset();
      this->generation_++;
      kept = false;
    }
    if (this->count_ == 0) {
      this->ref_x_ = x;
      this->ref_y_ = y;
    }
    this->xs_[this->head_] = (double) (x - this->ref_x_);
    this->ys_[this->head_] = (double) (y - this->ref_y_);
    this->head_ = (this->head_ + 1) % N;
    if (this->count_ < N)
      this->count_++;
    this->newest_x_ = x;
    this->solve_();
    return kept;
  }

  void reset() {
    this->count_ = 0;
    this->head_ = 0;
    this->solved_ = false;
  }

  bool valid() const { return this->solved_ && this->count_ >= this->min_pairs_; }
  size_t count() const { return this->count_; }
  uint32_t generation() const { return this->generation_; }
  double slope() const { return this->b_; }
  int64_t newest_x() const { return this->newest_x_; }

  double predict(double x) const {
    return (double) this->ref_y_ + this->a_ + this->b_ * (x - (double) this->ref_x_);
  }
  double inverse(double y) const {
    return (double) this->ref_x_ + (y - (double) this->ref_y_ - this->a_) / this->b_;
  }

 private:
  void solve_() {
    this->solved_ = false;
    if (this->count_ < 2)
      return;
    for (size_t i = 0; i < this->count_; i++)
      this->use_[i] = true;
    if (!this->line_(this->count_))
      return;
    if (this->lower_envelope_) {
      // Late pairs pull a plain fit up and tilt it: three times keep the earlier half (by residual
      // to the last line) and fit again, so the line runs through the pairs that came on time.
      size_t kept = this->count_;
      for (int round = 0; round < 3 && kept >= 8; round++) {
        size_t n = 0;
        for (size_t i = 0; i < this->count_; i++) {
          if (this->use_[i])
            this->tmp_[n++] = this->ys_[i] - (this->a_ + this->b_ * this->xs_[i]);
        }
        std::nth_element(this->tmp_, this->tmp_ + n / 2, this->tmp_ + n);
        const double median = this->tmp_[n / 2];
        kept = 0;
        for (size_t i = 0; i < this->count_; i++) {
          if (this->use_[i] && this->ys_[i] - (this->a_ + this->b_ * this->xs_[i]) > median)
            this->use_[i] = false;
          kept += this->use_[i] ? 1 : 0;
        }
        if (!this->line_(kept))
          return;
      }
      // Then down to the earliest pair: y is never early.
      double low = 0;
      bool first = true;
      for (size_t i = 0; i < this->count_; i++) {
        const double r = this->ys_[i] - (this->a_ + this->b_ * this->xs_[i]);
        if (first || r < low) {
          low = r;
          first = false;
        }
      }
      this->a_ += low;
    }
    this->solved_ = true;
  }

  // Least squares through the pairs marked in use_.
  bool line_(size_t n) {
    if (n < 2)
      return false;
    double mx = 0, my = 0;
    for (size_t i = 0; i < this->count_; i++) {
      if (this->use_[i]) {
        mx += this->xs_[i];
        my += this->ys_[i];
      }
    }
    mx /= (double) n;
    my /= (double) n;
    double sxx = 0, sxy = 0;
    for (size_t i = 0; i < this->count_; i++) {
      if (!this->use_[i])
        continue;
      const double dx = this->xs_[i] - mx;
      sxx += dx * dx;
      sxy += dx * (this->ys_[i] - my);
    }
    if (sxx <= 0)
      return false;
    this->b_ = sxy / sxx;
    this->a_ = my - this->b_ * mx;
    return true;
  }

  double jump_us_;
  size_t min_pairs_;
  bool lower_envelope_;
  // Offsets from the first pair after a reset, so doubles keep sub-µs resolution for any clock.
  double xs_[N]{};
  double ys_[N]{};
  double tmp_[N]{};
  bool use_[N]{};
  size_t head_{0};
  size_t count_{0};
  int64_t ref_x_{0};
  int64_t ref_y_{0};
  int64_t newest_x_{0};
  double a_{0};
  double b_{0};
  bool solved_{false};
  uint32_t generation_{0};
};

}  // namespace audio_spectrum
