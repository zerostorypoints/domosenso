# SPEC-112 One list of a home's devices

Status: the direction approved 2026-12-27 by the owner; a trial in a home comes before the merge.
Base: appliances 0.5.0, energy 0.5.4, ramka 0.66.0; planned as appliances 0.6.0, energy 0.6.0, ramka 0.68.0.
Extends SPEC-101 (machines), SPEC-104 (the largest consumers) and SPEC-105 (one window for each device). It reverses one rule of
SPEC-105: a machine's own name wins over the one in Home Assistant's Energy settings.

## Intent

A family finds each of its devices once, under one name, on every page. A device that no page can say much about is still there, and
the page says what it does not know.

What must not happen: two pages called "Devices" with different devices and no word about it; a device that disappears because it has no
meter or a kind this version does not know; a state, a power or a "does not run" that nobody measured; a guess which of two counters is right.

## Approaches

| approach | trade-off |
|---|---|
| **`devices` in the home inputs; `appliances` makes one sensor of each (chosen)** | an existing file and mechanism; the sensor stays the one thing a surface reads |
| Only more kinds in the input of `appliances` | least work; the list then belongs to one component, and a device without a state still cannot be entered |
| A new component as the registry | cleanest separation; one more thing to release and install for the same result |
| Home Assistant's device registry with labels | it knows hardware: a dishwasher is a plug there, a cooker with only a cloud account no device at all |

## The list: `devices` in the home inputs

`{id, kind, type?, name?, area?, rated?: {min?, max?, source?, typical?}, meter?: {energy?, power?, voltage?, current?}}`. All but `id` and `kind` are optional. `id` is that of the sensor
`sensor.appliances_<id>`. `kind` is a slug; one that `appliances` does not know is allowed for a device it reads no state of.

- An entry of the input `appliances` with the same `id` adds how its state is known. `kind`, `label`, `area` and the readings may then be left out there;
  stated in both places with different values they are an error, never a silent choice.
- A device without such an entry gets a sensor too. Its state is `no_data`: nothing tells what it does.
- The order is the list's, then that of the remaining entries. A home without the list renders as before.

## The sensor

New state `no_data`. New attribute `runs`: whether this kind works in runs with an end (true), or is simply on or off (false). A surface decides
by it and needs no list of kinds. New kind `cooker`, a cooking processor: known by `power`, or in the list without a state. It is done when it has ended; nothing says
"take it out". No surface starts it, heats or sets a speed.

New kinds `oven`, `hob` and `kettle`, known by `power` in the same way. How long one must be quiet to have ended, and how long `done` is news, differs: 15 and 30 minutes for an oven, whose
heater pauses; 2 and none for a hob, which when off is only off; half a minute and 10 for a kettle. New kind `fridge`: always on, no run; `cooling` or `idle` by its compressor's power, `no_data` with a door alone.
New kind `coffee_machine`, by `power`: `running` while it is on and keeps warm, five quiet minutes end it, and it is never `done`: whether coffee was made is not known.
Its `type`, `automatic`, `portafilter` or (since appliances 0.13.0) `portafilter_grinder`, says which sort it is; the sensor passes it on and a surface shows that picture. Nothing can read it from Home Assistant, so whoever enters the device asks.

## What a device draws

`rated` holds the least power at work and the most, in W, with their source; the sensor passes them on as `power_min` and `power_max`, on every kind. They are facts of that model, from its
maker, its plate or its own meter, and are left out while nobody knows them: a percentage of a guessed maximum would be a number nobody measured. A home may enter the usual number of such devices with `typical: true`: the sensor says so in `power_typical`,
and every share made of it is told as a rough one ("about", "~"). The limit above which a device works is separate:
`above`, else half of `min`, else a start by the kind, and on the sensor as `power_above`, so that it can be compared with the curve and then set. A surface shows the share of `max` beside the power,
at most 100 %, and none below 1 %.

## Energy

- A machine is called as on every other page. The Energy settings name only what is no machine.
- A machine with a power sensor and no counter is ranked in "Now", and in the other periods named among those without a counter. The settings take no device without a counter, so nothing can say
  whether another meter holds it: its use is not subtracted from the home's, and the row says that it is also counted in another one.
- A plug that the settings know by its counter and the machine by its power sensor is one device, where that device has exactly one of each.
- Under the list: "without a meter: …", the machines that are not ranked. Their use is in "Without a meter of its own".
- Two machines on one counter are one row that names both. A row whose counter in the settings differs from the machine's says so; the window opened from it
  shows the row's counter.
- The view on Ramka is called "Usage" (Zużycie, Verbrauch), so that "Devices" is one page.

## Ramka NG

- `no_data` rests and is never waited for: "State unknown" and no claim that it does not work. Ambient leaves it out. Its window says why it is empty.
- A kind this version does not know is shown by its name with a plain icon.
- `cooker`: pictures of an invented one, food that turns slowly while it runs. AI-generated, as the others.
- `oven`, `hob`, `kettle`, `coffee_machine`, `fridge`: the same. Their pictures show that they draw power, by CSS alone; no zone, heat or boiling is claimed, and "Not running" is no word about being safe to touch.
- `fridge` rests on every page, whether its compressor works or not, and is not in Ambient: every half hour it would take the place of what someone waits for.
- `floor_heating`, `water_heater`: what a thermostat switches many times a day, shown as a fridge is: `heating` or `idle` by power, no run and no end, not in Ambient. The picture of the tank is always full; no temperature is claimed. A `floor_heating` may name its thermostat, `climate`: its temperatures are shown, it is set from the device's window, and the state is `off` while the thermostat is off and nothing is drawn. Whether it is on and in reach is judged by the climate entity, not by the meter.
