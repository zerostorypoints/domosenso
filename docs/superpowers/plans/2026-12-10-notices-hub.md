# Notices Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The `notices` component: one Home Assistant sensor with every active notice of the home after the home's policy and people's responses, one way to respond, and the per-home index of kinds and strings that the hub and every surface read.

**Architecture:** Each installed component that declares `notices` leaves one managed file in the home at render time (its kinds and its `notice.*` strings). The CLI folds those files and the lock into an index package (`sensor.domosenso_notice_kinds`) and into `www/domosenso/notices/*.json`, as it already folds the lock into `packages/domosenso.yaml`. The hub component is a Home Assistant package: two event-driven template sensors that keep receipts and per-kind policy across restarts, helpers for the home-wide policy, two scripts, and a state-based template sensor that unions the producers named by the index and applies policy and receipts.

**Tech Stack:** Home Assistant YAML and Jinja (the catalog's `[[ ]]` / `[% %]` render delimiters around HA's `{{ }}`), Python 3 (`tools/domosenso_cli`, `tools/notices.py`), pytest, the Docker Home Assistant harness of `tools/lights-presence-check.py`.

**Spec:** `docs/superpowers/specs/2026-12-10-home-notices-design.md` (sections "Identity and lifecycle", "Actions and responses", "The home's policy", "Where it lives in Home Assistant", "Keeping it in step with the components" rule 4, "Order of work" item 2) and `.ai/specs/SPEC-076-2026-12-10-home-notices.md` (the contract; this branch is cut from its branch, PR #455).

## Global Constraints

- Public repository: no household data. Fixtures and examples use fictional rooms (`living_room`, `workshop`) and names (`alex`, `sam`).
- Never create a tag; the CI Release workflow tags. The component starts at `version: 0.1.0`, `UPGRADE.md` heading `## 0.1.0 (development)`.
- Do not edit `AGENTS.md` (12 bytes under its 32768-byte budget; `uv run tools/agents_check.py` must pass).
- Enumerations verbatim (SPEC-076): class `condition, event, reminder, activity, suggestion, question`; status `active, resolved, withdrawn, expired`; severity `info, warning, critical`; attention ascending `silent, glance, interrupt, alarm`; certainty `observed, inferred, hypothesis`; response `presented, acknowledge, snooze, dismiss, useful, not_useful, wrong, mute, answer`. Python reads them from `tools/notices.py` (`ATTENTION`, `RESPONSE_CLASSES`); templates get them rendered in from there, never typed a second time.
- A consumer ignores unknown fields and drops a notice of an unknown kind or with an unknown enumeration value. The hub is a consumer: it drops such a notice and lists it under `dropped` with a reason.
- Entity ids are fixed, no prefix input: `sensor.domosenso_notices`, `sensor.domosenso_notice_receipts`, `sensor.domosenso_notice_policy`, `sensor.domosenso_notice_kinds`, `script.domosenso_notice_respond`, `script.domosenso_notice_set_policy`, helpers `input_boolean.domosenso_notices_quiet_hours`, `input_datetime.domosenso_notices_quiet_from`, `input_datetime.domosenso_notices_quiet_until`, `input_number.domosenso_notices_interrupts_per_day`. Events: `domosenso_notice_response`, `domosenso_notice_policy`.
- A producer's carrier: `sensor.<component id with - as _>_notices`, state the count, attribute `notices` the list, attribute `component` the component id.
- Every template entity carries attribute `component: notices`. The four sensors are excluded from the Recorder in the component's package.
- Translations: `en` is the source; `de` (Swiss Standard German, no `ß`) and `pl` carry every key.
- Template delimiters and helper seeding follow `components/weather/templates/package.yaml.j2` (seed-once: helpers without `initial`, a `*_seeded` flag, a start automation that reads the inputs, a reset script).
- Every existing check stays green: `uv run pytest -q -n auto`, `uv run tools/catalog_check.py --strict`, `uv run tools/release_preflight.py` (every component `ok` except `knob`, which fails on `main`), `uv run tools/catalog_index.py --check`.
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Stage files by name.

## Review Focus

- A producer sensor that is `unavailable`, has no `notices` attribute, or whose attribute is not a list: the hub shows the other producers' notices and names the producer under `dropped`.
- Two copies of the same notice `id`: the copy with the later `updated` wins, on a tie the higher `revision`, before endings are applied (a newer ended copy removes the notice; ruling F9 of the final review).
- Home Assistant restarts: receipts, strikes and per-kind policy are still there; a dismissed condition stays hidden.
- A response event with a malformed payload (no `id`, an unknown `response`, `until` in the past, a list instead of a mapping): ignored, nothing stored, the sensor keeps its previous content.
- The index is missing or stale (the hub installed before the first `render`, a component removed): without an index the hub shows nothing rather than everything unchecked; with an older one it shows what that index allows and drops the rest as `unknown_kind` (F8); `status` / `deploy` say the index is out of date.

---

### Task 1: SPEC-077 and the contract's additions

**Files:**
- Create: `.ai/specs/SPEC-077-2026-12-10-notices-hub.md` (shape and section headings modelled on `.ai/specs/SPEC-056-*.md`; status line "draft, awaiting the maintainer's approval")
- Modify: `schemas/notice.schema.json` (optional `hub` object), `docs/COMPATIBILITY.md` (Notices table), `.ai/specs/SPEC-076-2026-12-10-home-notices.md` (one sentence pointing at SPEC-077 for `hub`)
- Test: `tests/test_notices.py`, `tests/test_docs.py` (existing checks must pass)

**Interfaces:**
- Produces: the `hub` object a notice carries when read from `sensor.domosenso_notices`: `{attention: <attention>, hidden: bool, hidden_until: <timestamp> | null, acknowledged: bool, stale: bool}`. All five keys always present. Unknown keys ignored. `additive-only`.

- [ ] **Step 1:** Tests in `tests/test_notices.py`: a fixture notice with a full `hub` object validates; `hub.attention: "loud"` is refused; a notice without `hub` still validates; a `hub` with an extra key validates.
- [ ] **Step 2:** Run them. Expected: the second fails (no `hub` property yet).
- [ ] **Step 3:** Add `hub` to the notice schema with the shape above (`attention` references the attention enumeration already in the file).
- [ ] **Step 4:** Write SPEC-077. It states, as the contract of the hub: the entity ids and events of Global Constraints; the producer carrier; the index (`sensor.domosenso_notice_kinds`: state the number of kinds, attributes `kinds` a mapping `kind id -> {component, version, revision, class, subject, attention, severity, stability}` and `producers` a list of entity ids; the files `www/domosenso/notices/kinds.json` and `www/domosenso/notices/<lang>.json` keyed by component id); the event payloads (`domosenso_notice_response` is a receipt as SPEC-076 defines it; `domosenso_notice_policy` is `{kind, attention: <attention> | null, quiet_exempt: bool | null}`, `null` meaning "back to the kind's own"); the rules of Tasks 4 and 5 in prose (what is dropped, how policy lowers attention, what each response does, limits: 200 receipts, 15 minutes default snooze); what is not in the hub (history of resolved notices, any card, forwarding to phones); stability levels for `docs/COMPATIBILITY.md` (entity ids, event names and payloads, the `hub` object, the two `www` files: additive-only; helper ids: stable).
- [ ] **Step 5:** Add those rows to the Notices table of `docs/COMPATIBILITY.md`; add the pointer sentence to SPEC-076.
- [ ] **Step 6:** Run `uv run pytest -q tests/test_notices.py tests/test_docs.py` and `uv run tools/agents_check.py`. Expected: pass.
- [ ] **Step 7:** Commit: `docs: SPEC-077 notices hub, hub object on a notice`.

### Task 2: A component's notices reach the home

**Files:**
- Modify: `tools/domosenso_cli/build.py` (where a component's assistant artifacts are produced; follow that code path), `tools/notices.py` (`home_file`)
- Test: the test file that covers the assistant artifacts of a build (find it with `git grep -n "assistant" tests/test_cli_*.py`); add cases there

**Interfaces:**
- Consumes: `notices.read_kinds(component_dir, manifest)`, `notices.text_keys(kind)`.
- Produces:
  - `notices.home_file(component_dir: Path, manifest: dict) -> dict | None`: `None` when the manifest has no `notices`; otherwise `{"component": <id>, "version": <manifest version>, "kinds": [<each kind as declared>], "strings": {<lang>: {<key>: <text>}}}` with only the keys `text_keys` names (plus reason keys and answer option `label_key`s) for every language file the component has.
  - A managed file `domosenso/notices/<id>.json` in the home's config directory, layer `managed`, owned by the component, stamped and tracked exactly as the assistant artifact of that component is (removed when the component is removed or stops declaring notices).

- [ ] **Step 1:** Tests: rendering the fixture catalog's `demo-sensor` into a temporary home writes `domosenso/notices/demo-sensor.json` with seven kinds and the three languages; a component without `notices` writes no such file; removing the component removes the file; the file is byte-identical across two renders; `status` reports the file as managed and clean.
- [ ] **Step 2:** Run them. Expected: fail, no such file.
- [ ] **Step 3:** Implement `home_file` and the build hook.
- [ ] **Step 4:** Run the focused tests, then `uv run pytest -q -n auto`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(cli): a component's notice kinds and strings are rendered into the home (SPEC-077)`.

### Task 3: The home's index of kinds and strings

**Files:**
- Create: `tools/domosenso_cli/notices_index.py`
- Modify: `tools/domosenso_cli/cmd_render.py` (`write_inventory` also writes the index), `tools/domosenso_cli/deploy.py` and `tools/domosenso_cli/cmd_home.py` (the freshness check and the managed record, beside the inventory's)
- Test: `tests/test_cli_notices_index.py` (create; follow the tests of `inventory`)

**Interfaces:**
- Consumes: the files of Task 2; `Lock`.
- Produces, in `notices_index`:
  - `PACKAGE = "packages/domosenso_notice_kinds.yaml"`, `WWW = "www/domosenso/notices"`
  - `expected(home: HomeConfig, lock: Lock) -> dict[str, str]`: relative path -> content, a pure function of the home's `domosenso/notices/*.json` that the lock or a dev render records, and the lock; empty when no such file exists. A file nothing records is left out and `status` lists it as `unclassified` (F4).
  - `write(home, lock) -> list[str]`: writes what `expected` returns, deletes files of an earlier index that are no longer expected, returns the paths it changed.
  - The package defines `sensor.domosenso_notice_kinds` (state-based template sensor, `unique_id: domosenso_notice_kinds`): state the number of kinds; attributes `component: domosenso`, `kinds` (mapping, shape of SPEC-077; `version` from the lock, falling back to the file's), `producers` (`sensor.<id with _>_notices` for each component with at least one kind, sorted).
  - `www/domosenso/notices/kinds.json`: `{"notice": 1, "kinds": {<kind id>: <the declared kind plus "component" and "version">}}`; `www/domosenso/notices/<lang>.json`: `{"<component id>": {"notice.…": "…"}}` for every language any component has; the fallback to `en` is per key, so a language file has every key the `en` file has (F10). The package also excludes `sensor.domosenso_notice_kinds` from the Recorder (F7).

- [ ] **Step 1:** Tests: two components' files fold into one package with both producers and the right versions from the lock; removing one component's file removes its kinds and, when none is left, every index file; `expected` is deterministic (sorted keys, stable output); `deploy` and `status` refuse or report a stale index with the message `notices index out of date: run domosenso render`; a malformed `domosenso/notices/x.json` is an error naming the file; the Jinja literal for `kinds` survives a kind id and strings with quotes (parse the rendered package with a YAML loader and evaluate the attribute template with Jinja).
- [ ] **Step 2:** Run them. Expected: fail, no module `notices_index`.
- [ ] **Step 3:** Implement, reusing `inventory`'s stamp line and `_literal` approach.
- [ ] **Step 4:** Run the focused tests, then `uv run pytest -q -n auto`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(cli): the home's index of notice kinds and strings (SPEC-077)`.

### Task 4: The component, its memory and the way to respond

**Files:**
- Create: `components/notices/component.yaml`, `components/notices/README.md`, `components/notices/UPGRADE.md`, `components/notices/templates/package.yaml.j2`, `components/notices/translations/{en,de,pl}.json`, `examples/demo-home/inputs/notices.yaml`
- Modify: `tests/test_catalog_content.py` (`COMPONENTS`), `README.md` (the component list), `components/ramka/shell/domosenso_catalog.json` (regenerated with `uv run tools/catalog_index.py`)
- Test: `tests/test_notices_hub.py` (create; the offline Jinja harness of `tests/test_weather_render.py`, extended with a `trigger` stand-in carrying `event.data` and with `this.attributes`)

**Interfaces:**
- Manifest inputs (all optional, defaults in the template): `quiet_hours: {enabled: false, from: "22:00", until: "07:00"}`, `interrupts_per_day: 6`, `receipts_kept: 200`, `strikes: 3`.
- Produces:
  - `sensor.domosenso_notice_receipts` (trigger-based; triggers: event `domosenso_notice_response`, event `domosenso_notice_policy`): state the number of receipts (a number, so it restores); attributes `component`, `receipts` (list, newest last, cut to `receipts_kept`), `strikes` (`{kind id: count}` of `dismiss` and `not_useful`; a `domosenso_notice_policy` event for a kind sets its count to 0), `presented` (`{date: "YYYY-MM-DD", count: n}` of `presented` receipts of the home's local date; a new date starts at 0).
  - A response event is stored only when it has the types and lengths of `schemas/receipt.schema.json` (F5): `id` a notice id of at most 200 characters, a known `response`, `revision` an integer from 1 and not a boolean, `surface` text of 1 to 100, `occurrence` (≤ 100), `value` (≤ 200) and `person` (1 to 100) text or absent, never booleans; anything else is ignored whole.
  - A stored receipt: `{id, occurrence, revision, response, value, until, surface, person, at}`; `at` is the event's time when the payload has none or one later than the event's time; `until` of a `snooze` without one is `at` plus 15 minutes, and an `until` later than `at` plus 24 hours is stored as `at` plus 24 hours (F3); `kind` is not stored, it is the `id` up to the first `/`.
  - `sensor.domosenso_notice_policy` (trigger-based; trigger: event `domosenso_notice_policy`): state the number of kinds with an override, at most 200 (a new kind beyond them is ignored); attribute `kinds`: `{kind id: {attention, quiet_exempt}}`; an event's `kind` matches SPEC-076's kind id and has at most 200 characters; an event changes only the keys it carries (absent keeps, `null` resets that key), and a kind left with both unset is removed. A `mute` response on the response event sets that notice's kind to `{attention: silent, source: mute}` (second trigger: `domosenso_notice_response`); a policy event carrying `attention` replaces it and its mark (F2).
  - `script.domosenso_notice_respond` (fields `id`, `response`, optional `occurrence`, `revision`, `value`, `until`, `surface`): fills `revision` from the live notice with that `id` in `sensor.domosenso_notices` and `surface` with `script` when not given; fires `domosenso_notice_response` with those fields, `at: now().isoformat()` and `person` the `person.*` entity whose `user_id` is the calling context's user, when there is one.
  - `script.domosenso_notice_set_policy` (fields `kind`, optional `attention`, `quiet_exempt`): fires `domosenso_notice_policy`; the script puts into the event only the fields it was given; a caller resets a key by passing `null` explicitly.
  - The four policy helpers, seeded once from the inputs; `script.domosenso_notices_reset_policy` re-seeds them.
  - `recorder: exclude: entities:` for the four sensors of Global Constraints.

- [ ] **Step 1:** Tests, each rendering the package with the demo inputs and evaluating one entity's templates with a faked `trigger` and `this`: a valid response is appended with defaults filled (`at`, snooze `until`); the list is cut to `receipts_kept`; a payload without `id`, with an unknown `response`, that is not a mapping, or without `revision` or `surface` leaves `receipts` unchanged; three `dismiss` on one kind give `strikes[kind] == 3` and a policy event for that kind gives 0; `presented` counts every `presented` receipt of the local date and restarts on a new date; `mute` writes `{attention: silent}` for the kind into the policy sensor; a policy event with one key keeps the other, with both `null` removes the kind; every state is a number; `check_component` of the new manifest is clean and its translations have every key in three languages.
- [ ] **Step 2:** Run them. Expected: fail, no component.
- [ ] **Step 3:** Write the component. The response enumeration and the attention order are rendered into the template from `tools/notices.py` through the render context the same way another component's template receives a catalog constant; if no such path exists, the template holds them once in a `[% set %]` block at the top and a test asserts they equal `RESPONSE_CLASSES` and `ATTENTION`.
- [ ] **Step 4:** `uv run tools/catalog_index.py`, then `tools/ha-check.sh notices` if Docker is available locally (say in the report whether it ran), `uv run pytest -q -n auto`, `uv run tools/catalog_check.py --strict`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(notices): the hub's receipts, policy and scripts (SPEC-077)`.

### Task 5: The home's notices after policy

**Files:**
- Modify: `components/notices/templates/package.yaml.j2`, `components/notices/README.md`
- Test: `tests/test_notices_hub.py`

**Interfaces:**
- Consumes: `sensor.domosenso_notice_kinds` (Task 3), the receipts and policy sensors and helpers (Task 4), producers' carriers.
- Produces: `sensor.domosenso_notices` (state-based template sensor, so it follows the producers it reads and the clock): state the number of notices with `hub.hidden == false`; attributes `component`, `notices` (list, each the producer's notice unchanged plus `hub`), `dropped` (list of `{id, producer, reason}`, at most 20), `kinds_index` (the state of `sensor.domosenso_notice_kinds`, so a surface sees a missing index).

The rules, in this order, one shared render-time block pasted into `state`, `notices` and `dropped` as the attention sensor of the ramka does:

1. Producers are `state_attr('sensor.domosenso_notice_kinds', 'producers')`; no index means no notices and `dropped` empty. A producer whose state is `unavailable` or `unknown`, or whose `notices` is not a list, contributes nothing and one `dropped` line with reason `producer_unavailable`.
2. A notice is dropped, with the reason in quotes, when: it is not a mapping or has no string `id` (`malformed`, `id: null`); `notice` is not 1 (`version`); its `kind` is not in the index or belongs to another component than the producer's (`unknown_kind`); `class`, `status`, `severity`, `attention`, `certainty` or `subject.type` is not in its enumeration, or `class` differs from the kind's (`unknown_value`; action fields are the surface's, F6); `status` is not `active` (not listed under `dropped`); `time.expires` is in the past (not listed); `time.stale_after` passed more than its own distance from `updated` ago (not listed). The three endings are applied after rule 3.
3. Of two notices with one `id`, the later `updated` wins; on a tie the higher `revision`; then the endings of rule 2 apply to the winner (F9).
4. `hub.stale` is true when `time.stale_after` has passed.
5. Receipts that count for a notice have its `id` and, when the notice has an `occurrence`, the same `occurrence`. `dismiss`: `hub.hidden` when the receipt's `at` is not before the notice's `since`, unless the notice has `realert: true` and `updated` after the receipt. `snooze`: hidden while now is before `until`; `hub.hidden_until` is that time. `acknowledge`, when the receipt's `at` is not before the notice's `since`: `hub.acknowledged`, and `hub.attention` at most `glance`.
6. `hub.attention` is the lowest of: the notice's `attention`; the kind's ceiling in the index; the kind's override in the policy sensor; `silent` when `strikes[kind]` has reached the `strikes` input and the policy sensor has no override for the kind; `glance` for a `hypothesis` (F11); `glance` during quiet hours unless the kind is `quiet_exempt`; `glance` for an `interrupt` when `presented.count` of today (0 without a `presented` receipt today, so a cap of 0 lowers every interrupt, F1) has reached `input_number.domosenso_notices_interrupts_per_day`. An `alarm` is not lowered by the daily cap or by quiet hours. A `critical` notice is not lowered by strikes or by a `source: mute` override (F2).
7. Order: `hub.attention` descending, then severity descending, then `since` ascending.

- [ ] **Step 1:** Tests, table-driven, each a set of producer states, an index, receipts, policy, helper states and a clock, asserting the `notices` ids in order with their `hub` and the `dropped` reasons: one notice of each of the six classes passes unchanged except for `hub`; every drop reason of rule 2; the duplicate rule; stale then gone; dismiss, re-assert (still hidden), new `since` (back), `realert` (back); dismiss of yesterday's `occurrence` does not hide today's; snooze before and after `until`; acknowledge; each lowering of rule 6 alone and two together; an alarm during quiet hours with the cap reached stays `alarm`; quiet hours spanning midnight; no index; a producer `unavailable`; state equals the number not hidden; 25 malformed notices give 20 `dropped` lines.
- [ ] **Step 2:** Run them. Expected: fail, no such sensor.
- [ ] **Step 3:** Write the sensor. Timestamps are compared as datetimes (`as_datetime`), never as strings.
- [ ] **Step 4:** `uv run pytest -q tests/test_notices_hub.py`, then the full suite and `catalog_check --strict`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(notices): sensor.domosenso_notices, the union after policy and receipts (SPEC-077)`.

### Task 6: `verify` knows the kinds

**Files:**
- Modify: `tools/domosenso_cli/verify.py`
- Test: `tests/test_cli_verify.py` (with `tests/fakes.py` `FakeHA`)

**Interfaces:**
- Produces: a part `_notices(...)` of the `diffs` list and `sizes["notices"]`: for every producer named by the home's index, each notice in the running entity's `notices` attribute whose `kind` the index does not have, or whose `class` differs from the indexed kind's, is one diff line `<entity>: <notice id>: kind <kind> not in the index` (or `class <x>, index says <y>`); a producer in the index that does not exist in the running Home Assistant is one line; `sensor.domosenso_notice_kinds` whose `kinds` attribute differs from the home's `www/domosenso/notices/kinds.json` ids and revisions is one line `index in Home Assistant differs from the rendered one: deploy`.

- [ ] **Step 1:** Tests for each line and for a home with no index (the part reports nothing).
- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** Implement beside the existing parts.
- [ ] **Step 4:** `uv run pytest -q tests/test_cli_verify.py`, then the full suite. Expected: pass.
- [ ] **Step 5:** Commit: `feat(cli): verify compares running producers with the home's index of kinds (SPEC-077)`.

### Task 7: The hub in a running Home Assistant

**Files:**
- Create: `tools/notices-hub-check.py` (modelled on `tools/lights-presence-check.py`: the same container, image and REST helpers)
- Modify: `tools/check-all.sh` (one step beside the lights presence check), `docs/HOME_STAGING.md` (two or three sentences under "Screen changes": the hub has no card; its evidence is this check; a surface's scenes start with the first producer)

**Interfaces:**
- Consumes: everything above.
- The check builds a temporary home with the CLI from the fixture catalog (`demo-sensor`) and the real catalog (`notices`), adds a stub package with `sensor.demo_sensor_notices` (a trigger-based template sensor whose `notices` attribute is set by the event `demo_notices_set`), starts Home Assistant, and through the REST API (`POST /api/events/<type>`, `POST /api/services/script/…`, `GET /api/states/…`) asserts:
  1. one notice of each class from the fixture examples appears in `sensor.domosenso_notices` with a `hub` object;
  2. a notice of an undeclared kind is listed under `dropped` with `unknown_kind`;
  3. `script.domosenso_notice_respond` with `dismiss` hides a condition, and it is still hidden after `homeassistant.restart` (the receipt survived);
  4. `snooze` with `until` one minute ahead hides a suggestion and it returns after that minute;
  5. `acknowledge` on the finished-timer style reminder at `alarm` lowers `hub.attention` to `glance`;
  6. with quiet hours on and the window covering now, an `interrupt` is `glance` and an `alarm` stays `alarm`;
  7. three `dismiss` on one kind lower it to `silent`; `script.domosenso_notice_set_policy` for that kind brings it back;
  8. `mute` sets the kind to `silent` in `sensor.domosenso_notice_policy`.
  It prints one `ok` or `FAIL` line per assertion and exits non-zero on any failure.

- [ ] **Step 1:** Write the check; run it. Fix what it finds in the component (a failure here is a bug of Tasks 4 or 5: fix it there, with an offline test that reproduces it).
- [ ] **Step 2:** Wire it into `tools/check-all.sh` with the same skip rule the lights presence check has when Docker is absent.
- [ ] **Step 3:** Run `tools/check-all.sh` in full (run `npm ci` first if the worktree has no `node_modules`). Expected: every step `ok`.
- [ ] **Step 4:** Commit: `test(notices): the hub checked in a running Home Assistant (SPEC-077)`.

### Task 8: Upgrade note

- [ ] **Step 1:** Add a section to `docs/UPGRADE_NOTES.md`, above the home notices contract's: `## Notices hub (SPEC-077, development)`: a new component a home adds with `domosenso add notices`; nothing produces notices until the first producers are released; `render` now writes `domosenso/notices/`, `packages/domosenso_notice_kinds.yaml` and `www/domosenso/notices/` for a home that has a component with notices; no existing entity changes.
- [ ] **Step 2:** `uv run pytest -q tests/test_docs.py`. Commit: `docs: upgrade note for the notices hub`.

The pull request (base `claude/spec-home-notices` while #455 is open, `main` after it merges; reviewer `docere-priv`; no merge) is opened by the controller after the whole-branch review.
