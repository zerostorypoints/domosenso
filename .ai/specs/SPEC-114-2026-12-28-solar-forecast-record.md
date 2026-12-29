# SPEC-114 What the sun gave beside what was forecast, by day, week and month

Status: design approved 2026-12-28 by the owner, on drawings.
Base: energy 0.6.0, ramka 0.69.0; to be released as energy 0.7.0, ramka 0.70.0. Takes back "not included: a record of how good the forecast was" of SPEC-107.

## Intent

See how far the solar forecast can be trusted: for each hour and day what the panels gave, how much more or less than forecast, and the past.

## What it does

- `sensor.energy_solar_forecast_so_far`: the forecast as it stood when the day began, counted up hour by hour. A counter of the day (`state_class: total`,
  `last_reset` midnight), so Home Assistant's own statistics keep it for good, per hour, day, week and month, exactly as they keep `sensor.energy_solar_today`.
- `energy-forecast-card` gets a switch Day | Week | Month over its tiles, and the tiles go back in time by scrolling. The layout stays: tiles, one chart, a foot.

| level | tile | bars |
|---|---|---|
| day | a day; gone by: what was made, "of" its forecast | hours |
| week | week number, from and to | its seven days, from Monday |
| month | month and year | its days |

- An outline is the forecast, the fill what was made. What is still to come stays a dim fill. A tapped bar says both and the difference.

## Rules

- Compared is with the forecast of the day's beginning, never with one corrected during the day, which would hide the error. The hours to come show the newest.
- A difference counts only time that has both: today the hours that ended, in a week or month the days that ended and have a forecast. If that is not the whole period, the foot says since when, or with a gap in between how many days are compared.
- All made values come from one counter, `sensor.energy_solar_today`, so the levels agree.
- A forecast begins being kept with this version. Older days show what was made alone, and so does the day of the update: the statistics count a new sensor from its first value, so they have a part of that day's forecast. A day whose kept forecast is 0 has none.
- The axis of a day stays the panels' peak power (SPEC-107). A week and a month scale to their highest bar: a day's kWh has no such limit.
- A dark day is small against the panels' peak power. Where its highest bar stays under 70 % of it, a magnifier draws the day over the full height with two decimals; it stays on for the next days until it is switched off.
- "made" and "forecast" under the chart open Home Assistant's own details of the two counters, with their charts.
- The day opens as before: today and the days to come, the past to the left. Another tap on the level comes back to it.
- Up to 400 days back are read. A week or month that began before them is left out: a part would look like a whole. The running one is always there, "—" while nothing of it is known.
- Without `today.solar` nothing counts the sun, so there is no switch.
- Days are the viewer's, as in the other cards; the statistics' days are Home Assistant's. Seen from another time zone, days gone by can carry the neighbour's date.
- A read that failed is asked again after 5 seconds, not with the next minute: a page long in the background has lost its connection when it is looked at. What was read before stays.
- Sky and a bar on the tile are of the forecast only: the weather feed does not reach back.
- In Ambient there is no touch, so no switch (`far: true`).

## Approaches not taken

- Reading the forecast's old states: they are purged after some days, so weeks and months would have no forecast.
- A mean power of the forecast per hour instead of a counter: the statistics give no sum for it.
- Writing statistics from outside: a second way beside the Recorder's own.
