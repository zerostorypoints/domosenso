"""SPEC-071 B, live: `domosenso recorder check --from-ha` applies the policy to a running entity list."""
import json

import pytest
import yaml

from domosenso_cli import main as cli
from domosenso_cli import recommend
from domosenso_cli.lock import FileRecord, Lock, LockEntry
from fakes import FakeHA
from test_recorder import make_home

STATES = [{"entity_id": e, "state": "1"} for e in (
    "sensor.desk_radar_g1_move_energy", "sensor.desk_radar_g2_move_energy", "sensor.office_co2",
    "sensor.desk_radar_detection_distance", "sensor.t", "light.desk")]


@pytest.fixture
def fake_ha(monkeypatch):
    ha = FakeHA({"/api/states": STATES})
    monkeypatch.setattr(recommend, "open_ha", lambda args: ha)
    return ha


def run(capsys, home, *argv) -> tuple[int, list[str]]:
    code = cli.main(["--home", str(home.root), "recorder", "check", "--from-ha", "http://ha", "--token-file", "t", *argv])
    return code, capsys.readouterr().out.splitlines()


def test_rule_and_unused_lines(tmp_path, capsys, fake_ha):
    home = make_home(tmp_path, rules=["shared.yaml"], files={
        "shared.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy", "sensor.*_distance_to_*"]}}})
    code, lines = run(capsys, home)
    assert code == 0
    assert "rule sensor.*_g?_move_energy 2 entities shared.yaml" in lines
    assert "unused sensor.*_distance_to_* shared.yaml" in lines
    assert lines[-1] == "ok"


def test_kept_entity_excluded_fails(tmp_path, capsys, fake_ha):
    home = make_home(tmp_path, rules=["r.yaml"], files={
        "r.yaml": {"exclude": {"entity_globs": ["sensor.office_*"]}, "keep": ["sensor.office_co2"]}})
    code, lines = run(capsys, home)
    assert code == 1
    assert "FAIL kept sensor.office_co2 by sensor.office_*" in lines


def test_component_read_entity_excluded_fails(tmp_path, capsys, fake_ha):
    home = make_home(tmp_path, rules=["r.yaml"], components={"desk-presence": {"inputs": "in.yaml"}}, files={
        "in.yaml": {"distance": "sensor.desk_radar_detection_distance"},
        "r.yaml": {"exclude": {"entity_globs": ["sensor.*_distance"]}}})
    code, lines = run(capsys, home)
    assert code == 1
    assert "FAIL read sensor.desk_radar_detection_distance by sensor.*_distance (component desk-presence)" in lines


def test_component_rules_are_listed(tmp_path, capsys, fake_ha):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    package = home.config_dir / "packages/tablet.yaml"
    package.parent.mkdir(parents=True)
    package.write_text(yaml.safe_dump({"recorder": {"exclude": {"entities": ["sensor.t"]}}}))
    lock = Lock()
    lock.components["ramka"] = LockEntry("0.1.0", "ramka/0.1.0", "a" * 40,
                                         files={"home-assistant/packages/tablet.yaml": FileRecord("0" * 64, "t.j2")})
    lock.save(home.root)
    code, lines = run(capsys, home)
    assert "rule sensor.t 1 entities component ramka" in lines and code == 0


def test_json_has_the_same_lines(tmp_path, capsys, fake_ha):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"entities": ["light.desk"]}}})
    code = cli.main(["--home", str(home.root), "recorder", "check", "--from-ha", "http://ha", "--token-file", "t", "--json"])
    doc = json.loads(capsys.readouterr().out)
    assert code == 0 and doc["result"] == "ok"
    assert ["rule", "light.desk", "1", "entities", "r.yaml"] in doc["lines"]


def test_without_recorder_key_fails(tmp_path, capsys, fake_ha):
    code, lines = run(capsys, make_home(tmp_path))
    assert code == 1 and lines[-1] == "FAIL no recorder: in domosenso.yaml"
