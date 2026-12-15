#pragma once
// The Wi-Fi outage record and its recovery rule (no ESPHome or IDF: host-tested). A board that loses
// its access point and never gets it back was restarted by the wifi component's reboot_timeout 15 min
// later, and everything it knew about the outage went with it. This record lives in RTC memory that a
// software restart keeps, so after the restart the board can say why it lost the access point, what
// it tried, and how it ended.
//
// The first record: the access point dropped a board (reason 7), then 72 WPA 4-way handshakes timed
// out in a row until the restart, and the fresh start connected at once. So the board now recovers
// itself: it restarts Wi-Fi after a run of handshake failures or a minute without a connection, and
// restarts itself a minute after that if Wi-Fi did not come back. reboot_timeout stays the last resort.
//
// The first records after that showed the kick is not the start: for ~10 min before it the board
// stayed associated but passed no traffic, and the Wi-Fi restart did not help, only the board
// restart. So while connected the board pings its gateway, and restarts itself after SILENT_AFTER_MS
// without a reply (only once a reply came since the address: a gateway that never answers pings
// restarts nothing).

#include <cstdint>
#include <cstdio>
#include <cstring>

namespace wifi_outage {

constexpr uint32_t MAGIC = 0x57464f34;  // "WFO4"; anything else is a power-on (RTC memory is random)
constexpr int REASON_SLOTS = 6;

constexpr uint16_t HANDSHAKE_STREAK = 5;   // handshake failures in a row before Wi-Fi restarts
constexpr uint32_t WIFI_AFTER_MS = 60000;  // or this long without a connection
constexpr uint32_t BOARD_AFTER_MS = 60000; // after the Wi-Fi restart, this long before the board restarts
constexpr uint32_t SILENT_AFTER_MS = 40000;  // connected, no ping reply this long: restart the board
constexpr uint32_t SILENT_MIN_MS = 20000;    // a kick after this long without a reply began silent
inline bool is_handshake_failure(uint8_t reason) { return reason == 15 || reason == 204; }

// How the board started: the ESP-IDF reset reasons this record tells apart.
enum class Reset : uint8_t { OTHER, POWER_ON, SOFTWARE, PANIC, WATCHDOG, BROWNOUT };

// What the outage's recovery did so far.
enum class Recovery : uint8_t { NONE, WIFI_ASKED, WIFI_DONE };

enum class Action : uint8_t { NONE, RESTART_WIFI, RESTART_BOARD, RESTART_SILENT };

struct ReasonCount {
  uint8_t reason;
  uint16_t count;
};

struct Outage {
  uint32_t start_ms;        // board uptime at the first disconnect
  uint32_t last_alive_ms;   // the watch task's newest tick while it lasted
  uint32_t last_loop_ms;    // the main loop's newest tick while it lasted: behind the watch = loop stalled
  uint32_t last_event_ms;   // the newest disconnect event
  uint32_t end_ms;          // uptime when it got an address again (0: it never did)
  uint32_t wifi_restart_ms; // when the Wi-Fi restart was asked for (0: not)
  uint16_t disconnects;     // disconnect events while it lasted
  uint16_t handshake_streak;  // handshake failures since the last other reason
  uint16_t scans;           // scans done while it lasted
  uint16_t scans_empty;     // of them, with no access point at all
  uint16_t min_heap_kb;     // the least free heap seen while it lasted (0: not sampled)
  uint8_t first_reason;
  uint8_t last_reason;
  int8_t rssi_before;       // the signal shortly before the first disconnect (0: unknown)
  uint8_t ended;            // 0 open, 1 reconnected, 2 ended by a restart
  Reset reset;              // with ended == 2: how the board restarted
  Recovery recovery;
  uint8_t own_restart;      // 1: the watch task restarted the board
  uint8_t silent;           // 1: it began with the gateway silent while still connected
  uint32_t silent_ms;       // with silent: the last ping reply before it
  ReasonCount reasons[REASON_SLOTS];
};

struct Log {
  uint32_t magic;
  uint32_t boots;              // starts since power-on
  uint32_t total_disconnects;
  uint32_t restarts_offline;   // outages that only a restart ended
  int8_t rssi;                 // the newest signal while connected
  uint8_t connected;           // an address, no disconnect since
  uint8_t armed;               // the gateway answered a ping since the address
  uint32_t last_reply_ms;      // the newest ping reply (or the address)
  Outage open;                 // the outage now, if any (open.disconnects > 0 and ended == 0)
  Outage last;                 // the newest finished one
};

inline void clear(Log &log) {
  std::memset(&log, 0, sizeof(log));
  log.magic = MAGIC;
}

inline bool in_outage(const Log &log) {
  return (log.open.disconnects > 0 || log.open.silent) && log.open.ended == 0;
}

// At boot: a stale or power-on record starts over; an outage still open when the board restarted
// ended with that restart.
inline void on_boot(Log &log, Reset reset) {
  if (log.magic != MAGIC || reset == Reset::POWER_ON || reset == Reset::BROWNOUT) {
    clear(log);
    log.last.reset = reset == Reset::BROWNOUT ? Reset::BROWNOUT : Reset::POWER_ON;
  }
  log.boots++;
  log.connected = 0;
  log.armed = 0;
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
    o.last_alive_ms = now_ms;
    o.last_loop_ms = now_ms;
    o.first_reason = reason;
    o.rssi_before = log.rssi;
    if (log.connected && log.armed && now_ms - log.last_reply_ms >= SILENT_MIN_MS) {
      o.silent = 1;
      o.silent_ms = log.last_reply_ms;
    }
  }
  log.connected = 0;
  o.last_event_ms = now_ms;
  o.last_reason = reason;
  if (o.disconnects < UINT16_MAX) o.disconnects++;
  if (!is_handshake_failure(reason))
    o.handshake_streak = 0;
  else if (o.handshake_streak < UINT16_MAX)
    o.handshake_streak++;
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

// A ping to the gateway answered (ok) or timed out, while connected.
inline void on_ping(Log &log, uint32_t now_ms, bool ok) {
  if (!log.connected || in_outage(log) || !ok) return;
  log.last_reply_ms = now_ms;
  log.armed = 1;
}

// The watch task's tick (its own task, so it runs on when the main loop is stuck).
inline void on_watch(Log &log, uint32_t now_ms, uint32_t free_heap) {
  if (!in_outage(log)) return;
  Outage &o = log.open;
  o.last_alive_ms = now_ms;
  const uint32_t kb = free_heap / 1024;
  const uint16_t k = (uint16_t) (kb > 65535 ? 65535 : (kb ? kb : 1));
  if (!o.min_heap_kb || k < o.min_heap_kb) o.min_heap_kb = k;
}

// The main loop's tick.
inline void on_loop(Log &log, uint32_t now_ms) {
  if (in_outage(log)) log.open.last_loop_ms = now_ms;
}

// What the recovery should do now: restart Wi-Fi after a run of handshake failures or a minute
// offline; restart the board a minute after the Wi-Fi restart was asked for (done or not: a stuck
// main loop never does it).
inline Action decide(const Log &log, uint32_t now_ms) {
  if (!in_outage(log))
    return log.connected && log.armed && now_ms - log.last_reply_ms >= SILENT_AFTER_MS ? Action::RESTART_SILENT
                                                                                       : Action::NONE;
  const Outage &o = log.open;
  if (o.recovery == Recovery::NONE &&
      (o.handshake_streak >= HANDSHAKE_STREAK || now_ms - o.start_ms >= WIFI_AFTER_MS))
    return Action::RESTART_WIFI;
  if (o.recovery != Recovery::NONE && !o.own_restart && now_ms - o.wifi_restart_ms >= BOARD_AFTER_MS)
    return Action::RESTART_BOARD;
  return Action::NONE;
}

inline void mark_wifi_asked(Log &log, uint32_t now_ms) {
  if (!in_outage(log)) return;
  log.open.recovery = Recovery::WIFI_ASKED;
  log.open.wifi_restart_ms = now_ms;
}

// The main loop restarted Wi-Fi as asked.
inline void mark_wifi_done(Log &log) {
  if (in_outage(log) && log.open.recovery == Recovery::WIFI_ASKED) log.open.recovery = Recovery::WIFI_DONE;
}

// Connected but the gateway silent: an outage of its own, ended by the board's restart.
inline void mark_silent_restart(Log &log, uint32_t now_ms) {
  if (in_outage(log) || !log.connected) return;
  Outage &o = log.open;
  std::memset(&o, 0, sizeof(o));
  o.silent = 1;
  o.silent_ms = log.last_reply_ms;
  o.start_ms = log.last_reply_ms;
  o.last_alive_ms = now_ms;
  o.last_loop_ms = now_ms;
  o.rssi_before = log.rssi;
  o.own_restart = 1;
}

inline void mark_board_restart(Log &log, uint32_t now_ms) {
  if (!in_outage(log)) return;
  log.open.own_restart = 1;
  log.open.last_alive_ms = now_ms;
}

// An address again: the outage is over. Returns true when one was open.
inline bool on_got_ip(Log &log, uint32_t now_ms) {
  log.connected = 1;
  log.armed = 0;
  log.last_reply_ms = now_ms;
  if (!in_outage(log)) return false;
  log.open.end_ms = now_ms;
  log.open.last_alive_ms = now_ms;
  log.open.last_loop_ms = now_ms;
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

#define WIFI_OUTAGE_APPEND(...)                                    \
  do {                                                             \
    if (n >= 0 && (size_t) n < size) n += std::snprintf(out + n, size - n, __VA_ARGS__); \
  } while (0)

// One line for Home Assistant (a state holds 255 characters), e.g.
// "not assoc (7) at 2784 s, -46 dBm; then 4-way handshake timeout (15) x5; scans 6 (0 empty);
//  Wi-Fi restart at 2809 s; back after 31 s; heap 61 kB".
inline void format(const Outage &o, char *out, size_t size) {
  if (!o.disconnects && !o.silent) {
    std::snprintf(out, size, "%s", o.reset == Reset::BROWNOUT ? "none since a brownout" : "none since power-on");
    return;
  }
  int n = 0;
  if (o.silent) {
    WIFI_OUTAGE_APPEND("silent at %u s", (unsigned) (o.silent_ms / 1000));
    if (o.rssi_before) WIFI_OUTAGE_APPEND(", %d dBm", o.rssi_before);
    if (o.disconnects)
      WIFI_OUTAGE_APPEND("; %s (%u) at %u s", reason_name(o.first_reason), o.first_reason, (unsigned) (o.start_ms / 1000));
  } else {
    WIFI_OUTAGE_APPEND("%s (%u) at %u s", reason_name(o.first_reason), o.first_reason, (unsigned) (o.start_ms / 1000));
    if (o.rssi_before) WIFI_OUTAGE_APPEND(", %d dBm", o.rssi_before);
  }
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
  // the three most counted, so the end (how it ended, a stuck loop, the heap) always fits
  bool then = false;
  int shown = 0;
  for (const auto &r : sorted) {
    if (!r.count || shown == 3) continue;
    const unsigned c = r.reason == o.first_reason ? r.count - 1 : r.count;
    if (!c) continue;
    WIFI_OUTAGE_APPEND("%s%s (%u) x%u", then ? ", " : "; then ", reason_name(r.reason), r.reason, c);
    then = true;
    shown++;
  }
  if (o.disconnects) WIFI_OUTAGE_APPEND("; scans %u (%u empty)", o.scans, o.scans_empty);
  if (o.recovery != Recovery::NONE)
    WIFI_OUTAGE_APPEND("; Wi-Fi restart %sat %u s", o.recovery == Recovery::WIFI_ASKED ? "asked " : "",
                       (unsigned) (o.wifi_restart_ms / 1000));
  const uint32_t from = o.silent ? o.silent_ms : o.start_ms;
  const unsigned lasted = (unsigned) (((o.ended == 1 ? o.end_ms : o.last_alive_ms) - from) / 1000);
  if (o.ended == 1)
    WIFI_OUTAGE_APPEND("; back after %u s", lasted);
  else if (o.ended == 2 && o.own_restart)
    WIFI_OUTAGE_APPEND("; own restart after %u s", lasted);
  else if (o.ended == 2)
    WIFI_OUTAGE_APPEND("; %s after %u s", reset_name(o.reset), lasted);
  else
    WIFI_OUTAGE_APPEND("; ongoing %u s", lasted);
  // the main loop stopped ticking well before the watch task did
  if (o.ended != 1 && o.last_alive_ms > o.last_loop_ms + 5000)
    WIFI_OUTAGE_APPEND("; loop stuck at %u s", (unsigned) ((o.last_loop_ms - o.start_ms) / 1000));
  if (o.min_heap_kb) WIFI_OUTAGE_APPEND("; heap %u kB", o.min_heap_kb);
}

#undef WIFI_OUTAGE_APPEND

}  // namespace wifi_outage
