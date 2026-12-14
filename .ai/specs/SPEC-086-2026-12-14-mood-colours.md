# SPEC-086: mood colours — the Mood view and the Evening palette

- **Status:** approved 2026-12-14 by the owner, in session.
- **Source:** a home owner, 2026-12-14, in a brainstorming session about music data sources
  (Songdata.io and similar). The owner liked mood colours and picked, from three sketches, **B** (a
  view with an aura that breathes with the music) and **C** (the evening's palette). Web sources for
  energy and mood (GetSongBPM, AcousticBrainz) were dropped for now: no key, no local archive. The
  owner chose variant 3: **the colour from the genre the home already looks up, the brightness and
  movement from what the room measures**. Owner's rules for this work: what the room measures and
  what comes from the internet stay apart and meet only in Home Assistant and the views; history
  and statistics live in Home Assistant.
- **Builds on:** SPEC-067 (media-screen views, rotation, availability, the genre lookup), SPEC-068
  (Pocket's view chips), SPEC-084 (live-sound frames: type 1 bands and onsets, type 4 levels),
  SPEC-085 (the analysis service and its module interface, the music gate, `rhythm()`, the rule that
  every analysis enters as an additional view) and its **Amendment 1** (empty states instead of
  switching away: the owner called switching to Now playing "bad and confusing"); this spec is built
  after that amendment and follows its contract.

## Goal

A home that runs the media screen gets two new views:

- **Mood**: a soft field of colour on the right that stands for the music now. Its hue comes from
  the playing album's genre (MusicBrainz, already looked up by `genre_lookup: musicbrainz`); its
  brightness, saturation and softness from the music's measured energy and brightness in the room
  (`live-sound` analysis); it breathes on the predicted beats when Rhythm is locked.
- **Evening**: the evening so far as bands of colour, one per track, width by minutes played, the
  same colour rule per track; the history kept in Home Assistant.

Either source alone is enough: without live-sound the Mood view shows the genre's colour at a
middle energy and breathes slowly; without a genre lookup it shows a neutral hue whose brightness
and movement follow the room.

Placement test (`docs/PRINCIPLES.md`): (1) Home Assistant offers no colour or energy for the music
playing in a room. (2) Any home with `media-screen` can use it unchanged: additive views in
`media-screen`, one additive analysis module and sensor in `live-sound`, chips in `pocket`.

## Design

```mermaid
flowchart LR
  subgraph Room[screen host, listening room]
    B[boards: type 1 bands + onsets, type 4 levels] --> R[relay] --> A[live-sound analysis<br/>tempo + energy modules]
  end
  subgraph Web[internet]
    MB[MusicBrainz]
  end
  A -- "/analysis JSON" --> E[sensor.live_sound_energy]
  MB -- "existing rest_command" --> G[sensor.&lt;p&gt;_genre]
  E --> EV[sensor.&lt;p&gt;_evening<br/>tracks of this evening]
  G --> EV
  E --> M[Mood view]
  G --> M
  R -- "/live rhythm()" --> M
  EV --> P[Evening view]
```

The analysis service never asks the internet; the genre lookup never sees the room. They meet in
Home Assistant (the evening sensor) and in the cards (the colour rule).

### 1. Energy module (`live-sound`, host)

A second module of the analysis service (SPEC-085 §1, `on_frame(msg)`, `results()`), active with
`analysis: true`; no new input, no new derived frame type.

- **Gate:** SPEC-085's music gate (LAeq 6 dB over the room's background to start, 5 s under 3 dB
  to end). Outside music the module reports `state: "silent"` and no values.
- **Board:** the one the tempo module chose (`rhythm_board` or auto). A home whose boards sit in
  several rooms sets `rhythm_board` to a board in the listening room; `live-sound`'s README says so.
- Three measures over a sliding 10 s window, each mapped to 0–1 and clamped:
  - `loudness`: type 4 LAeq minus the background; 6 dB → 0, 30 dB → 1.
  - `activity`: onset strength `o` of SPEC-085 §4; the share of blocks whose `o` exceeds its 10 s
    median by 3 dB, mapped 0 → 0 and 0.25 → 1 (inference: a four-on-the-floor track with hats sits
    near 0.2; tuned on recordings).
  - `brightness`: the spectral centroid of type 1's 31 third-octave bands (power-weighted, bands
    over 255 ignored), on a log scale: 250 Hz → 0, 4 kHz → 1.
- `energy = 0.5·activity + 0.3·loudness + 0.2·brightness`, smoothed with a 5 s time constant.
  Weights are inference; they are tuned with `live_analysis.record` / `replay` on the home's
  recordings, and the tuned values written into this spec.
- Reported every frame into `results()`; `/analysis` gains the key
  `"energy": {"energy", "loudness", "activity", "brightness", "state", "age_ms"}` (floats 0–1,
  state `"music"` or `"silent"`).
- Cost: under 0.5 % of a core (inference; measured on the host).

### 2. Home Assistant

**`live-sound` package** (with `analysis: true`): the existing `rest` resource on `/analysis`
gains a second sensor **`sensor.live_sound_energy`**: state `energy` × 100 rounded (%), unknown
while silent; attributes `loudness`, `activity`, `brightness` (0–1, two decimals);
`state_class: measurement`, long-term statistics on.

**`media-screen` package**, rendered when the Evening view is (below):

- **`sensor.<p>_evening`** (trigger template sensor): the evening's tracks.
  - Attributes: `date` (the evening's day, `YYYY-MM-DD`), `tracks`: a list, oldest first, at most
    60 (older ones dropped), each `{start, minutes, genres, energy}`: start time (ISO, local),
    minutes played (one decimal), the album's genres (`sensor.<p>_genre` attribute `genres`, the
    first 3 by votes, `[]` when unknown), the mean energy (0–100, `null` without an energy sensor);
    `current`: the same for the playing track, growing. The cards compute the colour from
    `genres` with the same rule as Mood (§3), so a track has one colour in both views.
  - **Genres are taken only when they belong to the playing album:** `sensor.<p>_genre` attribute
    `album` equals the player's `media_album_name` (as the genre-hours sensor checks). Until the
    lookup answers, `current.genres` stays `[]` and is filled at the next minute it matches.
  - Every minute while `inputs.media_player` is `playing`: `current.minutes` + 1; if
    the energy sensor (input `energy_sensor`) is a number, the running mean updated (`energy_sum`, `energy_n` kept
    in `current`).
  - On a new track (`media_title` or `media_artist` changes) or `idle`/`off`: `current` is appended
    to `tracks` when it has at least 1 minute, then reset.
  - **The evening:** begins with the first track played after 04:00 local on a new day (`date`
    differs): `tracks` is emptied first.
  - State: the count of `tracks`, so Home Assistant restores the attributes after a restart.
  - Excluded from the recorder (`recorder.exclude` in the package): it would write the list every
    minute; the trigger sensor restores itself without it.
- Helpers per SPEC-067: `input_boolean.<p>_view_mood`, `input_boolean.<p>_view_evening` (on by
  default), the two options in `input_select.<p>_view`, the settings page rows, Pocket chips.

### 3. The colour rule (`media-screen/cards/lib/mood.js`, shared by both views)

- **Genre → family → hue.** The album's genres (`sensor.<p>_genre` attribute `genres`, by votes;
  else its state) are tried in order; the first genre that contains a family's keyword (lower
  case, whole word or hyphen-separated part) picks the family. Families are tried in the table's
  order, so "electro swing" is electronic.

  | family | keywords | hue (OKLCH °) |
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

  No genre, or no match: **neutral** (hue 60, chroma × 0.25: a warm grey).
- **Energy → light and chroma:** `L = 0.42 + 0.30·e`, `C = 0.05 + 0.13·e` (OKLCH), `e` = energy
  0–1; without a measured energy `e = 0.5`.
- **Brightness → softness:** the aura's edge blur `24 px + 72 px·(1 − b)`; without a measure
  `b = 0.5`. A dark, bass-heavy sound is a soft cloud, a bright one has a firmer edge.
- Colours change by a 4 s crossfade; energy and brightness are read from Home Assistant (10 s),
  so the field drifts, never jumps.
- The table is the only place that knows genres; both views and the evening strip call
  `moodColour({genres, energy, brightness})`.

### 4. Media screen: the Mood view

- Id `mood`, option "Mood" (pl "Nastrój", de "Stimmung"), order after Rhythm, before Listening.
- **Offered** per SPEC-085 Amendment 1 while its switch is on. **Filled** while something plays
  and either the genre or the energy is known; otherwise its empty state: the slots kept, dimmed,
  one reason line (en/de/pl): nothing playing; no genre and no measurement for this album. Not in
  the idle round; rotation skips it while empty.
- **Left** (fixed slots): the family's name in large type (e.g. "electronic", translated), the
  album's first genre small under it as MusicBrainz names it; under them one bar of the energy (no
  words), in the mood colour. Unknown genre: the family slot shows `—`.
- **Right: the aura** (560 px square slot): a radial field in the mood colour, its edge blurred per
  §3, over the screen's background.
  - **Breath:** with `rhythm()` `locked`, the field grows on each predicted beat by `2 % + 4 %·e`
    and settles in 300 ms; `held` at half. Otherwise a slow breath: 6 s period, ±2 %.
  - The screen's flash rule holds (no more than 3 pulses a second; above 180 BPM every second beat).
  - Reduced motion: no breath, the colour still drifts.

### 5. Media screen: the Evening view

- Id `evening`, option "Evening" (pl "Wieczór", de "Abend"), order after Listening.
- **Filled** when `sensor.<p>_evening` holds at least 1 track for today (with `current`);
  otherwise its empty state with the reason line "nothing played this evening yet". **In the idle
  round** while filled (it is a statistic, like Listening).
- **Left:** the evening's time in large type (e.g. `1 h 58 min`), the track count small under it.
- **Right:** a strip of vertical bands across the slot, oldest left, width ∝ minutes (each at least
  2 px), colour per track by §3 from its stored genre and energy (brightness `b = 0.5`). The playing
  track is the last band, outlined in the screen's ink; it widens as it plays.
- **Evening strip on other views:** card option `evening_strip` (default **off**): the same bands,
  8 px high, along the bottom of every view except Evening (SPEC-085's rule: an effect on existing
  views only behind its own option).

### 6. Pocket

Chips "Mood" and "Evening" per SPEC-068, from the view switches; no other change.

## Devices

| role | required | tested | assumed |
|---|---|---|---|
| media screen | SPEC-065 | — | — |
| boards + screen host | optional: live-sound with `analysis: true` | — | the same boards as SPEC-085 |

## Integrations

Core only: `rest` (live-sound), `template` (media-screen). MusicBrainz as today. Host: no new
package; the human reinstalls `services/live-sound/` with `ANALYSIS=1` for the new module.

## Inputs

No new input in `live-sound`. `media-screen`:

| name | type | default | example |
|---|---|---|---|
| `mood_views` | bool | true | true |
| `energy_sensor` | entity id | none | `sensor.live_sound_energy` |

The views are rendered only with `mood_views` and at least one source: `genre_lookup: musicbrainz`
or `energy_sensor`. `energy_sensor` names the energy explicitly (not inferred from `live_feed`,
which says nothing about `analysis: true`); without it the views use the genre alone. The
`add-component` and `set-up-areas` flows suggest it when `live-sound` runs with `analysis: true`. `evening_strip` is a card option of the deck (default false).

## Provides

- `sensor.live_sound_energy` (%, attributes `loudness`, `activity`, `brightness`):
  `additive-only`.
- `/analysis` key `energy`: `additive-only` (SPEC-085's rule, new keys per module).
- `sensor.<p>_evening` (attributes `date`, `tracks`, `current`): `additive-only`.
- View ids `mood`, `evening` and their switches: `stable`.

**Consumes:** `sensor.<p>_genre` (media-screen's own), the `energy_sensor` (normally
`sensor.live_sound_energy`; its attribute `brightness` when present), the media
player's `media_title`, `media_artist`, state; the live client's `rhythm()`.

## Artifacts and ownership

All managed: `live-sound/host/live_analysis/energy.py` (+ tests), the `live-sound` package's
sensor, `media-screen` package additions, `cards/lib/mood.js`, `cards/lib/evening.js`, the two
views in `media-screen-views.js`, translations (en, de, pl), Pocket's chips.

## Compatibility

Additive. A home that renders the new version gets the two views on (switches default on, like
every view) and may turn them off on the settings page. `UPGRADE.md` of `live-sound`: rerun
`install.sh` with `ANALYSIS=1` to get the energy module; of `media-screen`: the new views and
`mood_views`. No bridge needed.

## Notices

None: the change tells people nothing.

## Tests

- pytest: `energy.py` on synthetic frames (silence, steady tone, a click track at 120 BPM, pink
  noise) and on a recording replay; each measure stays within 0–1 and the gate follows SPEC-085.
- node: `mood.js` (family matching order, neutral fallback, the OKLCH mapping, crossfade timing),
  `evening.js` (band widths, current track, a new evening after 04:00, 60-track cap); the views'
  availability in `rotation.test.mjs`; the deck's screenshots.
- `catalog_check`, `ha-check` for the packages; staging screenshots of both views (PR rule: every
  changed screen).

## Out of scope

Web sources for energy or mood (GetSongBPM, AcousticBrainz, ReccoBeats: parked by the owner);
per-track genres (MusicBrainz is per album); valence, acousticness, key; a listening diary beyond
the evening; colouring lights.

## Tuning (builder's order)

The energy weights ship as written (inference) for the prototype on the home's screen; the owner
judges it there first. Tuning with `record` / `replay` (two volumes, see question 1) follows as
its own step before the release, and the tuned values replace §1's.

## Open questions

1. Energy's dependence on the volume knob: `loudness` makes a loud play of a calm track look more
   energetic. Inference: weight 0.3 keeps it secondary; to check on recordings at two volumes.
2. The family table and hues are a first proposal; the owner judges them on the screen.
3. 04:00 as the start of an evening suits late listening; a home that listens in the morning gets a
   "morning" in the same view. Its name stays "Evening" (inference: acceptable).

## Implementation notes (2026-12-14)

Facts where the build differs from, or settles, the text above; the approved sections stand.

- `evening_strip` is a component input (default false), declared so the dashboard can pass it to the
  deck; it is not only a card option.
- `sensor.live_sound_energy`'s attributes carry the service's precision, three decimals (not two).
- The new view switches start off, by the component convention (as Rhythm and Genres), not on.
- `minutes` has one decimal, and a track's first minute counts only the seconds actually played.
- The Mood contract icon is `mdi:candle` (listed among the knobs).
- A closing track also keeps the seconds it played after the last minute tick (none when the tick
  closes it or it was paused); `current` carries a `paused` flag for that.
- Mood and Evening take the same genres: the first 3, else the genre sensor's state; albums are
  compared as text ("1989" arrives as a number).
- The Mood view is offered only when its switch exists (`mood_views` on); in a quiet passage it keeps
  the track's last energy and brightness instead of falling back to 0.5.
- The Mood view's left column is 880 px (to 56 px before the aura) and the family name 88 px, so
  the longest translated name fits.

## Amendment 1 (2026-12-14): the Mood view as a trace of energy

Status: approved 2026-12-14 (the owner chose sketch B, "Ślad energii", after the prototype on the
home's screen). Source: the owner's photos of the prototype: Mood showed nothing for an album
MusicBrainz does not know, the background was not black, "electronic" appeared twice, and the view
carried too little. Replaces §4's Left and Right; the rest of §4 stands.

- **Background:** the Mood view's field is plain black on the dark screen (white on the light one),
  not the cover's colour: the colour on this view is the music's, only.
- **Left** (fixed slots, x 96, 880 px wide), top to bottom:
  - the family's name, 88 px serif. Unknown genre: "unknown genre" (pl "gatunek nieznany", de
    "Genre unbekannt") in the third ink, never `—`;
  - the album's genres (the same first 3 as the evening), joined by " · ", 48 px, second ink;
    a genre that equals the family's name (case ignored, en or translated) is left out; an empty
    line keeps its slot;
  - the track: "title · artist", 36 px, third ink, one line with an ellipsis;
  - three figures, numbers 60 px, labels 26 px under them in the third ink: the energy in %
    ("energy"), the measured tempo ("BPM", from `rhythm()` while locked or held, else "–"), and the
    position in the track ("of 6:12": position from the player's `media_position` plus the time since
    `media_position_updated_at`, while playing; "–" without one).
  - The energy bar goes; the figure and the trace replace it.
- **Right: the trace** (slot x 1040–1840, y 120–600): the playing track's energy from its first
  second to now, as one line in the mood colour, 8 px, fading from 25 % at its start to full at its
  end; a thin baseline in the third ink at 30 %. x: the track's duration spans the slot (the line
  grows across as the track plays); without a duration the last 6 minutes span it. y: energy 0 at
  the slot's bottom, 1 at its top. The line is smoothed (a curve through the points), drawn again
  only when a point is added.
- **The aura** keeps §3 and §4's breath and pulse, at 360 px, centred on the trace's end, so it
  rides the line; without a point yet it sits at the slot's left, at the energy's height.
- **Points:** every change of the energy sensor while the track plays (≈ 10 s apart), kept by the
  deck per track (title and artist), at most 400. When the deck starts, or the track it shows began
  before the deck knew it, it reads the energy sensor's history in Home Assistant from the track's
  start (the player's position tells it) and draws that first. A quiet passage adds no point (the
  sensor is unknown); the line resumes when the music does.
- **Energy (§1) retuned** on a 10-minute recording of the room (`record`, levels only), because the
  prototype's first readings sat in 45–62 %: activity saturated, loudness and brightness near 0. The
  new constants replace §1's and are listed in the Implementation notes with the recording's ranges.

### Implementation notes (Amendment 1, media-screen)

- The trace's arithmetic is `cards/lib/trace.js` (points, history, layout, path, aura centre), pure
  and tested; the view only places it.
- The line is an SVG path in a `viewBox` of the slot's 800 × 480 design px, a Catmull-Rom curve as
  cubic Béziers with its controls clamped to the slot; one point draws a dot. Its colour is the CSS
  `--mood` on the gradient's stops (crossfading over 4 s), so a colour change needs no redraw.
- "A thin baseline in the third ink at 30 %" is read as a 2 px line along the slot's foot (energy 0)
  at 30 % opacity, as in sketch B.
- Without a duration the window is the track's first 6 minutes while it is younger (the line grows
  from the left), then the 6 minutes up to the newest point (the newest point at the right edge).
- The aura's centre is the line's end exactly; at the slot's edges the screen's edge clips it. It
  glides to a new end over 1 s (no glide with reduced motion). The trace is drawn over the aura.
- More than 30 s of the track without a point (a quiet passage) breaks the line: a new subpath.
  Curve controls stay between their two points across (no loop back) and in the slot up and down.
- A point's time is its position in the track in seconds (the player's `media_position` plus the
  reading's `last_updated` minus `media_position_updated_at`), so a pause or a seek does not move it;
  one per second of the track (the newer reading wins); a negative position (a reading from the
  previous track) is not taken; a reading that arrived while paused is not placed on resume.
- The trace starts again when the player goes idle or off, on a new title or artist, and when the
  position goes back more than 5 s (a replay, a seek back). With a duration, points outside 0 to the
  duration are dropped.
- The history is read when the track stood beyond 15 s the first time the deck saw it play, once per
  track (`history/period/<start>?filter_entity_id=<energy_sensor>&minimal_response&no_attributes`,
  start = `media_position_updated_at − media_position` at the read); its times become positions by
  that same start; the state at the start counts from 0.
- Mood is filled whenever something plays with a title (an album MusicBrainz does not know still
  shows its track, figures and trace); the reason "no genre and no measurement" is left for a player
  without a title. The empty state dims the trace and the aura with the left column.
- The genres line drops a genre equal (case ignored) to the family's English or shown name; the
  energy figure reads "62 %"; the position's label is "of 6:12", or "position" without a duration;
  the position stops at the duration. New keys `card.views.mood.{unknown_genre, energy, bpm, of,
  position}` in en, de, pl.
- The left column starts at y 120 (the trace's top); the figures are three equal columns.
- Energy retuned (Amendment 1) on a 10-minute recording of the living room (electronic, one board,
  2026-12-14 17:25): music sat 3–14 dB over the background, 23–29 % of blocks topped the onset median
  by 3 dB (a statistical constant, so activity always read 1), 12–17 % by 6 dB, and the
  power-weighted centroid sat at 75–240 Hz (brightness always ≈ 0). New constants: loudness 2–16 dB;
  activity = share over median + 6 dB, 0.08 → 0 … 0.20 → 1; brightness 60 Hz → 0 … 1 kHz → 1.
  Weights unchanged. The same recording now gives energy 0.20–0.58 (p5–p95), was 0.40–0.59. A
  second recording of quieter, acoustic music remains to be checked (open question 1).
