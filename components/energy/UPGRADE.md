# energy: upgrade notes

## 0.3.0

Nothing to do. New: `custom:energy-devices-card`, the devices that use the most electricity
([README](README.md#devices-that-use-the-most)). It lists what Home Assistant's Energy settings name under Individual
devices; Ramka NG 0.56.0 shows it as *Devices* on its Energy page with `energy_devices: true`.

## 0.2.0

Optional: a second electricity meter between the home and its own sources. Name it under `meters`
([README](README.md#two-meters)) and render; Ramka NG 0.56.0 then has *Sources* on its Energy page. Without the input
nothing changes. The day's counters of the new meter start with the installation, so they are whole from the next
midnight on.

## 0.1.0

First version.
