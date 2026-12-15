# SPEC-089: media-screen Spectrum view, the bar's spectrogram

- **Status:** approved 2026-12-14 by the owner, in session.
- **Source:** a home owner, 2026-12-14, after the Rhythm view went live: "a view in the Rhythm
  view's template, from the frequency side; at least one variant combined: the rhythm grid on the
  left, the spectrum in the wheel. One microphone must be enough, no external APIs, the band
  colours as in Rhythm." Four sketched variants (radial spectrum, spectrogram in clock time,
  combined, three level rings); the owner picked **the combined one** (sketches in
  `SPEC-089-assets/`).
- **Builds on:** SPEC-084 (live frames, the relay, `openLiveFeed`), SPEC-085 and its Amendment 1
  (the analysis service's tempo, `rhythm()`, the Rhythm view, its grid and empty states), SPEC-067
  (media-screen views), SPEC-068 (Pocket's view chips).

## Goal

A home with live-sound and the media screen gets a second live view, **Spectrum**: on the left
exactly the Rhythm view's column (tempo, confidence bar, the bar's 16 × 3 grid); on the right, in
the same 560 px wheel, a **spectrogram in the bar's time**. The angle is the phase in the bar (the
hand turns once per bar, as in Rhythm), the radius is the frequency (31 third-octave rings, bass
inside, treble outside, in the three band colours), the colour's strength is the level. A steady
groove paints a still figure: the kick's bass at the same four angles, the snare's middle on two
and four, the hats around the treble rim. A fill, a break or a new track shows as colour off it.

It works with **one** board, and needs no firmware, relay, gateway or analysis-service change: it
reads the type-1 frames every board already sends and the `rhythm()` the client already has.

Placement test (`docs/PRINCIPLES.md`): (1) Home Assistant has no stream fast enough for a
spectrogram (SPEC-084's measurements). (2) Any home with live-sound and a media screen can use it
unchanged: **an additional view in `media-screen`** (SPEC-085's rule: every visualisation of a live
analysis is a new view, never a change of an existing one).

## Live data: what is there (checked in the code, catalog `claude/rhythm-mood-integration`)

| source | gives | rate | delay to the screen | one board? | used here |
|---|---|---|---|---|---|
| type 1 live | 31 third-octave bands 20 Hz–20 kHz, dBFS in 0.5 dB steps; onsets 4 blocks (10.7 ms) × 4 bands | ~23/s per board | ~85 ms window + ~26 ms transit (median, p90 34) | yes | **spectrogram**, grid (via Rhythm's code) |
| type 2 bass | 205 bins 1.46–300 Hz, magnitude and phase | ~12/s, PDM boards only | as type 1 + grouping ≤ 60 ms | PDM only | no (an ES8311 board lacks it) |
| type 3 decay | EDT, T20 per octave | events | — | yes | no |
| type 4 levels | LAeq, LCeq, LCpeak, crest, loudness, L90, hum, clips, `spl_offset`; dB SPL | 1/s | ≤ 1 s | yes | "too quiet" reason |
| type 16 rhythm (derived) | BPM, confidence, state, next beat on the boards' clock, period, board | on each estimate, ticked 1/s | grid-referred; the beat is predicted ahead | yes | number, bar, hand, angle |
| `/analysis` JSON | tempo; energy, loudness, activity, brightness 0–1 (SPEC-086, not on this branch) | poll | 10 s window, 5 s smoothing | yes | no (too slow for the wheel) |

Facts that shape the design (verified in code): type-1 bands are **dBFS, not SPL** (header flag
bit 1, calibrated offsets, is 0 in v1), so the picture is relative, never a dB scale. The client
keeps only the **newest** frame per (board, type) and arms it once per animation frame: a screen
under ~23 fps skips frames. `rhythm()` gives `nextBeatAt` in `performance.now()` time and
`boardMac`, the board the tracker chose.

## Design

```mermaid
flowchart LR
  B["one or more audio-sensor boards<br/>type 1: 31 bands + onsets, ~23/s<br/>type 4: levels, 1/s"] -- ESP-NOW --> G[gateway] --> R["relay :8124"]
  R -- /live --> A["analysis service<br/>tempo tracker"]
  A -- "/publish: type 16 rhythm" --> R
  R -- "/live (worker)" --> C["openLiveFeed()<br/>latest(mac,1) · latest(mac,4) · rhythm()"]
  C --> L["left column (Rhythm's code)<br/>BPM · confidence · 16×3 grid"]
  C --> S["SpectrumRing (new, lib/spectrum.js)<br/>frame → bar phase → sector × 31 bands"]
  S --> W["wheel 560 px<br/>31 rings · hand · beat ticks"]
```

Screen layout (1920 × 720, the Rhythm view's slots, nothing moves between states):

```
 x=96                         x=736          x=1032                    x=1592
 ┌──────────────────────────────┐            ┌──────────── 560 ────────────┐  y=80
 │        124  BPM   (200 px)   │            │   treble rings (4–20 kHz)   │
 │ ████████████████░░░░ conf    │  y≈330     │   middle rings (160 Hz–3k)  │
 │ (reason line, empty state)   │            │   bass rings (20–125 Hz)    │
 │ ■□■□■□■□■□■□■□■□  treble     │  y=532     │   hand: one turn per bar    │
 │ □□□□■□□□□□□□■□□□  middle     │            │   4 beat ticks              │
 │ ■□□□■□□□■□□□■□□□  bass       │  y=640     └─────────────────────────────┘  y=640
 └──────────────────────────────┘
```

### 1. View

- Id `spectrum`, option "Spectrum" (pl "Widmo", de "Spektrum"), switch
  `input_boolean.<prefix>_view_spectrum` (on by default), Pocket chip "Spectrum", order right after
  Rhythm. Not in the idle round (as Rhythm).
- **Offered** with `live_feed` set (SPEC-085 A1.1). **Filled** while something plays, the feed is
  `live` and the source board's LAeq (type 4) is at or above 35 dB in the last 3 s. Unlike Rhythm
  it does **not** need a lock: without one the wheel turns in clock time (§3).

### 2. Left column: the Rhythm view's, shared

- The same tempo number, confidence bar and 16 × 3 grid, the same code (a shared left-column helper
  factored out of `RhythmView`, not a copy), the same colours and states (A1.2). The two views read
  the same beat: switching between them keeps the figure's rotation.

### 3. Right: the bar's spectrogram

- **Source board:** `rhythm().boardMac` when the tracker has one; else the first board of
  `live_feed` whose type 1 is live. One board is enough; the source changes only when its frames go
  stale (no hopping between boards while one is live).
- **Rings:** 31, one per third-octave band, from a 70 px hole outwards; three groups with 8 px gaps,
  in the Rhythm rows' split: **bass** 20–125 Hz (9 rings, orange), **middle** 160 Hz–3.15 kHz
  (13, green), **treble** 4–20 kHz (9, blue). Band colours of `bandColours()` (`lib/rhythm.js`) for the page (light
  `#c8560a` `#23864a` `#2a64b0`, dark `#f59a4a` `#5fcf8a` `#6fa6f0`).
- **Angle:** with `rhythm()` locked or held, a frame is placed at its **bar phase**: its time
  (`performance.now() − ageMs`, minus the frame's 85 ms window centre) through `barPhase()` of
  `lib/rhythm.js`. Without a lock (searching, or no analysis service), a fixed period of 2 s per
  turn (a 120 BPM bar; inference), no beat ticks, the hand still turns.
- **Sectors:** 64 per turn (four per grid step; at 120 BPM a frame spans ~1.4 sectors). A frame
  paints the sectors from its start phase to its end phase; a sector a skipped frame left empty
  takes its neighbour's value (a slow screen draws a coarser picture, never an older one).
- **Memory:** each (sector, band) keeps `max(new, old × decay)`, decay so a value falls to a quarter
  over **four bars** (the Rhythm wheel's four bars of dots): the groove builds up, a change fades in
  within a bar and the old figure fades out over four.
- **Level → colour:** each ring against its own loudest of the last 10 s (95th percentile of its
  dBFS), 30 dB below that is nothing, the top is full colour, squared (the grid's contrast rule,
  A1.2). Per ring, because music's spectrum falls off by 20–30 dB from bass to treble and a common
  scale would leave the treble blank (inference: tune on recordings). No dB scale is shown: the
  bands are dBFS, uncalibrated.
- **Hand and ticks:** as Rhythm: the hand at "now" (with `display_lag_ms`), four beat ticks, the
  passed one lit 120 ms in the accent, at most 3 flashes a second. The newest painted sector trails
  the hand by the frame's delay (~110 ms, about 20° at 124 BPM): honest, and the same lag the dots
  in Rhythm show.
- **Drawing cost:** the spectrogram lives in an offscreen polar canvas; each animation frame paints
  only the sectors new frames touched, and the decay is applied as one translucent fill over the
  buffer once per grid step. Budget: ≤ 4 ms per frame on the media screen's PC (to be measured).
- **Reduced motion:** no hand, no flashes; sectors keep painting (colour changes, nothing moves).

### 4. Empty state (A1.1's rule)

The frame, the rings' faint tracks and the left column's slots stay; one reason line under the bar:

| reason (en) | pl | when |
|---|---|---|
| No live sound from the microphones | Brak dźwięku na żywo z mikrofonów | `status()` not `live` |
| Nothing is playing | Nic nie gra | the player is idle |
| Too quiet to draw the sound | Za cicho, żeby narysować dźwięk | LAeq < 35 dB for 3 s (type 4) |

While searching for a beat the view is **filled**: the spectrogram runs in clock time, the number
shows `—` and the line under the bar says "Listening for a steady beat", as in Rhythm.

## Devices

| role | required | tested | assumed |
|---|---|---|---|
| audio-sensor board | one, live frames on (SPEC-084) | — | any board type; type 2 not needed |
| screen host | live-sound relay; analysis service optional (without it: clock time, no tempo) | — | as SPEC-085 |
| media screen | SPEC-064's PC | — | 1920 × 720, Chromium kiosk |

## Integrations

None new. No external API.

## Inputs

None new: the view needs `live_feed` (media-screen) and uses `display_lag_ms` if set.

## Provides

- `media-screen`: view id `spectrum` in `input_select.<prefix>_view` and
  `input_boolean.<prefix>_view_spectrum` (both lists `additive-only` already).
- No wire format, entity or client API changes.

**Consumes:** `openLiveFeed()` `latest(mac, 1)`, `latest(mac, 4)`, `status()`, `rhythm()`
(SPEC-084 §5, SPEC-085 §6).

## Artifacts and ownership

| artifact | layer |
|---|---|
| `components/media-screen/cards/lib/spectrum.js` (sectors, memory, level scale; no DOM) and tests | managed (installed card) |
| `SpectrumView` in `media-screen-views.js`; the left column factored out of `RhythmView` | managed |
| the view option and switch in the package template, translations en/de/pl, Pocket chip name | managed |

## Compatibility

- Additive: a new view, on by default, offered only with `live_feed`; Rhythm's layout and code
  paths unchanged in behaviour (the left-column refactor is covered by Rhythm's existing tests).
- `UPGRADE.md` (media-screen): the new view; switch it off with `input_boolean.<prefix>_view_spectrum`.

## Notices

None: the view tells nothing new beyond its empty-state line.

## Tests

- **node --test, `lib/spectrum.js`:** a frame at a known bar phase lands in the right sectors; a
  skipped frame's sectors take the neighbour; four-bar decay to a quarter; per-ring scale (a ring
  30 dB under its 10 s peak draws nothing, at the peak full); clock-time fallback without a lock;
  source board choice (tracker's board, else first live, no hopping).
- **node --test, views:** `spectrum` offered/filled per §1; the three empty reasons; the left
  column identical to Rhythm's (same DOM, same states); switching Rhythm ↔ Spectrum keeps slots.
- **catalog_check**, translations complete; `ha-check` of the package (the new option and switch).
- **On the screen (prototype, the owner's test instance):** a steady track draws a still figure
  within two bars after the lock; frame time ≤ 4 ms on the media PC; screenshots light and dark,
  filled, searching and each empty state (PR evidence).

## Out of scope

- Calibrated dB on the wheel (needs the boards' calibrated type-1 flag; a later firmware change).
- Type 2's fine bass in the inner rings (only PDM boards send it; a later option).
- Several boards at once (one ring set per board); a room comparison belongs to its own view.
- Any change to the firmware, the relay, the gateway or the analysis service.

## Open questions

1. Without a lock: turn in 2 s clock time (spec, inference) or wait still until the lock? The
   2 s turn keeps the view alive while searching; the figure then drifts.
2. Per-ring scale vs. one scale per band group: per ring shows every band's rhythm but hides the
   tonal balance (a bass-heavy track looks like a bright one). Inference: per ring reads better from
   the sofa; to try both on the screen.
3. 64 sectors: enough at 60–180 BPM? (At 180 BPM a bar is 1.33 s, ~31 frames: about two sectors a
   frame; verified by arithmetic only.)
4. Name: "Spectrum" / "Widmo", or "Sound in time" / "Dźwięk w takcie"?

## Amendment 1 (2026-12-14): the radar, contrast, the level

**Source:** the owner on the screen, after the first deploy: "both BPM and dB are interesting, I miss
dB on this view"; "it is hard to follow the differences in the sound… maybe the wheel should darken
after the radar passes". The first screenshot showed nearly every cell lit (open question 2).

- **Each turn replaces the last** (§3 Memory changed): a sector takes the newest frame's value, no
  longer the maximum of four bars. With the maximum every cell stayed lit and a change never showed.
  The four-bar decay stays only to clear the wheel after a pause.
- **The radar:** a sector's strength follows how long ago the hand passed it: full just behind the
  hand, falling (squared) to 15 % just ahead of it. Ahead of the hand the wheel shows the last turn
  faintly, so the new turn reads against it: the same groove repaints the same figure, a change shows
  as colour where last turn's was dim, or the reverse. Reduced motion: no radar (every sector full).
- **Contrast:** 18 dB under a ring's 10 s top is nothing (was 30 dB), still squared.
- **The level:** under the confidence bar, in the tempo's column, the board's LAeq (type 4, dB SPL,
  1/s) as a second number (104 px, "dB" small beside it), `—` without a level for 3 s. In the empty
  state the reason line takes its place (the number hides). The picture is rebuilt every 50 ms or on a
  new frame, so the radar moves smoothly.

```mermaid
flowchart LR
  F["type 1 frame<br/>31 bands"] --> S["sector at its bar phase<br/>value replaces last turn's"]
  H["hand phase"] --> R["radar fade per sector<br/>1 behind the hand → 0.15 ahead"]
  S --> P["pixel alpha = value × fade"]
  R --> P
  L["type 4 LAeq, 1/s"] --> N["dB number under the bar"]
```

Tests: a new turn replaces a cell; the radar's full / floor / order and no radar without a hand; the
level's 3 s expiry; the view shows the newest LAeq and keeps Rhythm's slots plus the level.

## Amendment 2 (2026-12-14): the wheel as a radial spectrum (sketch A), a prototype

**Source:** the owner after Amendment 1 on the screen: "something is still missing; make a prototype
of the wheel from option A (leave the rest). The radar is a little annoying, though from a distance
the picture looks great, as if painted with a brush; I like that effect a lot."

- **The wheel (default):** 31 bars, one per third octave, from a ring (radius 112 px) outwards, up to
  114 px long, 22 px wide; bass at the top, going clockwise; band-group colours as before. A faint
  track under each bar keeps its place when the band is silent. Five frequencies small outside the
  bars: 63, 250, 1k, 4k, 16k. No hand, no ticks (the tempo stays on the left).
- **Scale: one for all bands** (not per ring, as the painted wheel): the loudest band's 10 s top
  (95th percentile) is full length, 45 dB under it is nothing, linear. The spectrum's shape stays
  (bass long, treble short), as in the sketch.
- **Ballistics:** a bar rises with a 30 ms time constant and falls with 250 ms; its peak mark (6 px,
  4 px past the bar) holds 1.2 s, then falls 60 % of the length a second, never under the bar. No
  frame for 300 ms: the bars fall to nothing.
- **The painted wheel stays** (Amendment 1) behind the card option `spectrum_wheel: paint`
  (default `bars`), so the two can be compared; open question 5 decides whether it stays, goes, or
  returns as a texture under the bars (the owner liked its brush look from afar).
- The left column (tempo, confidence, dB, grid) is unchanged.

```mermaid
flowchart LR
  F["type 1 frame<br/>31 bands, dBFS"] --> T["one scale: top of all bands (10 s)<br/>45 dB range → 0..1"]
  T --> B["ballistics<br/>rise 30 ms · fall 250 ms"]
  B --> W["31 radial bars<br/>bass at the top, clockwise"]
  B --> P["peak marks<br/>hold 1.2 s, then fall"]
  P --> W
```

5. Open question: the painted wheel (Amendment 1): drop it, keep it as the option, or bring its brush
   texture back under the bars?

Tests: one scale (half the range is half the length), rise faster than fall, the peak holds then falls
and never under the bar, stale frames fall to nothing, bass at the top clockwise; the view draws bars by
default and the painted wheel with the option.

## Amendment 3 (2026-12-14): bars that fade like the grid, a painted trail, dB on top

**Source:** the owner on the screen after Amendment 2: "the wheel's colours look different from the
grid on the left, another vibe; at least some bars should fade like the squares. Can we get a
painting effect as with the [painted] wheel? I'd move BPM near the grid and dB to the top."

- **A bar's strength** follows its band's own level (the painted wheel's per-ring scale: 18 dB under
  the band's 10 s top is nothing, squared), drawn with the grid's rule `alpha = 0.25 + 0.75 v`, with
  the bars' ballistics. The length stays on the common scale (the spectrum's shape); a band that is
  loud but no louder than lately is dim, a band that rises is bright, as the grid's cells.
- **Grain:** a bar is drawn as 6 px blocks along its length with 1.5 px gaps and a fixed ±12 %
  alpha grain per block, the painted wheel's cell texture.
- **The painted trail:** every frame stamps the bars at 22 % of their strength, with a fresh grain per
  block, on a layer that fades with a 600 ms time constant; the wheel draws the layer under the bars.
  A falling or moving bar leaves soft, uneven strokes past its end, like a brush. No hand, no radar.
- **Left column:** the room's LAeq on top in Rhythm's large type (200 px, "dB" beside it), its bar
  under it (orange, 40–100 dB, the bar of sketch A, no scale words); the tempo under the bar at
  104 px ("BPM" beside it), just above the grid; the confidence is not drawn on this view (Rhythm
  keeps it). Empty state: the reason takes the tempo's place under the bar.

```mermaid
flowchart LR
  F["type 1 frame"] --> Len["length: one scale<br/>(45 dB under the loudest top)"]
  F --> Rel["strength: the band's own scale<br/>(18 dB under its top, squared)"]
  Len --> Bars["bars as 6 px blocks<br/>alpha 0.25 + 0.75·v, grain"]
  Rel --> Bars
  Bars --> Trail["trail layer: 22 % stamps,<br/>fades in 600 ms"]
  Trail --> Wheel["wheel: tracks · trail · bars · peaks"]
  Bars --> Wheel
  L4["type 4 LAeq"] --> Top["dB 200 px + level bar"]
  R16["type 16 rhythm"] --> BPM["BPM 104 px above the grid"]
```

Tests: a band louder than its own top draws at full strength, `barAlpha` 0.25…1, the grain is stable
per block and changes per frame; the left column's order (level, its bar, tempo) and the bar as the
level (70 dB = 50 %).

## Amendment 4 (2026-12-14): brush bars, bigger jumps

**Source:** the owner on Amendment 3's screen shot (the blocks read as LED meters): "yes, soften
them; can the bars jump more?", then "their sensitivity is too low; with a fairly rhythmic track the
bars do not change dynamically enough with the bass".

- **Brush:** a bar is five bristles side by side (no blocks, no gaps), round ends, each bristle's
  length ±7 % and strength 75–125 % by a grain that changes every 4 frames; the trail stamps the
  bars at 16 % with ±17 % bristle lengths changing every frame and fades with a 1.2 s time constant.
  The peak mark is a short soft dab at 60 % of the bar's strength.
- **Bars that beat** (the owner, listening to a rhythmic track: "the bars do not move with the bass
  enough"): 40 % of a bar's length is the spectrum's shape on the common scale (30 dB range, was
  45); 60 % is the **pulse**, how far the band is over its own short average (a 600 ms exponential
  mean of its dB): `clamp((dB − mean + 2) / 8)`. A kick that lifts the bass 8 dB fills the bar,
  between kicks it sinks to the shape's part plus a little (a steady band keeps 2 of 8 dB). The 10 s
  scales were too slow to follow a beat. A band under the common range stays empty. Rise 15 ms,
  fall 120 ms (were 30 and 250). A bar's strength is the larger of its own-level and its pulse.

Tests: the length is the shape and the pulse parts (40/60); steady, a bar is the shape's part plus
the bias; a kick 8 dB over the short average fills the bar within 60 ms and it sinks again within
300 ms.

## Amendment 5 (2026-12-14): a neutral level bar with its scale; boards from Home Assistant

- **The owner:** "add small numbers under the bar, and no orange bar: too many colours." The level
  bar is the faint ink colour (`--ink3`); under it 40 · 70 · 100 (dB) in 26 px, at its start,
  middle and end. Hidden in the empty state.
- **Found on the screen:** the strip's board went silent and the views drew nothing although four
  boards sent frames: the relay's feed client has no `macs()`, so the views knew only the strip's
  board. The deck's board list now adds every Home Assistant device whose model starts with `audio-sensor` (`audio-sensor`, `audio-sensor-pdm`; by its
  MAC). Applies to Rhythm's wheel too (the same list).

Tests: the scale's three numbers in the left column's order; `audioSensorMacs` takes the
audio-sensor devices' MACs, lower case, and skips other models and devices without a MAC.

## Amendment 6 (2026-12-14): painted bars, the falling dashes back, the tempo beside the grid

**Source:** the owner on Amendment 5: "the reactivity is good; the brush is not that bad but still not
the effect the wheel had; from the earlier version I liked the falling dashes. The BPM may overlap
the visualisation, but now the texts run together: more air on the left, or put the BPM right of
the squares, between them and the wheel, smaller."

- **Painted bars:** each bar is 3 columns × 16 rings of cells (1 px gaps between rings, 24 % of a
  bar's angle as the gap between bars), drawn through a pixel → cell lookup as the painted wheel
  was. A bar lights its cells up to its length at its strength (`0.25 + 0.75 v`); every cell fades
  to a third in 900 ms, so a falling bar leaves a fading mosaic; a fixed grain per cell (72–100 %)
  and a 6 % floor (the track) give the painted surface. The bristles and the trail of Amendment 4
  are gone.
- **Peaks:** the dashes of Amendment 2 again: 6 px, full strength, square ends, hold 1.2 s, then
  fall.
- **Layout:** the tempo leaves the left column: 64 px number with "BPM" at 28 px, its foot on the
  grid's foot, right of the grid (x 776), between it and the wheel. The left column keeps the level,
  its bar and its scale, with Rhythm's spacing.

Tests: cells light to the bar's length and fade above it (e⁻¹ after 900 ms); the map's hole, the
gap at the top between the last and the first bar, band 0 at the first bar's angle; the view's
skeleton puts the tempo after the grid.

## Amendment 7 (2026-12-14): brush over the mosaic, no peaks, a faint track; steadier boards

**Source:** the owner on Amendment 6: "add a faint background under empty bars; the peak dashes: out
after all; the earlier brush may have been a bit nicer, only without the dot: something between the
two. The layout is nice. Now and then the screen loses the measurements and everything disappears,
or the wheel suddenly resets: why?"

- **The wheel:** the mosaic of Amendment 6 stays at full strength over a 12 % track (`0.12 + 0.88 ·
  cell · grain`): the owner: "what is nice in these bars is that the music's pulse shows in the
  changing intensity of the mosaics". Over it, five bristles (Amendment 4) as a light glaze: square
  ends (no round dot), lengths ±8 %, 40 % × (70–100 %) of `0.25 + 0.75 v`, changing every 4 frames.
  No peak marks.
- **Why the screen emptied (measured):** every Home Assistant restart (each deploy: 13 between 16:51
  and 18:41 UTC that day) drops all boards' entities and the screen's connection for a while; the
  strip's board was offline from 18:15 UTC (back by 18:45, when it is not known) and, before Amendment 5, the views knew no other
  board; one PDM board sent no frames at 18:45 UTC. In a 30 s sample of the screen, frames arrived
  every ≤ 80 ms and the view did not change boards.
- **Steadier:** the current board is kept through a gap of up to 2 s (`HOLD_BOARD_MS`), so a late
  frame no longer moves the wheel to another board's levels; the bars fall to nothing only after
  700 ms without a frame (was 300 ms).

Tests: a 1.9 s gap keeps the board, a 2 s silence moves it.

## Amendment 8 (2026-12-15): the track's loudness curve replaces the rhythm grid; title on top

**Status:** the owner chose **A** (default) with **B** as an option (2026-12-15); built on SPEC-092's
`landscape.js` and `footer.js` (merged from claude/track-landscape e190fc36): `lib/track-curve.js`,
the card option `spectrum_curve: bars | line | none`; a screen without `landscape_sensor` keeps
Amendment 7's grid.

**Source:** the owner: "replace the BPM visualization with a curve of loudness over the track; I miss
title, album, artist and progress on views like this one". On the sketches: "A and B from the first
series, not unified with the landscape: a full-width progress bar would repeat the progress the
curve already shows". SPEC-092 §6 was changed to match (27504a14): views whose picture runs along the
track's time (Track landscape, Spectrum) get no footer bar.

![A: bars](SPEC-089-assets/a8-curve-bars.png)
![B: line](SPEC-089-assets/a8-curve-line.png)

```mermaid
flowchart LR
  B[live-sound board<br/>type 1 bands] --> N[NUC analysis<br/>SPEC-092 landscape<br/>4 s columns, 15 min]
  N --> S[sensor.live_sound_landscape<br/>loudness, cells, until]
  P[media_player<br/>title, artist, position, duration] --> V
  S -->|landscape.js parser| V[Spectrum view<br/>curve = progress]
  R[relay frames<br/>type 1 / 4 / 16] --> V
```

- **Out:** the rhythm grid (16 steps × 3 bands) on the left.
- **Top left:** title and artist with SPEC-092's `trackLine` (title ~48 px primary ink, artist
  secondary ink, one line, cut with "…"). An empty slot when nothing plays.
- **A (default), `spectrum_curve: bars`:** the level (big dB) and the tempo (BPM) in their own fixed
  slots under the title; under them the curve: one bar per 4 s column, height = the column's
  `loudness` (with the volume steps added back: the room's real level), colour = the band group
  (bass / middle / treble, Rhythm's colours) holding most of the column's `cells` energy, opacity by
  level.
- **B, `spectrum_curve: line`:** a cover thumbnail before the title, a white line with a faint fill,
  no tempo; the level number rides on the line's tip (left of the present line near the end).
- **Both:** the x axis is the whole track (`media_duration`); the present line in the accent with the
  elapsed time under it, the duration at the right end; the unplayed part is a faint baseline. The
  curve's height is relative (dBFS from the mic, its own 30 dB window over the track), the big number
  stays the calibrated room level. Without a duration: the last 6 minutes scroll from the right, no
  duration label. Columns are those ending after the track's start
  (`media_position_updated_at − media_position`), so a reload shows the whole track at once.
- **Empty:** no sensor, or the track started before the analysis: the curve slot stays empty with a
  short reason; the wheel and the level still work.

Tests: column → bar height and colour, the cut at the track start, the present line from an
extrapolated position, no duration, the option switching A/B, the skeleton (no grid, the title line).

## Amendment 9 (2026-12-15): three lanes (bass, middle, treble) become the default curve

- **Why:** on the kiosk A8's bars came out almost all orange and flat (the owner: "mostly orange low
  bass… this direction makes little sense"). Bass carries most power in nearly all music, so the
  dominant group says little; mastered music varies little in loudness. Three sketches on the room's own
  data (one dB scale; each line against its mean; three lanes each on its own scale); the owner picked
  **the lanes** as the next direction, not yet as final.
- **`spectrum_curve: bands` (new default):** three lanes in the A layout's curve slot (level and tempo
  stay above), treble on top, middle, bass at the foot, Rhythm's band colours. Each lane is a line with
  a faint fill: the group's level per 4 s column (mean power of its bands in dB, the volume steps added
  back, smoothed over 3 columns), scaled to its own 5th–98th percentile over the track (at least 3 dB,
  so a flat lane stays flat). A column outside music breaks the line. No dot on the present line.
- **Options kept:** `bars` (A8's loudness bars), `line` (B), `none` (the grid).
- **Fix:** the elapsed time under the present line keeps clear of the duration at the right end (they
  overlapped near a track's end).

Tests: the lanes' levels, volume steps and own scales; no music, no lanes; the default and the options.

## Amendment 10 (2026-12-15): a progress bar under the curve, a bigger title, no "too quiet" flicker

The owner, on A9: "this view needs a dedicated track progress bar as first planned, at the bottom under
the chart; the title and artist bigger, at the cost of a smaller dB and chart; a text sometimes flashes
under the dB, unreadable anyway: remove it."

- **Layout (`bands` and `bars`):** the title (64 px) over the artist (44 px), each cut with "…"; the level
  (104 px) and the tempo (56 px) smaller on one row under them; the curve shorter (226 px). Under it
  SPEC-092's progress bar (`progressBar` / `fillProgress`) as wide as the curve's time axis, the elapsed time
  in the accent at its left, the duration at its right; the curve no longer draws the times. Without a title
  or a duration the bar hides (as the footer's). `line` (B) is unchanged.
- **No "too quiet" reason** while the view has a curve: it flickered under the dB in quiet passages; the
  level and the curve say it. `no_feed` and `nothing_playing` stay.

Tests: the bar and its times under the curve, none in B.

## Amendment 11 (2026-12-15): named lanes on a ground, one accent

The owner on A10 on the kiosk (a quiet track: every band above ~600 Hz under the mic's floor, an empty top
lane): "lane labels; too much orange on the left: either the vertical or the horizontal line must be
neutral; a ground under the chart would read better from a distance."

- **Lanes:** each on a faint ground (ink at 7 %), named at its right end in its band colour (en low / mid /
  high, de Tiefen / Mitten / Höhen, pl niskie / średnie / wysokie); the canvas is 100 px wider for the
  names, the time axis keeps its 760 px. A lane without data: its name in the faint ink and a dashed base
  up to the present.
- **One accent:** the present line keeps the accent; the progress bar's fill and the elapsed time go
  neutral (secondary ink).
- **Pace (an answer, no change):** the landscape publishes a 4 s column every 4 s and the deck redraws on
  each; on a 4–5 min track a column is ~11 px, and the lanes' 12 s smoothing makes the end move gently. The
  live part of the view is the wheel.

## Amendment 12 (2026-12-15): the lanes' ground survives the screen's tone curve

On the kiosk (a GIF after A11's deploy) the lanes' 7 % ground was black: the screen's `colour_gamma` (1.3)
and `colour_contrast` (1.08) push such a dark grey to 0. The ground is ink at 20 % (≈ #181818 after both).

## Amendment 13 (2026-12-15): the bass lane as bars

**Status:** the owner chose **A** of three variants (2026-12-15): A, only the bass lane as bars; B, the same
in a lane twice as tall; C, all three lanes as bars.

The owner: "the bass should be drawn as bars, not as a line." The bass is the lane at the foot of the
`bands` curve (A9–A12). The wheel's bass bars stay as they are.

![A13: the bass lane as bars](SPEC-089-assets/a13-bass-bars.png)

- **The bass lane (low):** one bar per 4 s landscape column, from the lane's foot, with a 2 px gap
  between columns. A bar's height is the column's bass level, **unsmoothed**, on the lane's own scale
  (its 5th–98th percentile over the track, at least 3 dB). The 12 s smoothing of the lines would blur
  the breakdowns and drops the bars are meant to show. The lowest bar is 3 px, so a quiet column still
  shows. A bar's opacity is `0.4 + 0.6 · n` (louder is brighter, the grid's rule). A column outside
  music leaves a gap, as the lines break there.
- **Middle and treble** stay lines with a faint fill (A9). The lanes' sizes, grounds, names, the present
  line and the progress bar are unchanged: nothing moves.
- **No ballistics:** a column is 4 s of the analysis's landscape, published once per column. The live
  motion stays in the wheel.

Tests: one bar per column; the column outside music is a gap; a breakdown sinks to the foot and a drop
fills the lane; the column before a breakdown keeps its level (unsmoothed) where the smoothed line
would dip; the view's lanes carry each column's raw level and the bass's own raw scale.

## Amendment 14 (2026-12-15): Key spectrum, a new view: Spectrum with Track landscape's key, a live edge

**Status:** the owner chose **A** of three sketches (A, Track landscape's mosaic; B, A13's lanes in each
column's key colour; C, the loudness bars in each column's key colour), with the live edge (2026-12-15), then: "as an additional, independent view; do not change Spectrum or
Landscape".

The owner: "join Spectrum with Track landscape: replace the chart on the left with the course of the key
from the landscape; the colours of the wheel and the rest from the key." Then: "can the left side refresh
about as fast as the wheel?"

![A14: the key curve](SPEC-089-assets/a14-key-curve.png)

```mermaid
flowchart LR
  HA["sensor.live_sound_landscape<br/>a 4 s column every 4 s<br/>cells, local key (30 s), chords"] --> M["mosaic + key strip + chords<br/>(a cached layer)"]
  F["live frames, ~23/s<br/>type 17 room (else type 1 board)"] --> E["LiveEdge (lib/key-curve.js)<br/>31 thirds → 24 bands, 200 ms mean<br/>room dB SPL − 120, volume steps out"]
  E --> P["the column being formed,<br/>at the present line"]
  M --> V[Spectrum's curve slot]
  P --> V
  K["the key now<br/>(the strip's right end)"] --> W["wheel: bass deep, middle the key's colour,<br/>treble pale; the present line in the key's colour"]
```

- **The view:**
  - **Identity:** id `key_spectrum`, option "Key spectrum" (pl "Widmo tonacji", de "Tonartspektrum"),
    switch `input_boolean.<prefix>_view_key_spectrum` (on by default), Pocket chip, right after
    Track landscape.
  - **Built with** `live_feed` and `landscape_sensor`.
  - **Filled** while something plays, the feed is live and the track has its landscape columns (Track
    landscape's rule). Empty reasons: no feed, nothing playing, then the landscape's reason.
  - **Not in the idle round.**
  - **Layout:** Spectrum's slots and code (a subclass): title, level, tempo, the wheel, the A10
    progress bar. Spectrum and Track landscape themselves are unchanged.
- **The key curve,** in the curve slot (760 px of time):
  - **the key strip** (8 px, the local key's colour, `keyColour`), the key's name over it where it
    changes (26 px, secondary ink). The key now is always named; an earlier name it would run into is
    left out;
  - **the chords** under it (5 px, `chordColour`);
  - **the mosaic:** Track landscape's cells (24 bands, bass at the foot, 2 px between the groups), each
    column in its local key's family (`ramp`), the light by level against the track's top (`levelOf`),
    on the lanes' 20 % ground (A12).
- **The live edge** (the owner's question): the landscape publishes a column every 4 s, and the key
  is a 30 s statistic, so neither can follow the wheel. The column being formed can: from the last
  published column to the present line (at least 6 px), the frames the wheel reads are drawn as cells.
  - **Mapping:** the 31 thirds into the landscape's 24 bands as live-sound groups them (mean power;
    floor-flagged bands count nothing).
  - **Smoothing:** a 200 ms exponential mean.
  - **Scale:** the cells' scale, the way the analysis writes it: the room's dB SPL 120 dB under
    (`ROOM_SHIFT_DB`), a board's dBFS as it is, the volume steps taken out. The edge reads on the same
    scale as the column that replaces it. It is brighter on a kick, because the column is a 4 s mean.
  - **Colours and staleness:** the edge takes the key now's colours and goes after 700 ms without a
    frame.
- **Colours from the key:** the key now (the strip's right end: its local key, else the track's when
  clear) colours the wheel (bass `cellColour(key, bass, 1)`, middle at 0.85, treble at 0.7) and the
  present line (`keyColour`). An unclear key keeps Rhythm's band colours and orange. Three greys would
  read as broken on a live picture.
- **Spectrum** keeps its curves (`spectrum_curve`: `bands`, `bars`, `line`, `none`) and its colours;
  it cannot pick the key curve. **Track landscape** is unchanged. The new view uses its lib
  (`landscape.js`, `key-colour.js`) and its translations for the key names.
- **Cost:** the strips and the mosaic are a layer drawn again only when the landscape, the axis or the
  size changes. Each frame copies the layer and draws the edge's 24 cells.

Tests: the view's place, offer, fill, empty reasons and idle round; Pocket's chip; the 31 → 24 grouping; the room's level 120 dB under and a board's dBFS as is; the volume steps
taken out; the edge's time constant, one take per frame, staleness and a source change; the default
view's classes and name; the wheel and the accent from the key now (not the track's); an unclear key
keeps Rhythm's colours; the edge fed from the room, from a board without the room, and not in
Spectrum; Spectrum's curve and colours unchanged.

## Amendment 15 (2026-12-15): Key spectrum's level in the wheel, the key in its slot; a wider curve; no flashing reasons

**Status:** the owner chose **B** of two sketches, "but not quite so wide" (A: the level in the wheel and the
key in its slot; B: the same with the wheel at the right margin and a 1000 px time axis).

The owner: "move dB into the middle of the wheel, and let dB's current place show the key now. Maybe move
the wheel a little to the right and widen the left side. A text keeps flashing on this view, something
like the music being too quiet to find the BPM."

![A15: Key spectrum](SPEC-089-assets/a15-key-spectrum.png)

- **Key spectrum only** (Spectrum and Track landscape unchanged):
  - **The level** (the room's LAeq, as Spectrum's number) is drawn in the wheel's hole: 96 px with "dB"
    small under it.
  - **The key now** (the strip's right end) takes the level's slot under the title: 84 px, in the key's
    colour, at most 410 px with "…". An unclear key shows a dash. The tempo moves to x 520 on the same
    row.
  - **The wheel** moves to x 1200 (was 1032).
  - **The curve's time axis** is 880 px (was 760), and its progress bar is as wide.
- **No flashing reasons** (Rhythm, Spectrum, Key spectrum). The text could not be read on the kiosk.
  By inference from the code, it was an empty-state reason flipping for a moment: a late frame or the
  feed's status. Once a live view has been filled, its empty reason shows only after it has held for
  3 s; when the view is filled again, the reason goes at once. A view that has not yet been filled
  says why at once. The other views are as before.

Tests: the level in the wheel, the key's name and colour, a dash for an unclear key, the 880 px axis,
Spectrum without these; the 3 s hold, filled again at once, per view, not for views without the feed;
Rhythm's reason after 3 s.

## Amendment 16 (2026-12-16): a dark glow under Key spectrum's level

Asked by the owner: the dB in the wheel's hole is hard to read with the bars lit around it. A round
glow in the field's colour sits behind the value and over the wheel's inner end: 400 px across,
solid to 50 % of its radius, 85 % at 68 %, gone at the edge. The number and the wheel are unchanged;
the glow is drawn under the number, above the wheel.
- **Smaller (2026-12-16, the owner: "too big"):** 300 px across, solid to 62 % of its radius (just
  inside the hole), 70 % at 78 %, gone at the edge: it reaches about 40 px into the bars.
