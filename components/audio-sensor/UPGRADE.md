# audio-sensor: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.

## Unreleased: the Wi-Fi outage record

New firmware; a board needs a flash. Three new diagnostic entities, nothing to set: **Wi-Fi last
outage** (text), **Wi-Fi disconnects** and **Wi-Fi restarts offline**. A board that loses its
access point and never finds it again is restarted by `reboot_timeout` (15 min) and used to forget
why; the record lives in RTC memory a software restart keeps and is published once the board is
back. A power-on or a brownout starts it over.

The board also recovers by itself: after 5 WPA handshake failures in a row, or a minute without a
connection, it restarts Wi-Fi (the wifi component's own off and on); if Wi-Fi is still down a minute
later, a watch task restarts the board. `reboot_timeout` (15 min) stays the last resort. The first
record had shown the access point dropping a board and 72 handshake failures that only a fresh start
ended. The record says which path ran ("Wi-Fi restart at …", "own restart after …") and, when the
main loop stopped ticking during the outage, "loop stuck at …", with the least free heap seen.

While connected, the board pings its gateway every 10 s; once the gateway has answered, 40 s without
a reply restarts the board ("silent at …; own restart after …"). The records had shown boards staying
associated but passing no traffic for ~10 min before the access point dropped them, and a Wi-Fi
restart not helping. A gateway that never answers pings restarts nothing.

## Unreleased: chroma in live type 1

New firmware (SPEC-092 §3a); a board needs a flash. Nothing else changes for a home.

- Live type 1 grows from 66 to 78 bytes: after the 16 onset bytes come 12 pitch-class bytes,
  C = 0 … A = 9 … B = 11 (A4 = 440 Hz), from the FFT the bands already use. Each FFT bin from
  200 Hz to 5 kHz counts its magnitude into the class of its nearest semitone, weighted 1 at the
  semitone's centre down to 0 at ±50 cents, half below 400 Hz. Each byte is that class's share of
  the 12-class sum, `min(254, round(share × 1016))` (shares of 0.25 and more read 254); all 12
  are 255 when the sum is under about −80 dBFS (no value: silence). The version stays 1.
- Receivers: a decoder that reads the bands and onsets (`body[0:47]`) keeps working. A 66-byte type 1
  is an older board's: no chroma. The live-sound gateway and relay pass the longer frame unchanged.
- `tests/fixtures/live_frame/vectors.json` stays the 66-byte frame; `vectors_type1_chroma.json`
  holds the same frames at 78 bytes, with their `chroma`.
- Cost: about 410 square roots and multiply-adds per 43 ms frame, counted in `Spectrum load`'s
  `bands` stage; only with `live_gateway`.
- Chroma v2 (SPEC-092 Amendment "chroma v2"): each bin counts only what it stands above the mean of
  the bins within ±12 % of its frequency, so drums and noise no longer flatten the classes. The
  classes are scaled to the unwhitened sum, so the bytes, the floor and the frame length stay as
  above. Type 1 sets header flags bit 2 (0x04); the live-sound analysis divides each frame by its own
  map's bias, so boards with and without v2 can mix. Cost: about 22 000 additions more per frame.
- What a home does: nothing until the release; then flash each board that sends live frames.


## 0.8.0 — the live path, one time line for all boards, fine bass, decays and levels

New firmware: a board needs a flash to get any of this. A thin device file moves from
`@audio-sensor/0.7.0` to `@audio-sensor/0.8.0` at that flash.

### The live path, fine bass, decays and levels (SPEC-084, SPEC-082 §1a and Amendment 3)

New ESPHome entities per board, all additive:

- `Spectrum fine`: 31 thirds once a second, 20–160 Hz from a 6 kHz path with 1.46 Hz bins. The
  three lowest octave sensors now come from it and read a few dB differently where the old shared
  bins over- or under-read.
- `Reverberation` (s) and `Reverberation bands` (JSON per octave): decays found in the music, at
  most once a minute. The lowest octaves only count decays longer than twice their band-pass's own
  ringing (about 1.0 s at 16 Hz, 0.51 s at 31.5 Hz, 0.26 s at 63 Hz, 0.13 s at 125 Hz), so a room
  with short bass decays leaves them `null`.
- `C peak`, `Crest`, `Loudness`, `Background`, `Hum`, `Clipping`: every 10 s. C peak, Loudness
  and Background are dB SPL: the board reads its own `input_number.<id_prefix>_spl_offset` from
  Home Assistant (a `homeassistant` sensor; the device file's `id_prefix` substitution, by default
  the room with `_` for `-`), dBFS until Home Assistant has sent it.
- `Live frames sent` (diagnostic), only with `live_gateway`: frames of all types queued for ESP-NOW
  per second, about 35 (about 24 on an ES8311 board).

What each board measures follows from its microphone, with no option: the IM73D122 (PDM) board
sends type 2 (205 bins, 1.46–300 Hz) and decays in eleven octaves, 16 Hz–16 kHz; the ES8311 boards
send no type 2 (their microphone's low-frequency phase is not yet checked against the PDM board's)
and decays in 31.5 Hz–8 kHz. `Reverberation bands` lists the eleven octaves either way, `null` for
those the board does not cover.

Their ids are guessed like the spectrum's; a board's `entities` can name them (`spectrum_fine`,
`reverberation`, `reverberation_bands`, `c_peak`, `crest`, `loudness`, `background`, `hum`,
`clipping`, `live_frames_sent`). The package excludes `Spectrum fine` and `Reverberation bands`
from the recorder; the numbers are recorded.

`Spectrum load` now also counts the decimator, the decay envelopes and the levels, which run while
the samples are read: it reads higher than before for the same spectrum. It leaves out the radio
calls (the TSF reads for the frames' headers and the ESP-NOW sends): a few points under a figure
with them. The worker logs its
stack's never-used bytes once a minute at INFO (a warning under 1 KB), and beside it each stage's
time: `stages us/s: dec=.. env=.. lev=.. fft=.. bands=.. fft2=.. bands2=.. ons=.. frames=..
radio=.. total=..` (microseconds per second; `radio` the radio calls' time, `total` the worker's
timed time with it). The stages are wall time in cycles: preemption by a higher-priority task
lands in the stage it interrupts.

The worker's work per second is lower than the first builds of this version for the same values
(cpu-load-analysis F1-F3, F5, F7): the fine path maps only the thirds it reads, the band sums run
in float (within 1e-4 dB of the double sums), type 1's levels in float (the same bytes but within
2e-5 dB of a 0.5 dB step), and the envelope and levels loops are split at their 10 ms and 100 ms
blocks (bit-identical).

New input `sensors[].live_gateway` (SPEC-084): the live-sound gateway's MAC. `domosenso add` writes
it into a new device file; nothing is sent without it.

What a home does:

- Flash the boards with the new firmware (a human, after the owner's go-ahead).
- A board whose inputs set an `id_prefix` other than the room with `_`: add `id_prefix: <it>` to the
  device file's `substitutions:`, or C peak, Loudness and Background stay dBFS.
- To send to a live-sound gateway: add `live_gateway: "aa:bb:cc:dd:ee:ff"` (its MAC) to the
  device file's `substitutions:` by hand, and to the inputs item for the record.
- To watch the stack on the bench: `logger: level: INFO` in the device file.

### One time line for all boards (SPEC-082 Amendment 2)

The firmware puts every board on its access point's clock (TSF) and cuts its spectrum frames on a
shared grid. New ESPHome entities per board: `Spectrum time` (the frame index of the Spectrum
beside it), `Onsets` (hits per band, 10.7 ms steps), and diagnostics `Clock` and `Sample rate
error`. The package excludes `Spectrum time` and `Onsets` from the recorder; their ids are guessed
like the spectrum's and can be named in a board's `entities` (`spectrum_time`, `onsets`, `clock`,
`sample_rate_error`). Additive: nothing reads them yet.

What a home does:

- Flash the boards with the new firmware (a human, as always).
- With mesh Wi-Fi, check Connected AP: boards on different nodes do not share a clock; pin them to
  one BSSID in the device files if they should be compared.

## 0.8.0 — the live path, one time line for all boards, fine bass, decays and levels

New firmware: a board needs a flash to get any of this. A thin device file moves from
`@audio-sensor/0.7.0` to `@audio-sensor/0.8.0` at that flash.

### The live path, fine bass, decays and levels (SPEC-084, SPEC-082 §1a and Amendment 3)

New ESPHome entities per board, all additive:

- `Spectrum fine`: 31 thirds once a second, 20–160 Hz from a 6 kHz path with 1.46 Hz bins. The
  three lowest octave sensors now come from it and read a few dB differently where the old shared
  bins over- or under-read.
- `Reverberation` (s) and `Reverberation bands` (JSON per octave): decays found in the music, at
  most once a minute. The lowest octaves only count decays longer than twice their band-pass's own
  ringing (about 1.0 s at 16 Hz, 0.51 s at 31.5 Hz, 0.26 s at 63 Hz, 0.13 s at 125 Hz), so a room
  with short bass decays leaves them `null`.
- `C peak`, `Crest`, `Loudness`, `Background`, `Hum`, `Clipping`: every 10 s. C peak, Loudness
  and Background are dB SPL: the board reads its own `input_number.<id_prefix>_spl_offset` from
  Home Assistant (a `homeassistant` sensor; the device file's `id_prefix` substitution, by default
  the room with `_` for `-`), dBFS until Home Assistant has sent it.
- `Live frames sent` (diagnostic), only with `live_gateway`: frames of all types queued for ESP-NOW
  per second, about 35 (about 24 on an ES8311 board).

What each board measures follows from its microphone, with no option: the IM73D122 (PDM) board
sends type 2 (205 bins, 1.46–300 Hz) and decays in eleven octaves, 16 Hz–16 kHz; the ES8311 boards
send no type 2 (their microphone's low-frequency phase is not yet checked against the PDM board's)
and decays in 31.5 Hz–8 kHz. `Reverberation bands` lists the eleven octaves either way, `null` for
those the board does not cover.

Their ids are guessed like the spectrum's; a board's `entities` can name them (`spectrum_fine`,
`reverberation`, `reverberation_bands`, `c_peak`, `crest`, `loudness`, `background`, `hum`,
`clipping`, `live_frames_sent`). The package excludes `Spectrum fine` and `Reverberation bands`
from the recorder; the numbers are recorded.

`Spectrum load` now also counts the decimator, the decay envelopes and the levels, which run while
the samples are read: it reads higher than before for the same spectrum. The worker logs its
stack's never-used bytes once a minute at INFO (a warning under 1 KB).

New input `sensors[].live_gateway` (SPEC-084): the live-sound gateway's MAC. `domosenso add` writes
it into a new device file; nothing is sent without it.

What a home does:

- Flash the boards with the new firmware (a human, after the owner's go-ahead).
- A board whose inputs set an `id_prefix` other than the room with `_`: add `id_prefix: <it>` to the
  device file's `substitutions:`, or C peak, Loudness and Background stay dBFS.
- To send to a live-sound gateway: add `live_gateway: "aa:bb:cc:dd:ee:ff"` (its MAC) to the
  device file's `substitutions:` by hand, and to the inputs item for the record.
- To watch the stack on the bench: `logger: level: INFO` in the device file.

### One time line for all boards (SPEC-082 Amendment 2)

The firmware puts every board on its access point's clock (TSF) and cuts its spectrum frames on a
shared grid. New ESPHome entities per board: `Spectrum time` (the frame index of the Spectrum
beside it), `Onsets` (hits per band, 10.7 ms steps), and diagnostics `Clock` and `Sample rate
error`. The package excludes `Spectrum time` and `Onsets` from the recorder; their ids are guessed
like the spectrum's and can be named in a board's `entities` (`spectrum_time`, `onsets`, `clock`,
`sample_rate_error`). Additive: nothing reads them yet.

What a home does:

- Flash the boards with the new firmware (a human, as always).
- With mesh Wi-Fi, check Connected AP: boards on different nodes do not share a clock; pin them to
  one BSSID in the device files if they should be compared.

## 0.7.0 (2026-12-13): sound map switches, per-band calibration (SPEC-082 1b), the offset names its spectrum

`input_boolean.<id_prefix>_sound_map_left_out` (per board, off) leaves a board out of the floor
plan's sound maps; the offset sensor carries it as attribute `left_out`.
`input_boolean.audio_sensor_map_watching` (always rendered) puts every board on the fast spectrum
rate while a sound map is watched (the media screen's Sound map view sets it) and back to normal
10 s after. Both are additive.

Per-band calibration offsets (SPEC-082 1b): each board gets `input_text.<id_prefix>_band_offsets`: 31 corrections in dB, one per third-octave,
on top of its SPL offset (a band's SPL is dBFS + offset + its correction). Its offset sensor
`sensor.<id_prefix>_spl_offset`, and `sensor.music_spl_offset` for the music board, carry them as
the attribute `band_offsets` (31 numbers; 31 zeros while the helper is empty). The ambient wave
card adds them to a spectrum whose `offset` is such an entity, so the Ramka's spectrum uses them
without a change. Additive: an empty helper changes nothing.

Calibration, what a home does:

- Nothing to keep things as they are. To fill the helpers, calibrate with the measuring tool
  (`measure/room_measure.py calibrate ... --apply`, or `apply calibration.json --meter-spl <dB>
  --write` for a relative run): it writes the band offsets with the SPL offset.

`sensor.<id_prefix>_spl_offset` also gets attribute `spectrum`, the entity id of that board's
spectrum sensor (SPEC-080 Amendment 1); a consumer finds a board's offset by it. Additive.

The firmware is unchanged since 0.6.0; a board needs no flash. A thin device file that names
`@audio-sensor/0.6.0` may move to `@audio-sensor/0.7.0` at its next flash.

## 0.6.0 (2026-12-12): several boards in one area (SPEC-080)

A board may name itself with `label`; several boards can then share a Home Assistant area. The
select's options, `sensor.music_source`'s state and the helper names use the label, which defaults
to the area. Additive: `sensor.music_source` gets attribute `area`, `sensor.<id_prefix>_spl_offset`
attribute `label`. The render error `duplicate area` is now `duplicate label`.

### What a home does

- Nothing, unless it adds boards to an area that already has one: then set `label` on every board
  in that area. Changing an existing board's label changes the select option: pick the source again
  in the Ramka settings, and the calibration stays (it is keyed by `id_prefix`, not by the label).
- A new board's thin file gets `friendly_name: Audio sensor <label>` when it has a label and no
  `friendly_name`; existing thin files are not rewritten.

## 0.5.0 (2026-11-15): ESP32-S3 with IM73D122 (SPEC-051)

Adds the PDM assembly and optional SSD1306 OLED. Existing Atom inputs select the same hardware;
`esphome/audio-sensor.yaml` remains a permanent compatible entry point. Both adapters use the same
FFT and publication controls. New project identity `domosenso.audio-sensor-pdm` distinguishes the
assembly; existing `domosenso.audio-sensor` identity and HA entity semantics remain unchanged.

### What a home does

- Existing Atom: no migration. Keep its gain, calibration, package path and optional music strip.
- New PDM board: select `board: esp32-s3-im73d122`, and `oled: true` only when wired. Do not set
  `mic_gain` (no programmable gain) or `strip` (not qualified on PDM). OLED on Atom is rejected.
- `domosenso add` writes thin files once. On an already-installed component, explicitly create the
  new board's file from the example or edit an owner-managed thin file; input edits and updates
  do not overwrite it. Switch its sensor URL to `audio-sensor-pdm.yaml@audio-sensor/0.5.0`, add
  `audio-sensor-oled.yaml@audio-sensor/0.5.0` only if requested, and remove Atom gain/strip lines.
  Preserve names, API credentials and local customizations. Validate and compile before any flash.
- The scalar/default factory still targets Atom. Use `audio-sensor-pdm.factory.yaml` explicitly for
  PDM provisioning; it imports the PDM package and assumes no display. Follow the
  [assembly guide](../../devices/esp32-s3-im73d122.md) for wiring and authorized flash commands.
- A display's maximum resets at boot and does not change HA Sound peak. Calibrate each microphone
  separately; bench raw-level evidence is not shared-FFT or calibrated-SPL acceptance.

Do not resolve these 0.5.0 package URLs before the release tag exists. Maintainers use
`tools/esphome-check.sh` with local remotes for unreleased config/compile validation.

## Unreleased: the music strip (SPEC-043)

An addressable LED strip on the board's Grove port follows the music the board hears: a second
ESPHome package (`esphome/music-strip.yaml`), six styles, every setting an entity of the board;
in Home Assistant an optional follow-the-music automation, an optional brightness-from-the-room
automation, `light.music_strip`, `binary_sensor.music_source_strip` and
`script.audio_sensor_music_strip_palette`. README, "Music strip".

### What a home does

- Nothing, without a strip: a board without `strip:` builds and renders as before.
- With a strip: add `strip:` to the board's inputs item (`leds`, and `follow` / `ambient_light` if
  wanted), render and deploy; add the strip package line and `strip_leds` (and `strip_pin` if not
  GPIO2) to the board's device file (README, "What the board gets"), point both package lines at
  the release, and flash once over the air. Then turn on the follow and ambient booleans you want.

## 0.4.0 (2026-11-02): component-backed assistant answers

`ambient-wave-card` gains an optional `loudness: {entity, show}`: a level entity's value in dB in
the drawing area's top right corner, in the palette's colour. Without it the card draws as before.

Adds the optional version 1 assistant definition and private source bindings (SPEC-029).
Existing entities, helper values, dashboard preferences and automation actions are preserved.
The component's metadata alone does not grant the Frame app access to its data.

### What a home does

Upgrade DomoSenso tooling to a revision supporting assistant metadata **before** updating this
component; old tooling cannot install its bindings template correctly. After this version is
released, run `domosenso update audio-sensor --to 0.4.0` and review the normal staging/deployment plan.
Deploy the generated `domosenso/assistant/audio-sensor.yaml` alongside the matching inventory.
With a compatible Frame bridge, reload metadata, choose the frame in **Assistant sources**,
review the proposed sources and save the selection. Existing supported answers do not require
another APK just to change labels or thresholds. New answer types require a compatible app.

No automatic exposure or control is added. Missing metadata, permissions, fresh observations or
assessment rules produce qualified/unavailable answers. Keep old tooling and component versions
together when reverting. See [shared setup and limitations](../../docs/ASSISTANT.md).

## 0.3.0 (2026-11-01): a six-range EQ, a look option, the music source contract

SPEC-024. The README's new "Placement" section is a field note: where to put the board, and
why the firmware stays as it is.

`ambient-wave-card` takes a six-range EQ (`dynamics.eq`: `sub`, `bass`, `low_mid`, `mid`,
`presence`, `air`, dB each) and a `look` entity option, a sensor whose attributes carry a whole music
look and override the card's dynamics, EQ and colour window. The Ramka's music looks need this card
release (README, "Music looks" there).

### The music source select has a no-sensor option

`—` is added at the end of `input_select.audio_sensor_music_source` (first, when no board is
`music: true`). With `—` every music alias is `unavailable`. A home without a `music: true`
board now gets the select, the aliases, the calibration inputs and script, and the spectrum rate
automation (before: none of them); its aliases are unavailable until a board is chosen. The
duplicate-area check now applies in every home, music board or not. The aliases read unavailable
(not a stale value) while the board entity they name is unknown.

### The music source contract: abilities

SPEC-025. New entities, for every home with a board: `sensor.music_source` (the selected board's
area or `none`; attributes `interface: 1` and `capabilities`) and `binary_sensor.music_source_spectrum`,
`_level`, `_rate`, `_calibration` (on while the selected board has the ability; never unavailable).
They update on start, on a change of the select and every minute. README, "The music source
contract". Nothing existing changes.

### What a home does

- Nothing: a card without either option draws as before. With the Ramka's music looks, update both
  components together. Ramka 0.9.0 reads the music source contract: update audio-sensor to 0.3.0
  with it, or its Live visualization page cannot tell what the sensor can do.
- `domosenso update audio-sensor` and a deploy (the cards move to `www/domosenso/audio-sensor/0.3.0/`).
  The firmware's code is unchanged; only its version string and package references name 0.3.0. A
  board flashed with 0.2.0 needs no new flash, and its device file may keep `@audio-sensor/0.2.0`
  until the next flash.

## 0.2.0 (2026-10-30): a faster spectrum, an update rate, the board set by Home Assistant

The music visual follows a bass hit in about 0.3 s instead of up to about 1 s (#99, #110; README,
"Latency and update rate").

**Firmware.** A `Spectrum rate` select (`eco` 500 ms, `normal` 200 ms, `fast` every 85 ms as the
newest frame alone) replaces the fixed 200 ms; a publish waits for a new frame, never for a clock of
its own. The board starts on `normal` after a boot and drops `fast` to `normal` after an hour. The
FFT is 4096 points instead of 8192, so a hit reaches the screen about 55 ms sooner; the bins widen
to 11.7 Hz and the lowest thirds share bins. `api: batch_delay: 10ms`: the API's default 100 ms let
`fast` through only every other frame.

**Package, with a `music: true` board.** The choice `input_select.audio_sensor_music_spectrum_rate`
(`normal`, `eco`, `fast`), the flag `input_boolean.audio_sensor_music_watching` and the automation
`audio_sensor_music_spectrum_rate`, which sets the music board's select: `fast` only while the flag
is on, `normal` 10 s after it turns off. The Ramka sets the flag while its music view shows (0.6.0).
The board's select is the new entity key `spectrum_rate` (guessed from the board's names when
absent).

**Cards.** The engine never rises faster than the gap between pushes, so the picture glides from
push to push instead of moving in steps.

### What a home does

1. `domosenso update audio-sensor`; name the select under `entities: spectrum_rate:` if its id is
   not the guessed one, then deploy. The restart creates the helpers; a fresh choice starts on
   `normal`.
2. Point the device file's package at `audio-sensor/0.2.0`, `esphome compile`, and flash the board
   (a human). Until then the board has no `Spectrum rate` select and the automation has nothing to
   set; the spectrum keeps the old 200 ms.
3. For `fast` while watching, set the choice to `fast` (the Ramka's Music page, Advanced, with 0.6.0).

## 0.1.0: first release

The firmware package `esphome/audio-sensor.yaml`, the `audio_spectrum` external component and the
hardware entries (the `m5stack-atom-echos3r` device, the `sound-sensor` kind). A home that already
runs its own copy of this firmware moves to the component by pointing its device file at the
package and keeping its `name`, `friendly_name` and `mic_gain` substitutions: the entity ids follow
from the names, so they do not change. Nothing else is required.

With a board marked `music: true`, `input_select.audio_sensor_music_source` lists the boards'
areas, that board first; the music aliases follow it, so another board can feed the Ramka's music
visual without a render. Each board gains a calibrated flag and a note; the music board's
calibration can be applied from the Ramka's settings (`script.audio_sensor_apply_calibration`).
`music: true` stays the default.
