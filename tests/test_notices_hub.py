"""SPEC-077: the notices hub's package.

The package renders from the demo home's inputs; its Home Assistant templates are then evaluated
here the way Home Assistant runs a trigger-based template entity: the block's conditions with the
trigger and the clock (no `this`), then the entity's state and attributes with `this`, the entity as
it was before the trigger. A rendered value is parsed the way Home Assistant parses a template's
result (a Python literal when it is one, else the text). The harness is at the top so that other
sensors of the package can be run the same way.
"""
import ast
import json
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import jinja2
import pytest
import yaml

import catalog_check as cc
from domosenso_render import render_component
from notices import ATTENTION, RESPONSE_CLASSES, validate_notice, validate_receipt

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "components/notices"
DEMO_INPUTS = ROOT / "examples/demo-home/inputs/notices.yaml"
LOCAL = timezone(timedelta(hours=1))
NOW = datetime(2026, 12, 10, 9, 0, tzinfo=LOCAL)
RESPONSE, POLICY = "domosenso_notice_response", "domosenso_notice_policy"
TIMESTAMP = r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$"


# --- harness ---------------------------------------------------------------------------------------

def render(tmp_path, **overrides):
    inputs = {**yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8")), **overrides}
    render_component(COMPONENT, inputs, tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text(encoding="utf-8"))


def parse(text):
    """A template's result as Home Assistant keeps it: a Python literal when it is one, else the text."""
    try:
        return ast.literal_eval(text)
    except (ValueError, SyntaxError):
        return text


class States:
    """`states(...)`, and `states.person` as a list of state objects."""

    def __init__(self, states):
        self._states = states

    def __call__(self, entity_id):
        return self._states.get(entity_id, ("unknown", {}))[0]

    def __getattr__(self, domain):
        return [SimpleNamespace(entity_id=e, state=s, attributes=a)
                for e, (s, a) in self._states.items() if e.startswith(domain + ".")]


def _as_datetime(value, default=None):
    if isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return default


def _is_number(value):
    """Home Assistant's is_number: a finite number, or text that reads as one."""
    if isinstance(value, bool):
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def environment(now=NOW, states=None, **variables):
    """A Jinja environment with Home Assistant's functions the package uses, and its globals. `states`
    is a mapping entity id -> (state, attributes); a missing entity is `unknown` without attributes."""
    env = jinja2.Environment(undefined=jinja2.StrictUndefined, extensions=["jinja2.ext.loopcontrols"])
    env.tests["match"] = lambda value, pattern: isinstance(value, str) and re.match(pattern, value) is not None
    states = states if states is not None else {}
    glob = {
        "states": States(states),
        "state_attr": lambda e, a: states.get(e, ("unknown", {}))[1].get(a),
        "is_state": lambda e, s: states.get(e, ("unknown", {}))[0] == s,
        "is_number": _is_number,
        "now": lambda: now,
        "as_datetime": _as_datetime,
        "timedelta": timedelta,
        "none": None,
        "true": True,
        "false": False,
        **variables,
    }
    return env, glob


def evaluate(template, now=NOW, states=None, **variables):
    env, glob = environment(now, states, **variables)
    return parse(env.from_string(template).render(**glob).strip())


def event(event_type, data, fired=NOW):
    """`trigger` of an event trigger."""
    return SimpleNamespace(platform="event", event=SimpleNamespace(event_type=event_type, data=data, time_fired=fired))


def entity(state="unknown", attributes=None):
    """`this`: the entity as it was before the trigger."""
    return SimpleNamespace(state=state, attributes=dict(attributes or {}))


def block_of(pkg, entity_id):
    """The template block and the sensor in it whose default_entity_id is entity_id."""
    for block in pkg["template"]:
        for sensor in block.get("sensor", []):
            if sensor.get("default_entity_id") == entity_id:
                return block, sensor
    raise KeyError(entity_id)


def run(block, sensor, trigger, this, now=NOW, states=None):
    """One trigger of a trigger-based template sensor: `this` unchanged when a condition fails, else
    the entity as Home Assistant stores it (state as text, attributes parsed)."""
    for condition in block.get("conditions", []):
        assert condition["condition"] == "template"
        if evaluate(condition["value_template"], now, states, trigger=trigger) is not True:
            return this
    values = dict(trigger=trigger, this=this)
    attributes = {k: evaluate(v, now, states, **values) for k, v in sensor.get("attributes", {}).items()}
    state = str(evaluate(sensor["state"], now, states, **values))
    return entity(state, attributes)


# --- receipts ------------------------------------------------------------------------------------

RECEIPTS, POLICIES = "sensor.domosenso_notice_receipts", "sensor.domosenso_notice_policy"


def receipt(**fields):
    return {"id": "plants.dry/plant:fern", "revision": 1, "response": "dismiss", "surface": "frame", **fields}


@pytest.fixture
def pkg(tmp_path):
    return render(tmp_path)


def test_a_valid_response_is_stored_with_defaults(pkg):
    block, sensor = block_of(pkg, RECEIPTS)
    fired = datetime(2026, 12, 10, 8, 0, tzinfo=timezone.utc)
    out = run(block, sensor, event(RESPONSE, receipt(response="snooze"), fired), entity())
    assert out.state == "1"
    [stored] = out.attributes["receipts"]
    assert stored == {"id": "plants.dry/plant:fern", "revision": 1, "response": "snooze",
                      "until": (fired + timedelta(minutes=15)).isoformat(), "surface": "frame", "at": fired.isoformat()}
    assert out.attributes["component"] == "notices"
    # A given `at` and `until`, `occurrence`, `value` and `person` are kept as they came.
    given = receipt(response="answer", occurrence="2026-12-10", value="yes", person="person.alex",
                    at="2026-12-10T08:59:00+01:00")
    out = run(block, sensor, event(RESPONSE, given), out)
    assert out.state == "2" and out.attributes["receipts"][-1] == given
    until = (NOW + timedelta(hours=1)).isoformat()
    out = run(block, sensor, event(RESPONSE, receipt(response="snooze", until=until)), out)
    assert out.attributes["receipts"][-1]["until"] == until
    assert "kind" not in out.attributes["receipts"][-1]


def test_receipts_are_cut_to_receipts_kept(tmp_path):
    block, sensor = block_of(render(tmp_path, receipts_kept=3), RECEIPTS)
    this = entity()
    for revision in range(1, 6):
        this = run(block, sensor, event(RESPONSE, receipt(response="useful", revision=revision)), this)
    assert this.state == "3"
    assert [r["revision"] for r in this.attributes["receipts"]] == [3, 4, 5]


@pytest.mark.parametrize("data", [
    {k: v for k, v in receipt().items() if k != "id"},
    receipt(id=7),
    receipt(response="loud"),
    ["plants.dry/plant:fern", "dismiss"],
    "dismiss",
    {k: v for k, v in receipt().items() if k != "revision"},
    receipt(revision="1"),
    receipt(revision=True),
    {k: v for k, v in receipt().items() if k != "surface"},
    receipt(surface=["frame"]),
    receipt(surface=""),
    receipt(response="snooze", until=(NOW - timedelta(minutes=1)).isoformat()),
    receipt(response="snooze", until="tomorrow"),
])
def test_a_malformed_response_changes_nothing(pkg, data):
    block, sensor = block_of(pkg, RECEIPTS)
    before = run(block, sensor, event(RESPONSE, receipt(response="presented")), entity())
    assert run(block, sensor, event(RESPONSE, data), before) is before
    # The same payload as a mute does not touch the policy either.
    mute = {**data, "response": "mute"} if isinstance(data, dict) and data["response"] != "loud" else data
    pblock, psensor = block_of(pkg, POLICIES)
    this = entity("0", {"component": "notices", "kinds": {}})
    assert run(pblock, psensor, event(RESPONSE, mute), this) is this


def test_strikes_count_dismissals_and_a_policy_event_clears_them(pkg):
    block, sensor = block_of(pkg, RECEIPTS)
    this = entity()
    for response in ("dismiss", "dismiss", "not_useful", "useful", "acknowledge"):
        this = run(block, sensor, event(RESPONSE, receipt(response=response)), this)
    this = run(block, sensor, event(RESPONSE, receipt(id="weather.wind", response="dismiss")), this)
    assert this.attributes["strikes"] == {"plants.dry": 3, "weather.wind": 1}
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "attention": "glance"}), this)
    assert this.attributes["strikes"] == {"plants.dry": 0, "weather.wind": 1}
    assert this.state == "6" and len(this.attributes["receipts"]) == 6


def test_presented_counts_the_local_date_and_restarts(pkg):
    block, sensor = block_of(pkg, RECEIPTS)
    this = entity()
    for minute in range(3):
        this = run(block, sensor, event(RESPONSE, receipt(response="presented")), this, NOW + timedelta(minutes=minute))
    this = run(block, sensor, event(RESPONSE, receipt(response="dismiss")), this)
    assert this.attributes["presented"] == {"date": "2026-12-10", "count": 3}
    # 23:30 UTC on the 10th is already the 11th in the home's time zone.
    tomorrow = datetime(2026, 12, 11, 0, 30, tzinfo=LOCAL)
    this = run(block, sensor, event(RESPONSE, receipt(response="dismiss")), this, tomorrow)
    assert this.attributes["presented"] == {"date": "2026-12-11", "count": 0}
    this = run(block, sensor, event(RESPONSE, receipt(response="presented")), this, tomorrow)
    assert this.attributes["presented"] == {"date": "2026-12-11", "count": 1}


# --- policy --------------------------------------------------------------------------------------

def test_mute_silences_the_kind(pkg):
    block, sensor = block_of(pkg, POLICIES)
    this = entity()
    # A response other than mute does not touch the policy.
    assert run(block, sensor, event(RESPONSE, receipt(response="dismiss")), this) is this
    this = run(block, sensor, event(RESPONSE, receipt(response="mute")), this)
    assert this.state == "1"
    assert this.attributes == {"component": "notices",
                               "kinds": {"plants.dry": {"attention": "silent", "quiet_exempt": None, "source": "mute"}}}
    # Mute keeps a quiet exemption the kind has.
    this = run(block, sensor, event(POLICY, {"kind": "weather.wind", "quiet_exempt": True}), this)
    this = run(block, sensor, event(RESPONSE, receipt(id="weather.wind", response="mute")), this)
    assert this.attributes["kinds"]["weather.wind"] == {"attention": "silent", "quiet_exempt": True, "source": "mute"}


def test_a_policy_event_changes_only_the_keys_it_carries(pkg):
    block, sensor = block_of(pkg, POLICIES)
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "attention": "glance", "quiet_exempt": True}), entity())
    assert this.attributes["kinds"] == {"plants.dry": {"attention": "glance", "quiet_exempt": True}}
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "attention": "silent"}), this)
    assert this.attributes["kinds"] == {"plants.dry": {"attention": "silent", "quiet_exempt": True}}
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "quiet_exempt": None}), this)
    assert this.attributes["kinds"] == {"plants.dry": {"attention": "silent", "quiet_exempt": None}}
    this = run(block, sensor, event(POLICY, {"kind": "weather.wind", "attention": "glance"}), this)
    assert this.state == "2"
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "attention": None}), this)
    assert this.state == "1" and this.attributes["kinds"] == {"weather.wind": {"attention": "glance", "quiet_exempt": None}}
    # Both reset at once: removed. A kind that has no override and gets nulls stays absent.
    this = run(block, sensor, event(POLICY, {"kind": "weather.wind", "attention": None, "quiet_exempt": None}), this)
    this = run(block, sensor, event(POLICY, {"kind": "lights.left_on", "attention": None}), this)
    assert this.state == "0" and this.attributes["kinds"] == {}


@pytest.mark.parametrize("data", [
    {"attention": "glance"},
    {"kind": 3, "attention": "glance"},
    {"kind": "plants.dry", "attention": "loud"},
    {"kind": "plants.dry", "quiet_exempt": "yes"},
    ["plants.dry"],
])
def test_a_malformed_policy_event_changes_nothing(pkg, data):
    this = entity("1", {"component": "notices", "kinds": {"plants.dry": {"attention": "glance", "quiet_exempt": None}},
                        })
    block, sensor = block_of(pkg, POLICIES)
    assert run(block, sensor, event(POLICY, data), this) is this
    rblock, rsensor = block_of(pkg, RECEIPTS)
    receipts = entity("0", {"component": "notices", "receipts": [], "strikes": {"plants.dry": 2},
                            "presented": {"date": "2026-12-10", "count": 0}})
    assert run(rblock, rsensor, event(POLICY, data), receipts) is receipts


def test_states_are_numbers_from_the_first_trigger(pkg):
    for entity_id, trigger in ((RECEIPTS, event(POLICY, {"kind": "plants.dry"})),
                               (POLICIES, event(POLICY, {"kind": "plants.dry", "attention": "glance"}))):
        block, sensor = block_of(pkg, entity_id)
        out = run(block, sensor, trigger, entity())
        assert out.state.isdigit(), (entity_id, out.state)
        assert out.attributes["component"] == "notices"


# --- scripts -------------------------------------------------------------------------------------

def _variables(step, **given):
    return {k: evaluate(v, **given) if isinstance(v, str) else v for k, v in step["variables"].items()}


def respond(pkg, states=None, user_id=None, **fields):
    """What script.domosenso_notice_respond fires: the event's data, or None when it fires nothing."""
    sequence = pkg["script"]["domosenso_notice_respond"]["sequence"]
    given = dict(fields, context=SimpleNamespace(user_id=user_id))
    variables = {}
    for step in sequence:
        scope = {**given, **variables}
        if "variables" in step:
            variables.update({k: evaluate(v, states=states, **scope) for k, v in step["variables"].items()})
        elif step.get("condition") == "template":
            if evaluate(step["value_template"], states=states, **scope) is not True:
                return None
        elif "event" in step:
            assert step["event"] == RESPONSE
            return {k: evaluate(v, states=states, **scope) for k, v in step["event_data"].items()}
    raise AssertionError("no event step")


def test_respond_fills_revision_surface_at_and_person(pkg):
    states = {
        "sensor.domosenso_notices": ("1", {"notices": [{"id": "weather.wind", "revision": 2},
                                                       {"id": "plants.dry/plant:fern", "revision": 4}]}),
        "person.alex": ("home", {"user_id": "u-alex"}),
        "person.sam": ("home", {"user_id": None}),
    }
    data = respond(pkg, states, user_id="u-alex", id="plants.dry/plant:fern", response="dismiss")
    assert data["revision"] == 4 and data["surface"] == "script" and data["person"] == "person.alex"
    assert data["at"] == NOW.isoformat() and data["id"] == "plants.dry/plant:fern" and data["response"] == "dismiss"
    assert re.match(TIMESTAMP, data["at"])
    # Given revision and surface win; a caller without a user is nobody.
    data = respond(pkg, states, id="plants.dry/plant:fern", response="snooze", revision=3, surface="frame",
                   until="2026-12-10T10:00:00+01:00", occurrence="2026-12-10")
    assert (data["revision"], data["surface"], data["person"]) == (3, "frame", None)
    assert (data["until"], data["occurrence"]) == ("2026-12-10T10:00:00+01:00", "2026-12-10")
    # A notice that is not there and no revision: nothing is fired.
    assert respond(pkg, states, id="lights.left_on", response="dismiss") is None
    assert respond(pkg, {}, id="lights.left_on", response="dismiss", revision=1)["revision"] == 1


def test_respond_event_is_stored(pkg):
    """The script's event, as the receipts sensor sees it."""
    states = {"sensor.domosenso_notices": ("1", {"notices": [{"id": "weather.wind", "revision": 2}]})}
    data = respond(pkg, states, id="weather.wind", response="acknowledge")
    block, sensor = block_of(pkg, RECEIPTS)
    out = run(block, sensor, event(RESPONSE, data), entity())
    assert out.attributes["receipts"][0]["revision"] == 2


def set_policy(pkg, **fields):
    """The data of the event script.domosenso_notice_set_policy fires."""
    [step] = pkg["script"]["domosenso_notice_set_policy"]["sequence"]
    for option in step["choose"]:
        if all(evaluate(c["value_template"], **fields) is True for c in option["conditions"]):
            sequence = option["sequence"]
            break
    else:
        sequence = step["default"]
    [fire] = sequence
    assert fire["event"] == POLICY
    return {k: evaluate(v, **fields) for k, v in fire["event_data"].items()}


def test_set_policy_sends_only_the_fields_it_was_given(pkg):
    assert set_policy(pkg, kind="plants.dry") == {"kind": "plants.dry"}
    assert set_policy(pkg, kind="plants.dry", attention="glance") == {"kind": "plants.dry", "attention": "glance"}
    assert set_policy(pkg, kind="plants.dry", quiet_exempt=True) == {"kind": "plants.dry", "quiet_exempt": True}
    assert set_policy(pkg, kind="plants.dry", attention=None, quiet_exempt=None) == {
        "kind": "plants.dry", "attention": None, "quiet_exempt": None}


# --- helpers, recorder, contract -----------------------------------------------------------------

def test_policy_helpers_are_seeded_once(pkg):
    assert set(pkg["input_boolean"]) == {"domosenso_notices_quiet_hours", "domosenso_notices_seeded"}
    assert set(pkg["input_datetime"]) == {"domosenso_notices_quiet_from", "domosenso_notices_quiet_until"}
    assert set(pkg["input_number"]) == {"domosenso_notices_interrupts_per_day"}
    for domain in ("input_boolean", "input_datetime", "input_number"):
        for helper in pkg[domain].values():
            assert "initial" not in helper
    for helper in pkg["input_datetime"].values():
        assert helper["has_date"] is False and helper["has_time"] is True
    seed = next(a for a in pkg["automation"] if a["id"] == "domosenso_notices_policy_seed")
    assert {"condition": "state", "entity_id": "input_boolean.domosenso_notices_seeded", "state": "off"} in seed["conditions"]
    reset = yaml.safe_dump(pkg["script"]["domosenso_notices_reset_policy"])
    assert "domosenso_notices_quiet_hours" in reset and "22:00:00" in reset and "07:00:00" in reset
    assert "value: 6" in reset
    assert "domosenso_notices_reset_policy" in yaml.safe_dump(seed["actions"])


def test_seeds_follow_the_inputs(tmp_path):
    pkg = render(tmp_path, quiet_hours={"enabled": False, "from": "23:15"}, interrupts_per_day=2)
    reset = yaml.safe_dump(pkg["script"]["domosenso_notices_reset_policy"])
    assert "turn_off" in reset and "23:15:00" in reset and "07:00:00" in reset and "value: 2" in reset


def test_the_four_sensors_are_kept_out_of_the_recorder(pkg):
    assert set(pkg["recorder"]["exclude"]["entities"]) == {
        "sensor.domosenso_notices", RECEIPTS, POLICIES, "sensor.domosenso_notice_kinds"}


def test_the_package_has_no_empty_mapping(pkg):
    """Home Assistant 2026.9.2 empties `selector: {text: {}}` when it comes from a package, and then
    disables the whole script ("Only one type can be specified. Found  at 'fields.id.selector'"), seen
    by tools/notices-hub-check.py; `{text: null}` loads. check_config does not count it as an error."""
    def empty(node, path):
        if isinstance(node, dict):
            found = [path] if not node else []
            return found + [p for k, v in node.items() for p in empty(v, f"{path}.{k}")]
        if isinstance(node, list):
            return [p for i, v in enumerate(node) for p in empty(v, f"{path}.{i}")]
        return []

    assert empty(pkg, "package") == []


def test_vocabularies_are_the_contract():
    """The template holds the responses and the attention order once; they are the catalog's."""
    source = (COMPONENT / "templates/package.yaml.j2").read_text(encoding="utf-8")

    def constant(name):
        return ast.literal_eval(re.search(rf"set {name} = (\[[^\]]*\])", source).group(1))

    schema = json.loads((ROOT / "schemas/receipt.schema.json").read_text())
    responses = constant("RESPONSES")
    assert set(responses) == set(schema["properties"]["response"]["enum"])
    assert set(RESPONSE_CLASSES) <= set(responses) and len(responses) == len(set(responses))
    assert tuple(constant("ATTENTION")) == ATTENTION


def test_manifest_and_translations_are_clean():
    assert cc.check_component(COMPONENT / "component.yaml") == []
    errors, warnings = cc.check_translations(COMPONENT)
    assert errors == [] and warnings == []
    keys = [set(cc._load_translation(COMPONENT / f"translations/{lang}.json")[0]) for lang in ("en", "de", "pl")]
    assert keys[0] == keys[1] == keys[2]
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text())
    assert "notices" not in manifest and manifest["version"] == "0.4.0"
    provided = {e["id"] for e in manifest["provides"]["entities"]}
    assert {"sensor.domosenso_notices", RECEIPTS, POLICIES, "script.domosenso_notice_respond", "script.domosenso_notice_set_policy",
            "script.domosenso_notices_reset_policy"} <= provided


# --- stored receipts are receipts; nothing restored wipes the memory -------------------------------

NOTICE = {"id": "plants.dry/plant:fern", "class": "condition", "attention": "interrupt"}


@pytest.mark.parametrize("data, notice", [
    (receipt(), NOTICE),
    (receipt(response="snooze", occurrence="2026-12-10", person="person.alex", at="2026-12-10T08:59:00+01:00",
             until="2026-12-10T10:00:00+01:00"), {**NOTICE, "occurrence": "2026-12-10"}),
    (receipt(response="presented"), NOTICE),
    (receipt(response="answer", value="yes", person="person.sam", at="2026-12-10T08:59:00+01:00"),
     {**NOTICE, "class": "question", "actions": [{"type": "answer", "options": [{"value": "yes"}]}]}),
])
def test_a_stored_receipt_is_a_valid_receipt(pkg, data, notice):
    block, sensor = block_of(pkg, RECEIPTS)
    [stored] = run(block, sensor, event(RESPONSE, data), entity()).attributes["receipts"]
    assert validate_receipt(stored, notice) == []
    assert None not in stored.values()


def test_numbers_and_blanks_from_the_script_are_normalised(pkg):
    """Home Assistant turns "42" in event_data into 42; a blank text field is absent."""
    block, sensor = block_of(pkg, RECEIPTS)
    data = receipt(response="answer", value=42, occurrence=7, surface=123, until="")
    [stored] = run(block, sensor, event(RESPONSE, data), entity()).attributes["receipts"]
    assert (stored["value"], stored["occurrence"], stored["surface"]) == ("42", "7", "123")
    assert "until" not in stored
    [stored] = run(block, sensor, event(RESPONSE, receipt(value="", occurrence="")), entity()).attributes["receipts"]
    assert "value" not in stored and "occurrence" not in stored
    assert run(block, sensor, event(RESPONSE, receipt(surface="")), entity()).state == "unknown"


@pytest.mark.parametrize("this", [
    None,
    entity("3", {"receipts": "not a list", "strikes": ["plants.dry"], "presented": "today"}),
    entity("3", {"receipts": {"a": 1}, "strikes": {"plants.dry": "two"}, "presented": {"date": "2026-12-10", "count": "x"}}),
])
def test_nothing_restored_wrongly_fails_the_receipts(pkg, this):
    block, sensor = block_of(pkg, RECEIPTS)
    out = run(block, sensor, event(RESPONSE, receipt(response="dismiss")), this)
    assert out.state == "1" and len(out.attributes["receipts"]) == 1
    assert out.attributes["strikes"] == {"plants.dry": 1}
    assert out.attributes["presented"] == {"date": "2026-12-10", "count": 0}
    out = run(block, sensor, event(POLICY, {"kind": "plants.dry"}), this)
    assert out.state == "0" and out.attributes["strikes"] == {"plants.dry": 0}


@pytest.mark.parametrize("this", [
    None,
    entity("1", {"kinds": ["plants.dry"]}),
    entity("1", {"kinds": {"plants.dry": "silent"}}),
])
def test_nothing_restored_wrongly_fails_the_policy(pkg, this):
    block, sensor = block_of(pkg, POLICIES)
    out = run(block, sensor, event(RESPONSE, receipt(response="mute")), this)
    assert out.attributes["kinds"] == {"plants.dry": {"attention": "silent", "quiet_exempt": None, "source": "mute"}}
    out = run(block, sensor, event(POLICY, {"kind": "plants.dry", "quiet_exempt": True}), this)
    assert out.attributes["kinds"] == {"plants.dry": {"attention": None, "quiet_exempt": True}}


def test_receipts_kept_is_at_most_500(tmp_path):
    from domosenso_render import RenderError
    render(tmp_path / "a", receipts_kept=500)
    with pytest.raises(RenderError, match="receipts_kept"):
        render(tmp_path / "b", receipts_kept=501)


# --- sensor.domosenso_notices: the home's notices after policy and responses -----------------------

NOTICES, KINDS = "sensor.domosenso_notices", "sensor.domosenso_notice_kinds"
SENSORS, AIR = "sensor.demo_sensor_notices", "sensor.demo_air_notices"
QUIET, QUIET_FROM, QUIET_UNTIL = ("input_boolean.domosenso_notices_quiet_hours", "input_datetime.domosenso_notices_quiet_from",
                                  "input_datetime.domosenso_notices_quiet_until")
CAP = "input_number.domosenso_notices_interrupts_per_day"
SCHEMA = json.loads((ROOT / "schemas/notice.schema.json").read_text())
# The kinds as two components declare them: the fixture catalog's demo-sensor (one kind of each class)
# and a demo-air with an alarm about the home.
DECLARED = {k["id"]: k for k in yaml.safe_load(
    (ROOT / "tests/fixtures/catalog/components/demo-sensor/notices.yaml").read_text(encoding="utf-8"))["kinds"]}
DECLARED["demo-air.storm"] = {
    "id": "demo-air.storm", "stability": "experimental", "revision": 1, "class": "condition", "subject": "home",
    "severity": ["critical"], "attention": "alarm", "certainty": ["observed"],
    "text": {"title_key": "notice.storm.title", "body_key": "notice.storm.body"}}
# sensor.domosenso_notice_kinds as the CLI writes it (tools/domosenso_cli/notices_index.py).
INDEX = {kid: {"component": kid.split(".")[0], "version": "1.0.0",
               **{k: kind[k] for k in ("revision", "class", "subject", "attention", "severity", "stability")}}
         for kid, kind in sorted(DECLARED.items())}
T = "2026-12-10T{}+01:00".format


def notice(kind, key=None, **fields):
    """A valid SPEC-076 notice of `kind`, active since 08:00, updated 08:30."""
    declared = DECLARED[kind]
    subject = {"type": declared["subject"], "key": "home" if declared["subject"] == "home" else key}
    nid = kind if subject["type"] == "home" else f"{kind}/{subject['type']}:{key}"
    base = {
        "notice": 1, "id": nid, "occurrence": None, "kind": kind, "class": declared["class"], "subject": subject,
        "status": "active", "revision": 1, "realert": False, "since": T("08:00:00"), "updated": T("08:30:00"),
        "time": {"due": None, "expires": None, "stale_after": None},
        "severity": declared["severity"][0], "attention": declared["attention"], "certainty": declared["certainty"][0],
        "text": {"title_key": declared["text"]["title_key"], "body_key": declared["text"]["body_key"]},
    }
    for name, value in fields.items():
        if name == "time":
            base["time"] = {**base["time"], **value}
        else:
            base[name] = value
    return base


CO2 = notice("demo-sensor.co2_high", "living_room", severity="warning",
             facts=[{"role": "co2", "quantity": "co2", "value": 1420, "unit": "ppm"}])
FINISHED = notice("demo-sensor.cycle_finished", "workshop_machine", occurrence="run-1",
                  time={"expires": T("09:55:00")})
FILTER = notice("demo-sensor.filter_due", "workshop_fan", occurrence="2026-12",
                time={"due": T("08:00:00"), "expires": "2026-12-17T08:00:00+01:00"})
RUNNING = notice("demo-sensor.cycle_running", "workshop_machine")
AIR_NOW = notice("demo-sensor.air_now", "workshop", time={"expires": T("09:30:00")},
                 facts=[{"role": "co2", "quantity": "co2", "value": 1300}, {"role": "inside", "quantity": "temperature", "value": 23}])
QUESTION = notice("demo-sensor.what_is_this", "workshop_heater", time={"expires": "2026-12-11T08:00:00+01:00"},
                  facts=[{"role": "temperature", "quantity": "temperature", "value": 41}],
                  actions=[{"id": "kind", "type": "answer", "options": [
                      {"value": "printer", "label_key": "notice.what_is_this.option.printer"},
                      {"value": "heater", "label_key": "notice.what_is_this.option.heater"}]}])
STORM = notice("demo-air.storm")
SIX = [CO2, FINISHED, FILTER, RUNNING, AIR_NOW, QUESTION]


class Reads(dict):
    """The states, remembering which entities a template read."""

    def __init__(self, *args):
        super().__init__(*args)
        self.read = set()

    def get(self, key, default=None):
        self.read.add(key)
        return super().get(key, default)


def hub(pkg, producers=None, *, index=INDEX, receipts=(), strikes=None, presented=None, policy=None,
        quiet=False, window=("22:00:00", "07:00:00"), cap="6", now=NOW, states=None):
    """sensor.domosenso_notices for one set of states: `producers` maps a producer's entity id to its
    notices or to (state, attributes); a producer of the index not given has no notices. Returns the
    entity as Home Assistant keeps it, and the states (with what was read)."""
    given = Reads()
    if index is not None:
        names = sorted({f"sensor.{k.split('.')[0].replace('-', '_')}_notices" for k in index})
        given[KINDS] = (str(len(index)), {"component": "domosenso", "kinds": index, "producers": names})
        for name in names:
            given[name] = ("0", {"component": name, "notices": []})
    for name, value in (producers or {}).items():
        given[name] = value if isinstance(value, tuple) else (str(len(value)), {"component": name, "notices": value})
    given[RECEIPTS] = (str(len(receipts)), {"component": "notices", "receipts": list(receipts), "strikes": strikes or {},
                                            "presented": presented or {"date": "2026-12-10", "count": 0}})
    given[POLICIES] = (str(len(policy or {})), {"component": "notices", "kinds": policy or {}})
    given[QUIET] = ("on" if quiet else "off", {})
    given[QUIET_FROM], given[QUIET_UNTIL] = (window[0], {}), (window[1], {})
    given[CAP] = (cap, {})
    given.update(states or {})
    given.read.clear()
    _, sensor = block_of(pkg, NOTICES)
    attributes = {k: evaluate(v, now, given) if isinstance(v, str) else v for k, v in sensor["attributes"].items()}
    out = entity(str(evaluate(sensor["state"], now, given)), attributes)
    out.read = given.read
    return out


def ids(out):
    return [n["id"] for n in out.attributes["notices"]]


def hubs(out):
    return {n["id"]: n["hub"] for n in out.attributes["notices"]}


def reasons(out):
    return [(d["id"], d["producer"], d["reason"]) for d in out.attributes["dropped"]]


def shown(attention, **fields):
    return {"attention": attention, "hidden": False, "hidden_until": None, "acknowledged": False, "stale": False, **fields}


def test_the_hub_is_a_state_based_template_sensor(pkg):
    block, sensor = block_of(pkg, NOTICES)
    assert "triggers" not in block and "trigger" not in block
    assert sensor["attributes"]["component"] == "notices"
    assert sensor["unique_id"] == "domosenso_notices"


def test_one_notice_of_each_class_passes_unchanged_but_for_hub(pkg):
    out = hub(pkg, {SENSORS: SIX})
    assert out.state == "6" and out.attributes["dropped"] == [] and out.attributes["component"] == "notices"
    assert out.attributes["kinds_index"] == len(INDEX)
    by_id = {n["id"]: n for n in out.attributes["notices"]}
    assert set(by_id) == {n["id"] for n in SIX}
    for given in SIX:
        got = by_id[given["id"]]
        assert {k: v for k, v in got.items() if k != "hub"} == given
        assert got["hub"] == shown(given["attention"])
        assert validate_notice(got, DECLARED) == [], got["id"]
    assert {n["class"] for n in out.attributes["notices"]} == set(SCHEMA["properties"]["class"]["enum"])


def test_unknown_fields_pass_and_a_producer_hub_is_replaced(pkg):
    given = {**CO2, "x_vendor": {"note": "kept"}, "hub": {"attention": "alarm", "hidden": True}}
    [got] = hub(pkg, {SENSORS: [given]}).attributes["notices"]
    assert got["x_vendor"] == {"note": "kept"}
    assert got["hub"] == shown("glance")


def _without(notice, key):
    return {k: v for k, v in notice.items() if k != key}


def test_one_rule_for_a_notice_id_in_the_receipts_and_the_notices():
    """The id rule is held once (NOTICE_ID, NOTICE_ID_MAX and the macro id_ok) and is the receipt schema's;
    the receipts' check and the notices' check both use it, so a notice the hub lists can be answered."""
    src = (COMPONENT / "templates/package.yaml.j2").read_text(encoding="utf-8")
    [pattern] = re.findall(r"""set NOTICE_ID = "'(.*?)'" """.strip(), src)
    [longest] = re.findall(r"set NOTICE_ID_MAX = (\d+)", src)
    schema = json.loads((ROOT / "schemas/receipt.schema.json").read_text())["$defs"]["notice_id"]
    assert (pattern.replace("[.]", r"\."), int(longest)) == (schema["pattern"], schema["maxLength"])
    assert src.count("NOTICE_ID ]]") == 1 and src.count("NOTICE_ID_MAX ]]") == 1
    assert len(re.findall(r"\[\[ id_ok\(", src)) == 2


def test_an_id_200_long_is_listed_and_201_is_malformed(pkg):
    head = "demo-sensor.co2_high/room:"
    fits, over = {**CO2, "id": head + "a" * (200 - len(head))}, {**CO2, "id": head + "a" * (201 - len(head))}
    out = hub(pkg, {SENSORS: [fits, over]})
    assert ids(out) == [fits["id"]] and reasons(out) == [(over["id"], SENSORS, "malformed")]


@pytest.mark.parametrize("bad, reason, nid", [
    ("not a notice", "malformed", None),
    (["demo-sensor.co2_high/room:living_room"], "malformed", None),
    (_without(CO2, "id"), "malformed", None),
    ({**CO2, "id": 7}, "malformed", None),
    ({**CO2, "since": "this morning"}, "malformed", CO2["id"]),
    ({**CO2, "updated": "2026-12-10T08:30:00"}, "malformed", CO2["id"]),
    ({**CO2, "revision": "2"}, "malformed", CO2["id"]),
    ({**CO2, "notice": 2}, "version", CO2["id"]),
    ({**CO2, "notice": True}, "version", CO2["id"]),
    ({**CO2, "occurrence": True}, "malformed", CO2["id"]),
    ({**CO2, "occurrence": ["2026-12-10"]}, "malformed", CO2["id"]),
    # An id the receipt store would reject: a surface's answer to it could never be stored.
    ({**CO2, "id": "demo-sensor.co2_high/room:Living_Room"}, "malformed", "demo-sensor.co2_high/room:Living_Room"),
    ({**CO2, "id": "demo-sensor.co2_high/room:living-room"}, "malformed", "demo-sensor.co2_high/room:living-room"),
    ({**CO2, "id": "demo-sensor.co2_high/home:living_room"}, "malformed", "demo-sensor.co2_high/home:living_room"),
    ({**CO2, "id": "demo-sensor.co2_high/room:" + "a" * 175}, "malformed", "demo-sensor.co2_high/room:" + "a" * 175),
    ({**CO2, "kind": "demo-sensor.unheard_of"}, "unknown_kind", CO2["id"]),
    ({**CO2, "kind": 5}, "unknown_kind", CO2["id"]),
    (STORM, "unknown_kind", STORM["id"]),               # demo-air's kind from demo-sensor's producer
    ({**CO2, "class": "rumour"}, "unknown_value", CO2["id"]),
    ({**CO2, "class": "event"}, "unknown_value", CO2["id"]),  # not the kind's class
    ({**CO2, "status": "paused"}, "unknown_value", CO2["id"]),
    ({**CO2, "severity": "dire"}, "unknown_value", CO2["id"]),
    ({**CO2, "attention": "loud"}, "unknown_value", CO2["id"]),
    ({**CO2, "certainty": "sure"}, "unknown_value", CO2["id"]),
])
def test_every_drop_reason(pkg, bad, reason, nid):
    out = hub(pkg, {SENSORS: [bad, FINISHED]})
    assert reasons(out) == [(nid, SENSORS, reason)]
    assert ids(out) == [FINISHED["id"]] and out.state == "1"


@pytest.mark.parametrize("ended", [
    {**CO2, "status": "resolved"},
    {**CO2, "status": "withdrawn"},
    {**CO2, "status": "expired"},
    notice("demo-sensor.cycle_finished", "workshop_machine", occurrence="run-0", time={"expires": T("08:59:00")}),
    {**CO2, "time": {"due": None, "expires": None, "stale_after": T("08:40:00")}},  # 20 min after, 10 min from updated
])
def test_ordinary_endings_are_removed_without_a_line(pkg, ended):
    out = hub(pkg, {SENSORS: [ended, RUNNING]})
    assert ids(out) == [RUNNING["id"]] and out.attributes["dropped"] == []


def test_a_time_that_does_not_parse_is_absent(pkg):
    odd = {**FINISHED, "time": {"due": None, "expires": "soon", "stale_after": "2026-13-40T00:00:00+01:00"}}
    [got] = hub(pkg, {SENSORS: [odd]}).attributes["notices"]
    assert got["hub"] == shown("interrupt")


def test_one_id_one_notice(pkg):
    later = {**CO2, "updated": T("08:45:00"), "severity": "critical"}
    tie_higher = {**CO2, "revision": 2, "severity": "critical"}
    for copies, severity in (([CO2, later], "critical"), ([later, CO2], "critical"),
                             ([CO2, tie_higher], "critical"), ([tie_higher, CO2], "critical"),
                             ([CO2, dict(CO2)], "warning")):
        out = hub(pkg, {SENSORS: copies})
        assert [n["severity"] for n in out.attributes["notices"]] == [severity]
        assert out.attributes["dropped"] == []


def test_stale_then_gone(pkg):
    # Updated 08:30, stale after 08:50: stale from 08:50, gone when 08:50 is more than 20 minutes ago.
    stale = {**CO2, "time": {"due": None, "expires": None, "stale_after": T("08:50:00")}}
    assert hubs(hub(pkg, {SENSORS: [stale]}, now=NOW - timedelta(minutes=15)))[CO2["id"]]["stale"] is False
    assert hubs(hub(pkg, {SENSORS: [stale]}))[CO2["id"]] == shown("glance", stale=True)
    assert ids(hub(pkg, {SENSORS: [stale]}, now=NOW + timedelta(minutes=10))) == [CO2["id"]]
    out = hub(pkg, {SENSORS: [stale]}, now=NOW + timedelta(minutes=11))
    assert ids(out) == [] and out.attributes["dropped"] == []


def response(nid, kind, at, **fields):
    return {"id": nid, "revision": 1, "response": kind, "surface": "frame", "at": at, **fields}


def test_dismiss_hides_until_a_new_since_or_a_realert(pkg):
    dismissed = [response(CO2["id"], "dismiss", T("08:45:00"))]
    out = hub(pkg, {SENSORS: [CO2]}, receipts=dismissed)
    assert hubs(out)[CO2["id"]] == shown("glance", hidden=True, hidden_at=T("08:45:00"), legacy_hidden=True) and out.state == "0"
    # The producer asserts it again: still hidden.
    again = {**CO2, "updated": T("08:50:00"), "revision": 2}
    assert hubs(hub(pkg, {SENSORS: [again]}, receipts=dismissed))[CO2["id"]]["hidden"] is True
    # It resolved and started again: a new since after the dismissal.
    anew = {**CO2, "since": T("08:55:00"), "updated": T("08:55:00")}
    assert hubs(hub(pkg, {SENSORS: [anew]}, receipts=dismissed))[CO2["id"]]["hidden"] is False
    # realert with an update after the receipt.
    realert = {**again, "realert": True}
    assert hubs(hub(pkg, {SENSORS: [realert]}, receipts=dismissed))[CO2["id"]]["hidden"] is False
    # realert, but the update was before the dismissal.
    early = {**CO2, "realert": True, "revision": 2}
    assert hubs(hub(pkg, {SENSORS: [early]}, receipts=dismissed))[CO2["id"]]["hidden"] is True
    # A dismissal from before since does not count; another id's does not either.
    old = [response(CO2["id"], "dismiss", T("07:59:00")), response(RUNNING["id"], "dismiss", T("08:45:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=old))[CO2["id"]]["hidden"] is False


def test_yesterdays_occurrence_does_not_touch_todays(pkg):
    today = {**FILTER, "occurrence": "2026-12-10"}
    yesterday = [response(FILTER["id"], "dismiss", T("08:45:00"), occurrence="2026-12-09")]
    assert hubs(hub(pkg, {SENSORS: [today]}, receipts=yesterday))[FILTER["id"]]["hidden"] is False
    todays = [response(FILTER["id"], "dismiss", T("08:45:00"), occurrence="2026-12-10")]
    assert hubs(hub(pkg, {SENSORS: [today]}, receipts=todays))[FILTER["id"]]["hidden"] is True


def test_snooze_hides_until_its_end(pkg):
    snoozed = [response(CO2["id"], "snooze", T("08:45:00"), until=T("09:30:00"))]
    out = hub(pkg, {SENSORS: [CO2]}, receipts=snoozed)
    assert hubs(out)[CO2["id"]] == shown("glance", hidden=True, hidden_until=T("09:30:00"), hidden_at=T("08:45:00"), legacy_hidden=True) and out.state == "0"
    out = hub(pkg, {SENSORS: [CO2]}, receipts=snoozed, now=NOW + timedelta(minutes=31))
    assert hubs(out)[CO2["id"]] == shown("glance") and out.state == "1"


def test_acknowledge_lowers_to_glance(pkg):
    acked = [response(FINISHED["id"], "acknowledge", T("08:45:00"), occurrence="run-1")]
    out = hub(pkg, {SENSORS: [FINISHED]}, receipts=acked)
    assert hubs(out)[FINISHED["id"]] == shown("glance", acknowledged=True) and out.state == "1"
    # Kept-only responses change nothing.
    kept = [response(FINISHED["id"], r, T("08:45:00")) for r in ("presented", "useful", "not_useful", "wrong", "answer")]
    assert hubs(hub(pkg, {SENSORS: [FINISHED]}, receipts=kept))[FINISHED["id"]] == shown("interrupt")


def test_restore_undoes_a_dismissal_and_a_snooze(pkg):
    dismissed = [response(CO2["id"], "dismiss", T("08:45:00"))]
    restored = dismissed + [response(CO2["id"], "restore", T("08:50:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=restored))[CO2["id"]] == shown("glance")
    again = restored + [response(CO2["id"], "dismiss", T("08:55:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=again))[CO2["id"]]["hidden"] is True
    snoozed = [response(CO2["id"], "snooze", T("08:45:00"), until=T("09:30:00")),
               response(CO2["id"], "restore", T("08:50:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=snoozed))[CO2["id"]] == shown("glance")
    # Another notice's restore, and one of another occurrence, undo nothing.
    other = dismissed + [response(RUNNING["id"], "restore", T("08:50:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=other))[CO2["id"]]["hidden"] is True
    today = {**FILTER, "occurrence": "2026-12-10"}
    mixed = [response(FILTER["id"], "dismiss", T("08:45:00"), occurrence="2026-12-10"),
             response(FILTER["id"], "restore", T("08:50:00"), occurrence="2026-12-09")]
    assert hubs(hub(pkg, {SENSORS: [today]}, receipts=mixed))[FILTER["id"]]["hidden"] is True


def test_restore_is_stored_and_leaves_the_strikes(pkg):
    block, sensor = block_of(pkg, RECEIPTS)
    this = entity()
    for given in ("dismiss", "dismiss", "restore"):
        this = run(block, sensor, event(RESPONSE, receipt(response=given)), this)
    assert this.state == "3" and this.attributes["receipts"][-1]["response"] == "restore"
    assert this.attributes["strikes"] == {"plants.dry": 2}


def test_each_acknowledgement_lowers_one_level(pkg):
    one = [response(STORM["id"], "acknowledge", T("08:45:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=one))[STORM["id"]] == shown("interrupt", acknowledged=True)
    two = one + [response(STORM["id"], "acknowledge", T("08:50:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=two))[STORM["id"]] == shown("glance", acknowledged=True)
    three = two + [response(STORM["id"], "acknowledge", T("08:55:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=three))[STORM["id"]]["attention"] == "glance"
    # An acknowledged alarm is an interrupt to quiet hours and to the cap.
    late = hub(pkg, {AIR: [STORM]}, receipts=one, quiet=True, now=NOW.replace(hour=23))
    assert hubs(late)[STORM["id"]]["attention"] == "glance"
    full = hub(pkg, {AIR: [STORM]}, receipts=one, presented={"date": "2026-12-10", "count": 6})
    assert hubs(full)[STORM["id"]]["attention"] == "glance"


def test_an_acknowledgement_lowers_from_the_policys_override(pkg):
    one = [response(STORM["id"], "acknowledge", T("08:45:00"))]
    policy = {STORM["kind"]: {"attention": "interrupt", "quiet_exempt": None}}
    assert hubs(hub(pkg, {AIR: [STORM]}, policy=policy))[STORM["id"]]["attention"] == "interrupt"
    assert hubs(hub(pkg, {AIR: [STORM]}, policy=policy, receipts=one))[STORM["id"]]["attention"] == "glance"
    # No override: one acknowledgement takes the alarm to interrupt, as before.
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=one))[STORM["id"]]["attention"] == "interrupt"


def test_a_snooze_after_a_restore_hides_again_and_a_tie_goes_to_the_restore(pkg):
    restored = [response(CO2["id"], "dismiss", T("08:45:00")), response(CO2["id"], "restore", T("08:50:00"))]
    snoozed = restored + [response(CO2["id"], "snooze", T("08:55:00"), until=T("09:30:00"))]
    out = hubs(hub(pkg, {SENSORS: [CO2]}, receipts=snoozed))[CO2["id"]]
    assert out["hidden"] is True and out["hidden_until"] == T("09:30:00")
    # A dismiss with the restore's own `at` is undone by it: the receipts carry no order of their own
    # beyond `at`, and Show again is the person's last word when the moments tie.
    tie = [response(CO2["id"], "dismiss", T("08:50:00")), response(CO2["id"], "restore", T("08:50:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=tie))[CO2["id"]] == shown("glance")


def test_the_hub_names_the_responses_it_stores(pkg):
    out = hub(pkg, {SENSORS: [CO2]})
    assert out.attributes["responses"] == ["presented", "acknowledge", "snooze", "dismiss", "useful",
                                           "not_useful", "wrong", "mute", "answer", "restore", "hide", "seen"]


KIND = FINISHED["kind"]
FULL = {"date": "2026-12-10", "count": 6}
# FINISHED, still there late in the evening.
LATE = {**FINISHED, "time": {**FINISHED["time"], "expires": "2026-12-11T09:55:00+01:00"}}


@pytest.mark.parametrize("given, attention", [
    ({}, "interrupt"),
    # each alone
    ({"index": {**INDEX, KIND: {**INDEX[KIND], "attention": "glance"}}}, "glance"),
    ({"policy": {KIND: {"attention": "glance", "quiet_exempt": None}}}, "glance"),
    ({"strikes": {KIND: 3}}, "silent"),
    ({"strikes": {KIND: 2}}, "interrupt"),
    ({"strikes": {KIND: 3}, "policy": {KIND: {"attention": "interrupt", "quiet_exempt": None}}}, "interrupt"),
    ({"strikes": {KIND: 3}, "policy": {KIND: {"attention": None, "quiet_exempt": True}}}, "silent"),
    ({"quiet": True, "now": NOW.replace(hour=23)}, "glance"),
    ({"quiet": True, "now": NOW.replace(hour=23), "policy": {KIND: {"attention": None, "quiet_exempt": True}}}, "interrupt"),
    ({"quiet": False, "now": NOW.replace(hour=23)}, "interrupt"),
    ({"presented": FULL}, "glance"),
    ({"presented": {"date": "2026-12-10", "count": 5}}, "interrupt"),
    ({"presented": {"date": "2026-12-09", "count": 9}}, "interrupt"),
    ({"presented": FULL, "cap": "unavailable"}, "interrupt"),
    ({"presented": FULL, "cap": "8"}, "interrupt"),
    # two together: the lowest wins
    ({"quiet": True, "now": NOW.replace(hour=23), "presented": FULL}, "glance"),
    ({"quiet": True, "now": NOW.replace(hour=23), "policy": {KIND: {"attention": "silent", "quiet_exempt": None}}}, "silent"),
    ({"strikes": {KIND: 3}, "presented": FULL}, "silent"),
    # a policy never raises
    ({"policy": {KIND: {"attention": "alarm", "quiet_exempt": None}}}, "interrupt"),
])
def test_attention_is_the_lowest(pkg, given, attention):
    out = hub(pkg, {SENSORS: [LATE]}, **given)
    assert hubs(out)[FINISHED["id"]]["attention"] == attention


def test_an_alarm_stays_in_quiet_hours_with_the_cap_reached(pkg):
    out = hub(pkg, {AIR: [STORM]}, quiet=True, now=NOW.replace(hour=23), presented={"date": "2026-12-10", "count": 99})
    assert hubs(out)[STORM["id"]] == shown("alarm")
    # A policy or an acknowledgement still lowers it.
    out = hub(pkg, {AIR: [STORM]}, policy={STORM["kind"]: {"attention": "interrupt", "quiet_exempt": None}},
              presented={"date": "2026-12-10", "count": 99})
    assert hubs(out)[STORM["id"]]["attention"] == "glance"
    acked = [response(STORM["id"], "acknowledge", T("08:45:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=acked))[STORM["id"]]["attention"] == "interrupt"


@pytest.mark.parametrize("window, clock, quiet", [
    (("22:00:00", "07:00:00"), (6, 59), True),
    (("22:00:00", "07:00:00"), (7, 0), False),
    (("22:00:00", "07:00:00"), (21, 59), False),
    (("22:00:00", "07:00:00"), (22, 0), True),
    (("22:00:00", "07:00:00"), (0, 30), True),
    (("13:00:00", "15:00:00"), (14, 0), True),
    (("13:00:00", "15:00:00"), (16, 0), False),
    (("13:00:00", "13:00:00"), (13, 0), False),
    (("unknown", "07:00:00"), (6, 0), False),
])
def test_quiet_hours_window(pkg, window, clock, quiet):
    now = NOW.replace(hour=clock[0], minute=clock[1])
    out = hub(pkg, {SENSORS: [LATE]}, quiet=True, window=window, now=now)
    assert hubs(out)[FINISHED["id"]]["attention"] == ("glance" if quiet else "interrupt")


def test_order_attention_then_severity_then_since(pkg):
    warning_late = {**CO2, "severity": "warning", "since": T("08:20:00")}
    critical = notice("demo-sensor.co2_high", "workshop", severity="critical", since=T("08:40:00"))
    warning_early = notice("demo-sensor.co2_high", "hall", severity="warning", since=T("07:00:00"))
    out = hub(pkg, {SENSORS: [RUNNING, warning_late, AIR_NOW, critical, FINISHED, warning_early], AIR: [STORM]})
    assert ids(out) == [STORM["id"], FINISHED["id"], critical["id"], warning_early["id"], warning_late["id"],
                        AIR_NOW["id"], RUNNING["id"]]


def test_no_index_no_notices(pkg):
    out = hub(pkg, {SENSORS: SIX}, index=None)
    assert (out.state, out.attributes["notices"], out.attributes["dropped"]) == ("0", [], [])
    assert out.attributes["kinds_index"] == "unknown"
    broken = {KINDS: ("3", {"kinds": INDEX, "producers": "sensor.demo_sensor_notices"})}
    out = hub(pkg, {SENSORS: SIX}, states=broken)
    assert (out.state, out.attributes["notices"], out.attributes["dropped"]) == ("0", [], [])


@pytest.mark.parametrize("broken", [
    ("unavailable", {}),
    ("unknown", {"notices": [CO2]}),
    ("1", {"notices": "a list"}),
    ("1", {"notices": {"id": CO2["id"]}}),
])
def test_a_producer_unavailable(pkg, broken):
    out = hub(pkg, {SENSORS: broken, AIR: [STORM]})
    assert reasons(out) == [(None, SENSORS, "producer_unavailable")]
    assert ids(out) == [STORM["id"]]
    assert {SENSORS, AIR, KINDS} <= out.read


def test_every_producer_is_read_on_every_render(pkg):
    """Home Assistant follows the entities a render reads: each producer, whatever it holds."""
    for producers in ({}, {SENSORS: ("unavailable", {})}, {SENSORS: [CO2], AIR: ("1", {"notices": None})}):
        out = hub(pkg, producers)
        assert {SENSORS, AIR, KINDS, RECEIPTS, POLICIES, QUIET, QUIET_FROM, QUIET_UNTIL, CAP} <= out.read


def test_state_is_the_number_not_hidden(pkg):
    receipts = [response(CO2["id"], "dismiss", T("08:45:00")),
                response(RUNNING["id"], "snooze", T("08:45:00"), until=T("09:30:00"))]
    out = hub(pkg, {SENSORS: [CO2, RUNNING, FINISHED]}, receipts=receipts)
    assert out.state == "1" and len(out.attributes["notices"]) == 3


def test_at_most_twenty_dropped_lines(pkg):
    out = hub(pkg, {SENSORS: [{"id": n} for n in range(25)] + [CO2]})
    assert len(out.attributes["dropped"]) == 20
    assert set(reasons(out)) == {(None, SENSORS, "malformed")}
    assert ids(out) == [CO2["id"]]


@pytest.mark.parametrize("states", [
    {RECEIPTS: ("3", {"receipts": "x", "strikes": ["a"], "presented": "today"})},
    {RECEIPTS: ("3", {"receipts": {"id": CO2["id"]}, "strikes": {FINISHED["kind"]: "three"},
                      "presented": {"date": "2026-12-10", "count": "many"}})},
    {RECEIPTS: ("3", {"receipts": ["dismiss", None, {"id": 3}, {"id": CO2["id"], "response": "dismiss", "at": 5}]})},
    {RECEIPTS: ("unavailable", {}), POLICIES: ("unavailable", {})},
    {POLICIES: ("1", {"kinds": ["silent"]})},
    {POLICIES: ("1", {"kinds": {FINISHED["kind"]: "silent", CO2["kind"]: {"attention": 3, "quiet_exempt": "yes"}}})},
    {CAP: ("many", {})},
])
def test_a_broken_memory_sensor_does_not_empty_the_notices(pkg, states):
    out = hub(pkg, {SENSORS: [CO2, FINISHED]}, states=states)
    assert hubs(out) == {FINISHED["id"]: shown("interrupt"), CO2["id"]: shown("glance")}
    assert out.attributes["dropped"] == []


def test_a_broken_index_entry_is_an_unknown_kind(pkg):
    index = {**INDEX, CO2["kind"]: "condition"}
    out = hub(pkg, {SENSORS: [CO2, FINISHED]}, index=index)
    assert reasons(out) == [(CO2["id"], SENSORS, "unknown_kind")] and ids(out) == [FINISHED["id"]]


def test_notice_vocabularies_are_the_schema():
    source = (COMPONENT / "templates/package.yaml.j2").read_text(encoding="utf-8")

    def constant(name):
        return ast.literal_eval(re.search(rf"set {name} = (\[[^\]]*\])", source).group(1))

    for name, field in (("CLASSES", "class"), ("STATUSES", "status"), ("SEVERITY", "severity"),
                        ("CERTAINTY", "certainty"), ("ATTENTION", "attention")):
        assert constant(name) == SCHEMA["properties"][field]["enum"], name


# --- review round 1 -------------------------------------------------------------------------------

def test_a_receipt_without_occurrence_does_not_touch_a_notice_with_one(pkg):
    plain = [response(FILTER["id"], "dismiss", T("08:45:00")), response(FILTER["id"], "acknowledge", T("08:45:00"))]
    assert hubs(hub(pkg, {SENSORS: [FILTER]}, receipts=plain))[FILTER["id"]] == shown("glance")


def test_a_numeric_occurrence_is_compared_as_text(pkg):
    numbered = {**FILTER, "occurrence": 7}
    dismissed = [response(FILTER["id"], "dismiss", T("08:45:00"), occurrence="7")]
    out = hub(pkg, {SENSORS: [numbered]}, receipts=dismissed)
    assert hubs(out)[FILTER["id"]]["hidden"] is True and out.attributes["dropped"] == []
    other = [response(FILTER["id"], "dismiss", T("08:45:00"), occurrence="6")]
    assert hubs(hub(pkg, {SENSORS: [numbered]}, receipts=other))[FILTER["id"]]["hidden"] is False


def test_acknowledge_before_since_does_not_count(pkg):
    # A notice without occurrence: an acknowledgement of an earlier episode leaves the new one alone.
    early = [response(STORM["id"], "acknowledge", T("07:59:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=early))[STORM["id"]] == shown("alarm")
    late = [response(STORM["id"], "acknowledge", T("08:00:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=late))[STORM["id"]] == shown("interrupt", acknowledged=True)


def test_an_alarm_under_an_interrupt_ceiling_is_lowered_by_quiet_hours_and_the_cap(pkg):
    index = {**INDEX, STORM["kind"]: {**INDEX[STORM["kind"]], "attention": "interrupt"}}
    full = {"date": "2026-12-10", "count": 6}
    assert hubs(hub(pkg, {AIR: [STORM]}, index=index))[STORM["id"]]["attention"] == "interrupt"
    assert hubs(hub(pkg, {AIR: [STORM]}, index=index, presented=full))[STORM["id"]]["attention"] == "glance"
    out = hub(pkg, {AIR: [STORM]}, index=index, quiet=True, now=NOW.replace(hour=23), presented=full)
    assert hubs(out)[STORM["id"]]["attention"] == "glance"


def test_stale_after_before_updated_is_gone_at_once(pkg):
    early = {**CO2, "time": {"due": None, "expires": None, "stale_after": T("08:20:00")}}
    assert hubs(hub(pkg, {SENSORS: [{**early, "time": {**early["time"], "stale_after": T("08:31:00")}}]},
                    now=NOW.replace(hour=8, minute=30)))[CO2["id"]] == shown("glance")
    for minute in (30, 31):
        assert ids(hub(pkg, {SENSORS: [early]}, now=NOW.replace(hour=8, minute=minute))) == []


def test_z_timestamps_are_moments(pkg):
    utc = {**CO2, "since": "2026-12-10T07:00:00Z", "updated": "2026-12-10T07:30:00Z",
           "time": {"due": None, "expires": None, "stale_after": "2026-12-10T07:50:00Z"}}
    out = hub(pkg, {SENSORS: [utc]})
    [got] = out.attributes["notices"]
    assert got["hub"] == shown("glance", stale=True) and validate_notice(got, DECLARED) == []
    dismissed = [response(CO2["id"], "dismiss", "2026-12-10T07:45:00Z")]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=dismissed))[CO2["id"]]["hidden"] is True
    before = [response(CO2["id"], "dismiss", "2026-12-10T06:59:00Z")]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=before))[CO2["id"]]["hidden"] is False


def test_one_id_from_two_producers(pkg):
    """A kind belongs to one component: the other producer's copy is dropped, whatever its updated."""
    newer = {**CO2, "updated": T("08:50:00"), "severity": "critical"}
    out = hub(pkg, {SENSORS: [CO2], AIR: [newer]})
    assert reasons(out) == [(CO2["id"], AIR, "unknown_kind")]
    assert [n["severity"] for n in out.attributes["notices"]] == ["warning"]


def test_time_that_is_not_a_mapping_is_no_time(pkg):
    [got] = hub(pkg, {SENSORS: [{**CO2, "time": "soon"}]}).attributes["notices"]
    assert got["hub"] == shown("glance") and got["time"] == "soon"


def test_a_since_before_1970_sorts_first(pkg):
    old = notice("demo-sensor.co2_high", "hall", severity="warning", since="1969-12-31T23:00:00+00:00")
    assert ids(hub(pkg, {SENSORS: [CO2, old]})) == [old["id"], CO2["id"]]


# --- final review --------------------------------------------------------------------------------

def test_a_cap_of_zero_lowers_every_interrupt(pkg):
    """F1: `interrupts_per_day: 0` is no interrupt at all, with or without a presented receipt today."""
    for presented in ({"date": "2026-12-10", "count": 0}, {"date": "2026-12-09", "count": 4}, None):
        states = {} if presented else {RECEIPTS: ("0", {"component": "notices", "receipts": [], "strikes": {}})}
        out = hub(pkg, {SENSORS: [LATE]}, cap="0", presented=presented, states=states)
        assert hubs(out)[FINISHED["id"]]["attention"] == "glance", presented
    # An alarm is left alone; a helper without a number is no cap.
    assert hubs(hub(pkg, {AIR: [STORM]}, cap="0"))[STORM["id"]]["attention"] == "alarm"
    for cap in ("unknown", "unavailable"):
        assert hubs(hub(pkg, {SENSORS: [LATE]}, cap=cap))[FINISHED["id"]]["attention"] == "interrupt"


CRITICAL = {**CO2, "severity": "critical"}
CO2_KIND = CO2["kind"]


@pytest.mark.parametrize("given, warning, critical", [
    ({"strikes": {CO2_KIND: 3}}, "silent", "glance"),
    ({"policy": {CO2_KIND: {"attention": "silent", "quiet_exempt": None, "source": "mute"}}}, "silent", "glance"),
    ({"policy": {CO2_KIND: {"attention": "silent", "quiet_exempt": None}}}, "silent", "silent"),
    ({"strikes": {CO2_KIND: 3}, "policy": {CO2_KIND: {"attention": "silent", "quiet_exempt": None, "source": "mute"}}},
     "silent", "glance"),
])
def test_a_critical_notice_is_lowered_only_by_an_explicit_policy(pkg, given, warning, critical):
    """F2: strikes and a mute-made override leave a critical notice alone; set_policy's override does not."""
    for notice_, attention in ((CO2, warning), (CRITICAL, critical)):
        assert hubs(hub(pkg, {SENSORS: [notice_]}, **given))[CO2["id"]]["attention"] == attention, notice_["severity"]


def test_mute_marks_its_override_and_set_policy_replaces_the_mark(pkg):
    block, sensor = block_of(pkg, POLICIES)
    this = run(block, sensor, event(RESPONSE, receipt(response="mute")), entity())
    assert this.attributes["kinds"] == {"plants.dry": {"attention": "silent", "quiet_exempt": None, "source": "mute"}}
    # A policy event that sets only quiet_exempt keeps the mute's attention and its mark.
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "quiet_exempt": True}), this)
    assert this.attributes["kinds"] == {"plants.dry": {"attention": "silent", "quiet_exempt": True, "source": "mute"}}
    # One that sets attention replaces it, mark included, even with the same value.
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "attention": "silent"}), this)
    assert this.attributes["kinds"] == {"plants.dry": {"attention": "silent", "quiet_exempt": True}}
    this = run(block, sensor, event(RESPONSE, receipt(response="mute")), this)
    this = run(block, sensor, event(POLICY, {"kind": "plants.dry", "attention": None, "quiet_exempt": None}), this)
    assert this.attributes["kinds"] == {}


def test_at_and_until_are_bounded_when_stored(pkg):
    """F3: an `at` after the event's own time is the event's time; an `until` more than 24 hours after
    `at` is `at` plus 24 hours."""
    block, sensor = block_of(pkg, RECEIPTS)
    future = receipt(at=(NOW + timedelta(days=3)).isoformat())
    [stored] = run(block, sensor, event(RESPONSE, future), entity()).attributes["receipts"]
    assert stored["at"] == NOW.isoformat()
    far = receipt(response="snooze", until="2999-01-01T00:00:00+00:00", at=T("08:00:00"))
    [stored] = run(block, sensor, event(RESPONSE, far), entity()).attributes["receipts"]
    assert stored["at"] == T("08:00:00")
    assert datetime.fromisoformat(stored["until"]) == datetime.fromisoformat(T("08:00:00")) + timedelta(hours=24)
    near = receipt(response="snooze", until=T("20:00:00"), at=T("08:00:00"))
    [stored] = run(block, sensor, event(RESPONSE, near), entity()).attributes["receipts"]
    assert stored["until"] == T("20:00:00")
    # A dismissal from a clock running ahead does not hide the next episode.
    dismissed = run(block, sensor, event(RESPONSE, receipt(id=CO2["id"], at=T("23:00:00"))), entity())
    anew = {**CO2, "since": T("09:30:00"), "updated": T("09:30:00")}
    out = hub(pkg, {SENSORS: [anew]}, receipts=dismissed.attributes["receipts"], now=NOW + timedelta(hours=1))
    assert hubs(out)[CO2["id"]]["hidden"] is False


LONG = "x" * 201


@pytest.mark.parametrize("data", [
    receipt(id="plants.dry/" + "plant:" + "f" * 200),
    receipt(id="Plants.Dry"),
    receipt(id="plants dry"),
    receipt(occurrence=True),
    receipt(occurrence="o" * 101),
    receipt(occurrence=["2026-12-10"]),
    receipt(response="answer", value=True),
    receipt(response="answer", value=LONG),
    receipt(response="answer", value={"a": 1}),
    receipt(person=True),
    receipt(person=""),
    receipt(person=5),
    receipt(person="person." + "a" * 100),
    receipt(surface="s" * 101),
    receipt(revision=0),
    receipt(revision=False),
])
def test_a_response_of_the_wrong_type_or_size_changes_nothing(pkg, data):
    """F5: types and lengths of schemas/receipt.schema.json."""
    block, sensor = block_of(pkg, RECEIPTS)
    before = run(block, sensor, event(RESPONSE, receipt(response="presented")), entity())
    assert run(block, sensor, event(RESPONSE, data), before) is before


def _accepting(stored):
    """A notice the stored receipt answers: the same id and occurrence, a class the response applies to
    (which responses apply is the surface's to offer, not the hub's), at alarm, the stored value among
    its options."""
    cls = RESPONSE_CLASSES.get(stored["response"], ("condition",))[0]
    options = [{"value": stored["value"]}] if "value" in stored else [{"value": "yes"}]
    return {"id": stored["id"], "occurrence": stored.get("occurrence"), "class": cls, "attention": "alarm",
            "actions": [{"type": "answer", "options": options}]}


ODD = [
    receipt(), receipt(revision=10 ** 9), receipt(revision=True), receipt(revision=1.5), receipt(revision="2"),
    receipt(id="a" * 199 + ".b"), receipt(id="plants.dry/plant:" + "f" * 183), receipt(id="x"), receipt(id=""),
    receipt(occurrence=7), receipt(occurrence=7.25), receipt(occurrence=""), receipt(occurrence=None), receipt(occurrence=False),
    receipt(occurrence="o" * 100), receipt(occurrence="o" * 101),
    receipt(response="answer", value=42), receipt(response="answer", value="v" * 200), receipt(response="answer", value="v" * 201),
    receipt(response="answer", value=True), receipt(response="dismiss", value=""),
    receipt(person="person.alex"), receipt(person=""), receipt(person=None), receipt(person=True), receipt(person="p" * 101),
    receipt(surface=1), receipt(surface=True), receipt(surface="s" * 100), receipt(surface=""),
    receipt(response="snooze"), receipt(response="snooze", until="2999-01-01T00:00:00Z"),
    receipt(response="snooze", until=(NOW + timedelta(minutes=5)).isoformat()), receipt(response="snooze", until="soon"),
    receipt(at="yesterday"), receipt(at="2030-01-01T00:00:00+00:00"), receipt(at=5),
]


@pytest.mark.parametrize("data", ODD)
def test_a_stored_receipt_from_odd_payloads_is_a_receipt(pkg, data):
    """F5: whatever comes in, what is stored validates, or nothing is stored."""
    block, sensor = block_of(pkg, RECEIPTS)
    before = entity("0", {"component": "notices", "receipts": [], "strikes": {}, "presented": {"date": "2026-12-10", "count": 0}})
    out = run(block, sensor, event(RESPONSE, data), before)
    if out is before:
        return
    [stored] = out.attributes["receipts"]
    assert validate_receipt(stored, _accepting(stored)) == [], stored


@pytest.mark.parametrize("data", [
    {"kind": "Plants.Dry", "attention": "glance"},
    {"kind": "plants", "attention": "glance"},
    {"kind": "plants.dry/plant:fern", "attention": "glance"},
    {"kind": "p" * 195 + ".dry_x", "attention": "glance"},
    {"kind": "plants.dry", "attention": True},
    {"kind": "plants.dry", "quiet_exempt": 1},
])
def test_a_policy_event_of_the_wrong_shape_changes_nothing(pkg, data):
    """F5: the policy event's kind is a kind id of SPEC-076 of at most 200 characters."""
    this = entity("1", {"component": "notices", "kinds": {"plants.dry": {"attention": "glance", "quiet_exempt": None}}})
    block, sensor = block_of(pkg, POLICIES)
    assert run(block, sensor, event(POLICY, data), this) is this


def test_at_most_200_kinds_are_kept(pkg):
    block, sensor = block_of(pkg, POLICIES)
    full = {f"kind.k{i:03d}": {"attention": "glance", "quiet_exempt": None} for i in range(200)}
    this = entity("200", {"component": "notices", "kinds": full})
    for trigger in (event(POLICY, {"kind": "plants.dry", "attention": "silent"}), event(RESPONSE, receipt(response="mute"))):
        out = run(block, sensor, trigger, this)
        assert out.state == "200" and "plants.dry" not in out.attributes["kinds"]
    # A kind already kept still changes.
    out = run(block, sensor, event(POLICY, {"kind": "kind.k000", "attention": "silent"}), this)
    assert out.attributes["kinds"]["kind.k000"] == {"attention": "silent", "quiet_exempt": None}


@pytest.mark.parametrize("subject", [{"type": "garage", "key": "left"}, "room:living_room", None])
def test_an_unknown_subject_type_is_dropped(pkg, subject):
    """F6: the subject type is one of the enumerations the hub checks."""
    out = hub(pkg, {SENSORS: [{**CO2, "subject": subject}, FINISHED]})
    assert reasons(out) == [(CO2["id"], SENSORS, "unknown_value")] and ids(out) == [FINISHED["id"]]


def test_subject_types_are_the_schema():
    source = (COMPONENT / "templates/package.yaml.j2").read_text(encoding="utf-8")
    found = ast.literal_eval(re.search(r"set SUBJECTS = (\[[^\]]*\])", source).group(1))
    assert found == SCHEMA["properties"]["subject"]["properties"]["type"]["enum"]


@pytest.mark.parametrize("ending", ["resolved", "withdrawn", "expired"])
def test_the_latest_copy_wins_before_endings(pkg, ending):
    """F9: a newer ended copy removes the notice though an older active copy is still asserted."""
    ended = {**CO2, "status": ending, "updated": T("08:45:00")}
    for copies in ([CO2, ended], [ended, CO2]):
        out = hub(pkg, {SENSORS: copies + [RUNNING]})
        assert ids(out) == [RUNNING["id"]] and out.attributes["dropped"] == []
    # An older ended copy does not remove a newer active one.
    older = {**CO2, "status": ending, "updated": T("08:10:00")}
    assert ids(hub(pkg, {SENSORS: [older, CO2]})) == [CO2["id"]]


def test_a_hypothesis_is_at_most_glance(pkg):
    """F11: SPEC-076's cap on a hypothesis, one more term of rule 6."""
    guess = {**LATE, "certainty": "hypothesis"}
    assert hubs(hub(pkg, {SENSORS: [guess]}))[FINISHED["id"]]["attention"] == "glance"
    assert hubs(hub(pkg, {AIR: [{**STORM, "certainty": "hypothesis"}]}))[STORM["id"]]["attention"] == "glance"
    assert hubs(hub(pkg, {SENSORS: [{**CO2, "certainty": "hypothesis", "attention": "silent"}]}))[CO2["id"]]["attention"] == "silent"


def test_hide_is_guarded_by_episode_and_never_strikes(pkg):
    n = {**CO2, "attention": "glance"}
    current = hub(pkg, {SENSORS: [n]})
    states = {NOTICES: (current.state, current.attributes)}
    args = dict(id=n["id"], revision=1, response="hide", expected_since=n["since"])
    data = respond(pkg, states, **args)
    assert data and respond(pkg, states, **{**args, "expected_since": T("07:59:00")}) is None
    block, sensor = block_of(pkg, RECEIPTS)
    saved = entity()
    for _ in range(3):
        saved = run(block, sensor, event(RESPONSE, data), saved, states=states)
    assert saved.attributes["strikes"] == {}
    receipts = saved.attributes["receipts"]
    assert len(receipts) == 3
    hidden = hub(pkg, {SENSORS: [n]}, receipts=receipts)
    meta = hubs(hidden)[n["id"]]
    assert meta["hidden"] and meta["hidden_at"] == data["at"]
    states = {NOTICES: (hidden.state, hidden.attributes)}
    assert respond(pkg, states, id=n["id"], response="restore") is None
    delayed = response(n["id"], "restore", (NOW + timedelta(seconds=1)).isoformat())
    assert hubs(hub(pkg, {SENSORS: [n]}, receipts=receipts+[delayed]))[n["id"]]["hidden"]
    blank = {NOTICES: ("1", {"notices": [{**n, "occurrence": "", "hub": {"attention":"glance"}}]})}
    assert respond(pkg, blank, **args)
    undo = {**args, "response": "restore", "expected_hidden_at": data["at"]}
    assert respond(pkg, states, **undo)
    assert respond(pkg, states, **{**undo, "expected_hidden_at": T("08:30:00")}) is None
    for change in [dict(since=T("08:55:00")), dict(attention="interrupt"), dict(severity="critical")]:
        updated = hub(pkg, {SENSORS: [{**n, **change}]}, receipts=receipts)
        assert not hubs(updated)[n["id"]]["hidden"]


def test_escalation_ends_a_guarded_hide_even_after_return_to_glance(pkg):
    n = {**CO2, "attention": "glance"}
    r = response(n["id"], "hide", T("08:05:00"), since=n["since"])
    before = hub(pkg, {SENSORS: [n]}, receipts=[r])
    assert hubs(before)[n["id"]]["hidden"]
    automation = next(a for a in pkg["automation"] if a["id"] == "domosenso_notices_realert")
    select = automation["actions"][0]["repeat"]["for_each"]
    for field in [dict(attention="interrupt"), dict(attention="alarm"), dict(severity="critical"),
                  dict(realert=True, updated=T("08:55:00"))]:
        after = hub(pkg, {SENSORS: [{**n, **field}]}, receipts=[r])
        trigger = SimpleNamespace(from_state=before, to_state=after)
        [prior] = evaluate(select, trigger=trigger)
        # A legacy snooze can overlap the guarded hide. It must not keep that hide alive.
        legacy = response(n["id"], "snooze", T("08:58:00"), until=T("09:10:00"))
        trigger.to_state = hub(pkg, {SENSORS: [{**n, **field}]}, receipts=[r, legacy])
        assert evaluate(select, trigger=trigger)
        trigger.to_state = after
        # The producer can be unavailable just before an escalation.
        trigger.from_state = entity("0", {"notices": []})
        assert evaluate(select, trigger=trigger) == [prior]
        assert prior["id"] == n["id"]
        undo = response(n["id"], "restore", T("08:58:00"), since=prior["since"], expected_hidden_at=r["at"])
        assert hub(pkg, {SENSORS: [n]}, receipts=[r, undo]).state == "1"
    for after in [before, hub(pkg, {SENSORS: []}, receipts=[r])]:
        assert evaluate(select, trigger=SimpleNamespace(from_state=before, to_state=after)) == []


def test_escalation_retires_only_the_guarded_hide(pkg):
    n = {**CO2, "attention": "glance"}
    guarded = response(n["id"], "hide", T("08:05:00"), since=n["since"])
    legacy = response(n["id"], "dismiss", T("08:15:00"))
    auto = next(a for a in pkg["automation"] if a["id"] == "domosenso_notices_realert")
    action = auto["actions"][0]["repeat"]["sequence"][0]["event_data"]
    release = response(n["id"], action["response"], T("08:45:00"), since=n["since"], surface=action["surface"])
    assert hub(pkg, {SENSORS: [n]}, receipts=[guarded, release]).state == "1"
    assert hub(pkg, {SENSORS: [n]}, receipts=[guarded, legacy, release]).state == "0"
    manual = response(n["id"], "restore", T("08:50:00"), since=n["since"], expected_hidden_at=legacy["at"])
    assert hub(pkg, {SENSORS: [n]}, receipts=[guarded, legacy, release, manual]).state == "1"


def test_old_snooze_does_not_hide_recurrence(pkg):
    old = response(CO2["id"], "snooze", T("07:59:00"), until=T("09:10:00"))
    assert hub(pkg, {SENSORS: [CO2]}, receipts=[old]).state == "1"


def test_send_stage_records_only_safe_fields(pkg):
    block, sensor = block_of(pkg, "sensor.domosenso_notice_send")
    data = dict(attempt="water-12345678", topic="water", channel="mobile", count=2,
                stage="attempt", message="private", target="private")
    out = run(block, sensor, event("domosenso_notice_send", data), entity())
    assert out.state == "water-12345678:attempt"
    assert "private" not in str(out.attributes)
    assert out.attributes["record"]["count"] == 2
    bad = event("domosenso_notice_send", {**data, "topic": "command_screen_on"})
    assert run(block, sensor, bad, out) is out


@pytest.mark.parametrize("kind", ["hide", "dismiss", "snooze"])
def test_restore_cannot_clear_a_subsequent_response(pkg, kind):
    n = {**CO2, "attention": "glance"}
    fields = {"since": n["since"]} if kind == "hide" else {}
    if kind == "snooze":
        fields["until"] = T("09:15:00")
    old = response(n["id"], kind, T("08:15:00"), **fields)
    new = {**old, "at": T("08:30:00")}
    current = hub(pkg, {SENSORS: [n]}, receipts=[new])
    states = {NOTICES: (current.state, current.attributes)}
    args = dict(id=n["id"], revision=1, response="restore", expected_since=n["since"])
    assert not respond(pkg, states, **args)
    assert not respond(pkg, states, **args, expected_hidden_at=old["at"])
    assert respond(pkg, states, id=n["id"], response="restore") or kind == "hide"
    undo = respond(pkg, states, **args, expected_hidden_at=new["at"])
    assert undo and undo["expected_hidden_at"] == new["at"]
    block, sensor = block_of(pkg, RECEIPTS)
    for target in [None, old["at"], new["at"]]:
        data = {**undo, "expected_hidden_at": target}
        saved = run(block, sensor, event(RESPONSE, data), entity(), states=states)
        receipts = [new] + saved.attributes.get("receipts", [])
        assert hubs(hub(pkg, {SENSORS: [n]}, receipts=receipts))[n["id"]]["hidden"] == (target != new["at"])


def test_direct_restore_checks_the_live_target_before_consuming_receipt_space(pkg):
    n = {**CO2, "attention": "glance"}
    hide = response(n["id"], "hide", T("08:30:00"), since=n["since"])
    current = hub(pkg, {SENSORS: [n]}, receipts=[hide])
    states = {NOTICES: (current.state, current.attributes)}
    block, sensor = block_of(pkg, RECEIPTS)
    saved = entity("1", {"receipts": [hide]})
    undo = response(n["id"], "restore", T("08:50:00"), since=n["since"])
    for override in [{"expected_hidden_at": T("08:40:00")}, {"expected_hidden_at": T("08:05:00")},
                     {"surface": "hub-escalation"}, {"surface": "hub-escalation", "since": None},
                     {"expected_hidden_at": hide["at"], "at": T("08:20:00")},
                     {"expected_hidden_at": hide["at"], "revision": 2}]:
        assert run(block, sensor, event(RESPONSE, {**undo, **override}), saved, states=states) is saved
    alarm = hub(pkg, {SENSORS: [{**n, "attention": "alarm"}]}, receipts=[hide])
    states = {NOTICES: (alarm.state, alarm.attributes)}
    released = run(block, sensor, event(RESPONSE, {**undo, "surface": "hub-escalation"}), saved, states=states)
    assert released.attributes["receipts"][-1]["surface"] == "hub-escalation"


def test_seen_is_visible_guarded_and_repeat_safe(pkg):
    n = {**CO2, "attention": "glance"}
    def live(receipts):
        result = hub(pkg, {SENSORS: [n]}, receipts=receipts)
        return {NOTICES: (result.state, result.attributes)}
    args = dict(id=n["id"], revision=1, response="seen", expected_since=n["since"])
    data = respond(pkg, live([]), **args)
    assert data and not respond(pkg, live([]), **{**args, "expected_since": T("07:59:00")})
    viewed = live([data])
    row = viewed[NOTICES][1]["notices"][0]["hub"]
    assert row["seen_at"] == data["at"] and not row["hidden"] and not row["acknowledged"]
    assert not respond(pkg, viewed, **args)
    for reminder, expected in [("08:10:00", True), ("08:45:00", False), ("10:00:00", True)]:
        update = {**n, "time": {"reminded_at": T(reminder)}}
        result = hub(pkg, {SENSORS: [update]}, receipts=[{**data, "at": T("08:30:00")}])
        assert ("seen_at" in hubs(result)[n["id"]]) == expected
    block, sensor = block_of(pkg, RECEIPTS)
    saved = entity("1", {"receipts": [data]})
    assert run(block, sensor, event(RESPONSE, data), saved, states=viewed) is saved
    for change in ({"since": T("09:01:00")}, {"attention": "alarm"}, {"revision": 2}):
        result = hub(pkg, {SENSORS: [{**n, **change}]}, receipts=[data])
        assert 'seen_at' not in hubs(result)[n["id"]]
    snoozed = response(n["id"], "snooze", T("08:30:00"), until=T("08:45:00"), since=n["since"])
    assert "seen_at" not in live([{**data,"at": T("08:20:00")}, snoozed])[NOTICES][1]["notices"][0]["hub"]
