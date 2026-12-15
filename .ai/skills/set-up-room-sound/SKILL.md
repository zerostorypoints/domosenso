---
name: set-up-room-sound
description: Set up the sound boards of a listening room so live-sound's room source can be trusted (SPEC-094) - choose how many boards and which models, place them and the speakers and the listening seat on the floor plan and run the placement check, have the human flash current firmware, calibrate every board with audio-sensor's measuring tool, then read live-sound's room check after 5 minutes of music and fix what it names. Use during onboarding when a home has audio-sensor boards, when a board is added to or moved in a room, and when sensor.live_sound_room_check says check.
---

# set-up-room-sound

A room's music views (live-sound SPEC-093) combine every calibrated board. One uncalibrated board,
or one standing in a corner, moves the room's level and spectrum for everyone; so setting up the
boards is a stage of its own. Talk to the owner in their language; files in the catalog stay English.
Every write to the home's Home Assistant (a helper, a calibration, a deploy) needs the owner's
go-ahead as the home's AGENTS.md says; reading needs none.

What was measured (one furnished living room, five boards, SPEC-093), and why each step exists:

| finding | step |
|---|---|
| calibrated boards agree within ±4 dB at 1-4 kHz; two board models differ by 18 dB uncalibrated | 4: calibrate every board; uncalibrated boards stay out |
| boards near the rear wall and corners read 10-13 dB more at 160-315 Hz | 2: place away from walls and corners |
| the board near the speakers gives the clearest beat; far boards locked to 2/3 of the tempo | 1-2: one board near the speakers |
| boards span 7 dB(A) at one moment | 1: several positions for the room's level |
| the old chroma firmware never found a key | 3: current firmware |

## 1. Choose

Ask how many boards the listening room has, or will have. One works and measures that position; the
views then say so. Recommend three or more: one within about 1.5 m of the speakers, one at the
listening seat, one elsewhere in the room. Say what each model sends (audio-sensor README, the boards
table): the PDM boards send the bass frames (type 2) Boomy and the room curve need, and whitened
chroma; the Atom EchoS3R sends level, spectrum and onsets, no bass.

## 2. Place

1. The speakers, every board and the listening seat on the floor plan (floorplan component; skill
   `floorplan-from-image` when there is no plan yet). The owner drags them in the card's edit mode.
2. Read the plan document and run the placement check:
   `node components/floorplan/cards/lib/placement-cli.mjs <plan.json>` (the plan as stored).
   It prints, per board, the distance to the nearest wall, corner, speaker and the seat, its role
   (speakers / seat / room), and the notes `near_wall` (< 0.5 m), `in_corner` (< 1 m), and for the
   room `no_speaker_board`, `few_boards`, `no_seat`.
3. Tell the owner what each note means and suggest a better spot where the room allows (a shelf
   0.5 m off the wall, the far side of a sofa). A board that must stay in a corner still counts:
   say that its bass reads high there, and that the room's dB mean and medians keep it from ruling.

## 3. Firmware

Every board on the current audio-sensor firmware: flashing is the human's (add-component, 5.1).
The room check names a board that still sends the old chroma (`old_firmware`).

## 4. Calibrate

All boards in one run with audio-sensor's measuring tool (`components/audio-sensor/README.md`,
"Calibrating with the measuring tool"): the boards side by side next to a USB measurement
microphone, one known point (`--anchor` a calibrated board, `--reference-spl-offset`, or a meter
reading), `--apply` after the owner's go-ahead. It writes each board's offset, band offsets and its
calibrated flag. Without a microphone: the manual offset against an SPL meter app; leave the flag
off and say the board then stays out of the room source. Then the boards go back to their places.

## 5. Check

After the push (at most 5 minutes) and 5 minutes of music over 45 dB(A), read
`sensor.live_sound_room_check` (`GET /api/states/sensor.live_sound_room_check`):

| state / finding | what to do |
|---|---|
| `ok` | done; say so |
| `listening` | not enough music yet (`minutes` per board) |
| `one_board` | fine for one board; the views measure that position |
| `calibration` (agree_db over ±6) | calibrate that board again; check it stood beside the microphone |
| `own_noise` (floor_bands over 6) | the board hears mostly itself: too far from the music, covered, or a dead microphone |
| `old_firmware` | flash the current firmware (step 3) |
| `not_calibrated` | step 4, or turn on its calibrated flag if its offset is known |
| `none` | no calibrated board sends: the analysis, the boards or the push |

Each finding is also a notice (`live-sound.room_check`, info) until it is fixed. Report the boards'
`agree_db` and `onset_contrast` to the owner; the onset contrast is not judged yet.
