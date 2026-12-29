# SPEC-105 One entry and one window for each device

Status: approved 2026-12-26 by the owner.
Base: built on energy 0.3.0, ramka 0.56.0 and appliances 0.1.0 (unreleased); released as energy 0.4.0, ramka 0.57.0, appliances 0.2.0.

## Intent

A device is entered once and is then on every page it belongs to; a tap on it opens the same window from everywhere; one place
decides whether a machine runs. Before, a machine opened Ramka's sheet on Appliances and Home Assistant's chart on Energy, and had to be
entered in `appliances` and again in Home Assistant's Energy settings.

What must not happen: an estimated value, a plug switched from the window, a write to Home Assistant's Energy settings, a
setting shown as if it could be changed when Home Assistant would refuse it.

## Approaches

1. **The list joins machines and the Energy settings by itself (chosen).** Cost: two places where a device can stand, each device in one of them.
2. All devices in the home's repository: a render and a restart for each new meter.
3. All in the Energy settings: they hold no state, no phase, no machine without a meter.

The window's parts: tabs by kind of sensor were rejected; a tab for each **aspect**, a thing one wants to know or do, was chosen.

## Devices

- The list = the devices of the Energy settings and every machine of `appliances` with `readings.energy` that is not among them. The same device: the same
  energy counter or the same power sensor. Nothing is guessed from names or from Home Assistant's device.
- In both: name and "inside another" from the settings, a missing power sensor from the machine. All other rules stay (SPEC-104).
- `energy`'s cards take the state from `sensor.appliances_*`; the input `appliances` of `energy` is for homes without that component. Paused is not over, a delayed start is
  planned, a fault is not done; none of them, nor what is done within the hour, is advised to start.

## The window

Head: name, one line of what the device does, and its numbers, each over its name, in every tab. At the left stands its picture as it works, on an upright phone above (2026-12-29); a meter without a machine has none. Aspects, always in this order:

| aspect | there when | shows |
|---|---|---|
| control | the machine's inputs name buttons or settings | the buttons, held for a second; every setting with its value, also while none can be chosen, and why not; one that is not known then is left out |
| media | it is a speaker | cover, title, transport, volume; its sound where named; the page Music where that page plays it |
| energy | `energy` is installed and it has a counter or a power sensor | `energy-device-card`: power and today's line, kWh of the run, today, week, month, voltage, current, counter |
| measures | it measures temperature, humidity or water | a row each; without `energy` the electrical readings too |

- One aspect: no row of tabs. None: the head and its sentence of help. It opens on energy from the page Energy, else on the first.
- One height for all tabs, that of the highest; it only grows, and what unfolds scrolls inside. Never higher than the screen.
- "Charts in Home Assistant": its page History with the entities of the tab. A tap on a reading: its details.
- A device out of reach or taken out of Home Assistant while the window is open leaves it open and says so.
- For a meter without a machine voltage and current are those of its device in Home Assistant, only when that has one energy counter.
- `appliance_control: false`: nothing to press or choose in control and media.

## Interfaces

- `domosenso-device`: an event of `energy`'s cards, bubbling, composed, cancelable, `detail {machine, stat, rate, name}`. Not prevented: `hass-more-info` from the list; on the now card it stays a tap on the card.
- `custom:energy-device-card` `{stat?, rate?, voltage?, current?}`, property `run` `{label, kwh}` or null.
- `sensor.appliances_<id>`: `last_run` `{since, finished}` or null, kept over a restart; a speaker's `controls` `{bass?, treble?, loudness?}`.
- An aspect in Ramka: `{id, there, entities, mount}` in `widgets/device-aspects.js`; a new one is an entry there.

## Checks

Unit tests beside each file; browser cases `device-*`, which fail when tabs differ in height, the window passes the screen or a target is under 44 px.
Not yet seen on hardware: the arrow back from History in a kiosk, the kWh of a whole run against its counter.
