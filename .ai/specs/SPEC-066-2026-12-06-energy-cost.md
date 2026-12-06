# SPEC-066 Energy cost of metered devices

Status: approved 2026-12-06 by the owner (option B, the builder-check calls included). Source: the owner of the first home asked for the cost of each 3D
print in the Ramka's print list, the cost of each dishwasher run beside the run, and history with
cost for the power meters, done generically so that any device with a measured energy reading
can be priced. The method for a device that shares a meter comes from that home's measured load
profile of a desk and a 3D printer on one meter (private note; the numbers below are generic
inferences from it, marked as such).

## Goal

Any device whose energy Home Assistant measures gets a cost in the cards that show it, without a
second list of meters and without stored cost entities.

Placement test:

1. Home Assistant has the list of metered devices (Energy preferences, "Individual devices") and
   prices energy only for grid sources. A home without a whole-home meter (a flat with a few plugs
   or in-wall modules) has no grid source and therefore no device cost in Home Assistant. The
   cards add only what Home Assistant lacks: a price for individual devices, and loads that share
   a meter with other devices.
2. A second home needs it: any home with a tariff integration (ElCom, Tibber, Nord Pool, a fixed
   price) and a metering plug.
3. The home's tariff choice and its meters stay in that home: the price entity in its home inputs,
   the meters in its own Energy preferences.

## Approaches

Considered with the owner on 2026-12-05/06:

- **A. A component `energy` that owns meters and renders cost sensors.** One place for everything,
  but its list of meters repeats Home Assistant's Energy preferences.
- **B. Home Assistant's Energy preferences as the only list of meters; the cards compute cost from
  Recorder (chosen).** Domosenso adds the price and the loads on a shared meter. Nothing new is
  stored; a meter added in Home Assistant is priced at once. Trade-off: the cost exists in the
  cards, not as an entity for automations.
- **C. B's list with rendered cost sensors.** The renderer cannot read `.storage`, so the meters
  would be listed twice again.

The owner chose B. A home that already has hand-made cost sensors removes them once the cards
show cost (the home's own step, not the catalog's).

## Sources (read at runtime, never copied)

| fact | source |
|---|---|
| the metered devices | `energy/get_prefs` → `device_consumption[].stat_consumption` (an energy statistic, normally a `total_increasing` sensor) and `name` |
| a power tile's meter | the Energy-preferences entry whose `stat_consumption` entity is on the same HA device as the tile's power entity (entity registry `device_id`); no match → no cost on that tile |
| the price | `home.energy.price` (an entity whose state is a price per energy unit); absent → the grid source's price in `energy/get_prefs` only when the grid has exactly one import with one `entity_energy_price` or `number_energy_price` (several imports, or `stat_cost` only: no fallback, the detail view says to set `home.energy.price`); neither → no cost anywhere, energy still shown |
| the currency and scale | the price entity's unit `<money>/<energy>`: energy `kWh` (×1), `MWh` (÷1000), `Wh` (×1000); money an ISO currency code, or a known subunit `ct`, `c`, `Rp.`, `Rp`, `öre`, `gr` (÷100, currency from Home Assistant's `currency` in `get_config`); anything else → no cost, energy still shown. A fixed `number_energy_price` uses Home Assistant's currency per kWh |
| energy in a range | Recorder long-term statistics of the meter's statistic: `recorder/statistics_during_period`, `types: [change]`, period `5minute` up to 2 days, `hour` up to 60 days, `day` beyond |
| the price in a range | Recorder history of the price entity (`history/history_during_period`, states only) as a step function; where states are purged, the entity's long-term hourly `mean` statistics (needs `state_class: measurement`); where neither exists, no cost for those buckets and the total is marked ≈ with the share of energy left unpriced; a fixed price is constant |
| a run of a load | Recorder history of the load's activity entity (as the print list's fallback reads it today). The print list itself may come from the printer integration's own history; an entry there is matched to the Recorder run with the same task name whose end is nearest to the entry's timestamp, within 30 minutes (what that timestamp means for each integration is checked on staging; inference until then). An unmatched entry shows no energy |
| a dishwasher run's own energy | the existing `status.dishwasher.energy` reading, already read per run by `dishwasher-data.js` |

Cost of a range = Σ over buckets (energy change in the bucket × price in force at the bucket's
start). Tariff switches fall on whole hours in the tariffs seen (inference), so hourly buckets lose
nothing there; a price that changes inside a bucket is taken at the bucket's start.

## Loads on a shared meter

A load is a device without its own meter that runs on a metered circuit with other devices, for
example a 3D printer on the desk's plug. Its energy for one run:

1. **Window**: from the activity entity's first active state (`prepare` or `running`, configurable)
   to its terminal state (`finish`, `failed`), pauses included.
2. **Window energy**: the meter's statistic change over the window (5-minute statistics, cut to
   the window; the bucket at each end is prorated by time).
3. **Baseline**: median of the meter's power (the power entity on the meter's device) over the 10
   minutes before the window; if that overlaps the previous run (its window + 10 min), the previous
   run's baseline. Once 45 minutes have passed after the end with no new run, the median of minutes
   30–45 after the end, averaged with the one before.
4. **Run energy** = window energy − baseline × window length. Cost: the run energy spread over the
   window's buckets in proportion to the gross energy of each, times each bucket's price.
5. **Shown as estimated (≈)** while the after-baseline is not yet available. If the run energy is
   ≤ 0, or no baseline can be formed, the run shows the gross window energy and cost labelled "with
   other devices".
6. **Runs older than the fine data.** Power state history and 5-minute statistics are purged on the
   same schedule (`purge_keep_days`, default 10), so an older run has only hourly statistics, too
   coarse for a baseline or for prorating a short run. Such a run shows the load's `estimate`
   (start + per hour × window length), marked ≈, when the home set one; otherwise no energy.

Expected error (inference from one home's measurements: baseline error about 10–12 W for 30–120
minute runs with before and after): ±0.01–0.03 kWh on a 1–2 hour print; overnight runs, where the
other devices change level unseen, can be off by half. An optional per-load `estimate`
(`{start_kwh, per_hour_kwh}`) lets a home that has profiled its load replace an implausible result
(off by more than `estimate.tolerance`, default 40 %) with the estimate, marked ≈.

## Inputs

Home inputs (`schemas/home-inputs.schema.json`), new optional key, ADDITIVE-ONLY:

```yaml
energy:
  price: sensor.electricity_price          # optional; per-kWh price entity
  loads:                                   # optional; devices on a shared meter
    - id: printer                          # slug
      label: 3D printer
      meter: sensor.office_desk_energy     # must be a stat_consumption in Energy preferences
      activity: sensor.printer_print_status
      active: [prepare, running, pause]    # default
      finished: [finish, failed]           # default
      estimate: {start_kwh: 0.025, per_hour_kwh: 0.12, tolerance: 0.4}   # optional
```

`render` validates the shape only (as for rooms); a meter missing from Energy preferences is a
runtime state: the card shows the load's runs without energy and says why in its detail view.

Ramka: no new inputs. It reads `home.energy` (already `uses_home: optional`). A printer in
`status.printer` is matched to the load whose `activity` equals its `entity`.

## What the Ramka shows

- **Print list** (`lib/printer.js`): each run gains `0.21 kWh · 0.06 CHF`, prefixed ≈ when
  estimated; the list header gains the total of the listed runs. Runs older than the Recorder's
  data show nothing extra.
- **Dishwasher** (`lib/dishwasher-dialog.js`): the cycle detail and each cycle in a day's list
  gain the cost next to the energy the appliance reported (energy × price at the run's end).
  A cycle without an energy reading shows no cost.
- **Power meters** (`power-card.js` and status power tiles, chart in `lib/air-trend-dialog.js`):
  the chart gains 7-day and 30-day ranges (statistics means; 4 h and 24 h stay on history), and
  above it the energy and cost of the visible range, for a meter in Energy preferences. Today's
  cost is not on the tile (kept calm; a later choice).
- Missing price: energy without cost. Missing meter link: power chart as today.
- Formatting: `Intl.NumberFormat` with the card's language; cost to 2 decimals (0.005 rounds to
  `< 0.01` shown as `< 0.01 CHF`), energy to 2 decimals in kWh, below 0.1 kWh in Wh.

## Code

- New `components/ramka/cards/lib/energy-cost.js`: `readMeters(hass)` (prefs + registry link,
  cached per dialog), `priceSteps(hass, price, from, to)`, `rangeCost(hass, meter, from, to)`,
  `runEnergy(hass, load, run)`; pure helpers for bucket maths and the baseline, unit-tested
  without Home Assistant. Pocket can import it later; not in this change.
- Translations `card.energy.*` in en, de, pl.
- No template entity, helper, package or Lovelace resource change; `component.yaml` gains the
  home-input documentation and a `consumes` note for `energy/get_prefs` (a websocket command, not
  entities).

## Compatibility

Ramka minor version. No input removed or renamed; homes without `home.energy` see energy where the
meter is in Energy preferences and no cost. `home-inputs.schema.json` gains `energy`
(ADDITIVE-ONLY, `docs/COMPATIBILITY.md` row for the home inputs updated). UPGRADE.md: how to point
`home.energy.price` at a tariff entity, add meters to Energy preferences, and retire hand-made cost
sensors.

## Tests

- node: `energy-cost.test.mjs` (bucket maths with a price step mid-range, prorated ends, baseline
  before/after, overlap with a previous run, estimated and fallback cases, currency parsing,
  missing price and meter); printer, dishwasher and power-card tests for the new lines; no literals.
- pytest: home-inputs schema accepts `energy`, rejects unknown keys; render with and without it.
- `catalog_check --strict`, `ha-check ramka`.
- Staging with the demo home: Energy preferences with two demo meters, a fixed price, synthetic
  print and dishwasher runs; screenshots of the three views, light and dark, at tablet size.

## Out of scope

Cost entities for automations; Pocket; a monthly bill with fixed fees; devices with their own
meter inside another meter's total (Home Assistant's `included_in_stat`) beyond reading it; holiday
tariffs a price integration does not publish.

## Decided after the builder check (the author's calls, open to the owner)

- Price older than its state history: long-term hourly means, else unpriced and marked ≈.
- Grid-source fallback only for a single import price.
- Price units: kWh, MWh, Wh; ISO codes and a short list of subunits; anything else unpriced.
- Print-list entries from the printer integration are matched to Recorder runs by task name and
  nearest end within 30 minutes.
- Runs older than the fine data: the load's estimate, or nothing.

Verified: the ElCom price entity reports `CHF/kWh` with `state_class: measurement`. Inference until
staging: what the printer integration's history timestamp marks (start, end or upload).
