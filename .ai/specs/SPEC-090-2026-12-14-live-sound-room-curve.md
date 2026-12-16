# SPEC-090: live-sound analysis, the room's bass curve between boards, from the music; a Room curve view

- **Status:** approved 2026-12-14 (the owner, in session: the straight semitone axis)
- **Source:** the owner's picks of 2026-12-14 (the room-music ideas, P2 "the room's response between
  boards, from the music": yes; order 4 after tempo, boomy notes and the track landscape; the owner
  chose it next, in session, on 2026-12-14). Builds on SPEC-082 (type-2 frames on one TSF time line),
  SPEC-085 (the analysis service on the screen host, its music rule), SPEC-088 (the semitone axis,
  the state directory) and the floor plan's room-modes model (`floorplan`, `lib/modes-drive.js`).

## Goal

A home with two or more live-sound boards learns, from the music it plays anyway, **what the room
does to the bass between places**: at which notes, and by how much, the bass at a board differs from
the bass near the speakers. It also learns whether the floor plan's room-modes model agrees with
that measurement. No test signal and no microphone on a stand are needed. It converges in minutes of
music, and a coherence figure says which parts to trust.

Placement test:
1. Home Assistant has no room acoustics from distributed microphones.
2. A second home with 2+ live-sound boards needs exactly this, so it is a component addition. The
   analysis goes in `live-sound`, the view in `media-screen` and the chip in `pocket`.
3. Nothing in this spec is specific to one home.

**One microphone:** this measurement needs two boards by its nature, since it compares two places. A
one-board home already has SPEC-088 (Boomy notes, the notes its room holds), the one-microphone
answer to the same question. With one board the view is not offered and the sensor says `one_board`.
More boards add places; the reference board alone gives nothing.

## How it works

```mermaid
flowchart LR
  subgraph boards[live-sound boards, one TSF time line]
    R[reference board<br/>near the speakers]
    B1[board 2]
    B2[board 3 …]
  end
  R -- "type 2: 205 bins ≤ 300 Hz,<br/>magnitude + phase, same window" --> REL[relay :8124]
  B1 --> REL
  B2 --> REL
  REL --> AN[analysis :8125<br/>RoomCurve]
  AN -- "music only (SPEC-085 rule):<br/>S_rb += P_r·P_b*, S_rr, S_bb" --> ACC[(accumulators<br/>state directory)]
  ACC -- "every 10 s: H = S_rb/S_rr, γ², delay,<br/>on the 39 semitones A0–B3" --> SEN[sensor.live_sound_room_curve]
  SEN --> VIEW[media-screen<br/>Room curve view]
  PLAN[floor plan card<br/>room-modes model] -. "model curve for the same boards<br/>(when on the page)" .-> VIEW
```

- **Pairs, not a matrix.** One **reference** board (input, else the board with the most bass, which
  is the one nearest a speaker: inference, checked on the first evening) against every other board.
  A dual-channel transfer function, as Smaart does, but board to board instead of speaker to
  microphone.
- **Per grid window** (type 2 every 683 ms, all boards cut on the same TSF grid, SPEC-082
  Amendment 2), with music (SPEC-085's rule on the reference board), for each bin k ≤ 300 Hz:
  - `S_rb[k] += P_r[k] · conj(P_b[k])`;
  - `S_rr[k] += |P_r[k]|²`;
  - `S_bb[k] += |P_b[k]|²`.
  A window where either board has no reading in a bin is skipped for that bin.
- **Results:**
  - **Transfer:** `H_b = S_rb / S_rr`. The H1 estimator is robust to noise at the board.
  - **Coherence:** `γ²_b = |S_rb|² / (S_rr · S_bb)`.
  - **On the semitone axis:** both are taken onto the 39 semitones A0–B3, as SPEC-088 does: |H|² is
    power-averaged over a note's bins, γ² is the mean.
  - **Delay:** the phase slope of H over the bins with γ² ≥ 0.8 between 40 and 200 Hz, in ms; null
    with fewer than 8 such bins.
- **Two horizons:**
  - **now:** forgetting with a 10-minute time constant, for "tonight";
  - **long:** all music since the start, kept in the state directory (atomic writes, as SPEC-088).
  The view shows *long* once it has 30 minutes, else *now*.
- **Enough:** a board's curve is `ready` with 10 minutes of music in which at least half of its notes
  reach γ² ≥ 0.6. Below that the view says it is listening.
- **The model check:** the card asks the floor plan's modes model for the predicted |p_b/p_ref| at
  the same boards and notes. It shows the RMS difference over the notes with γ² ≥ 0.8: `fits` within
  3 dB, `roughly` within 6 dB, `does not fit` above. This happens only when the floor plan card is on
  the same page (the deck's Sound map) and knows both boards. Otherwise there is no model line.

## The view (media-screen, "Room curve")

The Rhythm and Boomy notes frame, with fixed slots:

```
┌──────────────────────────────────────────────┬──────────────────────────────────────┐
│  +9 dB  at E1 · 41 Hz          (200 px)      │   dB                                  │
│  ███████████████░░░░░░  trust (γ²)            │  +12 ┤      ╭╮            ── board    │
│  Sofa vs the speakers · 42 min of music       │    0 ┼─────╯  ╰──╮  ╭──── (orange)   │
│  model: fits ±3 dB                             │  -12 ┤            ╰─╯  -- model       │
│  ▪ Sofa  ▪ Desk  ▪ Door   (the other boards)  │      A0   C1    C2    C3  B3         │
└──────────────────────────────────────────────┴──────────────────────────────────────┘
```

- **Left:** the largest deviation of the shown board, as `+9 dB` or `−11 dB` in 200 px, its note and
  Hz small beside it. Under it:
  - a bar of trust (the share of notes with γ² ≥ 0.8);
  - one line: "<board> vs <reference board> · <minutes> of music" (Amendment 2);
  - one line of the model check;
  - small chips of the other boards, the shown one marked.
  The board names come from Home Assistant's device names, matched by MAC.
- **Right (the 560 px slot):** the curves on a semitone axis A0–B3, from −18 to +18 dB.
  - The shown board's curve is orange and full where γ² ≥ 0.8, faint where it is lower, and absent
    under 0.3.
  - The other boards' curves are thin and grey.
  - The model's curve for the shown board is a dashed line.
  - Octave C marks and 0 dB lines are drawn as in the other views.
- **Which board:** the one farthest from the reference, so the most "room" (input
  `room_curve_board` overrides). Fixed: it does not rotate, because nothing jumps (the layout rule).
- **Updates:** from the sensor every 10 s, eased; no per-frame drawing. The curves converge slowly,
  and a calm screen is the point.
- **Empty states:**
  - "One microphone: Boomy notes shows its room" (`one_board`);
  - "Listening: <n> of 10 minutes" (`listening`);
  - "No analysis from the screen host" (`none`).
- **Colours:** fixed, never from the cover. The orange is the bass orange of Rhythm and Boomy notes.

## Devices

- **Required:** two or more live-sound boards that send type 2 (SPEC-082 PDM boards), on one BSSID,
  so that one TSF line is shared. Their phases are comparable to well under a degree at 300 Hz,
  since 1 µs is 0.1° (inference from SPEC-082's ±µs TSF fit; to be measured, see Open questions).
- **Tested:** the owner's living room, with 4 PDM boards behind and in front of the speakers.
  Assumed: any room with 2+ boards.

## Integrations

None new. The service is live-sound's analysis (SPEC-085) on the screen host. A home reinstalls it
(`sudo ANALYSIS=1 ./install.sh`) to get the module. No firmware change.

## Inputs

| component | input | type | default | example |
|---|---|---|---|---|
| live-sound | `room_curve_reference` | mac | null (the board with the most bass) | `aa:bb:cc:dd:ee:10` |
| media-screen | `room_curve_sensor` | entity_id | null (no view) | `sensor.live_sound_room_curve` |
| media-screen | `room_curve_board` | mac | null (farthest from the reference) | `aa:bb:cc:dd:ee:12` |

`room_curve_reference` reaches the service as `ROOM_CURVE_REFERENCE` in its environment file, as
`RHYTHM_BOARD` does.

## Provides and consumes

- **live-sound provides** `sensor.live_sound_room_curve` (additive-only):
  - **state:** the minutes of music counted on the long horizon;
  - **attributes:**
    - `state`: `none | one_board | listening | ready`;
    - `reference`: a MAC;
    - `horizon`: `now | long`;
    - `notes`: 39 Hz values;
    - `boards`: a list of `{mac, db[39], coherence[39], delay_ms, ready, peak {note, hz, db}}`;
    - `needed_minutes`.
  - **Size:** about 3 KB with 4 boards, under Home Assistant's 16 KB attribute limit. A home with
    more than 8 boards gets the 8 with the most music counted.
- **media-screen consumes** that sensor (through its input) and, when present, the floor plan card's
  `modelTransfer(refMac, boardMac, notesHz)`. That is a method this spec adds to the floor plan
  card: additive, it returns dB per note or null.
- **pocket** shows a "Room curve" chip after Boomy notes, with its switch.

## Artifacts and layers

All are managed:
- `live_analysis/room_curve.py` and its tests;
- the `rest` sensor in live-sound's package;
- `lib/room-curve.js` and the view in `media-screen-views.js`;
- the floor plan card's `modelTransfer`;
- the translations (en/de/pl);
- the Pocket chip and its DESIGN.md line.

Instance: the three inputs. Local: nothing.

## Compatibility

Additive. Existing homes change nothing until they set `room_curve_sensor`. The analysis module
starts empty and writes `room_curve.json` into its state directory. UPGRADE.md entries go in
live-sound, media-screen, floorplan and pocket. No version bump in this work (the owner releases).

## Notices

None. The change tells people nothing through the notices hub.

## Tests

- **pytest:**
  - synthetic music through two boards, with a known filter (a +9 dB peak at 41 Hz, −6 dB at
    110 Hz, a 2 ms delay) plus noise: H is recovered within 1 dB where γ² ≥ 0.8, and the delay within
    0.3 ms;
  - uncorrelated boards give γ² < 0.3 and no `ready`;
  - silence (the music rule) adds nothing;
  - a board without readings is skipped;
  - the state file survives a restart; a broken file starts empty;
  - the `one_board` state;
  - the attributes stay under 16 KB with 8 boards.
- **render tests:**
  - live-sound's package has the sensor;
  - media-screen's view, switch, option and settings tile appear only with `room_curve_sensor`.
- **node tests:**
  - the semitone curve's drawing data;
  - which board is shown;
  - the model check's classes;
  - fixed slots through every state, and the empty states;
  - `modelTransfer` on a rectangular room against the analytic modes.
- **On the owner's screen** (prototype on production, after the go-ahead):
  - an evening of music;
  - compared with the room-modes view's lead tone, and with a sweep measured by the existing tool
    (SPEC-082 part 2) at one board.

## Out of scope

- The true room curve from the speaker (P3, needs a copy of the signal: Roon, later).
- Reflections and anything above 300 Hz (type 2 ends there; the frames are too slow for reflections,
  P8 "no").
- "The room is different today" (P5, drift against the long curve): a later amendment.
- "What you hear on the sofa" (P7, interpolation to a seat).
- Equalisation advice.

## Open questions

- **Verified:**
  - type 2 carries the phase per bin;
  - the floor plan's `fitBass` already combines phases across boards window by window, so they are
    comparable in practice.
- **Inference, to be measured first:**
  - the phase stability between two boards since the ESP-NOW path (2026-12-14), checked with a
    steady 50 Hz tone for 60 s: the phase difference should drift under 5°;
  - whether "most bass" picks the board nearest the speakers.
- **The view's axis:** decided by the owner on 2026-12-14: the straight semitone axis, as
  sketched.

## Implementation notes

### Measured first (2026-12-14, 3 minutes of music, 4 PDM boards, from a /live recording)

- **The phases between boards hold:** H from the first and the second half of the recording, on the
  bins with γ² ≥ 0.8, differs by a median of 2-5° in phase and 0.35-0.47 dB in level. Over the
  ESP-NOW path the TSF grid is good enough for a transfer function, so the open question is answered.
- **The coherence after 3 minutes:** a median of 0.55-0.59 between 30 and 200 Hz. 25-34 of 116 bins
  reach 0.8, and about half reach 0.6. The 10-minute `ready` rule (half the notes at γ² ≥ 0.6) is
  therefore met in minutes, not hours (inference from one track's 3 minutes).
- **Real curves:** between -19 and +14 dB against the reference, e.g. +13.8 dB at 60 Hz on one board.
  The ±18 dB axis holds them.
- **"Most bass" is not decisive:** two boards were 0.2 dB apart. The reference is therefore the
  `room_curve_reference` input when set. Without it, the board with the most bass over the long
  horizon is the reference, and it is kept once chosen (stored), so it does not flip between two
  near-equal boards.

### Empty states (the owner, 2026-12-14)

Until a board's curve is ready, the view shows no measurement at all. The number's slot is empty
(no dash, which read as a stray bar in Rhythm and Boomy notes), and the plot holds only its axes,
since a curve from a few minutes of music is not a measurement yet. The line says why: "Listening:
n of 10 minutes", "One microphone: Boomy notes shows its room", or "No analysis from the screen
host". Every slot keeps its place through all states.

### Amendment 1 (2026-12-14, after the first evening on the owner's screen)

- **Ready:** 10 minutes of music and **8 notes** at γ² ≥ 0.6, not half of them. In the owner's room
  after 12 minutes, 12-16 of 39 notes reached 0.6 (median 0.45-0.49). More music does not raise a
  coherence, it only makes the estimate firmer, so "half" would never have been met. The view already
  draws the less coherent notes faint and leaves out those under 0.3.
- **Past the minutes, still listening:** the line says "Listening: the bass is not clear enough yet"
  instead of "11 of 10 minutes".
- **Board names:** a MAC may belong to several Home Assistant devices (the board's own, and a router's
  with the host name). The user's name wins, then a name with spaces, then a host name.
- **After a deploy, reload the screen:** the kiosk kept the old card code until it was reloaded, so
  the Room curve chosen in the settings showed Now playing.

### Amendment 2 (2026-12-14, the owner)

The line names the reference board instead of "the speakers": "front left vs behind right · 20 min".
The reference is a board near the speakers, not the speakers, and the owner read "vs the speakers" as
a comparison with the signal. Without a name for the reference, the line shows its MAC's last five
characters.

### Amendment 3 (2026-12-16, the owner: "Room curve looks strange", variant B)

The owner saw the view during a comparison and found it strange. There were three causes:
- without a number (no clear change, or too few notes), the headline's words stood where the
  right-aligned number ends, in the middle of the screen;
- most of the curve is faint (γ² 0.3-0.8), and the faint orange at 30 % read as brown on black;
- a board 15-20 dB below the reference lay on the plot's floor, cut at −18 dB.

The owner chose bars over lines (variant B, of two sketched on the owner's own curves):

![Room curve as bars per note, comparing](SPEC-090-assets/a3-room-curve-bars.png)

- **Bars:** one bar per note from 0 dB to the board's level. The bar is filled where γ² ≥ 0.8 and an
  outline where it is 0.3-0.8; a note under 0.3 has no bar. Both are full orange, so the trust shows
  in the bar's form, not in a dimmer colour.
- **Comparing (SPEC-091):** after is the bars, and before is a light tick per note at the level it
  had. A note that moved shows as a bar ending away from its tick. The key above the plot shows a bar
  for "after" and a tick for "before".
- **Plain:** the other boards stay thin grey lines behind the bars, and the model stays a dashed line
  over them.
- **The range fits the curves:** it is at least ±12 dB and widens in 6 dB steps to every drawn note,
  up to ±36. It is computed from each new reading (not from the eased curves), so it changes once per
  reading. Lines are drawn at 0 and at every 12 dB.
- **The frame is Rhythm's and Boomy notes'** (SPEC-085 A2, SPEC-088 A4):
  - the track's title and artist on top;
  - the progress at the foot (x 96, y 600, 880 px wide);
  - the plot at x 1100-1860, y 48-672.
- **The headline:** the number is left-aligned in 176 px, with its note and Hz (or its two words)
  beside it in 52 px. Without a number the words take its slot at 84 px.
- **Removed:** the trust bar (the bars show the trust) and the boards' chips (the line names the
  board shown). Neither could be touched, and both were extra texts.
