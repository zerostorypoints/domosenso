# energy-meter: upgrade notes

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
