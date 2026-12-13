#pragma once
// Type 3, a decay the board found in the music (SPEC-082 Amendment 3). Std only, so the host test
// builds it unchanged. Payload, little endian after the 19-byte header (16 bytes): u8 kind (0
// octave; 1, a type-2 bin, is reserved and never sent), u8 index (octave 0-10, 16 Hz-16 kHz),
// u64 start_tsf_us, u16 edt_ms, u16 t20_ms (0 = absent), u8 r2 x 255, u8 range_db.
#include <cmath>
#include <cstddef>
#include <cstdint>

#include "live_frame.h"

namespace audio_spectrum {

constexpr size_t DECAY_PAYLOAD = 16;
constexpr size_t LIVE_TYPE3 = LIVE_HEADER + DECAY_PAYLOAD;  // 35

constexpr uint8_t DECAY_KIND_OCTAVE = 0;
// Kind 1 (a type-2 bin) is reserved: type 2's 683 ms window smears a fall to about T60 1.2 s, so no
// board sends per-bin decays (SPEC-082 Amendment 3). A reader keeps decoding it.

struct DecayEvent {
  int16_t band{0};  // octave 0-10
  uint8_t kind{DECAY_KIND_OCTAVE};
  int64_t start_tsf{0};    // TSF µs of the fall's start; 0 without a clock
  float edt{0};            // s to -60 dB, from the 0 to -10 dB fit
  float t20{0};            // s to -60 dB, from the -5 to -25 dB fit; 0 when the range did not allow it
  float r2{0};             // of the T20 fit, else of the EDT fit
  float range_db{0};       // the fall's range used, dB
};

// Rounded and clamped to the field; values that cannot be negative read 0 when they are.
inline uint16_t decay_ms_field(float seconds) {
  if (!(seconds > 0.0f)) return 0;
  const float v = std::round(seconds * 1000.0f);
  if (v < 1.0f) return 1;  // a present value never reads as absent
  if (v > 65535.0f) return 65535;
  return (uint16_t) v;
}

inline uint8_t decay_byte(float v) {
  if (!(v > 0.0f)) return 0;
  v = std::round(v);
  return v > 255.0f ? 255 : (uint8_t) v;
}

// Writes type 3's payload to out[LIVE_HEADER...]; the header is encode_live_header's (type 3).
// Returns the frame's length, header included.
inline size_t encode_decay(uint8_t *out, const DecayEvent &e) {
  uint8_t *p = out + LIVE_HEADER;
  p[0] = e.kind;
  p[1] = (uint8_t) (e.band < 0 ? 0 : (e.band > 255 ? 255 : e.band));
  const uint64_t start = e.start_tsf > 0 ? (uint64_t) e.start_tsf : 0;
  for (int i = 0; i < 8; i++) p[2 + i] = (uint8_t) (start >> (8 * i));
  const uint16_t edt = decay_ms_field(e.edt);
  const uint16_t t20 = decay_ms_field(e.t20);
  p[10] = (uint8_t) edt;
  p[11] = (uint8_t) (edt >> 8);
  p[12] = (uint8_t) t20;
  p[13] = (uint8_t) (t20 >> 8);
  p[14] = decay_byte(e.r2 * 255.0f);
  p[15] = decay_byte(e.range_db);
  return LIVE_TYPE3;
}

struct DecayFrame {
  uint8_t flags{0};
  uint16_t seq{0};
  int64_t grid{-1};
  uint32_t send_tsf{0};
  uint8_t kind{0};
  uint8_t index{0};
  uint64_t start_tsf_us{0};
  uint16_t edt_ms{0};
  uint16_t t20_ms{0};  // 0 = absent
  uint8_t r2{0};       // r2 x 255
  uint8_t range_db{0};
};

// A whole type 3 frame, header included. False for another magic, version or type, or fewer bytes
// than the payload; bytes past it (fields a later version adds) are ignored.
inline bool decode_decay(const uint8_t *in, size_t n, DecayFrame &f) {
  if (n < LIVE_TYPE3 || in[0] != 'D' || in[1] != 'S' || in[2] != 1 || in[3] != 3) return false;
  const uint8_t *p = in + LIVE_HEADER;
  f.flags = in[4];
  f.seq = (uint16_t) (in[5] | (in[6] << 8));
  uint64_t g = 0;
  for (int i = 0; i < 8; i++) g |= (uint64_t) in[7 + i] << (8 * i);
  f.grid = (int64_t) g;
  f.send_tsf = 0;
  for (int i = 0; i < 4; i++) f.send_tsf |= (uint32_t) in[15 + i] << (8 * i);
  f.kind = p[0];
  f.index = p[1];
  f.start_tsf_us = 0;
  for (int i = 0; i < 8; i++) f.start_tsf_us |= (uint64_t) p[2 + i] << (8 * i);
  f.edt_ms = (uint16_t) (p[10] | (p[11] << 8));
  f.t20_ms = (uint16_t) (p[12] | (p[13] << 8));
  f.r2 = p[14];
  f.range_db = p[15];
  return true;
}

}  // namespace audio_spectrum
