# energy-meter: upgrade notes

## 0.2.0

- New: the one-phase meter SDM120; the role `shared` for a meter that measures several devices; what each room draws and has used
  (`sensor.energy_meter_area_<area>_power`, `_energy`). The rooms come from `devices` in the home inputs: those with an `area` and a `meter`. Nothing to enter for plugs with one
  device each. The rooms' counters begin at 0 with this version.
- A sensor that is the `meter` of two devices now stops the render, as a room would count it twice. If one plug measures both, enter it as a meter with the role `shared` and
  name it in their `behind` instead.

## 0.1.0

First version.
