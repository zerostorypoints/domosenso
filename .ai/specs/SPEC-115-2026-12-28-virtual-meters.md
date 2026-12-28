# SPEC-115 A virtual meter for everything that is measured

Status: the design approved 2026-12-28 by the owner of the home it is tried in. **All three stages are built**; the trial comes before the merge.
Base: SPEC-103 (meters), SPEC-112 (one list of devices), SPEC-117 (shared meters and rooms). Stage 1: energy-meter 0.3.0, appliances 0.8.0, energy 0.9.0, ramka 0.71.0. Stage 2: energy-meter 0.4.0, energy 0.11.0, ramka 0.72.0. Stage 3: energy-meter 0.5.0, energy 0.13.0, ramka 0.76.0.

## Intent

A home wants to know of each device what it uses, what that costs and how much of it came from the sun, now and over any period, whatever measures it: a plug, a meter in
the distribution board, the machine itself. New questions will follow. So each measured thing gets one family of entities, made the same way, and everything else reads that.

What must not happen: a history that ends when a plug is replaced; a use counted twice; a number that is guessed and not marked; a screen that knows how a number came about.

## Approaches

| approach | trade-off |
|---|---|
| more attributes on the device's sensor | least work; attributes have no long-term statistics, so no week and no month |
| **a family of entities per measured thing, made by the templates (chosen)** | statistics and one shape for all; several entities each |
| an integration in Python | real devices in Home Assistant, easier arithmetic; installed and maintained separately. The ids can stay if it ever comes |

## The model

```
supply  (where the electricity comes from)     price of 1 kWh, green share       stage 2, 3
virtual meter  (device | shared meter | room)  power, energy, cost, green energy
source  (plug, meter, the machine's own counter), replaceable
```

One rule for new aspects: what adds up is a counter of the family; everything else is worked out from counters.

## Stage 1: power and energy

- Each device of the home inputs with a `meter` has `sensor.energy_meter_device_<id>_power` and `_energy`, those that its `meter` gives. No meter, no entity.
- The energy is a counter of its own: it adds the steps of its source, goes on when another source takes its place, and ignores falls and glitches as the rooms' counters do.
  It is never unavailable; while the source is silent, `complete` is false. `source` names what is read, `since` the first pass.
- The energy of a meter with the role `shared` is such a counter too. The grid's and the sources' meters stay passed on, as a bill is compared with them.
- A room reads virtual meters only.
- `appliances` names the virtual meter in `readings` where it exists, else the source. What decides whether a machine works reads the source. Voltage and current are no part of the
  family: they do not add up.
- Home Assistant's Energy settings may name the source or the virtual meter; the cards know both as one device by `source`.
- `domosenso history` gives a virtual meter its source's past: it goes by `source`.

## Stage 2: supplies and cost

- A home names its `supplies` in the home inputs, each with what flows into it: grid, sun, battery, another supply. A device or shared meter names its supply; what is behind a
  meter has the meter's. Without any there is one for the whole home, with nothing to enter. Two may feed each other, one way at a time; three or more in a ring are refused.
- The price of a supply is the average of what flows in, weighted by power. The grid costs the tariff of the moment, the sun nothing or what the home would be paid for it, the
  battery what its content cost, with its losses.
- The battery's account: what goes in adds its kWh and money; 1 kWh out removes `1 ÷ efficiency` kWh with their money, and costs that. Nothing is left over.
- Cost is a counter of money: each step of the energy × the average price since the last step. A price that was wrong can be put right from the hourly statistics
  (`domosenso recost`).
- `energy` works the prices out (`sensor.energy_supply_<id>_price`, with the parts of its sources in `mix`; `sensor.energy_battery_content_price`), every minute and when the tariff
  changes. `energy-meter` counts: `_cost` beside each `_energy` and `_cost_rate` beside each `_power`, of devices, shared meters and rooms. Its input `cost` turns that on.
- A step without a price is not guessed: its kWh stand in `unpriced`. While they are more than 1 % of those with a price, `complete` is false and the screens write "~".
- While the price is unknown, a battery that charges keeps the average of its content. Its efficiency comes from its own counters, or is taken as 85 % and marked `assumed`.
- `_cost_rate` is not recorded: it is the power times the price, and both are.
- On the screens the cost takes the place of the percentages, which the bars show. A home without costs looks as before. The whole home's rate is that of the bought power; what the
  battery's content cost is not in it.

## Stage 3: green energy

- Green is the sun, directly or through the battery in the part the sun had charged. What the grid sells as green is not in it.
- `energy` works out the share of each supply beside its price, from the same powers: `sensor.energy_supply_<id>_green`, and `sensor.energy_home_green` for the whole home: the mean of its supplies by what is
  used at each, without what it hands on, sells or puts into the battery. They are there
  wherever the sun feeds a supply; at night the share is 0, not unknown. The battery's account keeps how many of its kWh came from the sun: they go in and out in the proportion of its content.
- `energy-meter` counts, with its input `green: true`: `_energy_green` beside each `_energy` and `_power_green` beside each `_power`, of devices, shared meters and rooms. The counting is that of
  the cost, with the share in place of the price. It needs no currency, but `energy.price` in the home inputs: without a price `energy` works out no supply. The ending is `_energy_green`, as the cards and `recost` know a meter by `_energy`.
- A share that nobody knew is not guessed: the kWh stand in `unknown`, belong to neither sun nor grid, and the screens show them grey. Never more green than energy.
- An account from before this stage goes on with its price and money; its content counts as from the grid, marked `green_assumed`, until as much was taken out as was in it.
- `recost` works the green kWh out again together with the money, not with a list of `--prices`.
- On the screens the bar of the use has two colours, and a legend says which is which; a device's window says "60 % from the sun"; the page Appliances has a small sun beside the cost: full from
  95 %, empty to 5 %, half between, none while it is unknown. No new column. A home that does not turn it on looks as before.

## Limits

- A price is up to a minute old, and one inside an hour is a mean when a day is worked out again: that may differ a little from what was counted live.
- How far a phase is fed by the sun or by the battery is told by power at one moment, not measured.
- A counter of kWh that begins at 0 may lose its first step in the room that adds it up, as a new meter does. A cost does not. A cost may also fall, where the price is below nothing, and the room falls with it.
- What a source counted while Home Assistant was stopped is added at its first reading afterwards, in one step.
- Inside a day, week or month, kWh whose share nobody knew are shown as from the grid: `unknown` is a total since the first start and says only that there are some.
