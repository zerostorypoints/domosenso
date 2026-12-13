#pragma once
// What a board measures follows from its microphone (SPEC-082 Amendment 3), fixed, no option: the
// IM73D122 (PDM) board covers 16 Hz-16 kHz and sends type 2; the ES8311 boards, and any microphone
// whose datasheet has not been read, cover the octaves 31.5 Hz-8 kHz and send no type 2 (another
// microphone's low-frequency phase would bias the room-modes fit until a bench check corrects it).
// Std only, so the host test builds it unchanged.
#include <cstdint>

namespace audio_spectrum {

enum class Microphone : uint8_t { OTHER = 0, IM73D122 = 1 };

struct BoardRange {
  bool bass;         // sends type 2 (and its per-bin decays)
  int first_octave;  // type 3's octaves, index 0 = 16 Hz ... 10 = 16 kHz
  int last_octave;
  constexpr bool covers(int j) const { return j >= this->first_octave && j <= this->last_octave; }
};

constexpr BoardRange board_range(Microphone m) {
  return m == Microphone::IM73D122 ? BoardRange{true, 0, 10} : BoardRange{false, 1, 9};
}

// The worker's gate for a type 2 frame: the board sends type 2 and the live path is up.
constexpr bool sends_bass(const BoardRange &r, bool live_ready) { return r.bass && live_ready; }

}  // namespace audio_spectrum
