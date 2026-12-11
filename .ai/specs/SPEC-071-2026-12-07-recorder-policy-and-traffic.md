# SPEC-071: Recorder policy and traffic report

- Status: approved 2026-12-07
- Source: a maintainer's home running two Home Assistant instances (a server and a standalone wall
  tablet, SPEC-070's setup) side by side. The server kept high-rate sensors out of its recorder by
  hand; the tablet did not, recorded about 30 radar readings a second and its history lagged by
  minutes. The maintainer asked for one recorder policy shared by both instances, with each
  instance's own rules and retention, a check that a rule never drops history something reads, and
  a way to see which entities load Home Assistant and what to do about them.

## Goal

Placement test:

1. Home Assistant has the recorder's `exclude` filters and `purge_keep_days`. They stay the
   mechanism: Domosenso writes ordinary recorder configuration and nothing else.
2. Home Assistant has no way to compose that configuration from rule files shared between
   instances, no check that an exclusion removes history a dashboard or automation draws, and no
   view of which entities produce the state changes and what to do about each. Any home with a
   chatty device (an LD2410 radar in engineering mode, Bermuda's distance sensors, a power meter)
   or with more than one Home Assistant needs this. It is a capability of the `domosenso` command,
   not a component: it provides no entities and has no catalog version.

A home gets:

- **A. Recorder policy.** `recorder:` in `domosenso.yaml` names rule files, in order, and the
  instance's retention. `domosenso render` writes them as one recorder package. Two instances of a
  home (two `domosenso.yaml`) share a rule file by naming the same path.
- **B. Policy check.** Statically at render, and against a running Home Assistant with
  `domosenso recorder check`: an exclusion that catches an entity something reads is an error; a
  rule that catches nothing is reported.
- **C. Traffic report.** `domosenso traffic` samples a running Home Assistant read-only. It lists
  the entities and entity families that change most, whether each is recorded, who reads it, the
  recorder's queue and the backups, and advises per entity: exclude from history, limit at the
  source, or keep.

## Devices and integrations

None required. Core `recorder`, `backup` and `websocket_api`. The traffic report uses core
`search` (`search/related`) when the instance loads it. A standalone tablet without
`default_config` may not load it. Then the report says the live consumer lookup was skipped and
uses the home's files only.

Tested against Home Assistant `2026.9.2`. The recorder options written (`purge_keep_days`,
`exclude.entity_globs`, `exclude.entities`, `exclude.domains`, `exclude.event_types`) are unchanged
since long before that version. Verified on a 2026.11.3 instance as well (the standalone tablet).

## Inputs

### `domosenso.yaml`

```yaml
recorder:
  purge_keep_days: 400            # optional; omitted = Home Assistant's default (10)
  commit_interval: 5              # optional; omitted = Home Assistant's default
  rules:                          # rule files, relative to the home root, merged in this order
    - ../../recorder/shared.yaml  # may leave the home root, but not the repository
    - domosenso/recorder.local.yaml
```

`rules` is required and non-empty. Two `domosenso.yaml` in one repository (a server at the root,
a tablet under `tablets/<name>/`) share a file by naming it. A path outside the git work tree that
holds `domosenso.yaml` is an error. The deploy carries only the rendered package, so a file outside
the repository could not be reviewed with the change.

### Rule file

```yaml
# Comments are the documentation: say why a rule exists and what it saves.
exclude:
  entity_globs:
    - sensor.*_g?_move_energy     # LD2410 gate energies: about 18 values a second per radar
  entities:
    - sensor.office_photo_name
  domains: []
  event_types: []
keep:                             # history that must stay; an exclusion catching one is an error
  - binary_sensor.office_window_contact
  - sensor.office_co2
unrecorded_ok:                    # entities components read live only; see B
  - sensor.office_radar_detection_distance
```

Every key is optional. A rule file with `include:` is an error. Home Assistant's include/exclude
combination rules change meaning when both are present, so this spec covers exclusion only.

## A. Rendering

- Any `domosenso render` (with or without component ids) writes `<config_dir>/packages/domosenso_recorder.yaml`
  when `recorder:` is present. First line:
  `# Rendered by Domosenso from domosenso.yaml (recorder) — do not edit`.
- Content: `recorder:` with `purge_keep_days` and `commit_interval` if set, and `exclude` with each
  list the union of the rule files in their order. Duplicates are dropped; the first occurrence
  wins. Each entry is followed by a comment naming its rule file, so a reader of the target sees
  where a line came from. `keep` and `unrecorded_ok` are not written; they exist only for the
  checks.
- Output line: `write packages/domosenso_recorder.yaml` or `same packages/domosenso_recorder.yaml`.
- `recorder:` removed from `domosenso.yaml` while the stamped file exists: the file is removed,
  `remove packages/domosenso_recorder.yaml`.
- A file of that name without the stamp: `FAIL` unless `--force`, as for any unmanaged file.
- `deploy` treats the package as it treats the inventory (`packages/domosenso.yaml`, SPEC-023). It
  recomputes the content and refuses with `recorder package out of date: run domosenso render` when
  the file differs. It carries the file as `managed` with `component: null`.

## B. Checks

Static, during every render that writes the package (a failure stops the render with `FAIL`):

- Each rule file exists, parses and has only the keys above.
- **One hand-written source.** Home Assistant merges `recorder:` from packages: lists are
  concatenated, dicts merged, and only a scalar set twice (`purge_keep_days`) is an error. Catalog
  components already ship their own `recorder: exclude:` in managed packages (Ramka, audio-sensor),
  and that stays. The rules:
  - a **non-managed** file under `config_dir` (`configuration.yaml`, a local package) with a
    top-level `recorder:` is an error naming the file. The home's policy has one source;
  - a managed package setting a recorder scalar that `domosenso.yaml` also sets is an error;
  - managed packages' `exclude` lists are read into every check below and into `traffic`, each
    attributed to its component (`excluded by <rule> (component <id>)`). A home rule repeating
    one is reported as `dup <rule> (component <id>)`, not an error. The command's own index of
    notice kinds (`packages/domosenso_notice_kinds.yaml`, SPEC-077) counts as such a package, its
    rules attributed to `notices index`.
- **Kept history.** No entity in any rule file's `keep` matches an exclusion. The error names the
  entity and the rule.
- **History components and local files read.** Every entity id a component's rendered inputs name (the inputs
  files of `domosenso.yaml`'s components) counts as read. If an exclusion matches one, render fails
  with the entity, the rule and the component. The exception is an entity listed in some rule
  file's `unrecorded_ok`: the component reads it only live. The home says so once, for that entity,
  instead of a catalog-wide marker on inputs. *Inference: a later spec may let a component's
  manifest mark the inputs it reads history from; this spec does not need it.*
  The same check covers the home's own history readers found statically under `config_dir`:
  - `entity_id` / `source` of the sensor platforms `statistics`, `history_stats`, `derivative`,
    `trend`, `filter`, `utility_meter`, `integration`;
  - the `entity`/`entities` of `history-graph` and `statistics-graph` cards in YAML dashboards.

  They fail as `FAIL read <entity> by <rule> (<file>)`. Readers in `.storage` (UI-made
  dashboards and helpers) are not seen; the live `traffic` lookup covers what `search/related`
  covers.
- Glob matching is Home Assistant's: `fnmatch` on the entity id, case-sensitive, as
  `homeassistant.helpers.entityfilter` does. Tests pin a sample against Home Assistant's own filter.

Live: `domosenso recorder check --from-ha <target or URL> [--token-file <file>] [--json]`,
read-only, run from the home root:

- Reads the entity list from the running Home Assistant. Then it applies the rendered policy (the
  package as rendered now, not as deployed) and prints one line per rule:
  `rule <glob or id> <n> entities <file>`. A rule matching nothing gives
  `unused <glob or id> <file>`, which is not a failure: a device may simply be absent from this
  instance.
- `FAIL kept <entity> by <rule>` for a matched `keep` entity. A component-read entity matched and
  not `unrecorded_ok` fails the same way, as `FAIL read <entity> by <rule> (<component>)`.
- `--from-ha` takes a target name from `domosenso.yaml` or a URL with `--token-file`, as
  `recommend --from-ha` does. An instance reachable only through a tunnel works by URL.
- New for both `recorder check` and `traffic`: `--refresh-token-file <json>` as an alternative to
  `--token-file`. A JSON file with `client_id` and `refresh_token` is exchanged at `/auth/token`
  for a short-lived access token held in memory. That is how an instance without a long-lived
  token, a wall tablet's own Home Assistant for one, is read without creating anything on it.

## C. Traffic report

`domosenso traffic --from-ha <target or URL> [--token-file <file>] [--seconds 60] [--top 25] [--json]`,
read-only. Run from a home root it also uses that home's files; run anywhere else, it skips the
parts that need them and says so.

What it measures:

- `state_changed` events over `--seconds` (subscribe, count, unsubscribe). Per entity: changes per
  second. Per **family**: entity ids with digit runs replaced by `?` (`sensor.desk_radar_g?_move_energy`)
  and per device (entity registry `device_id`, device name, integration).
- Recorder: `recorder/info` at start and end (backlog, `recording`, `thread_running`), and the
  backlog's growth or fall per second over the sample.
- Backups: `backup/info`. A backup in progress with its stage, and the backups of the last 24 h,
  each with its time and size. Lines `backup <iso time> <size> <name>`, then
  `backups 24h <n> <total size>`. *Why: a backup holds the recorder's database and the queue grows
  by the event rate for as long as the backup runs (measured: about 28 items a second for the whole
  of a two-minute backup, drained within ten seconds after). The report shows the two together so
  that a lagging history is not blamed on the event rate alone.*

For each entity among `--top`:

- **Recorded?** `excluded by <rule> (<file>)` from the home's rendered policy when run from a home
  root. Otherwise it reports the number of history rows in the last hour (one
  `history/history_during_period` call per top entity, minimal response, no attributes).
- **Who reads it.**
  - Static: occurrences of the entity id in the home's files under `config_dir` (YAML, the
    dashboards, `www/` excluded) and in its components' inputs files, each with its path.
  - Live: `search/related` for automations, scripts, scenes and groups, when loaded. Rendered
    dashboards and cards count as live readers. An automation, script or template sensor counts as
    a state reader. Neither needs history unless the history check (B) lists the entity as read
    (component inputs, `keep`, the history platforms and cards).
- **Advice**, one line each, from these rules in order:
  1. Rate ≥ 0.2/s (`--min-rate`), and the entity is a component input or in a rule file's `keep`:
     `keep`.
  2. Rate ≥ 0.2/s, recorded, with no reader or live readers only: `exclude from history`, followed
     by the glob for its family.
  3. Rate ≥ 0.2/s, no reader at all, provided by ESPHome (registry platform `esphome`):
     `limit at source on <device>`. A throttle filter, or not sending the entity, removes its load
     on every Home Assistant the device talks to. That is the only level that also spares the
     state machine and every websocket subscriber.
  4. Otherwise: no line.

Output lines (STABLE once released):

```
entity <id> <rate>/s <recorded|excluded> readers=<n> <advice or ->
family <pattern> <entities> <rate>/s <recorded|excluded|mixed>
device <name> <integration> <rate>/s
recorder backlog <start> -> <end> (<per second>/s) recording=<true|false>
backup <iso time> <size> <name>
backups 24h <n> <total size>
consumers live unchecked (search not loaded)
ok
```

Nothing is written to Home Assistant. The subscription and the history calls are the only load.

## Provides / consumes

No entities. New STABLE surfaces in `docs/COMPATIBILITY.md`: the `recorder:` key of
`domosenso.yaml`, the rule file format, the rendered package's path and stamp, and the output lines
of `render` (the recorder lines), `recorder check` and `traffic`.

## Artifacts and layers

| What | Layer |
|---|---|
| `tools/domosenso_cli/recorder.py`: rule loading, merging, rendering, the static and live checks | framework |
| `tools/domosenso_cli/traffic.py`: the report | framework |
| `schemas/home.schema.json`: `recorder`; `schemas/recorder-rules.schema.json`: rule files | framework |
| `<config_dir>/packages/domosenso_recorder.yaml` in a home | managed (rendered from `domosenso.yaml`) |
| rule files in a home | local |
| `docs/home-assistant-notes.md`: the backup-holds-the-recorder note, the measured numbers stripped of the home | framework |
| the demo home: a `recorder:` section and one rule file, so `render` and its tests cover it | framework |

## Compatibility

Additive. A home without `recorder:` renders as before. A home that adds it must move its
hand-written `recorder:` block into rule files in the same change; the static check enforces this.
Components' own `recorder:` blocks are untouched. The home
repository template's `AGENTS.md` gets one line on where recorder rules live. No `UPGRADE.md`
entry: no component changes.

## Tests

- pytest:
  - merge order and dedup; glob semantics against `homeassistant.helpers.entityfilter`'s matching
    on a fixed sample;
  - the static checks (duplicate `recorder:`, `keep`, component-read, `unrecorded_ok`, `include:`
    refused, path outside the repository refused);
  - `render` lines (write, same, remove, unstamped file);
  - `deploy` refusing a stale package;
  - `recorder check` and `traffic` against a recorded websocket fixture (states, `recorder/info`,
    `backup/info`, `state_changed` stream, `search/related` absent and present), with the advice
    rules each covered.
- `ha-check`-style: the demo home's rendered package passes `check_config` on 2026.9.2.
- `tools/check-all.sh` green.

## Out of scope

- `include:` filters.
- Purging rows already recorded for a newly excluded entity: `recorder.purge_entities` is Home
  Assistant's, and whether to run it is the home's decision. `traffic` may name the call, never
  make it.
- Changing a device's firmware. The advice names the device; the change is the home's, or a
  component's if the catalog ships that device's package. *Follow-up (not this spec): the
  `bermuda-presence` component's LD2410 package could gain an on-demand tuning switch so the gate
  energies are not sent by default.*
- Scheduling or limiting backups.
- Alerting on a lagging recorder (SPEC-070 part B's heartbeat is the place).

## Open questions

- Threshold 0.2/s for advice: chosen from one home's numbers (radars about 1/s per entity, everything
  else below 0.05/s in that sample). *Inference; adjust after a second home.*
- Whether `search/related` lists Lovelace dashboards. As far as I know it does not list YAML-mode
  dashboards; the static file scan covers those. Not verified on 2026.9.2.
