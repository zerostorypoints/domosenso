# SPEC-080: Several audio-sensor boards in one area

- **Status:** approved 2026-12-11 (the owner, in session)
- **Source:** a home owner, 2026-12-11: five boards in one listening room (one between the
  speakers, one behind each speaker, one at each side wall's first-reflection point). audio-sensor
  0.5.0 refuses the second board with `duplicate area: <area>` (`templates/package.yaml.j2`).

## Goal

A home can place more than one audio-sensor board in the same Home Assistant area. Each board has a
**label** that names it wherever the area named it until now: the music source select's option,
`sensor.music_source`'s state, and the names of the board's helpers. A home that sets no label sees
nothing change: the label defaults to the area.

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant offers areas, not positions inside an area; the select's options are this
   component's own.
2. Any home that measures one room from several places (stereo listening rooms, a sensor near and
   far from a source) needs it: **the component**.
3. The positions and their labels are the home's inputs.

Why the area was unique: the select's options and the alias lookup map were keyed by the area, so
two boards in one area would collide. The key becomes the label; nothing else needs the area to be
unique (the hostname, the device file and the ids already come from `room` and `id_prefix`, which
stay unique).

## Devices and integrations

None new. Any board the component supports (`m5stack-atom-echos3r`, `esp32-s3-im73d122`), in any mix.
Several PDM boards on one Wi-Fi network: each streams nothing over the network (it publishes
sensors only), so five boards add five ESPHome API connections and no audio traffic (inference from
the package: no `voice_assistant`, no `media_player`).

## Inputs

One new optional field per `sensors` item:

| field | type | default | note |
|---|---|---|---|
| `label` | str | the item's `area` | unique across `sensors`; the select option, `sensor.music_source`'s state, the prefix of the board's helper names |

Example (fictional, demo home):

```yaml
sensors:
  - {room: lounge, area: Lounge, music: true, label: "Lounge · centre"}
  - {room: lounge-left, area: Lounge, board: esp32-s3-im73d122, label: "Lounge · behind left"}
  - {room: lounge-right, area: Lounge, board: esp32-s3-im73d122, label: "Lounge · behind right"}
```

Render checks:

- `duplicate area: <area>` is replaced by `duplicate label: <label>` (two items whose labels are
  equal, the default included: two boards in one area without labels still fail, now with a message
  that says to set `label`).
- `label` must not be `—` (the no-sensor option).
- `room` stays unique, as today.

## Provides

No new entity. Changed meaning, compatible with every existing home because `label` defaults to
`area`:

| id | change | stability |
|---|---|---|
| `input_select.audio_sensor_music_source` | options are the boards' labels (were their areas); order unchanged | stable (values equal for a home without labels) |
| `sensor.music_source` | state is the selected board's label; new attribute `area`, the board's area | additive-only (attribute added) |
| `sensor.<id_prefix>_spl_offset` | attribute `area` unchanged; new attribute `label` | stable, additive attribute |
| per-board helpers (`input_number.<id_prefix>_spl_offset`, `input_boolean.<id_prefix>_spl_calibrated`, `input_text.<id_prefix>_spl_note`, the strip helpers and automations) | friendly names start with the label (were the area); ids unchanged | stable (ids) |
| assistant binding `audio_source` | name falls back to `label` before `area` when `friendly_name` is absent | additive |

Consumes: nothing new. The Ramka's settings header prints `sensor.music_source`'s state as "the
music sensor in **{area}**": with a label it prints the label. Wording stays; a label such as
"Lounge · behind left" reads correctly there (inference; checked on the demo render).

## Artifacts and ownership

| artifact | layer | change |
|---|---|---|
| `templates/package.yaml.j2` | managed (rendered package) | key by label, new checks, attributes |
| `templates/music-strip.lang.yaml.j2` | managed | section titles use the label |
| `templates/assistant-bindings.yaml.j2` | managed | label in the name fallback |
| `esphome/device.yaml.j2` | instance, written once by `add` | header comment names the label; `area:` stays the HA area; with a label and no `friendly_name`: `friendly_name: Audio sensor <label>` (amended, below) |
| `component.yaml` | catalog | `label` input; provides notes |
| `README.md`, `UPGRADE.md` | catalog | several boards per area; the error message changed |

## Compatibility

A home without `label` renders byte-for-byte the same files except the new `area` attribute of
`sensor.music_source` and the new `label` attribute of `sensor.<id_prefix>_spl_offset`. No home
changes its inputs; no bridge is needed. A select state saved before the change is a label equal to
the area, so the choice survives. `UPGRADE.md` gets an entry under the next unreleased version; the
version number and the release are the maintainer's call. `docs/COMPATIBILITY.md` adds one line
under audio-sensor: the select's options are labels, defaulting to areas.

## Tests

- pytest (`tests/test_audio_sensor_render.py`): a home without labels renders as before (golden);
  two boards in one area with labels render two options, two lookup keys and both attributes;
  two boards in one area without labels fail with `duplicate label`; a label of `—` fails.
- `catalog_check`, `tools/check-all.sh`; `ha-check` on the demo home's render (config valid);
  `esphome-check` unchanged (the device template changes a comment).
- Staging: none for this home. The owner's production prototype (dev render, `--allow-dirty`, after a
  go-ahead) shows the select with the labels before the pull request.

## Out of scope

- Using several boards together: an average, a sum, a per-position comparison, room acoustics from
  several points (the room-acoustics design of 2026-11-22 is a separate spec).
- Time alignment between boards, synchronised capture, a combined spectrum.
- A per-board EQ or response profile in the Ramka (the Ramka's profiles stay per home).

## Open questions

- Should the Ramka's header say "sensor" rather than "in {area}" once labels exist? The current text
  reads acceptably with a label (inference); a wording change is a Ramka translation change, not
  part of this spec.
- Load with five boards: `automation.audio_sensor_music_spectrum_rate` sets only the selected board
  to `fast`, and the board a source change leaves goes back to `normal` (the manifest's note). The
  others stay at their own select, `normal` after a boot, so the spectrum sensors of four boards
  publish about five times a second each. Whether the recorder exclusion and the HA event bus take
  that without notice is inference; the prototype measures it.

## Amendments during implementation (2026-12-11)

- The device template sets `friendly_name: Audio sensor <label>` for a labelled board without a
  `friendly_name`: otherwise five boards in one area would all be named "Audio sensor <area>" in
  Home Assistant. Existing thin files are not rewritten.
- The demo home keeps one board per area: its inputs feed many other tests and the demo's
  dashboards. Several boards in one area are covered by pytest (`labelled_living_room` in
  `tests/test_audio_sensor_render.py`, the device test in `tests/test_instance_templates.py`).

## Amendment 1 (the offset sensor names its board's spectrum)

- Status: draft 2026-12-11, for the maintainer's approval. Source: the floor plan's sound maps
  (SPEC-028 Amendment 8), which read every audio-sensor board of a space at once and need each
  board's own SPL offset. They find a board by its spectrum entity (the placed device's
  `sensor.*_spectrum`); `sensor.<id_prefix>_spl_offset` names an area and a label, and several
  boards now share an area, so neither links an offset to a board exactly.
- **Change:** `sensor.<id_prefix>_spl_offset` gains the attribute `spectrum`: the entity id of
  that board's spectrum sensor, the same id the package already reads for it (the `entities`
  input's `spectrum`, else the guessed id).

  | id | change | stability |
  |---|---|---|
  | `sensor.<id_prefix>_spl_offset` | new attribute `spectrum` (an entity id) | stable, additive attribute |

- **Why an attribute, not a match on `label`:** exact. A label is free text that the floor plan
  would have to find in a device name; the entity id is what the floor plan already holds for the
  placed device.
- **Compatibility:** additive. A home renders the same files plus one attribute line per board; no
  input changes; nothing to do on upgrade. `docs/COMPATIBILITY.md`'s audio-sensor line names the
  attribute; `UPGRADE.md` notes it under the next unreleased version (the version is the
  maintainer's call).
- **Tests:** `tests/test_audio_sensor_render.py`: two fictional boards in one area, one with
  `entities.spectrum` set and one without: each offset sensor's `spectrum` is that board's id (the
  set one, and the guessed one); the golden render of the demo home gains the attribute.
- **Out of scope:** the `sensor.music_spl_offset` alias (it follows the selected board; a consumer
  that needs a board reads the board's own offset sensor).
