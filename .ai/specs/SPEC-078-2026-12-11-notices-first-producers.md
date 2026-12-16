# SPEC-078: The first notice producers and the Ramka NG notice centre

- **Status:** draft, awaiting the maintainer's approval
- **Source:** the design `docs/superpowers/specs/2026-12-10-home-notices-design.md` (sections *Today's
  sources as notices*, *Order of work*, *Open question for the maintainer*, as amended on 2026-12-11),
  [SPEC-076](SPEC-076-2026-12-10-home-notices.md) (the notice and `notices.yaml`) and
  [SPEC-077](SPEC-077-2026-12-10-notices-hub.md) (the hub), the contracts this spec builds on. Plan:
  `docs/superpowers/plans/2026-12-11-notices-first-producers.md`.

## Goal

The component that owns a measurement and its limit raises the notice about it: `climate-air` for CO2
in a room, `plants` for a dry plant, `weather` for an official warning and strong wind. The Ramka
raises only its own three kinds (the tablet's charger, a contact open past its limit, the dishwasher's
rinse aid) and is otherwise a surface: Ramka NG's pill, rail dots and notice centre read the hub and
let a person snooze or dismiss. A home without the hub sees Ramka NG as today.

The owner ruled on 2026-12-11 that a component raises its own notices from its own limits, as a device
with a limit triggers itself and not the gateway above it. The design had the Ramka emit every
attention item as a notice first and the domain components take them over later; that order is
dropped (the design's *Order of work*, amended).

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant has no notice that a component raises from its own limit and that every surface reads
   the same way.
2. Every home with these components needs the same: **the components** that own the limits
   (`climate-air`, `plants`, `weather`) and **the Ramka** for what is its own.
3. The home keeps its limits: climate-air's air helpers, each plant's `min_moisture`, weather's wind
   levels and its `warnings` input.

## Devices and integrations

None new. Each producer reads its own component's helpers and inputs; no producer reads an entity of
the Ramka.

## Inputs

None new. The limits are the components' existing ones:

| component | limit |
|---|---|
| `climate-air` | `input_number.climate_air_co2_poor` (default 1200 ppm); present only with the home inputs (feature `thresholds`). The air rooms are the home rooms with an `air` block; the room id is the home's room id |
| `plants` | the plant's `min_moisture` (attribute `domosenso_bands` on `plant.<plant>`) |
| `weather` | `sensor.weather_wind_level` (`calm`, `breezy`, `strong`, `gale`; attribute `judged`, km/h) and `sensor.weather_warnings` (the number of warnings; attribute `warnings`, most severe first; only with the `warnings` input) |
| `ramka` | today's attention rules (the charger's 1800 s delay, a contact's `open_limit`, the dishwasher's rinse aid) |

## The producers

Each producer is the carrier of SPEC-077: `sensor.climate_air_notices`, `sensor.plants_notices`,
`sensor.weather_notices`, `sensor.ramka_notices`. State the number of notices; attributes `component`
(the component id) and `notices` (the list). A trigger-based template sensor that re-evaluates on Home
Assistant start, every minute, and when a reading or limit it judges changes.

- A component that declares `notices` always renders its producer, with an empty list when it has
  nothing to judge (no thresholds, no plant in soil, no `warnings` input and calm wind): the hub reports a missing
  producer as `producer_unavailable`.
- `since` of an active notice survives a restart: the producer keeps `started: {<notice id>: <iso
  time>}` in its own attributes and reads it through `this`, as `sensor.<p>_attention` does. A restored
  entry counts only when it is a string that matches the notice schema's timestamp with a time zone and
  parses; otherwise the notice starts at the evaluation.
- A reading or limit that is `unavailable` or not a number raises nothing. While it is not a number the
  producer judges nothing new: a kept `started` entry stays (so `since` outlives a dropout or a sensor
  or helper still unavailable after a restart), and it goes only when a readable value says the cause
  ended.
- Every notice carries `notice: 1`, `revision: 1`, `status: active`, `attention: glance`,
  `certainty: observed` and `group: <kind id>`. `updated` is the time of the evaluation (the trigger's
  stamp); `time.stale_after` is `updated` plus the kind's `stale_after`. A producer that evaluates every
  minute is never stale; one that stops is marked stale and then dropped by the hub (SPEC-077, rules 2
  and 4).
- A notice whose cause ended leaves the list and its `started` entry is dropped; it is not emitted as
  `resolved`.
- `sensor.ramka_notices` sits in the trigger block of `sensor.<p>_attention` and runs the same rules
  with the same delays. Only the entries with keys `charger`, `contact_*` and `dishwasher` become
  notices. It keeps its own `started`, not the attention sensor's, so at the first deploy a cause
  already running restarts its clock once (its delay counts again from then).
- As `binary_sensor.weather_warning` (`delay_off` 15 min), a weather notice stays 15 minutes after its
  cause ends; the producer keeps `held: {<notice id>: <iso time its cause ended>}`.
- All official warnings share the notice id `weather.warning`, and `strong` and `gale` share
  `weather.wind`, while the hub keeps a dismissal as long as `since` is unchanged. So a rise in level
  (`yellow` < `orange` < `red`; `strong` < `gale`) starts a new `since`, and a fall keeps it; the
  producer keeps `levels: {<notice id>: <last level>}`, restored only when it is one of the kind's
  levels.
- Every producer is excluded from the Recorder: its notices change every minute.

`started`, `held` and `levels` are the producer's own bookkeeping, not a contract.

## The kinds

Every kind: class `condition`, `stability: experimental`, `revision: 1`, attention ceiling `glance`,
`certainty: [observed]`, `attention_legacy: null`, `stale_after: PT10M`, one `open` action whose `id`
is `open`. Text keys `notice.<name>.title`, `notice.<name>.body` and `notice.<name>.short` per kind, in
`en`, `de` and `pl`, where `<name>` is the kind id after the dot.

| kind | owner's rule | subject | severity | `open` action | facts |
|---|---|---|---|---|---|
| `climate-air.co2_high` | a room's CO2 reading above `input_number.climate_air_co2_poor` | room (the home room id) | warning | page `air` | `co2` (quantity `co2`), `limit` (state) |
| `plants.dry` | a plant in soil with moisture below its `min_moisture` (`domosenso_bands`); never hydroculture | plant (object id) | info | page `plants` | `moisture` (quantity `soil_moisture`), `limit` (state) |
| `weather.warning` | `sensor.weather_warnings` above 0 | home | warning; critical for a red warning | page `climate`, sheet `warnings` | none |
| `weather.wind` | `sensor.weather_wind_level` `strong` or `gale` | home | warning | page `climate`, sheet `warnings` | `wind` (quantity `wind`) |
| `ramka.charger` | today's attention rule, 1800 s delay | device (`tablet`) | warning | page `status` | `battery`, `charger` (states) |
| `ramka.contact_open` | a status contact with `open_limit`, open that long | device (object id) | info | page `status` | `state` |
| `ramka.dishwasher_rinse_aid` | today's attention rule | device (`dishwasher`) | info | page `status` | `state` |

Notice ids follow SPEC-076: `climate-air.co2_high/room:<room id>`, `plants.dry/plant:<object id>`,
`weather.warning`, `weather.wind`, `ramka.charger/device:tablet`, `ramka.contact_open/device:<object
id>`, `ramka.dishwasher_rinse_aid/device:dishwasher`.

- `climate-air.co2_high`: text vars `room` (the room's name, or the room id when the room has no
  name), `value`, `limit`.
- `plants.dry` is immediate, as the plant's own `problem` state and the Plants page are. The push of
  `automation.plants_need_water` keeps its `dry_for` and its hours. Text vars `plant` (the plant's
  friendly name), `room` (empty for a plant without a room), `value`, `limit`.
- `weather.warning` takes its text vars (`event`, `level`) and `time.expires` from the most severe
  warning, the first of `warnings`. Its severity is `critical` when that warning's level is `red`,
  otherwise `warning`; the kind declares both. It carries `because` the level (`yellow`, `orange`,
  `red`), like the wind's; the kind declares the three reasons.
- `weather.wind` carries `because: [strong]` or `[gale]`; the kind declares both reasons. Its `wind`
  fact is the judged speed in km/h.
- The Ramka's kinds take the vars of today's attention item.

A fact without a quantity is an observed state and names its `entity` (SPEC-076): `limit` names the
helper (`input_number.climate_air_co2_poor`) or the plant (`plant.<plant>`), `battery` and `charger` the
tablet's sensors, `state` the contact or the dishwasher's rinse aid entity.

## The notice centre in Ramka NG

### Hub mode and the fallback

The NG card reads three new config keys, rendered by `components/ramka/templates/_ng-app.jinja`:

| key | default |
|---|---|
| `notices` | `sensor.domosenso_notices` |
| `notices_respond` | `script.domosenso_notice_respond` |
| `notices_strings` | `/local/domosenso/notices/<lang>.json`, `<lang>` the card's language |

The card is in hub mode when all of these hold:

1. Home Assistant has a state for the configured `notices` entity;
2. its attribute `kinds_index` is a number;
3. the strings file of the card's language is loaded.

Otherwise it is in legacy mode and draws from `sensor.<p>_attention` exactly as today. The card loads
the strings file again when `kinds_index` changes; while that load runs, and when it fails, the card
keeps the strings it loaded last. A first load that fails, with no strings loaded before, is legacy
mode.

In hub mode a legacy attention item stays while the hub's strings hold no entry for the component that
owns its family: the CO2 items (`air_*`) `climate-air`, the plant items (`plant_*`) `plants`, the
weather item (`weather`) `weather`, the charger, contact and dishwasher items (`charger`, `contact_*`,
`dishwasher`) `ramka`. Such an item is counted by the pill, marks its rail dot and is listed in the
active part after the hub's notices, as a legacy item (no Later or Dismiss). So a home that adds the hub
before one of the owners loses no item.

### The centre's rules, in hub mode

- **The pill** counts the notices with `hub.hidden` false and `hub.attention` at least `glance`, in the
  hub's order. With one such notice the pill leads to its page and opens its sheet over it when both
  exist, to the sheet alone when the page is not available on that screen, and to the list with
  neither; with several it opens the list.
- **A rail dot** marks the page of the first `open` action of such a notice; dots do not count.
- **The list** has three parts, each with its title, an empty part without one:
  - active: `hub.hidden` false and `hub.attention` at least `glance`;
  - quiet: `hub.hidden` false and `hub.attention` `silent`;
  - hidden: `hub.hidden` true, without buttons. A snoozed notice shows the time of
    `hub.hidden_until`; a dismissed one (`hub.hidden_until` `null`) says it is hidden until it ends,
    with a translation key of its own.
- **Responses** offered for a notice of class `condition`: `snooze` (the hub's 15 minutes) and
  `dismiss`, sent through the script of `notices_respond` with `id`, `response`, `occurrence` when the
  notice has one, `revision`, and `surface` the screen's id.
- A notice with `hub.stale` true is marked. A line's meta names its `because` reasons, translated by
  `notice.<name>.because.<reason>` of the kind's component (the kinds' `reasons_prefix` by the
  catalog's convention; the card reads the strings, not the kinds); a reason without a string shows
  nothing.
- A response the hub rejects, or one it has not shown after 30 seconds, gives the line its buttons
  back and says so in a toast.
- **Entry without a pill**: a bell button in the Dashboard header, in the chip colour, shown only while
  the quiet or the hidden part is not empty and the pill is not shown. The Controls page keeps a
  dedicated shortcut even with an empty centre or an active pill. A tap on the pill can navigate
  straight to a device, while the shortcut always opens the centre. Never in Ambient.

The sheet `warnings`, which both weather kinds open, lists the wind level's line first when the level
is `strong` or `gale`, then every official warning, also in a home without the `warnings` input. With
neither (the producer holds a notice 15 minutes after its cause ended), in hub mode, its lines are the
hub's weather notices, each its title and body; so it is not empty while a weather notice exists.

Text comes from the strings file: a key is resolved within the strings of the component named by the
notice's `kind`; `short` falls back to `title`. A line's `open` target is the notice's first `open`
action. In legacy mode the centre lists the attention items without response buttons.

## The two CO2 limits

With the hub, a CO2 notice fires at `input_number.climate_air_co2_poor`, not at the Ramka's
`input_number.<p>_air_co2_high`. Both default to 1200 ppm; a home that changed one sees the pill at the
other value. The Ramka's Air page still colours by its own helper. The Ramka's `UPGRADE.md` says so.
The same holds for a dry plant: the notice follows the plant's `min_moisture` in `domosenso_bands`,
while a Ramka that lists plants in its own inputs judges its attention item by the `min_moisture` given
there.

The producers judge their owners' lists, not the Ramka's. A room the Ramka's `air` list watches but
whose home room gives no `air.co2`, or a plant the Ramka lists but the plants component has no
`min_moisture` for, raises nothing once its owner's producer is present (its legacy item is no longer
drawn, see the fallback above). A home adding the hub checks both lists.

## Artifacts and layers

| Artifact | Layer | Rendered when |
|---|---|---|
| `notices.yaml` and the `notice.*` strings of `climate-air`, `plants`, `weather`, `ramka` | catalog | always |
| the producer sensor in the component's package | managed | the home installs the component |
| `domosenso/notices/<component id>.json` and the index (SPEC-077) | managed | the home installs one of these components |
| the NG card's config keys above | managed | the home renders Ramka NG |
| the Recorder exclusion of each producer (`recorder: exclude: entities:` in its package) | managed | with the producer |

## Compatibility

Additive. Each of the four components gains one sensor and declares `notices`; no entity is removed or
changed. `sensor.<p>_attention` keeps its state and its `items` and `started` attributes byte for byte.
It does not become a view of the hub: it stays as it is, serves homes without the hub, and is deprecated
later by the protocol of `docs/COMPATIBILITY.md`. No `ramka.air_co2` or `ramka.plant_dry` kind is
created.

A home that renders one of these components gets the index of SPEC-077 for the first time. A home
without the `notices` component sees Ramka NG as today. The card cannot tell a stale index: it falls
back to legacy mode only when the hub entity, a numeric `kinds_index` or the strings are missing.

Versions, each with an `UPGRADE.md` entry: `climate-air` 0.4.0, `plants` 0.7.0, `weather` 0.4.0,
`ramka` 0.41.0.

## Stability

Levels of `docs/COMPATIBILITY.md`.

| surface | level |
|---|---|
| Entity ids `sensor.climate_air_notices`, `sensor.plants_notices`, `sensor.weather_notices`, `sensor.ramka_notices`, their state and attributes `component` and `notices` | ADDITIVE-ONLY |
| The seven kinds above | their own `stability`: `experimental` |
| NG card config keys `notices`, `notices_respond`, `notices_strings` | STABLE |

## Tests

- Render tests per component: the producer judges only its own entities and helpers; it exists with an
  empty list when there is nothing to judge; `since` comes from `started`; a hydroculture plant raises
  nothing; a red warning is critical; a weather notice is held 15 minutes; `automation.plants_need_water`
  and `sensor.<p>_attention` render as before.
- `tests/test_notices.py`: an example notice of each kind validates against its kind.
- `tools/notices-hub-check.py` in a running Home Assistant with the demo home: CO2 above the `poor`
  helper gives `climate-air.co2_high` through the hub at `glance`; raising the helper removes it; `since`
  survives a restart; `dismiss` hides it; a dry plant gives `plants.dry`; a `gale` gives `weather.wind`.
- `node --test` suites of the NG card for the fallback rule, the key resolution and the centre's rules;
  browser scenes of the centre in hub and legacy mode.
- `catalog_check`, `tests/test_docs.py` and `tools/agents_check.py` for this spec and
  `docs/COMPATIBILITY.md`.

## Out of scope

- More kinds from the same owners: PM2.5, VOC and NOx over their `poor` limit, a room outside its
  comfort range, `binary_sensor.bathroom_humidity_high`, a silent plant sensor.
- A component for openings and one for appliances, which then take `ramka.contact_open` and
  `ramka.dishwasher_rinse_aid`.
- The `timers` producer.
- The classic Ramka reading the hub.
- The Ramka's Air page reading climate-air's limits instead of its own helper.
- The Ramka's on-screen health conditions.
- `interrupt` and `alarm` presentation (no kind here is above `glance`); `act` actions.

## Open questions

None.
