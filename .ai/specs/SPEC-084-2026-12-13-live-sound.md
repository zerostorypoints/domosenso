# SPEC-084: live-sound, a direct ESP-NOW path from the audio boards to the screens

- **Status:** approved 2026-12-13 by the owner.
- **Source:** a home owner, 2026-12-13, with five audio-sensor boards in one living room and a
  media screen on a screen host (SPEC-064): with dynamic music the spectrum strip and the floor
  plan's Live map trail the sound clearly. The owner picked a direct stream that bypasses Home
  Assistant, over ESP-NOW to a gateway on the screen host's USB ("path B"), after a spike in that
  home (numbers below). The home's design document holds the measurements; this spec takes what
  any home needs.
- **Builds on:** SPEC-082 (the boards' measurement firmware; its amendment "one time line for all
  boards" gives the shared TSF clock and the frame grid; its amendment "the room's bass, decays and
  levels as typed frames" gives the payloads of types 2–4), SPEC-083 (the room's modes view, a
  consumer of type 2), SPEC-064 (screen-host, the PC the relay runs on), SPEC-067 (media screen),
  SPEC-028 Amendments 10–11 (the floor plan's Live map).
- **Amendment numbers:** the time line is SPEC-082 Amendment 2, the typed frames ("the room's
  bass, decays and levels as typed frames") are SPEC-082 Amendment 3.

## Goal

A home with audio-sensor boards and a screen host gets every spectrum frame of every board on its
screen's cards within a few milliseconds of the frame leaving the board, with the age of each frame
known end to end, so that a slow screen shows fresh data at a lower frame rate and never old data.
Home Assistant keeps its path unchanged; the cards fall back to it when the live path is absent.

Why the Home Assistant path cannot carry it (measured in the source home, 2026-12-13, inference
that it holds elsewhere): the frontend hands every state change to every card in order and
cannot skip a stale one. With five boards publishing about 60 spectra a second and a Live map
painting, a kiosk fell to 8.6 frames a second and the states queued: 9 s late, then 14 s a minute
later. Arrival at Home Assistant alone was 30 ms (median) above the best case, p90 50 ms, max
110 ms.

What the spike measured (one board, ESP-NOW unicast of every frame to an ESP32-S3 on the screen
host's USB): 23–24 frames a second, all arriving, RSSI −54 dBm, about 3 ms from the frame's last
sample to send, arrival on the host within 26 ms (median, p90 34) of the best case, text logging
over USB included.

Target, from ITU-R BT.1359-1 (picture late against sound is the narrow side): sound to photon under
about 90 ms is acceptable, under about 45 ms unnoticed; jitter counts as much as the mean. This
spec covers the transport (phases 1–2 of the source design): it removes the Home Assistant stages
and the queue, not the 85 ms analysis window, which a later firmware change (shorter hop) shortens.

Placement test (`docs/PRINCIPLES.md`): (1) Home Assistant has no low-latency stream from devices to
a dashboard; its state machine is the queue above. (2) Any home with audio-sensor boards and a
screen host can use it unchanged: the gateway's MAC, the access point's BSSID and the host's
address are inputs. → **a new component `live-sound`** (gateway firmware, relay, browser client),
plus additive options in `audio-sensor` (the sender), `media-screen` and `floorplan` (the cards).

## Design

```mermaid
flowchart LR
  S[audio-sensor boards<br/>audio_spectrum] -- "ESP-NOW unicast, 24 Mbps,<br/>typed frames" --> G[live-sound gateway<br/>ESP32-S3 on USB]
  G -- "USB records" --> R[live relay<br/>on the screen host]
  R -- "WebSocket /live, binary" --> W[client: Web Worker]
  W --> C[cards: media-screen strip,<br/>floorplan Live map]
  S -. "Wi-Fi API, as today" .-> HA[Home Assistant]
  HA -. "states; fallback" .-> C
  G -. "diagnostics" .-> HA
```

Two independent paths leave each board. The live path carries every frame to the screens; the Home
Assistant path stays what it is. The gateway never forwards spectra to Home Assistant. Every stage
of the live path overwrites instead of queueing (relay slot, per-client send, worker slot).

### 1. The frame (contract between firmware, relay and client)

Version 1, little endian, header 19 bytes:

| offset | field | type | meaning |
|---|---|---|---|
| 0 | magic | 2 × u8 | `D`, `S` |
| 2 | version | u8 | 1 |
| 3 | type | u8 | table below |
| 4 | flags | u8 | bit 0 clock valid, bit 1 calibrated offsets applied (0 in v1); other bits 0 |
| 5 | seq | u16 | per board and type, wraps |
| 7 | grid | i64 | the frame's end on the TSF line in steps of 1 024 samples at 48 kHz (128 000/6 µs ≈ 21.3 ms) from TSF 0; −1 without a clock |
| 15 | send_tsf | u32 | TSF at send, low 32 bits, µs |

The grid unit is fixed: it does not change when a later firmware halves the hop. At today's hop
(2 048 samples) frames land on even steps (`grid = hop index × 2`).

**Type 1, live** (66 bytes in all):

| offset | field | type | meaning |
|---|---|---|---|
| 19 | bands | 31 × u8 | third-octave level, dBFS × −2 (0.5 dB steps); 255 = below −127 dBFS (and for a band without a value) |
| 50 | onsets | 16 × u8 | the onset detector's flux (`onsets.h`: mean rise in dB of the band's bins), 4 blocks of 512 samples (10.7 ms) × 4 bands (< 150 Hz, 150–800 Hz, 0.8–4 kHz, > 4 kHz), block-major (block 0 bands 0–3, then block 1, …); value = min(255, round(flux × 8)), so 1/8 dB steps up to 31.9 dB |

**Types:**

| type | content | rate | size | relay policy | latency class |
|---|---|---|---|---|---|
| 1 live | above | every hop (~23/s) | 66 B | newest per board | critical: sent first |
| 2 bass | SPEC-082, typed-frames amendment, type 2 | ~12/s, IM73D122 (PDM) boards only | 439 B (payload 420 B: 205 bins, 1.46–300 Hz; one ESP-NOW v2 packet) | newest per board; the client groups the boards' frames by grid step | bulk |
| 3 decay | SPEC-082, typed-frames amendment, type 3 | rare events | 35 B (payload 16 B) | **kept**: a queue of 32 per board, by seq | bulk |
| 4 levels | SPEC-082, typed-frames amendment, type 4 | 1/s | 41 B (payload 22 B) | newest per board | bulk |

This spec owns the header, the type numbers and the relay policy; the payloads of types 2–4 belong
to SPEC-082. The relay passes types 2–4 through unparsed except their type and grid; it computes
nothing. A receiver ignores an unknown version or type; new fields go at the end of a payload.

**Version 0** (the spike's frame, 45 bytes: `D`, `S`, 0, seq u8, grid i32 in 2 048-sample hops,
send_tsf u32, proc u16 (µs from the last sample to send), 31 bands as in type 1) is decoded by the
relay as type 1 with zero onsets and grid × 2, until all boards run version 1. The bridge is removed
in the first `live-sound` minor version after the firmware release, with an `UPGRADE.md` entry.

### 2. Sender (`audio-sensor` firmware, `audio_spectrum`)

- New optional option `live_gateway: <MAC>` (substitution `live_gateway`, default empty). Empty: no
  ESP-NOW, the firmware behaves exactly as today.
- ESP-NOW starts once Wi-Fi is associated and rides the station's channel; the gateway is added as
  a unicast peer (MAC-level ACK and retry) with `esp_now_set_peer_rate_config` at
  `WIFI_PHY_RATE_24M` (11g). A roam or reconnect (the BSSID change already seen by the clock code)
  re-adds the peer.
- Why 24 Mbps: at ESP-NOW's default 1 Mbps a 66-byte frame and its ACK hold the channel about
  1.2 ms; five boards at 23/s would take about 14 % of a 2.4 GHz channel (worked out, not
  measured). At 24 Mbps it is well under 0.1 ms. Loss at the faster rate is checked on the bench.
- Type 1 is sent from the worker task right after `accumulate_bands`, not from `loop()`, so the
  Home Assistant publish phase adds nothing. Types 2–4 are sent after it, never ahead of it.
- New diagnostic sensor `Live frames sent` (frames per second, published with the slow
  diagnostics every 60 s).
- Boards are not pinned to a BSSID by this spec (pinning fights a mesh); a board that roams to
  another channel stops reaching the gateway, which the gateway's per-board rate shows.

### 3. Gateway (`live-sound` firmware)

- An ESP32-S3 with native USB-Serial-JTAG, on the screen host's USB. ESPHome 2026.9.1 package
  `components/live-sound/esphome/live-sound-gateway.yaml` with the external component
  `live_gateway`; a thin device file in the home (instance layer).
- It joins the home's Wi-Fi pinned to the boards' access point (substitution `bssid`), so it shares
  their channel and their TSF. `power_save_mode: none`.
- On each ESP-NOW packet (Wi-Fi task): its own receive TSF, the sender's MAC and RSSI go with the
  payload into a ring of 64 records; `loop()` writes them to USB-Serial-JTAG. The logger is on
  UART0 only: no text on that port. A full ring counts a drop.
- **USB record:** `A5 5A` · len u16 (bytes after len up to the CRC: 8 + 6 + 1 + payload) · rx_tsf
  u64 · source MAC 6 · rssi i8 · payload · CRC-16/CCITT-FALSE (u16). Byte order: all multi-byte
  fields of the record (len, rx_tsf, CRC) are little endian. The CRC (poly 0x1021, init 0xFFFF, no
  reflection, xorout 0) is computed over the bytes from len through the end of the payload (not the
  sync word, not the CRC) and stored low byte first. A 66-byte frame gives an 87-byte record. A reader resyncs on the next `A5 5A` whose CRC holds.
- Over Wi-Fi it is an ordinary ESPHome device (API, OTA) with diagnostics: per board listed in the
  substitution `boards` (name and MAC), `<board> live frames` (/s) and `<board> live RSSI` (dBm);
  `Live channel`, `Live BSSID`, `Live drops`. That is how Home Assistant sees whether the live path
  is alive, and which board has left it.
- Some ESP32-S3 modules with XMC flash (RDID `20 70 18`) boot-loop under IDF 5.5.5's strict XMC
  check; the README gives the patched `bootloader_support` as a build-local component (never a
  patch to the shared IDF cache). Verified on one module in the source home; other modules boot
  the stock bootloader.

### 4. Relay (`live-sound` host service on the screen host)

- Python 3.13, asyncio and Debian's `python3-websockets`; a systemd unit
  (`live-sound-relay.service`, `Restart=always`, `SupplementaryGroups=dialout`), installed by the
  host's `install.sh` like screen-host's. `python3 -m live_relay --device /dev/ttyACM0 --port 8124`.
- Reads the gateway's records (raw tty, non-blocking; reopened every 2 s after a loss), resyncs on
  sync word and CRC, never crashes on a broken stream, counts what it drops.
- Slots: one per (board, type) for types 1, 2 and 4, holding the newest frame; type 3 in a queue of
  32 per board. Each new frame goes to every connected client at once.
- Per client, at most one pending message per (board, type): while the client's socket is still
  sending, a newer frame replaces the pending one (type 3 is queued, not replaced). A slow client
  gets fewer, newer frames; the others are unaffected.
- Port **8124** on the screen host's LAN address (not `localhost`; inference, to verify in the first
  prototype: the kiosk's Chrome then treats it as the same private address space as Home
  Assistant and does not prompt for local network access; a kiosk policy is the fallback):
  - `/live`: WebSocket, binary. Message = rx_ms f64 (relay's wall clock, ms) · age_us i32 · MAC 6 ·
    rssi i8 · the frame's bytes (version 1 form; a version 0 frame is passed re-encoded as type 1).
    19-byte prefix; the multi-byte prefix fields (rx_ms, age_us) are little endian, like the frame.
    `age_us` in integer form: `frame_start_us = floor(grid × 128000 / 6)` (grid in 1 024-sample
    steps from TSF 0, as in section 1); `age_us = rx_tsf − frame_start_us` as signed 64-bit, then
    clamped to the i32 range. A frame with `grid` −1 (clock unknown) gets `age_us = INT32_MIN`,
    which the client reads as age unknown. An implausible age (outside −0.5 s … +5 s) is also sent
    as INT32_MIN: the board's TSF is then in another epoch than the gateway's (it roamed to another
    access point on the same channel, or that AP rebooted), so its age and its grid mean nothing
    here. A small negative age (clock skew) is passed through as is; the
    client treats age < 0 as 0 for the stale rule. `send_tsf` (u32, wraps every ~71.6 min) is not
    used for age; it is for diagnostics only.
  - `/health`: JSON, boards seen with frames/s per type, last age, last RSSI; record drops; uptime.
  - `/client.js`, `/worker.js`: the browser client, served by the relay so the cards and the relay
    never disagree on the format.
  - Every response carries `Access-Control-Allow-Origin: *` (the cards come from Home Assistant's
    origin).
- Started by a human (`service live-sound (manual)` in `status`), like every service next to Home
  Assistant.

### 5. Client (served by the relay)

- `client.js` exports `openLiveFeed(baseUrl)` → `{ latest(mac, type = 1), status(), subscribe(type,
  cb), onDecay(cb), close() }`. A Web Worker (started from a blob of `worker.js`'s text: cross-origin
  workers are not allowed) owns the WebSocket, so painting on the main thread never delays receipt.
- The worker keeps the newest message per (board, type) and posts them at most once per animation
  frame the page asks for: the page's tick arms every (board, type), the first frame of an armed
  one is posted at once, a later one is held (newest wins) until the next tick; reconnect back-off
  0.5 s doubling to 8 s.
- **Stale:** a frame older than 150 ms (by `max(age_us, 0)`, plus time since receipt) is not
  drawn; `latest` returns nothing for it. A frame with unknown age (`age_us` = INT32_MIN, from
  `grid` −1) is drawn and marked
  (`ageMs` null), not dropped. `status()` is `live`, `stale`, or `down` after 1 000 ms with no
  frame; the card then falls back to Home Assistant, per board.
- `subscribe(2, cb)` fires once per grid step with every board's type-2 frame of that step, when
  each board seen in the last 2 s has sent it, or 60 ms after the step's first frame;
  `subscribe(3, cb)` fires per decay event.
- Boards are matched by MAC: a card maps an HA sensor to its device and the device's `mac`
  connection, lower case.

### 6. Cards

- **media-screen:** new input `live_feed` (URL of the relay, default none). When set, the deck loads
  `<live_feed>/client.js`; the strip reads the feed once per paint while it is `live`, else Home
  Assistant as today. The strip's rise is instant (`SmoothBands` rise 0) for bars drawn from the
  feed; bars from Home Assistant keep the 60 ms rise. Its release stays the 150 ms fall and the slow
  scale top. While the feed is `live` the deck does not turn on
  `input_boolean.audio_sensor_map_watching`; other requests for the boards' `fast` rate (another
  view, the rate choice) are still honoured.
- **floorplan:** new card option `live_feed`, passed by the media screen's dashboard on its Sound
  map view. The Live map takes readings from the feed per board while `live`, a board absent from
  the feed from its Home Assistant state; one paint gate (30 fps) in live mode, the readings taken
  only when it lets a paint through. Dots and lobes rise with τ 0.03 s when the room's newest frames
  came from the feed; readings from Home Assistant keep their rise (dots 0.25 s, lobes 0.12 s); the
  fall is unchanged. The card loads `<live_feed>/client.js` again with back-off 0.5 s doubling to
  8 s while it is on the page (the media screen's deck too), `?r=<n>` from the second try.
- Other dashboards (Ramka, Pocket, phones) do not set the option and read Home Assistant as today.

## Devices

| role | required | tested | assumed |
|---|---|---|---|
| boards | audio-sensor boards with the shared clock firmware (SPEC-082) | ESP32-S3 PDM boards and an ES8311 board in one room (5), one with the spike sender | every board the package builds |
| gateway | one ESP32-S3 with native USB (USB-Serial-JTAG) | ESP32-S3 DevKitC-class module, XMC flash, patched bootloader | other S3 modules; ESP32-C3/C6 with USB-Serial-JTAG likely work (inference, untested) |
| screen host | SPEC-064's PC, a free USB port | Debian 13 PC with Chrome kiosk under cage | any Linux with Python 3.11+ and `python3-websockets` |

Radio: ESP-NOW peers must share a channel. All boards and the gateway on one access point (one
BSSID) is the tested case; on a mesh, boards on another node's channel do not reach the gateway.

## Integrations

- `esphome` (core) for the gateway's diagnostics; a human adds the gateway like any ESPHome device.
- Firmware: ESPHome 2026.9.1 (ESP-IDF 5.5.5, `esp_now`, ESP-NOW v2 for frames over 250 B).
- Host: Python 3 and `python3-websockets` from Debian; the human copies `services/live-sound/` to
  the screen host and runs `sudo ./install.sh`.

## Inputs

`live-sound` (example values are fictional; they land as substitutions in the gateway's device
file, which `add` writes once, and `relay_port` in the host service's config):

| name | type | default | example |
|---|---|---|---|
| `gateway_name` | slug | `live-sound-gateway` | `live-sound-gateway` |
| `bssid` | string (MAC) | — (required) | `aa:bb:cc:dd:ee:01` |
| `boards` | list of `{name, mac}` | `[]` | `[{name: Sofa, mac: "aa:bb:cc:dd:ee:10"}]` |
| `relay_port` | int | `8124` | `8124` |

`audio-sensor`: per board `live_gateway` (string, MAC, default none; example
`aa:bb:cc:dd:ee:ff`), written into its device file.
`media-screen`: `live_feed` (string, URL, default none; example `http://screen-host.local:8124`).

## Provides

- Entities (gateway, ESPHome; `<gw>` from `gateway_name`, `<board>` from `boards[].name`):
  - `sensor.<gw>_<board>_live_frames` (/s), `sensor.<gw>_<board>_live_rssi` (dBm): `additive-only`;
  - `sensor.<gw>_live_channel`, `sensor.<gw>_live_drops`, `sensor.<gw>_live_bssid` (an ESPHome
    text sensor, a `sensor` entity in Home Assistant): `additive-only`.
- `audio-sensor`: `sensor.<device>_live_frames_sent` (diagnostic): `additive-only`.
- Wire formats, new surfaces in `docs/COMPATIBILITY.md`, each `additive-only` (new fields at the
  end; anything else a new version byte):
  - the frame header v1 and the type table (owned here); type 1's payload;
  - the USB record;
  - the relay's `/live` message prefix and `/health` JSON;
  - the client's `openLiveFeed` API (`stable` once a second consumer uses it; `additive-only`
    before).

**Consumes:** `audio-sensor` boards' devices (by MAC connection) and their spectrum sensors as the
fallback, already consumed by media-screen and floorplan; `input_boolean.audio_sensor_map_watching`
(media-screen, as today).

## Artifacts and ownership

| artifact | layer |
|---|---|
| `components/live-sound/component.yaml`, `README.md`, `UPGRADE.md`, `translations/{en,de,pl}.json` | catalog |
| `esphome/live-sound-gateway.yaml` and `esphome/components/live_gateway/` | managed (remote package at the tag) |
| the gateway's device file (`bssid`, `boards`, secrets) | instance |
| `host/` (relay, systemd unit, `install.sh`, web client), copied to `services/live-sound/` by `add` | instance (the home's from then on), service `kind: host` |
| `audio_spectrum` sender (`live_frame.h` and the option) | inside `audio-sensor`'s package |
| card changes | inside `media-screen` and `floorplan`, managed |

## Compatibility

- `live-sound`: new, 0.1.0 when released; nothing to migrate.
- `audio-sensor`: additive; without `live_gateway` the firmware is unchanged. A home flashes the
  boards to send (a human, after the owner's go-ahead), once with the typed-frames firmware.
- `media-screen`, `floorplan`: additive input and option; without them the cards behave as today
  (the faster rises apply only to frames from the feed; noted in `UPGRADE.md`).
- Version 0 frames: bridged in the relay as above, removed one minor version later.
- `UPGRADE.md` entries in all four components; `docs/COMPATIBILITY.md` gains the wire formats.

## Tests

- **Host, C++ (`tests/fixtures/…`, built by pytest):** type 1 encoding (byte offsets, dBFS and onset
  scaling, the no-clock frame), committed `vectors.json` shared with the relay and client tests;
  the USB record (length, sync, CRC-16/CCITT-FALSE of `123456789` = 0x29B1).
- **pytest, relay:** resync after garbage and a truncated record; a corrupted byte drops one record;
  every vector parses; version 0 → type 1, grid × 2, zero onsets; age from rx_tsf and grid; slots
  (newest wins for 1, 2, 4; type 3 keeps 32); a slow client gets the newest per (board, type) while
  a fast one gets all; `/health`; `/client.js` with CORS.
- **node --test, client:** vectors decode within 0.25 dB; stale at 151 ms, drawn at 149 ms; `down`
  after 1 000 ms; unknown age drawn and marked; type-2 grouping and its 60 ms timeout; cards: strip
  from the feed when `live`, Home Assistant when `down`, the map flag untouched while live; Live
  map per-board fallback, rise τ 0.03 s for feed readings only.
- **esphome-check:** audio-sensor with and without `live_gateway` (an invalid MAC refused); the
  gateway package with two boards; `compile` for the PDM and ES8311 boards and the gateway.
- **catalog_check**, render tests for `live_feed`.
- **Bench (after a go-ahead):** frames/s per board and loss at 24 Mbps, age at the relay, the TSF
  clock still valid on every board, sound to photon by 240 fps video (clap next to a board and the
  screen in one shot); jitter (p90 − median) ≤ 20 ms.

## Out of scope

- The board's DSP (hop, windows, onset packets sent ahead of the frame): a later amendment.
- Beat tracking and prediction; Ramka and Pocket as relay clients.
- Anything through Home Assistant: types 1–2 never reach it; types 3–4's sensors are SPEC-082's.
- Remote access; encryption of ESP-NOW frames (the frames carry sound levels, not audio; LAN only).
- Pinning boards to a BSSID.

## Open questions

1. The screen's own display lag is unknown and could take half the budget: measured on the bench,
   not decided here.
2. Chrome's local network access rules for a page from Home Assistant's origin calling the relay
   on another LAN address: inference that no prompt appears; verified in the first prototype.
3. Keeping `fast` honoured in Home Assistant while live (the owner's pick): the kiosk's frontend can
   still back up when another view holds `fast`; the live feed cannot, but Home-Assistant-driven
   parts of the screen may lag. Measured in phase 2.
4. (settled: SPEC-082 Amendments 2 and 3, see the header.)

## Amendment 1 (2026-12-14): derived frames from a host analysis

Approved with SPEC-085 (the owner, 2026-12-14; agreed by the transport's session). The relay gains
`/publish` (loopback peers only) for derived frame types **16–31**, which a board never sends; their
age comes from the gateway's clock line; the client decodes them and `status()` keeps counting the
boards' frames only. The relay still computes nothing about the music. Details: SPEC-085 §2, §3, §6.
