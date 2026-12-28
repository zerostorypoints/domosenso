# SPEC-117 A meter for several devices, and what a room uses

Status: approved 2026-12-28 by the owner of the home it is tried in; the trial there comes before the merge.
Base: SPEC-103 (meters), SPEC-104 (the largest consumers), SPEC-112 (one list of devices); planned as energy-meter 0.2.0, appliances 0.7.0, energy 0.7.0,
ramka 0.69.0. It reverses "no sums" of SPEC-103, and of SPEC-104 the row of what has no meter of its own.

## Intent

One meter often measures several devices: a line in the distribution board, or a plug with a power strip. A home wants to know what a room uses also where its
devices have no meter each. Most homes have only plugs, one device each: they enter nothing new.

What must not happen: a use counted twice; a sum that falls because a description was corrected; "0 W" where nobody measures; empty groups in a home with
only plugs; a trace of the wiring on a page about devices.

## Approaches

| approach | trade-off |
|---|---|
| **Shared meters in `energy-meter`; a device of the home inputs names the one it is `behind` (chosen)** | devices without a meter have their place; one description for every page; four components change |
| Only "included in" of Home Assistant's Energy settings | least work; a device without a counter cannot be entered, and there are no rooms |
| The shared meter as one more device | fewer changes; sockets would stand among machines as something that works |

## The model

1. A device has a meter of its own, is behind a shared one, both, or neither.
2. A shared meter may be behind another. Of two meters one is behind the other or they have nothing in common. What is behind what is entered, never guessed.
3. A sum takes from each branch the meter nearest the supply.
4. A shared meter says nothing about one device. What it counts beyond the measured ones behind it is a difference of measurements, never below 0.

A device in another room than its shared meter counts in its own room and is taken off the meter's. One without an `area` is in the room of the meter around it.
A meter without an `area` is one over several rooms: what is measured behind it counts in its own rooms, the rest in none.

Rendering refuses an unknown `behind`, a circle, `behind` a meter of another role, and one sensor as the meter of two (also under `energy-meter`'s own name for it).
A meter with the role `device` is in no room by itself: what it measures is a device of the list, whose `meter` may name its sensors.

## The entities

`energy-meter` makes them; no surface works a sum out again. For each area with something measured:

- `sensor.energy_meter_area_<area>_power`: when a shared meter is silent, those measured behind it stand in and `complete` is false. A shared meter with a silent device of
  another room behind it is taken for silent too, as it holds an unknown amount of that room. A silent plug whose shared meter of the same room counts changes nothing.
  Unavailable when nothing is known.
- `sensor.energy_meter_area_<area>_energy`: a counter that starts at 0 and only adds. A new meter, a corrected description, a reset, a moment at 0 or a restart adds nothing
  by itself. A silent meter's use is added when it is back; those behind it do not stand in, or it would count twice. What a device of another room reports late makes the
  room wait instead of fall. It is never unavailable: its memory is in its attribute `memory`, in kWh whatever unit a person
  chose. The first reading of a source that is 0 is not believed: it may be the moment before the real one, so a plug that begins at 0 loses its first step.
- `unmeasured`: the devices of the room that no meter measures.

A shared meter's `online` sensor says its label, area, what it is behind, its sensors and their sources; the surfaces build the tree from it and from `behind` of
`sensor.appliances_<id>`. `binary_sensor.energy_meter_<id>_mismatch` is on for a day when those behind a meter draw over 5 % and 50 W more than it for two
minutes. The opposite mistake cannot be seen; it is tested by hand.

## Surfaces

- **Energy, devices:** those whose use is known in the period; no shared meter, no row for what is not measured.
- **Energy, rooms:** each room's own entity, its shared meters with what is behind them, "other", its other devices; a room without a reading has the same rows, with "—"; a tap on a room or a meter folds what is in it, kept per device; last what
  belongs to no room. There only when a room has a sum.
- **Appliances page:** a tile is a device, with its own watts or "—". The room's sum stands beside its name, "at least" when it is not complete, "—" when it is not known while another room's is; a tap leads to the rooms on Energy.
