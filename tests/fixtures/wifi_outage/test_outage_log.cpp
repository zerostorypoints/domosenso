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

// a tick of both the watch task and the main loop
static void tick(Log &log, uint32_t now, uint32_t heap = 80 * 1024) {
  on_watch(log, now, heap);
  on_loop(log, now);
}

int main() {
  Log log;
  std::memset(&log, 0xA5, sizeof(log));  // RTC memory after power-on: random
  on_boot(log, Reset::POWER_ON);
  check(log.magic == MAGIC && log.boots == 1 && !in_outage(log), "power-on starts over");
  check(text(log.last) == "none since power-on", "nothing yet", text(log.last));
  check(decide(log, 100000) == Action::NONE, "nothing to do while connected");

  // the first record's outage: kicked (7), then handshake failures; Wi-Fi restarts after five in a row
  on_rssi(log, -46);
  on_disconnect(log, 2784000, 7);
  tick(log, 2785000);
  check(decide(log, 2785000) == Action::NONE, "a kick alone waits");
  for (int i = 0; i < 4; i++) on_disconnect(log, 2789000 + i * 5000, 15);
  check(decide(log, 2805000) == Action::NONE, "four handshake failures wait");
  on_scan_done(log, 2);
  on_disconnect(log, 2809000, 204);
  check(log.open.handshake_streak == 5, "15 and 204 both count");
  check(decide(log, 2809000) == Action::RESTART_WIFI, "five in a row restart Wi-Fi");
  mark_wifi_asked(log, 2809000);
  check(decide(log, 2810000) == Action::NONE, "asked once");
  mark_wifi_done(log);
  check(log.open.recovery == Recovery::WIFI_DONE, "the loop did it");
  tick(log, 2830000, 61 * 1024);
  on_got_ip(log, 2840000);
  check(log.last.ended == 1 && !in_outage(log), "back after the Wi-Fi restart");
  check(text(log.last) == "not assoc (7) at 2784 s, -46 dBm; then 4-way handshake timeout (15) x4, handshake timeout (204) x1; "
                          "scans 1 (0 empty); Wi-Fi restart at 2809 s; back after 56 s; heap 61 kB",
        "Wi-Fi restart text", text(log.last));

  // a streak broken by another reason does not count
  on_disconnect(log, 3000000, 15);
  on_disconnect(log, 3001000, 15);
  on_disconnect(log, 3002000, 2);
  on_disconnect(log, 3003000, 15);
  check(log.open.handshake_streak == 1, "streak broken");
  check(decide(log, 3010000) == Action::NONE, "broken streak waits");
  // a minute offline restarts Wi-Fi whatever the reasons
  check(decide(log, 3059999) == Action::NONE, "not before a minute");
  check(decide(log, 3060000) == Action::RESTART_WIFI, "a minute offline");
  mark_wifi_asked(log, 3060000);
  // the main loop is stuck: the Wi-Fi restart never happens, the watch task restarts the board
  on_loop(log, 3070000);
  for (uint32_t t = 3071000; t <= 3120000; t += 1000) on_watch(log, t, 50 * 1024);
  check(decide(log, 3119999) == Action::NONE, "not before a minute after the Wi-Fi restart");
  check(decide(log, 3120000) == Action::RESTART_BOARD, "a minute later the board");
  mark_board_restart(log, 3120000);
  check(decide(log, 3121000) == Action::NONE, "the board restart is asked once");
  Log kept = log;  // what RTC memory keeps over esp_restart
  on_boot(kept, Reset::SOFTWARE);
  check(kept.boots == 2 && kept.restarts_offline == 1 && kept.last.ended == 2, "restart ends the outage");
  check(!in_outage(kept) && decide(kept, 3200000) == Action::NONE, "nothing open after the restart");
  const std::string t = text(kept.last);
  check(t == "4-way handshake timeout (15) at 3000 s, -46 dBm; then 4-way handshake timeout (15) x2, auth expired (2) x1; "
             "scans 0 (0 empty); Wi-Fi restart asked at 3060 s; own restart after 120 s; loop stuck at 70 s; heap 50 kB",
        "board restart text with a stuck loop", t);
  check(t.size() < 255, "fits a state", std::to_string(t.size()));

  // reboot_timeout (no own restart) and a watchdog are told apart; a brownout starts over and says so
  Log wd = kept;
  on_disconnect(wd, 10000, 200);
  tick(wd, 20000);
  on_boot(wd, Reset::WATCHDOG);
  check(wd.last.reset == Reset::WATCHDOG && text(wd.last).find("watchdog after 10 s") != std::string::npos, "watchdog",
        text(wd.last));
  on_boot(wd, Reset::BROWNOUT);
  check(wd.restarts_offline == 0 && text(wd.last) == "none since a brownout", "brownout", text(wd.last));

  // many reasons: six slots, the rest dropped, the text still fits with every part
  Log m;
  clear(m);
  on_boot(m, Reset::POWER_ON);
  on_rssi(m, -90);
  for (int r = 1; r <= 12; r++) on_disconnect(m, 1000000 + r, (uint8_t) (200 + r));
  check(m.open.reasons[5].count == 1 && m.open.disconnects == 12, "six reason slots");
  for (int i = 0; i < 60000; i++) on_scan_done(m, 0);
  mark_wifi_asked(m, 4000000000u);
  on_watch(m, 4000000000u, 1024 * 1024);
  mark_board_restart(m, 4000000000u);
  on_boot(m, Reset::SOFTWARE);
  check(text(m.last).size() < 255 && text(m.last).find("heap 1024 kB") != std::string::npos, "the longest text fits", std::to_string(text(m.last).size()));
  // silence: connected, the gateway answered once, then no reply for 40 s restarts the board
  Log q;
  clear(q);
  on_boot(q, Reset::POWER_ON);
  on_rssi(q, -50);
  on_got_ip(q, 5000);
  check(decide(q, 100000) == Action::NONE, "no restart before a first reply (gateway may ignore pings)");
  on_ping(q, 10000, true);
  on_ping(q, 20000, true);
  on_ping(q, 30000, false);
  check(decide(q, 59999) == Action::NONE, "silent under 40 s waits");
  check(decide(q, 60000) == Action::RESTART_SILENT, "silent 40 s restarts");
  mark_silent_restart(q, 60000);
  check(in_outage(q), "silence is an outage");
  Log qk = q;
  on_boot(qk, Reset::SOFTWARE);
  check(qk.restarts_offline == 1 && !qk.connected && decide(qk, 200000) == Action::NONE, "after the restart: not armed");
  check(text(qk.last) == "silent at 20 s, -50 dBm; own restart after 40 s", "silent restart text", text(qk.last));
  on_got_ip(qk, 3000);
  check(!qk.armed && decide(qk, 90000) == Action::NONE, "address alone does not arm");
  // a kick during the silence (the pre-WFO4 records): the outage says it began silent
  Log k;
  clear(k);
  on_boot(k, Reset::POWER_ON);
  on_rssi(k, -56);
  on_got_ip(k, 1000);
  on_ping(k, 900000, true);
  on_disconnect(k, 1510000, 7);
  check(k.open.silent == 1 && k.open.silent_ms == 900000, "kick after silence");
  check(!k.connected && decide(k, 1511000) == Action::NONE, "the outage path takes over");
  on_disconnect(k, 1515000, 15);
  on_got_ip(k, 1530000);
  check(text(k.last) == "silent at 900 s, -56 dBm; not assoc (7) at 1510 s; then 4-way handshake timeout (15) x1; scans 0 (0 empty); back after 630 s",
        "silent then kicked text", text(k.last));
  // a kick with recent replies is not silent
  on_ping(k, 1540000, true);
  on_disconnect(k, 1545000, 7);
  check(k.open.silent == 0, "recent reply: not silent");
  // pings while disconnected count for nothing
  on_ping(k, 1550000, true);
  check(k.last_reply_ms == 1540000, "pings ignored offline");
  return failures ? 1 : 0;
}
