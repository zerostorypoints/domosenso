# Task 6 report: Music and the Ambient music takeover

## Status

Done. `music` (Now playing / System / Room) and `ambient-music` (the takeover screen) are registered
only with `media.player`. Ambient hands its screen to the music while the player plays in takeover
mode and returns to the screen it left; in rotation mode `music` joins the list while it plays.

## Files

New:
- `cards/lib/now-playing.js`: the classic now-playing card's player logic, now shared: service icon,
  `positionOf` (progress between updates), `qualityParts` (quality word, source unless it is the
  streaming service, details "24 bit / 96 kHz"), `visualWanted` (select + live switch), `mmss`.
  `cards/now-playing-card.js` imports it instead of its own copies (behaviour unchanged; its 29 tests pass).
- `cards/ng/pages/music.js`: the page. The header's switch and `views`/`step` exist only with
  `media.hifisync.enabled` (3 views; a swipe left/right writes `music/<sub>`). Without HiFiSync one view.
- `cards/ng/pages/ambient-music.js`: the takeover / rotation screen (no transport; tap = `data-go="music"`).
  With HiFiSync it cycles Now playing / System / Room with the classic sequence timing.
- `cards/ng/widgets/music-now.js`: cover, where, title, artist + album, progress (1 s tick), transport
  with the no-skip rule (`noSkip` from player-panel.js), quality line, the visual strip, the room level.
- `cards/ng/widgets/music-side.js`: Up next (only when the player has a `queue`/`media_queue`
  attribute), "Hi-fi draws N W" (power_meters by name, else `mains.power`), volume slider (one `volume_set` on lift).
- `cards/ng/widgets/music-visual.js`: the hosted `ambient-wave-card` with the classic card's bindings
  (`visual_options[select state]`, `live` switch; the config carries `look: sensor.<p>_music_look`), fed every
  hass through the page's `onHass`; absent element / classic / live off → a simple breathing sine wave, no error.
- `cards/ng/widgets/hifi-feed.js`: `domosenso_frame/lovelace_music` every 4 s + `MusicPlaylist`;
  `loop: true` in the Dashboard (the chosen view stays, its parts turn), `loop: false` in Ambient (classic sequence).
- `cards/ng/widgets/music-hifi.js`: `HiFiContextView` (lib/hifisync-context.js) in a card, themed through its
  CSS variables; host `data-own-swipe` (its own drag/swipe), `still` in Ambient; "N on the sofa" from the listeners sensor.
- `cards/ng/widgets/music-data.js`: helper ids, `isPlaying` (bridged `binary_sensor.<p>_media_playing`, else the
  player), `musicMode` (takeover default; `input_boolean.<p>_page_music` off = none), queue, meters, level.
- Tests: `pages/music.test.mjs` (11), `pages/ambient-music.test.mjs` (7).

Edited (minimal):
- `pages/ambient.js`: `screenOf` (step `music` → `ambient-music`), `stepsOf` appends `music` in rotation mode,
  takeover in `update` (`left` remembers the screen, rotation waits, dots hidden), a swipe during takeover leaves it
  until the player stops, `onHass` forwarded to the step, music helper ids in `entities`.
- `ramka-app.js`: `import "./pages/music.js";`.
- `translations/{en,de,pl}.json`: `ng.music.*`.

## Tests

`node --test components/ramka/cards/ng/ components/ramka/cards/no-literals.test.mjs components/ramka/cards/now-playing-card.test.mjs components/ramka/cards/lib/`: 596 pass, 0 fail.
Review Focus 5: "takeover: the music stands in while the player plays, and Ambient returns to the screen it left when it stops".
Visual absent: "visual absent: the wave in its place, no error; once defined the hosted card gets every hass".
Harness screenshots (music night 1280×800, day 1100×720, portrait 820×1180, ambient far) render with verdict OK.

## Concerns

- The harness fixture's player is `playing` with no `music_mode`/`media_playing` states, so Ambient
  in the browser matrix now shows the takeover screen (correct behaviour, default takeover). Task 10
  may want the fixture's player paused, or a mode state, for the Ambient cases.
- Up next: Home Assistant's media_player has no standard queue; I read a `queue` / `media_queue` attribute
  list (`current: true` marks the playing item). No current integration fills it, so Up next is absent in practice.
- System/Room reuse HiFiSync's own view (its layout, copy and measurements) inside an NG card rather than
  the prototype's hand-drawn chain/room with a side spec card; the prototype's side card content is part of that view.
- `input_boolean.<p>_page_music` off suppresses takeover and the rotation step (classic parity), not in the brief.
- Committed `cards/now-playing-card.js` (classic) to import the shared lib: outside `cards/ng/`, behaviour-neutral.
