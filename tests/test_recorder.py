"""SPEC-071: the recorder policy: rule files, merge, rendering and the static checks."""
import subprocess
from pathlib import Path

import pytest
import yaml

from domosenso_cli import recorder
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.recorder import Policy, Rule, match

STAMP = "# Rendered by Domosenso from domosenso.yaml (recorder) — do not edit\n"


def make_home(tmp_path: Path, rules=None, files=None, recorder_extra=None, home_dir="home", components=None) -> HomeConfig:
    """A git repository at tmp_path/repo with a home in `home_dir` and rule files at paths relative to the home."""
    repo = tmp_path / "repo"
    root = repo / home_dir
    (root / "home-assistant").mkdir(parents=True, exist_ok=True)
    if not (repo / ".git").exists():
        subprocess.run(["git", "init", "-q", str(repo)], check=True)
    declaration = {"catalog": "c", "config_dir": "home-assistant", "esphome_dir": "esphome",
                   "targets": {}, "components": components or {}}
    if rules is not None:
        declaration["recorder"] = {"rules": list(rules), **(recorder_extra or {})}
    (root / "domosenso.yaml").write_text(yaml.safe_dump(declaration))
    for rel, data in (files or {}).items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data if isinstance(data, str) else yaml.safe_dump(data))
    return HomeConfig.load(root)


def test_no_recorder_key_loads_none(tmp_path):
    assert recorder.load(make_home(tmp_path)) is None


def test_merge_keeps_order_and_drops_duplicates(tmp_path):
    home = make_home(tmp_path, rules=["shared.yaml", "local.yaml"], files={
        "shared.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy"]}},
        "local.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy", "sensor.x_*"]}},
    })
    p = recorder.load(home)
    assert [(r.pattern, r.source) for r in p.rules] == [
        ("sensor.*_g?_move_energy", "shared.yaml"), ("sensor.x_*", "local.yaml")]
    assert len(p.dups) == 1 and p.dups[0][0].source == "local.yaml"


def test_keep_unrecorded_ok_and_scalars_are_read(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], recorder_extra={"purge_keep_days": 400, "commit_interval": 5},
                     files={"r.yaml": {"keep": ["sensor.office_co2"], "unrecorded_ok": ["sensor.a_distance"]}})
    p = recorder.load(home)
    assert p.keep == [("sensor.office_co2", "r.yaml")]
    assert p.unrecorded_ok == {"sensor.a_distance"}
    assert (p.purge_keep_days, p.commit_interval) == (400, 5)


def test_glob_semantics_match_home_assistant():
    rules = [Rule("entity_globs", "sensor.*_g?_move_energy", "f"), Rule("domains", "media_player", "f"),
             Rule("entities", "sensor.ramka", "f"), Rule("event_types", "call_service", "f")]
    assert match("sensor.desk_radar_g1_move_energy", rules)
    assert not match("sensor.desk_radar_g10_move_energy", rules)  # ? is one character
    assert not match("sensor.desk_radar_G1_move_energy", rules)  # case-sensitive
    assert match("media_player.kitchen", rules)
    assert match("sensor.ramka", rules) and not match("sensor.ramka_2", rules)
    assert not match("call_service", rules)  # event types never match an entity


def test_content_is_stamped_and_attributed(tmp_path):
    home = make_home(tmp_path, rules=["shared.yaml"], recorder_extra={"purge_keep_days": 400}, files={
        "shared.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy"], "entities": ["sensor.x"]},
                        "keep": ["sensor.office_co2"], "unrecorded_ok": ["sensor.y"]},
    })
    text = recorder.content(recorder.load(home)).decode()
    assert text.startswith(STAMP)
    assert "purge_keep_days: 400" in text
    assert "- sensor.*_g?_move_energy  # shared.yaml" in text
    assert "sensor.office_co2" not in text and "unrecorded_ok" not in text and "commit_interval" not in text
    parsed = yaml.safe_load(text)
    assert parsed == {"recorder": {"purge_keep_days": 400, "exclude": {
        "entity_globs": ["sensor.*_g?_move_energy"], "entities": ["sensor.x"]}}}


def test_include_is_refused(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"include": {"domains": ["sensor"]}}})
    with pytest.raises(DomosensoError, match="include"):
        recorder.load(home)


def test_unknown_key_is_refused(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"globs": ["x.*"]}}})
    with pytest.raises(DomosensoError, match="globs"):
        recorder.load(home)


def test_missing_rule_file_is_refused(tmp_path):
    with pytest.raises(DomosensoError, match="r.yaml"):
        recorder.load(make_home(tmp_path, rules=["r.yaml"]))


def test_path_outside_repository_is_refused(tmp_path):
    home = make_home(tmp_path, rules=["../../outside.yaml"])
    (tmp_path / "outside.yaml").write_text("exclude: {entities: [sensor.x]}\n")
    with pytest.raises(DomosensoError, match="outside the repository"):
        recorder.load(home)


def test_shared_file_above_the_home_inside_the_repository(tmp_path):
    home = make_home(tmp_path, rules=["../../recorder/shared.yaml"], home_dir="tablets/t",
                     files={"../../recorder/shared.yaml": {"exclude": {"entities": ["sensor.x"]}}})
    assert [r.source for r in recorder.load(home).rules] == ["../../recorder/shared.yaml"]


def test_empty_rule_file_is_no_rules(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": "# only a comment\n"})
    assert recorder.load(home).rules == []
