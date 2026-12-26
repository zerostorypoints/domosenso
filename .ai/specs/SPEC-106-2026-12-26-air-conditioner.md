# SPEC-106 An air conditioner among the appliances

Status: approved 2026-12-26 by the owner.
Base: appliances 0.2.0, ramka 0.57.0, energy 0.4.0; released as appliances 0.3.0, ramka 0.58.0, energy 0.4.1.
Extends SPEC-101 (the second type of device: simply on or off) and SPEC-105 (one window for each device).

## Intent

Somebody in front of the wall tablet sees whether the air conditioner is on, in which mode, how warm the room is and
what is set, and can switch it and set it there, as with the other appliances.

What must not happen: a power value nobody measured; heating that starts because Home Assistant chose the mode; a unit
switched by brushing the screen; a setting offered that the unit does not have.

## Approaches

| approach | trade-off |
|---|---|
| **A kind of `appliances`, simply on or off like the speaker, with its own Control tab (chosen)** | page, spaces, tiles and window stay as they are; one more kind in the table |
| Home Assistant's own thermostat card in the window | nothing to build; no hold to act, not bound to `appliance_control`, another look on the page |
| Buttons and selects in the inputs, as for a washer | no new code in the window; each home would have to build helpers for what a `climate` entity already has |

## Inputs

```yaml
appliances:
  - id: air_conditioner
    kind: air_conditioner
    climate: climate.living_room
    readings: {energy: sensor.ac_energy, compressor: sensor.ac_compressor_frequency}   # optional
```

`climate` is required. `label`, `area` and `readings` as for a speaker; `readings` may also name `compressor` (a frequency),
which only this kind has. `render` refuses every other key, and `climate` on another kind.

## Provides: `sensor.appliances_<id>`

State: the unit's mode, one of `off`, `cool`, `heat`, `heat_cool`, `auto`, `dry`, `fan_only`; `offline` at once when the entity is
unavailable, unknown or says another word. Attributes as a speaker's, with `climate` (the entity) in place of `player`
and `controls`, and `last_mode`: the last mode that was not `off`, kept over a restart, null until one was seen.
Temperatures, fan and limits are read at the `climate` entity: here each would be a row in the history.

## The card

Name; the mode in large ("Cooling", "Off"); under it the room's temperature and, while it is on, the target. In `auto` and
`heat_cool` the word is what the unit does (`hvac_action`: heats, cools, dries) where it says so, else "Auto". A temperature that is not
reported leaves no gap. With power, voltage or current in `readings` these are shown as for any other; without them nothing is.

It is on: large, bright, sorted with what runs. It keeps nobody waiting: like a speaker it brings no Ambient screen by
itself, and a space of simple devices has none.

## The window, tab Control

| part | rule |
|---|---|
| Turn off | held for a second |
| Turn on | held for a second; names the mode it starts in: the last one, the only one it has, or the one chosen below. Sends that mode, never `climate.turn_on`, with which Home Assistant would choose it. Without a known mode there is no button until one is chosen |
| Mode | the entity's `hvac_modes`; two taps. While the unit is off it only sets what Turn on will use |
| Temperature | only while on, with the feature and a single target; minus and plus by the entity's step within its limits. Taps add up and are sent once, shortly after the last; those made while another command is pending follow it once confirmed, and are dropped if it fails or the window closes |
| Fan | only while on, with the feature; the entity's `fan_modes`, two taps |

- A range of two targets is shown, not set. Swing and presets are not offered in this version.
- One command at a time, judged by the states of that moment, confirmed by the entity, never repeated by itself (SPEC-101).
- `appliance_control: false`: values to read, nothing to press.
- Tab Energy: the counter's kWh; no line of power without a power sensor. Measurements: temperature, humidity, compressor.

## The picture

A wide unit on the wall, in the same generic graphite. Off: the flap is shut. On: the flap is open, air flows below it, teal
when it cools or dries, amber when it heats, white else. `calm` and `still`: the air is there and stands.
It stands on no floor. Origin and terms as for the other pictures (`components/ramka/README.md`).

## energy

An air conditioner is a device with a counter, not a load whose start is advised: `energy`'s cards list it by name and
do not take it for a machine with a run.

## Compatibility and notices

Additive: nothing changes for a home without the kind. A Ramka older than 0.58.0 does not show it. Notices: none.

## Tests

Render: what is taken and refused, every mode, a lost entity, `last_mode` over off, offline and restart. Cards: words, order, what
is offered by features, hold, start in the named mode, added taps, lock, refusal, energy without power. Browser: card and window, light and dark.
Not yet seen on hardware: how fast a cloud integration confirms a command.
