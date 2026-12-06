# SPEC-068: Pocket listening — Media | Lyrics | Sound | Week, and the media screen from the phone

Status: approved by the maintainer 2026-12-06 (spec and mockup); built in pocket 0.4.0 and media-screen
0.3.0 (see "As built" at the end). Direction B of the research
below, chosen by the maintainer, with direction A's screen strip. Builds on Pocket's DESIGN.md,
SPEC-067 (media-screen views) and SPEC-064 (screen-host). Pictures: the mockup in
`SPEC-068-assets/` (390 × 844, light and dark, a fictional track).

## Why

The media screen across the room is ambient: read from the sofa, a few facts, no touch needed. The
phone is the opposite: next to the person, interactive, a few seconds at a time and sometimes a
long look. The maintainer wants Pocket to carry the same listening information and more, with a
different experience, and to set what the media screen shows.

Research (2026-12-06, sources at the end), in short:

- In a few seconds people check what plays, the volume as a number and the format (Roon's one
  coloured signal-path dot); they dive into credits, booklets and weekly stats against last week
  (Qobuz, TIDAL, Last.fm).
- Remotes for a second screen are wanted: Roon's display has no controls, so people build them.
- The Sonos lesson (2024): a redesign that hid queue and numeric volume was reverted with an
  apology. Speed and the basic controls come first, on every face.
- Hearing health on phones is a weekly allowance shown calmly (Apple Health, WHO-ITU H.870
  Appendix VII: share of the week, the share per day, cues), never an alarm.
- Lyrics translation is now expected (Spotify since February 2026, Apple Music in iOS 26): the
  translation under each original line, toggled, labelled.
- A Pocket page cannot own the lock screen: Live Activities in the Companion app are a Labs
  feature started by automations. Out of scope here.

## Jobs, in order

1. Control what plays now, one-handed: transport, volume as a number, source.
2. Know what this is: track, album, format and quality in one glance.
3. Set the media screen from the sofa: its view, rotation, layout, colours.
4. Follow the words, translated when the song is in another language.
5. Look after my ears: the level now, this week's allowance, the days that took most of it.
6. Review my listening: this week against last week, sources, quality, when I listen.

## The design

### Media page: four views

Media keeps its place (Systems tile, bar item, `#/media[/<area>]`). Its segmented control grows from
Media | Sound to **Media | Lyrics | Sound | Week**, each view only when the home has its data
(Lyrics: a player plays; Sound: audio-sensor, as today; Week: the listening totals). Sideways swipes
move between views (DESIGN §7). Every view but Media starts with a **compact player row**: artwork
thumb, title and artist, play-pause (48 px) and the volume as a number with − and + (44 px): the
basic controls are never more than one glance away (the Sonos lesson).

```
[☰] Media                         [player ▾][⏻]
[ Media | Lyrics | Sound | Week ]
```

### Media view (level 1)

As today (artwork, title, artist, album, progress, transport, volume strip, source chip), plus:

- **The format line** under the album: quality and bitrate in the media screen's words ("FLAC
  24-bit · 2 117 kbps"; on a record "12 min into the side"), and the album's genre when known
  ("Jazz, per MusicBrainz"). A tap opens the **track sheet** (level 3): format, bit depth, bitrate,
  dynamics now (the room's crest, labelled "room, crest"), genre with its source, the album's DR
  when a source exists (SPEC-067 research: "DR12 measured" or "per DR Database"), nothing invented.
- **The screen strip**, when the home has a media-screen (its screen content sensor): a section
  "On the screen" with one chip per view that is on (Now playing, Lyrics, Room, Sound, Listening,
  Vinyl), the current one filled, and a row under it: the screen's power switch, "Rotation" with
  its state, and "Screen settings ›". A chip sets `input_select.<prefix>_view` (optimistic, rolls
  back with a toast) and turns rotation off: a person's choice wins over the clock (decision,
  recorded in the decisions log). Screen settings opens a sheet with the screen's helpers as
  drop-down rows and switches (DESIGN §4.7): layout, colour scheme, accent, cover margin, rotation
  and its interval, the view switches, lyrics timing.

### Lyrics view

- The synced lines of the playing track from LRCLIB (the media screen's lookup, shared code in
  media-screen's `lib/lyrics.js`), the current line in the accent and large, the past ones muted,
  the view scrolling with the song; a tap on a line seeks there when the player supports seeking.
- **Translate** (a toggle in the title row, only with the input `translation`): the translation
  under each original line, in the person's Pocket language, labelled "Machine translation".
  The whole song is translated at once (context, line alignment kept), started when the track
  starts, cached per track in Home Assistant; a song already in the person's language offers none.
  The translator is the home's choice: an `ai_task` entity (a local model or a cloud one, the home
  decides) through `ai_task.generate_data`; none by default.
- "Show on screen": the title-row action sets the media screen's view to Lyrics.
- Not found, instrumental, looking: the media screen's words.

### Sound view

Today's live meter and Leq averages, plus the ears:

- **This week's allowance**: the ring as on the media screen (WHO-ITU H.870, 80 dB for 40 h), and
  under it seven bars, each day's share (H.870 Appendix VII's day-by-day presentation), today's
  highlighted; a bar opens the day's trend sheet.
- Today's peak and the last seven evenings (low–high line, the mean as a dot), as the screen.
- The words stay calm: "38 % of this week's listening allowance", never a warning colour before
  100 %; at 100 % the fair colour and one line: "This week's allowance is used: lower the volume or
  rest your ears."
- An open point: the media screen resets the allowance on Monday (a calendar week); Apple and
  H.870 use a rolling 7 days. Proposal: both show the rolling 7 days (a statistics-based sum,
  no reset), the bars make the days visible.
- "Show on screen": Room.

### Week view

- This week's hours large, last week's beside it ("34 h, 29 h last week").
- One row per source in the media screen's fixed colours (shared code), the bar against last week's
  in a lighter tint; a row opens that source's 30-day trend sheet.
- The quality share (Hi-res, CD, Lossless, Lossy) as one bar with words.
- Tracks this week; a **listening clock**: 24 hour bars of the week's listening by hour of day.
- "Show on screen": Listening.

### Data

- Pocket keeps no list of its own (DESIGN §5). media-screen publishes what Pocket needs on its
  screen content sensor (contract v1, additive): `prefix` (its helpers), `views` (the views that
  are on), and a new `sensor.<prefix>_listening` whose attributes name the totals
  (`sources: {label: entity}`, `quality: {label: entity}`, `hours_week`, `tracks_week`,
  `hearing_week`). Pocket finds the media screen by `component: media-screen`.
- Statistics (week, last week, per hour, per day) from `recorder/statistics_during_period`, as the
  media screen reads them.
- Genre: a sensor of media-screen's package (planned, SPEC-067 research round 2), read here.

### The knob

The knob (its own component, work in progress elsewhere) gets the same contract: a press cycles
the media screen's view (`input_select.select_next` on `<prefix>_view`, cycle on), which turns
rotation off as a chip does. Built in the knob's own pull request, after its current work lands.

## Settings register (DESIGN §10.1)

| setting | declared | detected by | suggested by | in Settings | stored |
|---|---|---|---|---|---|
| the translator | Pocket input `translation: ai_task.*` (none by default) | `domosenso areas` (its `translation` line; `--json` lists every `ai_task` entity) | the set-up skill asks which, if any | Settings → Media → Translation (read-only for non-admins) | the home store |

The translation's language is the person's Pocket language (no new setting).

## Out of scope

Lock-screen Live Activities and widgets (Companion app, automations), credits and booklets (no
source in Home Assistant), a play history timeline (direction C), sheet music (SPEC-067 research).

## Tests

Each view renders with and without its data (happy-dom); the screen strip sets the helper and turns
rotation off, rolling back on failure; the translation cache and the "already in your language"
check; the phone audit at every size of DESIGN §12, light and dark; screenshots from the demo home.

## As built (2026-12-06)

- The translator is detected by `domosenso areas`, not `domosenso status`: `areas` is the command that
  already reads Pocket's home store and its other home settings (DESIGN.md 10.1); `status` reads the lock.
- `sensor.<prefix>_listening` also names `media_player`, the format sensors (`codec`, `bitrate`,
  `level`, `peak`), `hearing_dose` (the rolling week's statistics), `colours` (the home's source
  colours) and `screen_power` (with screen-host): what the format line, the allowance and the strip read.
- The allowance is the rolling seven days (the open point's proposal) in Pocket; the media screen keeps
  its Monday reset until its own change.
- A day's bar does not open a sheet of its own: the seven bars are one target (a day's column is
  narrower than a finger on a small phone) opening the room level's trend.
- Genre and the album's DR are shown when a sensor names them (`genre` on the listening sensor, with a
  `source` attribute); media-screen has none yet (SPEC-067 research round 2).
- The translation is cached per person (frontend user data), not per home: a non-administrator cannot
  write the home store.

### Amendment 1 (2026-12-06, the maintainer on the first deploy)

- Media's views follow the media screen's: **Media | Lyrics | Room | Sound | Week**. Room holds the ears
  (the level now with its word, the allowance, today's peak, the evenings); Sound the stream (format,
  bitrate now, dynamics now as the room's crest on a squeezed–open bar, level now) above audio-sensor's
  meter. An album's DR stays out until a source exists (SPEC-067 research); the crest is not DR.
- Lyrics shows while anything plays, as on the screen (a TV app: "No synced lyrics found").
- A player without a cover shows the screen's picture for its app (`source_logos`, now `logos` on
  `sensor.<prefix>_listening`); one that plays without a title shows its app or source.

## Sources

Roon signal path (help.roonlabs.com/portal/en/kb/articles/faq-what-is-signal-path); Roon displays
(help.roonlabs.com/portal/en/kb/articles/displays); Qobuz booklets (rollingstone.com, Qobuz vs TIDAL);
TIDAL credits (billboard.com); Last.fm weekly report (last.fm); Sonos app apology
(macrumors.com/2024/07/25/sonos-app-update-apology); Companion Live Activities
(companion.home-assistant.io/docs/notifications/live-activities); Apple Noise and headphone levels
(support.apple.com/102315, support.apple.com/HT211903); WHO-ITU H.870 (itu.int T-REC-H.870-202203);
Spotify lyric translations (newsroom.spotify.com/2026-02-04); Apple Music translated lyrics
(appleinsider.com, iOS 26); LibreTranslate review (linux-magazine.com, 2026 issue 307).
