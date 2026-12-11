#include "drawing.h"

#include <algorithm>
#include <cstring>
#include <set>

#include "esp_crt_bundle.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_timer.h"
#include "esphome/core/log.h"
#include "freertos/task.h"
#include "src/libs/thorvg/thorvg.h"

namespace esphome::bar_ui {

static const char *const TAG = "bar_ui.drawing";

void DrawingView::build(lv_obj_t *parent) {
  for (auto &b : this->bufs_)
    b = (uint32_t *) heap_caps_calloc(W * H, 4, MALLOC_CAP_SPIRAM);
  if (!this->bufs_[0] || !this->bufs_[1]) {
    ESP_LOGE(TAG, "no PSRAM for the drawing's buffers: no drawings");
    return;
  }
  for (int i = 0; i < 2; i++) {
    lv_image_dsc_t &d = this->dscs_[i];
    d.header.magic = LV_IMAGE_HEADER_MAGIC;
    d.header.cf = LV_COLOR_FORMAT_ARGB8888;
    d.header.w = W;
    d.header.h = H;
    d.header.stride = W * 4;
    d.data_size = W * H * 4;
    d.data = (const uint8_t *) this->bufs_[i];
  }
  this->img_ = lv_image_create(parent);
  lv_obj_set_pos(this->img_, X, Y);
  lv_obj_set_size(this->img_, W, H);
  lv_obj_remove_flag(this->img_, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_flag(this->img_, LV_OBJ_FLAG_HIDDEN);
  this->lock_ = xSemaphoreCreateMutex();
  // ThorVG's parser recurses: 48 KB of stack, in PSRAM (measured with the probe of 2026-12-07).
  xTaskCreatePinnedToCoreWithCaps(task_, "bar_drawing", 48 * 1024, this, 2, &this->task_handle_, 1,
                                  MALLOC_CAP_SPIRAM);
}

void DrawingView::set_urls(const std::vector<std::string> &urls) {
  if (this->lock_ == nullptr)
    return;
  const std::set<std::string> named(urls.begin(), urls.end());
  xSemaphoreTake(this->lock_, portMAX_DELAY);
  for (auto it = this->cache_.begin(); it != this->cache_.end();)
    it = named.count(it->first) ? std::next(it) : this->cache_.erase(it);
  xSemaphoreGive(this->lock_);
}

bool DrawingView::want(const std::string &requested) {
  if (this->img_ == nullptr)
    return false;
  const std::string url = drawing_url_usable(requested) ? requested : std::string();
  xSemaphoreTake(this->lock_, portMAX_DELAY);
  auto it = this->cache_.find(url);
  const bool failed = it != this->cache_.end() && it->second.state == State::FAILED;
  const std::string next = failed ? std::string() : url;
  const bool changed = this->want_ != next;
  this->want_ = next;
  xSemaphoreGive(this->lock_);
  if (changed && next != this->shown_)
    lv_obj_add_flag(this->img_, LV_OBJ_FLAG_HIDDEN);  // the previous component's drawing goes now
  if (changed && !next.empty())
    xTaskNotifyGive(this->task_handle_);
  return !next.empty();
}

bool DrawingView::loop() {
  if (this->img_ == nullptr)
    return false;
  xSemaphoreTake(this->lock_, portMAX_DELAY);
  const std::string want = this->want_;
  const int ready = this->ready_;
  const std::string ready_url = this->ready_url_;
  const bool failed = this->failed_news_;
  this->failed_news_ = false;
  if (ready >= 0)
    this->ready_ = -1;
  xSemaphoreGive(this->lock_);
  if (want.empty()) {
    lv_obj_add_flag(this->img_, LV_OBJ_FLAG_HIDDEN);
    this->shown_.clear();
  } else if (ready >= 0 && ready_url == want) {
    // One descriptor per buffer: the source changes, so LVGL draws the new pixels without a flush.
    lv_image_set_src(this->img_, &this->dscs_[ready]);
    lv_obj_remove_flag(this->img_, LV_OBJ_FLAG_HIDDEN);
    lv_obj_invalidate(this->img_);
    this->shown_ = want;
    this->back_ = 1 - ready;
  } else if (want == this->shown_) {
    lv_obj_remove_flag(this->img_, LV_OBJ_FLAG_HIDDEN);
  }
  return failed;
}

void DrawingView::task_(void *arg) { ((DrawingView *) arg)->run_(); }

void DrawingView::run_() {
  std::string drawn;  // the URL of the last buffer drawn: pending for loop() or shown
  for (;;) {
    ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(1000));
    xSemaphoreTake(this->lock_, portMAX_DELAY);
    const std::string url = this->want_;
    auto it = this->cache_.find(url);
    Entry entry;
    const bool cached = it != this->cache_.end();
    if (cached)
      entry = it->second;
    const int back = this->back_;
    const bool skip = url.empty() || url == drawn;
    if (!skip && this->ready_ == back)
      this->ready_ = -1;  // that buffer is drawn again below: loop() must not take it meanwhile
    xSemaphoreGive(this->lock_);
    if (skip)
      continue;
    drawn.clear();  // its buffer may be the one drawn over now
    if (!cached && !this->fetch_(url, entry))
      entry = Entry{};
    // The buffer loop() does not show: back_ is the one after the last swap.
    const bool ok = entry.state == State::FETCHED && this->draw_(entry, this->bufs_[back]);
    if (!ok) {
      entry.state = State::FAILED;
      entry.svg.reset();
    }
    xSemaphoreTake(this->lock_, portMAX_DELAY);
    this->cache_[url] = entry;
    if (ok) {
      this->ready_ = back;
      this->ready_url_ = url;
      drawn = url;
    } else if (this->want_ == url) {
      this->want_.clear();
      this->failed_news_ = true;
    }
    xSemaphoreGive(this->lock_);
  }
}

bool DrawingView::fetch_(const std::string &url, Entry &out) {
  const int64_t t0 = esp_timer_get_time();
  esp_http_client_config_t cfg{};
  cfg.url = url.c_str();
  cfg.timeout_ms = 10000;
  cfg.crt_bundle_attach = esp_crt_bundle_attach;
  cfg.buffer_size = 2048;
  esp_http_client_handle_t client = esp_http_client_init(&cfg);
  if (client == nullptr)
    return false;
  bool ok = false;
  char *buf = nullptr;
  size_t size = 0;
  if (esp_http_client_open(client, 0) == ESP_OK) {
    const int64_t length = esp_http_client_fetch_headers(client);
    const int status = esp_http_client_get_status_code(client);
    if (status != 200) {
      ESP_LOGW(TAG, "%s: HTTP %d", url.c_str(), status);
    } else if (length > (int64_t) MAX_SVG) {
      ESP_LOGW(TAG, "%s: %lld bytes, over %u", url.c_str(), (long long) length, (unsigned) MAX_SVG);
    } else {
      buf = (char *) heap_caps_malloc(MAX_SVG + 1, MALLOC_CAP_SPIRAM);
      while (buf != nullptr) {
        const int n = esp_http_client_read(client, buf + size, MAX_SVG + 1 - size);
        if (n <= 0)
          break;
        size += n;
        if (size > MAX_SVG)
          break;
      }
      ok = buf != nullptr && size > 0 && size <= MAX_SVG && esp_http_client_is_complete_data_received(client);
      if (!ok)
        ESP_LOGW(TAG, "%s: %u bytes, incomplete or over %u", url.c_str(), (unsigned) size, (unsigned) MAX_SVG);
    }
  } else {
    ESP_LOGW(TAG, "%s: no connection", url.c_str());
  }
  esp_http_client_cleanup(client);
  if (!ok) {
    free(buf);
    return false;
  }
  buf[size] = '\0';
  out.state = State::FETCHED;
  out.svg = std::shared_ptr<char>(buf, free);
  out.size = size;
  ESP_LOGI(TAG, "%s: %u bytes in %.0f ms", url.c_str(), (unsigned) size, (esp_timer_get_time() - t0) / 1000.0);
  return true;
}

bool DrawingView::draw_(const Entry &entry, uint32_t *buf) {
  const int64_t t0 = esp_timer_get_time();
  memset(buf, 0, W * H * 4);
  auto canvas = tvg::SwCanvas::gen();
  auto picture = tvg::Picture::gen();
  if (!canvas || !picture || canvas->target(buf, W, W, H, tvg::SwCanvas::ARGB8888S) != tvg::Result::Success)
    return false;
  if (picture->load(entry.svg.get(), entry.size, "svg", true) != tvg::Result::Success) {
    ESP_LOGW(TAG, "the SVG does not parse");
    return false;
  }
  float pw = 0, ph = 0;
  picture->size(&pw, &ph);
  if (!(pw > 0 && ph > 0)) {
    ESP_LOGW(TAG, "the SVG has no size");
    return false;
  }
  const float k = std::min(W / pw, H / ph);
  picture->size(pw * k, ph * k);
  picture->translate((W - pw * k) / 2, (H - ph * k) / 2);
  canvas->push(std::move(picture));
  if (canvas->draw() != tvg::Result::Success || canvas->sync() != tvg::Result::Success) {
    ESP_LOGW(TAG, "the SVG does not draw");
    return false;
  }
  ESP_LOGD(TAG, "drawn in %.0f ms", (esp_timer_get_time() - t0) / 1000.0);
  return true;
}

}  // namespace esphome::bar_ui
