# SPEC-088: live-sound analysis, second: the bass notes the room prolongs ("boomy notes")

- **Status:** approved 2026-12-14 by the owner, in session ("Zatwierdzam SPEC-088").
- **Source:** a home owner, 2026-12-14.
  - It was first picked in the proposal that led to SPEC-085, as "the bass notes the room prolongs".
  - Asked whether Room modes already shows this, the owner chose a separate view over adding a long
    memory to Room modes.
  - The owner's rules, from the Rhythm view: information on the left, a picture on the right, fixed
    slots, full colour, an empty state with its reason.
- **Builds on:**
  - SPEC-085: the analysis service, one module per analysis, and the rule that each analysis gets
    its own view.
  - SPEC-082 Amendment 3: the type 2 bass frame, 205 bins of 1.465 Hz from 1.46 to 300 Hz, about
    12 frames a second, PDM boards only.
  - SPEC-087: Room modes. It shows what rings **now** and keeps about 4 s of activity.
  - SPEC-067: media-screen views and Week figures.
  - SPEC-068: Pocket chips.

## Goal

A home that runs live-sound learns which bass notes its room keeps making louder, over an evening
and over a week, whatever music plays. The answer is "this room booms on G1, about 6 dB, every
evening this week", not "G1 is ringing now".

The home gets:

- a module of the analysis service that keeps a long-term picture of the bass per board, and stores
  it so a restart loses nothing;
- one Home Assistant sensor carrying the ranking;
- a new media-screen view, **Boomy notes**, with a Pocket chip.

It works with **one** board. A board is ranked on its own; with several boards the view shows one
board, chosen as for the Rhythm view.

**Why a long average works with one microphone.** Any one track has its own bass line and key. Over
an evening of different tracks the music's spectrum smooths out, but the room's modes sit at the
same frequencies every time. What stays as a bump above the smooth bass curve after hours of music
is the room (and the speaker's placement), not the songs. This is the long-term average spectrum
idea from room acoustics. The view only states it after enough varied listening; see the
confidence rule.

**Placement test (`docs/PRINCIPLES.md`):**

1. Home Assistant has nothing that listens to a room's bass.
2. Any home with live-sound and a PDM board can use it unchanged. So it belongs in the components:
   - `live-sound`: the module and the sensor;
   - `media-screen`: the view;
   - `pocket`: the chip.

## Design

```mermaid
flowchart LR
  B[PDM board<br/>type 2: 205 bass bins, ~12/s] -- ESP-NOW --> G[gateway] --> R[relay :8124]
  R -- /live --> A[analysis service<br/>tempo + boomy notes]
  A -- "state file (StateDirectory)<br/>evening + 7 days" --> D[(disk)]
  A -- "GET /analysis: boomy" --> HA[Home Assistant<br/>sensor.live_sound_boomy_notes]
  HA --> M[media screen: Boomy notes view]
  HA --> P[Pocket chip]
```

### 1. What is measured (module `live_analysis/boomy.py`)

**Parsing.** `feed.py` learns type 2. Each bin gets a level in dB relative to the frame:
`ref_dbfs − mag/2`, with 255 meaning no reading. Phase is not used.

**Music only.**
- A frame counts only while SPEC-085's music rule says music plays, with the same hysteresis and
  long-term background as the tempo tracker.
- A frame counts only while the board's bass is at least 10 dB over its quiet floor, so silence and
  noise add nothing.

**Per note.**
- The 205 bins are summed in power into **semitones from A0 (27.5 Hz) to B3 (247 Hz)**: 39 notes,
  named as Room modes names them (`_modesNote`, A4 = 440 Hz, localised).
- Below 27.5 Hz most speakers give little, and a semitone there is narrower than two bins.
- The frame's notes are then **levelled**: each note minus the median of the notes within ±5
  semitones. A note louder than its neighbours stands up; a bass line that is loud everywhere does
  not.

**Accumulating.**
- Per board, two accumulators of the levelled values:
  - **this evening:** music since the last 30 minutes of no music, reset after that gap;
  - **each of the last 7 days:** one per calendar day in the home's time zone.
- Each accumulator keeps:
  - the per-note mean (in dB, over frames);
  - the minutes of music counted;
  - the **number of distinct tracks**, counted from SPEC-085's music start and end events. No
    metadata is used.

**The ranking.** A note **booms** when all of these hold:

- its evening mean is at least **3 dB** over its neighbours;
- it is a local peak;
- the evening has at least **20 minutes** of music and **5** tracks.

For the week:

- a note's score is the **median** of its daily means over the days with at least 20 minutes of
  music;
- it booms when it booms on at least **3** such days.

The median, not the mean, keeps one evening of a single album in one key from making a note boom.
(Inference: the thresholds are first guesses; tune them on a week of recordings.)

**Ringing (optional, same view).** When the board sends type 3 decays, the module keeps each
booming note's median decay. This is the "rings 0.6 s" Room modes shows for now, but kept over the
evening.

**Stored.**
- The accumulators go to a JSON state file in `StateDirectory=live-sound-analysis`, written every
  60 s and on stop.
- A missing or unreadable file starts empty.
- Days older than 7 are dropped.

### 2. Home Assistant

- `/analysis` gains a `boomy` key, holding per board:
  - `{evening: {notes: [{note, f, db, decay?}], minutes, tracks}, week: {notes: [...], days}, state}`;
  - `state` is one of `listening` (not enough music yet), `ready`, `no_bass` (the board sends no
    type 2), or `none`.
- A new rest sensor, **`sensor.live_sound_boomy_notes`**:
  - state: the week's top note, e.g. `G1`, or the evening's top note while the week has fewer
    than 3 days;
  - attributes: the whole `boomy` object for the chosen board, plus `board`.
  - It reads `/analysis` every 60 s; the ranking changes slowly.
  - It has no `state_class`: the state is a note name, not a number.

### 3. The media-screen view: Boomy notes

It has the same frame as Rhythm, and the colours are fixed, never taken from the album cover.

- **Left, fixed slots:**
  - the top note in large type (200 px, e.g. `G1`);
  - beside it, small, the boost: `+6 dB`;
  - under it, one bar showing the week's confidence: the days counted, out of 7;
  - under that, **a small grid of 7 columns (days) × the top 3 notes (rows)**. A filled cell means
    that note boomed that day; today's column is outlined.
- **Right, 560 px: the bass wheel.**
  - The 39 semitones A0–B3 run once round the circle, low notes from the top, clockwise.
  - Each note is a radial bar, its length the week's levelled dB:
    - booming notes are in the bass orange;
    - the rest are faint ink;
    - the evening's value is a dot on the same spoke.
  - The octave Cs are marked like the Rhythm wheel's beat ticks and labelled `C1`, `C2`, `C3`.
- **Empty states, each with its reason (A1.1's rule):**
  - "Listening: 12 of 20 minutes";
  - "No bass board" (no type 2);
  - "No analysis" (no feed);
  - "Nothing booms": enough music and no note reaches 3 dB, which is good news, said as such.
- **Placement:** after Rhythm in the rotation. It is available when the sensor's state is `ready`
  for the evening or the week.
- Like every other view, it has an `input_boolean.<prefix>_view_boomy` switch, on by default, and
  an `input_select` option.

### 4. Pocket

A **Boomy notes** chip among the media-screen view chips (SPEC-068), as for Rhythm. The Pocket
DESIGN.md gets its entry.

## Devices

- Required: at least one audio-sensor board that sends type 2. Today only the IM73D122 (PDM) board
  does; ES8311 boards send none.
- Tested: one PDM board in the trial home. Assumed: any placement. A board in a room corner hears
  the modes strongest, which is fine for this view.

## Integrations

- None new. It runs in the existing live-sound analysis service, with numpy already installed.
- The service's systemd unit gains `StateDirectory=live-sound-analysis`. Install it again with
  `sudo ANALYSIS=1 ./install.sh`; a human does this on the screen host.

## Inputs

None new. The board follows SPEC-085's `rhythm_board` if it is set, otherwise the loudest PDM
board. The thresholds are module constants, not inputs, until a second home needs other values.

## Provides

- `sensor.live_sound_boomy_notes`: **additive-only**. Its attributes may gain keys.
- `/analysis` key `boomy`: **additive-only**.
- The media-screen view id `boomy`, `input_boolean.<prefix>_view_boomy` and the `input_select`
  option: **stable**.
- **Consumes:** type 2 and type 3 frames from the relay, and SPEC-085's music rule.

## Artifacts and ownership

All of these are **managed**:

- `live-sound`: `host/live_analysis/boomy.py`, the type 2 parser in `feed.py`, the systemd unit
  change, and the rest sensor in `templates/package.yaml.j2`;
- `media-screen`: `cards/lib/boomy.js` (the wheel's and the grid's arithmetic, no DOM), the view
  in `media-screen-views.js`, and en/de/pl strings;
- `pocket`: the chip.

The state file on the screen host belongs to the service, not to Domosenso.

## Compatibility

- Purely additive. A home without a PDM board gets the view's "No bass board" empty state, and the
  view is never rotated in.
- `live-sound/UPGRADE.md`: install the host service again, for the StateDirectory.
- `media-screen/UPGRADE.md`: the new view and its switch.

## Notices

None. The view reports in place and nothing needs a person's attention.

## Tests

- **pytest for `boomy.py`:**
  - semitone binning against known bins;
  - the levelling;
  - a synthetic room with a +6 dB mode at 49 Hz under 30 random "tracks" (random bass lines and
    keys) is ranked G1;
  - the same tracks without the mode rank nothing over 3 dB;
  - one album in one key on one evening does not make the week boom;
  - the state file round-trips, and an unreadable file starts empty;
  - a replay of a recorded evening is checked as a fixture.
- **node tests for `lib/boomy.js` and the view:**
  - fixed slots across every state, and each empty state's reason;
  - the wheel's spoke angles and the octave ticks;
  - the 7×3 grid from the sensor's attributes.
- `catalog_check`, `ha-check` for the sensor, then the trial home's screen.

## Out of scope

- Correcting the room (EQ suggestions). That comes later, from this ranking.
- Plan-based mode matching. The NUC has no room model; matching a booming note to Room modes'
  computed modes stays in the browser, in a later amendment.
- Treble or midrange colouration.
- Any web lookup of tracks.

## Open questions

1. The thresholds (3 dB, 20 minutes, 5 tracks, 3 days) are inference. Check them on a recorded
   week before the view goes into rotation.
2. Whether levelling against ±5 semitones hides a broad bass hump of an octave or more. Such a hump
   is a speaker or placement trait, not a mode, so hiding it may be right; to be decided after the
   recordings.
3. Whether the week should be per board, which matters for multi-board homes, or one summary over
   all PDM boards. The draft goes per board, and the view shows one.
4. The view's sketch, left grid and right wheel, comes before code, as with Rhythm's palette.

## Implementation notes (2026-12-14)

Where the build differs from the text above, and why:

- **Enough music:** an evening (or a day) counts with 20 minutes from 5 stretches of music, **or 60
  minutes in fewer stretches**. The music rule ends a stretch only after 5 s under the background, and
  gapless albums play an hour as one stretch; without the second clause such an evening would never
  count. A stretch counts as a track from 30 s.
- **Per note: the mean power per bin**, not the sum. A low semitone holds one or two 1.465 Hz bins, a
  high one a dozen; summing made the wider notes boom whatever the room did.
- **The sensor** reads `/analysis` on the existing resource every 10 s (one `rest` resource for the
  three sensors), not every 60 s.
- **Attributes** add `evening.levels` and `week.levels` (every note's levelled dB, A0 first), which the
  wheel draws; `week.levels` is the median over the days counted so far.
- **media-screen** gains the input `boomy_sensor` (as Mood has `energy_sensor`): the view exists only
  when it names the sensor. The knob's contract icon for the view is `mdi:speaker` (the knob draws a
  fixed icon set).
- **Not built yet:** the ringing of booming notes from type 3 (§1, optional). It needs the decays
  matched to notes; a later amendment.

## Amendment 1 (2026-12-14): the boomy note live

The owner, on the screen: "dudniąca nuta chciałbym, żeby była na żywo, a nie przedział historyczny".
The view's leading note is now the note booming **now**: the card computes the module's rule (mean power
per bin per semitone, levelled against ±5 semitones, 3 dB and a local peak) on the live feed's type-2
frames of the board the sensor names, averaged over 3 s, with the music rule (the bass's middle 10 dB
over the quietest seen) and a 1 dB margin before another note takes over. The bar is how far that note
stands out (full at 12 dB). The evening's and the week's ranking stay as the background: the line under
the bar, the grid and the wheel's outline. The view is filled while live bass with music arrives; the
sensor's history alone makes it available, with its reason. The module, the sensor and the NUC are
unchanged.

## Amendment 2 (2026-12-14): the history is the track

The owner: "historia powinna się ograniczać do utworu". The view's background is the playing track, not
the evening or the week: the line under the bar names the notes that boom in the track's average (each
frame's levelled notes while there is music, averaged), the wheel's outline is that average, and the
grid is the track's top three notes over its sixteenths (by the player's position and duration), each
cell as strong as the note stood out there. A new track (title, artist) starts it over. The view is
available only with live bass while something plays. live-sound's evening and week ranking (the
sensor) stays as it is, for Home Assistant and a later view; the card reads only its `board`.

## Amendment 3 (2026-12-14): steady on the screen

Seen on the screen with music, after Amendments 1-2, and asked by the owner:

- **No flicker** ("it blinks on and off all the time"). A note starts booming at 3 dB over its
  neighbours as a local peak, and stops only under 2 dB. Music, a booming note and the leader each hold
  3 s after they lapse, and a new leader must stand 1 dB higher than the one shown. On the wheel a
  note's orange fades in and out over 0.4 s.
- **Three at most.** A tonal bass lit a dozen notes, and their names crowded the wheel. Only the three
  strongest booming notes are orange and named; the others stay grey spokes.
- **Labels** stand just past their spoke's end. The spokes stop 58 px short of the ring, so a name stays
  inside it.
- **The track's grid** shows every part: unplayed parts are drawn faintly, so the track's length reads.
- **The quiet floor is kept.** A page loaded while music played took the music for the room's quiet and
  said "Listening for the bass". The card now keeps each board's floor in the browser's storage, keyed by
  the board's MAC, stored at most every 10 s. On a load the stored floor is raised by the time since (3 dB
  an hour, as it rises live). Without storage, or with a broken store, the floor is learnt per page as
  before.

Not changed: live-sound's evening and week ranking (the sensor). The card reads only its `board`; the
ranking is for Home Assistant and a later view.
- **The bar's scale is 24 dB** (the owner, 2026-12-14). A tonal bass stood 20-27 dB over its
  neighbours, so at 12 dB the bar sat full. The track grid's cells use the same scale.

## Amendment 4 (2026-12-15): the note wheel, Rhythm's frame

The owner asked to improve the view and chose **B** of two sketches (A: Rhythm's frame with the
spoke wheel kept). Why it changed:
- the 39 semitones on one turn put a note and its octave (E1, E2) in different places, so a room
  mode's family did not read;
- most spokes were a small knot in the middle;
- the confidence bar and the track's progress were two orange bars;
- the line naming the track's notes repeated the grid's rows;
- the track line sat at the foot, while Rhythm (SPEC-085 A2) and Spectrum have it on top.

![A4: Boomy notes](SPEC-088-assets/a4-note-wheel.png)

- **The note wheel** (560 px at x 1200):
  - the twelve notes around, C at the top and clockwise, named in the language's spelling;
  - the octaves 0–3 as rings, the lowest inside, so a note and its octaves share one wedge;
  - each cell is a note A0–B3 and is as bright as the note stands over its neighbours now
    (0–12 dB, eased as before);
  - the booming notes (the three strongest, Amendment 3) fade into the orange, named inside
    their cell;
  - a note that the track's average holds at least `BOOM_DB` (3 dB) over its neighbours is
    outlined.
- **Left, in Rhythm's frame:**
  - the track on top: title at 64 px over the artist at 44 px;
  - the note now with its dB;
  - the track's grid, wider: 880 × 140 at y 430 (rounded cells, the part now outlined in the
    ink);
  - the progress: a neutral bar 880 px wide at y 600, with its times.
- **Removed:**
  - the bar of how far the note stands out (the dB says it);
  - the line naming the track's notes (the grid's rows name them; it stays in the DOM, hidden);
  - SPEC-092's footer: `track_footer: false` no longer changes Boomy notes.
- **Tests:**
  - the wheel draws every note;
  - the track line and the progress are filled;
  - the layout's CSS;
  - no footer.
