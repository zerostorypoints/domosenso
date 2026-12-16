# Reference key (SPEC-095) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** live-sound takes the player's clean signal (a Roon zone into an ALSA loopback on the
screen host), finds the key from it, and media-screen shows that key where it is live, naming its
source ("player" or "room").

**Architecture:**
- A capture module reads the reference device with `arecord`, only while the loopback's playback
  runs.
- A chroma module turns PCM into one 12-class chroma per 2 s landscape slot.
- The existing HMM tracker, with a parameter set of its own, gives `key_ref`.
- The landscape publishes `key_ref`, `chroma_ref` and `music_ref`, and the analysis publishes a
  `reference` object.
- Home Assistant joins the zones, exposes `sensor.live_sound_reference` and raises
  `live-sound.reference_silent`.
- media-screen prefers `key_ref` per column and labels the source.

**Tech Stack:** Python 3.13 + numpy (host), `arecord` (alsa-utils), Jinja2 HA packages, ES-module
cards (node test runner), pytest.

**Spec:** `.ai/specs/SPEC-095-2026-12-16-reference-key.md` (approved 2026-12-16).

## Global Constraints

- No new Python dependency on the host: numpy and the standard library only. Capture goes through
  an `arecord` subprocess.
- The capture never fixes the loopback's format:
  - open only while `/proc/asound/<card>/pcm0p/sub0/status` is `RUNNING`;
  - use that substream's `hw_params` (format, rate, channels);
  - close when the playback closes.
- Chroma:
  - bins 55 Hz–2 kHz, nearest semitone, triangular weight in cents (1 at 0, 0 at ±50);
  - bins under 110 Hz at half weight;
  - a per-track tuning offset applied from 20 s into the track, reset by a track start;
  - silence is under −60 dBFS RMS: no chroma.
- Reference states: `off` (no device), `idle` (device, no playback), `live` (columns arriving),
  `silent` (playback open, under −60 dBFS for 10 s).
- `agree` is null under 30 s of columns that have both keys.
- Every existing landscape field keeps its meaning. `music` and `cells` stay "what the room heard".
- Source labels: "player" for `key_ref` and "room" for `key`, in en, de and pl. Room runs are
  drawn lighter than player runs.
- Notice `live-sound.reference_silent`:
  - class warning, severity low, attention glance;
  - raised when `reference_with` has played for 2 minutes and the reference is `idle` or `silent`.
- No home names, rooms or entity ids in the catalog. Examples are `media_player.living_room` and
  `media_player.analysis_reference`.
- Benchmark targets (stage 1):
  - the right key in ≥ 70 % of tracks;
  - right or close (fifth, relative, parallel) in ≥ 90 %;
  - median first key ≤ 15 s;
  - no carried-over key;
  - a known whole-scale modulation shown within 20 s.

## Review Focus

1. **A sample-rate change mid-session** (Roon switches 44.1 → 96 kHz between tracks; the loopback
   closes and reopens). Expected: the capture restarts with the new `hw_params` and the columns
   continue. Test in Task 3.
2. **A Roon restart or ungroup while playing** (the playback closes without the track ending).
   Expected: the capture closes cleanly, the state goes to `idle`, and no exception reaches the
   service loop. Test in Task 3.
3. **A track switching source** (reference columns for the first half only). Expected: the strip
   shows player runs, then lighter room runs, and the track's key label names the source of the
   key it shows. Test in Task 6.
4. **Hi-res input** (192 kHz S32). Expected: decimation keeps 55 Hz–2 kHz intact and CPU stays
   small. Test in Task 2.
5. **Reference-only columns** (the boards are offline). Expected: the output column exists with
   `music` 0 and `music_ref` 1, and the views count it as music for the key. Tests in Tasks 4
   and 6.

---

### Task 1: Tracker parameter sets

**Files:**
- Modify: `components/live-sound/host/live_analysis/harmony.py`
- Test: `tests/test_live_analysis_harmony.py`

**Interfaces:**
- Produces:
  - `@dataclass(frozen=True) class KeyParams` with fields `beta: float`, `clarity_full: float`,
    `change_p: float`, `fifth_cost: float`, `show_p: float`, `first_p: float`,
    `hold_columns: int`, `gap_columns: int`;
  - `ROOM_KEY = KeyParams(...)` holding today's values (2.0, 0.3, 0.00025, 0.5, 0.8, 0.6, 6, 2);
  - `REF_KEY = KeyParams(beta=4.0, clarity_full=0.3, change_p=0.00025, fifth_cost=0.5, show_p=0.8, first_p=0.6, hold_columns=4, gap_columns=2)`.
    These are starting values; Task 8 fits them.
  - `tracked_keys(chromas, slots, starts=(), params: KeyParams = ROOM_KEY) -> list[int | None]`.

- [ ] Test: `test_reference_params_show_a_key_sooner` uses the `in_key(9, False)` stretch with
  noise 0.2.
  - With `REF_KEY` the key `9` shows live within 10 columns.
  - With `ROOM_KEY` it does not show before column 8.
  - Every existing tracker test passes unchanged (they use the default).
- [ ] Run it: FAIL (`KeyParams` undefined).
- [ ] Implement the dataclass and thread `params` through `_likelihood` and `tracked_keys`. Keep the
  `KEY_*` module constants as aliases of `ROOM_KEY`'s fields for readers.
- [ ] Run `uv run --project . pytest -q tests/test_live_analysis_harmony.py`: all pass.
- [ ] Commit `live-sound: the key tracker's settings as parameter sets, room and reference (SPEC-095)`.

### Task 2: Chroma from PCM

**Files:**
- Create: `components/live-sound/host/live_analysis/reference_chroma.py`
- Test: `tests/test_live_analysis_reference_chroma.py`

**Interfaces:**
- Produces:
  - `decimation(rate: int) -> int`: the integer factor bringing `rate` nearest to 11 025–12 000 Hz.
    44100 → 4, 48000 → 4, 96000 → 8, 192000 → 16.
  - `class PcmChroma(rate: int)`:
    - `.feed(mono: np.ndarray, wall_end: float) -> None`, with float samples in [−1, 1] at `rate`;
    - `.take(slot: int) -> np.ndarray | None`: the 12-class shares for 2 s slot `slot`, or None
      for silence or no data;
    - `.level_dbfs(seconds=3.0) -> float | None`;
    - `.track_start() -> None`: resets the tuning.
  - Frames: 4096 points at the decimated rate, hop 2048, Hann window. Decimation is an FIR
    low-pass at 0.4 × the new Nyquist, then every n-th sample (`np.convolve` with a windowed-sinc
    of 63 taps).

- [ ] Tests (synthetic sine sums at 44.1, 48 and 192 kHz):
  - `test_a_triad_lands_on_its_classes`: A, C♯, E at 220/277.2/329.6 Hz. Classes 9, 1 and 4 hold
    ≥ 80 % of the shares.
  - `test_bass_under_110_hz_counts_half`: A1 55 Hz alone against A3 220 Hz alone at equal
    amplitude. Class 9's raw sum for 55 Hz is about half that for 220 Hz (0.4–0.6).
  - `test_detuned_by_30_cents_is_corrected_after_20_s`: an A major scale 30 cents sharp.
    - Before 20 s, shares leak into class 10 (≥ 15 %).
    - After 20 s, class 9 holds as much as at zero detune (±5 %).
    - `track_start()` resets the offset.
  - `test_silence_has_no_chroma`: −70 dBFS noise. `take()` is None and `level_dbfs` is about −70.
  - `test_192k_keeps_low_notes`: 82.4 Hz (E2) at 192 kHz lands on class 4.
- [ ] Run them: FAIL (module missing).
- [ ] Implement.
- [ ] Run them: PASS.
- [ ] Commit `live-sound: chroma from the reference's PCM (SPEC-095)`.

### Task 3: Capture and the reference state

**Files:**
- Create: `components/live-sound/host/live_analysis/reference.py`
- Test: `tests/test_live_analysis_reference.py`

**Interfaces:**
- Consumes: `PcmChroma` (Task 2); `tracked_keys` and `REF_KEY` (Task 1).
- Produces:
  - `parse_device(device: str) -> tuple[str, int, int] | None`:
    - `"hw:Loopback,1,0"` → (card name, capture device, subdevice);
    - a loopback's playback side is device 0 when capture is 1, and the reverse.
  - `playback_params(proc_root: Path, card: str, pcm: int) -> dict | None`:
    - `{"format": "S32_LE", "rate": 44100, "channels": 2}` when the status reads `state: RUNNING`;
    - else None.
  - `class Reference(device: str | None, wall=time.time, proc_root=Path("/proc/asound"), spawn=<arecord launcher>)`:
    - `.poll(now_wall: float) -> None`, about once a second;
    - `.state -> str` (`off|idle|live|silent`);
    - `.rate -> int | None`;
    - `.columns: dict[int, np.ndarray]` (slot → chroma, pruned with the landscape's ring);
    - `.music(slot) -> float` (0–1);
    - `.level_dbfs() -> float | None`;
    - `.track(start_wall: float)`, which passes through to `PcmChroma.track_start` and records the
      start.
  - `spawn(params) -> object` with `.read(nbytes) -> bytes` (non-blocking, may return b"") and
    `.close()`. The real one runs
    `arecord -q -D <device> -t raw -f <format> -r <rate> -c <channels>` with stdout set
    non-blocking. Tests pass a fake.
  - A card's name maps to its index through `/proc/asound/cards`.

- [ ] Tests, with a fake `proc_root` tree and a fake spawn that yields a 440 Hz sine:
  - `test_closed_playback_opens_nothing`: state `idle`; spawn not called.
  - `test_running_playback_opens_with_its_params`: spawn called with S32_LE / 44100 / 2; state
    `live` after 2 s of data; `columns` gains the slots.
  - `test_rate_change_reopens`: the status goes closed, then RUNNING at 96000. The old process is
    closed, a new one opens at 96000, and the columns continue.
  - `test_playback_closing_mid_track_goes_idle`: no exception; state `idle`; process closed.
  - `test_silent_after_10_s_under_minus_60`: state `silent`.
  - `test_no_device_is_off`.
- [ ] Run: FAIL.
- [ ] Implement.
- [ ] Run: PASS.
- [ ] Commit `live-sound: the reference capture, opened only while the loopback plays (SPEC-095)`.

### Task 4: Landscape, results and the service

**Files:**
- Modify: `components/live-sound/host/live_analysis/landscape.py`, `service.py`, `__main__.py`
- Test: `tests/test_live_analysis_landscape.py`, `tests/test_live_analysis_service.py`

**Interfaces:**
- Consumes: `Reference` (Task 3).
- Produces:
  - `Landscape(..., reference: Reference | None = None)`. `Landscape.track(start)` also calls
    `reference.track(start)`.
  - `results()` adds, per 4 s column:
    - `key_ref` (int | None), from `tracked_keys(ref chromas, ref slots, starts, REF_KEY)`;
    - `chroma_ref` (`chroma_chars` encoding);
    - `music_ref` (0–1).
  - An output column exists when the room or the reference has a slot in it. A reference-only
    column reads `cells` zero, `loudness` null, `music` 0, `key` null, `chord` null.
  - `Analysis.results()["reference"]` =
    `{"state", "device", "rate", "level_dbfs", "key", "agree"}`. `agree` is the share of the
    current track's columns (since the last start) with both keys where `key == key_ref`; it is
    null under 30 s of such columns.
  - `__main__`: `--reference-device` (default `$REFERENCE_DEVICE`, empty: none).
  - The service's tick calls `reference.poll` once a second.

- [ ] Tests:
  - `test_reference_columns_carry_key_ref_and_music_ref`;
  - `test_a_reference_only_column_keeps_the_room_fields_empty`;
  - `test_agree_needs_30_s_and_counts_matching_columns`;
  - `test_track_start_reaches_the_reference`;
  - service: `/analysis` has `reference.state == "off"` without a device.
- [ ] Run: FAIL.
- [ ] Implement.
- [ ] Run the whole live-sound suite: `uv run --project . pytest -q tests/test_live_analysis_*.py`.
  PASS.
- [ ] Commit `live-sound: key_ref, chroma_ref and music_ref in the landscape, the reference in /analysis (SPEC-095)`.

### Task 5: Install, the package, the manifest, the notice

**Files:**
- Modify:
  - `components/live-sound/host/install.sh`;
  - `components/live-sound/host/*.service` (only if the unit needs the `audio` group:
    `SupplementaryGroups=audio`);
  - `components/live-sound/templates/package.yaml.j2`;
  - `components/live-sound/component.yaml`;
  - `components/live-sound/notices.yaml`;
  - `components/live-sound/translations/{en,de,pl}.json`;
  - `components/live-sound/README.md`;
  - `components/live-sound/UPGRADE.md`.
- Test: `tests/test_live_sound_render.py`, plus the notices test that covers `notices_judged`
  (find it with `grep -l room_check tests/`).

**Interfaces:**
- Inputs:
  - `reference_device` (str, null);
  - `reference_zone` (entity_id, null);
  - `reference_with` (entity_id, null).
- `sensor.live_sound_reference`:
  - a rest sensor on `$.reference` from the existing 10 s resource;
  - state `value_json.reference.state` (unknown when the field is missing);
  - attributes `device`, `rate`, `level_dbfs`, `key`, `agree`.
- The landscape sensor's `json_attributes` gain `key_ref`, `chroma_ref` and `music_ref`.
- Automation `live_sound_reference_join`, only when both zones are set:
  - trigger: `reference_with` to `playing`;
  - condition: `reference_zone` is not in `group_members`;
  - action: `media_player.join` with `entity_id: reference_with` and
    `group_members: [reference_zone]`.
- `notices_judged`: add `live-sound.reference_silent` when `reference_with` is `playing` with
  `last_changed` ≥ 2 min ago and `sensor.live_sound_reference` is `idle` or `silent`.
- install.sh: `REFERENCE_DEVICE` goes into a new `analysis.env`. A `hw:Loopback,*` device writes
  `/etc/modules-load.d/live-sound-loopback.conf` (`snd-aloop`) and runs `modprobe snd-aloop`.

- [ ] Tests:
  - the render has the sensor, the attributes and the automation (exact trigger and action as
    above);
  - no automation without `reference_zone`;
  - the notice appears for playing ≥ 2 min with `idle`, and not for `live` or for 1 min;
  - `catalog_check --strict` passes the manifest and the notice kind.
- [ ] Run: FAIL.
- [ ] Implement, including the README section "Reference signal" (the human steps from the spec)
  and the UPGRADE note.
- [ ] Run the render tests and `uv run --project . python tools/catalog_check.py --strict`: PASS.
- [ ] Commit `live-sound: the reference's inputs, sensor, join automation and notice (SPEC-095)`.

### Task 6: media-screen prefers key_ref and names the source

**Files:**
- Modify:
  - `components/media-screen/cards/lib/landscape.js` (`parseLandscape`, `isMusic`, `trackKey`,
    `columnKey`, `keyRuns`, `nowFacts`);
  - `components/media-screen/cards/media-screen-views.js` (the key line about line 2345, the
    Track landscape strip about line 1430, Key spectrum's label about line 2376);
  - `components/media-screen/translations/{en,de,pl}.json`;
  - Pocket's translations and its listening view, if they render these labels
    (`grep -rn "key_now\|track_landscape" components/pocket/cards`);
  - `components/media-screen/README.md`;
  - `components/media-screen/DESIGN.md`, if present.
- Test: the media-screen node tests for `lib/landscape.js` and the views
  (`ls tests/*landscape*.mjs tests/*views*.mjs`).

**Interfaces:**
- `parseLandscape` returns:
  - `keyRoom` (the old `key` list);
  - `keyRef` (from `key_ref`);
  - `key[i] = keyRef[i] ?? keyRoom[i]`;
  - `keySource[i]` (`"player"`, `"room"` or null);
  - `musicRef` (list).
- `isMusic(L, i)` is true when `music` or `musicRef` exceeds `MUSIC`.
- `trackKey`, `keyRuns` and `nowFacts` carry `source`:
  - a run splits where the source changes;
  - `trackKey` returns the source of its winning votes (the majority source among them).
- Translation keys `card.views.key_source.player` ("player" / "Player" / "odtwarzacz") and
  `card.views.key_source.room` ("room" / "Raum" / "pokój").
- Label format: `"<key> · <source>"`, for example "A major · player".
- Strip: room runs at 55 % of the run's fill alpha. Player runs keep today's fill.

- [ ] Tests:
  - `parseLandscape` merges `key_ref` over `key` and sets `keySource`;
  - a track with player columns, then room columns, yields two runs with sources `player` and
    `room`;
  - `nowFacts` gives `source`;
  - the views' key line renders "A major · player" (en);
  - reference-only columns count as music;
  - sensors without `key_ref` render exactly as before (snapshot of today's output).
- [ ] Run: FAIL.
- [ ] Implement.
- [ ] Run the node tests and the media-screen render tests: PASS.
- [ ] Commit `media-screen: the key from the player where live, every key label names its source (SPEC-095)`.

### Task 7: Checks, the prototype on the test instance

- [ ] `bash tools/check-all.sh`. All steps pass, except `ha-check`, which needs the local Docker
  image; say so if it is missing.
- [ ] Hand the branch to the coordinator session for the dev render, the NUC install
  (`REFERENCE_DEVICE=hw:Loopback,1,0`) and the deploy, with the owner's go-ahead typed there.
  Restart the Kiosk Ramka per memory.
- [ ] Read back on production:
  - `sensor.live_sound_reference` is `live` while the player's Roon zone plays;
  - the landscape has non-null `key_ref`;
  - the kiosk's key line names "player".
  Screenshot the kiosk.

### Task 8: Benchmark and fit

**Files:**
- Create: `components/live-sound/measure/key_benchmark.py` (a tool, not run by the service)
- Create: `.ai/specs/SPEC-095-assets/benchmark-2026-12.md`

- [ ] The tool:
  - input: a track list (path, published key, modulation times);
  - plays each track through Home Assistant's Roon `play_media`, for 80 s or the whole track;
  - records the reference's raw PCM on the screen host with `arecord` beside the service (a
    second reader on the loopback's capture, same params), plus the landscape every 3 s;
  - writes a per-track table: key, first-key delay, carried key, modulation delay.
- [ ] Compile about 30 tracks from the home's Roon library, with keys from sheet music or two
  agreeing sources, at least 5 of them with a known modulation. Show the list to the owner. Run it
  after their typed go-ahead (about 45 minutes of playback).
- [ ] Fit `REF_KEY` offline on the recordings by grid search (beta, show_p, hold_columns) against
  the targets. Re-run live with the fitted values.
- [ ] Below target: stop, and write SPEC-095's stage-2 amendment (CNN) for approval.
- [ ] Commit the fitted values, the results file and an Amendment in SPEC-095 with the numbers.
