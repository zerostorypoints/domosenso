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
  `energy-cost-card`, `energy-flow-card`, `energy-meters-card`, `energy-devices-card`, `energy-forecast-card` and
  `installation-diagram-card`
  need no Ramka. The page Appliances does.

## 2. Ask

One question at a time, and only what Home Assistant does not answer:

1. Inverter: make and model, how many, one phase or three? Panels: on which inverter? Battery?
2. Which electricity meters can Home Assistant read, and what lies behind each? Is there a current transformer, and where?
3. What stays on in an outage?
4. The tariff: one price, fixed zones or hourly prices? Is energy sold, and at what price or by net metering?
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

## 5. The installation diagram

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

## 6. Appliances and devices

- `appliances`: for a plug, record one whole run before you trust `above` and `end_after` (README, "What it needs"). A
  screen with this page can start machines where `buttons` are named: ask, and set `appliance_control: false` for a
  screen that is only to show.
- *Devices* lists what Home Assistant's own Energy settings name. The owner opens **Energy in the sidebar, ⋮ > Edit
  dashboard, Individual electrical devices > Add device**. Grid, solar and battery belong there too, and the price of the grid.

## 7. Add, deploy, check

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
