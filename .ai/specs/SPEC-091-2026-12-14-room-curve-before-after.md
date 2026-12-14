# SPEC-091: Room curve before and after: did a change in the room help the bass?

- **Status:** approved 2026-12-15 (the owner, in session)
- **Source:** the owner, 2026-12-14, choosing what to do with the room curve (SPEC-090): "przed i po".
  It builds on SPEC-090 (the room's bass curve between boards, `sensor.live_sound_room_curve`, the
  Room curve view).

## Goal

A home moves something in the room: a speaker by 10 cm, the sofa, a bass trap, curtains. It wants to
know whether the bass got better. With one press, "Mark before", the analysis freezes the curves it
has. From then on it measures again from the music that plays anyway. After about 10 minutes of music
the Room curve view shows:

- the change in **evenness**: how far the boards' curves spread apart, per note, before and after
  ("bass more even by 1.8 dB");
- per board, the curve before and after, and the notes that clearly changed.

A ratio of two boards cancels the music, so the music after need not be the music before. That is
the point of measuring between boards rather than an absolute level.

Placement test:
1. Home Assistant has nothing like it.
2. Any home with 2+ live-sound boards that changes its room needs it, so it is a component addition
   to `live-sound` and `media-screen`, and a button in `pocket`.
3. Nothing in it is specific to one home.

**One microphone:** not offered. It compares places, as SPEC-090 does. A one-board home sees no
button.

## How it works

```mermaid
flowchart LR
  BTN[Mark before<br/>media-screen settings · Pocket] -- "input_button press" --> AUT[automation]
  AUT -- "rest_command: GET /room_curve/mark" --> AN[analysis on the screen host<br/>RoomCurve]
  AN -- "freeze: before = long, per board;<br/>after = new accumulators" --> ST[(room_curve.json<br/>state directory)]
  REL[relay /live<br/>type 2 frames] --> AN
  AN -- "/analysis every 10 s:<br/>compare {before, after, spread}" --> SEN[sensor.live_sound_room_curve<br/>attribute compare]
  SEN --> VIEW[Room curve view<br/>before / after]
  CLR[End comparison] -- "GET /room_curve/clear" --> AN
```

- **Mark:** `GET /room_curve/mark` on the analysis port. The service answers over HTTP only, and the
  websockets server it runs on parses GET requests only. For every board it copies the `long`
  spectra as `before` (with their minutes) and starts empty `after` spectra.
  - The `long` and `now` horizons go on as before; the comparison is a third pair beside them.
  - A second mark replaces the first.
  - `GET /room_curve/clear` ends the comparison.
  - Both are stored in `room_curve.json` and survive a restart.
  - A mark with fewer than 10 minutes of `long` music in every board is refused (`409`, `too_early`):
    there is no "before" to compare with.
- **After:** it accumulates exactly as `long` does, from music only. It is `ready` per board at 10
  minutes of music and 8 notes at γ² ≥ 0.6, the SPEC-090 rule.
- **A note counts** when both before and after reach γ² ≥ 0.8. It **changed** when |after − before|
  ≥ 1.5 dB. The two halves of one evening agreed to 0.35-0.47 dB (median, SPEC-090 implementation
  notes), so 1.5 dB is about three times the noise (inference: to be checked on a mark with nothing
  moved, see Tests).
- **Evenness:**
  - *Spread* is, per note, the standard deviation of the boards' dB, taken over the notes every board
    trusts in both before and after, and averaged; one number for before and one for after.
  - Lower is more even. The reference board counts as 0 dB.
  - The headline is "after − before" in dB: negative means more even.
  - With fewer than 2 boards trusted on at least 5 notes in both, there is no spread ("not enough
    notes to compare").
- **What it cannot tell (stated in the view's line, not hidden):** every curve is relative to the
  reference board.
  - A change that alters the bass at the reference and at a board by the same amount does not show.
    Moving the speakers near the reference changes both.
  - The view therefore speaks of evenness between places, never of "more bass".
  - If the reference board itself moves, the comparison is ended (the mark is cleared) and the line
    says why. The service cannot detect a moved board, so this is the human's step, written in the
    button's help text.

## The sensor (additive to SPEC-090)

`sensor.live_sound_room_curve` gains the attribute `compare`, null without a mark:

```
compare: {
  since: "2026-12-14T21:30:00Z", state: listening | ready,
  before_minutes, after_minutes, needed_minutes: 10,
  spread_before, spread_after,          # dB or null
  boards: [{mac, before: {db[39], coherence[39]}, after: {db[39], coherence[39]},
            changed: [{note, hz, db}]   # after − before, the clearly changed notes, largest first, at most 5
           }]
}
```

Size: about 3.5 KB more with 4 boards. The 8-board cap of SPEC-090 holds the total under 16 KB
(tested).

## The view (in Room curve, no new view)

The comparison is a mode of the Room curve view; the slots stay where SPEC-090 put them.

```
┌──────────────────────────────────────────────┬──────────────────────────────────────┐
│  −1.8 dB        more even                    │  +12 ┤      ╭╮                        │
│  ████████████░░░░░░  (after's trust)         │    0 ┼──╮╭─╯  ╰─╮  ╭──  orange: after │
│  front left: after vs before · 14 min        │  -12 ┤  ╰╯       ╰─╯    grey: before  │
│  E1 −4 dB · A1 +2 dB  (the clear changes)    │      A0   C1    C2    C3  B3         │
│  ▪ front left  ▪ behind left  ▪ front right  │                                      │
└──────────────────────────────────────────────┴──────────────────────────────────────┘
```

- **Left, the 200 px number:** the change in spread, as "−1.8 dB" with the small word "more even" or
  "less even"; "no clear change" under 0.5 dB.
  - The trust bar is after's trust.
  - The line reads "<board>: after vs before · <after minutes> min".
  - The model line's slot shows the shown board's clear changes, e.g. "E1 −4 dB · A1 +2 dB", or
    "no note changed clearly".
- **Right:** the shown board's **before** is a thin grey curve and its **after** is orange (faint
  where not trusted). The model's dashed curve is hidden while comparing, so the plot holds the two
  curves only.
- **Empty states:**
  - while after is listening: "Comparing: n of 10 minutes after the mark";
  - past the minutes and still not ready: "Comparing: the bass is not clear enough yet".
  The before curve already shows in grey, so the owner sees what is being compared.
- **When the comparison is ended,** the view is plain Room curve again.

## Controls

- **media-screen settings** (the Room curve tile): the buttons "Mark before" and "End comparison",
  with the help line "Mark, then change the room. Do not move the reference board <name>".
- **Pocket:** the same two buttons on the Room curve chip's sheet.
- **live-sound package:**
  - `input_button.live_sound_room_curve_mark` and `input_button.live_sound_room_curve_clear`;
  - two `rest_command`s to the analysis;
  - two automations that call them;
  - an automation that turns a refused mark into a persistent notification ("Not enough music yet to
    mark before").

## Inputs

None new. It is on wherever SPEC-090's sensor is.

## Provides and consumes

- **live-sound provides** (additive-only):
  - the `compare` attribute;
  - `input_button.live_sound_room_curve_mark` and `input_button.live_sound_room_curve_clear`;
  - `rest_command.live_sound_room_curve_mark` and `rest_command.live_sound_room_curve_clear`.
- **media-screen and pocket consume** them, as above.

## Artifacts and layers

All are managed:
- `room_curve.py` (compare) and `service.py` (the two paths);
- the live-sound package (buttons, rest commands, automations);
- the Room curve view's compare mode;
- the settings tile;
- the Pocket sheet buttons;
- translations;
- docs.

## Compatibility

Additive. The analysis must be reinstalled for the two paths; until then a press gives "not found"
and the notification says to reinstall. No version bump.

## Notices

None through the hub. The refused mark is a persistent notification from the live-sound package. It
is a reply to a press, not a notice.

## Tests

- **pytest:**
  - mark freezes `before` and starts `after`;
  - a second mark replaces it, and clear ends it;
  - the comparison survives a restart;
  - an early mark is refused;
  - a known change (+4 dB at 41 Hz at one board after the mark) is found as changed;
  - with nothing changed (the same filter before and after), no note changes and |spread change| <
    0.5 dB;
  - the spread falls when one board's peak is removed;
  - the size stays under 16 KB with 8 boards.
- **Render tests:** the buttons, rest commands and automations, only with `analysis`.
- **Node tests:**
  - the compare mode's slots in every state;
  - the headline classes (more even, less even, no clear change);
  - the clear changes line;
  - the model curve hidden while comparing;
  - the empty states.
- **On the owner's screen:** first a mark with **nothing moved**, as a null test (expected: "no clear
  change"); then a real change.

## Out of scope

- Several saved states or a history of marks; one before is enough to answer "did it help".
- Advice on where to move things, and EQ.
- A one-microphone before/after (Boomy notes' levels depend on the music too much).

## Open questions

- **The 1.5 dB threshold and 0.5 dB headline floor:** inference from one evening's half-split. The
  null test on the owner's screen sets them.
- **Spread over boards with the reference at 0 dB:** chosen so that the number does not need an
  absolute level. If the owner finds it hard to read, the alternative is "the largest gap between
  boards".

## Implementation notes: the view and the controls (2026-12-15)

Screenshots, fictional boards: [more even](SPEC-091-assets/view-more-even.png),
[after listening](SPEC-091-assets/view-listening.png), [no clear change](SPEC-091-assets/view-no-change.png).

- **The number** is 176 px while comparing, not 200 px: "−1.8 dB" with its decimal is wider than the
  620 px slot at 200 px and ran into "more even". The slot stays where it is. From 10 dB the change is
  shown in whole decibels, so it still fits.
- **The headline is classed on the change to the tenth** that the screen shows. A "−0.5 dB" on the
  screen is therefore "more even", never "no clear change".
- **No clear change and not enough notes** show no number, only their words in the small slot, split
  over two lines where the longer line is shortest ("no clear" / "change").
- **The key to the curves:** "after" in orange and "before" in grey, small, in the plot's top right
  corner. While after is listening only "before" is named.
- **A board's own `ready`:** the analysis also sends `ready` per compared board. An after curve that is
  not ready is not drawn, under SPEC-090's rule, even when another board made the comparison ready.
  The number and the line still show.
- **While after is listening** the plot is not dimmed as other empty states are, so the before curve
  reads at full strength. The longer reason ("Comparing: 3 of 10 minutes after the mark") may wrap to
  a second line above the chips.
- **The help line** has no reference board name ("Do not move the reference board."). The settings page
  is rendered once and does not know which board the analysis chose as reference.
- **The settings page:** the help line and the two buttons follow the view switches. The buttons'
  ids come from `room_curve_sensor`'s object id (`sensor.live_sound_room_curve` →
  `input_button.live_sound_room_curve_mark` / `_clear`). media-screen's `sensor.<prefix>_listening`
  names them (`room_curve_mark`, `room_curve_clear`), so Pocket keeps no ids of its own.
- **Pocket:** the Room curve chip has no sheet; a chip sets the screen's view. The two buttons therefore
  sit under the view chips while the screen shows Room curve, the way the Sound map's rows do, and in
  Screen settings under "Room curve: before and after", whatever the view. "End comparison" drops the
  before curves, so it confirms in place (DESIGN.md's rule for risky acts). "Mark before" presses at
  once.
