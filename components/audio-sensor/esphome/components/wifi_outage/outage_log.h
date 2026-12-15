#pragma once
// The Wi-Fi outage record (no ESPHome or IDF: host-tested). A board that loses its access point and
// never gets it back is restarted by the wifi component's reboot_timeout, and everything it knew
// about the outage went with it. This record lives in RTC memory that a software restart keeps, so
// after the restart the board can say why it lost the access point, what it tried, and how it ended.

#include <cstdint>
#include <cstdio>
#include <cstring>

namespace wifi_outage {

constexpr uint32_t MAGIC = 0x57464f31;  // "WFO1"; anything else is a power-on (RTC memory is random)
constexpr int REASON_SLOTS = 6;

// How the board started: the ESP-IDF reset reasons this record tells apart.
enum class Reset : uint8_t { OTHER, POWER_ON, SOFTWARE, PANIC, WATCHDOG, BROWNOUT };

struct ReasonCount {
  uint8_t reason;
  uint16_t count;
};

struct Outage {
  uint32_t start_ms;       // board uptime at the first disconnect
  uint32_t last_alive_ms;  // the newest loop() tick while it lasted: how long the board kept running
  uint32_t end_ms;         // uptime when it got an address again (0: it never did)
  uint16_t disconnects;    // disconnect events while it lasted
  uint16_t scans;          // scans done while it lasted
  uint16_t scans_empty;    // of them, with no access point at all
  uint8_t first_reason;
  uint8_t last_reason;
  int8_t rssi_before;      // the signal shortly before the first disconnect (0: unknown)
  uint8_t ended;           // 0 open, 1 reconnected, 2 ended by a restart
  Reset reset;             // with ended == 2: how the board restarted
  ReasonCount reasons[REASON_SLOTS];
};

struct Log {
  uint32_t magic;
  uint32_t boots;           // starts since power-on
  uint32_t total_disconnects;
  uint32_t restarts_offline;  // outages that only a restart ended
  int8_t rssi;              // the newest signal while connected
  Outage open;              // the outage now, if any (open.disconnects > 0 and ended == 0)
  Outage last;              // the newest finished one
};

inline void clear(Log &log) {
  std::memset(&log, 0, sizeof(log));
  log.magic = MAGIC;
}

inline bool in_outage(const Log &log) { return log.open.disconnects > 0 && log.open.ended == 0; }

// At boot: a stale or power-on record starts over; an outage still open when the board restarted
// ended with that restart.
inline void on_boot(Log &log, Reset reset) {
  if (log.magic != MAGIC || reset == Reset::POWER_ON || reset == Reset::BROWNOUT) {
    clear(log);
    log.last.reset = reset == Reset::BROWNOUT ? Reset::BROWNOUT : Reset::POWER_ON;
  }
  log.boots++;
  if (in_outage(log)) {
    log.open.ended = 2;
    log.open.reset = reset;
    log.last = log.open;
    log.restarts_offline++;
  }
  std::memset(&log.open, 0, sizeof(log.open));
}

inline void on_rssi(Log &log, int rssi) {
  if (!in_outage(log)) log.rssi = (int8_t) rssi;
}

inline void on_disconnect(Log &log, uint32_t now_ms, uint8_t reason) {
  Outage &o = log.open;
  if (!in_outage(log)) {
    std::memset(&o, 0, sizeof(o));
    o.start_ms = now_ms;
    o.first_reason = reason;
    o.rssi_before = log.rssi;
  }
  o.last_alive_ms = now_ms;
  o.last_reason = reason;
  if (o.disconnects < UINT16_MAX) o.disconnects++;
  log.total_disconnects++;
  for (auto &r : o.reasons) {
    if (r.count && r.reason == reason) {
      if (r.count < UINT16_MAX) r.count++;
      return;
    }
  }
  for (auto &r : o.reasons) {
    if (!r.count) {
      r.reason = reason;
      r.count = 1;
      return;
    }
  }
}

inline void on_scan_done(Log &log, uint16_t aps) {
  if (!in_outage(log)) return;
  Outage &o = log.open;
  if (o.scans < UINT16_MAX) o.scans++;
  if (!aps && o.scans_empty < UINT16_MAX) o.scans_empty++;
}

inline void on_alive(Log &log, uint32_t now_ms) {
  if (in_outage(log)) log.open.last_alive_ms = now_ms;
}

// An address again: the outage is over. Returns true when one was open.
inline bool on_got_ip(Log &log, uint32_t now_ms) {
  if (!in_outage(log)) return false;
  log.open.end_ms = now_ms;
  log.open.last_alive_ms = now_ms;
  log.open.ended = 1;
  log.last = log.open;
  std::memset(&log.open, 0, sizeof(log.open));
  return true;
}

// The ESP-IDF wifi_err_reason_t names, short.
inline const char *reason_name(uint8_t r) {
  switch (r) {
    case 1: return "unspecified";
    case 2: return "auth expired";
    case 3: return "auth leave";
    case 4: return "assoc expired";
    case 5: return "too many assoc";
    case 6: return "not authed";
    case 7: return "not assoc";
    case 8: return "assoc leave";
    case 9: return "assoc not authed";
    case 15: return "4-way handshake timeout";
    case 16: return "group key timeout";
    case 23: return "802.1x auth failed";
    case 34: return "missing acks";
    case 200: return "beacon timeout";
    case 201: return "no AP found";
    case 202: return "auth fail";
    case 203: return "assoc fail";
    case 204: return "handshake timeout";
    case 205: return "connection fail";
    case 206: return "AP TSF reset";
    case 207: return "roaming";
    case 208: return "assoc comeback too long";
    case 209: return "SA query timeout";
    case 210: return "no AP with security";
    case 211: return "no AP in auth threshold";
    case 212: return "no AP in RSSI threshold";
    default: return "other";
  }
}

inline const char *reset_name(Reset r) {
  switch (r) {
    case Reset::POWER_ON: return "power-on";
    case Reset::SOFTWARE: return "software restart";
    case Reset::PANIC: return "crash";
    case Reset::WATCHDOG: return "watchdog";
    case Reset::BROWNOUT: return "brownout";
    default: return "other reset";
  }
}

// One line for Home Assistant (a state holds 255 characters), e.g.
// "beacon timeout (200) at 1020 s, -33 dBm; then no AP found (201) x41, scans 41 (41 empty);
//  software restart after 905 s".
inline void format(const Outage &o, char *out, size_t size) {
  if (!o.disconnects) {
    std::snprintf(out, size, "%s", o.reset == Reset::BROWNOUT ? "none since a brownout" : "none since power-on");
    return;
  }
  int n = std::snprintf(out, size, "%s (%u) at %u s", reason_name(o.first_reason), o.first_reason,
                        (unsigned) (o.start_ms / 1000));
  if (o.rssi_before && n > 0 && (size_t) n < size) n += std::snprintf(out + n, size - n, ", %d dBm", o.rssi_before);
  // the other reasons, most counted first
  ReasonCount sorted[REASON_SLOTS];
  std::memcpy(sorted, o.reasons, sizeof(sorted));
  for (int i = 0; i < REASON_SLOTS; i++)
    for (int j = i + 1; j < REASON_SLOTS; j++)
      if (sorted[j].count > sorted[i].count) {
        ReasonCount t = sorted[i];
        sorted[i] = sorted[j];
        sorted[j] = t;
      }
  bool then = false;
  for (const auto &r : sorted) {
    if (!r.count) continue;
    const unsigned c = r.reason == o.first_reason ? r.count - 1 : r.count;
    if (!c) continue;
    if (n > 0 && (size_t) n < size)
      n += std::snprintf(out + n, size - n, "%s%s (%u) x%u", then ? ", " : "; then ", reason_name(r.reason), r.reason, c);
    then = true;
  }
  if (n > 0 && (size_t) n < size)
    n += std::snprintf(out + n, size - n, "; scans %u (%u empty)", o.scans, o.scans_empty);
  const unsigned lasted = (unsigned) (((o.ended == 1 ? o.end_ms : o.last_alive_ms) - o.start_ms) / 1000);
  if (n > 0 && (size_t) n < size) {
    if (o.ended == 1)
      std::snprintf(out + n, size - n, "; back after %u s", lasted);
    else if (o.ended == 2)
      std::snprintf(out + n, size - n, "; %s after %u s", reset_name(o.reset), lasted);
    else
      std::snprintf(out + n, size - n, "; ongoing %u s", lasted);
  }
}

}  // namespace wifi_outage
