# Media screen Sound map view Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Sound map" view on the media screen: the screen's own room as the floor plan's live sound map on the right, the level figures and spectrum on the left; the view and its map chosen in Home Assistant helpers that Pocket sets.

**Architecture:** The floorplan card learns three plain config keys (`sound_map`, `sound_octave`, `sound_live`) that a host sets and changes in place. The media-screen deck embeds `custom:floorplan-card` in a new `SoundMapView`, feeds it those keys from its own helpers, and draws the left strip itself. Pocket's screen strip and Screen settings sheet learn the new view and helpers.

**Tech Stack:** Plain ES modules, custom elements, node:test + happy-dom (`npm test`), Jinja-like templates (`[[ ]]`/`[% %]`) rendered by `domosenso`, `tools/check-all.sh`.

**Spec:** `.ai/specs/SPEC-067-2026-12-06-media-screen-views.md` Amendment 2; `.ai/specs/SPEC-028-2026-11-01-floorplan.md` Amendment 10.

## Global Constraints

- No version bumps in any `component.yaml` (the maintainer's call).
- Privacy: no home names, area ids or entity ids of a real home in the catalog (examples use `living_room`, as the existing inputs do).
- Every word on screen translated in en, de, pl (`no-literals.test.mjs` per component).
- Helpers and options are additive-only: `input_select.<prefix>_view` gains "Sound map"; nothing renamed.
- The view id is `sound_map`; its order: `now_playing, lyrics, room, sound, listening, sound_map, vinyl`; contract icon `mdi:home`.
- Maps: `spl` Sound level, `loudness` Loudness, `effect` Room effect (initial), `bass` Bass, `band` Band, `tone` Tone.
- Octaves: 31.5 Hz, 63 Hz, 125 Hz (initial), 250 Hz, 500 Hz, 1 kHz, 2 kHz, 4 kHz, 8 kHz, 16 kHz.
- The Sound map view is available always (music or not) unless the screen cannot draw it (no `floorplan-card`, or one without `soundKeys`).
- Everything Sound-map in the package exists only with the input `floorplan_area`.

## Review Focus

1. A helper option the floor plan does not know (an older or newer catalog): the card ignores it and keeps its own choice, never throws. → Task 1 test `unknown sound_map falls back`.
2. Changing the map from Pocket while the view shows: the plan must not flash or reload. → Task 1 test `second setConfig keeps the plan`, Task 2 test `helper change reconfigures the same element`.
3. The floor plan card loads after the deck (resource order on the kiosk): the view must become available once `floorplan-card` is defined. → Task 2 test `sound map becomes available when the card is defined later`.
4. Silence or unavailable level sensor: the strip shows "–", never NaN or "-Infinity". → Task 2 tests in `lib/window.test.mjs` and the view test.
5. A home without `floorplan_area`: no helper, no switch, no chip, no contract entry; Pocket rows hidden. → Task 2 package test, Task 3 tests.

---

### Task 1: floorplan — host-set sound map keys (SPEC-028 Amendment 10)

**Files:**
- Modify: `components/floorplan/cards/floorplan-card.js` (header comment, `setConfig`, `_map`, `_barHtml` map/octave/live chips, `_applyAction` saves)
- Test: `components/floorplan/cards/floorplan-card.test.mjs`
- Modify: `components/floorplan/README.md` (card options), `docs/COMPATIBILITY.md` (card config row)

**Interfaces:**
- Produces: `FloorplanCard.soundKeys` (static, `["sound_map", "sound_octave", "sound_live"]`); config keys `sound_map: "spl"|"loudness"|"effect"|"bass"|"band"|"tone"`, `sound_octave: number` (Hz, one of `OCTAVES`), `sound_live: boolean`.

- [ ] **Step 1: Write the failing tests** (use the file's existing plan/hass fixtures with an audio sensor on the media layer)
  - `sound_map fixes the map and hides the map buttons`: config `{layers:["media"], sound_map:"tone"}` → the drawn map's cls is `tone`; no `[data-action="map"]`, no `[data-action="live"]`, no `[data-action="octave"]` in the bar; the legend still renders.
  - `unknown sound_map falls back`: `sound_map:"wave"` → map buttons present, map from storage/default (`spl`).
  - `sound_octave sets the Band map's octave`: `{sound_map:"band", sound_octave:63}` → octave index 1 used (the legend/marker text names 63 Hz); `sound_octave: 70` ignored.
  - `sound_live sets the window`: `{sound_live:true}` → the sound window is `WINDOW_MS.live`.
  - `second setConfig keeps the plan`: after ready, `setConfig({...same, sound_map:"bass"})` → status stays `ready` (no `loading`), no new plan fetch, map is `bass`.
  - `host keys write nothing to localStorage`: after the above, `localStorage` has no `domosenso.floorplan.map`/`octave`/`sound_live` written by them.
  - `soundKeys is exposed`: `customElements.get("floorplan-card").soundKeys` deep-equals the three keys.
- [ ] **Step 2: Run** `node --test components/floorplan/cards/floorplan-card.test.mjs` — expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - `static soundKeys = ["sound_map", "sound_octave", "sound_live"];`
  - `setConfig(config)`: if the card already has a config and the new one differs from the old only in the three keys (compare JSON of both without them), store the new config, call `this._hostSound()` and re-render (bar + sound redraw), and return; else the existing full reset, then `this._hostSound()`.
  - `_hostSound()`: sets `this._fixedMap` to `sound_map` when it is a `MAPS.media` id, else null; sets `this._octave` to `OCTAVES.indexOf(Number(sound_octave))` when ≥ 0 (else the stored one); sets `this._live = sound_live` when boolean (else the stored one); remembers which of the three are host-set so the action handlers neither show nor save them.
  - `_map()`: for layer `media` with `_fixedMap`, use it instead of `this._maps.media`.
  - Bar: with `_fixedMap`, omit the map buttons, the octave chooser and the Live chip (keep the legend).
- [ ] **Step 4: Run** `node --test components/floorplan/cards/` — expected: all PASS.
- [ ] **Step 5: Docs** — header comment lines for the three keys; README card options; COMPATIBILITY card config row gains `sound_map`, `sound_octave`, `sound_live`.
- [ ] **Step 6: Commit** `floorplan: a host fixes the sound map, its octave and Live (SPEC-028 amendment 10)`.

### Task 2: media-screen — the Sound map view, helpers and contract (SPEC-067 Amendment 2)

**Files:**
- Modify: `components/media-screen/cards/lib/rotation.js` + `rotation.test.mjs`
- Create: `components/media-screen/cards/lib/window.js` + `window.test.mjs` (the 15-minute figures and the spectrum window)
- Modify: `components/media-screen/cards/media-screen-views.js` (new `SoundMapView`, its styles in `viewStyle`)
- Modify: `components/media-screen/cards/media-screen-deck.js` (+ `media-screen-deck.test.mjs`)
- Modify: `components/media-screen/templates/package.yaml.j2`, `dashboard.lang.yaml.j2`, `media-screen-settings.lang.yaml.j2`
- Modify: `components/media-screen/component.yaml` (input `floorplan_area`; provides the three helpers), `translations/{en,de,pl}.json`, `README.md`
- Test: the package rendering test the component already has under `tests/` (find with `grep -rl media-screen tests/`), and `tools/ha-check.sh` via check-all

**Interfaces:**
- Consumes: Task 1's `soundKeys` and config keys.
- Produces:
  - `VIEWS` (rotation.js) = `['now_playing','lyrics','room','sound','listening','sound_map','vinyl']`; `availableViews(ctx, enabled)` reads `ctx.soundMap` (boolean).
  - `lib/window.js`: `levelFigures(rows, samples, now, windowMs = 900000) -> {min, avg, max} | null` (rows: 5-minute statistics `{start, min, mean, max}`; samples: `[{t, db}]` live; avg by energy over rows' means and samples); `class SpectrumWindow { constructor(windowMs); setWindow(ms); feed(t, bands31); bands(now) -> number[] | null }` (energy average weighted by time, as floorplan's sound window).
  - `soundMapReady()` in the deck: `!!customElements.get("floorplan-card")?.soundKeys`.
  - Option maps: `SOUND_MAP_IDS = {"Sound level":"spl", "Loudness":"loudness", "Room effect":"effect", "Bass":"bass", "Band":"band", "Tone":"tone"}`, `OCTAVE_HZ = {"31.5 Hz":31.5, "63 Hz":63, …, "16 kHz":16000}`.

- [ ] **Step 1: Failing tests**
  - rotation: `sound_map is available always when the card can draw` (`{playing:false, soundMap:true}` → includes `sound_map`); `not without the card` (`soundMap:false` → excludes); order puts it after `listening`.
  - window: `levelFigures` with rows `[{min:50,mean:60,max:70}]` and samples `[{db:80}]` → min 50, max 80, avg by energy (≈ 77.0 for one 60 row + one 80 sample: `10*log10((1e6+1e8)/2)`); rows older than 15 min dropped; empty → `null`; non-finite samples ignored. `SpectrumWindow`: two spectra 9 s and 1 s long average by time; after `setWindow(1000)` only the last second counts; nothing fresh → `null`.
  - deck: `sound map view embeds the floor plan` (config with `floorplan_area:"living_room"`, a stub `floorplan-card` element class with `static soundKeys` defined in the test, helpers `input_select.ms_sound_map: "Tone"`, `input_select.ms_sound_octave: "63 Hz"`, `input_boolean.ms_sound_live: "on"`) → the stub received `{area:"living_room", context:false, layers:["media"], edit:false, zoom:false, chips:false, tap_tips:false, values:true, sound_map:"tone", sound_octave:63, sound_live:true}`; `helper change reconfigures the same element` (map → "Bass": same element, `setConfig` called again with `sound_map:"bass"`); `sound map becomes available when the card is defined later` (define the stub after the first `hass`, next refresh → available); `no floorplan_area, no view` (the view is not in `_available()` and no floor plan element exists); strip: level "–" with no data, figures from `callWS` 5-minute rows, the map line "Band · 63 Hz".
  - package: with `floorplan_area` the render has `input_boolean.<p>_view_sound_map`, `input_select.<p>_sound_map` (initial Room effect), `input_select.<p>_sound_octave` (initial 125 Hz), `input_boolean.<p>_sound_live`, "Sound map" in `<p>_view`'s options, `sound_map` in the content sensor's views and in the contract's screens with `mdi:home`; without it, none of these and "Sound map" not in the options.
- [ ] **Step 2: Run** `node --test components/media-screen/` and the package test — expected: FAIL.
- [ ] **Step 3: Implement** `rotation.js`, `lib/window.js`.
- [ ] **Step 4: Implement `SoundMapView`** (`media-screen-views.js`): left strip about a third of the width (level now large with "dB", "min · avg · max" line and "15 min", the 31-bar spectrum canvas with 31 Hz / 1 kHz / 16 kHz marks, the map line); right: a holder the deck fills with the floor plan element, fitted to the remaining width and full height. `update(d)` reads `d.levelDb`, `d.levelFigures`, `d.spectrum`, `d.soundMap` (`{id, label, octaveLabel}`).
- [ ] **Step 5: Implement the deck**: add the view when `floorplan_area` is set; create the floor plan element once (when `soundMapReady()`), `setConfig` it again only when the computed config's JSON changes; `this._ctx.soundMap = !!c.floorplan_area && soundMapReady()`; `VIEW_OPTIONS` gains `"Sound map": "sound_map"`; statistics: when the view shows, and every 5 minutes while it does, `recorder/statistics_during_period` with `period: "5minute"`, `types: ["min","mean","max"]` for `room_level_sensor` over the last 15 minutes; live samples of `levelDb` kept 15 minutes; spectrum fed from `spectrum_sensor` (+ `level_offset`) with the window following `sound_live`.
- [ ] **Step 6: Implement the templates**: package helpers, view option, view switch and contract lines inside `[% if inputs.get('floorplan_area') %]`; dashboard passes `floorplan_area` to the deck (add to `opt`); settings page lists the view switch and the three helpers when present; `component.yaml` input `floorplan_area: {type: string, default: null, example: living_room}` with a comment, provides the three helpers (`additive-only`); translations (view name, map names, octave line, "min · avg · max", "15 min") in en, de, pl; README a paragraph.
- [ ] **Step 7: Run** `npm test` and `tools/check-all.sh` (or the `check` skill) — expected: PASS.
- [ ] **Step 8: Commit** `media-screen: the Sound map view, the room as the floor plan's sound map beside its level and spectrum (SPEC-067 amendment 2)`.

### Task 3: pocket — the view's chip and the Screen settings rows

**Files:**
- Modify: `components/pocket/cards/lib/listening.js`, `lib/screen-strip.js`, their tests (`lib/listening.test.mjs`, `lib/screen-strip.test.mjs`, or where the existing strip/sheet tests live)
- Modify: `components/pocket/translations/{en,de,pl}.json`, `components/pocket/DESIGN.md` (4.7 "Another screen from the phone", decisions log), `components/pocket/README.md` if it lists the sheet's rows

**Interfaces:**
- Consumes: Task 2's helper ids and option labels.
- Produces: `SCREEN_VIEWS` with `sound_map` after `listening`; `OPTIONS.sound_map = "Sound map"`; `helperIds(prefix)` gains `soundMap: input_select.<p>_sound_map`, `soundOctave: input_select.<p>_sound_octave`, `soundLive: input_boolean.<p>_sound_live`.

- [ ] **Step 1: Failing tests**
  - `the strip shows the Sound map chip when the screen lists it` and sets `input_select.<p>_view` to "Sound map" on tap.
  - `the sheet shows Sound map and Live when their helpers exist`; `Octave only while the map is Band` (state "Band" → shown; "Tone" → hidden); `none of them without their helpers`; the view's switch row for `sound_map`.
  - option texts translated (`card.pocket.screen.option.room_effect`, `…sound_level`, `…loudness`, `…bass`, `…band`, `…tone`; octave labels shown as they are).
- [ ] **Step 2: Run** `node --test components/pocket/` — expected: FAIL.
- [ ] **Step 3: Implement**: `PICKS` gains `soundMap`, `soundOctave` (Octave row hidden unless `hass.states[ids.soundMap].state === "Band"`); `SWITCHES` gains `soundLive`; translations `card.pocket.screen.helper.soundMap|soundOctave|soundLive`, `card.pocket.screen.view.sound_map`, the six option keys, en/de/pl.
- [ ] **Step 4: DESIGN.md**: section 4.7 names the Sound map chip and the three rows; decisions log row "a row shows only while another helper has a value (Octave while the map is Band)" with its reason (one control fewer for five of six maps).
- [ ] **Step 5: Run** `npm test` (pocket) and the phone audit if `tools/dev_home/phone_audit.mjs` runs locally — expected: PASS / `ok`.
- [ ] **Step 6: Commit** `pocket: the media screen's Sound map — its chip, map, octave and Live in Screen settings`.

### Task 4: the home's prototype (docere-home, branch `claude/media-screen-sound-map`)

Not catalog code; done by the coordinating session after Tasks 1–3, with the maintainer's typed go-ahead before any write to production.

- [ ] Home branch from `claude/living-room-sound-map`; copy `.domosenso/dev-render.json` from its worktree; add `floorplan_area: living_room` to `domosenso/media-screen.inputs.yaml`.
- [ ] `render floorplan media-screen pocket ramka audio-sensor --catalog-dev <this worktree>` (the catalog branch already holds both deployed lines); `status` clean of `unclassified`; commit.
- [ ] `snapshot production --out <file>`; `deploy production --plan`; show the plan; wait for the go-ahead; `deploy production --apply --allow-dirty --confirm <hash>`; press `input_button.ramka_reload`; `verify production --baseline <file>`.
- [ ] The maintainer toggles the view and changes the map from Pocket on the screen.
