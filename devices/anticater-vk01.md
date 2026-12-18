# Anticater VK01 Bluetooth knob

A small battery knob that connects over Bluetooth LE as a keyboard-type (HID) remote. Turn it for
the volume, press it once for play or pause. Used by the `media-knob` component, through a
`bermuda-presence` BLE proxy. Device file: [anticater-vk01.yaml](anticater-vk01.yaml).

**It needs an ESP32 board** (an M5Stack Atom Lite was used) running ESPHome with the proxy and the
knob's package: Home Assistant cannot pair or use it through its own Bluetooth.

## What it sends

Measured with one knob on an M5Stack Atom Lite (ESPHome 2026.9.1, 2026-12-17):

| action | report (2 bytes, 16-bit little-endian consumer usage) |
|---|---|
| turn clockwise | `E9 00` (Volume Increment) |
| turn anticlockwise | `EA 00` (Volume Decrement) |
| press | `E2 00` (Mute) |
| release, after each of the above | `00 00` |

- It advertises as `ANTICATER` with the HID service (0x1812) and is connectable, in plain BLE: a
  classic ESP32 such as the Atom Lite works. An ESP32-S3 should too (not tried).
- Pairing is Just Works bonding, done by the board. The bond is kept in the board's flash and
  survives an over-the-air update.
- Press and release are separate reports, so a long press can be timed (a held press measured 6 s).
- A turn's down and up report come 4 to 20 ms apart; a fast turn gave detents 80 to 110 ms apart.
- One full turn is about 14 detents. A full turn up in about 1 s and back down slowly ended on the
  starting volume (2026-12-17): no detent lost in that test.
- The board asks for a 7.5-15 ms connection interval once subscribed; the knob took 15 ms (the
  board's **Knob link interval** sensor). An ESP32 central otherwise gets 30-50 ms.

## Sleep

The knob sleeps after some idle minutes and stops advertising. A turn wakes it; the board then
connects, bonds and reads the services in about 3 s. Turns during those 3 s are not delivered
(inference: the knob does not queue them). Connected and idle, it stayed connected for at least
2 minutes.

## Other knobs

Any BLE HID knob or remote that sends the consumer-control usages Volume Increment (0xE9) and
Decrement (0xEA) and one press usage (0xCD Play/Pause, 0xE2 Mute, 0xB0 Play or 0xB1 Pause) should
work. Only this one has been tried.

Setup, behaviour and field notes: [components/media-knob/README.md](../components/media-knob/README.md).
