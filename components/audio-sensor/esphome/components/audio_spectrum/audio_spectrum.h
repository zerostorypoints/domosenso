#pragma once

#ifdef USE_ESP32

#include "bass_frame.h"
#include "board_type.h"
#include "chroma.h"
#include "clock_fit.h"
#include "decay_fit.h"
#include "decay_frame.h"
#include "decimator.h"
#include "frame_grid.h"
#include "levels.h"
#include "levels_frame.h"
#include "live_frame.h"
#include "onsets.h"
#include "publish_policy.h"
#include "spectrum_bands.h"

#include "esphome/components/microphone/microphone_source.h"
#include "esphome/components/ring_buffer/ring_buffer.h"
#include "esphome/components/sensor/sensor.h"
#include "esphome/components/text_sensor/text_sensor.h"
#include "esphome/core/component.h"

#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

#include <array>
#include <atomic>
#include <memory>
#include <mutex>

namespace esphome::audio_spectrum {

// The band maths and the publish rule live outside esphome:: so the host tests compile them
// without ESPHome.
namespace bands = ::audio_spectrum;

// Third-octave spectrum of a passive microphone source: a worker task runs the FFT and band sums,
// loop() publishes. The audio-sensor component's README describes the entities it feeds.
class AudioSpectrumComponent : public Component {
 public:
  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::AFTER_CONNECTION; }

  void set_microphone_source(microphone::MicrophoneSource *source) { this->microphone_source_ = source; }
  void set_spectrum_sensor(text_sensor::TextSensor *sensor) { this->spectrum_sensor_ = sensor; }
  void set_octave_sensor(size_t i, sensor::Sensor *sensor) { this->octave_sensors_[i] = sensor; }
  void set_load_sensor(sensor::Sensor *sensor) { this->load_sensor_ = sensor; }
  void set_spectrum_time_sensor(text_sensor::TextSensor *sensor) { this->spectrum_time_sensor_ = sensor; }
  void set_clock_sensor(text_sensor::TextSensor *sensor) { this->clock_sensor_ = sensor; }
  void set_rate_error_sensor(sensor::Sensor *sensor) { this->rate_error_sensor_ = sensor; }
  void set_onsets_sensor(text_sensor::TextSensor *sensor) { this->onsets_sensor_ = sensor; }
  // SPEC-082 section 1a: thirds 0-9 from the decimated fine path, 10-30 from the 48 kHz path.
  void set_spectrum_fine_sensor(text_sensor::TextSensor *sensor) { this->spectrum_fine_sensor_ = sensor; }
  // The live path (SPEC-084): every frame also goes out by ESP-NOW, unicast to this MAC. Not set:
  // no ESP-NOW at all.
  void set_live_gateway(const std::array<uint8_t, 6> &mac) {
    this->live_gateway_ = mac;
    this->live_enabled_ = true;
  }
  void set_live_frames_sensor(sensor::Sensor *sensor) { this->live_frames_sensor_ = sensor; }
  // SPEC-082 Amendment 3, type 3: the median T20 at 500 Hz and 1 kHz, and per octave as JSON.
  void set_reverberation_sensor(sensor::Sensor *sensor) { this->reverberation_sensor_ = sensor; }
  void set_reverberation_bands_sensor(text_sensor::TextSensor *sensor) { this->reverberation_bands_sensor_ = sensor; }
  // SPEC-082 Amendment 3, type 4: levels and background, to Home Assistant every 10 s.
  void set_c_peak_sensor(sensor::Sensor *sensor) { this->c_peak_sensor_ = sensor; }
  void set_crest_sensor(sensor::Sensor *sensor) { this->crest_sensor_ = sensor; }
  void set_loudness_sensor(sensor::Sensor *sensor) { this->loudness_sensor_ = sensor; }
  void set_background_sensor(sensor::Sensor *sensor) { this->background_sensor_ = sensor; }
  void set_hum_sensor(sensor::Sensor *sensor) { this->hum_sensor_ = sensor; }
  void set_clipping_sensor(sensor::Sensor *sensor) { this->clipping_sensor_ = sensor; }
  // The home's SPL offset (a `homeassistant` sensor of input_number.<id_prefix>_spl_offset): type 4
  // and the level sensors are dB SPL by it; unknown (Home Assistant not connected yet) is 0.
  // An unavailable input_number keeps the last finite offset: the levels must not drop to dBFS.
  void set_spl_offset_source(sensor::Sensor *source) {
    source->add_on_state_callback(
        [this](float value) { this->spl_offset_.store(bands::spl_offset_update(this->spl_offset_.load(), value)); });
  }
  // The board's microphone, from its package (codegen): the IM73D122 (PDM) board measures 16 Hz-
  // 16 kHz and sends type 2; any other covers 31.5 Hz-8 kHz and sends no type 2 (SPEC-082
  // Amendment 3). Before setup().
  void set_microphone(bands::Microphone mic) { this->range_ = bands::board_range(mic); }
  // From the Spectrum rate select's lambda; the frames gathered so far are dropped, so the first
  // publish after a change is not a mix of both rates.
  void set_profile(const bands::Profile &profile);

 protected:
  static void worker_task_(void *arg);
  void worker_loop_();
  void advance_(int64_t samples);
  void process_frame_(int64_t grid);
  void process_onsets_(int64_t grid, float onset_flux[bands::NUM_ONSET_BANDS]);
  // The fine path (SPEC-082 section 1a, Amendment 3 type 2): every new sample through the
  // decimator; on every 4th grid step the long FFT, type 2 and the fine thirds.
  void feed_fine_(const int16_t *samples, size_t count);
  void process_fine_(int64_t steps);
  // Type 3: the decays found since the last frame, after type 1 and 2 (SPEC-084).
  void send_decays_(int64_t steps);
  bool send_decay_(const bands::DecayEvent &e, uint16_t seq, int64_t steps);
  // Type 4: once a second, after types 1-3; the 10 s values for Home Assistant.
  void process_levels_(int64_t steps);
  void publish_levels_();
  void publish_reverberation_();
  void publish_fine_(uint32_t now);
  void update_clock_(uint32_t now);
  void publish_clock_state_(const char *state);
  void publish_fast_(uint32_t now);
  void publish_slow_(uint32_t elapsed_ms);
  void update_live_();
  void send_live_type1_(int64_t grid, const double frame_ms[bands::NUM_BANDS],
                        const float onsets[bands::STEPS_PER_HOP * bands::NUM_ONSET_BANDS],
                        const float chroma[bands::NUM_CHROMA]);
  // The one place a live frame of any type leaves; false when ESP-NOW is not ready or
  // refused it.
  bool live_send_(const uint8_t *data, size_t len);
  // The TSF time for a live frame's header. Its wait on the Wi-Fi driver, like esp_now_send's, is
  // left out of Spectrum load (radio_wait_us_).
  uint32_t live_tsf_();

  // Per-stage time (cpu-load-analysis F0): the worker's cycle counts per stage, logged once a minute
  // in us/s. Two cycle reads per stage and hop or chunk, never per sample. Wall time in cycles, like
  // Spectrum load: a higher-priority task (the microphone's, lwIP's) preempting a stage on core 1
  // lands in that stage.
  enum Stage : uint8_t {
    STAGE_DEC,     // decimator and its ring
    STAGE_ENV,     // octave envelopes, the sink and the decay detector
    STAGE_LEV,     // levels (A, C, K)
    STAGE_FFT,     // main window (int16 to float), FFT, bit reversal, power
    STAGE_BANDS,   // main band sums and, when live, the chroma
    STAGE_FFT2,    // fine window from the ring, FFT, bit reversal
    STAGE_BANDS2,  // fine power, hum, fine band sums
    STAGE_ONS,     // onsets: 4 x FFT 512 and flux
    STAGE_FRAMES,  // types 1-4: encode, TSF reads, ESP-NOW sends, the decays' and levels' bookkeeping
    STAGE_TOTAL,   // the worker's timed windows, radio waits included
    STAGES
  };
  uint32_t lap_(Stage stage, uint32_t since);

  microphone::MicrophoneSource *microphone_source_{nullptr};
  text_sensor::TextSensor *spectrum_sensor_{nullptr};
  sensor::Sensor *octave_sensors_[bands::NUM_OCTAVES]{};
  sensor::Sensor *load_sensor_{nullptr};
  text_sensor::TextSensor *spectrum_time_sensor_{nullptr};
  text_sensor::TextSensor *clock_sensor_{nullptr};
  sensor::Sensor *rate_error_sensor_{nullptr};
  text_sensor::TextSensor *onsets_sensor_{nullptr};
  sensor::Sensor *live_frames_sensor_{nullptr};
  text_sensor::TextSensor *spectrum_fine_sensor_{nullptr};
  sensor::Sensor *reverberation_sensor_{nullptr};
  text_sensor::TextSensor *reverberation_bands_sensor_{nullptr};
  sensor::Sensor *c_peak_sensor_{nullptr};
  sensor::Sensor *crest_sensor_{nullptr};
  sensor::Sensor *loudness_sensor_{nullptr};
  sensor::Sensor *background_sensor_{nullptr};
  sensor::Sensor *hum_sensor_{nullptr};
  sensor::Sensor *clipping_sensor_{nullptr};
  std::atomic<float> spl_offset_{NAN};

  bands::BoardRange range_{bands::board_range(bands::Microphone::OTHER)};

  // The live path. loop() brings ESP-NOW up and re-adds the peer after a roam; the worker sends.
  std::array<uint8_t, 6> live_gateway_{};
  bool live_enabled_{false};
  bool live_init_{false};            // esp_now_init done (loop() only)
  bool live_readd_{false};           // the access point changed or was lost: add the peer again
  uint32_t last_live_try_ms_{0};
  std::atomic<bool> live_ready_{false};
  std::atomic<uint32_t> live_sent_{0};    // since the last slow publish
  std::atomic<uint32_t> live_refused_{0};
  uint16_t live_seq_type1_{0};       // the worker's own; seq counts per type (SPEC-084 section 1)
  uint16_t live_seq_type2_{0};
  // type 3's is decay_out_'s: only a frame that went out takes one
  uint16_t live_seq_type4_{0};

  std::unique_ptr<ring_buffer::RingBuffer> ring_buffer_;
  std::unique_ptr<bands::BandMap> band_map_;
  // Live only: the type 1 frame's 12 pitch classes (SPEC-092 section 3a).
  std::unique_ptr<bands::ChromaMap> chroma_map_;
  TaskHandle_t worker_handle_{nullptr};

  // PSRAM, 16-byte aligned for esp-dsp's SIMD paths. Owned for the device's lifetime.
  int16_t *samples_{nullptr};   // the last FFT_SIZE samples, oldest first
  float *window_{nullptr};      // Hann, FFT_SIZE
  float *fft_{nullptr};         // FFT_SIZE complex: windowed input, then spectrum, then power in place
  float *fft_table_{nullptr};   // esp-dsp's radix-2 twiddles, FFT_SIZE floats
  bool fft_error_logged_{false};  // the worker logs a refused transform once
  float *onset_window_{nullptr};  // Hann, ONSET_FFT
  std::unique_ptr<bands::OnsetDetector> onsets_;
  int64_t end_index_{0};          // samples the frames have taken in (the worker's own)
  bands::SampleClock worker_clock_;  // the worker's copy of clock_ for the frame in hand

  // The fine path, the worker's own. Runs when something takes it: a gateway, Spectrum fine or the
  // octaves (their 31.5-125 Hz thirds come from it).
  bool fine_enabled_{false};
  bands::Decimator8 decimator_;
  float *dec_out_{nullptr};       // PSRAM, one push's outputs (at most FFT_SIZE / 8 + 1)
  float *dec_ring_{nullptr};      // PSRAM, the newest BASS_FFT decimated samples; dec_pos_ = oldest
  size_t dec_pos_{0};
  int64_t dec_count_{0};          // decimated samples since boot; sample m stands for input_index(m)
  uint32_t unclocked_frames_{0};
  std::unique_ptr<bands::BandMap> fine_map_;
  // The fine path's per-frame buffers, the worker's own: members, not on the worker's 8 KB stack.
  float bass_re_[bands::BASS_BINS]{};
  float bass_im_[bands::BASS_BINS]{};
  float bass_level_[bands::BASS_BINS]{};
  uint8_t bass_frame_[bands::LIVE_TYPE2]{};
  double fine_ms_[bands::NUM_BANDS]{};
  uint64_t feed_us_{0};           // the decimator's and the envelopes' time since the last frame
  uint64_t radio_wait_us_{0};     // this frame's TSF and ESP-NOW waits, out of Spectrum load
  uint64_t stage_work_[STAGES]{};  // the worker's cycles per stage since its last frame

  // Blind decay (type 3), the worker's own; PSRAM. Runs with a gateway or a reverberation sensor,
  // the octaves of range_ (octaves only, no per-bin decays). decay_out_: the events on their way to
  // the radio, with type 3's sequence number; a refused one is tried with the next frames, a few
  // times at most.
  bool decay_enabled_{false};
  bands::OctaveEnvelopes *envelopes_{nullptr};
  bands::DecayDetector *decay_{nullptr};
  bands::DecayOutbox decay_out_;
  uint8_t decay_frame_[bands::LIVE_TYPE3]{};

  // Levels and background (type 4), the worker's own. Run with a gateway or any of their sensors;
  // the samples go through Levels (PSRAM) as they are read, hum takes the fine path's spectra.
  bool levels_enabled_{false};
  bands::Levels *levels_{nullptr};
  bands::Hum hum_;
  bands::LevelsTen levels_ten_;
  uint8_t levels_frame_[bands::LIVE_TYPE4]{};

  // The shared time line (SPEC-082 Amendment 2). The microphone task leaves its newest
  // (sample count, esp_timer) pair in callback_pair_; loop() fits both lines and hands the worker
  // one SampleClock.
  std::mutex callback_mutex_;
  int64_t callback_count_{0};     // samples written to the ring buffer since boot
  int64_t callback_pair_index_{0};
  int64_t callback_pair_us_{0};
  // The TSF read waits on the Wi-Fi driver (0.2-1.3 ms on a board): paired with the time the call
  // started, a read is only ever late, so this line is a lower envelope too; the shortest wait is
  // the same on every board and cancels between them. 256 pairs: 25.6 s.
  bands::LinearFit<256> tsf_fit_{20000.0, 100, true};
  bands::LinearFit<256> sample_fit_{5000.0, 50, true};
  uint32_t last_tsf_ms_{0};
  uint32_t last_sample_pair_ms_{0};
  uint32_t last_bssid_ms_{0};
  uint32_t last_rate_ms_{0};
  uint8_t bssid_[6]{};
  bool have_bssid_{false};
  char clock_published_[40]{};   // the Clock state last published
  int64_t last_tsf_{0};           // the last TSF read, 0 when the radio had none
  uint32_t last_debug_ms_{0};
  bands::SampleClock clock_;      // guarded by mutex_

  // Shared between the worker (adds) and loop() (takes and resets).
  std::mutex mutex_;
  bands::Profile profile_{bands::NORMAL};
  double fast_ms_[bands::NUM_BANDS]{};
  double latest_ms_[bands::NUM_BANDS]{};  // the newest frame alone, for Mix::LATEST
  double slow_ms_[bands::NUM_BANDS]{};
  uint32_t fast_frames_{0};
  uint32_t slow_frames_{0};
  uint64_t busy_us_{0};
  uint64_t stage_cycles_[STAGES]{};  // since the last slow publish
  uint64_t radio_us_{0};             // the radio waits left out of busy_us_, since the last slow publish
  int64_t latest_grid_{-1};       // the newest frame's grid index, -1 without a clock
  bands::OnsetPeaks onset_peaks_;
  // Spectrum fine's period (fine thirds and 48 kHz thirds apart) and the octaves' fine thirds.
  double fine_period_ms_[bands::FINE_BANDS]{};
  uint32_t fine_period_frames_{0};
  double main_period_ms_[bands::NUM_BANDS]{};
  uint32_t main_period_frames_{0};
  double fine_slow_ms_[bands::FINE_BANDS]{};
  uint32_t fine_slow_frames_{0};
  bands::ReverbStats *reverb_stats_{nullptr};  // PSRAM; the worker adds, loop() copies
  bands::TenSeconds ten_seconds_;  // the newest 10 s, for loop() to publish
  bool ten_seconds_ready_{false};

  // loop()'s own copies, so publishing happens outside the lock and allocates nothing.
  double fast_copy_[bands::NUM_BANDS]{};
  double slow_copy_[bands::NUM_BANDS]{};
  float dbfs_[bands::NUM_BANDS]{};
  char csv_[256]{};
  char onsets_csv_[96]{};
  bands::OnsetPeaks onset_copy_;
  uint32_t last_fast_ms_{0};
  uint32_t last_slow_ms_{0};
  uint32_t last_fine_ms_{0};
  double fine_copy_[bands::FINE_BANDS]{};
  double main_copy_[bands::NUM_BANDS]{};
  double combined_[bands::NUM_BANDS]{};
  bands::ReverbStats *reverb_copy_{nullptr};   // PSRAM
  float reverb_published_{NAN};
  char bands_json_[256]{};
  float bands_t20_[bands::DECAY_OCTAVES]{};
  float bands_edt_[bands::DECAY_OCTAVES]{};
  float bands_t20_published_[bands::DECAY_OCTAVES]{NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN};
  float bands_edt_published_[bands::DECAY_OCTAVES]{NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN};
  static_assert(bands::DECAY_OCTAVES == 11, "one NAN per octave above");
};

}  // namespace esphome::audio_spectrum

#endif  // USE_ESP32
