#pragma once
// Live frame v1 encoder (SPEC-084 section 1). Std only, so the host test builds it unchanged.
// Header, little endian, 19 bytes: 'D' 'S', version, type, flags, seq u16, grid i64, send_tsf u32.
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace audio_spectrum {

constexpr size_t LIVE_HEADER = 19;
constexpr size_t LIVE_TYPE1 = 66;  // header + 31 bands + 16 onsets

// dBFS x -2 in 0.5 dB steps, clamped 0..255; 255 = below -127 dBFS, or no value (NaN).
inline uint8_t dbfs_byte(float dbfs) {
  if (std::isnan(dbfs)) return 255;
  float v = std::round(dbfs * -2.0f);
  if (v < 0.0f) return 0;
  if (v > 255.0f) return 255;
  return (uint8_t) v;
}

// The onset detector's flux in 1/8 dB steps: min(255, round(flux x 8)).
inline uint8_t onset_byte(float flux) {
  if (std::isnan(flux)) return 0;
  float v = std::round(flux * 8.0f);
  if (v < 0.0f) return 0;
  if (v > 255.0f) return 255;
  return (uint8_t) v;
}

// A grid index in hops of hop_samples as steps of 1 024 samples; -1 (no clock) stays -1.
inline int64_t grid_steps(int64_t hop_grid, int64_t hop_samples) {
  if (hop_grid < 0) return -1;
  return hop_grid * (hop_samples / 1024);
}

// Writes the 19-byte header of any type to out; returns its length. grid -1 = no clock. seq counts
// per board and type (SPEC-084 section 1).
inline size_t encode_live_header(uint8_t *out, uint8_t type, uint16_t seq, int64_t grid, uint32_t send_tsf,
                                 uint8_t flags) {
  out[0] = 'D';
  out[1] = 'S';
  out[2] = 1;
  out[3] = type;
  out[4] = flags;
  out[5] = (uint8_t) seq;
  out[6] = (uint8_t) (seq >> 8);
  uint64_t g = (uint64_t) grid;
  for (int i = 0; i < 8; i++) out[7 + i] = (uint8_t) (g >> (8 * i));
  for (int i = 0; i < 4; i++) out[15 + i] = (uint8_t) (send_tsf >> (8 * i));
  return LIVE_HEADER;
}

// Writes the 66-byte type 1 frame to out; returns its length. grid -1 = no clock.
inline size_t encode_live_type1(uint8_t *out, uint16_t seq, int64_t grid, uint32_t send_tsf, uint8_t flags,
                                const float dbfs[31], const float onsets[16]) {
  encode_live_header(out, 1, seq, grid, send_tsf, flags);
  for (int i = 0; i < 31; i++) out[LIVE_HEADER + i] = dbfs_byte(dbfs[i]);
  for (int i = 0; i < 16; i++) out[LIVE_HEADER + 31 + i] = onset_byte(onsets[i]);
  return LIVE_TYPE1;
}

}  // namespace audio_spectrum
