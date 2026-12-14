# awnings: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.


## 0.6.0 (2026-12-14): the wind alarm as a home notice

The component raises one kind of home notice, `awnings.wind` (SPEC-076, SPEC-078), while the wind
sensor is on: the time the awnings have rolled themselves in. The package gains the producer
`sensor.awnings_notices`, which the notices hub reads; it is rendered without a wind sensor too, with
an empty list, and is excluded from the Recorder. Covers, the wind sensor, its watch and the sunset
retract are unchanged.

### What a home does

`domosenso update awnings --to 0.6.0` and a deploy. In a home with the notices hub and the Ramka, take
ramka 0.43.0 with it: that version drops its own wind row in favour of this notice.

A home on the ESPHome node: the device file's package references move to `awnings/0.6.0` at the next
`add`; the packages are the same as 0.5.0's except the project version, so re-flashing can wait.

## 0.5.0 (2026-11-28): an ESPHome radio node as the second firmware

Adds the node as ESPHome firmware (SPEC-058): remote packages `esphome/node.yaml` and
`esphome/shade.yaml`, the listen factory image, and a device file `domosenso add` writes from the new
input `esphome_nodes`. New inputs: `firmware` (default `espsomfy-rts`), `esphome_nodes` (default
empty), per cover `address`, `open_duration`, `close_duration`, `handsets`, `wind_retract`.

### What a home on ESPSomfy-RTS does

Nothing. With the default `firmware: espsomfy-rts` the rendered package is the same as 0.4.0's, and
without `esphome_nodes` no device file is written. `domosenso update awnings --to 0.5.0` is enough.

### What a home switching to ESPHome does

Calm weather, daytime, someone at the awnings with a handset. Each step is a human's.

1. Fill in the new inputs (README.md, "ESPHome node"): addresses and rolling codes from the old
   node's `/controller` page, travel times from its shade settings, handsets and the wind sensor's
   address from its frames or the listen image. `render`, then check the device file `add` wrote.
2. Turn off any automation that moves the awnings for the duration
   (`automation.awnings_retract_at_sunset`). Write down every shade's `lastRollingCode` from the old
   node; nobody uses the awnings until step 7.
3. Stop the frame bridge so its last will marks `<root>/bridge/status` offline.
4. Read the old node's full flash over USB and keep it with its checksum in the home's private
   folder (`esptool read-flash 0 0x400000 <file>`): it is the way back, and it holds the Wi-Fi
   passphrase.
5. Flash the device file over USB (`uvx esphome@2026.11.0 run <name>.yaml --device <port>`) and add
   the node in Home Assistant's ESPHome integration.
6. Before any command: `set_rolling_code_<shade_id>` with each old code plus a margin (the first
   home used +20; inference that the motors accept it), then `mark_all_retracted` if the awnings
   are retracted.
7. Check each cover from Home Assistant (extend a little, stop, retract) and from the handset (Home
   Assistant follows, the node sends nothing), and that `<root>/frames` shows the handset.
8. `firmware: esphome` in the inputs, render and deploy: the wind sensor's availability moves to
   `<root>/status`. Turn the automations back on.
9. Over the next 72 hours compare the wind sensor's frames on `<root>/frames` with the old
   baseline, and watch `Heap free` for a downward trend.

Going back the same day: write the full flash image back with `esptool`, start the frame bridge,
render with `firmware: espsomfy-rts`. The old node keeps its own rolling codes, which the motors
have already passed by the ones the ESPHome node sent, so it needs them raised too (inference from
how RTS counts).

`<root>/frames` from the ESPHome node carries `address`, `command` and `code` only; anything that
read `ts`, `rssi`, `bits` or `valid` there has to do without them.

## 0.4.0 (2026-11-04): optional assistant action metadata

Adds a private managed `domosenso/assistant-actions/awnings.yaml` sidecar for awning extend/retract/STOP.
This is descriptive metadata: no service is called and no write grant is enabled.
Existing inputs, HA entities, automations, read definitions and default behaviour are preserved.

### What a home does

After release, upgrade tooling to support SPEC-033 before running
`domosenso update awnings --to 0.4.0`; review and deploy the matching inventory and
private sidecars through normal staging. Use a bridge advertising these actions at revision 1
and a client supporting control protocol version 1; released minimum versions are pending.
Review exact targets and explicitly enable/grant controls in the existing integration editor.
Read exposure alone never grants control. Extension requires the existing wind and last-heard inputs plus the existing positive finite
`wind_silent_hours` policy. Missing safety mapping blocks extension; retraction and supported
STOP do not need calm-wind evidence. Positions may be estimates; device interlocks still apply.

For downgrade, update to the preceding component tag and deploy sidecar removal before
reverting tooling. Retain the compatible bridge/client until the change is verified; never
migrate grants to changed bindings. Legacy schema-1 reads and timers remain supported for at
least one minor version. See [protocol and limits](../../docs/ASSISTANT.md).

## 0.3.0 (2026-11-02): component-backed assistant answers

Adds the optional version 1 assistant definition and private source bindings (SPEC-029).
Existing entities, helper values, dashboard preferences and automation actions are preserved.
The component's metadata alone does not grant the Frame app access to its data.

### What a home does

Upgrade DomoSenso tooling to a revision supporting assistant metadata **before** updating this
component; old tooling cannot install its bindings template correctly. After this version is
released, run `domosenso update awnings --to 0.3.0` and review the normal staging/deployment plan.
Deploy the generated `domosenso/assistant/awnings.yaml` alongside the matching inventory.
With a compatible Frame bridge, reload metadata, choose the frame in **Assistant sources**,
review the proposed sources and save the selection. Existing supported answers do not require
another APK just to change labels or thresholds. New answer types require a compatible app.

No automatic exposure or control is added. Missing metadata, permissions, fresh observations or
assessment rules produce qualified/unavailable answers. Keep old tooling and component versions
together when reverting. See [shared setup and limitations](../../docs/ASSISTANT.md).

## 0.2.1 (2026-10-27): the services say what they are

`artifacts.services` is typed (SPEC-015): the node's firmware with its release file and flash
command, the frame bridge as a container built on the host. `domosenso add` copies the bridge's
files into the home at `services/frame-bridge/`; `domosenso status` lists the firmware and the
bridge as manual. The README has the flashing steps. No package, input or entity changed.

### What a home does

- Nothing. A home that runs the bridge from its own copy keeps it.

## 0.2.0 (2026-10-21): the package and the frame bridge

New artifact `templates/package.yaml.j2` → `packages/awnings.yaml` (MQTT covers, the wind sensor,
the sunset retract, the wind sensor watch) and the frame bridge under `services/frame-bridge/`
(compose). `artifacts.home_provides` is gone: the component declares the covers now. New inputs:
`node_id` (required by the package), `node`, `wind_name`, `wind_off_delay`, `wind_last_heard`,
`wind_silent_hours`, `wind_check_time`, `retract_at_sunset`, `notify`, and `entity_id` on a cover.
`wind_sensor` now names the entity the package declares.

### What a home does

- A home with its own awnings package: set `node_id` to the prefix of its covers' `unique_id`s, pin
  any cover or wind sensor id the names would not give (`entity_id`, `wind_sensor`), set
  `wind_last_heard` to its own helper, then remove the own package; Home Assistant refuses a second
  entity with a given `unique_id`.
- A running bridge built from an earlier copy keeps working. To move it to the catalog's: write
  `bridge.env` (the root topic is no longer fixed, `NODE_WS` and `MQTT_HOST` have no defaults, `TZ`
  moves from the image to the env file) and `docker compose up -d --build` in place of the old
  container.
