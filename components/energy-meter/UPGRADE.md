# energy-meter: upgrade notes

## 0.6.0

Nothing to do. New (SPEC-116): a device of the kind `battery` has its virtual meter and is in no room, cost or green energy, since what it takes is counted when it gives it back.
It cannot be behind a shared meter.

## 0.5.0

Nothing changes by itself. New (SPEC-115), when you turn it on: how much of what each device, shared meter and room used came from the sun.

- `green: true` in this component's inputs. It needs `energy` 0.13.0 and the sun among what feeds the home (`energy.supplies`, or the home's own solar power), and `energy.price`. `cost` itself is not needed.
- `sensor.energy_meter_<what>_energy_green` begins at 0 now. Each `_power` has a `_power_green`, which is not recorded.
- The costs go on as they are.

## 0.4.0

Nothing changes by itself. New (SPEC-115), when you turn it on: what each device, shared meter and room costs.

- `cost: {currency: <that of energy's price.currency>}` in this component's inputs. It needs `energy` 0.11.0 and `energy.price` in the home inputs.
- A home whose sources all feed one place enters nothing more. With several places (phases with panels and without, circuits behind a battery) name them under
  `energy.supplies` in the home inputs, and at each device or shared meter its `supply`.
- `sensor.energy_meter_device_<id>_cost`, `_<shared id>_cost` and `_area_<area>_cost` begin at 0 now; there is no cost of the time before. Each `_power` has a `_cost_rate`.
- A price that was wrong: put the inputs right, make a backup, then `domosenso recost <target> --from <day> --to <day> --plan`, and `--apply`.

## 0.3.0

- New (SPEC-115): each device of the home inputs with a `meter` has a power and a counter of its own, `sensor.energy_meter_device_<id>_power` and `_energy`. They stay when the plug is
  replaced: give the new plug an entity id of its own, change the device's `meter`, render, and the counter goes on. Read those in your own cards and automations, not the plug.
- The energy of a meter with the role `shared` counts for itself from now on: its state begins at 0 once, and Home Assistant's statistics go on. It is no longer unavailable while the
  meter is silent; `complete` says so.
- After the update: (1) once the next full hour is over, `domosenso history <target> --plan`, then `--apply`, gives the new counters the past of the plugs. Do it before a plug is ever replaced: the past of a later one is not that device's; (2) in Home Assistant's
  Energy settings replace each plug by its device's virtual meter. Until then the cards of `energy` 0.9.0 know both as one device. Take `appliances` 0.8.0, `energy` 0.9.0 and `ramka` 0.71.0
  with it.
- Going back to 0.2.0 makes a shared meter's energy jump from its own count to the meter's reading, and Home Assistant's statistics take that for use.
- A meter with the id `device_<id>` of such a device stops the render: the name is taken.

## 0.2.0

- New: the one-phase meter SDM120; the role `shared` for a meter that measures several devices; what each room draws and has used
  (`sensor.energy_meter_area_<area>_power`, `_energy`). The rooms come from `devices` in the home inputs: those with an `area` and a `meter`. Nothing to enter for plugs with one
  device each. The rooms' counters begin at 0 with this version.
- A sensor that is the `meter` of two devices now stops the render, as a room would count it twice. If one plug measures both, enter it as a meter with the role `shared` and
  name it in their `behind` instead.

## 0.1.0

First version.
