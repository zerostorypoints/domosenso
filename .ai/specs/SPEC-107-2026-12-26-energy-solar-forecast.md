# SPEC-107 The solar forecast on the Energy page

Status: design approved 2026-12-26 by the owner; the colour scale added at the owner's request the same night.
Base: energy 0.4.1, ramka 0.59.0; to be released as energy 0.5.0, ramka 0.60.0.

## Intent

See at a glance on which of the coming days the sun gives enough for the washing, and at what hours.

## What it does

- `energy` joins the days named in its input `forecast` (`entity`, `tomorrow`, new: `later`) into
  `sensor.energy_solar_forecast`: today's kWh, and `hours` [{`start`, `kwh`}] of all days. Not recorded.
- `energy-forecast-card`: five days, the chosen one by hour, and
  today's forecast beside `sensor.energy_solar_today`. It begins with today while at least 0.05 kWh is left, else with tomorrow.
- Ramka NG shows it as the view Forecast of the page Energy where the sensor is there. No input of its own.

## Rules

- The forecast is shown as it comes. Nothing is corrected, scaled or filled in: a missing day is not shown, and an hour without sun is a zero.
- What was made is only ever shown for today, from the home's own counter.
- All days share one axis of hours and one scale, so that they can be compared.

- Colour is the hour's share of the panels' peak power (`forecast.peak_power`), in five steps with limits at 10, 25, 50 and 75 %. The axis is in kW, as an hour's kWh
  is its mean kW, with the panels' peak power as a dashed line. It says all a legend would, so there is none.
  It is one hue, `--s2`, mixed with the card and full at the top, so it follows every look: green, coral and tungsten already mean good, attention and on,
  blue and teal are the grid and the battery. Height is on the same scale (the owner's decision on 2026-12-27): a full bar is the panels' peak power,
  so a winter's day looks as weak as it is. A day's bar is its best hour. Without `peak_power` the best shown hour and day are full.
- Each day has its sky and the chosen one its cloud cover, from an hourly weather forecast the home names (`forecast.weather`), over the hours
  the panels work. The solar forecast itself gives no reason. A day's tile has its
  sky's light in the corner, two colours on a mixed day (the design system, Tiles and charts). The source and its time stand under the card (`forecast.provider`).
- Each hour of the chart has its own sky under its bar, from the same feed and by the same hours as Ramka's Weather. The day's icon may
  differ from Weather's (the owner's decision on 2026-12-27): here it is what prevails while the panels work, there the hour likeliest to be wet.
- The type grows with the card, so that a wall tablet can be read from a few steps away.
- An hour gone by is an outline, not a paler fill, which would read as weaker sun.

## Not included

A record of how good the forecast was, a correction from it, a screen of its own in Ambient, and any control.

## Approaches not taken

The card could read the integration's entities itself. Then the shapes, units and field names of each integration would be
handled a second time, beside the advice, and in the dashboard's configuration.
