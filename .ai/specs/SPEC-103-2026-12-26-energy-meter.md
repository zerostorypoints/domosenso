# SPEC-103 The energy-meter component

Status: approved 2026-12-26 by the owner. Works beside SPEC-100 (`energy`), which it does not change.

## Why

There are very many electricity meters, and each integration names, signs and measures its readings its own way.
Every component that shows electricity would have to know them all. This one gives them all the same few entities.
An ESP32 that reads Modbus meters is the first of many possible implementations.

## Goals

- Every meter, whatever its make, gives Home Assistant the same few entities with the same names, units and signs.
- A new make or model is added in one place, without a change to `energy`, `installation-diagram` or `appliances`.
- A meter that is already in Home Assistant needs no new hardware and no firmware.
- The ESP32 with Modbus and the Eastron SDM630 is the first firmware implementation.

## Not goals

- No cards and no page. `energy` and `installation-diagram` show meters.
- No sums by circuit and no list of the largest consumers; no labels are read or written.
- No change to `energy` or `installation-diagram` now: they take entity ids, and the new entities fit their inputs.
- No model is listed as supported before somebody has read a real one.

## What must not happen

- **An estimate shown as a measurement**. A value the meter
  does not give is missing; it is never made from a state, a nominal power or by integrating power over time.
- **A stale value shown as a live one.** When the meter is silent, its entities are `unavailable`.
- **A write to a meter.** The component only reads.
- **Lost history** in a home that moves from its own files to the component.

## Approaches

1. **One component with exchangeable sources (chosen).** Common entities, fed by a Modbus gateway or by
   entities that exist already. Cost: a few more entities for each meter.
2. **Only the ESP32 gateway as a component.** Less work, but every other kind of meter would still be mapped by hand in
   each component that uses it.
3. **Inside `energy`.** One component fewer, but `energy` would grow with every model, and the diagram needs meters
   without `energy`.

## What a home writes

```yaml
meters:
  - id: grid                     # a slug; it names the entities
    label: Main meter
    role: grid                   # grid | source | device
    phases: 3                    # 1 or 3
    source: {modbus: {gateway: meter-gateway, model: sdm630, address: 1}}
  - id: heating
    label: Floor heating
    role: device
    phases: 1
    source: {entities: {power: sensor.plug_power, energy: sensor.plug_energy}}

gateways:                        # only for Modbus
  - name: meter-gateway
    friendly_name: Meter gateway
    tx_pin: GPIO17
    rx_pin: GPIO16
    baud_rate: 9600
    parity: NONE
```

Exactly one source for each meter: `entities` or `modbus`.

**`entities`** names what Home Assistant already has: `power`, or `phase_power` (a list of 1 or 3), `energy`,
`energy_returned`, `online`. All are optional except one of the first two. Units W and kW, Wh and kWh are accepted and
converted. The source's `invert: true` turns the sign of power and exchanges the two energies.

**`modbus`** names a gateway, a model and an address, 1 to 247, once per gateway. `invert` works here too. `entities`
may stand beside it in one case: to name the ids when Home Assistant gave the gateway's entities other ones.

## What a home gets

For each meter `<id>`:

| entity | unit | when |
|---|---|---|
| `sensor.energy_meter_<id>_power` | W | always; the sum of the phases if the meter gives no total |
| `sensor.energy_meter_<id>_power_l1`, `_l2`, `_l3` | W | `phases: 3`, and the source gives them |
| `sensor.energy_meter_<id>_energy` | kWh | the source gives it |
| `sensor.energy_meter_<id>_energy_returned` | kWh | the source gives it |
| `binary_sensor.energy_meter_<id>_online` | | always |

- **Sign.** Power above zero, and `energy`, mean the ordinary direction of the role: `grid` the home buys, `source` the
  source gives to the home, `device` the device uses. Below zero, and `energy_returned`, mean the other direction.
- `online` follows the source's own `online` if it is named. Otherwise it is on while the power has a number. A battery
  or cloud meter that is silent for hours is therefore not called offline by its age alone; the README says so.
- Attributes of the power sensor: `component: energy-meter`, `id`, `role`, `phases`, `model` (Modbus only).
- The energies have `state_class: total_increasing`, so they fit Home Assistant's Energy dashboard.
- Everything else a meter reads (voltage, current, reactive power, THD) stays an entity of the source and is not copied.

These ids, units and signs are the contract: stable from 0.1.0.

## The Modbus gateway

An ESP32 with an RS485 converter; several meters on one bus. The parts follow the catalog's other ESPHome components:

- `esphome/gateway.yaml`: board, UART, bus, diagnostics. A remote package, taken at the component's tag.
- `esphome/models/<model>.yaml`: the registers of one model. A remote package, included once for each meter with the
  variables `meter`, `address`, `bus`, `device` and the names of the readings. Each meter is its own device in Home Assistant.
- `esphome/device.yaml.j2`: `domosenso add` writes one thin device file for each gateway, once; the home owns it. Wi-Fi,
  a fixed address and the keys stay there, with `!secret`. A file that exists is kept and recorded as the home's.

**A meter's identity, and with it its history, lies in the device file**, not in the packages. It has two parts:

- the `id:` of the meter's device in the ESPHome file. Home Assistant builds the unique ids from it;
- the names of the device and of its readings. New entity ids are built from them.

Both are written out in the device file, where the home can change them: the id by default from the meter's slug, the names in
English. If the ids change under a gateway that already runs, Home Assistant looks for the old entity by the reading's name alone.
Two meters on one gateway have the same names, so **their histories could be exchanged without an error**. The README warns of
this, and a home that moves its own gateway to the component keeps its old ids and names.

**From the gateway to the common entities.** Without `entities` the package expects the ids that the default names give
(`sensor.<label>_<reading>`). If they differ, `deploy --plan` prints `missing-entity`, and the home names them under `entities`.

**A meter or a gateway added later.** `add` writes device files only the first time. After that the home edits its device file by
hand: one block for each meter, given in the README. The command is not changed for this.

**A new model** is one new file in `esphome/models/`, a line in the README's table and a test. The file must give the
total or phase power; both energies, voltage and current when the model has them. Three polling rates: power,
voltage and current every 10 s, energies every minute, the rest every 5 minutes.

A slow bus can hold only so many meters: `render` adds up the polls of a gateway at its baud rate and refuses a gateway
that cannot finish them in time, naming the meters.

## Checks

- Render: each source, both signs, one and three phases, kW and Wh, no energy, wrong or double ids and addresses, an unknown model
  or gateway, a full bus. Every refusal names the input.
- Home Assistant's `check_config`, and the templates run with a value, with `unavailable` and with the source missing.
- `esphome config` and `compile` for the demo gateway with one and with two meters.
- Two meters on one gateway keep their unique ids when the hand-written file is replaced by the packages.
- One real gateway with two SDM630, read against the meters' displays, **before** the version gets its tag.
