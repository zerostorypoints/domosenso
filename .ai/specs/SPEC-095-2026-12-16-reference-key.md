# SPEC-095: a reference signal for live-sound, and the key from it

Status: approved 2026-12-16 (the owner, typed: "Akceptuje, buduj"), with open question 2 decided: the views show where the key came from.
Source: the owner, 2026-12-16 (in Polish). The key from the room was too often wrong, and the owner
asked for a better method. Of the options laid out to the owner, the owner chose two: "option 1 + 2
working in parallel and complementing each other". Option 1 is better analysis of the room
microphones; option 2 is the player's clean signal on the screen host. The owner also asked for a
later step: "a connection from the amplifier's pre-out to the NUC". The owner then picked the order
"1": the reference from the player first, the hardware later.

This spec is part B of four:

- **A:** a better key from the microphones;
- **B:** the reference signal and the key from it (this spec);
- **C:** diagnostics comparing the reference with the room;
- **D:** the hardware for the pre-out.

## Goal

The screen host gets the music as the player sends it, before the amplifier and the room. From it,
the analysis finds the key and its changes. The key comes sooner and is more often right than the
key from the room. Wherever the reference is live, the views show it. Where it is not live, they
show the room's key as today: a player outside the reference's reach, a radio, a turntable without
a pre-out.

The reference is one input, whatever feeds it:

- **today:** a Roon zone that plays into an ALSA loopback on the screen host;
- **later (D):** a USB audio interface on the amplifier's pre-out.

Swapping one source for the other is a matter of configuration. The analysis does not change.

**Placement test:**

1. Home Assistant has no audio analysis. Its Roon integration only groups zones.
2. Any home with live-sound's screen host and a Roon Core can use it, through a Roon Bridge on the
   screen host when the Core runs elsewhere. A home with a pre-out and an audio interface can use
   it the same way. So it goes into live-sound.
3. What is this home's: the player zone's name and the loopback zone's name. These go in the
   home's inputs.

## What was measured (2026-12-16, one home, read-only unless marked)

| test | result |
|---|---|
| 11 tracks with published keys, played through Roon, key from the room | the right key in 2 of 11. In 9 of 11, the previous track's key was carried over (fixed by the SPEC-092 Amendment "a new track starts the key again"). The rest were close keys: the dominant, or the parallel major/minor |
| Grouping the player's Roon zone with a zone on the screen host (owner's go-ahead) | done through Home Assistant's `media_player.join` (Roon integration). Both zones then reported each other in `group_members` and the same title; `media_player.unjoin` undid it. The screen host's zone plays the same stream in sync, at the source rate (44.1 kHz on the test track, S32 in the loopback) |
| 10 s of that zone, recorded from `snd-aloop` | real signal: peak −1.4 dBFS, RMS −16.6 dBFS. Krumhansl-Kessler over the 10 s: **A major, r = 0.84**, which is the published key of "Here Comes the Sun". The room needed 37 s for the same key |
| After two restarts of the Roon Core, the screen host's output stayed unavailable until enabled by hand in Roon (Settings → Audio) | a Roon restart can drop the reference. See Notices |

Published results (from the research note to the owner; inference marked):

- Template methods on clean audio score about 50–60 % exact.
- Learned models (a CNN; madmom's `CNNKeyRecognitionProcessor`) score 68–80 % exact.
- Local key needs about 8–15 s of context.
- Reverb costs little. A weak low end costs a lot. The boards' chroma covers 200 Hz–5 kHz, with
  under one bin per semitone below 400 Hz. Our inference is that this, not the profile, is why the
  room's key is weak.

## Approaches considered

1. **The reference through the existing chroma pipeline: chroma from PCM, the same HMM tracker.**
   - No new dependency: numpy is already on the host.
   - It gives a key in 10–15 s on clean audio (measured once, above).
   - The tracker's evidence weight is tuned for clean chroma.
   - **Chosen as stage 1.**
2. **A learned key model (CNN) on the reference.**
   - The best published accuracy.
   - It needs madmom or Essentia on the host's Python 3.13. Inference: madmom 0.16 does not build
     there without patches, and Essentia's wheels are uncertain.
   - **Stage 2,** only if stage 1 misses the targets in Tests. The module boundary below lets it
     replace stage 1's key without touching anything else.
3. **Key from a metadata database.**
   - Gives one key per track and no changes, about 70 % right (inference).
   - Spotify's audio features are closed to new apps.
   - Rejected: it does not answer the owner's question, which is about key changes inside a track.

## Data path

```mermaid
flowchart LR
  P[Player's Roon zone] -- Roon group, same stream --> Z[Reference zone<br/>on the screen host]
  Z --> L[ALSA loopback<br/>snd-aloop]
  X[Later, D: amplifier pre-out<br/>USB audio interface] -.-> C
  L --> C[reference.py<br/>capture, 2 s columns of chroma]
  C --> K[tracked_keys<br/>clean-chroma weights,<br/>same track starts]
  R[Boards, room chroma] --> K2[tracked_keys<br/>room]
  K --> S[landscape: key_ref, chroma_ref]
  K2 --> S2[landscape: key, chroma]
  S --> V[media-screen views<br/>key_ref where live, else key]
  S2 --> V
  S --> RS[sensor.live_sound_reference]
```

## Changes, by component

### live-sound: the analysis service

1. **Capture** (`live_analysis/reference.py`, new):
   - Reads the device named by `REFERENCE_DEVICE` in `analysis.env`.
   - Uses `arecord` as a subprocess, raw on stdout, so no new Python dependency is needed.
   - **With a loopback**, the capture side must not set the format:
     - The analysis opens the capture only while the loopback's playback side is RUNNING, read from
       `/proc/asound/<card>/pcm0p/sub0/status`.
     - It opens with the playback's format, rate and channels, read from its `hw_params`.
     - It closes when the playback closes.
     - So Roon is never limited to a rate the analysis chose. If the capture opened first, it would
       fix the loopback's rate.
   - **With a capture device** (D): it opens at the device's native rate, and the rate is part of
     the device setting.
   - Stereo is mixed to mono. The signal is decimated to about 11–12 kHz (the source rate's integer
     divisor nearest it).
2. **Chroma:**
   - 4096-point frames at the decimated rate, hop half a frame.
   - Bins 55 Hz–2 kHz mapped to 12 classes by nearest semitone, with a triangular weight in cents
     (as the boards' map), and bins under 110 Hz at half weight.
   - A per-track tuning offset in cents is taken from the strongest bins and applied from 20 s
     into the track. It is reset by a track start.
   - One chroma per 2 s column, on the same slots as the landscape. A column whose RMS is under
     −60 dBFS counts as silence and has no chroma.
3. **Key:**
   - `tracked_keys` with a parameter set for clean chroma: its own `KEY_BETA` and the clarity it
     treats as full, starting values to be fitted on the benchmark (Tests).
   - It uses the same track starts (`/landscape/track`), and a pause in the reference starts again
     as today.
   - The function stays the one tracker, with its constants moved into a parameter set (builder's
     call): the room's set as today, the reference's its own. Part A then retunes the room's set
     without touching the reference's. Stage 2 would add a `key_model` that returns per-column
     likelihoods for the same HMM.
   - Built on the branch that carries the SPEC-092 Amendment "a new track starts the key again"
     (`/landscape/track`, `tracked_keys(..., starts=)`), after it is merged.
4. **Columns when the room has none** (builder's call, recorded here): the reference keeps its
   own ring of 2 s columns on the landscape's slots. An output column exists when either the room
   or the reference has one. Where only the reference has one, the room fields read as a gap does
   today (`cells` zero, `loudness` null, `music` 0, `key` null), and the new `music_ref` (0–1)
   says the reference played. So `music` and `cells` keep their meaning: what the room heard.
5. **Results:**
   - `/analysis` gains a `reference` object:
     - `state`: `off` (no device set), `idle` (device set, no playback), `live` (columns arriving),
       `silent` (playback open, under −60 dBFS for 10 s);
     - `device` and `rate`;
     - `level_dbfs` (the last 3 s);
     - `key` (now, 0–23 or null);
     - `agree`: of the current track's columns with both keys, the share where the room's key equals
       the reference's (null under 30 s). It is a first diagnostic for part C, not a judgement.
   - The landscape (SPEC-092) gains, per 4 s column:
     - `key_ref`: the reference key, or null where the reference had no column;
     - `chroma_ref`: the same encoding as `chroma`.
6. **install.sh:**
   - `REFERENCE_DEVICE` goes into a new `analysis.env`. In an existing file it is added by hand, as
     with `ROOM_CURVE_REFERENCE`.
   - For a `hw:Loopback,…` device it also writes `/etc/modules-load.d/live-sound-loopback.conf`
     (`snd-aloop`) and loads the module. Today the module is loaded by hand and would not survive a
     reboot.

### live-sound: the package

- **Inputs:**
  - `reference_device`;
  - `reference_zone`: the Roon zone on the screen host;
  - `reference_with`: the player's Roon zone it joins.
- **A new automation, with `reference_zone` and `reference_with`:**
  - When `reference_with` starts playing and `reference_zone` is not among its `group_members`,
    it calls `media_player.join`.
  - It never unjoins.
  - It re-joins after Home Assistant or Roon restarts, on the next play.
- `sensor.live_sound_reference` comes from the `reference` object.
- The landscape sensor's attribute list gains `key_ref`, `chroma_ref` and `music_ref`.

### media-screen

- **Track landscape and the footer line** (`lib/landscape.js` `trackKey`, `columnKey`,
  `keyRuns`): use `key_ref` for a column where it is not null, else `key`.
  - The track's key and the strip read the reference wherever it was live.
  - **The source is shown** (the owner, 2026-12-16: "the views should show where the key comes
    from, especially for a later comparison of sources"):
    - every key label (the footer line, Track landscape's key, Key spectrum's key) names its
      source after the key, in the screen's language: "player" (`key_ref`) or "room" (`key`);
    - in the key strip, runs from the room are drawn lighter (or hatched) than runs from the
      player, so a track that switched source shows where;
    - the words go into media-screen's translations (en, de, pl) and Pocket's.
- **Key spectrum:** still draws the room's chroma, because it shows what the room hears. Its key
  label follows the rule above.
- Pocket reads the same library, so it follows.

## Inputs (live-sound)

| name | type | default | example | note |
|---|---|---|---|---|
| `reference_device` | str | null | `hw:Loopback,1,0` | the capture device on the screen host (`REFERENCE_DEVICE` in install.sh); null: no reference |
| `reference_zone` | entity_id | null | `media_player.analysis_reference` | the Roon zone that plays into the loopback; with a pre-out (D), null |
| `reference_with` | entity_id | null | `media_player.living_room` | the player's Roon zone the reference joins |

## Provides (live-sound)

| id | stability | note |
|---|---|---|
| `sensor.live_sound_reference` | additive-only | state off / idle / live / silent; attributes device, rate, level_dbfs, key, agree |
| `sensor.live_sound_landscape` attributes `key_ref`, `chroma_ref`, `music_ref` | additive-only (SPEC-092's sensor) | new fields; existing ones keep their meaning |
| automation `live_sound_reference_join` | additive-only | joins `reference_zone` to `reference_with` on play |

Consumes: the two Roon zones named in the inputs (`media_player`, Roon integration). media-screen
consumes the new attributes through the landscape sensor it already reads.

## Artifacts and layers

- **Managed:** the package and the host code.
- **Instance:** the inputs.
- **Outside Home Assistant:** `analysis.env` and the modules-load file are written once by
  install.sh, and the home owns them after that.

## Human steps

- Load the loopback with install.sh.
- In Roon (Settings → Audio) enable the loopback's playback device and name it.
- If the Core runs on another machine, install Roon Bridge on the screen host first.
- Put the zone's entity in the inputs.

## Compatibility

Nothing breaks:

- A home without `reference_device` sees `reference.state: off` and no new attribute values.
- The views fall back to `key`.
- `UPGRADE.md` gets a note for live-sound and media-screen: optional, and these are the steps.

## Notices

One new kind, `live-sound.reference_silent`:

- class: warning; severity: low; attention: glance.
- **When:** `reference_with` has been playing for 2 minutes while the reference is `idle` or
  `silent`.
- **Facts:** the zone names and since when.
- **Actions:**
  - "the reference zone is not in the group": joining is offered by the automation;
  - "the output is disabled in Roon": the human step above.
- **Why:** two Roon restarts on 2026-12-16 left the output disabled without a sign.

## Tests

- **pytest, with synthetic signals:**
  - capture opens only while the playback runs, with its format, and closes with it;
  - chroma of synthetic chords and scales, with a 30-cent detune corrected;
  - `key_ref` in the landscape;
  - `agree`;
  - the states off, idle, live, silent;
  - the join automation's template;
  - media-screen's `trackKey` preferring `key_ref`.
- **The benchmark (pass mark for stage 1).** How it runs (builder's calls):
  - The agent compiles the track list from the home's Roon library and the published keys, and
    shows it to the owner before playing.
  - It is played once on the test instance (production, with the owner's go-ahead for the time it
    plays in the room), each track's first 80 s, the modulating ones whole: about 45 minutes.
  - The reference's raw audio is recorded during that run (on the screen host, then deleted after
    fitting), so the parameters are fitted offline and re-checked without playing again.
  - The pull request is finished when the targets below are met on that recording and on the
    live run of the final parameters.
- **The benchmark's set and targets:**
  - The 2026-12-16 series repeated with the reference, extended to about 30 tracks with published
    keys, including at least 5 with a known modulation.
  - It is played through the reference zone. The keys come from sheet music or from a source
    agreed by two sites.
  - Targets:
    - the right key in at least 70 % of tracks;
    - the right or a close key in at least 90 %;
    - median first key at most 15 s from the track's start;
    - no carried-over key;
    - a known whole-scale modulation shown within 20 s.
  - Under the targets: stage 2 (CNN), as its own amendment.
- `catalog_check`, `ha-check` (where the local Docker allows) and render tests for both packages.

## Out of scope; open questions

**Out of scope:**

- Part A (the microphones).
- Part C: diagnostics, the transfer function from the reference to the room, comparing homes.
- Part D: the pre-out hardware.
- Any firmware change.
- Spotify on a player that is not a Roon zone: no reference until D. The room's key stays.

**Open questions:**

1. Should the reference stay grouped all the time? The default: join on play, never unjoin. A Roon
   group changes what the Roon app shows (the zone reads "Player + reference") and starts playback
   a few hundred ms later. Verified: the group plays in sync. Inference: the start delay is Roon's
   multi-device start.
2. ~~Should the views say where the key came from?~~ Decided 2026-12-16: yes (above).
3. Whether to keep the screen host's "System Output" zone, which Roon re-enabled. It is not
   needed. Default: leave it to the human.

## Amendment 2026-12-17: the benchmark and the fitted key

- The benchmark ran on 31 tracks (`SPEC-095-assets/benchmark-2026-12.md`). Live, with Krumhansl &
  Kessler, beta 4, show_p 0.8, it found the right key in 65 % of tracks and the right or a close key
  in 84 %, with a median first key at 10.3 s. The room microphones found 42 % and 81 % in the same
  run. It missed the 70 % / 90 % targets.
- Four of the misses took the dominant for the key, on the reference and in the room alike. Offline,
  Albrecht & Shanahan's (2013) profile with beta 8 and show_p 0.7 reached 79 % / 93 % / 6.9 s.
  `REF_KEY` now uses it: `KeyParams.profile`, with Krumhansl & Kessler still the room's default.
  The live re-run met the targets: 77 % right, 90 % right or close, median 9.3 s, no capture lost in
  7 format changes. Stage 2 (CNN) is not needed.
- C1 was seen live: Roon sends the zone each track's own format, and a capture still open refused
  it. The capture now lets go within milliseconds of the playback leaving RUNNING: a 2 ms guard
  thread and SIGKILL.
- Not met: 5 tracks with a known modulation time. No source gives one. The two modulating tracks
  were followed (B → C# → D#, C# → A#m), but the delay was not measured.
