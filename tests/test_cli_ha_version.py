"""The minimum Home Assistant version of a component, in the deploy plan (SPEC-081)."""
from __future__ import annotations

import pytest
import yaml

from domosenso_cli import dev_render, ha_version
from domosenso_cli.build import CACHE_DIR
from domosenso_cli.errors import DomosensoError
from fakes import FakeTarget
from test_check_config_parse import INVALID_LOG
from test_cli_deploy import CLEAN, cli, fakes  # noqa: F401 (fakes is a fixture)
from test_cli_target_state import MANIFEST, ha_with, home_with_ramka, main_json, plan_output

NEEDS = {**MANIFEST, "host": {"installs": ["container"], "ha_min": "2026.12"}}
LINE = "requires-ha ramka 2026.12 target 2026.11.3"


def ha_on(version):
    ha = ha_with()
    ha.responses["/api/config"] = {"state": "RUNNING", "recovery_mode": False, "version": version}
    return ha


def digest(lines: list[str]) -> str:
    return next(line for line in lines if line.startswith("hash "))


@pytest.mark.parametrize("version, ha_min, enough", [
    ("2026.12.2", "2026.9", True),  # numbers, not text
    ("2026.9.4", "2026.12", False),
    ("2026.11.3", "2026.12", False),
    ("2026.12.0", "2026.12", True),
    ("2026.12.0b1", "2026.12", True),
    ("2026.12.0.dev202611250230", "2026.12", True),
    ("2027.1.0", "2026.12", True),
    ("2026.12.1", "2026.12.2", False),
    ("2026.12.2", "2026.12.2", True),
])
def test_compare(version, ha_min, enough):
    assert ha_version.satisfies(version, ha_min) is enough


@pytest.mark.parametrize("value", ["latest", "2026", "2026.12.0b1", 2026.12])
def test_a_minimum_that_is_not_a_version_is_refused(value):
    with pytest.raises(DomosensoError, match="is not a version like 2026.12"):
        ha_version.minimum({"host": {"ha_min": value}})


def test_a_component_without_a_minimum_is_not_checked():
    assert ha_version.minimum({}) is None and ha_version.minimum({"host": {"installs": ["container"]}}) is None


def test_too_old_is_named_and_refused_before_any_write(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path, manifest=NEEDS)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=ha_on("2026.11.3"))
    code, lines = plan_output(home, capsys)
    assert code == 0 and LINE in lines, "a plan reports; it does not fail"
    assert cli(home, "deploy", "production", "--apply") == 1
    assert capsys.readouterr().out.splitlines()[-1] == "FAIL Home Assistant too old: ramka", "before the confirmation"
    assert target.files_put == 0 and target.restarts == 0 and target.execs == []

    fakes["ha"] = ha_on("2026.12.2")
    code, newer = plan_output(home, capsys)
    assert code == 0 and not [line for line in newer if line.startswith("requires-ha")]
    assert digest(newer) != digest(lines), "the hash covers the line"
    assert cli(home, "deploy", "staging", "--apply") == 0


def test_new_enough_keeps_the_hash_of_a_component_without_a_minimum(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path, manifest=NEEDS)
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_on("2026.12.2"))
    with_minimum = digest(plan_output(home, capsys)[1])
    (home.root / CACHE_DIR / "components" / "ramka" / "0.1.1" / "component.yaml").write_text(yaml.safe_dump(MANIFEST))
    assert digest(plan_output(home, capsys)[1]) == with_minimum


def test_a_component_the_plan_leaves_alone_only_prints(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path, manifest=NEEDS)
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_on("2026.12.2"))
    assert cli(home, "deploy", "staging", "--apply") == 0
    home.write("packages/mine.yaml", "b: 2\n")
    fakes["ha"] = ha_on("2026.11.3")
    capsys.readouterr()
    assert cli(home, "deploy", "staging", "--apply") == 0
    lines = capsys.readouterr().out.splitlines()
    assert LINE in lines and "add packages/mine.yaml" in lines


def test_the_json_plan_lists_it(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path, manifest=NEEDS)
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_on("2026.11.3"))
    assert main_json(home, capsys)["data"][0]["plan"]["requires_ha"] == [
        {"component": "ramka", "ha_min": "2026.12", "target": "2026.11.3", "blocks": True},
    ]


def test_a_dev_render_is_checked_by_its_own_manifest(tmp_path):
    home = home_with_ramka(tmp_path)
    source = tmp_path / "catalog" / "components" / "ramka"
    source.mkdir(parents=True)
    (source / "component.yaml").write_text(yaml.safe_dump(NEEDS))
    dev_render.record(home.root, "ramka", "0.2.0", "abc-dirty", {}, [], catalog=tmp_path / "catalog")
    assert ha_version.needs(home.config_obj(), home.lock) == ({"ramka": "2026.12"}, [])


def test_an_unreadable_manifest_is_a_warning(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path, manifest={**MANIFEST, "host": {"ha_min": "latest"}})
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_with())
    code, lines = plan_output(home, capsys)
    assert code == 0
    assert "warning ha_min not checked: ramka: ha_min 'latest' is not a version like 2026.12" in lines


def test_a_target_without_a_version_fails(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path, manifest=NEEDS)
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_with())
    code, lines = plan_output(home, capsys)
    assert code == 1 and lines[-1] == "FAIL api: no Home Assistant version in /api/config"


@pytest.mark.parametrize("ours", [True, False])
def test_an_invalid_option_stops_only_a_components_file(tmp_path, fakes, capsys, ours):
    home = home_with_ramka(tmp_path)
    if ours:
        home.managed("packages/lights.yaml", "a: 1\n")
        home.lock.save(home.root)
        home.sync_inventory()
    else:
        home.write("packages/lights.yaml", "a: 1\n")
    target = FakeTarget(home.target_dir, check_output=INVALID_LOG + CLEAN)
    fakes.update(target=target, ha=ha_with())
    code = cli(home, "deploy", "staging", "--apply")
    lines = capsys.readouterr().out.splitlines()
    if ours:
        assert code == 1 and lines[-1] == "FAIL check_config: 2 errors"
        assert not (home.target_dir / "packages/lights.yaml").exists(), "the backup is put back"
        assert len([line for line in lines if line.startswith("error [log] Invalid config for 'template'")]) == 2
    else:
        assert code == 0 and "check_config 0 errors" in lines
        assert len([line for line in lines if line.startswith("warning [log] Invalid config for 'template'")]) == 2
