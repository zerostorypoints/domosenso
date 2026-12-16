# media-screen: upgrade notes

Newest first.

## 0.7.0 — the track landscape, the Spectrum curve, Room curve and Boomy notes

### Room curve as bars per note (SPEC-090 Amendment 3)

- Room curve shows one bar per note from 0 dB: filled where the measurement is trusted, an outline
  where it is faint. While comparing, a light tick marks where each note stood before. The plot's
  range follows the curves, so a board far quieter than the reference is no longer cut at the floor.
  The view's frame is Rhythm's: the track on top, the progress at the foot. Without a number, the
  headline's words stand large in its place. The trust bar and the boards' chips are gone, because the
  line names the board. Nothing to do.

### Boomy notes' note wheel (SPEC-088 Amendment 4)

- The wheel shows the twelve notes around and the octaves as rings, so a note and its octaves share one
  wedge. The view's frame is Rhythm's: the track on top, a wider grid, the progress at the foot. There is
  no bar and no line naming the track's notes. Boomy notes has no SPEC-092 footer any more, so
  `track_footer: false` no longer changes it. Nothing to do.

### Rhythm's new layout (SPEC-085 Amendment 2)

- The bar's grid is drawn on the wheel (16 steps on three rings); the dots and the strip under the tempo
  are gone. The track's title is on top, the bar's four beats are counted under the tempo, and the
  progress is at the foot. There is no confidence bar. Rhythm has no SPEC-092 footer any more, so
  `track_footer: false` no longer changes it. Nothing to do.

### Key spectrum: the level in the wheel, held empty reasons (SPEC-089 Amendment 15)

- Key spectrum shows the level in the wheel, the key now in the level's slot, and a wider curve.
  Rhythm, Spectrum and Key spectrum show an empty reason only after it has held for 3 s once they
  have been filled.

### Key spectrum and Spectrum's bass bars (SPEC-089 Amendments 13, 14)

- **A new view, Key spectrum** (with `live_feed` and `landscape_sensor`): Spectrum's layout with the
  track's key strip, its chords and Track landscape's mosaic in place of the curve, a live edge at the
  present line, and the wheel in the key's colours. A new switch
  `input_boolean.<prefix>_view_key_spectrum` (on by default) and option "Key spectrum"; switch it off
  there. Spectrum and Track landscape are unchanged.
- **Spectrum's lanes:** the bass lane is drawn as bars, one per 4 s column (A13).

### The room source and per-group bars (SPEC-093)

- **On by default with `live_feed`.** Once live-sound's analysis sends the room source (type 17,
  live-sound with SPEC-093 and calibrated boards), the Spectrum bars and the Sound map's live strip
  draw the room (every board averaged, in dB SPL) while it is fresh; without it they draw the board as
  before. `room_source: false` keeps the board always. Nothing to set; reload the screen after the
  deploy.
- **The Spectrum bars change for every home:** bass, middle and treble each scale against their own
  loudest of the last 10 s (B1), so a quiet treble shows; the bars no longer draw the spectrum's tilt.
  With the room source a band at the microphones' noise floor draws nothing.
- To show the room's level in Sound, Mood and the Room view, point `room_level_sensor` at
  `sensor.live_sound_room_level`; that stays the home's choice.

### Track landscape and the track footer (SPEC-092)

- **The footer changes the music views' layout for every home.** Rhythm, Boomy notes, Mood, Sound and
  Lyrics get a track footer (title, artist, progress bar) along their foot; their pictures move up and
  the wheels are a little smaller (520 px). Sound and Lyrics lose their old caption. Set
  `track_footer: false` to keep the older layout; that option stays for one minor version.
- **Additive.** Set `landscape_sensor: sensor.live_sound_landscape` (live-sound with SPEC-092: its
  analysis reinstalled with `sudo ANALYSIS=1 ./install.sh`, and boards with the chroma firmware for the
  key and chords) and render: the deck gains **Track landscape**, its `input_select` option and
  `input_boolean.<prefix>_view_track_landscape` (turn it on on the settings page), an automation that
  sends the player's volume to live-sound, and fingerprints in the Evening view (with the mood views on).
  Reload the screen after the deploy.

### Room curve before and after (SPEC-091)

- **Additive.** Needs live-sound with SPEC-091 (its `compare` attribute and the two
  `input_button`s); render again. With `room_curve_sensor` set, the settings page gains "Mark before",
  "End comparison" and their help line after the view switches, and `sensor.<prefix>_listening` names
  the two buttons (`room_curve_mark`, `room_curve_clear`) for Pocket. The Room curve view shows the
  comparison while the sensor carries one; nothing to set. Reload the screen after the deploy.

### the Room curve view (SPEC-090)

- **Additive.** Set `room_curve_sensor: sensor.live_sound_room_curve` (live-sound's curves between
  boards, with its updated analysis service and two or more boards) and render: the deck gains the
  **Room curve** view right after Boomy notes, its `input_select` option,
  `input_boolean.<prefix>_view_room_curve` (starts off: turn it on on the settings page) and a settings
  tile. Optional `room_curve_board` (a MAC) fixes the board shown. With `floorplan_area` set, the view
  adds the room-modes model's line and dashed curve. A statistic: shown with nothing playing too.

### the Boomy notes view (SPEC-088)

- **Additive.** Set `boomy_sensor: sensor.live_sound_boomy_notes` (live-sound's ranking, with its
  updated analysis service) and render: the deck gains the **Boomy notes** view after Rhythm (or
  Sound), its `input_select` option, `input_boolean.<prefix>_view_boomy` (starts off: turn it on on the settings page) and a settings tile. The
  view is a statistic: shown with nothing playing too, rotated in once live-sound has heard enough
  music; until then it says why (listening, no bass board, no analysis).

## 0.6.0 — the live feed, the Rhythm, Mood and Evening views

### The Mood and Evening views (SPEC-086)

Additive. Two new views: **Mood** (id `mood`, after Rhythm) and **Evening** (id `evening`, after
Listening). New inputs: `mood_views` (bool, default true), `energy_sensor` (entity id, default none;
live-sound's `sensor.live_sound_energy`, which needs the updated live-sound) and `evening_strip`
(bool, default false: the evening's bands along the bottom of the other views). The views render only
with `mood_views` and either `genre_lookup: musicbrainz` or `energy_sensor`. The package gains the
options `Mood` and `Evening` in `input_select.<prefix>_view`, the switches
`input_boolean.<prefix>_view_mood` and `_view_evening`, and `sensor.<prefix>_evening`.
**The new switches start off**, as every new view's: turn on `input_boolean.<prefix>_view_mood` and
`_view_evening` on the settings page. The evening starts with the first track after 04:00; a track
playing across 04:00 starts again at 0 in the new evening. The Evening sensor is excluded from the
recorder (it restores itself). Pocket gains the two chips. Render and deploy, then reload the kiosk's
page.

### Empty states and the bar's grid (SPEC-085 Amendment 1)

A view chosen by hand (the view helper, a swipe, a Pocket chip) now stays on screen when it has
nothing to show: it keeps its frame, dimmed, and says why in one line ("Nothing is playing", "No
listening hours yet", "No record is playing"; Rhythm: "No live sound from the microphones", "Too
quiet to hear the beat", "Listening for a steady beat"). Before, it switched itself to Now playing.
Rotation and the idle round still skip empty views; Vinyl is offered only with `vinyl_sources`. The
Rhythm view has the bar's grid in its left column under the tempo, the wheel alone on the right: 16 steps in three rows (bass, middle,
treble), the last four bars' hits on their steps, the step "now" outlined. Onsets are now peaks over
their band's running level, so steady music no longer fills the wheel with dots. No input or entity changes; render, deploy, reload the kiosk's page.

### The Rhythm view (SPEC-085)

Additive. A new **Rhythm** view (id `rhythm`, after Sound, before Listening): the tempo of the live
feed's tempo tracker on the left with one bar of its confidence, a wheel of one bar on the right (a
hand with the predicted beats, the onsets of the last four bars as dots). With `live_feed` set the
package gains the option `Rhythm` in `input_select.<prefix>_view` and the switch
`input_boolean.<prefix>_view_rhythm` (on by default, as every view switch); without `live_feed`
nothing changes. The view shows only while music plays and the tracker has been locked or held in the
last 10 s, so it needs live-sound's analysis service (`analysis: true`) on the screen host; never in
the idle round. The optional input `display_lag_ms` (default 0) draws each beat that much earlier on a
screen that shows late. Pocket gains the view's chip. Render and deploy, then reload the kiosk's page.

### The live feed (SPEC-084)

Additive. With the new input `live_feed` (the live-sound relay's address, for example
`http://screen.local:8124`) the deck loads the relay's browser client. Wherever the bars show the
newest frame (the Live map, or `sound_live` on) they follow the board's newest frame from the feed,
**rising at once**; bars from Home Assistant keep their 60 ms rise, so a screen without `live_feed`
looks as it did. The deck hands the same feed to its floor plan (one socket per page), whose Live map
then rises near at once (0.03 s) for frames from the feed. A failed load of the client (the relay not
up yet) is tried again, 0.5 s doubling to 8 s, while the deck is on the page; a changed `live_feed`
closes the old feed and opens the new one. Needs live-sound's relay on the screen host; render and
deploy, then reload the kiosk's page.

## 0.5.0 — the Sound map view; light or dark

Additive. With the new input `floorplan_area` (the area the screen stands in) the screen gets a
**Sound map** view (SPEC-067 Amendment 2): that room's live sound map from the floorplan card,
beside the level now, min · avg · max over 15 minutes and a 31-band spectrum. New helpers, only with
`floorplan_area`: `input_select.<prefix>_sound_map`, `input_select.<prefix>_sound_octave`,
`input_boolean.<prefix>_sound_live`, and `sound_map` in the view choice and its own view switch.
`input_select.<prefix>_scheme` (Dark | Light | Auto by the sun) chooses light or dark for every view.
Pocket shows the controls under its view chips. Set `floorplan_area`, render and deploy; it needs
floorplan 0.8.0 and, for fast data and the left-out switches, audio-sensor 0.6.0. A kiosk browser
keeps the old code until its page is reloaded.

## 0.4.1 — the screen contract

Additive. The screen contract, as the Ramka's (SPEC-026): `sensor.<prefix>_screen` lists the views
that are on and the chosen one, with `script.<prefix>_screen_show`, `_pause`, `_resume` and
`_view_step`, so a remote (the knob's Screen app) can choose what the screen shows. The optional
input `screen_area` names its room for a remote's automatic choice; without it a remote drives this
screen only when chosen on its settings.
The genre lookup (0.4.0) is fixed: a streaming service's edition suffix is left out of the search
("Tusk (Deluxe Hi-Res Version; Deluxe Edition)" is looked up as "Tusk", and an album still unknown is tried once more without any bracket at
its end); the album is preferred over a single or EP of the same name, and an album without genres
on MusicBrainz takes its artist's; a compilation (each track another artist) is found by its exact
title; a refused request (MusicBrainz's 503) is retried, stores nothing and is asked again every
minute while the album plays; the cache moves to
`sensor.<prefix>_genre_cache`, whose state is a number, so it survives a restart (the old cache
attribute of `sensor.<prefix>_genre` goes; albums are asked again once). Render and deploy; the knob needs domosenso-knob with
"a screen with views of its own".

## 0.4.0 — the album's genre (SPEC-067)

Additive, off by default. With the input `genre_lookup: musicbrainz` the package looks up the
playing album's genres on musicbrainz.org (artist and album leave the home; once per album, cached,
at most about one request a second): `sensor.<prefix>_genre` (the first genre; attributes genres,
artist, album, release_group, source, cache), a `rest_command` and an automation. Now playing shows
the genre as a badge in the top-right corner (under the levels in Diary and Passage), the Sound
view "Jazz, per MusicBrainz", and `sensor.<prefix>_listening` names it (`genre`, `genre_hours`) for
Pocket. `sensor.<prefix>_genre_hours` counts the hours each genre plays (state: hours with a known
genre, long-term statistics; attributes: per genre, all time and this week). Set the input, render
and deploy; without it nothing changes.

## 0.3.0 — what a phone needs beside the screen (SPEC-068)

Additive. The screen content sensor also carries `prefix` (the helpers' prefix) and `views` (the
ids of the views that are on), and a new `sensor.<prefix>_listening` names, as attributes, the
entities media-screen reads for its views: the player, this week's hours and tracks, the hours per
source and per quality, the room level, the format sensors and, with `room_level_sensor`, the
allowance's sensors, the home's app logos (`source_logos`); with `screen_host`, the screen's switch. Pocket 0.4.0 reads them for its
Lyrics, Sound and Week views and its "On the screen" strip. Render and deploy; nothing else changes.

## 0.2.1 — a wider margin around the cover

The cover keeps 36 px from the screen's edges at 720 px (was 24), judged on the real screen. Render
and deploy; nothing else changes.

## 0.2.0 — app logos, the screen-host content list and brightness

New optional input `source_logos` (name → picture URL): an app or source without a cover (a TV app)
shows the home's picture for it in the cover square, its colours harvested as from a cover; without
it, the TV square as before. The pictures are the home's own files under `www/` (logos are their
owners' trademarks; the catalog ships none). With `screen_host` set, the settings page also shows
that screen's content list and brightness (screen-host 0.2.0). Render and deploy; nothing else
changes.

The background modes have a defined behaviour: **From the cover** uses up to five colours of the
cover (background, line, a second colour for the filled areas, text); **Black** and **Warm card** are
fixed looks that no longer take the cover's colour for lines (Black: black, white and greys; Warm
card: charcoal, ivory, amber). The cover keeps a small margin from the screen's edges. The background
helper is named "colour scheme" (same entity id and options), and the cover colour strength
(`input_number.<prefix>_background`) is no longer on the settings page (the helper stays).

## 0.1.0

First release (SPEC-065). A home that ran a local prototype keeps its helpers' entity ids by setting
`prefix` to what it used (the helpers are `input_select.<prefix>_layout`, `_background_style`,
`input_number.<prefix>_background`, `_corner`, `input_boolean.<prefix>_grain`); remove the local
package in the same deploy. Register the two dashboards (README, setup step 3).
