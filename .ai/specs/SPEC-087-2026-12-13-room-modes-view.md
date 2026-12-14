# SPEC-087: The room's modes, shown as they play

- **Number:** written as SPEC-083; renumbered 087 when merged with main, where SPEC-083 is the classic Ramka's notices.
- **Status:** approved 2026-12-13 (the owner, in session), with the proposed answers to the open
  questions: each look's own palette; `relief` the default; not on the Ramka and Pocket for now;
  `f_max` 250 Hz; speakers at 0.9 m until the schema gets their `z`.
- **Source:** a home owner, 2026-12-13, after a prototype of three looks on a 1920×720 media screen
  (terrain, water light, wind) over one living room's computed modes: "we build it as a new kind of
  visualisation, with all three modes; the room's modes must be computed in a general way." Path B
  picked: the boards send fine complex bass (SPEC-082 Amendment 3), with a fallback on thirds.
- **Builds on:** SPEC-028 Amendments 8, 10, 11 (sound maps, `sound_map`, the Live map), SPEC-067
  Amendments 2–3 (the media screen's Sound map view), SPEC-080 (several boards per area), SPEC-082
  Amendment 3 (type 2–4 frames), the transport (the latency design, to become a catalog spec: the
  relay hands the browser each board's newest frames, grouped by grid index).

## Goal

A home with a floor plan, speakers on it and audio-sensor boards gets a sound map that shows **which
of its room's own tones are playing and where in the room each one is loud or silent**, in one of
three looks, with the playing tone, its frequency and how long it keeps ringing beside it on the
media screen.

Placement test (`docs/PRINCIPLES.md`): (1) Home Assistant has no room acoustics and no such view;
(2) any home with the floor plan, speakers and boards can use it, the modes computed from its own
plan: **the component** (floorplan, media-screen); (3) the plan, the positions and the measurements
stay in the home.

Why not the Live map's model: it fits the space in a box (`sound.js`, "one box around them all"), so
an L-shaped room or a living room open to a kitchen gets the box's modes, not its own. The ranking
of the prototype's looks came from the owner: one continuous field lit like a material reads from
the sofa; sets of markers (dots, lobes, arcs) did not (and two lobes were compared to breasts).

## Approaches weighed

- **Where the modes are computed.** (A, chosen) in the browser, from the plan the card already
  loads, in a worker, cached per space: every home gets them without a new dependency or service.
  (B) in the `domosenso floorplan push` tool: needs numpy and scipy in the catalog tool and a stored
  result that goes stale with every plan edit. (C) on the relay: a second solver to keep equal.
- **Where the modes are fitted to the boards.** (A, chosen) in the browser: it holds the modes; the
  fit is 5 boards × 170 bins, small. The relay only groups frames by grid index (it does). (B) a
  relay module: the relay would need the plan and the solver too.
- **How the music drives them.** (A, chosen) fine complex bins where boards send them, thirds
  otherwise, the panel saying which. (B) thirds only: no note, no mode. (C) the player's metadata:
  no pitch in it.

## The modes (general)

- **The space:** the rooms of one open space (`open_spaces`), as the sound maps already join them.
  Walls rigid; a closed door is wall; an opening to another room is wall too (inference: a doorway
  leaks below its own width's half-wavelength, about 100 Hz for 0.9 m; out of scope). Ceiling flat at
  the floor's `ceiling` (default 2.5 m).
- **2D solve:** cells of size `h = clamp(√(area / 6000), 0.06, 0.12) m` whose centre lies inside the
  space; the 5-point Laplacian with zero normal gradient at the walls; the lowest eigenpairs by
  Lanczos with full reorthogonalisation (shift 0, the constant mode dropped) until the
  2D frequency passes `f_max` (default 250 Hz). Second-order error at 200 Hz and `h` = 0.08 m about
  0.4 % (arithmetic: (kh)²/24).
- **3D:** each 2D mode times `cos(nπz/H)`, `n` = 0, 1, 2…, `f = √(f₂D² + (nc/2H)²)`, kept while
  `f ≤ f_max`; `c` = 343 m/s. The field is drawn at the listening height `modes_height` (default
  1.0 m); a board's coupling uses its point's `z`, a speaker's its `z` (default 0.9 m, inference: the
  schema's speakers have no height yet).
- **Per mode:** frequency, shape on the cells, value at each board and each speaker, the speakers'
  coupling (the sum of the shape at the speakers, both in phase for bass), and a decay time: from the
  boards' type-3 events when measured (per mode, else its octave's T20), else estimated from Sabine
  with the space's volume and a default absorption per octave (shown as "estimated").
- **Cost and cache:** a 50 m² space at 0.08 m is about 8 000 cells and some 60 2D modes; budget under
  3 s on the media screen's PC (inference; measured on staging), in a worker, once. Stored in
  IndexedDB under a hash of the space's polygons, `ceiling`, `h` and `f_max`; recomputed when the plan
  changes.

## The drive

- **With type 2 (fine bins):** for each grid window with frames from at least 3 boards, each bin's
  complex values at the boards `p_b` are fitted as `p_b ≈ Σ_m a_m φ_m(board)` over the modes whose
  half-power band (`f_m ± 1.1/T_m`) covers the bin, at most 4, by least squares with a ridge towards
  the speakers' coupling (it keeps 3 boards and 4 modes stable). Each mode's amplitude is the energy
  sum over its bins, in dB SPL (the frame's offset); its sign is the fit's. The fit's residual is
  kept: when it is large the panel says "the model fits poorly here".
- **Without (thirds only, today's firmware and other homes):** each third's room level `S_b`
  (`fitBands`, as the Live map) is shared out among the modes inside the third, by the speakers'
  coupling and each mode's band overlap. The panel names the **third** ("bass around 100 Hz"), never
  a note.
- **Timing:** the fine window is 683 ms long, so which mode plays comes slowly; how loud comes fast.
  Each mode's shown amplitude is its fitted share times its third's fast level from the live frame
  (type 1, 21 ms hop): a kick lifts the field at once, the shape follows the notes. After the music
  lets go a mode falls at its decay time (−60 dB in T), never slower than the boards say.
- **The field:** `P(x) = Σ_m A_m · sign_m · φ_m(x)` at the listening height. The lead
  tone's loudest places (`|φ_lead|` from 0.85 of its peak) are where it booms most (Amendment 3,
  2026-12-13, the owner: show where the sound is, not where it is silent; this replaced its quiet
  lines, where `φ_lead` ≈ 0).
- **Activity** (Amendment 2, 2026-12-13, the owner: list the most active modes, not only the one
  playing now): each mode's energy over the last 4 s. The lead is the most active mode; it moves when
  another has been 2 dB more active for 0.8 s (1.5 s until the owner found it slow, 2026-12-13), and a
  silence of 1.5 s starts the activity afresh.
- **The held lead** (Amendment 1, 2026-12-13; its rule replaced by Amendment 2's, after the owner's video: with dynamic music the lead
  moved between thirds every second and the field jumped with it): the shown lead moves only when
  another mode beats it by 3 dB for 3 s in a row, or after 1.5 s with no mode playing. Its loudest places
  crossfade from the previous lead's over 1 s. Relief takes the field's shape from the amplitudes
  eased over 0.8 s and its brightness from the fast ones, so the shape holds while the bass lifts it.

## The looks

`sound_modes_look`: `relief` (default), `water`, `wind`. Each paints the space's field, clipped to its
walls; speakers as small cabinets, boards as rings, no lobes. No look flashes more than 3 times a
second; with reduced motion `relief` is drawn at most once a second and the others fall back to it.

- **Relief with the lead's level** (Amendment 3, the owner, 2026-12-13/14: the field's glow read as "the
  speakers"; then four tones at once overlapped strangely, 25 Hz lit only the corners though its wave
  fills the room, and 160–200 Hz drew stripes from the walls): on the media screen relief shows only the
  lead tone (the panel's title, drawn even when it has left the list), over the whole room, in the
  accent as loud as it is there: its level in dB from the loudest place (full) to 12 dB under it (none).
  Each mode's energy (amp²) is part its 2D shape φ², part spread evenly over the plan: at least 40 %
  (direct sound and the other modes fill a mode's nodes: a lone axial mode's node shows about 6 dB down),
  all of it from 120 to 200 Hz (smoothstep), where a room's many close modes add up to a nearly even
  field (a pure vertical mode is even). Worked out every 0.25 s, its glow every frame; a new lead fades
  in over 0.6 s. The other listed tones stay on the list. The ground is dark with its faint hillshade.
  Without the list (no tones yet) relief falls back to the field below.
- **Relief:** brightness where the pressure swings (`tanh(2P)²`: lobes light, nodes dark), lifted with
  the loudness eased over 0.25 s, with a hillshade lit from the top left for depth (normals from the
  field's own gradient on the cells, not the pixels); a dark-to-light ramp from the scheme's field to
  its ink; the lead mode's loudest places in the accent (0.9 over the ramp, full from a lead amplitude of 0.33, a smoothstep from 0.85 to 1 of
  `|φ_lead|`), fading with the mode.
- **Water:** a caustic net (an iterated trigonometric water pattern) refracted by `∇P` and brighter
  where `|P|` is high; a faint idle swell between notes (decor, at most 6 % of the full); teal by
  default. Drawn in WebGL (the prototype's canvas loop is too slow for the screen's PC, inference);
  without WebGL it falls back to `relief`.
- **Wind:** about 1 500 particles moving along `∇P` (where the air moves in a standing wave) at a speed
  following the loudness, with 1.1 s trails; the lead mode's loudest places faint underneath.
- **The measured wave** (Amendment 4, approved by the owner 2026-12-14; relief on the media screen,
  from the live feed only, SPEC-084). It must work with **one** board, and in a one-board home the board
  usually stands behind the speakers, next to the amplifier. Every extra board adds detail.
  - **Onset:** a board's type-1 onsets, band 0 (< 150 Hz), per 10.7 ms block. A block at 3 dB of mean
    rise or more starts a hit; the board then holds off for 150 ms. Strength runs from 0 at 3 dB to 1 at
    12 dB. Hits from several boards within 40 ms are one hit.
  - **When:** the hit starts on screen at its measured time. The screen time is now, minus the frame's
    age, minus the block's place in the frame. The sound left the speakers earlier by the distance from
    the nearest speaker to the first board that heard it, over c (343 m/s).
  - **The front, slowed 25 times:** from each of the space's speakers, a ring of the accent runs out at
    c/25. A room's 20 ms crossing becomes about half a second. Its first reflections come from the
    speaker's images across its two nearest walls, each a ring of its own, fainter than the direct
    ring. This is exact for a convex space and approximate otherwise. The fronts fade with distance
    and are gone after one crossing of the space's diagonal.
  - **Calm** (the owner, 2026-12-14: the first version strobed): a new hit at least 400 ms after the
    last, at most 3 hits at once, thin rings (5 cm direct, 3.5 cm reflections) at 70 % and 30 % of
    the hit's strength.
  - **As loud as it is** (the owner, 2026-12-14: quiet music turned the whole plan orange): the
    relief's colour over the room (the lead's glow, and a hit's ringing on top) is scaled by the
    lead's own level, 0 at 35 dB and full at 75 dB (smoothstep; 50–85 and 40–80 were too dark), because the amplitudes follow a
    running reference and are full in a quiet room too. A hit's ringing adds at most 0.3 over the
    glow instead of lighting the whole room.
  - **Light and dark** (the owner, 2026-12-14: a black plan on a light screen does not fit): relief
    takes the page's mode (a host's Light/Dark wins over the theme's). On a light page the ground is a
    light warm grey just under the page, the hillshade leans towards ink and the accent is a deeper
    orange (#D2581E), so the level map, the rings and the boards read on light. Dark is unchanged.
  - **Then the room rings:** after the front, the lead's level map brightens by the hit's strength and
    fades over the lead's decay (T60: −60 dB). The decay is measured where a board measured it
    (type 3, the reverberation sensors), estimated otherwise. It runs in real time.
  - **The boards:** each board's ring lights up when the slowed front reaches it. With one board that
    is the model's time. With several boards on one clock (all grids ≥ 0) each lights up at its measured
    arrival, relative to the first board's, × 25. Where model and measurement differ, it shows. The
    10.7 ms blocks are coarse against a room's ≤ 20 ms: the order is only as good as that (inference;
    the type-2 phases may refine it later).
  - **Labels:** the slowing is said on the screen, small and fixed ("× 25 slower").
  - Without the feed (no gateway, the feed down) there is no wave: HA's rates are too slow for it.
- Colours: each look's default palette, or from the cover's tint as the Live map does
  (`sound_colors`, open question 1).

## On the media screen (1920×720)

The Sound map view gains `Modes` (pl "Mody pokoju", de "Raummoden"). The screen's rule: what is read
on the left, what is seen on the right. Right: the space turned so its longer side runs across, the
speakers' wall on the left. Left, readable from 2–3 m:

- the lead tone's note in large type (Polish names C, Cis … B, H with the octave), with type 2;
  with thirds only, the third ("bass around 100 Hz") instead;
- its frequency (one decimal, the home's decimal comma), and "the room's 14th tone";
- "keeps ringing 0.6 s": the time until the mode is 60 dB down at its decay, with a line that
  shortens; the decay marked "estimated" or "measured";
- "on the orange lines G2 is nearly silent" (relief, wind), for 6 s after the lead moves;
- no small words (the owner, 2026-12-13: unreadable from the sofa): the ringing is its bar alone, the
  places sentence and "the room's nth tone" are gone, a poor fit is said at 40 px on the list's top line, left of the dB; the list sits midway between the head and the axis; the plan's own
  legend is off on the screen (`legend: false`, a host's option of the floor plan card).
- the lead in the plan's orange everywhere on the panel (the owner, 2026-12-13): the title's value
  ("bass around **80 Hz**", or the fine fit's frequency), its bar on the list and its tick, whatever the
  cover's tint; the lead's tick 12 wide, full height, drawn over the others.
- no caption over the list (the owner, 2026-12-13: fewer small words, they cannot be read from the
  sofa); its top line holds the room's level in dB alone.
- nothing in the panel moves when a line comes or goes (Amendment 3, the owner's screen, 2026-12-13):
  the ringing and the sentence under it ("orange: where G2 booms loudest", one line, a poor fit takes
  its place) keep their slots when empty, and the list's top line with the dB sits at a fixed place
  with room for 4 rows under it. The head is one line of a fixed height: the note (96 px) beside its
  frequency, or the third, or quiet; which of the room's tones it is shares the sentence's line once
  the sentence is over and no list names the tones. The owner: the layout as constant as possible.
- the most active tones over the last seconds, at most 4 (Amendment 2): with the fine fit each mode
  by note and frequency, with thirds only each third, listed low to high, each with a bar whose length
  and colour give its activity against the top's, the lead's row in the accent; the list sits just
  above the axis, so lines that come and go above it never move it;
- the room's level in dB (the Sound map's own level) on the list's top line, right;
- every tone of the room from 20 Hz to `f_max` on a log axis, each a tick lit while it plays and taller
  the more active it has been (12 dB of activity under the most active spans the height; with thirds
  only, each tick its third's activity, as the list counts it), the lead in the accent.

On the Ramka and Pocket the map is the same, without the panel (the floor plan's own legend names
the lead tone).

## Inputs

| where | key | type | default | note |
|---|---|---|---|---|
| floorplan card | `sound_map: modes` | enum value | — | new value next to `live` |
| floorplan card | `sound_modes_look` | `relief`/`water`/`wind` | `relief` | |
| floorplan card | `sound_modes_height` | m | 1.0 | listening height |
| floorplan card | `sound_modes_fmax` | Hz | 250 | 100–300 |
| media-screen inputs | `sound_map: Modes`, `sound_modes_look` | as above | | passed to the embedded card |

Example (fictional): the demo home's lounge, `sound_map: modes`, `sound_modes_look: water`.

## Provides, consumes

- Provides: the card keys above (`additive`, then `stable`); no entities.
- Consumes: the plan (`rooms`, `open_spaces`, `openings`, `points` with `z`, `speakers`, `ceiling`),
  the boards' `Spectrum` and offsets (as the Live map), and when the transport runs, its type 1–3
  frames from the relay; type-3 decays also from `sensor.<device>_reverberation`'s attributes.

## Artifacts and ownership

| artifact | layer |
|---|---|
| `components/floorplan/cards/lib/modes.js` (solver, cache, fit, drive), `lib/modes-worker.js`, `lib/modes-looks.js` (three looks, WebGL for water) | managed (installed cards) |
| `floorplan-card.js` (the `modes` map), `media-screen` view and panel, translations en/de/pl | managed |
| the IndexedDB cache | the browser (regenerated) |

## Compatibility

Additive: a new map value and keys; existing maps and configs unchanged. `docs/COMPATIBILITY.md` gains
the keys. Without boards on the new firmware the map runs on thirds and says so. The version and the
release are the maintainer's call.

## Tests

- **Solver (node):** a rectangle against the analytic `f = c/2·√((m/Lx)² + (n/Ly)²)` within 0.5 % to
  200 Hz and shapes correlated above 0.99; a 3D box with the ceiling modes; an L-shape's first modes
  against a fine-grid reference; two rooms joined by `open_spaces` give one set, a closed door two;
  the cache key changes with the plan.
- **Fit (node):** synthetic boards from known modes, signs and noise recover the amplitudes within
  1 dB and every sign, with 3, 4 and 5 boards; the thirds fallback keeps each third's energy.
- **Drive:** a mode falls at its decay after a release; a kick on type 1 lifts the field within one
  frame.
- **Looks:** no NaN on a silent room, an empty space, a space without speakers; the luminance of a
  simulated programme changes by more than 10 % at most 3 times a second; reduced motion respected.
- **Panel:** note names and octaves, decimal comma, "estimated"/"measured", the thirds wording.
- **Staging / the home's test instance:** frame time and the solver's time on the media screen's PC;
  a look at night from the sofa, as for the Live map.

## Out of scope

Furniture and per-surface absorption, sloped ceilings, sound through closed doors and doorways,
modes above `f_max`, direction, the relay's other analyses (delays between boards, field coherence and
the Schroeder frequency, room changes: a later spec), anything needing a reference of the signal
played.

## Open questions

1. Colours: each look's own palette (as the prototype), or the cover's tint as the Live map?
2. Default look: `relief` (proposed: the clearest reading of the modes on the prototype).
3. Should the Ramka and Pocket offer the map at all (their PCs are slower; water needs WebGL)?
4. `f_max` 250 Hz by default: above about 200 Hz a living room's modes overlap so much that the
   pattern blurs (inference); the later Schroeder measurement could set it per room.
5. Speakers' height: add `z` to the schema's speakers (a schema change, its own amendment), or keep
   0.9 m?
