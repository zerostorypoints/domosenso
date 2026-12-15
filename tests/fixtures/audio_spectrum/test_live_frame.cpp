// Host test of the live frame v1 encoder (SPEC-084 section 1) and the type 1 chroma (SPEC-092
// section 3a). With path arguments it also writes the shared test vectors, which the relay and the
// browser client decode: the first an older board's 66-byte type 1, the second the 78-byte one.
#include <algorithm>
#include <cmath>
#include <complex>
#include <random>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

#include "chroma.h"
#include "live_frame.h"
#include "spectrum_bands.h"

using namespace audio_spectrum;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #cond); failures++; } } while (0)

struct Vec { uint16_t seq; int64_t grid; uint32_t tsf; uint8_t flags; float db[31]; float on[16]; float ch[12]; };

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

static float sum12(const float c[12]) { float s = 0; for (int i = 0; i < 12; i++) s += c[i]; return s; }

// The firmware's path for a frame of sines: int16 samples, the periodic Hann, the 4096-point FFT,
// then ChromaMap::accumulate on the complex spectrum. Each tone: frequency in Hz, level in dBFS on
// the bands' scale (a full-scale sine is -3 dBFS).
struct Tone { double hz; double dbfs; };
static void spectrum_of_tones(const std::vector<Tone> &tones, std::vector<float> &x) {
  const size_t n = CHROMA_FFT;
  std::vector<float> window(n);
  x.assign(2 * n, 0.0f);
  hann(window.data(), n);
  for (size_t i = 0; i < n; i++) {
    double v = 0.0;
    for (size_t t = 0; t < tones.size(); t++) {
      const double amp = 32768.0 * std::sqrt(2.0) * std::pow(10.0, tones[t].dbfs / 20.0);
      v += amp * std::sin(2.0 * M_PI * tones[t].hz * (double) i / 48000.0 + 0.3 + 1.1 * (double) t);
    }
    const double r = std::round(v);
    const int16_t s = (int16_t) std::fmax(-32768.0, std::fmin(32767.0, r));
    x[2 * i] = (float) s * window[i];
    x[2 * i + 1] = 0.0f;
  }
  fft(x.data(), n);
}
static void chroma_of_tones(ChromaMap &map, const std::vector<Tone> &tones, float out[12], bool whiten = true) {
  std::vector<float> x;
  spectrum_of_tones(tones, x);
  for (int c = 0; c < 12; c++) out[c] = 0.0f;
  map.accumulate(x.data(), out, whiten);
}

// Noise straight in the frequency domain: each bin complex Gaussian with magnitude ~ f^tilt (pink
// is -0.5), then the periodic Hann as its 3-tap kernel (0.5, -0.25, -0.25), which is what the
// window does to a stationary noise's spectrum. rms_bin: the unwindowed bins' rms at 1 kHz.
static void add_noise(std::mt19937 &rng, double tilt, double rms_bin, std::vector<float> &x) {
  const size_t n = CHROMA_FFT, half = n / 2;
  std::normal_distribution<double> g(0.0, std::sqrt(0.5));
  std::vector<std::complex<double>> raw(half + 2);
  for (size_t k = 1; k <= half; k++) {
    const double f = (double) k * 48000.0 / (double) n;
    raw[k] = std::complex<double>(g(rng), g(rng)) * rms_bin * std::pow(f / 1000.0, tilt);
  }
  for (size_t k = 1; k < half; k++) {
    const std::complex<double> w = 0.5 * raw[k] - 0.25 * raw[k - 1] - 0.25 * raw[k + 1];
    x[2 * k] += (float) w.real();
    x[2 * k + 1] += (float) w.imag();
  }
}

// The C, E, G share of a C major chord (C3 C4 E4 G4, five harmonics each at 1/h) in pink noise at
// snr dB (the chord's bins against the noise's, 200 Hz - 5 kHz), averaged over frames.
static double triad_share(ChromaMap &map, double snr_db, bool whiten, std::mt19937 &rng) {
  std::vector<Tone> tones;
  for (double f0 : {130.8128, 261.6256, 329.6276, 391.9954})
    for (int h = 1; h <= 5; h++) tones.push_back({f0 * h, -30.0 - 20.0 * std::log10((double) h)});
  std::vector<float> chord;
  spectrum_of_tones(tones, chord);
  const size_t lo = map.first_bin(), hi = map.first_bin() + map.bins() - 1;
  double pc = 0.0;
  for (size_t k = lo; k <= hi; k++) pc += (double) chord[2 * k] * chord[2 * k] + (double) chord[2 * k + 1] * chord[2 * k + 1];
  // Pink noise's power over the same bins at rms_bin 1 (windowed: x 0.375).
  double pn = 0.0;
  for (size_t k = lo; k <= hi; k++) pn += 0.375 * std::pow((double) k * 48000.0 / 4096.0 / 1000.0, -1.0);
  const double rms = std::sqrt(pc / pn * std::pow(10.0, -snr_db / 10.0));
  double share = 0.0;
  const int frames = 40;
  for (int t = 0; t < frames; t++) {
    std::vector<float> x = chord;
    add_noise(rng, -0.5, rms, x);
    float out[12] = {};
    map.accumulate(x.data(), out, whiten);
    share += (out[0] + out[4] + out[7]) / sum12(out);
  }
  return share / frames;
}

static double v2_bias[12];
static int top_class(const float c[12]) { return (int) (std::max_element(c, c + 12) - c); }

// with_chroma false: the frames an older board sends, the first 66 bytes (the chroma go at the
// end, so an older frame is the newer one cut short); true: the 78-byte frames with "chroma".
static void write_vectors(const char *path, const Vec *v, int n, bool with_chroma) {
  std::FILE *f = std::fopen(path, "w");
  if (!f) { std::printf("FAIL cannot write %s\n", path); failures++; return; }
  std::fprintf(f, "[\n");
  for (int i = 0; i < n; i++) {
    uint8_t out[LIVE_TYPE1];
    size_t len = encode_live_type1(out, v[i].seq, v[i].grid, v[i].tsf, v[i].flags, v[i].db, v[i].on, v[i].ch);
    if (!with_chroma) len = LIVE_TYPE1_NO_CHROMA;
    std::fprintf(f, "  {\"hex\": \"");
    for (size_t k = 0; k < len; k++) std::fprintf(f, "%02x", out[k]);
    std::fprintf(f, "\", \"seq\": %u, \"grid\": %lld, \"send_tsf\": %u, \"flags\": %u,\n    \"bands\": [",
                 v[i].seq, (long long) v[i].grid, v[i].tsf, v[i].flags);
    for (int b = 0; b < 31; b++) std::fprintf(f, "%s%.1f", b ? ", " : "", -out[LIVE_HEADER + b] / 2.0);
    std::fprintf(f, "],\n    \"onsets\": [");
    for (int o = 0; o < 16; o++) std::fprintf(f, "%s%u", o ? ", " : "", (unsigned) out[LIVE_HEADER + 31 + o]);
    if (with_chroma) {
      std::fprintf(f, "],\n    \"chroma\": [");
      for (int c = 0; c < 12; c++) std::fprintf(f, "%s%u", c ? ", " : "", (unsigned) out[LIVE_TYPE1_NO_CHROMA + c]);
    }
    std::fprintf(f, "]}%s\n", i + 1 < n ? "," : "");
  }
  std::fprintf(f, "]\n");
  std::fclose(f);
}

int main(int argc, char **argv) {
  CHECK(dbfs_byte(-0.2f) == 0);
  CHECK(dbfs_byte(-60.0f) == 120);
  CHECK(dbfs_byte(-200.0f) == 255);
  CHECK(dbfs_byte(NAN) == 255);
  CHECK(dbfs_byte(6.0f) == 0);
  CHECK(dbfs_byte(-127.0f) == 254);
  CHECK(onset_byte(0.0f) == 0);
  CHECK(onset_byte(1.0f) == 8);
  CHECK(onset_byte(31.9f) == 255);
  CHECK(onset_byte(100.0f) == 255);
  CHECK(onset_byte(-3.0f) == 0);
  CHECK(onset_byte(NAN) == 0);
  CHECK(grid_steps(92361599, 2048) == 184723198);
  CHECK(grid_steps(-1, 2048) == -1);

  float db[31], on[16], ch[12];
  for (int i = 0; i < 31; i++) db[i] = -60.0f - i;
  for (int i = 0; i < 16; i++) on[i] = i * 0.5f;
  // Shares 0.5, 0.25, 0.125, 0.0625 and four of 0.015625; class 5 = 0.
  const float shares[12] = {0.5f, 0.25f, 0.125f, 0.0625f, 0.015625f, 0.0f,
                            0.015625f, 0.015625f, 0.015625f, 0.0f, 0.0f, 0.0f};
  for (int i = 0; i < 12; i++) ch[i] = shares[i] * 1.0e6f;
  uint8_t out[LIVE_TYPE1 + 4];
  std::memset(out, 0xAA, sizeof out);
  size_t len = encode_live_type1(out, 513, 184723198, 0xDEADBEEFu, 1, db, on, ch);
  CHECK(len == 78);
  CHECK(LIVE_TYPE1 == 78);
  CHECK(out[LIVE_TYPE1] == 0xAA);  // nothing written past the frame
  const uint8_t head[5] = {0x44, 0x53, 0x01, 0x01, 0x01};
  CHECK(std::memcmp(out, head, 5) == 0);
  CHECK(out[5] == 0x01 && out[6] == 0x02);  // 513 LE
  uint64_t g = 0;
  for (int i = 0; i < 8; i++) g |= (uint64_t) out[7 + i] << (8 * i);
  CHECK(g == 184723198u);
  CHECK(out[15] == 0xEF && out[16] == 0xBE && out[17] == 0xAD && out[18] == 0xDE);
  CHECK(out[19] == 120 && out[49] == 180);
  CHECK(out[50] == 0 && out[51] == 4 && out[65] == 60);
  // Chroma at 66..77: min(254, round(share x 1016)).
  CHECK(out[66] == 254 && out[67] == 254 && out[68] == 127 && out[69] == 64 && out[70] == 16);
  CHECK(out[71] == 0 && out[72] == 16 && out[77] == 0);

  // ---- chroma bytes ----
  {
    uint8_t b[12];
    float flat[12];
    for (int i = 0; i < 12; i++) flat[i] = 1000.0f;  // sum 12 000: above the floor
    chroma_bytes(flat, b);
    bool all85 = true;
    for (int i = 0; i < 12; i++) all85 = all85 && b[i] == 85;  // round(1016 / 12)
    CHECK(all85);
    // Silence, a sum just under the floor, NaN: no value, all 255.
    float zero[12] = {}, low[12] = {}, nan12[12] = {};
    low[9] = CHROMA_NO_VALUE_SUM * 0.999f;
    nan12[3] = NAN;
    for (const float *c : {(const float *) zero, (const float *) low, (const float *) nan12}) {
      chroma_bytes(c, b);
      bool all255 = true;
      for (int i = 0; i < 12; i++) all255 = all255 && b[i] == 255;
      CHECK(all255);
    }
    low[9] = CHROMA_NO_VALUE_SUM * 1.001f;
    chroma_bytes(low, b);
    CHECK(b[9] == 254 && b[0] == 0);
    CHECK(std::fabs((double) CHROMA_NO_VALUE_SUM - chroma_floor_sum(CHROMA_FFT)) < 0.1);
    // Silence through the whole frame.
    uint8_t frame[LIVE_TYPE1];
    encode_live_type1(frame, 1, -1, 0, 0, db, on, zero);
    bool silent = true;
    for (size_t i = LIVE_TYPE1_NO_CHROMA; i < LIVE_TYPE1; i++) silent = silent && frame[i] == 255;
    CHECK(silent);
  }

  // ---- the chroma map ----
  {
    ChromaMap map(CHROMA_FFT, 48000.0f);
    // 11.72 Hz bins: 200 Hz is bin 17.07, 5 kHz bin 426.7.
    CHECK(map.first_bin() == 18 && map.bins() == 409);
    bool half_low = true, in_range = true;
    for (size_t i = 0; i < map.bins(); i++) {
      const double f = (double) (map.first_bin() + i) * 48000.0 / 4096.0;
      in_range = in_range && f >= 200.0 && f <= 5000.0 && map.cls(i) < 12 && map.weight(i) >= 0.0f;
      if (f < 400.0) half_low = half_low && map.weight(i) <= 0.5f;
      else in_range = in_range && map.weight(i) <= 1.0f;
    }
    CHECK(half_low && in_range);
    uint8_t c;
    float w;
    chroma_of(440.0, c, w);
    CHECK(c == 9 && std::fabs(w - 1.0f) < 1e-6f);
    chroma_of(261.6255653, c, w);
    CHECK(c == 0 && std::fabs(w - 1.0f) < 1e-5f);
    chroma_of(440.0 * std::pow(2.0, 0.25 / 12.0), c, w);  // +25 cents
    CHECK(c == 9 && std::fabs(w - 0.5f) < 1e-5f);
    chroma_of(440.0 * std::pow(2.0, 0.49 / 12.0), c, w);  // +49 cents: still A, nearly nothing
    CHECK(c == 9 && w < 0.03f);
    chroma_of(440.0 * std::pow(2.0, 0.51 / 12.0), c, w);  // +51 cents: A#
    CHECK(c == 10 && w < 0.03f);
    chroma_of(27.5, c, w);
    CHECK(c == 9);

    float ch12[12];
    chroma_of_tones(map, {{440.0, -20.0}}, ch12);
    CHECK(top_class(ch12) == 9);
    chroma_of_tones(map, {{523.2511, -20.0}}, ch12);
    CHECK(top_class(ch12) == 0);
    chroma_of_tones(map, {{261.6256, -26.0}, {329.6276, -26.0}, {391.9954, -26.0}}, ch12);
    {
      int idx[12];
      for (int i = 0; i < 12; i++) idx[i] = i;
      std::sort(idx, idx + 12, [&](int a, int b) { return ch12[a] > ch12[b]; });
      int top3[3] = {idx[0], idx[1], idx[2]};
      std::sort(top3, top3 + 3);
      std::printf("C major triad: top three %d %d %d (%.2f %.2f %.2f of the sum), 4th %d (%.2f)\n", top3[0], top3[1],
                  top3[2], ch12[idx[0]] / sum12(ch12), ch12[idx[1]] / sum12(ch12), ch12[idx[2]] / sum12(ch12), idx[3],
                  ch12[idx[3]] / sum12(ch12));
      CHECK(top3[0] == 0 && top3[1] == 4 && top3[2] == 7);
    }
    // Leakage of a lone tone into its neighbour classes, as a share of its own class. G3 (196 Hz)
    // lies under the map's 200 Hz: only its main lobe's upper skirt reaches bin 18 (210.9 Hz, G#),
    // so v1 reads it as G#. With the range lowered to take bins 16-17 it reads as G, but F# gets
    // about 90 % of it: at 11.7 Hz bins a semitone there is one bin, and a fixed table cannot split
    // it. Its octave, G4 (392 Hz, still at half weight), is the lowest G that stays under 30 %.
    // v2 whitens that skirt away (bins 16-17 raise bin 18's floor), so G3 is checked on v1 only.
    const struct { double hz; int cls; float max_leak; bool whiten; } lone[] = {
        {196.0, 8, 1.0f, false}, {392.0, 7, 0.30f, true}, {440.0, 9, 0.30f, true}, {1046.5, 0, 0.30f, true},
        {392.0, 7, 0.30f, false}, {440.0, 9, 0.30f, false}, {1046.5, 0, 0.30f, false}};
    for (const auto &l : lone) {
      chroma_of_tones(map, {{l.hz, -20.0}}, ch12, l.whiten);
      const int k = top_class(ch12);
      const float lo = ch12[(k + 11) % 12] / ch12[k], hi = ch12[(k + 1) % 12] / ch12[k];
      std::printf("%s %.1f Hz: class %d, neighbours %.0f %% and %.0f %% of it\n", l.whiten ? "v2" : "v1", l.hz, k, 100.0 * lo, 100.0 * hi);
      CHECK(k == l.cls);
      CHECK(lo < l.max_leak && hi < l.max_leak);
    }
    // The floor against tones at -80 dBFS: the sum over the floor.
    double lo_ratio = 1e9, hi_ratio = 0;
    for (double hz = 400.0; hz <= 4800.0; hz *= std::pow(2.0, 1.0 / 24.0)) {
      chroma_of_tones(map, {{hz, -80.0}}, ch12);
      const double r = sum12(ch12) / CHROMA_NO_VALUE_SUM;
      lo_ratio = std::fmin(lo_ratio, r);
      hi_ratio = std::fmax(hi_ratio, r);
    }
    std::printf("tones at -80 dBFS, 400 Hz - 4.8 kHz: class sum %.2f - %.2f x the floor\n", lo_ratio, hi_ratio);
    CHECK(lo_ratio > 0.6 && hi_ratio < 1.7);  // chroma.h's comment

    // ---- chroma v2: whitening ----
    // The floor's window: +-12 % of the bin's frequency, at least +-2 bins, inside 16..477.
    CHECK(map.half(0) == 2 && map.half(map.bins() - 1) == 51);
    CHECK(map.lowest_read() == 16 && map.highest_read() == 477);
    // accumulate returns the unwhitened sum, and the whitened classes are scaled to it.
    {
      std::vector<float> x;
      spectrum_of_tones({{440.0, -40.0}, {659.2551, -46.0}}, x);
      float a[12] = {}, b[12] = {};
      const float ra = map.accumulate(x.data(), a, false), rb = map.accumulate(x.data(), b, true);
      CHECK(std::fabs(ra - rb) < 1e-3f * ra);
      CHECK(std::fabs(sum12(a) - ra) < 1e-3f * ra && std::fabs(sum12(b) - ra) < 1e-3f * ra);
      CHECK(top_class(b) == 9 && b[4] > b[9] * 0.3f);
    }
    // A chord in pink noise: whitening keeps the chord's classes where v1 drowns them (SPEC-092
    // Amendment "chroma v2": 2-3 times the contrast in the simulation). Flat is 3/12 = 0.25.
    {
      std::mt19937 rng(20261215);
      for (double snr : {0.0, 10.0}) {
        const double v1 = triad_share(map, snr, false, rng), v2 = triad_share(map, snr, true, rng);
        std::printf("C major in pink noise at %.0f dB: C+E+G share v1 %.3f, v2 %.3f (flat 0.250)\n", snr, v1, v2);
        CHECK(v2 - 0.25 > 1.5 * (v1 - 0.25));
      }
    }
    // The v2 map's own bias, pink noise alone: what the analysis divides out (harmony.py,
    // BOARD_MAP_BIAS_V2 against chroma_v2_bias.json). Mean 1.
    {
      std::mt19937 rng(7);
      double acc[12] = {};
      for (int t = 0; t < 2000; t++) {
        std::vector<float> x(2 * CHROMA_FFT, 0.0f);
        add_noise(rng, -0.5, 1e5, x);
        float out[12] = {};
        map.accumulate(x.data(), out, true);
        const float s12 = sum12(out);
        for (int c = 0; c < 12; c++) acc[c] += out[c] / s12;
      }
      double mean = 0.0, lo = 1e9, hi = 0.0;
      for (int c = 0; c < 12; c++) mean += acc[c] / 12.0;
      std::printf("v2 map bias, pink noise:");
      for (int c = 0; c < 12; c++) {
        v2_bias[c] = acc[c] / mean;
        lo = std::fmin(lo, v2_bias[c]);
        hi = std::fmax(hi, v2_bias[c]);
        std::printf(" %.3f", v2_bias[c]);
      }
      std::printf("\n");
      CHECK(lo > 0.5 && hi < 1.6);
    }
  }

  Vec v[3] = {};
  // Vector 0 silent (chroma 255), 1 an A major triad's shares, 2 just above the floor.
  for (int i = 0; i < 12; i++) v[1].ch[i] = 100.0f;
  v[1].ch[9] = 3000.0f; v[1].ch[1] = 2000.0f; v[1].ch[4] = 2500.0f;
  v[2].ch[0] = CHROMA_NO_VALUE_SUM; v[2].ch[7] = 1.0f;
  v[0].seq = 1; v[0].grid = 1000; v[0].tsf = 123456; v[0].flags = 1;
  v[1].seq = 513; v[1].grid = 184723198; v[1].tsf = 0xDEADBEEFu; v[1].flags = 1;
  v[2].seq = 65535; v[2].grid = -1; v[2].tsf = 42; v[2].flags = 0;
  for (int i = 0; i < 31; i++) {
    v[0].db[i] = -100.0f - 0.5f * i;
    v[1].db[i] = -3.0f - 2.0f * i;
    v[2].db[i] = (i % 5 == 0) ? NAN : -45.0f - i;
  }
  for (int i = 0; i < 16; i++) {
    v[0].on[i] = 0.0f;
    v[1].on[i] = 1.0f + 2.0f * i;
    v[2].on[i] = (i % 3) * 0.3f;
  }
  v[0].db[30] = -140.0f;  // below the floor: 255

  // Type 1's dBFS in float (to_dbfs_float) against the double path (to_dbfs): the same byte, but
  // within 2e-5 dB of a 0.5 dB step's edge (x.25 or x.75 dB), where float rounding may pick the
  // neighbour.
  {
    // The vectors' levels as mean squares: every byte the same.
    int vec_diff = 0;
    for (int k = 0; k < 3; k++)
      for (int i = 0; i < 31; i++) {
        if (std::isnan(v[k].db[i])) continue;
        const double ms = 1073741824.0 * std::pow(10.0, (double) v[k].db[i] / 10.0);
        if (dbfs_byte(to_dbfs_float(ms)) != dbfs_byte(to_dbfs(ms))) vec_diff++;
      }
    CHECK(vec_diff == 0);
    CHECK(to_dbfs_float(0.0) == to_dbfs(0.0) && to_dbfs_float(-1.0) == to_dbfs(-1.0));
    CHECK(to_dbfs_float(NAN) == to_dbfs(NAN) && to_dbfs_float(1e-30) == to_dbfs(1e-30));
    // A sweep of every level from -130 to +6 dBFS in 1e-4 dB steps.
    int diff = 0, off_edge = 0;
    double worst = 0;
    for (long n = -1300000; n <= 60000; n++) {
      const double ms = 1073741824.0 * std::pow(10.0, (double) n * 1e-5);
      const float d = to_dbfs(ms), f = to_dbfs_float(ms);
      worst = std::fmax(worst, std::fabs((double) d - (double) f));
      if (dbfs_byte(d) == dbfs_byte(f)) continue;
      diff++;
      const double db = 10.0 * std::log10(ms / 1073741824.0);
      const double edge = std::fabs(db * 2.0 - std::floor(db * 2.0) - 0.5) / 2.0;  // dB to the nearest x.25/x.75
      if (edge > 2e-5) off_edge++;
    }
    std::printf("type 1 dBFS in float: %d of 1360001 sweep levels change byte, %d off a step edge, "
                "worst %.2e dB\n", diff, off_edge, worst);
    CHECK(off_edge == 0);
    CHECK(worst <= 2e-5);
    // Just off each of the 255 step edges (2e-5 dB either side): the same byte.
    int near_edge = 0;
    for (int k = 0; k < 255; k++)
      for (double side : {-2e-5, 2e-5}) {
        const double ms = 1073741824.0 * std::pow(10.0, (-(k + 0.5) / 2.0 + side) / 10.0);
        if (dbfs_byte(to_dbfs(ms)) != dbfs_byte(to_dbfs_float(ms))) near_edge++;
      }
    CHECK(near_edge == 0);
  }
  if (argc > 1) write_vectors(argv[1], v, 3, false);
  if (argc > 2) write_vectors(argv[2], v, 3, true);
  if (argc > 3) {
    FILE *f = std::fopen(argv[3], "w");
    std::fprintf(f, "{\n  \"about\": \"chroma v2 map bias for pink noise, mean 1, C first (test_live_frame.cpp)\",\n  \"bias\": [");
    for (int c = 0; c < 12; c++) std::fprintf(f, "%s%.4f", c ? ", " : "", v2_bias[c]);
    std::fprintf(f, "]\n}\n");
    std::fclose(f);
  }

  if (failures) return 1;
  std::printf("ok live_frame\n");
  return 0;
}
