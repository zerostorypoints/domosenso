# media-knob: field notes

A Bluetooth LE knob that drives the home's player: turn for the volume, press to play or pause,
hold to switch the player on or off. The knob is paired with a BLE proxy board
(`bermuda-presence`), which keeps its own volume count and fires events; a rendered automation
turns them into calls on the player (SPEC-097). The knob that was tried is the
[Anticater VK01](../../devices/anticater-vk01.md).

## What a home needs

> **An ESP32 board is required.** The knob does not talk to Home Assistant by itself, and Home
> Assistant's own Bluetooth (a USB adapter or the host's radio) cannot hold it: the knob needs a
> bonded HID link and a board that counts its detents. That board is an ESPHome ESP32 running the
> `bermuda-presence` BLE proxy, such as an **M5Stack Atom Lite** (tried), placed within a few metres
> of where the knob is used. Without it nothing in this component works. A board already serving as
> a proxy can host the knob; it keeps its other Bluetooth work.

- That board: a `bermuda-presence` BLE proxy within Bluetooth range of the knob (an M5Stack Atom
  Lite works). It keeps its other Bluetooth work: scanning and the other devices it serves go on.
- A BLE HID knob or remote that sends Volume Increment and Decrement and one press usage.
- One player, as a media player entity. One knob per proxy.
- The knob's Bluetooth address, as Home Assistant's Bluetooth page or a scan shows it.

## Install

1. Add two things to the proxy's device file (the file in `esphome/` that already has the proxy
   package): the knob's address as `knob_mac`, and the knob's package next to the proxy's:

   ```yaml
   substitutions:
     knob_mac: "AA:BB:CC:DD:EE:01"
   packages:
     proxy: github://zerostorypoints/domosenso/components/bermuda-presence/esphome/ble-proxy.yaml@bermuda-presence/<version>
     knob: github://zerostorypoints/domosenso/components/media-knob/esphome/media-knob.yaml@media-knob/<version>
   ```

2. `domosenso add media-knob@<version>`, then fill `domosenso/media-knob.inputs.yaml`: per knob the
   proxy's `node` name, the `mac` and the `player` entity. `render` writes
   `packages/media_knob.yaml`. The `mac` must be the same address as the device file's `knob_mac`:
   the firmware reads only the device file, the input records it for the home.
   Optional `connected`: the board's **Knob connected** entity. Without it the sync finds the
   binary sensor whose id ends in `<node_id>_knob_connected` (`<node_id>` = the node with `-` as
   `_`), with or without a prefix: Home Assistant 2026 puts the board's area in front
   (`binary_sensor.living_room_<node_id>_knob_connected`), and ESPHome builds the rest from the
   friendly name. Give the id Home Assistant shows when the friendly name does not slug to the node.
3. Check, compile and flash the proxy over the air (`esphome config`, `compile`, then upload as for
   any proxy; see [bermuda-presence](../bermuda-presence/README.md)).
4. Wake the knob (turn it). The board connects and pairs by itself: no pairing button, no step in
   Home Assistant. The **Knob connected** entity turns on.
5. Deploy the rendered package and check the player follows a turn.

To pair with another knob or after a reset of the knob, press **Forget knob** on the proxy's device
(it drops the bond), then wake the knob.

The board does not need "Allow the device to perform Home Assistant actions": the events go out,
and the player's volume comes in through an action Home Assistant calls on the board.

## Behaviour

| on the knob | what happens |
|---|---|
| turn | the player's volume changes by the **Knob volume step** (1 to 10 %, default 1) per detent, at once on the board's own count; the latest value goes to the player at most every **Knob send interval** (50 to 500 ms, default 100) |
| short press | play or pause |
| long press | switch the player on or off; a press at least **Knob long press** long (400 to 2000 ms, default 800) |
| player in `off` or `standby` | a turn and a short press do nothing; a long press switches it on |
| player `unavailable` | nothing |

Home Assistant sends the player's volume and on or off state back to the board (a sync), so the
knob's count follows changes made elsewhere:

- when the board asks (`hello`): each time the knob connects, and 3 s after Home Assistant connects
  to the board (after a restart of either);
- when the player's volume or state changes, but only while **Knob connected** is on: the board's
  action exists only while the board is connected, and a call to a missing action logs an error.
  Within 6 s of the knob's last turn it waits until those 6 s are over, then sends the player as it
  is then: a polled amplifier reports its volume up to ~5 s late, and that old value would move the
  knob's count back. A new turn cancels a sync still waiting;
- after Home Assistant starts, once **Knob connected** is on (it waits up to 5 minutes).

A player without a volume sends none (`nan`): the board keeps its count rather than jump to 0 %. The
board ignores a volume for 1.5 s after its own last turn, so the player's echo of a turn does not
make the count jump.

Three automations per knob: the volume (`restart`, the latest level wins over a call still
running), the presses (`queued`, none dropped) and the sync (`restart`, the echoes of one change
collapse into the last).

## Field notes

- **The knob sleeps.** After some idle minutes it disconnects; **Knob connected** is then off, which
  is normal. A turn wakes it.
- **The first about 3 s after waking are lost.** The board needs that long to connect and read the
  knob's services; turns in that time are not delivered (inference: the knob does not queue them).
- **`esp32_ble: max_connections: 4`.** The proxy's Bluetooth proxy takes the default three
  connection slots; without a fourth the knob never connects. The package sets it. Measured with a
  Ruuvi Air and six Mi Flora on the same proxy: they kept reporting.
- **A turn before the first sync is ignored.** A board that has just started does not know the
  volume yet; it sends nothing rather than guess 0 %.
- **`level` is text.** ESPHome sends event data as strings, so the `esphome.media_knob` event's
  `level` is `"0.34"`; the rendered automation casts it with `| float`.
- **A press held across a disconnect** is dropped: no power event later from a stale press.
- **A press held while turning ends with the turn's release.** The VK01 sends one release report
  for both, so the board sees the press end there: a short hold gives play or pause, a hold past
  **Knob long press** before the turn has already switched the player.
- **A player with a volume cap.** The board counts up to 100 %; when the player refuses a level
  above its own cap, the knob's count runs past it until the next sync (the player's next change,
  or a `hello`). A turn back down first has to come down from the higher count.
- **The bond survives an over-the-air update**, it is kept in the board's flash.

## Entities (on the proxy's device)

Knob connected (binary sensor), Knob volume step and Knob long press (numbers), Forget knob (button).
The entity ids follow the board's `friendly_name` (its slug), not the node. The Home Assistant side
is three automations per knob (`<node_id>` = the node with `-` as `_`): `media_knob_<node_id>_volume`
for the turns, `media_knob_<node_id>` for the presses and `media_knob_<node_id>_sync` for the way
back, which calls the board's action `esphome.<node_id>_media_knob_sync`.
