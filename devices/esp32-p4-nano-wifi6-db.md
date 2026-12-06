# ESP32-P4-NANO-WIFI6-DB: the music bar's board

Waveshare's ESP32-P4 board with an ESP32-C5 for Wi-Fi, used by the `music-bar` component
(SPEC-063). Firmware: [hardware.yaml](../components/music-bar/esphome/hardware.yaml); bench test:
[bringup.yaml](../components/music-bar/esphome/bringup.yaml). The panel is
[spotpear-8.8-dsi-touch-a.md](spotpear-8.8-dsi-touch-a.md).

Measured on one unit, 2026-12-04 to 2026-12-06, with ESPHome 2026.11.2. The catalog's pin,
ESPHome 2026.9.1, rejects this `esp32_hosted` block (it requires `active_high`); the component is
tested with 2026.11.2 only.

## Chip and firmware

| what | value |
|---|---|
| chip | ESP32-P4, revision v3.2 (production silicon: `engineering_sample: false`) |
| flash, PSRAM | 16 MB, PSRAM at 200 MHz |
| MIPI-DSI PHY supply | `esp_ldo` channel 3 at 2.5 V |
| USB-C | a USB-UART bridge on UART0: logs and USB flashing (`hardware_uart: UART0`) |
| firmware size | the bring-up image is 6.2 MB with three full-screen RGB565 images; app slot 7.75 MiB |

## Wi-Fi through the ESP32-C5

The P4 has no radio. ESPHome's `esp32_hosted` talks to the on-board ESP32-C5 over SDIO. Pins from
the board schematic, page 3:

| C5 | P4 | `esp32_hosted` |
|---|---|---|
| IO9 | GPIO18 | `clk_pin` |
| IO10 | GPIO19 | `cmd_pin` |
| IO8, IO7, IO14, IO13 | GPIO14, 15, 16, 17 | `d0_pin`..`d3_pin` |
| CHIP_PU | GPIO54 | `reset_pin` |

- **The antenna must be connected.** The C5 module (ESP32-C5-MINI-1U) has a U.FL socket in its
  corner; press the plug straight down until it clicks. Without an antenna the node connected at
  -89 dBm; with the kit's antenna, -42 dBm on the same desk.
- With the antenna: connected about 16 s after boot, then 30 minutes at -39 to -44 dBm without a
  disconnect or reboot. 2.4 GHz and 5 GHz access points are seen.
- OTA over Wi-Fi: a 6.2 MB image in 39.8 s.
- The C5's coprocessor firmware reports a major version different from the host's; Wi-Fi works
  regardless. Not updated.

## Headers

Two 2x13 headers, 2.54 mm, pin 1 at the square pad. Odd pins in one row, even in the other.

| P1 pin | signal | used for |
|---|---|---|
| 2, 4 | 5 V | 2: panel power (red). The panel's plug on pins 2 and 6 also blocks pin 4 |
| 6 | GND | panel power (black) |
| 1, 17 | 3V3 | |
| 3, 5 | GPIO7, GPIO8 | the DSI connector's I2C (SDA, SCL); also on J1 |
| 9, 14, 20, 25 | GND | |
| others | GPIO23, 37, 38, 5, 4, 20, 21, 22, 24, 25, 26, 27, 32, 33, 36 | free |

| P2 pin | signal | used for |
|---|---|---|
| 1 | 5 V | LD2450 5V |
| 3 | GND | LD2450 GND |
| 15 | GPIO47 | LD2450 TX (the board receives) |
| 16 | GPIO48 | LD2450 RX (the board sends) |
| 2 | ESP_LDO_VO4 | **not 5 V**: a regulator output |
| 13 | GPIO54 | **C5 reset**: leave free |
| 19 to 24 | C5 UART and BOOT, USB D+/D- | **leave free** |
| 5 | 3V3 | |
| 4, 7, 10, 18, 25, 26 | GND | |

Free GPIOs on P2: 0, 1, 2, 3, 6, 45, 46, 53.

## HLK-LD2450 radar

Wired to P2 as above, UART at 256000 baud. Measured:

- About 11.5 frames a second. ESPHome's default filters on the target sensors pass one value a
  second (`throttle_with_priority: 1s`); `hardware.yaml` replaces them with an average, then sends
  at most 5 values a second and only real changes (20 mm, speed 5 cm/s). An emptied slot
  (unknown) passes at once. No median: ESPHome's drops the unknown value and repeats the last
  position.
- **Mount the module upright**: long (44 mm) edge vertical, antennas facing the room, as in Hi-Link's
  manual (V1.00, section 7, Fig. 6). Lying with the long edge horizontal it measures the vertical
  angle: a 1 m step sideways read 0.15 to 0.27 m. Upright, the same movement read -740 to +755 mm
  at 1 m.
- **x sign**: positive x is on the left as seen from the room, facing the radar (manual Fig. 6,
  confirmed on the bench). A screen facing the room mirrors it (`mirror_x`): drawn x = -x.
- A standing or sitting person wobbles about +-100 mm in x (arm, torso, breathing); distance holds
  within a few centimetres.
- An empty target slot reads x = 0, y = 0 in the radar's frame; ESPHome 2026.11.2 publishes it as
  unknown, once.

## Not yet measured

- Current draw (USB-C meter: idle, full white at full backlight, radar on). Expected under 1.5 A.
- Backlight levels between off and full: `backlight` writes register 0x96 of the panel's bridge;
  only 0x00 and 0xFF were seen working.
