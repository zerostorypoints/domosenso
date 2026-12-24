# media-knob Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a new catalog component `media-knob` 0.1.0: an ESPHome package for a bermuda-presence BLE
proxy that hosts a BLE HID volume knob, and a rendered Home Assistant package that drives the home's
player. Then the owner's home runs it.

**Architecture:** the board does the timing (local volume, 200 ms trailing throttle, press timer)
in one pure C++ class with host tests; a thin ESPHome BLE node feeds it HID reports and fires
`esphome.media_knob` events. A rendered automation turns events into player calls and sends the
player's volume and on/off back through the board's API action `media_knob_sync`.

**Tech Stack:** ESPHome 2026.9.1 (esp-idf, Bluedroid, `ble_client`), C++17, Home Assistant 2026.9+,
Jinja2 templates rendered by `tools/domosenso_render.py`, pytest.

**Spec:** [.ai/specs/SPEC-097-2026-12-17-media-knob.md](../../../.ai/specs/SPEC-097-2026-12-17-media-knob.md)
(approved 2026-12-17). A throwaway spike proved the radio side first (pairing, report handle,
timing); its findings are in the spec.

## Global Constraints

- Catalog branch `claude/media-knob-spec`. No push, no tag, no version bump beyond the new component's `0.1.0`.
- ESPHome `2026.9.1`; board `m5stack-atom` under `components/bermuda-presence/esphome/ble-proxy.yaml`
  (the package adds nothing to `esp32_ble_tracker` or the scan; it sets `esp32_ble: max_connections: 4`).
- Firmware constants: throttle `200 ms` trailing; `sync_hold` `1500 ms` (constant, no entity).
- Entities on the board: `number` Knob volume step (1–10 %, default 1), `number` Knob long press
  (400–2000 ms, default 800), `binary_sensor` Knob connected, `button` Forget knob. Battery sensor
  only if the knob has Battery Service 0x180F (Task 2 checks; else not built).
- Event `esphome.media_knob`, data `{node: ${name}, action: volume|play_pause|power, level?}` (level
  0.0–1.0, two decimals); HA adds `device_id`. API action `media_knob_sync(volume: float, on: bool)`.
- Press usages accepted: 0xCD, 0xE2, 0xB0, 0xB1. Volume: 0xE9 up, 0xEA down. Report: 2 bytes, 16-bit
  little-endian consumer usage; `00 00` = release.
- On = any state but `off`, `standby`, `unavailable`, `unknown`.
- Inputs: `knobs: list[{node: slug, mac: mac, player: entity_id}]`. Fictional values only in the
  catalog (demo home: node `ble-proxy-living-room`, player `media_player.living_room`). The owner's
  MAC, node and player never enter the catalog.
- Translations en, de, pl.

## Review Focus

1. **The player's echo while turning.** A turn sends 0.34, the player reports 0.33 then 0.34 back;
   the knob's count must not jump. Test: Task 1 `sync_ignored_within_hold`, `sync_applied_after_hold`.
2. **A turn before any sync** (board just booted, HA not yet sent the volume): no event, no guess
   at 0 %. Test: Task 1 `turn_without_sync_sends_nothing`.
3. **Press held across a disconnect** (knob sleeps or the link drops mid-press): no power event
   later from a stale press. Test: Task 1 `disconnect_cancels_press`.
4. **Volume at the edges:** 0.99 + step 1 % ×5 stays 1.00; 0.01 − 5 % stays 0.00. Test: Task 1
   `volume_clamped`.
5. **The player in `standby` or `unavailable`:** turn and short press do nothing, long press calls
   `turn_on` only from `off`/`standby`, nothing on `unavailable`. Test: Task 3
   `test_power_on_from_standby`, `test_nothing_when_unavailable`.

---

### Task 1: Knob logic (pure C++) with host tests

**Files:**
- Create: `components/media-knob/esphome/components/ble_hid_knob/knob_logic.h`
- Create: `tests/fixtures/media_knob/test_logic.cpp`
- Create: `tests/test_media_knob.py` (host build, as `tests/test_music_strip.py::_build_and_run`)

**Interfaces:**
- Produces, namespace `media_knob`:
  - `enum class Action { NONE, VOLUME, PLAY_PAUSE, POWER };`
  - `struct Out { Action action; float level; };`
  - `class KnobLogic` with
    `void set_step(float percent)`, `void set_long_press(uint32_t ms)`,
    `void sync(float volume, bool on, uint32_t now)`,
    `Out on_usage(uint16_t usage, uint32_t now)` (one report; `0` = release),
    `Out loop(uint32_t now)` (throttle flush and the long-press timer),
    `void disconnected()`.
  - Constants `THROTTLE_MS = 200`, `SYNC_HOLD_MS = 1500`.
  - At most one `Out` per call; `loop` is called every main loop.

- [ ] **Step 1: Write the failing tests** in `test_logic.cpp` (style of `tests/fixtures/music_strip/test_render.cpp`):
  - `turn_without_sync_sends_nothing`: no `sync`; `on_usage(0xE9)` → NONE; `loop(+300)` → NONE.
  - `first_turn_sends_at_once`: `sync(0.30, true, 0)`; `on_usage(0xE9, 2000)` → VOLUME 0.31.
  - `throttle_trailing`: then `0xE9` at 2050, 2100, 2150 → NONE each; `loop(2199)` → NONE; `loop(2200)` → VOLUME 0.34; `loop(2400)` → NONE.
  - `release_reports_ignored`: `on_usage(0x0000)` after a volume usage → NONE, count unchanged.
  - `volume_clamped`: sync 0.99, five 0xE9 → last sent 1.00; sync 0.01, `set_step(5)`, one 0xEA → 0.00.
  - `turn_ignored_when_off`: `sync(0.30, false, 0)`; 0xE9 → NONE.
  - `sync_ignored_within_hold`: turn at 2000; `sync(0.20, true, 3000)` → next 0xE9 at 3100 sends from the knob's own count, not 0.21.
  - `sync_applied_after_hold`: last turn 2000; `sync(0.20, true, 3600)`; 0xE9 at 3700 → 0.21.
  - `short_press`: on, `on_usage(0xE2, 0)`, `on_usage(0, 300)` → PLAY_PAUSE on release.
  - `short_press_when_off`: off → release gives NONE.
  - `long_press_fires_while_held`: `on_usage(0xCD, 0)`; `loop(799)` → NONE; `loop(800)` → POWER; release at 1500 → NONE.
  - `long_press_custom`: `set_long_press(1200)`; POWER at 1200, not 800.
  - `long_press_when_off`: off → POWER too (switches on).
  - `disconnect_cancels_press`: press at 0, `disconnected()`, `loop(900)` → NONE.
  - `unknown_usage_ignored`: 0x0123 → NONE.
- [ ] **Step 2:** `uv run pytest tests/test_media_knob.py -q` → FAIL (no header).
- [ ] **Step 3: Implement `knob_logic.h`.** Header-only, no ESPHome/IDF includes. Volume kept as an
  integer in hundredths to avoid float drift; `level = hundredths / 100.0f`. "Has volume" is false
  until the first `sync`. The send rule: a turn sends at once when ≥ 200 ms since the last send,
  else marks pending; `loop` sends the pending value when 200 ms have passed.
- [ ] **Step 4:** `uv run pytest tests/test_media_knob.py -q` → PASS.
- [ ] **Step 5: Commit** `media-knob: knob logic (volume, throttle, press timer) with host tests`.

### Task 2: ESPHome BLE node and package

**Files:**
- Create: `components/media-knob/esphome/components/ble_hid_knob/__init__.py`, `ble_hid_knob.h`, `ble_hid_knob.cpp`
- Create: `components/media-knob/esphome/media-knob.yaml`
- Create: `examples/demo-home/esphome/ble-proxy-living-room.yaml` → Modify: add the knob package and `knob_mac: "AA:BB:CC:DD:EE:01"`

**Interfaces:**
- Consumes: Task 1 `KnobLogic`, `Out`, `Action`.
- Produces: config `ble_hid_knob: {ble_client_id, connected: binary_sensor schema}`, C++ methods
  `void sync(float volume, bool on)`, `void forget()`, `void set_step(float)`, `void set_long_press(uint32_t)`,
  automation trigger `on_action` with variables `action` (std::string: `volume`, `play_pause`, `power`) and `level` (float).

- [ ] **Step 1: Write `ble_hid_knob`** as a `Component` + `ble_client::BLEClientNode`, from the spike:
  on `ESP_GATTC_OPEN_EVT` OK → `parent()->pair()`; on `ESP_GATTC_SEARCH_CMPL_EVT` register for
  notify on every 0x2A4D with the notify property in service 0x1812, set `ESTABLISHED` after the
  last `REG_FOR_NOTIFY_EVT` (as the spike); on `NOTIFY_EVT` with `value_len == 2` pass
  `value[0] | value[1] << 8` to `KnobLogic::on_usage(millis())`; on `CLOSE_EVT` →
  `disconnected()` and the binary sensor off; `loop()` calls `KnobLogic::loop(millis())`. Each
  non-NONE `Out` fires the trigger. `forget()`: `esp_ble_remove_bond_device(remote_bda)` and
  disconnect. Log unknown usages at DEBUG. If service 0x180F with 0x2A19 exists, log it at INFO
  (the battery sensor is decided after the device check, not built here).
- [ ] **Step 2: Write `media-knob.yaml`** (pattern: `components/audio-sensor/esphome/music-strip.yaml`
  for `external_components` from git at `ref: media-knob/0.1.0`): `esp32_ble: max_connections: 4`;
  `ble_client` with `mac_address: ${knob_mac}`, `auto_connect: true`; `ble_hid_knob` with
  `on_action` → `homeassistant.event: {event: esphome.media_knob, data: {node: ${name}, action: !lambda ..., level: !lambda ...}}`
  (omit `level` unless volume); `api: actions: - action: media_knob_sync, variables: {volume: float, on: bool}`
  → `id(knob).sync(volume, on)`; the two `number`s (template, `restore_value: true`,
  `optimistic: true`, `set_action` → setter, and `on_boot` applies them) and `button` Forget knob.
- [ ] **Step 3:** `tools/esphome-check.sh media-knob` → `Configuration is valid`;
  `tools/esphome-check.sh media-knob compile ble-proxy-living-room.yaml` → compiles. (The script
  serves the working tree as a local git remote, so `ref: media-knob/0.1.0` resolves without a tag;
  check that before relying on it.)
- [ ] **Step 4: Commit** `media-knob: ESPHome BLE HID node and package`.

### Task 3: Home Assistant package, manifest, translations

**Files:**
- Create: `components/media-knob/component.yaml`, `translations/{en,de,pl}.yaml`, `templates/package.yaml.j2`
- Create: `examples/demo-home/inputs/media-knob.yaml`
- Test: `tests/test_media_knob_render.py` (pattern: `tests/test_knob_render.py`)

**Interfaces:**
- Consumes: Task 2's event and action names.
- Produces: rendered `packages/media_knob.yaml`: per knob one automation `media_knob_<node_id>`
  (`node_id` = node with `-` → `_`), triggers: event `esphome.media_knob` with
  `event_data: {node: <node>}`, the player's
  `volume_level` attribute and state changes, `homeassistant: start`, and the node's
  `binary_sensor.<node_id>_knob_connected` → on.

- [ ] **Step 1: Write the failing tests** (render the demo inputs, then assert on the YAML):
  - `test_volume_event_calls_volume_set`: the `volume` branch calls `media_player.volume_set` on `media_player.living_room` with `volume_level: "{{ trigger.event.data.level }}"`, condition on.
  - `test_play_pause_only_when_on`; `test_power_on_from_standby` (`turn_on` when state in off/standby); `test_power_off_when_playing`; `test_nothing_when_unavailable`.
  - `test_sync_sent_on_volume_state_start_connect`: action `esphome.ble_proxy_living_room_media_knob_sync` with `volume` (0 when none) and `on` per the on-rule.
  - `test_mode_queued_max_10` (events must not drop while a sync runs).
  - `test_two_knobs_two_automations`; `test_no_knobs_no_file`.
- [ ] **Step 2:** `uv run pytest tests/test_media_knob_render.py -q` → FAIL.
- [ ] **Step 3: Write the template and the manifest** (`id: media-knob`, `version: 0.1.0`,
  `devices.requires: [{kind: ble-proxy, recommend: [m5stack-atom-lite], note: bermuda-presence's ble-proxy package}, {kind: media-knob, recommend: [anticater-vk01]}]`,
  `integrations: [{name: esphome, source: core}]`, the input, `artifacts.esphome.packages` with
  `project: domosenso.bermuda-presence` if `catalog_check` requires a project, `ha_packages`,
  `provides.entities` with the stabilities of the spec, `tested: {esphome: ["2026.9.1"]}`) and the
  translations (name, description, entity names).
- [ ] **Step 4:** pytest PASS; `uv run tools/catalog_check.py --strict` → ok; `tools/ha-check.sh media-knob` → ok.
- [ ] **Step 5: Commit** `media-knob: Home Assistant package, manifest and translations`.

### Task 4: Device file, README, UPGRADE

**Files:**
- Create: `devices/anticater-vk01.yaml`, `devices/anticater-vk01.md` (the spec's "Measured", without any address)
- Create: `components/media-knob/README.md` (install: the two device-file lines, flash, wake the knob, Forget knob; field notes: sleep ~3 s reconnect, `max_connections: 4`), `UPGRADE.md` (0.1.0: new)

- [ ] **Step 1:** write them; `uv run tools/catalog_check.py --strict` → ok; `uv run pytest tests/test_catalog_content.py -q` → PASS.
- [ ] **Step 2:** `tools/check-all.sh --local` → every step ok (state any step that fails for a reason outside this branch, with its output).
- [ ] **Step 3: Commit** `media-knob: Anticater VK01 device file, README, UPGRADE`.

### Task 5: The owner's home (production = the test instance; every write needs the go-ahead)

Done in the owner's home repository, not here: render the component from this branch, flash the
proxy from a local copy of the package (the tag does not exist yet), deploy after the owner's
go-ahead, verify, then try the knob with the owner (slow and fast detents against the player's
volume, presses, a long press, a turn after the knob slept, the proxy's other sensors still fresh).
The results are in the spec's amendments and the device's field notes.

## Self-review notes

- Spec coverage: Goal table → Tasks 1, 3; How it works → 1–3; Measured → 4 (device file);
  Devices/Integrations/Inputs/Provides → 2, 3; Artifacts → 2–5; Tests → 1–5; open questions → Task 5 Step 5.
- The battery sensor is conditional in the spec; Task 2 only probes for it.
