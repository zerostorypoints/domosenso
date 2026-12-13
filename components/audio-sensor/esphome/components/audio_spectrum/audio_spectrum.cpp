#include "audio_spectrum.h"

#ifdef USE_ESP32

#include "esphome/core/hal.h"
#include "esphome/core/log.h"

#include <esp_dsp.h>
#include <esp_heap_caps.h>
#include <esp_now.h>
#include <esp_timer.h>
#include <esp_wifi.h>

#include <cmath>
#include <cinttypes>
#include <cstdio>
#include <cstring>

namespace esphome::audio_spectrum {

static const char *const TAG = "audio_spectrum";

static constexpr uint32_t SAMPLE_RATE = 48000;
// 4096 points (85 ms, hop 43 ms): a hit reaches full weight in half the time of 8192, which was
// the largest stage of the sound-to-screen delay; the bins widen to 11.7 Hz, so the lowest
// thirds share a bin. The CONFIG_DSP_MAX_FFT_SIZE default (4096) is the radix-2 table's limit.
static constexpr size_t FFT_SIZE = 4096;
// 50 % overlap: a Hann frame weighs its ends near zero, so the next frame starts halfway.
static constexpr size_t HOP = FFT_SIZE / 2;
static_assert(bands::STEPS_PER_HOP * bands::ONSET_FFT == HOP, "onset blocks must tile one hop");
static_assert(bands::NUM_BANDS == 31 && bands::STEPS_PER_HOP * bands::NUM_ONSET_BANDS == 16,
              "the live type 1 frame holds 31 bands and 4 x 4 onsets (SPEC-084)");
// Bins 0..HALF of the real input's spectrum.
static constexpr size_t HALF = FFT_SIZE / 2;
// One second of int16 samples: room for the worker to fall a few frames behind without a gap.
static constexpr size_t RING_BUFFER_BYTES = SAMPLE_RATE * sizeof(int16_t);
static constexpr uint32_t SLOW_INTERVAL_MS = 60000;
// The shared clock (SPEC-082 Amendment 2): a TSF pair every 100 ms, a sample pair every 200 ms,
// the access point checked every second, the sample rate's error published every 10 s.
static constexpr uint32_t TSF_PAIR_MS = 100;
static constexpr uint32_t SAMPLE_PAIR_MS = 200;
static constexpr uint32_t BSSID_CHECK_MS = 1000;
static constexpr uint32_t RATE_ERROR_MS = 10000;
// ESP-NOW is tried again at most once a second while Wi-Fi is not associated or a step failed.
static constexpr uint32_t LIVE_RETRY_MS = 1000;

static constexpr uint32_t WORKER_STACK = 8192;
// Below Wi-Fi and lwIP; on core 1 so core 0's radio work is not delayed by a frame.
static constexpr UBaseType_t WORKER_PRIORITY = 2;
static constexpr BaseType_t WORKER_CORE = 1;

template<typename T> static T *alloc_psram(size_t count) {
  // 16-byte alignment: esp-dsp's S3 SIMD kernels require it.
  return static_cast<T *>(heap_caps_aligned_calloc(16, count, sizeof(T), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
}

void AudioSpectrumComponent::setup() {
  this->ring_buffer_ = ring_buffer::RingBuffer::create(RING_BUFFER_BYTES);
  this->samples_ = alloc_psram<int16_t>(FFT_SIZE);
  this->window_ = alloc_psram<float>(FFT_SIZE);
  this->fft_ = alloc_psram<float>(2 * FFT_SIZE);
  this->fft_table_ = alloc_psram<float>(FFT_SIZE);
  this->onset_window_ = alloc_psram<float>(bands::ONSET_FFT);
  if (this->ring_buffer_ == nullptr || this->samples_ == nullptr || this->window_ == nullptr ||
      this->fft_ == nullptr || this->fft_table_ == nullptr || this->onset_window_ == nullptr) {
    ESP_LOGE(TAG, "Could not allocate buffers");
    this->mark_failed();
    return;
  }

  // esp-dsp keeps the fft2r twiddle table in a global, not per caller: no other component on this
  // device may init fft2r with a smaller size, or this worker's transforms would use its table.
  const esp_err_t err = dsps_fft2r_init_fc32(this->fft_table_, FFT_SIZE);
  if (err != ESP_OK) {
    ESP_LOGE(TAG, "FFT init failed: %d", err);
    this->mark_failed();
    return;
  }
  bands::hann(this->window_, FFT_SIZE);
  // The onset blocks use the same twiddle table: esp-dsp keeps it bit-reversed, so its first half
  // holds every smaller power of two's twiddles.
  bands::hann(this->onset_window_, bands::ONSET_FFT);
  this->onsets_ = std::make_unique<bands::OnsetDetector>((float) SAMPLE_RATE);
  this->band_map_ = std::make_unique<bands::BandMap>(FFT_SIZE, (float) SAMPLE_RATE);

  // The microphone's task only copies; everything slow happens in the worker.
  // It also counts the samples it hands on and when: the sample clock's pairs. Only what was
  // written counts, so a full ring buffer shows as a jump of the line, not as a shifted index.
  this->microphone_source_->add_data_callback([this](const std::vector<uint8_t> &data) {
    const int64_t now_us = esp_timer_get_time();
    const size_t written = this->ring_buffer_->write((void *) data.data(), data.size());
    std::lock_guard<std::mutex> lock(this->callback_mutex_);
    this->callback_count_ += (int64_t) (written / sizeof(int16_t));
    this->callback_pair_index_ = this->callback_count_;
    this->callback_pair_us_ = now_us;
  });

  if (xTaskCreatePinnedToCore(AudioSpectrumComponent::worker_task_, "audio_spectrum", WORKER_STACK, this,
                              WORKER_PRIORITY, &this->worker_handle_, WORKER_CORE) != pdPASS) {
    ESP_LOGE(TAG, "Could not start the worker task");
    this->mark_failed();
    return;
  }

  const uint32_t now = millis();
  this->last_fast_ms_ = now;
  this->last_slow_ms_ = now;
}

void AudioSpectrumComponent::worker_task_(void *arg) { static_cast<AudioSpectrumComponent *>(arg)->worker_loop_(); }

void AudioSpectrumComponent::worker_loop_() {
  int64_t grid = -1;
  while (true) {
    // With a clock the frame ends on the next grid instant: a hop give or take a sample. Without
    // one, a plain hop as before (SPEC-082 Amendment 2).
    bands::SampleClock clock;
    {
      std::lock_guard<std::mutex> lock(this->mutex_);
      clock = this->clock_;
    }
    const bands::Step step = bands::next_step(clock, this->end_index_, grid, (int64_t) HOP);
    this->advance_(step.samples);
    grid = step.grid;
    this->process_frame_(grid);
  }
}

// Takes `samples` new samples into the frame, the oldest leaving; more than a frame's worth skips
// the excess (a resync).
void AudioSpectrumComponent::advance_(int64_t samples) {
  const size_t take = samples < (int64_t) FFT_SIZE ? (size_t) samples : FFT_SIZE;
  const size_t keep = FFT_SIZE - take;
  if (keep > 0)
    std::memmove(this->samples_, this->samples_ + take, keep * sizeof(int16_t));
  auto read_exact = [this](int16_t *dst, size_t count) {
    uint8_t *const bytes = reinterpret_cast<uint8_t *>(dst);
    const size_t want = count * sizeof(int16_t);
    size_t got = 0;
    while (got < want) {
      got += this->ring_buffer_->read(bytes + got, want - got, portMAX_DELAY);
    }
  };
  for (int64_t skip = samples - (int64_t) take; skip > 0;) {
    const size_t chunk = skip < (int64_t) FFT_SIZE ? (size_t) skip : FFT_SIZE;
    read_exact(this->samples_, chunk);
    skip -= (int64_t) chunk;
  }
  read_exact(this->samples_ + keep, take);
  this->end_index_ += samples;
}

void AudioSpectrumComponent::process_frame_(int64_t grid) {
  const int64_t start = esp_timer_get_time();

  // Complex radix-2 FFT of the real frame (imaginary parts 0). Not radix-4: esp-dsp's fft4r takes
  // only lengths with an even log2, and its real-FFT split would run it at FFT_SIZE / 2 = 2048.
  float *const x = this->fft_;
  for (size_t i = 0; i < FFT_SIZE; i++) {
    x[2 * i] = (float) this->samples_[i] * this->window_[i];
    x[2 * i + 1] = 0.0f;
  }
  esp_err_t err = dsps_fft2r_fc32(x, FFT_SIZE);
  if (err == ESP_OK)
    err = dsps_bit_rev_fc32(x, FFT_SIZE);
  if (err != ESP_OK) {
    // A refused transform leaves the samples in x: drop the frame rather than publish them as a
    // spectrum. No frame, no publish, so the cards show the spectrum as stale.
    if (!this->fft_error_logged_) {
      ESP_LOGE(TAG, "FFT failed: %d", err);
      this->fft_error_logged_ = true;
    }
    return;
  }

  // Power in place: power[k] lands at index k, which every later read (2k and up) is past.
  for (size_t k = 0; k <= HALF; k++) {
    x[k] = x[2 * k] * x[2 * k] + x[2 * k + 1] * x[2 * k + 1];
  }

  double frame_ms[bands::NUM_BANDS] = {};
  bands::accumulate_bands(x, *this->band_map_, FFT_SIZE, frame_ms);

  // Onsets: the newest hop in four blocks of 512, each its own small FFT, x reused.
  float block_flux[bands::STEPS_PER_HOP][bands::NUM_ONSET_BANDS] = {};
  // The live frame carries the onsets too, so a sending board computes them without the sensor.
  const bool onsets = this->onsets_sensor_ != nullptr || this->live_enabled_;
  if (onsets) {
    for (size_t j = 0; j < (size_t) bands::STEPS_PER_HOP; j++) {
      const int16_t *block = this->samples_ + (FFT_SIZE - HOP) + j * bands::ONSET_FFT;
      for (size_t i = 0; i < bands::ONSET_FFT; i++) {
        x[2 * i] = (float) block[i] * this->onset_window_[i];
        x[2 * i + 1] = 0.0f;
      }
      if (dsps_fft2r_fc32(x, bands::ONSET_FFT) != ESP_OK || dsps_bit_rev_fc32(x, bands::ONSET_FFT) != ESP_OK)
        break;
      for (size_t k = 0; k < bands::ONSET_BINS; k++) {
        x[k] = x[2 * k] * x[2 * k] + x[2 * k + 1] * x[2 * k + 1];
      }
      this->onsets_->block(x, block_flux[j]);
    }
  }

  // Type 1 leaves here, in the worker, before the Home Assistant path takes the frame (SPEC-084).
  if (this->live_enabled_)
    this->send_live_type1_(grid, frame_ms, &block_flux[0][0]);

  const uint64_t busy = (uint64_t) (esp_timer_get_time() - start);
  std::lock_guard<std::mutex> lock(this->mutex_);
  this->latest_grid_ = grid;
  if (onsets) {
    // Block j ends a quarter hop later than block j - 1; the frame's last block ends on the grid.
    for (int64_t j = 0; j < bands::STEPS_PER_HOP; j++) {
      const int64_t step = grid >= 0 ? bands::STEPS_PER_HOP * (grid - 1) + j + 1 : -1;
      this->onset_peaks_.add(block_flux[j], step);
    }
  }
  for (size_t i = 0; i < bands::NUM_BANDS; i++) {
    this->fast_ms_[i] += frame_ms[i];
    this->slow_ms_[i] += frame_ms[i];
    this->latest_ms_[i] = frame_ms[i];
  }
  this->fast_frames_++;
  this->slow_frames_++;
  this->busy_us_ += busy;
}

void AudioSpectrumComponent::loop() {
  const uint32_t now = millis();
  this->update_clock_(now);
  this->update_live_();
  this->publish_fast_(now);
  if (now - this->last_slow_ms_ >= SLOW_INTERVAL_MS) {
    const uint32_t elapsed = now - this->last_slow_ms_;
    this->last_slow_ms_ = now;
    this->publish_slow_(elapsed);
  }
}

// Pairs for both lines, then the worker's SampleClock from them. The TSF is read here, not in the
// microphone task: the call takes the Wi-Fi driver's lock.
void AudioSpectrumComponent::update_clock_(uint32_t now) {
  bool changed = false;
  if (now - this->last_bssid_ms_ >= BSSID_CHECK_MS) {
    this->last_bssid_ms_ = now;
    wifi_ap_record_t ap;
    if (esp_wifi_sta_get_ap_info(&ap) == ESP_OK) {
      // Another access point keeps another TSF: a roam starts the line again.
      if (this->have_bssid_ && std::memcmp(ap.bssid, this->bssid_, sizeof(this->bssid_)) != 0) {
        this->tsf_fit_.reset();
        changed = true;
        this->live_readd_ = true;  // and maybe another channel: the gateway's peer again
      }
      std::memcpy(this->bssid_, ap.bssid, sizeof(this->bssid_));
      this->have_bssid_ = true;
    } else if (this->have_bssid_) {
      this->have_bssid_ = false;
      this->tsf_fit_.reset();
      changed = true;
      this->live_readd_ = true;
    }
  }
  if (now - this->last_tsf_ms_ >= TSF_PAIR_MS) {
    this->last_tsf_ms_ = now;
    const int64_t t1 = esp_timer_get_time();
    const int64_t tsf = esp_wifi_get_tsf_time(WIFI_IF_STA);
    const int64_t t2 = esp_timer_get_time();
    this->last_tsf_ = tsf;
    if (now - this->last_debug_ms_ >= 2000) {
      this->last_debug_ms_ = now;
      ESP_LOGD(TAG,
               "clock: read %" PRId64 " us, above the tsf line %.0f us, tsf pairs %u gen %" PRIu32
               " valid %d, sample pairs %u gen %" PRIu32 " valid %d",
               t2 - t1, this->tsf_fit_.valid() ? (double) tsf - this->tsf_fit_.predict((double) t1) : 0.0,
               (unsigned) this->tsf_fit_.count(), this->tsf_fit_.generation(), this->tsf_fit_.valid(),
               (unsigned) this->sample_fit_.count(), this->sample_fit_.generation(), this->sample_fit_.valid());
    }
    if (tsf == 0) {
      if (this->tsf_fit_.count() > 0) {
        this->tsf_fit_.reset();
        changed = true;
      }
    } else {
      this->tsf_fit_.add(t1, tsf);
      changed = true;
    }
  }
  if (now - this->last_sample_pair_ms_ >= SAMPLE_PAIR_MS) {
    this->last_sample_pair_ms_ = now;
    int64_t index, us;
    {
      std::lock_guard<std::mutex> lock(this->callback_mutex_);
      index = this->callback_pair_index_;
      us = this->callback_pair_us_;
    }
    if (index > 0) {
      this->sample_fit_.add(index, us);
      changed = true;
    }
  }
  if (!changed)
    return;

  const bool valid = this->have_bssid_ && this->tsf_fit_.valid() && this->sample_fit_.valid();
  bands::SampleClock clock;
  if (valid) {
    clock.valid = true;
    clock.anchor_index = this->sample_fit_.newest_x();
    clock.anchor_tsf_us = this->tsf_fit_.predict(this->sample_fit_.predict((double) clock.anchor_index));
    clock.us_per_sample = this->sample_fit_.slope() * this->tsf_fit_.slope();
  }
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    this->clock_ = clock;
  }
  // Why not, when not: each reason a state of its own, so a stuck board says where it is stuck.
  char state[40];
  if (valid) {
    std::snprintf(state, sizeof(state), "tsf %02x:%02x:%02x:%02x:%02x:%02x", this->bssid_[0], this->bssid_[1],
                  this->bssid_[2], this->bssid_[3], this->bssid_[4], this->bssid_[5]);
  } else if (!this->have_bssid_) {
    std::snprintf(state, sizeof(state), "none: no access point");
  } else if (this->last_tsf_ == 0) {
    std::snprintf(state, sizeof(state), "none: no tsf");
  } else if (!this->tsf_fit_.valid()) {
    std::snprintf(state, sizeof(state), "none: tsf syncing");
  } else {
    std::snprintf(state, sizeof(state), "none: samples syncing");
  }
  this->publish_clock_state_(state);
  if (this->rate_error_sensor_ != nullptr && now - this->last_rate_ms_ >= RATE_ERROR_MS) {
    this->last_rate_ms_ = now;
    // Samples per TSF second against the nominal rate: the board's crystal against the AP's.
    this->rate_error_sensor_->publish_state(
        valid ? (float) ((1e6 / clock.us_per_sample / (double) SAMPLE_RATE - 1.0) * 1e6) : NAN);
  }
}

// ESP-NOW rides the station's channel, so it starts only once Wi-Fi is associated; after a roam or
// a reconnect the peer is added again on the channel of the moment.
void AudioSpectrumComponent::update_live_() {
  if (!this->live_enabled_ || (this->live_ready_.load() && !this->live_readd_))
    return;
  const uint32_t now = millis();
  if (this->last_live_try_ms_ != 0 && now - this->last_live_try_ms_ < LIVE_RETRY_MS)
    return;
  this->last_live_try_ms_ = now;
  wifi_ap_record_t ap;
  if (esp_wifi_sta_get_ap_info(&ap) != ESP_OK)
    return;
  if (!this->live_init_) {
    const esp_err_t err = esp_now_init();
    if (err != ESP_OK) {
      ESP_LOGW(TAG, "Live: ESP-NOW init failed: %d", err);
      return;
    }
    this->live_init_ = true;
  }
  this->live_ready_.store(false);
  const uint8_t *mac = this->live_gateway_.data();
  if (esp_now_is_peer_exist(mac))
    esp_now_del_peer(mac);
  esp_now_peer_info_t peer{};
  std::memcpy(peer.peer_addr, mac, 6);
  peer.channel = 0;  // the station's current channel
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = false;
  esp_err_t err = esp_now_add_peer(&peer);
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "Live: adding the gateway failed: %d", err);
    return;
  }
  // 24 Mbps (11g): a 66-byte frame and its ACK hold the channel well under 0.1 ms, against about
  // 1.2 ms at ESP-NOW's default 1 Mbps (SPEC-084 section 2).
  esp_now_rate_config_t rate{};
  rate.phymode = WIFI_PHY_MODE_11G;
  rate.rate = WIFI_PHY_RATE_24M;
  err = esp_now_set_peer_rate_config(mac, &rate);
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "Live: setting the gateway's rate failed: %d", err);
    return;
  }
  this->live_readd_ = false;
  this->live_ready_.store(true);
  ESP_LOGI(TAG, "Live: sending to %02x:%02x:%02x:%02x:%02x:%02x on channel %u", mac[0], mac[1], mac[2], mac[3],
           mac[4], mac[5], (unsigned) ap.primary);
}

void AudioSpectrumComponent::send_live_type1_(int64_t grid, const double frame_ms[bands::NUM_BANDS],
                                              const float onsets[bands::STEPS_PER_HOP * bands::NUM_ONSET_BANDS]) {
  if (!this->live_ready_.load())
    return;
  float dbfs[bands::NUM_BANDS];
  for (size_t i = 0; i < bands::NUM_BANDS; i++)
    dbfs[i] = bands::to_dbfs(frame_ms[i]);
  // Flags bit 0: the frame was cut on the shared clock, so its grid is real.
  const uint8_t flags = grid >= 0 ? 0x01 : 0x00;
  uint8_t frame[bands::LIVE_TYPE1];
  const uint32_t send_tsf = (uint32_t) esp_wifi_get_tsf_time(WIFI_IF_STA);
  // Every attempt takes a number, so the receiver sees a refused frame as a gap.
  const size_t len = bands::encode_live_type1(frame, this->live_seq_type1_++, bands::grid_steps(grid, (int64_t) HOP),
                                              send_tsf, flags, dbfs, onsets);
  this->live_send_(frame, len);
}

bool AudioSpectrumComponent::live_send_(const uint8_t *data, size_t len) {
  if (!this->live_ready_.load())
    return false;
  if (esp_now_send(this->live_gateway_.data(), data, len) != ESP_OK) {
    this->live_refused_++;
    return false;
  }
  this->live_sent_++;
  return true;
}

void AudioSpectrumComponent::publish_clock_state_(const char *state) {
  if (std::strcmp(state, this->clock_published_) == 0)
    return;
  std::snprintf(this->clock_published_, sizeof(this->clock_published_), "%s", state);
  if (this->clock_sensor_ != nullptr)
    this->clock_sensor_->publish_state(state);
}

void AudioSpectrumComponent::set_profile(const bands::Profile &profile) {
  std::lock_guard<std::mutex> lock(this->mutex_);
  this->profile_ = profile;
  std::memset(this->fast_ms_, 0, sizeof(this->fast_ms_));
  this->fast_frames_ = 0;
}

void AudioSpectrumComponent::publish_fast_(uint32_t now) {
  uint32_t frames;
  bands::Mix mix;
  int64_t grid;
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    // Timed to the frames, not to a clock: no new frame (the microphone is stopped) means no
    // publish, so the last spectrum stays rather than a repeat of it.
    if (!bands::publish_due(now, this->last_fast_ms_, this->profile_.interval_ms, this->fast_frames_))
      return;
    mix = this->profile_.mix;
    frames = this->fast_frames_;
    std::memcpy(this->fast_copy_, mix == bands::Mix::LATEST ? this->latest_ms_ : this->fast_ms_,
                sizeof(this->fast_copy_));
    std::memset(this->fast_ms_, 0, sizeof(this->fast_ms_));
    this->fast_frames_ = 0;
    grid = this->latest_grid_;
    this->onset_copy_ = this->onset_peaks_;
    this->onset_peaks_.reset();
  }
  this->last_fast_ms_ = now;
  // The frame index first, so it leaves in the same API batch as the spectrum it names.
  if (this->spectrum_time_sensor_ != nullptr) {
    char text[24];
    if (grid >= 0) {
      std::snprintf(text, sizeof(text), "%" PRId64, grid);
    } else {
      std::snprintf(text, sizeof(text), "unknown");
    }
    this->spectrum_time_sensor_->publish_state(text);
  }
  if (this->onsets_sensor_ != nullptr && this->onset_copy_.any) {
    const size_t len = bands::format_onsets(this->onset_copy_, this->onsets_csv_, sizeof(this->onsets_csv_));
    this->onsets_sensor_->publish_state(this->onsets_csv_, len);
  }
  if (this->spectrum_sensor_ == nullptr)
    return;
  const double divisor = mix == bands::Mix::LATEST ? 1.0 : (double) frames;
  for (size_t i = 0; i < bands::NUM_BANDS; i++) {
    this->dbfs_[i] = bands::to_dbfs(this->fast_copy_[i] / divisor);
  }
  const size_t len = bands::format_csv(this->dbfs_, bands::NUM_BANDS, this->csv_, sizeof(this->csv_));
  this->spectrum_sensor_->publish_state(this->csv_, len);
}

void AudioSpectrumComponent::publish_slow_(uint32_t elapsed_ms) {
  uint32_t frames;
  uint64_t busy_us;
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    std::memcpy(this->slow_copy_, this->slow_ms_, sizeof(this->slow_ms_));
    std::memset(this->slow_ms_, 0, sizeof(this->slow_ms_));
    frames = this->slow_frames_;
    this->slow_frames_ = 0;
    busy_us = this->busy_us_;
    this->busy_us_ = 0;
  }
  double octave_ms[bands::NUM_OCTAVES];
  bands::octaves_from_bands(this->slow_copy_, octave_ms);
  for (size_t j = 0; j < bands::NUM_OCTAVES; j++) {
    if (this->octave_sensors_[j] == nullptr)
      continue;
    // A minute without frames has no level; NAN says so instead of a -120 dB that looks real.
    this->octave_sensors_[j]->publish_state(frames > 0 ? bands::to_dbfs(octave_ms[j] / frames) : NAN);
  }
  if (this->load_sensor_ != nullptr) {
    this->load_sensor_->publish_state((float) ((double) busy_us / ((double) elapsed_ms * 1000.0) * 100.0));
  }
  if (this->live_enabled_) {
    const uint32_t sent = this->live_sent_.exchange(0);
    const uint32_t refused = this->live_refused_.exchange(0);
    if (refused > 0) {
      ESP_LOGD(TAG, "Live: %" PRIu32 " frames refused in %" PRIu32 " ms", refused, elapsed_ms);
    }
    if (this->live_frames_sensor_ != nullptr)
      this->live_frames_sensor_->publish_state((float) ((double) sent * 1000.0 / (double) elapsed_ms));
  }
}

void AudioSpectrumComponent::dump_config() {
  bands::Profile profile;
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    profile = this->profile_;
  }
  ESP_LOGCONFIG(TAG,
                "Audio Spectrum:\n"
                "  FFT size: %u, hop: %u (Hann, 50%% overlap)\n"
                "  Sample rate: %" PRIu32 " Hz, bin width: %.2f Hz\n"
                "  Bands: %u third-octave, %u octave\n"
                "  Rates: spectrum %" PRIu32 " ms (%s), octaves and load %" PRIu32 " ms",
                (unsigned) FFT_SIZE, (unsigned) HOP, SAMPLE_RATE, (float) SAMPLE_RATE / FFT_SIZE,
                (unsigned) bands::NUM_BANDS, (unsigned) bands::NUM_OCTAVES, profile.interval_ms,
                profile.mix == bands::Mix::LATEST ? "newest frame" : "mean of frames", SLOW_INTERVAL_MS);
  LOG_TEXT_SENSOR("  ", "Spectrum", this->spectrum_sensor_);
  for (size_t j = 0; j < bands::NUM_OCTAVES; j++) {
    LOG_SENSOR("  ", "Octave", this->octave_sensors_[j]);
  }
  LOG_SENSOR("  ", "Load", this->load_sensor_);
  LOG_TEXT_SENSOR("  ", "Spectrum time", this->spectrum_time_sensor_);
  LOG_TEXT_SENSOR("  ", "Clock", this->clock_sensor_);
  LOG_SENSOR("  ", "Sample rate error", this->rate_error_sensor_);
  LOG_TEXT_SENSOR("  ", "Onsets", this->onsets_sensor_);
  if (this->live_enabled_) {
    const uint8_t *mac = this->live_gateway_.data();
    ESP_LOGCONFIG(TAG, "  Live gateway: %02x:%02x:%02x:%02x:%02x:%02x (ESP-NOW, 24 Mbps)", mac[0], mac[1], mac[2],
                  mac[3], mac[4], mac[5]);
    LOG_SENSOR("  ", "Live frames sent", this->live_frames_sensor_);
  }
}

}  // namespace esphome::audio_spectrum

#endif  // USE_ESP32
