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
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import jinja2
import pytest
import yaml

import catalog_check as cc
from domosenso_render import render_component
from notices import ATTENTION, RESPONSE_CLASSES, validate_receipt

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


def environment(now=NOW, states=None, **variables):
    """A Jinja environment with Home Assistant's functions the package uses, and its globals."""
    env = jinja2.Environment(undefined=jinja2.StrictUndefined, extensions=["jinja2.ext.loopcontrols"])
    env.tests["match"] = lambda value, pattern: isinstance(value, str) and re.match(pattern, value) is not None
    states = states or {}
    glob = {
        "states": States(states),
        "state_attr": lambda e, a: states.get(e, ("unknown", {}))[1].get(a),
        "is_state": lambda e, s: states.get(e, ("unknown", {}))[0] == s,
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
    assert this.attributes == {"component": "notices", "kinds": {"plants.dry": {"attention": "silent", "quiet_exempt": None}}}
    # Mute keeps a quiet exemption the kind has.
    this = run(block, sensor, event(POLICY, {"kind": "weather.wind", "quiet_exempt": True}), this)
    this = run(block, sensor, event(RESPONSE, receipt(id="weather.wind", response="mute")), this)
    assert this.attributes["kinds"]["weather.wind"] == {"attention": "silent", "quiet_exempt": True}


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
    [seed] = pkg["automation"]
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
    assert "notices" not in manifest and manifest["version"] == "0.1.0"
    provided = {e["id"] for e in manifest["provides"]["entities"]}
    assert {RECEIPTS, POLICIES, "script.domosenso_notice_respond", "script.domosenso_notice_set_policy",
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
    assert out.attributes["kinds"] == {"plants.dry": {"attention": "silent", "quiet_exempt": None}}
    out = run(block, sensor, event(POLICY, {"kind": "plants.dry", "quiet_exempt": True}), this)
    assert out.attributes["kinds"] == {"plants.dry": {"attention": None, "quiet_exempt": True}}


def test_receipts_kept_is_at_most_500(tmp_path):
    from domosenso_render import RenderError
    render(tmp_path / "a", receipts_kept=500)
    with pytest.raises(RenderError, match="receipts_kept"):
        render(tmp_path / "b", receipts_kept=501)
