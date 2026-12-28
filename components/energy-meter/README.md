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

## Role and sign

| role | above zero, and `energy` | below zero, and `energy_returned` |
|---|---|---|
| `grid` | the home buys | the home sells |
| `source` | an inverter or generator gives to the home | it takes from the home |
| `device` | the device uses | it gives back |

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
