# SPEC-085: live-sound analysis on the screen host, first: tempo and beat

- **Status:** approved 2026-12-14 by the owner, in session.
- **Source:** a home owner, 2026-12-14, after a proposal on new measurements of music in the room
  (the home's design document; its picks: the bass notes the room prolongs, tempo and beat, the
  track's landscape, the room's response between boards, then harmony after the boards' CPU fix).
  "Write the spec [for the analyser and tempo]. Also, every later visualisation comes in as an
  additional view."
- **Builds on:** SPEC-084 (live-sound: frame header, type table, relay, client), SPEC-082
  Amendment 2 (the shared TSF clock, onsets in 10.7 ms blocks), SPEC-087 Amendment 4 (the measured
  wave on relief), SPEC-067 (media-screen views, rotation, the view helpers), SPEC-068 (Pocket's
  view chips).

## Goal

A home that runs live-sound gets an **analysis service** next to its relay, which turns the boards'
frames into facts about the music, and, as its first analysis, the music's **tempo and beat**:

- the tempo in BPM and how sure it is, as a derived frame on the live feed and as one Home
  Assistant sensor;
- the next beat **predicted on the boards' clock**, so a screen can pulse on the beat itself,
  without the 45–90 ms the onsets take to reach it;
- a new media-screen view, **Rhythm**, and a beat pulse on the room-modes relief.

It works with **one** board (in a one-board home typically behind the speakers, next to the
amplifier); more boards only let the service pick the clearest one.

Why on the screen host: the boards run at 84–89 % of a core (a fix in progress targets 50–60 %) and
the media screen's PC is slow; the screen host has cores to spare, and one result serves every
screen and Home Assistant. Why not in the relay: SPEC-084's relay computes nothing and is
latency-critical; an analysis that hangs or is slow must not delay a single type-1 frame.

Placement test (`docs/PRINCIPLES.md`): (1) Home Assistant has no tempo detection for a room
microphone, and its state machine cannot carry a beat (SPEC-084's measurements). (2) Any home with
live-sound can use it unchanged: **the component `live-sound`** (service, derived frame, sensor),
plus additive options in `media-screen` (the view) and `floorplan` (the pulse).

## Views: the rule for this and every later analysis

Every visualisation of a live-sound analysis enters the media screen as an **additional view**
(SPEC-067's mechanism), never by changing an existing view's layout:

- an option of `input_select.<prefix>_view`, a switch `input_boolean.<prefix>_view_<id>` (on by
  default), a Pocket chip (SPEC-068), a place in the rotation order, an availability rule;
- the screen's rules: information on the left in large type, the picture on the right, fixed slots,
  nothing jumps, as few small words as possible, the accent for the one thing that matters;
- an analysis may add a small, optional effect to an existing visual (the beat pulse below) only
  behind its own card option, default off on cards other than the media screen's.

The later analyses of the home's proposal (bass notes the room prolongs, the track's landscape and
the evening's fingerprint, the response between boards, harmony, the room playing the track, a night
installation) each come as such a view, in their own specs.

## Design

```mermaid
flowchart LR
  B[audio-sensor boards<br/>type 1: onsets 4 bands × 10.7 ms] -- ESP-NOW --> G[gateway] --> R[relay :8124]
  R -- "/live (WebSocket, as any client)" --> A[live-sound analysis<br/>tempo tracker]
  A -- "/publish (WebSocket, loopback only)<br/>type 16 rhythm" --> R
  R -- "/live: types 1–4 and 16" --> C[client.js: rhythm()]
  C --> V[media-screen: Rhythm view]
  C --> F[floorplan relief: beat pulse]
  A -- "/analysis JSON" --> H[Home Assistant rest sensor<br/>sensor.live_sound_tempo] --> P[Pocket, history]
```

### 1. The service (`live-sound`, host)

- `python3 -m live_analysis --relay http://127.0.0.1:8124`, Python 3.11+ with Debian's
  `python3-websockets` and `python3-numpy`; systemd unit `live-sound-analysis.service`
  (`Restart=always`, `After=live-sound-relay.service`), installed by the same `install.sh` when the
  input `analysis` is on (`ANALYSIS=1`).
- It connects to `/live` like a browser and publishes derived frames to the relay's new `/publish`.
  It holds no state the relay needs: a crash costs the derived frames until systemd restarts it.
- It serves `/analysis` (JSON) on its own port (`analysis_port`, default 8125), CORS `*`: the newest
  value of each analysis, for Home Assistant and for debugging.
- Analyses are modules behind one interface (`on_frame(msg)`, `results()`); tempo is the first.
  Later specs add modules, never a second service.
- A recorder, `python3 -m live_analysis.record --seconds 600 --out <file>`, writes `/live` messages
  with their receipt time to a file, and `replay` feeds such a file to the modules at its own pace:
  for tuning and tests (frames carry levels, not audio). The home keeps its recordings.

### 2. The relay (SPEC-084 Amendment 1, owned with the live-sound transport)

Based on catalog `feature/live-sound` (0006edc2 or later). Reviewed by the transport's session
2026-12-14: no objection to `/publish`, the range or the age rule; its points are folded in below.

- New endpoint **`/publish`**, WebSocket. **The gate is the socket's peer address**
  (`ws.remote_address` in 127.0.0.0/8 or ::1), never a Host or Origin header: the relay serves the
  LAN on the same port, so this check is the only one. Anything else gets 403.
- A message is a 6-byte source id followed by a frame of header version 1. Accepted only when the
  type is in the **derived range 16–31**; a type 1–4 (or any other) is refused and counted, so no
  publisher can impersonate a board. `frames.parse` accepts 16–31 with a header of 19 B and any
  body length ("longer is fine"); a derived type's own minimum is checked by its readers, not the
  relay.
- Derived frames enter the slots through **their own entry point** (not `put(record, frame)`, which
  takes a gateway record): mac = the source id, rssi = 0, `rx_ms` the relay's wall clock at receipt,
  age as below. Slot per (source, type), newest wins, to every `/live` client with the usual 19-byte
  prefix. A second publisher with the same source id: both are accepted and the newest frame wins
  per (source, type), as for a board; `/health` counts publishers per source id, so a duplicate
  shows.
- **Event-like derived types:** none in this spec. A later derived type whose every frame must
  arrive needs the type-3 queue path in both `server.py`'s client and `worker.js`; its spec says so.
- **Age of a derived frame** refers to the header's `grid` (for type 16, the newest type-1 frame
  the estimate used), never to a field such as the next beat, which lies in the future. The relay
  keeps the gateway's clock line (the newest record's `rx_tsf` and its monotonic receipt time);
  `now_tsf` = that `rx_tsf` plus the monotonic time since (its error is one record's USB transit, a
  few ms). `age_us = now_tsf − frame_start_us(grid)`, with the same plausibility window as
  `frames.age_us` (−0.5 s … +5 s, else `INT32_MIN`). **No gateway record within 1 s** (gateway
  unplugged, boards silent): `INT32_MIN`.
- The relay still computes nothing about the music. `/health` lists the source id under `boards`
  as any sender, plus `publishers` (connected, per source id) and `refused` (counts).
- **Source id:** `02:44:53:41:00:00` (locally administered; `DSA`, then the analysis' instance,
  0); the client knows it as `ANALYSIS_SOURCE`.
- **Feedback:** the analysis service receives its own derived frames on `/live` and skips every
  frame from its source id (the relay does not filter `/live`).
- **Kept true:** cards map known MACs from their inputs, so the source id is ignored by the deck
  and the Live map; the type-2 `StepGrouper` counts only type-2 senders, so a derived source never
  delays a step.

### 3. Type 16, rhythm (derived)

Header as SPEC-084 §1; `grid` = the grid of the newest type-1 frame the estimate used (so its age
says how fresh the estimate is); `flags` bit 0 = the clock was valid. Payload (little endian, 24 B):

| offset | field | type | meaning |
|---|---|---|---|
| 0 | `bpm_x100` | u16 | tempo × 100, 0 = none |
| 2 | `confidence` | u8 | 0–255 (below) |
| 3 | `state` | u8 | 0 no music, 1 searching, 2 locked, 3 held (music paused < 4 s, the last lock kept) |
| 4 | `next_beat_tsf_us` | u64 | the next predicted beat on the TSF line (µs) |
| 12 | `period_us` | u32 | the beat period now |
| 16 | `beat_index` | u32 | counts beats since the lock began; a new lock starts again at 0 |
| 20 | `board_index` | u8 | the board whose onsets drove it, in the order the service first saw them (its MAC in `/analysis`); 255 = combined (reserved) |
| 21 | reserved | 3 × u8 | 0 |

Payload 24 B, frame 43 B. Sent at every type-1 frame of the chosen board (~23/s) while
the state is not 0, and once a second in state 0.

### 4. The tempo tracker (tempo module)

- **Onset strength:** the type-1 frame's onsets give 4 blocks × 4 bands every frame (10.7 ms
  blocks, 93.75 Hz). Per block, `o = 1.0·f_low + 1.0·f_lowmid + 0.6·f_mid + 0.3·f_high` (flux in
  dB; the weights favour kick and snare, inference to tune on recordings), a block lost with its
  frame counts 0. The blocks are placed on the grid (grid × 2 + block index in quarter steps of
  the 2 048-sample hop), so the line is in board time, not arrival time.
- **The board:** the one with the largest onset contrast (standard deviation of `o` over 10 s over
  its mean) among boards with a valid clock, re-chosen at most every 30 s and only for 3 dB more
  contrast. Input `rhythm_board` (a MAC) fixes it. With one board, that board. Boards are not
  combined in this spec (their arrival times differ by up to ~15 ms, more than a block).
- **Tempo:** every frame, the autocorrelation of the last 8 s of `o` (mean removed, half-wave
  rectified), lags 60–200 BPM, weighted by a log-Gaussian prior centred at 120 BPM, σ one octave
  (Ellis 2007; the prior settles half/double ambiguities towards 80–160). The peak's lag is refined
  by parabolic interpolation; with 93.75 Hz blocks one lag step at 120 BPM is 1.3 BPM, the
  interpolation brings it under 0.5 BPM (inference; tests measure it). A new tempo replaces the
  old only when it has won 2 s in a row, or 1 s for a tempo within 4 % (drift).
- **Phase and the next beat:** a causal comb (Davies & Plumbley; BTrack's cumulative score): each
  block's score is `o` plus the best score one period back (±10 %, log-Gaussian), and the next beat
  is predicted one period after the last score peak. `next_beat_tsf_us` is that block's time on the
  TSF line (the grid's `frame_start_us` arithmetic of SPEC-084 §4).
- **Confidence:** the autocorrelation peak over the median of the searched lags, mapped 1.0 → 0 to
  3.0 → 255, smoothed over 2 s. `locked` from 128 for 4 s, back to `searching` under 64 for 2 s.
  Quiet music in a room reaches only 50–90, as does a room without a beat (measured 2026-12-14);
  what tells them apart is each window's own estimate: within ±2 % for 10 s (noise wanders off
  within 7.5 s), which locks from 48 and lets go under 32 for 2 s.
- **Music or not:** music starts when LAeq (type 4) is 6 dB over the room's background and ends
  after 5 s under 3 dB over it, or when no type-1 frame came for 1 s. The background is the lowest
  type-4 L90 of the last hour, at most 45 dB: the board's L90 covers only 60 s, so steady music
  becomes its own L90 within a minute (measured: LAeq − L90 ≈ 1 dB). A pause under 4 s keeps the
  lock (`held`): the beat keeps being predicted, the screen keeps pulsing dimmer.
- Cost: an 750-point autocorrelation 23 times a second, under 1 % of one core of the screen host
  (inference; measured on it).

### 5. Home Assistant

- `live-sound`'s Home Assistant package (new, `ha_packages`, rendered only with `analysis: true`):
  a `rest` sensor `sensor.live_sound_tempo` reading `/analysis` every 10 s: state the BPM rounded
  (unknown when not `locked`), attributes `confidence` (0–1), `state`, `board`. Long-term
  statistics on (`state_class: measurement`, unit `BPM`). HA never sees the beat.
- Pocket's Media page may show the BPM in its format line (SPEC-068), from this sensor.

### 6. The client (`client.js`)

- `live-core.js` `decodeMessage` today returns null for a type above 4: it decodes 16–31 as the
  header plus `body` (the bytes after it), and type 16's fields from `body` when it holds at least
  24 B. `worker.js` keeps type 16 in its newest-wins slots (everything except types 2 and 3 goes
  there), which is right for rhythm.
- `status()` keeps counting **type 1 only**: a running analysis service must not make a dead room
  look `live`.
- `rhythm()` → `null` or `{ bpm, confidence, state, periodMs, nextBeatAt, beatIndex, ageMs }`;
  `nextBeatAt` in the page's `performance.now()` time: receipt − age + (next beat − frame start),
  rolled forward by whole periods to the next one in the future. The page draws a beat when
  `performance.now()` passes `nextBeatAt − displayLagMs` (card option `display_lag_ms`, default 0;
  open question 1).
- A rhythm frame older than 1 s is not used; `rhythm()` then returns `null` (the views treat it as
  no music).

### 7. Media screen: the Rhythm view

- Id `rhythm`, option "Rhythm" (pl "Rytm", de "Rhythmus"), switch
  `input_boolean.<prefix>_view_rhythm`, Pocket chip "Rhythm", order after Sound and before Listening.
  **Available** only with `live_feed` set, while something plays and `rhythm()` has been `locked`
  or `held` in the last 10 s. Not in the idle round.
- **Left** (fixed slots): the tempo in large type (200 px, the number alone, e.g. `118`), "BPM"
  small beside it as the level view's "dB"; under it one bar of the confidence (no words), drawn in
  the view's orange in every state, and the number in `--ink` in every state (Amendment 1: first
  drawn dimmed to `--ink3` while searching; the owner found it faded beside the coloured grid and
  wheel and wanted no transparency); the line under the bar says it is still searching; no music: `—`.
- **Right: the rhythm wheel** (prior art: Toussaint's rhythm necklaces, *The Geometry of Musical
  Rhythm*; the fixed "now" of the Music Animation Machine). A circle (diameter 560 px) is one bar of
  four beats; a hand turns once per bar, in time with the predicted beats; four beat ticks, the one
  the hand passes lights in the accent for 120 ms. Every onset of the last four bars is a dot at its
  phase in the bar, on one of three rings (bass inside, middle, treble outside), size from its
  strength, fading with its age. A steady groove draws a still figure; a fill, a break or a new
  groove shows as dots off the figure. The bar's first beat is the lock's beat 0 (no downbeat
  detection: the figure is stable, its rotation arbitrary; open question 3).
- At most 3 accent flashes a second (a beat over 180 BPM lights every second tick); reduced motion:
  the hand and the flashes stop, the dots stay.

### 8. Floor plan: the beat pulse on relief

- Card option `sound_modes_beat` (boolean, default false); the media screen's dashboard sets it on
  its Sound map view. With the feed's rhythm `locked`, relief's lead-level map brightens on each
  predicted beat by at most 8 % of its range, decaying in 150 ms; `held` at half that. Like the lead's glow and the hit's ringing (SPEC-087), the
  pulse is scaled by the bass loudness: nothing at 35 dB, full at 75 dB, so quiet music leaves the relief calm. The measured
  wave (SPEC-087 Amendment 4) is unchanged: it still starts on measured bass onsets, not on beats.
- The look's flash rule (no more than 3 a second) holds: above 180 BPM every second beat.

## Devices

| role | required | tested | assumed |
|---|---|---|---|
| screen host | SPEC-064's PC running live-sound's relay | — | Debian 13, Python 3.13, numpy from Debian |
| boards | one or more audio-sensor boards sending type 1 with onsets (SPEC-084) | — | the ES8311 board too, once it runs the onset firmware |

## Integrations

- `rest` (core) for `sensor.live_sound_tempo`.
- Host: `python3-numpy`; the human reruns `sudo ANALYSIS=1 ./install.sh` in `services/live-sound/`.

## Inputs

`live-sound` (example values fictional):

| name | type | default | example |
|---|---|---|---|
| `analysis` | bool | false | true |
| `analysis_port` | int | 8125 | 8125 |
| `rhythm_board` | string (MAC) | none (auto) | `aa:bb:cc:dd:ee:10` |
| `screen_host` | string (host) | none; required with `analysis` (the `rest` sensor's address) | `screen-host.local` |

`media-screen`: the view needs no input beyond `live_feed`. `floorplan`: `sound_modes_beat`
(card option). `media-screen`: `display_lag_ms` (input, int ms, default 0), passed to the deck and,
on its Sound map, to the plan; `floorplan`: `display_lag_ms` (card option, default 0).

## Provides

- `sensor.live_sound_tempo` (BPM; attributes `confidence`, `state`, `board`): `additive-only`.
- Wire formats, in `docs/COMPATIBILITY.md`, `additive-only`: the derived type range 16–31 and type
  16's payload; the relay's `/publish` (loopback only) and its source id; `/analysis` JSON
  (`{"tempo": {bpm, confidence, state, board, age_ms}}`, new keys per module); the client's
  `rhythm()`.
- `media-screen`: view id `rhythm` in `input_select.<prefix>_view` and `input_boolean.<prefix>_view_rhythm`
  (both lists `additive-only` already).
- `floorplan`: card options `sound_modes_beat`, `display_lag_ms` (`additive`, then `stable`).

**Consumes:** live-sound's `/live` (types 1, 4); media-screen consumes `client.js` `rhythm()`.

## Artifacts and ownership

| artifact | layer |
|---|---|
| `components/live-sound/host/live_analysis/` (service, tempo module, recorder, replay), its systemd unit, `install.sh` change | catalog; copied to the home's `services/live-sound/` (instance, `kind: host`) |
| relay `/publish` and age for derived frames (`live_relay/server.py`, `slots.py`) | catalog, host (as the relay) |
| `client.js` `rhythm()` | catalog, served by the relay |
| `components/live-sound/templates/` HA package with the `rest` sensor | managed |
| media-screen Rhythm view, its translations, the view helpers' new option | managed |
| floorplan `sound_modes_beat` | managed |

## Compatibility

- Additive everywhere: without `analysis` nothing is installed and the relay's `/publish` has no
  client; old clients ignore type 16 (SPEC-084: an unknown type is ignored); the view is not
  available without `live_feed`.
- `UPGRADE.md`: live-sound (the optional service, `ANALYSIS=1`, the `screen_host` input),
  media-screen (the new view, on by default but available only with the feed), floorplan (the
  option).

## Notices

None in this spec. (Inference: the analysis' health is visible in `/health`; a "live-sound analysis
is down" notice is worth adding once a second analysis depends on it.)

## Tests

- **pytest, tempo module:** synthetic onset lines (clicks at 60, 90, 120, 150, 180 BPM, with jitter
  ±5 ms, missing blocks, and a quieter off-beat) → tempo within 0.5 BPM in ≤ 6 s and the predicted
  beats within ±1 block of the true ones; a tempo change 100 → 130 BPM followed within 3 s; a
  half/double case resolves to the prior's octave; silence → `no music`, a 3 s pause → `held`, 5 s
  → `no music`; board choice and its 30 s hold.
- **pytest, relay:** `/publish` from loopback accepted, from another peer address 403 (whatever the Host header); a type 1–4 on `/publish` refused and counted; derived frames
  slot per (source, type), newest wins; age from the clock line; `INT32_MIN` with no gateway record for 1 s and outside −0.5 s … +5 s;
  `/health` shows the publisher.
- **node --test, client:** types 16–31 decode (type 16's fields with ≥ 24 B); `status()` stays `down` with only derived frames; `nextBeatAt` from receipt, age and next beat, rolled
  forward; stale after 1 s.
- **Replay:** a 10-minute recording of the home's feed (the recorder) replayed through the module
  in CI as a fixture only if the owner agrees to commit it (it is levels, not audio); else a
  synthetic one.
- **Cards:** the view's availability; slots constant across searching / locked / no music; ≤ 3
  flashes a second; reduced motion; relief pulse off by default.
- **catalog_check**, render tests for the HA package.
- **Bench (after a go-ahead):** ten tracks of known tempo (the reference from the file by aubio):
  within 2 % after 8 s in at least 8 of 10; a click track at the speaker and the screen filmed at
  240 fps: the pulse within ±30 ms of the click with `display_lag_ms` set.

## Out of scope

- Downbeat and metre (4/4 assumed for the wheel), swing ratio, tempo per track in Home Assistant
  (HA's statistics give it later), beats on the Atom's LED strip (the strip analyses on the board,
  SPEC-043).
- Combining boards for onsets; the other analyses of the proposal (their own specs, as views).

## Open questions

1. The media screen's display lag is still unmeasured (SPEC-084 open question 1); `display_lag_ms`
   is 0 until the bench measures it.
2. Port 8125 for `/analysis`, or serve it through the relay (one port, but the relay then carries
   JSON from another process)? Proposed: its own port.
3. Downbeat: the wheel's rotation is arbitrary; a later step could take beat 1 from the bass
   onsets' pattern (inference: kick on 1 and 3 in most pop).
4. (settled 2026-12-14: the transport's session agrees to `/publish`, the range 16–31 and the
   age rule; its review is folded into §2 and §6.)

## Amendment 1 (2026-12-14): empty states, the bar's grid

- **Status:** approved 2026-12-14 by the owner, in session ("Zatwierdzam, implementuj").
- **Source:** the home owner, 2026-12-14, after seeing the Rhythm view live: "every view should have
  an empty state when its information is unavailable, preferably saying why, instead of switching
  itself to Now playing: that pattern is bad and confusing"; "I missed a real-time view of the
  rhythm: bars or something"; "detect the BPM from songdata.io or other sources and set it beside
  the BPM measured in the room". Picks: an onset strip; the idle rotation skips empty views;
  GetSongBPM's API (withdrawn the same day, A1.3).

### A1.1 Empty states (media-screen, all views; changes SPEC-067's availability)

- A view is **offered** when its switch (`input_boolean.<prefix>_view_<id>`) is on, plus a
  structural precondition: Rhythm needs `live_feed`, Sound map the floor plan card. A view is
  **filled** when it has data now (today's `availableViews`).
- A chosen view (`input_select.<prefix>_view`, a swipe or a Pocket chip) stays on screen while it is
  offered, filled or not. An unfilled view shows its **empty state**: the view's frame and slots as
  when filled (layout rule: nothing jumps), the visual area dimmed to `--ink3`, and one line in the
  view's main slot saying why, from a fixed list per view (en, de, pl):

  | view | reason (en) |
  |---|---|
  | Lyrics | Nothing is playing · No lyrics found for this track |
  | Sound | Nothing is playing |
  | Rhythm | No live sound from the microphones · Nothing is playing · Too quiet to hear the beat · Listening for a steady beat |
  | Genres | No listening hours yet |
  | Vinyl | No record is playing |

  Rhythm's reasons come from the feed and the tracker: no type-1 frame (`status()` not `live`);
  nothing playing; tracker state `none` while something plays (under the level rule of §4);
  `searching`. While searching, the wheel shows the dots without the hand and the grid fills
  (A1.2): the empty state is still a live picture.
- **Rotation** (the rotation helper on, or the idle round) walks only filled views, as today: an
  empty view is skipped, never shown by the clock. A swipe steps through offered views (filled or
  not), so the owner can reach a view to see why it is empty.
- Pocket's chips already list the views that are switched on (`sensor.<prefix>_screen`'s `views`),
  not the filled ones (checked in implementation): they are the offered views, unchanged. Pocket has
  no data to dim an empty one, so it does not.

### A1.2 Rhythm view: the bar's grid (replaces the onset strip, 2026-12-14)

- First built as a strip of the last 4 s of onsets scrolling left; the owner saw it live: "I do not
  like this scrolling spectrogram, I expected something else", and picked a drum machine's grid.
- Left column, under the tempo and its confidence bar (both 640 px wide); the wheel alone on the
  right at 560 px (the owner, 2026-12-14, after seeing it under a 440 px wheel on the right: both
  halves filled; the grid reads as the tempo's detail). 16 steps (4 beats of 4, the beats
  set apart by a wider gap), three rows (treble on top, bass at the foot, as a mixer reads). A
  cell's ink is the sum of the last four bars' onsets that fell on that step (larger when stronger,
  the oldest bar counting half), against its row's strongest step and squared, so the groove's
  steps stand out from scattered hits (first drawn against a fixed sum: every cell a mid grey); a
  row whose strongest step holds under two full hits stays fainter. The bass row in the accent,
  the others in `--ink2`. A steady groove draws a still pattern, as the wheel does, but read like a
  drum machine.
- The step "now" is in is outlined in the accent while the beat is trusted (held: at half); while
  searching the cells fill (they need a period and a predicted beat) without the outline; no beat:
  the empty cells. Reduced motion: no outline.
- **Onsets are peaks** (the wheel's dots and the grid's cells; found on the screen: every block of
  steady music counted, the wheel filled with dots): an onset is a block whose flux stands 1.5
  spreads over its band's running mean (EMA, α 0.02), at least 2 dB, and not within 90 ms of the
  band's last onset.
- **After the owner saw it live (2026-12-14):** "the left side is crowded, hard to read", "it
  lags or jumps", "one palette for the squares and the wheel; the orange was nice".
  - The grid is 108 px high, its foot level with the wheel's; empty cells fainter (8 %).
  - A step under a quarter of its row's strongest is not drawn: a stray hit, not the groove (the
    busy treble left every cell grey).
  - One colour: the cells and the wheel's dots in the accent, the rows and rings told apart by
    their place; the step "now" is outlined in `--ink2` (an accent outline vanished on accent
    cells).
  - The wheel and the grid read a **smoothed beat**: a clock on its own period, pulled toward the
    tracker's prediction over about 400 ms; further off than half a beat (a new lock) it jumps.
    The cells ease toward new values over about 250 ms. The number and the confidence bar still
    read the tracker. (Inference: the jumps were the prediction's corrections, each moving the
    hand and every dot at once; not measured.)
  - **Fixed colours** (the owner, after the accent went grey with a grey cover: "fixed colours, more
    visible; they blend in from a distance"): the view has its own orange, not the cover's accent:
    `#c8560a` on a light page (4.2:1), `#f59a4a` on a dark one (≥ 6.8:1), chosen by the page's
    luminance. Cells, dots, the lit tick and the confidence bar use it. A drawn cell is at least 40 %
    opaque; dots are larger (6–18 px) with a 25 % floor as they age; the hand is 6 px in `--ink`.
  - **One hue per band** (seen live, all orange: "the colours are still too alike to tell apart"):
    the same in the grid's rows and the wheel's rings. Chosen from four sketches: "B as a good
    direction (blue, orange bass), but we need a third colour; two blues blend from a distance":
    bass orange, middle green, treble blue (light page `#c8560a`, `#23864a`, `#2a64b0`, each ≥ 4.2:1;
    dark `#f59a4a`, `#5fcf8a`, `#6fa6f0`).
    A cell's opacity runs 25–100 % with its strength again (a 40 % floor made every cell alike); a
    step under 40 % of its row's strongest is not drawn (a quarter still lit most cells).

### A1.3 Reference BPM (withdrawn 2026-12-14)

- Withdrawn by the owner before implementation: "we must be careful with access to getsongbpm; in
  another session we decided to keep to the information available now, which needs no API". The
  Rhythm view shows only what the room measures; no track's title or artist leaves the home for it.

### Compatibility, notices, tests

- Homes keep every view; the visible change is that a chosen view no longer jumps to Now playing.
  `UPGRADE.md`: the empty states. No notice kinds change.
- Tests: rotation (`lib/rotation.test.mjs`): a chosen empty view stays, rotation skips it, a swipe
  reaches it; each view's empty state keeps its slots (cards test); the grid's cells
  from synthetic frames (the grid's steps and the peak rule); screenshots of every empty state for the PR.

### Open questions (Amendment 1)

5. (withdrawn with A1.3.)

## Amendment 2 (2026-12-15): the bar's grid on the wheel, the beat counted, the track on top

- **Status:** the owner asked for a better Rhythm view and chose **B** of two sketches, 2026-12-15
  ("B"). Sketch A kept the wheel's dots and moved a larger grid into a chart slot.
- **Why:** the grid and the wheel's dots drew the same onsets twice. The wide middle of the screen
  stayed empty. The confidence bar and the track's progress were two orange bars that read alike.
  The track line sat at the foot, while Spectrum and Key spectrum have it on top.

![A2: Rhythm](SPEC-085-assets/a2-rhythm-wheel.png)

- **The wheel** (560 px, at x 1200) is A1.2's grid folded into a circle: 16 steps on three rings,
  with the bass inside and the treble outside. The steps start at the top and run clockwise, and
  each beat's four steps are set apart by a wider gap. A cell's strength, colour, easing and
  stray-hit rule are A1.2's; an empty cell is a faint `--ink3`. The step now is outlined in `--ink`
  (held: dimmer), and the hand turns as before. The onset dots and the four beat ticks are gone:
  the cells are the onsets.
- **Left column:**
  - **The track** on top: title at 64 px over artist at 44 px, as Spectrum's.
  - **The tempo** at 220 px, left-aligned.
  - **A counter of the bar's four beats** under the tempo. The beat now is filled in the view's
    orange (held: dimmer). Searching, no beat or reduced motion: none is filled.
  - **The track's progress:** a neutral bar 880 px wide at y 600, with the elapsed and total times
    under it.
- **No confidence bar.** Searching is said by the empty state's reason, which takes the counter's
  slot (the counter hides while the view is empty).
- **No SPEC-092 footer:** Rhythm lays out its own track line, as Spectrum does. `track_footer:
  false` no longer changes Rhythm.
- Spectrum and Key spectrum, which are built on Rhythm, keep their wheel and grid.
- **Tests:** the counter follows the step's beat, none is lit while searching or with reduced
  motion; the track line and progress are filled; Spectrum and Key spectrum have neither; the
  layout's CSS; the slots stay the same through every state.
