#pragma once

#include <atomic>
#include <cstdint>
#include <map>
#include <memory>
#include <string>
#include <vector>

#include <lvgl.h>

#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

namespace esphome::bar_ui {

// The System page's component drawing (SPEC-063, "Component drawings"): an SVG from the HiFiSync
// catalog, public and the same for every home, at the URL the model names per component
// (`drawing`). A task of its own fetches it (HTTP or HTTPS, at most MAX_SVG bytes) and draws it
// with LVGL's ThorVG into one of two ARGB8888 buffers in PSRAM; loop() in the LVGL thread swaps
// the finished buffer into the image. Each fetched SVG is kept for the life of the model; a URL
// that could not be fetched or drawn is remembered as failed, and its page stays text only.
class DrawingView {
 public:
  static constexpr int X = 470;  // the room box of the right half (room.h): x, y, w, h
  static constexpr int Y = 12;
  static constexpr int W = 470;
  static constexpr int H = 400;
  static constexpr size_t MAX_SVG = 64 * 1024;

  void build(lv_obj_t *parent);
  // The model's drawing URLs: fetched SVGs and failures of URLs it no longer names are dropped.
  void set_urls(const std::vector<std::string> &urls);
  // The drawing the page shows ("" none). False when the URL is not usable or failed: the page
  // lays out without a drawing.
  bool want(const std::string &url);
  // In the LVGL thread: shows a finished drawing. True when the wanted drawing failed since the
  // last call (the page lays out again, text only).
  bool loop();

 protected:
  enum class State : uint8_t { FETCHED, FAILED };
  struct Entry {
    State state{State::FAILED};
    std::shared_ptr<char> svg;  // NUL-terminated, in PSRAM
    size_t size{0};
  };

  static void task_(void *arg);
  void run_();
  bool fetch_(const std::string &url, Entry &out);
  bool draw_(const Entry &entry, uint32_t *buf);

  lv_obj_t *img_{nullptr};
  uint32_t *bufs_[2]{};
  lv_image_dsc_t dscs_[2]{};
  int back_{0};
  SemaphoreHandle_t lock_{nullptr};
  // Under lock_: what the page wants, the cache, the drawn buffer and its URL.
  std::string want_, shown_;
  std::map<std::string, Entry> cache_;
  int ready_{-1};
  std::string ready_url_;
  bool failed_news_{false};
  TaskHandle_t task_handle_{nullptr};
};

// drawing-url-begin
// A drawing URL the bar fetches: http or https, a host, no spaces, not longer than 512.
inline bool drawing_url_usable(const std::string &url) {
  if (url.size() > 512 || url.find_first_of(" \t\r\n") != std::string::npos)
    return false;
  size_t host = 0;
  if (url.rfind("https://", 0) == 0)
    host = 8;
  else if (url.rfind("http://", 0) == 0)
    host = 7;
  else
    return false;
  return url.size() > host && url[host] != '/';
}
// drawing-url-end

}  // namespace esphome::bar_ui
