# SPEC-067: media-screen views — room and ears, lyrics, sound, listening, vinyl side, and rotation

Status: draft 2026-12-06, built as a prototype at the maintainer's request ("add new views as
prototypes; do not touch the current view; deploy on production overnight") to be judged on the
real screen. Source: two research rounds of 2026-12-05/06 (cited below) and the maintainer's
choices: room and ears, listening stats from Home Assistant, lyrics, quality and dynamics as small
artistic widgets; no concerts calendar; the signal chain waits for HiFiSync. Builds on SPEC-065
(media-screen) and SPEC-064 (screen-host).

## Goal

More than now playing, without touching it. The current card (`media-screen-card`: Sleeve,
Record, Diary, Passage, Portrait) stays exactly as it is. Five **views** join it, each a calm
instrument for one moment of listening, readable from 3 m:

| view | the moment | memorable element |
|---|---|---|
| **Room** | how loud is it, and how much have my ears had this week | the weekly allowance as one thin ring |
| **Lyrics** | singing along, following a foreign song, hard of hearing | the current line in large serif |
| **Sound** | is this a good master, what format | a dynamics needle on a fine scale |
| **Listening** | this week at a glance | the week's sources as record spines, width = hours |
| **Vinyl** | a record on the turntable: how long, and is the side over | a groove spiral the stylus walks inward |

Later, views that work well may be merged into layouts; that is a separate decision.

## Choosing and rotating (the settings page)

| helper | |
|---|---|
| `input_select.<prefix>_view` | Now playing, Lyrics, Room, Sound, Listening, Vinyl: the view shown when rotation is off |
| `input_boolean.<prefix>_view_<id>` | each view on or off (`now_playing`, `lyrics`, `room`, `sound`, `listening`, `vinyl`); all on by default |
| `input_boolean.<prefix>_rotation` | rotation on or off (default off) |
| `input_number.<prefix>_rotation_s` | seconds per view, 15–600 (default 45) |

A view is **available** only when it has something to show: Lyrics when the track has lyrics,
Vinyl when the source is a turntable input, Sound and Lyrics only while something plays; Room and
Listening always; Now playing always (its idle clock when nothing plays). Rotation steps through
the views that are on and available, in the order above. Without rotation the chosen view shows if
available, else Now playing. With nothing playing the clock and the statistics take turns even with
rotation off (the maintainer, 2026-12-13): Now playing's clock, Room and Listening (and Vinyl when
available), at the rotation period; the Sound map stays out of that idle round (live sound, and it keeps
every board fast) unless rotation is on or it is the chosen view. A swipe then moves on without setting
the view helper. Views cross-fade (1.2 s). The colour scheme, grain and corner
correction of SPEC-065 apply to every view.

**Genres** (the maintainer, 2026-12-13), after Listening, with `genre_lookup` only: this week's hours
per genre from `sensor.<prefix>_genre_hours`, the names as MusicBrainz gives them (no families: a genre
heard for the first time shows under its own name), the largest first, six rows at most (the rest one
"Other (n)" row); on the left how many genres this week, under it all time in one line. Available while
the sensor has hours; a new week with nothing yet shows all time and says so. It takes part in the idle
round. Its switch `input_boolean.<prefix>_view_genres`, option "Genres", Pocket chip "Genres".

The card's dashboard shows `custom:media-screen-deck`, which holds the unchanged
`media-screen-card` and the views; the settings page gains the view, the six switches, rotation
and its interval.

## The views

### Room (room and ears)

- **Level now**: the room level at the seat (dB, the audio-sensor's sound level + SPL offset),
  averaged over 3 minutes as Apple's Noise app does, with one plain word: quiet (< 45 dB),
  comfortable (< 70), loud (< 80), very loud (≥ 80). Today's peak beside it.
- **This week's allowance**: WHO-ITU H.870 mode 1: 100 % = 80 dB(A) for 40 h = 1.6 Pa²h, equal
  energy (every +3 dB halves the time). Shown as a calm ring, never an alarm (H.870 Appendix VII
  frames cues positively). The package integrates the sound energy: a template sensor
  `sensor.<prefix>_sound_energy` (Pa², 0 when an optional presence sensor says nobody listens), an
  `integration` sensor (Pa²h), a weekly `utility_meter` (resets Monday: a calendar week, not a
  rolling 7 days) and `sensor.<prefix>_hearing_week` (%). Estimates: the microphone is not
  A-weighted, not calibrated beyond the SPL offset, and measures the room, not the ear.
- **Evenings**: the last seven evenings (18–24 h) as range bars: average dot, low–high line, from
  Home Assistant's hourly long-term statistics of the level sensor (`recorder/
  statistics_during_period`); no extra recording.

### Lyrics

Time-synced lyrics from LRCLIB (`/api/get` by title, artist, album, duration ±2 s; CORS open, so the
card asks directly; cached per track). The current line large (serif) and the next below, quieter; no previous line (2026-12-13,
the maintainer: read from across the room, so the sung line is 124 px at 720 px high, 100 px past
50 characters, 76 px past 90, up to five lines; the next line 60 px); the line changes with the player's position (`media_position` +
`media_position_updated_at`). No timed lyrics from `/api/get`: `/api/search` by title and artist,
the timed result nearest the track's length within 3 s (another album, a length a few seconds off).
Plain lyrics only: they move with the track's progress, but no line is lit as the sung one (both
the size of the quiet line) and a quiet note says the place is a guess ("Lyrics without
timing: roughly here"; 2026-12-13, the maintainer: the lyrics "do not always follow"). Instrumental
or not found: the view is not available. Variant (`lyrics_style`, later a helper): only the current
line, for background listening. Translation (Spotify made it worldwide in Feb 2026) is a later
step: once per track, original above, translation below.

### Sound (quality and dynamics widgets)

Three instruments in one row, each with its method written small:

- **Format**: the codec as a word ("FLAC", "FLAC 24-bit") and the live bitrate counting softly
  (kbps); from the streamer's codec and bitrate sensors (the Naim reports both; no sample rate).
- **Dynamics now**: peak-to-average of the room sound over ~3 s (the audio-sensor's peak − level,
  smoothed), on a 0–25 dB scale with a needle: compressed masters sit low, jazz and classical swing
  wide. Labelled "room, crest": a room microphone approximates PSR/crest of the stream; numbers are
  not comparable to DR, PLR or R128 LRA (Roon's documentation says so).
- **Level**: the room level now against this session's average.

Later: an album dynamics badge from the Dynamic Range DB (dr.loudness-war.info, ~195,700 albums,
vinyl vs CD; no API) and genre (below).

### Listening (stats from Home Assistant)

This week's hours large; the week's sources as record spines (each a vertical bar, width ∝ hours,
the source name along it), from the change over this week of each source's total (`recorder/
statistics_during_period`, `change`); the week's quality share (hi-res, CD, lossless, lossy) as a
thin bar; tracks this week; today's ribbon. Facts, not goals: no streaks, no targets.

### Vinyl (side timer)

When the source is a turntable input (`vinyl_sources`, e.g. "Analogue 1"): the room microphone
tells music from silence. The side starts when the level rises 8 dB above the room's noise floor
for 3 s; it ends when it falls back within 4 dB for 15 s after at least 3 minutes. The view shows
the minutes since the side began on a groove spiral (a typical side, 22 min, walks the stylus from
the edge to the label); after the end: "Side finished after 21 min". Nothing is identified: the
record's name stays the listener's.

## Amendment 1 (2026-12-06): after the first evening on the screen

The maintainer's verdict: the views' look is right; Room, Listening and the idle clock suit a quiet
room; Sound is a detail to look at on demand (Pocket later), rotation stays but is not yet settled.
Changes:

- **Now playing**: a long artist line (five names) is cut at two lines, and title and artist shrink
  together until both fit; nothing leaves the top of the screen. The text is the music alone (title,
  artist), with one quieter line under the artist (the quiet size, smaller than the artist): the
  quality (the quality sensor, else the codec, "FLAC 24-bit") and the bitrate now ("706 kbps"), each
  only when known. Where the music comes from (Roon, Spotify, ...) is not shown: tried in the corner
  and on the cover, it crowded the screen and was hard to read from the sofa. The right corner keeps
  the room (volume, level) and its empty space.
- **Cover margin** from the sofa: `input_number.<prefix>_cover_margin` (px at 720; the class's 36
  when unset).
- **Black's accent**: `input_select.<prefix>_accent`: Grey (black and white, as before), Amber,
  Sage, Dusk blue, Rose, Lilac: muted, 4.5:1 on black, on the same few elements as before (ridge,
  progress, disc label, ring); the text stays white. Warm card keeps its amber.
- **Lyrics**: lines wrap (current line up to three, smaller as it grows; the others two) instead of
  an ellipsis. The view shows whenever music plays and says "Looking for the lyrics", "No lyrics
  found for this track" or "Instrumental". Timing: LRC stamps mark when a line's singing begins;
  the screen follows the player's reported position (not the microphone). As karaoke players do
  (Youka's lead-in, Power Karaoke's countdown), a line becomes the current one 1.2 s before its
  stamp (0.8 s read late on the screen; a player that reports whole seconds gets half a second more) and the next line is always visible below it; after a gap of 6 s or more, three dots count
  down the last 3 s to the next line (the intro too). `input_number.<prefix>_lyrics_offset`
  (−5…+5 s) moves it all for a player that reports its position late. Word-by-word highlighting
  needs word stamps (Enhanced LRC), which LRCLIB rarely has: later.
- **Listening**: one row per source (five at most, the rest "Other"), its name in its own fixed
  colour, a bar, the hours; large enough for 3 m. Fixed colours for well-known sources, the home's
  own by `source_colours`.
- **Swipe**: left or right on the touch screen goes to the next or previous view; without rotation it
  sets `input_select.<prefix>_view`, so a phone, Pocket or a knob shares the choice (their controls
  are a later step).
- **Power and light** belong to the device: screen-host's Amendment 2 (SPEC-064) lets a person pick
  the room's presence and light sensors in Home Assistant (none by default) and switches the screen
  and its backlight by them. The media screen's settings page does not show them.
- **Vinyl** shows little that now playing does not; it stays a prototype, a candidate to fold into
  the Record layout as the side's minutes.

## Inputs (all optional; a view without its data is not available)

| name | type | example |
|---|---|---|
| `room_level_sensor` | entity_id (dB at the seat, with statistics) | `sensor.music_level` |
| `peak_sensor` | entity_id (dBFS, same scale as `level_sensor`) | the audio-sensor's sound peak |
| `presence_sensor` | entity_id (binary; when off, no dose) | someone in the room |
| `codec_sensor`, `bitrate_sensor` | entity_id | the streamer's |
| `tracks_week` | entity_id | tracks played this week |
| `source_totals` | map label → entity_id (h, total) | `{Spotify: sensor.…_total}` |
| `quality_totals` | map label → entity_id (h, total) | `{Hi-res: …, Lossless: …}` |
| `vinyl_sources` | list of source names | `[Analogue 1]` |
| `source_colours` | map label → #hex | `{Spotify: "#86b38f"}` |

## Research notes for later rounds (asked by the maintainer)

**Sheet music following** (jazz, classical): open scores exist for classical works (OpenScore:
public-domain MusicXML; IMSLP: public-domain PDFs); jazz lead sheets are mostly copyrighted.
Following a performance needs audio-to-score alignment (open source: Matchmaker, real-time piano
score following with MusicXML input, arXiv 2510.10087; CQT-DTW followers, arXiv 2205.03247). The
screen has no audio stream, only the room spectrum, so live following is research work; a first
step could show the score page by the track's progress (linear), labelled approximate.

**Genre without Roon**: Roon's genres come from its metadata service, largely TiVo/AllMusic, mixed
with MusicBrainz (forum statements; no official breakdown). Without Roon: MusicBrainz genres (tags
from a curated genre list, mostly on release groups, sometimes on recordings or artists; fall back
from recording to release group to artist), Discogs genres and styles (release level, API token),
or analysis of the audio (Essentia's Discogs-EffNet, 400 styles, AGPL; needs the audio file).
No source is reliable per track; release-group genre from MusicBrainz with the source named is the
honest first step.

## Research round 2 (2026-12-06): genre, album dynamics, sheet music

**Vinyl in now playing** (built): with a turntable input, the deck's side timer reaches the card:
the quiet line says "12 min into the side" / "Side finished after 21 min" (a turntable has no codec
or bitrate), and Record's disc carries a stylus that walks from the edge to the label over a
typical side (22 min). The Vinyl view stays (its option is part of the view helper's
additive-only list) and may go once nobody chooses it.

**Genre per album (MusicBrainz).** MusicBrainz answers a browser (CORS `*`) but asks for one request
a second per client with a meaningful User-Agent, and returned "503, global rate limit" to most
requests on 2026-12-06. So the lookup belongs in Home Assistant, once per album, cached in a sensor
both the screen and Pocket read: search the release group by artist and album, then
`release-group/<id>?inc=genres`, genre names by vote count, with "per MusicBrainz" shown beside
them; nothing when the match score is below 90. Built: the input `genre_lookup: musicbrainz` (off by
default: artist and album leave the home) adds `sensor.<prefix>_genre` (the first genre; attributes
genres, album, release group, a cache of the last 120 albums), a `rest_command` with the
application's User-Agent and an automation that asks at most twice a second, once per album; the
Sound view shows "Jazz, per MusicBrainz" and Pocket's format line and track sheet read it.
Now playing shows the genre as a quiet badge in the top-right corner (under the levels in Diary and
Passage), without the source, only while the sensor names the album that plays.
`sensor.<prefix>_genre_hours` counts the minutes each genre plays: its state is the hours with a
known genre (long-term statistics), its attributes the hours per genre all time and this week.

**Album dynamics.** The Dynamic Range Database (dr.loudness-war.info, ~195,700 albums) has album
and track DR per release and source (CD, vinyl, download), the best answer to "vinyl or CD": but no
API, export or stated terms. First step: ask its maintainers whether low-rate, cached lookups are
acceptable; meanwhile DR measured locally on owned files (simple_dr_meter, the database's log
format). Roon's "dynamic range" is EBU R128 loudness range, a different scale, and only for local
files; Spotify's audio features are closed to new apps (2024-11-27); AcousticBrainz (CC0, closed
2022) is per recording, not per release, so it cannot tell vinyl from CD. Labels: "DR12 measured",
"DR13 vinyl 1983 / DR10 CD 2017 per DR Database", and the room's crest stays "room, crest", never DR.

**Sheet music.** Step 1, the right score, is realistic for classical: OpenScore Lieder and String
Quartets (CC0, MuseScore files), PDMX (MusicXML, use its no-licence-conflict subset), IMSLP PDFs as a
fallback; the work from the title ("Composer: Work – Movement", catalogue numbers) and MusicBrainz
recording→work→Wikidata P839 (IMSLP id); rendered with Verovio (LGPL, SVG, a 1920×720 page holds one
or two systems). Jazz lead sheets are copyrighted (only the Weimar Jazz Database's solos are open).
Step 2, a page by the track's progress, drifts with rubato and repeats; datasets with measure times
exist for a few recordings (Winterreise, Mazurkas, the Ring, ASAP). Step 3, real following, needs
the audio stream (Matchmaker, online DTW): third-octave bands from the room microphone carry no
pitch, so it is out of reach here; they could at most snap the page at silences.

## Out of scope (this prototype)

Translation, DR database, genre, sheet music, the signal chain (HiFiSync), merging views into
layouts, touch gestures.

## Tests

Pure logic in `cards/lib/` with node tests: the dose (Pa², percent, the H.870 table), LRC parsing
and the line at a position, the crest smoothing, the vinyl side state machine, the rotation
order and availability, the week's change per source. Each view renders with and without its data
(happy-dom). `ha-check` on the package with the dose sensors.

## Sources

WHO-ITU H.870 safe listening (who.int/publications-detail/safe-listening-devices-and-systems-a-who-itu-standard);
ITU-T H.870 contents (itu.int, T-REC-H.870-202203); Apple Noise app and Health levels
(support.apple.com/guide/watch/apd1ecd70173, support.apple.com/HT211903); Roon dynamic range
(help.roonlabs.com/portal/en/kb/articles/dynamic-range); crest, PSR and PLR
(meterplugs.com/blog/2017/05/18/crest-factor-psr-and-plr.html); LRCLIB (lrclib.net/docs);
Spotify lyric translations (newsroom.spotify.com/2026-02-04/lyric-translations-offline-previews);
Dynamic Range DB (dr.loudness-war.info); Roon genres (community.roonlabs.com threads on genre
assignment; help.roonlabs.com/portal/en/kb/articles/genres); MusicBrainz genres
(musicbrainz.org/doc/Genre); Essentia models (essentia.upf.edu/models.html); Matchmaker
(arxiv.org/abs/2510.10087); score following (arxiv.org/abs/2205.03247).

## Amendment 2 (2026-12-12): the Sound map view, its room as the floor plan's sound map

- Status: draft 2026-12-12, for the maintainer's approval. Source: the maintainer, 2026-12-12: "extend
  the Media Screen feature with the optional view of floor plan for audio. It should show only the room
  where the Media screen is placed … enabled / disabled / changed via Pocket, like other views today.
  And the mode of what are we showing should also be set via Pocket (or HA in general)." Layout chosen
  by the maintainer: the measurements on the left, the room on the right.
- Approaches weighed: (A, chosen) the deck embeds `custom:floorplan-card` and passes it plain config
  from the screen's helpers (SPEC-028 Amendment 10), so the floor plan knows nothing of the media
  screen; (B) the floor plan follows a named helper itself: it would tie the floor plan to another
  component's entities, more wiring for no gain now; (C) the media screen draws its own map from the
  floor plan's library: a second copy of the sound maps that would drift. Rejected.

### The view

- **Sound map** (`sound_map`, after Listening and before Vinyl in the order; option "Sound map";
  contract icon `mdi:home`, one the knob draws). Only with the input `floorplan_area` (the area id of
  the screen's room): without it there is no view, no switch, no option and no chip anywhere.
- **Layout** (1920×720, scaled by the class): a strip of about a third of the width on the **left**
  with the measurements, the room on the **right** in the remaining two thirds, fitted (`area`,
  `context: false`). The view's colours, fonts, grain and corner correction are the deck's, as on the
  other views; the plan uses the card's own dark rendering inside it.
- **The floor plan** inside: `custom:floorplan-card` with `area: <floorplan_area>`, `layers: [media]`,
  `edit: false`, `zoom: false`, `chips: false`, `tap_tips: false`, `values: true`, and `sound_map`,
  `sound_octave`, `sound_live` from the helpers below. The plan is read from the home's `floorplan`
  dashboard as usual. The deck creates the card once and sets its config again when a helper
  changes. The octave bars at each sensor and the map's legend are the card's.
- **The measurements** (left strip, readable at 3 m):
  - the **level now** large: `room_level_sensor` (dB SPL at the seat), else `level_sensor` +
    `level_offset`; the unit "dB";
  - **min · avg · max over the last 15 minutes**: from Home Assistant's 5-minute long-term statistics
    of `room_level_sensor` (`recorder/statistics_during_period`, `5minute`, `min`, `mean`, `max`),
    fetched when the view shows and every 5 minutes while it does, with the live value folded into the
    current window so the figures move between fetches; without statistics, the min and max the deck
    has seen of the live value since it loaded (at most 15 minutes back); "15 min" says the window;
  - **the spectrum**: 31 third-octave bars, 20 Hz–20 kHz, from `spectrum_sensor` (+ `level_offset` for
    dB SPL), averaged by energy over the same window as the map (10 s, 1 s with Live), the bars'
    scale the loudest band at full height and 40 dB below it at the foot; three frequency marks
    (31 Hz, 1 kHz, 16 kHz);
  - one quiet line: the map's name and, on Band, its octave ("Room effect", "Band · 125 Hz").
- **Available always** (as Room and Listening; the maintainer, 2026-12-12: "it should not be skipped
  from rotation"), music or not: in silence the plan shows with the card's "no level" legend and the
  strip's figures of the last 15 minutes. The one exception is a screen that cannot draw it at all:
  `floorplan-card` is not defined in the browser, or it lacks the keys of SPEC-028 Amendment 10 (a
  runtime probe: the card class's static `soundKeys`). `availableViews` takes this as one boolean in
  its context (`soundMap`).
- **Builder's calls (marked):** the default map Room effect needs two or more sensors in the room
  (the reference home has five); with one sensor a relative map is flat, which the legend's key
  already shows: no special case. Without `room_level_sensor` the strip's figures come from the
  live `level_sensor` + `level_offset` the deck has seen, the average by energy (dB of the mean of
  10^(L/10)), as the map averages.

### Helpers (the screen's package, only with `floorplan_area`)

| helper | |
|---|---|
| `input_boolean.<prefix>_view_sound_map` | the view on or off (as the other views; a new switch starts off) |
| `input_select.<prefix>_sound_map` | Room effect, Sound level, Loudness, Bass, Band, Tone (ids `effect`, `spl`, `loudness`, `bass`, `band`, `tone`); Room effect first, so a new helper starts on it (no `initial`: as the other helpers, a choice survives a restart) |
| `input_select.<prefix>_sound_octave` | 31.5 Hz, 63 Hz, 125 Hz, 250 Hz, 500 Hz, 1 kHz, 2 kHz, 4 kHz, 8 kHz, 16 kHz; no `initial` (a new helper starts at 31.5 Hz); read only on Band |
| `input_boolean.<prefix>_sound_live` | the 1 s window instead of 10 s; off |

`input_select.<prefix>_view` gains the option "Sound map" (additive). The screen content sensor's
`views` and the screen contract's `screens` list it when on. The settings dashboard shows the view's
switch and the three helpers. Swipe and the knob reach it as any view.

### Pocket (SPEC-068)

- "On the screen" gains the **Sound map** chip when the screen lists the view (Pocket reads the
  screen's `views`: no list of its own beyond the known ids and their names).
- **Screen settings** gains, each only when its helper exists: the view's switch among the views; a
  **Sound map** drop-down row (the six maps, translated); an **Octave** row shown only while the map
  is Band; a **Live** switch. Same rows, same optimistic sends as the sheet's other helpers.
- **On the first try (2026-12-12)** the maintainer found the rows "too deep" in the sheet: while the
  screen is set to the Sound map, "On the screen" shows them right under the view chips: Map as six
  chips, Octave as ten chips (only on Band), Live as a switch; the sheet keeps them too.
- Pocket's own Media views (Media, Lyrics, Room, Sound, Week) do not gain a sound map: the floor plan
  page already has them.
- DESIGN.md: section 4.7's "Another screen from the phone" names the new rows and the conditional
  Octave row; the decisions log records that a row may show only while another helper has a value.

### Inputs

| name | type | example |
|---|---|---|
| `floorplan_area` | area id: the room the screen stands in | `living_room` |

### Tests

- media-screen: `rotation.js` (the view's availability: playing and the card defined); the deck builds
  the floor plan with the config above and changes it on a helper change without a new element; the
  left strip with and without statistics, with and without a spectrum; the 15-minute min/avg/max from
  5-minute rows plus the live value (pure, `lib/`); the spectrum's window by energy and time; the
  package renders the helpers only with `floorplan_area`, and `ha-check` passes.
- pocket: `listening.js` knows `sound_map`; the strip shows its chip when listed; the sheet's three
  rows, Octave hidden unless Band, each absent without its helper; translations en, de, pl.
- A real home's prototype: the view on the screen, toggled and its map changed from Pocket.

### Out of scope

- A sound map view of several rooms or the whole floor; choosing the room from Pocket (it is where the
  screen stands: an input); Pocket's own Media page gaining a map.

### Amendment 2, live data (2026-12-12, the maintainer: "the refresh rate is very slow")

- While the Sound map shows, the deck turns audio-sensor's `input_boolean.audio_sensor_map_watching`
  on (asked again every 5 s at most) and off when the view leaves or the page closes, only if it turned
  it on itself. audio-sensor puts **every** board on `fast` (about twelve spectra a second) while the
  flag is on and back to `normal` 10 s after. No audio-sensor, no flag: nothing is called.
- On Live the strip's bars show the newest frame: a louder band at once, a quieter one falling at
  12 dB a second, never under the newest frame; Live off keeps the 10 s mean.
- The drawn bars ease to that target frame by frame: a rise with a 60 ms time constant, a fall with
  150 ms, the scale's top (the loudest band) with 400 ms up and 2 s down, so one band jumping does
  not rescale the others in one frame.

## Amendment 3 (2026-12-12): the Sound map view on Live, in the screen's colours

- Status: draft 2026-12-12, for the maintainer's approval. Source: the maintainer, 2026-12-12, on the
  prototype of SPEC-028 Amendment 11: the left strip "is clean and very readable" and stays as it is;
  the map follows the screen's design system (its colours and fonts).
- `input_select.<prefix>_sound_map` gains **Live** (id `live`, additive, last). Pocket's Map chips gain
  it (translated); Octave stays hidden unless Band.
- On Live the deck passes the card `sound_colors` from its own palette (SPEC-065 `harvest`): `ink`,
  `ink2`, `ink3` the text colours, `high` the accent (`--tint`), `low` the cover's second colour
  (`--fill`) or, with one hue, `ink3`; `fill` and `fill_alpha` the screen's; `field` the background.
  A new cover sets them again (no new card).
- The strip is unchanged: on Live it shows the newest frame as Amendment 2's Live does; the quiet line
  reads the map's name ("Live", "Na żywo").
- Tests: the deck's `sound_colors` from a palette; the option renders; Pocket's chip.
