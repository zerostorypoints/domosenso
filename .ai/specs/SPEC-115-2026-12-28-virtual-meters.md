# SPEC-115 A virtual meter for everything that is measured

Status: the design approved 2026-12-28 by the owner of the home it is tried in. **Stage 1 is built**, stages 2 and 3 are not; the trial comes before the merge.
Base: SPEC-103 (meters), SPEC-112 (one list of devices), SPEC-113 (shared meters and rooms). Stage 1: energy-meter 0.3.0, appliances 0.8.0, energy 0.9.0, ramka 0.71.0.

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

## Stage 2: supplies and cost (not built)

- A home names its `supplies` in the home inputs, each with what flows into it: grid, sun, battery, another supply. A device or shared meter names its supply; what is behind a
  meter has the meter's. Without any there is one for the whole home, with nothing to enter.
- The price of a supply is the average of what flows in, weighted by power. The grid costs the tariff of the moment, the sun nothing or what the home would be paid for it, the
  battery what its content cost, with its losses.
- The battery's account: what goes in adds its kWh and money; 1 kWh out removes `1 ÷ efficiency` kWh with their money, and costs that. Nothing is left over.
- Cost is a counter of money: each step of the energy × the average price since the last step. A price that was wrong can be put right from the hourly statistics.

## Stage 3: green energy (not built)

A counter of the kWh from the sun, directly or through the battery. "Green: yes, partly, no" is that divided by the energy.

## Limits

- A counter that begins at 0 may lose its first step in the room that adds it up, as a new meter does.
- What a source counted while Home Assistant was stopped is added at its first reading afterwards, in one step.
