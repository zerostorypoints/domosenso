// Host test of the gateway's USB record (SPEC-084 section 3). With two path arguments it also wraps
// the payloads listed in the first (one per line: rx_tsf, MAC, rssi, payload hex) into records and
// writes them as JSON to the second: the relay's tests parse those exact bytes.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "usb_record.h"

using namespace usb_record;

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #cond); failures++; } } while (0)

static uint64_t le(const uint8_t *p, int n) {
  uint64_t v = 0;
  for (int i = n - 1; i >= 0; i--) v = (v << 8) | p[i];
  return v;
}

static int hexval(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

static void wrap_file(const char *in_path, const char *out_path) {
  std::FILE *in = std::fopen(in_path, "r");
  std::FILE *out = std::fopen(out_path, "w");
  if (!in || !out) { std::printf("FAIL cannot open %s or %s\n", in_path, out_path); failures++; return; }
  std::vector<std::string> lines;
  char buf[8192];
  while (std::fgets(buf, sizeof buf, in)) {
    if (buf[0] != '\n' && buf[0] != '\0') lines.emplace_back(buf);
  }
  std::fprintf(out, "[\n");
  for (size_t i = 0; i < lines.size(); i++) {
    unsigned long long rx_tsf = 0;
    unsigned m[6];
    int rssi = 0;
    static char hex[8192];
    if (std::sscanf(lines[i].c_str(), "%llu %x:%x:%x:%x:%x:%x %d %8191s", &rx_tsf, &m[0], &m[1], &m[2], &m[3], &m[4],
                    &m[5], &rssi, hex) != 9) {
      std::printf("FAIL bad input line %zu\n", i);
      failures++;
      continue;
    }
    uint8_t mac[6];
    for (int k = 0; k < 6; k++) mac[k] = (uint8_t) m[k];
    std::vector<uint8_t> payload(std::strlen(hex) / 2);
    for (size_t k = 0; k < payload.size(); k++) payload[k] = (uint8_t) (hexval(hex[2 * k]) * 16 + hexval(hex[2 * k + 1]));
    std::vector<uint8_t> rec(record_size(payload.size()));
    size_t len = encode_record(rec.data(), rx_tsf, mac, (int8_t) rssi, payload.data(), (uint16_t) payload.size());
    CHECK(len == rec.size());
    std::fprintf(out, "  {\"hex\": \"");
    for (size_t k = 0; k < len; k++) std::fprintf(out, "%02x", rec[k]);
    std::fprintf(out, "\",\n   \"rx_tsf\": %llu, \"mac\": \"%02x:%02x:%02x:%02x:%02x:%02x\", \"rssi\": %d,\n   \"payload\": \"%s\"}%s\n",
                 rx_tsf, mac[0], mac[1], mac[2], mac[3], mac[4], mac[5], rssi, hex, i + 1 < lines.size() ? "," : "");
  }
  std::fprintf(out, "]\n");
  std::fclose(in);
  std::fclose(out);
}

int main(int argc, char **argv) {
  // The CRC-16/CCITT-FALSE check value.
  const char *check = "123456789";
  CHECK(crc16_ccitt_false((const uint8_t *) check, 9) == 0x29B1);
  CHECK(crc16_ccitt_false((const uint8_t *) check, 0) == 0xFFFF);
  // Fed in two pieces, the same CRC.
  CHECK(crc16_ccitt_false((const uint8_t *) check + 4, 5, crc16_ccitt_false((const uint8_t *) check, 4)) == 0x29B1);

  CHECK(RECORD_OVERHEAD == 21);
  CHECK(record_size(66) == 87);
  CHECK(record_size(439) == 460);

  // A type 1 frame (66 bytes): 2 + 2 + 8 + 6 + 1 + 66 + 2 = 87 bytes.
  uint8_t payload[66];
  for (int i = 0; i < 66; i++) payload[i] = (uint8_t) (i * 7 + 3);
  const uint8_t mac[6] = {0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x10};
  uint8_t out[128];
  std::memset(out, 0x77, sizeof out);
  const uint64_t tsf = 0x0102030405060708ull;
  size_t n = encode_record(out, tsf, mac, -54, payload, 66);
  CHECK(n == 87);
  CHECK(out[0] == 0xA5 && out[1] == 0x5A);           // sync at 0
  CHECK(le(out + 2, 2) == 81);                       // len = 8 + 6 + 1 + 66
  CHECK(le(out + 4, 8) == tsf);                      // rx_tsf, little endian
  CHECK(out[4] == 0x08 && out[11] == 0x01);
  CHECK(std::memcmp(out + 12, mac, 6) == 0);
  CHECK((int8_t) out[18] == -54);
  CHECK(std::memcmp(out + 19, payload, 66) == 0);
  CHECK(le(out + 85, 2) == crc16_ccitt_false(out + 2, 83));  // over len..payload, low byte first
  CHECK(out[87] == 0x77);                            // nothing written past the record

  // A type 2 frame (439 bytes, an ESP-NOW v2 packet).
  std::vector<uint8_t> big(439, 0x5A);
  std::vector<uint8_t> rec(record_size(big.size()) + 1, 0x77);
  n = encode_record(rec.data(), 0, mac, 0, big.data(), (uint16_t) big.size());
  CHECK(n == 460);
  CHECK(le(rec.data() + 2, 2) == 454);
  CHECK(le(rec.data() + 458, 2) == crc16_ccitt_false(rec.data() + 2, 456));
  CHECK(rec[460] == 0x77);

  // An empty payload is still a record; a payload whose len would overflow u16 is refused.
  n = encode_record(out, 1, mac, -1, payload, 0);
  CHECK(n == 21);
  CHECK(le(out + 2, 2) == 15);
  CHECK(record_size(MAX_RECORD_PAYLOAD) - RECORD_OVERHEAD + 15 == 65535);
  CHECK(encode_record(out, 1, mac, -1, payload, (uint16_t) (MAX_RECORD_PAYLOAD + 1)) == 0);

  if (argc == 3) wrap_file(argv[1], argv[2]);

  if (failures) return 1;
  std::printf("ok usb_record\n");
  return 0;
}
