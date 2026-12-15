// Host test for outage_log.h; prints "ok <name>" or "FAIL <name>: ..." per check.
#include "outage_log.h"

#include <cstdio>
#include <cstring>
#include <string>

using namespace wifi_outage;

static int failures = 0;
static void check(bool cond, const char *name, const std::string &detail = "") {
  if (cond) {
    std::printf("ok %s\n", name);
  } else {
    std::printf("FAIL %s: %s\n", name, detail.c_str());
    failures++;
  }
}

static std::string text(const Outage &o) {
  char buf[256];
  format(o, buf, sizeof(buf));
  return buf;
}

int main() {
  Log log;
  std::memset(&log, 0xA5, sizeof(log));  // RTC memory after power-on: random
  on_boot(log, Reset::POWER_ON);
  check(log.magic == MAGIC && log.boots == 1 && !in_outage(log), "power-on starts over");
  check(text(log.last) == "none since power-on", "nothing yet", text(log.last));

  // connected, then the access point is lost and never found again until reboot_timeout restarts
  on_rssi(log, -33);
  on_disconnect(log, 1020000, 200);
  for (int i = 0; i < 41; i++) {
    on_scan_done(log, 0);
    on_disconnect(log, 1021000 + i * 20000, 201);
  }
  on_rssi(log, -90);  // not while offline: the signal before stays
  on_alive(log, 1925000);
  check(in_outage(log) && log.open.disconnects == 42, "outage counts disconnects");
  Log kept = log;  // what RTC memory keeps over esp_restart
  on_boot(kept, Reset::SOFTWARE);
  check(kept.boots == 2 && kept.restarts_offline == 1 && kept.last.ended == 2, "restart ends the outage");
  check(!in_outage(kept), "no outage open after the restart");
  const std::string t = text(kept.last);
  check(t == "beacon timeout (200) at 1020 s, -33 dBm; then no AP found (201) x41; scans 41 (41 empty); "
             "software restart after 905 s",
        "restart text", t);
  check(t.size() < 255, "fits a state");

  // a short outage that ends on its own
  on_rssi(kept, -40);
  on_disconnect(kept, 5000, 8);
  on_scan_done(kept, 3);
  on_got_ip(kept, 9000);
  check(kept.last.ended == 1 && kept.restarts_offline == 1 && kept.total_disconnects == 43, "reconnect ends it");
  check(text(kept.last) == "assoc leave (8) at 5 s, -40 dBm; scans 1 (0 empty); back after 4 s", "reconnect text",
        text(kept.last));
  check(!on_got_ip(kept, 10000), "an address without an outage is nothing");

  // many reasons: six slots, the rest dropped, the text still fits
  for (int r = 1; r <= 12; r++) on_disconnect(kept, 20000, (uint8_t) r);
  on_disconnect(kept, 20000, 0);  // reason 0 is a reason, not an empty slot
  check(kept.open.reasons[5].count == 1 && kept.open.disconnects == 13, "six reason slots");
  kept.open.ended = 0;
  check(text(kept.open).size() < 255, "many reasons fit", std::to_string(text(kept.open).size()));

  // a watchdog during an outage is told apart; a brownout starts over and says so
  Log wd = kept;
  on_boot(wd, Reset::WATCHDOG);
  check(wd.last.reset == Reset::WATCHDOG && text(wd.last).find("watchdog after") != std::string::npos, "watchdog",
        text(wd.last));
  on_boot(wd, Reset::BROWNOUT);
  check(wd.restarts_offline == 0 && text(wd.last) == "none since a brownout", "brownout", text(wd.last));
  return failures ? 1 : 0;
}
