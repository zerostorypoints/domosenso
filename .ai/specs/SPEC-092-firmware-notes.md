# SPEC-092 §3a: implementation notes (firmware)

The firmware half of SPEC-092 §3a (12 chroma bytes at the end of live type 1), on
`claude/board-chroma`, cut from `feature/live-sound` 3ccc3dd9. Written 2026-12-15. The spec
itself is on the track-landscape branch; these notes only record what the code does and where it
differs.

## What was built

- `components/audio-sensor/esphome/components/audio_spectrum/chroma.h` (std only): `ChromaMap`,
  built once in `setup()` when `live_gateway` is set. Bins whose centre lies in 200 Hz–5 kHz at
  4096 points and 48 kHz: bins 18–426, **409 bins**. Each gets the class of its nearest
  equal-tempered semitone (A4 = 440 Hz, C = 0, A = 9) and a triangular weight in cents (1 at 0,
  0 at ±50); bins under 400 Hz (18–34) count half. Stored as two arrays (class `uint8_t`, weight
  `float`): about 2 KB.
- `ChromaMap::accumulate(const float *fft_interleaved, float out[12])` adds
  `weight × sqrt(re² + im²)`.
- `live_frame.h`: `LIVE_TYPE1` = 78 (`LIVE_TYPE1_NO_CHROMA` = 66 kept for older frames);
  `chroma_bytes()` and `encode_live_type1(..., const float chroma[12])`, which writes the 12 bytes
  at 66–77.

## Order in the worker

`process_frame_` computes the 4096-point FFT into `x` (interleaved re/im), then squares it into
power **in place** (`x[k] = re² + im²` for k = 0…2048), which destroys the complex values of every
bin under 1024, the whole chroma range. The onsets later reuse `x` for four 512-point FFTs. So the
chroma are summed right after the FFT and its bit reversal succeed and **before the power pass**.
The time is lapped into the `bands` stage (the power pass stays in `fft`), so `Spectrum load` and
the `stages us/s` log line show it without a new stage. A failed FFT returns before it, as before.

## The "no value" level

The bands' scale is `to_dbfs`: mean square against 32768², so a full-scale sine is −3 dBFS. The
floor is the peak-bin magnitude of a sine at −80 dBFS on that scale: amplitude
32768 × √2 × 10⁻⁴, times N / 4 (Hann coherent gain 0.5, N/2 for a real sine) = **4 745.3** at
N = 4096 (`CHROMA_NO_VALUE_SUM`; a `static_assert` ties it to the worker's FFT size). A steady tone
at −80 dBFS between 400 Hz and 4.8 kHz sums to 0.63–1.68 times the floor (host test), so a lone tone
goes to "no value" somewhere between about −84 and −76 dBFS. Noise of the same total level spread
over the whole band sums lower in 200 Hz–5 kHz and reaches the floor sooner. When the room's noise
floor is above this, quiet passages give chroma of noise, not 255: the analysis has to gate on the
level too (the music gate).

## Tests (host)

`tests/fixtures/audio_spectrum/test_live_frame.cpp`, run by `tests/test_audio_spectrum_bands.py`,
goes through the firmware's path (int16, periodic Hann, 4096-point FFT, `accumulate`):

| case | result |
|---|---|
| A4 440 Hz | class 9; neighbours 9 % and 9 % of it |
| C5 523.25 Hz | class 0 |
| C major triad C4 E4 G4 | top three 0, 4, 7 (0.28, 0.27, 0.15 of the sum); fourth B (0.08) |
| G4 392 Hz | class 7; neighbours 14 % and 23 % |
| C6 1046.5 Hz | class 0; neighbours 0 % |
| G3 196 Hz | **class 8 (G#)**: see deviations |
| silence, a sum just under the floor, NaN | all 255 |
| frame length | 78; nothing written past it; bytes as `min(254, round(share × 1016))` |

## Deviations from the spec

- **The G3 (196 Hz) case cannot pass as written.** 196 Hz is under the map's 200 Hz edge: its
  main lobe sits on bins 16–17 (187.5 and 199.2 Hz), outside the map, and only the skirt in bin 18
  (210.9 Hz, nearest G#3) counts, so a pure G3 reads as G#. Lowering the edge to take bins 16–17 was
  tried: G3 then reads as G but F# gets 91 % of it and G# 33 %. At 11.7 Hz bins a semitone at
  196 Hz (11.6 Hz) is one bin, and a Hann main lobe is four bins wide: no fixed bin → class table
  separates it, and the half weight below 400 Hz does not change the ratios inside that region (it
  only weighs the region against the rest). The test asserts what holds instead: G4 (392 Hz, still
  at half weight) leaks under 30 % into each neighbour, and records the 196 Hz result (G#). Real
  G3 notes carry harmonics at 392, 588 and 784 Hz, which land in G and D; so a bass note under
  200 Hz is seen through its harmonics only. Inference: for the key that is enough; for bass
  notes Boomy's type 2 bins (1.46 Hz) are the better source.
- **Shared vectors.** `vectors.json` is read by the relay's, the gateway's and the browser
  client's tests with 66-byte lengths written into them. It stays the 66-byte frame of an older
  board (the first 66 bytes of the new frame, byte-identical to before); the 78-byte frames go to
  a new `vectors_type1_chroma.json` with their `chroma`. The relay session can move its tests to
  the new file.

## Gateway and relay

- `live_gateway.cpp`: no type or length check besides `size > SLOT_PAYLOAD` (512): a 78-byte
  frame is copied and wrapped in a 99-byte USB record unchanged. Only a comment changed (the TX
  buffer holds 41 type 1 records, not 47).
- Relay `frames.py`: `SIZES = {1: 66, ...}` is a minimum (`len(payload) < size` is refused; longer
  is accepted, `test_frames_longer_payload_accepted`); the body is `payload[19:]` whole, and the
  slots forward `frame.wire`. Checked with the new vectors: 78 bytes in, the same 78 bytes out,
  the body's bytes 47–58 the chroma. `records.py` allows payloads up to 512 bytes. `worker.js`
  needs at least 38 bytes, `live-core.js` at least the bands and onsets. Nothing to change for
  passing it through; reading the chroma is the relay's and the analysis's work (§3b).

## Cost

Estimate (not measured on a board): 409 bins × (two loads, two multiplies, a `sqrtf`, a table
read, a multiply-add) ≈ 40–60 cycles a bin on the S3, about 16–25 k cycles a frame, at 23.4 frames
a second about 0.4–0.6 M cycles a second: **0.2–0.25 % of a 240 MHz core**. The band sums, for
comparison, touch about 2 000 bins a frame. On the board it shows in the `bands` figure of the
`stages us/s` log line (one minute apart) against the same line from 3ccc3dd9.
