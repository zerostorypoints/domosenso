# SPEC-092: Track landscape: the playing track as a picture of how it sounded in the room

- **Status:** draft 2026-12-15
- **Source:** the owner, 2026-12-14, picking "track landscape / evening fingerprint" from the room
  music proposal (ideas M2–M4, "Pejzaż utworu", "Odcisk wieczoru"); 2026-12-15 "zacznij spec
  krajobrazu utworu". It builds on SPEC-084 (live-sound type-1 frames), SPEC-085 (the analysis
  service on the screen host and its music gate), SPEC-086 (the Evening view and its sensor) and
  SPEC-089 (the Spectrum view's band arithmetic).

## Goal

The media screen gets a calm view, **Track landscape**. While a track plays, its right side fills
from left to right, as long as the track:

- x is the track's time;
- y is the 31 third octaves, bass at the bottom;
- brightness is how loud that band was in the room, against the track's own loudest.

The present moment is the right edge, in the accent colour. When the track ends, the picture is
finished: a **fingerprint** of how this track sounded in this room. Quiet intros, a drop, a bass line
that comes in at the chorus and a dark or bright mix all show at a glance.

The left side gives three fixed facts about the track so far:

- **range**, the big number: how far the room's short-term loudness moved, in dB (an LRA-like
  measure, 10th to 95th percentile of the 3 s loudness);
- **balance**: bass, middle and treble as shares of the track's energy;
- the track's **title** and its time.

Part B puts the finished fingerprints into the existing **Evening** view, one small picture per
track, the way record spines stand side by side.

Placement test:
1. Home Assistant has nothing like it.
2. Every home with one live-sound board and a media player would use it: a component addition to
   `live-sound` (the analysis) and `media-screen` (the view).
3. Nothing in it is specific to one home.

**One microphone:** yes, this is the main case. It uses the board the tempo module already picks
(SPEC-085 §4).

## Architecture

```mermaid
flowchart LR
  B[live-sound board<br/>type 1: 31 bands, 23/s] --> R[relay :8124]
  R --> A[analysis :8125<br/>landscape.py]
  A -- "/analysis: landscape" --> S[sensor.live_sound_landscape<br/>REST, every 5 s]
  P[media_player<br/>title, position, duration] --> V
  S --> V[media-screen<br/>Track landscape view]
  A -- "finished track" --> E[sensor.&lt;prefix&gt;_evening<br/>fingerprints, Part B]
  E --> EV[Evening view]
```

The analysis keeps the picture: the screen may be on another view, reload or be off, and the picture
must still be whole. The analysis does not know where a track starts. Home Assistant does, so the
view cuts the analysis's columns at the track's start (`media_position_updated_at − media_position`).

## 1. The analysis: `landscape.py`

- Reads type 1 from the board the tempo module chose, gated by the music gate (SPEC-085 §4): a pause
  writes no column.
- **Columns:** one per 2 s. Each holds the 31 bands' mean power in dB (dBFS as the board sends it;
  the picture is relative, so no calibration is needed). It also holds the 3 s loudness (the K-weighted sum the energy module uses)
  and the music gate's share of the 2 s.
- **Memory:** the last 15 minutes, 450 columns, in a ring with each column's wall time. A track
  longer than 15 minutes shows its last 15 minutes (see §3).
- **Encoding for the sensor**, to stay under the recorder's 16 KB attribute limit and keep the
  websocket light:
  - bands as one base64 string, u8 per cell, 0.5 dB steps from −90 dBFS (0 = nothing);
  - 450 × 31 = 13 950 bytes is too much, so columns are sent at 4 s (two merged) and as 24 bands
    (the 7 lowest, 20–63 Hz, merged in pairs below 40 Hz; the 3 highest, 12.5–20 kHz, merged into
    one);
  - 225 × 24 = 5 400 bytes, about 7.2 KB in base64. The full resolution stays on the analysis for
    Part B.
- `results()` gains `landscape`:

  ```
  landscape: {board, column_s: 4, bands_hz: [24 centre Hz], until: ISO, columns: n,
              cells: base64, loudness: [n dB|null], music: [n 0–1]}
  ```

  `until` is the wall time of the last column's end; column i ends at `until − (n−1−i)·4 s`.

## 2. Home Assistant

`live-sound` with `analysis` gets `sensor.live_sound_landscape`:
- a REST sensor, `scan_interval` 5 s (inference: smooth enough for a picture that grows 4 s at a
  time);
- state is the number of columns;
- attributes are the `landscape` object;
- `recorder: exclude` the sensor: 7 KB every 5 s must not fill the database.

## 3. The view: Track landscape

Same slots as every media-screen view: info on the left, picture on the right, nothing moves.

**Right: the picture.**
- The track's columns are those with an end time after the track's start.
- With a known `media_duration`, the x axis is the whole track: the picture fills from the left
  and the rest stays empty, with a faint grid at each minute. Without a duration (radio, a stream),
  the last 6 minutes scroll from the right.
- **Brightness** per cell: the band's level against the track's 95th-percentile cell, over a 30 dB
  range. One scale for the whole track, so a quiet intro stays dark next to a loud chorus. Colour
  is the bass/middle/treble colours of the Rhythm and Spectrum views, at that brightness.
- **The present column** is drawn in the accent colour as a thin line.
- **Music gate:** a column where the gate was closed for most of the 4 s is drawn as a gap, not
  as black.
- Under the picture runs a **thin loudness ribbon**: the 3 s loudness as a line, the same x axis.

**Left: three fixed slots.**
1. **The big number:** the range in dB, e.g. "9 dB", with "range" in the small slot. It is empty
   until the track has 60 s of music.
2. **Balance**, as a slot under the bar: "bass 38 % · middle 51 % · treble 11 %".
3. **The line:** the title and "2:31 of 4:05", or only the time without a duration.

**Empty states** (SPEC-067, the reason is given and the view never switches away):
- "Nothing playing";
- "Too quiet to draw" (the music gate closed);
- "No live-sound board" (the sensor is missing or unavailable);
- "The track started before the analysis did" (no column after the start, while playing for
  > 10 s).

**Rotation:** the view takes part while a track plays and has 30 s of columns. Settings get a switch
for it (`input_boolean.<prefix>_view_track_landscape`), like the other views.

## 4. Part B: fingerprints in the Evening view

- When a track ends (the title changes, or a pause > 2 min), the analysis cannot know it. The
  media-screen's evening automation (SPEC-086) can: it already writes a row per track.
- At that moment it copies a **fingerprint** from `sensor.live_sound_landscape` into the track's
  row: the track's columns reduced to 16 columns × 8 bands (u8, 128 bytes, 172 base64 chars).
  40 tracks fit in about 7 KB.
- The Evening view draws each track's band with its fingerprint inside, in the track's mood colour
  (SPEC-086) at the fingerprint's brightness. Nothing else in the view moves.
- A track without a fingerprint (shorter than 30 s of music, or played before this feature) keeps
  its plain colour band.

## Inputs

- `live-sound`: none new (needs `analysis`, as SPEC-085).
- `media-screen`:
  - `landscape_sensor` (entity id, default empty: the view is off),
    e.g. `sensor.live_sound_landscape`;
  - `landscape_view` (bool, default true when `landscape_sensor` is set).

## Provides

| entity / surface | stability |
|---|---|
| `sensor.live_sound_landscape` (state, attributes as §1) | additive-only |
| `/analysis` key `landscape` | additive-only |
| `input_boolean.<prefix>_view_track_landscape` | stable |
| the evening sensor's per-track `fingerprint` (Part B) | additive-only |

**Consumes:** the media player's `media_title`, `media_position`, `media_position_updated_at` and
`media_duration`; `sensor.<prefix>_evening` (SPEC-086).

## Artifacts and ownership

All of these are managed:
- `live-sound`: `host/live_analysis/landscape.py`, `service.py`, the package template;
- `media-screen`: `cards/lib/landscape.js`, the view, the deck, rotation, the settings template,
  translations, the evening automation (Part B).

## Compatibility

Additive. A home without `landscape_sensor` sees nothing new. The screen host's analysis has to be
reinstalled (`sudo ANALYSIS=1 ./install.sh`); until then the sensor is unavailable and the view says
"No live-sound board". `UPGRADE.md` entries in `live-sound` and `media-screen`.

## Notices

None: this change tells people nothing.

## Tests

- **pytest:**
  - `landscape.py` with synthetic type-1 frames: column timing, the music gate's gaps, the ring at
    15 minutes;
  - the encoding (round trip, under 16 KB with all 225 columns);
  - band merging;
  - the service's `landscape` key;
  - the render of the sensor with `recorder` exclusion.
- **node:**
  - `lib/landscape.js`: cutting columns at the track start, the x axis with and without a duration,
    the brightness scale, the range (percentiles), the balance shares;
  - the view's slots in every state and its empty states;
  - rotation;
  - Part B: the fingerprint reduction and the Evening view drawing it.
- **On this home's screen:**
  - a whole track, compared with how the track sounds;
  - screenshots in Polish of the view mid-track, at the end of a track, and the Evening view with
    fingerprints;
  - the sensor's size in the recorder (excluded) and in the state machine.
- `catalog_check`; the demo cannot show media-screen views (said in the pull request).

## Out of scope

- Section boundaries (verse/chorus) from a self-similarity matrix: idea M2's harder half; later, if
  the picture asks for it.
- Key and chords on the picture: waits for harmony (chroma in type 1, after the boards' CPU fix).
- An export or poster of the evening (Pocket, idea "Odcisk wieczoru"): later.
- Any lookup of the track outside the home.

## Open questions

- **Columns of 4 s:** is that fine enough? A 4-minute track is 60 columns across about 600 px, so
  10 px each. Inference: the eye reads structure, not beats. The 2 s columns stay on the analysis if
  the owner wants it finer.
- **Range thresholds:** LRA for music is usually 5–15 dB on a recording. The room adds speech and
  noise, which the music gate filters; the null value on a quiet evening is unverified.
- **Part B in this spec or its own:** it is here because the owner picked "landscape / fingerprint"
  as one idea; it can be cut and built second.
