# appliances: upgrade notes

## 0.13.0

Nothing to do; what a device by its `power` says may change. The starting values by kind now tell work from only being switched on, by curves of real devices:

- New: `power.start_energy`, in Wh. A run begins once one spell above the limit has brought so much: a large jump within seconds, a small one when it lasts. By default 3.5 for a coffee machine and 3 for an oven.
- New: `power.signal`, an entity whose `on` begins a run at once, where the power alone tells it too late (the pump of a coffee machine).
- New: the `type` `portafilter_grinder` of a coffee machine, an espresso machine whose grinder stands beside it on the same plug. Take `ramka` 0.85.0 with it: an older one shows the automatic machine.
- A coffee machine that keeps itself warm by short pulses no longer runs. It has ended after half a minute without (`end_after` 0.5, was 5).
- An oven and a cooker that were on for a moment end after a minute, without `done`; after a long use a pause may still last 10 minutes and 5 (`end_after`, both were 15).
- A cooker, an oven, a hob and a coffee machine have `on_above` by default (2, 5, 3 and 3 W): switched on they are `ready` with `powered` true, below it `off`. An automation that waits for their `ready` as "at rest" must also take `off`.
- Values of your own in `power` stay as they are; with your own `start_after` no `start_energy` is added, and with your own `end_after` an oven or a cooker keeps that wait after a short use too.

## 0.12.0

Nothing to do. New (SPEC-121): the kind `printer_3d`, a 3D printer that reports its state, with `print` for its progress, time left, layers, stage and job. Take `ramka` 0.84.0 with it: an older one has no name and no
picture for it. A printer under `status.printer` of `ramka` may stay; the overview then shows this one instead.

## 0.11.0

Nothing to do. New (SPEC-116): the kind `battery`, by a power whose sign tells whether it gives (above zero) or charges: `charging`, `discharging` or `idle` (Ramka shows them from 0.80.0), and how full it is (`readings.level`). Take `energy-meter` 0.6.0 and `energy` 0.14.0
with it: older ones add what it takes to the use of its room and of the home.

## 0.10.0

Nothing to do. New (SPEC-112): the kinds `floor_heating` and `water_heater`, by their power: `heating` or `idle`, without a run. A `floor_heating` may name its thermostat, `climate`: a screen
then shows the temperatures and sets it, and the state is `off` while the thermostat is off. Take `ramka` 0.77.0 and `energy` 0.13.1 with it: an older one has no name and no picture for them.

## 0.8.0

Nothing to do. New (SPEC-115): with `energy-meter` 0.3.0 a device's `readings.power` and `readings.energy` name its virtual meter instead of the plug. Whether a machine works is still
told by the plug itself.

## 0.7.0

Nothing to do. New (SPEC-117): a device of the home inputs may say which shared meter of `energy-meter` it is `behind`; every sensor passes it on as the attribute `behind`.

## 0.6.0

Nothing to do. New (SPEC-112):

- The home inputs may list the home's `devices`: each gets a sensor, also one that nothing tells the work of (state `no_data`). An entry of `appliances` with the
  same `id` then needs only what tells its state. The list decides the order. Take `energy` 0.6.0 and `ramka` 0.68.0 with it: an older Ramka shows such a device as out of reach, and one of a kind it does not know not at all.
- The kinds `cooker` (a cooking processor), `oven`, `hob`, `kettle` and `coffee_machine`, by their power, and `fridge`, by its power, its door or both.
- `rated` of a device: the least and the most power it draws, on its sensor as `power_min` and `power_max`. `type` of a coffee machine (`automatic`, `portafilter`) chooses its picture. `typical: true` marks numbers that are only usual for such a device (`power_typical`). `above` may be left out; `power_above` tells the limit in use.
- The attribute `runs`: whether the kind works in runs with an end.

## 0.5.0

Nothing to do. New: the kind `tv`, known by its `player`. Ramka shows and controls it from 0.63.0; an older one does not show it.
With the component `energy` in the same home take 0.5.3 or later, which knows it is no machine with a run.

## 0.4.0

Nothing to do. New: a machine's sensor has the attribute `door_entity`, the entity id of its `door` in the inputs, or null.
Pocket 0.5.0 reads it, so that an open washer is not reported as an open door of the home.

## 0.3.0

Nothing to do. New: the kind `air_conditioner`, known by its `climate` entity. Ramka shows and controls it from 0.59.0; an
older one does not show it. With the component `energy` in the same home take 0.4.1 or later, which knows it is no machine with a run.

## 0.2.0

Nothing to do. New and optional: a speaker may name `bass`, `treble` (numbers) and `loudness` (a switch), as the Sonos
integration has them; a surface can then set them. A machine's sensor has a new attribute `last_run`, which is null until the
next run ends.

## 0.1.0

First version.
