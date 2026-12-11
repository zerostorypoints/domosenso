# SPEC-079: watchdog, the home's sensors checked and reported as notices

- **Status:** approved 2026-12-11 (the maintainer, open questions left at the defaults written here).
- **Source:** the maintainer, 2026-12-11: "a watchdog that runs every check of the available sensors,
  for example every 24 hours, and sends whatever is wrong to the notice centre". He chose a separate
  component over extending the Ramka's on-screen health (SPEC-075, amendment 1). Builds on
  [SPEC-076](SPEC-076-2026-12-10-home-notices.md) (the notice, `notices.yaml`) and
  [SPEC-077](SPEC-077-2026-12-10-notices-hub.md) (the hub); follows the producer rules of SPEC-078
  (branch `claude/notices-first-producers`).
- **Why now:** on a standalone tablet, Mi Flora battery readings showed their value from 2026-11-21
  until 2026-12-11 without being `unavailable`. The server build in use could not read them over GATT.
  Nothing on the wall or in HA said so. On 2026-12-10, the same tablet's BLE scanner stayed off for
  four hours (SPEC-075's incident). Neither case is caught by a rule that looks only at
  `unavailable`.

## Goal

A home with `watchdog` gets one notice per device whose sensors went silent, became unavailable, or
whose battery is low, and one for each entity the home names as a health signal that is out of its good
state. The notices reach every surface through the hub. The check needs no list of entities to start:
it reads every `sensor` and `binary_sensor` in Home Assistant. The home narrows it with its inputs.

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant has no rule that a sensor has not reported for longer than it should. Repairs covers
   integrations, not readings. The battery-low blueprints notify a phone and are not notices.
2. Every home with sensors needs the same: **a component**.
3. The home keeps its numbers: the intervals, the battery limit, what to ignore and what to watch.

The owner ruled on 2026-12-11 that the component owning a reading and its limit raises the notice.
`watchdog` owns the limits it judges by: how long a sensor may be silent or unavailable, and the
battery level that counts as low. It does not judge a domain's own values (CO2, soil moisture, wind);
those stay with `climate-air`, `plants` and `weather`.

## Devices and integrations

None required. It reads the state machine through templates (core `template`) and needs the
`notices` component (the hub) to show anything. Home Assistant 2026.9 or later (`last_reported` in
templates since 2024.3).

Verified on 2026-12-11 on two installations (HA 2026.11.3, one NAS container with 979 `sensor` and
`binary_sensor` entities, one Android tablet server with 527):

- One template pass over every `sensor` and `binary_sensor` with `device_id()`, `last_reported`,
  `last_changed` and the battery attributes renders in 0.09 s on the NAS.
- **`last_reported` and `last_changed` of every entity are reset when Home Assistant starts.** The
  oldest `last_reported` on both installations was the last restart, 1.5 hours earlier. An age taken
  from `last_reported` alone can therefore never exceed the uptime. The rules below handle this.
- The Android BLE bridge (`domosenso_android_ble`) sets an attribute `observed_at` with the time of
  the reading, which survives a restart; 12 entities on the tablet carry it.
- `unknown` is common and mostly legitimate: 119 of 146 non-reporting entities on the NAS and 70 of 77
  on the tablet were `unknown`, two thirds of them ESPHome entities that have no value until an event.
  `unavailable` was 27 and 7.

## Inputs

All optional; a home that installs `watchdog` with no inputs gets the defaults.

```yaml
watchdog:
  every: 60                # minutes between evaluations, 15..1440
  silent:                  # a sensor that has not reported for longer than `after` hours
    after: 6               # default for sensors with a state_class (measurements), 1..168
    rules:                 # first match wins; `after: 0` turns the rule off for the match
      - {integration: xiaomi_ble, device_class: battery, after: 26}   # read over GATT once a day
      - {integration: xiaomi_ble, after: 2}
      - {entity: sensor.outdoor_*, after: 3}
  unavailable_after: 6     # hours an entity may be `unavailable` before it counts, 1..168
  unknown: []              # entities (globs) for which `unknown` counts as `unavailable`
  battery_below: 15        # percent, 1..50; 0 turns the battery rule off
  ignore:                  # entities (globs), integrations or devices left out of every rule
    - {integration: mobile_app}
    - {entity: binary_sensor.*_update_available}
  watch:                   # entities that mean "the system is broken" (was SPEC-075's health.problems)
    - entity: binary_sensor.android_ble_scanning   # fictional
      ok: "on"
      after: 10            # minutes, 1..1440
      severity: warning    # or critical
      label: The tablet's BLE receiver is not scanning
```

A rule's `integration`, `device_class` and `entity` must all match when given. `integration` matches
through `integration_entities()`; `entity` is a glob over the entity id.

## The rules

Each evaluation judges every `sensor` and `binary_sensor` not ignored:

| kind | when |
|---|---|
| `watchdog.silent` | a sensor with a `state_class`, or one matched by a `silent.rules` entry, whose last reading is older than its `after`. A `binary_sensor` counts only when a rule names it |
| `watchdog.unavailable` | state `unavailable` (or `unknown` for an entity in `unknown`) for longer than `unavailable_after` |
| `watchdog.battery_low` | `device_class: battery`, numeric, below `battery_below` |
| `watchdog.watched` | an entity of `watch` out of its `ok` state for `after` minutes |

**The last reading** is, in order: the `observed_at` attribute when it parses with a time zone; else
the time the producer remembered (below); else `last_reported`.

**Restarts.** The producer remembers, in its own restored attributes, `silent: {<entity id>: <iso
time>}`: the last reading of every entity it currently judges silent, and of every entity whose
age has passed half of its `after`. After a start, an entity whose `last_reported` is at or after the
start (it has not reported since) keeps its remembered time; one that reported is dropped from the
memory. Consequence: a sensor that went silent shortly before a restart, and was not yet remembered,
is judged from the start time; with frequent restarts it is caught later than `after`. The memory holds
only suspects, not every entity, so it stays small.

**Grouping.** One notice per device: subject `device`, key the Home Assistant device id. An entity
without a device gets its own notice, key its object id. Each notice lists its entities as facts
(entity, state, `at` the last reading), at most 12; more are counted in `vars.more`. A device with
silent and unavailable entities gets one notice of each kind. `group` is the kind id, so a surface can
fold "5 devices without readings" into one line.

**Notice fields**, as SPEC-078's producers: `notice: 1`, `revision: 1`, `status: active`, `class:
condition`, `attention: glance`, `certainty: observed`, `severity: warning` (`watched`: the input's
severity), `since` the moment the rule first held (kept across restarts through `this`), `updated` the
evaluation time, `time.stale_after` `updated` plus twice `every`. A notice whose cause ended leaves the
list. No actions in this version.

## Provides

| entity | stability |
|---|---|
| `sensor.watchdog_notices`, the producer: state the number of notices, attributes `component: watchdog`, `notices`, and the producer's own bookkeeping (`silent`, `started`, not a contract) | stable |
| kinds `watchdog.silent`, `watchdog.unavailable`, `watchdog.battery_low`, `watchdog.watched` in `notices.yaml` | experimental, revision 1 |

Excluded from the Recorder (SPEC-071): the producer only.

Consumes: no other component's entities. The hub (`notices`) reads the producer.

## Artifacts and ownership

| artifact | layer |
|---|---|
| `components/watchdog/component.yaml`, `notices.yaml`, `templates/package.yaml.j2`, `translations/{en,de,pl}.json`, README, UPGRADE.md | managed |
| the home's `watchdog` inputs | instance |

## Change to SPEC-075

SPEC-075's amendment 1 gave the Ramka three kinds. Two move here:

- `ramka.stale_readings` is dropped; `watchdog.unavailable` and `watchdog.silent` cover every entity,
  not only those the Ramka shows.
- `ramka.watched_problem` becomes `watchdog.watched`; the input `health.problems` becomes
  `watchdog.watch`. The Ramka never shipped it, so no bridge is needed.
- `ramka.screen_client` stays with the Ramka: the screen client is the Ramka's own.

SPEC-075 gets a dated amendment saying so when this spec is approved.

## Compatibility

New component; nothing existing changes. A home that installs it starts with the defaults, which can
raise notices on the first evaluation. The README lists what the defaults judge so a home can set
`ignore` before installing. UPGRADE.md: the first entry.

## Tests

- pytest: render with no inputs, with every input, with hostile globs and labels; evaluate the
  rendered template over a fixture state machine:
  - silent at 0, `after` and `after`+1 minute;
  - `observed_at` before the start;
  - remembered time across a simulated restart;
  - an entity that reports after a restart leaves the memory;
  - more than 12 entities on one device;
  - an entity without a device;
  - `unknown` judged only when listed;
  - ignore by integration, entity and device;
  - `battery_below: 0`;
  - `watched` severity.
- Every notice validates against `schemas/notice.schema.json` and the kinds in `notices.yaml`.
- `catalog_check --strict`, `agents_check`, `tools/check-all.sh`.
- `tools/notices-hub-check.py`: the demo home's watchdog through the hub in a real Home Assistant
  (raise, hub listing, `since` kept over a restart, clear).
- The home's staging, then both installations: the NAS and the standalone tablet each run their own
  watchdog against their own entities (feature parity). Record the first day's notices and tune the
  instance inputs before calling it verified.

## Out of scope

- An integration that failed to set up, or a Repairs issue: templates cannot read config entry
  states (no template function for them was found; inference, to verify). A later version can add a
  small custom integration for it.
- Restarting or fixing anything.
- Notifications off the wall (phone, voice): the hub's policy decides that, not the producer.
- A `binary_sensor` that only reports on change, without a rule naming it.
- Judging values: limits on CO2, soil moisture or temperature stay with their components.

## Open questions

1. **Every hour or every 24 hours.** The maintainer said "for example every 24 hours". The default
   here is 60 minutes, because the evaluation is cheap (0.09 s) and a once-a-day check can leave a dead
   receiver unnoticed for most of a day. `every: 1440` gives a daily check.
2. **Defaults for `ignore`.** On the NAS, a third of the 27 `unavailable` entities belong to phones and
   tablets that are off or away. Inference: `mobile_app` should be ignored by default. To check on the
   first day's notices.
3. **Battery limit for each device kind.** CR2032 sensors report 100 % until shortly before they die.
   One limit of 15 % is enough for a first version; a rule per `integration` can follow.
4. **Severity of silence.** All `warning` here. A home may want a silent freezer thermometer to be
   `critical`; `watch` already allows that for a named entity.
