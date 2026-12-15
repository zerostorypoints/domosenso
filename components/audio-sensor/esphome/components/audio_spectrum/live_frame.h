#pragma once
// Live frame v1 encoder (SPEC-084 section 1). Std only, so the host test builds it unchanged.
// Header, little endian, 19 bytes: 'D' 'S', version, type, flags, seq u16, grid i64, send_tsf u32.
#include <cmath>
#include <cstddef>
#include <cstdint>

#include "chroma.h"

namespace audio_spectrum {

constexpr size_t LIVE_HEADER = 19;
// Header flags: bit 0 the grid is on the shared clock; bit 1 calibrated offsets (SPEC-084, 0 so
// far); bit 2 the type 1 chroma are v2, whitened (chroma.h, SPEC-092 Amendment "chroma v2"), which
// the analysis corrects with the v2 map's own bias.
constexpr uint8_t LIVE_FLAG_CLOCK = 0x01;
constexpr uint8_t LIVE_FLAG_CHROMA_V2 = 0x04;
// header + 31 bands + 16 onsets + 12 chroma (SPEC-092 section 3a). A 66-byte type 1 is an older
// board's: no chroma. The version stays 1: new fields go at the end.
constexpr size_t LIVE_TYPE1_NO_CHROMA = 66;
constexpr size_t LIVE_TYPE1 = LIVE_TYPE1_NO_CHROMA + NUM_CHROMA;
static_assert(LIVE_TYPE1 == 78, "type 1 is 78 bytes (SPEC-092 section 3a)");
static_assert(LIVE_HEADER + 31 + 16 == LIVE_TYPE1_NO_CHROMA, "the chroma follow the onsets");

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

// The 12 chroma bytes: each class's share of the 12-class sum as min(254, round(share x 254 x 4)), so
// a share of 0.25 or more saturates at 254. All 12 are 255 (no value) when the sum is under
// CHROMA_NO_VALUE_SUM (about -80 dBFS, chroma.h) or not a number.
inline void chroma_bytes(const float chroma[NUM_CHROMA], uint8_t out[NUM_CHROMA]) {
  float sum = 0.0f;
  for (size_t i = 0; i < NUM_CHROMA; i++) sum += chroma[i];
  if (!(sum >= CHROMA_NO_VALUE_SUM) || std::isinf(sum)) {
    for (size_t i = 0; i < NUM_CHROMA; i++) out[i] = 255;
    return;
  }
  const float scale = 254.0f * 4.0f / sum;
  for (size_t i = 0; i < NUM_CHROMA; i++) {
    float v = std::round(chroma[i] * scale);
    if (!(v > 0.0f)) v = 0.0f;
    if (v > 254.0f) v = 254.0f;
    out[i] = (uint8_t) v;
  }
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

// Writes the 78-byte type 1 frame to out; returns its length. grid -1 = no clock. chroma: the 12
// class sums of ChromaMap::accumulate.
inline size_t encode_live_type1(uint8_t *out, uint16_t seq, int64_t grid, uint32_t send_tsf, uint8_t flags,
                                const float dbfs[31], const float onsets[16], const float chroma[NUM_CHROMA]) {
  encode_live_header(out, 1, seq, grid, send_tsf, flags);
  for (int i = 0; i < 31; i++) out[LIVE_HEADER + i] = dbfs_byte(dbfs[i]);
  for (int i = 0; i < 16; i++) out[LIVE_HEADER + 31 + i] = onset_byte(onsets[i]);
  chroma_bytes(chroma, out + LIVE_TYPE1_NO_CHROMA);
  return LIVE_TYPE1;
}

}  // namespace audio_spectrum
