"""The heartbeat component's package (SPEC-070), rendered for each role."""
import copy
from pathlib import Path

import pytest
import yaml

import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "heartbeat"
DEMO = yaml.safe_load((REPO / "examples" / "demo-home" / "inputs" / "heartbeat.yaml").read_text(encoding="utf-8"))


def render(tmp_path, inputs):
    out = tmp_path / "out"
    dr.render_component(COMP, inputs, out)
    return yaml.safe_load((out / "package.yaml").read_text(encoding="utf-8")) or {}


def test_both_roles_render_one_key_each(tmp_path):
    package = render(tmp_path, DEMO)
    assert set(package) == {"template", "command_line", "automation", "mqtt", "alert"}
    [publish] = package["automation"]
    assert publish["id"] == "heartbeat_publish"
    data = publish["actions"][0]["data"]
    assert data["topic"] == DEMO["publish"]["topic"] and data["retain"] is True
    for key in ("ts", "ha_version", "uptime_s", "mem_available_mb", "components", "problems", "ok"):
        assert f"'{key}'" in data["payload"]
    assert "binary_sensor.ramka_screen_client_problem" in data["payload"]


def test_publisher_only(tmp_path):
    inputs = {"publish": {"topic": "home/satellites/a/heartbeat", "system": False, "interval_s": 30}}
    package = render(tmp_path, inputs)
    assert "mqtt" not in package and "alert" not in package
    assert package["automation"][0]["triggers"][0] == {"trigger": "time_pattern", "seconds": "/30"}
    sensors = [s["sensor"]["unique_id"] for s in package["command_line"]]
    assert sensors == ["heartbeat_ha_version"], "system: false reads no /proc files"
    assert "'uptime_s': none" in package["automation"][0]["actions"][0]["data"]["payload"]


def test_watcher_only_with_defaults(tmp_path):
    inputs = {"watch": [{"name": "garage", "topic": "home/satellites/garage/heartbeat",
                         "notify": "notify.mobile_app_sam_phone"}]}
    package = render(tmp_path, inputs)
    assert "automation" not in package and "command_line" not in package
    [sensor] = package["mqtt"]["sensor"]
    assert sensor["expire_after"] == 300 and sensor["default_entity_id"] == "sensor.heartbeat_garage"
    [problem] = package["template"][0]["binary_sensor"]
    assert problem["device_class"] == "problem" and problem["delay_on"] == {"minutes": 10}
    assert "mem <" not in problem["state"], "no memory limit unless min_memory_mb is set"
    alert = package["alert"]["heartbeat_garage"]
    assert alert["entity_id"] == "binary_sensor.heartbeat_garage_problem"
    assert alert["notifiers"] == ["mobile_app_sam_phone"] and alert["repeat"] == [30, 120, 360]


def test_watcher_limits(tmp_path):
    package = render(tmp_path, DEMO)
    problem, uptime = package["template"][1]["binary_sensor"]
    assert "mem < 300" in problem["state"]
    assert "21 * 86400" in uptime["state"]


def test_neither_role_renders_nothing(tmp_path):
    assert render(tmp_path, {}) == {}


@pytest.mark.parametrize("bad", [
    {"publish": {"topic": "home/#"}},
    {"publish": {"topic": "a", "interval_s": 45}},
    {"publish": {"topic": "a", "interval_s": 420}},
    {"watch": [{"name": "Garage", "topic": "a", "notify": "notify.x"}]},
    {"watch": [{"name": "a", "topic": "a", "notify": "notify.x"}, {"name": "a", "topic": "b", "notify": "notify.x"}]},
    {"watch": [{"name": "a", "topic": "a", "notify": "script.x"}]},
])
def test_bad_inputs_fail(tmp_path, bad):
    with pytest.raises(dr.RenderError, match="heartbeat"):
        render(tmp_path, copy.deepcopy(bad))
