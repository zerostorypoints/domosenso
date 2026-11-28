# SPEC-058: awnings 0.5.0, an ESPHome radio node as the second supported firmware

- Status: approved 2026-11-28 by the maintainer ("Go"). Open questions 1, 3 and 4 take the
  recommended answers: ESPHome version per component; `frames` fields dropped and noted in
  `UPGRADE.md`; services kept unconditional and explained in the README. The pull request and the
  release wait for the first home's 72-hour check of its ESPHome node (wind-sensor frame rate against
  its ESPSomfy baseline, heap trend, BLE dropouts). The check may change the CC1101 settings
  (question 5).
- Amendment 1 (2026-11-28, during implementation):
  - Renderer: `render_device_files` treats an absent `each` input as an empty list when the
    manifest gives it `default: []`. Without that, every home on ESPSomfy-RTS would fail `add` for
    want of `esphome_nodes`.
  - `tools/esphome-check.sh`:
    - takes the ESPHome version from the component's `tested.esphome` (others stay at 2026.9.1);
    - rewrites a long-form `url:` of this repository in device files to the throwaway remote;
    - fakes every `!secret` a device file reads.
  - The package with `firmware: esphome` names the MQTT device `manufacturer: domosenso`,
    `model: awnings`. New match rules in `kinds/rts-awning.yaml`, `kinds/wind-sensor.yaml` and
    `devices/cc1101.yaml` find it (inference until a home on it is scanned).
  - `awnings_mqtt_password` is not in `artifacts.esphome.secrets`, so `status` does not ask homes on
    ESPSomfy-RTS for it; the README names it.
  - Question 2 is answered: `vars` in the long form and list merging of `mqtt.on_message` and
    `api.actions` across packages work at 2026.11.0 (config and compile).
  - ESPHome 2026.11.0 has no FSCTRL0 setting, but `CC1101Component::set_frequency` retunes at run
    time. `node.yaml` gets an API action `set_frequency` (kHz, until the next restart) for the
    correction search.
  - `mark_all_retracted` iterates `App.get_covers()` instead of a fixed list.
- Source: maintainer request. Since 2026-11-22 the first home's awning node (M5Stack Atom Lite +
  Ebyte E07-M1101D) runs one ESPHome firmware that is both a Bluetooth proxy and the Somfy RTS node
  for three covers, in place of ESPSomfy-RTS 2.4.6. That firmware lives in the home's private
  repository. This spec generalises it. Every "tested" below means tested there between 2026-11-22
  and 2026-11-28. Nothing else is tested.

## Goal and placement

A home with Somfy RTS awnings can run the radio node on ESPHome instead of ESPSomfy-RTS:

- the firmware is built on the owner's computer from the catalog's packages (no binary is
  published);
- the node answers on ESPHome's native API, so it can also be a Bluetooth proxy on the same board;
- the frame bridge container is no longer needed;
- Home Assistant does not change: the node serves the same MQTT topics as ESPSomfy and the frame
  bridge, so `packages/awnings.yaml` keeps working.

Placement test:

1. Home Assistant has no Somfy RTS radio of its own. ESPHome has the parts: `cc1101`,
   `remote_receiver`, `remote_transmitter` and the external component `swoboda1337/somfy-esphome`.
   It has no recipe for them: no position models matched to the motors, no handset or wind-sensor
   following, no compatibility with the awnings package.
2. A second home with RTS awnings needs the same node with its own addresses, travel times, pins
   and frequency correction. → part of the existing `awnings` component, as a second firmware.
3. The addresses, travel times and frequency are the home's own: instance layer (the device file).

## Devices

| kind | recommend | status |
|---|---|---|
| `esp32-board` | `m5stack-atom-lite` | tested (one board, esp-idf) |
| `radio-transceiver` | `cc1101` (E07-M1101D) | tested at 433.42 MHz with a module-specific correction (below) |
| `rts-awning` | Somfy RTS motors | tested: two awnings and one vertical blind, one Telis 4 handset |
| `wind-sensor` (optional) | Somfy RTS wind sensor (Eolis type) | tested: heard, alarm followed for the linked motors |
| `mqtt-broker` | the home's own | tested (Mosquitto, one login per client) |

The `esp32-board` note changes from "a second board is needed for Bluetooth proxies" to "with the
ESPHome firmware the same board can be a Bluetooth proxy". That is tested with
`bermuda-presence`'s proxy package on the same board. Heap headroom over days is what the 72-hour
check measures.

## Integrations

- `mqtt` (core): unchanged.
- `esphome` (core): new, optional. The node is added once in Settings → Devices & services, for its
  diagnostics and API actions only. The covers stay MQTT covers.
- Firmware: ESPHome `2026.11.0` (the catalog pins `2026.9.1` today; see Open questions) with the
  external component `swoboda1337/somfy-esphome` at
  `f0ce606b5b69bdca395791ee1b370215a8c6b505`. That is upstream `80e9db7`, read in full in the first
  home, plus the `play()` signature fix from swoboda1337/somfy-esphome#3.
- ESPSomfy-RTS 2.4.6 stays supported, unchanged.

## Artifacts (all new files under `components/awnings/esphome/`)

| file | layer | what |
|---|---|---|
| `node.yaml` | managed (remote package) | board, radio (SPI, `cc1101`, receiver, transmitter switching the chip between RX and TX), MQTT client with birth/will on `<root>/status`, `<root>/bridge/status` kept online, the listener (frames, wind-sensor state), diagnostics (heap, reset reason), API action `mark_all_retracted` |
| `shade.yaml` | managed (remote package, included once per cover with `vars`) | one virtual remote (`somfy`), one internal `time_based` cover, its MQTT command topics, its retained position and direction, handset following, wind retract when linked, API action `set_rolling_code_<shade_id>` |
| `listen.factory.yaml` | managed (factory image) | `node.yaml` with no shades plus Improv serial and a fallback access point. It logs every frame with address, command and RSSI: how a home finds its handsets', its wind sensor's and the old node's addresses, and checks its frequency correction, before the first command |
| `device.yaml.j2` | instance, written once by `domosenso add` | the home's thin device file: substitutions (pins, frequency, root topic, broker), `packages:` with `node.yaml` and one `shade.yaml` per cover at `@awnings/<version>`, Wi-Fi, API key, OTA, MQTT login |

The device file pulls, for example:

```yaml
packages:
  node: github://zerostorypoints/domosenso/components/awnings/esphome/node.yaml@awnings/0.5.0
  shade_1:
    url: https://github.com/zerostorypoints/domosenso
    ref: awnings/0.5.0
    files:
      - path: components/awnings/esphome/shade.yaml
        vars: {shade_id: 1, address: "0x1A0001", open_duration: 30s, close_duration: 31s,
               handsets: "{0xB0A001, 0xB0A004}", wind_retract: "true"}
```

Design decisions taken from the reference node:

- **No C++ header.** The reference uses a `.h` include for its topic helpers. `esphome: includes:`
  resolves paths against the home's config directory, not the remote package (inference, to be
  checked at compile), so the helpers are inlined as lambdas in `shade.yaml`.
- **Every somfy entry decodes every frame** (tested). So each shade's own `on_command` handles its
  own handsets and its own wind link, with its own repeat filter: the same rolling code once per
  address, a wind-sensor status at most once per 3 s. `node.yaml` adds a listen-only somfy entry
  that publishes `<root>/frames` and `<root>/wind_sensor/state`. Its address is a substitution and
  it never transmits.
- **Wind retract follows only linked motors.** The wind sensor's alarm retracts only the motors
  that were paired with it. The node's model follows the alarm only for covers with
  `wind_retract: true`. Tested 2026-11-28: a vertical blind not linked to the sensor stayed down
  while the two awnings retracted.
- **`has_built_in_endstop: true`.** Without it the time-based model sent MY when a full travel
  ended, and MY either stops a motor that is still moving or sends an idle one to its favourite
  position. Tested 2026-11-27. Stops at a position set from HA still send MY.
- **Rolling codes are saved at once** (`preferences: flash_write_interval: 0s`), so a power cut
  cannot set a counter back to a code the motors have already seen. Before the first command, a
  node that takes over existing virtual remotes gets each code from the old node plus a margin,
  through `set_rolling_code_<n>`. The reference used +20; that the motors accept the jump is
  inference.
- **Positions are retained**, published at once when they change and again after each MQTT
  connect. This covers what the frame bridge did for ESPSomfy.
- **The node's own entities stay off the awnings topics**: `topic_prefix: <root>/esphome`,
  `discovery: false`, `log_topic: null`.

## Inputs (additions; nothing existing changes meaning)

| input | type | default | example (fictional) |
|---|---|---|---|
| `firmware` | `espsomfy-rts \| esphome` | `espsomfy-rts` | `esphome` |
| `covers[].address` | int (24-bit), required for `esphome` | — | `0x1A0001` |
| `covers[].open_duration`, `close_duration` | duration, required for `esphome` | — | `30s`, `31s` |
| `covers[].handsets` | list[int] | `[]` | `[0xB0A001, 0xB0A004]` (channel 1 and the "all" channel) |
| `covers[].wind_retract` | bool | `true` if `wind_sensor` is set | `false` for a vertical blind |
| `esphome_nodes` | `list[{name: slug, friendly_name?, area?, frequency?, pins?, broker, mqtt_username?, wind_sensor_address?}]` | `[]` | `[{name: awning-node, area: Living room, frequency: 433.42MHz, broker: 192.0.2.10, wind_sensor_address: 0xC0FFEE}]` |

- `esphome_nodes` is a list because the device-file renderer iterates a list input (SPEC-015). One
  node per home is supported. Covers belong to that node.
- `frequency` defaults to `433.42MHz`. Each module needs its own value (below).
- `pins` default to the Atom Lite wiring in `devices/cc1101.md`: CLK 33, MOSI 23, MISO 19, CS 21,
  GDO0 22, GDO2 25.
- The MQTT password is the ESPHome secret `awnings_mqtt_password`. Wi-Fi and the API key are the
  usual secrets.
- The root topic is the existing `mqtt_root_topic` (default `espsomfy`). Homes that switch keep it,
  so retained topics and HA entities carry over.

### Frequency correction (module-specific)

Somfy RTS is 433.42 MHz. The first home's E07-M1101D decoded nothing useful at that setting: a
Telis 1 m away at −40 dBm, almost no data, and the wind sensor unheard. At `433.4755MHz` every
press decoded (tested 2026-11-27). That is 433.42 MHz plus 35 steps of the CC1101's 1.587 kHz
frequency-offset register (FSCTRL0 = 35), the correction ESPSomfy's CC1101 library had applied for
years. The offset is the module's crystal error, so another module may need a different value or
none. `devices/cc1101.md` documents how to find it with the listen factory image:

- Start at 433.42 MHz. Press a handset 1–2 m from the node and watch the log.
- Step by ±1.587 kHz multiples (e.g. ±25 steps ≈ ±40 kHz), one compile per value.
- Keep the middle of the range where every press decodes.
- If the module ran ESPSomfy before, its value is 433.42 MHz + FSCTRL0 × 1.587 kHz, read from the
  old firmware's radio settings.

The method is inference from the CC1101 datasheet and the one tested module. Whether ESPHome
2026.11.0 exposes FSCTRL0 directly is checked at implementation; if it does, the spec switches to
it.

### CC1101 register settings: left open

The reference runs `filter_bandwidth: 102kHz` (closest to ESPSomfy's 99.97 kHz) and
`output_power: 10`, with the remaining registers at ESPHome's defaults. On the first night the wind
sensor was not heard from 23:34 to 08:12, cause not found. If the 72-hour check shows poor nights,
the home will try ESPSomfy's other settings: carrier-sense sync mode, 12 dB OOK filter and others.
`node.yaml`'s `cc1101:` block takes whatever the check settles on, so this spec does not fix it.
Those settings will be substitutions with the tested values as defaults.

## Provides and consumes

- Unchanged: every 0.4.0 entity (`cover.<awning>`, `binary_sensor.<wind>`, the input_datetime,
  the three automations) and every MQTT topic in `provides.mqtt_topics`. The ESPHome node serves
  the topics in the table below and adds none under the root apart from `<root>/esphome/…`.
- New (from the node's ESPHome device, `from: esphome`, stability `additive-only`): `Heap free`,
  `Heap max block`, `Reset reason`, and the API actions `set_rolling_code_<n>` and
  `mark_all_retracted`.
- Consumes: nothing.

| topic | 0.4.0 publisher | ESPHome node |
|---|---|---|
| `<root>/status` | ESPSomfy | birth / last will |
| `<root>/bridge/status` | frame bridge (last will) | `online` retained, at connect and every 60 s. ESPHome has one last will, so this topic never goes `offline` (tested; see Compatibility) |
| `<root>/shades/<n>/position`, `…/direction` | ESPSomfy + bridge | retained |
| `<root>/shades/<n>/direction/set`, `…/target/set` | HA | subscribed |
| `<root>/wind_sensor/state` | bridge | one `1`/`0` per sensor burst |
| `<root>/frames` | bridge | JSON `address`, `command`, `code`, first frame of each burst. The 0.4.0 fields `ts`, `rssi`, `bits`, `valid` are absent: `additive-only` allowed adding fields, so dropping these needs a note (open question) |

## Package change (`templates/package.yaml.j2`)

With `firmware: esphome` the rendered package:

- takes the wind sensor's availability from `<root>/status` instead of `<root>/bridge/status`, so
  it goes unavailable when the node does;
- names the device `manufacturer: ESPHome`, `model: Domosenso awnings node`.

Entity ids, unique ids and topics stay the same. With `firmware: espsomfy-rts` (the default) the
output is byte-identical to 0.4.0, and a test asserts it.

## Services and `status`

The manifest's `services` (ESPSomfy firmware, frame bridge) are unconditional. A home on ESPHome
would see two `(manual)` lines it does not need.

- Recommended for 0.5.0, no tool change: keep them; the README says which apply to which firmware.
- Alternative, a schema and CLI change: an optional `when: {input: firmware, is: espsomfy-rts}` on
  services. Decide at approval.

## Compatibility

- Additive, minor version: `0.4.0 → 0.5.0`. A home on ESPSomfy changes nothing; the rendered
  package is identical.
- Switching a home: an `UPGRADE.md` entry for 0.5.0 with the switch runbook, generalised from the
  first home's:
  1. read and back up the old node's rolling codes and full flash;
  2. stop the frame bridge;
  3. flash over USB;
  4. set the rolling codes plus a margin before any command;
  5. add the node in HA;
  6. check every cover from HA and from the handset;
  7. watch the wind sensor's rate for 72 h against the old baseline;
  8. know how to go back the same day.
- Going back to ESPSomfy is the old full-flash image written back. The README states it.

## Docs

- `components/awnings/README.md`: a section "ESPHome node" (wiring is shared; the frequency
  correction; addresses from the listen image; travel times; wind links; rolling codes; the proxy
  on the same board; what the frame bridge did and why it goes away), and the existing sections
  marked as ESPSomfy-only where they are.
- `devices/cc1101.md`: firmware section for both firmwares, the frequency correction and how to
  find it, the GDO0/GDO2 roles under ESPHome (GDO0 TX data, GDO2 RX data).
- `docs/getting-started.md`: firmware table gets the ESPHome row (compiled from the home's device
  file, `github://…/awnings/esphome/node.yaml@awnings/0.5.0`); the components table says "an
  ESPSomfy-RTS or ESPHome node".

## Tests

- `uvx esphome@2026.11.0 compile` of the demo home's awnings device file (two covers, one with
  handsets and wind, one without) and of `listen.factory.yaml`, against a throwaway remote tagged
  `awnings/0.5.0` (`tools/esphome-check.sh awnings compile …`).
- pytest:
  - the device-file render (one `shade_<n>` package per cover, vars as given, errors for a missing
    `address` or duration);
  - the package render with `firmware: espsomfy-rts` byte-identical to 0.4.0;
  - with `firmware: esphome`, the wind availability on `<root>/status`;
  - privacy scan on every new file.
- `catalog_check --strict`, `ha-check awnings`.
- Not testable here: radio behaviour. The only evidence is the first home's: its 72-hour check and,
  after release, `domosenso update awnings --to 0.5.0` with its own device file replaced by the
  rendered one.

## Out of scope

- More than one node per home; shades split across nodes.
- Pairing new motors from the node (PROG). A home pairs with ESPSomfy first or with the handset
  procedure; the README notes this as a manual step for now.
- Publishing a binary; a container or dashboard for ESPHome.
- Changing HA's side beyond the availability topic above.

## Open questions

1. ESPHome version. The catalog pins `2026.9.1` (`esphome-check.sh`, `tested.esphome`). This
   component needs `2026.11.0`. Should the check run per component (`ESPHOME_VERSION` from the
   manifest), or does the whole catalog move to 2026.11.0? Recommended: per component, with
   `min_version: 2026.11.0` in `node.yaml`.
2. Remote packages with `vars` in the long `url`/`files` form at 2026.11.0, and list merging of
   `mqtt.on_message` and `api.actions` across packages. Both are inference until the first compile.
   If either fails, the fallback is that `device.yaml.j2` writes the per-shade blocks into the
   device file itself, a larger instance file.
3. `<root>/frames` fields dropped (`ts`, `rssi`, `bits`, `valid`). Add `rssi` back if the somfy
   component exposes it, and record the change in `UPGRADE.md`.
4. Services gating (above).
5. CC1101 register settings (above): taken from the 72-hour check.
