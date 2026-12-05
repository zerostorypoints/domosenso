# Energy cost of metered devices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Ramka shows energy and cost for power meters (7/30-day ranges), each 3D print and each dishwasher run, with Home Assistant's Energy preferences as the only list of meters.

**Architecture:** One card library, `components/ramka/cards/lib/energy-cost.js`, holds pure maths (price units, buckets, baseline) and thin Home Assistant readers (`energy/get_prefs`, Recorder statistics and history). The dashboard template passes the home inputs' `energy` section into the status and power cards; the chart, print list and dishwasher dialog call the library. Nothing is stored.

**Tech Stack:** plain ES modules, node test runner with happy-dom, Jinja templates rendered by `tools/domosenso_render.py`, JSON Schema, pytest.

**Spec:** `.ai/specs/SPEC-066-2026-12-06-energy-cost.md` (approved 2026-12-06).

## Global Constraints

- No entity, helper, package or Lovelace resource is added; nothing is written to Home Assistant.
- Meters: only `energy/get_prefs` → `device_consumption[].stat_consumption`. Never a list in inputs.
- Price: `home.energy.price`; else the grid's single import price; else no cost (energy still shown).
- Units: energy `kWh` ×1, `MWh` ÷1000, `Wh` ×1000; money an ISO code, or subunit `ct`, `c`, `Rp.`, `Rp`, `öre`, `gr` ÷100 with HA's `currency`; anything else → no cost.
- Statistics period: `5minute` for ranges ≤ 2 days, `hour` ≤ 60 days, `day` beyond.
- Load run: baseline median 10 min before; after-baseline minutes 30–45 after, available once 45 min passed; overlap → previous run's baseline; net ≤ 0 or no baseline → gross labelled "with other devices"; runs older than fine data → `estimate` (≈) or nothing; estimate tolerance default 0.4.
- Defaults: `active: [prepare, running, pause]`, `finished: [finish, failed]`; list-entry match by task name, nearest end, within 30 min.
- Strings only via `card.*` keys in en, de, pl (Swiss German `ss`; Polish without calques); `no-literals.test.mjs` must pass.
- Formatting: `Intl.NumberFormat`; cost 2 decimals, a non-zero cost below 0.005 shown as `< 0.01 <cur>`; energy kWh 2 decimals, below 0.1 kWh in Wh.
- Ramka version 0.32.0 → 0.33.0; home-inputs schema change is ADDITIVE-ONLY.
- Fictional examples only (Alex and Sam's demo home); `test_privacy` must pass.
- `tools/check-all.sh` green before every commit.

## Review Focus

1. A meter whose `stat_consumption` is an external statistic (`domain:name`, not an entity) — expect: listed for ranges, never linked to a power tile, no crash (Task 3 test `readMeters keeps external statistics unlinked`).
2. A price entity that is `unavailable` or `unknown` for part of a range — expect: those buckets unpriced, total marked ≈ with the unpriced share (Task 2 test `rangeCost leaves unavailable price buckets unpriced`).
3. A counter reset inside a range (`change` negative in one bucket, e.g. a meter replaced) — expect: that bucket counted as 0, not subtracted (Task 2 test `negative bucket change counts as zero`).
4. A print still running when the list opens — expect: no energy shown for it, nothing thrown (Task 5 test `running print shows no energy`).
5. A Home Assistant user without admin rights calling `energy/get_prefs` — expect: on error, the card behaves as with no meters (Task 3 test `readMeters returns empty on error`).

---

### Task 1: Home inputs `energy` section

**Files:**
- Modify: `schemas/home-inputs.schema.json`, `docs/COMPATIBILITY.md` (the `uses_home` row: add `energy`), `examples/demo-home/home.inputs.yaml`
- Test: `tests/test_home_inputs_schema.py`

**Interfaces:**
- Produces: home inputs key `energy: {price?: entity id, loads?: [{id: slug, label: str, meter: entity id, activity: entity id, active?: [str], finished?: [str], estimate?: {start_kwh: number ≥ 0, per_hour_kwh: number ≥ 0, tolerance?: number 0–1}}]}`, `additionalProperties: false` at each level.

- [ ] **Step 1: Write the failing tests** `test_energy_section_accepted` (the spec's YAML example validates), `test_energy_unknown_key_rejected` (`energy: {tariff: x}` fails), `test_energy_load_requires_meter_and_activity`.
- [ ] **Step 2: Run** `uv run pytest tests/test_home_inputs_schema.py -q` — expect the three to FAIL.
- [ ] **Step 3: Add `energy` to the schema**; add to the demo home inputs `energy: {price: sensor.electricity_price, loads: [{id: printer, label: 3D printer, meter: sensor.office_desk_energy, activity: sensor.printer_print_status}]}` and matching demo states in `examples/demo-home/states.yaml` (price `0.30`, unit `EUR/kWh`).
- [ ] **Step 4: Run** the same pytest and `uv run pytest tests/test_render_home.py tests/test_ramka_home.py -q` — PASS.
- [ ] **Step 5: Commit** `Home inputs: optional energy section (SPEC-066)`.

### Task 2: Pure maths in `energy-cost.js`

**Files:**
- Create: `components/ramka/cards/lib/energy-cost.js`, `components/ramka/cards/lib/energy-cost.test.mjs`

**Interfaces:**
- Produces:
  - `parsePriceUnit(unit: string, haCurrency: string) → {currency: string, factor: number} | null` (factor converts the entity's number to currency per kWh).
  - `priceSteps(rows: [{t: ms, s: string}], start: ms, factor) → [{from, to, price: number|null}]`.
  - `rangeCost(buckets: [{start: ms, change: number}], steps) → {kwh, cost: number|null, unpricedKwh}`.
  - `prorate(buckets, from, to, bucketMs) → [{start, change}]` (cuts end buckets by time share).
  - `median(values: number[]) → number|null`.
  - `runNet({grossKwh, hours, before: W|null, after: W|null, estimate?}) → {kwh, kind: "net"|"provisional"|"gross"|"estimate"}`.

- [ ] **Step 1: Write the failing tests**:
  - `parsePriceUnit("CHF/kWh","EUR")` → `{currency:"CHF", factor:1}`; `("EUR/MWh","EUR")` → factor `0.001`; `("Rp./kWh","CHF")` → `{currency:"CHF", factor:0.01}`; `("ct/kWh","EUR")` → factor `0.01`; `("€/kWh","EUR")` → `null`; `("CHF/Wh","CHF")` → factor `1000`.
  - `rangeCost` with buckets 0.5 kWh at 05:00 and 0.5 kWh at 06:00, price steps 0.27 until 06:00 and 0.34 after → cost `0.305`, kwh `1`.
  - `rangeCost leaves unavailable price buckets unpriced`: one bucket under `price:null` → `unpricedKwh` equals its change, cost sums the rest.
  - `negative bucket change counts as zero`.
  - `prorate`: a 5-min bucket of 0.06 kWh cut to its last 2 min → 0.024.
  - `runNet`: gross 0.30 kWh, 1.5 h, before 60 W, after 40 W → `{kwh: 0.225, kind:"net"}`; after null → `kind:"provisional"`, kwh `0.21`; before 300 W → `kind:"gross"`, kwh `0.30`; estimate `{start_kwh:0.025, per_hour_kwh:0.12}` and net 0.30 vs estimate 0.205 (off > 40 %) → `{kwh:0.205, kind:"estimate"}`.
- [ ] **Step 2: Run** `node --test components/ramka/cards/lib/energy-cost.test.mjs` — FAIL.
- [ ] **Step 3: Implement** the six functions; baseline average = mean of before and after when both exist.
- [ ] **Step 4: Run** again — PASS.
- [ ] **Step 5: Commit** `ramka: energy and cost maths (SPEC-066)`.

### Task 3: Home Assistant readers

**Files:**
- Modify: `components/ramka/cards/lib/energy-cost.js`, its test

**Interfaces:**
- Consumes: Task 2 functions.
- Produces:
  - `readMeters(hass) → Promise<[{stat: string, name: string, entity: string|null, deviceId: string|null}]>` (cached per `hass.connection` for 60 s; `[]` on any error).
  - `meterForPower(hass, meters, powerEntity) → meter|null` (same `device_id` in `hass.entities`).
  - `readPrice(hass, energyConfig, haCurrency) → Promise<{entity?: string, fixed?: number, currency, factor}|null>` (grid single-import fallback).
  - `meterRange(hass, meter, price, start, end) → Promise<{kwh, cost: number|null, currency, unpricedKwh}>` (statistics `change` with the period rule; price from history, else hourly `mean` statistics of the price entity).
  - `loadRuns(hass, load, start, end) → Promise<[{from, to, finished: bool}]>` from the activity entity's history.
  - `runEnergy(hass, load, meter, price, run) → Promise<{kwh, cost, currency, kind}|null>` (5-minute statistics + power history for the baselines; older than fine data → estimate or null).

- [ ] **Step 1: Write the failing tests** with a fake `hass.callWS` keyed on `type`: `readMeters keeps external statistics unlinked` (`stat_consumption: "tibber:energy"` → `entity: null`); `readMeters returns empty on error`; `meterForPower matches by device`; `readPrice falls back to the single grid price` and `readPrice gives null with two import prices`; `meterRange uses 5minute for 1 day and hour for 7 days` (assert the `period` sent); `runEnergy overlapping previous run reuses its baseline`; `runEnergy older than fine data uses estimate`.
- [ ] **Step 2: Run** the test file — FAIL.
- [ ] **Step 3: Implement** the six readers.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `ramka: read meters, prices and runs from Home Assistant (SPEC-066)`.

### Task 4: Formatting and translations

**Files:**
- Modify: `components/ramka/cards/lib/energy-cost.js`, `components/ramka/translations/{en,de,pl}.json`, tests

**Interfaces:**
- Produces: `formatEnergy(locale, kwh) → string`, `formatCost(locale, cost, currency) → string`, `energyLine(locale, t, {kwh, cost, currency, kind}) → string` (`≈ ` prefix for `provisional`/`estimate`, suffix `card.energy.withOthers` for `gross`). Keys: `card.energy.withOthers`, `card.energy.unpriced` (`{share}`), `card.energy.range` (`{energy}`, `{cost}`), `card.energy.total`, `card.energy.noMeter`, `card.energy.noPrice`.

- [ ] **Step 1: Tests**: `formatEnergy("en", 0.05)` → `"50 Wh"`; `formatEnergy("pl", 0.214)` → `"0,21 kWh"`; `formatCost("de-CH", 0.004, "CHF")` → `"< 0.01 CHF"`; `energyLine` with kind `estimate` starts with `"≈ "`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** and add the keys in three languages. **Step 4: Run** this test and `node --test components/ramka/cards/no-literals.test.mjs` — PASS.
- [ ] **Step 5: Commit** `ramka: energy and cost text (SPEC-066)`.

### Task 5: Print list

**Files:**
- Modify: `components/ramka/cards/lib/printer.js` (`openPrinter`, `historyRow`, `readHistory`), `components/ramka/cards/status-card.js` (pass `energy` to `openPrinter`), test `components/ramka/cards/lib/printer.test.mjs`

**Interfaces:**
- Consumes: `readMeters`, `readPrice`, `loadRuns`, `runEnergy`, `energyLine`.
- Produces: `openPrinter({... , energy})` where `energy` is the card config's `energy` section; the load is the one whose `activity === item.entity`.

- [ ] **Step 1: Tests**: `print rows show energy when a load matches` (row text contains `"0.21 kWh · 0.06"`); `entries match runs by name within 30 minutes` (an entry 40 min off gets no energy); `running print shows no energy`; `header shows the total of listed runs`; `no energy section leaves the list unchanged` (existing snapshot passes).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**: after the list renders, fill each row's energy asynchronously (the list never waits on energy). **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `ramka: energy and cost of each print (SPEC-066)`.

### Task 6: Dishwasher cost

**Files:**
- Modify: `components/ramka/cards/lib/dishwasher-dialog.js` (the `MEASUREMENTS` rendering around line 286), `status-card.js` (pass `energy`), test `dishwasher-dialog.test.mjs` (create if absent next to it)

**Interfaces:**
- Consumes: `readPrice`, `priceSteps`, `formatCost`.
- Produces: the reading `energy` line becomes `"<energy> · <cost>"` when a price exists at the run's end.

- [ ] **Step 1: Tests**: `cycle detail shows cost next to energy` (energy `0.9 kWh`, price 0.30 → `0.27`); `cycle without energy shows no cost`; `no price shows energy only`.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS).
- [ ] **Step 5: Commit** `ramka: cost of each dishwasher run (SPEC-066)`.

### Task 7: Power chart ranges and range cost

**Files:**
- Modify: `components/ramka/cards/lib/air-trend-dialog.js` (range buttons around line 268–316), `air-trend-data.js` (`EVENT_RANGES` stays for air; add `POWER_RANGES = {"4h","24h","7d","30d"}` and a statistics reader for 7d/30d means), `power-card.js` and `status-card.js` (pass `ranges: POWER_RANGES` and `energy`), tests `power-card.test.mjs`, `air-trend-data` test

**Interfaces:**
- Consumes: `readMeters`, `meterForPower`, `readPrice`, `meterRange`, `energyLine`.
- Produces: `openAirTrend({..., ranges?, energy?})`; without `ranges` behaviour is unchanged (air tiles).

- [ ] **Step 1: Tests**: `power chart offers 7 and 30 days`; `air chart keeps 4h and 24h only`; `7d plots hourly means from statistics` (asserts `recorder/statistics_during_period` with `period:"hour"`, `types:["mean"]`); `header shows energy and cost of the visible range`; `power tile without a meter shows no header`.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS). Button labels for days use a new key `card.trend.days` (`{days}`) in three languages.
- [ ] **Step 5: Commit** `ramka: 7- and 30-day power history with energy and cost (SPEC-066)`.

### Task 8: Template, manifest, version, upgrade notes

**Files:**
- Modify: `components/ramka/templates/dashboard.lang.yaml.j2` (status card block around line 847 and power card around 398: `energy: [[ home.energy | yaml ]]` when `home` and `home.energy`), `components/ramka/templates/_home.jinja` (doc comment), `components/ramka/component.yaml` (version 0.33.0, input notes, `consumes` note for `energy/get_prefs`), `components/ramka/UPGRADE.md`, `docs/UPGRADE_NOTES.md`, `components/ramka/README.md` (field note: put meters in Energy preferences, set the price)
- Test: `tests/test_ramka_home.py`

- [ ] **Step 1: Tests**: `test_energy_reaches_status_and_power_cards` (render demo with home inputs → both cards' config contain `energy.price: sensor.electricity_price`); `test_no_energy_without_home_inputs`.
- [ ] **Step 2–4:** run (FAIL), implement, run (PASS); then `uv run tools/catalog_check.py --strict` and `tools/ha-check.sh ramka` — `fresh: 0 errors`.
- [ ] **Step 5: Run** `tools/check-all.sh` — `all checks passed`. **Commit** `ramka 0.33.0: energy cost of metered devices (SPEC-066)`.

### Task 9: Staging evidence

**Files:** none in the repo beyond screenshots on `pr-evidence/<PR>`.

- [ ] **Step 1:** Demo staging (`docs/LOCAL_DEVELOPMENT.md`): set Energy preferences with the two demo meters through `energy/save_prefs`, import synthetic 5-minute statistics with `recorder/import_statistics`, post price and printer states for two prints and one dishwasher run.
- [ ] **Step 2:** Check what the printer integration's history timestamp marks, if a staging printer source exists; else record it as still inference in the PR.
- [ ] **Step 3:** Screenshots at 1100×720, light and dark: print list, dishwasher cycle, power chart 30 d. Push to `pr-evidence/<PR>`.
- [ ] **Step 4:** Open the PR into `main` with the spec link, the evidence and the website impact (`uv run tools/website_changes.py --base origin/main`); request the reviewers per `docs/AGENT_WORKFLOW.md`.

Home rollout (the home repository, after the tag): set `energy` in its home inputs, add meters to Energy preferences on each installation, `update ramka`, deploy, then retire its hand-made cost sensors and their dashboard cards.
