# media-screen — now playing for a screen across the room

What is playing, shown calmly on a screen a few metres away (SPEC-065): the cover on the left, title
and artist large, the room's sound as a slow shape, volume and room level apart from the music,
today's listening, all in colours taken from the cover. Five layouts and the colour scheme are chosen
in Home Assistant, from the sofa.

It is **content**, not a device: a card in a dashboard that any screen with a browser opens. The
tested screen is a 12.3" 1920×720 bar on a [screen-host](../screen-host/README.md) PC, 3 m from the
sofa. A Ramka tablet or the music bar's web class (SPEC-063) can show it too.

## What it shows

| | |
|---|---|
| cover | the left square (the screen's height), the picture with a margin of 36 px at 720 px on every side so the background shows around it; without a cover (TV, an app) the home's picture for that app or source (`source_logos`, e.g. its logo; the colours come from it as from a cover), else a light square with a TV symbol |
| text | title (Newsreader), artist (Manrope); a quiet line with quality and service only. A source alone (an app, "Apple TV") is information, not an artist: it takes the quiet size |
| levels | volume (%) and the room in dB (sound level + offset, smoothed, every 2 s), at the right, apart from the music |
| progress | a thin line along the bottom edge, when the player reports a duration |
| nothing playing | a clock, today's and this week's listening |

Layouts (`input_select.<prefix>_layout`):

| layout | |
|---|---|
| Sleeve | empty space; title and artist high; the room's sound as a ridge in a band below them |
| Record | the vinyl disc half out of the sleeve, its grooves lit by the 31 bands (bass outside), a sheen turning once in two minutes, the label in the cover's colour |
| Diary | the track at the top; today's hours large; a 24-hour ribbon of when music played |
| Passage | no line: the field fills in the cover's colour over the track's length; elapsed and total time |
| Portrait | the room's sound as a large shape; the track a caption beneath |

Colour scheme (`input_select.<prefix>_background_style`, named "colour scheme" in Home Assistant):

| mode | behaviour |
|---|---|
| **From the cover** | follows the music: up to five colours of the cover, each with a role. Background: the dominant one, dark (strength `input_number.<prefix>_background`, 0 is black; not on the settings page, an automation may set it). Line: the most vivid one (ridge outline, progress, disc label). Fill: a second hue of the cover (ridge area, Passage, Diary ribbon). Text: off-white towards the background. A black-and-white cover stays grey |
| **Black** | a fixed look: black, white and greys (text `#f2f2f2` / `#bdbdbd` / `#8a8a8a`, line `#d0d0d0`); the cover is the only colour on the screen |
| **Warm card** | a fixed look: warm charcoal `#2b2621`, ivory text, amber line `#d9a35b`; lifted, it hides a cold backlight glow best | **Grain** (`input_boolean.<prefix>_grain`): a
still paper texture; uneven light shows less on it. **Corner correction**
(`input_number.<prefix>_corner`): darkens the top-left against a panel that glows there.
**Colour boost** (inputs `colour_saturation` and `colour_contrast`, in %, 100 as drawn): a pale panel gets
more saturation and contrast on the whole screen, the cover included (one CSS filter on the deck).
**Tone curve** (input `colour_gamma`, the exponent in %, 100 as drawn): a panel with washed-out midtones gets
them darker (130 = exponent 1.3 on R, G and B; black and white stay), one SVG filter on the deck.
**Text tint** (input `text_tint`): `cover` (default) leans the text's greys to the cover's hue; `neutral` keeps them plain grey.

### Why it looks like this

Judged on the real screen from the sofa (2026-12-05) and from research on 10-foot and ambient
displays: from 3 m a 12.3" bar is only 5.6° wide, so the title is 136 px (at least 100), the artist
100 px, the quiet line 60 px, and the screen holds two or three readable things. Motion is the
strongest distractor at the edge of sight: one slow shape, rising in about 0.3 s and falling in about
2 s, in one colour. A bright rectangle between the speakers is what a listener does not want: dark
backgrounds, the screen's own brightness turned down (screen-host sets it over DDC/CI).

Colours: the cover's main colours (k-means in OKLab on a 48×48 copy). The background takes the
dominant hue, dark and quiet; the accent is the most vivid colour covering at least 1 %, lightened to
4.5:1; text is off-white tinted by the background, at least 7:1 for title and artist and 4.5:1 for the
quiet line. A black-and-white cover stays neutral; a yellow one turns deep olive.

**Light or dark** (`input_select.<prefix>_scheme`: Dark, Light, Auto). A glossy screen in direct sun
cannot be read dark, so the screen has a light scheme too: the same look's hues on a near-white field,
text near black (12:1 for the title), the accent darkened to 4.5:1. Auto is light while the sun is up
(`sun.sun`). The Sound map's floor plan follows: its lines and labels in the screen's inks, Room effect,
Bass and Band in RdBu on light and berlin on dark. Pocket offers it under the view chips.

### The Genres view

With `genre_lookup: musicbrainz` a Genres view follows Listening: this week's hours per genre, the
names exactly as MusicBrainz gives them (a new genre shows under its own name at once), the largest
first, six rows at most with the rest as "Other (n)"; how many genres this week on the left and all
time in one line beneath. A new week with nothing yet shows all time. Its switch is
`input_boolean.<prefix>_view_genres`.

### The Rhythm view (SPEC-085)

With `live_feed` set the deck gains a **Rhythm** view after Sound: on the left the tempo in large type
(the number alone, "BPM" beside it) and under it one bar of the tracker's confidence in the view's own
orange; the number and the bar keep their full colour while the tracker searches (a line under the bar
says so), no music shows a dash, and nothing moves between these states. On the right the rhythm wheel: one circle is one bar of four beats, a hand
turns once per bar in time with the predicted beats, the tick it passes lights in the accent for
120 ms (at most three a second: above 180 BPM every second tick), and every onset of the last four
bars is a dot at its place in the bar, bass inside, the middle bands between, treble outside, larger
when stronger, fading with age. A steady groove draws a still figure; a fill or a new groove shows as
dots off it. The bar's first beat is the lock's first beat (no downbeat detection). The view shows
only while music plays and live-sound's tempo tracker (its `analysis` service) has been locked or
held in the last 10 s; its switch is `input_boolean.<prefix>_view_rhythm`. With reduced motion the
hand and the flashes stop, the dots stay. `display_lag_ms` (default 0) draws each beat that much
earlier, for a screen that shows late.


### The Boomy notes view (SPEC-088)

With `boomy_sensor` set (live-sound's `sensor.live_sound_boomy_notes`, for its chosen board) and
`live_feed`, the deck gains **Boomy notes** after Rhythm: the bass note the room holds **now**. The view
takes the live feed's bass frames and computes, in the browser, live-sound's rule: each semitone A0-B3
levelled against the median of its neighbours, over the last 3 s; a note 3 dB over them that is a
local peak booms. On the left that note in large type with how far it stands out (`+8 dB`), the bar of
that (full at 24 dB), one line naming what has boomed in this track, and the track's grid: its top
three notes as rows, the track in sixteenths as columns (by the player's position), the part playing
outlined. On the right the bass wheel, live: a spoke per semitone, the booming ones orange and named,
the track's average a thin outline. Everything starts over with the next track. Fixed colours, never
the cover's. Without live bass it says why (nothing playing, no live sound, no bass board, listening).
Its switch is `input_boolean.<prefix>_view_boomy`; it starts off (turn it on on the settings page).

### The Room curve view (SPEC-090)

With `room_curve_sensor` set (live-sound's `sensor.live_sound_room_curve`: two or more boards and its
analysis service) the deck gains **Room curve** right after Boomy notes: how the bass at one board
differs from the bass at the reference board near the speakers, note by note, learnt from the music
over many minutes. The track's title is on top and its progress at the foot, as in Rhythm. On the left
the shown board's largest deviation in large type (`+9 dB`, `−11 dB`) with its note and Hz beside it,
one line naming the board and the minutes of music, and the model line. On the right a straight
semitone axis A0-B3 with C1, C2, C3 marked, its range fitted to the curves (at least ±12 dB, in 6 dB
steps, at most ±36), with a line at 0 and every 12 dB. Each note of the shown board is an orange bar
from 0 dB: filled where γ² ≥ 0.8, an outline from 0.3, none under 0.3. The other boards are thin grey
lines and the model is dashed. A new reading (about every 10 s)
eases in over 0.6 s; nothing is drawn between readings. Fixed colours, never the cover's.

- **The board shown** is `room_curve_board` when set; else the board farthest from the reference on
  the floor plan (the Sound map's `floorplan_area` plan, both boards placed); else the board whose curve
  differs most from the reference (the largest mean |dB|). Ready boards come first. It stays: it is
  picked again only when it leaves the sensor, when the plan's places arrive, or when the first board
  turns ready. Board names are Home Assistant's device names by MAC (the words every board's name
  shares cut), else the MAC's last five characters.
- **The model line** needs the Sound map's floor plan card on the screen (`floorplan_area`): the card's
  `modelTransfer` predicts the same curve from the room's modes, and the RMS difference over the trusted
  notes reads `model: fits ±3 dB` (≤ 3 dB), `model: roughly` (≤ 6 dB) or `model: does not fit`.
  Without a plan there is no model line and no dashed curve; their slots stay empty.
- **A statistic:** it is the room's, not the track's, so it shows with nothing playing and without the
  live feed, and is in the idle round once ready. Until then it says why: "One microphone: Boomy notes
  shows its room", "Listening: 4 of 10 minutes" (the curves drawn dimmed behind it) or "No analysis
  from the screen host". It never switches itself to Now playing.

Its switch is `input_boolean.<prefix>_view_room_curve`; it starts off (turn it on on the settings page).

#### Before and after (SPEC-091)

Did moving a speaker, the sofa or a bass trap help the bass? On the settings page, under the view
switches, **Mark before** freezes live-sound's curves (`input_button.live_sound_room_curve_mark`; the
buttons share the sensor's object id) and **End comparison** ends it (`…_clear`), with the help line
"Mark, then change the room. Do not move the reference board." Pocket has the same two buttons. While
the sensor carries `compare`, the Room curve view compares, in the same slots:

- **the number** is the change in how evenly the boards hear the bass: the spread between their curves
  after minus before, to the tenth (`−1.8 dB`), with "more even" or "less even" small beside it on two
  lines. Under 0.5 dB it reads "no clear change", and with too few trusted notes "not enough notes to
  compare", both in the small slot with no number;
- without a number, the words stand large in its place; the line reads "Sofa: after vs before · 14 min"; the model's slot lists
  the shown board's clearly changed notes ("E1 −4 dB · A♯1 +2 dB", at most five) or "no note changed
  clearly";
- the plot holds only the shown board's after (its bars) and before (a light tick per note where it
  stood), named in its top right corner; no model, no other boards.

Until after has 10 minutes of music, the view says "Comparing: 3 of 10 minutes after the mark" with the
before curve drawn alone, then "Comparing: the bass is not clear enough yet" until it is ready. End
comparison turns it back into plain Room curve. The curves are relative to the reference board, so the
view speaks of evenness between places, never of more bass.

### The Track landscape view and the track footer (SPEC-092)

With `landscape_sensor` set (live-sound's `sensor.live_sound_landscape`, from its analysis service with
boards that send chroma) the deck gains **Track landscape** after Rhythm and Spectrum (or Sound): the
playing track as a picture of how it sounded in the room. Its switch is
`input_boolean.<prefix>_view_track_landscape`.

- **Right, the picture:** the track's columns (cut at its start, `media_position_updated_at −
  media_position`), x the track's time (the whole duration, or the last 6 minutes of a stream), y the 24
  bands with the bass at the foot, each cell's light its level against the track's 95th-percentile cell
  over 30 dB. A pause is a gap. Above it a key strip (the local key's colour, its name where it changes)
  and a chord strip; under it the room's loudness with a tick where the volume was turned; the present
  as a thin light line; the position and the duration at the picture's ends.
- **The key's source (SPEC-095):** with live-sound's reference signal, a column's key is the one found
  in the player's own signal (`key_ref`) where it is known, else the room's. Once the player's key is
  in the analysis' memory, every key the left column names says whose it is ("A major · player", "D
  minor · room"), and the strip draws the room's runs lighter. Without a reference the view is as
  before. A column the boards missed but the player played still counts as music.
- **The colours come from the key:** the circle of fifths around the wheel (C at the orange accent, a
  key and its relative minor share a hue), and each key gives three colours, so bass, middle and treble
  read apart: bass turned −30°, deeper; middle the key's hue; treble turned +30°, paler. Major is
  lighter, minor deeper. An unclear key is warm, neutral and cool greys.
- **Left:** the range in dB (the 10th to 95th percentile of the loudness over the track's music, the
  volume knob's steps taken out; "volume not followed" when the analysis has no player volume); the
  balance of bass, middle and treble in the key's three colours; "D minor · Gm · 118 BPM" (the track's
  key from its chroma, the chord now, the tempo).
- **Empty states:** nothing playing, too quiet to draw, no live-sound board, the track started before
  the analysis did. In rotation only while a track plays with 30 s of columns.

The package then also sends each change of the player's `volume_level` to
`rest_command.live_sound_landscape_volume` (live-sound's), each new track's start (from `media_title`
and the position) to `rest_command.live_sound_landscape_track`, so the key starts again with the track, and the Evening view's bands carry each
track's **fingerprint** (16 × 8 cells in the track's key colours, or its mood colour when the key is
unclear).

**The track footer** (`track_footer`, default true): Rhythm, Boomy notes, Mood, Sound and Lyrics show the
playing track's title (about 48 px) and artist along their foot, with a progress bar and the times; its
slot is kept whether a track plays or not, and each picture sits above it. Track landscape shows the
title and artist only (its present line is the progress). Spectrum lays out its own. `track_footer:
false` keeps the older layout.

### The Mood and Evening views (SPEC-086)

Two views that colour the music. They show with `mood_views` (default on) and either
`genre_lookup: musicbrainz` or `energy_sensor` (the entity of live-sound's `sensor.live_sound_energy`,
default none). Their switches are `input_boolean.<prefix>_view_mood` and `_view_evening`; **both start
off** (turn them on on the settings page). A view with nothing to show says why in one line.

**Mood** (after Rhythm), on a plain black field (white on the light scheme): on the right the playing
track's energy as a trace, one smoothed line in the mood colour from the track's first second to now
(the track's duration spans the slot; without one the last 6 minutes), faint at its start, with a
360 px aura riding its end; on the left the genre family's name in large type ("unknown genre" when
there is none), the album's genres (the first three, the family's own name left out), the track, and
three figures: the energy in %, the measured BPM (while the live feed's beat is locked or held) and
the position in the track. The deck keeps the points per track (each change of the energy sensor while
it plays, at most 400, each at its position in the track, so a pause does not move it; a replay or a
seek back starts a new line); a track that began before the screen saw it (the screen just started) is
read back from Home Assistant's history, so the line starts at the track's start. A quiet passage adds
no point, and over 30 s of it breaks the line. The view is filled whenever a track with a title plays. What each source adds: the
**genre** gives the hue (the table below, the first genre that matches, neutral grey-warm without one or until the genre lookup has answered for the playing album);
the **room energy** gives light, saturation, the trace and movement (a beat pulse of 2 % + 4 % of
the energy, a slow breath, none with reduced motion); the **brightness** of the sound gives the aura's
edge (a dark, bass-heavy sound is a soft cloud, a bright one has a firm edge). Without a measured
energy the colour uses 0.5 and there is no trace. Colours crossfade over 4 s.

**Evening** (after Listening): the evening's time in large type with the track count beneath, and on
the right the evening's tracks as vertical bands, oldest left, width by minutes played, each in the
colour Mood would give it; the playing track is the last band, outlined, and widens as it plays. At
most 60 tracks; a track counts from one minute. The evening starts with the first track after
04:00; a track playing across 04:00 starts again at 0 in the new evening. It is kept by
`sensor.<prefix>_evening` (a trigger template sensor that restores itself and is excluded from the
recorder). With `evening_strip: true` the same bands run 8 px high along the bottom of every other
view (default off).

| family | keywords | hue (OKLCH degrees) |
|---|---|---|
| electronic | electronic, electro, techno, house, trance, idm, edm, drum and bass, dubstep, garage, synth, breakbeat | 305 |
| dance & soul | disco, funk, soul, r&b, rhythm and blues, dance, groove, boogie | 35 |
| hip hop | hip hop, rap, trap, grime | 55 |
| rock & metal | rock, metal, punk, grunge, hardcore, shoegaze | 15 |
| jazz & blues | jazz, blues, swing, bossa, bebop, fusion | 75 |
| classical | classical, opera, baroque, romantic, orchestral, symphony, chamber, choral, minimalism | 265 |
| ambient | ambient, new age, downtempo, chill, lo-fi, drone, trip hop | 220 |
| folk & world | folk, country, acoustic, americana, singer-songwriter, world, latin, flamenco, fado | 120 |
| reggae | reggae, dub, ska, dancehall, afrobeat | 145 |
| pop | pop, indie, alternative | 350 |

Matching is case-insensitive, on whole words or hyphen parts, families in the table's order (so
"electro swing" is electronic). Pocket offers both views as chips.

### The Sound map view (SPEC-067 Amendment 2)

With the input `floorplan_area` (the area the screen stands in) the deck gains a **Sound map** view:
on the left the room level now, its min · avg · max over the last 15 minutes (from the 5-minute
statistics of `room_level_sensor`) and the spectrum of `spectrum_sensor`; on the right that room
alone as the floorplan component's live sound map, with the octave bars at each audio sensor. The
map is `input_select.<prefix>_sound_map` (Room effect first), the Band map's octave
`input_select.<prefix>_sound_octave`, the one-second window `input_boolean.<prefix>_sound_live`;
Pocket's Screen settings set them. The view shows whenever its switch is on, music or not, and needs
the floorplan component's card (a version with `soundKeys`, SPEC-028 Amendment 10) on the screen's
browser; without it the view is skipped.

**Modes** (SPEC-087) shows the room's own tones instead: the panel on the left, the space on the
right in the look of `input_select.<prefix>_sound_modes_look` (Relief, Water or Wind), each of the
lead tone in orange over the whole room, as loud as it is in each place (12 dB from full to none; above about 150 Hz nearly even, as a room's many close modes are). The panel, read from the floor plan's `floorplan-modes` event, keeps
every line in a fixed place and no small words: the lead tone's note beside its frequency (with the
boards' fine bass; with thirds only, "bass around 100 Hz"), a bar for how long it keeps ringing, a
poor fit when the model does not match, the room's level in dB over its most active tones, and every
tone from 20 Hz to 250 Hz on a log axis, taller where more active, the lead in the accent (orange
when the screen's tint is grey). The plan's own legend is off (`legend: false`). On every map the
plan is turned (`sound_turn: auto`): its longer side across, speakers near a short wall on the left,
on a long wall at the top. A host sets the boards'
transport on the deck as the property `frame_source`; the deck hands it to the floor plan.

**Live feed (SPEC-084).** With the input `live_feed` (the live-sound relay's address, for example
`http://screen.local:8124`) the deck loads the relay's browser client and, while the feed is live, wherever
the bars show the newest frame (the Live map, or `sound_live` on) they follow the newest frame of the board `spectrum_sensor` belongs to (its MAC is read
from its device; the same calibration offsets as Home Assistant's data), a rise at once, a fall in 150 ms, and the deck leaves the map flag below off. Otherwise the bars keep Home Assistant's 10 s mean. The feed
down or stale, or no fresh frame from that board, the bars come from Home Assistant as without it. If
the client cannot be loaded (no relay installed) the deck logs once and stays on Home Assistant. The
deck also hands the feed to the floor plan as its `frame_source`, boards keyed by their device id; a
`frame_source` a host sets itself wins. The same feed object is the floor plan's `live_source`: its
Live map reads it, and the plan opens no second socket. A failed load of the client (the relay not up
yet) is tried again, 0.5 s doubling to 8 s, while the deck is on the page.
**Room source (SPEC-093).** With `live_feed` and `room_source` on (the default), the live bars (the
Spectrum view's wheel and the strip's Live bars) draw live-sound's room frame (type 17: every board's
calibrated bands averaged, in dB SPL, no offsets added here) while it is under 500 ms old; otherwise the
board's frames as above, then Home Assistant. A switch between the room and a board holds 3 s unless
the source it is on is gone, so the bars do not flicker. A band the room flags at the microphones'
noise floor draws nothing. Rhythm's grid and dots stay on a board's onsets (the room frame carries none);
while the room is the source, the Spectrum's number is the room's LAeq from the same frame, else the
board's LAeq. The number is the energy mean of the calibrated boards' levels (ISO 3382-2), the bars'
shape the dB mean of their bands.
The client is code fetched over plain HTTP from the relay and run inside Home Assistant's frontend
with the signed-in user's rights: point `live_feed` only at a relay on the home's LAN whose files are
root-owned ([live-sound, Trust boundary](../live-sound/README.md#trust-boundary)).

While the view shows, the screen turns audio-sensor's `input_boolean.audio_sensor_map_watching` on, so
every board sends its fast data (about twelve spectra a second), and off when the view leaves; on Live
the bars follow the newest frame with a slow fall (Home Assistant's, or the live feed's when set). Every drawn bar glides to its new height (a rise in
about 60 ms, at once on the live feed, a fall in 150 ms) and the scale's top moves over seconds, so the bars stay lively but calm. The kiosk user needs no admin rights for it.

## Screen classes

A layout is drawn for a screen class (`classes/*.yaml`, the descriptor of SPEC-063): size, diagonal,
viewing distance. Text keeps its viewing angle: the 12.3" bar at 3 m is the reference (136 / 100 / 60
px); the music bar's 1920×480 panel at 4 m gets 245 / 180 px, so the quiet line goes and the artist
moves beside the title. The cover square is always the screen's height.

| class | size | diagonal | distance |
|---|---|---|---|
| `bar-1920x720` | 1920 × 720 | 12.3" | 2–3 m (tested) |
| `bar-1920x480` | 1920 × 480 | 8.8" | 3–4 m (the music bar's panel, in a browser) |

The music bar's own ESP32-P4 draws with LVGL, not a browser: media-screen there is a port, not part of
this component.

## The screen content contract (version 1)

A content announces itself with `sensor.<prefix>_screen_content`: state its label; attributes
`screen_content: 1`, `component: media-screen`, `label`, `path` (`/<dashboard_url>/0`), `classes`.
A screen lists every such sensor and shows the chosen one's path (screen-host: an amendment to
SPEC-064). The Ramka announces its dashboard the same way.

## Inputs

`media_player` is the only required one; every sensor is optional and its part stays away without
it. `source_logos` maps an app or source name (`Netflix`, `Apple TV`) to a picture the home keeps
under `www/` (a square app icon works best): the catalog ships no logos, they are their owners'
trademarks. `class` picks the screen class, `dashboard_url` the url the home registers the screen dashboard
under, `screen_host` a screen-host's prefix whose switch then joins the settings page. The full list
with examples: `component.yaml`.

## Setup, for an AI agent

For a coding agent working in the home's repository, with a human at the screen. The agent does the
steps marked **agent**; it stops at **human**. Writes to a production Home Assistant need the human's
go-ahead each time.

1. **Agent: find the entities.** The media player (title, artist, `entity_picture`, position,
   duration, volume); quality, source and service sensors if the home has them; audio-sensor's
   spectrum and sound level and its SPL offset; a playing `binary_sensor`; listening hours today and
   this week (utility meters in h).
2. **Agent: add and render.** `domosenso add media-screen@<version>`, fill
   `domosenso/media-screen.inputs.yaml`, `domosenso render media-screen`.
3. **Agent: register the dashboards** in the home's `configuration.yaml` under `lovelace:
   dashboards:` (yaml mode): the screen (`dashboards/media-screen.en.yaml`, url = `dashboard_url`,
   hidden from the sidebar) and the settings (`dashboards/media-screen-settings.en.yaml`, in the
   sidebar, for the phone). Then `snapshot`, `deploy <target> --plan`, show it, deploy on the go-ahead.
4. **Agent: show it.** On a screen-host: `KIOSK_URL=http://<ha>/<dashboard_url>/0?kiosk` in
   `/etc/screen-host/kiosk.env`, `sudo systemctl restart screen-host-kiosk` (or choose it in the
   screen's content list once screen-host offers one). The screen's HA user needs no admin rights;
   the Diary's history read works for any user.
5. **Human: set the look** from the phone: layout, colour scheme, grain, corner correction; the
   screen's brightness on screen-host's own controls.
6. **Agent: check** with the human: a real cover (colours change with the album), a TV or app without
   a cover (TV square, the source small), nothing playing (the clock), each layout, Black really
   black.

## Limits

- The cover must come from Home Assistant's own origin (`entity_picture` through its media proxy):
  a picture from another origin cannot be read for its colours, and the screen keeps the last ones.
- The card loads its two faces from Google Fonts; offline it falls back to the system's.
- A dark background cannot hide a panel's backlight bleed completely; Warm card and the grain hide it
  best, the corner correction helps on any background but Black.
