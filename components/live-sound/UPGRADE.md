# live-sound upgrade notes

## Unreleased: 0.1.0 — gateway, relay and browser client

New component (SPEC-084). The gateway firmware: ESP-NOW in, binary records out on USB-Serial-JTAG,
diagnostics per board in Home Assistant. The relay on the screen host (`host/`, `sudo ./install.sh`)
passes the newest frame per board to the cards by WebSocket and serves their client. Flash a
gateway (README.md), install the relay, then set `live_gateway` on the audio-sensor boards and
`live_feed` on the media screen (or a floor plan card). Nothing to migrate.
