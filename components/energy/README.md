# energy

Which source feeds the home, what electricity costs, and whether now is a good moment to start a load.
It reads and advises. It never switches a device and never writes to an inverter.

Development: in one home since December 2026, not released yet. Specification: `.ai/specs/SPEC-100-2026-12-24-energy.md`.

## What it needs

One live power reading, of the grid or of the home. Panels, a battery and the counters of the day each add to it.

| reading | rule |
|---|---|
| battery | above zero gives, below zero charges; `battery_positive: charging` turns the home's sign round |
| grid | above zero buys, below zero sells; `grid_positive: selling` turns it round |
| solar missing while the sun is lower than 10° | 0, marked `calculated`: the inverter sleeps |
| home or grid absent | calculated from the others and marked `basis: calculated` |
| a reading missing | the entities built on it are `unavailable`, never 0 |

An inverter that also supplies the home and grid readings takes them along when it sleeps, and one under snow may stay
off all day; the advice then says "Not known right now". A separate meter for the grid avoids it.

The home's use is split by a rule, not measured: the sun first, then the battery, and the grid gives the rest.
What the grid sends into the battery and an inverter's own losses are not the home's use.

## Price and cost

The price now is `energy.price` of the home inputs: a tariff integration, a market price, or a number helper for a
tariff with one price. It holds everything that depends on use (energy, distribution, taxes) and **no fixed fees**;
so the cost is lower than the bill, and the cost card says "without fixed fees".

| input | gives | without it |
|---|---|---|
| `energy.price` and `price.currency` | the price now, the cost per hour, the advice | sources only: no cost, no advice |
| `price.ahead` | waiting for a cheaper hour | the price now is taken for the next 24 hours |
| `cost.bought`, `cost.sold` | the money of the day, week and month | those rows are left out |
| `forecast` | waiting for the sun, and the coming days on `energy-forecast-card` | the sun counts only now, no forecast to see |

By hand, once (Energy in the sidebar, ⋮ > Edit dashboard): give the grid's bought energy its price entity, and the sold
energy `sensor.energy_sell_value`. Home Assistant then makes the cost sensors; name them in `cost`. Do not add up
the cost a second time.

- A tariff with fixed zones and no integration: `examples/home-template/packages/home_tariff_zones.yaml` in the catalog is a
  package to copy; it makes the price and its list for `ahead`. `home_energy_day.yaml` beside it makes the counters of
  the day from a meter's lifetime counters. The skill `set-up-energy` walks through all of it.
- `price.ahead` and `forecast` read any entity that carries a list; the inputs name its fields. Steps of 15, 30 and
  60 minutes work. For the sun, Solcast carries a list and Open-Meteo Solar Forecast a map (`shape: map`, `unit: Wh`);
  Home Assistant's own Forecast.Solar carries neither.
- The money sensors count from the installation. They are `unavailable` until the first purchase after it, and the
  cost card says since when it counts until the first full week begins.
- The week begins on Monday.

### What a kWh costs at each place

`sensor.energy_supply_home_price` is the average price of what feeds the home now, weighted by power: the grid costs the tariff, the sun nothing or what you would be paid for it, the
battery what its content cost, its losses included. With `energy-meter` 0.4.0 each device's cost is counted by it.

Not every home is one place. Where phases differ, or some circuits hang behind a battery, name them in the home inputs, and at each device its `supply`:

```yaml
# domosenso/home.inputs.yaml
energy:
  price: sensor.electricity_price
  supplies:
    - {id: garage, name: Garage, fed_by: [{from: grid, power: {sum: [{entity: sensor.garage_line_power}]}}]}
    - id: house
      name: House
      fed_by:
        - {from: grid, power: {sum: [{entity: sensor.house_line_power}]}}
        - {from: solar, power: {sum: [{entity: sensor.inverter_pv_power}]}}
        - {from: battery, power: {sum: [{entity: sensor.inverter_battery_power}]}}
  battery: {charged_from: house, power: sensor.inverter_battery_power, level: sensor.inverter_battery_soc, capacity: 10, charged_total: sensor.inverter_charged, discharged_total: sensor.inverter_discharged}
```

- `from` may be another supply. A power below zero flows out and counts as nothing. Each phase is an entry of its own.
- `factor` turns a sign round (`-1`) or takes a part of a reading.
- `sensor.energy_supply_<id>_green` says how much of it comes from the sun, in percent, also through the battery; `sensor.energy_home_green` says it of the whole home.
- The battery's account begins with `start_price` for what is in it, else with the grid's price of that moment.
- Test it as a shared meter: switch 1 kW on behind the device's socket, and see which phase follows.

## The advice

Each load costs its energy at the price of its hours, less the sun left over. It says `wait` when the cheapest start
saves more than `worth_waiting` percent of what the load costs at the average price, `now` when a later start would
cost that much more, else `any`. A verdict stays for 15 minutes at least. No hour of the day is ruled out: only the
tariff, the battery and the sun count.

It is an approximation:

- `kwh` and `hours` of a load are typical values; replace them by measured ones.
- The energy is spread evenly over the hours.
- Sun that would have charged the battery counts as left over.
- It does not know that a load is already running, nor how much the evening will use.
- Above 30 % the battery helps now, at the average price of the next 24 hours; later starts do not count on it.
- With `net_metering` own sun is worth little more than the grid, so a cheap night may beat a sunny noon.

## Cards

| card | shows |
|---|---|
| `custom:energy-advice-card` | the verdict in large type; a tap turns it to the reasons and the coming prices |
| `custom:energy-cost-card` | today with the two weeks before as bars, this week, this month, cost per hour now, sold this week |
| `custom:energy-devices-card` | the devices with a meter of their own, largest first, now, today, this week and this month, or by room (`view: rooms`); `period: now`, `today`, `week` or `month` is the period it opens on |
| `custom:energy-device-card` | one device: its power now and over the day, kWh today, this week and this month, voltage and current; `stat` (energy meter) or `rate` (power sensor), or both, `voltage`, `current`, `max` (its full power in W: the card then says how much of it is drawn), `typical: true` (that `max` is only usual for such a device: it says "about") |
| `custom:energy-flow-card` | `hours: 24` or `168`, `parts` of `chart`, `today`, `now`, `battery` |
| `custom:energy-now-card` | a picture of what flows where now; the tariff's price, the day's cost and the last 24 hours by source; one sentence about the appliances and each with a mark of its state (wait, may start, runs, done); `parts` of `flow`, `today`, `loads` |
| `custom:energy-forecast-card` | what the sun should give and what it gave beside its forecast: days by hour, weeks and months by day |
| `custom:energy-meters-card` | the grid's meter and the green one side by side, which feeds the home, the day by source, the last 24 hours |

They need no Ramka. Ramka NG opens its page Energy on `energy-now-card` with `energy: true`; a tap leads to the
details, and Ambient's rotation takes the picture as its page `energy`. The advice and the sources lead its
Status page. The charts read the history of the home's own sensors for the time before the installation.

Cheap and dear come from `price.cheap_below` (and `dear_from`), in currency per kWh, for a tariff with fixed zones.
Without them the price now is compared with the coming ones. With `measured_by: inverter` the cards say that the costs
are an estimate: an inverter reads what passes through it, not what the electricity meter counts.

## The solar forecast

`energy-forecast-card` draws `sensor.energy_solar_forecast`, which joins the days the input `forecast` names into one list in kWh:

```yaml
forecast:
  entity: sensor.home_energy_production_today
  tomorrow: sensor.home_energy_production_tomorrow
  later: [sensor.home_energy_production_d2, sensor.home_energy_production_d3, sensor.home_energy_production_d4, sensor.home_energy_production_d5]
  peak_power: 6400          # W, all panels together
  weather: sensor.hourly_forecast   # the sky of each day
  provider: Open-Meteo      # shown under the card with the time of the forecast
  attribute: wh_period
  shape: map
  unit: Wh
```

- That is Open-Meteo Solar Forecast; if its entities of the later days are disabled, enable them in Home Assistant.
- It begins with today while sun is left, else with tomorrow. With `today.solar` it says what was made beside today's forecast.
- It shows the forecast as it comes and corrects nothing. One that is always too high has the wrong peak power, direction or shade in its integration.
- With `peak_power` the colour of an hour says what share of it the sun gives: five shades of the sun's yellow, from under 10 % to 75 % and more,
  the same in winter and summer. A bar of full height is all the panels can give, with an axis in kW, and a day's bar is its best hour on
  the same scale. Without it the best hour shown is the full height and all are of one colour.
- `weather` is a sensor whose attribute `hourly` holds Open-Meteo's `time`, `weather_code` and `cloud_cover` ([the one Ramka's weather uses](../ramka/README.md#hourly-forecast-source),
  with `cloud_cover` added to its request). The card then shows the sky of each day and hour and how much of it the clouds cover in the hours the panels work, the main reason for a weak day.
  Shade and snow on the panels it cannot know.
- Day, Week and Month over the tiles choose what a tile is; the tiles scroll back up to 400 days. An outline is the forecast, the fill what was made, and
  a tapped bar says both. This needs `today.solar`, and the recorder must keep `sensor.energy_solar_today` and `sensor.energy_solar_forecast_so_far`.
- Compared is with the forecast as it stood when the day began. It is kept from the day after the update to 0.7.0 on; a day without it shows only what was made and is left out of the difference.
- Days are the viewer's, those of the statistics Home Assistant's: seen from another time zone, a day gone by can carry its neighbour's date.
- The advice reads today and tomorrow only.

## Devices that use the most

`energy-devices-card` lists the devices of Home Assistant's own Energy settings: open Energy in the sidebar, ⋮ > Edit dashboard,
Individual electrical devices; each with its energy meter and, for the view "now", its power sensor. A device entered there is on the
list within five minutes, without a render or a restart. The card makes no entity.

- Day, week (from Monday) and month run up to now, in Home Assistant's time zone, from its long-term statistics. A meter that
  began later says since when, one that stopped until when; nothing is scaled up.
- Only what is known in the period is listed: a device without a meter, with a silent one or without data is not there (since 0.8.0). Per cent are parts of the home's
  use: now `sensor.energy_home_power`, for a period the grid, solar and battery counters of the same settings, so enter those too.
- If one of the home's own counters began or stopped within the period, there are no percentages. A solar counter may sleep at night.
- An external statistic has hourly values only, so its device is up to an hour or more behind.
- Devices more than 5 % above the home mean that the home's total misses something: the list then says so and gives no percentages.
- A device behind another one's meter is entered there with its upstream device, and is then not counted twice, only for the time the other meter counted.
- A machine of the component `appliances` with an energy meter (`readings.energy`) is on the list by itself. If the settings have the same
  meter, or the same power sensor, it is one row under the machine's own name (since 0.6.0); a row says when both name different counters, or when two machines share one. One behind another listed meter must be entered in the settings, with that meter as its upstream
  device: only there is said what lies behind what.
- A machine with only a power sensor is ranked in "now".
- A tap on a device opens its window in Ramka NG, elsewhere the details of its sensor. The card sends `domosenso-device`, an event that
  bubbles, with `{machine, stat, rate, name}`; who opens something of its own calls `preventDefault()`.

**By room** (since 0.8.0): once `energy-meter` gives a room's sum (`sensor.energy_meter_area_<area>_*`), a switch shows the rooms, each with its own number, the meters its
devices share with what is behind them, what is left of such a meter, and its other devices; "—" is not measured. The room's number is that entity's and is not worked out
again, so after a corrected description the rows may add up to something else until the period ends. Last comes what belongs to no room: the home less the rooms.
A room whose counter began within the period says since when, and its rows count from then. A meter that several devices share is no device and never in the list of devices.
A tap on a room or on such a meter folds what is in it, and the next one brings it back; what is folded is kept in the browser of that device. All are open at first.

## Two meters

Some homes have a second electricity meter between the home and its own sources. `meters` names it, the green one;
the grid's is `power.grid`, which must then be the meter's own reading of all phases, not the inverter's.

```yaml
meters:
  green: {power: sensor.solar_meter_power, power_positive: giving, given_total: sensor.solar_meter_export, taken_total: sensor.solar_meter_import}
  grid: {bought_total: sensor.grid_meter_import, sold_total: sensor.grid_meter_export, phases: [sensor.grid_l1, sensor.grid_l2, sensor.grid_l3]}
```

- A meter's other readings go into its tile when named: by phase, as lists, `phases` (power), `voltages`, `currents`,
  `apparent`, `reactive`, `factors`; for all phases `apparent_total`, `reactive_total`, `factor_total`, `frequency`,
  `demand_max` (the greatest mean power since the meter's reset; its sign is the power's), `neutral_max`,
  `reactive_in_total`, `reactive_out_total`.
- Green is all the sources give, the battery included, whatever charged it. What the grid sends into the battery
  is not the home's use and is shown apart.
- The home's green energy is what the green meter gives less what is sold; its grid energy is what is bought less
  what the sources take.
- The battery's part is at most what `power.battery` reads. The rest is sun, also from an inverter nobody reads.
- Loads on an inverter's backup output lie behind the green meter and are in neither part.

## Appliances that run

With the component `appliances` in the home leave this input out: its machines are here by themselves, with their phase, pause,
delayed start and door. Each `id` of `advice.loads` must then be the `id` of the machine in `appliances`; with another one a machine that
runs is still advised to start. The input is for a home without it, or for something that is no machine there.

`appliances` names what draws much: an entity whose state says that it runs, or a smart plug's power above a limit.
The now card says one thing about them, the first that applies: wait and until when, what runs, what is done, or
that electricity is cheap or the home's own. The others stand small below it. An `id` of `advice.loads` is the
same appliance; any other is shown only while it runs and for an hour after. `stopped` are the states a run
stopped by hand ends in: they are not "done".

`phase` and `ends` name an entity with the phase of the run and one with the time it ends; the card shows them while
the appliance runs. Some clouds report only that it runs. With `refresh: true` Home Assistant then asks the `ends`
entity every five minutes while the appliance runs, and never while it rests.

```yaml
appliances:
  - {id: washer, entity: sensor.washer_state, running: [running], stopped: [idle], phase: sensor.washer_phase, ends: sensor.washer_end, refresh: true}
  - {id: oven, label: Oven, entity: sensor.oven_plug_power, above: 50}
```

## The history from before

The new sensors begin on the day of the installation. Once each has its first hourly statistic (after the next full
hour), give them the history of the readings they replace:

```sh
domosenso history <target> --plan
domosenso history <target> --apply
```

It copies the hourly long-term statistics from before each new sensor's first hour, and changes no hour it has. A
price kept in another unit than the new sensor's is left out and named. There is no undo but a backup. The cost of the past is worked out from the bought energy and the prices of then:
`--cost sensor.energy_cost_today=<the counter of bought kWh> --prices prices.json`, a list of `{start, price}`.

"Since" on Ramka is the time the main source last changed in Home Assistant, so a restart begins it again.
