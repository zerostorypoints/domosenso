---
slug: know-your-air-quality
title: Know your air quality
description: See CO₂ and fine particles on a wall tablet or phone. Compare their history with window openings recorded in Home Assistant.
components:
- climate-air
- ramka
- pocket
devices:
- ruuvi-air
status: published
updated: '2026-12-08'
sources:
- https://github.com/zerostorypoints/domosenso/tree/ba7e298f44abc806b31aa450f2a2433f3a44a3cb/components/climate-air
- https://github.com/zerostorypoints/domosenso/blob/f5583efc7b0909dc2036a7a8ff1169fbe880aef5/components/ramka/README.md#air-reading-history-with-events
- https://www.home-assistant.io/integrations/ruuvitag_ble/
branches:
- situation: No air monitor yet
  needs: A Ruuvi Air and Bluetooth coverage from Home Assistant or a compatible Bluetooth proxy.
  wiring: The monitor uses USB power. A proxy, if needed, can also run on USB power.
  supported: 'yes'
  prompt: Add the air part of the climate-air component to my home with my Ruuvi Air. Check my Home Assistant Bluetooth coverage first. If I need a proxy, prepare the firmware for an Atom Lite without flashing it. Show the air readings in Ramka and stop before production so I can check them on staging.
- situation: A CO₂ or air-quality sensor already in Home Assistant, another brand
  needs: Nothing new. The component reads the CO₂, fine-dust and index sensors Home Assistant already shows; only the Ruuvi Air has been tested.
  wiring: None.
  supported: 'yes'
  prompt: Add the air part of the climate-air component to my home using the air-quality sensor I already have in Home Assistant, and stop before production so I can check it on staging.
---

Watch how CO₂ rises and falls while a room is in use. The trend can help you see when to check
ventilation. Particles such as PM2.5 are a separate reading, so give them their own tile if your
sensor reports them.

If you only want temperature and humidity per room, see
[Room temperature you can see](/how-to/see-room-temperature/); this guide is about the air itself.

## What it looks like

![Ramka chart showing 24 hours of CO₂ with green bands for two window openings](/previews/ramka-co2-window.webp "Ramka’s 24-hour history, using fictional demo readings")

[Ramka](/components/ramka/) displays the readings on a wall tablet. [Pocket](/components/pocket/)
shows configured readings on a phone. To add window openings to a chart, map the contact to the
CO₂ sensor in `trend_events` and retain history for both in Home Assistant Recorder.

## No air monitor yet

**What to buy**

- A [Ruuvi Air](/devices/ruuvi-air/), a Bluetooth monitor for CO₂, fine dust (PM2.5), VOC, NOx,
  temperature, humidity and pressure.
- If Home Assistant’s Bluetooth adapter is out of range, use a nearby Bluetooth proxy. An
  [M5Stack Atom Lite](/devices/m5stack-atom-lite/) running the proxy firmware from
  [room presence](/how-to/presence-who-is-home/) is one option.

**Power.** The sensor and the optional Atom Lite run on USB power.

**What your agent does, and what you do.** A new proxy gets its firmware from the
[bermuda-presence component](/components/bermuda-presence/), the same Bluetooth proxy firmware
the room-presence guide uses. The agent prepares it for your board and you flash it over USB.
Add the discovered monitor through Ruuvi BLE in Home Assistant. Check which entities are
available and enable any optional readings you want to use, such as the air-quality score.
The agent maps those readings to the [Climate & air component](/components/climate-air/)
and prepares the dashboard in your staging Home Assistant.

**What you get**

- CO₂, PM2.5, VOC and NOₓ indices, and the Ruuvi air-quality score when the corresponding entities are available.
- An air page on the [Ramka](/components/ramka/) wall tablet.
- 4- and 24-hour charts for readings that Home Assistant Recorder keeps.

## A sensor already in Home Assistant

The component takes the CO₂, PM2.5, VOC, NOx and score sensors as inputs, whichever of them your
sensor has. Only the Ruuvi Air has been tested; check the readings on staging before you rely on
them.

## Hints from real installations

- Place the monitor at breathing height, where people sit, not next to the hob or an open window.
- Through the common Atom Lite proxies the Ruuvi Air reported CO₂, temperature, humidity and PM2.5,
  but not PM1, PM4 or PM10: those travel in a newer Bluetooth format the proxies do not receive.
- VOC and NOx need about a day after power-on to settle. Do not judge them, or set alerts on them,
  before that.
- The monitor has a fan. Next to a presence radar it can look like movement; check the radar after
  placing it.
