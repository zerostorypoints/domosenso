# SPEC-082: Measurement firmware for the PDM audio-sensor board

- **Status:** approved 2026-12-12 (the owner, in session). Amendment 1 (below): approved 2026-12-12. Amendment 3: approved 2026-12-13.
- **Source:** a home owner, 2026-12-12, with several PDM boards and an Atom in one listening room
  (SPEC-080). The owner approved a measuring plan: a pink-noise calibration with a reference
  microphone and REW (no firmware change), then recorded sweeps, which need this firmware. The end
  goal is the real sound wave from synchronised raw audio; a shared radio clock for it is later work
  that this spec must not block.
- **Builds on:** SPEC-051 (the PDM board), SPEC-080 (several boards per area, the offset sensor's
  `spectrum` attribute), SPEC-028 Amendment 8 (the floor plan's sound map: sensor points with a
  height, speakers on the plan).

## Goal

A home with audio-sensor PDM boards gets, from the same boards and the same firmware:

1. **Better levels from the hardware it already has:** low third-octaves that are measured, not
   shared between two bands; a per-band calibration it sets in Home Assistant; an optional board
   timestamp on each published spectrum.
2. **Recorded audio on request:** Home Assistant (or a script through it) starts a capture of up to
   30 s on each board; each board serves its recording as a WAV with the board's clock stamp of the
   first sample, until the next capture. A measuring script aligns the boards' recordings by a
   chirp and computes each spot's impulse response, frequency response and reverberation time.

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant has no audio capture from an ESPHome microphone to a file, no third-octave
   analysis and no room measurement. Its ESPHome integration carries the new action and entities
   unchanged.
2. Any home with one or more audio-sensor boards gets truer levels; any home with two or more boards
   and REW can measure its room: **the component** (firmware, package, measuring tool).
3. Calibration values, board and speaker positions and the recordings stay in the home.

## What the hardware allows (facts, then what follows)

Read from the sources, 2026-12-12:

| fact | value | source |
|---|---|---|
| IM73D122 sensitivity | −26 dBFS ±1 dB at 94 dB SPL, 1 kHz, all modes | datasheet 1.00, Table 3 |
| SNR | 73 dB(A) at 3.072 MHz clock (72 at 2.4, 71 at 1.536, 69 at 768 kHz) | Table 3 |
| acoustic overload | 122 dB SPL (10 % THD); THD 0.5 % at 94, 1.0 % at 120 dB SPL | Table 3 |
| response | −3 dB at 20 Hz (LFRO), +3 dB at 19 kHz, resonance 37 kHz | Table 3 |
| group delay | 60 µs at 250 Hz, 7 µs at 1 kHz | Table 3 |
| startup | 20 ms to ±0.5 dB, 50 ms to ±0.2 dB | Table 6 |
| PDM clock on the S3 at 48 kHz | 64 × fs = **3.072 MHz** (`I2S_PDM_DSR_8S`, `I2S_LL_PDM_BCK_FACTOR` 64): the microphone's high-performance mode, the 73 dB(A) condition | ESP-IDF 5.5.5 `i2s_pdm.c`, `hal/esp32s3/i2s_ll.h` |
| PCM width | the S3's hardware PDM-to-PCM filter gives **16 bit**; ESPHome's `i2s_audio` forces 16 bit for PDM | IDF `I2S_PDM_RX_SLOT_PCM_FMT_DEFAULT_CONFIG`, ESPHome 2026.9.1 `i2s_audio_microphone.cpp` |
| raw PDM | the S3 can also read the raw bit stream (`I2S_PDM_DATA_FMT_RAW`); a software filter then makes PCM | IDF `i2s_pdm.h` |
| DC correction | ESPHome's one-pole high-pass (shift 10: about 7.5 Hz at 48 kHz) runs in q31 and writes the result back as 16 bit | ESPHome `i2s_audio_microphone.cpp` |
| memory | 8 MB octal PSRAM; today's spectrum worker holds about 170 KB of it (1 s ring buffer, four FFT buffers) | `audio_spectrum.cpp` |
| cores | the spectrum worker runs on core 1 at priority 2; Wi-Fi and lwIP on core 0 | `audio_spectrum.cpp` |

What follows (arithmetic; marked inference where the board is not measured yet):

- **Clock and sample rate stay.** 48 kHz already puts the microphone in its best mode. 96 kHz would
  need a 6.144 MHz clock, outside every mode (max 5.04 MHz); `pdm_dsr: 16` the same.
- **Full scale and the nominal offset.** The datasheet's dBFS refers to a full-scale sine; the
  firmware's dBFS refers to `32768²` mean square, where a full-scale sine reads −3.0 dB. So 94 dB SPL
  reads about −29 dB, and the **nominal SPL offset is about +123 dB** (±1 dB part tolerance), if the
  S3's PDM-to-PCM filter has unity gain (inference; the pink-noise calibration measures it).
- **Noise floor.** The microphone's self-noise is 94 − 73 = 21 dB(A) SPL, about −102 dB(A) in the
  firmware's units. 16-bit rounding adds white noise of −101 dB (LSB²/12 over 0–24 kHz), and
  ESPHome's DC filter rounds to 16 bit a second time: together about −98 dB. **The broadband floor is
  set by the 16-bit path, about 5 dB above the microphone's own** (−96.5 against −102; inference
  from arithmetic). Per third-octave below 1 kHz the rounding noise is 20 dB or more under the
  microphone's (a 23 Hz wide band holds 1/1000 of the white noise), so the spectrum's low bands lose
  nothing to 16 bit.
- **Bit depth.** More than 16 bit needs raw PDM and a software decimation filter (CIC and FIR,
  3.072 Mbit/s to 48 kHz): a microphone driver of our own, and ESPHome's `sound_level` would no longer
  share it. Estimated 15–25 % of one core (inference, not measured). **Not proposed here**; the
  cheaper step is to drop the second rounding (below), measured on the bench.

## Part 1: the spectrum on the better hardware

### 1a. Fine low bands (decimated long FFT)

Today: 4096 points at 48 kHz, bins 11.7 Hz wide. The 20 Hz third (17.8–22.4 Hz) and the 25 Hz third
(22.4–28.2 Hz) both come from bin 2; with the Hann window's ±1-bin spread, the thirds from 20 to
50 Hz are smeared over each other.

Proposed: a second path in the same worker. The 48 kHz stream is low-pass filtered and decimated by
8 to 6 kHz (a 97-tap FIR, esp-dsp `dsps_fird_s16` or float equivalent: ripple < 0.1 dB to 250 Hz and
≥ 80 dB above 3 kHz, which 32 taps do not reach; measured ≤ 0.001 dB and ≥ 87 dB for about 1 % of a
core), then a **4096-point FFT at 6 kHz: bins 1.46 Hz,
window 683 ms, hop 341 ms** (50 % overlap). The 20 Hz third gets 3 bins, the 31.5 Hz third 5, the
160 Hz third 25. It reuses the same FFT size, so esp-dsp's single global radix-2 table stays valid
(the reason the worker refuses a second size, `audio_spectrum.cpp`).

The fine path feeds **thirds 20–160 Hz** (band index 0–9); the thirds from 200 Hz up stay on the
4096-point 48 kHz path (the 200 Hz third has 4 bins there).

Where it goes, keeping the live spectrum's latency (README, Latency: the bass hit is what the
visual follows):

| output | today | proposed |
|---|---|---|
| `Spectrum` (31 values, eco/normal/fast) | all from the 48 kHz FFT | **unchanged** (a 683 ms window would delay a bass hit by about 300 ms) |
| `Octave 31.5 / 63 / 125 Hz` (1-minute Leq) | from the 48 kHz FFT | their thirds from the fine path (a minute's mean has no latency to lose) |
| new `Spectrum fine` (31 values, CSV like `Spectrum`) | — | thirds 0–9 from the fine path, 10–30 from the 48 kHz path, the mean of the last 1 s, published every 1 s |

Cost: one long FFT every 341 ms beside 23 short ones a second, about **+13 % FFT work**; the
decimating FIR, 192 k multiply-adds a second, well under 1 % of a core (inference; the `Spectrum
load` sensor proves it). PSRAM: decimated frame, window and complex buffer, about **64 KB**. API: one
more state change a second per board.

### 1b. Per-band calibration offsets (in Home Assistant)

Kept with the SPL offset in Home Assistant, as today, so calibrating needs no flash. The board
publishes dBFS; Home Assistant holds per board:

- `input_text.<id_prefix>_band_offsets`: 31 values in dB, CSV (at most 31 × 6 = 186 characters,
  within the 255 limit); empty means 0 everywhere;
- the attribute `band_offsets` (a list of 31 numbers) on `sensor.<id_prefix>_spl_offset`, so a
  consumer reads the broadband offset, the board's spectrum entity (SPEC-080 Amendment 1) and the
  band corrections from one entity.

A band's SPL is `dBFS + spl_offset + band_offsets[i]`. Measured with the reference microphone next
to the board and pink noise: REW's third-octave RTA of the reference against the board's `Spectrum
fine` (the measuring tool's `calibrate`, below). The datasheet gives −3 dB at 20 Hz and +3 dB at
19 kHz (its response curve in between was not read here); the offsets should matter mostly at
20–25 Hz, above 12.5 kHz and for the S3's filter, whose response is not documented (inference).

Consumers (the cards, the floor plan's sound map) apply the offsets once they read them; until
then they behave as today. Changing those consumers is their components' work, not this spec.

Implemented 2026-12-12: the helper, the attribute (also on `sensor.music_spl_offset`), the
measuring tool's writes, and audio-sensor's own ambient wave card, which adds them to a spectrum
whose `offset` is an offset sensor. The floor plan's sound map is its component's step.

### 1c. Board timestamps on published spectra (opt-in)

`Spectrum`'s CSV must stay 31 values (`sources.js` refuses any other count), so the stamp is its
own entity:

- `text_sensor` **Spectrum time**: the board's wall clock (Unix ms) of the newest frame's last
  sample, published in the same `loop()` pass just before `Spectrum`, so both leave in one API batch
  (`batch_delay: 10ms`);
- `switch` **Stamp spectra**: off after a boot and off by itself after an hour, like Live tracking;
  nothing is published while it is off;
- the wall clock: ESPHome `time: platform: sntp`, servers from the substitution `sntp_servers`
  (ESPHome's defaults if unset; a home points it at its router). SNTP on a LAN is good to a few ms
  (inference), well inside an 85 ms frame.

Cost: up to 12 more state changes a second per board while on, nothing while off.

### 1d. One rounding fewer (bench experiment, kept only if it wins)

Set `correct_dc_offset: false` on the PDM microphone and remove DC in float inside the worker (the
FFT never reads bin 0; the high-pass then lives in the capture path too). Expected: broadband
floor about 1.5–2 dB lower (inference). Risk: ESPHome's `sound_level` then sees the PDM filter's DC,
if it has any; the bench measures the 1-second level in a quiet room with and without. Kept only if
the floor drops and the levels with sound do not move.

## Part 2: `audio_capture`

A new ESPHome component in `components/audio-sensor/esphome/components/audio_capture/`, loaded by a
new package `esphome/audio-sensor-capture.yaml`, PDM board only in this spec.

### On the board

- **Tap:** a passive `MicrophoneSource` with its own data callback, like `audio_spectrum`. The
  1-second `sound_level` meter keeps the microphone running; the spectrum is untouched (verified by
  its `Spectrum load` and publish rate staying equal during a capture).
- **Buffer:** `max_duration` (config, default 30 s, at most 60 s) × 48 000 × 2 bytes, allocated
  **once in `setup()`** in PSRAM: 2.88 MB at 30 s (5.76 MB at 60 s), plus 44 bytes of WAV header in
  front, so the WAV is served straight from the buffer. **16-bit mono**: the draft's 32-bit container
  would double the memory for bits the hardware never delivers.
- **Start:** an API action
  `capture(seconds: int, id: string)`, in Home Assistant `esphome.<node>_capture`. `id` matches
  `[a-z0-9-]{8,64}`; `seconds` 1 to `max_duration`. Refused (state `failed`, reason logged) while a
  capture is recording or with bad arguments. The action responds (`api.respond`, ESPHome 2026.9.1
  `supports_response`) with `{id, url, seconds}`.
- **Recording:** the callback copies each chunk into the buffer from the first chunk after the
  start until `seconds × 48 000` samples are in; it runs in the microphone task, so the copy is a
  `memcpy` and nothing else.
- **The sample clock** (the part the later shared clock builds on): the component counts every
  sample the callback has seen since boot (`uint64`). For each capture it records:
  - `first_sample_index`: the count at the capture's first sample;
  - `callback_us`: `esp_timer_get_time()` at the start of the callback that delivered it, and
    `chunk_samples`, so `first_sample_us ≈ callback_us − chunk_samples / fs`; the DMA's own delay
    is a constant per board, unknown (inference) — the chirp removes it;
  - `wall_ms`: the SNTP wall clock at `callback_us`, for a coarse first alignment (±10 ms,
    inference) that narrows the chirp search;
  - `samples_expected` from `esp_timer` against `samples_received`: a gap means the microphone task
    dropped DMA buffers; such a capture is marked `incomplete`.
  The I2S clock and `esp_timer` come from the same crystal, so this does not see the crystal's
  error against another board or REW's sound card (±10–20 ppm, about 0.2–0.4 ms over 20 s,
  inference): the closing chirp measures it (below).
- **State:** `text_sensor` **Capture** (diagnostic): `idle`, `recording <id>`, `ready <id>`,
  `failed <reason>`.
- **Serving:** ESPHome's `web_server_base` on port 80 (no `web_server` UI), handlers
  `GET /capture/<id>.wav` (`audio/wav`, 48 kHz mono 16 bit) and `GET /capture/<id>.json` (the
  metadata above, the firmware version, `state`, `sample_rate`, `seconds`, `incomplete`). Another
  `id` is 404; until `ready` the JSON carries the state and the WAV is 409. The response is sent in
  chunks of at most 8 KB read from PSRAM, never copied whole into heap: ESPHome's
  `AsyncResponseStream` buffers its body, so the handler uses the request's `httpd_req_t` with
  `httpd_resp_send_chunk` (to verify at implementation). The recording stays until the next capture
  or a reboot.
- **Access:** the LAN only, no authentication; the `id`, chosen by the caller, is the only key
  (callers use a random 128-bit hex id). A home that wants more adds `web_server_base` basic auth
  in its device file (the handler registers with `add_handler`, which respects it).

Cost: PSRAM 2.88 MB at the default (of 8 MB; with Part 1 and today's worker about 3.1 MB in use).
CPU: a `memcpy` of 96 KB/s while recording; serving a 2.88 MB WAV takes the httpd task on core 0
for about 2–3 s on Wi-Fi (inference), the spectrum worker on core 1 unaffected. Flash: the web
server and SNTP, tens of KB of 16 MB.

### Not blocking the shared clock (later)

The sample index is the board's sample clock. A later spec maps it to a shared time: ESP-NOW
beacons from one board give each board `(beacon_id, esp_timer_us)` pairs; with the capture's
`(first_sample_index, first_sample_us)` pairs any sample lands on the shared time line. The action
keeps room for a scheduled start (`start_index` or `start_us`, a later optional field); this spec
neither adds it nor reserves a name others depend on.

## Part 3: the measuring tool (Mac side)

A Python tool in the component, `components/audio-sensor/measure/room_measure.py`, run with
`uv run` (inline dependencies: numpy, scipy, httpx, soundfile). Subcommands print one line per
action and end with `ok` or `FAIL <reason>`, like `domosenso`.

| subcommand | does |
|---|---|
| `stimulus --out <wav>` | writes the play file: chirp from the left speaker, 0.5 s, chirp from the right, 0.5 s, REW's sweep (or the tool's own, below), 1 s, closing chirp from the first speaker; chirps 50 ms, 2–8 kHz, log |
| `capture --home <dir> --boards <device>... --seconds <n> --out <run dir>` | calls `esphome.<node>_capture` on each board through Home Assistant's REST API (the home's target token), waits for `ready`, downloads `.wav` and `.json` |
| `align --run <dir> --plan <floorplan.json> [--temperature <°C>]` | finds each chirp per board (matched filter, sub-sample peak), solves each board's offset and clock ratio, writes the aligned recordings |
| `deconvolve --run <dir> [--rew <url>]` | each aligned sweep → impulse response, through REW's API (default `http://127.0.0.1:4735`) |
| `report --run <dir>` | per board: impulse response (WAV), frequency response, arrival time, RT60 per octave (T20/T30); `run.json` with all of them and the residuals |
| `calibrate --board <device> --rew <url>` | pink noise playing, the reference microphone beside the board: REW's third-octave RTA against the board's `Spectrum fine` and broadband level → the SPL offset and 31 band offsets, printed for the owner to set |

**Alignment.** Positions come from the floor plan (SPEC-028): each board is a point by its
`device_id`, with `z` (default 0.8 m); speakers are `floors[].speakers` (Amendment 8). For board
*b* and speaker *s*, the chirp arrives at sample `n_bs`; with `d_bs = |p_s − p_b|` and
`c = 331.3 + 0.606·T` m/s, the board's start time on the shared line (time zero = the first chirp's
emission) is `τ_b = n_bs / fs − d_bs / c − t_s` (`t_s` the chirp's offset in the play file). Two
speakers give two equations per board: their difference checks the plan (a residual over 0.3 ms
says a position is about 10 cm off, reported, not hidden). The closing chirp gives each board's
clock ratio against the play file; the recording is resampled by it before deconvolution. Plan
error dominates: 5 cm is 0.15 ms (7 samples), still well under a millisecond.

**Deconvolution.** Primary: REW's API, importing each aligned sweep recording against the sweep REW
generated (`import sweep recording`), then reading the impulse response and REW's decay (RT60)
analysis. Fallback, without REW: the tool's own exponential sweep and its inverse filter (Farina),
so a home without REW Pro can still measure (that REW's automated sweeps need a Pro licence is
read from the `rew` tools' description, not verified). The parameters REW's import needs (sweep
file, timing reference) are checked at implementation.

What a home writes from the report (RT60 per band into the sound map, the measured responses as
the map's starting gains) is that home's or the floor plan's work, not this tool's.

## Devices

- Required for Part 2: `esp32-s3-im73d122` (SPEC-051). Part 1a and 1c live in `audio_spectrum` and
  the common package, so the Atom gets them with its next flash too (its spectrum path is the same).
- Recommended for Part 3: a measurement microphone with a calibration file and REW with its API
  enabled (the version that offers sweep-recording import is checked at implementation).
- Tested: nothing yet. Assumed: PSRAM free as computed; PDM filter gain near unity; SNTP accuracy.

## Integrations

ESPHome 2026.9.1 (firmware, through the core ESPHome integration; the action appears as a Home
Assistant action of the device). No HACS. A human flashes each board; a human sets the offsets.

## Inputs

| field | type | default | note |
|---|---|---|---|
| `sensors[].capture` | bool | false | PDM board only (rejected on the Atom, like `oled`); adds the capture package to a new device file |
| `sensors[].capture_seconds` | int | 30 | `max_duration`, 1–60; with `capture` only |
| `sntp_servers` | list of str | ESPHome's defaults | for 1c and the capture's wall clock |

Example (fictional): `{room: lounge-left, area: Lounge, board: esp32-s3-im73d122, label: "Lounge ·
left", capture: true}`.

## Provides

| id | what | stability |
|---|---|---|
| `sensor.<device>_spectrum_fine` | 31 thirds, CSV, every 1 s | additive, then stable |
| `sensor.<device>_spectrum_time`, `switch.<device>_stamp_spectra` | 1c | additive |
| `sensor.<device>_octave_*` | same entities; the three lowest more exact | stable (meaning unchanged) |
| `sensor.<device>_capture`, action `esphome.<device>_capture` | Part 2 | additive, then stable |
| `http://<board>/capture/<id>.wav`, `.json` | Part 2; the JSON's fields | additive, then stable |
| `input_text.<id_prefix>_band_offsets`; attribute `band_offsets` on `sensor.<id_prefix>_spl_offset` | 1b | additive |

Consumes: the floor plan's plan file (`floors[].points`, `z`, `floors[].speakers`), read by the
tool only.

## Artifacts and ownership

| artifact | layer |
|---|---|
| `esphome/components/audio_spectrum/` (fine path, stamp), `esphome/components/audio_capture/` | managed (remote ESPHome package at the tag) |
| `esphome/audio-sensor-common.yaml` (fine sensor, SNTP, stamp switch), `esphome/audio-sensor-capture.yaml` | managed |
| `templates/package.yaml.j2` (band offsets helper and attribute) | managed (rendered package) |
| `esphome/device.yaml.j2` (the capture package line) | instance, written once; existing files are edited by hand |
| `measure/room_measure.py`, its tests | catalog tool |
| recordings, run reports, offsets | the home (not committed to the catalog) |

## Compatibility

Additive. Existing entities keep ids and formats; the three lowest octave sensors read a few dB
differently where the old smeared bins over- or under-read (to be shown on the bench, noted in
`UPGRADE.md`). An existing PDM board's thin file gets the capture package only by hand (the
`UPGRADE.md` entry shows the line). `docs/COMPATIBILITY.md` gains the HTTP paths, the action and the
JSON fields. The version and the release are the maintainer's call.

## Tests

- Host (pytest, `tests/test_audio_spectrum_bands.py` and new `tests/test_audio_capture.py`): the
  fine band map (bins per third at 1.46 Hz, thirds 0–9 from the fine path), the decimating FIR's
  response (passband to 180 Hz flat within 0.1 dB, alias attenuation ≥ 60 dB), a sine at each low
  third lands in its band only; the WAV header and JSON from a std-only helper; the id and seconds
  validation; the sample-index stamp maths.
- `tests/test_audio_sensor_render.py`: `capture` on PDM renders the package line, on the Atom fails;
  band offsets helper and attribute.
- The tool: chirp detection and the alignment solver on synthetic recordings (known positions,
  offsets, a 15 ppm clock error) recover offsets within 1 sample; the Farina fallback recovers a
  synthetic impulse response.
- `esphome-check` (config and compile, ESPHome 2026.9.1): PDM, PDM with OLED, PDM with capture, Atom.
- Bench (the owner flashes, after a go-ahead): 60 s per spectrum rate with and without a capture
  running (publish rate and load unchanged); a 30 s capture downloaded twice, byte-equal; a quiet
  room's floor with and without 1d; two boards side by side record one chirp, aligned within
  2 samples after `align`.

## Out of scope

- More than 16 bit (raw PDM and our own decimation), a new sample rate.
- Streaming audio live, the shared radio clock, a scheduled synchronous start (later specs).
- Capture on the Atom (it has PSRAM; whether its ES8311 path takes a second tap is not checked).
- Changing the cards or the floor plan to apply band offsets or read stamps.

## Open questions

1. The fine thirds feed `Spectrum fine` and the octaves only, not the live `Spectrum`, to keep its
   bass latency. Should the live spectrum take them too, at about 300 ms more bass delay?
2. `capture_seconds` default 30 s (2.88 MB): enough for chirps and one 10–15 s sweep per speaker.
   Longer captures for several sweeps in one run?
3. The measuring tool in the catalog component (proposed) or in the home: it is useful to any home
   with two boards and REW, so the catalog.
4. 1d (DC removal moved into the worker): keep it as a bench experiment, or leave it out.

Decided 2026-12-12: the owner had no preference, so the proposals stand: (1) the live `Spectrum`
keeps the 48 kHz path; (2) 30 s; (3) the catalog; (4) 1d stays a bench experiment.

## Amendment 1 (measuring without REW)

- Status: approved 2026-12-12 (the owner, in session). Source: the owner, 2026-12-12: play the
  sweep, pink noise and other signals from Home Assistant on the home's own player (UPnP, for
  example), capture them on the boards and compare later, all in one tool, without REW.
- **Change:** the measuring tool (Part 3) plays its stimuli itself, through a Home Assistant media
  player, and records the reference microphone itself. REW becomes optional (a viewer: the tool can
  still hand it impulse responses).

**Playback.** Any `media_player` with `PLAY_MEDIA` (a UPnP/DLNA renderer, a streamer's own
integration, Roon): `media_player.play_media` with `media_content_id` = the URL of a WAV that the
tool serves from its own HTTP server on the Mac (LAN address, a free port, `Range` requests
answered, as renderers fetch in pieces). Nothing is copied to Home Assistant. `media_player.media_stop`
ends it, also on Ctrl-C or an error; a player without `STOP` gets `media_pause`, and one with
neither (Home Assistant's DLNA renderer, verified on a home's streamer) a 2 s silent clip played
over the noise. A failed stop never hides the error that came before it. The tool never sets the volume: the owner sets it low before
the first run, and the tool stops playback when the reference microphone reads over
`--max-spl` (default 90 dB SPL). Each call is a write to the home's Home Assistant (the home's
boundaries apply).

**Stimuli** (48 kHz WAV, 2 s fade-in and fade-out; the renderer may resample, inference):

| stimulus | content | used by |
|---|---|---|
| `pink` | pink noise 20 Hz–20 kHz, −20 dBFS RMS, 30–120 s | calibration, known-source fit |
| `sweep` | the chirps of Part 3, then a log sweep 20 Hz–20 kHz of 10–15 s per speaker, a closing chirp | impulse responses (capture firmware) |
| `silence` | nothing played; records the floor | noise floor of the boards and the reference |
| `tone <Hz>` | a sine, for a quick level check | checks |

**Reference microphone.** A USB measurement microphone on the Mac, recorded by the tool through
CoreAudio (`sounddevice`), with its calibration file (sensitivity line and frequency curve, the
format the makers ship). The tool computes third-octave levels with the firmware's band edges
(`spectrum_bands.h` ported to Python, a test keeps both equal).

**Boards without the capture firmware** (works with today's firmware): the tool subscribes to each
board's `Spectrum` over Home Assistant's websocket (read-only), and takes the energy mean per band
over the stimulus window minus the fades. With the capture firmware, the board's WAV replaces it.

**Subcommands** (replacing Part 3's table where they differ):

| subcommand | does |
|---|---|
| `play <stimulus> --player <entity> [--seconds n]` | serves and plays one stimulus, stops it |
| `calibrate --player <entity> --boards <device>... --reference <device> --cal <file> [--seconds 60]` | plays `pink` (and `silence` first), records the reference, averages each board's spectrum; per board: the broadband SPL offset (Z-weighted reference level minus the board's level over the same window) and 31 band offsets, with the spread across the window; writes `calibration.json` and prints them. `--apply` writes the broadband offsets to the boards' `input_number.<id_prefix>_spl_offset` (a write: only after the owner's go-ahead); band offsets wait for Part 1b's helper |
| `sweep --player <entity> --boards <device>... [--reference ...]` | plays `sweep` while the boards capture (capture length = stimulus + a 5 s margin for the player's start delay, which is unknown and seconds long on UPnP, inference); records the reference too; then `align`, `deconvolve` (the tool's own Farina inverse filter, now primary), `report` |

**Timing.** The player's start delay is not known, so nothing relies on it: the chirps align the
boards and the reference recording alike (the reference becomes one more aligned channel, with its
own impulse response at its spot).

**Where it runs.** On the Mac the reference microphone is plugged into; it must reach Home
Assistant and be reachable by the player on its HTTP port (macOS may ask to allow incoming
connections once).

- **Compatibility:** none; a tool, nothing rendered changes.
- **Tests:** stimulus generation (pink: slope −3 dB per octave within 0.5 dB per third from 25 Hz
  to 16 kHz; sweep: the inverse filter's product is a pulse); the HTTP server answers `Range`; the
  calibration-file parser; band levels from a synthetic recording equal the firmware's maths;
  `calibrate` end to end against a fake Home Assistant (websocket spectra, `play_media` and
  `media_stop` called once each, `--apply` writes only with the flag); the `--max-spl` stop.
- **Out of scope:** controlling the player's volume, DSP or input; a playback chain other than a
  Home Assistant media player.

## Amendment 3 (the room's bass, decays and levels as typed frames)

- Status: approved 2026-12-13 (the owner, in session). Source: the owner, 2026-12-13, picking "path B"
  for the room-modes view (SPEC-083): the boards send what third-octaves cannot carry, in one
  firmware release together with the fast transport (the latency design, to become a catalog spec;
  called **the transport** below). Items picked by the owner: fine complex bass bins, blind decay,
  levels and background (the fourth, onsets, belongs to the transport's live frame).
- **Interface:** the transport's frame header (magic, version, type, flags, seq, grid index (i64,
  shared TSF grid), send TSF) and its type table. This amendment owns what types 2–4 compute and
  carry; the transport owns framing, rates on the radio, the gateway and the relay's policy
  (type 2 and 4: newest per board, grouped by grid; type 3: queued, never overwritten).

### Type 2: bass, complex

Why: a third-octave holds several room modes (a 5 × 6 × 2.5 m room has about ten in the 100 Hz third,
inference from Weyl's count), so neither the playing mode nor its note can be read from thirds.
Phase lined up across boards gives each mode's **sign** at each board, so a fit can tell which
modes play (SPEC-083).

- **Path:** the decimated path of §1a (48 kHz → 6 kHz, 4096-point FFT, bins 1.46 Hz, Hann, window
  683 ms), with the **hop shortened from 341 ms to 85 ms** (512 samples at 6 kHz), about 12 frames a
  second. Each window starts on a sample tied to the shared grid: every board windows the same
  instant. The grid is the transport's header field `grid`: steps of 1 024 samples at 48 kHz
  (128 000/6 µs, about 21.3 ms) counted from TSF 0, a fixed unit that does not change when the live
  hop does; a type-2 window starts on every 4th step (`grid % 4 == 0`).
- **Payload:** bins 1–205 (1.46–300 Hz, the highest `sound_modes_fmax` SPEC-083 allows; the owner's
  call 2026-12-13: the IM73D122 boards measure the full range they can). Per bin: magnitude **u8**, 0.5 dB steps under a per-frame
  reference level (i8 dBFS in the payload), 0 = at the reference, 255 = 127.5 dB or more below; phase
  **i8**, 360°/256 = 1.4° (39 µs at 100 Hz): the DFT phase of bin k of the periodic-Hann window that
  starts at `window_tsf_us` (the FIR's delay removed), the same convention on every board. 420 B, one ESP-NOW v2 packet.
- **Only the IM73D122 board sends type 2.** The fit compares phase across boards, and a microphone of
  another type has another low-frequency phase response (its high-pass and package), which would
  bias the signs. An ES8311 board sends none until a bench check measures its phase against a PDM
  board on a 20–300 Hz sweep at a shared spot; a stable difference then becomes a fixed per-type
  correction and the board joins.
- **What the phase is good for:** the difference of one bin's phase between two boards of the same
  grid window. A drift of the board's audio clock against TSF of 20 ppm moves a 683 ms window by
  14 µs (0.5° at 100 Hz): no correction needed (inference; the bench measures it).
- `Spectrum fine` and the octave sensors of §1a (never built before) are added with this release, fed from the same FFTs (the 1 s mean over
  about 12 frames instead of 3).
- Cost: 12 long FFTs a second instead of 3, about +40 % FFT work over today's 23 short ones
  (inference; the transport's phase 3 shares the budget, measured on a board before the single flash).

### Type 3: decay, when the music lets go

Blind: no test signal; the board waits for the music to stop or a note to end.

- **Envelopes:** octave bands **16 Hz–16 kHz (11 bands)** on the IM73D122 board (−3 dB at 20 Hz and
  19 kHz; a decay time does not depend on the band's gain, so the roll-off at 16 Hz needs no
  correction), band-passes at 48 kHz (the 16, 31.5 and 63 Hz octaves from the 6 kHz path), in dB. A
  microphone with a narrower datasheet range sends only the octaves it covers. The range follows
  from the board type, fixed here, no option: the IM73D122 (PDM) board octaves 0–10; the ES8311
  boards octaves 1–9 (31.5 Hz–8 kHz, today's range: their microphone's datasheet is not read), and
  the same for any other microphone until its datasheet is. Octaves a board does not send stay `null`
  in its `_reverberation_bands`.
- **Event:** a band held for at least 300 ms (within 3 dB) then falling at least 20 dB within 2 s, the
  fall ending at least 10 dB above the band's own **noise floor**: per octave, an estimate that
  sustained music does not raise (the lowest per-second 10th percentile over the last 10 minutes,
  allowed to rise at most 3 dB a minute), so the stop after a long passage counts. Type 4's broadband
  L90 is no octave floor. The fit, least squares on the dB
  envelope: **EDT** (0 to −10 dB, from the first frame below the hold) and **T20** (−5 to −25 dB, when the range allows), each as
  seconds to −60 dB, with the fit's r². Rejected when r² < 0.9 or the slope bends by more than 30 %
  between halves (a new note came in).
- **No per-bin decays** (review 2026-12-13): the 683 ms window of type 2 smears a fall to a floor of
  about T60 1.2 s, longer than most rooms' modes, so a per-bin T20 would describe the window. Modes
  take the octave values (SPEC-083); a per-mode decay waits for a measurement with a known stimulus.
- **Payload** (under 100 B): band or bin, the start's TSF, EDT, T20 (0 when absent), r², range in dB.
- **In Home Assistant** (history, not live): `sensor.<device>_reverberation` (s): the median T20 of
  the last 20 events of the 500 Hz and 1 kHz octaves; and `sensor.<device>_reverberation_bands`, a
  text sensor (ESPHome entities carry no attributes) whose state is compact JSON under 255
  characters, the eleven octaves 16 Hz–16 kHz in order: `{"t20":[…],"edt":[…],"n":[…]}`, seconds
  with two decimals (`null` with no events), `n` the events counted. Both published when a value
  changes by 0.02 s, at most once a minute.
- **Band-pass:** each octave is two second-order sections, −3 dB edges at f0·2^±1/3 (the 16 kHz
  octave's upper edge at 18 kHz, where the bilinear transform at 48 kHz would otherwise let 8 kHz in),
  a tone at a neighbouring octave's centre ≥ 18 dB down, so its fall does not count there.
- **The filter's own ringing** sets a floor: its T60 is about 0.43 s at 16 Hz, 0.21 s at 31.5 Hz,
  0.11 s at 63 Hz, 0.05 s at 125 Hz (calculated). A fit with T60 under twice that floor is rejected;
  time-reversed filtering of the captured fall (Jacobsen) may lower the floor, and then the tests
  prove the lower one. The envelope smoothing is at least one period of the band's
  lower edge (≥ 90 ms at 16 Hz, ≥ 45 ms at 31.5 Hz), which keeps its ripple under ±0.5 dB.

### Type 4: levels and background

- **Every second:** LAeq and LCeq (1 s), LCpeak (the largest C-weighted sample in that second),
  crest (LCpeak − LCeq), momentary loudness (K-weighting of ITU-R BS.1770 on this one channel, 400 ms,
  in dB like the others: not LUFS, the signal is acoustic), background L90 (the 10th percentile of
  the last 60 LAeq values), hum (each of 50, 100 and 150 Hz: the largest of the 3 type-2 bins
  nearest it, above the mean of the bins ±3 and ±4 away, dB; ±1 and ±2 lie in the Hann main lobe and
  would read about 6 dB low), clipped samples counted. The frame's loudness is the 400 ms window
  ending at that second. An i16 field with no value is −32768; others are clamped to ±32767.
- Calibration: the board imports the home's SPL offset (`input_number.<id_prefix>_spl_offset`,
  through ESPHome's `homeassistant` sensor) and sends dB SPL; the frame carries the offset it used.
- **In Home Assistant:** `sensor.<device>_c_peak`, `_crest`, `_loudness`, `_background`, `_hum`,
  `_clipping`. Published every 10 s: LCpeak the 10 s maximum, loudness the largest momentary value
  in the 10 s, hum each harmonic averaged over the 10 s and the loudest of the three published.
  `_c_peak`, `_loudness` and `_background` in dB SPL with the imported offset (the existing
  `Sound level` stays dBFS). The kiosk's backlog on the fast
  spectrum (9–14 s measured by the transport's session, 2026-12-13) says Home Assistant takes only
  slow values.

### Payload layouts (little endian, after the transport's 19-byte header)

| type | offset | field | type | meaning |
|---|---|---|---|---|
| 2 | 0 | `window_tsf_us` | u64 | the grid instant the window is aligned to (a step with `grid % 4 == 0`, in TSF µs); every phase is referred to it, with the FIR's group delay removed, so boards compare without knowing the filter |
| 2 | 8 | `ref_dbfs` | i8 | the frame's reference level |
| 2 | 9 | `bins` | u8 | number of bins that follow (205); bin k is `k × 6000/4096` Hz, k = 1… |
| 2 | 10 | `mag[bins]` | u8 | dB below `ref_dbfs` in 0.5 dB steps (0 = at the reference; 255 = 127.5 dB or more below) |
| 2 | 10 + bins | `phase[bins]` | i8 | `phase × 256 / 2π`, referred to `window_tsf_us` as above |
| 3 | 0 | `kind` | u8 | 0 octave band, 1 type-2 bin |
| 3 | 1 | `index` | u8 | octave 0–10 (16 Hz–16 kHz); `kind` 1 (bin) reserved |
| 3 | 2 | `start_tsf_us` | u64 | start of the fall |
| 3 | 10 | `edt_ms`, `t20_ms` | u16, u16 | seconds to −60 dB × 1000; `t20_ms` 0 when absent |
| 3 | 14 | `r2`, `range_db` | u8, u8 | r² × 255; the fall's range in dB |
| 4 | 0 | `laeq, lceq, lcpeak, crest, loudness, l90, hum50, hum100, hum150` | 9 × i16 | dB × 10 (SPL for levels, dB above neighbours for hum) |
| 4 | 18 | `clips` | u16 | clipped samples in the second |
| 4 | 20 | `spl_offset` | i16 | dB × 10, the offset applied |

Type 2 is 420 B, type 3 16 B, type 4 22 B. New fields go at the end; a reader takes the length it
knows.

### Devices, compatibility, tests

- Both boards (PDM and the Atom) through the common package; the Atom's PSRAM is enough
  (inference, checked at implementation). One release with the transport; a human flashes each
  board, after the owner's go-ahead in the session doing it.
- **Compatibility:** additive. New entities (`additive`, then `stable`); `Spectrum fine` and the
  octaves keep ids and meaning. Without the transport's gateway the frames go nowhere and the HA
  sensors still work. `docs/COMPATIBILITY.md` gains the payloads of types 2–4 (`additive-only`:
  new fields at the end, the version byte for anything else).
- **Tests (host, pytest):** type 2 pack and unpack; two synthetic boards with a known delay give the
  phase difference within 2° at 40–240 Hz; the grid-tied window start. The decay fitter on synthetic
  exponentials with noise (T60 0.25–1.5 s within 5 %, rejected when a second note starts), and the
  whole chain through the filters per octave (within 5 % above each octave's floor, rejected below
  it); three minutes of steady music then a stop gives one event. C and K
  weighting against the IEC 61672 and BS.1770 tables within tolerance; L90; hum on a synthetic 50 Hz.
  `esphome-check` for every board. **Bench** (after a go-ahead): CPU (`Spectrum load`) with the
  transport's phase 3, airtime, TSF still valid; a clap's decay against the capture tool's T20 on the
  same spot.
- **Out of scope:** clarity (C50/C80), impulse response, polarity, distortion: they need a
  reference of the signal played (later, with a digital tap); direction (one microphone per board).
