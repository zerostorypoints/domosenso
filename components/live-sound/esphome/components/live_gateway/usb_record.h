#pragma once
// The gateway's USB record (SPEC-084 section 3). Std only, so the host test builds it unchanged.
//
//   A5 5A | len u16 | rx_tsf u64 | source MAC 6 | rssi i8 | payload | CRC-16 u16
//
// Every multi-byte field little endian. len counts the bytes after it up to the CRC
// (8 + 6 + 1 + payload). The CRC is CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection,
// xorout 0) over len through the end of the payload, stored low byte first. A reader resyncs on the
// next A5 5A whose CRC holds.
#include <cstddef>
#include <cstdint>
#include <cstring>

namespace usb_record {

constexpr uint8_t SYNC0 = 0xA5;
constexpr uint8_t SYNC1 = 0x5A;
constexpr size_t LEN_FIELDS = 8 + 6 + 1;                    // rx_tsf, MAC, rssi: counted by len
constexpr size_t RECORD_OVERHEAD = 2 + 2 + LEN_FIELDS + 2;  // sync, len, those, CRC = 21
constexpr size_t MAX_RECORD_PAYLOAD = 0xFFFF - LEN_FIELDS;  // len is a u16

constexpr size_t record_size(size_t payload) { return RECORD_OVERHEAD + payload; }

inline uint16_t crc16_ccitt_false(const uint8_t *data, size_t n, uint16_t crc = 0xFFFF) {
  for (size_t i = 0; i < n; i++) {
    crc ^= (uint16_t) (data[i] << 8);
    for (int b = 0; b < 8; b++)
      crc = (crc & 0x8000) ? (uint16_t) ((crc << 1) ^ 0x1021) : (uint16_t) (crc << 1);
  }
  return crc;
}

// Writes one record to out (record_size(n) bytes); returns its length, 0 if n does not fit len.
inline size_t encode_record(uint8_t *out, uint64_t rx_tsf, const uint8_t mac[6], int8_t rssi, const uint8_t *payload,
                            uint16_t n) {
  if (n > MAX_RECORD_PAYLOAD)
    return 0;
  const uint16_t len = (uint16_t) (LEN_FIELDS + n);
  uint8_t *p = out;
  *p++ = SYNC0;
  *p++ = SYNC1;
  *p++ = (uint8_t) len;
  *p++ = (uint8_t) (len >> 8);
  for (int i = 0; i < 8; i++)
    *p++ = (uint8_t) (rx_tsf >> (8 * i));
  std::memcpy(p, mac, 6);
  p += 6;
  *p++ = (uint8_t) rssi;
  if (n > 0)
    std::memcpy(p, payload, n);
  p += n;
  const uint16_t crc = crc16_ccitt_false(out + 2, (size_t) (p - out - 2));
  *p++ = (uint8_t) crc;
  *p++ = (uint8_t) (crc >> 8);
  return (size_t) (p - out);
}

}  // namespace usb_record
