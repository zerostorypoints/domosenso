# energy: upgrade notes

## 0.15.0

Nothing to do. With `tariffs` there is `sensor.energy_bought_by_zone_today`: what was bought since midnight in each zone of the present tariff. On the day of the
update, or of a change of tariff, its zones count from then. `custom:energy-meters-card` also says what the panels made today, beside the part of it that the green meter gave.

## 0.14.3

`custom:energy-forecast-card` draws its bars again where the cards have no colour of their own, as in Ramka's look Editorial: there the bars, the lines under the days
and the outlines of the forecast were missing.

A 3D printer of `appliances` (0.12.0) has its name among the devices.

## 0.14.1

Nothing to do. New is `custom:energy-tariff-card` with the input `tariffs` (SPEC-116): whether the home's electricity tariff pays, for a day, a week, a month and twelve months. It says
what the time costs in every tariff and by how much that differs, how much may be bought in dear hours before a tariff of one price costs less, and which three devices used most in
them. Without the input nothing appears. The prices are the home's own: add a row to `rates` whenever they change. The skill `set-up-energy` finds them from the home's location.

With a battery there is `sensor.energy_battery_charge_power` (W, never below 0): the `meter.power` of a battery entered as a device of the home, with the counter of what it was charged as `meter.energy`.
`energy-devices-card` ranks it and adds it to nothing.

## 0.13.1

Nothing to do. New (SPEC-112): the names of the kinds `floor_heating` and `water_heater` of `appliances` 0.10.0.

## 0.13.0

Nothing to do. New (SPEC-115), in a home with panels: how much of the electricity comes from the sun.

- `sensor.energy_supply_<id>_green` beside each price, `sensor.energy_home_green`, and `green` at `sensor.energy_battery_content_price`. What the battery holds at the update counts as from
  the grid until that much was taken out (`green_assumed`).
- Where `energy-meter` 0.5.0 counts it, the bars of both device cards have two colours. A device's window takes `run.green` with `run.kwh`.

## 0.11.0

Nothing to do. New (SPEC-115), in a home with a price: what a kWh costs where a device hangs.

- `sensor.energy_supply_home_price`, or one for each of `energy.supplies` in the home inputs, and with a battery `sensor.energy_battery_content_price`.
- Where `energy-meter` 0.4.0 counts costs, `custom:energy-devices-card` shows them in place of the percentages, and `custom:energy-device-card` beside the power and under each kWh.
  The latter takes `run.cost` with `run.kwh`.
- 0.10.0 was not released.

## 0.9.0

Nothing to do. `custom:energy-devices-card` (SPEC-115): a plug in Home Assistant's Energy settings and the virtual meter of `energy-meter` 0.3.0 that reads it are one device.

## 0.8.0

Nothing to do. `custom:energy-devices-card` (SPEC-117):

- The list holds only devices whose use is known in the period. Gone are the rows "no connection", "no power reading" and "no data yet", the names of what has no meter, and
  the row "Without a meter of its own".
- With rooms from `energy-meter` 0.2.0 and `behind` from `appliances` 0.7.0 it has a second view, `view: rooms`, whose rooms and
  meters fold at a tap. With older ones it stays a list of devices.

## 0.7.0

Nothing to do. A home with `forecast` (SPEC-114):

- `custom:energy-forecast-card` goes back in time, by day, week and month, and shows what was made beside what was forecast.
- The new `sensor.energy_solar_forecast_so_far` keeps each day's first forecast in Home Assistant's statistics. The comparison of whole days begins
  the day after the update; older days show what was made alone. Do not keep it out of the recorder.
- A magnifier draws a dark day over the full height, and a tap on "made" or "forecast" opens Home Assistant's chart of it.

## 0.6.0

Nothing to do. The list of devices names every machine of `appliances` (SPEC-112):

- A machine without a meter is named under the list; one with only a power sensor is ranked in "Now", and its use stays in the row that holds it as well.
- A plug that the settings know by its counter and `appliances` by its power sensor is one device, if it has one of each. If it has more, name the counter
  as the machine's `readings.energy`; else the machine is listed as without a meter.
- A machine is called as in `appliances`, no longer as in Home Assistant's Energy settings. To keep that name, write it as the machine's `label`.
- `custom:energy-device-card` takes `max`, the device's full power in W, and then says how much of it is drawn now; with `typical: true` it says about.
- A row says when the settings and the machine name different counters, or when two machines share one.

## 0.5.4

Nothing to do. On a phone the words in the picture of `custom:energy-now-card` are larger.

## 0.5.3

Nothing to do. 0.5.2 was not released. A TV of `appliances` 0.5.0 is listed by its name and is not taken for a machine with a run.

## 0.5.1

Nothing to do. The chart of the last 24 hours in `custom:energy-meters-card` keeps to the height of its card, so the hours under its bars stay in sight.

## 0.5.0

Nothing to do. A home with `forecast` gets `sensor.energy_solar_forecast` and can show the new `custom:energy-forecast-card`; Ramka NG shows it from 0.60.0.
For more days than today and tomorrow name their entities, in order, in `forecast.later`; with `forecast.peak_power` (W, all panels) the card shows how much of their power the sun gives, with `forecast.weather` each day's sky and its clouds, with `forecast.provider` the source.
`forecast.weather` may be the sensor Ramka's weather reads; add `cloud_cover` to its request, or the sky is judged from the weather codes and no percentage is shown.
On a wide screen `custom:energy-now-card` gives the appliances more room and the chart under the price less.
On a phone it keeps its scroll position when a new reading comes.

## 0.4.1

Nothing to do. An air conditioner of `appliances` 0.3.0 is listed by its name and is not taken for a machine with a run.

## 0.4.0

With the component `appliances` 0.1.0 or later in the same home, every device is entered once. Look at the first two points before you update:

- A machine of `appliances` with `readings.energy` is in the list of the devices by itself; it needs no entry in the Energy settings.
  One that is in both is one row, with the name of the settings.
  **A machine behind a meter that is in the settings already**, such as a dishwasher on a metered kitchen circuit, must be entered there too,
  with that meter as its upstream device. Otherwise it is counted twice, and the use without a meter of its own is too low.
- The picture of the now and the advice take what runs, is paused, waits or can be emptied from `appliances`. Then the
  input `appliances` here can go. **First give each entry of `advice.loads` the `id` its machine has in `appliances`**: they are matched by nothing
  else, and with another id a machine that runs is still advised to start. Without `advice.loads` in your inputs the ids are `dishwasher` and `washer`:
  write the list out if your machines are called otherwise. Then remove the entries that are machines there, and the input when none is left. If its entries had `refresh: true`, set `refresh: true` at the machine in the inputs of
  `appliances` instead; the automation is then `automation.appliances_refresh`. A home without `appliances` changes nothing.

New: `custom:energy-device-card`, all that one device tells about electricity. A tap on a device in a card sends the event
`domosenso-device`; where nobody takes it, the tap does what it did before.

## 0.3.0

Nothing to do. New: `custom:energy-devices-card`, the devices that use the most electricity
([README](README.md#devices-that-use-the-most)). It lists what Home Assistant's Energy settings name under Individual
devices; Ramka NG 0.56.0 shows it as *Devices* on its Energy page with `energy_devices: true`.

## 0.2.0

Optional: a second electricity meter between the home and its own sources. Name it under `meters`
([README](README.md#two-meters)) and render; Ramka NG 0.56.0 then has *Sources* on its Energy page. Without the input
nothing changes. The day's counters of the new meter start with the installation, so they are whole from the next
midnight on.

## 0.1.0

First version.
