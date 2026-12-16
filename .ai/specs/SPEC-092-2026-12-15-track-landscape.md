# SPEC-092: Track landscape: the playing track as a picture of how it sounded in the room

- **Status:** approved 2026-12-15, revision 3 (the owner: "uwzględnij te uwagi i jedziemy z tematem")
- **Source:**
  - 2026-12-14: the owner picked "track landscape / evening fingerprint" from the room music proposal
    (ideas M2–M4, "Pejzaż utworu", "Odcisk wieczoru").
  - 2026-12-15, on draft 1: "uważać na zmianę głośności w trakcie utworu"; "brakuje tonacji /
    harmonii / rytmu; tonacja / harmonia mogłyby rzutować na paletę kolorów"; "pasek postępu utworu
    na dole; tytuł i artysta są mało widoczne, to samo w innych widokach, jak Spectrum".
  - 2026-12-15, on revision 2: a key from the bass alone is risky; "do tego feature'a potrzebujemy
    pełnej harmonii na płytkach". So the boards compute the harmony (§3a), and this feature waits
    for it.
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

**The colours come from the track's key.** The boards measure the harmony across the whole range
(§3a); the analysis finds the key and the chords from it. The key's place on the circle of fifths gives the hue, and major or minor gives the light. A track in D minor and one in
A major look different at a glance, and related keys look related. A key change during the track
shows as a change of colour from that moment.

The left side gives the track's facts:

- **range**, the big number: how far the room's loudness moved with the music, with the volume
  knob's changes taken out (§2);
- **balance**: bass, middle and treble;
- **key, chord and tempo**: "D minor · Gm · 118 BPM".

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
  B[live-sound board<br/>type 1: 31 bands + 12 chroma, 23/s<br/>type 2: bass bins] --> R[relay :8124]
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
  - the **chroma** (§3: 12 pitch classes, the board's and the bass's combined);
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
              chord: [n {root: 0–11, quality: "maj"|"min"}|null], harmony: "ok"|"no_chroma",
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

## 3. Harmony: chroma from the boards, key and chords in the analysis

**Why the boards have to change.** The boards already run a 4096-point FFT at 48 kHz every 43 ms,
with 11.7 Hz bins up to 24 kHz. They send only:
- type 1: 31 third-octave bands, whose energies carry no pitch;
- type 2: fine complex bins up to 300 Hz (1.46 Hz apart), which Boomy and the room curve need.

Sending every FFT bin would be about 2 000 values per frame per board, far too much. The pitch
classes summed on the board are 12 bytes. Until now this waited for the boards' CPU fix; that fix is
in (feature/live-sound 0776e964: the PDM boards at about 61 % of a core).

### 3a. Firmware: 12 chroma bytes at the end of type 1

- **On every type-1 frame,** from the FFT the frame already computes:
  - the magnitude of each bin from 200 Hz to 5 kHz (about 410 bins) is added into its pitch class,
    A4 = 440 Hz;
  - a bin's weight is triangular in its distance from the nearest semitone centre: full at 0 cents,
    none at ±50 cents;
  - bins under 400 Hz are about a semitone wide, so they leak into their neighbour. Weighting them
    half is inference, tuned on test tones;
  - the bin → (class, weight) table is built once at boot, like the band map.
- **Encoding:** 12 bytes after the onsets. Each is the class's share of the 12-class sum, 0–254
  (round(share × 254 × 4), clamped: shares above 0.25 saturate). 255 means no value (silence, a sum
  under −80 dBFS). Type 1 grows from 66 to 78 bytes. The version stays 1.
  - A decoder that reads `body[31:47]` keeps working.
  - A frame of 66 bytes means "an older board: no chroma".
- **Cost:** about 410 multiply-adds and 410 table reads per 43 ms. Inference: under 1 % of a core
  next to the FFT; measured on the board with the existing load sensor.
- **ESP-NOW:** 78 bytes is well inside the 250-byte payload.
- **Coordination:**
  - the firmware branch is feature/live-sound, shared with the viz-latency work;
  - the change is a separate commit on top of it, agreed with that session before the build, so
    the Wi-Fi dropout debugging on the same boards is not mixed up with it;
  - flashing is per board and needs the owner's go-ahead. The four PDM boards go over the air.
    The Atom (the music strip board) is asked for separately and is not needed: harmony uses the
    tempo module's board.

### 3b. The analysis: key and chords

- **Combined chroma per frame:**
  - the board's 12 classes cover 200 Hz–5 kHz;
  - under 250 Hz, the type-2 bass bins (Boomy's 39 notes, A0–B3, sharp at 1.46 Hz) are folded
    into 12 classes and added with a weight of 0.5 (inference: the bass helps tell a chord's root
    from its inversion, but must not drown the harmony above it);
  - notes the room makes boom (Boomy's "booms") are weighted down by their excess, so the room's
    mode does not vote;
  - without type 2 (a board that sends none), the board's chroma alone.
- **Chords**, per beat when the tempo is locked, otherwise per 0.5 s:
  - the chroma of that beat is correlated with 24 triad templates (12 major, 12 minor) and "no
    chord";
  - the result is smoothed with a short HMM (Viterbi over the last 8 beats, a penalty for changing),
    the usual method in MIREX-style chord finders;
  - the 24 major/minor triads only. Sevenths and others are out of scope.
- **Key:**
  - the track's chroma so far is correlated with the 24 Krumhansl–Kessler profiles;
  - confidence is the margin between the best and the second-best key that is not its relative;
  - under 0.15, or under 30 s of music, the key is unclear (inference, tuned on this home's music);
  - a **local key** per 30 s window shows modulations: one that holds for 30 s with confidence
    becomes the colour from where it began.
- **Per column (2 s):** the chroma's mean, the local key and the chord that held longest.
- **Old boards:** without chroma (a 66-byte type 1), there is no key and no chord. The view says
  "harmony needs the board's firmware update" in the key slot and colours neutrally.

## 4. The palette from the key

- **Hue:** the circle of fifths around the colour wheel, C at the accent's hue (orange) and each
  fifth 30° on (G, D, A, …). Neighbouring keys get neighbouring hues, and a key and its relative
  minor get the same hue.
- **Major vs minor:** major is lighter and more saturated; minor is deeper and less saturated
  (inference: the usual bright/dark reading; tested on the screen with the owner).
- **The cells:**
  - one hue per moment (the local key at that column), its lightness from the cell's level;
  - **bass, middle and treble must read apart at a glance** (the owner, 2026-12-15). Each key
    gives a family of three colours, not one:
    - bass is the key's hue turned 30° one way, deeper and more saturated;
    - middle is the key's hue;
    - treble is turned 30° the other way, lighter and paler, towards white;
    - each group's lightness ramp (by level) stays inside its own band of lightness, so a loud
      bass cell never looks like a quiet treble one;
    - a 2 px dark gap separates the three groups on the y axis;
    - a test checks that the three colours stay apart (CIEDE2000 ≥ 15 between groups at the same
      level) for all 24 keys, and the screenshots show it for a minor and a major key;
  - the balance bar on the left uses the same three colours.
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
  where it changes ("D minor" … "G major").
- **Under it, a chord strip:** one 4 px segment per column, in the colour of the chord's root on the
  same wheel, major lighter and minor deeper. The harmonic rhythm is visible without letters.
- **Under the picture, the loudness ribbon** (§2), on the same x axis.

**Left: three fixed slots.**
1. **The big number:** the range in dB, e.g. "9 dB"; "range" in the small slot (or "volume not
   followed").
2. **Balance:** a bar split into bass, middle and treble, in three lightness steps of the key's
   colour, and under it "bass 38 % · middle 51 % · treble 11 %".
3. **Key, chord and tempo:** "D minor · Gm · 118 BPM". The chord is the one sounding now. When
   unclear: "key unclear"; "—" for a chord or for the tempo when not locked. Without chroma, "harmony
   needs a firmware update".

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

The owner: title and artist are hard to see, and a progress bar is missing. Amendment 2026-12-15
(the owner, in the frequency-view session): "pasek postępu na całą długość będzie się pokrywał z
postępem albo na spektrogramie albo wykresie głośności od czasu". A view whose picture already runs
along the track's time shows the progress itself; a second bar would repeat it.

- **Where:**
  - **With the bar:** Rhythm, Boomy, Mood, Sound and Lyrics, whose pictures are of the moment.
    Sound and Lyrics replace their present caption with it.
  - **Title and artist only, no bar:** Track landscape. Its picture's x axis is the track; the
    present line is the progress, and the times stand at the picture's ends ("2:31", "4:05").
  - **Spectrum:** its own layout (frequency-view session, the owner's pick): title and artist at
    the top left, and its loudness-over-track curve is the progress. It reuses `footer.js`'s
    title/artist part and time formatting, not the bar.
  - Now playing keeps its own layout. The room and statistics views (Room curve, Sound map,
    Evening, Listening, Genres, Vinyl, Room) have none: they are not about one track.
- **What:**
  - **title** in the primary ink, about 48 px (today's caption is 40 px in the third ink), then
    **artist** in the secondary ink, on one line, cut with "…";
  - where there is a bar: under the title, full width between the side margins, 6 px, the played
    part in the accent, the times at both ends in small text; without a duration, only the
    elapsed time.
- `footer.js` exports both parts (`trackLine`, `progressBar`) so a view can place them itself.
- **The slot is fixed:** the footer's height is reserved on these views whether a track plays or
  not, so nothing jumps when a track starts (about 90 px with the bar, about 60 px without).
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
- `audio-sensor`: the board firmware's `audio_spectrum` (the chroma map, the type-1 encoder),
  released with the component;
- `live-sound`:
  - `host/live_analysis/landscape.py`, `harmony.py` (chroma, chords, key), `feed.py`,
    `service.py`;
  - the package template (sensor, rest_command);
- `media-screen`:
  - `cards/lib/landscape.js`, `cards/lib/key-colour.js`, `cards/lib/footer.js`;
  - the view, the deck, rotation;
  - the settings template, translations;
  - the volume and evening automations.

## Compatibility

- **Additive:** a home without `landscape_sensor` gets no new view.
- **The footer changes the music views' layout for every home:** pictures get about 60–90 px less
  height. `track_footer: false` keeps today's layout for one minor version, and the `UPGRADE.md`
  entry says so. Sound and Lyrics lose their old caption.
- **Firmware:** type 1 grows to 78 bytes. The relay and the analysis accept both lengths. A board
  that is not updated gives no harmony and nothing breaks. `UPGRADE.md` in `audio-sensor` says to
  update the boards.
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
  - **harmony.py:**
    - synthetic chroma from triads and scales in all 24 keys;
    - chords at 120 BPM found per beat;
    - a booming bass note does not move the key;
    - drums only are unclear;
    - a modulation after 60 s shows in the local keys;
    - frames of 66 bytes give `no_chroma`;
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
- **Firmware (host test, as the encoder's existing ones):**
  - the chroma of test tones lands in the right class: A4, C5, a C major triad, a 392 Hz G4 with
    leakage under 30 % (Amendment: under 200 Hz a bin is a semitone wide, so a 196 Hz G3 cannot be
    placed from the board's FFT; the board's chroma sees notes under 200 Hz only through their
    harmonics, and the type-2 bass in §3b covers them);
  - the 78-byte encoding and the 255 "no value";
  - `esphome config` and `compile` for the PDM board;
  - on one board, the load sensor before and after.
- **On this home's screen:**
  - whole tracks of known keys and chords (the owner names a few), with the key and chords the view
    shows written down: the first real accuracy figure;
  - a volume change mid-track;
  - Polish screenshots of the view mid-track, at a key change, at the end, the footer on Spectrum
    and Rhythm, and the Evening view with fingerprints.
- `catalog_check`. The demo cannot show media-screen views; the pull request says so.

## Out of scope

- Section boundaries (verse/chorus) from a self-similarity matrix: later, if the picture asks for
  it.
- Chords beyond major and minor triads (sevenths, suspended, extended).
- Chroma on the Atom: not needed (harmony uses the tempo module's board); possible later.
- Re-colouring the other views by key (idea "the room plays the track"): it can use `key_colour`
  later.
- An export or poster of the evening; any lookup of the track outside the home.

## Open questions

- **Columns of 4 s:** a 4-minute track is 60 columns across about 600 px, 10 px each. Inference: the
  eye reads structure, not beats. 2 s columns stay on the analysis if it should be finer.
- **The accuracy** of key and chords from a microphone in a room (not a clean recording) is unknown
  until measured on this home's music. Published chroma chord finders reach about 70–80 % on clean
  audio (inference for a room: lower). If the key is unclear often, the view colours grey; the
  threshold is the lever.
- **The step measurement** confuses a knob turn that coincides with a big change in the music
  (inference: rare, and a wrong step is at most a few dB of range).

## Implementation notes: analysis

Written with the analysis half (`components/live-sound/host/live_analysis/landscape.py`,
`harmony.py`, `feed.chroma`, `boomy.excess_db`, the service's `/landscape/volume`, the package).

- **The track's key is computed by the view.** The analysis does not know where a track starts, so
  the sensor carries each 4 s column's combined chroma (`chroma`, below) and the view sums it over the
  track's columns and correlates the sum with the 24 Krumhansl-Kessler profiles
  (`harmony.key_of` is the reference: Pearson correlation; confidence = best minus the best other key
  that is not its relative; clear when ≥ 0.15 **and** the summed chroma is not flat, std/mean ≥ 0.15,
  which keeps drums and noise unclear; `key_of` does not count time: the view calls a key over
  under 30 s of music columns unclear). Profiles, C first:
  major 6.35 2.23 3.48 2.33 4.38 4.09 2.52 5.19 2.39 3.66 2.29 2.88;
  minor 6.33 2.68 3.52 5.38 2.60 3.53 2.54 4.75 3.98 2.69 3.34 3.17.
- **The local key per column** is computed in the analysis: Krumhansl-Kessler over the 30 s centred
  on the column (the newest columns use the last 30 s), needing 8 columns of chroma. A clear key
  starts; a key already sounding stays while it is still the best, clear or not; a run (another key,
  or unclear) shorter than 30 s gives way to the key before it. So a modulation that holds shows from
  where it began, and a 10 s excursion to a neighbouring key does not.
- **The `landscape` object as built** differs from §1 to stay under 16 KB with 225 columns (measured
  15.3 KB at 225 full columns with ten volume steps, compact JSON):
  - `key` and `chord` are integer codes, not objects: tonic or root 0-11 (C = 0), + 12 for minor;
    `key` null = unclear, `chord` null = no chord. Objects would have cost about 16 KB alone. There is
    no per-column confidence: the local key is null when unclear.
  - `chroma` (new): 12 base64 digits per column (`A` = 0 … `/` = 63), each class's share × 126,
    saturating at 0.5; `AAAAAAAAAAAA` for a column without chroma (12 characters per column instead
    of 16 for base64 of 12 bytes). `harmony.chroma_from_chars` is the reference decoder.
  - `loudness` has the volume steps taken out, like the cells; the ribbon's real loudness is
    `loudness[i]` plus the `db` of every step whose `at` is before column i's end.
  - `music` is 0-1 in tenths, `0` and `1` written as integers.
  - `volume_level` (new): the last level reported, null when Home Assistant never reported one, for
    "volume not followed".
  - `age_ms` as the other keys.
- **Bands 31 → 24:** pairs from 20 to 160 Hz (five pairs), one each from 200 Hz to 10 kHz, and
  12.5-20 kHz as one, as mean power. §1's "below 40 Hz in pairs" cannot give 24 bands.
- **4 s columns** are aligned to wall time (multiples of 4 s), so pairs never re-form as time passes;
  `until` is the end of the newest 4 s slot, up to 2 s ahead of the newest 2 s column.
- **Loudness:** the energy module has no K-weighted sum; the landscape computes it from type 1's
  bands with BS.1770's K-weighting approximated at each band's centre (+4 dB shelf above about
  2 kHz, the 38 Hz high-pass), in dBFS. The range (`landscape.loudness_range`: 10th-95th percentile
  over columns with music > 0.5, whole dB, null under 15 columns) is the reference for the view.
- **Volume steps:** the step's `at` is the first change's time; the steps are kept while the ring
  holds columns after them, so a step older than 15 minutes drops out and shifts nothing within any
  track the ring still holds. A step whose sign disagrees with the knob's direction (level up, room
  down) is not taken (inference: the music changed). On synthetic music with each band wandering
  ±2 dB, 20 seeds gave 5.5-6.6 dB for a 6 dB step.
- **Chords:** cosine similarity of the segment's chroma with the 24 triads, "no chord" at a fixed
  0.7 (flat chroma scores 0.5, a clean triad 1.0), change penalty 0.12; the labels of the last 8
  segments are rewritten by each Viterbi pass, older ones are final. A column's chord is the label
  that held longest in it. Inference, to be tuned on recordings.
- **Booming notes:** `BoomyNotes.excess_db(mac)` gives the week's (or ready evening's) excess per
  note; a booming note's power is divided by it before folding. Before Boomy is ready nothing is
  weighted down.
- **Not persisted:** the landscape lives in memory; a restart of the service starts an empty ring.
- **Recorder:** the package excludes `sensor.live_sound_landscape` with its own `recorder: exclude:`;
  Home Assistant's package merge joins lists, as audio-sensor's, media-screen's and ramka's excludes
  already rely on. No instance step.

## Amendment 2026-12-15: the board's chroma map bias

Live, after the boards were flashed, every class read 1/12 ± 20 %, with the same pattern on all four
boards: D high, E to G low. That pattern is the board's map, not the music. The map ends at 5 kHz in
the middle of the top octave, where a semitone holds about 20 bins, so C to D# and A# to B hold more
bins than E to G: for pink noise D weighs 1.2× and E 0.8×.

- A first fix took the frame's mean away from every class. It turned the bias into a steady
  "B minor" whatever played, so it is withdrawn.
- The analysis now divides the board's classes by the map's own weight (`harmony.BOARD_MAP_BIAS`,
  computed from the same bins and weights, for a pink spectrum).
- What is left of the live frames is the music's true contrast, only ±5–10 %. `key_of`'s flatness
  rule then says "unclear", which is honest.
- **Next step, firmware:** sharper chroma at the source, so the music stands out of the broadband
  floor:
  - each semitone takes its strongest bin, not the sum of all its bins;
  - over whole octaves (C3–B7, 131 Hz–3.95 kHz);
  - with log compression, the usual chroma practice.

## Amendment 2026-12-15: chroma v2, whitened on the board

The owner asked for the firmware step above, flashed together with viz-latency's Wi-Fi change.
Before building it, the proposed design was simulated, and the simulation rejected it.

**The simulation** (numpy: the board's 4096-point FFT and Hann window at 48 kHz, C major chords,
scales and an A minor voicing, five harmonics each at 1/h, in pink noise). Clarity is the
classes' std/mean, the same measure as `key_of`'s flatness rule. Noise bias is the max − min of a
map's classes on pink noise alone.

| map | noise bias | clarity at 0 dB SNR | clarity at 10 dB SNR |
|---|---|---|---|
| v1 (today), bias divided out | 0.07 | 0.29–0.48 | 0.48–0.83 |
| strongest bin per semitone, C3–B7 | 0.21 | 0.30–0.46 | 0.45–0.74 |
| the same + log(1 + 100·x/max) (the proposal) | 0.06 | 0.09–0.12 | 0.16–0.24 |
| v1 on bins whitened by their local mean (±12 % of f) | 0.42 (divided out) | 0.41–0.53 | 0.61–1.04 |

- **Log compression flattens:** log(1 + 100·x) lifts a noise floor 30 dB down to a third of the
  loudest note, so contrast drops about 3×. It helps a template matcher that has to see weak
  harmonics; here the problem is the floor, and log compression raises the floor.
- **The strongest bin** alone gains nothing over v1's weighted sum, and the number of bins per
  semitone biases it.
- **Whitening** works: each bin counts only what it stands above the mean of its neighbours. That
  takes out what has no pitch (drums, breath, the room's noise), so contrast rises 2–3× at
  0–10 dB SNR.

**Chroma v2, as built** (`chroma.h`):
- the v1 map unchanged: bins 18–426 (200 Hz–5 kHz), triangular weight in cents, half under 400 Hz;
- each bin's magnitude minus the mean of the bins within ±max(2, round(0.12·k)) of it (about
  ±2 semitones; bins 16–477 are read), clipped at 0;
- the 12 classes are then scaled so that they sum to the unwhitened sum. The "no value" floor
  (about −80 dBFS) still reads the sound's level, and `chroma_bytes`, the 78-byte frame and the
  shared vectors are unchanged.
- Host test, with the firmware's own code: in pink noise at 0 dB, the C major chord's C+E+G share
  rises from 0.294 (v1) to 0.419, and at 10 dB from 0.411 to 0.604 (flat is 0.25). Lone tones from
  392 Hz up no longer leak into the neighbouring classes (0 % against 9–23 %).
- A tone under 200 Hz, such as G3 at 196 Hz, is whitened away rather than read as G#; the bass's
  notes still come from type 2.

**The frame says which map it carries:** header flags bit 2 (`LIVE_FLAG_CHROMA_V2`, 0x04), set by v2
firmware on every type 1. The version stays 1; the relay and the gateway pass flags through
unchanged.

**The analysis** divides each frame by its own map's bias as it comes (`harmony.map_bias(flags)`).
v1 and v2 boards may therefore mix during a reflash.
- `BOARD_MAP_BIAS_V2` is the v2 map's bias on pink noise, measured by the host test through the
  firmware code. `test_live_frame` writes it, and `test_audio_spectrum_bands` checks the analysis
  table against it within 0.03.
- It has v1's shape within about 4 % (the same 5 kHz edge), so the bias is not 1. Ending the map
  at a whole octave does not make it 1 either: tried at B7 (4.07 kHz), the bias only turns into a
  C-to-B ramp (0.80 to 1.28) from the 200 Hz edge and the half weight under 400 Hz. Dividing the
  bias out is exact either way, so the map keeps v1's range.

**Cost:** about 22 000 float additions and 460 square roots per 43 ms frame, against v1's 410 square
roots. That is under 1 % of one core at 240 MHz (inference: not yet timed on a board; `Spectrum
load`'s `bands` stage shows it after the flash).

**Rollout:** the 4 PDM boards in one flash with viz-latency's Wi-Fi recorder; the coordinator
integrates, compiles and asks the owner. The Atom strip board is not flashed in a batch. After the
flash: `flags & 4` on the live type 1 frames, and the analysis's key clear on a titled track whose key
is known.

## Amendment 2026-12-15: one key on the line and the strip

Live at 17:31 ("Good As I Wanted", 1:28) the left line said "A minor · — · —" while the key strip
over the picture said E minor.
- **Why:** they were two measures. The line's key came from the chroma summed over the whole track
  (the card's port of `key_of`). The strip shows the analysis's local keys per column. A summed key
  can name a neighbour of every local key; here A minor against E minor, which share six notes.
- **The track's key is now the local key over the most music columns** (`trackKey`). The summed
  chroma is used only when no column has a local key. The 30 s gate is kept.
- **When the strip ends in another key,** the line names both: "d-moll, teraz G-dur" ("D minor,
  now G major", "d-Moll, jetzt G-Dur").
- **Two fixed lines in the slot:** the key, then chord · tempo. What is unknown is left out instead
  of "—", which read as broken. Unclear reads "tonacja niejasna" alone.
- **Not changed:** the Evening view's fingerprints keep their own key, computed in Jinja from the
  summed chroma (Part B).

## Amendment 2026-12-15: the Evening fingerprints' key, and the Evening as a mosaic

Status: built. The owner chose **B, tiles as long as they played** (2026-12-15, typed in this session: "B: tiles by length"). As built, see the end of this amendment.

**Key (built, owner's go-ahead).** The fingerprint's key follows the rule of the amendment above: the
local key over the most music columns, a tie to the first. It is stored as `{tonic, mode, columns}`.
`harmony.key_of` over the summed chroma is used only when no column has a local key, and is stored
with `confidence` as before. The Evening colours accept either form. Live on 2026-12-15, 16 of 25
fingerprinted tracks had no key under the summed rule.

**Is each track's landscape kept in the background?**
- **Yes, as a fingerprint.** The NUC computes the landscape all the time, whatever the screen
  shows, but keeps only 15 minutes (`RING_S` 900).
- **What survives the evening:** what Home Assistant's `sensor.<prefix>_evening` copies at each
  track's close (§7). That is 16 time slices × 8 band rows of the track's music columns, 128 bytes,
  plus the key.
- The mosaic needs no new analysis and no new storage: each tile is that fingerprint. A track
  longer than 15 minutes keeps only its last 15 (the ring).
- **Not stored, and the limits that stop it:** finer pictures, local key changes within a track,
  and titles. The sensor caps the evening at 60 tracks, and live its attributes are 11.9 KB with 60
  tracks, against the recorder's 16 KB limit. A 24×12 print, or a title per row, does not fit in
  this sensor. It would need its own store, which is out of scope.

**The owner's picture.** The evening as a mosaic of its tracks, each tile that track's own landscape
(time × bands, coloured by its key), in place of the bands on a time axis.

Sketches were drawn on real fingerprints and keys from the evening of 2026-12-15 (26 tracks,
anonymous). They are not kept in the catalog: its screenshots come from the fictional demo when the
view is built. In all three the slot is the picture slot of Track landscape (x 936–1840, y 60–660,
904 × 600), the left column keeps the evening's time and track count, and the playing track is the
last tile, outlined in the ink.
- **A, equal tiles:** every track one 2:1 tile, oldest top left, reading like text. 26 tracks:
  5 × 6 tiles of 174 × 87 px, 8 px apart.
- **B, tiles as long as they played:** rows of equal height, each tile as wide as its minutes, the
  rows justified. Shows long and short tracks, but adding a track reflows the rows. One untitled
  54 min input had to be held to 12 min, or it would take a row alone.
- **C, a long evening, A at 60 tiles** (the sensor's cap; fingerprints repeated to fill it):
  8 × 8 of 106 × 53 px. A cell is then 6–7 px, still readable from the sofa (inference).

**Proposal (A):**
- **Order:** oldest first, left to right, top to bottom.
- **Tile size in fixed steps, so nothing moves until a step fills:** 4 × 3 tiles of 220 × 110
  (up to 12 tracks), 5 × 6 of 174 × 87 (30), 6 × 7 of 144 × 72 (42), 8 × 8 of 106 × 53 (60).
- **A tile without a fingerprint** (under 30 s of music, or the landscape was off) is a dark empty
  tile, not removed, so the count matches.
- **No title or time on a tile:** none is stored, and small text breaks the screen's few-texts rule.
- **Long evenings:** past 60 tracks the oldest drop off, as the sensor already does. The left column
  should then read the evening's total, not the 60 kept. That means two small attributes in the
  evening sensor (`total_minutes`, `total_tracks`).
- **Open for the owner:**
  - B instead of A;
  - the evening's most frequent key as a third line on the left ("najczęściej a-moll");
  - whether the 2:1 tile should follow the landscape's aspect (904:600) instead.

**As built (B):**
- Tiles are as wide as they played, in rows of equal height, oldest top left (`lib/evening.js mosaicLayout`).
- A row holds a fixed number of minutes at each step. Steps: 3 rows of 30 min, 4 of 45, 5 of 60, 6 of 80;
  the next step is taken when the evening no longer fits.
- A track that does not fit what is left of a row opens the next row. The row it leaves is closed and
  justified to the 904 px slot, and stays where it is. Only the last, open row grows (at the step's
  scale), so a new or growing track does not reflow the evening.
- A long track is held to a third of a row (the untitled 54 min input). A short one keeps at least a
  24 px tile.
- Past the last step, the oldest tracks drop off the mosaic.
- **A tile:**
  - its fingerprint, in its key's three colours (2 px between the groups, bass at the foot), or in
    its mood colour without a key;
  - a track without a fingerprint is a faint tile in its mood colour, not removed;
  - the playing track is outlined in the ink.
  - No text on tiles. The left column is unchanged.
- The mosaic replaces the bands once the evening has a fingerprint. A home without live-sound's
  landscape keeps the bands, and the evening strip keeps plain bands.
- Screenshots (fictional demo): `view-evening-mosaic.png` (12 tracks, 1 h 1 min) and
  `view-evening-mosaic-long.png` (41 tracks, 3 h 40 min, the five-row step).
  `view-evening-fingerprints.png` shows the bands it replaces.
- Not done: the evening's true totals past 60 tracks (`total_minutes`, `total_tracks`) and the most
  frequent key on the left; neither was chosen.

## Amendment 2026-12-15: the footer fitted, one row

The owner: with the footer, several views (Rhythm, Sound, Boomy notes) "can't look like this": they were
squeezed into the 0–592 px left above a 106 px footer.

- **Footer (§6):** one row: title (44 px) and artist on the left, the times at the row's right end
  ("1:14 / 4:59", 30 px, elapsed in the secondary ink); the bar under the row, across. The slot is
  624–694 at 720 (bottom 26, 70 px; was 592–698). Without a bar (Track landscape) the row alone, 52 px.
- **Views above it:** Rhythm and Boomy notes put their tempo / note column at 92 and the grid at 468–576,
  the wheel 540 px at 40 (560 without the footer); Mood's trace 64–544; Sound's row 80–592 with the bitrate
  closer to the format; Lyrics' lines end at 596. Evening is untouched (its own change is under way).

## Amendment 2026-12-16: the key tracked, changes shown sooner

Asked by the owner: key changes inside a track are what is interesting, and they showed late or not
at all. Measured offline on one evening of this home's landscape chroma (35-60 min of music), with
synthetic modulations (the second half of a 4-minute stretch rotated by 1, 2, 5 or 7 semitones):
the 30 s window rule showed 32 of 180 on the screen, a median 60 s after the change, with about
2 key changes per 4 minutes where the stretch had none added (part of them real track changes).

- **The local key is tracked** (`harmony.tracked_keys`, replacing `local_keys`): a hidden Markov
  model over the 24 keys fed one 2 s column at a time. A column votes with its correlations to the
  Krumhansl-Kessler profiles, weighted down when its chroma is flat (full weight from std / mean 0.3);
  a key change costs more the further the keys are apart on the circle of fifths.
- **Shown** when the key is at least 80 % likely for 12 s running (60 % for a track's first key, so
  it still shows in about 20 s). When it takes over, the columns since it first led take its colour:
  the strip changes where the music did, the screen says so later.
- **A pause over 4 s** (no column) starts again: probably a new track.
- **Result on the same data:** 68 of 180 shown, median 46 s, 1.2 changes per 4 minutes without one.
  Faster settings found more changes that were not there: one column of room chroma tells the scale,
  not its tonic (A minor, C, F and G read alike), so about 40 s is the limit of this signal.
  Thresholds are inference from one evening; a 2 s column's weight (2.0) is the 4 s one's (4.0)
  halved, not measured at 2 s.
- **Unchanged:** the sensor's fields, the view's `trackKey` (the local key over the most music
  columns) and the 30 s gate on the track's key.

## Amendment 2026-12-16: a new track starts the key again

Asked by the owner: the key often did not show at a track's start. A controlled test the same
evening (11 tracks with published keys played one after another through the player, each from its
start for 80 s with 14 s of pause between, then two whole tracks with key changes) showed why: the
pauses never reached the analysis as a gap (the music gate held through them, the room was not
silent), so in 9 of 11 tracks the previous track's key stood on the screen at the start and the new
one needed 30-120 s to overtake it, or never did. The right key showed in 2 of 11.

- **Home Assistant reports a track's start:** media-screen's automation (`<prefix>_landscape_track`,
  with a landscape sensor) sends each change of the player's `media_title` to live-sound's
  `rest_command.live_sound_landscape_track` with the start in Unix seconds: the position read back
  to wall time (`media_position_updated_at − media_position`), or now when the position is over a
  minute (still the last track's) or missing.
- **The analysis** (`GET /landscape/track?start=`, within the last 15 minutes, up to 5 s ahead)
  keeps the starts with the ring; `tracked_keys` starts again at the first column at or after each,
  as after a pause: the new track's first key shows in about 16-20 s and its colour reaches back to
  the start; the strip before it keeps the old track's key.
- **Unchanged:** the sensor's fields; a seek or a pause inside a track starts nothing.
- **Known limits** (the same test): a key change every 20 s (verse and chorus in different keys) is
  under what room chroma resolves; major and minor of one tonic and the dominant are the usual errors.

