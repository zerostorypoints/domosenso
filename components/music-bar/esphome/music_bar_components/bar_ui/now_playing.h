#pragma once

#include <cmath>
#include <cstdint>
#include <map>
#include <string>
#include <vector>

#include <lvgl.h>

#include "esphome/components/json/json_util.h"
#include "esphome/components/online_image/online_image.h"
#include "esphome/components/time/real_time_clock.h"

namespace esphome::bar_ui {

// The left half of the bar: the Ramka's now-playing-card laid out at 960x480 (SPEC-063, "Left
// half"): the cover, the title fitted to one line, the artist, the album with the service's icon,
// the progress with its times (hidden without a duration), the volume with its percent, the meta
// line (quality, source, details).

static constexpr int HALF_W = 960;
static constexpr int HALF_H = 480;
static constexpr int COVER = 432;  // the cover's box (online_image resizes into it)
static constexpr size_t TITLE_FONTS = 4;  // largest first; the last one ends in "…"

// The values' `player` (domosenso_frame bar_model.build_values). Missing or null: empty / NAN /
// -1.
struct PlayerValues {
  bool known{false};
  std::string state;  // Home Assistant's state: playing, paused, idle, off, unavailable...
  std::string title, artist, album, service, cover, quality, source;
  std::vector<std::string> details;  // each reading's value with its unit ("24 bit")
  float position{NAN}, duration{NAN};  // seconds; NAN: none (a stream, line input)
  int64_t updated_ms{-1};  // `updated` (the moment of `position`) as Unix ms; -1: none or unreadable
  uint32_t received_ms{0};  // millis() when these values arrived
  int volume{-1};  // 0-100; -1: none
  // values.last_played in the player's place (nothing plays, no track): "Last played" over the
  // cover, no state word.
  bool recalled{false};
};

// Reads a `player` object; also the parts of `last_played` it carries (title, artist, album,
// cover).
void parse_player(JsonObjectConst player, PlayerValues &out);
// An ISO 8601 date and time with an offset (Python's isoformat: 2026-12-06T10:15:30.123456+00:00)
// as Unix ms; -1 when it does not parse.
int64_t parse_iso_ms(const char *text);
// "m:ss" or "h:mm:ss".
std::string format_time(int seconds);
// The card's meta and service glyphs: the MDI icon (UTF-8) for a service or input name, or ""
// for Qobuz (no MDI icon; the card draws a monogram, the bar a "Q").
const char *service_icon(const std::string &name, bool &qobuz);
// A detail's value as the card shows it ("96.0 kHz" -> "96 kHz").
std::string detail_text(const std::string &value);
// The quality word (hi_res -> Hi-Res; a model string quality_<state> wins).
std::string quality_text(const std::string &quality, const std::map<std::string, std::string> &strings);

struct NowPlayingFonts {
  const lv_font_t *title[TITLE_FONTS]{};
  const lv_font_t *artist{nullptr}, *album{nullptr}, *small{nullptr}, *glyph{nullptr};
};

class NowPlaying {
 public:
  // Builds the half inside `parent` (a 960x480 container at the frame's left).
  void build(lv_obj_t *parent, const NowPlayingFonts &fonts);
  // Draws these values; `strings` are the model's (state words), may be empty.
  void show(const PlayerValues &p, const std::map<std::string, std::string> &strings);
  // Moves the progress on, as of now (called from the loop; redraws only when a second passed).
  void tick();
  void set_clock(time::RealTimeClock *clock) { this->clock_ = clock; }
  void set_cover_image(online_image::OnlineImage *image);
  // Where an HA-relative cover (/api/media_player_proxy/...) is fetched from: "http://host:port".
  void set_base_url(const std::string &base) { this->base_url_ = base; }
  const std::string &base_url() const { return this->base_url_; }
  // The cover URL as the bar fetches it ("" for none).
  std::string cover_url(const std::string &cover) const;

  // For the touch layer: the volume bar's rail, the whole half.
  lv_obj_t *volume_rail() const { return this->vol_rail_; }
  lv_obj_t *volume_icon() const { return this->vol_icon_; }
  lv_obj_t *volume_pct() const { return this->vol_pct_; }
  // The volume drawn now (a local preview included); -1 none.
  int volume_now() const { return this->volume_shown_ < 0 ? -1 : this->volume_shown_; }
  // A volume gesture: draw `volume` at once and keep it over the values' volume for `hold_ms`
  // (the values confirm or correct it afterwards).
  void preview_volume(int volume, uint32_t hold_ms);
  lv_obj_t *root() const { return this->root_; }
  const PlayerValues &values() const { return this->values_; }

 protected:
  void fit_title_(const std::string &text);
  void render_progress_();
  void render_meta_();
  void render_volume_();
  void show_cover_(bool image);
  void request_cover_(const std::string &url);
  int64_t now_ms_() const;  // Unix ms from the bar's clock; -1 while it is not set

  NowPlayingFonts fonts_;
  PlayerValues values_;
  std::map<std::string, std::string> strings_;
  std::string base_url_;
  void fetch_cover_();
  std::string cover_url_;   // the newest URL of the cover ("" none), its token included
  std::string cover_key_;   // that URL without its token: what decides a new download
  bool cover_failed_{false};
  uint32_t cover_failed_ms_{0};
  uint32_t cover_backoff_ms_{30000};
  std::string unreachable_cover_;  // the last cover without a usable URL (logged once)
  int shown_second_{-1};      // the elapsed second drawn last
  std::string title_shown_;   // the title drawn last (or the state word in its place)
  bool title_muted_{false};
  int volume_shown_{-2};      // the volume drawn last (-1 none)
  int volume_local_{-1};      // a gesture's volume, drawn until volume_local_until_
  uint32_t volume_local_until_{0};
  int vol_rail_w_{0};
  time::RealTimeClock *clock_{nullptr};
  online_image::OnlineImage *image_{nullptr};

  lv_obj_t *root_{nullptr};
  lv_obj_t *cover_box_{nullptr}, *cover_img_{nullptr}, *cover_glyph_{nullptr};
  lv_obj_t *title_{nullptr}, *artist_{nullptr}, *album_{nullptr};
  lv_obj_t *bar_{nullptr}, *fill_{nullptr}, *elapsed_{nullptr}, *total_{nullptr};
  lv_obj_t *vol_icon_{nullptr}, *vol_rail_{nullptr}, *vol_fill_{nullptr}, *vol_pct_{nullptr};
  lv_obj_t *state_{nullptr}, *meta_{nullptr};
  lv_obj_t *caption_{nullptr};  // "LAST PLAYED" over the cover
};

}  // namespace esphome::bar_ui
