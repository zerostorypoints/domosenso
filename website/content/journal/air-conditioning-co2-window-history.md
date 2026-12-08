---
slug: air-conditioning-co2-window-history
title: A cool room can still need fresh air
summary: See how DomoSenso puts CO₂ readings and window openings on one chart, and what that tells you when the air conditioning is running.
category: updates
date: '2026-12-08'
status: published
author: DomoSenso
components:
- climate-air
- ramka
- pocket
howto:
- know-your-air-quality
releases:
- id: ramka
  version: 0.33.0
  tag: ramka/0.33.0
  commit: ec791fb291a95ca5ab743709af19631e8ab3a4d5
sources:
- https://www.epa.gov/indoor-air-quality-iaq/how-does-outdoor-air-enter-building
- https://www.hse.gov.uk/ventilation/using-co2-monitors.htm
- https://ruuvi.com/understanding-voc-and-the-voc-index-measurements-in-ruuvi-air/
- https://github.com/zerostorypoints/domosenso/blob/ec791fb291a95ca5ab743709af19631e8ab3a4d5/components/ramka/README.md#air-reading-history-with-events
---

The air conditioning has brought the room down to 22 °C. The window is closed and we’ve been
working here all morning. How much outdoor air is coming in? A thermostat reading leaves
that question open. Many home cooling systems recirculate indoor air. An outdoor-air intake
or a separate ventilation system can supply fresh air while the cooling runs.

In an occupied room, tracking CO₂ over time can help you see when to check ventilation.
Fine particles such as PM2.5 tell you something different. In Ramka, each gets its own tile.
The VOC and NOₓ tiles show the sensor’s indices. The Ruuvi Air VOC index, for example,
tracks changes relative to its recent baseline.

![Ramka Air view with separate tiles for CO₂, PM2.5, VOC and NOₓ](/previews/ramka-air-readings.webp)

*Ramka’s Air view with example readings and configurable colours.*

## Put the window on the same timeline

Tap the CO₂ tile and select **24 h** to see what happened earlier. In the history example
below, the current reading is 806 ppm. The blue line shows how CO₂ changed and the green
bands mark periods when the example window was open.

![Ramka CO₂ chart with two green bands showing when the window was open](/previews/ramka-co2-window.webp)

On this fictional day, CO₂ rises before the first opening, falls while the window is open,
and rises again later. The chart lets you compare the timing. People entering or leaving the
room and changes in mechanical ventilation can also affect the line. The **4 h** view gives
you a closer look at one event.

## Try it with one room

1. Add a CO₂ sensor to Home Assistant. With a Ruuvi Air, use Ruuvi BLE and confirm the CO₂
   entity appears.
2. Use an existing window contact or add one in the same room. Keep history for both entities
   in Home Assistant Recorder.
3. Map the readings to Ramka’s Air view and pair the CO₂ sensor and contact in
   `trend_events`. Open the chart on the tablet and check that an opening appears
   where you expect it.

Once the chart is in place, compare a few ordinary days. A reading from a quiet evening
and one from a room full of people give you different context, even at the same temperature.
For hardware and setup steps, see [Know your air quality](/how-to/know-your-air-quality/).
