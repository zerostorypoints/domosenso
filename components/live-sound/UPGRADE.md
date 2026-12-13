# live-sound upgrade notes

## Unreleased: 0.1.0 — the gateway

New component (SPEC-084). The gateway firmware: ESP-NOW in, binary records out on USB-Serial-JTAG,
diagnostics per board in Home Assistant. Flash a gateway (README.md), then set `live_gateway` on
the audio-sensor boards. The relay and the browser client follow before the release. Nothing to
migrate.
