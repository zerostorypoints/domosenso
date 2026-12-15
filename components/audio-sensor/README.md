# audio-sensor: field notes

A room sound sensor on an M5Stack Atom EchoS3R or ESP32-S3 with IM73D122: the sound level and a third-octave spectrum from
the board, a calibrated level in dB SPL and the music aliases from the Home Assistant package, and
two dashboard cards, `ambient-wave-card` and `room-meter-card` (SPEC-018). There is no dashboard of
its own: the Ramka (0.4.0) shows the music visual and its settings. Room acoustics figures are not
part of it (dropped 2026-10-29: the Ramka's live settings cover the tuning).

## Second board: ESP32-S3 with IM73D122 (0.5.0, unreleased)

Select `board: esp32-s3-im73d122` for the N16R8 PDM assembly, optionally `oled: true` for the
SSD1306. The [assembly guide](../../devices/esp32-s3-im73d122.md) includes the original wiring
SVG, orientation landmarks, first start, factory choice and acceptance procedure. Atom remains
the default; its package path, ES8311 gain, amplifier-off behavior and Grove strip remain compatible.

Both adapters use `esphome/audio-sensor-common.yaml` and the unchanged 4096 Hann/50% overlap
spectrum worker at 48 kHz. PDM has fixed gain and rejects `mic_gain` and `strip` inputs. The optional
OLED shows current dBFS and the maximum finite peak since boot; HA Sound peak still means the
current one-second window. There is no OLED on Atom. Thin files remain owned by the installation:
changing inputs does not switch the hardware of an already-written file.

PDM raw-level, N16R8 and OLED bench evidence predates this firmware. Shared FFT runtime and actual
HA project metadata acceptance remain pending; the new assembly has **0 tested homes**. The
existing Atom observations below do not establish performance of the PDM assembly.

## The board

- **M5Stack Atom EchoS3R**: ESP32-S3-PICO-1-N8R8 (8 MB flash, 8 MB PSRAM), an ES8311 audio codec,
  an analog MEMS microphone read through the codec (not a PDM microphone), and an NS4150B
  speaker amplifier. The firmware keeps the amplifier off: an idle class-D amplifier is noise in the
  microphone.
- It only measures. There is no Bluetooth, no voice assistant and no speaker in the package, so the
  radio and the CPU stay free for a clean audio stream. A Bluetooth proxy on the same board is not
  tested together with the spectrum worker; a home that wants one adds `bluetooth_proxy:` to its
  own device file and watches the Spectrum load sensor (inference: the S3 has room for it).
- Power: 5 V USB. Wi-Fi power saving is off in the package, because the radio waking up pulses the
  supply rail the microphone shares and shows up as noise in the quiet range.

## What it reports

| entity | what |
|---|---|
| Sound level, Sound peak | every second: RMS and the loudest sample, in dBFS, unweighted (no A or C weighting) |
| Fast sound level, Fast sound peak | every 100 ms, published only while **Live tracking** is on; the switch is off after a boot and turns itself off after an hour |
| Spectrum | 31 comma-separated third-octave levels in dBFS (20 Hz to 20 kHz), as often as Spectrum rate says |
| Spectrum rate | `eco`, `normal`, `fast` (below); `normal` after a boot and an hour after `fast` |
| Octave 31.5 Hz to 16 kHz | ten sensors, the 1-minute Leq of each octave |
| Spectrum load | how much of one core the spectrum worker uses, in % over each minute: its timed work (FFTs, band sums, onsets, the decimator, the decay envelopes, the levels, the frames) without the radio calls (TSF reads, ESP-NOW sends); at INFO the worker also logs each stage once a minute (`stages us/s: dec=.. env=.. lev=.. fft=.. bands=.. fft2=.. bands2=.. ons=.. frames=.. radio=.. total=..`, `radio` the radio calls' time, `total` with it). The stage counters are wall time in cycles, so preemption by a higher-priority task lands in the stage it interrupts |
| Spectrum time | the frame index of the Spectrum beside it on the boards' shared clock; `unknown` without a clock (below) |
| Onsets | the strongest hit per band since the last Spectrum, with its 10.7 ms step: `step,dB` four times (< 150 Hz, 150–800 Hz, 0.8–4 kHz, > 4 kHz) |
| Clock | `tsf <access point BSSID>` while the board is on the shared clock, `none` otherwise (diagnostic) |
| Sample rate error | the board's sample rate against the access point's clock, in ppm (diagnostic, every 10 s) |
| Spectrum fine | 31 third-octave levels in dBFS like Spectrum, once a second, the mean of that second; 20–160 Hz from a 6 kHz path with 1.46 Hz bins (SPEC-082 §1a), so the lowest thirds no longer share bins; excluded from the recorder |
| Reverberation | seconds: the median T20 of the last 20 decays the board found in the music at 500 Hz and 1 kHz; on a change of 0.02 s, at most once a minute (below) |
| Reverberation bands | the same per octave as JSON, `{"t20":[…],"edt":[…],"n":[…]}`, eleven octaves 16 Hz–16 kHz, seconds with two decimals or `null`, `n` the decays counted; `null` throughout for an octave the board does not cover (the IM73D122 board covers all, the ES8311 boards 31.5 Hz–8 kHz); excluded from the recorder |
| C peak | dB SPL, every 10 s: the largest C-weighted sample of the 10 s |
| Crest | dB, every 10 s: C peak over the 10 s C-weighted Leq (a sine: 3 dB; music: 10–20 dB; a squashed master less) |
| Loudness | dB SPL, every 10 s: the largest momentary loudness (BS.1770 K weighting, 400 ms) of the 10 s, in dB like the others, not LUFS |
| Background | dB SPL, every 10 s: L90, the level the room's A-weighted 1 s level stays above 90 % of the last minute |
| Hum | dB, every 10 s: the loudest of the 50, 100 and 150 Hz harmonics, each the 10 s mean of its bin (the largest of the 3 bins nearest the frequency) over the mean of the bins 3 and 4 away on either side (mains hum; near 0 without) |
| Clipping | clipped samples (at full scale) in the 10 s; above 0 means the microphone or the gain is overdriven |
| Live frames sent | only with `live_gateway`: live frames of all types queued for ESP-NOW per second (about 35 on the IM73D122 board: type 1 about 23, type 2 about 12, type 4 one, type 3 now and then; about 24 on an ES8311 board, which sends no type 2), each minute; queued, not proven delivered (diagnostic) |
| Wi-Fi signal, Uptime, Connected AP (BSSID), Mic gain | diagnostics |
| Wi-Fi last outage, Wi-Fi disconnects, Wi-Fi restarts offline | diagnostics: the newest Wi-Fi outage (the first disconnect reason with its code, the signal before it, the other reasons with counts, scans and how many found no access point, and whether it ended by reconnecting or by a restart, which kind and after how long), kept over a software restart; the counters run since power-on. The board restarts Wi-Fi after 5 failed WPA handshakes in a row or a minute offline, and itself a minute after that, before `reboot_timeout`; connected but with the gateway silent to pings for 40 s, it restarts itself |
| Restart, Safe mode boot | buttons |

Levels stay in dBFS on the board (0 dBFS is clipping). Home Assistant adds a per-board SPL offset to
get dB SPL, so calibrating against a reference microphone needs no flash. The exceptions are C peak,
Loudness and Background: the board reads the same offset (`input_number.<id_prefix>_spl_offset`)
from Home Assistant and publishes them in dB SPL; until Home Assistant has sent it they read dBFS.

Measured on one Atom board at `normal`: 31 bands about five times a second (4.71), the spectrum worker at about 19 % of one
core (measured with the earlier 8192-point FFT; 4096 points: about 22 %). The FFT is 4096 points
(Hann window, 50 % overlap) at 48 kHz, bins 11.7 Hz wide: the bands below about 80 Hz share bins
(25 and 31.5 Hz move together), approximate, adequate for a visual, not for measurement. 4096
rather than 8192 halves the time a hit needs to reach the screen (see Latency). The band sum
matches Sound level within about 1 dB.

## The microphone gain

`mic_gain` (default `24DB`, M5Stack's value) is one gain for the life of a calibration: changing it
moves every reading by the same step, so the SPL offset has to be measured again. If loud music
brings Sound peak to 0 dBFS, the microphone clips; step down to `18DB` and calibrate again.

## Placement

Where the board stands changes what the music visual shows, not how the firmware works: the 31
bands are correct anywhere, and the shape of the picture is corrected in the card (the Ramka's
response profiles and EQ presets, SPEC-024), not on the board. The figures below come from
loudspeaker and room-acoustics practice; the per-position level gains are computed from them for a
furnished living room (inference), not measured in every room.

| where | level against the listening position | spectrum | headroom at `24DB` |
|---|---|---|---|
| **At the listening position** (the default) | 0 dB; the board hears the room's reverberant field, as the listener does | what you hear there, room modes included | loud music can already reach 0 dBFS |
| **Between the speakers**, about 1 m from each | about +3 to +5 dB (up to +8.6 dB in free field) | mild bass gain near a wall or cabinet; the treble a little lower, as the speakers aim at the listener (inference) | less; a loud test decides |
| **Behind a speaker, near the wall** | the bass 6 to 12 dB up against the treble | pressure-zone bass, the treble shadowed by the cabinet, a dip at c/(4d) for a wall d away (286 Hz at 0.3 m, 172 Hz at 0.5 m) | the least, more so near a rear port |
| **On the amplifier**, between the speakers | about +10 to +13 dB at 0.3 m, most of it below 250 Hz | bass-heavy, the mids flat, the highs a few dB down (cabinet shadow) | less; also hum, vibration and heat (below) |

- **Why the level grows less than the distance says.** In free field the direct sound gains 6 dB
  per halving of the distance; in furnished rooms the level falls only about 3 dB per doubling,
  because the listening position sits beyond the critical distance, in the reverberant field
  ([NRC study, OSTI](https://www.osti.gov/biblio/653237);
  [QSC](https://blogs.qsc.com/live-sound/?p=2960);
  [Arup](https://strutt.arup.com/help/Electroacoustics/DCritical.htm)). Near a boundary the bass
  rises by about 6 dB, more in a corner
  ([Sonarworks](https://www.sonarworks.com/blog/glossary/acoustic-space-loading);
  [audioXpress](https://audioxpress.com/article/VC-Spotlight-Boundary-Effects-on-Sources-at-Low-Frequencies)),
  and the wall's reflection cuts a dip whose frequency depends on the distance to it
  ([Stereophile on Roy Allison](https://stereophile.com/content/glorious-time-ars-edgar-villchur-and-roy-allison-allison-part-2)).
- **Dynamics.** Close to the speakers the direct sound dominates the room's reverberant tail: the
  quiet-to-loud swing widens and decays fall away faster, so the picture looks punchier. A kick
  several dB louder also crosses the card's neutral-to-hot window earlier in its attack
  (inference; no source tests this for a near-field sensor).
- **Not lower latency.** Sound travels about 3 ms per metre: moving the board 2 to 3 m closer saves
  under 10 ms, well under one 85 ms frame on `fast` and a few percent of the measured sound-to-screen
  time ("Latency and update rate", below). A near board feels faster because of the louder, more
  direct bass, not because it is earlier.
- **One microphone cannot leave voices out.** The MSM381A3729H9BPC is omnidirectional
  ([MEMSensing datasheet, M5Stack mirror](https://m5stack.oss-cn-shenzhen.aliyuncs.com/resource/docs/products/atom/Atomic%20Echo%20Base/MEMS.pdf)):
  it hears people talking in the room as it hears the music, and the spectrum cannot tell them
  apart. Near the speakers the music is louder against the room, so voices weigh less; that is the
  only lever (inference). The EQ shapes the picture's colour, not what the board hears.
- **On the amplifier.** Vibration of the top plate is small: miniature MEMS microphones respond to
  acceleration at about 60 to 66 dB SPL equivalent per g ([Walsh & Miles, engrXiv](https://engrxiv.org/preprint/view/2074);
  measured on other MEMS parts, an order of magnitude here), and the music causes it, so it adds
  correlated bass rather than false beats (inference). Mains hum is the larger risk: a transformer
  hums at twice the mains frequency (100 Hz on 50 Hz mains) with harmonics
  ([IET Engx](https://engx.theiet.org/f/discussions/32305/have-you-ever-walked-past-a-transformer-and-noticed-that-steady-humming-sound/158489)),
  and an analog microphone line can pick up a magnetic field (the board's differential microphone
  input rejects most of it, inference from the
  [schematic](https://m5stack-doc.oss-cn-shenzhen.aliyuncs.com/1182/Sch_M5_AtomEchoS3R_Audio_v1.0_20250716.pdf)).
  Check the 31.5 to 125 Hz bands with the amplifier on and nothing playing; a foam pad helps. The
  board is rated 0 to 40 °C ([M5Stack](https://docs.m5stack.com/en/core/Atom_EchoS3R)): read how
  warm the amplifier's top gets during a long film before leaving the board there.

### The microphone and the codec

The MSM381A3729H9BPC is an analog MEMS microphone (−38 dBV/Pa, 65 dB(A) SNR, 0.15 % THD at
94 dB SPL, acoustic overload 123 dB SPL at 10 % THD; datasheet above), not an I2S part such as the
INMP441 or ICS-43434. It goes through the ES8311 codec: ESPHome's driver sets the analog
amplifier to its maximum, and `mic_gain` is the ADC's digital gain in 6 dB steps
([ESPHome ES8311](https://esphome.io/components/audio_dac/es8311/)). The clip point is that digital
full scale, far below the capsule's overload (inference from the datasheet and the driver): loud
music at the listening position can already bring Sound peak to 0 dBFS at `24DB`, and a near
placement adds the gains of the table. There is no AGC, no squelch and no clip flag other than
Sound peak at 0 dBFS. Lowering `mic_gain` scales signal and noise together after the ADC, so a step
to `18DB` or `12DB` raises the clip point by 6 or 12 dB at no usable cost to the signal-to-noise
ratio (inference from the driver); then calibrate again.

**The firmware stays as it is for any placement.** Spectral shape, ballistics and the colour
window live in Home Assistant and the card. A loud test at the new spot (the loudest scene at the
loudest volume used) decides the gain: Sound peak at or below −6 dBFS with no clipped seconds
passes; otherwise `18DB`. Only a home that wants to switch the gain with its placement would need
a runtime gain select (writing the codec's gain register, as `Spectrum rate` switches its
profile); ESPHome's driver sets the gain only at boot, and no such select exists.

### What the community does, and the Ramka's profiles

No surveyed visualizer ships a placement mode as one switch; each part of one exists:

- **WLED Sound Reactive** ([audio_reactive.cpp](https://raw.githubusercontent.com/wled/WLED/main/usermods/audioreactive/audio_reactive.cpp);
  [kno.wled.ge](https://kno.wled.ge/advanced/audio-reactive/)): a 512-point FFT into 16 channels
  with pink-noise multipliers, a squelch gate, manual gain or an AGC with **Normal, Vivid and Lazy**
  presets, a limiter and a microphone high-pass near 90 Hz. Its docs give no placement guidance for
  a room microphone.
- **MoonModules WLED-MM** ([WLED-AudioReactive-Usermod](https://github.com/MoonModules/WLED-AudioReactive-Usermod);
  [sound settings](https://mm.kno.wled.ge/soundreactive/Sound-Settings/)): a frequency-profile
  dropdown per microphone and placement, among them "Generic Line-In", "INMP441 – big speakers,
  strong bass" and "ICS-43434 – big speakers", which cut bass weight and lift the highs, the same
  direction as a near-speaker correction. Its calibration: the microphone in line of sight 1 to
  2 m from the speaker, pink noise, the bars at 50 to 75 % of their range.
- **MSGEQ7 analysers** (the AliExpress spectrum analysers and VU clocks): seven fixed bands
  peak-detected in hardware, so an instant attack and a release set by the read rate, a microphone
  and an AUX input, at most one sensitivity knob ([MSGEQ7 datasheet](https://proto-pic.co.uk/content/MSGEQ7_datasheet.pdf)).
- **Peak programme meters**: an integration of 5 to 10 ms and a return of 20 to 24 dB in 1.7 to
  2.8 s ([Wikipedia](https://en.wikipedia.org/wiki/Peak_programme_meter)).
- **Govee** "Dynamic" and "Calm" music modes ([Govee](https://uk.govee.com/blogs/product-review-blog/govee-rgbic-striplights-taking-rgb-home-illumination-to-the-next-level));
  host tools avoid the microphone and take a digital stream ([LedFx](https://docs.ledfx.app/en/latest/settings/directing_audio.html);
  [HyperHDR](https://github.com/awawa-dev/hyperhdr/wiki/Audio-reactive)).

The Ramka's profiles map onto them: **Lively** is WLED's Vivid and Govee's Dynamic (a 50 / 300 ms
limiter, the ICS-43434 big-speakers curve), **Calm** WLED's Lazy and Govee's Calm (a 4.2 s decay,
the INMP441 big-speakers curve), **Analyser** an MSGEQ7 analyser or a PPM (instant attack, short
release, flat), **Behind speakers** the near-speaker correction (EQ preset `behind_speakers`: one
measurement on an amplifier as a starting point, or the home's own). The WLED-MM curves were tuned
for I2S microphones: on this analog one they carry the community's placement intent, not a
calibration. The derivation and the reasons: SPEC-024.

## First flash

The package is a remote ESPHome package; a home's device file is thin (its header is in
[esphome/audio-sensor.yaml](esphome/audio-sensor.yaml)). A human flashes the first time:

1. Put the board in download mode: hold its button while plugging in the USB-C cable.
2. From the home's repository: `uvx esphome@2026.9.1 run <the device file>` and pick the serial port.
3. In Home Assistant, confirm the discovered ESPHome device (the API key is the one in the home's
   ESPHome `secrets.yaml`). Later updates go over Wi-Fi with the same command.

Wi-Fi and the API key come from the device file, never from the package: a remote package cannot
read a home's secrets. With wrong Wi-Fi credentials the fix is a USB flash again (no fallback AP).

### Several boards in one room (SPEC-094)

Measured in one furnished living room with five boards (live-sound SPEC-093): calibrated boards
agreed within ±4 dB from 1 to 4 kHz; boards near the rear wall and corners read 10 to 13 dB more at
160-315 Hz (the room's modes are strongest in corners); the board near the speakers gave the clearest
beat. So, for a room of several boards:

- one board within about 1.5 m of the speakers (the beat), one at the listening seat, three or more
  in the room; one board works and is that position;
- each at least 0.5 m from a wall and 1 m from a corner where the room allows (inference from
  measurement practice, ISO 3382-2; not measured here). A board that must stand in a corner still
  counts: the room's dB mean and medians keep it from ruling;
- place them on the floor plan (floorplan's placement check names a board too close to a wall or a
  corner) and calibrate them all, then let live-sound's room check listen to 5 minutes of music.

## The music source and calibration

`input_select.audio_sensor_music_source` lists the boards' areas, the `music: true` board first and
the others in input order, then `—` (no sensor). Without a `music: true` board the list is `—`
first, then the boards in input order. The select, the aliases, the calibration inputs and the
script are always rendered. The music aliases (`sensor.music_spectrum`,
`sensor.music_spl_offset`, `sensor.music_level`, `sensor.music_mic_gain`,
`sensor.music_spl_calibration`, `binary_sensor.music_sensor_online`) read the board whose area the
select holds, so another board can feed a music visual without a render. With `—` every alias is
`unavailable` (and `binary_sensor.music_sensor_online` is off): a home can choose to have no music
source. A select that is `unknown` (a first start) or unavailable reads the `music: true` board, or
nothing when no board is marked, so the aliases never depend on the helper being there.
Several boards can share an area (SPEC-080): give each a `label`, which the select, the music
source and the helper names show instead of the area. Labels are unique; without them two boards
in one area fail to render (`duplicate label`). `sensor.music_source` holds the label and carries
the area as its `area` attribute. Example, one listening room measured from three places:

```yaml
sensors:
  - {room: lounge, area: Lounge, music: true, label: "Lounge · centre"}
  - {room: lounge-left, area: Lounge, board: esp32-s3-im73d122, label: "Lounge · behind left"}
  - {room: lounge-right, area: Lounge, board: esp32-s3-im73d122, label: "Lounge · behind right"}
```

Each board stays separate here: its own calibration, entities and selectable music source. With
live-sound's analysis, its room source combines every **calibrated** board into one level and spectrum
for the music views (live-sound SPEC-093), and its room check says which board to look at (SPEC-094).
A board whose calibrated flag is off stays out of that room, so calibrate every board you place in a
listening room: the measuring tool below calibrates them all in one run.
There is no `initial:` on any helper: a restart keeps the choice.

Every board has `input_boolean.<id_prefix>_spl_calibrated` (off = the offset is an estimate) and
`input_text.<id_prefix>_spl_note`. To calibrate the selected board: put a reference meter next to
it, play steady pink noise or music at a talking level, read both; the measured offset is the
reference minus the board's level without offset. Type it into
`input_number.audio_sensor_measured_offset`, add a note to `input_text.audio_sensor_calibration_note`
and run `script.audio_sensor_apply_calibration`: it writes the offset and the note into that
board's helpers and turns its flag on. Typing the offset straight into
`input_number.<id_prefix>_spl_offset` works as before. With `—` selected the
script does nothing, and the spectrum rate goes back to `normal` on the board the select left.

### Calibrating with the measuring tool (SPEC-082)

`measure/room_measure.py` does the same with a USB measurement microphone, without REW: it plays
pink noise through a Home Assistant media player (the WAV is served from the computer it runs on),
records the microphone there with its calibration file, reads each board's spectrum over the
websocket, and compares them band by band. Run it on the computer the microphone is plugged into,
with the boards to calibrate standing beside the microphone, the player's volume set low first:

```sh
uv run components/audio-sensor/measure/room_measure.py --ha-url http://homeassistant.local:8123 \
  --token-file ~/.ha-token calibrate --player media_player.lounge --reference UMIK \
  --cal ~/umik/7000001.txt --boards "Lounge · left" "Lounge · right" --anchor "Lounge · centre"
```

- Absolute level: the microphone's dBFS reading needs one known point. `--anchor <board>` takes a
  board whose offset is already right (its calibrated flag on; it must stand beside the microphone
  too);
  `--reference-spl-offset <dB>` gives it directly (dB SPL = the microphone's dBFS + this, from a
  sound level calibrator). Without either the offsets are relative to each other only. The
  calibration file's Sens Factor is not used: no primary source ties it to an absolute level.
- Output: one line per board (`spl_offset`, the bands with 10 dB over the floor, the frames read),
  and `calibration.json` with every band: the reference, the board, the floor, and the band
  offsets that Part 1b of SPEC-082 will store. `--apply` writes the offsets, the calibrated flag and
  a note, as `script.audio_sensor_apply_calibration` does.
- Volume: the noise starts with an adjust phase (`--adjust`, 30 s). Every 2 s a line says
  `LOUDER`, `a bit louder`, `GOOD: hold this volume` or `TOO LOUD`, from how far the noise stands
  over the silence at the microphone and at the weakest board (25 dB is good). Then
  `measure <n> s: hold the volume` starts the part that is analysed; `measuring <n> s left` lines
  follow and warn if the level moves.
- Band offsets (SPEC-082 1b): `--apply` and `apply --write` also fill each board's
  `input_text.<id_prefix>_band_offsets` (31 corrections, a band without enough signal 0); its offset
  sensor carries them as the attribute `band_offsets`, and the ambient wave card adds them per band.
  A board whose helper is missing (audio-sensor not rendered since) is skipped with a `skip` line.
- A relative run and a meter reading: read a calibrated meter on the reference microphone during
  the noise (REW's SPL meter, Z weighting, slow), then `apply calibration.json --meter-spl <dB>`
  prints each board's offset and writes `calibration-absolute.json`; `--write` sets them.
- Safety: the tool never sets the volume, stops playback when the microphone clips or (with a
  known offset) reads over `--max-spl` (90 dB SPL), and on any error. A player without a stop
  action (a DLNA renderer) is stopped with a short silent clip.
- `play pink|tone|sweep|silence --player <entity>` plays one stimulus alone; `stimulus <kind>
  --out <file>` writes it.

Playing, stopping and `--apply` are writes to Home Assistant.

## The music source contract

SPEC-025, 0.3.0. Consumers (the Ramka, any later component) read only the music aliases, never a
board's own entities. The aliases are the interface, version 1:

| alias | shape | ability |
|---|---|---|
| `sensor.music_spectrum` | 31 comma-separated dBFS values, third octaves 20 Hz to 20 kHz | `spectrum` |
| `sensor.music_level` | one number, dBFS | `level` |
| `sensor.music_spl_offset` | dB; attribute `calibrated` | `calibration` (with `level`) |
| `input_select.audio_sensor_music_spectrum_rate`, forwarded to the board's select with options eco, normal, fast | | `rate` |
| `sensor.music_mic_gain` | the board's gain, read only | `gain` |

A board meets the contract when it gives `spectrum` or `level`; the other abilities are optional. A
board that is not this catalog's firmware meets it by giving the same shapes, mapped by
`sensors[].entities`.

`sensor.music_source` holds the selected board's area (`none` for `—`) and the attributes
`interface: 1` and `capabilities`, the abilities in the order spectrum, level, rate, calibration,
gain. `binary_sensor.music_source_spectrum`, `_level`, `_rate` and `_calibration` are on while the
selected board has the ability (one entity per ability, because a visibility condition tests a state,
not an attribute). They are `on` or `off`, never `unavailable`.

An ability is what the board can do, not whether it sends data now. An existing entity that is
`unavailable` or `unknown` keeps its ability, so a board that is rebooting does not flicker the
page; a missing entity has none. `spectrum` needs a spectrum entity whose state, while it has one,
is 31 numbers; `level` one whose state is a number; `rate` a select whose options include eco,
normal and fast; `calibration` follows `level`; `gain` is the mic-gain entity existing. They are
re-read on start, on a change of the select and every minute, never on a spectrum frame.

## The cards

Both are Lovelace resources of type `module`, installed with the component (`domosenso render` and a
deploy) and served from `/local/domosenso/audio-sensor/<version>/cards/ambient-wave-card.js` and
`.../cards/room-meter-card.js`; `domosenso status` and the deploy keep the resource URLs in step
with the version. Their configuration keys are a contract (docs/COMPATIBILITY.md, STABLE: new
optional keys only).

### `ambient-wave-card`

The live wave: a spectrum or one value drawn as calm waves that swell and warm with the level.

| key | default | what |
|---|---|---|
| `source.kind` | (required) | `spectrum` (31 third-octave bands, comma-separated) or `scalar` (one number) |
| `source.entity` | (required, unless `source.demo`) | the entity read, for example `sensor.music_spectrum` or `sensor.music_level` |
| `source.attribute` | none | read this attribute instead of the state |
| `source.offset` | `0` | dB added to every reading: dBFS plus the SPL offset is dB SPL (`sensor.music_spl_offset`) |
| `source.axis` | `third_octave` | the only axis there is |
| `source.show` | `[31.5, 16000]` | the lowest and highest band shown, Hz |
| `source.history` | `40` | readings a time-based flavour keeps |
| `source.demo`, `source.scenario` | `false`, `electronic` | draw generated data (`electronic`, `jazz`, `vocal`, `orchestra`, `quiet`) |
| `flavour` | spectrum `dune`, scalar `centre` | spectrum: `still`, `swell`, `dune`, `veil`, `voices`, `halo`, `afterglow`, `bars`; scalar: `still`, `tide`, `centre`, `timeline`, `clocks`, `ripples`, `tint`, `bars` |
| `flavour_options` | `{}` | options of the flavour itself |
| `colour.palette` | `series` | `zones`, `series`, `calm`, or a list of colour stops `[[dB, colour], ...]` |
| `colour.neutral` / `colour.hot` | `30` / `70` | dB SPL where the wave is neutral and fully warm; hot must be above neutral |
| `colour.neutral_color` | `var(--primary-color)` | the neutral colour |
| `dynamics.rise` / `fall` | `200` ms / `4` s | how fast the wave follows a louder and a quieter level |
| `dynamics.hold` | `1.5` s | how long a band's peak holds before it sinks (afterglow) |
| `dynamics.tilt` | `true` | spectrum only: weight the lowest and highest bands up when colouring, so the mids do not dominate |
| `dynamics.eq.<range>` | `0` | a gain in dB, -18 to +12, for each of six ranges: `sub`, `bass`, `low_mid`, `mid`, `presence`, `air`; a number or an entity |
| `look` | none | a `sensor.` entity whose attributes set a whole look (`rise` ms, `fall` s, `hold` s, `tilt`, `eq`, `spectrum` and `level` as `{neutral, hot}`); it overrides the options it names, and is ignored while unavailable |
| `style.line_width` | `4` | CSS px, 0.5 to 12 |
| `fps` | `30` | frames a second, 1 to 60 |
| `height` | the card's | CSS height of the drawing area |
| `controls` | `false` | a console on the card for trying options (a session only, nothing saved) |
| `active` | none | an entity: while it is not `on` the card draws `still`, then its loop sleeps |
| `fallback` | `none` | `classic`: while the source is `unavailable`, `unknown`, never seen, or a spectrum is older than 5 s, draw Ramka's classic wave with an info icon; `none` keeps the flavour, calming |
| `loudness.entity` | none | a level entity (for example `sensor.music_level`): its value, rounded, with its unit (`dB` without one) in the top right corner, the size of the now-playing card's volume percentage (0.57 of the drawing area's height, 11 to 40 px: 36 px in the Ramka's strip), in the palette's colour for that value, a step towards the theme's text colour and with a halo of the card's background so it reads over the lines; hidden while it has no number and while the fallback's icon shows |
| `loudness.show` | `true` | whether the number shows; Ramka binds it to `input_boolean.<prefix>_music_loudness` |

Every number, boolean or choice above except `source.kind`, `source.entity`, `source.attribute`,
`source.axis`, `source.show`, `active`, `fallback`, `loudness.entity` and `height` may instead name an `input_number`,
`input_select`, `input_boolean`, `number`, `select` or `sensor` entity: the card reads its state on
every update, and an unusable state gives that option's default. `fallback` is a literal; entity
support may come later as an addition.

```yaml
type: custom:ambient-wave-card
source: {kind: spectrum, entity: sensor.music_spectrum, offset: sensor.music_spl_offset}
fallback: classic
```

### `room-meter-card`

An analogue meter of the room's level in dB SPL: needle, peak hold, zones, the clip mark, a strip of
recent readings and, on request, live tracking at 100 ms.

| key | default | what |
|---|---|---|
| `level` | (required) | 1 s RMS in dB SPL, for example `sensor.music_level` |
| `peak` | none | the loudest sample in that second, dB SPL |
| `leq` | none | a marker on the scale (an Leq sensor of the home's own) |
| `offset` | none | the SPL offset entity: its state places the clip mark (0 dBFS); its attribute `calibrated`, when true, drops the "estimated" note (the package's `sensor.<id_prefix>_spl_offset` and `sensor.music_spl_offset` carry it, from the board's calibrated flag) |
| `live_switch`, `live_level`, `live_peak` | none | the board's Live tracking switch and its fast level and peak (dBFS; the card adds the offset) |
| `min` / `max` | `20` / `120` | the scale, dB |
| `seconds` / `live_seconds` | `120` / `20` | length of the strip, normally and in live tracking |

The entity keys take entity ids only. The board's own level and peak are dBFS; the package's
`sensor.music_level` is the music board's level in dB SPL, and a peak in dB SPL (or a level for
another board) is a template sensor of the home's own: the board's Sound peak plus
`sensor.<id_prefix>_spl_offset`.

```yaml
type: custom:room-meter-card
level: sensor.music_level
offset: sensor.music_spl_offset
live_switch: switch.living_room_audio_sensor_living_room_live_tracking
live_level: sensor.living_room_audio_sensor_living_room_fast_sound_level
live_peak: sensor.living_room_audio_sensor_living_room_fast_sound_peak
```

## Music strip

SPEC-043. An addressable LED strip on the board's Grove port that follows the music the board
hears. The board itself listens, analyses and draws: nothing goes through Home Assistant or a
server on the way, so the light lands about 25–35 ms after the sound for the level and the bands,
and a beat about 35–45 ms after the hit (inference from the window and hop sizes; the trial below
measures it). People start to notice a light that comes after its sound at about 45 ms (ITU-R
BT.1359).

### The strip

Any 5 V SK6812 or WS2812B strip (GRB) works; the catalog's is M5Stack's Digital RGB LED Strip
SK6812 (A093 family, 60 LEDs per metre, RGB, a Grove conversion cable). M5Stack's page for the
board (docs.m5stack.com/en/core/Atom_VoiceS3R, SKU C126-ECHO) names the Grove port PORT.CUSTOM:
black GND, red 5 V, yellow G2 (GPIO2), white G1 (GPIO1). The sensor firmware uses neither pin. The
strip's data goes on GPIO2 by default; if the strip stays dark, set `strip.pin: GPIO1`.

### Wiring and power

The strip draws up to about 60 mA per LED at full white (20 mA per colour), so 120 LEDs can draw
7 A. Two wirings, both handled by the firmware's power limit:

| wiring | LEDs | power limit |
|---|---|---|
| From the board: the Grove cable's 5 V and ground | up to about 30 (cut at a marked line) | 500 mA, the default |
| Own 5 V supply (3–5 A): its 5 V and ground to the strip, ground shared with the board; on 2 m feed 5 V at both ends | the whole strip | the supply's rating |

The power limit works on what the LEDs draw after the light's brightness and gamma (Strip current
reports that estimate). It scales every frame down to the limit before it is sent, and caps a plain colour
(the light with the effect None) through the light's maximum brightness; it trusts the number you
give it, so set it to what the supply can deliver.

The board's 5 V rail also feeds the microphone, and the README's placement notes already show
Wi-Fi pulses on it as noise. A strip pulsing with the music on the same rail can put the music back
into the microphone. Check it once: in a quiet room, read Sound level with the strip off, then with
the strip on Pulse at full power (play a loud track elsewhere, or let the strip run its last frame).
If the quiet reading rises by more than 1 dB, use the own-supply wiring.

### What the board gets

The strip comes as a second ESPHome package, `esphome/music-strip.yaml`, which a board loads only
when its inputs item has `strip:`; a board without it builds as before. `domosenso add` writes the
lines into a new device file; an existing one adds them by hand (UPGRADE.md):

```yaml
substitutions:
  strip_leds: "120"        # the LEDs on the strip
  strip_pin: GPIO2         # only when not GPIO2
packages:
  strip: github://zerostorypoints/domosenso/components/audio-sensor/esphome/music-strip.yaml@audio-sensor/<version>
```

Every setting is an entity of the board, remembered on the board, so the strip works the same
while Home Assistant is down. Everyday ones are in the device page's Controls, the rest under
Configuration:

| entity | values (default) | what it does |
|---|---|---|
| Music strip | light: on/off, brightness, colour, effect | the strip; its brightness is the overall dimmer: the eye sees the square of the slider (50 % looks about half as bright), applied after the strip's own gamma, so the colours stay as they are; the effect is the style (None: a plain colour, capped at the power limit); the colour is the Single palette's |
| Strip style | Pulse, Glow, Bands, Centre meter, Spectrum, Ripple, Heat (Pulse) | the style: switches a lit strip, and is what a turn-on starts; follows a style chosen in the light's dialog |
| Strip palette | spectrum, warm, cool, single, custom, pastel (spectrum) | the colours the styles use; pastel is soft blue, mint, cream, peach and rose |
| Strip custom palette | 2–5 `#rrggbb` stops (`#ff3000,#ffb000,#2050ff`) | the custom palette; a typo keeps the last good one |
| Strip intensity | 0–100 % (60) | how far the music moves the brightness: at 0 every lit part glows steadily and the music changes only colour and position; at 100 quiet parts go dark and loud parts light up fully |
| Strip pastel | 0–100 % (0) | mixes every colour toward white at its own brightness: softer colours that blend with the room |
| Strip mounting | front, wall, floor (front) | front: sharp; wall and floor: smoother and blurred into a wash |
| Strip auto gain | on | follows the volume over about 10 s, so quiet listening still moves the strip |
| Strip sensitivity | −40 to +20 dB (0) | shifts every level: lower needs louder sound for the same brightness or colour, higher lights up sooner |
| Strip range | 10–60 dB (30) | the dB between a band's quietest and loudest look (Heat's first and last colour; dark and full in Spectrum and Bands): smaller tells bands of similar loudness apart |
| Strip attack, release | 0–200 ms (20), 50–2000 ms (300) | how fast the level rises and falls |
| Strip beat strength | 0–100 % (50) | how bright a beat's flash or ripple is |
| Strip beat sensitivity | 0–100 % (50) | how readily a jump in the low end counts as a beat; raise it if beats are missed, lower it if the strip flashes without one |
| Strip bass position | centre, ends, start, end (centre) | centre and ends mirror the music about the strip's centre, the bass in the middle or at both ends; start and end lay it out once along the strip, the bass at its beginning (the data end) or at its end, so a strip whose beginning is on the right reads bass to treble left to right with end. Centre meter grows and Ripple travels from where the bass is |
| Strip LEDs in use, first LED | 1 to `strip_leds`, 0 | a window on the strip; LEDs outside it stay dark |
| Strip power limit | 100–5000 mA (500) | the current the strip may draw |
| Strip current | mA, every 10 s | the estimated draw of the last frames |
| Strip reset settings | button | every setting above back to its default; the light stays as it is |

### Styles

The styles are the light's effects. With Strip bass position centre or ends, every style is mirrored about the strip's centre: one
microphone has no left or right, and the strip sits between two speakers.

| style | what it draws | suits |
|---|---|---|
| Pulse | the whole strip one colour; brightness from the level, a flash on a beat | any mounting |
| Glow | a colour from the music's balance (warm bass, cool treble), slow | wall, floor |
| Bands | low, mid and high zones blending into each other, each its band's level | wall, floor |
| Centre meter | a level meter from the centre to both ends, a falling peak dot | front |
| Spectrum | 8 bands mirrored from the centre, bass at the centre or the ends | front |
| Ripple | a beat sends a wave from the centre to both ends | front, wall |
| Heat | the bands laid along the strip; each part's colour is its band's level through the palette (quiet: the first colour, loud: the last); with Strip intensity its brightness follows the level too, so at 100 % a quiet band fades out (with the single palette: one colour, dark where quiet), at 0 % it is steady | front; with bass position start or end, bass to treble across the strip |

A beat is the low end (40–250 Hz) jumping well above its own mean over the last second: a kick
confined to the bass counts, the same at any volume and at any amount of bass at the board's spot.

A quiet room is not silent. The strip learns the room's floor (the quietest moment of the last
5 s, never above −50 dBFS) and stays dark until the sound is 6 dB above it, so room noise does not
light it.

After a boot the strip is off, and a turn-on without a style (Home Assistant's `keep`, a tap on the
light) starts the one in Strip style.

### Settings page

Home Assistant shows no description for a device's settings, so audio-sensor renders a page that
does: `music-strip.<lang>.yaml`, one view per board with a strip, its settings in groups (look,
placement, sound, power, and the automatic ones when `follow` or `ambient_light` is set), each group
explained above it in plain words. A home without a strip gets no page. Register it once in the home's
`configuration.yaml`:

```yaml
lovelace:
  dashboards:
    music-strip:
      mode: yaml
      title: Music strip
      icon: mdi:led-strip-variant
      filename: dashboards/music-strip.en.yaml
      require_admin: true
```

### In Home Assistant

The inputs item's `strip:` (`leds`, `pin`, `follow`, `ambient_light`, `entities`) renders, with
the board's other entities:

- `follow`: an entity whose playing (a media player) or on state means music. With it,
  `input_boolean.<id_prefix>_strip_follow_music` (off when new) turns the strip on while it plays
  and off `input_number.<id_prefix>_strip_follow_off_delay` seconds after it stops (0, a new
  helper's value, means 30 s); `input_select.<id_prefix>_strip_follow_effect` picks the style it turns on with (`keep`
  leaves the last one).
- `ambient_light`: an illuminance sensor anywhere in Home Assistant. With it,
  `input_boolean.<id_prefix>_strip_ambient` (off when new) sets the strip's brightness from the
  room's light while the strip is on, on every reading and when the strip turns on, at most every
  10 s and only when the brightness would move by 2 points or more: `..._dark_lux` and `..._bright_lux` the ends of the curve,
  `..._min_pct` and `..._max_pct` the brightness there, linear in log lux between. Until the curve
  is set (a new helper reads 0), 5 lx → 20 % and 300 lx → 100 % apply.
- For other components: `light.music_strip` (the selected music board's strip: on/off, brightness,
  style), `binary_sensor.music_source_strip` (attribute `light`, the board's strip light) and
  `script.audio_sensor_music_strip_palette` (field `stops`), the Ramka's palette sync.

### Trying it

After the flash: Sound level, Spectrum and the Ramka's visual read as before; Spectrum load rises by
the strip's analysis (expected under 10 % of a core); the quiet-room check above; then clap in
front of the strip and film it at 240 fps: count the frames from the clap's first sound to the
strip's change.

## Latency and update rate

How late the visual follows a bass hit is the sum of these stages. The times are read from the
code, not measured yet (inference); the measurement below replaces them.

| stage | `normal` | `fast` |
|---|---|---|
| FFT window (4096 points at 48 kHz, Hann; 8192 before): a hit reaches full weight | about 43 ms | about 43 ms |
| wait for the publish, which happens when a frame lands and the interval has passed | 0 to 200 ms | 0 to about 5 ms |
| what goes out | the mean of the frames since the last publish: a kick in one of two or three frames loses about 4 dB | the newest frame alone |
| ESPHome API (`batch_delay: 10ms`; the default 100 ms halved `fast`), Home Assistant, the `sensor.music_spectrum` alias, the websocket | tens of ms (not timed) | same |
| the card's rise (default 200 ms, never shorter than the gap between pushes) | about 200 ms to 90 % | about 200 ms to 90 %; a shorter rise works now |

The board's **Spectrum rate** select sets the profile:

| profile | interval | what goes out | cost |
|---|---|---|---|
| `eco` | 500 ms | mean of the frames | the lightest: two state changes a second |
| `normal` | 200 ms | mean of the frames | today's rate: five a second |
| `fast` | 85 ms (every other 43 ms frame hop; with 50 % overlap every sample is in a sent frame) | the newest frame | about twelve state changes a second, one websocket message per open dashboard each |

The intervals are measured (below). Each publish is one CSV of 31 values over the API,
one state change and one alias render in Home Assistant, and one websocket message per open
dashboard; the recorder excludes the spectrum in every profile. The
package adds the choice `input_select.audio_sensor_music_spectrum_rate` (a fresh one starts on
`normal`, its first option; a state that is no option reads as `normal`) and the flag `input_boolean.audio_sensor_music_watching`. Its automation sets
the selected board's select to the choice as it is, `fast` included (until 2026-12-13 `fast` held only
while the flag was on, which left no way to choose it by hand). The Ramka sets the flag while its music
view shows. The automation re-applies the profile when Home Assistant starts, when
the music source changes (the board it leaves goes back to `normal`), and on any change of a
board's select: a board coming back online, a change made on the board, and the board's own
safety, which drops `fast` to `normal` after an hour.

A sound map reads every board, not only the music board. The flag
`input_boolean.audio_sensor_map_watching` (the Media screen's Sound map turns it on while it shows)
puts **every** board on `fast`, whatever the choice, and back to `normal` 10 s after it turns off. With
five boards that is about sixty state changes a second while the map shows, so only while someone
looks; each board's own one-hour safety still applies and is re-applied like the music board's.

Each board also has the switch `input_boolean.<prefix>_sound_map_left_out` ("… left out of sound
maps"): on, the floor plan's sound maps leave that board out, its marker greyed and its area taken by
its neighbours. The board's offset sensor carries it as the attribute `left_out`, next to
`spectrum` and `calibrated`. A fresh switch is off: every board counts.

The card's `fps` (the Ramka's "Redraw rate") is how often the browser draws. It cannot make the
data newer; on a weak tablet a lower value still saves work.

**Measurement** (2026-10-30, one board, ESPHome 2026.9.1; the rest after a flash, results here):

| what | method | result |
|---|---|---|
| publish rate per profile | 60 s each; count the board's spectrum `state_changed` events in Home Assistant; within 10 % of 500 / 200 / 85 ms | `eco` 2.02/s, mean 499 ms (p90 569); `normal` 5.00/s, mean 200 ms (p90 304); `fast` 11.52/s, mean 87 ms (p90 163), 98 % of the frames. Before, with the API's default `batch_delay` of 100 ms, `fast` gave 5.97/s, mean 168 ms; the old firmware's fixed 200 ms gave 4.70/s, mean 212 ms |
| load, `eco` against `normal` | Spectrum load and the Home Assistant event rate over 10 min each | |
| sound to screen, `fast` and `normal` | a tone burst or kick near the microphone, 10 trials filmed at 240 fps beside the tablet; median and 90th percentile; target under 300 ms in 9 of 10 on `fast` | `fast`, rise 50 ms, the card before the no-stepping change, one track filmed at 120 fps, time from the kick in the soundtrack to half of the wave's colour change at its bass end: FFT 8192, median 333 ms, 0 of 8 under 300; FFT 4096, median 280 ms (225–362), 9 of 12 under 300. `normal` not filmed yet |
| the fallbacks | a restart gives `normal`; `fast` alone falls back after 60 min; the music view closed gives `normal` after 10 s | |

What is left (the untimed stages, the skipped measurements, the fall, bass detail, a measuring
tool) is collected in #126.

A long `fall` (default 4 s) with kicks twice a second keeps the low bands high between kicks, which
also reads as "not following" (inference); try a shorter fall on the Music page while measuring.

## In the Ramka

With `music_visual: spectrum` or `level` in the Ramka's inputs (0.4.0), its now-playing view draws
`ambient-wave-card` from the music aliases in its wave strip, with `fallback: classic`. Its look is
live: the Ramka's settings dashboard, Music page, sets the visual, the flavours, palette, dynamics,
line width and redraw rate through the Ramka's helpers, and its Advanced part holds this
component's sensor update rate (above), its music source select and the calibration (`input_number.audio_sensor_measured_offset`,
`input_text.audio_sensor_calibration_note`, `script.audio_sensor_apply_calibration`). The Ramka's
README ("Music visual", "Live settings", "Settings page") has the details. Its response profiles
bind the card's `look` and `dynamics.eq` options (SPEC-024); where to put the board for them:
"Placement", above.

## Moving from a local copy

A home that already runs its own copy of this firmware, package or cards keeps its entity ids:

1. `domosenso add audio-sensor@<version>`; in `domosenso/audio-sensor.inputs.yaml` give each board
   the values it runs today: `name` and `friendly_name` (the ESPHome substitutions, which fixed
   the ids Home Assistant built when the board was adopted), `mic_gain`, and `id_prefix` (the prefix
   of the home's own SPL offset helper, `input_number.<id_prefix>_spl_offset`).
2. Set `entities` to the ids the board has in Home Assistant (Settings, Devices, the board), key by
   key (`spectrum`, `level`, `peak`, ...); the default is only a guess from the names, and a renamed
   device keeps its old ids. The text sensors (Mic gain, Connected AP) are `sensor.*` too.
3. Point the device file at the remote package (the thin file `add` wrote) and keep the
   substitutions; flash once over Wi-Fi.
4. Remove the home's own copies the component now owns (package, cards and their Lovelace
   resources), `domosenso render`, `deploy <target> --plan`: the plan must show the component's
   files and no removed entity. A helper whose id is the same keeps its value, so a calibrated
   offset survives.

## The spectrum component

`esphome/components/audio_spectrum/` is an ESPHome external component. The package loads it from
this repository at the component's tag, so the `ref` in `external_components` is a literal that
`tools/catalog_check.py` compares with the manifest's version. The band maths are in
`spectrum_bands.h` with no ESPHome dependency, so `tests/test_audio_spectrum_bands.py` builds and
checks them on the host. When the spectrum goes out (the profiles and the publish rule) is in
`publish_policy.h`, the shared clock's line fits in `clock_fit.h`, the frame grid in `frame_grid.h`
and the onset detector in `onsets.h`; the live frames in `live_frame.h` (header, type 1) and
`chroma.h` (type 1's pitch classes),
`bass_frame.h` and `decimator.h` (type 2), `board_type.h` (what each microphone sends), `decay_fit.h` and `decay_frame.h` (type 3),
`weighting.h`, `levels.h` and `levels_frame.h` (type 4); all host-tested the same way.

## One time line for all boards (SPEC-082 Amendment 2)

Every Wi-Fi station keeps the timer of its access point (the TSF, in µs), corrected by the radio
from each beacon. Boards on the **same access point (BSSID)** therefore share a clock with no
message between them. The firmware pairs the TSF with its own timer every 100 ms and its sample
count with its timer every 200 ms, and fits a line through each (about 20 s before the first use).
Both lines run along the earliest pairs: a microphone callback is never early, and a TSF read waits
0.2–1.3 ms on the Wi-Fi driver, never less than its shortest wait, which is the same on every board. A
roam, a restarted access point or a dropped audio buffer breaks a line: Clock reads `none` and the
board is back after 10 s.

With the clock, the spectrum worker cuts its frames on a **grid**: frame *k* ends at TSF
*k* × 42 666.67 µs (one 2048-sample hop), within half a sample, on every board. Spectrum time names
the frame (at `eco` and `normal`, the newest frame of the mean), so a consumer that joins the boards
by Spectrum time compares the same 85 ms of sound everywhere instead of whatever arrived together.
Onsets steps are quarter hops on the same grid: step *s* ends at *s* × 10 666.67 µs; a step of
`-1` means no clock. Without a clock the worker cuts frames as before and Spectrum time is
`unknown`.

- **Mesh Wi-Fi:** each node is its own BSSID with its own TSF. Boards that should be compared pin
  the same BSSID in their device file (`wifi: networks: - ssid: ... bssid: ...`); Connected AP
  shows where each board is.
- **What is measured, what is not:** the grid and the fits are host-tested
  (`tests/fixtures/audio_spectrum/test_clock_grid.cpp`); how closely two boards' TSFs agree is not
  measured yet (tens of µs reported elsewhere; inference). The bench in SPEC-082 Amendment 2 decides.
- **Recorder:** Spectrum time and Onsets change with every Spectrum and are excluded like it.

## The live path, decays and levels (SPEC-084, SPEC-082 Amendment 3)

**`live_gateway`.** A board whose inputs item sets `live_gateway: aa:bb:cc:dd:ee:ff` (the
`live-sound` gateway's MAC) gets the substitution in its device file and sends every frame by
ESP-NOW, unicast at 24 Mbps, from the spectrum worker, before Home Assistant hears of it. Types:
1 (the bands, onsets and 12 chroma bytes of every hop, about 23 a second; unreleased, SPEC-092
§3a: 78 bytes, a 66-byte type 1 is an older board's with no chroma; header flags bit 2: the chroma are v2, whitened), 2 (the room's bass as 205 complex bins,
1.46–300 Hz, every 85 ms on the shared grid; only the IM73D122 (PDM) board sends it), 3 (a decay,
when one is found), 4 (levels, once a second). Each type has its own sequence number. The byte layouts are in SPEC-084 (header, type 1)
and SPEC-082 Amendment 3 (types 2–4); `tests/fixtures/live_frame/vectors*.json` are worked
examples. Without `live_gateway` nothing is sent and the firmware behaves as before; the sensors
above work either way. An existing device file gets the line by hand (UPGRADE.md).

**Decays (type 3).** The worker follows the octave envelopes its microphone covers (fourth-order
band-passes, 10 ms steps, octave index 0 = 16 Hz … 10 = 16 kHz): all eleven on the IM73D122 (PDM)
board, 31.5 Hz–8 kHz (1–9) on the ES8311 boards, whose microphone's datasheet is not read. The
16 kHz octave's upper edge is held at 18 kHz, to keep an 8 kHz tone out of it. When a band held
for 300 ms then falls 20 dB within 2 s, staying 10 dB above that octave's own noise floor (the
lowest 5 s Leq of the last 10 minutes, rising at most 3 dB a minute, so the stop after a long
passage still counts), it fits EDT and T20 (rejected below r² 0.9, when the slope
bends: a new note, or when either is under twice the octave's band-pass's own ringing: about 1.0 s
at 16 Hz, 0.51 s at 31.5 Hz, 0.26 s at 63 Hz, 0.13 s at 125 Hz). Octaves only: type 2's 683 ms
window would smear a single bin's fall to about 1.2 s, so no board sends per-bin decays (type 3
`kind` 1 stays reserved). No test signal: the music has to stop or a note end cleanly, so Reverberation
fills slowly, faster with music that has pauses.

**Levels (type 4).** Every sample goes through A, C and K weighting at 48 kHz (A and C within
0.05 dB of IEC 61672 to 4 kHz, within its class 1 limits above; K as BS.1770 publishes it). Each
second: LAeq, LCeq, LCpeak, crest, the momentary loudness of the last 400 ms, L90 of the last 60
LAeq values, hum from the type-2 spectra, and the clipped samples. Type 4's loudness is the 400 ms
ending the second; a field without a value (hum before the first type-2 window) reads −32768, and
silence or anything out of range is clamped to ±32767 (dB × 10). Type 4 carries them in dB SPL by
the offset it says it used. Home Assistant gets the slow view every 10 s (the table above). Type 3
keeps its own per-octave noise floor: L90 is broadband and A-weighted, too high a floor for most
octaves.

**Cost.** Spectrum load now also counts the decimator, the decay envelopes and the levels, which
run as the samples are read, so it reads higher than before the change for the same work plus the
new. The worker logs the bytes of its 8 KB stack never used, once a minute at INFO (a warning
under 1 KB); the package's logger is at WARN, so set `logger: level: INFO` in a device file to see
it on the bench.

## Limits

- Not a measurement microphone: an analog MEMS capsule on a small board, one gain, no frequency
  correction curve. The SPL offset is one number per board.
- Tested on one board in one home. A second board in the same home is assumed to work, not tested.
