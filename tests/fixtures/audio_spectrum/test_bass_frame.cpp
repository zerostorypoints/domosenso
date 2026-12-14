// Host test of type 2, the room's bass as complex bins (SPEC-082 Amendment 3), and of section 1a's
// fine low thirds. With a path argument it also writes the shared test vectors of type 2, which the
// room-modes card's parser and the relay decode.
#include <chrono>
#include <cmath>
#include <complex>
#include <cstdio>
#include <cstring>
#include <map>
#include <vector>

#include "bass_frame.h"
#include "board_type.h"
#include "decimator.h"
#include "frame_grid.h"
#include "live_frame.h"
#include "spectrum_bands.h"

using namespace audio_spectrum;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #cond); failures++; } } while (0)

static double wrap(double a) {
  while (a > M_PI) a -= 2.0 * M_PI;
  while (a <= -M_PI) a += 2.0 * M_PI;
  return a;
}
static double deg(double rad) { return rad * 180.0 / M_PI; }

// In-place radix-2 complex FFT, interleaved re/im, X_k = sum x_n e^{-i 2 pi k n / N} (esp-dsp's
// fft2r followed by its bit reversal gives the same).
static void fft(float *x, size_t n) {
  for (size_t i = 1, j = 0; i < n; i++) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      std::swap(x[2 * i], x[2 * j]);
      std::swap(x[2 * i + 1], x[2 * j + 1]);
    }
  }
  for (size_t len = 2; len <= n; len <<= 1) {
    const double a = -2.0 * M_PI / (double) len;
    for (size_t i = 0; i < n; i += len) {
      for (size_t j = 0; j < len / 2; j++) {
        const std::complex<double> w = std::polar(1.0, a * (double) j);
        const std::complex<double> u(x[2 * (i + j)], x[2 * (i + j) + 1]);
        const std::complex<double> v = w * std::complex<double>(x[2 * (i + j + len / 2)], x[2 * (i + j + len / 2) + 1]);
        x[2 * (i + j)] = (float) (u + v).real();
        x[2 * (i + j) + 1] = (float) (u + v).imag();
        x[2 * (i + j + len / 2)] = (float) (u - v).real();
        x[2 * (i + j + len / 2) + 1] = (float) (u - v).imag();
      }
    }
  }
}

// ---- pack and unpack -------------------------------------------------------------------------

static void synth_bins(float *re, float *im, int variant) {
  for (size_t i = 0; i < BASS_BINS; i++) {
    const double k = (double) (i + 1);
    double db, ph;
    if (variant == 0) {
      db = -20.0 - 0.3713 * k;             // falling with frequency (off the rounding ties)
      ph = wrap(0.37 * k);
    } else if (variant == 1) {
      db = (i % 17 == 0) ? -400.0 : -60.0 - 0.9 * (double) (i % 50);  // some silent bins, a wide range
      ph = (i % 2 == 0) ? M_PI : -M_PI + 0.001 * k;                     // around the wrap
    } else {
      db = 1.5 - 0.0537 * k;               // loud, the reference above 0 dBFS
      ph = wrap(-2.9 + 0.11 * k);
    }
    // Inverse of bass_bin_dbfs: |X| for the bin level db.
    const double ms = std::pow(10.0, db / 10.0) * 32768.0 * 32768.0;
    const double mag = std::sqrt(ms * (double) BASS_FFT * (double) BASS_FFT * (double) HANN_POWER / 2.0);
    re[i] = db < -300.0 ? 0.0f : (float) (mag * std::cos(ph));
    im[i] = db < -300.0 ? 0.0f : (float) (mag * std::sin(ph));
  }
}

static void test_pack_unpack() {
  CHECK(LIVE_TYPE2 == 439 && BASS_PAYLOAD == 420 && BASS_BINS == 205);
  // Bin 205 is the last at or below SPEC-087's highest sound_modes_fmax (300 Hz, 1.46 Hz bins).
  CHECK(205.0 * BASS_RATE / (double) BASS_FFT < 300.5 && 206.0 * BASS_RATE / (double) BASS_FFT > 301.0);
  CHECK(phase_byte(0.0f) == 0);
  CHECK(phase_byte((float) (M_PI / 2)) == 64);
  CHECK(phase_byte((float) -M_PI / 2) == -64);
  CHECK(phase_byte((float) M_PI) == -128);   // +pi and -pi are the same angle
  CHECK(phase_byte((float) -M_PI) == -128);

  for (int variant = 0; variant < 3; variant++) {
    float re[BASS_BINS], im[BASS_BINS];
    synth_bins(re, im, variant);
    uint8_t out[LIVE_TYPE2 + 4];
    std::memset(out, 0xAA, sizeof out);
    size_t hl = encode_live_header(out, 2, 300, 4096, 0x12345678u, 1);
    CHECK(hl == LIVE_HEADER);
    const size_t len = encode_bass(out, re, im, 3940000000000ull + (uint64_t) variant);
    CHECK(len == LIVE_TYPE2);
    CHECK(out[LIVE_TYPE2] == 0xAA);  // nothing written past the frame
    CHECK(out[3] == 2);
    CHECK(out[LIVE_HEADER + 9] == 205);

    BassFrame f;
    CHECK(decode_bass(out, len, f));
    CHECK(f.seq == 300 && f.grid == 4096 && f.send_tsf == 0x12345678u && f.flags == 1);
    CHECK(f.window_tsf_us == 3940000000000ull + (uint64_t) variant);
    CHECK(f.bins == 205);
    double max_db = -1e9;
    for (size_t i = 0; i < BASS_BINS; i++) max_db = std::fmax(max_db, bass_bin_dbfs(re[i], im[i]));
    CHECK(f.ref_dbfs == (int8_t) std::ceil(max_db));
    double worst_db = 0, worst_ph = 0;
    for (size_t i = 0; i < BASS_BINS; i++) {
      const double want = bass_bin_dbfs(re[i], im[i]);
      if (want < f.ref_dbfs - 127.0) {
        CHECK(f.mag[i] == 255);
        continue;
      }
      const double got = f.ref_dbfs - f.mag_db(i);
      worst_db = std::fmax(worst_db, std::fabs(got - want));
      worst_ph = std::fmax(worst_ph, std::fabs(wrap(f.phase_rad(i) - std::atan2(im[i], re[i]))));
    }
    std::printf("round trip %d: ref %d dBFS, worst %.3f dB, %.3f deg\n", variant, f.ref_dbfs, worst_db, deg(worst_ph));
    CHECK(worst_db <= 0.5);
    CHECK(deg(worst_ph) <= 1.4);
  }

  // Refused: short, wrong magic, version or type.
  float re[BASS_BINS], im[BASS_BINS];
  synth_bins(re, im, 0);
  uint8_t out[LIVE_TYPE2];
  encode_live_header(out, 2, 1, 4, 1, 1);
  encode_bass(out, re, im, 1);
  BassFrame f;
  CHECK(!decode_bass(out, LIVE_TYPE2 - 1, f));
  out[3] = 1;
  CHECK(!decode_bass(out, LIVE_TYPE2, f));
  out[3] = 2;
  out[2] = 0;
  CHECK(!decode_bass(out, LIVE_TYPE2, f));
  out[2] = 1;
  out[0] = 'X';
  CHECK(!decode_bass(out, LIVE_TYPE2, f));
  out[0] = 'D';
  CHECK(decode_bass(out, LIVE_TYPE2, f));
  // A longer payload (new fields at the end) is read up to what this reader knows.
  uint8_t longer[LIVE_TYPE2 + 6];
  std::memcpy(longer, out, LIVE_TYPE2);
  CHECK(decode_bass(longer, sizeof longer, f));
}

// ---- grid-tied windows on two boards -------------------------------------------------------

struct Tone { double f, amp, phase; };
// The last near bin 205 (300 Hz), the top of the payload.
static const Tone TONES[] = {{40.3, 6000.0, 0.4}, {100.7, 5000.0, -1.2}, {239.9, 4000.0, 2.5}, {299.7, 3000.0, -2.2}};

// The signal at TSF time t (µs) as heard `delay_us` late.
static double sound(double t_us, double delay_us) {
  const double t = (t_us - delay_us) * 1e-6;
  double s = 0;
  for (const Tone &tone : TONES) s += tone.amp * std::cos(2.0 * M_PI * tone.f * t + tone.phase);
  return s;
}

// One board as the worker runs it: frames cut on the grid (next_step), every hop's samples through
// the decimator into a ring, a type 2 frame when bass_due says so. Returns the decoded frames by
// their grid step.
static std::map<int64_t, BassFrame> run_board(const SampleClock &clock, double delay_us, double seconds,
                                              std::vector<int64_t> *all_grids = nullptr) {
  std::map<int64_t, BassFrame> frames;
  Decimator8 dec;
  std::vector<float> ring(BASS_FFT, 0.0f), x(2 * BASS_FFT), window(BASS_FFT), dec_out(BASS_FFT / 8 + 2);
  hann(window.data(), BASS_FFT);
  size_t ring_pos = 0;
  int64_t dec_count = 0, end_index = 0, grid = -1;
  uint32_t unclocked = 0;
  uint16_t seq = 0;
  std::vector<int16_t> chunk;
  while ((double) end_index < seconds * 48000.0) {
    const Step step = next_step(clock, end_index, grid, 2048);
    chunk.resize((size_t) step.samples);
    for (int64_t n = 0; n < step.samples; n++)
      chunk[(size_t) n] = (int16_t) std::lround(sound(clock.tsf_at(end_index + n), delay_us));
    size_t n_out = 0;
    dec.push(chunk.data(), chunk.size(), dec_out.data(), n_out);
    for (size_t i = 0; i < n_out; i++) {
      ring[ring_pos] = dec_out[i];
      ring_pos = (ring_pos + 1) % BASS_FFT;
    }
    dec_count += (int64_t) n_out;
    end_index += step.samples;
    grid = step.grid;
    const int64_t g = grid_steps(grid, 2048);
    if (all_grids != nullptr) all_grids->push_back(g);
    if (g < 0) unclocked++;
    if (!bass_due(g, unclocked) || dec_count < (int64_t) BASS_FFT) continue;
    for (size_t i = 0; i < BASS_FFT; i++) {
      x[2 * i] = ring[(ring_pos + i) % BASS_FFT] * window[i];
      x[2 * i + 1] = 0.0f;
    }
    fft(x.data(), BASS_FFT);
    const BassWindow w = bass_window(clock, g, Decimator8::input_index(dec_count - (int64_t) BASS_FFT));
    float re[BASS_BINS], im[BASS_BINS];
    for (size_t i = 0; i < BASS_BINS; i++) {
      re[i] = x[2 * (i + 1)];
      im[i] = x[2 * (i + 1) + 1];
    }
    shift_bins(re, im, BASS_BINS, w.shift_us);
    uint8_t out[LIVE_TYPE2];
    encode_live_header(out, 2, seq++, g, 0, g >= 0 ? 1 : 0);
    encode_bass(out, re, im, w.tsf_us);
    BassFrame f;
    if (decode_bass(out, LIVE_TYPE2, f)) frames[g] = f;
  }
  return frames;
}

static size_t nearest_bin(double f) { return (size_t) std::lround(f * (double) BASS_FFT / BASS_RATE) - 1; }

static void test_two_boards() {
  // Two boards with their own sample lattice and crystal: A at +3 ppm, B at -17 ppm, their sample
  // counts started at unrelated instants. B hears the room 250 µs later.
  SampleClock a, b;
  a.valid = b.valid = true;
  a.anchor_index = 0;
  a.anchor_tsf_us = 5.0e9 + 123.4;
  a.us_per_sample = 1e6 / 48000.0 * (1.0 + 3e-6);
  b.anchor_index = 0;
  b.anchor_tsf_us = 5.0e9 + 7777.7;
  b.us_per_sample = 1e6 / 48000.0 * (1.0 - 17e-6);
  std::vector<int64_t> grids_a;
  const auto fa = run_board(a, 0.0, 2.5, &grids_a);
  const auto fb = run_board(b, 250.0, 2.5);

  // Windows start only where grid % 4 == 0, on every second frame (the hop is 2 steps).
  size_t due = 0;
  for (int64_t g : grids_a) due += (g % 4 == 0);
  CHECK(fa.size() >= 15);
  for (const auto &kv : fa) {
    CHECK(kv.first % 4 == 0);
    CHECK(kv.second.grid == kv.first);
    CHECK(kv.second.window_tsf_us == (uint64_t) std::llround(step_tsf_us(kv.first - BASS_WINDOW_STEPS)));
  }
  CHECK(due >= fa.size() && due <= fa.size() + 9);  // the first 683 ms fill the ring
  for (int64_t g : grids_a) CHECK(g % 2 == 0);

  size_t common = 0;
  double worst = 0, worst_abs = 0;
  for (const auto &kv : fa) {
    const auto it = fb.find(kv.first);
    if (it == fb.end()) continue;
    common++;
    for (const Tone &tone : TONES) {
      const size_t i = nearest_bin(tone.f);
      // B late by 250 µs: its phase lags by 2 pi f x 250 µs.
      const double want = -2.0 * M_PI * tone.f * 250e-6;
      const double got = wrap(it->second.phase_rad(i) - kv.second.phase_rad(i));
      worst = std::fmax(worst, std::fabs(deg(wrap(got - want))));
      // A's phase against the window's first sample at window_tsf_us, Hann's centring included:
      // theta(t0) + pi (f - f_k) N / fs.
      const double t0 = step_tsf_us(kv.first - BASS_WINDOW_STEPS) * 1e-6;
      const double fk = (double) (i + 1) * BASS_RATE / (double) BASS_FFT;
      const double abs_want = 2.0 * M_PI * tone.f * t0 + tone.phase + M_PI * (tone.f - fk) * (double) BASS_FFT / BASS_RATE;
      worst_abs = std::fmax(worst_abs, std::fabs(deg(wrap(kv.second.phase_rad(i) - abs_want))));
    }
  }
  std::printf("two boards: %zu common windows, worst phase difference error %.2f deg, absolute %.2f deg\n", common,
              worst, worst_abs);
  CHECK(common >= 15);
  CHECK(worst <= 2.0);
  CHECK(worst_abs <= 2.0);

  // Without a clock: every second frame, grid -1, no window time.
  SampleClock none;
  std::vector<int64_t> grids_n;
  const auto fn = run_board(none, 0.0, 1.5, &grids_n);
  CHECK(fn.size() == 1 && fn.count(-1) == 1);  // one slot for grid -1, overwritten
  CHECK(fn.at(-1).window_tsf_us == 0 && fn.at(-1).flags == 0);
  CHECK(bass_due(-1, 2) && !bass_due(-1, 3) && bass_due(8, 0) && !bass_due(6, 0) && !bass_due(10, 0));
}

// ---- the board type: only the IM73D122 board sends type 2 -----------------------------------

// Within 683 ms of the access point's TSF reset the window would start before TSF 0: no frame
// (an unsigned window_tsf_us cannot say it). Without a clock the frame still goes, flagged.
static void test_window_before_tsf_zero() {
  SampleClock c;
  c.valid = true;
  c.anchor_index = 0;
  c.anchor_tsf_us = 0;
  c.us_per_sample = 1e6 / 48000.0;
  BassWindow w = bass_window(c, 28, 0);
  CHECK(w.before_tsf_zero && w.tsf_us == 0);
  w = bass_window(c, BASS_WINDOW_STEPS, 0);
  CHECK(!w.before_tsf_zero && w.tsf_us == 0);
  w = bass_window(c, BASS_WINDOW_STEPS + 4, 0);
  CHECK(!w.before_tsf_zero && w.tsf_us == 85333);
  w = bass_window(c, -1, 0);
  CHECK(!w.before_tsf_zero && w.tsf_us == 0);
}

static void test_board_type() {
  const BoardRange pdm = board_range(Microphone::IM73D122);
  const BoardRange other = board_range(Microphone::OTHER);
  CHECK(pdm.bass && !other.bass);
  // The worker's gate: an ES8311 (or any other) board builds no type 2 frame, ready or not.
  CHECK(sends_bass(pdm, true) && !sends_bass(pdm, false));
  CHECK(!sends_bass(other, true) && !sends_bass(other, false));
}

// ---- section 1a: the fine thirds -----------------------------------------------------------

static void test_fine_bands() {
  // Bins 1.46 Hz wide; thirds 0-9 (20-160 Hz) lie within type 2's bins 1-205.
  const BandMap fine(BASS_FFT, (float) BASS_RATE);
  const double df = BASS_RATE / (double) BASS_FFT;
  for (size_t b = 0; b < FINE_BANDS; b++) {
    const double n = (double) b - BAND_ONE_KHZ;
    const double lo = 1000.0 * std::pow(2.0, (n - 0.5) / 3.0), hi = 1000.0 * std::pow(2.0, (n + 0.5) / 3.0);
    double w = 0;
    for (const BinWeight &bw : fine.band(b)) {
      CHECK(bw.bin >= 1 && bw.bin <= BASS_BINS);
      CHECK((bw.bin + 0.5) * df > lo && (bw.bin - 0.5) * df < hi);
      w += bw.weight;
    }
    CHECK(std::fabs(w - (hi - lo) / df) < 1e-3);
  }
  CHECK(fine.band(0).size() >= 3);   // the 20 Hz third: 3 or more bins (one at 48 kHz)
  CHECK(fine.band(9).size() >= 25);  // the 160 Hz third

  // A sine at each third's centre, through the decimator and the 4096-point FFT, lands in its
  // third: within 0.5 dB of its mean square, every other fine third 20 dB or more below.
  std::vector<float> window(BASS_FFT), x(2 * BASS_FFT);
  hann(window.data(), BASS_FFT);
  double worst_in = 0, worst_out = -1e9;
  for (size_t b = 0; b < FINE_BANDS; b++) {
    const double f = 1000.0 * std::pow(2.0, ((double) b - BAND_ONE_KHZ) / 3.0);
    const double amp = 10000.0;
    std::vector<int16_t> in(BASS_FFT * 8 + 2048);
    for (size_t i = 0; i < in.size(); i++) in[i] = (int16_t) std::lround(amp * std::cos(2.0 * M_PI * f * (double) i / 48000.0));
    Decimator8 dec;
    std::vector<float> out(in.size() / 8 + 1);
    size_t n_out = 0;
    dec.push(in.data(), in.size(), out.data(), n_out);
    for (size_t i = 0; i < BASS_FFT; i++) {
      x[2 * i] = out[n_out - BASS_FFT + i] * window[i];
      x[2 * i + 1] = 0;
    }
    fft(x.data(), BASS_FFT);
    for (size_t k = 0; k <= BASS_FFT / 2; k++) x[k] = x[2 * k] * x[2 * k] + x[2 * k + 1] * x[2 * k + 1];
    double ms[NUM_BANDS] = {};
    accumulate_bands(x.data(), fine, BASS_FFT, ms);
    const double want = 10.0 * std::log10(amp * amp / 2.0);
    worst_in = std::fmax(worst_in, std::fabs(10.0 * std::log10(ms[b]) - want));
    for (size_t o = 0; o < FINE_BANDS; o++)
      if (o != b) worst_out = std::fmax(worst_out, 10.0 * std::log10(ms[o] + 1e-30) - want);
  }
  std::printf("fine thirds: in-band error %.2f dB, worst neighbour %.1f dB\n", worst_in, worst_out);
  CHECK(worst_in <= 0.5);
  CHECK(worst_out <= -20.0);

  // Spectrum fine: thirds 0-9 the fine path's mean, 10-30 the 48 kHz path's mean.
  double fine_ms[FINE_BANDS], main_ms[NUM_BANDS], out[NUM_BANDS];
  for (size_t i = 0; i < FINE_BANDS; i++) fine_ms[i] = 12.0 * (100.0 + i);   // 12 fine frames
  for (size_t i = 0; i < NUM_BANDS; i++) main_ms[i] = 23.0 * (1000.0 + i);   // 23 frames at 48 kHz
  CHECK(combine_fine(fine_ms, 12, main_ms, 23, out));
  for (size_t i = 0; i < NUM_BANDS; i++) CHECK(std::fabs(out[i] - (i < FINE_BANDS ? 100.0 + i : 1000.0 + i)) < 1e-9);
  // No fine frame yet: every third from the 48 kHz path; no 48 kHz frame: nothing to publish.
  CHECK(combine_fine(fine_ms, 0, main_ms, 23, out));
  for (size_t i = 0; i < NUM_BANDS; i++) CHECK(std::fabs(out[i] - (1000.0 + i)) < 1e-9);
  CHECK(!combine_fine(fine_ms, 12, main_ms, 0, out));
  // The octaves 31.5, 63 and 125 Hz then take their thirds from the fine path.
  CHECK(combine_fine(fine_ms, 12, main_ms, 23, out));
  double oct[NUM_OCTAVES];
  octaves_from_bands(out, oct);
  CHECK(std::fabs(oct[0] - (101.0 + 102.0 + 103.0)) < 1e-9);
  CHECK(std::fabs(oct[2] - (107.0 + 108.0 + 109.0)) < 1e-9);
  CHECK(std::fabs(oct[3] - (1010.0 + 1011.0 + 1012.0)) < 1e-9);
}

// ---- shared vectors ------------------------------------------------------------------------

struct Vec { uint16_t seq; int64_t grid; uint32_t tsf; uint8_t flags; uint64_t window; int variant; };

static void write_vectors(const char *path) {
  const Vec v[3] = {
      {7, 184723200, 0x89ABCDEFu, 1, 0, 0},
      {65535, 1000, 42, 1, 0, 1},
      {0, -1, 123456, 0, 0, 2},
  };
  std::FILE *f = std::fopen(path, "w");
  if (!f) { std::printf("FAIL cannot write %s\n", path); failures++; return; }
  std::fprintf(f, "[\n");
  for (int i = 0; i < 3; i++) {
    const uint64_t window = v[i].grid >= 0 ? (uint64_t) std::llround(step_tsf_us(v[i].grid - BASS_WINDOW_STEPS)) : 0;
    float re[BASS_BINS], im[BASS_BINS];
    synth_bins(re, im, v[i].variant);
    uint8_t out[LIVE_TYPE2];
    encode_live_header(out, 2, v[i].seq, v[i].grid, v[i].tsf, v[i].flags);
    const size_t len = encode_bass(out, re, im, window);
    BassFrame d;
    if (!decode_bass(out, len, d)) { std::printf("FAIL vector %d does not decode\n", i); failures++; }
    std::fprintf(f, "  {\"hex\": \"");
    for (size_t k = 0; k < len; k++) std::fprintf(f, "%02x", out[k]);
    std::fprintf(f, "\",\n    \"type\": 2, \"seq\": %u, \"grid\": %lld, \"send_tsf\": %u, \"flags\": %u,\n", v[i].seq,
                 (long long) v[i].grid, v[i].tsf, v[i].flags);
    std::fprintf(f, "    \"window_tsf_us\": %llu, \"ref_dbfs\": %d, \"bins\": %u,\n    \"mag\": [",
                 (unsigned long long) d.window_tsf_us, d.ref_dbfs, d.bins);
    for (size_t b = 0; b < d.bins; b++) std::fprintf(f, "%s%.1f", b ? ", " : "", d.mag_db(b));
    std::fprintf(f, "],\n    \"phase\": [");
    for (size_t b = 0; b < d.bins; b++) std::fprintf(f, "%s%.17g", b ? ", " : "", (double) d.phase[b] * (2.0 * M_PI / 256.0));
    std::fprintf(f, "]}%s\n", i + 1 < 3 ? "," : "");
  }
  std::fprintf(f, "]\n");
  std::fclose(f);
}

int main(int argc, char **argv) {
  test_pack_unpack();
  test_two_boards();
  test_window_before_tsf_zero();
  test_board_type();
  test_fine_bands();

  // Cost of one fine frame on this host: window, FFT, encode (the decimator is in its own test).
  {
    std::vector<float> ring(BASS_FFT), window(BASS_FFT), x(2 * BASS_FFT);
    hann(window.data(), BASS_FFT);
    for (size_t i = 0; i < BASS_FFT; i++) ring[i] = (float) (1000.0 * std::sin(0.01 * (double) i));
    const BandMap fine(BASS_FFT, (float) BASS_RATE, FINE_BANDS);  // as the worker maps it
    const int reps = 200;
    double sink = 0;
    const auto t0 = std::chrono::steady_clock::now();
    for (int r = 0; r < reps; r++) {
      for (size_t i = 0; i < BASS_FFT; i++) {
        x[2 * i] = ring[i] * window[i];
        x[2 * i + 1] = 0;
      }
      fft(x.data(), BASS_FFT);
      float re[BASS_BINS], im[BASS_BINS];
      for (size_t i = 0; i < BASS_BINS; i++) {
        re[i] = x[2 * (i + 1)];
        im[i] = x[2 * (i + 1) + 1];
      }
      shift_bins(re, im, BASS_BINS, -850.0);
      uint8_t out[LIVE_TYPE2];
      encode_live_header(out, 2, 0, 0, 0, 1);
      encode_bass(out, re, im, 0);
      for (size_t k = 0; k <= BASS_FFT / 2; k++) x[k] = x[2 * k] * x[2 * k] + x[2 * k + 1] * x[2 * k + 1];
      double ms[NUM_BANDS] = {};
      accumulate_bands(x.data(), fine, BASS_FFT, ms);
      sink += ms[3] + out[30];
    }
    const double us = std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - t0).count() / reps;
    std::printf("cost: %.1f us per fine frame on the host (test FFT, not esp-dsp) (sink %.0f)\n", us, sink * 0);
  }

  if (argc > 1) write_vectors(argv[1]);
  if (failures) return 1;
  std::printf("ok bass_frame\n");
  return 0;
}
