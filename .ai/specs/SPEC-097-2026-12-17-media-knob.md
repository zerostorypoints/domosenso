# SPEC-097: media-knob, a Bluetooth volume knob for the home's active player

- **Status:** approved 2026-12-17 (the owner, in session)
- **Source:** a home owner, 2026-12-17: a battery Bluetooth volume knob (Anticater VK01, dual-mode)
  next to a seat. A press plays or pauses, a long press switches the audio system on or off, a turn
  changes the volume, always on the player that is active. The volume must feel as fast as the
  `knob` component's (SPEC-059). The owner chose an existing BLE proxy (an Atom Lite) as the knob's
  host. A throwaway spike the same day proved the radio side (section "Measured").

## Goal

A home pairs a Bluetooth LE media knob with one of its ESPHome BLE proxies. The knob then drives one
Home Assistant media player:

| on the knob | in Home Assistant |
|---|---|
| turn, one detent | the volume ± `volume_step` % (default 1) on the board's own count at once, sent at most every 200 ms |
| short press (< `long_press` ms, default 800) | `media_player.media_play_pause` |
| long press (≥ `long_press`) | `media_player.turn_off` when the player is on, else `media_player.turn_on`; fires when the time is reached, while still held |
| turn while the player is not on | nothing |
| short press while the player is not on | nothing (the long press switches on) |

**On** means any state but `off`, `standby`, `unavailable` and `unknown` (so `on`, `idle`,
`playing`, `paused`, `buffering`). The same rule decides the long press (not on → `turn_on`) and the
`on` flag Home Assistant sends the board. _(Builder check: the builder's call, made by the spec's
author.)_

"The active player" is the home's business: the home names one `media_player` entity. A home with
several amplifiers points it at a player that follows the active one (a template or universal
player); the component does not choose.

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant has no Bluetooth HID host for a Container install or for ESPHome proxies
   (`keyboard_remote` reads Linux input devices on the HA host only; the HA host here has no radio
   near the seat). Not offered.
2. Any home with an ESPHome BLE proxy and a BLE media knob or remote needs the same: **a component**.
3. The knob's address, the proxy that hosts it and the player are the home's inputs.

## How it works

```
knob ──BLE HID──▶ proxy board (ESPHome, package media-knob.yaml + external component ble_hid_knob)
                   • bonds once ("Just Works"), reconnects by itself
                   • keeps a local volume: starts from the value HA sent last, ±step per detent
                   • sends the latest value at most every 200 ms (trailing), never a queue of steps
                   • times the press: short → play_pause, long → power
                   │  event esphome.media_knob {action: volume|play_pause|power|hello, level?}
                   ▼
Home Assistant: rendered package media_knob.yaml (three automations per knob)
                   • media_knob_<node_id>_volume (restart): volume → media_player.volume_set level
                   • media_knob_<node_id> (queued): play_pause / power → as in the Goal table,
                     checked against the player's state
                   • media_knob_<node_id>_sync (restart): hello, the player's volume_level and state
                     changes (while the knob is connected), a start (once it is)
                     → action esphome.<node_id>_media_knob_sync
                   ▼
                media_player.<the home's player>
```

The firmware names no entity: Home Assistant tells the board the player's volume and whether it is
on, through an ESPHome API action (`media_knob_sync(volume: float, on: bool)`). The board ignores a
sync for `sync_hold` (1500 ms) after its own last turn, so the player's echo of an earlier value
does not jump the local volume back. `sync_hold` is a constant of the firmware, not an entity
_(builder check: the author's call; fewer surfaces to freeze)_. After the board or Home Assistant
restarts, and when the knob connects, the automation sends one sync. Same contract as the `knob` component's media turn (absolute
value, throttled, trailing): a lost or merged event costs nothing.

## Measured (spike, 2026-12-17, one knob, one Atom Lite, ESPHome 2026.9.1)

- The VK01 advertises as `ANTICATER`, HID service 0x1812, connectable, in BLE (so an ESP32 without
  Classic works; the ESP32-S3 also would, untested).
- `esp_ble_set_encryption(ESP_BLE_SEC_ENCRYPT)` after open: Just Works bonding succeeded
  (auth mode 1, bonded); the bond lives in the board's NVS and survives an OTA.
- Seven Report characteristics (0x2A4D); the report map (0x2A4B, 179 bytes) declares keyboard,
  mouse and consumer-control reports. Every turn and press arrived on one input report: 2 bytes, a
  16-bit consumer usage, little-endian. Clockwise `E9 00` (Volume Increment), anticlockwise `EA 00`
  (Volume Decrement), press `E2 00` (Mute), every one followed by `00 00` on release.
- A detent's down and up come 4 to 20 ms apart; a fast turn gave detents 80 to 110 ms apart. No
  loss was seen, but detents were not counted against the knob (open question 1).
- Press and release are separate reports: a held press measured 6.0 s. A long press is measurable.
- The knob sleeps after some idle minutes and stops advertising; a turn wakes it, and the board
  connected, bonded and discovered services in about 3 s. Turns during those 3 s are not delivered
  (inference: the knob does not queue them; open question 2). Connected and idle, it stayed
  connected for at least 2 minutes.
- The proxy's `bluetooth_proxy` takes the three default connection slots: `ble_client` stayed
  IDLE until `esp32_ble: max_connections: 4`. With 4, the proxy's other work (a Ruuvi Air, six
  Mi Flora) kept reporting during the spike.

## Devices

- **Required:** a bermuda-presence BLE proxy (`components/bermuda-presence/esphome/ble-proxy.yaml`,
  on `m5stack-atom-lite`, tested), within BLE range of the knob (the spike: −74 to −81 dBm,
  worked). The package relies on that package's `esp32_ble_tracker` and scan settings and brings
  none of its own; another proxy firmware is out of scope for 0.1.0 _(builder check: the author's
  call)_. `devices.requires`: kind `ble-proxy`, recommend `m5stack-atom-lite`, with a note naming
  bermuda-presence's package.
- **Knob:** a BLE HID device that sends consumer-control Volume Increment / Decrement and one press
  usage. Tested: `anticater-vk01` (new device file `devices/anticater-vk01.{yaml,md}` with the
  measured facts above). Assumed, untested: other BLE volume knobs and media remotes that send the
  same usages.
- The firmware accepts as the press: Play/Pause 0xCD, Mute 0xE2, Play 0xB0, Pause 0xB1. Other
  usages are logged and ignored.

## Integrations

- `esphome` (core). The board needs nothing allowed beyond the default: it fires events, Home
  Assistant calls its action (no "allow the device to perform Home Assistant actions").
- No HACS, no custom integration.
- A human, once: put the knob in reach, flash the board (OTA from the device file), wake the knob.
  Pairing is automatic. Re-pairing after a reset of the knob: the board's **Forget knob** button,
  then wake the knob.

## Inputs

| name | type | default | example |
|---|---|---|---|
| `knobs` | `list[{node: slug, mac: mac, player: entity_id}]` | – | `[{node: ble-proxy-living-room, mac: "AA:BB:CC:DD:EE:01", player: media_player.living_room}]` |

`volume_step` and `long_press` are not inputs: they are `number` entities on the board (below), so a
home changes them in Home Assistant without a render. Defaults: 1 %, 800 ms.

## Provides

On each board (ESPHome entities, named after the slug of the board's `friendly_name`, `<device>`
below; patterns):

| entity | stability |
|---|---|
| `binary_sensor.<device>_knob_connected` | stable |
| `number.<device>_knob_volume_step` (1 to 10 %) | stable |
| `number.<device>_knob_long_press` (400 to 2000 ms) | stable |
| `number.<device>_knob_send_interval` (50 to 500 ms, default 100; Amendment 3) | additive-only |
| `sensor.<device>_knob_link_interval` (ms, diagnostic; Amendment 3) | additive-only |
| `button.<device>_forget_knob` | stable |
| `sensor.<device>_knob_battery` (only when the knob offers Battery Service 0x180F; open question 3) — not built in 0.1.0 | additive-only |
| event `esphome.media_knob`, data `{node, action: volume\|play_pause\|power\|hello, level?}`; `level` is text with two decimals (`"0.34"`) | additive-only (new actions may come) |
| API action `esphome.<node_id>_media_knob_sync(volume, on)` (`<node_id>` = the node with `-` → `_`) | stable |
| `automation.media_knob_<node_id>_volume` (the knob's volume events on the player, restart) | stable |
| `automation.media_knob_<node_id>` (the knob's presses on the player, queued) | stable |
| `automation.media_knob_<node_id>_sync` (the player's volume and on/off to the board, restart) | stable |

ESPHome `project:` stays the proxy's own (`domosenso.bermuda-presence`): the package is added to an
existing device file, it does not replace it.

**Consumes:** the home's `player` (`volume_level`, state); nothing of another component's.

## Artifacts and ownership

| artifact | layer |
|---|---|
| `components/media-knob/esphome/media-knob.yaml` (remote package: `ble_client`, `esp32_ble: max_connections: 4`, the entities, the API action) | managed (remote package at the tag) |
| `components/media-knob/esphome/components/ble_hid_knob/` (external component, C++) | managed (fetched by the package) |
| `templates/package.yaml.j2` → `packages/media_knob.yaml` (one automation per knob) | managed |
| the proxy's device file: gains `packages: knob: github://…/media-knob.yaml@media-knob/<v>` and substitution `knob_mac` | instance (the home adds the two lines by hand, as the README shows; no change to the `domosenso` tool or the manifest schema in 0.1.0: the package entry carries `project: domosenso.bermuda-presence` like the proxy's, if `catalog_check` needs one) _(builder check: the author's call)_ |
| `domosenso/media-knob.inputs.yaml` | instance |

## Compatibility

New component, no existing surface changes. A home that adds it edits one proxy device file. The
proxy's connection slots for Home Assistant drop from 3 to 3 of 4 (unchanged for HA; one more for
the knob). No `UPGRADE.md` entry for 0.1.0 beyond "new".

## Notices

None. A sleeping knob is normal, so "knob disconnected" is not news; a low battery waits for open
question 3.

## Tests

- `catalog_check` (manifest, translations en/de/pl, device file).
- pytest for the rendered package: a volume event → one `volume_set`; play_pause on `off` → no call;
  power on `off` → `turn_on`, on `playing` → `turn_off`; sync sent on volume and state change.
- `ha-check` of the demo home's render.
- `esphome-check`: the package compiles on top of `ble-proxy.yaml` for `m5stack-atom`.
- Host unit tests of the board's pure logic (the press timer, the volume accumulator, the throttle,
  the sync hold), if the catalog's firmware tests can build plain C++ on the host; otherwise the
  logic stays in one class with no ESP-IDF calls, so it can be tested later (the builder's call).
- On the owner's knob: count 20 detents slowly and 20 fast, against the player's volume; a press, a
  1 s hold; wake after sleep; proxy entities (Ruuvi, plants) keep reporting for a day.

## Out of scope

- More than one knob per board (the slot count allows it; nothing else is built for it).
- Visible feedback of a turn (an LED, a volume box on a screen).
- Skipping tracks, other knob gestures (double press), knob modes, RGB.
- Choosing the active player; a light or another target for the knob.
- A Pocket or Ramka settings view (the three numbers are on the board's device page).

## Open questions

1. **Lost detents on a fast turn.** Not measured; the throttle assumes every detent arrives. If the
   knob merges detents, the step per report may need to grow with the report rate.
2. **The first turn after sleep.** About 3 s to reconnect (measured); whether the knob queues those
   turns is inferred (not), and the knob's sleep timeout is unknown.
3. **Battery.** The spike listed only the HID service; whether the VK01 has Battery Service 0x180F
   is not known.
4. ~~Address.~~ Answered 2026-12-17: the knob was switched off and on; it came back with the same random
   address (heard by the proxy, read from Home Assistant's Bluetooth advertisements).
   The board uses ESPHome's own `ble_client` with `mac_address: ${knob_mac}`; matching by name or
   IRK is not built.

## Amendment 1 (2026-12-17, during build)

- **`hello`.** The board fires `esphome.media_knob` with `action: hello` each time the knob connects
  (it sleeps and wakes often). Home Assistant answers it with a sync only. It replaces a trigger on the
  knob-connected binary sensor, whose entity id the template would have to guess.
- **`level` is text.** ESPHome sends event data as strings: `level` arrives as `"0.34"` (two
  decimals), and the automation casts it with `| float`.
- **The action's id** is `esphome.<node_id>_media_knob_sync`, `<node_id>` being the node with `-` → `_`
  (ESPHome's own naming of API actions).
- **Two automations per knob.** `media_knob_<node_id>` takes only the knob's events (volume,
  play_pause, power; `mode: queued`, `max: 10`, so no turn is dropped). `media_knob_<node_id>_sync`
  sends the sync on `hello`, on the player's `volume_level` and state changes and on Home Assistant's
  start (`mode: restart`, so the player's repeated reports of one change collapse into one sync).
  After a start it waits 60 s: the board's action is registered only once the board has reconnected.
  The sync keeps `continue_on_error`, since the board may be asleep or offline.
- **One knob per node.** The render refuses two knobs with the same node (also when they differ only
  by `-` and `_`).

## Amendment 2 (2026-12-17, final review)

- **Three automations per knob.** `media_knob_<node_id>_volume` takes only the `volume` event
  (`mode: restart`: each event carries the absolute level, so the latest wins over a call still
  running; the on condition and `volume_set` with `level | float` as before).
  `media_knob_<node_id>` takes `play_pause` and `power` (queued, max 10, logic unchanged).
  `media_knob_<node_id>_sync` as in Amendment 1, with the changes below.
- **No fake 0 volume.** When the player's `volume_level` is not a number, the sync sends
  `volume: nan` (Home Assistant 2026.12 keeps the rendered text `nan` a string and the action's
  float argument coerces it with `float()`); the board keeps its count on a NaN, as before.
- **Syncs only to a connected board.** Home Assistant logs a call to a missing action as an error
  even with `continue_on_error`. New optional per-knob input `connected: entity_id`, default
  `binary_sensor.<node_id>_knob_connected` (right when the board's friendly_name slugs to the node).
  A player change syncs only while it is `on`; after a start the sync waits for it to be `on`
  (`wait_template`, 5 min, no sync on timeout), replacing the 60 s delay; `hello` always syncs.
  `continue_on_error` stays.
- **`hello` means "the board wants a sync".** Besides each knob connect, the board fires it 3 s
  after an API client connects, whether the knob is linked or not, so a board reboot while the knob
  is awake still gets a sync.
- **The clamp.** At 0 or 100 % a detent that changes nothing sends nothing and leaves nothing
  pending.
- **Entity ids** are built from the slug of the board's `friendly_name`, not the node (Provides).
  The battery sensor is not built in 0.1.0 (the firmware only logs whether the knob offers 0x180F).

## Amendment 3 (2026-12-17, first deploy)

- Home Assistant 2026.12 puts the board's area in front of its entity ids: on the first home the
  sensor is `binary_sensor.living_room_<node_id>_knob_connected`, not
  `binary_sensor.<node_id>_knob_connected`. Without the `connected` input the sync now finds the
  binary sensor whose id ends in `<node_id>_knob_connected` (with or without a prefix), in the
  template, at run time.
- A polled amplifier (the first home's: up to ~5 s) reports the volume after the board's 1.5 s hold,
  so an old value moved the board's count back (seen in the first test). The sync now waits until 6 s
  after the knob's last volume event (the volume automation's `last_triggered`, found by its id)
  before it sends a player change; hello and start do not wait.
- The owner felt a slight lag in the second test. Home Assistant passes an event to the amplifier
  in 1-2 ms (traces); the amplifier's HTTP call takes 120-350 ms. On the board: the send interval
  is a setting, `number.<device>_knob_send_interval` (50-500 ms, default 100, was a fixed 200), and
  once subscribed the board asks the knob for a 7.5-15 ms connection interval (a plain ble_client
  gets Bluedroid's 30-50 ms) and logs the link's timing.
- The knob connects seconds after a boot, before any log client: the link's timing is read with
  `esp_ble_get_current_conn_params` every 5 s while linked and published on change as the
  diagnostic `sensor.<device>_knob_link_interval` (and logged, and in the config dump).
- A sync waiting out the 6 s hold fired into a new turn that began within the hold (seen
  20:37:23 in the third test; the board's own 1.5 s hold dropped it). The sync automation now also
  triggers on the knob's volume event and stops at once: the turn restarts it, so a waiting sync is
  cancelled and the next player report starts a new hold.
