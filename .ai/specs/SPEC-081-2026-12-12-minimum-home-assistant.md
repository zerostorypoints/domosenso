# SPEC-081: the minimum Home Assistant version, read and enforced

Status: approved 2026-12-12 (maintainer: as written; both open questions as proposed).
Source: the maintainer, after the review of `lights` 0.6.0 (#478), which needs Home Assistant 2026.12
while nothing in the tools says so to a home on an older one.

## Goal

A home whose Home Assistant is older than a component needs learns it before anything is written to
the target, in one line that names the component and both versions. A deploy that would make
Home Assistant drop a component's entities never ends with `check_config 0 errors`.

Placement test (`docs/PRINCIPLES.md`): Home Assistant does not know which version a rendered package
was written for. Every home that deploys with `domosenso` needs the check, so it belongs in the
catalog's tools. It only reads Home Assistant.

## Today (read in the code, main 426aad1f, and measured)

- Every component declares `host.ha_min` in `component.yaml`; on main all 24 say `2026.9`. The
  schema takes any string, and the field is optional. No tool reads it.
- `add`, `update` and `status` do not talk to Home Assistant. `update` prints the `UPGRADE.md`
  entries as `note` lines, then writes.
- `deploy` reads the target's states and actions before it plans (SPEC-055, `target_state.py`), and
  each component's manifest with them. It does not read the version, which `GET /api/config` has.
- `deploy --apply` copies, runs `check_config`, and restores the backup when it counts an error. The
  count (`tools/check_config_parse.py`) misses an invalid option of an integration in a package.
  Measured on 2026-12-12: `lights` 0.6.0 (the branch of #478) with the demo home's inputs on Home
  Assistant 2026.11.3 gives `total_errors: 0`, `errors: {}` and `warnings: {}`, and `ha-check` prints
  `0 errors`. The only trace is in the log lines before the JSON document, 21 of them:

  ```text
  ERROR:homeassistant.config:Invalid config for 'template' at packages/lights.yaml, line 115: 'temperature_kelvin' is an invalid option for 'template' ...
  Invalid config for 'template' at packages/lights.yaml, line 116: 'max_kelvin' is an invalid option for 'template', ...
  ```

  Only the first line of a block has the logger's prefix.
- The result in that home, by #478: every `light.room_<id>` is missing and the rest of the package
  loads.

## What changes

### 1. `deploy` refuses a Home Assistant that is too old

`deploy <target> --plan` and `--apply` read `version` from `GET /api/config` and compare it with
`host.ha_min` of every component the deploy carries (locked or dev-rendered).

- Plan line, one per component that needs a newer version:
  `requires-ha <id> <ha_min> target <version>`.
- `--apply` ends `FAIL Home Assistant too old: <id>[, <id>...]`, before the confirmation and before
  any write, when the plan adds or changes a file of such a component.
- A component whose files the plan leaves as they are only prints its line. A home that already runs
  it can still deploy a fix to something else.
- `--plan` prints the lines and ends `ok`, as with `missing-entity`.
- The plan's hash covers the lines, only when there are any. Other plans keep their hash.
- `--json`: `data[0].plan.requires_ha`, a list of `component`, `ha_min`, `target`, `blocks`.
- A manifest that cannot be read prints `warning ha_min not checked: <id>: <reason>`. A target whose
  version cannot be read ends `FAIL api: no Home Assistant version in /api/config`.
- There is no flag to override. The way on is to update Home Assistant or keep the older component.
- `rollback` is not checked.

Comparison: year, month and, when `ha_min` has one, patch, as numbers. A missing patch is 0. A beta
or dev suffix is ignored, so `2026.12.0b1` satisfies `2026.12`.

### 2. `add`, `update` and `status` say what is needed

They stay offline, so they inform and do not refuse.

- `add`: `requires-ha <id> <ha_min>`, before it writes.
- `update`: the same line, before it writes, when the new version's `ha_min` is higher than the
  locked version's.
- `status`: one line for the home, `requires-ha <highest ha_min> <id>[, <id>...]` with the
  components that set it. This is also what an installation without a deploy target has, for example
  a standalone tablet: compare it by hand with its Home Assistant.

`update` refuses an older version than the locked one, so a home that updated too far goes back with
git: restore `domosenso.lock` and the component's files from the last commit. `docs/COMMANDS.md`
says so beside the `FAIL` reason.

### 3. An invalid option in a package counts as an error

`check_config_parse.py` counts each log line `Invalid config for '<domain>' at <path>, line <n>: ...`,
with or without the logger's prefix.

- `ha-check`: all of them count.
- `deploy --apply`: a line counts when `<path>` is a file of a component the deploy carries. The
  deploy then ends `FAIL check_config: <n> errors` and the backup is restored, as today.
- A line about any other file (the home's own YAML) prints `warning ...` and does not count. Such a
  home deploys today, and its old mistake must not stop it.

This catches what `ha_min` does not: a wrong `ha_min`, and an option a later Home Assistant removed.

### 4. `ha_min` has a checked form

`schemas/component.schema.json`: pattern `^\d{4}\.\d{1,2}(\.\d+)?$`. The 24 manifests on main fit. The
field stays optional; a component without it is not checked.

## Alternatives considered

- **Only fix the `check_config` count.** The deploy would fail after the copy, with 21 errors and no
  reason. It does not cover a change `check_config` accepts and the running system does not.
- **`update` asks Home Assistant and refuses.** It would then need a reachable target, and a home can
  have several targets on different versions.
- **`update` picks the newest version that fits.** It needs the same connection and would hold a home
  back without saying why.
- **Refuse whenever any carried component is too new for the target.** Simpler, but a home that
  already runs one could deploy nothing until it updates Home Assistant.

## Compatibility

`docs/COMPATIBILITY.md` gets the new lines and `FAIL` reasons (additive). Changes of behaviour:

- A deploy that would have passed and lost entities is now refused.
- A home with an invalid option in a deployed component's file gets `FAIL` where it got `0 errors`.

No component version changes, no home files change. The check works only in a home whose `domosenso`
command has this change: an older command still updates to a newer component without a word. A home on
an older Home Assistant therefore updates the command first.

Order: this lands before #478. Until it does, `lights` 0.6.0 is protected by its `UPGRADE.md` alone.
When both are in, the paragraph there that says nothing stops the update is corrected.

## Tests

- pytest, comparison: `2026.9` against `2026.12.2`; `2026.12` against `2026.12.0b1`, `2026.11.3` and
  `2027.1.0`; a patch in `ha_min`; a version that is not one.
- pytest, deploy: refused before the confirmation and before any write; an unchanged component only
  prints; the hash changes with the line and stays the same without one; `--json`; a dev render; an
  unreadable manifest; a target without a version.
- pytest, `add`, `update`, `status`: the lines, and that `update` is silent when `ha_min` stays.
- pytest, the parser: the measured output as a fixture counts; a line about a file outside the
  deploy's components warns; the blueprint lines count as before.
- `ha-check` for every component on the pinned Home Assistant, to show that no component has such a
  line today. Run 2026-12-12 on 2026.9.2: all 24 give 0 errors.
- A run of `lights` 0.6.0 on Home Assistant 2026.11.3 in an isolated container: `ha-check` fails.

Website impact: the command reference, if it lists the `FAIL` reasons; no component page.

## Out of scope

- A maximum version, or a warning that a newer Home Assistant will drop something.
- The minimum version of ESPHome, HACS integrations or the Frame app.
- Reading the version of a standalone tablet, which has no deploy target.

## Open questions

1. A component already on the target, and unchanged by the plan, only prints its line. Proposed: yes,
   as above.
2. #478 waits for this. Proposed: yes.
