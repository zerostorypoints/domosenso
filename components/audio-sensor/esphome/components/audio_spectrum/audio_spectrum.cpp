#include "audio_spectrum.h"

#ifdef USE_ESP32

#include "esphome/core/hal.h"
#include "esphome/core/log.h"

#include <esp_cpu.h>
#include <esp_dsp.h>
#include <esp_heap_caps.h>
#include <esp_now.h>
#include <esp_rom_sys.h>
#include <esp_timer.h>
#include <esp_wifi.h>

#include <cmath>
#include <cinttypes>
#include <cstdio>
#include <cstring>
#include <new>
#include <utility>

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
// The fine path's long FFT reuses this transform's buffer, window and esp-dsp's one twiddle table.
static_assert(FFT_SIZE == bands::BASS_FFT, "the fine path's FFT is the same size");
// The type 1 chroma's "no value" floor is a magnitude sum for this FFT size (chroma.h).
static_assert(FFT_SIZE == bands::CHROMA_FFT, "the chroma floor is set for this FFT size");
// Bins 0..HALF of the real input's spectrum.
static constexpr size_t HALF = FFT_SIZE / 2;
// One second of int16 samples: room for the worker to fall a few frames behind without a gap.
static constexpr size_t RING_BUFFER_BYTES = SAMPLE_RATE * sizeof(int16_t);
static constexpr uint32_t SLOW_INTERVAL_MS = 60000;
// Spectrum fine (SPEC-082 section 1a): the mean of this period, published once per period. 1 s is
// one state a second per board; should the kiosk back up on it, 10 000 is the fallback.
static constexpr uint32_t FINE_INTERVAL_MS = 1000;
// The shared clock (SPEC-082 Amendment 2): a TSF pair every 100 ms, a sample pair every 200 ms,
// the access point checked every second, the sample rate's error published every 10 s.
static constexpr uint32_t TSF_PAIR_MS = 100;
static constexpr uint32_t SAMPLE_PAIR_MS = 200;
static constexpr uint32_t BSSID_CHECK_MS = 1000;
static constexpr uint32_t RATE_ERROR_MS = 10000;
// ESP-NOW is tried again at most once a second while Wi-Fi is not associated or a step failed.
static constexpr uint32_t LIVE_RETRY_MS = 1000;

static constexpr uint32_t WORKER_STACK = 8192;
static constexpr uint32_t WORKER_STACK_WARN = 1024;
// Below Wi-Fi and lwIP; on core 1 so core 0's radio work is not delayed by a frame.
static constexpr UBaseType_t WORKER_PRIORITY = 2;
static constexpr BaseType_t WORKER_CORE = 1;

template<typename T> static T *alloc_psram(size_t count) {
  // 16-byte alignment: esp-dsp's S3 SIMD kernels require it.
  return static_cast<T *>(heap_caps_aligned_calloc(16, count, sizeof(T), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
}

// An object in PSRAM for the device's lifetime (never freed); nullptr when there is no room.
template<typename T, typename... Args> static T *psram_new(Args &&...args) {
  void *p = heap_caps_aligned_alloc(alignof(T) < 16 ? 16 : alignof(T), sizeof(T), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  return p == nullptr ? nullptr : new (p) T(std::forward<Args>(args)...);
}

void AudioSpectrumComponent::setup() {
  this->ring_buffer_ = ring_buffer::RingBuffer::create(RING_BUFFER_BYTES);
  this->samples_ = alloc_psram<int16_t>(FFT_SIZE);
  this->window_ = alloc_psram<float>(FFT_SIZE);
  this->fft_ = alloc_psram<float>(2 * FFT_SIZE);
  this->fft_table_ = alloc_psram<float>(FFT_SIZE);
  this->onset_window_ = alloc_psram<float>(bands::ONSET_FFT);
  // Blind decay runs for its frames (type 3) or its sensors; it costs the worker a few per cent.
  this->decay_enabled_ = this->live_enabled_ || this->reverberation_sensor_ != nullptr ||
                         this->reverberation_bands_sensor_ != nullptr;
  // Levels and background run for their frames (type 4) or their sensors.
  this->levels_enabled_ = this->live_enabled_ || this->c_peak_sensor_ != nullptr || this->crest_sensor_ != nullptr ||
                          this->loudness_sensor_ != nullptr || this->background_sensor_ != nullptr ||
                          this->hum_sensor_ != nullptr || this->clipping_sensor_ != nullptr;
  // The fine path runs for whatever takes it: type 2, Spectrum fine, the 31.5-125 Hz octaves, the
  // decay's 16, 31.5 and 63 Hz envelopes, and hum.
  this->fine_enabled_ = this->live_enabled_ || this->spectrum_fine_sensor_ != nullptr ||
                        this->octave_sensors_[0] != nullptr || this->octave_sensors_[1] != nullptr ||
                        this->octave_sensors_[2] != nullptr || this->decay_enabled_ || this->levels_enabled_;
  if (this->decay_enabled_) {
    this->envelopes_ = psram_new<bands::OctaveEnvelopes>(this->range_);
    this->decay_ = psram_new<bands::DecayDetector>(this->range_);
    this->reverb_stats_ = psram_new<bands::ReverbStats>(this->range_);
    this->reverb_copy_ = psram_new<bands::ReverbStats>(this->range_);
  }
  if (this->levels_enabled_)
    this->levels_ = psram_new<bands::Levels>();
  if (this->fine_enabled_) {
    this->dec_out_ = alloc_psram<float>(FFT_SIZE / bands::Decimator8::FACTOR + 1);
    this->dec_ring_ = alloc_psram<float>(bands::BASS_FFT);
  }
  if (this->ring_buffer_ == nullptr || this->samples_ == nullptr || this->window_ == nullptr ||
      this->fft_ == nullptr || this->fft_table_ == nullptr || this->onset_window_ == nullptr ||
      (this->fine_enabled_ && (this->dec_out_ == nullptr || this->dec_ring_ == nullptr)) ||
      (this->decay_enabled_ && (this->envelopes_ == nullptr || this->decay_ == nullptr ||
                                this->reverb_stats_ == nullptr || this->reverb_copy_ == nullptr)) ||
      (this->levels_enabled_ && this->levels_ == nullptr)) {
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
  if (this->live_enabled_)
    this->chroma_map_ = std::make_unique<bands::ChromaMap>(FFT_SIZE, (float) SAMPLE_RATE);
  // Only thirds 0-9 of the fine path are read (combine_fine), so only they are mapped.
  if (this->fine_enabled_)
    this->fine_map_ = std::make_unique<bands::BandMap>(bands::BASS_FFT, (float) bands::BASS_RATE, bands::FINE_BANDS);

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
  this->last_fine_ms_ = now;
}

void AudioSpectrumComponent::worker_task_(void *arg) { static_cast<AudioSpectrumComponent *>(arg)->worker_loop_(); }

// Adds the cycles since `since` to a stage; returns now, the next stage's start. The worker is
// pinned to core 1, so its cycle counter is one clock (it wraps after 17 s; a stage is far shorter).
uint32_t AudioSpectrumComponent::lap_(Stage stage, uint32_t since) {
  const uint32_t now = (uint32_t) esp_cpu_get_cycle_count();
  this->stage_work_[stage] += (uint32_t) (now - since);
  return now;
}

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
    this->worker_clock_ = clock;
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
    this->feed_fine_(this->samples_, chunk);
    skip -= (int64_t) chunk;
  }
  read_exact(this->samples_ + keep, take);
  // Every sample read, skipped ones too, so decimated sample m stays input_index(m) of this count.
  this->feed_fine_(this->samples_ + keep, take);
  this->end_index_ += samples;
}

void AudioSpectrumComponent::process_frame_(int64_t grid) {
  const int64_t start = esp_timer_get_time();
  const uint32_t start_cycles = (uint32_t) esp_cpu_get_cycle_count();
  uint32_t t = start_cycles;
  this->radio_wait_us_ = 0;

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

  // Chroma (SPEC-092 section 3a) reads the bins' magnitudes from the complex spectrum, so before
  // the power pass below overwrites it in place (and the onsets reuse x). Counted with the bands.
  float chroma[bands::NUM_CHROMA] = {};
  if (this->chroma_map_ != nullptr) {
    t = this->lap_(STAGE_FFT, t);
    this->chroma_map_->accumulate(x, chroma);
    t = this->lap_(STAGE_BANDS, t);
  }

  // Power in place: power[k] lands at index k, which every later read (2k and up) is past.
  for (size_t k = 0; k <= HALF; k++) {
    x[k] = x[2 * k] * x[2 * k] + x[2 * k + 1] * x[2 * k + 1];
  }
  t = this->lap_(STAGE_FFT, t);

  double frame_ms[bands::NUM_BANDS] = {};
  bands::accumulate_bands(x, *this->band_map_, FFT_SIZE, frame_ms);
  t = this->lap_(STAGE_BANDS, t);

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
  t = this->lap_(STAGE_ONS, t);

  // Type 1 leaves here, in the worker, before the Home Assistant path takes the frame (SPEC-084).
  if (this->live_enabled_)
    this->send_live_type1_(grid, frame_ms, &block_flux[0][0], chroma);
  t = this->lap_(STAGE_FRAMES, t);
  // Then the long FFT on every 4th grid step: types 2-4 never ahead of type 1 (SPEC-084). It counts
  // its own stages.
  if (this->fine_enabled_)
    this->process_fine_(bands::grid_steps(grid, (int64_t) HOP));
  t = (uint32_t) esp_cpu_get_cycle_count();
  // Then the decays found while the samples came in.
  if (this->decay_enabled_)
    this->send_decays_(bands::grid_steps(grid, (int64_t) HOP));
  // Then the second of levels, if one ended while the samples came in.
  if (this->levels_enabled_)
    this->process_levels_(bands::grid_steps(grid, (int64_t) HOP));
  this->lap_(STAGE_FRAMES, t);

  // The decimator, the decay envelopes and the levels ran in advance_(), before this frame: counted
  // here too. The radio's waits (TSF reads, ESP-NOW sends) are not the worker's work: left out.
  const int64_t window = esp_timer_get_time() - start;
  const int64_t wait = (int64_t) this->radio_wait_us_ < window ? (int64_t) this->radio_wait_us_ : window;
  const uint64_t busy = (uint64_t) (window - wait) + this->feed_us_;
  this->feed_us_ = 0;
  this->lap_(STAGE_TOTAL, start_cycles);
  std::lock_guard<std::mutex> lock(this->mutex_);
  this->radio_us_ += (uint64_t) wait;
  for (size_t s = 0; s < STAGES; s++) {
    this->stage_cycles_[s] += this->stage_work_[s];
    this->stage_work_[s] = 0;
  }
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
  if (this->spectrum_fine_sensor_ != nullptr) {
    for (size_t i = 0; i < bands::NUM_BANDS; i++)
      this->main_period_ms_[i] += frame_ms[i];
    this->main_period_frames_++;
  }
}

void AudioSpectrumComponent::feed_fine_(const int16_t *samples, size_t count) {
  if (!this->fine_enabled_)
    return;
  const int64_t start = esp_timer_get_time();
  const uint32_t start_cycles = (uint32_t) esp_cpu_get_cycle_count();
  uint32_t t = start_cycles;
  // Type 3's envelope frames, each stamped with the TSF time of the instant it stands for: the
  // sample index OctaveEnvelopes hands over, the frame's end less the octave's delay (0 without a
  // clock).
  auto envelope = [this](int band, float db, int64_t stamped_index) {
    const int64_t tsf =
        this->worker_clock_.valid ? (int64_t) std::llround(this->worker_clock_.tsf_at(stamped_index)) : 0;
    this->decay_->push_envelope(band, db, tsf);
  };
  while (count > 0) {
    const size_t chunk = count < FFT_SIZE ? count : FFT_SIZE;
    size_t n = 0;
    this->decimator_.push(samples, chunk, this->dec_out_, n);
    for (size_t i = 0; i < n; i++) {
      this->dec_ring_[this->dec_pos_] = this->dec_out_[i];
      if (++this->dec_pos_ == bands::BASS_FFT)
        this->dec_pos_ = 0;
    }
    this->dec_count_ += (int64_t) n;
    t = this->lap_(STAGE_DEC, t);
    if (this->decay_enabled_) {
      this->envelopes_->push48(samples, chunk, envelope);
      this->envelopes_->push6(this->dec_out_, n, envelope);
      t = this->lap_(STAGE_ENV, t);
    }
    if (this->levels_enabled_) {
      this->levels_->push(samples, chunk);
      t = this->lap_(STAGE_LEV, t);
    }
    samples += chunk;
    count -= chunk;
  }
  this->feed_us_ += (uint64_t) (esp_timer_get_time() - start);
  this->lap_(STAGE_TOTAL, start_cycles);
}

// SPEC-082 Amendment 3, type 2, and section 1a: a 4096-point FFT of the newest 683 ms at 6 kHz,
// on every 4th grid step (85 ms). steps: this frame's end in grid steps, -1 without a clock.
void AudioSpectrumComponent::process_fine_(int64_t steps) {
  if (steps < 0)
    this->unclocked_frames_++;
  if (!bands::bass_due(steps, this->unclocked_frames_) || this->dec_count_ < (int64_t) bands::BASS_FFT)
    return;

  uint32_t t = (uint32_t) esp_cpu_get_cycle_count();
  // The ring oldest first (dec_pos_ is the oldest once full), Hann-windowed, into the 48 kHz
  // path's buffer, free again now that type 1 is out.
  float *const x = this->fft_;
  const size_t n_tail = bands::BASS_FFT - this->dec_pos_;
  for (size_t i = 0; i < n_tail; i++) {
    x[2 * i] = this->dec_ring_[this->dec_pos_ + i] * this->window_[i];
    x[2 * i + 1] = 0.0f;
  }
  for (size_t i = n_tail; i < bands::BASS_FFT; i++) {
    x[2 * i] = this->dec_ring_[i - n_tail] * this->window_[i];
    x[2 * i + 1] = 0.0f;
  }
  esp_err_t err = dsps_fft2r_fc32(x, bands::BASS_FFT);
  if (err == ESP_OK)
    err = dsps_bit_rev_fc32(x, bands::BASS_FFT);
  if (err != ESP_OK) {
    if (!this->fft_error_logged_) {
      ESP_LOGE(TAG, "FFT failed: %d", err);
      this->fft_error_logged_ = true;
    }
    return;
  }
  t = this->lap_(STAGE_FFT2, t);

  // Type 2 only from a board whose microphone's phase the fit can trust (board_type.h).
  const bool ready = bands::sends_bass(this->range_, this->live_ready_.load());
  const bands::BassWindow w = bands::bass_window(
      this->worker_clock_, steps, bands::Decimator8::input_index(this->dec_count_ - (int64_t) bands::BASS_FFT));
  if (ready && !w.before_tsf_zero) {
    float *const re = this->bass_re_;
    float *const im = this->bass_im_;
    for (size_t i = 0; i < bands::BASS_BINS; i++) {
      re[i] = x[2 * (i + 1)];
      im[i] = x[2 * (i + 1) + 1];
    }
    bands::bass_levels(re, im, this->bass_level_);
    // Phases onto the grid instant the window starts on, the same TSF time on every board.
    bands::shift_bins(re, im, bands::BASS_BINS, w.shift_us);
    const uint32_t send_tsf = this->live_tsf_();
    bands::encode_live_header(this->bass_frame_, 2, this->live_seq_type2_++, steps, send_tsf,
                              steps >= 0 ? 0x01 : 0x00);
    const size_t len = bands::encode_bass_levels(this->bass_frame_, re, im, w.tsf_us, this->bass_level_);
    this->live_send_(this->bass_frame_, len);
  }
  t = this->lap_(STAGE_FRAMES, t);

  // Section 1a: the fine thirds 0-9, for Spectrum fine and the 31.5-125 Hz octaves.
  for (size_t k = 0; k <= bands::BASS_FFT / 2; k++) {
    x[k] = x[2 * k] * x[2 * k] + x[2 * k + 1] * x[2 * k + 1];
  }
  // Type 4's hum: the 50, 100 and 150 Hz bins and their neighbours, summed over the second.
  if (this->levels_enabled_)
    this->hum_.add_frame(x);
  std::memset(this->fine_ms_, 0, sizeof(this->fine_ms_));
  bands::accumulate_bands(x, *this->fine_map_, bands::BASS_FFT, this->fine_ms_);
  std::lock_guard<std::mutex> lock(this->mutex_);
  for (size_t i = 0; i < bands::FINE_BANDS; i++) {
    this->fine_period_ms_[i] += this->fine_ms_[i];
    this->fine_slow_ms_[i] += this->fine_ms_[i];
  }
  this->fine_period_frames_++;
  this->fine_slow_frames_++;
  this->lap_(STAGE_BANDS2, t);
}

// SPEC-082 Amendment 3, type 3 (octaves only). steps: this frame's end in grid steps, -1 without a
// clock; the header's grid, as for the other types. An event the radio refuses stays queued and is
// tried again with the next frames, up to DecayOutbox::TRIES, then dropped; a refused frame takes no
// sequence number. While the live path is down nothing is kept.
void AudioSpectrumComponent::send_decays_(int64_t steps) {
  const bool live = this->live_ready_.load();
  bands::DecayEvent e;
  while (this->decay_->take(e)) {
    {
      std::lock_guard<std::mutex> lock(this->mutex_);
      this->reverb_stats_->add(e);
    }
    if (live)
      this->decay_out_.put(e);
  }
  if (!live) {
    this->decay_out_.clear();
    return;
  }
  this->decay_out_.send(
      [this, steps](const bands::DecayEvent &ev, uint16_t seq) { return this->send_decay_(ev, seq, steps); });
}

bool AudioSpectrumComponent::send_decay_(const bands::DecayEvent &e, uint16_t seq, int64_t steps) {
  const uint32_t send_tsf = this->live_tsf_();
  bands::encode_live_header(this->decay_frame_, 3, seq, steps, send_tsf, steps >= 0 ? 0x01 : 0x00);
  const size_t len = bands::encode_decay(this->decay_frame_, e);
  return this->live_send_(this->decay_frame_, len);
}

// SPEC-082 Amendment 3, type 4: a second of levels ended while the samples came in. The type 3
// detector keeps its own per-octave noise floor: this L90 is broadband and A-weighted, in dB SPL,
// and as an octave's floor it would sit above most octaves' quiet level and drop their decays.
void AudioSpectrumComponent::process_levels_(int64_t steps) {
  bands::LevelsSecond second;
  if (!this->levels_->take(second))
    return;
  float hum[bands::Hum::HARMONICS] = {NAN, NAN, NAN};
  this->hum_.take(hum);  // no type-2 window in the second (just after boot): no value
  const float offset = this->spl_offset_.load();
  bands::TenSeconds ten;
  if (this->levels_ten_.add(second, hum, offset, ten)) {
    std::lock_guard<std::mutex> lock(this->mutex_);
    this->ten_seconds_ = ten;
    this->ten_seconds_ready_ = true;
  }
  if (!this->live_ready_.load())
    return;
  const uint32_t send_tsf = this->live_tsf_();
  bands::encode_live_header(this->levels_frame_, 4, this->live_seq_type4_++, steps, send_tsf, steps >= 0 ? 0x01 : 0x00);
  const size_t len = bands::encode_levels(this->levels_frame_, bands::levels_values(second, hum, offset));
  this->live_send_(this->levels_frame_, len);
}

// Every 10 s, when the worker has 10 seconds of levels; nothing while the microphone is stopped.
void AudioSpectrumComponent::publish_levels_() {
  bands::TenSeconds t;
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    if (!this->ten_seconds_ready_)
      return;
    t = this->ten_seconds_;
    this->ten_seconds_ready_ = false;
  }
  // Silence has no level (-inf dB): unknown in Home Assistant rather than a number that looks real.
  auto publish = [](sensor::Sensor *sensor, float value) {
    if (sensor != nullptr)
      sensor->publish_state(std::isfinite(value) ? value : NAN);
  };
  publish(this->c_peak_sensor_, t.c_peak);
  publish(this->crest_sensor_, t.crest);
  publish(this->loudness_sensor_, t.loudness);
  publish(this->background_sensor_, t.background);
  publish(this->hum_sensor_, t.hum);
  publish(this->clipping_sensor_, (float) t.clipping);
}

void AudioSpectrumComponent::loop() {
  const uint32_t now = millis();
  this->update_clock_(now);
  this->update_live_();
  this->publish_fast_(now);
  this->publish_fine_(now);
  if (this->levels_enabled_)
    this->publish_levels_();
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
      // Not associated: stop sending until update_live_ adds the gateway again. Every esp_now_send
      // pulls the radio back to the old channel, so the station's reconnect scan never finds an
      // access point and reboot_timeout restarts the board after 15 min.
      this->live_ready_.store(false);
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
                                              const float onsets[bands::STEPS_PER_HOP * bands::NUM_ONSET_BANDS],
                                              const float chroma[bands::NUM_CHROMA]) {
  if (!this->live_ready_.load())
    return;
  float dbfs[bands::NUM_BANDS];
  for (size_t i = 0; i < bands::NUM_BANDS; i++)
    dbfs[i] = bands::to_dbfs_float(frame_ms[i]);
  // Flags bit 0: the frame was cut on the shared clock, so its grid is real. Bit 2: the chroma are
  // whitened (v2), so the analysis takes the v2 map's bias.
  uint8_t flags = grid >= 0 ? bands::LIVE_FLAG_CLOCK : 0x00;
  if (this->chroma_map_ != nullptr)
    flags |= bands::LIVE_FLAG_CHROMA_V2;
  uint8_t frame[bands::LIVE_TYPE1];
  const uint32_t send_tsf = this->live_tsf_();
  // Every attempt takes a number, so the receiver sees a refused frame as a gap.
  const size_t len = bands::encode_live_type1(frame, this->live_seq_type1_++, bands::grid_steps(grid, (int64_t) HOP),
                                              send_tsf, flags, dbfs, onsets, chroma);
  this->live_send_(frame, len);
}

uint32_t AudioSpectrumComponent::live_tsf_() {
  const int64_t start = esp_timer_get_time();
  const uint32_t tsf = (uint32_t) esp_wifi_get_tsf_time(WIFI_IF_STA);
  this->radio_wait_us_ += (uint64_t) (esp_timer_get_time() - start);
  return tsf;
}

bool AudioSpectrumComponent::live_send_(const uint8_t *data, size_t len) {
  if (!this->live_ready_.load())
    return false;
  const int64_t start = esp_timer_get_time();
  const esp_err_t err = esp_now_send(this->live_gateway_.data(), data, len);
  this->radio_wait_us_ += (uint64_t) (esp_timer_get_time() - start);
  if (err != ESP_OK) {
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

// Spectrum fine: thirds 0-9 the fine path's mean of the period, 10-30 the 48 kHz path's.
void AudioSpectrumComponent::publish_fine_(uint32_t now) {
  if (this->spectrum_fine_sensor_ == nullptr || now - this->last_fine_ms_ < FINE_INTERVAL_MS)
    return;
  this->last_fine_ms_ = now;
  uint32_t fine_frames, main_frames;
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    std::memcpy(this->fine_copy_, this->fine_period_ms_, sizeof(this->fine_copy_));
    std::memcpy(this->main_copy_, this->main_period_ms_, sizeof(this->main_copy_));
    fine_frames = this->fine_period_frames_;
    main_frames = this->main_period_frames_;
    std::memset(this->fine_period_ms_, 0, sizeof(this->fine_period_ms_));
    std::memset(this->main_period_ms_, 0, sizeof(this->main_period_ms_));
    this->fine_period_frames_ = 0;
    this->main_period_frames_ = 0;
  }
  // No frame (the microphone stopped): no publish, as for Spectrum.
  if (!bands::combine_fine(this->fine_copy_, fine_frames, this->main_copy_, main_frames, this->combined_))
    return;
  for (size_t i = 0; i < bands::NUM_BANDS; i++)
    this->dbfs_[i] = bands::to_dbfs(this->combined_[i]);
  const size_t len = bands::format_csv(this->dbfs_, bands::NUM_BANDS, this->csv_, sizeof(this->csv_));
  this->spectrum_fine_sensor_->publish_state(this->csv_, len);
}

void AudioSpectrumComponent::publish_slow_(uint32_t elapsed_ms) {
  uint32_t frames, fine_frames;
  uint64_t busy_us;
  uint64_t stages[STAGES];
  uint64_t radio_us;
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    std::memcpy(this->slow_copy_, this->slow_ms_, sizeof(this->slow_ms_));
    std::memset(this->slow_ms_, 0, sizeof(this->slow_ms_));
    frames = this->slow_frames_;
    this->slow_frames_ = 0;
    std::memcpy(this->fine_copy_, this->fine_slow_ms_, sizeof(this->fine_copy_));
    std::memset(this->fine_slow_ms_, 0, sizeof(this->fine_slow_ms_));
    fine_frames = this->fine_slow_frames_;
    this->fine_slow_frames_ = 0;
    busy_us = this->busy_us_;
    this->busy_us_ = 0;
    std::memcpy(stages, this->stage_cycles_, sizeof(stages));
    std::memset(this->stage_cycles_, 0, sizeof(this->stage_cycles_));
    radio_us = this->radio_us_;
    this->radio_us_ = 0;
  }
  // The minute's mean per third, 31.5-125 Hz octaves from the fine path's thirds (section 1a).
  double octave_ms[bands::NUM_OCTAVES] = {};
  const bool any = bands::combine_fine(this->fine_copy_, fine_frames, this->slow_copy_, frames, this->combined_);
  if (any)
    bands::octaves_from_bands(this->combined_, octave_ms);
  for (size_t j = 0; j < bands::NUM_OCTAVES; j++) {
    if (this->octave_sensors_[j] == nullptr)
      continue;
    // A minute without frames has no level; NAN says so instead of a -120 dB that looks real.
    this->octave_sensors_[j]->publish_state(any ? bands::to_dbfs(octave_ms[j]) : NAN);
  }
  if (this->load_sensor_ != nullptr) {
    this->load_sensor_->publish_state((float) ((double) busy_us / ((double) elapsed_ms * 1000.0) * 100.0));
  }
  this->publish_reverberation_();
  // In bytes on ESP-IDF: what the worker's 8 KB stack has never used since boot. INFO for the
  // bench; a WARN (the package's logger level) when the margin is thin.
  const unsigned stack_free = (unsigned) uxTaskGetStackHighWaterMark(this->worker_handle_);
  if (stack_free < WORKER_STACK_WARN) {
    ESP_LOGW(TAG, "Worker stack: only %u bytes never used of %" PRIu32, stack_free, WORKER_STACK);
  } else {
    ESP_LOGI(TAG, "Worker stack: %u bytes never used of %" PRIu32, stack_free, WORKER_STACK);
  }
  // Each stage's time per second of the minute, for the bench (cpu-load-analysis F0). Wall time in
  // cycles: preemption by a higher-priority task lands in the stage it interrupts. radio is the TSF
  // reads' and ESP-NOW sends' time, which Spectrum load leaves out; total is the worker's timed
  // windows with it.
  const double cycles_per_us = (double) esp_rom_get_cpu_ticks_per_us();
  auto us_s = [&](Stage s) {
    return (unsigned) ((double) stages[s] / cycles_per_us * 1000.0 / (double) elapsed_ms + 0.5);
  };
  ESP_LOGI(TAG,
           "stages us/s: dec=%u env=%u lev=%u fft=%u bands=%u fft2=%u bands2=%u ons=%u frames=%u radio=%u total=%u",
           us_s(STAGE_DEC), us_s(STAGE_ENV), us_s(STAGE_LEV), us_s(STAGE_FFT), us_s(STAGE_BANDS), us_s(STAGE_FFT2),
           us_s(STAGE_BANDS2), us_s(STAGE_ONS), us_s(STAGE_FRAMES),
           (unsigned) ((double) radio_us * 1000.0 / (double) elapsed_ms + 0.5), us_s(STAGE_TOTAL));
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

// Once a minute at most (from publish_slow_): each when a value moved by 0.02 s (SPEC-082
// Amendment 3).
void AudioSpectrumComponent::publish_reverberation_() {
  if (this->reverb_stats_ == nullptr ||
      (this->reverberation_sensor_ == nullptr && this->reverberation_bands_sensor_ == nullptr))
    return;
  {
    std::lock_guard<std::mutex> lock(this->mutex_);
    *this->reverb_copy_ = *this->reverb_stats_;
  }
  if (this->reverberation_sensor_ != nullptr) {
    const float value = this->reverb_copy_->reverberation();
    if (bands::reverb_due(value, this->reverb_published_)) {
      this->reverb_published_ = value;
      this->reverberation_sensor_->publish_state(value);
    }
  }
  if (this->reverberation_bands_sensor_ != nullptr) {
    // As the sensor: when a median T20 or EDT moved by 0.02 s; a new count alone waits.
    this->reverb_copy_->medians(this->bands_t20_, this->bands_edt_);
    if (bands::bands_due(this->bands_t20_, this->bands_edt_, this->bands_t20_published_, this->bands_edt_published_)) {
      const size_t len = this->reverb_copy_->format_bands(this->bands_json_, sizeof(this->bands_json_));
      if (len > 0) {
        std::memcpy(this->bands_t20_published_, this->bands_t20_, sizeof(this->bands_t20_));
        std::memcpy(this->bands_edt_published_, this->bands_edt_, sizeof(this->bands_edt_));
        this->reverberation_bands_sensor_->publish_state(this->bands_json_, len);
      }
    }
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
  if (this->fine_enabled_) {
    ESP_LOGCONFIG(TAG, "  Fine path: 48 -> 6 kHz (%u taps), FFT %u, bins %.2f Hz, every %u grid steps",
                  (unsigned) bands::Decimator8::TAPS, (unsigned) bands::BASS_FFT,
                  bands::BASS_RATE / (double) bands::BASS_FFT, (unsigned) bands::BASS_EVERY_STEPS);
  }
  LOG_TEXT_SENSOR("  ", "Spectrum fine", this->spectrum_fine_sensor_);
  if (this->decay_enabled_) {
    ESP_LOGCONFIG(TAG, "  Blind decay: octaves %d-%d of 0-%d (16 Hz-16 kHz)", this->range_.first_octave,
                  this->range_.last_octave, bands::DECAY_OCTAVES - 1);
  }
  LOG_SENSOR("  ", "Reverberation", this->reverberation_sensor_);
  LOG_TEXT_SENSOR("  ", "Reverberation bands", this->reverberation_bands_sensor_);
  if (this->levels_enabled_) {
    ESP_LOGCONFIG(TAG, "  Levels: A, C, K weighting, every 1 s; L90 of %d s; to Home Assistant every %d s",
                  bands::L90_SECONDS, bands::TEN_SECONDS);
  }
  LOG_SENSOR("  ", "C peak", this->c_peak_sensor_);
  LOG_SENSOR("  ", "Crest", this->crest_sensor_);
  LOG_SENSOR("  ", "Loudness", this->loudness_sensor_);
  LOG_SENSOR("  ", "Background", this->background_sensor_);
  LOG_SENSOR("  ", "Hum", this->hum_sensor_);
  LOG_SENSOR("  ", "Clipping", this->clipping_sensor_);
  ESP_LOGCONFIG(TAG, "  Microphone: %s", this->range_.bass ? "IM73D122 (type 2, 16 Hz-16 kHz)"
                                                                 : "other (no type 2, 31.5 Hz-8 kHz)");
  if (this->live_enabled_) {
    const uint8_t *mac = this->live_gateway_.data();
    ESP_LOGCONFIG(TAG, "  Live gateway: %02x:%02x:%02x:%02x:%02x:%02x (ESP-NOW, 24 Mbps)", mac[0], mac[1], mac[2],
                  mac[3], mac[4], mac[5]);
    LOG_SENSOR("  ", "Live frames sent", this->live_frames_sensor_);
  }
}

}  // namespace esphome::audio_spectrum

#endif  // USE_ESP32
