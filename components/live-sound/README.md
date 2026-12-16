# live-sound

The audio-sensor boards' frames on the screens within milliseconds ([SPEC-084](../../.ai/specs/SPEC-084-2026-12-13-live-sound.md)).
Each board sends every frame by ESP-NOW to a **gateway**, an ESP32-S3 on the screen host's USB; a
relay on the screen host passes the newest frame per board to the cards. Home Assistant's own path
is unchanged and stays the cards' fallback.

```mermaid
flowchart LR
  S[audio-sensor boards] -- "ESP-NOW unicast" --> G[gateway<br/>ESP32-S3 on USB]
  G -- "USB records" --> R[relay on the screen host]
  R -- "WebSocket /live" --> C[cards]
  G -. "diagnostics" .-> HA[Home Assistant]
```

## The gateway

- **Hardware:** any ESP32-S3 module with native USB (USB-Serial-JTAG), plugged into the screen
  host. On a board with two USB ports, use the one marked USB (not UART): that port carries the
  records, the log goes to UART0.
- **Device file** (the home's): `domosenso add` writes `<gateway_name>.yaml` once into the home's
  ESPHome directory from the inputs (`esphome/device.yaml.j2`); the home owns it afterwards, so a
  later change of `boards` is made in that file by hand. `bssid` is required, `boards` lists the
  boards by name and Wi-Fi station MAC (on the board's ESPHome device page in Home Assistant, or in
  its log); MACs are written in lower case. What `add` writes, for reference:

  ```yaml
  substitutions:
    gateway_name: "live-sound-gateway"
    bssid: "aa:bb:cc:dd:ee:01"
    boards:
      - {name: Sofa, mac: "aa:bb:cc:dd:ee:10"}
      - {name: Window, mac: "aa:bb:cc:dd:ee:11"}
  packages:
    gateway: github://zerostorypoints/domosenso/components/live-sound/esphome/live-sound-gateway.yaml@live-sound/0.2.0
  api:
    encryption:
      key: !secret api_encryption_key
  ota:
    - platform: esphome
      encryption:  # uploads authenticated with the API key
  ```

- **One channel:** ESP-NOW peers must share a Wi-Fi channel. The gateway joins the access point in
  `bssid`, the one the boards use; on a mesh, a board that roams to a node on another channel
  stops reaching the gateway, and its `<name> live frames` falls to 0.
- **The board's MAC for `live_gateway`:** the gateway's Wi-Fi station MAC, in its log at boot or on
  its ESPHome device page in Home Assistant.

### Diagnostics

Per board in `boards`: `<name> live frames` (frames per second over the last 10 s) and
`<name> live RSSI` (dBm, their mean). For the gateway: `Live channel`, `Live BSSID` and
`Live drops` (packets dropped since boot). Drops grow when nothing reads the USB port (the relay
stopped: the 64-record ring fills) or for a packet over 512 bytes.

### The USB record

Every ESP-NOW packet becomes one record on USB-Serial-JTAG, little endian:

`A5 5A` · len u16 (8 + 6 + 1 + payload) · rx_tsf u64 (the gateway's TSF at receipt, µs) · source
MAC 6 · rssi i8 · payload · CRC-16/CCITT-FALSE u16 over len to the end of the payload. A reader
resyncs on the next `A5 5A` whose CRC holds. `tests/fixtures/live_gateway/records.json` holds
worked examples, one per frame type.

### Known quirk: XMC flash

Some ESP32-S3 modules with XMC flash (JEDEC ID `20 70 18`) boot-loop on ESP-IDF 5.5.5, whose
strict XMC check does not list that part. The stock bootloader works on other modules. For such a
module, build with a patched bootloader that is local to the build, never a patch of the shared
IDF cache:

1. Copy IDF's `components/bootloader_support` into `<build dir>/bootloader_components/`.
2. In its `bootloader_flash.c`, `is_xmc_chip_strict()`, accept manufacturer `0x70` with capacity
   IDs `0x17` to `0x20` (the branch next to `mfid == 0x50`).
3. Compile and flash over USB as usual; OTA updates do not touch the bootloader.

## The relay

A Python service on the screen host (`host/`): it reads the gateway's records from USB, keeps the
newest frame per board and type, and sends them to the cards by WebSocket (`/live`); `/health` shows
each board's frames per second, last age and RSSI; `/client.js` and `/worker.js` are the cards'
browser client.

- **Install** (a human, on the screen host, in `host/`): `sudo ./install.sh`, then once
  `sudo systemctl start live-sound-relay`. The port is the input `relay_port` (default 8124):
  `sudo RELAY_PORT=<port> ./install.sh` writes it into a new `/etc/live-sound/relay.env`; an existing
  `relay.env` is the home's and is kept (edit `RELAY_PORT` there and restart). The cards' `live_feed`
  is `http://<screen host>:<relay_port>`.
- **Restart:** `sudo systemctl restart live-sound-relay` (after editing `relay.env`). Running
  `install.sh` again after an upgrade restarts a running relay on the new code.
- **Check:** `curl http://<screen host>:<relay_port>/health`.

## The analysis (optional, SPEC-085)

A second service on the screen host, `live-sound-analysis`, reads `/live` like a card and turns the
boards' frames into facts about the music. Its first analysis is the **tempo and beat**: the onsets
of the clearest board (or `rhythm_board`) give the tempo, and the next beat is predicted on the
boards' clock, so a screen can pulse on the beat itself. It publishes them back to the relay as type
16 on `/publish` (accepted only from the screen host itself), and serves `/analysis` (JSON) for Home
Assistant's `sensor.live_sound_tempo`. It works with one board.

Its second analysis is the **energy** (SPEC-086): loudness, rhythmic activity (how much of the last
seconds' blocks rise 3 dB over the 10 s median) and brightness (the spectral centroid), smoothed over
5 s into one value 0-1, served under `energy` on `/analysis` and exposed as `sensor.live_sound_energy`
(in %, unknown in silence). A home with boards in several rooms sets `RHYTHM_BOARD` (the
`rhythm_board`) to a board in the listening room, so the energy describes that room.

Its third analysis is the **bass notes the room prolongs** (SPEC-088). Per board that sends type 2,
it sums the bass into the 39 semitones A0-B3, levels each against its neighbours (±5 semitones) and
averages that over this evening and each of the last 7 days while music plays. Any one track has its
own bass line and key; after an evening of different music what still stands 3 dB over its
neighbours is the room. A note counts once the evening (or day) holds 20 minutes of music from 5
stretches of music, or 60 minutes; the week takes the median of its days and a note booms on 3 of
them, so one album in one key does not make the week. The module keeps its days in the service's
state directory, and serves them under `boomy` on `/analysis`, exposed as
`sensor.live_sound_boomy_notes` (the top note; the rest in attributes). The thresholds are first
guesses, to be tuned on recorded evenings.

Its fourth is the **room's bass curve between boards** (SPEC-090), for a home with two or more boards
that send type 2 on one TSF time line. Every window the boards cut on the same grid gives both boards'
bass as complex bins up to 300 Hz. Over minutes of music the module sums the cross spectrum against a
reference board near the speakers (`room_curve_reference`, `ROOM_CURVE_REFERENCE` in
`analysis.env`; empty: the board with the most bass after a minute of music, kept once chosen). Their
ratio is how the bass at each board differs from the bass at the reference, and the coherence says
which notes to trust. The music is the test signal; no sweep is played. Two horizons: `now` forgets
with a 10-minute time constant, `long` keeps all music and is stored (`room_curve.json`). It is served
under `room_curve` on `/analysis`, exposed as `sensor.live_sound_room_curve` (the minutes of music; the
curves, per note A0-B3, in attributes). A board's curve is ready after 10 minutes of music with 8 of its notes at a coherence of 0.6. On 3 minutes of real music the phases between four boards held to
2-5°, and about half the bins reached 0.6. With one board the state is `one_board`: Boomy notes is the
one-microphone answer.

**Before and after** (SPEC-091): `input_button.live_sound_room_curve_mark` freezes every board's long
curve as "before" (refused, with a notification, under 10 minutes of music) and measures "after" from
the music since. The sensor's `compare` attribute gives both curves per board, the notes that changed
by 1.5 dB or more where both are trusted (γ² ≥ 0.8), and the spread: per note, how far the places
differ (the reference at 0 dB), averaged over the notes every board trusts. Lower is more even. The
ratio of two boards cancels the music, so the music after need not be the music before. Everything is
relative to the reference board: do not move it during a comparison.
`input_button.live_sound_room_curve_clear` ends it. The service answers both on `/room_curve/mark`
and `/room_curve/clear` (GET), called by the package's `rest_command`s.

**The room source** (SPEC-093): one spectrum for the screens from every calibrated board. Home
Assistant sends each listed board's calibration (audio-sensor's SPL offset and its 31 band offsets)
to `/room/offsets` at start and every 5 minutes. For each grid step the module waits for every board
that sent in the last second, at most 60 ms past the step's first frame, and combines their dB SPL per
band: the mean in dB by default (`room_average: power` for the energy average; a power average is ruled
by the board at a room mode), optionally weighted (`room_weights`). A board within 3 dB of its own
floor in a band (its 2nd percentile over the last hour) leaves that band; where every board is at its
floor the band is flagged, so a screen draws nothing rather than a microphone's self-noise. The result
goes back on the relay as **type 17**: 31 bands in half-dB SPL, the floor mask and the count of boards.
With one calibrated board it is that board; with none, nothing is sent. `sensor.live_sound_room_level`
is its A-weighted level over 10 s; the track landscape's columns come from it while it is live.
Measured before building (2026-12-15, at quiet listening): calibrated boards agreed within about
±4 dB from 1 to 4 kHz, and boards at a room mode read 10-13 dB more at 160-315 Hz.

**Every measurement from all boards** (SPEC-093 Amendment 1), each by the method that fits it:

| measurement | from the boards | why |
|---|---|---|
| level (type 17 bytes 36-37, `sensor.live_sound_room_level`) | the energy mean of each board's A-weighted level | the spatial average of a sound level (ISO 3382-2); a dB mean under-reads a room with modes |
| spectrum shape (type 17 bands) | the dB mean | one board at a mode does not rule the picture |
| crest | the median | the music's property; within 1 dB on every board |
| key, chords, landscape harmony | the sum of the v2 boards' chroma, each frame as shares | the harmony is the same everywhere; v1 chroma are too flat to add |
| brightness (energy) | the room spectrum's centroid | the room's balance |
| boomy notes | per note the median over the boards that send type 2 | a note booming at most positions is the room's |
| tempo, beat, activity | the board with the clearest onsets, chosen among all | measured: near the speakers the direct sound gives the clearest onsets, and an average of all boards is no clearer (0.149 against 0.155) |
| room curve, sound map | each board | the differences between boards are the point |

**The room check** (SPEC-094) says whether the boards are fit for the room source. Over the last
10 minutes of music (the room over 45 dB(A)), one sample a second per board: its 1-4 kHz against the
room (calibrated boards agreed within ±4 dB; over ±6 dB is `calibration`), the bands under 8 kHz at its
own floor (over 6 is `own_noise`), its onset contrast (reported, not judged: the threshold needs more
rooms), whether it sends the old chroma (`old_firmware`) and boards that send but are not calibrated
(`not_calibrated`). Served under `room.check` on `/analysis`, exposed as
`sensor.live_sound_room_check` (`none | one_board | listening | check | ok`; findings after 5 minutes),
and as the notice `live-sound.room_check` per board (`sensor.live_sound_notices`, info, glance). Only
boards whose calibrated flag is on join the room source; the push sends the flag, and a board whose
flag goes off leaves it.

Its fifth is the **track landscape** (SPEC-092), for the media screen's view of the playing track.
From the tempo module's board it writes a column every 2 s while the music gate is open (a pause
writes none) and keeps 15 minutes: the 31 bands' mean power, the 3 s loudness (K-weighting
approximated per third octave), the music gate's share, the tempo, and the **harmony**. Boards with
the SPEC-092 firmware send 12 pitch classes in each type-1 frame (78 bytes); their type-2 bass, folded
into 12 classes through Boomy's semitone map, is added at half weight, with the notes the room makes
boom weighted down by their excess. Chords (24 triads and "no chord") are found per beat while the
tempo is locked, otherwise per 0.5 s, and smoothed by Viterbi over the last 8 beats. The local key
per column is tracked by a hidden Markov model over the 24 Krumhansl-Kessler keys, one 2 s column at
a time: a key shows once it is 80 % likely for 12 s (a track's first key 60 %), and its colour goes back
to where it took the lead; a pause over 4 s starts again, and so does a track's start that Home Assistant reports
(`rest_command.live_sound_landscape_track`, `GET /landscape/track?start=`). A modulation shows in about 45 s. A board with the older firmware (66-byte type 1) gives `harmony: no_chroma`.

The service serves it under `landscape` on `/analysis`, merged to 4 s columns and 24 bands, exposed
as `sensor.live_sound_landscape` (the number of columns; read every 5 s, excluded from the recorder):

| attribute | content |
|---|---|
| `board`, `column_s` (4), `bands_hz` (24 centres), `columns` (n, at most 225) | |
| `until` | ISO time of the last column's end; column i ends at `until − (n−1−i)·4 s` |
| `cells` | base64 of n × 24 bytes, column after column, bass first: (dBFS + 90) × 2; 0 is "−90 or nothing" |
| `loudness` | n × dBFS or null (a gap) |
| `music` | n × the music gate's share, 0-1 |
| `bpm` | n × int or null |
| `key`, `chord` | n × code or null: tonic or root 0-11 (C = 0), +12 for minor; `key` null is unclear, `chord` null is no chord |
| `chroma` | 12 base64 digits per column (`A` = 0 … `/` = 63), each the class's share × 126 |
| `harmony` | `ok` or `no_chroma` |
| `volume_steps`, `volume_level` | [{at (ISO), db}], the last level reported (null: never) |

Cells and loudness have the **volume steps** taken out: Home Assistant reports a change of the
player's volume with `rest_command.live_sound_landscape_volume` (`level`, 0-1; the service's
`GET /landscape/volume?level=`); the step is the median over the 24 bands of the 3 s after minus the 3 s
before, changes within 3 s are one step, and a step against the knob's direction is not taken. The
room's real loudness is `loudness` plus the steps before that column. The analysis does not know
where a track starts: the view cuts the columns at the track's start and computes the **track's key**
itself from `chroma` over those columns (`harmony.key_of` is the reference). The landscape is kept in
memory only: a restart of the service starts an empty picture.

- **Install** (a human, on the screen host, in `host/`): `sudo ANALYSIS=1 ./install.sh` (adds
  `python3-numpy`; `ANALYSIS_PORT`, default 8125, `RHYTHM_BOARD` and `ROOM_CURVE_REFERENCE`, a
  board's MAC or empty, go into a new `/etc/live-sound/analysis.env`), then once `sudo systemctl start live-sound-analysis`.
- **Home Assistant:** set the inputs `analysis: true` and `screen_host` (the name or address Home
  Assistant reaches the screen host by), render and deploy: the package adds the `rest` sensor.
- **Check:** `curl http://<screen host>:8125/analysis`; the relay's `/health` lists the publisher
  under `publishers` and its frames under `boards` (source id `02:44:53:41:00:00`).
- **Tuning:** `python3 -m live_analysis.record --seconds 600 --out feed.bin` on the screen host writes
  the feed (levels, never audio) to a file; `live_analysis.record.replay` feeds it to the tracker.
- A crash or a stop of the analysis costs only the derived frames: the relay and the boards' frames
  are not affected.

### Trust boundary

The cards load `client.js` and `worker.js` from the relay over plain HTTP and run them inside Home
Assistant's frontend, with the rights of the signed-in user. Whoever can change those files or
answer on the relay's address can therefore act in Home Assistant as that user. Keep the relay on
the home's LAN, never reachable from outside, and its files root-owned (`install.sh` puts them in
`/opt/live-sound` as root; the service runs as an unprivileged dynamic user and cannot write them).

## Reference signal (optional, SPEC-095)

The room's microphones hear the music after the speakers and the room, with a weak low end, so the
key they find is often late or wrong. With a reference the analysis also reads the player's own
signal on the screen host and finds the key from that: `key_ref` per landscape column, and
`sensor.live_sound_reference` (state `off`, `idle`, `live` or `silent`). The media screen then shows
the player's key and names its source ("player" or "room").

Today the reference is a Roon zone that plays into an ALSA loopback on the screen host, grouped with
the home's player. The capture opens only while that zone plays, in the format Roon chose, and closes
with it; Roon is never held to a rate.

1. On the screen host: `sudo ANALYSIS=1 REFERENCE_DEVICE=hw:Loopback,1,0 ./install.sh`. It loads
   `snd-aloop` now and at every boot and adds `REFERENCE_DEVICE` to `/etc/live-sound/analysis.env`.
2. If the Roon Core runs on another machine, install Roon Bridge on the screen host first.
3. In Roon (Settings → Audio), enable the loopback's playback device (`hw:CARD=Loopback,DEV=0`) and
   give it a name. In that zone's DSP settings turn on sample rate conversion to a fixed 48 kHz: the
   loopback's two sides share one format, so a capture still open when the zone changes rate between
   tracks would hold the zone to the old rate. A fixed rate never changes; the home player's own zone is not
   affected. After a Roon restart check that it is still enabled: twice it was not, and the
   notice `live-sound.reference_silent` says so.
4. In the inputs: `reference_device: hw:Loopback,1,0`, `reference_zone` (that zone's entity, for
   example `media_player.analysis_reference`) and `reference_with` (the home's player, for example
   `media_player.living_room`). Render: the automation `live_sound_reference_join` groups the zone
   with the player whenever the player starts.

Later the reference can be the amplifier's pre-out on an audio interface: the same input, with the
interface's capture device.
