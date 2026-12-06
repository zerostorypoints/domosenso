# SPEC-065: media-screen, a calm now-playing screen for any browser screen, and the screen content contract

Status: approved 2026-12-05 by the maintainer. Source: a maintainer's home designed and ran it as a live prototype on a
12.3" 1920×720 bar (screen-host, SPEC-064) on 2026-12-05, judged from the sofa over several rounds
(layouts, colour, black level, levels apart from the music). Related: SPEC-064 `screen-host` (the
device a page runs on), SPEC-063 `music-bar` (open PR: screen classes as data, a web renderer for a
12" class), SPEC-026 amendment of 2026-12-05 (the Ramka's screen contract, driven by the knob).

## Goal

1. **`media-screen`**: what is playing, shown calmly on a screen across the room. The cover on the
   left, title and artist large, the room's sound as a slow shape, the levels (volume, room dB)
   apart from the music, today's listening; colours harvested from the cover. Five layouts and a
   few background options, chosen in Home Assistant from the sofa. It is **content**, not a device:
   it runs in any browser screen (a screen-host PC, a Ramka tablet, the music bar's web class).
2. **The screen content contract**: a screen offers a list of contents and shows the one chosen;
   a content component announces itself so that screens find it. The same list works for the
   cupboard screen, the Ramka and later screens.

Placement test (`docs/PRINCIPLES.md`): Home Assistant's own media cards are made for a phone or a
dashboard at arm's length, not for a bar read from 3 m, and know nothing of the room's sound or the
cover's colour; a second home needs it (the music bar's 12" class is a second home's request) →
**a component**, plus a contract shared by every screen.

## Devices

None of its own. It needs a screen with a browser that shows a Home Assistant dashboard: tested on
screen-host (SPEC-064: NUC, Chromium in cage, 1920×720 at 3 m). It reads:

| need | required | tested |
|---|---|---|
| a media player | yes: title, artist, cover (`entity_picture`), position, duration, volume | a template player over a Naim, and an Apple TV through it |
| quality, source, streaming service | optional sensors | the home's audio-chain sensors |
| the room's spectrum and level | optional: audio-sensor's 31-band spectrum (CSV) and sound level + its SPL offset | audio-sensor 0.5 (Atom EchoS3R) |
| listening hours, playing state | optional: daily and weekly hours, a playing `binary_sensor` (its history draws today's ribbon) | the home's utility meters |

Without the optional ones the parts that need them stay away (no shape, no levels, no diary ribbon).

## What it shows (as judged on the real screen)

Measured rules from the research (in the design canvas and the prototype's notes): from 3 m a
12.3" bar is 5.6° wide; title ≥ 100 px (136 at best), artist 100 px, quiet line 60 px, nothing
essential smaller; two or three readable things; one slow, eased motion; no controls at rest.

- **The cover** fills the left square (height × height), with a margin of 36 px at 720 px on every
  side (scaled with the class; added 2026-12-05 from the sofa) so the background shows around it. Without a cover (TV, an app) the square
  shows the home's picture for that app or source (input `source_logos`, name → URL, matched without
  case against `app_name`, the title and the source; added 2026-12-05 at the maintainer's request:
  "Netflix has its characteristic red N"), else a light surface with a TV symbol; the source name
  drops to the quiet size either way: it is information, not an artist. Logos are trademarks: the
  catalog ships none, the home keeps its own under `www/`.
- **Text** on the left of the field: title (serif, Newsreader), artist (Manrope), a quiet line with
  quality and service only.
- **Levels** apart from the music, at the right end of the sound line: volume (%) and the room in
  dB (sound level + offset, smoothed, updated every 2 s), each with a small symbol.
- **Progress** as a thin line along the bottom edge, only when the player reports a duration.
- **Nothing playing**: a clock with today's and this week's listening.

Layouts (`input_select.<prefix>_layout`):

| layout | what makes it |
|---|---|
| Sleeve | empty space; title and artist high; the room's sound as a ridge in a band below them |
| Record | the vinyl disc half out of the sleeve, its grooves lit by the 31 bands (bass outside), a sheen turning once in two minutes, the label in the cover's colour |
| Diary | the track at the top; today's hours large; a 24-hour ribbon of when music played (from the playing sensor's history) |
| Passage | no line: the field fills slowly in the cover's colour over the track's length; elapsed and total time |
| Portrait | the room's sound as a large shape filling the field; the track a caption beneath |

Colour (harvested from the cover in the browser, k-means on a 48×48 copy, OKLCH): background the
dominant hue, dark and quiet; accent the most vivid colour covering ≥ 1 %, lightened to ≥ 4.5:1;
text off-white tinted by the background, ≥ 7:1 (title, artist) and ≥ 4.5:1 (quiet line).
Colour schemes (`input_select.<prefix>_background_style`, named "colour scheme" in HA; the cover
colour strength is no longer on the settings page), three modes with defined behaviour
(amended 2026-12-05 at the maintainer's request, judged on the screen):

- **From the cover**: dynamic. Up to five main colours of the cover each get a role: background
  (the dominant one, dark; strength 0–20 %, `input_number.<prefix>_background`), line (the most
  vivid one, readable: ridge outline, progress, disc label), fill (a second hue of the cover at least
  30° from the line's, else the line's: ridge area, Passage fill, Diary ribbon; drawn at 28 %, so it
  reads as a colour on the dark field, 14 % when it is the line's own), text (off-white
  towards the background). They change with the track (1.4 s).
- **Black**: a fixed look, the same for every cover: black, text `#f2f2f2` / `#bdbdbd` / `#8a8a8a`,
  line and fill `#d0d0d0` (areas at 12 %). The cover (or an app's logo) is the only colour on the screen.
- **Warm card**: a fixed look too: warm charcoal `#2b2621`, ivory text `#f3ebdd` / `#d8ccb8` /
  `#a89c88`, amber line and fill `#d9a35b`; lifted, it hides a panel's cold backlight glow.

Then **Grain** (`input_boolean.<prefix>_grain`, a still paper
texture); **Corner correction** (`input_number.<prefix>_corner`, darkens one corner against a panel's
uneven backlight; a 12.3" bar's top-left was the case).

## Screen classes (shared with SPEC-063)

A layout is drawn for a **screen class**, the descriptor SPEC-063 introduces: `id`, `size`,
`diagonal_in`, `viewing_distance_m`, `renderer` (`web` here). `media-screen` ships
`classes/bar-1920x720.yaml` (12.3", 3 m; the tested one) and `classes/bar-1920x480.yaml` (the music
bar's panel, 4 m), and draws from them, not from fixed pixels:

- the cover square is the class's height; the text field the rest;
- text sizes keep the viewing angle of the tested reference (12.3" bar at 3 m: title 136 px,
  artist 100, quiet line 60), scaled by (far distance / 3 m) × (reference pixel pitch / the
  class's pitch), SPEC-063's type scale, so the same layout is as readable on every class; where two lines do not fit the
  height (1920×480 at 4 m), the layout drops what it marks optional (the quiet line first, then the
  artist moves beside the title);
- a class may override the sizes, as SPEC-063 allows.

On the music bar's own ESP32-P4 (renderer `lvgl`) the web card does not run; showing media-screen
there is a port of its layouts to that firmware, out of scope here and to agree with that spec's
author.

## The screen content contract (version 1)

**A content** is a component that can fill a screen. It offers `sensor.<prefix>_screen_content`:
state the content's label; attributes `screen_content: 1`, `component`, `label`, `path` (the
dashboard path that shows it, e.g. `/<dashboard>/0?kiosk`), `classes` (the screen classes it draws
for, empty for any size). `media-screen` offers one per installed instance; the Ramka offers its
dashboard (a one-line addition to the ramka package, in this PR).

**A screen** (a device that shows contents) offers the choice as `input_select.<prefix>_content`:
its options are the labels of every content sensor (filled by an
automation the screen's package carries, on start and whenever a content sensor appears or goes),
plus **None** (the device's own default). Choosing one makes the screen show that content's `path`.
It also offers the Ramka's existing screen contract sensor (`screen_contract: 1`) for remotes.

- **screen-host** (SPEC-064, amendment in its own PR): the option list as above; its agent opens the
  chosen path in the running browser through Chromium's DevTools endpoint on localhost (no restart,
  no file written), and falls back to `KIOSK_URL` when the content goes. `input_boolean`, brightness
  and power stay the device's own.
- **The Ramka tablet** as a screen choosing contents: later (it needs the tablet's browser to
  navigate on command); the Ramka as a content: in this PR.
- **The music bar**: its web classes take any content whose `classes` include theirs; its LVGL bar
  shows its own panes.

Decision: `screen_content` and `screen_contract` are plain integers; a screen refuses a higher one it
does not know. Labels are English (rendered once, as the Ramka's).

## Inputs

| name | type | default | example (demo home) |
|---|---|---|---|
| `prefix` | slug | `media_screen` | `living_room_media` |
| `name` | string | `Media screen` | `Living room media` |
| `class` | screen class id | `bar-1920x720` | `bar-1920x720` |
| `media_player` | entity_id | — | `media_player.living_room` |
| `quality_sensor`, `source_sensor`, `service_sensor` | entity_id | none | `sensor.living_room_quality` |
| `spectrum_sensor` | entity_id | none | audio-sensor's spectrum |
| `level_sensor`, `level_offset` | entity_id | none | audio-sensor's sound level, its SPL offset sensor |
| `playing_sensor` | entity_id | none | `binary_sensor.living_room_playing` (history for the diary) |
| `hours_today`, `hours_week` | entity_id | none | utility meters in h |

## Provides

| entity | | |
|---|---|---|
| `input_select.<prefix>_layout`, `_background_style` | stable | options additive-only |
| `input_number.<prefix>_background`, `_corner`; `input_boolean.<prefix>_grain` | stable | |
| `sensor.<prefix>_screen_content` | **frozen** (contract v1) | the content's announcement |
| `custom:media-screen-card` | stable | config: the inputs' entities, `class`, `prefix` |
| dashboard `<prefix>` (one view per class, kiosk mode) | stable path | |

Consumes: the entities in Inputs; screen-host's `input_select.<prefix>_content` is the consumer of
the contract (no dependency the other way).

## Artifacts and layers

| artifact | layer |
|---|---|
| `cards/media-screen-card.js` + `cards/lib/` (harvest, layouts, drawing) → `www/domosenso/media-screen/<version>/` | managed |
| `templates/package.yaml.j2` → `packages/media_screen.yaml` (helpers, content sensor) | managed |
| `templates/dashboard.lang.yaml.j2` → the screen dashboard (one view, the card at the class's size) | managed |
| `templates/settings.lang.yaml.j2` → a settings dashboard for the phone (layout, background, grain, corner, and the device's brightness and power when a screen-host is named) | managed |
| `classes/*.yaml` | catalog |
| ramka: `sensor.<prefix>_screen_content` in its package | managed (ramka minor version) |

The live prototype's NUC page server (a home's local test) is not shipped: the card reads Home
Assistant directly in the browser, as every catalog card does; the cover comes through HA's proxy
(same origin, so the browser may read its pixels for the colours).

## Compatibility

New component and a new contract (`screen_content: 1`): additive. The Ramka gains one sensor
(additive). screen-host gains `input_select.<prefix>_content` and the navigation in an amendment
(its PR). A home running the prototype moves its helpers by keeping `prefix` (its entity ids then
stay).

## Tests

- Unit (node, as other cards): harvesting on recorded palettes (contrast ≥ 7:1 / 4.5:1 on light,
  dark, saturated, monochrome, pastel covers); class geometry and type scale for both classes;
  each layout's element placement (no overlap of text and shape at 1920×720 and 1920×480);
  missing optional sensors; source-only line; content sensor's attributes.
- `catalog_check`, `ha-check` on the rendered package and dashboards, the privacy test.
- Acceptance on a screen-host: every layout and background from the phone; a real cover; TV
  without a cover; nothing playing; the content chosen from the screen's list.

## Out of scope

The ESP32-P4 port; the Ramka tablet navigating on command; controls on the screen (touch reveals
them later); album history colours in the diary ribbon (the ribbon uses the current accent).

## Open questions

1. The music bar's class at 4 m on 1920×480: the type scale leaves one line of text; agree the
   reduced layouts with SPEC-063's author.
2. Should the screen content list live in a shared helper (one list for all screens) instead of
   each screen's own `input_select`? Proposed: each screen its own, filled from the content sensors.
3. Name of the dashboards and their paths per class (`/<prefix>/0` with the class in the view)?
