# music-bar: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.
Each entry carries the integration and firmware pairing of its version.

## 0.2.0: component drawings

The System page shows each component's drawing beside its name and readings (SPEC-063, "Component
drawings"): an SVG from the HiFiSync catalog, fetched by the bar from the URL Home Assistant sends
per component (`drawing`) and drawn with LVGL's ThorVG. The firmware grows by about 500 KB.

A home on 0.1.x updates the device file's packages to `music-bar/0.2.0` and flashes over the air;
nothing else changes. The drawings appear once `domosenso_frame` sends `drawing`, which needs the
HiFiSync catalog's drawings; until then, and for a component without one, the page stays text only.
The bar needs to reach the drawings' host (the internet for HiFiSync).

## 0.1.1: domosenso_frame 0.8.0

No firmware change. The bar's Home Assistant side is in `domosenso_frame` 0.8.0: the 0.7.0 release,
which 0.1.0 named, does not contain it. A home on 0.1.0 installs `domosenso_frame` 0.8.0 from HACS
and restarts Home Assistant; the device file and the `bars:` entry stay as they are. 0.8.0 also
rounds the readings and lets a `readings:` entry name its value (`{entity, label, precision}`).

## 0.1.0: first release

The first release (SPEC-063): the bar firmware for the ESP32-P4-NANO-WIFI6-DB with the SpotPear
8.8-DSI-TOUCH-A panel and an HLK-LD2450 radar; the now-playing left half; the HiFiSync System and
Room pages with the listeners on the right half, or the player's readings without HiFiSync; touch
for play, skip, volume and page; the screen modes on, dim and off from Home Assistant; protocol v1
with `hello`; the factory image with Improv; the bench firmware `bringup.yaml`.

A new home follows the README's "Install". Tested with ESPHome 2026.11.2; the catalog's pinned
2026.9.1 does not build this board's Wi-Fi.
The radar is its own package, `esphome/radar.yaml`, which the device file adds beside
`music-bar.yaml`; a node with `radar: false` leaves it out.
The firmware builds with ESP-IDF 6.1.1 (pinned in `hardware.yaml`); ESPHome 2026.11's default 5.5.6
lets the display's PPA rotation hang, and the task watchdog resets the bar every few minutes. A bar
updated over the air from a 5.5.6 build keeps its 5.5.6 bootloader, which boots 6.1.1 firmware.


### Integration and firmware pairing

The firmware (this component, flashed from the device file) and `domosenso_frame` (HACS,
https://github.com/zerostorypoints/domosenso-frame-ha) pair by protocol version, not by release
number. Keep both on a pair from this table; a mismatch shows "Update the integration" on the bar.

| music-bar (firmware) | protocol | domosenso_frame |
|---|---|---|
| 0.2.0 | v1 | 0.8.0 (drawings: the release that sends `drawing`) |
| 0.1.1 | v1 | 0.8.0 |
| 0.1.0 | v1 | 0.8.0 (0.7.0 has no bar) |

Within protocol v1, keys are only added: an older firmware ignores what it does not know.

The device file's `bar_id` must equal the `bars:` entry's `id`; Home Assistant ignores events of
another id.
