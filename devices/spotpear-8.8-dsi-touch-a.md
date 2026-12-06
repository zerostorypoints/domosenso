# SpotPear 8.8-inch DSI TOUCH A: the music bar's screen

An 8.8-inch 480x1920 IPS panel with capacitive touch and a 22-pin MIPI-DSI connector, used by
the `music-bar` component (SPEC-063) on the
[ESP32-P4-NANO-WIFI6-DB](esp32-p4-nano-wifi6-db.md). Firmware:
[hardware.yaml](../components/music-bar/esphome/hardware.yaml).

Measured on one unit, 2026-12-04 to 2026-12-06, with ESPHome 2026.11.2.

## Connection

- **Cable**: the panel's 22-pin connector to the board's 15-pin DSI connector J1 (Raspberry Pi
  pinout) with a 15-to-22-pin cable. Panel end: black stiffener up, contacts down. Board end: the
  vertical connector, slider pressed flush.
- **Power**: the panel takes 5 V on its own 2-pin plug, from the board's header P1: pin 2 (5 V, red)
  and pin 6 (GND, black). Push the plug fully home at the panel; half seated it gives no 5 V and the
  screen stays black.
- **I2C on the DSI cable** (J1 pin 11 SCL = GPIO8, pin 12 SDA = GPIO7, run at 50 kHz): 0x45 the
  panel's power and backlight bridge, 0x5D the touch controller. 0x18 is the board's audio codec.
- The connector's locking bar holds the cable. On the bench unit it was lost and a printed insert
  replaced it; a loose cable shows as 0x45 and 0x5D appearing only while the connector is pressed.

## Display

| what | value |
|---|---|
| driver | OTA7290B; ESPHome `mipi_dsi` with `model: CUSTOM` |
| source of the values | Waveshare's ESP-IDF driver `esp_lcd_ota7290b` |
| lanes, bit rate | 2 lanes, 1300 Mbps |
| pixel clock | 75 MHz |
| horizontal | sync 50, back porch 50, front porch 50 |
| vertical | sync 20, back porch 20, front porch 20 |
| init | `0x11`, 120 ms, `0x29`, 20 ms |
| colour | 16-bit, `color_order: rgb`; colour bars in order, not mirrored |
| frame | 480x1920 native, `rotation: 90` gives 1920x480 with a long edge on top |
| redraw | a full 1920x480 frame from a display lambda takes about 90 ms |

Before the display starts, the bridge at 0x45 is switched on: register 0x95 = 0x11, then 0x17,
register 0x96 = 0x00 (sequence from the same driver). Register 0x96 = 0xFF lights the backlight.

## Touch

GT911-compatible controller at 0x5D, ESPHome's `gt911` platform. In the rotated frame:
`swap_xy: true`, `mirror_x: false`, `mirror_y: true` (ESPHome swaps first, then mirrors) and
calibration x 0..1919, y 0..479. Logged taps at the corners: top left (23, 28), top right
(1915, 33), bottom left (17, 470), bottom right (1914, 478).
