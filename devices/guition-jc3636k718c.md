# Guition JC3636K718C: the knob's board

Sold as a **"1.85-inch knob screen"**: an ESP32-S3 inside a rotary knob around a round touch
screen, with a haptic motor, an LED ring and a Li-ion battery. It is the only board of the `knob`
component 0.1.0 (SPEC-059). The component's [README](../components/knob/README.md) has the
backup, the first flash with the factory image, the restore and what was measured.

## Parts and pins

Read from the vendor schematics as collected by two public ESPHome configurations, and the flash
layout and download mode confirmed on a unit with `esptool`. The catalog's firmware ran on one unit
on 2026-11-28 with these pins (display, touch, knob, ring, haptics, battery); the component's README
has what was measured.

| part | what | pins / notes |
|---|---|---|
| SoC | ESP32-S3R8, octal PSRAM 80 MHz, 16 MB flash | USB-Serial/JTAG |
| display | 1.8" round IPS 360x360, ST77916, QSPI | clk 11, cs 12, data 13-16, reset 17, TE 18 unused; backlight 21 (PWM) |
| touch | CST816, I2C 0x15 | SDA 9, SCL 10, INT 7, RST 8 |
| knob | detent switches, **not quadrature**, **no press** | GPIO1 clockwise pulse, GPIO2 anticlockwise (active low): the interrupt component `knob_encoder`, never `rotary_encoder` |
| LED ring | WS2812, 12 LEDs (13 in the vendor code), GRB | data GPIO0 (also BOOT: strapping warning, ring stays dark at reset) |
| haptics | DRV2605L + LRA, I2C 0x5A | external component `RAR/esphome-drv2605` |
| power | Li-ion, charger, power switch | the switch is the only power cycle; battery ADC GPIO6 (divided by 2) |
| not present | light sensor, IMU, RTC | |
| unused | DAC and amplifier, PDM microphone, microSD | |

## Quirks

- **The knob is two switches.** Each detent gives one short active-low pulse on GPIO1 or GPIO2,
  measured 3.9-80 ms long on one unit (2026-11-28); the other line shows glitches shorter than
  30 us. A quadrature decoder (`rotary_encoder`) misreads it, and polled `gpio` binary sensors lose
  steps while the display redraws; the firmware's `knob_encoder` counts a detent when a pulse of at
  least 1 ms ends.
- **The knob has no press.** A tap on the screen is the "press".
- **GPIO0 is BOOT and the LED ring's data line.** ESPHome warns about the strapping pin; the ring
  stays dark during reset, which is harmless.
- **The display needs the vendor's full ST77916 init table.** A partial one gives a fading, noisy
  image.
- **The power switch is the only power cycle.** Download mode: switch off, hold BOOT, switch on,
  release BOOT.
- **The charger's state is not readable.** Its status line drives only the board's own LED. The
  battery rail reads 4.39-4.41 V on USB and 4.06 V on the battery (one unit, 2026-11-28), so the
  firmware takes a rail above 4.25 V as "on USB"; there is no "full" state.
  [Battery sensing mods](guition-jc3636k718c-battery-mods.md) describes two changes, not yet
  built, that would make it readable: the charger's STAT to GPIO44, and a MAX17048 fuel gauge.
- **The backlight wants no gamma.** With ESPHome's default `gamma_correct` of 2.8 a low level is a
  duty too small to see; the firmware sets 1.0 and maps its levels onto the visible range (the
  lowest visible duty is still provisional).
