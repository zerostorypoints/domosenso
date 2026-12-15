# SPEC-092: Track landscape: the playing track as a picture of how it sounded in the room

- **Status:** draft 2026-12-15, revision 2 (the owner's notes the same day)
- **Source:**
  - 2026-12-14: the owner picked "track landscape / evening fingerprint" from the room music proposal
    (ideas M2–M4, "Pejzaż utworu", "Odcisk wieczoru").
  - 2026-12-15, on draft 1: "uważać na zmianę głośności w trakcie utworu"; "brakuje tonacji /
    harmonii / rytmu; tonacja / harmonia mogłyby rzutować na paletę kolorów"; "pasek postępu utworu
    na dole; tytuł i artysta są mało widoczne, to samo w innych widokach, jak Spectrum".
  - It builds on:
    - SPEC-084: live-sound type 1 and 2;
    - SPEC-085: the analysis service, tempo, the music gate;
    - SPEC-086: the Evening view and mood colours;
    - SPEC-088: Boomy's 39 bass notes from type 2;
    - SPEC-089: the Spectrum view.

## Goal

The media screen gets a calm view, **Track landscape**. While a track plays, its right side fills
from left to right, as long as the track:

- x is the track's time;
- y is the third octaves, bass at the bottom;
- brightness is how loud that band was in the room, against the track's own loudest.

The present moment is the right edge. When the track ends, the picture is finished: a
**fingerprint** of how this track sounded in this room.

**The colours come from the track's key.** The key is estimated from the bass notes. Its place on the
circle of fifths gives the hue, and major or minor gives the light. A track in D minor and one in
A major look different at a glance, and related keys look related. A key change during the track
shows as a change of colour from that moment.

The left side gives the track's facts:

- **range**, the big number: how far the room's loudness moved with the music, with the volume
  knob's changes taken out (§2);
- **balance**: bass, middle and treble;
- **key and tempo**: "D minor · 118 BPM".

A **track footer**, shared by the music views (§6), shows the title and artist, readable from the
sofa, and a progress bar across the bottom.

Part B puts the finished fingerprints into the existing **Evening** view, one small picture per
track, like record spines side by side.

Placement test:
1. Home Assistant has nothing like it.
2. Every home with one live-sound board and a media player would use it: an addition to
   `live-sound` (the analysis) and `media-screen` (the view).
3. Nothing in it is specific to one home.

**One microphone:** yes, this is the main case. It uses the board the tempo module already picks
(SPEC-085 §4).

## Architecture

```mermaid
flowchart LR
  B[live-sound board<br/>type 1: 31 bands, 23/s<br/>type 2: bass bins] --> R[relay :8124]
  R --> A[analysis :8125<br/>landscape.py, key.py]
  P[media_player<br/>volume_level] -- "volume change<br/>(media-screen automation)" --> A
  A -- "/analysis: landscape" --> S[sensor.live_sound_landscape<br/>REST, every 5 s]
  P2[media_player<br/>title, artist, position, duration] --> V
  S --> V[media-screen<br/>Track landscape + track footer]
  S -- "track ends: fingerprint" --> E[sensor.&lt;prefix&gt;_evening<br/>Part B]
  E --> EV[Evening view]
```

The analysis keeps the picture: the screen may be on another view, reload or be off, and the picture
must still be whole. The analysis does not know where a track starts. Home Assistant does, so the
view cuts the analysis's columns at the track's start (`media_position_updated_at − media_position`).

## 1. The analysis: columns

`landscape.py` reads the board the tempo module chose, gated by the music gate (SPEC-085 §4): a pause
writes no column.

- **A column every 2 s.** Each column holds:
  - the 31 bands' mean power in dB (dBFS as the board sends it; the picture is relative, so no
    calibration is needed);
  - the 3 s loudness (the energy module's K-weighted sum);
  - the music gate's share of the 2 s;
  - the tempo (BPM, or null when not locked);
  - the **bass chroma** (§3);
  - the **volume offset** in force (§2).
- **Memory:** the last 15 minutes (450 columns) in a ring with each column's wall time. A longer
  track shows its last 15 minutes.
- **Encoding for the sensor**, to stay under the recorder's 16 KB attribute limit and keep the
  websocket light:
  - columns are merged to 4 s and bands to 24: below 40 Hz in pairs, 12.5–20 kHz into one;
  - cells are one base64 string, u8 in 0.5 dB steps from −90 dBFS, with the volume offset already
    taken out;
  - the 15 minutes are about 7.2 KB, plus about 1 KB for the per-column key, tempo and loudness.
  - The full resolution stays on the analysis for Part B.
- `results()` gains `landscape`:

  ```
  landscape: {board, column_s: 4, bands_hz: [24], until: ISO, columns: n, cells: base64,
              loudness: [n dB|null], music: [n 0–1], bpm: [n|null],
              key: [n {tonic: 0–11, mode: "major"|"minor", confidence: 0–1}|null],
              volume_steps: [{at: ISO, db}]}
  ```

  `until` is the wall time of the last column's end; column i ends at `until − (n−1−i)·4 s`.

## 2. Volume changes during a track

When someone turns the volume during a track, the room gets louder by a step that is not in the
music. Uncorrected, the range would count the knob, and the picture would brighten from that moment.

- **Hearing the knob:** media-screen's package (it knows the player) has an automation. On a change
  of the player's `volume_level`, it calls `rest_command.live_sound_landscape_volume`, which
  live-sound's package provides, with the new level.
- **Measuring the step:** players map `volume_level` to dB in their own ways, so the analysis does not
  trust a mapping. It measures the step: the median over the 24 bands of (level in the 3 s after the
  change) − (level in the 3 s before).
  - Several changes within 3 s merge into one.
  - Inference: a short window keeps the music's own change small next to a knob step; tested on
    recordings, see Tests.
- **Taking it out:** every later column is stored with the summed offset subtracted, so the picture
  and the range read as if the volume had stayed.
- The **loudness ribbon** under the picture keeps the room's real loudness and marks each step with
  a small tick, because "the room got louder here" is true and worth seeing.
- **Without the player** (no media_player in media-screen, or a player that reports no volume),
  nothing is subtracted, and the range says "volume not followed" in its small slot.

**The range:** the spread of the corrected 3 s loudness over the track's music columns, from the
10th to the 95th percentile (LRA-like), in whole dB. It is empty until 60 s of music.

## 3. Key and harmony from the bass

The boards send no pitch above 300 Hz today: type 1 is third octaves, and type 2 holds the bass bins
that Boomy (SPEC-088) turns into 39 semitones A0–B3. That is enough for a first harmony: the **bass
line's pitch classes**.

- **Bass chroma:** per column, the energy of each of the 39 notes, folded into 12 pitch classes and
  normalised. Notes the room makes boom (Boomy's long-term "booms" list) are weighted down by their
  excess, so the room's own mode does not vote for a key.
- **Key:**
  - The track's chroma so far is correlated with the 24 major and minor key profiles
    (Krumhansl–Kessler, with a bass-weighted variant; inference: the tonic and fifth dominate a
    bass line).
  - **Confidence** is the margin between the best and the second-best key that is not its relative
    (relative major/minor share notes, so that pair is reported as the better of the two).
  - Under 0.15, or with under 30 s of music, the key is unclear (inference, tuned on this home's
    recordings).
  - A **local key** per 30 s window shows modulations: a local key that holds for 30 s with
    confidence becomes the colour from where it began.
- **Honesty:**
  - Bass-only key finding is weaker than full chroma, and fails on music without a tonal bass
    (drums, ambient, a solo voice).
  - The view says "key unclear" then, and colours neutrally.
  - Inference, to be measured: right on most tonal pop and rock with a clear bass.
- **Later, without a spec change:** full chroma (12 bytes added to type 1, after the boards' CPU
  fix, coordinated with the viz-latency work) feeds the same estimator through the same per-column
  chroma, and the confidence will rise.

## 4. The palette from the key

- **Hue:** the circle of fifths around the colour wheel, C at the accent's hue (orange) and each
  fifth 30° on (G, D, A, …). Neighbouring keys get neighbouring hues, and a key and its relative
  minor get the same hue.
- **Major vs minor:** major is lighter and more saturated; minor is deeper and less saturated
  (inference: the usual bright/dark reading; tested on the screen with the owner).
- **The cells:**
  - one hue per moment (the local key at that column), its lightness from the cell's level;
  - bass, middle and treble are told apart by a small lightness step and by the y axis, not by
    hue.
- **Unclear key:** a warm neutral grey ramp, so a picture never claims a key it does not know.
- **The same colours elsewhere:** the key colour is exposed as `key_colour` in the view's data, for
  Part B and for later views (idea "the room plays the track"). Mood colours (SPEC-086) stay what
  they are; nothing replaces them now.

## 5. The view: Track landscape

Same slots as every media-screen view: info on the left, picture on the right, nothing moves.

**Right: the picture.**
- The track's columns are those with an end time after the track's start.
- With a known `media_duration`, the x axis is the whole track: the picture fills from the left
  and the rest stays empty, with a faint mark at each minute. Without a duration (radio, a stream),
  the last 6 minutes scroll from the right.
- **Brightness:** the band's corrected level against the track's 95th-percentile cell, over 30 dB.
  It uses one scale for the whole track, so a quiet intro stays dark next to a loud chorus.
- **The present column** is a thin light line.
- **Pauses:** a column where the music gate was closed for most of the 4 s is a gap, not black.
- **Above the picture, a key strip:** a 6 px band in the local key's colour, with the key's name
  where it changes ("D minor" … "F major").
- **Under the picture, the loudness ribbon** (§2), on the same x axis.

**Left: three fixed slots.**
1. **The big number:** the range in dB, e.g. "9 dB"; "range" in the small slot (or "volume not
   followed").
2. **Balance:** a bar split into bass, middle and treble, in three lightness steps of the key's
   colour, and under it "bass 38 % · middle 51 % · treble 11 %".
3. **Key and tempo:** "D minor · 118 BPM". When unclear: "key unclear · 118 BPM", and "—" for the
   tempo when it is not locked.

**The bottom:** the track footer (§6).

**Empty states** (SPEC-067: they give the reason, and the view never switches away):
- "Nothing playing";
- "Too quiet to draw" (the music gate closed);
- "No live-sound board" (the sensor is missing or unavailable);
- "The track started before the analysis did" (no column after the start, while playing for
  > 10 s).

**Rotation:** the view takes part while a track plays and has 30 s of columns. Settings get a switch
(`input_boolean.<prefix>_view_track_landscape`).

## 6. The track footer on the music views

The owner: title and artist are hard to see, and a progress bar is missing, here and in Spectrum.

- **Where:** the views about the playing music: Track landscape, Spectrum, Rhythm, Boomy, Mood,
  Sound and Lyrics. Sound and Lyrics replace their present caption with it. Now playing keeps its
  own layout. The room and statistics views (Room curve, Sound map, Evening, Listening, Genres,
  Vinyl, Room) have none: they are not about one track.
- **What:**
  - **title** in the primary ink, about 48 px (today's caption is 40 px in the third ink), then
    **artist** in the secondary ink, on one line, cut with "…";
  - under it, the **progress bar**: full width between the side margins, 6 px, the played part
    in the accent (in Track landscape, the key's colour), with the times at both ends in small
    text ("2:31", "4:05");
  - without a duration: no bar, only the elapsed time.
- **The slot is fixed:** the footer's height is reserved on these views whether a track plays or not,
  so the picture never jumps when a track starts. Each view's picture is laid out above it: the
  views get about 90 px less height (at 720 px; scaled as every size is).
- **The time moves smoothly:** the position is extrapolated from `media_position_updated_at` each
  second, as Now playing does today.
- **Empty:** nothing playing leaves the slot empty. The view's own empty state still says why.

## 7. Part B: fingerprints in the Evening view

- When a track ends (the title changes, or a pause > 2 min), the media-screen's evening automation
  (SPEC-086), which already writes a row per track, copies a **fingerprint** from
  `sensor.live_sound_landscape` into the track's row:
  - 16 columns × 8 bands, u8, 128 bytes, 172 base64 characters;
  - plus the track's key (tonic, mode, confidence).
  - 40 tracks fit in about 8 KB.
- The Evening view draws each track's band with its fingerprint inside. The fingerprint is in the
  track's **key colour** when the key is clear, otherwise in its mood colour (SPEC-086). Nothing else
  in the view moves.
- A track without a fingerprint (under 30 s of music, or played before this feature) keeps its
  plain colour band.

## Inputs

- `live-sound`: none new (needs `analysis`, as SPEC-085).
- `media-screen`:
  - `landscape_sensor` (entity id, default empty, which turns the view off), e.g.
    `sensor.live_sound_landscape`;
  - `track_footer` (bool, default true): the footer of §6 on the music views.
- The volume automation uses the existing `media_player` input.

## Provides

| entity / surface | stability |
|---|---|
| `sensor.live_sound_landscape` (state = columns, attributes as §1) | additive-only |
| `rest_command.live_sound_landscape_volume` (data: `level`) | stable |
| `/analysis` key `landscape`; `GET /landscape/volume?level=` | additive-only |
| `input_boolean.<prefix>_view_track_landscape` | stable |
| the evening sensor's per-track `fingerprint` and `key` (Part B) | additive-only |

**Consumes:**
- the media player's `media_title`, `media_artist`, `media_position`,
  `media_position_updated_at`, `media_duration` and `volume_level`;
- `sensor.<prefix>_evening` (SPEC-086);
- Boomy's booming notes, inside the analysis.

## Artifacts and ownership

All of these are managed:
- `live-sound`: `host/live_analysis/landscape.py`, `key.py`, `service.py`, the package template
  (sensor, rest_command);
- `media-screen`:
  - `cards/lib/landscape.js`, `cards/lib/key-colour.js`, `cards/lib/footer.js`;
  - the view, the deck, rotation;
  - the settings template, translations;
  - the volume and evening automations.

## Compatibility

- **Additive:** a home without `landscape_sensor` gets no new view.
- **The footer changes the music views' layout for every home:** pictures get about 90 px less
  height. `track_footer: false` keeps today's layout for one minor version, and the `UPGRADE.md`
  entry says so. Sound and Lyrics lose their old caption.
- The screen host's analysis has to be reinstalled (`sudo ANALYSIS=1 ./install.sh`); until then the
  view says "No live-sound board".

## Notices

None: this change tells people nothing.

## Tests

- **pytest:**
  - `landscape.py` on synthetic type-1 frames: column timing, gaps, the 15-minute ring, the
    encoding (round trip, under 16 KB with 225 columns), band merging;
  - **volume steps:** a synthetic track with a +6 dB step in the middle gives a step of 6 ± 0.5 dB
    and the same range as without it; a real crescendo with no volume event is not touched; merged
    changes;
  - **key.py:**
    - synthetic bass lines in all 24 keys are found;
    - a booming note does not move the key;
    - drums only are unclear;
    - a modulation after 60 s shows in the local keys;
  - the service's `landscape` key and `/landscape/volume`; the package render.
- **node:**
  - `lib/landscape.js`: cutting at the track start, the x axis with and without a duration,
    brightness, range, balance;
  - `key-colour.js`: hues around the circle of fifths, relative keys share a hue, major lighter
    than minor, unclear is grey;
  - `footer.js`: the time and bar, no duration, long titles cut;
  - the view's slots and empty states;
  - the footer on each music view, and that no picture moves when a track starts;
  - rotation;
  - Part B's fingerprint and the Evening view drawing it.
- **On this home's screen:**
  - whole tracks of known keys (the owner names a few), with the key the view shows written
    down: the first real accuracy figure;
  - a volume change mid-track;
  - Polish screenshots of the view mid-track, at a key change, at the end, the footer on Spectrum
    and Rhythm, and the Evening view with fingerprints.
- `catalog_check`. The demo cannot show media-screen views; the pull request says so.

## Out of scope

- Section boundaries (verse/chorus) from a self-similarity matrix: later, if the picture asks for
  it.
- Chords: the bass alone gives roots at best; this waits for full chroma.
- The boards' full chroma in type 1: firmware, after the CPU fix and with the viz-latency work. §3
  is built so it plugs in.
- Re-colouring the other views by key (idea "the room plays the track"): it can use `key_colour`
  later.
- An export or poster of the evening; any lookup of the track outside the home.

## Open questions

- **Columns of 4 s:** a 4-minute track is 60 columns across about 600 px, 10 px each. Inference: the
  eye reads structure, not beats. 2 s columns stay on the analysis if it should be finer.
- **The key's accuracy from the bass alone** is unknown until measured on this home's music. If it is
  poor, the view shows "key unclear" often and colours grey; the threshold is the lever.
- **The step measurement** confuses a knob turn that coincides with a big change in the music
  (inference: rare, and a wrong step is at most a few dB of range).
