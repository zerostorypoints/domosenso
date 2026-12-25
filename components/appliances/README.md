# appliances

Whether the washing machine, the dryer and the dishwasher run, what they do, and whether they wait to be emptied.
It sends a machine no command and never switches a plug.

Development: not released. Specification: `.ai/specs/SPEC-101-2026-12-25-appliances.md`. This version checks its
input; the sensors come with the next step.

## What it needs

For each machine one of the two:

| input | for | it tells |
|---|---|---|
| `state` | a smart machine with an entity that says what it does | the state, and what else the machine reports: phase, end, door, program |
| `power` | any other, on a plug or meter of its own | only that it runs or has ended: no phase, no end time, no controls |

A plug for `power` must be rated for the machine's full load. Its limit and waits are starting values: a dishwasher
draws almost nothing for minutes between heating and while it soaks or dries, so record one cycle and set them.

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
    power: {entity: sensor.dishwasher_plug_power, above: 10}
```

`states` and `phases` translate another integration's words; the defaults are those of Home Assistant's Electrolux
integration. Write `"off"` in quotes: YAML reads a bare `off` as false.
