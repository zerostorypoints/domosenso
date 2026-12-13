# climate-air: field notes

What a home needs to know beyond `component.yaml`.

## Ruuvi Air (`ruuvitag_ble`)

- **Through classic ESP32 proxies only data format 6 arrives.** The Atom Lite proxies are Bluetooth
  4.2 and do not receive extended advertising, so the format with PM1, PM4 and PM10 never reaches
  Home Assistant: PM2.5, CO₂, VOC, NOx, temperature, humidity and pressure do. A proxy that
  receives extended advertising would get the rest *(inference, not tested)*.
- VOC and NOx indices need about 24 hours after power-on to calibrate; no alerts on them before.
- Entities to adjust after discovery: the illuminance entity exists but the production Air has no
  light sensor (disable it); `indoor_air_quality_score` and `signal_strength` are disabled by the
  integration. The score matches the Ruuvi app's "Air Quality /100"; enable it by hand for the
  Ramka's air page.

## M5Stack Unit CO2L (`esphome`)

- **A room with CO₂ only.** The unit (a Sensirion SCD41) hangs from an Atom Lite running ESPHome;
  wiring, firmware and a printable stand are in the device guide `devices/m5stack-unit-co2l.md`.
  Give the room's `air` just `co2`: the thresholds seed the CO₂ limit and nothing for the readings
  the unit lacks (score, PM2.5, VOC, NOx).
- The unit also reports temperature and humidity, warmed by the Atom next to it. Keep the room's
  `climate` on its Tapo sensor; use the unit's readings only where the room has nothing else
  *(inference: the offset was not measured)*.

## Tapo sensors (`tplink`)

- The TP-Link account is entered in Home Assistant's UI; the hub is then polled on the home network.
- Battery and signal-strength entities are disabled by default. Check an entity's `disabled_by`
  before putting it on a dashboard.

## The package (0.2.0)

- **Leave a room out of the indoor figures** with `indoor: false`: a glazed porch or winter garden
  whose windows are often open pulls the average towards the outside. It still counts for the
  lowest battery and, with `bathroom: true`, for the bathroom flag.
- **Long-term statistics** come with `state_class: measurement` on every figure (5-minute and hourly
  min / mean / max), kept regardless of the recorder's `purge_keep_days`.
- **The most humid room's state is the room's `label`**, so set the labels the household wants to
  read. `—` when no room has a value.
- **Lowest sensor battery** reads the `battery` sensors of the rooms; Tapo hides them by default, so
  enable each one first (above).
- **Outside** comes from a weather entity's current conditions (`outside_weather`). A home with its
  own outdoor sensor sets `outside.temperature` instead; the difference sensor then uses it.

## Thresholds

Needs `home_inputs`: the home names its rooms, each with `climate` (and optionally `air`). Without
them nothing below is rendered.

- **Helpers.** Per room with climate, `input_number.climate_air_<room>_temp_low` / `_temp_high`
  (and `_humidity_low` / `_humidity_high` when the room has a humidity sensor); per air reading in
  use, `input_number.climate_air_<reading>_fair` / `_poor`.
- **Defaults.** Rooms start at `comfort_defaults` (20-24 °C, 40-60 % unless the home sets them);
  air limits start at the catalog's per-reading defaults. A seed automation gives each room or
  reading its defaults once, at start; a value a person sets stays, and a room added later is
  seeded without touching the others.
- **Outside.** With the home inputs' `outside` block, `input_number.climate_air_outside_temp_low` /
  `_temp_high` (-40 to 50 °C), and `_humidity_low` / `_humidity_high` (0 to 100 %) when outside has
  a humidity sensor; seed groups `outside` and `outside.humidity`, so `outside` is no room id.
  The helpers' names are English whatever the home's language: the group's name is the literal
  `Outside` (`Outside comfort temperature low`, ...), where a room's group takes the room's name.
  They start at `outside_comfort_defaults`: **20-24 °C, 40-60 %**, the Ramka's Temperature widget
  range (`cards/lib/climate-widgets.js` `COMFORT`), which its Outside widget reads until its own
  settings set one. A home that set a range on its Ramka Outside widget gives those values in
  `outside_comfort_defaults` (or sets the helpers once), as the helpers do not read the Ramka.
- **Air defaults** (fair / poor): score 80 / 60 (lower is worse), co2 800 / 1200, pm2_5 15 / 35,
  voc 150 / 250, nox 20 / 150.
- **Levels.** The helpers are the shared thresholds; apart from the notice below nothing is derived
  from them here. The cards that show a reading compute its level: good, fair or poor, and a comfort
  reading outside its range is poor with a side, low or high.
- **Reset.** `script.climate_air_thresholds_reset` sets every helper back to its default.
- **The seeded list (0.4.1).** The seed remembers which groups it has seeded in
  `sensor.climate_air_seeded`: state the number of groups, attribute `ids` the list. The seed fires
  the event `climate_air_seeded` with the whole list at the end of every run, and Home Assistant
  restores the attribute after a restart. The list has no length limit, so any number of rooms
  renders (0.3.1 to 0.4.0 kept it in an input_text of 255 characters and failed the render past
  it). An id no longer in the inputs drops out of the list at the next run. The sensor and the
  event are excluded from the Recorder.
- **What counts as seeded:** the sensor's `ids` when it is a list of texts, plus the ids in the
  legacy `input_text.climate_air_seeded` (the 0.3.x list, read but no longer written). A restored
  `ids` that is anything else counts as empty.
- **A lost list seeds again.** When the sensor exists but its stored list is lost (Home Assistant's
  restore-state file lost or reset), the next run seeds every group not in the legacy list and
  overwrites the values a person set there. A home that began on 0.3.0 or on 0.4.1 has an empty
  legacy list, so every group is seeded again; a home upgraded from 0.3.1 to 0.4.0 keeps its
  groups from then and loses only those added since that upgrade. Note values that differ from
  the defaults, or restore them after such a loss.
- **Without the sensor nothing is seeded.** When `sensor.climate_air_seeded` does not exist (the
  template integration did not load, the entity was deleted) or is `unavailable`, the seed stops
  before setting any helper and fires no event. A new home seeds: its sensor exists, `unknown`,
  once the template platform has loaded.

## Notices (0.4.0)

climate-air raises one kind of home notice (SPEC-076, SPEC-078), declared in `notices.yaml`; the
notices hub (component `notices`) reads it from `sensor.climate_air_notices`.

- **`climate-air.co2_high`**, one per room (`climate-air.co2_high/room:<room id>`), while the room's
  CO₂ reading is above `input_number.climate_air_co2_poor`. Severity `warning`, attention `glance`;
  it opens the Air page. Its text has the room's name, the reading and the limit; its facts are the
  reading (`co2`) and the helper (`limit`).
- A reading or a limit that is `unavailable` or not a number raises nothing. A notice whose reading
  falls back to the limit or below leaves the list.
- `since` survives a restart: the sensor keeps the start of each notice in its attribute `started`,
  and keeps it while the room's reading or the limit is not a number (a dropout, a sensor or the
  helper still unavailable after a restart): nothing is raised then, and each room's stored start
  stays. It leaves when a reading is back at the limit or below; a stored start that is not a time
  with a zone is not used, and the notice starts at the evaluation.
- It re-evaluates on start, every minute and when a CO₂ reading or the limit changes; each
  evaluation sets `updated`, and `stale_after` is ten minutes later.
- Without the home inputs, or without a room whose `air` names `co2`, the sensor is still there,
  with `0` and an empty list, so the hub does not report it as missing.
- **Two CO₂ limits.** The notice follows this helper; the Ramka's attention item and Air page follow
  the Ramka's `input_number.<p>_air_co2_high`. Both default to 1200 ppm.
- The sensor is excluded from the Recorder: its notices change every minute.
