"""SPEC-101: the appliances component's package: what it takes and what it refuses."""
from pathlib import Path

import pytest
import yaml
from domosenso_render import RenderError, _make_env, drop_none, render_component

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "components/appliances"

WASHER = {"id": "washer", "kind": "washer", "state": "sensor.w_state"}
DISHWASHER = {"id": "dishwasher", "kind": "dishwasher", "power": {"entity": "sensor.p", "above": 10}}


def render(tmp_path, appliances):
    render_component(COMPONENT, {} if appliances is None else {"appliances": appliances}, tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def machines(*appliances):
    """The inputs as the sensors' rules get them: checked, with the defaults filled in."""
    env = _make_env(COMPONENT, drop_none({"appliances": list(appliances)}), "en", {}, {})
    return env.get_template("package.yaml.j2").module.machines


def sensors(pkg):
    return [s for block in pkg.get("template", []) for s in block.get("sensor", [])]


@pytest.mark.parametrize("change, text", [
    ({"id": "My washer"}, "id must be a slug"),
    ({"id": "washer_"}, "id must be a slug"),
    ({"id": "wash__1"}, "id must be a slug"),
    ({"id": None}, "id must be a slug"),
    ({"kind": "oven"}, "kind must be"),
    ({"kind": None}, "kind must be"),
    ({"state": None}, "state or power"),
    ({"power": {"entity": "sensor.p", "above": 10}}, "state or power"),  # both given
    ({"states": {"cooking": ["x"]}}, "states has no 'cooking'"),
    ({"phases": {"boil": ["x"]}}, "phases has no 'boil'"),
    ({"states": {False: ["off"]}}, "in quotes"),  # YAML reads an unquoted `off:` as false
    ({"states": {"off": [False]}}, "states.off must be a list of words"),
    ({"states": {"running": "running"}}, "states.running must be a list of words"),
    ({"states": {"running": ["idle"]}}, "the word 'idle' stands under running and ready"),
    ({"phases": ["wash"]}, "phases must be a mapping"),
    ({"colour": "red"}, "washer.colour is not known"),
    ({"label": ""}, "label must be text"),
    ({"state": "washer"}, "state must be an entity id"),
    ({"door": "binary sensor.door"}, "door must be an entity id"),
    ({"delay": "select.w_delay"}, "delay must be a number entity"),
    ({"refresh": "yes"}, "refresh must be true or false"),
    ({"remote": "sensor.w_remote"}, "remote must be a mapping"),
    ({"remote": {"allowed": ["enabled"]}}, "remote needs entity"),
    ({"remote": {"entity": "sensor.r", "allow": ["x"]}}, "remote.allow is not known"),
    ({"remote": {"entity": "sensor.r", "allowed": []}}, "remote.allowed must be a list of words"),
    ({"buttons": ["button.x"]}, "buttons must be a mapping"),
    ({"buttons": {"open": "button.x"}}, "buttons.open is not known"),
    ({"buttons": {"start": "switch.plug"}}, "buttons.start must be a button entity"),
])
def test_bad_input_is_refused(tmp_path, change, text):
    with pytest.raises(RenderError, match=f"appliances: .*{text}"):
        render(tmp_path, [{**WASHER, **change}])


@pytest.mark.parametrize("change, text", [
    ({"power": "sensor.p"}, "power must be a mapping"),
    ({"power": {"above": 10}}, "power needs entity"),
    ({"power": {"entity": "sensor.p", "above": -1}}, "power.above must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "start_after": -1}}, "power.start_after must be a number"),
    ({"power": {"entity": "sensor.p"}}, "power needs above"),
    ({"power": {"entity": "sensor.p", "above": "10"}}, "power.above must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "end_after": -1}}, "power.end_after must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "below": 1}}, "power.below is not known"),
    ({"refresh": True}, "refresh is not used with power"),
    ({"phase": "sensor.x"}, "phase is not used with power"),
    ({"buttons": {"start": "button.x"}}, "buttons is not used with power"),
])
def test_a_machine_known_by_its_power_is_checked(tmp_path, change, text):
    with pytest.raises(RenderError, match=f"appliances: .*{text}"):
        render(tmp_path, [{**DISHWASHER, **change}])


@pytest.mark.parametrize("value, text", [("washer", "appliances must be a list"), (["washer"], "must be a mapping")])
def test_a_list_of_machines_is_needed(tmp_path, value, text):
    with pytest.raises(RenderError, match=f"appliances: .*{text}"):
        render(tmp_path, value)


def test_two_of_one_id_are_refused(tmp_path):
    with pytest.raises(RenderError, match="appliances: id washer is there twice"):
        render(tmp_path, [WASHER, {**WASHER, "state": "sensor.other"}])


def test_two_machines_of_one_kind_are_fine(tmp_path):
    render(tmp_path, [WASHER, {**WASHER, "id": "washer_2"}])


@pytest.mark.parametrize("appliances", [[], None])
def test_an_empty_list_renders_no_sensor(tmp_path, appliances):
    assert sensors(render(tmp_path, appliances)) == []


def test_the_words_of_the_electrolux_integration_are_the_default():
    (washer,) = machines(WASHER)
    assert washer["states"] == {
        "running": ["running"], "paused": ["paused"], "delayed": ["delayed_start"], "ended": ["end_of_cycle"],
        "ready": ["ready_to_start", "idle"], "off": ["off"], "error": ["alarm"]}
    assert washer["phases"] == {
        "prewash": ["prewash"], "wash": ["wash", "mainwash"], "rinse": ["rinse", "coldrinse", "hotrinse", "extrarinse"],
        "spin": ["spin"], "drain": ["drain"], "steam": ["steam"], "dry": ["dry", "drying", "ado_drying"],
        "cool": ["cool"], "anticrease": ["anticrease"]}
    assert washer["refresh"] is False


def test_a_given_list_of_words_replaces_that_one_default():
    (washer,) = machines({**WASHER, "states": {"ready": ["waiting"]}, "phases": {"wash": ["washing"]},
                          "remote": {"entity": "sensor.w_remote"}})
    assert washer["states"]["ready"] == ["waiting"] and washer["states"]["running"] == ["running"]
    assert washer["phases"]["wash"] == ["washing"] and washer["phases"]["spin"] == ["spin"]
    assert washer["remote"] == {"entity": "sensor.w_remote", "allowed": ["enabled"]}


def test_power_has_its_waits_and_no_words():
    (plain,) = machines(DISHWASHER)
    assert plain["power"] == {"entity": "sensor.p", "above": 10, "start_after": 2, "end_after": 15}
    assert "states" not in plain and "phases" not in plain
    (given,) = machines({**DISHWASHER, "power": {"entity": "sensor.p", "above": 5, "start_after": 0, "end_after": 30}})
    assert (given["power"]["start_after"], given["power"]["end_after"]) == (0, 30)


def test_the_demo_home_renders(tmp_path):
    inputs = yaml.safe_load((ROOT / "examples/demo-home/inputs/appliances.yaml").read_text())
    assert [a["id"] for a in inputs["appliances"]] == ["washer", "dryer", "dishwasher"]
    render(tmp_path, inputs["appliances"])
    assert yaml.safe_load((tmp_path / "assistant-bindings.yaml").read_text()) == {"subjects": [], "policies": []}
