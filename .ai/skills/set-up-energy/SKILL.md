---
name: set-up-energy
description: Use when a home wants to see its electricity on the Ramka or a dashboard - solar panels, battery, inverter, grid meter, tariff and cost, the wiring diagram, the devices that use the most, or the washer, dryer and dishwasher - and its inverter, meters and wiring have to be mapped to the components energy, energy-meter, installation-diagram and appliances.
---

# set-up-energy

The energy views of one home, from its own inverter, meters and wiring. No two homes are wired alike: **another home's
inputs are never a starting point**, nor are the demo home's values. Work from the home repository; the rules of `onboard-home` and
`add-component` hold (reads are free, each write to production needs a typed yes, nothing of the household goes into
the catalog). Talk to the owner in their language.

Nothing here writes to an inverter or a meter. Anything inside a distribution board, a meter or a current transformer
is an electrician's work: say so, and never guide the owner through it.

## 1. Which views this home can have

| view | needs | components |
|---|---|---|
| Energy: now, 24 hours, 7 days, advice | one live power reading, of the grid or the whole home; panels, battery and price each add to it | `energy` 0.1.0, Ramka `energy: true` (0.54.0) |
| *Sources* | a second electricity meter between the home and its own sources; the grid's must be a meter of all phases | `energy` 0.3.0 with `meters` |
| *Forecast* | panels and an integration with an hourly solar forecast, such as Open-Meteo Solar Forecast or Solcast | `energy` 0.5.0 with `forecast` (Ramka 0.60.0) |
| *Tariff* | a meter Home Assistant reads of all energy bought, on all phases, as a lifetime counter (kWh), and the tariff's documents; no panels needed | `energy` 0.14.1 with `tariffs` (Ramka 0.80.0) |
| *Installation* | an owner who knows the wiring, and a reading for each flow that is to be shown | `installation-diagram` 0.1.0, Ramka `installation_diagram: true` |
| *Devices* | devices with an energy meter of their own | `energy` 0.3.0, Ramka `energy_devices: true` |
| page Appliances | a machine's integration with an entity for its state, or a metering plug rated for its full load | `appliances` 0.1.0, Ramka `appliances: true` (0.55.0) |

*Sources*, *Installation* and *Devices* need Ramka 0.56.0. Read each component's `README.md` at the tag you install
(`git -C <catalog> tag -l '<id>/*'`); a version without a tag is not released: say so instead of rendering a branch.

Say which views fit and what the others would need. Offer the first one alone as a complete result; add the rest later.

**The surface.** Ramka NG needs a tablet with the Companion app: `tablet_device` is a real device that receives screen
commands, so never name somebody's phone to satisfy it.

- *A tablet without a radar*: copy `<catalog>/examples/home-template/packages/home_ramka_no_radar.yaml`.
- *No tablet*: use the cards on an ordinary Home Assistant dashboard. `custom:energy-now-card`, `energy-advice-card`,
  `energy-cost-card`, `energy-flow-card`, `energy-meters-card`, `energy-devices-card`, `energy-forecast-card`,
  `energy-tariff-card` and `installation-diagram-card`
  need no Ramka. The page Appliances does.

## 2. Ask

One question at a time, and only what Home Assistant does not answer:

1. Inverter: make and model, how many, one phase or three? Panels: on which inverter? Battery?
2. Which electricity meters can Home Assistant read, and what lies behind each? Is there a current transformer, and where?
3. What stays on in an outage?
4. The tariff: one price, fixed zones or hourly prices? Is energy sold, and at what price or by net metering?
   For the view *Tariff* ask where the home is and go on with section 5.
5. For *Installation*: a sketch or photo of one, from the grid to the circuits.

## 3. Find the readings

Inverters reach Home Assistant through their maker's integration or a HACS one; `domosenso discover ... --domain
<domain>` checks a name before you propose it. The owner installs it. A meter with Modbus and no integration: `energy-meter`.

List the candidate `power` (W, kW) and `energy` (kWh) sensors from `GET /api/states`, then settle each with the owner:

- **What it measures.** An inverter's "grid" or "load" often covers one phase, its own port or its backup output, not
  the home. Compare it with the electricity meter's display at the same moment. If the inverter is all there is, set
  `measured_by: inverter`.
- **The sign.** Never infer it from the name. Read the value while the direction is known: grid at night with the battery
  idle is buying; battery on a sunny noon below 100 % is most likely charging, so check that its percentage rises. Set
  `grid_positive` and `battery_positive`. Signs must be right before the first deploy: the sensors keep a history.
- **At night.** Some inverters go offline. Look at the history of one night before you rely on a reading of the home or grid.
- **The balance.** At three moments (night, sun, a large load): grid + sun + battery ≈ home, in the component's signs. A
  gap larger than the inverter's losses is a wrong sign, a missing phase or something behind another meter. Find it; do
  not hide it with a factor.

## 4. Price and the day's counters

- One price: a number helper with the unit `<currency>/kWh`. It holds all that depends on use and no fixed fees.
- Fixed zones, cheap nights or weekends: `<catalog>/examples/home-template/packages/home_tariff_zones.yaml`. Its values are
  invented. Take prices, hours and holidays from the owner's contract and name the source in the file.
- Hourly prices: the integration's entity in `price.ahead`, with the names of its fields.
- Only lifetime counters, or an inverter that sees one phase: `home_energy_day.yaml` beside it.

Copied files go to `packages/home_*.yaml`, listed under `local:` in `domosenso.yaml`, and are the home's own from then on.

## 5. The tariff: does it pay

The view compares what the home bought, hour by hour, in its own tariff and in the others it may have. You find the numbers; the owner
confirms them. **A number you did not read in a document in force on the days it is for stays out and is named as missing**: never from memory, from
another operator or from the examples.

1. **Ask where the home is**: the town or postcode, the street only if the town has more than one network operator. Search with the town
   alone, never with an address or a name. Say which operator you found and by what.
2. **Fetch the tariffs yourself**, from the operator's and the seller's own sites, for the time Home Assistant has readings of the
   meter (at most 400 days), and for the coming year if it is published. The network
   operator's tariff (or its extract) has the groups, zones and hours, days off, the network's fees, the fixed fees by phases and how the
   meter keeps time; the seller's price list has the energy. A list that others keep, a comparison site or an integration is a second look only: where
   they differ, the operator's document wins. In Poland, for example, the operator (OSD) and the seller are two companies, each with its own document,
   and the regulator URE approves the tariffs; prices usually change on 1 January. Where the operator's site fails,
   the regulator's bulletin (bip.ure.gov.pl) has the decisions. A tariff may be a scan: read rates and hours twice, enlarged, and say so.
3. **Ask what the location cannot tell**; a photo of the last bill is enough: seller, tariff group, number of phases, billing period, and with panels how
   sold energy is settled (settled apart, or net metering with its factor and what is in store). The bill confirms the operator too. Do not
   keep it in the repository, and do not repeat its names and numbers. Not at hand: go on, and list what it has to settle.
4. **Ask how the meter keeps its zones in summer.** Not known: `clock: wall`, written down as open.
5. **Name the groups this home may have** and compare those. Leave out what the view cannot do and say so: prices that change every day or hour,
   groups that depend on last year's use, are closed to new customers or are for special uses. A group whose hours the operator sets for each home needs those hours from the bill or the operator.
6. **Net metering: find the seller's rule for zones.** The view knows one: hours are balanced first; what is in store goes to its own zone, then one for
   one to the others, the oldest first. Another rule, or none found: say that the result would be wrong and leave the view out.
   Find too which fees are paid on every kWh bought all the same (`on_all`), and what happens to the store when the group changes; not found: say so.
7. Tariffs are often net. Find VAT and the excise duty on electricity in a law or on the tax office's page and list them with their source. Make each
   `price` from all that depends on use, gross, and `fixed`, gross too, only from the monthly fees that differ between the groups. With net metering `on_all`
   holds what is paid for each kWh bought all the same. Show **one table**: groups, zones and hours, days off, prices, fixed fees, valid from and until,
   the source of each number with its date, and what is missing. The number of phases not known: both columns. **Stop until the owner says it is right.** Only then write `tariffs`
   (README of `energy`, "Does the tariff pay") and render.
8. **Check** the energy per zone against the bill of a month that Home Assistant has whole; within 2 %. Before that it is written down as unseen.
   The home's price now (section 4) must agree: the view says so when it does not.

When the view says that its prices are past their last day, do steps 2 and 7 again and add a row to `rates`; nothing else is asked.

## 6. The installation diagram

1. Read the owner's sketch back in words, wire by wire: grid, meters, inverters, battery, circuits, and what is switched. Ask
   about every joint you are not sure of. **Stop until they say it is right.**
2. Write `blocks` and `lines` from that. Meters follow one rule in every home (README, "How to draw meters"): wires pass from
   north to south, never side to side, and a bus below joins two meters.
3. Name circuits as the owner names them, in their language; a name of their own is not translated.
4. Beside a line with `phases` every source needs them, else the colours behind it stay grey: a source on one phase gets that
   phase (`phases: {l2: …}`), a three-phase inverter with one reading a third on each, `certainty: estimated`.
5. A flow nobody measures is calculated from others or `certainty: estimated` (README, "Flows nobody measures"). If it can be neither, leave its `power` out
   and the picture shows a dash. Never invent a number to fill it.
6. Render, then show the picture and compare it with the readings at two moments. The owner confirms it.

## 7. Appliances and devices

- `appliances`: for a plug, record one whole run before you trust `above` and `end_after` (README, "What it needs"). A
  screen with this page can start machines where `buttons` are named: ask, and set `appliance_control: false` for a
  screen that is only to show.
- *Devices* lists what Home Assistant's own Energy settings name. The owner opens **Energy in the sidebar, ⋮ > Edit
  dashboard, Individual electrical devices > Add device**. Grid, solar and battery belong there too, and the price of the grid.

## 8. Add, deploy, check

Per component, `add-component` sections 2 and 6: `energy` first (after `energy-meter`, if used), then `ramka` with its
switches, then the rest. For a home new to Ramka NG, `set-up-ramka-ng` comes before the switches.

After the deploy, beside `verify`, look with the owner at:

- the picture against the meter's display, now and once more at night and in sun;
- the colours: does the source it names feed the home?
- after midnight the day's counters start again; after the first change of zone the price and advice follow.

Write down as open whatever has not been seen yet: sun, an outage, selling, a whole wash. "Rendered" is not "right".

## Done means

Every reading has a confirmed meaning and sign, the balance holds at the moments you saw, the owner has confirmed the
diagram, and the home's commit names what is still unseen.
