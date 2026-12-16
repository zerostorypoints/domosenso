# live-sound upgrade notes

## 0.2.0 — the analysis: energy, boomy notes, room curve, before/after, track landscape and harmony

### the reference signal (SPEC-095)

- **Optional and additive.** Without `reference_device` nothing changes: `sensor.live_sound_reference`
  reads `off` and the landscape's `key_ref`, `chroma_ref` and `music_ref` stay empty.
- To use it: the steps in the README's "Reference signal" (install.sh with `REFERENCE_DEVICE`, the
  Roon output, the inputs `reference_device`, `reference_zone`, `reference_with`), then render.
- The analysis service now runs with the `audio` group: rerun `sudo ANALYSIS=1 ./install.sh`.
- New notice kind `live-sound.reference_silent`.

### the room check and onboarding (SPEC-094)

- **Only calibrated boards join the room source.** A board whose offset sensor has `calibrated: false`
  leaves it at the next push (every 5 minutes). Calibrate every board you want in the room
  (audio-sensor's measuring tool), or turn on its calibrated flag if its offset is known.
- Additive: `sensor.live_sound_room_check`, `sensor.live_sound_notices` and the notice kind
  `live-sound.room_check`; rerun `sudo ANALYSIS=1 ./install.sh` and render.

### the room source (SPEC-093)

- **Additive, with `analysis`.** Rerun `sudo ANALYSIS=1 ./install.sh` on the screen host, then render:
  the package adds `sensor.live_sound_room_level`, `rest_command.live_sound_room_offsets` and the
  automation that sends each listed board's calibration (audio-sensor's `sensor.<board>_spl_offset`
  and its `band_offsets`) at start and every 5 minutes. The analysis then publishes type 17 (the room's
  calibrated bands) on the relay; a client that does not know it ignores it. The offsets are kept in
  `room_offsets.json` in the service's state directory.
- **Fix (2026-12-15):** the calibration push finds each board's offset sensor through its `spectrum`
  attribute (audio-sensor's offset sensors are template sensors without a device). The first version
  stopped with "Must provide a device or entity ID" and the room stayed `no_offsets`. Render again; the
  inputs do not change.
- **The boards in `boards:` must be calibrated** (audio-sensor's SPEC-080 offset): a board without
  an offset sensor stays out of the room source; with none, no type 17 is sent and the screens keep
  their board.
- To change how boards combine, add `ROOM_AVERAGE=power` or `ROOM_WEIGHTS=<mac>=<weight>,...` to an
  existing `/etc/live-sound/analysis.env` by hand and restart the service.
- **Amendment 1, every measurement from all boards:** `sensor.live_sound_room_level` is the energy
  mean of the boards' levels and gains `crest`; type 17 carries the room's LAeq in bytes 36-37;
  the harmony sums every v2 board's chroma; the energy's brightness is the room's; Boomy's results
  are the median over 2 or more boards (`source: room`), and `board` stays the board whose live
  bass the view draws. A home that points `room_level_sensor` at the room level starts new
  statistics: about 2 dB more than the board near the speakers read in one living room.
- The track landscape's columns are the room's while type 17 is live (its levels shift by about the
  boards' offset difference once, as when the chosen board changes); the key stays the chosen board's.

### the track landscape and the harmony (SPEC-092)

- **Additive, with `analysis`.** Rerun `sudo ANALYSIS=1 ./install.sh` in `services/live-sound/` on
  the screen host, then render: the package adds `sensor.live_sound_landscape` (its own `rest`
  resource, every 5 s), `rest_command.live_sound_landscape_volume` and a `recorder: exclude:` for the
  sensor (about 15 KB of attributes). Home Assistant merges the package's exclude list with the
  home's and other packages' lists; a home whose own `recorder:` sets `exclude: entities:` needs
  nothing else. Until the service is reinstalled the sensor is unknown.
- **Harmony needs the boards' firmware** with 12 chroma bytes in type 1 (78 bytes; audio-sensor's
  SPEC-092 firmware). The relay passes both lengths unchanged; with an older board the landscape
  says `harmony: no_chroma` and nothing breaks.

### room curve before and after (SPEC-091)

- **Additive, with `analysis`.** Rerun `sudo ANALYSIS=1 ./install.sh` on the screen host, then
  render: the package adds two `input_button`s, two `rest_command`s and two automations. Until the
  service is reinstalled, a press answers with a notification asking to reinstall it.

### the room's bass curve between boards (SPEC-090)

- **Additive, with `analysis`.** Rerun `sudo ANALYSIS=1 ./install.sh` in `services/live-sound/` on
  the screen host (a running analysis restarts on the new code), then render: the package adds
  `sensor.live_sound_room_curve`. It keeps `room_curve.json` in the same state directory. To name the
  reference board, add `ROOM_CURVE_REFERENCE=<mac>` to an existing `/etc/live-sound/analysis.env` by
  hand (a new one gets the line from the variable) and restart the service. A home with one board sees
  the state `one_board`.

### the bass notes the room prolongs (SPEC-088)

- **Additive, with `analysis`.** Rerun `sudo ANALYSIS=1 ./install.sh` in `services/live-sound/` on
  the screen host: the unit gains `StateDirectory=live-sound-analysis`, where the module keeps its
  evening and its last 7 days (`boomy.json`, saved every minute and on stop). Then render: the package
  adds `sensor.live_sound_boomy_notes`. It needs a board that sends type 2 (the PDM boards); without
  one its `state` attribute says `no_bass`.

### the energy module (SPEC-086)

- **Additive, with `analysis`.** Rerun `sudo ANALYSIS=1 ./install.sh` in `services/live-sound/` on the
  screen host and restart `live-sound-analysis`, then render: the package adds
  `sensor.live_sound_energy`. Without the updated service the sensor stays unknown.

### the analysis service, tempo and beat (SPEC-085)

- **Optional, additive.** Without the input `analysis` nothing changes. With it: rerun
  `sudo ANALYSIS=1 ./install.sh` on the screen host (installs `python3-numpy` and the
  `live-sound-analysis` unit), start the service once, set `screen_host` and render: the package
  `packages/live_sound.yaml` adds `sensor.live_sound_tempo`.
- **The relay** gains `/publish` (loopback only; derived frame types 16–31, never a board's) and
  `/health` keys `publishers` and `refused`. A relay updated without the analysis behaves as before.
- **The client** decodes types 16–31 and gains `rhythm()`; `status()` still counts the boards'
  frames only. Old cards ignore type 16.

## Unreleased: 0.1.0 — gateway, relay and browser client

New component (SPEC-084). The gateway firmware: ESP-NOW in, binary records out on USB-Serial-JTAG,
diagnostics per board in Home Assistant. The relay on the screen host (`host/`, `sudo ./install.sh`)
passes the newest frame per board to the cards by WebSocket and serves their client. Flash a
gateway (README.md), install the relay, then set `live_gateway` on the audio-sensor boards and
`live_feed` on the media screen (or a floor plan card). Nothing to migrate.
