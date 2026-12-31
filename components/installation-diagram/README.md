# installation-diagram

The home's electrical installation as it is wired: meters, inverters, solar panels, battery and circuits, with what
flows where now and from which source. For homes that know their installation; the component `energy` shows the
simple picture. It is drawn from a description the home writes. It switches nothing and is no protection.

Development, not released yet. Specification: `.ai/specs/SPEC-102-2026-12-26-installation-diagram.md`.

## Use

Write the description in the component's inputs and render. The card `custom:installation-diagram-card` needs no
config; `far: true` is for a screen that is read across the room (larger words, no Legend button). In Ramka NG set `energy: true` and `installation_diagram: true`: the Energy page then has *Installation*.

## The description

```yaml
outage: {entity: binary_sensor.inverter_grid, state: "off"}     # optional
blocks:
  - {id: grid, kind: grid, at: [0, 0], power: {sum: [{entity: sensor.grid_meter_power}]}}
  - {id: house, kind: junction, at: [1, 0]}
  - {id: inverter, kind: inverter, label: Hybrid inverter, at: [2, 0], backed_up: true, readings: [sensor.inverter_losses]}
  - {id: battery, kind: battery, at: [3, 0], level: sensor.inverter_soc, power: {sum: [{entity: sensor.inverter_battery_power}]}}
  - {id: home, kind: loads, label: Home, items: [kitchen, washer], at: [1, 1],
     power: {sum: [{entity: sensor.grid_meter_power}, {entity: sensor.inverter_grid_port, factor: -1}]}}
lines:
  - {from: grid, to: house, power: {sum: [{entity: sensor.grid_meter_power}]}}
  - {from: inverter, to: house, power: {sum: [{entity: sensor.inverter_grid_port, factor: -1}]}}
  - {from: battery, to: inverter, power: {sum: [{block: battery}]}}
  - {from: house, to: home, power: {sum: [{block: home}]}}
```

| field | meaning |
|---|---|
| `kind` | `grid`, `meter`, `solar`, `battery`, `inverter`, `loads`, or `junction`, a point where lines meet |
| `at` | column and row, in quarter steps; lines run at right angles, `via: [[column, row], …]` sets corners |
| `power.sum` | terms `{entity}` or `{block}` with an optional `factor`; W, kW and MW are converted; `min: 0` cuts off a meter's noise below zero. A block may name only blocks listed above it |
| `certainty` | `measured` for one entity with factor 1 or −1, else `calculated`; `estimated` is yours to state. A sum with an estimated block is an estimate while that block has 30 W or more |
| `phases` | instead of `power` on a line: a sum for each of `l1`, `l2`, `l3` |
| `wires` | `true` on a line with `phases`: one wire per phase, each with its own flow, colour, arrow and contact. L1 is above or left of L2, L3 below or right of it; a `junction` joins wires of the same phase, and an undivided line is drawn to L2 |
| `ct` | the phase of a line with `wires` that a current transformer sits on, such as the one an inverter watches so that nothing goes back to the grid |
| `switch`, `on_when` | lines with the same `switch` are positions of one switch; `on_when` (`above` or `state`) is the sign that one is in use. `on_when` alone is a contactor |
| `backed_up` | goes on without the grid |
| `readings`, `level` | shown when the block is tapped; the battery's percentage, in words and as how far the block is filled |
| `peak` | only on a block of the kind `solar` with `power`: the most the panels can give, in W, their rated power (Wp). The block says how much of it that is now, and is filled that far |

**One switch, one contact.** Where one switch leads from a block to several others, such as panels switched between two inverters, give it a place:
`switches: {pv: {at: [column, row]}}`, with the name its lines have under `switch`. One wire then leads to its common point, and its blade stands on the line in
use, or between them with a `?` while nobody knows. It stands a row or more above the blocks it leads to, one to the left, one below and one to the right at most;
its lines have `power` and no `via`.

**The day.** `today` puts numbers since midnight in a free place, two columns wide and one row high; `at` is where a block at its left end would stand:

```yaml
today:
  at: [0, 0]
  used: sensor.energy_used_today          # each of the three may be left out
  bought: sensor.energy_bought_today
  solar: sensor.energy_solar_today
  zones: {entity: sensor.energy_bought_by_zone_today, names: [{zone: dear, name: Day}, {zone: cheap, name: Night}]}     # an attribute `zones`, kWh by zone; energy with `tariffs`
```

The bar is what was bought, in the order of `names`: the first the strongest blue.

**Signs.** Grid above zero buys. Battery, solar and inverter above zero give. Loads above zero use. A line is above zero
from `from` to `to`. Turn a reading round with `factor: -1`. The sensors have a history, so get the signs right at first.

## How to draw meters

The wires of a meter pass through it from north to south: they come in at the top and leave at the bottom, never at a side.
Two meters are joined by a bus of three wires below them. So give a `junction` under each meter, in the row of the bus, lead
each meter down to its own, and lead the bus from one to the other; circuits hang from the bus.

## Flows nobody measures

- **An inverter nobody reads.** A three-phase inverter gives about the same on each phase. If another source works on L2 only, what
  the meter in front of both reads on L1 and L3 is the first one's: 1.5 × (L1 + L3), with `min: 0` and `certainty: estimated`.
- **Circuits on an inverter's backup output** have no meter of their own. From the grid they are fed through the meter in front of the
  inverter, from sun and battery past it. They use what the inverter takes at its grid port plus its own output (the AC side), each
  positive in that direction. Panels plus battery instead of the output would count the inverter's losses as use.
- **An undivided three-phase inverter** beside a grid with `phases` leaves the home grey. Give its line a third of the power on each
  phase, with `certainty: estimated`.
- **Grid port or current transformer.** An inverter may report both. The port is what flows through the inverter, the transformer what
  flows where it is clamped, often far more. Take the port for the inverter's line, and compare it with a meter once.
- **Take the terms of one sum from devices read at the same moment**, such as two meters on one gateway. Readings seconds apart
  give power that is not there whenever a load starts.
- **A sum that does not fit may be the wiring.** A circuit connected on the wrong side of a meter shows up twice or not at all. Ask an
  electrician to look; do not bend the formula until it fits, or it is wrong again after the repair.

## What the picture says

- The symbols are those of electrical diagrams (IEC 60617) where people can read them: a meter with its strip and `Wh`,
  an inverter with its diagonal between `=` and `~`, a battery's plates, a contact open or closed. What gives has round
  ends, what is in between straight ones, circuits are soft. The button **Legend** names them all, in the panel at the side.
  A block's panel always has the same rows; what has no value now shows a dash.
- **A colour always means a source.** Meters and inverters have none; circuits take the colour of what feeds them now.
- `items` puts plain words under any block's name: what a circuit supplies, what a meter measures.
- A value without a mark is measured, `≈` is calculated, `~` an estimate. Without a reading there is a dash.
- A line has the colour of the source that gives most of it, followed back through the blocks. Each phase is followed
  for itself where the lines have `phases`; an inverter mixes what enters it. Give a source on one phase its phase, as
  `phases: {l2: …}`: beside another source a line without phases leaves what follows it grey. A line that cannot be followed is grey.
- Energy out of a battery is the battery's, whatever charged it.
- Dashed: switched off, or the position of its switch is not known, as at night when neither inverter produces.
- Below 30 W a line rests.
- In an outage the grid, meters, circuits and inverters without `backed_up` say "no power". Silent meters are never taken
  for an outage; only the entity under `outage` is.
