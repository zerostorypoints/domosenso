# climate-air: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.


## 0.4.1 (2026-12-11): any number of rooms; the seeded list in a sensor

0.3.1 to 0.4.0 kept the ids of the seeded helper groups in `input_text.climate_air_seeded`, which
holds 255 characters, and failed the render past that: a home with 13 rooms and their humidity
groups needs more and could not render. The list now lives in a new trigger-based template sensor
`sensor.climate_air_seeded` (state the number of groups, attribute `ids`), which the seed
automation sets through the event `climate_air_seeded` at the end of every run and Home Assistant
restores across a restart. The render no longer has a limit. The sensor is excluded from the
Recorder.

`input_text.climate_air_seeded` stays in this version, read only: the seed reads its ids together
with the sensor's and no longer writes it. It must stay now because the sensor is empty at the
first start of 0.4.1: without the input_text, that start would give every group its defaults again
and overwrite the values a person set. A later version removes it, once a home's sensor has the
list; that version must still read it once, or require one start on 0.4.1 or later first, so a home
coming straight from 0.4.0 or earlier does not lose the list it migrates from.

When `sensor.climate_air_seeded` does not exist or is `unavailable` (the template integration did
not load), the seed sets nothing and fires no event. The sensor and the event `climate_air_seeded`
are excluded from the Recorder.

### What a home does

- `update`, `render` and deploy. A home on 0.3.0, or a new home, gets the seed for every group once
  at the first start, as before. A home on 0.3.1 to 0.4.0 keeps its values: its groups are in the
  input_text, and the first run copies them into the sensor.
- A home stuck on 0.3.0 because of the 255 limit can update now; it keeps all its rooms.
- Do not delete `input_text.climate_air_seeded` by hand before the later version that removes it.

## 0.4.0 (2026-12-11): CO₂ above the poor limit as a home notice

climate-air raises its first home notice (SPEC-076, SPEC-078). It declares the kind
`climate-air.co2_high` in `notices.yaml` (stability `experimental`) with its `notice.co2_high.*`
texts in English, German and Polish. The package gains `sensor.climate_air_notices`, the producer
the notices hub reads. It holds one notice per room whose CO₂ reading is above
`input_number.climate_air_co2_poor`, at attention `glance` and severity `warning`, and it opens
the Ramka's Air page. A reading or limit that is not a number raises nothing. The sensor is always
rendered. Without the home inputs, or without a room whose `air` names `co2`, its list is empty. It
is excluded from the Recorder. No other entity changes.

The notice follows climate-air's own limit (default 1200 ppm), not the Ramka's
`input_number.<p>_air_co2_high`: a home that changed one of the two sees the notice and the Ramka's
own attention item at different values.

### What a home does

- `update`, `render` and deploy. Without the `notices` component nothing reads the new sensor.
- A home with the hub that wants the notice at the Ramka's value sets
  `input_number.climate_air_co2_poor` to it.

## 0.3.2 (2026-12-10): entities say what they measure

The manifest's `provides.entities` now carry `quantity` and `subject` (SPEC-076): the room
temperature and humidity entries and the air readings (CO₂, PM2.5, VOC, NOx) say what they measure
and for what. The air pattern entry is listed as one entry per reading, with pressure and the air
score on their own entry. Entity ids, rendered files and behaviour are unchanged.

### What a home does

- Nothing beyond `update`; no re-render difference is expected.

## 0.3.1 (2026-11-15): the M5Stack Unit CO2L as an air sensor

The manifest recommends the M5Stack Unit CO2L next to the Ruuvi Air, and lists the `esphome`
integration it reports through. A room's `air` with only `co2` gets only the CO₂ limits (below).

0.3.1 also carries the two entries below, merged after the `climate-air/0.3.0` tag but written as
0.3.0 entries: new helpers and a seed automation, more than a patch number suggests.

### What a home does

- Read the two entries below: they apply to a home updating from 0.3.0.
- A home adding a CO2L sets the room's `air: {co2: sensor.<node>_co2}`, then `render` and deploy.

## 0.3.1 (2026-11-15): the outside comfort range

With the home inputs' `outside`, new helpers `input_number.climate_air_outside_{temp_low,temp_high}`
(and the humidity pair with outside humidity), seeded once (tokens `outside`, `outside.humidity`)
from `outside_comfort_defaults` (20-24 °C, 40-60 %, the Ramka's widget range) and set by the reset
script.

### What a home does

- `render` and deploy. A home whose Ramka Outside widget has its own range sets
  `outside_comfort_defaults` to it before the first deploy (the seed runs once).
- The tokens `outside` and `outside.humidity` add up to 25 characters (with their commas) to the
  seed list, which an `input_text` holds to 255: a home already near the limit fails `render` with
  `climate-air: the seed list is <n> characters, input_text holds 255`. 0.4.1 lifts the limit:
  update to it instead of dropping rooms.

## 0.3.1 (2026-11-15): comfort and air thresholds

New comfort and air-limit helpers (`provides` in `component.yaml`, feature
`thresholds`), plus `script.climate_air_thresholds_reset`. They appear once the home names
`home_inputs`; nothing changes otherwise.

### What a home does

- Nothing, without `home_inputs`. With them, `render` and deploy: the seed automation sets each
  room's range once at start. Change `comfort_defaults` to move the starting range (it applies to
  rooms not yet seeded, or after the reset script).
- A home that rendered the earlier unreleased flags removes the orphaned entities
  (`binary_sensor.<room>_too_*`, `binary_sensor.<room>_air_poor`, `sensor.climate_attention`) from
  the entity registry.

## 0.3.0 (2026-11-02): component-backed assistant answers

Adds the optional version 1 assistant definition and private source bindings (SPEC-029).
Existing entities, helper values, dashboard preferences and automation actions are preserved.
The component's metadata alone does not grant the Frame app access to its data.

### What a home does

Upgrade DomoSenso tooling to a revision supporting assistant metadata **before** updating this
component; old tooling cannot install its bindings template correctly. After this version is
released, run `domosenso update climate-air --to 0.3.0` and review the normal staging/deployment plan.
Deploy the generated `domosenso/assistant/climate-air.yaml` alongside the matching inventory.
With a compatible Frame bridge, reload metadata, choose the frame in **Assistant sources**,
review the proposed sources and save the selection. Existing supported answers do not require
another APK just to change labels or thresholds. New answer types require a compatible app.

No automatic exposure or control is added. Missing metadata, permissions, fresh observations or
assessment rules produce qualified/unavailable answers. Keep old tooling and component versions
together when reverting. See [shared setup and limitations](../../docs/ASSISTANT.md).

## 0.2.0 (2026-10-21): a package with the whole home's figures

New artifact `templates/package.yaml.j2` → `packages/climate_air.yaml`; new optional inputs
`outside_weather`, `bathroom_humidity` and the room keys `indoor`, `bathroom`, `battery`; new
entities (`provides` in `component.yaml`). Nothing that existed changes.

### What a home does

- Nothing, unless it wants the package: then `domosenso add climate-air@0.2.0` (or `update`), set the
  inputs, and remove any own package that defines the same `unique_id`s (`climate_*`): Home
  Assistant refuses the second entity with a given `unique_id` ("ID ... already exists").
