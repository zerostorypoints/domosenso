#pragma once
// Type 4, levels and background (SPEC-082 Amendment 3), once a second. Std only, so the host test
// builds it unchanged. Payload, little endian after the 19-byte header (22 bytes): 9 x i16 in dB x 10
// (laeq, lceq, lcpeak, crest, loudness, l90, hum50, hum100, hum150; dB SPL for the levels, dB
// above the neighbours for hum), u16 clips (clipped samples in the second), i16 spl_offset (dB x 10,
// the offset applied). A dB field reads -32768 for no value (a hum before the first type-2 window);
// silence and anything beyond the range read -32767 or 32767. `loudness` is the momentary value of
// the 400 ms ending the second (Home Assistant's Loudness is the 10 s maximum instead).
#include <cmath>
#include <cstddef>
#include <cstdint>

#include "levels.h"
#include "live_frame.h"

namespace audio_spectrum {

constexpr size_t LEVELS_PAYLOAD = 22;
constexpr size_t LIVE_TYPE4 = LIVE_HEADER + LEVELS_PAYLOAD;  // 41
constexpr int16_t LEVELS_NO_VALUE = INT16_MIN;

// dB x 10, rounded half away from zero; NaN is LEVELS_NO_VALUE, the rest clamped to +-32767.
inline int16_t db10_field(float db) {
  if (std::isnan(db)) return LEVELS_NO_VALUE;
  if (db >= 3276.7f) return 32767;
  if (db <= -3276.7f) return -32767;
  return (int16_t) std::lround(db * 10.0f);
}

// Writes type 4's payload to out[LIVE_HEADER...]; the header is encode_live_header's (type 4).
// Returns the frame's length, header included.
inline size_t encode_levels(uint8_t *out, const LevelsValues &v) {
  uint8_t *p = out + LIVE_HEADER;
  const float db[9] = {v.laeq, v.lceq, v.lcpeak, v.crest, v.loudness, v.l90, v.hum50, v.hum100, v.hum150};
  for (int i = 0; i < 9; i++) {
    const uint16_t f = (uint16_t) db10_field(db[i]);
    p[2 * i] = (uint8_t) f;
    p[2 * i + 1] = (uint8_t) (f >> 8);
  }
  const uint16_t clips = v.clips > 65535 ? 65535 : (uint16_t) v.clips;
  p[18] = (uint8_t) clips;
  p[19] = (uint8_t) (clips >> 8);
  const uint16_t off = (uint16_t) db10_field(v.spl_offset);
  p[20] = (uint8_t) off;
  p[21] = (uint8_t) (off >> 8);
  return LIVE_TYPE4;
}

struct LevelsFrame {
  uint8_t flags{0};
  uint16_t seq{0};
  int64_t grid{-1};
  uint32_t send_tsf{0};
  int16_t laeq{0}, lceq{0}, lcpeak{0}, crest{0}, loudness{0}, l90{0}, hum50{0}, hum100{0}, hum150{0};  // dB x 10
  uint16_t clips{0};
  int16_t spl_offset{0};  // dB x 10
};

// A whole type 4 frame, header included. False for another magic, version or type, or fewer bytes
// than the payload; bytes past it (fields a later version adds) are ignored.
inline bool decode_levels(const uint8_t *in, size_t n, LevelsFrame &f) {
  if (n < LIVE_TYPE4 || in[0] != 'D' || in[1] != 'S' || in[2] != 1 || in[3] != 4) return false;
  const uint8_t *p = in + LIVE_HEADER;
  f.flags = in[4];
  f.seq = (uint16_t) (in[5] | (in[6] << 8));
  uint64_t g = 0;
  for (int i = 0; i < 8; i++) g |= (uint64_t) in[7 + i] << (8 * i);
  f.grid = (int64_t) g;
  f.send_tsf = 0;
  for (int i = 0; i < 4; i++) f.send_tsf |= (uint32_t) in[15 + i] << (8 * i);
  int16_t *fields[9] = {&f.laeq, &f.lceq, &f.lcpeak, &f.crest, &f.loudness, &f.l90, &f.hum50, &f.hum100, &f.hum150};
  for (int i = 0; i < 9; i++) *fields[i] = (int16_t) (uint16_t) (p[2 * i] | (p[2 * i + 1] << 8));
  f.clips = (uint16_t) (p[18] | (p[19] << 8));
  f.spl_offset = (int16_t) (uint16_t) (p[20] | (p[21] << 8));
  return true;
}

}  // namespace audio_spectrum
