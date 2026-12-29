# energy-meter: field notes

Any electricity meter, whatever its make, behind the same few entities (SPEC-103):
`sensor.energy_meter_<id>_power`, `_power_l1` to `_l3`, `_energy`, `_energy_returned` and
`binary_sensor.energy_meter_<id>_online`. `energy`, `installation-diagram` and a home's own automations
can then take any meter.

It only reads, and it never estimates. What a meter does not give has no entity; while a meter is
silent, its sensors are unavailable.

## A meter Home Assistant already has

```yaml
meters:
  - id: heating
    label: Floor heating
    role: device
    phases: 1
    source: {entities: {power: sensor.plug_power, energy: sensor.plug_energy}}
```

- `power`, or `phase_power` with one entity per phase, is needed. Without `power` the total is the sum of
  the phases. `energy`, `energy_returned` and `online` are optional.
- Units: W or kW, Wh or kWh. With another unit the sensor is unavailable.
- With `online` (a binary sensor, on = the meter answers) the other sensors are unavailable while it is
  not on. Without it, `online` says whether the power has a number. A battery or cloud meter that sends
  nothing for hours keeps its last number, so it is not called offline: name its own `online` if it has one.

## A meter for several devices, and what a room uses

Every device in `devices` of the home inputs that has a `meter` and an `area` counts in its room:
`sensor.energy_meter_area_<area>_power` (W) and `_energy` (kWh, from 0 on the day it is installed). A home with one plug for each device enters
nothing more; `meters` may stay empty.

A meter that several devices share (a line in the distribution board, a plug with a power strip) gets the role `shared`, and each device behind it says so:

```yaml
# domosenso/energy-meter.inputs.yaml
meters:
  - {id: tv_strip, label: TV strip, role: shared, phases: 1, area: living_room, source: {entities: {power: sensor.strip_power, energy: sensor.strip_energy}}}
```

```yaml
# domosenso/home.inputs.yaml
devices:
  - {id: tv, kind: tv, area: living_room, behind: tv_strip}
  - {id: console, kind: console, area: living_room, behind: tv_strip, meter: {power: sensor.console_power, energy: sensor.console_energy}}
```

| | the room counts |
|---|---|
| a plug with one device | the plug |
| a shared meter, whatever is behind it | the shared meter, once |
| a device behind it, in another room | in its own room; it is taken off the meter's |
| a shared meter without `area` | only what is measured behind it, each in its room |

- A shared meter may be `behind` another shared one.
- While a shared meter is silent, the power of those behind it stands in for it, and `complete` is false. The counter waits and catches up.
- **Test it when you enter it.** Switch something of 1 kW or more on behind the meter: the meter must rise by as much. Do the same with what you say is not behind it.
  A device entered as `behind` that is not shows itself in time (`binary_sensor.energy_meter_<id>_mismatch`); one that is behind and is not entered so is counted twice,
  and nothing can see it.
- Do not rename a room's, a device's or a shared meter's energy sensor: it finds its own memory by its name.
- Each device with a `meter` has a **virtual meter**: `sensor.energy_meter_device_<id>_power` and `_energy`. Everything reads those, the rooms included. Another plug? Give it an
  entity id of its own, change the device's `meter` and render: the counter goes on. Under the old plug's id a higher reading would be counted as used. In Home Assistant's Energy settings enter the virtual meter, not the plug. The past of the plug: `domosenso history` ([how](UPGRADE.md)).
- `role: device` is for a meter of one consumer. It is in no room by itself; put the consumer in `devices` and name the meter's sensors there.

## What it costs

`cost: {currency: EUR}` in the inputs counts money beside each kWh: `sensor.energy_meter_device_<id>_cost`, `_<shared id>_cost`, `_area_<area>_cost`, and beside each power a
`_cost_rate` per hour. It needs `energy` and a price; which price goes by the device's `supply` ([how](../energy/README.md#what-a-kwh-costs-at-each-place)). What is behind a meter has that meter's supply.

- A cost begins at 0 when it is turned on. Nothing is worked out for the time before.
- kWh without a known price are not guessed: `unpriced` counts them, and `complete` is false while they are more than 1 %.
- A price that was wrong: put the inputs right, make a backup of Home Assistant, then `domosenso recost <target> --from <day> --to <day> --plan` and `--apply`. `--as <supply>` takes the
  price of another place, `--prices <file>` a list. The last day can be worked out from about two hours after its end. A run that was cut off is finished by the next one.

## How much came from the sun

`green: true` in the inputs counts the kWh that came from the sun, directly or through the battery: `sensor.energy_meter_device_<id>_energy_green`, `_<shared id>_energy_green`,
`_area_<area>_energy_green`, and beside each power a `_power_green`. It needs `energy` with the sun among what feeds the home, and `energy.price` as the costs do. A home without panels leaves it off.

- It begins at 0 when it is turned on; the screens show the kWh before it grey.
- kWh whose source nobody knew stand in `unknown`. They count as neither.
- `recost` puts it right together with the cost.

## Role and sign

| role | above zero, and `energy` | below zero, and `energy_returned` |
|---|---|---|
| `grid` | the home buys | the home sells |
| `source` | an inverter or generator gives to the home | it takes from the home |
| `device` | the device uses | it gives back |
| `shared` | those behind it use | they give back |

If a meter is wired the other way, `invert: true` in its `source` turns the power and exchanges the energies.

## Modbus meters through an ESP32

One ESP32 with an RS485 converter reads all the meters of one bus.

| `model` | meter | phases | read in a home |
|---|---|---|---|
| `sdm630` | Eastron SDM630-Modbus V2 | 3 | two meters on one gateway; equal to the firmware before it, the displays not compared yet |
| `sdm120` | Eastron SDM120-Modbus (SDM120M) | 1 | not yet |

```yaml
meters:
  - {id: grid, label: Main meter, role: grid, phases: 3, source: {modbus: {gateway: meter-gateway, model: sdm630, address: 1}}}
gateways:
  - {name: meter-gateway, friendly_name: Meter gateway, tx_pin: GPIO17, rx_pin: GPIO16, baud_rate: 9600, parity: NONE}
```

1. Work inside a distribution board is for an electrician.
2. Every meter on the bus has its own address and the same baud rate, parity and stop bits. They are set
   on the meter. An SDM120 leaves the factory with 2400 baud and **no parity**: on a bus with another setting it does not answer until its own is changed.
3. **Write `domosenso/energy-meter.inputs.yaml`, with the gateway and its meters, before
   `domosenso add energy-meter@<version>`.** `add` keeps your file and writes `<gateway>.yaml` into the
   home's ESPHome folder. It does so only this first time: `render` and `update` never write it, and do not
   say that it is missing. If you were late, see "A gateway or a meter, later".
4. Add a fixed address there if you want one, put the secrets it names in place, and flash it. Then add the
   node in Settings → Devices & services. Every meter is its own device there, with all its readings.
5. Compare the readings with the meter's display.

Polls: power, voltage and current every 10 s; energies every minute; the rest every 5 minutes. A slow
bus holds only so many meters (at 2400 baud six SDM630): `render` refuses more.

**Entity ids.** The package expects the ids Home Assistant makes of the meter's label and the English
names in the device file (`sensor.main_meter_power`). If yours are different (another name, a label with
letters outside a to z), name them under `entities` beside `modbus`; `deploy --plan` prints
`missing-entity` for one that is not there.

### A gateway or a meter, later

`add` writes device files only the first time. For another gateway, add it to the inputs, then copy
`examples/demo-home/esphome/meter-gateway.yaml` of the catalog, at the version your home has locked, into
the home's ESPHome folder as `<gateway>.yaml`. Change its substitutions, devices and meters to yours.

For another meter, add it to the inputs, then to the device file by hand: one line under `esphome: devices:` (`{id: meter_<id>, name: <label>, relation: via}`) and a copy of
another meter's block under `packages:` with a new key and its own `meter`, `address` and `device`.

### A gateway that already runs: keep its ids

Home Assistant knows a reading by the board, the `id` of the meter's device in the ESPHome file, and the
reading's name. All of them are in the device file. **If the device ids change while two meters have
readings of the same name, Home Assistant can give one meter's history to the other, without an error.**

The same happens if two meters change their `address`.

Before you flash a gateway that already runs, keep its device ids and names, and compare both builds. The
tool compares every entity's name, device, meter address, register, unit and class, but not filters or
lambdas. Flash only after `ok`, or when you understand every difference it prints:

```bash
esphome config old.yaml > /tmp/old.txt
```

```bash
esphome config new.yaml > /tmp/new.txt
```

```bash
uv run python tools/esphome_identity.py /tmp/old.txt /tmp/new.txt
```

Delete the two files afterwards: they hold the home's passwords.

## A new model

One file in `esphome/models/` with the registers, its readings and names in `esphome/_readings.jinja`,
its phases and polls in `templates/_models.jinja`, its line in `component.yaml` (`artifacts.esphome.packages`
and the type of `model`) and in the table above. It gives the total or the phases' power, and the two
energies, voltage and current where the meter has them; every reading has a `timeout`. A model counts as
read in a home only after somebody compared a real one with its display.
