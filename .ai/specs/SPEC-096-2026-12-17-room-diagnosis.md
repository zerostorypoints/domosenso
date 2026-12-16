# SPEC-096: Room diagnosis from the reference signal

- **Status:** draft 2026-12-17
- **Source:**
  - The owner of the first home, 2026-12-16: compare the three sources (player, pre-out, room). Draw
    conclusions about how the room sounds and what the amplifier adds. Compare setups (theirs and a
    friend's) and changes to the room's acoustics. Asked what conclusion they want: "Wszystko".
  - The research note sent to the owner on 2026-12-16, on what a key difference between source and room
    means and which acoustic and psychoacoustic studies apply.
  - 2026-12-17: "rozpisz specyfikację C".
- **Builds on:**
  - SPEC-095: the reference signal, `key_ref`, `chroma_ref`, `agree`.
  - SPEC-090 and SPEC-091: the room curve between boards, and its before/after comparison.
  - SPEC-088: boomy notes.
  - SPEC-093: the room source.

## Goal

The home learns what its room does to the music while it plays normal music: no sweep, no test tone,
no measuring session.

With a reference (SPEC-095), live-sound has the same music twice: as the player sends it, and as each
board hears it in the room. The difference between the two is the room, the speakers and the
microphone. Today we can only see the room's effect *between boards* (SPEC-090). With the reference it
becomes *absolute*: against the source.

The home gets four things:

1. **The note gain map.** How much louder or quieter each note arrives than it was sent.
   - Per note in the bass: 39 notes, A0–B3.
   - Per pitch class in the boards' chroma band: 12 classes.
   - This turns "boomy notes" from relative (one note against its neighbours) into absolute (a note
     against the source). It also explains a key the room gets wrong: the room adds weight to these
     classes.
2. **The transfer function from music.** For each board, against the reference:
   - In the bass, as a measuring system does it:
     - complex H1 per note;
     - coherence (which notes to trust);
     - the delay.
     - This is SPEC-090's method, with the reference as the first channel.
   - Above 300 Hz, magnitude only, in the 31 third-octave bands:
     - the level difference averaged over music;
     - the correlation of the two level envelopes as its measure of trust.
3. **Perceptual chroma for the boards (virtual pitch).**
   - A board's bass bins (type 2, up to 300 Hz) go through a subharmonic summation. The ear hears a
     bass note whose fundamental the room or the speaker lost. The microphone's chroma does not.
   - Comparing the plain and the perceptual chroma with `chroma_ref` separates two cases: the ear
     hears it differently, or only the microphone measures it differently.
4. **A fingerprint and a comparison.**
   - The above is kept per horizon: `now`, 10 minutes, and `long`, kept since a reset.
   - It can be marked "before" and compared with "after", the way SPEC-091 does it.
   - It can be exported as one JSON file. With that, the owner can compare two setups: theirs and a
     friend's, or before and after an acoustic panel.

**Placement test:**
- Home Assistant offers nothing that measures a room from music. Measurement tools (REW, Smaart)
  need a session and a calibrated microphone at one spot.
- A second home with live-sound and a reference gets the same diagnosis.
- So this is a live-sound capability, in the catalog.

## What a difference means (the reasoning the measures follow)

```mermaid
flowchart LR
  A["Player (Roon)<br/>reference, SPEC-095"] -->|"later: SPEC D"| B["Pre-out<br/>DAC, volume, tone"]
  B --> C["Speakers + room<br/>modes, reverb, noise"]
  C --> D["Boards<br/>mics, 31 bands, chroma, bass bins"]
  A -. "note gain, H1, coherence, delay" .-> D
  A -. "same, SPEC D: the amplifier alone" .-> B
  B -. "same, SPEC D: speakers + room alone" .-> D
```

- **A room does not change pitch.**
  - In the linear part, it changes level and phase per frequency.
  - So the ear hears the same key in the room as in the file. A key the boards get wrong is
    a measurement artefact, not a perception.
  - The key alone is too weak a statistic for diagnosis, so this spec measures what is under it.
- **Room modes** (below the Schroeder frequency, about 150–250 Hz in living rooms; inference):
  - single notes rise or fall by up to ±10–15 dB;
  - this tilts the chroma towards some pitch classes;
  - shown by the note gain map.
- **Reverberation** smears chords in time:
  - it lowers the envelope correlation and the bass coherence;
  - it barely changes the averaged gain.
- **Noise and talk** lower coherence and correlation without changing the gain.
- **Nonlinear distortion** adds harmonics:
  - the 3rd is a fifth, the 5th a major third;
  - so it would pull a key towards its dominant or its relative.
  - It cannot be measured through the room against reverb. It belongs to SPEC D (the pre-out against
    the player).
  - Here it is only a hypothesis to check in the confusion counts: are the boards' key errors a fifth
    or a relative more often than chance would give?

### The literature the measures lean on

| Topic | Source | Use here |
|---|---|---|
| Tonal hierarchy, key profiles | Krumhansl & Kessler 1982 | the key tracker; why key perception survives timbre changes |
| Virtual pitch | Terhardt 1974, 1979; Hermes 1988 (subharmonic summation) | the perceptual chroma |
| Audibility of resonances | Toole & Olive 1988, JAES | which note gains matter: a threshold by Q and level |
| Room modes in listening rooms | Fazenda, Avis, Davies: JAES 2005, 2007; JASA 2015 | thresholds for modal decay and Q changes; grading a mode as audible or not |
| Critical bands, loudness | Glasberg & Moore 1990 (ERB); Zwicker, ISO 532-1 | from a dB difference to an audible one; masking of neighbouring notes |
| Room parameters | ISO 3382-1, ISO 3382-2 | RT, EDT, C50, C80: named, not measured here (out of scope) |
| Dual-channel measurement with program material | H1 estimator, coherence (Bendat & Piersol) | the transfer function, as SPEC-090 already does |

The year and venue of the Fazenda papers are recalled, not checked against the papers. The builder
reads the papers before using their thresholds.

## Devices

- **Required:**
  - SPEC-095's reference: a Roon zone into the screen host's loopback;
  - one or more boards with the SPEC-092 firmware: type 1 with chroma, type 2 bass bins.
- **Recommended:** calibrated boards (SPEC-093 offsets). The gain map is in dB SPL against dBFS, so
  only a calibrated board gives absolute numbers. An uncalibrated board still gives the shape (each
  note against the others).
- **No firmware change.**
  - The bass measure uses type 2's complex bins; above 300 Hz type 1's band levels.
  - Finer data above 300 Hz (raw audio from a board) would need firmware. That is out of scope and
    stays with the viz-latency work.

## Integrations

None new. The analysis service on the screen host, and Home Assistant's REST sensor.

## How it is computed

### Alignment

- The reference is stamped with the screen host's wall clock (SPEC-095).
- The boards' type 2 windows are cut on their shared TSF grid (SPEC-090).
- The offset between the two clocks, plus Roon's latency between grouped zones, is unknown. It is
  found from the music itself:
  - the reference's onset envelope against the board's (type 1 onsets), cross-correlated over 30 s:
    a coarse offset to ±25 ms;
  - then the phase slope of the bass cross-spectrum: a fine delay, as SPEC-090's `delay_ms`.
- The offset is kept and re-checked every 5 minutes. A jump over 50 ms restarts the `now` horizon.

### Bass, per board (≤ 300 Hz)

- From the reference PCM, cut windows like type 2: 6 kHz, 4096 points, the boards' window.
- Use them on the board's grid, shifted by the offset.
- Accumulate S_xx, S_xb and S_bb per bin, where x is the reference and b the board:
  - H1 = S_xb / S_xx;
  - coherence γ² = |S_xb|² / (S_xx · S_bb).
- Per note A0–B3 (39 notes), as SPEC-090: the gain in dB and the coherence.
- Gain is reported only where γ² ≥ 0.6. Under that, the note is "not enough data".

### Bands above 300 Hz, per board and for the room source

- Third-octave levels of the reference (the same 31 bands as type 1), every 2 s slot.
- Board level minus reference level, averaged over music slots:
  - a median, so a door or a voice does not move it;
  - this is G_band in dB.
- The Pearson correlation of the two level series over the horizon is ρ_band, the band's trust.

### The note gain map per pitch class

- Inside the boards' chroma band (200 Hz–5 kHz):
  - the boards' chroma against `chroma_ref`, cut to the same band (SPEC-095's chroma is 55 Hz–2 kHz,
    so the overlap is 200 Hz–2 kHz);
  - the median of log(room share / reference share) per class, over music slots with a clear
    reference key;
  - this gives 12 values in dB.
- Below 200 Hz, the 39 bass notes above give the same map in finer detail.

### Perceptual chroma (stage 2 of this spec)

- A subharmonic summation over type 2's bins (≤ 300 Hz):
  - for each candidate note A0–B3, the weighted sum of the bins at its harmonics 1 to 5;
  - weight h⁻⁰·⁸⁴ (Hermes 1988);
  - fold the result to pitch classes.
- Then add it to the board's chroma as the "bass" part:
  - the board's own chroma starts at 200 Hz, so this adds information;
  - it does not replace any.
- It is checked against `chroma_ref` on SPEC-095's benchmark set. It is kept if the room's `agree`
  rises. It stays a diagnosis value otherwise.

### Key confusions

- Per track with a clear `key_ref`, count the room key's relation to it: same, fifth up, fifth down,
  relative, parallel, other.
- Kept per horizon. This is where a distortion or mode bias would show (inference).

## Inputs

| name | type | default | example | note |
|---|---|---|---|---|
| `diagnosis` | bool | `true` with a reference | `false` | turns the measures off; without `reference_device` nothing runs |

Nothing else. The boards and the reference are already in SPEC-090, SPEC-093 and SPEC-095.

## Provides

- **`sensor.live_sound_room_diagnosis`**, `additive-only`.
  - State: `none` (no reference) | `listening` | `ready`.
    - It is `ready` after 10 minutes of music with a live reference and ≥ 8 bass notes at γ² ≥ 0.6.
  - Attributes, kept under 16 KB:
    - `horizon`: now | long;
    - `minutes`;
    - `offset_ms`;
    - `notes`: 39 names;
    - `boards`: per board:
      - `mac`;
      - `bass_db[39]`;
      - `bass_coherence[39]`;
      - `delay_ms`;
      - `bands_db[31]`;
      - `bands_rho[31]`;
      - `classes_db[12]`;
      - `calibrated`;
    - `room`: the same fields for the room source (SPEC-093), bands and classes only;
    - `confusions`: counts per relation;
    - `compare`: as SPEC-091; null without a mark.
- **`input_button.live_sound_room_diagnosis_mark`** and **`input_button.live_sound_room_diagnosis_clear`**,
  `additive-only`: "before" and "end".
  - These are separate from SPEC-091's buttons. A home may want to compare the room curve and the
    diagnosis at different times.
  - Open question 3 asks whether to share them.
- **`GET /room/diagnosis.json`** on the analysis service, `stable`. It returns:
  - the long horizon in full (more than the sensor's 16 KB);
  - the component's version;
  - the boards' calibration state;
  - no home names: MACs and band numbers only.
  - This is the file two setups compare.

**Consumes:**
- `sensor.live_sound_reference` (SPEC-095);
- the boards' offsets, through SPEC-093's push.

## Artifacts and ownership

| artifact | layer |
|---|---|
| `host/live_analysis/diagnosis.py` and changes to `service.py`, `reference.py` (cut type-2-like windows and third-octave levels from the reference) | managed (host code, `install.sh`) |
| `templates/package.yaml.j2`: the sensor, two buttons, their automations | managed |
| `component.yaml`: input, provides | managed |
| A comparison tool `measure/diagnosis_compare.py`: two JSON files in, a table and a PNG plot out | managed (catalog tool; run by hand) |
| A media-screen view | not in this spec: see open question 1 |

## Compatibility

- Additive. A home without `reference_device` sees `state: none` and nothing else changes.
- `UPGRADE.md`, live-sound: "optional, needs SPEC-095's reference; rerun install.sh, render".

## Notices

None. The diagnosis is something the owner looks at, not a condition that needs attention.
`live-sound.reference_silent` (SPEC-095) already covers a reference that hears nothing.

## Tests

Synthetic, in pytest, without hardware:
- **A known filter:**
  - the reference PCM through a filter: +9 dB at 49 Hz with Q 8, −6 dB at 2 kHz, a 12 ms delay, as a
    board's type 2 bins and type 1 bands;
  - expected: `bass_db` within 1 dB at the mode, `delay_ms` within 2 ms, `bands_db` within 1 dB.
- **Noise:** white noise added to the board at −10 dB lowers γ² and ρ, and leaves the gains within
  1.5 dB.
- **Alignment:** a 180 ms clock offset is found to ±25 ms by the onsets and refined by the phase. A jump
  of 80 ms restarts `now`.
- **Virtual pitch:** harmonics 2 to 5 of E1 (41.2 Hz) without the fundamental give class E as the top of
  the perceptual chroma. The plain chroma does not.
- **Confusions:** a room key always a fifth above `key_ref` counts as "fifth up".
- **The JSON export:**
  - it validates against a schema;
  - it holds no entity id or name;
  - two exports compare in the tool, which plots the difference.
- **Package:** a render test for the sensor, the buttons and the 16 KB size, with 8 boards.
- `catalog_check --strict`.

On the home's production (with the owner's go-ahead):
- 30 minutes of normal music;
- the bass notes where SPEC-088 finds boomy notes should show the highest `bass_db`;
- a panel or a moved board shows in `compare`.

## Out of scope

- **Room parameters** (RT60, EDT, C50, C80, ISO 3382). They need an impulse response. From music it is
  only an estimate, and the bass H1 here is in 1.46 Hz bins over 0.68 s windows, too short for decay.
  - A later amendment may add modal decay per note from the bass bins' envelopes after a note stops
    (Fazenda's thresholds), if the data supports it.
- **The amplifier's own effect** (A↔B): SPEC D, the pre-out input. This spec's code takes any reference
  device, so SPEC D adds a second reference, not new maths.
- **Correcting the room** (EQ): the diagnosis says where. What to do is the owner's call.
- **Raw audio from the boards** (firmware).

## Open questions

1. **A view.** The data first, a view after the owner has seen it?
   - Proposal: an amendment with a "Room vs player" media-screen view and the matching Pocket view
     (house rule: every new view also goes into Pocket).
   - In the view: the 39-note bar of gains, faded by coherence, and the 12 classes as a ring.
2. **Alignment accuracy** is inference.
   - Whether the board onsets and the reference onsets give ±25 ms in a reverberant room is to be seen
     on the first recordings.
   - Fallback: the bass phase alone, over a wider search.
3. **Shared or own before/after buttons** with SPEC-091.
4. **Calibration.** The gain is absolute only for calibrated boards. Should an uncalibrated board be
   left out of the export, or kept and marked?
5. **Comparing two homes.** The export compares like with like only if both homes play similar music
   and place their boards alike. The tool will say so, but cannot check it. Is a shared playlist part
   of the method?

Verified:
- type 2 carries complex bass bins on a TSF grid (SPEC-090 uses them);
- type 1 carries 31 bands and chroma;
- the reference gives PCM at the player's rate (SPEC-095, recorded on 2026-12-16).

Inference: the alignment method, the virtual-pitch gain for the key, the mode ranges for living rooms.
