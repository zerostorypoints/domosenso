# First producers and the Ramka NG notice centre Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Ramka and the weather component emit what they tell people today as home notices, and Ramka NG's attention pill, rail dots and list read the hub and let a person snooze or dismiss.

**Architecture:** The Ramka's attention block computes its items once and feeds two entities: `sensor.<p>_attention` (unchanged) and the producer `sensor.ramka_notices`. Weather gains `sensor.weather_notices`. The NG card decides at run time: with a working hub (`sensor.domosenso_notices` with a numeric `kinds_index` and the strings file loaded) it draws from the hub, otherwise from the attention sensor as today. No agent, no bridge.

**Tech Stack:** Jinja templates rendered by the `domosenso` CLI into Home Assistant packages; trigger-based template sensors; plain ES modules for the NG card with `node --test` suites (happy-dom); pytest; headless Chrome for `tools/ramka_ng_browser_check.mjs`; Docker Home Assistant for `tools/notices-hub-check.py`.

**Spec:** `docs/superpowers/specs/2026-12-10-home-notices-design.md` ("Order of work", item 3; "Today's sources as notices"), `.ai/specs/SPEC-076-2026-12-10-home-notices.md` (the notice), `.ai/specs/SPEC-077-2026-12-10-notices-hub.md` (the hub). Task 1 writes `.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md`, which binds the rest of this plan.

## Scope

In: the Ramka's five attention sources (air, plant, contact, dishwasher rinse aid, charger) and the weather's two (official warning, wind) as notices; the NG centre on the hub; the weather warnings sheet in NG.

Out, each a later piece: the `timers` producer (its pill and alarm go through the Frame bridge, SPEC-031 and SPEC-073); the classic Ramka reading the hub; `sensor.<p>_attention` computed from the hub and its deprecation; the health conditions the design names under "SPEC-075" (no such spec exists in the repository); `interrupt` and `alarm` presentation (no kind here is above `glance`); `act` actions; producers moving to climate-air and plants.

## Global Constraints

- Public repository: fixtures and examples use fictional rooms (`living_room`, `workshop`); no household data, names, addresses or secrets.
- No change in what fires: a notice is active exactly when today's attention item is, with the same limit, room list, `since` and delay (the charger's 1800 s, a contact's `open_limit`).
- `sensor.<p>_attention` keeps its state and its `items` and `started` attributes byte for byte.
- A home without the `notices` component, or with a stale index, sees Ramka NG exactly as today.
- Producer entity ids are fixed by SPEC-077: `sensor.ramka_notices`, `sensor.weather_notices`; attributes `component`, `notices`; state the count.
- Every notice validates against `schemas/notice.schema.json` through `tools/notices.py::validate_notice` with its kind.
- Kinds: `stability: experimental`, `revision: 1`, `attention: glance`, `certainty: [observed]`.
- Versions: `ramka` 0.40.0 → 0.41.0, `weather` 0.3.0 → 0.4.0, each with an `UPGRADE.md` entry. Never tag by hand.
- Do not edit `AGENTS.md` (32756 of 32768 bytes).
- No raw style values in NG cards (`cards/ng/no-raw-style.test.mjs`); colours and sizes come from `design/tokens.js`.
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. The hub is installed but its index is stale or the strings file fails to load: the card must fall back to the attention sensor, not show raw keys or an empty pill (Task 5 test `falls back when the strings are missing`).
2. A notice the person dismissed is still active in the producer: it leaves the pill and the rail dot and stays listed under "Hidden" in the centre (Task 6 test `a hidden notice is listed apart and not counted`).
3. Two screens in two languages: each resolves the same notice from its own strings file (Task 5 test `resolves keys within the kind's component`).
4. A restart of Home Assistant: `since` of an active notice is the same before and after, as `started` keeps it today (Task 2 pytest on the rendered template's use of `this.attributes.started`; Task 8 live assertion).
5. A weather warning that ends: the notice stays 15 minutes, as `binary_sensor.weather_warning`'s `delay_off` holds the attention item today (Task 4 test `a notice is held 15 minutes after its cause ends`).

---

### Task 0: Base

**Files:** none of its own.

- [ ] **Step 1:** In the worktree `/Users/piotrdziubecki/Projects/.worktrees/domosenso-notices-producers` (branch `claude/notices-first-producers`, cut from `claude/notices-hub`), run `git fetch origin && git merge --no-edit origin/main`. Expected: `components/ramka/component.yaml` says `version: 0.40.0`.
- [ ] **Step 2:** Run `uv run pytest -q -n auto` and `uv run tools/catalog_check.py --strict`. Expected: all pass, 0 errors. Commit the merge.

### Task 1: SPEC-078

**Files:**
- Create: `.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md`
- Modify: `docs/COMPATIBILITY.md` (rows for the two producer sensors and the NG config keys `notices`, `notices_respond`, `notices_strings`)

**Interfaces:**
- Produces: the kind table below, the centre's rules, the fallback rule. Later tasks copy values from the spec.

- [ ] **Step 1: Write the spec** in the form of SPEC-077 (status `draft`). It fixes:

| kind | class | subject | severity | legacy key | `open` action | facts |
|---|---|---|---|---|---|---|
| `ramka.air_co2` | condition | room | warning | `air_<room>` | page `air` | `co2` (quantity `co2`) |
| `ramka.plant_dry` | condition | plant | info | `plant_<object id>` | page `plants` | `moisture` (quantity `soil_moisture`) |
| `ramka.contact_open` | condition | device | info | `contact_<object id>` | page `status` | `state` |
| `ramka.dishwasher_rinse_aid` | condition | device | info | `dishwasher` | page `status` | `state` |
| `ramka.charger` | condition | device | warning | `charger` | page `status` | `battery`, `charger` (states) |
| `weather.warning` | condition | home | warning, critical | `weather` | page `climate`, sheet `warnings` | none |
| `weather.wind` | condition | home | warning | `weather` | page `climate`, sheet `warnings` | `wind` (quantity `wind`) |

  Also: `stale_after: PT10M` for every kind (the producers re-evaluate each minute); `group` the kind id; `weather.warning` takes `severity: critical` for a red warning and `expires` from the most severe warning's end; `weather.wind` carries `because: [strong]` or `[gale]`; text keys `notice.<name>.title`, `.body`, `.short` per kind in `en`, `de`, `pl`, the `short` wording equal to today's `ng.attention.*` label; `attention_legacy` per the table with today's `label_key` and icon.
- [ ] **Step 2: The centre's rules** in the spec: which notices the pill counts (not `hub.hidden`, `hub.attention` at least `glance`), the order (the hub's), the list's three parts (active, quiet: `hub.attention` `silent`, hidden), the responses offered (`snooze` 15 min and `dismiss` for class `condition`), the entry without a pill (a bell button in the Dashboard header, chip colour, shown only while the quiet or hidden part is not empty), stale notices marked.
- [ ] **Step 3: The fallback rule**: hub mode needs all of: a state for the configured `notices` entity; its `kinds_index` a number; the strings file of the card's language loaded. Otherwise legacy mode.
- [ ] **Step 4:** `uv run tools/catalog_check.py --strict` → 0 errors. Commit.

### Task 2: The Ramka as a producer

**Files:**
- Create: `components/ramka/notices.yaml`
- Modify: `components/ramka/component.yaml` (`version: 0.41.0`; `notices: {version: 1, definition: notices.yaml}`; `provides.entities` gains `sensor.ramka_notices`; an entry with `quantity: co2` and one with `quantity: soil_moisture` among `consumes` or `provides.upstream`, which `tools/notices.py::check_references` requires for the two measured facts)
- Modify: `components/ramka/templates/package.yaml.j2:1440-1548` (the attention block)
- Modify: `components/ramka/translations/{en,de,pl}.json` (`notice.*` keys)
- Modify: `components/ramka/UPGRADE.md`, `components/ramka/README.md`
- Test: `tests/test_ramka_ng.py`, `tests/test_notices.py`

**Interfaces:**
- Produces: `sensor.ramka_notices` (unique id `ramka_notices`), state the count of `notices`, attributes `component: ramka`, `notices: [notice]`. Notice `id` is `tools/notices.py::notice_id(kind, subject)`; subject keys: the room's attention key (`ng_air_keys`), the plant's and the contact's object id, `dishwasher`, `tablet`.

- [ ] **Step 1: Failing tests** in `tests/test_ramka_ng.py`:
  - `test_attention_sensor_is_unchanged`: the rendered attention sensor's `state`, `items` and `started` templates equal those rendered from `origin/main` for the same inputs (compare the two rendered YAML nodes).
  - `test_the_producer_sits_in_the_attention_trigger_block`: the same `triggers` list holds both sensors, so one `stamp` serves both.
  - `test_each_source_has_a_notice_branch`: with air, plants, contacts with `open_limit`, a dishwasher with `rinse_aid` in the inputs, the producer's `notices` template names all five kinds; without `ng.enabled` no producer is rendered.
  - `test_since_comes_from_started`: the producer's template reads `this.attributes` of the attention entity's `started` the way the attention sensor does, through the same shared block.
- [ ] **Step 2:** `uv run pytest tests/test_ramka_ng.py -q` → the four fail.
- [ ] **Step 3: `notices.yaml`** with the five Ramka kinds of SPEC-078 and the translations. In `tests/test_notices.py` add one example notice per kind to the examples the suite validates (the suite's existing parametrisation over components picks up `ramka` once it declares `notices`).
- [ ] **Step 4: The template.** In the `attn` block each entry of `ns.a` gains `kind`, `subject`, `severity`, `facts` and `action`; after `items` a second list `notices` is built from the same delayed entries: one notice per item with `notice: 1`, `id`, `kind`, `class: condition`, `subject`, `status: active`, `revision: 1`, `since` (the item's), `updated: stamp`, `time.stale_after` (`stamp` plus 10 min), `severity`, `attention: glance`, `certainty: observed`, `text` keys with the item's `vars`, `facts`, `actions`, `group`. Add the second sensor to the same trigger block. A resolved item simply leaves the list (the hub treats absence as ended).
- [ ] **Step 5:** `uv run pytest tests/test_ramka_ng.py tests/test_notices.py tests/test_ramka_render.py -q` → pass. `uv run tools/ha-check.sh ramka` → 0 errors.
- [ ] **Step 6:** `uv run tools/catalog_index.py` (regenerate), `uv run tools/catalog_check.py --strict` → 0 errors. Commit.

### Task 3: The index picks the Ramka up

**Files:**
- Modify: `examples/demo-home/inputs/ramka.yaml` only if the demo lacks one of: `ng.enabled`, an air room with CO2, a plant, a contact with `open_limit`
- Test: `tests/test_cli_notices_index.py`

**Interfaces:**
- Consumes: `tools/domosenso_cli/notices_index.py::expected`, `tools/notices.py::home_file`.

- [ ] **Step 1: Failing test** `test_the_demo_home_indexes_the_ramka_kinds`: after `render` of the demo home, `sensor.domosenso_notice_kinds`' `producers` contains `sensor.ramka_notices` and `kinds` has the five `ramka.*` ids with `class: condition`; `www/domosenso/notices/pl.json` has `ramka` with `notice.air_co2.short`.
- [ ] **Step 2:** Run it; fix what fails (the expected cause is only missing demo inputs). `uv run pytest tests/test_cli_notices_index.py tests/test_cli_build.py -q` → pass. Commit.

### Task 4: Weather as a producer

**Files:**
- Create: `components/weather/notices.yaml`
- Modify: `components/weather/component.yaml` (`version: 0.4.0`; `notices`; `provides.entities` gains `sensor.weather_notices`; `quantity: wind` on the entry that measures it)
- Modify: `components/weather/templates/package.yaml.j2` (a trigger-based block after the warning binary sensor)
- Modify: `components/weather/translations/{en,de,pl}.json`, `components/weather/UPGRADE.md`, `components/weather/README.md`
- Test: `tests/test_weather_render.py`, `tests/test_notices.py`

**Interfaces:**
- Produces: `sensor.weather_notices` (unique id `weather_notices`), attributes `component: weather`, `notices`, and `held: {<notice id>: <iso time its cause ended>}`.

- [ ] **Step 1: Failing tests** in `tests/test_weather_render.py`:
  - `test_the_producer_exists_with_and_without_a_feed`: without a `feed` only the `weather.wind` branch is rendered.
  - `test_a_notice_is_held_15_minutes_after_its_cause_ends`: the template keeps a notice whose cause is gone while `now() - held[id] < 15 min` and drops it after (assert on the rendered template text: the `held` attribute and the constant `900`).
  - `test_a_red_warning_is_critical`: the severity expression maps the feed's level `red` to `critical`, other levels to `warning`.
- [ ] **Step 2:** Run → fail.
- [ ] **Step 3:** Write `notices.yaml`, the translations (the `short` text equal to the Ramka's `ng.attention.weather`), and the block: triggers on Home Assistant start, every minute, and state changes of `sensor.weather_wind_level` and, with a feed, `sensor.weather_warnings`. `weather.wind` is active while the level is `strong` or `gale`, with fact `wind` from the level's `judged` attribute and `because` the level. `weather.warning` is active while the count is above 0, text vars from the first entry of `warnings` (the most severe), `time.expires` its end when the feed gives one. `since` and the hold are kept in the sensor's own attributes, read through `this`, as the Ramka's `started`.
- [ ] **Step 4:** `uv run pytest tests/test_weather_render.py tests/test_weather_warnings.py tests/test_notices.py -q` → pass; `uv run tools/ha-check.sh weather` → 0 errors; regenerate the catalog index; `catalog_check --strict` → 0 errors. Commit.

### Task 5: The card's hub source

**Files:**
- Create: `components/ramka/cards/ng/core/notices.js`, `components/ramka/cards/ng/core/notices.test.mjs`
- Modify: `components/ramka/templates/_ng-app.jinja:293` (three config keys), `components/ramka/cards/ng/testing/fixture-hass.mjs`, `components/ramka/cards/ng/testing/make_fixture.py`
- Create: `components/ramka/cards/ng/testing/fixture-notices.pl.json`, `fixture-notices.en.json` (strings files in the shape `{"<component>": {"notice.…": "…"}}`)

**Interfaces:**
- Produces:
  - config keys: `notices: sensor.domosenso_notices`, `notices_respond: script.domosenso_notice_respond`, `notices_strings: /local/domosenso/notices/<lang>.json`
  - `loadStrings(url, version) -> Promise<object|null>`: fetched once per `(url, version)`; `version` is the hub's `kinds_index`, so a new index fetches again; `null` on any failure.
  - `stringsNow(url, version) -> object|null`: the loaded file or `null`, synchronous.
  - `hubMode(ctx) -> boolean`: the fallback rule of SPEC-078.
  - `textOf(strings, notice, which) -> string`: `which` is `"short" | "title" | "body"`; resolves the key within `strings[<component of notice.kind>]`, fills `{name}` placeholders from `notice.text.vars`; `short` falls back to `title`; a missing key gives `""`.
  - `hubItems(ctx) -> Item[]` and `centreParts(ctx) -> {active: Item[], quiet: Item[], hidden: Item[]}`, where `Item = {key, icon, label, body, page, sheet, since, stale, until, cls, notice}`: `key` the notice id, `page` / `sheet` from the notice's first `open` action, `until` the hub's `hidden_until`, `cls` the class.
  - `respond(ctx, item, response) -> Promise`: calls the script named by `notices_respond` with `{id, response, occurrence?, revision, surface: ctx.config.screen.id}` and, for `snooze`, no `until` (the hub's default is 15 min).

- [ ] **Step 1: Failing tests** in `notices.test.mjs`, each on a fake `ctx`:
  - `hub mode needs the entity, a numeric index and the strings`
  - `falls back when the strings are missing`
  - `resolves keys within the kind's component` (two components with the same key, two languages)
  - `fills the vars and falls back from short to title`
  - `the pill's items are the notices not hidden and at least glance, in the hub's order`
  - `a hidden notice is listed apart and not counted`
  - `a silent notice is quiet`
  - `respond sends id, response, revision and the screen as surface`
  - `a new index version fetches the strings again; a failed fetch gives null`
- [ ] **Step 2:** `node --test components/ramka/cards/ng/core/notices.test.mjs` → fail.
- [ ] **Step 3:** Implement `core/notices.js`. The app calls `loadStrings` when the entity's `kinds_index` changes and renders again when it resolves.
- [ ] **Step 4:** Tests pass; `uv run pytest tests/test_ramka_ng.py -q` (the config keys) → pass. Commit.

### Task 6: Pill, rail and the centre

**Files:**
- Modify: `components/ramka/cards/ng/shell/pill.js`, `shell/sheets.js`, `shell/header.js`, `shell/icons.js` (a `bell` icon), `ramka-app.js:296-320,430-460`
- Modify: `components/ramka/translations/{en,de,pl}.json` (`ng.attention.later`, `.dismiss`, `.hidden_title`, `.quiet_title`, `.until`, `.stale`, `.centre`)
- Create: `components/ramka/cards/ng/widgets/warnings-sheet.js` (registers the sheet `warnings`)
- Test: `components/ramka/cards/ng/ramka-app.test.mjs`, a new `shell/centre.test.mjs`

**Interfaces:**
- Consumes: `hubMode`, `hubItems`, `centreParts`, `respond` (Task 5); `cards/lib/weather-warnings.js::{warningsOf, warningSubject, untilText, colourOf}`.
- Produces: `attentionItems(ctx)` returns `hubItems(ctx)` in hub mode and the attention sensor's items otherwise; `labelOf(ctx, item)` returns `item.label` when set.

- [ ] **Step 1: Failing tests**:
  - `the pill and the rail dots come from the hub in hub mode` and `from the attention sensor without a hub` (same markup as today for the legacy fixture: snapshot the header before the change).
  - `the centre lists active, quiet and hidden parts with their titles; an empty part has no title`
  - `a condition offers Later and Dismiss; a tap calls respond with snooze / dismiss`
  - `a hidden line shows until when, and no buttons`
  - `a stale notice is marked`
  - `the bell shows in the Dashboard header only with quiet or hidden notices and no pill; never in Ambient`
  - `the app updates the header when the hub entity changes` (`own` gains the `notices` entity)
  - `the warnings sheet lists every warning with its level's colour and end; the weather item's Details opens it`
  - `in legacy mode the centre has no response buttons`
- [ ] **Step 2:** Run → fail.
- [ ] **Step 3:** Implement. The list line: chip with the icon, title, body under it in `--muted`, the time it started, then the buttons. Colours: only the active part's chips use `--alert`; quiet and hidden use `--chip` and `--muted`. All sizes from tokens.
- [ ] **Step 4:** `node --test components/ramka/cards/ng` → all pass, including `no-raw-style.test.mjs`. Commit.

### Task 7: Browser scenes

**Files:**
- Modify: `tools/ramka_ng_browser_check.mjs` (cases), `components/ramka/cards/ng/testing/harness.html`, `fixture-hass.mjs`
- Modify: `docs/HOME_STAGING.md` ("Screen changes": the hub paragraph now names these scenes)

- [ ] **Step 1:** Add cases `centre-{hub,legacy}-{night,day}-<W>x<H>` for sizes `1100x680` and `820x1180`: the centre open with three active notices (one with a long title, one stale), one quiet and one hidden; and `header-hub-{one,many}-<W>x<H>`: the pill with one hub notice and with four. The harness serves the fixture strings file and fails a case when a line's text is cut off or the sheet scrolls horizontally.
- [ ] **Step 2:** `node tools/ramka_ng_browser_check.mjs --out /tmp/ng-shots --only centre,header-hub` → every case passes. Open each screenshot and check every layer on it (pill, rail, sheet, toasts); list any overlap in the task report.
- [ ] **Step 3:** `tools/check-all.sh` → all checks passed. Commit.

### Task 8: The real producers through the hub

**Files:**
- Modify: `tools/notices-hub-check.py`

- [ ] **Step 1:** Add a second pass that renders the demo home (`ramka`, `weather`, `notices`) into the container's config instead of the fake producers, sets the demo's CO2 entity above its limit, and asserts: `sensor.ramka_notices` holds one `ramka.air_co2` notice that validates against the schema; `sensor.domosenso_notices` lists it with `hub.attention: glance` and `dropped` is empty; after a restart its `since` is unchanged; a `dismiss` hides it; the value back under the limit removes it; `sensor.<p>_attention` showed the same item throughout.
- [ ] **Step 2:** `uv run tools/notices-hub-check.py` → every assertion ok, container removed. Commit.

### Task 9: Home staging (private repository)

Not catalog work; needs a worktree of `domosenso-zollweg12`, chosen with the owner when this task starts.

- [ ] **Step 1:** `domosenso render <home> --catalog-dev <this worktree>` with the `notices` component added to the home's declaration; take the home's staging screenshots of Ramka NG with: no notice, one CO2 notice, a weather warning with the sheet open, the centre with a dismissed notice.
- [ ] **Step 2:** Record in the home's rollout record what both installations need (NAS and standalone tablet: `notices` 0.1.0, `ramka` 0.41.0, `weather` 0.4.0) and that neither is deployed. Deployment is a separate step after the catalog releases.

### Task 10: Finish

- [ ] **Step 1:** `uv run pytest -q -n auto`; `uv run tools/catalog_check.py --strict`; `uv run tools/catalog_index.py --check`; `uv run tools/agents_check.py`; `uv run tools/release_preflight.py` (`ramka 0.41.0`, `weather 0.4.0` ok). `docs/UPGRADE_NOTES.md` gains a section for this piece.
- [ ] **Step 2:** Pull request to `zerostorypoints/domosenso`, base `claude/notices-hub` while #462 is open; reviewer `docere-priv`; Verification lists the screenshots of Tasks 7 and 9. Do not merge.
