# First producers and the Ramka NG notice centre Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The components that own a measurement and its limit emit the notice about it (`climate-air` for CO2, `plants` for a dry plant, `weather` for warnings and wind), and Ramka NG's pill, rail dots and list read the hub and let a person snooze or dismiss.

**Architecture:** A notice is raised where the limit lives. Each producing component gains one trigger-based template sensor `sensor.<component>_notices` that judges its own readings against its own helpers. The Ramka is a surface: with a working hub the NG card draws from `sensor.domosenso_notices`; without one it draws from `sensor.<p>_attention` as today. The Ramka produces only what is its own or has no owner yet (the tablet's charger; a contact open past its limit and the dishwasher's rinse aid, both inputs of the Ramka today).

**Tech Stack:** Jinja templates rendered by the `domosenso` CLI into Home Assistant packages; trigger-based template sensors; plain ES modules for the NG card with `node --test` suites (happy-dom); pytest; headless Chrome for `tools/ramka_ng_browser_check.mjs`; Docker Home Assistant for `tools/notices-hub-check.py`.

**Spec:** `docs/superpowers/specs/2026-12-10-home-notices-design.md`, `.ai/specs/SPEC-076-2026-12-10-home-notices.md` (the notice), `.ai/specs/SPEC-077-2026-12-10-notices-hub.md` (the hub). Task 1 writes `.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md`, which binds the rest of this plan.

## Departure from the design

The design's "Order of work" has the Ramka emit its attention items as notices first (item 3) and the domain components take them over later (item 3a), so that nothing fires at a different value after an upgrade. The owner's ruling of 2026-12-11 reverses this: a component raises its own notices from its own limits, as a device with a limit triggers itself and not the gateway above it. Items 3 and 3a merge. Consequences:

- No `ramka.air_co2` or `ramka.plant_dry` kind is ever created.
- `sensor.<p>_attention` does not become a view of the hub. It stays as it is, serves homes without the hub, and is deprecated later by the protocol of `docs/COMPATIBILITY.md`.
- With the hub, a CO2 notice fires at `input_number.climate_air_co2_poor`, not at `input_number.<p>_air_co2_high`. Both default to 1200 ppm; a home that changed one sees the pill at the other value. SPEC-078 and the Ramka's `UPGRADE.md` say so.

Task 1 amends the design's "Order of work" and its open question on the CO2 limit to match.

## Scope

Two pull requests, in this order:

- **A. Producers** (Tasks 1–6): `climate-air`, `plants`, `weather`. No screen changes.
- **B. Surface** (Tasks 7–13): the Ramka's own three kinds and the NG centre.

Out, each a later piece: more kinds from the same owners (PM2.5, VOC and NOx over their `poor` limit, a room outside its comfort range, `binary_sensor.bathroom_humidity_high`, a silent plant sensor); a component for openings (windows and doors) and one for appliances, which then take `ramka.contact_open` and `ramka.dishwasher_rinse_aid`; the `timers` producer (its pill and alarm go through the Frame bridge, SPEC-031 and SPEC-073); the classic Ramka reading the hub; the Ramka's Air page reading climate-air's limits instead of its own helper; the health conditions the design names under "SPEC-075" (no such spec exists in the repository); `interrupt` and `alarm` presentation (no kind here is above `glance`); `act` actions.

## Global Constraints

- Public repository: fixtures and examples use fictional rooms (`living_room`, `workshop`); no household data, names, addresses or secrets.
- A producer reads only its own component's helpers and inputs. No producer reads an entity of the Ramka.
- A component that declares `notices` always renders its producer sensor, with an empty list when it has nothing to judge (no thresholds, no plants in soil, no feed): the hub reports a missing producer as `producer_unavailable`.
- Producer entity ids are fixed by SPEC-077: `sensor.climate_air_notices`, `sensor.plants_notices`, `sensor.weather_notices`, `sensor.ramka_notices`; attributes `component`, `notices`; state the count.
- Every notice validates against `schemas/notice.schema.json` through `tools/notices.py::validate_notice` with its kind.
- Kinds: `stability: experimental`, `revision: 1`, `attention: glance`, `certainty: [observed]`, `attention_legacy: null`, `stale_after: PT10M` (producers re-evaluate each minute), `group` the kind id.
- `since` of an active notice survives a restart of Home Assistant: the producer keeps `started: {<notice id>: <iso time>}` in its own attributes and reads it through `this`, as `sensor.<p>_attention` does.
- `sensor.<p>_attention` keeps its state and its `items` and `started` attributes byte for byte.
- A home without the `notices` component, or with a stale index, sees Ramka NG exactly as today.
- Versions, each with an `UPGRADE.md` entry: `climate-air` 0.3.2 → 0.4.0, `plants` 0.6.0 → 0.7.0, `weather` 0.3.0 → 0.4.0, `ramka` 0.40.0 → 0.41.0. Never tag by hand.
- Do not edit `AGENTS.md` (32756 of 32768 bytes).
- No raw style values in NG cards (`cards/ng/no-raw-style.test.mjs`); colours and sizes come from `design/tokens.js`.
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. A producing component installed in a home that lacks what the producer judges (climate-air without home inputs, so without threshold helpers): the sensor exists with an empty list and no template error in the log (Task 2 test `the producer is empty without thresholds`).
2. The hub is installed but its index is stale or the strings file fails to load: the card falls back to the attention sensor and shows no raw keys or empty pill (Task 8 test `falls back when the strings are missing`).
3. A notice the person dismissed is still active in the producer: it leaves the pill and the rail dot and stays listed under "Hidden" (Task 9 test `a hidden notice is listed apart and not counted`).
4. A restart of Home Assistant: `since` of an active notice is the same before and after (Tasks 2–4 pytest on the template's use of `this.attributes.started`; Task 5 live assertion).
5. A weather warning that ends: the notice stays 15 minutes, as `binary_sensor.weather_warning`'s `delay_off` holds it today (Task 4 test `a notice is held 15 minutes after its cause ends`).

---

## Part A: producers

### Task 0: Base

- [ ] **Step 1:** In the worktree `/Users/piotrdziubecki/Projects/.worktrees/domosenso-notices-producers` (branch `claude/notices-first-producers`, cut from `claude/notices-hub`), run `git fetch origin && git merge --no-edit origin/main`. Expected: `components/ramka/component.yaml` says `version: 0.40.0`.
- [ ] **Step 2:** `uv run pytest -q -n auto` and `uv run tools/catalog_check.py --strict` → all pass, 0 errors. Commit the merge.

### Task 1: SPEC-078 and the design amendment

**Files:**
- Create: `.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md`
- Modify: `docs/superpowers/specs/2026-12-10-home-notices-design.md` ("Order of work" items 3 and 3a merged; "Open question for the maintainer" answered: the notice follows climate-air's limit; the `attention_legacy` paragraph of "Where it lives in Home Assistant" marked as not built)
- Modify: `docs/COMPATIBILITY.md` (rows for the four producer sensors and the NG config keys `notices`, `notices_respond`, `notices_strings`)

- [ ] **Step 1: The kinds**, in the form of SPEC-077 (status `draft`):

| kind | owner's rule | subject | severity | `open` action | facts |
|---|---|---|---|---|---|
| `climate-air.co2_high` | a room's CO2 reading above `input_number.climate_air_co2_poor` | room (the home room id) | warning | page `air` | `co2` (quantity `co2`), `limit` (state) |
| `plants.dry` | a plant in soil with moisture below its `min_moisture` (`domosenso_bands`); never hydroculture | plant (object id) | info | page `plants` | `moisture` (quantity `soil_moisture`), `limit` (state) |
| `weather.warning` | `sensor.weather_warnings` above 0 | home | warning; critical for a red warning | page `climate`, sheet `warnings` | none |
| `weather.wind` | `sensor.weather_wind_level` `strong` or `gale` | home | warning | page `climate`, sheet `warnings` | `wind` (quantity `wind`) |
| `ramka.charger` | today's attention rule, 1800 s delay | device (`tablet`) | warning | page `status` | `battery`, `charger` (states) |
| `ramka.contact_open` | a status contact with `open_limit`, open that long | device (object id) | info | page `status` | `state` |
| `ramka.dishwasher_rinse_aid` | today's attention rule | device (`dishwasher`) | info | page `status` | `state` |

  `plants.dry` is immediate, as the plant's own `problem` state and the Plants page are; the push of `automation.plants_need_water` keeps its `dry_for` and its hours. `weather.warning` takes its text vars and `time.expires` from the most severe warning. `weather.wind` carries `because: [strong]` or `[gale]`. Text keys `notice.<name>.title`, `.body`, `.short` per kind in `en`, `de`, `pl`.
- [ ] **Step 2: The centre's rules**: the pill counts notices not `hub.hidden` with `hub.attention` at least `glance`, in the hub's order; the list has three parts (active; quiet: `hub.attention` `silent`; hidden); responses offered: `snooze` (the hub's 15 min) and `dismiss` for class `condition`; a stale notice is marked; the entry without a pill is a bell button in the Dashboard header, chip colour, shown only while the quiet or hidden part is not empty, never in Ambient.
- [ ] **Step 3: The fallback rule**: hub mode needs all of: a state for the configured `notices` entity; its `kinds_index` a number; the strings file of the card's language loaded. Otherwise legacy mode.
- [ ] **Step 4: The two CO2 limits**: state the consequence named under "Departure from the design" and that the Ramka's Air page still colours by its own helper.
- [ ] **Step 5:** `uv run tools/catalog_check.py --strict` → 0 errors. Commit.

### Task 2: climate-air

**Files:**
- Create: `components/climate-air/notices.yaml`
- Modify: `components/climate-air/component.yaml` (`version: 0.4.0`; `notices: {version: 1, definition: notices.yaml}`; `provides.entities` gains `sensor.climate_air_notices`)
- Modify: `components/climate-air/templates/package.yaml.j2` (one trigger-based block), `components/climate-air/translations/{en,de,pl}.json` (create the files if the component has none), `components/climate-air/UPGRADE.md`, `README.md`
- Test: the component's render test file (find with `grep -l climate-air tests/test_*render*.py tests/test_climate*.py`), `tests/test_notices.py`

**Interfaces:**
- Produces: `sensor.climate_air_notices` (unique id `climate_air_notices`), attributes `component: climate-air`, `notices`, `started`. Notice id `climate-air.co2_high/room:<room id>`; text vars `room` (the room's name as the package's `room_name`), `value`, `limit`.

- [ ] **Step 1: Failing tests**:
  - `test_the_producer_judges_each_air_room_with_co2_against_the_poor_helper`: the rendered template names every such room's CO2 entity and `input_number.climate_air_co2_poor`, and no entity of another component.
  - `test_the_producer_is_empty_without_thresholds`: rendered without home inputs, the sensor exists and its `notices` template is the literal empty list.
  - `test_since_comes_from_started`.
  - in `tests/test_notices.py`: an example `climate-air.co2_high` notice validates.
- [ ] **Step 2:** Run → fail.
- [ ] **Step 3:** Write `notices.yaml`, the translations and the block: triggers on Home Assistant start, every minute, and state changes of the rooms' CO2 entities and the helper. A reading that is `unavailable` or not a number raises nothing.
- [ ] **Step 4:** Tests pass; `uv run tools/ha-check.sh climate-air` → 0 errors; `uv run tools/catalog_index.py`; `catalog_check --strict` → 0 errors. Commit.

### Task 3: plants

**Files:**
- Create: `components/plants/notices.yaml`
- Modify: `components/plants/component.yaml` (`version: 0.7.0`; `notices`; `provides.entities` gains `sensor.plants_notices`; `quantity: soil_moisture` on the entry that measures it), `components/plants/templates/package.yaml.j2`, translations, `UPGRADE.md`, `README.md`
- Test: the component's render test file, `tests/test_notices.py`

**Interfaces:**
- Produces: `sensor.plants_notices` (unique id `plants_notices`), attributes `component: plants`, `notices`, `started`. Notice id `plants.dry/plant:<object id>`; text vars `plant` (the plant's friendly name), `room`, `value`, `limit`.

- [ ] **Step 1: Failing tests**: `test_the_producer_judges_each_plant_in_soil_against_its_own_minimum` (uses the `watered` rows and `row.limits.min_moisture`, as the reminder does); `test_a_hydroculture_plant_raises_nothing`; `test_the_producer_is_empty_without_plants_in_soil`; `test_the_water_reminder_is_unchanged` (the rendered automation equals the one from `origin/main`); an example notice validates.
- [ ] **Step 2:** Run → fail.
- [ ] **Step 3:** Implement: triggers on start, every minute, and state changes of the moisture sensors. `has_value` guards each sensor, as in the reminder.
- [ ] **Step 4:** Tests pass; `ha-check.sh plants` → 0 errors; regenerate the index; strict check → 0 errors. Commit.

### Task 4: weather

**Files:**
- Create: `components/weather/notices.yaml`
- Modify: `components/weather/component.yaml` (`version: 0.4.0`; `notices`; `provides.entities` gains `sensor.weather_notices`; `quantity: wind` on the entry that measures it), `components/weather/templates/package.yaml.j2` (a block after the warning binary sensor), translations, `UPGRADE.md`, `README.md`
- Test: `tests/test_weather_render.py`, `tests/test_notices.py`

**Interfaces:**
- Produces: `sensor.weather_notices` (unique id `weather_notices`), attributes `component: weather`, `notices`, `started`, `held: {<notice id>: <iso time its cause ended>}`.

- [ ] **Step 1: Failing tests**: `test_the_producer_exists_with_and_without_a_feed` (without a `feed` only the wind branch); `test_a_notice_is_held_15_minutes_after_its_cause_ends` (the `held` attribute and the constant `900` in the template); `test_a_red_warning_is_critical`; two example notices validate.
- [ ] **Step 2:** Run → fail.
- [ ] **Step 3:** Implement: triggers on start, every minute, and state changes of `sensor.weather_wind_level` and, with a feed, `sensor.weather_warnings`.
- [ ] **Step 4:** `uv run pytest tests/test_weather_render.py tests/test_weather_warnings.py tests/test_notices.py -q` → pass; `ha-check.sh weather` → 0 errors; regenerate the index; strict check → 0 errors. Commit.

### Task 5: The real producers through the hub

**Files:**
- Modify: `tools/notices-hub-check.py`, `tests/test_cli_notices_index.py`
- Modify: `examples/demo-home/inputs/*.yaml` only where the demo lacks an air room with CO2, a plant in soil or the `notices` component

- [ ] **Step 1: Failing test** `test_the_demo_home_indexes_the_first_producers`: after `render` of the demo home, the index's `producers` holds the three sensors, `kinds` the four ids of Part A, and `www/domosenso/notices/pl.json` has `climate-air` with `notice.co2_high.short`.
- [ ] **Step 2:** Add a second pass to `tools/notices-hub-check.py` that renders the demo home into the container instead of the fake producers and asserts: CO2 set above the `poor` helper gives one `climate-air.co2_high` notice in `sensor.climate_air_notices` that validates against the schema; `sensor.domosenso_notices` lists it with `hub.attention: glance` and `dropped` is empty; raising the helper above the reading removes it; after a restart of the container an active notice's `since` is unchanged; a `dismiss` hides it; a plant's moisture under its minimum gives `plants.dry`; the wind level `gale` gives `weather.wind`.
- [ ] **Step 3:** `uv run pytest tests/test_cli_notices_index.py -q` → pass; `uv run tools/notices-hub-check.py` → every assertion ok, container removed. Commit.

### Task 6: Pull request A

- [ ] **Step 1:** `uv run pytest -q -n auto`; `catalog_check --strict`; `catalog_index --check`; `agents_check`; `release_preflight` (`climate-air 0.4.0`, `plants 0.7.0`, `weather 0.4.0` ok); `tools/check-all.sh`. `docs/UPGRADE_NOTES.md` gains a section.
- [ ] **Step 2:** Pull request to `zerostorypoints/domosenso`, base `claude/notices-hub` while #462 is open; reviewer `docere-priv`. The body states the departure from the design and the two CO2 limits. Do not merge.

## Part B: surface

Branch `claude/notices-ng-centre`, cut from the head of Part A.

### Task 7: The Ramka's own three kinds

**Files:**
- Create: `components/ramka/notices.yaml`
- Modify: `components/ramka/component.yaml` (`version: 0.41.0`; `notices`; `provides.entities` gains `sensor.ramka_notices`), `components/ramka/templates/package.yaml.j2:1440-1548`, `components/ramka/translations/{en,de,pl}.json`, `UPGRADE.md`, `README.md`
- Test: `tests/test_ramka_ng.py`, `tests/test_notices.py`

**Interfaces:**
- Produces: `sensor.ramka_notices` in the attention sensor's trigger block, built from the same delayed entries, so `since` and the delays are the attention item's. Only the entries with keys `charger`, `contact_*` and `dishwasher` become notices.

- [ ] **Step 1: Failing tests**: `test_attention_sensor_is_unchanged` (its three templates equal those rendered from `origin/main`); `test_the_producer_sits_in_the_attention_trigger_block`; `test_only_the_ramkas_own_sources_become_notices` (no `air_` or `plant_` or `weather` entry in the producer's template); three example notices validate.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `uv run pytest tests/test_ramka_ng.py tests/test_notices.py tests/test_ramka_render.py -q` → pass; `ha-check.sh ramka` → 0 errors; regenerate the index. Commit.

### Task 8: The card's hub source

**Files:**
- Create: `components/ramka/cards/ng/core/notices.js`, `core/notices.test.mjs`, `components/ramka/cards/ng/testing/fixture-notices.{pl,en}.json`
- Modify: `components/ramka/templates/_ng-app.jinja:293`, `cards/ng/testing/fixture-hass.mjs`, `testing/make_fixture.py`

**Interfaces:**
- Produces:
  - config keys `notices: sensor.domosenso_notices`, `notices_respond: script.domosenso_notice_respond`, `notices_strings: /local/domosenso/notices/<lang>.json`
  - `loadStrings(url, version) -> Promise<object|null>`: fetched once per `(url, version)`; `version` is the hub's `kinds_index`; `null` on any failure
  - `stringsNow(url, version) -> object|null`
  - `hubMode(ctx) -> boolean`: the fallback rule of SPEC-078
  - `textOf(strings, notice, which) -> string`, `which` one of `"short" | "title" | "body"`: resolves the key within `strings[<component of notice.kind>]`, fills `{name}` placeholders from `notice.text.vars`; `short` falls back to `title`; a missing key gives `""`
  - `hubItems(ctx) -> Item[]`, `centreParts(ctx) -> {active, quiet, hidden}`, `Item = {key, icon, label, body, page, sheet, since, stale, until, cls, notice}`: `page` / `sheet` from the notice's first `open` action, `until` the hub's `hidden_until`
  - `respond(ctx, item, response) -> Promise`: calls the script of `notices_respond` with `{id, response, occurrence?, revision, surface: ctx.config.screen.id}`

- [ ] **Step 1: Failing tests**: `hub mode needs the entity, a numeric index and the strings`; `falls back when the strings are missing`; `resolves keys within the kind's component` (two components with one key, two languages); `fills the vars and falls back from short to title`; `the pill's items are the notices not hidden and at least glance, in the hub's order`; `a hidden notice is listed apart and not counted`; `a silent notice is quiet`; `respond sends id, response, revision and the screen as surface`; `a new index version fetches the strings again; a failed fetch gives null`.
- [ ] **Step 2:** `node --test components/ramka/cards/ng/core/notices.test.mjs` → fail. **Step 3:** Implement; the app calls `loadStrings` when `kinds_index` changes and renders again when it resolves. **Step 4:** Tests pass; `uv run pytest tests/test_ramka_ng.py -q` → pass. Commit.

### Task 9: Pill, rail and the centre

**Files:**
- Modify: `components/ramka/cards/ng/shell/{pill,sheets,header,icons}.js`, `ramka-app.js:296-320,430-460`, `components/ramka/translations/{en,de,pl}.json` (`ng.attention.{later,dismiss,hidden_title,quiet_title,until,stale,centre}`)
- Create: `components/ramka/cards/ng/widgets/warnings-sheet.js` (registers the sheet `warnings`, which the attention item for weather already names and nothing registers), `shell/centre.test.mjs`
- Test: `components/ramka/cards/ng/ramka-app.test.mjs`

**Interfaces:**
- Consumes: Task 8; `cards/lib/weather-warnings.js::{warningsOf, warningSubject, untilText, colourOf}`.
- Produces: `attentionItems(ctx)` returns `hubItems(ctx)` in hub mode and the attention sensor's items otherwise; `labelOf(ctx, item)` returns `item.label` when set.

- [ ] **Step 1: Failing tests**: `the pill and the rail dots come from the hub in hub mode`; `without a hub the header's markup is today's` (snapshot taken before the change); `the centre lists active, quiet and hidden parts with their titles; an empty part has no title`; `a condition offers Later and Dismiss; a tap calls respond with snooze / dismiss`; `a hidden line shows until when, and no buttons`; `a stale notice is marked`; `the bell shows in the Dashboard header only with quiet or hidden notices and no pill; never in Ambient`; `the header updates when the hub entity changes`; `the warnings sheet lists every warning with its level's colour and end`; `in legacy mode the centre has no response buttons`.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. A line: chip with the icon, title, body under it in `--muted`, the time it started, then the buttons. Only the active part's chips use `--alert`; quiet and hidden use `--chip` and `--muted`. **Step 4:** `node --test components/ramka/cards/ng` → all pass. Commit.

### Task 10: Browser scenes

**Files:** `tools/ramka_ng_browser_check.mjs`, `components/ramka/cards/ng/testing/harness.html`, `fixture-hass.mjs`, `docs/HOME_STAGING.md`

- [ ] **Step 1:** Cases `centre-{hub,legacy}-{night,day}-<W>x<H>` at `1100x680` and `820x1180` (the centre open with three active notices from three components, one with a long title, one stale; one quiet; one hidden) and `header-hub-{one,many}-<W>x<H>`. The harness serves the fixture strings and fails a case when a line's text is cut off or the sheet scrolls horizontally.
- [ ] **Step 2:** `node tools/ramka_ng_browser_check.mjs --out /tmp/ng-shots --only centre,header-hub` → every case passes. Open each screenshot, check every layer on it, list any overlap in the task report.
- [ ] **Step 3:** `tools/check-all.sh` → all checks passed. Commit.

### Task 11: The whole chain in the container

- [ ] **Step 1:** Extend the demo pass of `tools/notices-hub-check.py`: with the Ramka rendered too, the index has seven kinds from four producers; `sensor.<p>_attention` shows its `air_<room>` item while the hub shows `climate-air.co2_high` for the same reading (both limits at their default).
- [ ] **Step 2:** `uv run tools/notices-hub-check.py` → every assertion ok. Commit.

### Task 12: Home staging (private repository)

Needs a worktree of `domosenso-zollweg12`, chosen with the owner when this task starts.

- [ ] **Step 1:** `domosenso render <home> --catalog-dev <this worktree>` with the `notices` component added to the home's declaration; staging screenshots of Ramka NG with: no notice, one CO2 notice, a weather warning with the sheet open, the centre with a dismissed notice.
- [ ] **Step 2:** Compare the home's `input_number.climate_air_co2_poor` with its `input_number.<p>_air_co2_high` and record both in the rollout record, with what each installation needs (NAS and standalone tablet: `notices` 0.1.0, `climate-air` 0.4.0, `plants` 0.7.0, `weather` 0.4.0, `ramka` 0.41.0) and that neither is deployed.

### Task 13: Pull request B

- [ ] **Step 1:** The checks of Task 6 Step 1, with `ramka 0.41.0`.
- [ ] **Step 2:** Pull request, base the branch of Part A while its pull request is open; reviewer `docere-priv`; Verification lists the screenshots of Tasks 10 and 12. Do not merge.
