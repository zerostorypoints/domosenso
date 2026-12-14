# Mood colours (SPEC-086) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the media screen's Mood view (an aura coloured by the album's genre, lit and moved by the room's measured energy) and Evening view (the evening's tracks as colour bands), with an energy module in live-sound's analysis service.

**Architecture:** the room side (`live-sound` host, screen host in the listening room) gains an `EnergyMeter` module next to `TempoTracker`, exposed on `/analysis` and as `sensor.live_sound_energy`. The web side stays the existing MusicBrainz genre lookup. They meet in Home Assistant (`sensor.<p>_evening`, a trigger template sensor) and in the cards (`lib/mood.js`, the one place that turns genres + energy into a colour).

**Tech Stack:** Python 3.11+ / numpy (`components/live-sound/host/live_analysis`, pytest); Home Assistant Jinja packages rendered with `[[ ]]`; vanilla JS cards (`node --test`).

**Spec:** `.ai/specs/SPEC-086-2026-12-14-mood-colours.md` (approved 2026-12-14). Also read SPEC-085 §1, §4, §5, §7 and its Amendment 1 (A1.1, empty states).

## Global Constraints

- Branch `claude/mood-colours` in `/Users/docere/Dev/domosenso/.worktrees/mood-colours`; commits by `docere-priv`, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No push, no tag, no version bump.
- The analysis service never calls the internet; the HA genre lookup never reads the room. Only HA templates and the cards combine them.
- Every new view: an option in `input_select.<p>_view`, a switch `input_boolean.<p>_view_<id>` (on by default), a settings-page row, a Pocket chip, translations en/de/pl, empty state per SPEC-085 A1.1.
- Screen rules: info left in large type, picture right in the 560 px slot, fixed slots, nothing jumps, few small words; at most 3 pulses a second; reduced motion stops movement.
- Values from the spec, verbatim: energy = `0.5·activity + 0.3·loudness + 0.2·brightness`, 5 s smoothing; loudness 6 dB → 0, 30 dB → 1; activity share 0 → 0, 0.25 → 1 (blocks over the 10 s median by 3 dB); brightness centroid 250 Hz → 0, 4 kHz → 1 (log); `L = 0.42 + 0.30·e`, `C = 0.05 + 0.13·e`; blur `24 + 72·(1 − b)` px; neutral hue 60, chroma × 0.25; missing e or b = 0.5; crossfade 4 s; beat pulse `2 % + 4 %·e`, settle 300 ms, held half; slow breath 6 s ±2 %; evening at most 60 tracks, a track counts from 1 minute, `genres` first 3; evening strip 8 px.
- The full check before the last commit: `tools/check-all.sh` (pytest, npm test, catalog_check, ha-check).

## Review Focus

1. **The genre sensor still holds the previous album at a track change** → the new track's colour must stay neutral (Evening: `genres: []`) until `sensor.<p>_genre.album` equals `media_album_name`; never the old album's colour. Test in Task 4 and Task 3.
2. **Energy sensor `unknown`/`unavailable`/missing** (analysis off, host down, silence) → Mood uses e = 0.5, b = 0.5; Evening's mean is `null`, not 0. Tests in Tasks 3, 4.
3. **An evening running past midnight** → still one evening: the evening's date is the local date of (now − 4 h). Test in Task 4 (`evening date 01:30 belongs to yesterday`).
4. **Pause** (`paused`, not `idle`) → no minutes added, the current track is not closed; resuming continues it. Test in Task 4.
5. **Genres with odd names** ("Electro Swing", "drum and bass", "Hip-Hop", "lo-fi hip hop") → matching is case-insensitive, on whole words or hyphen parts, families in table order. Test in Task 3.

---

### Task 0: Prerequisite — SPEC-085 Amendment 1 on this branch

The views follow A1.1 (offered/filled, empty states). Amendment 1 is being built in another session on `claude/room-music-analysis` (its worktree `/Users/docere/Dev/domosenso/.worktrees/room-music-analysis`; do not touch it).

- [ ] **Step 1:** Wait until that branch has a commit implementing A1.1 (`git log claude/room-music-analysis --oneline -5` shows it; `rotation.js` exports the offered/filled split). Ask the coordinator if unsure.
- [ ] **Step 2:** `git merge claude/room-music-analysis` here; resolve nothing by hand in that work (conflicts: stop and report).
- [ ] **Step 3:** `npm test` and `uv run pytest -q tests/test_live_analysis_*.py` pass. Note the empty-state API names (how a view declares its reason lines and its filled test) for Tasks 5–6.

Tasks 1–4 do not depend on Task 0 and may run first.

### Task 1: Energy module (live-sound host)

**Files:**
- Create: `components/live-sound/host/live_analysis/energy.py`
- Modify: `components/live-sound/host/live_analysis/tempo.py` (Board: `over_db`; public `music()`), `components/live-sound/host/live_analysis/service.py` (`Analysis` holds and feeds the meter; `results()` gains `"energy"`)
- Test: `tests/test_live_analysis_energy.py`, `tests/test_live_analysis_service.py`

**Interfaces:**
- Consumes: `feed.Message`, `feed.bands_dbfs(body)`, `feed.levels(body)`; `TempoTracker.chosen`, `.boards[mac].onset` (`Line.window(n) -> np.ndarray`), `RATE` (93.75 blocks/s).
- Produces:
  - `Board.over_db: float | None` — the last LAeq − background, set in `TempoTracker.on_message` for type 4.
  - `TempoTracker.music(mac: str, now_s: float) -> bool` — public wrapper of `_music` (False for an unknown mac).
  - `class EnergyMeter(tempo: TempoTracker)` with `on_message(msg: Message, now_s: float) -> None` and `results(now_s: float) -> dict` returning `{"energy", "loudness", "activity", "brightness", "state"}`; floats 0–1 rounded to 3 decimals, `None` each and `state: "silent"` outside music, else `state: "music"`.
  - `/analysis` JSON: `{"tempo": {...}, "energy": {..., "age_ms"}}`.

- [ ] **Step 1: Write the failing tests** in `tests/test_live_analysis_energy.py`, building frames with the helpers `tests/test_live_analysis_tempo.py` already uses:
  - `test_silent_outside_music`: no type 4 over background → `results()["state"] == "silent"` and `energy is None`.
  - `test_loudness_maps_6_to_30_db`: over_db 6 → loudness 0.0; 18 → 0.5; 30 and 40 → 1.0.
  - `test_brightness_from_centroid`: all power in the 250 Hz band → 0.0; in the 4 kHz band → 1.0; 1 kHz → 0.5 (± 0.02).
  - `test_activity_click_track`: 120 BPM clicks on the low band for 12 s → 0.1 ≤ activity ≤ 0.4; steady pink noise → activity < 0.05.
  - `test_energy_weights_and_smoothing`: constant inputs activity 1, loudness 0, brightness 0 → energy approaches 0.5 (within 0.01 after 30 s, below 0.35 after 2.5 s).
  - `test_values_clamped`: every measure in [0, 1] for random frames (seeded).
  - In `tests/test_live_analysis_service.py`: `test_analysis_results_include_energy` → `set(Analysis().results()) == {"tempo", "energy"}` and `"age_ms" in results["energy"]`.
- [ ] **Step 2:** `uv run pytest -q tests/test_live_analysis_energy.py tests/test_live_analysis_service.py` → FAIL (no module `energy`).
- [ ] **Step 3: Implement.** Board choice is the tracker's `chosen`; measures over 10 s sliding windows of the chosen board (keep per-board deques of (now_s, value) for brightness; activity from `board.onset.window(int(10 * RATE))` against its median + 3 dB, the flux being in dB); energy smoothed with `alpha = 1 − exp(−dt / 5 s)`. `Analysis.on_bytes` feeds both modules; type 4 must reach the tempo tracker first (it sets `over_db`).
- [ ] **Step 4:** the tests pass; `uv run pytest -q tests/test_live_analysis_*.py` all pass.
- [ ] **Step 5: Commit** `live-sound analysis: the energy module (SPEC-086 §1)`.

### Task 2: `sensor.live_sound_energy` and live-sound docs

**Files:**
- Modify: `components/live-sound/templates/package.yaml.j2`, `components/live-sound/component.yaml` (provides), `components/live-sound/README.md`, `components/live-sound/UPGRADE.md`
- Test: `tests/test_live_sound_render.py`

**Interfaces:**
- Produces: `sensor.live_sound_energy` — state `energy × 100` rounded (%), `none` while `state != "music"`; attributes `loudness`, `activity`, `brightness` (2 decimals); `unit_of_measurement: "%"`, `state_class: measurement`, `unique_id: live_sound_energy`, icon `mdi:palette`. A second sensor under the existing `rest:` resource.

- [ ] **Step 1: Failing test:** rendering with `analysis: true` yields a `rest` resource with two sensors, the second `unique_id == "live_sound_energy"`, `json_attributes_path == "$.energy"`; with `analysis: false` the file stays empty.
- [ ] **Step 2:** run it → FAIL.
- [ ] **Step 3:** add the sensor; `component.yaml` provides `{id: sensor.live_sound_energy, stability: additive-only}`; README: the energy module, and that a home with boards in several rooms sets `rhythm_board` to a listening-room board; UPGRADE: rerun `sudo ANALYSIS=1 ./install.sh` in `services/live-sound/`.
- [ ] **Step 4:** test passes; `uv run python tools/catalog_check.py` ok.
- [ ] **Step 5: Commit** `live-sound: sensor.live_sound_energy (SPEC-086 §2)`.

### Task 3: The colour rule `lib/mood.js`

**Files:**
- Create: `components/media-screen/cards/lib/mood.js`, `components/media-screen/cards/lib/mood.test.mjs`

**Interfaces:**
- Produces:
  - `FAMILIES: Array<{id: string, hue: number, keywords: string[]}>` — the spec's table, in its order (ids `electronic`, `dance_soul`, `hip_hop`, `rock_metal`, `jazz_blues`, `classical`, `ambient`, `folk_world`, `reggae`, `pop`).
  - `familyOf(genres: string[]): string | null`.
  - `moodColour({genres = [], energy = null, brightness = null}): {family: string|null, hue, l, c, blurPx, css}` — `energy`/`brightness` 0–1 or null; `css` an `oklch(L C H)` string.
  - `genresFromSensor(stateObj, playerAlbum: string): string[]` — the `genres` attribute (else `[state]` when not unknown), only when `attributes.album === playerAlbum`, else `[]`.
- [ ] **Step 1: Failing tests:** `familyOf(["electro swing"]) === "electronic"`; `familyOf(["Hip-Hop"]) === "hip_hop"`; `familyOf(["lo-fi hip hop"]) === "hip_hop"` (table order: `hip_hop` before `ambient`); `familyOf(["drum and bass"]) === "electronic"`; `familyOf(["chanson"]) === null`; `familyOf(["chanson", "jazz"]) === "jazz_blues"` (the next genre is tried); `familyOf(["rockabilly"]) === null` (whole words only); `moodColour({genres: ["house"], energy: 1, brightness: 1})` → hue 305, l 0.72, c 0.18, blurPx 24; `moodColour({})` → family null, hue 60, l 0.57, c 0.0285 (0.115 × 0.25), blurPx 60; `genresFromSensor({state: "house", attributes: {genres: ["house","deep house"], album: "A"}}, "B")` → `[]`.
- [ ] **Step 2:** `node --test components/media-screen/cards/lib/mood.test.mjs` → FAIL.
- [ ] **Step 3:** implement; keyword match on the lower-cased genre split by spaces and hyphens, a multi-word keyword matched as a consecutive word run.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `media-screen: the mood colour rule (SPEC-086 §3)`.

### Task 4: Home Assistant side of media-screen: inputs, `sensor.<p>_evening`, helpers

**Files:**
- Modify: `components/media-screen/component.yaml` (inputs `mood_views`, `energy_sensor`; provides), `components/media-screen/templates/package.yaml.j2` (views list, the evening sensor, recorder exclude), `templates/media-screen-settings.lang.yaml.j2`, `templates/dashboard.lang.yaml.j2` (pass `energy_sensor`, `evening_strip` to the deck), `translations/{en,de,pl}.json`
- Create: `components/media-screen/cards/lib/evening.js`, `components/media-screen/cards/lib/evening.test.mjs`
- Test: `tests/test_media_screen_render.py`, plus `ha-check`

**Interfaces:**
- Inputs: `mood_views: {type: bool, default: true}`, `energy_sensor: {type: string, default: null, example: sensor.live_sound_energy}`. Views rendered when `mood_views` and (`genre_lookup == musicbrainz` or `energy_sensor`).
- View order (package `views`, settings rows, `rotation.js VIEWS`, Pocket): `… sound, rhythm, mood, listening, evening, genres, sound_map, vinyl`. Options "Mood", "Evening"; icons `mdi:palette-swatch` (mood), `mdi:weather-night` (evening); `contract_icons` the same.
- `sensor.<p>_evening` (trigger template sensor, unique_id `<p>_evening`): triggers every minute (`time_pattern minutes: "/1"`) and on the player's `media_title`/`media_artist`/state change. Attributes `date` (`YYYY-MM-DD` of now − 4 h), `tracks` (list of `{start, minutes, genres, energy}`), `current` (`{start, title, artist, minutes, genres, energy_sum, energy_n}`); state = `tracks | count`. Rules: spec §2 (append ≥ 1 min, cap 60, reset on a new date, genres only when the album matches, energy mean `null` when `energy_n == 0`); `paused` adds nothing and closes nothing. `recorder: exclude: entities: [sensor.<p>_evening]`.
- `lib/evening.js`: `eveningBands(attrs, now: Date): {count, minutes, bands: Array<{minutes, genres, energy, current: boolean}>}` (empty when `attrs.date` is not the evening date of `now`); `bandWidths(minutes: number[], width: number, minPx = 2): number[]` (sum = width).
- [ ] **Step 1: Failing tests:** `tests/test_media_screen_render.py`: with `genre_lookup: musicbrainz` the package has `input_boolean.<p>_view_mood` and `_view_evening`, `input_select` options contain "Mood" and "Evening" in the order above, `sensor.<p>_evening` exists and is recorder-excluded; with `mood_views: false` none of them; with neither source none. JS: `eveningBands` for `date` = yesterday's date at 01:30 today returns the bands (evening date rule); `current` with 0.5 min is the last band flagged `current`; `bandWidths([1, 1, 98], 100)` → each ≥ 2, sum 100.
- [ ] **Step 2:** run (`uv run pytest -q tests/test_media_screen_render.py`, `node --test …/evening.test.mjs`) → FAIL.
- [ ] **Step 3:** implement. The template logic for the sensor goes in one `variables`-free trigger sensor like `_genre_cache` (Jinja `namespace` for list updates).
- [ ] **Step 4:** tests pass; `tools/check-all.sh` step `ha-check` passes on the rendered demo home (the template sensor loads; no template errors in the log).
- [ ] **Step 5: Commit** `media-screen: mood views' inputs, helpers and the evening sensor (SPEC-086 §2)`.

### Task 5: The Mood view

**Files:**
- Modify: `components/media-screen/cards/media-screen-views.js` (`MoodView`), `cards/media-screen-deck.js` (instantiate with `mood` source present, ctx, `VIEW_OPTIONS`), `cards/lib/rotation.js` (`VIEWS`, filled rule), tests `media-screen-views.test.mjs`, `media-screen-deck.test.mjs`, `lib/rotation.test.mjs`, translations

**Interfaces:**
- Consumes: `moodColour`, `genresFromSensor` (Task 3); the deck's `this._feed?.rhythm?.()` as the Rhythm view uses it (`state`, `nextBeatAt`, `periodMs`); the energy sensor from the card config key `energy_sensor`; the empty-state API from Task 0.
- Produces: `export class MoodView extends View`; ctx key `mood: boolean` (filled: playing and (genres non-empty or energy is a number)).
- Translations: `views.mood.name` "Mood"/"Nastrój"/"Stimmung"; `views.mood.family.<id>` for the ten families (en: electronic, dance & soul, hip hop, rock & metal, jazz & blues, classical, ambient, folk & world, reggae, pop; pl and de translated); empty reasons `views.mood.empty.nothing_playing`, `views.mood.empty.no_data` ("Nothing is playing", "No genre and no measurement for this album").
- [ ] **Step 1: Failing tests:** rotation: `mood` sits between `rhythm` and `listening`; never in the idle round; filled only with `ctx.playing && ctx.mood`. Views: with genres `["house"]` and energy 80 the left slot shows the translated family "electronic" and "house" under it, the aura's fill is `moodColour(...).css`; without a genre the family slot is `—`; with `rhythm().state === "locked"` the pulse scale at a beat is `1 + 0.02 + 0.04·e` and back to 1 after 300 ms; above 180 BPM every second beat; `prefers-reduced-motion` → scale stays 1; colour change animates over 4 s (CSS transition duration). Deck: `MoodView` created only when the config has `energy_sensor` or the genre sensor exists.
- [ ] **Step 2:** `npm test` → the new tests FAIL.
- [ ] **Step 3:** implement; layout and slot sizes as the Rhythm view (left large type, 560 px right slot).
- [ ] **Step 4:** `npm test` PASS; deck screenshots per the existing screenshot test.
- [ ] **Step 5: Commit** `media-screen: the Mood view (SPEC-086 §4)`.

### Task 6: The Evening view and the evening strip

**Files:**
- Modify: `media-screen-views.js` (`EveningView`), `media-screen-deck.js` (ctx `evening`, card option `evening_strip`), `lib/rotation.js`, their tests, translations

**Interfaces:**
- Consumes: `eveningBands`, `bandWidths` (Task 4), `moodColour` (Task 3, brightness null).
- Produces: `export class EveningView extends View`; ctx key `evening: boolean` (filled: `eveningBands(...).count + current ≥ 1`); deck option `evening_strip: boolean` (default false).
- Translations: `views.evening.name` "Evening"/"Wieczór"/"Abend"; `views.evening.tracks` "{n} tracks"; `views.evening.empty.none` "Nothing played this evening yet".
- [ ] **Step 1: Failing tests:** rotation: `evening` after `listening`, in the idle round while filled; views: left shows `1 h 58 min` for 118 minutes and "14 tracks"; bands left to right oldest first, widths from `bandWidths`, the current band outlined in `--ink`; a band with `genres: []` and `energy: null` is the neutral colour at e = 0.5; deck: `evening_strip: true` draws an 8 px strip at the bottom of every view except Evening; false (default) draws none.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test` PASS.
- [ ] **Step 5: Commit** `media-screen: the Evening view and the evening strip (SPEC-086 §5)`.

### Task 7: Pocket chips, docs, the whole check

**Files:**
- Modify: `components/pocket/cards/lib/listening.js` (`SCREEN_VIEWS`, `OPTIONS`), `components/pocket/cards/pages/media-listening.test.mjs`, `components/pocket/translations/{en,de,pl}.json`, `components/pocket/DESIGN.md`; `components/media-screen/README.md`, `components/media-screen/UPGRADE.md`; `.ai/specs/SPEC-086-…` (nothing unless an implementation fact differs; then a dated note)
- [ ] **Step 1: Failing test:** `SCREEN_VIEWS` equals the order of Task 4; `optionOf("mood") === "Mood"`, `viewOf("Evening") === "evening"`; chips "Mood"/"Nastrój"/"Stimmung", "Evening"/"Wieczór"/"Abend".
- [ ] **Step 2:** `npm test` → FAIL; **Step 3:** implement; DESIGN.md lists the two chips.
- [ ] **Step 4:** README: the two views, `mood_views`, `energy_sensor`, `evening_strip`, the colour table; UPGRADE: the new views (on by default, switch off on the settings page), the inputs.
- [ ] **Step 5:** `tools/check-all.sh` → every step ok.
- [ ] **Step 6: Commit** `pocket: Mood and Evening chips; media-screen docs (SPEC-086)`.

### Task 8: Prototype on the home's screen (needs the owner's go-ahead)

Follows the home's AGENTS.md ("Test instance = production") and memory: production runs dev renders from other branches — check what runs before planning.
- [ ] **Step 1:** in a home worktree from the branch production currently runs (see the home's memory notes; copy `.domosenso/dev-render.json`), set `media-screen` inputs `energy_sensor: sensor.live_sound_energy` and `rhythm_board` if needed; `domosenso render media-screen live-sound pocket --catalog-dev /Users/docere/Dev/domosenso/.worktrees/mood-colours`.
- [ ] **Step 2:** `domosenso snapshot production --out <file>`; `domosenso deploy production --plan`; show the plan to the owner; **stop for the typed go-ahead**.
- [ ] **Step 3:** after it: `deploy production --apply --allow-dirty --confirm <hash>`; the owner reinstalls the host service (`sudo ANALYSIS=1 ./install.sh`); `verify production --baseline <file>`; screenshots of Mood (genre only, genre + energy, empty) and Evening for the owner.
