# music-bar

A long 1920x480 touch screen on an ESP32-P4 that stands near the stereo and shows the people on the
sofa what plays (SPEC-063). The left half is the Ramka's now-playing card: cover, title, artist,
album with the service, progress, volume and the quality line. The right half turns through the
HiFiSync **System** page (each component with its drawing and live readings) and the **Room** page
(the room from above with its placements and the people on the sofa). A 24 GHz radar in the bar
counts them.

The firmware is fixed and knows the bar's layout. The player, the system, the room, the readings and
the listeners arrive from Home Assistant as data over protocol v1, built by the `domosenso_frame`
integration (https://github.com/zerostorypoints/domosenso-frame-ha). A new system or room needs no
firmware build.

State of 0.2.0: the hardware is brought up on one bench unit (picture, touch, Wi-Fi, radar). The UI
firmware runs on that unit with Home Assistant and `domosenso_frame` 0.8.0, checked without the radar
(now playing, the System and Room pages, readings). Component drawings are checked on that unit with
test SVG files served on the local network; no `domosenso_frame` release sends `drawing` yet. The open
points are in [Not yet verified on hardware](#not-yet-verified-on-hardware).

## What you need

- **The board:** an ESP32-P4-NANO-WIFI6-DB (ESP32-P4 with an ESP32-C5 for Wi-Fi), its C5 antenna
  connected. Pins, headers and measurements:
  [devices/esp32-p4-nano-wifi6-db.md](../../devices/esp32-p4-nano-wifi6-db.md).
- **The panel:** SpotPear 8.8-inch DSI TOUCH A (480x1920, GT911-compatible touch), a 15-to-22-pin
  DSI cable and its 2-pin power lead:
  [devices/spotpear-8.8-dsi-touch-a.md](../../devices/spotpear-8.8-dsi-touch-a.md).
- **The radar (optional):** an HLK-LD2450 and four jumper wires. Without it the bar works, with no
  listeners and no dimming for presence; set `radar: false` on the node (below) so the firmware
  leaves the radar out.
- **Power:** one USB-C 5 V supply of 3 A into the board's USB-C port. The estimated draw is about
  1.1 A (panel 0.5 A by its label); it is not measured yet.
- **Home Assistant 2026.9 or newer**, Container or Home Assistant OS, with the ESPHome integration
  and HACS; **`domosenso_frame` 0.8.0** from HACS. HiFiSync is optional: without it the right half
  shows the player's own readings.
- **ESPHome 2026.11.2** (`uvx esphome@2026.11.2`), a USB-C data cable and a clone of this catalog
  for the first flash. The catalog's pinned ESPHome 2026.9.1 rejects the board's `esp32_hosted`
  block; the component is tested with 2026.11.2 only. `hardware.yaml` builds it with ESP-IDF 6.1.1,
  not 2026.11's default 5.5.6: on 5.5.6 the display's PPA rotation can hang and the task watchdog
  then resets the bar every few minutes (esphome/esphome#23694).

## Wiring

All inside the enclosure, the board unpowered. Pin numbers are the board's headers, pin 1 at the
square pad; the device pages above have the full tables.

| from | to | note |
|---|---|---|
| panel's 22-pin DSI connector | board's DSI connector J1 (15-pin) | panel end: stiffener up, contacts down; board end: slider pressed flush |
| panel's 2-pin power plug, `5V` (red) | header P1 pin 2 (5 V) | push the plug fully home: half seated, the screen stays black |
| panel's power plug, `GND` (black) | header P1 pin 6 (GND) | |
| LD2450 `5V` | header P2 pin 1 (5 V) | |
| LD2450 `GND` | header P2 pin 3 (GND) | |
| LD2450 `TX` | header P2 pin 15 (GPIO47, the board receives) | |
| LD2450 `RX` | header P2 pin 16 (GPIO48, the board sends) | |
| C5 antenna | U.FL socket on the ESP32-C5 module | without it the bench read -89 dBm, with it -42 dBm |

- **Panel power from the 5 V header pins only.** Never from the board's speaker or RTC
  connectors. P2 pin 2 is a regulator output, not 5 V; P2 pin 13 is the C5's reset; P2 pins 19-24
  carry the C5's UART and USB: leave them free.
- **Mount the radar upright:** its long (44 mm) edge vertical, antennas facing the sofa. Lying flat
  it measures the vertical angle and under-reads sideways movement 4-6 times. Positive x is on the
  radar's left as seen from the room.

## Install

`domosenso` does step 1. A person does steps 2-6 once per bar: the flashes, the adoption, the
integration and its `bars:` entry (`domosenso status` lists what is open as
`integration ... (manual)` and `esphome-secret ...` lines). An agent prepares the commands and
checks the result (skill `add-component`).

### 1. Add the component

```bash
domosenso add music-bar@0.2.0
```

`add` writes `domosenso/music-bar.inputs.yaml` with one input, `nodes`: one entry per bar,
`{name, bar_id, friendly_name?, area?, ha_url?, radar?}`:

| key | what |
|---|---|
| `name` | the ESPHome node name, e.g. `music-bar-living-room` |
| `bar_id` | **required.** The bar's `id` in `domosenso_frame`'s `bars:` (step 6), e.g. `living_room_bar`: lowercase letters, digits and `_`. The bar tags every event with it, and Home Assistant silently ignores events whose `bar` is not a configured `id`: a wrong value leaves the screen working and every tap and volume gesture without effect. |
| `friendly_name` | the device's name in Home Assistant; its entity ids start with it |
| `area` | the Home Assistant area of the device |
| `ha_url` | where the bar fetches a cover Home Assistant gives as a relative URL, e.g. `http://homeassistant.local:8123`. Without it the bar uses the address Home Assistant connects from, on port 8123; set it for another port, TLS or a proxy |
| `radar` | `false` for a bar without the LD2450: the device file then leaves out `radar.yaml`, so the bar has no radar UART and no `target_*` entities. Default `true` |

It then writes each bar's device file once, `<esphome_dir>/<name>.yaml`, which is the home's from
then on. The device file reads `wifi_ssid`, `wifi_password` and `api_encryption_key` from the
home's ESPHome `secrets.yaml` (an API key from `openssl rand -base64 32`).

### 2. The first flash, over USB: the factory image

Plug the board's USB-C port into the computer: it is a USB-UART bridge and shows up as a serial
port. From a catalog checkout at the component's tag (`git checkout music-bar/0.1.0`):

```bash
uvx --from esphome==2026.11.2 esphome run components/music-bar/esphome/music-bar.factory.yaml --device <port>
```

The factory image is the bar firmware plus Improv over USB serial and a fallback access point. It
has no radar; the device file adds it with the first update over the air.
Give it the Wi-Fi: open https://web.esphome.io with the bar on USB and choose *Connect* → the
Wi-Fi, or join the bar's own access point (`music-bar-<mac>`) and pick the network in its captive
portal. The node is then `music-bar-<mac>.local` on the network.

### 3. The device file, over the air, at once

The factory image has an open fallback access point and OTA without a password; the device file
has neither. Flash it right after provisioning, from `<esphome_dir>`:

```bash
uvx esphome@2026.11.2 config <name>.yaml
uvx esphome@2026.11.2 run <name>.yaml --device music-bar-<mac>.local   # or the bar's IP address
```

Every later firmware goes the same way, over the air, to `<name>.local`. The device file pulls the
firmware as a remote package at the component's tag
(`github://zerostorypoints/domosenso/components/music-bar/esphome/music-bar.yaml@music-bar/0.1.0`);
a new component version is a new tag in that line and a new flash.

### 4. Adopt the bar in ESPHome

Settings → Devices & services → Discovered → ESPHome → the bar, with the API key from the home's
`secrets.yaml`. **"Allow the device to perform Home Assistant actions" is not needed; leave it
off.** Home Assistant fires the bar's `esphome.bar_input` events without it, and calling the bar's
own actions (`bar_set_model` and the others) never needs it. Reserve the bar's address in the
router.

### 5. Install domosenso_frame through HACS

HACS → ⋮ → Custom repositories → `https://github.com/zerostorypoints/domosenso-frame-ha`, type
**Integration** → Add, then Download release 0.8.0 (the release `UPGRADE.md` pairs with this
firmware). Without HACS: copy `custom_components/domosenso_frame/` of that release into the
configuration's `custom_components/`. Restart Home Assistant.

### 6. Home Assistant side: the `bars:` entry

The bar is configured in YAML under the integration key, in `configuration.yaml` or a package. The
full key reference is the integration's README, section "Music bar"; the keys that tie it to this
component:

```yaml
domosenso_frame:
  bars:
    - id: living_room_bar                 # = the device file's bar_id
      node: music-bar-living-room         # = the device file's name
      player: media_player.living_room
      readings:                           # keys: HiFiSync component ids
        amplifier:
          - sensor.amplifier_temperature
      listeners:
        targets:                          # the bar's own radar entities
          - {x: sensor.living_room_bar_target_1_x, y: sensor.living_room_bar_target_1_y}
          - {x: sensor.living_room_bar_target_2_x, y: sensor.living_room_bar_target_2_y}
          - {x: sensor.living_room_bar_target_3_x, y: sensor.living_room_bar_target_3_y}
        pose: {x_m: 2.0, y_m: 0.3, rotation_deg: 180}   # an example: measure your own
```

- **`id` must equal the device file's `bar_id`.** Events tagged with another id are ignored.
- **`node`** is the ESPHome node name; Home Assistant calls `esphome.<node>_bar_set_model` and the
  other actions with `-` as `_`.
- **`readings:` keys are HiFiSync component ids**, the `id` of each component in the HiFiSync
  system of the player (the ids HiFiSync Studio shows for the system's components). The System page
  shows `readings[<id>]` on that component's turn; a key that is no component id is sent and never
  shown. Without HiFiSync, every reading appears on the right half's "HA only" page.
- **`listeners.targets`** are the bar's own `sensor.<bar>_target_<n>_x|y` entities (their prefix is
  the device's friendly name as Home Assistant slugs it). `pose` is where the radar sits in the
  HiFiSync room, in metres, and which way it faces; check the room's origin corner and axes in
  HiFiSync's room editor before entering it. Without `pose`, `radar_zone` limits the count in radar
  millimetres.
- With `listeners`, `domosenso_frame` adds `sensor.<bar id>_listeners` (state: people counted;
  attributes `in_spot`, `people`, `updated`). The Ramka's Room page draws the same people from it.

Restart Home Assistant. Within a few seconds of the bar connecting it says `hello` and gets the
model, the settings, the values and the screen mode.

### Check that it works

- `domosenso status`: the component locked, no `unclassified` line, the manual lines dealt with.
- The bar's device page shows the radar targets (`target_1_x` …), `target_count` and the
  `Backlight` light; with `listeners`, `sensor.<bar id>_listeners` exists.
- On the bar: the playing track on the left, the System or HA-only page on the right; a tap on the
  left half pauses the player; a tap on the right half turns the page.
- The bar's log (`uvx esphome@2026.11.2 logs <name>.yaml`) shows each model it gets
  (`set_model: <n> bytes`), every event it sends, and `hello` on each connection. A tap that does
  nothing in Home Assistant with the event in the log means `bar_id` and the `bars:` `id` differ.

## Using the bar

| where | gesture | what happens |
|---|---|---|
| left half | tap | play or pause (`tap/play`) |
| left half | swipe left / right | next / previous track (`tap/next`, `tap/prev`) |
| volume row | drag | set the volume to the finger's position on the rail |
| volume row | tap at either end | one `volume.step` down or up |
| right half | tap | next page or component (`tap/page`) |
| dimmed or dark screen | any touch | wakes the screen for `wake_s` (`wake`), nothing else |

On the right half a heading longer than two lines moves up one line at a time and its page waits
until the last line has shown; the footer gives that time instead of the usual 3 or 4 s.

A volume gesture moves at most `max_gesture` (10) from where it started and never above `ceiling`
(60). The bar checks this and Home Assistant checks it again. The bar sends at most 5 volume events
a second, the last value always.

The screen is on while the player plays. Otherwise it dims (to `dim_level`, the Room page with the
listeners held, the last track under "Last played") while someone sits on the sofa and for
`off_hold_s` after the last one left, then goes off. Without `listeners` an idle player turns it off
at once. Without Home Assistant the bar keeps its last content with "Offline" in the corner and
dims a lit screen after a minute.

## Bench tool: bringup.yaml

`esphome/bringup.yaml` is the bring-up firmware of the hardware, kept for checking a new unit or a
fault: the same `hardware.yaml` and `radar.yaml` with two test pages in place of the UI. Page 0 is the radar from
above (targets with x, y and speed, a trail and a map of where people have been); page 1 colour
bars, a 1 px frame and corner marks. A tap logs its coordinates and switches pages. It holds its
own Wi-Fi and OTA and talks to no Home Assistant. From `components/music-bar/esphome/`, with a
`secrets.yaml` holding `wifi_ssid` and `wifi_password`:

```bash
uvx esphome@2026.11.2 run bringup.yaml --device <port>
```

It replaces the bar firmware; flash the device file again afterwards.

## Not yet verified on hardware

Derived from the code and the bench measurements of the bring-up firmware; to be checked on the
unit with the bar firmware:

- **LVGL rotation and touch mapping.** The UI sets the display to its native 480x1920 and lets LVGL
  rotate by 90°, with the touchscreen back in native coordinates. Whether the frame reads the right
  way up and a touch in a corner lands in that corner is not seen yet.
- **The cover's base URL fallback.** Without `ha_url` the bar fetches a relative cover from the
  address Home Assistant connects from, on port 8123. Not tried against a real Home Assistant; a
  home behind TLS, another port or a proxy sets `ha_url`.
- **Current draw.** About 1.1 A at 5 V is an estimate (panel label, board, radar); not measured.
  Backlight levels between off and full (the dim level) were not seen working either: only 0 and
  full were tried on the panel's bridge.
- **Swipe direction.** A swipe to the left plays the next track (carousel convention); the owner
  decides at the bench.
- Touch thresholds (tap under 30 px, swipe from 80 px, volume drag after 12 px), the LVGL frame
  rate with the gradient background and progress, and readability from the sofa at about 4 m.
- **Component drawings from HiFiSync.** The bar draws SVG files served on the local network; the
  public drawing address over HTTPS and its certificate chain are not tried yet.
- The factory image's Improv provisioning and fallback access point through the ESP32-C5
  (compiled, not flashed).

## Enclosure

The printed enclosure (STL/SCAD) is not in this release. The design it follows (SPEC-063): printed
in PETG or ASA, a free-standing stand with the screen tilted back about 20-25° (it sits below eye
line), the board and the radar in the base, the radar facing the sofa tilted up about 10-15° and
mounted upright (see Wiring), the C5 antenna outside any metal and away from heat, one USB-C entry
at the back. The bar may stand on the floor between the speakers, next to a heat source: PETG or
ASA, and moved away while that source is hot.

## Limits

- A model of at most 32768 bytes; a larger one is refused and the previous one kept, above 24576
  bytes the bar logs a warning. Home Assistant cuts a larger model before sending it.
- Up to 3 listeners (the LD2450's targets); an empty target reads unknown (the radar's 0, 0) and is
  no person.
- Titles in scripts outside Latin (e.g. Japanese) draw without those glyphs.
- Component drawings: an SVG from the HiFiSync catalog at the URL `domosenso_frame` sends per component
  (`drawing`), fetched by the bar itself over HTTP(S), at most 64 KB, drawn into 470x400. Without a
  URL, or when the fetch or the drawing fails, the component's page is text only. The Room page is
  drawn by the bar from the room's numbers.
- One Home Assistant per bar: a second one adopting the node would run every touch twice.
- "Last played" may show the placeholder cover after a reboot of the bar or a rotation of the media
  proxy's token while the player is idle: Home Assistant's media proxy serves only the player's
  current image, not the last track's.

## Troubleshooting

| what you see | why, and what to do |
|---|---|
| "Offline" in the corner | not connected to Home Assistant: the node is not adopted, or Home Assistant is down. |
| an empty right half, no track | connected, but no model: no `bars:` entry with this `node`, or `domosenso_frame` older than 0.8.0 (0.7.0 has no bar). |
| taps and volume do nothing, the log shows the events | `bar_id` in the device file differs from the `bars:` `id`. |
| "Update the integration (model vN, bar v1)" | firmware and integration speak different protocol versions: install the `domosenso_frame` release `UPGRADE.md` pairs with this firmware. |
| a placeholder instead of the cover | the player has none, or the bar cannot reach Home Assistant at the cover's URL: set `ha_url`. |
| readings missing on the System page | the `readings:` key is not the component's HiFiSync id. |
| black screen, the node is on the network | the panel's power plug is not fully home, or the DSI cable is loose (0x45 and 0x5D on I2C only while pressed). |
| Wi-Fi weak or dropping | the C5 antenna is not connected or sits behind metal. |
| OTA fails with `No route to host` on macOS while ping works | macOS Local Network privacy blocks the Python `uvx esphome` runs: allow the terminal app in System Settings → Privacy & Security → Local Network. Or flash over USB. |

## Protocol v1

Down: four ESPHome actions with one JSON string each, called as `esphome.<node>_bar_set_model`,
`_bar_set_values`, `_bar_set_settings` and `_bar_set_screen` (`on`, `dim`, `off`). Up: one event,
`esphome.bar_input`, with `{bar, kind, target, value}`: `hello`, `tap` (`play`, `next`, `prev`,
`page`), `volume` (0-100), `wake`, `screen` (`on`, `off`). The contents: `esphome/protocol.yaml`
and the integration's README, section "Music bar".
