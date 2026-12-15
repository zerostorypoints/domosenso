# SPEC-093: one room source for the music views, and treble that shows

Status: approved 2026-12-15 (the owner, typed in this session: "A and B1"): Part A and Part B1.
Source: the owner, 2026-12-15, via the coordinating session: "average the microphones". When the
owner plays quietly the treble rarely shows. Today the live dB and spectrum come from one board, and
the landscape and key from another.

## Goal

- Every music view reads one **room** source, computed in live-sound's analysis from all boards
  instead of one board each.
- With one microphone it is that microphone, so the source is catalog-general.
- A board that drops out (offline, stale) leaves the average instead of blanking the screen.
- Placement test: Home Assistant has no multi-microphone spectrum, and any home with two or more
  live-sound boards needs it, so this is a component change (live-sound, media-screen).

## Step 1: measured first (read-only, 2026-12-15, 18:14 and 18:17 UTC)

- **Setup:** 60 s of type 1 frames per capture from the relay. Each board's bands were calibrated
  with its own offsets from Home Assistant (the SPL offset plus 31 `band_offsets`, SPEC-082 1b), as
  the screen does.
- **Playing:** a Spotify stream at volume 0.19 (the owner's quiet listening).
- **Boards:** the Atom (behind the speakers, centre) and four PDM boards. Front right was offline
  for both captures (its Wi-Fi dropout, known); rear right was offline for the first.
- **Not measured:** normal listening volume. The volume is the owner's, and was not changed.

Calibrated levels, dB SPL (capture 1, a fuller passage; capture 2 in brackets, a quiet one):

| band | rear left | rear right | front left | Atom | power avg (all) | PDM avg − Atom |
|---|---|---|---|---|---|---|
| 20–250 Hz | 67.2 (64.3) | – (63.5) | 60.3 (54.1) | 66.3 (61.6) | 65.4 (62.2) | |
| 200 Hz | 62.5 (60.2) | – (59.4) | 49.2 (47.0) | 51.7 (49.7) | 58.3 (57.1) | +8.0 (+8.5) |
| 315 Hz–1 kHz | 62.8 (54.5) | – (52.7) | 59.5 (46.5) | 57.7 (47.0) | 60.5 (51.5) | |
| 1.25–4 kHz | 51.3 (30.9) | – (31.2) | 54.7 (35.0) | 54.2 (37.1) | 53.6 (34.3) | |
| 2 kHz | 42.9 (23.0) | – (25.3) | 46.8 (27.0) | 47.7 (31.5) | 46.3 (27.9) | −2.5 (−6.1) |
| 8 kHz | 34.5 (13.4) | – (15.7) | 41.9 (24.2) | 35.8 (27.1) | 38.7 (23.2) | +3.9 (−6.8) |
| 16 kHz | 8.6 (5.2) | – (9.5) | 16.1 (10.6) | 33.9 (33.9) | 29.2 (27.9) | −20.1 (−24.9) |

How often the treble would show. The Spectrum bars light a band within 30 dB of the frame's
loudest band (`BARS_RANGE_DB`); share of frames with 4–8 kHz lit (and 10–16 kHz):

| source | capture 1 | capture 2 (quiet) |
|---|---|---|
| Atom (today) | 73 % (76 %) | 72 % (94 %) |
| front left | 93 % (51 %) | 94 % (67 %) |
| rear left | 62 % (7 %) | 1 % (0 %) |
| rear right | – | 8 % (0 %) |
| power average, all boards | 72 % (52 %) | 24 % (56 %) |
| mean in dB, all boards | 80 % (40 %) | 35 % (20 %) |
| power average, PDM only | 74 % (21 %) | 8 % (0 %) |

Findings (measured unless marked):
1. **The Atom does not lack treble.** Calibrated, 1–8 kHz on the Atom is within −2.5…+4 dB of the
   PDM boards' average in the fuller passage, and higher in the quiet one. Behind the speakers and
   off-axis does not cost it treble at these frequencies. The proposal's premise does not hold.
2. **The Atom's 10–16 kHz is its own noise:** 33.9 dB at 16 kHz in both captures, whatever played,
   against 5–16 dB on the PDM boards. On the Atom it lights treble that is not music.
3. **In quiet passages the treble is at the microphones' floor.** The PDM boards read 13–25 dB SPL
   above 4 kHz, at or under the IM73D122's self-noise (about 21 dBA for its 73 dB SNR at 94 dB
   SPL; inference from the datasheet figure). No source, averaged or single, can show music
   there.
4. **The boards disagree by position, not by calibration.**
   - 1–4 kHz: within about ±4 dB in the fuller passage, so the band offsets hold.
   - 160–315 Hz: rear left and right are 10–13 dB above front left, the room's modes at the rear
     wall.
5. **A power average is ruled by the loudest board.** That is the rear boards' bass, so the
   loudest band rises, the 30 dB window moves up, and the treble falls out of it: 24 % of frames
   in the quiet passage against the Atom's 72 %. A mean in dB tempers this, but not enough (35 %).
6. **What the owner sees is the window, not the microphone.** At quiet listening, music's own
   tilt puts 4–8 kHz 22–40 dB under the bass. One 30 dB window across all bands loses it.
   Front left shows the most only because it booms least.

**So averaging is right for the room's level and to smooth the modes, but it does not bring the
treble back; on its own it shows less.** That needs Part B, a display change.

## Part A: the room source

```mermaid
flowchart LR
  subgraph Boards
    B1[board 1 type 1] --> R
    B2[board 2 type 1] --> R
    Bn[board n type 1] --> R
  end
  HA[Home Assistant<br/>SPL offset + band_offsets per board] -- "rest_command at start and every 5 min<br/>GET /room/offsets" --> A
  R[live-sound relay :8124] -- /live --> A[analysis :8125<br/>room.py]
  A -- "/publish: type 17 room<br/>(grid = the frames' grid)" --> R
  R -- "/live: type 17" --> S[media-screen deck<br/>Spectrum, Sound map strip]
  A -- "GET /analysis: room level, 1 s" --> HA2[sensor.live_sound_room_level<br/>Sound, Mood energy, Room]
  A -- "landscape cells from the room" --> L[sensor.live_sound_landscape]
```

**In the analysis** (`live_analysis/room.py`, new):
- **Calibrated levels:** each board's type 1 bands, plus its offsets. Home Assistant pushes those
  per board MAC to `GET /room/offsets?mac=&offset=&bands=`, at start and every 5 minutes (as built:
  GET, as the volume is pushed, SPEC-092 §2; the websockets server parses GET only). The analysis
  keeps them in `room_offsets.json` in its state directory. A board without offsets is left out: uncalibrated, it would be 18 dB off (Atom
  104.8 vs PDM 122.7–124.1 here).
- **Each grid step** (the shared clock's 2048-sample hop, 42.7 ms), from the boards whose frame for
  that step has arrived.
  - It waits at most 60 ms past the step's first frame for the rest (a 50 ms tick sends a late
    step); a late frame is dropped, not waited for. A board not seen yet is not waited for.
  - A board with no frame for 1 s is out until it sends again.
- **Per band, a level from the boards in, and a floor flag:**
  - default `mean_db`, the mean in dB (finding 5); option `power`, the energy average, the textbook
    spatial average;
  - each board's own **floor** per band: its 2nd percentile over the last hour, sampled once a second
    (as built: 10 min of continuous music would make the music's quiet moments the floor; an hour holds
    the pauses between tracks). A
    board at its floor (within 3 dB) leaves the band. Where every board is at its floor, the band is
    flagged `floor`, so a view draws nothing there rather than self-noise (finding 2);
  - **weights:** equal by default; optional weights per board MAC (`room_weights`).
- **Type 17 frame** (SPEC-085's derived types 16–31; 16 is rhythm). Source id `02:44:53:41:00:00`,
  the header of SPEC-084 with the step's grid. Body:
  - 31 bands, each `round(dB SPL × 2)`, u8, 0–127.5 dB; 255 = no board;
  - a 4-byte floor bitmask;
  - the count of boards in, 1 byte;
  - 4 reserved bytes, 0 (as built: the analysis does not know the `boards:` order, so no board mask).
  - 40 bytes, about 23 a second.
- **The room level for Home Assistant:** an A-weighted sum of the room bands (floor bands left out), the
  mean over the last 10 s, in
  `GET /analysis` under `room`. A REST sensor `sensor.live_sound_room_level` (recorder kept, with
  statistics) can take the place of `room_level_sensor`.
- **Landscape cells:** from the room bands instead of the chosen board's, so the picture is the
  room's. Chroma and key stay with the chosen board for now: averaging chroma is not measured here.

**Latency.**
- 0 to 60 ms past the slowest board's frame, plus the relay's hop to the analysis and back
  (about 2 ms on the NUC; inference, loopback).
- The bars are drawn from 85 ms windows already. Rhythm's beats stay on type 16, so its timing does
  not change.

**One board.** The room is that board, its floor flags included. With no board in, no type 17 is
sent, and the deck falls back.

**In media-screen** (input `room_source`, default on when `live_feed` is set):
- **Spectrum bars and wheel, the Sound map's strip:** type 17 when it is fresh (age under 500 ms),
  else the board as today. Back to the room only 3 s after the last switch, so it does not flicker;
  the scales restart on a switch (dB SPL and dBFS do not share tops).
  - As built: **Rhythm's rows stay on a board.** They are drawn from type 1's onset flux, which
    type 17 does not carry.
  - As built: the Spectrum's large dB number stays the board's own level (its type 4).
- **Sound (dB), Mood energy, the Room view's level:** `sensor.live_sound_room_level` when the home
  sets `room_level_sensor` to it. That is the home's choice in its inputs: nothing changes on its
  own.
- **Track landscape:** the room cells, through the analysis; no card change.
- **Room curve, Sound map, Boomy:** unchanged. They are about the differences between boards and
  need each board.
- **Pocket:** nothing new to list. The source is not a view.

**Fallback, in order:** room (type 17), then the `spectrum_sensor` board's type 1, then Home
Assistant's spectrum sensor, as today.

## Part B: treble that shows (the display; recommended with A)

Finding 6: one 30 dB window over all bands loses the treble at quiet listening. Options for the
Spectrum bars (Rhythm's rows already scale per group):
- **B1, per group (recommended):** bass, middle and treble each against its own loudest of the last
  10 s, 30 dB under it nothing, as Rhythm does. Treble shows its own motion at any volume. The
  spectrum's tilt is no longer drawn; the bars' lengths say "more than usual for this group".
- **B2, tilt compensation:** add 3 dB per octave above 1 kHz before the common window. That
  flattens pink music, and keeps one scale.
- In both, a band flagged `floor` draws nothing: no fake treble from a microphone's self-noise.

## Inputs

- live-sound: `room_average: mean_db | power` (default `mean_db`); `room_weights:` optional,
  `mac=weight,...` (default 1 each); both reach `analysis.env` as `ROOM_AVERAGE` and `ROOM_WEIGHTS`.
- media-screen: `room_source: bool` (default true with `live_feed`); as built, the
  per-group scale (B1) is the Spectrum bars' only behaviour: no `spectrum_scale` switch.

## Provides

| entity | stability |
|---|---|
| `sensor.live_sound_room_level` (dB, A-weighted, 1 s, statistics) | additive-only |
| `rest_command.live_sound_room_offsets` | stable |
| live frame type 17 (room) | additive-only (SPEC-085: unknown types are ignored) |

## Compatibility

- Additive. An old client ignores type 17. A home without offsets in Home Assistant gets no room
  source and keeps today's views.
- `UPGRADE.md` (live-sound and media-screen): the room source and how to point
  `room_level_sensor` at it.
- No firmware change.

## Notices

None: a source that drops out falls back silently, as the live feed does today.

## Tests

- pytest:
  - `room.py`: mean_db and power on fixed frames;
  - floor learning and the floor flag;
  - a board out after 1 s and back;
  - the 60 ms wait;
  - one board equals that board;
  - offsets missing leaves a board out;
  - type 17 encoding against vectors shared with the client.
- node: the deck's source choice and its 3 s hold; Spectrum's per-group scale; floor bands drawn
  empty.
- On the NUC, read-only before deploy: the analysis's room bands against this spec's capture
  method, at quiet and normal volume.

## Out of scope; open questions

- **Weights by the listening position:** the floor plan has no listening position. Its own spec,
  if wanted.
- **Averaging chroma** for the key: not measured; the chosen board stays.
- **Normal listening volume** was not measured. The owner could play a track at their usual level
  for a minute, and the same capture runs again.
- **Front right was offline in both captures** (the Wi-Fi dropout); its numbers are missing.

## Amendment 1 (approved 2026-12-15, the owner typed "Zbuduj tak jak jest"): every measurement from all boards, each by its proper method

Source: the owner, 2026-12-15, after Part A was built: no measurement should come from one board
while there are several, as long as the method is correct.

**Measured first** (read-only, 18:53 UTC, 90 s of all five boards, volume 0.30, a vocal electronic
track; each board calibrated as in Step 1):

| measurement | Atom | FL | FR | RL | RR | all boards |
|---|---|---|---|---|---|---|
| level, dB(A), 90 s mean | 59.6 | 58.2 | 59.0 | 64.8 | 62.7 | energy mean 61.8; dB mean 60.9 |
| crest (type 4), dB, median | 12.8 | 12.9 | 12.0 | 12.9 | 12.7 | median 12.8 |
| tempo clarity (onset autocorrelation peak, 60-180 BPM) | **0.155** at 108 | 0.069 at 72 | 0.071 at 108 | 0.079 at 72 | 0.053 at 110 | fused 0.149 at 108 |
| key, 8 s windows found clear (of 12); mean confidence | 0; 0.000 (v1 chroma) | 4; 0.140 | 6; 0.166 | 9; 0.175 | 5; 0.131 | fused 7; 0.176 |

What it says:
1. **Level:** today's number (the Atom, behind the speakers) reads 2.1 dB under the room's energy mean;
   the boards span 7.3 dB (median, second by second; rear left at the room's modes). One board is not
   the room: the spread is larger than any calibration error (±4 dB 1-4 kHz).
2. **Crest** is the music's, not the position's: all boards within 0.9 dB.
3. **Tempo:** the onsets are clearest near the speakers. The direct sound beats the reverberant field
   that the far boards hear, and averaging the onset flux of all boards (0.149) is no better than the
   clearest board (0.155). The far boards blur it, and two of them lock to 72 BPM (2/3 of the
   tempo). The tempo module already chooses, among all boards, the one with the clearest onsets
   (SPEC-085). That is the correct use of several microphones for timing, and it stays.
4. **Key:** combining the v2 boards' chroma is as confident as the best single board (0.176 against
   0.131-0.175) and does not depend on which board was chosen. The Atom sends v1 chroma (not
   whitened): its contrast is too low to find a key, and it would only flatten a combination.

**The method per measurement:**

| measurement | used in | today | proposed | why this method |
|---|---|---|---|---|
| level dB(A) | Spectrum's number, Sound, Room view, evenings, hearing week | the Atom (`sensor.music_level`, type 4) | **energy mean** of the calibrated boards' LAeq, per second | Sound energy adds: the spatial average of a sound pressure level is the energy mean over positions (ISO 3382-2, ISO 3741; REW's "RMS average"). A dB mean under-reads a room with modes. |
| spectrum shape | Spectrum bars, Sound map strip, landscape | room, dB mean (Part A) | unchanged | A picture of the shape. A dB mean keeps one board at a mode from ruling it (Step 1, finding 5; REW's "dB average" for the same reason). |
| crest, peak | Sound (dynamics) | the Atom | **median** of the boards | A property of the music. The median ignores a board that clips or drops a frame. |
| tempo, beat, Rhythm rows, activity | Rhythm, BPM, Mood | the clearest board of all (SPEC-085) | unchanged | Measured: the clearest board beats the average. Averaging onset flux mixes reverberant boards into the timing. |
| key, chords, landscape harmony, Evening key | landscape, Evening | the tempo's board | **sum of the v2 boards' chroma** (each a share, after its map's bias); v1 boards out | The harmony is the same everywhere; positions differ only in which bass notes the room lifts, and a sum evens that out. Measured: as confident as the best board, never the worst. |
| brightness | Mood | the tempo's board | the room spectrum's centroid (type 17) | The spectrum's balance, as the room hears it. |
| boomy notes | Boomy | one board's bass (type 2) | per note, the **median** excess over the boards that send type 2 | A note that booms at most positions is the room's. One board at a mode is that position's. The view keeps a per-board line. |
| room curve, sound map | Room curve, Sound map | per board | unchanged | The differences between boards are what these show. |

```mermaid
flowchart LR
  B[all calibrated boards] --> L[level: energy mean of LAeq<br/>type 17 bytes 36-37]
  B --> S[spectrum: dB mean<br/>type 17 bands]
  B --> C[crest: median]
  B --> K[key and chords: sum of v2 chroma]
  B --> Bo[boomy: median excess per note]
  B --> T{tempo: the clearest board's onsets}
  L --> V1[Spectrum number, Sound, Room,<br/>sensor.live_sound_room_level]
  S --> V2[Spectrum bars, Sound map strip, landscape]
  K --> V3[landscape key, Evening]
  T --> V4[Rhythm, BPM, Mood activity]
```

**Changes:**
- **Type 17:** bytes 36-37 carry the room's 1 s LAeq: the energy mean over the last second's steps of
  the boards' energy-mean A-weighted sum, ×10, u16 LE; 0xFFFF for none. The Spectrum's number reads it
  while the room is fresh and changes at most 4 times a second; the 1 s window keeps each change small.
  (As first built it carried one step's level, ~23 changes a second; fixed 2026-12-15, the rate the
  owner's.)
- **`sensor.live_sound_room_level`:** the energy mean instead of the A-weighted sum of the dB-mean
  bands, and a `crest` attribute (the median).
- **Home Assistant:** the home points media-screen's `level_sensor`/`room_level_sensor` at
  `sensor.live_sound_room_level`. This is the home's inputs, so the owner's choice.
  - Its statistics start new: the evenings and the hearing week show about 2 dB more than the Atom
    did at this volume. That is the room's level, not a jump in the music. The old sensor's history
    stays.
- **Harmony:** sums the v2 boards' chroma per frame step, not only the chosen board's.
- **Boomy:** per board, the median per note is the room's.
- **Docs, not screens:** the views have no Info texts and the layout keeps texts few, so the
  README of live-sound and media-screen says what each measurement takes from which boards.

**Out of scope:** a listening position (the floor plan has none): it would let the level be the
seat's, weighted by distance, instead of the room's.
