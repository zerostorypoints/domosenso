// Host test of the live frame v1 encoder (SPEC-084 section 1). With a path argument it also writes
// the shared test vectors, which the relay and the browser client decode.
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>

#include "live_frame.h"

using namespace audio_spectrum;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #cond); failures++; } } while (0)

struct Vec { uint16_t seq; int64_t grid; uint32_t tsf; uint8_t flags; float db[31]; float on[16]; };

static void write_vectors(const char *path, const Vec *v, int n) {
  std::FILE *f = std::fopen(path, "w");
  if (!f) { std::printf("FAIL cannot write %s\n", path); failures++; return; }
  std::fprintf(f, "[\n");
  for (int i = 0; i < n; i++) {
    uint8_t out[LIVE_TYPE1];
    size_t len = encode_live_type1(out, v[i].seq, v[i].grid, v[i].tsf, v[i].flags, v[i].db, v[i].on);
    std::fprintf(f, "  {\"hex\": \"");
    for (size_t k = 0; k < len; k++) std::fprintf(f, "%02x", out[k]);
    std::fprintf(f, "\", \"seq\": %u, \"grid\": %lld, \"send_tsf\": %u, \"flags\": %u,\n    \"bands\": [",
                 v[i].seq, (long long) v[i].grid, v[i].tsf, v[i].flags);
    for (int b = 0; b < 31; b++) std::fprintf(f, "%s%.1f", b ? ", " : "", -out[LIVE_HEADER + b] / 2.0);
    std::fprintf(f, "],\n    \"onsets\": [");
    for (int o = 0; o < 16; o++) std::fprintf(f, "%s%u", o ? ", " : "", (unsigned) out[LIVE_HEADER + 31 + o]);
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

  float db[31], on[16];
  for (int i = 0; i < 31; i++) db[i] = -60.0f - i;
  for (int i = 0; i < 16; i++) on[i] = i * 0.5f;
  uint8_t out[LIVE_TYPE1 + 4];
  std::memset(out, 0xAA, sizeof out);
  size_t len = encode_live_type1(out, 513, 184723198, 0xDEADBEEFu, 1, db, on);
  CHECK(len == 66);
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

  Vec v[3] = {};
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
  if (argc > 1) write_vectors(argv[1], v, 3);

  if (failures) return 1;
  std::printf("ok live_frame\n");
  return 0;
}
