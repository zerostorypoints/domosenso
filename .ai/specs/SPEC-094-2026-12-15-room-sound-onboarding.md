# SPEC-094: room sound onboarding: choosing, placing, calibrating and checking the boards

Status: approved 2026-12-15 (the owner, typed: "Tak, zbuduj").
Source: the owner, 2026-12-15, after SPEC-093 Amendment 1: "these conclusions belong in the
onboarding. Many people may use this, so calibration and the choice of boards must be a stage of
onboarding the system, and of adding new boards to a room."

## Goal

A home that sets up room sound, or adds a board to a room, is taken through choosing, placing,
calibrating and checking its boards. It ends with a room whose measurements (SPEC-093) can be
trusted, and says so.

- **Today:** the onboarding names `audio-sensor` and asks for a room. Calibration is an optional
  note. The README says boards are never combined, which is no longer true.
- **Why it matters:** SPEC-093 combines every calibrated board. One uncalibrated board, or one
  standing in a corner, moves the room's level and spectrum for everyone.
- **Placement test:** this is any home with sound boards, so it belongs in the catalog (skills,
  READMEs, live-sound's checks). Nothing here is this home's.

## What the measurements taught (SPEC-093, read-only, one furnished living room, 5 boards)

| finding | what onboarding does with it |
|---|---|
| Calibrated boards agree within ±4 dB from 1 to 4 kHz; uncalibrated ones differ by 18 dB (two board models) | Every board is calibrated before it counts. The room source takes only boards whose `calibrated` flag is on. |
| Boards at the rear wall read 10–13 dB more at 160–315 Hz (room modes) | Placement: at least 0.5 m from walls and 1 m from corners where the room allows. A board that cannot be placed so still counts; the dB mean and the medians keep it from ruling. |
| The board near the speakers has the clearest onsets (0.155 against 0.05–0.08), and two far boards locked to 2/3 of the tempo | Role: one board near the speakers, for the beat. The tempo module already picks it; the onboarding makes sure there is one. |
| Boards span 7.3 dB(A) of level at one moment | The room level needs boards at several positions; one board is that position, and the views say "one board". |
| Older chroma firmware (v1) never found a key | Firmware: every board on the current audio-sensor firmware; the room check names a board on old firmware. |
| A board's own noise reached 34 dB at 16 kHz | The check (below) reports each board's floor; floor bands are left out automatically (SPEC-093). |

## The stage, in onboarding and when a board is added

```mermaid
flowchart TD
  A[How many boards, which models<br/>1 works; 3+ recommended] --> B[Place them on the floor plan<br/>speakers, seat, boards]
  B --> C{Placement check<br/>walls, corners, near the speakers}
  C --> D[Flash current firmware<br/>human]
  D --> E[Calibrate<br/>one board absolute, the rest relative]
  E --> F[Room check, 5 min of music<br/>agreement, floor, onsets]
  F -->|a board off| E
  F -->|ok| G[Board joins the room source]
```

1. **Choose** (skills `onboard-home` and `add-component`, step 5.1):
   - Ask how many boards for the listening room. One works and is that position.
   - Recommend three or more: one near the speakers, one at the listening seat, one elsewhere in
     the room.
   - Say which models send what. The PDM boards send bass (type 2) and v2 chroma. The Atom EchoS3R
     sends level, spectrum and onsets, but no bass, so it adds nothing to Boomy or the room curve.
2. **Place** (the `floorplan` component; skill `floorplan-from-image` when there is no plan yet):
   - Put the speakers and each board on the floor plan, and mark the listening seat (a new
     floor-plan point, `listening_seat`).
   - The placement check reads the plan and says, per board: the distance to the nearest wall and
     corner, the distance to the nearest speaker, and its role (speakers / seat / room).
   - A board under 0.5 m from a wall gets a line, not a refusal: "rear wall 0.3 m: the bass will
     read high here".
3. **Flash:** the current audio-sensor firmware, by the human as today. A board that sends v1
   chroma is listed.
4. **Calibrate** (audio-sensor's measuring tool, SPEC-082):
   - One board absolute, with `--reference-spl-offset` or a meter reading.
   - The others relative to it in one run, with all boards beside the measurement microphone.
   - Without a microphone: the manual offset against a phone's SPL meter. The flag stays off and
     the note says "estimate".
   - Uncalibrated boards stay out of the room source; the room check names them
     (`not_calibrated`).
5. **Check** (new, in live-sound's analysis, read-only): after calibration and 5 minutes of music,
   `GET /analysis` → `room.check`, and `sensor.live_sound_room_check`:
   - **Agreement:** per board, its median difference from the room in 1–4 kHz over the last
     10 min of music. Over ±6 dB: "check this board's calibration".
   - **Floor:** per board, the bands at its own floor. Over 6 bands under 8 kHz: "this board hears
     mostly itself (too far, or a covered microphone)".
   - **Onsets:** per board, the tempo clarity. No board over a threshold (to be measured): "no
     board near the speakers".
   - **Count:** calibrated boards in the room source.
   - The state `ok | check | one_board | listening | none`, with one line per finding.
   - As built: the onsets are reported per board (`onset_contrast`, the tempo module's measure)
     but not judged, so "no board near the speakers" comes from the placement check instead.
   - As built: the check also names `old_firmware` (old chroma) and `not_calibrated` (a board that
     sends but has no calibration).
   - A notice (`notices.yaml`, class `condition`, severity `info`, attention `glance`) per board
     with a finding (the schema has no `setup` class).

## Changes, by component

- **live-sound:**
  - the offsets automation sends only boards whose offset sensor has `calibrated: true`;
  - `room.check` and `sensor.live_sound_room_check` (additive-only);
  - the notice kind `live_sound_room_check`.
- **audio-sensor:**
  - README: "Nothing combines them" becomes a pointer to SPEC-093;
  - the placement table gains the room-source rules;
  - as built: the room check, not `domosenso status`, names a board that sends the old chroma (the
    analysis sees each frame's flags; Home Assistant has no chroma version).
- **floorplan:** a `listening_seat` point (one per room, optional) for the placement check, and
  later weights by distance (SPEC-093's out of scope).
- **Skills:** `onboard-home` and `add-component` 5.1 follow the stage above. The new
  `set-up-room-sound` skill runs it on its own for a home that already has boards: choose, place,
  check placement, calibrate, room check.

## Compatibility

- Additive, except that an uncalibrated board leaves the room source. A home that never calibrated
  gets `none` and keeps today's single-board views.
- UPGRADE.md (live-sound): "Calibrate every board you want in the room (audio-sensor's measuring
  tool), or turn on its calibrated flag if its offset is known".

## Notices

- New kind `live-sound.room_check` (kind ids take the component's id): class `condition`, subject
  `device`, severity `info`, attention `glance`. Facts: the board; `because` is the finding. As built,
  no action: the notice's text says what to do (calibrate, reflash, move).

## Tests

- pytest:
  - the check on synthetic frames: a board 8 dB off, a board at its floor, no clear onsets;
  - the automation's calibrated filter (render test).
- floorplan node test: the placement distances.
- Skills: `catalog_check`, and a dry onboarding on the demo home.

## Out of scope; open questions

- **The onset threshold** for "no board near the speakers" needs recordings from more than one
  room.
- **Weights by the listening seat**: the seat point makes them possible. They get their own
  amendment once a second room has been measured.
- **Inference:** the 0.5 m / 1 m distances come from measurement practice (ISO 3382-2 asks for
  positions away from surfaces). They were not measured here.
