#include "now_playing.h"

#include <algorithm>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sys/time.h>

#include "esphome/core/hal.h"
#include "esphome/core/log.h"

#include "palette.h"
#include "rotation.h"

namespace esphome::bar_ui {

static const char *const TAG = "bar.now_playing";

// The layout at 960x480, from now-playing-card.js's sizes (shares of the card's height, 480 px):
// padding 4 cqh / 2.5 cqw (19 / 24 px), the cover the full height less the padding, the title
// 21 cqh (100 px) shrinking to 40 % to fit one line, the artist 13 cqh, the album 8 cqh, the
// times 6.5 cqh, the volume row 8 cqh, the meta line 5.8 cqh. Rows are placed from the top; the
// gap between the album and the progress is where the card draws its (decorative) wave.
static constexpr int PAD = 24;
static constexpr int COVER_X = PAD, COVER_Y = PAD;
static constexpr int COVER_RADIUS = 14;  // 3 cqh
static constexpr int TEXT_X = COVER_X + COVER + PAD;  // 480
static constexpr int TEXT_W = HALF_W - PAD - TEXT_X;  // 456
static constexpr int TITLE_Y = 14;
static constexpr int ARTIST_Y = 136;
static constexpr int ALBUM_Y = 212;
static constexpr int BAR_Y = 318;
static constexpr int BAR_H = 14;  // 3 cqh
static constexpr int TIMES_Y = 338;
static constexpr int VOL_Y = 378;  // the row's top (the album font's line)
static constexpr int VOL_ICON_W = 56;
static constexpr int VOL_PCT_W = 110;
static constexpr int VOL_RAIL_H = 10;  // 2.2 cqh
static constexpr int META_Y = 428;

// The MDI glyphs the half draws (the fonts' `extras` in ui.yaml carry exactly these).
static const char *const GLYPH_MUSIC = "\U000F075A";
static const char *const GLYPH_VOLUME = "\U000F057E";

// --- parsing ------------------------------------------------------------------------------------

static std::string str_of(JsonVariantConst v) {
  const char *s = v.as<const char *>();
  return s != nullptr ? std::string(s) : std::string();
}

static float float_of(JsonVariantConst v) {
  if (!v.is<float>())
    return NAN;
  const float f = v.as<float>();
  return std::isfinite(f) ? f : NAN;
}

void parse_player(JsonObjectConst p, PlayerValues &out) {
  out = PlayerValues{};
  if (p.isNull())
    return;
  out.known = true;
  out.state = str_of(p["state"]);
  out.title = str_of(p["title"]);
  out.artist = str_of(p["artist"]);
  out.album = str_of(p["album"]);
  out.service = str_of(p["service"]);
  out.cover = str_of(p["cover"]);
  out.quality = str_of(p["quality"]);
  out.source = str_of(p["source"]);
  for (JsonObjectConst d : p["details"].as<JsonArrayConst>()) {
    const std::string value = str_of(d["value"]);
    if (!value.empty() && str_of(d["state"]) != "unavailable")
      out.details.push_back(value);
  }
  out.position = float_of(p["position"]);
  out.duration = float_of(p["duration"]);
  if (!(out.duration > 0))
    out.duration = NAN;  // a duration of 0 is none (a stream)
  const char *updated = p["updated"].as<const char *>();
  out.updated_ms = updated != nullptr ? parse_iso_ms(updated) : -1;
  const float volume = float_of(p["volume"]);
  out.volume = std::isnan(volume) ? -1 : std::max(0, std::min(100, (int) lroundf(volume)));
  out.received_ms = millis();
}

// Days since 1970-01-01 of a proleptic Gregorian date (Howard Hinnant's days_from_civil).
static int64_t days_from_civil(int64_t y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int64_t era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned) (y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (int64_t) doe - 719468;
}

static bool digits(const char *&s, int count, int &out) {
  out = 0;
  for (int i = 0; i < count; i++, s++) {
    if (!isdigit((unsigned char) *s))
      return false;
    out = out * 10 + (*s - '0');
  }
  return true;
}

int64_t parse_iso_ms(const char *s) {
  int year, month, day, hour, minute, second;
  if (!digits(s, 4, year) || *s++ != '-' || !digits(s, 2, month) || *s++ != '-' || !digits(s, 2, day))
    return -1;
  if (*s != 'T' && *s != ' ')
    return -1;
  s++;
  if (!digits(s, 2, hour) || *s++ != ':' || !digits(s, 2, minute) || *s++ != ':' || !digits(s, 2, second))
    return -1;
  int ms = 0;
  if (*s == '.') {
    s++;
    int scale = 100;
    while (isdigit((unsigned char) *s)) {
      ms += (*s - '0') * scale;
      scale /= 10;
      s++;
    }
  }
  int offset_min = 0;
  if (*s == '+' || *s == '-') {
    const int sign = *s == '-' ? -1 : 1;
    s++;
    int oh, om = 0;
    if (!digits(s, 2, oh))
      return -1;
    if (*s == ':')
      s++;
    if (isdigit((unsigned char) *s) && !digits(s, 2, om))
      return -1;
    offset_min = sign * (oh * 60 + om);
  } else if (*s == 'Z') {
    s++;
  } else if (*s != '\0') {
    return -1;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60)
    return -1;
  const int64_t days = days_from_civil(year, (unsigned) month, (unsigned) day);
  const int64_t secs = days * 86400 + hour * 3600 + minute * 60 + second - (int64_t) offset_min * 60;
  return secs * 1000 + ms;
}

std::string format_time(int seconds) {
  char buf[16];
  seconds = std::max(0, seconds);
  if (seconds >= 3600)
    snprintf(buf, sizeof(buf), "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60);
  else
    snprintf(buf, sizeof(buf), "%d:%02d", seconds / 60, seconds % 60);
  return buf;
}

static std::string lower(const std::string &s) {
  std::string out = s;
  std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) { return (char) tolower(c); });
  return out;
}

// now-playing-card.js SERVICE_ICONS, in its order: the first name part found wins; anything else
// with a name is an RCA input.
struct ServiceIcon {
  const char *parts;  // '|'-separated, lower case
  const char *glyph;  // UTF-8; nullptr: Qobuz (no MDI icon)
};
static const ServiceIcon SERVICE_ICONS[] = {
    {"spotify", "\U000F04C7"},                     // mdi:spotify
    {"soundcloud", "\U000F04C0"},                  // mdi:soundcloud
    {"qobuz", nullptr},                            // the card's inline monogram
    {"tidal", "\U000F078D"},                       // mdi:waves
    {"airplay", "\U000F0035"},                     // mdi:apple
    {"cast|chromecast", "\U000F101E"},             // mdi:cast-audio
    {"turntable|phono|gramofon", "\U000F099A"},    // mdi:record-player
    {"optical|toslink", "\U000F12B8"},             // mdi:toslink
    {"coax|bnc|spdif", "\U000F186B"},              // mdi:audio-input-rca
    {"xlr|balanced", "\U000F186D"},                // mdi:audio-input-xlr
    {"usb", "\U000F0553"},                         // mdi:usb
    {"network|lan|upnp|dlna|roon", "\U000F0317"},  // mdi:lan
    {"bluetooth", "\U000F00B0"},                   // mdi:bluetooth-audio
    {"tv|hdmi|arc", "\U000F0502"},                 // mdi:television
    {"analog", "\U000F186C"},                      // mdi:audio-input-stereo-minijack
};
static const char *const GLYPH_RCA = "\U000F186B";

const char *service_icon(const std::string &name, bool &qobuz) {
  qobuz = false;
  if (name.empty())
    return "";
  const std::string n = lower(name);
  for (const auto &icon : SERVICE_ICONS) {
    const char *p = icon.parts;
    while (*p) {
      const char *end = strchr(p, '|');
      const size_t len = end ? (size_t) (end - p) : strlen(p);
      if (n.find(std::string(p, len)) != std::string::npos) {
        if (icon.glyph == nullptr) {
          qobuz = true;
          return "";
        }
        return icon.glyph;
      }
      p += len + (end ? 1 : 0);
    }
  }
  return GLYPH_RCA;
}

// The card's detail value: a number rounded to one decimal ("96.0 kHz" -> "96 kHz"), else as sent.
std::string detail_text(const std::string &value) {
  char *end = nullptr;
  const float n = strtof(value.c_str(), &end);
  if (end == value.c_str() || !std::isfinite(n))
    return value;
  char buf[24];
  const float r = roundf(n * 10.0f) / 10.0f;
  if (r == floorf(r))
    snprintf(buf, sizeof(buf), "%.0f", r);
  else
    snprintf(buf, sizeof(buf), "%.1f", r);
  return std::string(buf) + end;
}

// The quality words of now-playing-card (card.now_playing.quality.*, the same in en, de and pl); a
// model string quality_<state> wins, an unknown state shows as sent.
std::string quality_text(const std::string &q, const std::map<std::string, std::string> &strings) {
  auto it = strings.find("quality_" + q);
  if (it != strings.end())
    return it->second;
  if (q == "hi_res")
    return "Hi-Res";
  if (q == "lossless")
    return "Lossless";
  if (q == "lossy")
    return "Lossy";
  return q;
}

static std::string state_word(const std::string &state, const std::map<std::string, std::string> &strings) {
  const char *key = state == "playing"                                            ? "playing"
                    : state == "paused"                                           ? "paused"
                    : state == "unavailable" || state == "unknown" || state.empty() ? "unavailable"
                                                                                  : "idle";
  auto it = strings.find(key);
  if (it != strings.end())
    return it->second;
  static const std::map<std::string, std::string> FALLBACK = {
      {"playing", "Playing"}, {"paused", "Paused"}, {"unavailable", "Unavailable"}, {"idle", "Idle"}};
  return FALLBACK.at(key);
}

// A URL without its query: what the log shows. entity_picture's query carries the media proxy's
// access token, which stays out of the log.
static std::string without_query(const std::string &url) { return url.substr(0, url.find('?')); }

// cover-key-begin
// What decides a new download: the URL without its `token` parameter. HA's entity_picture is
// /api/media_player_proxy/<entity>?token=…&cache=<image_hash>; the token rotates without the
// picture changing, `cache` changes with every track. Every other parameter stays, in its order.
static std::string cover_key(const std::string &url) {
  const size_t q = url.find('?');
  if (q == std::string::npos)
    return url;
  std::string key = url.substr(0, q);
  char sep = '?';
  size_t start = q + 1;
  while (start <= url.size()) {
    size_t end = url.find('&', start);
    if (end == std::string::npos)
      end = url.size();
    const std::string param = url.substr(start, end - start);
    const std::string name = param.substr(0, param.find('='));
    if (!param.empty() && name != "token") {
      key += sep;
      key += param;
      sep = '&';
    }
    start = end + 1;
  }
  return key;
}
// cover-key-end

// A cover that failed is fetched again after this long, doubling up to COVER_RETRY_MAX_MS.
static constexpr uint32_t COVER_RETRY_MS = 30000;
static constexpr uint32_t COVER_RETRY_MAX_MS = 300000;

// --- widgets ------------------------------------------------------------------------------------

static void set_text(lv_obj_t *label, const std::string &text) {
  const char *now = lv_label_get_text(label);
  if (now == nullptr || strcmp(now, text.c_str()) != 0)
    lv_label_set_text(label, text.c_str());
}

static void set_visible(lv_obj_t *obj, bool visible) { lv_obj_set_hidden(obj, !visible); }

static int text_width(const lv_font_t *font, const char *text) {
  lv_point_t size;
  lv_text_get_size(&size, text, font, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  return size.x;
}

// A one-line label at (x, y) of width w (ellipsised), text aligned as `align`.
static lv_obj_t *make_label(lv_obj_t *parent, const lv_font_t *font, uint32_t color, int x, int y, int w,
                            lv_text_align_t align) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, font, 0);
  lv_obj_set_style_text_color(l, lv_color_hex(color), 0);
  lv_obj_set_style_text_align(l, align, 0);
  lv_obj_set_pos(l, x, y);
  // DOTS only cuts a label of fixed height, else it wraps and grows.
  lv_obj_set_size(l, w, lv_font_get_line_height(font));
  lv_label_set_long_mode(l, LV_LABEL_LONG_MODE_DOTS);
  lv_label_set_text(l, "");
  lv_obj_set_clickable(l, false);
  return l;
}

static lv_obj_t *make_box(lv_obj_t *parent, uint32_t color, int x, int y, int w, int h, int radius) {
  lv_obj_t *o = lv_obj_create(parent);
  lv_obj_remove_style_all(o);
  lv_obj_set_pos(o, x, y);
  lv_obj_set_size(o, w, h);
  lv_obj_set_style_radius(o, radius, 0);
  lv_obj_set_style_bg_color(o, lv_color_hex(color), 0);
  lv_obj_set_style_bg_opa(o, LV_OPA_COVER, 0);
  lv_obj_set_clickable(o, false);
  lv_obj_set_scrollable(o, false);
  return o;
}

void NowPlaying::build(lv_obj_t *parent, const NowPlayingFonts &fonts) {
  this->fonts_ = fonts;
  this->root_ = parent;

  // The cover: a rounded box (the card's radius) clipping the image; the placeholder glyph shows
  // while there is no cover (a radio, line input, a cover that failed to load).
  this->cover_box_ = make_box(parent, C_CHIP, COVER_X, COVER_Y, COVER, COVER, COVER_RADIUS);
  lv_obj_set_style_clip_corner(this->cover_box_, true, 0);
  this->cover_glyph_ = lv_label_create(this->cover_box_);
  lv_obj_set_style_text_font(this->cover_glyph_, fonts.glyph, 0);
  lv_obj_set_style_text_color(this->cover_glyph_, lv_color_hex(C_GREY), 0);
  lv_label_set_text(this->cover_glyph_, GLYPH_MUSIC);
  lv_obj_center(this->cover_glyph_);
  this->cover_img_ = lv_image_create(this->cover_box_);
  lv_obj_set_size(this->cover_img_, COVER, COVER);
  lv_obj_center(this->cover_img_);
  lv_image_set_inner_align(this->cover_img_, LV_IMAGE_ALIGN_CENTER);
  lv_obj_set_clickable(this->cover_img_, false);
  set_visible(this->cover_img_, false);
  // "LAST PLAYED" in the cover's corner (the mockup bar-dimmed), on a shade for any cover.
  this->caption_ = lv_label_create(this->cover_box_);
  lv_obj_set_style_text_font(this->caption_, fonts.small, 0);
  lv_obj_set_style_text_color(this->caption_, lv_color_hex(C_TEXT), 0);
  lv_obj_set_style_text_letter_space(this->caption_, 2, 0);
  lv_obj_set_style_bg_color(this->caption_, lv_color_hex(C_BG), 0);
  lv_obj_set_style_bg_opa(this->caption_, LV_OPA_50, 0);
  lv_obj_set_style_radius(this->caption_, 6, 0);
  lv_obj_set_style_pad_hor(this->caption_, 10, 0);
  lv_obj_set_style_pad_ver(this->caption_, 4, 0);
  lv_obj_set_pos(this->caption_, 14, 12);
  lv_label_set_text(this->caption_, "");
  lv_obj_set_clickable(this->caption_, false);
  set_visible(this->caption_, false);

  // The title: placed per font so that every size ends on the same line (fit_title_).
  this->title_ = make_label(parent, fonts.title[0], C_TEXT, TEXT_X, TITLE_Y, TEXT_W, LV_TEXT_ALIGN_LEFT);
  this->artist_ = make_label(parent, fonts.artist, C_TEXT, TEXT_X, ARTIST_Y, TEXT_W, LV_TEXT_ALIGN_LEFT);
  this->album_ = make_label(parent, fonts.album, C_MUTED, TEXT_X, ALBUM_Y, TEXT_W, LV_TEXT_ALIGN_LEFT);

  // The progress: the rail and its fill in the accent, the time played left, the length right,
  // the player's state between them while it does not play.
  this->bar_ = make_box(parent, C_RAIL, TEXT_X, BAR_Y, TEXT_W, BAR_H, LV_RADIUS_CIRCLE);
  this->fill_ = make_box(this->bar_, C_MEDIA, 0, 0, 0, BAR_H, LV_RADIUS_CIRCLE);
  this->elapsed_ = make_label(parent, fonts.small, C_MUTED, TEXT_X, TIMES_Y, TEXT_W / 3, LV_TEXT_ALIGN_LEFT);
  this->total_ =
      make_label(parent, fonts.small, C_MUTED, TEXT_X + TEXT_W - TEXT_W / 3, TIMES_Y, TEXT_W / 3, LV_TEXT_ALIGN_RIGHT);
  this->state_ = make_label(parent, fonts.small, C_MUTED, TEXT_X + TEXT_W / 3, TIMES_Y, TEXT_W - 2 * (TEXT_W / 3),
                            LV_TEXT_ALIGN_CENTER);

  // The volume: the speaker, the rail with its fill, "32 %".
  this->vol_icon_ = make_label(parent, fonts.album, C_TEXT, TEXT_X, VOL_Y, VOL_ICON_W, LV_TEXT_ALIGN_LEFT);
  lv_label_set_text(this->vol_icon_, GLYPH_VOLUME);
  const int line = lv_font_get_line_height(fonts.album);
  const int rail_x = TEXT_X + VOL_ICON_W;
  const int rail_w = TEXT_W - VOL_ICON_W - VOL_PCT_W - 16;
  this->vol_rail_w_ = rail_w;
  this->vol_rail_ = make_box(parent, C_RAIL, rail_x, VOL_Y + (line - VOL_RAIL_H) / 2, rail_w, VOL_RAIL_H,
                             LV_RADIUS_CIRCLE);
  this->vol_fill_ = make_box(this->vol_rail_, C_MEDIA, 0, 0, 0, VOL_RAIL_H, LV_RADIUS_CIRCLE);
  this->vol_pct_ =
      make_label(parent, fonts.album, C_TEXT, TEXT_X + TEXT_W - VOL_PCT_W, VOL_Y, VOL_PCT_W, LV_TEXT_ALIGN_RIGHT);

  // The meta line, right-aligned as the card's: quality · source · details.
  this->meta_ = make_label(parent, fonts.small, C_MUTED, TEXT_X, META_Y, TEXT_W, LV_TEXT_ALIGN_RIGHT);

  PlayerValues none;
  this->show(none, {});
}

void NowPlaying::set_cover_image(online_image::OnlineImage *image) {
  this->image_ = image;
  image->add_on_finished_callback([this](bool cached) {
    if (this->cover_key_.empty())
      return;  // the cover went away while it downloaded
    this->cover_failed_ = false;
    this->cover_backoff_ms_ = COVER_RETRY_MS;
    ESP_LOGD(TAG, "cover %s", cached ? "unchanged" : "loaded");
    lv_image_set_src(this->cover_img_, this->image_->get_lv_image_dsc());
    this->show_cover_(true);
  });
  image->add_on_error_callback([this]() {
    ESP_LOGW(TAG, "cover %s failed to load: the placeholder shows, again in %u s",
             without_query(this->cover_key_).c_str(),
             (unsigned) (this->cover_backoff_ms_ / 1000));
    this->cover_failed_ = true;
    this->cover_failed_ms_ = millis();
    this->show_cover_(false);
  });
}

std::string NowPlaying::cover_url(const std::string &cover) const {
  if (cover.rfind("http://", 0) == 0 || cover.rfind("https://", 0) == 0)
    return cover;
  if (!cover.empty() && cover[0] == '/' && !this->base_url_.empty())
    return this->base_url_ + cover;
  return "";
}

void NowPlaying::show_cover_(bool image) {
  set_visible(this->cover_img_, image);
  set_visible(this->cover_glyph_, !image);
}

void NowPlaying::request_cover_(const std::string &url) {
  // The same picture under a new token is not fetched again; the newest URL is kept for a retry.
  const std::string key = cover_key(url);
  this->cover_url_ = url;
  if (key == this->cover_key_)
    return;
  this->cover_key_ = key;
  this->cover_failed_ = false;
  this->cover_backoff_ms_ = COVER_RETRY_MS;
  if (url.empty() || this->image_ == nullptr) {
    this->show_cover_(false);
    if (this->image_ != nullptr)
      this->image_->release();  // the next cover is fetched again; no stale picture comes back
    return;
  }
  // The previous cover stays until this one arrives (or fails: the placeholder).
  this->fetch_cover_();
}

void NowPlaying::fetch_cover_() {
  ESP_LOGD(TAG, "cover: fetching %s", without_query(this->cover_key_).c_str());
  this->image_->set_url(this->cover_url_);
  this->image_->update();
}

void NowPlaying::fit_title_(const std::string &text) {
  // now-playing-card's _fitTitle: the largest size whose line fits; the smallest ends in "…".
  size_t pick = TITLE_FONTS - 1;
  for (size_t i = 0; i < TITLE_FONTS; i++) {
    if (text_width(this->fonts_.title[i], text.c_str()) <= TEXT_W) {
      pick = i;
      break;
    }
  }
  const lv_font_t *font = this->fonts_.title[pick];
  const int top_line = lv_font_get_line_height(this->fonts_.title[0]);
  const int line = lv_font_get_line_height(font);
  lv_obj_set_style_text_font(this->title_, font, 0);
  lv_obj_set_size(this->title_, TEXT_W, line);
  lv_obj_set_pos(this->title_, TEXT_X, TITLE_Y + top_line - line);  // the same bottom for every size
  set_text(this->title_, text);
}

void NowPlaying::show(const PlayerValues &p, const std::map<std::string, std::string> &strings) {
  this->values_ = p;
  this->strings_ = strings;
  const bool playing = p.state == "playing";
  // Without a title (idle, off, unavailable): the state word in the title's place, muted. Values
  // come up to twice a second: the title is measured and restyled only when it changed.
  const bool muted = p.title.empty();
  const std::string title = muted ? (p.known ? state_word(p.state, strings) : "") : p.title;
  if (title != this->title_shown_ || muted != this->title_muted_) {
    this->title_shown_ = title;
    this->title_muted_ = muted;
    lv_obj_set_style_text_color(this->title_, lv_color_hex(muted ? C_MUTED : C_TEXT), 0);
    this->fit_title_(title);
  }
  set_text(this->artist_, p.artist);
  // The album and the service's icon (Qobuz: "Q", the card's monogram).
  bool qobuz = false;
  const char *icon = service_icon(p.service, qobuz);
  std::string album = p.album;
  const std::string mark = qobuz ? std::string("Q") : std::string(icon);
  if (!mark.empty())
    album = album.empty() ? mark : album + " · " + mark;
  set_text(this->album_, album);
  // The state between the times while a track is there and does not play.
  set_text(this->state_, !p.title.empty() && !playing && !p.recalled ? state_word(p.state, strings) : "");
  if (p.recalled) {
    auto it = strings.find("last_played");
    set_text(this->caption_, upper_utf8(it != strings.end() && !it->second.empty() ? it->second : "Last played"));
  }
  set_visible(this->caption_, p.recalled);
  this->render_volume_();
  this->render_meta_();
  const std::string url = this->cover_url(p.cover);
  if (url.empty() && !p.cover.empty() && p.cover != this->unreachable_cover_) {
    this->unreachable_cover_ = p.cover;  // logged once per cover
    ESP_LOGW(TAG, "cover %s: not http(s), or relative while the bar knows no Home Assistant URL",
             without_query(p.cover).c_str());
  }
  this->request_cover_(url);
  this->shown_second_ = -1;
  this->render_progress_();
}

// The volume; none: an empty rail without a number (the card). A gesture's local value wins
// while it is held.
void NowPlaying::render_volume_() {
  const bool local = this->volume_local_ >= 0 && (int32_t) (millis() - this->volume_local_until_) < 0;
  const int volume = local ? this->volume_local_ : this->values_.volume;
  if (volume == this->volume_shown_)
    return;
  this->volume_shown_ = volume;
  const int w = volume < 0 ? 0 : this->vol_rail_w_ * volume / 100;
  lv_obj_set_width(this->vol_fill_, w > 0 ? std::max(w, VOL_RAIL_H) : 0);  // round from the start
  set_text(this->vol_pct_, volume < 0 ? "" : std::to_string(volume) + " %");
}

void NowPlaying::preview_volume(int volume, uint32_t hold_ms) {
  this->volume_local_ = std::max(0, std::min(100, volume));
  this->volume_local_until_ = millis() + hold_ms;
  this->render_volume_();
}

void NowPlaying::render_meta_() {
  const PlayerValues &p = this->values_;
  std::vector<std::string> parts;
  if (!p.quality.empty())
    parts.push_back(quality_text(p.quality, this->strings_));
  // The source as its icon and name, unless it is the service on the album line already.
  if (!p.source.empty() && !(!p.service.empty() && lower(p.source) == lower(p.service))) {
    bool qobuz = false;
    const char *icon = service_icon(p.source, qobuz);
    parts.push_back(qobuz || *icon == '\0' ? p.source : std::string(icon) + " " + p.source);
  }
  std::string details;
  for (const auto &d : p.details)
    details += (details.empty() ? "" : " / ") + detail_text(d);
  if (!details.empty())
    parts.push_back(details);
  std::string meta;
  for (const auto &part : parts)
    meta += (meta.empty() ? "" : "  ·  ") + part;
  set_text(this->meta_, meta);
}

int64_t NowPlaying::now_ms_() const {
  if (this->clock_ == nullptr || !this->clock_->now().is_valid())
    return -1;
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  return (int64_t) tv.tv_sec * 1000 + tv.tv_usec / 1000;
}

void NowPlaying::render_progress_() {
  const PlayerValues &p = this->values_;
  const bool has = p.known && !std::isnan(p.duration);
  set_visible(this->bar_, has);
  set_visible(this->elapsed_, has);
  set_visible(this->total_, has);
  if (!has)
    return;
  float position = std::isnan(p.position) ? 0.0f : p.position;
  if (p.state == "playing") {
    // As the card: the position plus the time since `updated`, on the bar's clock (Home
    // Assistant's time); before the clock is set, the time since the values arrived.
    const int64_t now = this->now_ms_();
    if (now >= 0 && p.updated_ms >= 0)
      position += std::max<int64_t>(0, now - p.updated_ms) / 1000.0f;
    else
      position += (millis() - p.received_ms) / 1000.0f;
  }
  position = std::max(0.0f, std::min(p.duration, position));
  const int second = (int) position;
  if (second == this->shown_second_)
    return;
  this->shown_second_ = second;
  const int w = (int) (TEXT_W * position / p.duration);
  const int fill = w > 0 ? std::max(w, BAR_H) : 0;  // round from the start
  lv_obj_set_width(this->fill_, fill);
  set_text(this->elapsed_, format_time(second));
  set_text(this->total_, format_time((int) lroundf(p.duration)));
}

void NowPlaying::tick() {
  if (this->values_.state == "playing")
    this->render_progress_();
  if (this->volume_local_ >= 0 && (int32_t) (millis() - this->volume_local_until_) >= 0) {
    this->volume_local_ = -1;  // the hold ended: the values' volume again
    this->render_volume_();
  }
  // A cover that failed (HA restarting, a network hiccup) is asked for again after the backoff,
  // with the newest URL the values brought.
  if (this->cover_failed_ && this->image_ != nullptr && !this->cover_url_.empty() &&
      millis() - this->cover_failed_ms_ >= this->cover_backoff_ms_) {
    this->cover_failed_ = false;
    this->cover_backoff_ms_ = std::min(this->cover_backoff_ms_ * 2, COVER_RETRY_MAX_MS);
    this->fetch_cover_();
  }
}

}  // namespace esphome::bar_ui
