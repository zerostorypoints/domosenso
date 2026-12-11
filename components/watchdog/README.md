# watchdog

Checks every `sensor` and `binary_sensor` of the home and raises home notices (SPEC-076) through
`sensor.watchdog_notices`; the notices hub (component `notices`) shows them. Spec:
[SPEC-079](../../.ai/specs/SPEC-079-2026-12-11-watchdog.md).

## What it judges

| kind | when |
|---|---|
| `watchdog.silent` | a `sensor` with a `state_class`, or any entity a `silent.rules` entry matches, whose last reading is older than its `after` (default 6 h) |
| `watchdog.unavailable` | `unavailable` (or `unknown`, for an entity listed in `unknown`) for more than `unavailable_after` (6 h) |
| `watchdog.battery_low` | a numeric `sensor` with `device_class: battery` below `battery_below` (15 %) |
| `watchdog.watched` | an entity of `watch` out of its `ok` state for its `after` minutes (10) |

One notice per device and kind (the Home Assistant device; an entity without a device is its own),
listing at most 12 entities as facts; `vars.more` counts the rest. `group` is the kind, so a surface
can fold several devices into one line.

With no inputs the defaults apply, and the first evaluation can raise notices for things that have
been wrong for a while. Look at what the defaults judge and set `ignore` first:

- Phones and tablets (`mobile_app`) are often `unavailable` while off or away:
  `ignore: [{integration: mobile_app}]`.
- An entity that is `unknown` is not judged unless it is listed in `unknown`: many ESPHome entities
  have no value until their first event.
- A `binary_sensor` reports only on change, so it is judged silent only when a rule names it.
- A sensor that reports rarely needs a rule, for example Mi Flora batteries read over GATT once a day:
  `{integration: xiaomi_ble, device_class: battery, after: 26}`.

## When

A full pass runs at every start of Home Assistant and then every `every` minutes (60), rounded up to the
5-minute trigger; one pass over about a thousand entities takes a tenth of a second. The entities of
`watch` are judged on every trigger, so a watched entity is reported within 5 minutes of its `after`.
Between passes the notices of the last pass stand; a notice whose cause ended leaves at the next pass.

## Restarts

Home Assistant sets `last_reported` and `last_changed` of every entity to the start time. The sensor
keeps in its attribute `memory` (its own bookkeeping, not a contract):

- `boot`: the time of the last start, recorded by the start trigger;
- `silent`: the last reading of every entity judged silent or past half of its `after`;
- `held`: when each `unavailable` or watched entity entered that state;
- `started`: when each notice started (its `since`);
- `checked`: the time of the last full pass.

After a start, an entity whose `last_reported` is not later than `boot` has not reported since, and
keeps its remembered time; one that reported leaves the memory. A sensor that went silent shortly
before a restart and was not yet remembered is judged from the start: with frequent restarts it is
caught later than its `after`.

An `observed_at` attribute with a time zone (the Android BLE bridge sets it) is the time of the reading
and wins over everything else.

## Not covered

- An integration that failed to set up, or a Repairs issue: templates cannot read config entry states.
- A `binary_sensor` battery (`on` for low); only numeric battery sensors.
- Fixing anything, and notifications off the wall: the hub's policy decides those.

The sensor is excluded from the Recorder: its notices and memory change on every pass.
