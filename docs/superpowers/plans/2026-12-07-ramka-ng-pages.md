# Ramka NG pages (phases 3–6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every page of the v13 design in Ramka NG with parity to today's Ramka (design doc "Parity map"), plus today's swipe gestures in Ambient.

**Architecture:** As the foundation: pages register through `cards/ng/shell/pages.js`, widgets follow `mount(host, ctx, opts) -> {update, destroy, entities}`, data logic is reused from `components/ramka/cards/lib/` and from the classic cards' modules (imported, not copied), other components' cards (floorplan-card, audio-sensor's ambient-wave-card) are hosted by page-level adapters through `loadCardHelpers()`. Task 1 renders every config key the pages need, so page tasks touch only `cards/ng/` and translations and can run in parallel.

**Tech Stack:** as the foundation plan (`2026-12-07-ramka-ng-foundation.md`).

**Spec:** `docs/superpowers/specs/2026-12-07-ramka-ng-design.md`; contract `.ai/specs/SPEC-070-2026-12-07-ramka-ng.md`; design source `docs/design/ramka-redesign/v13-modes/prototype.html` and `DESIGN-SYSTEM.md` on branch `design/ramka-redesign` (worktree `/Users/docere/Dev/domosenso/.worktrees/ramka-redesign`).

## Global Constraints

- Every Global Constraint of the foundation plan holds (golden render without `ng`, tokens only, `ng.*` text in en/de/pl, Ambient switches nothing, opening a page switches nothing, landscape and portrait at 1100×720, 1280×800, 1180×820, 820×1180).
- Classic behaviour unchanged for `_frontend: classic`.
- A page is registered only when its sources exist in the config; otherwise it is absent from the rail and from rotation (no empty pages).
- **Gestures (the maintainer's decision, 2026-12-07): swipe as today.** In Ambient: swipe up/down = next/previous Ambient screen (the rotation list, whether rotation is on or off); swipe left/right = next/previous view of the screen on show (photos of the series, plant pages; screens with one view ignore it); a tap still opens the Dashboard. In the Dashboard: swipe left/right steps a page's views. A swipe never switches a device and never counts as a tap.
- Interactions that act (a light, a cover, a player, a timer, an action) do so only on a deliberate tap on that control in the Dashboard; actions marked `confirm` ask first (Home Assistant's confirm dialog or an NG sheet).

## Review Focus

1. **A home without a source** (no media player, no covers, no plants, no calendar, no printer): the page is not registered and the rail has no hole. Each page task: test `page not registered without its source`.
2. **History and statistics on a slow tablet:** Climate 7 days and Air 24 h fetch at most once per 5 minutes per series set and never on every hass update. Tests in Tasks 4 and 5.
3. **A swipe that starts on a control in the Dashboard** (a slider, the volume): no page step, the control works. Test in Task 2.
4. **Hosted cards absent** (floorplan or audio-sensor not installed): the adapter shows an empty-state line, never a JS error. Tests in Tasks 3 and 6.
5. **Takeover music** stops when the player stops and Ambient returns to the screen it left. Test in Task 6.

---

### Task 1: Card config for every page

**Files:** Modify `components/ramka/templates/ramka-ng.lang.yaml.j2`; Test `tests/test_ramka_ng.py`.

**Interfaces — Produces** (added to the `custom:ramka-app` config; keys absent when the input is absent): `lights: [{entity, label, room}]`, `lights_all_off`, `covers: [{entity, label, room, status_label}]`, `actions: [...]` (as the classic template passes them, incl. `confirm`), `timers: [{entity, label}]`, `media: {player, label, service_sensor, no_skip, quality_sensor, source_sensor, details[], visual, visual_options, hifisync: {enabled, listeners}}`, `power_meters`, `mains`, `climate: {rooms: [...as rooms-card gets them], widgets, thresholds, pressure, outside}`, `air: {rooms, policy (the same limits the classic air-card gets), trend_events}`, `plants: {...as plants-card gets them}`, `status: {...as status-card gets it, incl. dishwasher and printer}`, `energy: {price, loads}`, `calendar: {entities, todo}`, `photos: {image, series, path, albums, count, seconds}`, `floorplan: {config of the classic floorplan-card, layers}`, `exit_left`, `kiosk_user`.

- [ ] Step 1: failing test `test_ng_config_carries_every_page_source`: with the demo inputs each key exists and equals what the classic dashboard passes to the matching classic card (compare against `cards_of(classic, kind)` in `tests/test_ramka_render.py` helpers); a demo variant without media/covers/plants/calendar omits those keys.
- [ ] Step 2: implement by reusing the classic template's Jinja (import its macros or move shared Jinja into `_ng.jinja`/`_home.jinja`; the classic output must stay byte-identical — golden test).
- [ ] Step 3: `uv run pytest tests/test_ramka_ng.py tests/test_ramka_render.py -q`; commit.

### Task 2: Gestures

**Files:** Create `cards/ng/shell/gestures.js` (+ test); modify `cards/ng/ramka-app.js`, `cards/ng/pages/ambient.js`.

**Interfaces — Produces:** `attachGestures(el, {onTap, onSwipe(dir: "up"|"down"|"left"|"right")}) -> detach()`; pages may export `views(ctx) -> number` and `step(dir)`; Ambient's screen list = the rotation list (`ctx.settings.rotation`, registered pages only).
- [ ] Tests: swipe up/down in Ambient changes the screen (and the screen sensor's reported page through the store), left/right calls the shown page's `step`; a tap still opens Home; a swipe starting on `input`, `button`, `[role=slider]` does nothing; threshold 40 px and mostly one axis; rotation timer restarts after a manual swipe.
- [ ] Implement with Pointer Events (touch and mouse), one listener per app.

### Task 3: Home and Controls

**Files:** Create `cards/ng/pages/home.js` (replace the interim), `cards/ng/pages/controls.js`, widgets `light-tiles.js`, `cover-rows.js`, `player-panel.js`, `timers-card.js`, `actions-card.js`, `cards/ng/shell/hosted.js` (adapter for other components' cards); tests.

- [ ] Home as the v13 Dashboard Home: the screen's room climate with the 24 h line and outside band, air, music (a play/pause control here is a deliberate tap), lights and blinds of that room (devices not in `hidden`), other rooms, now event.
- [ ] Controls Switches: player panel (prev/play/next, volume ±/slider, standby; Spotify no-skip rule as now-playing-card), lights with all off (the scene), awnings/blinds rows (out/stop/in, position), actions (with confirm), timers (running ring, quick starts 5/10/20 min via `timer.start` with `duration`); only devices not in `hidden`. Plan view: the hosted floorplan-card with the climate and plants layers (Studio-free).
- [ ] Register `controls` only with at least one device; the Ambient Controls entry appears with it.
- [ ] Tests: hidden devices absent; a tile tap calls exactly one service; opening Controls calls none; hosted card missing → empty line.

### Task 4: Climate

**Files:** `cards/ng/pages/climate.js`, widgets `climate-chart.js` (inside series + outside band, 24 h / 7 days via recorder statistics, real pixel size), `rooms-list.js` (now + week range), `outside-detail.js` (feels like, humidity, wind, frost text from the hourly forecast), `humidity-band.js`, custom room widgets through `cards/lib/climate-widgets.js`, pressure; tests (fetch at most every 5 min per set).

### Task 5: Air

**Files:** `cards/ng/pages/air.js`, widgets `air-readings.js` (CO₂/PM2.5/VOC/NOx tiles with sparks, selected one outlined), `air-chart.js` (limits as dashed lines, trend events from `cards/lib/air-trend-data.js`, 4 h / 24 h), `air-rooms.js` (fixed order); the footnote sentence; tests.

### Task 6: Music

**Files:** `cards/ng/pages/music.js` (views Now playing / System / Room), `cards/ng/pages/ambient-music.js` (the takeover screen), widgets reusing `now-playing-card.js` logic (progress, quality/source/details, no-skip), `cards/lib/hifisync-*.js` for System and Room (only with `media.hifisync.enabled`), power meters (`power-card` logic); the visual: hosted `ambient-wave-card` with the same bindings the classic now-playing card gives it (`music_visual`, profiles via `sensor.<p>_music_look`); Up next when the player exposes a queue, else absent.
- [ ] Takeover: when the player plays and `input_select.<p>_music_mode` is `takeover`, Ambient shows the music screen; when it stops, Ambient returns to the screen it left. Rotation mode: Music joins the rotation list while playing.
- [ ] Tests incl. the Review Focus 5 case and visual absent → classic wave or none.

### Task 7: Photos and Calendar

**Files:** `cards/ng/pages/photos.js` (the photo large with caption, series dots, *Stay here* = the existing pause, next via the existing `script.<p>_photo_show`/series scripts, albums from `sensor.<p>_photo_albums`), `cards/ng/pages/calendar.js` (today large with events and to-do, next six days; reuse `agenda-card.js` data logic); tests. Rotation and swipe left/right on Photos step photos.

### Task 8: Plants and Status

**Files:** `cards/ng/pages/plants.js` (pages of six, dots, hydroculture, discover; reuse `plants-card.js` logic), `cards/ng/pages/status.js` (tiles with since-sentences for contacts, locks, covers, mains/power, dishwasher, printer; sheets: power (power-card logic), dishwasher (`lib/dishwasher-data.js`/`dishwasher-dialog.js` incl. Duty claim, history, podium), printer history (`lib/printer.js`), energy cost (`lib/energy-cost.js`)); tests.

### Task 9: Backend parity

**Files:** `components/ramka/templates/package.yaml.j2`, `assistant-bindings.yaml.j2`, `ramka-preview.lang.yaml.j2`, `ramka-ng.lang.yaml.j2`; tests.
- [ ] `sensor.<p>_screen` `screens` lists every registered NG page (from the inputs that make them exist), the knob can switch to each; `screen_show` drives them.
- [ ] Attention sources added: a plant that needs water (plants input), an open contact past its limit if the status input sets one, the dishwasher finished with rinse aid low.
- [ ] Assistant facts for the NG helpers (mode, page, frontend) in `ramka.status`.
- [ ] Preview dashboard: one view per NG screen at its size (`screen-frame-card`).
- [ ] Exit from the kiosk on NG's Settings page: tap = `exit_left`, long press = kiosk-mode off, as today.

### Task 10: Screenshot matrix, docs, trial

- [ ] Extend `tools/ramka_ng_browser_check.mjs` and the harness to every page (Night/Day × 4 sizes); controller runs it and reviews against the prototype.
- [ ] README and UPGRADE: the pages, gestures, what is still missing (nothing, if parity holds).
- [ ] Final whole-branch review, one fix wave; dev render on the home from `claude/ramka-ng-trial` and a deploy after the maintainer's typed go-ahead.
