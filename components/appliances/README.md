# appliances

Whether the washing machine, the dryer and the dishwasher run, what they do, and whether they wait to be emptied;
of a speaker, whether it plays; of an air conditioner, its mode; and of a TV, whether it is on.
The component sends a machine no command and never switches a plug. It passes on the names of the machine's buttons and
settings, and a surface may use them: Ramka NG does, with its input `appliances: true`
([how](../ramka/README.md#appliances-0550-spec-101)).

Development: not released. Specification: `.ai/specs/SPEC-101-2026-12-25-appliances.md`.

## What it needs

For each machine one of the two, or neither for a device that only [is there](#devices-of-the-home):

| input | for | it tells |
|---|---|---|
| `state` | a smart machine with an entity that says what it does | the state, and what else the machine reports: phase, end, door, program |
| `power` | any other, on a plug or meter of its own | only that it runs or has ended: no phase, no end time, no controls |

A `speaker` is simply on or off and has neither: it needs `player`, its `media_player`. Its states are `playing`, `paused`, `ready`
(silent), `off` and `offline`, the last at once when the player is unavailable. The sensor passes on the player's id; title, source and volume are read there, so a song that
changes writes nothing here. Of the other inputs it takes `label`, `area` and `readings`. `bass` and `treble` (numbers) and `loudness` (a
switch) are optional: the entities that set its sound, passed on in `controls`.

An `air_conditioner` is simply on or off too and needs `climate`, its `climate` entity ([SPEC-106](../../.ai/specs/SPEC-106-2026-12-26-air-conditioner.md)). Its state is that
entity's mode; temperatures, fan and what else it can do are read there. It takes `label`, `area` and `readings`, and only it may
name `compressor` among them, its frequency. Name `power` only where something measures it: without it no surface shows a power.

A `tv` is simply on or off too and needs `player`, its `media_player` ([SPEC-110](../../.ai/specs/SPEC-110-2026-12-27-tv.md)). Its state is `on`, `off` (also in
standby) or `offline`; app, input and volume are read at the player. It takes `label`, `area` and `readings`. TV integrations report no
power: name `power` and `energy` where a plug measures them. That plug only measures: an OLED looks after its panel once it is
switched off, so never cut its power.

An LG TV (integration `webostv`) is `unavailable` while it is off, and so `offline` here, until an automation with the trigger
`webostv.turn_on` wakes it (Wake-on-LAN); with that automation it is `off` and can be switched on. Waking needs the TV's own setting for it and is
sure only by cable.

An `oven`, a `hob`, a `kettle`, a `coffee_machine` and a `cooker` (a cooking processor) are known by `power` alone. Power tells that they work, never how hot they are, which zone is on
or what the program is; and one that is `ready` may still be hot. A hob ends without `done`, a kettle is `done` for 10 minutes, an oven for 30, once its end is certain. `end_after` is 0.5 minutes for a
kettle or a coffee machine, 2 for a hob, 5 for a cooker and 10 for an oven by default: an oven that holds its temperature draws nothing for minutes, a hob at a low step for seconds. Ovens and hobs are
wired, often on several phases: they need a meter of that circuit, not a plug, and one circuit for both cannot tell them apart.

A `coffee_machine` is `running` while it heats up or brews, and only switched on (`ready`, `powered` true) while it keeps itself warm: then its heater comes on for up to half a minute every minute or two. By default it runs
once one spell of it has brought 3.5 Wh (`start_energy`): a large jump in 6 to 10 seconds, one of 500 W in 25, and at the latest after 25 s. A pulse that keeps it warm brings less, nearly always; for its first 10 to 15 seconds a cup
looks the same as such a pulse, so it cannot be told sooner by power alone. What knows it at once, as a script on the plug that sees the pump in each second's reading or a sensor of vibration, is named as `signal`: a run begins with its `on`. It has ended after half a minute without (`end_after`), and ends without `done`; the times shown are those of the jump and of its end.
An `oven` runs once a spell has brought 3 Wh: after some 4 to 10 seconds of heating. An oven and a cooker end the sooner the shorter they worked: a pause ends the use when it is as long as the work before it, at least a minute and at most the kind's `end_after`. With an `end_after` of your own every pause may last that long, as for any other kind.
Less than two minutes is no `done` and no `last_run`: an oven that was only turned on and off again has not baked.
Where the power tells that such a device is switched on though it does not work, it is `ready` with `powered` true, and `off` below: over 2 W for a cooker, 3 for a hob or coffee machine, 5 for an oven (`on_above`).
Say which sort it is with `type`: `automatic` (beans to cup), `portafilter` (an espresso machine) or `portafilter_grinder` (one with its grinder beside it, on the same plug). Whoever enters one asks for it: a screen shows the picture of that sort. Without `type` it is
shown as an automatic one.

A `floor_heating` and a `water_heater` (a hot water tank with an electric heater) are switched by their own thermostat. They take `power` alone (`entity` and an optional `above`): `heating` while they draw
more than `above`, else `idle`. Nothing tells how warm the water is, nor the floor without a thermostat.
A `floor_heating` may name its thermostat, `climate: climate.bathroom_floor`: a screen then shows the temperatures and sets the thermostat, and the state is `off` while that is off and nothing is drawn.

A `battery` takes electricity and gives it back. Its `power` has a sign, above zero it gives, as `sensor.energy_battery_power` of `energy` does: `discharging`, `charging` or `idle`, with `above` 50 W unless set.
What it uses is what it takes: under `devices` of the home inputs its `meter` is `{power: sensor.energy_battery_charge_power, energy: <the counter of what it was charged>}`. No sum of a room or the home
contains it. `readings.flow` is the power with its sign. `readings: {level: sensor.energy_battery_level}` (%) names how full it is.

A `printer_3d` reports its work itself: it needs `state`, and power does not do. The words are by default those of the Bambu Lab integration (`bambu_lab`, from HACS): `prepare` and `slicing` are `running` with the
phase `prepare`, `running` has the phase `print`, `pause` is `paused`, `finish` is `done`, `failed` is `error`. For another integration give its words in `states`, there with `prepare` and `gone` (not heard of) too.
Under `print` name what tells more: `progress` (%), `remaining`, `layer`, `layers`, `stage`, `task`; the sensor passes these entities on and a screen reads them. `error` is the printer's problem sensor: a print somebody
cancelled ends as `failed` too, and only its code tells the difference; without it a cancelled print shows as a fault. A print that is over is `done` until the `door` is moved, without one, or with one left open, for 2 hours; a failed one is `error` until the `door` is moved or for 12 hours, as the printer itself says `failed` until the next print. `buttons` takes `pause`,
`resume` and `stop`; a print is never started from here. The entity ids in the examples are Bambu Lab's usual ones; look yours up. This kind was tested on invented data only.

A `fridge` is always on. It takes `power` (`entity` and an optional `above` only), `door`, or both: `cooling` while its compressor draws more than `above`, else `idle`, without `power`
`no_data`. `idle` does not say that it is cold inside: name a sensor for that in `readings.temperature`. Nothing here warns of a door left open. Never switch its plug.

Most cooking processors tell Home Assistant nothing about their work, a cloud account with recipes included: put it on a plug and give it
`power`, or list it as a device without a state (below).

### Devices of the home

`devices` in the home inputs lists what the home has, each device once ([SPEC-112](../../.ai/specs/SPEC-112-2026-12-27-one-list-of-devices.md)):

```yaml
# home inputs
devices:
  - {id: dishwasher, kind: dishwasher, area: kitchen, meter: {energy: sensor.dishwasher_plug_energy, power: sensor.dishwasher_plug_power}}
  - {id: cooker, kind: cooker, name: Cooking processor, area: kitchen}      # nothing tells its work yet
# inputs of appliances
appliances:
  - {id: dishwasher, power: {entity: sensor.dishwasher_plug_power, above: 10}}
```

Here an entry then says only how the state is known. `kind`, `label` (`name` there), `area` and `readings` (`meter`) stated in both must be equal. A device without an entry
here has the state `no_data`; its meter is shown, its work is not guessed from it. Its `kind` may be any word. The order is that of `devices`, then of the other entries.

### What a device draws

`rated` of a device, in W: `min` the least it draws while it works, `max` the most, and `source`, where the numbers are from: a page of the maker, `plate` or
`measured`. Its sensor passes them on as `power_min` and `power_max`; a surface then says how much of its full power the device draws now.

```yaml
  - {id: oven, kind: oven, rated: {min: 60, max: 3500, source: "https://maker.example/manual.pdf"}, meter: {power: sensor.oven_power}}
```

To fill it in, for a new device and for one that has none yet:

1. Take the exact model from the plate or from Home Assistant's device, and read "rated power", "connected load" or "total power" in the maker's manual or data sheet
   for your voltage. A sibling model's number, an energy label (an average) or a shop's text alone is not enough.
2. Not found: read the plate on the device. Neither: leave `max` out; no percentage is shown then. If the home wants a number until then, enter the usual one of such
   devices with `typical: true` and say in `source` what it is made of; every percentage then reads "about". Never enter a usual value without that mark, and replace it
   when the plate or the meter tells the device's own.
3. The least power is seldom printed. Leave `min` out until a meter has seen the device work, then enter the lowest reading that is still work, with `source: measured`.
4. After a few runs compare both with the meter. A single reading far above the plate is the meter's error.

The limit `above`, over which the device counts as working, may be left out: it is then half of `min`, or without that a start by the kind (5 W for a washer, dryer or
dishwasher, 15 for a cooker or fridge, 30 for a hob or coffee machine, 50 for a floor heating or water heater, 100 for an oven or kettle). `power_above` of the sensor shows the one in use. Once the curve is known, set `above` by it.

A plug for `power` must be rated for the machine's full load. Its limit and waits are starting values: a dishwasher
draws almost nothing for minutes between heating and while it soaks or dries. The default `end_after`, 15 minutes for a washer, dryer or dishwasher, must be
checked against a recorded cycle of your machine: take a time longer than its longest quiet spell. One that is too short
shows as `done` in the middle of a wash, and then as a new run with a later start.
The default `start_after` of 0.1 minutes (6 s; about half a minute for a coffee machine and an oven, which `start_energy` lets begin sooner) shows a start almost at once and still passes over a pulse; `0` waits for nothing.
`start_energy`, in Wh, begins a run before that wait is over, by what the spell has brought so far; with a `start_after` of your own it counts only when you give it too.
`signal` names an entity that is `on` when the machine certainly works, and begins a run without any wait; for two minutes it also bridges a low reading, then the power alone ends the run, even when the signal stays `on`, and still begins one that the signal missed.
A plug that reports rarely, as some do through their maker's cloud, errs both ways: a short run can be missed, and one high
reading counts as drawn until the next one comes, so that a pulse becomes a run and then `done` for hours. Give such a plug a
`start_after` longer than the time between its reports.
A dishwasher that opens its own door to dry is given without `door`: the sensor would take that for emptied.
`above` is in W; the entity's unit must be W or kW, else the machine is `offline`.

`on_above` (W, optional) tells a machine that is switched on from one that is off: at that power or less it is `off`, above it
`ready`. Read the plug with the machine off, and on but not started, and take a value between the two, as 0.5 for 0 W and 1 W.
A cooker, an oven, a hob and a coffee machine have a value by default (above). Without one such a machine is always `ready`, and `powered` is null. Leave it out if the two do not differ.

## Mapping a machine

`sensor.appliances_<id>` is the home's own entity for the machine. The inputs name what it is read from, so a plug can later
give way to an integration, or a meter be added, without a change to views or automations. Required are `id`, `kind` and one
of `state` and `power`; whatever else the machine reports is optional, and what is not named is not shown.

```yaml
appliances:
  - id: washer
    kind: washer              # washer | dryer | washer_dryer | dishwasher | printer_3d | cooker | oven | hob | kettle | coffee_machine | fridge | floor_heating | water_heater | battery | speaker | air_conditioner | tv
    state: sensor.washer_state
    phase: sensor.washer_phase
    ends: sensor.washer_end
    door: binary_sensor.washer_door
    remote: {entity: sensor.washer_remote}
    program: select.washer_program      # a select, or a sensor that can only be read; so too temperature and spin
    buttons: {start: button.washer_start, pause: button.washer_pause, resume: button.washer_resume, stop: button.washer_stop}
  - id: dishwasher
    kind: dishwasher
    power: {entity: sensor.dishwasher_plug_power, above: 10, start_after: 0.1, end_after: 15}  # W, minutes, minutes
    readings: {energy: sensor.dishwasher_plug_energy}  # power | voltage | current | energy | temperature | humidity | water
    area: kitchen             # only if the plug's Area in Home Assistant is not where the machine stands
```

Also for a machine with `state`: `starts` (when a delayed start begins), `delay` (a number that sets it, in s, min or h),
`states`, `phases` and `refresh`, all below or in `component.yaml`.

A 3D printer:

```yaml
  - id: printer
    kind: printer_3d
    state: sensor.printer_print_status
    print: {progress: sensor.printer_print_progress, remaining: sensor.printer_remaining_time, layer: sensor.printer_current_layer, layers: sensor.printer_total_layer_count,
            stage: sensor.printer_current_stage, task: sensor.printer_task_name, error: binary_sensor.printer_print_error}   # each optional
    door: binary_sensor.printer_door       # optional
    buttons: {pause: button.printer_pause_printing, resume: button.printer_resume_printing, stop: button.printer_stop_printing}
```

A TV and an air conditioner need little:

```yaml
  - id: tv
    kind: tv
    player: media_player.living_room_tv
  - id: air_conditioner
    kind: air_conditioner
    climate: climate.living_room
    readings: {energy: sensor.air_conditioner_energy, compressor: sensor.air_conditioner_compressor}  # optional
```

**Two machines of one kind** need a `label` each. Without it both carry the name of their kind, "Washing machine", and
nobody can tell them apart.

`readings` adds sensors of any other device to a machine: an energy meter to a smart washer, a
temperature or humidity sensor beside any. They are shown with it and change nothing about its state. The sensor under `power`
is shown as `readings.power` by itself; name another there if that one measures better.

A machine stands in the Area that Home Assistant has for its `state` or `power` entity, else for that entity's device.
Set it there; `area` is for the case that it is wrong for the machine. It takes the area's id, not its name (Settings >
Areas; the id is in the address of the area's page). An id Home Assistant does not have leaves the machine without an
Area: the entity's own Area does not stand in for a mistake. Ramka NG shows the machines of each Area together, and those
without one under "Unassigned".

Some clouds report only that a machine runs. With `refresh: true` Home Assistant then asks its `ends` entity (else
`phase`, else `state`) every five minutes while it runs; a machine listed in `energy` too needs it in one place only.

`states` and `phases` translate another integration's words; the defaults are those of Home Assistant's Electrolux
integration. Write `"off"` in quotes: YAML reads a bare `off` as false. A word that no list knows changes
nothing and is written to Home Assistant's log once. If the very first word is such a one, there is no state to keep:
the sensor shows `offline` with `contact: true`.

## Electrolux and AEG

Home Assistant's own Electrolux integration, by its code in 2026.12.3 and by recorded cycles of a washer and a dryer:

- **The end and the start are disabled** when the integration is added. Enable the machine's end sensor, and the start
  sensor for a delayed start, in Home Assistant before you name them in `ends` and `starts`. The end may still have no
  value for a whole run.
- **The phase may be stale.** It can come minutes after the start and stay on its last word after the end. The sensor
  therefore shows a phase only during a run, and only once it has changed in that run. If two loads in a row report
  the same single phase, the second one says "running" without a phase. `refresh: true` asks more often; it cannot
  bring what the machine does not report.
- **Remote control must be switched on at the machine.** Without it the integration refuses every button, and changes
  of the program, the temperature or the spin (some settings excepted). Name its sensor in `remote`, so that a surface
  can say so instead of failing.
- **A delayed start can be seen, not set**: the integration has no entity for it. `delay` is for another integration
  that has one, as a `number`.
- **No energy or water use** of a washer, dryer or dishwasher. A meter's sensors can be added with `readings`.

## A machine without an integration

A plug or meter with `power` is enough for "runs" and "can be emptied", for any kind. Its limits:

- It tells no phase, no end time, no pause and no fault, and there is nothing to control. `render` refuses the inputs
  for them beside `power`.
- The end is certain only `end_after` minutes late. The time shown is right all the same: it is the moment the power
  fell.
- A program cancelled by hand looks like one that ended.
- Without a `door` nobody knows that it was emptied: `done` then ends after 2 hours.
- The plug's Area is usually right for the machine; if not, give `area`.

## What it tells

`sensor.appliances_<id>`: `off`, `ready`, `delayed`, `running`, `paused`, `done`, `error` or `offline`, of a speaker `playing`,
`paused`, `ready`, `off` or `offline`, of an air conditioner its mode, with the phase,
the start, the end, the door, the Area and more as attributes. A machine asked with `refresh` also brings
`automation.appliances_refresh`.

| state | means |
|---|---|
| `off`, `ready` | nothing runs, nothing waits |
| `delayed` | a delayed start is set |
| `running`, `paused` | a program is under way; a speaker that is `paused` holds what it played |
| `playing` | a speaker plays |
| `cooling`, `idle` | a fridge's compressor works, or does not at the moment |
| `heating`, `idle` | a floor heating or water heater heats, or does not at the moment |
| `cool`, `heat`, `heat_cool`, `auto`, `dry`, `fan_only` | an air conditioner is on, in this mode |
| `done` | it has ended and waits to be emptied; also while the dryer loosens the load |
| `error` | the machine reports a fault |
| `no_data` | nothing tells what this device does; it says neither that it works nor that it does not |
| `offline` | nothing was heard of it for over 2 minutes; of a speaker's player and of an air conditioner, now |

| attribute | holds |
|---|---|
| `id`, `kind`, `label`, `order` | from the inputs; `label` is null without one, `order` is the place in the list |
| `type` | of a coffee machine: `automatic`, `portafilter`, `portafilter_grinder`, or null where nobody said; other kinds do not have it |
| `power_typical` | true: `power_min` and `power_max` are usual for such a device, not its own |
| `power_min`, `power_max`, `power_above` | in W: the least it draws at work, the most, and the limit above which it counts as working; null where not known |
| `runs` | whether this kind works in runs with an end; false for what is simply on or off |
| `phase` | `prewash`, `wash`, `rinse`, `spin`, `drain`, `steam`, `dry`, `cool`, `anticrease` or null; of a 3D printer `prepare`, `print` or null |
| `since`, `ends`, `finished`, `starts` | when the run began, will end, has ended; when a delayed one starts; null when not known |
| `last_run` | `{since, finished}` of the last run that ended, also after the machine was emptied or switched off; null before the first. A cancelled run is none |
| `door` | `open`, `closed` or null |
| `door_entity` | the entity id of the door in the inputs, or null: a surface can tell it from a door of the home |
| `contact` | whether the machine is heard of now, in every state |
| `powered` | whether it is switched on; null when offline, and for a plug without `on_above`; with it true through a whole run, also in its quiet spells. A machine that is `done` may have switched itself off |
| `remote` | whether it takes commands; false also while its entity has no value, null without `remote` in the inputs |
| `controls`, `readings` | the entity ids of the inputs, by role; their values are read there |
| `print` | of a 3D printer only: `entity` (its state) and the entity ids under `print` of the inputs, by role |
| `area`, `area_name` | where it stands, or null |
| `behind` | the shared meter of `energy-meter` that measures it with others (SPEC-117), or null |
| `component` | `appliances`, by which a surface finds the sensors |
| `player` | a speaker's media player |
| `climate`, `last_mode` | the climate entity of an air conditioner or a floor heating, and, of the first only, its last mode that was not `off`: null until one was seen, kept over a restart |
| `memory` | the rules' own notes, not for reading |

A speaker's sensor has only `component`, `id`, `kind`, `label`, `order`, `player`, `controls`, `readings`, `area`, `area_name`, `contact`,
`powered` and `power_min`, `power_max`, `power_typical`, `power_above`, `behind`; the others are absent, not null. An air conditioner's has `climate` and `last_mode` in place of `player` and `controls`.

- `done` follows only a run that was seen; how long it lasts for what cooks stands above. For the others it lasts until the door opens, a new run begins or 12 hours pass; without a
  `door`, or with one that was never seen closed since the run began, 2 hours.
- A fault does not end a run: a wash that goes on after it keeps its start. A 3D printer's does: what it prints next is another print.
- A phase left over from the last load is not shown: it counts once the machine reports another one during the run.
- With `power` the sensor says only `ready`, `running`, `done` or `offline`, and with `on_above` also `off`. It runs once the power was above the limit for
  `start_after`, or its spell brought `start_energy`, and is done once it was below for `end_after`; the start and the end are the moments the power
  crossed the limit. After a loss of over 2 minutes, a restart or a jump of the clock the run goes on and `end_after` counts anew.
  With a `door`, one opened after the last heating means emptied: the sensor goes from `running` to `ready`.
- `area` and `area_name` follow Home Assistant within a minute, also while the machine is away.
- The start and `done` survive a restart of Home Assistant. A machine that is away for over 2 minutes is `offline`.
- Reloading the template entities during a run can lose what the sensor remembers: the start, and that a run was seen.

## Limits

- **A machine taken out of the inputs** leaves its sensor behind in Home Assistant as unavailable. A Ramka page that
  was open then goes on showing it as "No connection". Delete the entity in Home Assistant, or reload the page on the
  tablet.
- **Do not rename `sensor.appliances_<id>`** in Home Assistant. The sensor reads its own last state by that id, and a renamed one
  forgets at every pass when the run began and that it was seen. For another name give a `label`, for another id change `id`.
- **A dryer without a door sensor can say `ready` while it still turns**: after 2 hours `done` ends, but the anti-crease phase of some
  machines goes on for longer.
- The rules were tested against one recorded cycle each of a washer and a dryer, and against invented ones; for
  `power` only against invented curves. Compare the sensor with your machine for a few loads before you build on it.
- `done` is a rule, not a measurement: nothing here sees whether the drum is empty.