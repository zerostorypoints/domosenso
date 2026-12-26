# SPEC-104 Which devices use the most electricity

Status: approved 2026-12-26 by the owner.
Base: to be released as energy 0.3.0 and ramka 0.56.0.

## Intent

To see what really drives the bill and where saving is worth it: the devices, largest first, now and over the day,
the week and the month. Few homes meter every device, so the list also says how much has no meter of its own.

## Goals and limits

1. One list in four views: now (W), today, this week, this month (kWh). Only devices with a meter of their own.
2. Under the list, always, what has no meter of its own.
3. A new meter gets on the list from Home Assistant's settings, without a render, a deploy or a restart.
4. No circuits, no new entities, no money, no earlier periods, no notices.

What must not happen: an invented value (nothing comes from a state, a nominal power, or power integrated over time);
a gap shown as zero; a remainder that looks exact when it is not.

## Approaches

1. **A card in `energy`; devices from Home Assistant's Energy settings, history from its long-term statistics (chosen).**
   No new entities. Cost: the ranking exists only on the screen.
2. A component of its own with an input list and `utility_meter`s: readable by automations, but three more sensors, a
   deploy and a restart for each device, and history that starts at zero.
3. Only Home Assistant's own Energy dashboard: another panel, away from the tablet's Energy page.

## The rules

**Devices.** `device_consumption` of `energy/get_prefs`: `stat_consumption` is the meter, `stat_rate` the power, `name`
the name, else the entity's own. Read again at least every 5 minutes. No device: the card says where to add one. The
settings cannot be read: the card says that, not "no devices".

**Now.** The state of `stat_rate`, in W, against `sensor.energy_home_power`. The order changes at most every 30
seconds, the values stay live. Devices at 0 W follow without a place; after them those that give nothing, "no
connection" or, without a power sensor in the settings, "no power reading".

**Day, week, month.** Calendar periods up to now, in Home Assistant's time zone.
- A meter counts as old, not late, if it has a row in the 48 hours before the period: a solar counter sleeps at night.
- Energy is the sum of `change` from `recorder/statistics_during_period`: hourly rows up to the last midnight,
  five-minute rows for today, since hourly ones come up to an hour late. All meters together, at most every 5 minutes.
- The whole home comes from the lifetime counters of the same settings (`energy_sources`), as in Home Assistant's own
  dashboard: bought − sold + solar + out of the battery − into it. Not from `sensor.energy_used_today`, which is put
  together from counters that start again at midnight, each at its own moment.
- A device whose data begin after the period does says since when. Nothing is scaled up. Without data: "no data yet", last.

**What has no meter of its own** = the whole home − the devices.
- A device inside another one's meter (`included_in_stat`) is listed with a note and not subtracted twice.
- What a silent device uses, and what one used before its data begin, is in the remainder, which names those devices.
- Devices together above the home: the remainder is 0 up to 5 % over; beyond that a dash with "the home's use is
  incomplete", and no percentages. In "now" a plug may report seconds before the meter: only after a minute of it.
- No reading of the home: the list stays, without percentages and with a dash.
- A home counter whose data begin after the period does: the remainder counts, for home and devices alike, from the
  first hour all of them have, says so, and there are no percentages. The same with one that stops: until then. Only a
  solar counter may be silent, as it is at night.
- A meter that stops for more than an hour before now says until when, and is named in the remainder.
- An inner device is subtracted itself for the time its outer meter did not count.

**Percentages** are parts of the whole home in the same period.

## Parts

- `energy`: `custom:energy-devices-card`, the modules that read, sum and rank, texts, README, UPGRADE. It needs no Ramka.
- `ramka`: the input `energy_devices` (default false) and the view `devices` of the Energy page. The switch then has up to
  six entries and must fit in both orientations. Ambient does not change.

## Checks

Invented data: order, zero, silent, no power sensor, one inside another, late start, no data, kW, devices above the
total for seconds and for longer, no total, a home counter that begins inside the period or has no data, Monday, the
first of a month, both changes of the clock; settings empty, unreadable, changed while the card is open; the view absent
without its input; long German names, both orientations, light and dark.
