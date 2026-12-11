# Home notices contract: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The catalog can describe, validate and test a notice, the notices a component emits, and the quantities they refer to. Nothing in a home changes.

**Architecture:** Three JSON Schemas (`notice`, `notices`, `quantity`) hold the shapes; one Python module, `tools/notices.py`, holds the rules a schema cannot express (class-dependent fields, ceilings, references between a notice and its kind). `tools/catalog_check.py` calls both for every component and quantity, so `tools/check-all.sh` covers them with no new step.

**Tech stack:** Python 3 with `uv`, `pytest`, `jsonschema` and `pyyaml` as already used by `tools/catalog_check.py`; YAML and JSON Schema 2020-12.

**Spec:** `docs/superpowers/specs/2026-12-10-home-notices-design.md`. This plan covers its "Order of work" piece 1 only. Pieces 2 to 5 get their own plans.

## Global constraints

- Work in the worktree on branch `claude/spec-home-notices`; pull request into `main`, reviewer `docere-priv`. Never tag by hand.
- A new capability gets a spec before code (`AGENTS.md`): Task 1 comes first.
- No household data: fixtures use fictional rooms (`living_room`, `workshop`) and names.
- Translation keys for notices live under `notice.*`; `en` is the source, `de` and `pl` must have every key (`de` Swiss Standard German, no `ß`).
- Contract version field is `notice: 1`. Enumerations, verbatim from the design:
  - class: `condition`, `event`, `reminder`, `activity`, `suggestion`, `question`
  - status: `active`, `resolved`, `withdrawn`, `expired`
  - severity: `info`, `warning`, `critical`
  - attention, ascending: `silent`, `glance`, `interrupt`, `alarm`
  - certainty: `observed`, `inferred`, `hypothesis`
  - subject type: `room`, `device`, `plant`, `person`, `home`
  - action type: `open`, `act`, `answer`; action style: `default`, `positive`, `destructive`
  - response: `presented`, `acknowledge`, `snooze`, `dismiss`, `useful`, `not_useful`, `wrong`, `mute`, `answer`
- Quantity ids, first set: `temperature`, `humidity`, `co2`, `pm2_5`, `voc`, `nox`, `noise`, `illuminance`, `power`, `soil_moisture`, `wind`.
- Every existing manifest must still pass `uv run tools/catalog_check.py --strict` after every task.
- Before the pull request: `tools/check-all.sh` green.

## Review focus

Inputs the design implies and a person will meet; each has a test in the task named.

1. A timestamp without a time zone (`2026-12-10T19:05:00`): rejected, because two screens would order it differently. Task 4.
2. A notice whose `kind` no installed component declares: rejected with the kind named, not a stack trace. Task 4.
3. `vars` holding a list or an object: rejected; a surface formats scalars only. Task 4.
4. An `id` that does not match its `kind` and `subject` (`climate-air.co2_high/room:kitchen` with subject `living_room`): rejected, because receipts are keyed by it. Task 4.
5. A component whose `notices.yaml` names a translation key missing from `en.json`: reported by the catalog check with the file and key. Task 3.

## File structure

| File | Responsibility |
|---|---|
| `.ai/specs/SPEC-076-2026-12-10-home-notices.md` | the contract surface and its stability levels |
| `docs/COMPATIBILITY.md` | the `notice.*` namespace and the new surfaces |
| `schemas/quantity.schema.json`, `quantities/<id>.yaml` | the quantity vocabulary |
| `schemas/notices.schema.json` | a component's `notices.yaml` |
| `schemas/notice.schema.json` | one notice |
| `schemas/receipt.schema.json` | one response |
| `schemas/component.schema.json` | `notices`, typed `provides.entities` and `consumes` |
| `tools/notices.py` | loading definitions, cross-field and cross-reference rules |
| `tools/catalog_check.py` | calls the above for the catalog |
| `tools/release_preflight.py` | refuses a release whose notice kinds broke without a revision and a note |
| `tools/catalog_index.py` | lists each component's kinds |
| `.ai/skills/{write-component-spec,new-component,check-home-upgrades}/SKILL.md` | the "Notices" step |
| `tests/test_quantities.py`, `tests/test_notices.py` | the tests |
| `tests/fixtures/notices/` | one valid notice per class, the invalid cases, receipts |
| `tests/fixtures/catalog/components/demo-sensor/` | the first component that declares notices |

---

### Task 1: SPEC-076 and the compatibility table

**Files:**
- Create: `.ai/specs/SPEC-076-2026-12-10-home-notices.md`
- Modify: `docs/COMPATIBILITY.md` (the translations table near line 154; a new "Notices" table)
- Modify: `AGENTS.md` (Layout: `quantities/<id>.yaml`; the manifest summary: `notices`)

**Interfaces:**
- Produces: the stability levels later tasks cite. `notice.schema.json` fields `additive-only`; the enumerations `stable`; `quantities/` ids `stable`; `notices.yaml` shape `additive-only`.

- [ ] **Step 1:** Check that no `SPEC-076` exists (`ls .ai/specs | grep SPEC-076`, on `origin/main` too). If taken, use the next free number here and in every later mention.
- [ ] **Step 2:** Write the spec in the shape of `SPEC-072` (Status: draft, awaiting the maintainer; Goal with the placement test; Approach; Inputs: none; the notice fields table; the manifest file; quantities; receipts; stability per surface; what is out of scope). Take the content from the design; the spec fixes the contract surface only and names the design as authority for the rest.
- [ ] **Step 3:** In `docs/COMPATIBILITY.md` add `notice.*` (notice text) to the namespaces row and a "Notices" table with the levels above.
- [ ] **Step 4:** Run `uv run pytest -q tests/test_docs.py tests/test_agents_check.py` and `uv run tools/agents_check.py`. Expected: pass.
- [ ] **Step 5:** Commit: `docs: SPEC-076 home notices contract`.

### Task 2: Quantities

**Files:**
- Create: `schemas/quantity.schema.json`, `quantities/{temperature,humidity,co2,pm2_5,voc,nox,noise,illuminance,power,soil_moisture,wind}.yaml`
- Modify: `tools/catalog_check.py` (`check_quantity`, called from `check_catalog`)
- Test: `tests/test_quantities.py`

**Interfaces:**
- Produces: `catalog_check.check_quantity(path: Path, catalog: Path) -> list[str]`; `notices.quantity_ids(catalog: Path) -> set[str]` in the new `tools/notices.py`.
- A quantity file: `{id, units: [str, ...], device_class: str | null, index: bool, names: {en, de, pl}}`. `index: true` for `voc` and `nox` (a sensor index, not a concentration). `additionalProperties: false`.

- [ ] **Step 1: Write the failing tests**

```python
import catalog_check as cc
from notices import quantity_ids
REPO = Path(__file__).resolve().parents[1]

def test_first_set_of_quantities():
    assert quantity_ids(REPO) == {"temperature", "humidity", "co2", "pm2_5", "voc", "nox", "noise",
                                  "illuminance", "power", "soil_moisture", "wind"}

def test_every_quantity_passes_and_names_three_languages():
    for path in sorted((REPO / "quantities").glob("*.yaml")):
        assert cc.check_quantity(path, REPO) == []

def test_indices_are_marked():
    data = {p.stem: yaml.safe_load(p.read_text()) for p in (REPO / "quantities").glob("*.yaml")}
    assert data["voc"]["index"] is True and data["nox"]["index"] is True and data["co2"]["index"] is False

def test_file_name_must_equal_id(tmp_path):
    (tmp_path / "quantities").mkdir()
    bad = tmp_path / "quantities" / "co2.yaml"
    bad.write_text("id: carbon\nunits: [ppm]\ndevice_class: carbon_dioxide\nindex: false\nnames: {en: CO2, de: CO2, pl: CO2}\n")
    assert any("id" in e for e in cc.check_quantity(bad, tmp_path))

def test_units_agree_with_the_bridge_schema():
    data = yaml.safe_load((REPO / "quantities" / "pm2_5.yaml").read_text())
    assert "µg/m³" in data["units"]
```

- [ ] **Step 2:** Run `uv run pytest -q tests/test_quantities.py`. Expected: fail, `No module named 'notices'`.
- [ ] **Step 3:** Write the schema, the eleven files (units as `schemas/frame-assistant-metadata.schema.json` lists them where it has the quantity), `quantity_ids` and `check_quantity` (schema, then file stem equals `id`), and call `check_quantity` from `check_catalog` the way `check_kind` is called.
- [ ] **Step 4:** Run the test file and `uv run tools/catalog_check.py --strict`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(catalog): quantities vocabulary (SPEC-076)`.

### Task 3: The notices a component declares

**Files:**
- Create: `schemas/notices.schema.json`, `tests/fixtures/catalog/components/demo-sensor/notices.yaml`
- Modify: `schemas/component.schema.json` (`notices: {version: 1, definition: <path>}`, same shape as `assistant`), `tools/notices.py`, `tools/catalog_check.py` (`check_component`, `check_translations`), `tests/fixtures/catalog/components/demo-sensor/component.yaml` and its `translations/{en,de,pl}.json`
- Test: `tests/test_notices.py`

**Interfaces:**
- Consumes: `quantity_ids` (Task 2).
- Produces: `notices.load_notices(component_dir: Path, manifest: dict, catalog: Path) -> dict[str, dict]`, keyed by kind id, raising `ValueError` with the file and the reason; `notices.ATTENTION = ("silent", "glance", "interrupt", "alarm")`.
- A kind in `notices.yaml`:

```yaml
kinds:
  - id: demo-sensor.co2_high          # must start with "<component id>."
    stability: stable                 # stable | additive-only | experimental
    revision: 1                       # integer from 1; rises with a breaking change to the kind
    class: condition
    subject: room
    severity: [warning, critical]     # the values it can take
    attention: glance                 # the ceiling
    certainty: [observed]
    facts: [{role: co2, quantity: co2}]
    reasons: [above_limit, rising]
    actions:
      - {id: open, type: open, page: air}
      - {id: retract, type: act, action: awnings.retract, confirmation: none, style: default}
      - {id: plus_one, type: act, run: script.demo_sensor_plus_one, style: positive}
    expires_after: null               # ISO 8601 duration; required for event, reminder, suggestion, question
    stale_after: PT15M
    text: {title_key: notice.co2_high.title, body_key: notice.co2_high.body,
           short_key: notice.co2_high.short, speech_key: notice.co2_high.speech,
           reasons_prefix: notice.co2_high.reason}
    attention_legacy: null            # or {key, label_key, icon}: the old attention item it stands for
```

- [ ] **Step 1: Write the failing tests**

```python
DEMO = REPO / "tests/fixtures/catalog/components/demo-sensor"
CAT = REPO / "tests/fixtures/catalog"

def demo():
    return load_notices(DEMO, yaml.safe_load((DEMO / "component.yaml").read_text()), REPO)

def test_demo_component_declares_one_kind_per_class():
    assert {k["class"] for k in demo().values()} == {"condition", "event", "reminder", "activity", "suggestion", "question"}

@pytest.mark.parametrize("change, message", [
    (lambda k: k.update(id="other.co2_high"), "must start with"),
    (lambda k: k.update(facts=[{"role": "co2", "quantity": "radon"}]), "unknown quantity"),
    (lambda k: k.update({"class": "event", "expires_after": None}), "expires_after"),
    (lambda k: k.update(attention="alarm", certainty=["hypothesis"]), "hypothesis"),
    (lambda k: k["actions"].append({"id": "x", "type": "act", "action": "a.b", "run": "script.c"}), "exactly one of"),
    (lambda k: k["actions"].append({"id": "x", "type": "act", "action": "awnings.fly"}), "unknown action"),
    (lambda k: k["actions"].append({"id": "open", "type": "open", "page": "air"}), "duplicate"),
])
def test_a_wrong_kind_is_refused_with_its_reason(tmp_path, change, message):
    # copy demo-sensor to tmp_path, apply `change` to the co2_high kind, expect ValueError matching `message`
    ...

def test_a_question_kind_needs_one_answer_action_with_two_options_or_more(tmp_path): ...

def test_missing_english_notice_key_is_reported_with_file_and_key(tmp_path):
    # Review focus 5: drop notice.co2_high.title from en.json
    errors, _ = cc.check_translations(copy)
    assert any("en.json" in e and "notice.co2_high.title" in e for e in errors)

def test_reason_keys_exist_for_every_reason(tmp_path):
    # notice.co2_high.reason.rising missing -> reported
    ...
```

Write the three `...` tests in full, in the style of the parametrised one.

- [ ] **Step 2:** Run `uv run pytest -q tests/test_notices.py`. Expected: fail, `cannot import name 'load_notices'`.
- [ ] **Step 3:** Write the schema and `load_notices`. Rules beyond the schema, each with the message the test matches: id prefix; unique kind ids and unique action ids within a kind; every `quantity` in `quantity_ids(catalog)`; `expires_after` set for event, reminder, suggestion, question; `hypothesis` in `certainty` only with attention `silent` or `glance`; an `act` has exactly one of `action` and `run`; an `action` exists in some catalog component's `assistant-actions.yaml` (read with `assistant_actions.load_actions`); `answer` only on class `question`, which has exactly one, with at least two options; `facts` not empty for suggestion and question. In `check_component` call it when the manifest has `notices`, as the `assistant` branch does. In `check_translations` require, for every kind, its text keys and one `<reasons_prefix>.<reason>` per reason, in `en`, `de` and `pl`.
- [ ] **Step 3a:** `check_component(path)` resolves its catalog with `_catalog_root(path)`, which for the demo component is `tests/fixtures/catalog`, not the repository. So the fixture catalog gets its own `quantities/co2.yaml` and `quantities/temperature.yaml` (copies), and the demo component's shipped kinds use only `open` and `run` actions. The `awnings.retract` line in the example above and the "unknown action" case are exercised in the tests against the real catalog (`load_notices(..., REPO)`) by adding the action to a copy of the kind.
- [ ] **Step 4:** Add six kinds to the demo component (one per class, fictional: `co2_high`, `cycle_finished`, `filter_due`, `cycle_running`, `air_now`, `what_is_this`) with their translations. Run the test file and `uv run tools/catalog_check.py --strict`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(catalog): components declare the notices they emit (SPEC-076)`.

### Task 4: One notice, one receipt

**Files:**
- Create: `schemas/notice.schema.json`, `schemas/receipt.schema.json`, `tests/fixtures/notices/{condition,event,reminder,activity,suggestion,question}.json`, `tests/fixtures/notices/receipts.json`
- Modify: `tools/notices.py`
- Test: `tests/test_notices.py`

**Interfaces:**
- Consumes: `load_notices`, `ATTENTION` (Task 3).
- Produces:
  - `notices.validate_notice(notice: dict, kinds: dict[str, dict]) -> list[str]` (empty: valid)
  - `notices.validate_receipt(receipt: dict, notice: dict) -> list[str]`
  - `notices.newer(a: dict, b: dict) -> dict` returns the notice with the later `updated`; equal: the higher `revision`
  - `notices.notice_id(kind: str, subject: dict) -> str` returns `kind` for `{type: home}`, else `f"{kind}/{type}:{key}"`
- Schema bounds (my call, part of the contract): `id` up to 200 characters, pattern `^[a-z0-9-]+\.[a-z0-9_]+(/(room|device|plant|person):[a-z0-9_.]+)?$`; `facts` up to 12; `actions` up to 4; `because` up to 3; `vars` values string, number or boolean, strings up to 200; rendered `title` up to 80 and `body` up to 300; timestamps ISO 8601 with an offset. `additionalProperties: false` for a producer; SPEC-076 states that a consumer ignores fields it does not know.

- [ ] **Step 1: Write the failing tests**

```python
FIX = REPO / "tests/fixtures/notices"
def good(name): return json.loads((FIX / f"{name}.json").read_text())

@pytest.mark.parametrize("name", ["condition", "event", "reminder", "activity", "suggestion", "question"])
def test_one_valid_notice_per_class(name):
    assert validate_notice(good(name), demo()) == []

@pytest.mark.parametrize("name, change, message", [
    ("condition", lambda n: n.update(updated="2026-12-10T19:05:00"), "time zone"),             # focus 1
    ("condition", lambda n: n.update(kind="nobody.knows", id="nobody.knows/room:living_room"), "unknown kind"),  # focus 2
    ("condition", lambda n: n["text"]["vars"].update(value=[1420]), "vars"),                   # focus 3
    ("condition", lambda n: n.update(id="demo-sensor.co2_high/room:kitchen"), "id does not match"),  # focus 4
    ("condition", lambda n: n.update(attention="interrupt"), "above the kind's ceiling"),
    ("condition", lambda n: n.update(severity="info"), "severity"),
    ("condition", lambda n: n.update(because=["sunny"]), "unknown reason"),
    ("condition", lambda n: n.update(certainty="hypothesis", attention="interrupt"), "hypothesis"),
    ("event", lambda n: n["time"].update(expires=None), "expires"),
    ("event", lambda n: n.update(occurrence=None), "occurrence"),
    ("reminder", lambda n: n["time"].update(due=None), "due"),
    ("activity", lambda n: n.update(progress={"value": 140, "max": 100, "unit": "%"}), "progress"),
    ("suggestion", lambda n: n.update(facts=[]), "facts"),
    ("suggestion", lambda n: n.update(text={"title": "Air the room", "body": "x", "lang": "en"}, facts=[]), "facts"),
    ("question", lambda n: n.update(actions=[]), "answer"),
    ("condition", lambda n: n["time"].update(expires="2026-12-10T18:00:00+01:00"), "before"),
    ("condition", lambda n: n.update(realert=True, revision=1), "realert"),
])
def test_a_wrong_notice_is_refused_with_its_reason(name, change, message):
    notice = good(name); change(notice)
    assert any(message in e for e in validate_notice(notice, demo()))

def test_the_later_copy_wins_and_a_late_older_one_is_dropped():
    old, new = good("condition"), good("condition")
    new.update(updated="2026-12-10T19:10:00+01:00", revision=4)
    assert newer(old, new) is new and newer(new, old) is new

def test_notice_id():
    assert notice_id("climate-air.co2_high", {"type": "room", "key": "living_room"}) == "climate-air.co2_high/room:living_room"
    assert notice_id("weather.warning", {"type": "home"}) == "weather.warning"

@pytest.mark.parametrize("response, name, ok", [
    ("dismiss", "condition", True), ("dismiss", "event", False),
    ("acknowledge", "event", True), ("snooze", "suggestion", True),
    ("useful", "suggestion", True), ("useful", "condition", False),
    ("answer", "question", True), ("answer", "condition", False),
    ("presented", "condition", False),   # attention glance: nothing was interrupted
    ("mute", "activity", True),
])
def test_which_response_fits_which_class(response, name, ok): ...

def test_an_answer_must_be_one_of_the_options(): ...
def test_a_receipt_for_an_event_names_its_occurrence(): ...
def test_snooze_needs_until_in_the_future_of_at(): ...
```

Write the `...` tests in full. `realert: true` is valid only with `revision` above 1.

- [ ] **Step 2:** Run `uv run pytest -q tests/test_notices.py`. Expected: fail, `cannot import name 'validate_notice'`.
- [ ] **Step 3:** Write the two schemas, the six fixtures (subjects `living_room` and `workshop`, kinds of the demo component) and the four functions. `validate_notice` runs the schema first and returns its errors alone when there are any; then the kind lookup; then the class rules of the design's "Classes", "Identity and lifecycle" and "Actions and responses" sections. The response table is the design's; `presented` needs the notice's attention to be `interrupt` or `alarm`.
- [ ] **Step 4:** Run the test file. Expected: pass.
- [ ] **Step 5:** In `check_component`, validate every file in a component's optional `notices/examples/*.json` against its own kinds, and add two examples to the demo component, so a producer's documentation cannot drift from its declaration. Run `uv run tools/catalog_check.py --strict`. Expected: pass.
- [ ] **Step 6:** Commit: `feat(catalog): notice and receipt schemas with their rules (SPEC-076)`.

### Task 5: What a provided or consumed entity means

**Files:**
- Modify: `schemas/component.schema.json` (`provides`, `consumes`), `tools/catalog_check.py`
- Modify: `components/climate-air/component.yaml` (annotate its air and climate entities; no version bump: a manifest annotation changes no rendered file, confirm with `uv run pytest -q tests/test_cli_stamps.py` and state it in the pull request)
- Test: `tests/test_notices.py`

**Interfaces:**
- Consumes: `quantity_ids` (Task 2).
- Produces: optional `quantity: <quantity id>` and `subject: room | device | plant | person | home` on an entry of `provides.entities` and of `consumes`. The schema types what exists today and forbids nothing: `provides` an object whose `entities`, when present, is a list of objects with a string `id`; `consumes` a list of objects. No `additionalProperties: false`.

- [ ] **Step 1: Write the failing tests**

```python
def test_every_manifest_still_passes_the_typed_schema():
    for path in sorted((REPO / "components").glob("*/component.yaml")):
        assert cc._schema_errors("component", yaml.safe_load(path.read_text()), str(path)) == []

def test_climate_air_says_what_its_air_entities_measure():
    entities = yaml.safe_load((REPO / "components/climate-air/component.yaml").read_text())["provides"]["entities"]
    measured = {e["quantity"] for e in entities if "quantity" in e}
    assert {"co2", "pm2_5", "voc", "nox", "temperature", "humidity"} <= measured
    assert all(e["subject"] == "room" for e in entities if "quantity" in e)

def test_an_unknown_quantity_on_an_entity_is_reported(tmp_path):
    # copy the demo component, set quantity: radon on a provided entity
    assert any("radon" in e for e in cc.check_component(copy / "component.yaml"))

def test_a_provides_that_is_a_list_is_refused():
    assert cc._schema_errors("component", {**minimal_manifest(), "provides": []}, "x")
```

- [ ] **Step 2:** Run the four tests. Expected: the second and third fail.
- [ ] **Step 3:** Type the two properties, add the quantity check to `check_component`, annotate climate-air. A pattern id that expands to several quantities (`sensor.<air>_{carbon_dioxide,pm2_5,...}`) is split into one entry per quantity only if `tests/test_cli_verify.py` and `tests/test_catalog_content.py` still pass; otherwise add `quantities: {carbon_dioxide: co2, pm2_5: pm2_5, voc_index: voc, nox_index: nox}` on the pattern entry, type that in the schema instead, and adjust the second test to read it.
- [ ] **Step 4:** Run `uv run pytest -q -n auto` and `uv run tools/catalog_check.py --strict`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(catalog): quantity and subject on provided and consumed entities (SPEC-076)`.

### Task 6: Staying in step with the components

Implements the design's "Keeping it in step with the components", rules 1 to 3 and 6. Rule 4 is
built with the hub; rule 5 is stated in SPEC-076 (Task 1).

**Files:**
- Modify: `tools/notices.py`, `tools/catalog_check.py` (`check_component`), `tools/release_preflight.py` (`problems`), `tools/catalog_index.py` (`build`)
- Modify: `.ai/skills/write-component-spec/SKILL.md`, `.ai/skills/new-component/SKILL.md`, `.ai/skills/check-home-upgrades/SKILL.md`
- Modify: the demo component's `component.yaml` (a `script.demo_sensor_plus_one` under `provides`, quantities on its entities)
- Test: `tests/test_notices.py`, `tests/test_release_preflight.py` (create if absent; follow the existing test of `release_preflight.problems` if there is one)

**Interfaces:**
- Consumes: `load_notices` (Task 3); `quantity` on entities (Task 5).
- Produces:
  - `notices.check_references(manifest: dict, kinds: dict[str, dict], catalog: Path) -> list[str]`
  - `notices.breaking_changes(old: dict[str, dict], new: dict[str, dict]) -> list[str]`, one line per change, each starting with the kind id
  - `catalog_index.build()` gains, per component, `notices: [{id, class, stability, revision}]`

- [ ] **Step 1: Write the failing tests**

```python
def test_a_fact_needs_an_entity_of_that_quantity_in_the_manifest(tmp_path):
    # demo copy: remove quantity co2 from every provided/consumed/upstream entity
    assert any("demo-sensor.co2_high" in e and "co2" in e and "no entity" in e for e in errors)

def test_a_run_script_must_be_provided_by_the_component(tmp_path):
    # demo copy: drop script.demo_sensor_plus_one from provides
    assert any("script.demo_sensor_plus_one" in e and "provides" in e for e in errors)

def test_another_components_action_must_be_consumed(tmp_path):
    # real catalog, a copy of a kind with action awnings.retract and no consumes entry
    assert any("awnings.retract" in e and "consumes" in e for e in errors)

@pytest.mark.parametrize("change, breaking", [
    (lambda k: k.pop("demo-sensor.co2_high"), True),                         # removed
    (lambda k: k["demo-sensor.co2_high"].update({"class": "event"}), True),
    (lambda k: k["demo-sensor.co2_high"].update(subject="home"), True),
    (lambda k: k["demo-sensor.co2_high"].update(attention="interrupt"), True),   # louder
    (lambda k: k["demo-sensor.co2_high"].update(attention="silent"), False),     # quieter
    (lambda k: k["demo-sensor.co2_high"]["reasons"].remove("rising"), True),
    (lambda k: k["demo-sensor.co2_high"]["reasons"].append("stuffy"), False),
    (lambda k: k["demo-sensor.co2_high"]["severity"].remove("critical"), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"].pop(0), True),
    (lambda k: k.update({"demo-sensor.new": dict(k["demo-sensor.co2_high"], id="demo-sensor.new")}), False),
    (lambda k: k["demo-sensor.co2_high"].update(text={**k["demo-sensor.co2_high"]["text"], "title_key": "notice.x"}), True),
])
def test_what_counts_as_a_breaking_change(change, breaking):
    old, new = demo(), copy.deepcopy(demo()); change(new)
    assert bool(breaking_changes(old, new)) is breaking

def test_experimental_kinds_may_change_freely():
    old = demo(); old["demo-sensor.co2_high"]["stability"] = "experimental"
    new = copy.deepcopy(old); new.pop("demo-sensor.co2_high")
    assert breaking_changes(old, new) == []

def test_a_breaking_change_without_revision_and_upgrade_note_blocks_the_release(tmp_path):
    # a git repository in tmp_path: demo component committed and tagged demo-sensor/0.1.0, then the
    # co2_high kind's class changed with revision still 1 and no UPGRADE.md line
    out = release_preflight.problems(tmp_path, "demo-sensor")
    assert any("demo-sensor.co2_high" in p and "revision" in p for p in out)
    assert any("demo-sensor.co2_high" in p and "UPGRADE.md" in p for p in out)

def test_the_same_change_with_revision_2_version_bump_and_note_passes(tmp_path): ...
def test_a_component_never_released_has_nothing_to_compare(tmp_path): ...
def test_catalog_index_lists_each_components_kinds():
    assert catalog_index.build(CAT)["components"]["demo-sensor"]["notices"][0].keys() == {"id", "class", "stability", "revision"}
```

Write the `...` tests in full. Adapt the last assertion to the real shape `build` returns for a component.

- [ ] **Step 2:** Run the new tests. Expected: fail, `cannot import name 'check_references'`.
- [ ] **Step 3:** Write `check_references` and call it from `check_component` after `load_notices`. Write `breaking_changes`: a kind whose old `stability` is `experimental` is skipped; for the rest the breaking changes are exactly the `True` rows above (attention compared by its position in `ATTENTION`). In `release_preflight.problems`, read the component's `notices.yaml` at its latest tag `<id>/<version>` with `git show`, compare, and for every kind with breaking changes require a higher `revision`, a manifest `version` above the tag's and the kind id in the component's `UPGRADE.md`. No tag: nothing to compare.
- [ ] **Step 4:** Add the kinds to `catalog_index.build`, regenerate the index (`uv run tools/catalog_index.py`) and commit the regenerated file with the change.
- [ ] **Step 5:** In the three skills add a "Notices" step with this text, adapted to each skill's numbering: "Notices: say what the change tells people. List the kinds it adds or changes in `notices.yaml` (class, severity, attention ceiling, facts, actions), bump a kind's `revision` for a breaking change (`tools/notices.py`, `breaking_changes`) and name the kind in `UPGRADE.md`. A change that tells people nothing says so." Run `uv run tools/install_skills.py` if the skill links need refreshing and `uv run tools/agents_check.py`.
- [ ] **Step 6:** Run `uv run pytest -q -n auto` and `uv run tools/catalog_check.py --strict`. Expected: pass.
- [ ] **Step 7:** Commit: `feat(catalog): notices stay in step with their components (SPEC-076)`.

### Task 7: Whole-catalog check and the pull request

- [ ] **Step 1:** Add a line to `docs/UPGRADE_NOTES.md`: new optional manifest surfaces, no action for a home.
- [ ] **Step 2:** Run `tools/check-all.sh`. Expected: every step `ok` (the Home Assistant image and website steps as the script decides locally).
- [ ] **Step 3:** Commit, push the branch, open the pull request into `main` with the spec, the design and this plan linked, request review from `docere-priv`. Do not merge.
