# appliances

Whether the washing machine, the dryer and the dishwasher run, what they do, and whether they wait to be emptied.
It sends a machine no command and never switches a plug.

Development: not released. Specification: `.ai/specs/SPEC-101-2026-12-25-appliances.md`.

## What it needs

For each machine one of the two:

| input | for | it tells |
|---|---|---|
| `state` | a smart machine with an entity that says what it does | the state, and what else the machine reports: phase, end, door, program |
| `power` | any other, on a plug or meter of its own | only that it runs or has ended: no phase, no end time, no controls |

A plug for `power` must be rated for the machine's full load. Its limit and waits are starting values: a dishwasher
draws almost nothing for minutes between heating and while it soaks or dries. The default `end_after` of 15 minutes must be
checked against a recorded cycle of your machine: take a time longer than its longest quiet spell. One that is too short
shows as `done` in the middle of a wash, and then as a new run with a later start.
A dishwasher that opens its own door to dry is given without `door`: the sensor would take that for emptied.
`above` is in W; the entity's unit must be W or kW, else the machine is `offline`.

```yaml
appliances:
  - id: washer
    kind: washer              # washer | dryer | washer_dryer | dishwasher
    state: sensor.washer_state
    phase: sensor.washer_phase
    ends: sensor.washer_end
    door: binary_sensor.washer_door
    remote: {entity: sensor.washer_remote}
    buttons: {start: button.washer_start, pause: button.washer_pause}
  - id: dishwasher
    kind: dishwasher
    power: {entity: sensor.dishwasher_plug_power, above: 10, start_after: 2, end_after: 15}  # W, minutes, minutes
    readings: {energy: sensor.dishwasher_plug_energy}  # power | energy | temperature | humidity | water
    area: kitchen             # only if the plug's Area in Home Assistant is not where the machine stands
```

`readings` adds sensors of any other device to a machine: an energy meter to a smart washer, a
temperature or humidity sensor beside any. They are shown with it and change nothing about its state.

A machine stands in the Area that Home Assistant has for its `state` or `power` entity, else for that entity's device.
Set it there; `area` is for the case that it is wrong for the machine. It takes the area's id, not its name (Settings >
Areas; the id is in the address of the area's page). An id Home Assistant does not have leaves the machine without an
Area, shown as Unassigned: the entity's own Area does not stand in for a mistake.

Some clouds report only that a machine runs. With `refresh: true` Home Assistant then asks its `ends` entity (else
`phase`, else `state`) every five minutes while it runs; a machine listed in `energy` too needs it in one place only.

`states` and `phases` translate another integration's words; the defaults are those of Home Assistant's Electrolux
integration. Write `"off"` in quotes: YAML reads a bare `off` as false. A word that no list knows changes
nothing and is written to Home Assistant's log once. If the very first word is such a one, there is no state to keep:
the sensor shows `offline` with `contact: true`.

## What it tells

`sensor.appliances_<id>`: `off`, `ready`, `delayed`, `running`, `paused`, `done`, `error` or `offline`, with the phase,
the start, the end, the door, the Area and more as attributes (`component.yaml`).

- `done` follows only a run that was seen. It lasts until the door opens, a new run begins or 12 hours pass; without a
  `door`, or with one that was never seen closed since the run began, 2 hours.
- A fault does not end a run: a wash that goes on after it keeps its start.
- A phase left over from the last load is not shown: it counts once the machine reports another one during the run.
- With `power` the sensor says only `ready`, `running`, `done` or `offline`. It runs once the power was above the limit for
  `start_after`, and is done once it was below for `end_after`; the start and the end are the moments the power
  crossed the limit. After a loss of over 2 minutes, a restart or a jump of the clock the run goes on and `end_after` counts anew.
  With a `door`, one opened after the last heating means emptied: the sensor goes from `running` to `ready`.
- `area` and `area_name` follow Home Assistant within a minute, also while the machine is away.
- The start and `done` survive a restart of Home Assistant. A machine that is away for over 2 minutes is `offline`.
- Reloading the template entities during a run can lose what the sensor remembers: the start, and that a run was seen.
