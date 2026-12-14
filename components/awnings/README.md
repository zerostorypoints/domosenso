# awnings: field notes

What a home needs to know beyond `component.yaml`. The radio node is an Atom Lite with a CC1101
module and runs one of two firmwares (input `firmware`):

| firmware | what it is | the frame bridge | tested |
|---|---|---|---|
| `espsomfy-rts` (default) | ESPSomfy-RTS 2.4.6, a release binary | needed | one home, until 2026-11-22 |
| `esphome` (0.5.0) | built on the owner's computer from this component's packages, [ESPHome node](#esphome-node) | not needed | one home, since 2026-11-22 |

Home Assistant reads and writes the same MQTT topics on both, so a home can switch without touching
its covers or automations. Sections marked ESPSomfy-RTS apply to that firmware only.

## Flashing the node (ESPSomfy-RTS)

The firmware is a release binary, not built here: `SomfyController.onboard.esp32.bin` from the
ESPSomfy-RTS 2.4.6 release on GitHub (`rstrouse/ESPSomfy-RTS`). The owner flashes it over USB from
their computer; an agent prepares the commands and does not run them (AGENTS.md, Boundaries).

```bash
uv run --with esptool esptool --port <port> --baud 500000 erase-flash
uv run --with esptool esptool --port <port> --baud 500000 write-flash 0x0 SomfyController.onboard.esp32.bin
```

`<port>` is the board's serial port (`/dev/cu.usbserial-…` on a Mac, `/dev/ttyUSB0` on Linux).
`erase-flash` also erases a node's paired shades; on a node already in use, update through its web
page instead. Opening the serial port resets the board.

First start: the node opens an unsecured access point `ESPSomfy RTS`. Join it from a phone, open
the node's page at the access point's gateway address (the phone's Wi-Fi details show it), Network
→ the home's 2.4 GHz network and its passphrase → Save Adapter. Then,
on its address in the home network: Radio → the CC1101's pins (the wiring below), MQTT → the
broker, with Home Assistant discovery off, and a virtual remote per awning. Reserve its address in
the router.

Wiring of the CC1101 (Ebyte E07-M1101D) to the Atom Lite, with a diagram, the antenna and what to
check when the radio does not answer: [devices/cc1101.md](../../devices/cc1101.md).

## The node (ESPSomfy-RTS)

- **The firmware prints the Wi-Fi passphrase on the serial console at boot.** Never paste a boot
  log into an issue, a chat or a commit.
- Its own Home Assistant discovery is rejected by Home Assistant ("A device can not be its own via
  device"); switch it off on the node. The component's package declares the covers against the
  node's MQTT topics instead.
- Somfy RTS is one-way: the awnings report nothing, and positions are computed from travel times.
  The default is 10 s; measure each awning's extend and retract time and set it on the node, or
  the positions are wrong. The node listens to the Telis handsets, so Home Assistant follows manual
  use.
- The board runs ESPSomfy-RTS, not ESPHome, so it is no Bluetooth proxy.

## The wind sensor

- It reports about every 19.5 minutes, day and night (60 reports in 7 days in one home), plus an
  alarm on wind. The awnings retract on the alarm by themselves; Home Assistant only watches.
- **Reception decides how often the node hears it.** At −83 to −86 dBm, with corrupted frames
  carrying random addresses, the node heard only part of the reports: gaps of 4 to 36 hours with the
  sensor working. An alert "sensor silent" therefore needs a long window (the first home uses
  72 hours) or better reception (the node or its antenna closer to the sensor).
- To tell radio from software when it goes quiet: a websocket listener of your own on the node
  that receives no frame means the node hears nothing. A client that keeps the node's websocket
  open should send pings; without them it can sit on a dead connection.

## The frame bridge (`services/frame-bridge/`, ESPSomfy-RTS)

- **Why it exists.** The node offers received RTS frames only on its websocket. Over MQTT it publishes
  a shade's wind flag only when the flag changes, so a missed all-clear leaves it set for good, and
  it retains shade positions only at boot, so after a Home Assistant restart the covers came back
  with the boot-time position. The bridge republishes every frame, the wind sensor's state per frame
  and each position retained (topics in `component.yaml`).
- **Start it** next to the broker. `domosenso add` has copied its files into the home at
  `services/frame-bridge/`; copy that directory to the Docker host, there `bridge.env.example` to
  `bridge.env` with the node's websocket, the broker and the wind sensor's RTS address, then
  `docker compose up -d --build`. The frames also go to `./data/frames.jsonl`, the first place to
  look when the sensor seems silent.
- The wind sensor's state is `unknown` after a Home Assistant restart until its next frame.
- The bridge pings the websocket every 20 s; without pings it sat on a dead connection after the
  node rebooted.

## ESPHome node

The node as ESPHome firmware (SPEC-058): `esphome/node.yaml` (radio, MQTT, the frame listener) and
`esphome/shade.yaml` once per cover, remote packages at the component's tag. `domosenso add` writes
the home's device file `<name>.yaml` from `esphome_nodes` and `covers`; the home owns it afterwards.
Compiled and flashed from the owner's computer with ESPHome 2026.11.0; no binary is published, and
an agent prepares the commands without running them (AGENTS.md, Boundaries).

- **Inputs.** `firmware: esphome`, one item in `esphome_nodes` (name, broker, the wind sensor's
  address, the frequency if the module needs a correction, pins if not wired as in
  [devices/cc1101.md](../../devices/cc1101.md)), and per cover its virtual remote's `address`, its
  `open_duration` and `close_duration`, its `handsets` and whether it is paired with the wind sensor
  (`wind_retract`). The MQTT password goes into `esphome/secrets.yaml` as `awnings_mqtt_password`
  (not listed by `domosenso status`, which would otherwise ask every ESPSomfy home for it).
- **Addresses** come from the listen image `esphome/listen.factory.yaml`: flash it, press each
  handset channel and watch the log (`frame address <n> (0x...) command 0x<c>`). The wind sensor
  sends command `0xE` about every 20 minutes. A home that leaves ESPSomfy-RTS keeps its virtual
  remotes: their addresses and rolling codes are on its `/controller` page (`remoteAddress`,
  `lastRollingCode`), so the motors need no new pairing. Pairing a new motor from this node (PROG) is
  not part of 0.5.0.
- **Frequency.** Somfy RTS is 433.42 MHz, but a module can need a correction for its crystal: the
  tested E07-M1101D decoded nothing useful until `frequency: 433.4755MHz`
  ([devices/cc1101.md](../../devices/cc1101.md), "Frequency correction"). Find it with the listen
  image before the first command.
- **Rolling codes.** Before any command, call `set_rolling_code_<shade_id>` for each cover (Developer
  tools → Actions): a node taking over from ESPSomfy uses the old code plus a margin (the first home
  used +20; that the motors accept the jump is inference from how RTS counts). The node writes each
  new code to flash at once (`flash_write_interval: 0s`).
- **Positions** are estimated from the travel times, as on ESPSomfy: measure each awning's full
  extend and retract. A newly flashed node starts at 50 %; `mark_all_retracted` sets every model to
  retracted without sending anything. The motors stop at their limits themselves
  (`has_built_in_endstop`), so the node sends no MY at the end of a full travel; MY would stop a
  motor still moving or send an idle one to its favourite position.
- **Handsets and the wind sensor.** The node follows a handset channel for every cover that lists it,
  without transmitting. On the wind sensor's alarm only the covers with `wind_retract` follow: the
  motors paired with the sensor retract by themselves, others (a vertical blind, in the first home)
  stay where they are.
- **What replaces the frame bridge.** The node publishes `<root>/frames` (`address`, `command`,
  `code` of the first frame of each burst; no `ts`, `rssi`, `bits`, `valid`), the wind sensor's state
  per burst and each position retained, again after every reconnect. `<root>/bridge/status` stays
  `online`: ESPHome has one last will, on `<root>/status`, and the package rendered with
  `firmware: esphome` takes the wind sensor's availability from there.
- **A Bluetooth proxy on the same board** works: the first home runs Bermuda's proxy on its awning
  node. Add `bermuda-presence`'s `ble-proxy.yaml` under `packages:` in the device file at that
  component's tag; both use the substitutions `name` and `friendly_name`. Watch the node's
  `Heap free` and `Heap max block` for a few days after.
- **Diagnostics:** `Heap free`, `Heap max block`, `Wi-Fi signal`, `Reset reason`. The node's own
  entities stay off the awnings' topics (`<root>/esphome/...`, discovery off); add it in Home
  Assistant's ESPHome integration for them and its actions.
- **Going back to ESPSomfy-RTS** is the node's full flash image, read before the switch, written
  back with `esptool`; then start the frame bridge again and render with `firmware: espsomfy-rts`.

## The package (0.2.0)

- **Cover ids** come from the names (`Awning Living room` → `cover.awning_living_room`); set
  `entity_id` on a cover to keep an id the name would not give. Every `unique_id` starts with
  `node_id`, so keep the one a home already has.
- **Sunset:** each awning that is not reported closed retracts, one radio command every 3 s. A start
  between sunset and sunrise does the same after a minute, because a restart over sunset loses the
  sun trigger.
- **Silent automations** (for a home's `domosenso/silent.yaml`): `automation.awnings_wind_sensor_heard`
  (`loaded_on`, `triggered_within` longer than the longest gap the node shows, 48 h in the first
  home) and `automation.awnings_wind_sensor_silent` (`loaded_on`).

## Home notice

awnings raises one kind of home notice (SPEC-076, SPEC-078), declared in `notices.yaml`; the notices
hub (component `notices`) reads it from `sensor.awnings_notices`.

- `awnings.wind`: while the wind sensor is on. Severity info, attention glance, subject the home. It
  ends when the sensor goes off (its `off_delay` after the last alarm frame).
- A sensor state that is neither on nor off raises nothing; a notice that stood keeps its start time.
- Without `wind_sensor` the producer is still rendered, with an empty list.
- The sensor is excluded from the Recorder.
