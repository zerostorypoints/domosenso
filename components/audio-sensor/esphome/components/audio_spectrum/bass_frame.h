#pragma once
// Type 2, the room's bass as complex bins (SPEC-082 Amendment 3), and section 1a's fine thirds.
// Std only, so the host test builds it unchanged.
//
// The decimated path: 48 kHz -> 6 kHz (decimator.h), a 4096-point Hann FFT (683 ms, bins 1.46 Hz),
// a window starting on every 4th grid step (85 ms). Type 2 payload, little endian after the
// 19-byte header: u64 window_tsf_us, i8 ref_dbfs, u8 bins (205), u8 mag[bins] (0.5 dB steps below
// ref_dbfs: 0 = at the reference, 255 = 127.5 dB or more below), i8 phase[bins] (phase x 256 / 2 pi:
// the DFT phase of bin k of the periodic-Hann window that starts at window_tsf_us, the FIR's delay
// removed, the same convention on every board); bin k (k = 1...) is k x 6000 / 4096 Hz. Only the
// IM73D122 board sends it (board_type.h).
#include <cmath>
#include <cstddef>
#include <cstdint>

#include "frame_grid.h"
#include "live_frame.h"
#include "spectrum_bands.h"

namespace audio_spectrum {

constexpr size_t BASS_FFT = 4096;
constexpr double BASS_RATE = 6000.0;
// 1.46-300 Hz: up to the highest sound_modes_fmax SPEC-087 allows.
constexpr size_t BASS_BINS = 205;
constexpr size_t BASS_PAYLOAD = 8 + 1 + 1 + 2 * BASS_BINS;  // 420
constexpr size_t LIVE_TYPE2 = LIVE_HEADER + BASS_PAYLOAD;  // 439: one ESP-NOW v2 packet
// A window starts on every 4th grid step (512 samples at 6 kHz) and spans 32 steps (4096 x 8
// samples at 48 kHz).
constexpr int64_t BASS_EVERY_STEPS = 4;
constexpr int64_t BASS_WINDOW_STEPS = 32;
// Section 1a: the fine path feeds thirds 0-9 (20-160 Hz).
constexpr size_t FINE_BANDS = 10;

// TSF µs of grid step s (steps of 1 024 samples at 48 kHz, 128 000/6 µs, from TSF 0).
inline double step_tsf_us(int64_t s) { return (double) s * 128000.0 / 6.0; }

// A bin's share of the window's mean square in dBFS, the same scale as the Spectrum's thirds (a
// third is the sum of its bins). re, im: the bin of the raw 4096-point FFT of the Hann-windowed
// decimated samples, in int16 units.
// Float only: the S3 has no double-precision FPU, and this runs 205 times a frame.
inline float bass_bin_dbfs(float re, float im) {
  constexpr float scale = 2.0f / ((float) BASS_FFT * (float) BASS_FFT * HANN_POWER * 32768.0f * 32768.0f);
  const float ms = (re * re + im * im) * scale;
  if (!(ms > 0.0f)) return -INFINITY;
  return 10.0f * std::log10(ms);
}

// phase x 256 / 2 pi, rounded; +pi and -pi both -128.
inline int8_t phase_byte(float rad) {
  long v = std::lround(rad * (float) (128.0 / M_PI));
  v = ((v % 256) + 256) % 256;
  return (int8_t) (v >= 128 ? v - 256 : v);
}

// Each bin's level (bass_bin_dbfs) into level[i]; re[i], im[i] are bin i + 1.
inline void bass_levels(const float re[BASS_BINS], const float im[BASS_BINS], float level[BASS_BINS]) {
  for (size_t i = 0; i < BASS_BINS; i++) level[i] = bass_bin_dbfs(re[i], im[i]);
}

// Writes type 2's payload to out[LIVE_HEADER...]; the header is encode_live_header's (type 2).
// re[i], im[i] are bin i + 1 as for bass_bin_dbfs, level[i] their bass_levels. Returns the frame's
// length, header included.
inline size_t encode_bass_levels(uint8_t *out, const float re[BASS_BINS], const float im[BASS_BINS],
                                 uint64_t window_tsf_us, const float level[BASS_BINS]) {
  uint8_t *p = out + LIVE_HEADER;
  for (int i = 0; i < 8; i++) p[i] = (uint8_t) (window_tsf_us >> (8 * i));
  float top = -INFINITY;
  for (size_t i = 0; i < BASS_BINS; i++) {
    if (level[i] > top) top = level[i];
  }
  // The reference: the loudest bin rounded up, so every bin is at or below it.
  int ref = std::isfinite(top) ? (int) std::ceil(top) : -128;
  if (ref < -128) ref = -128;
  if (ref > 127) ref = 127;
  p[8] = (uint8_t) (int8_t) ref;
  p[9] = (uint8_t) BASS_BINS;
  for (size_t i = 0; i < BASS_BINS; i++) {
    const float below = (float) ref - level[i];  // +inf for a silent bin
    const float v = below < 127.5f ? std::round(below * 2.0f) : 255.0f;
    p[10 + i] = v < 0.0f ? 0 : (v > 255.0f ? 255 : (uint8_t) v);
    p[10 + BASS_BINS + i] = (uint8_t) phase_byte(std::atan2(im[i], re[i]));
  }
  return LIVE_TYPE2;
}

// The same with the levels on the caller's stack (the host tests); the worker keeps its own.
inline size_t encode_bass(uint8_t *out, const float re[BASS_BINS], const float im[BASS_BINS], uint64_t window_tsf_us) {
  float level[BASS_BINS];
  bass_levels(re, im, level);
  return encode_bass_levels(out, re, im, window_tsf_us, level);
}

struct BassFrame {
  uint8_t flags{0};
  uint16_t seq{0};
  int64_t grid{-1};
  uint32_t send_tsf{0};
  uint64_t window_tsf_us{0};
  int8_t ref_dbfs{0};
  uint8_t bins{0};
  uint8_t mag[255]{};
  int8_t phase[255]{};

  // dB below ref_dbfs; 127.5 means 127.5 dB or more.
  float mag_db(size_t i) const { return (float) this->mag[i] * 0.5f; }
  float phase_rad(size_t i) const { return (float) ((double) this->phase[i] * (2.0 * M_PI / 256.0)); }
};

// A whole type 2 frame, header included. False for another magic, version or type, or fewer bytes
// than the bins it names; bytes past them (fields a later version adds) are ignored.
inline bool decode_bass(const uint8_t *in, size_t n, BassFrame &f) {
  if (n < LIVE_HEADER + 10 || in[0] != 'D' || in[1] != 'S' || in[2] != 1 || in[3] != 2) return false;
  const uint8_t *p = in + LIVE_HEADER;
  const size_t bins = p[9];
  if (n < LIVE_HEADER + 10 + 2 * bins) return false;
  f.flags = in[4];
  f.seq = (uint16_t) (in[5] | (in[6] << 8));
  uint64_t g = 0;
  for (int i = 0; i < 8; i++) g |= (uint64_t) in[7 + i] << (8 * i);
  f.grid = (int64_t) g;
  f.send_tsf = 0;
  for (int i = 0; i < 4; i++) f.send_tsf |= (uint32_t) in[15 + i] << (8 * i);
  f.window_tsf_us = 0;
  for (int i = 0; i < 8; i++) f.window_tsf_us |= (uint64_t) p[i] << (8 * i);
  f.ref_dbfs = (int8_t) p[8];
  f.bins = (uint8_t) bins;
  for (size_t i = 0; i < bins; i++) {
    f.mag[i] = p[10 + i];
    f.phase[i] = (int8_t) p[10 + bins + i];
  }
  return true;
}

// Whether the frame ending on grid step g starts a type 2 window: g % 4 == 0. Without a clock
// (g = -1) every second frame (unclocked_frames counts them), the same 85 ms rate.
inline bool bass_due(int64_t g, uint32_t unclocked_frames) {
  if (g < 0) return unclocked_frames % 2 == 0;
  return g % BASS_EVERY_STEPS == 0;
}

struct BassWindow {
  uint64_t tsf_us{0};   // the payload's window_tsf_us: the grid instant the window starts on; 0 without a clock
  double shift_us{0};   // the decimated window's first sample minus that instant
  // The window would start before TSF 0 (within 683 ms of the access point's TSF reset): send no
  // frame, window_tsf_us cannot say it.
  bool before_tsf_zero{false};
};

// The window of the frame ending on grid step g starts on step g - 32. The decimated samples sit on
// the board's own lattice of 8 inputs, and the FIR's delay keeps the newest 48 inputs out of them,
// so the 4096 newest decimated samples start up to about 1 ms before that instant: shift_us says
// by how much, and shift_bins() moves the phases onto the instant itself, so every board's phases
// refer to the same TSF time. first_index: the 48 kHz sample index (Decimator8::input_index) of
// the window's first decimated sample.
inline BassWindow bass_window(const SampleClock &clock, int64_t g, int64_t first_index) {
  BassWindow w;
  if (g < 0 || !clock.valid) return w;
  if (g < BASS_WINDOW_STEPS) {
    w.before_tsf_zero = true;
    return w;
  }
  const double t0 = step_tsf_us(g - BASS_WINDOW_STEPS);
  w.tsf_us = (uint64_t) std::llround(t0);
  w.shift_us = clock.tsf_at(first_index) - t0;
  return w;
}

// Bin i + 1 of a window that started shift_us after the reference instant, as if it had started
// on the instant: its phase turned by -2 pi f shift. Exact for a steady tone at the bin's frequency.
// Bin k turns k times the first bin's angle: one sin/cos a frame, then float products (205 steps
// drift by about 1e-5 rad).
inline void shift_bins(float *re, float *im, size_t bins, double shift_us) {
  if (shift_us == 0) return;
  const double step = -2.0 * M_PI * (BASS_RATE / (double) BASS_FFT) * shift_us * 1e-6;
  const float sc = (float) std::cos(step), ss = (float) std::sin(step);
  float c = sc, s = ss;  // the rotation of bin 1
  for (size_t i = 0; i < bins; i++) {
    const float r = re[i], m = im[i];
    re[i] = r * c - m * s;
    im[i] = r * s + m * c;
    const float c2 = c * sc - s * ss;
    s = c * ss + s * sc;
    c = c2;
  }
}

// Section 1a: per third, the mean square of the last period. Thirds 0-9 from the fine path
// (fine_ms summed over fine_frames), 10-30 from the 48 kHz path (main_ms over main_frames); no fine
// frame yet: all from the 48 kHz path. False without a 48 kHz frame (nothing to publish).
inline bool combine_fine(const double *fine_ms, uint32_t fine_frames, const double *main_ms, uint32_t main_frames,
                         double out_ms[NUM_BANDS]) {
  if (main_frames == 0) return false;
  for (size_t i = 0; i < NUM_BANDS; i++) {
    out_ms[i] = (i < FINE_BANDS && fine_frames > 0) ? fine_ms[i] / (double) fine_frames
                                                    : main_ms[i] / (double) main_frames;
  }
  return true;
}

}  // namespace audio_spectrum
