"""`deploy --plan` checks the inputs against the target's state (SPEC-055, issue 58)."""
from __future__ import annotations

import json

import pytest
import yaml

from domosenso_cli import deploy, dev_render, target_state
from domosenso_cli.build import CACHE_DIR
from domosenso_cli.target_state import Check
from fakes import FakeTarget
from test_cli_deploy import CLEAN, Home, Resources, cli, fakes  # noqa: F401 (fakes is a fixture)

MANIFEST = {
    "id": "ramka", "version": "0.1.1",
    "inputs": {
        "prefix": {"type": "slug", "required": True},
        "weather": {"type": "entity_id", "required": True},
        "calendar": {"type": "entity_id"},
        "lamps": {"type": "entity_id"},
        "notify": {"type": "action"},
        "radar": {"presence": "binary_sensor", "distance": "sensor"},  # nested, untyped: not checked
    },
}
INPUTS = {
    "prefix": "ramka", "weather": "weather.home", "calendar": "calendar.family",
    "lamps": ["light.sofa", "light.shelf"], "notify": "notify.mobile_app_phone",
    "radar": {"presence": "binary_sensor.radar_presence"},
}
STATES = ["weather.home", "calendar.family", "light.sofa", "light.shelf"]
SERVICES = [{"domain": "notify", "services": {"mobile_app_phone": {}, "persistent_notification": {}}}]


def home_with_ramka(tmp_path, inputs=INPUTS, manifest=MANIFEST) -> Home:
    """A declared home whose `ramka` is locked, rendered (the tag's extract is in the cache) and
    has an inputs file."""
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 1\n")
    home.declare()
    declaration = yaml.safe_load((home.root / "domosenso.yaml").read_text())
    declaration["components"] = {"ramka": {"inputs": "domosenso/ramka.inputs.yaml"}}
    (home.root / "domosenso.yaml").write_text(yaml.safe_dump(declaration))
    (home.root / "domosenso").mkdir(exist_ok=True)
    (home.root / "domosenso" / "ramka.inputs.yaml").write_text(yaml.safe_dump(inputs))
    cached = home.root / CACHE_DIR / "components" / "ramka" / "0.1.1"
    cached.mkdir(parents=True, exist_ok=True)
    (cached / "component.yaml").write_text(yaml.safe_dump(manifest))
    home.sync_inventory()
    return home


def ha_with(states=STATES, services=SERVICES):
    ha = Resources([]).ha()
    ha.responses["/api/states"] = [{"entity_id": e, "state": "on"} for e in states]
    ha.responses["/api/services"] = services
    return ha


def plan_output(home, capsys, *extra) -> tuple[int, list[str]]:
    code = cli(home, "deploy", "staging", "--plan", *extra)
    return code, capsys.readouterr().out.splitlines()


def test_all_inputs_present_changes_neither_the_lines_nor_the_hash(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path)
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_with())
    code, lines = plan_output(home, capsys)
    assert code == 0
    assert not [line for line in lines if line.startswith(("missing-", "did-you-mean", "warning"))]
    without = deploy.make_plan(home.config_obj(), home.lock, FakeTarget(home.target_dir), [])
    assert f"hash {without.hash}" in lines, "a plan with nothing missing keeps the hash it had before the check"


def test_a_home_without_typed_inputs_asks_the_target_nothing_more(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.declare()
    ha = Resources([]).ha()  # answers neither /api/states nor /api/services
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha)
    assert plan_output(home, capsys)[0] == 0
    assert "/api/states" not in [call for call, _ in ha.calls]


def test_a_missing_required_entity_is_named_and_refused_before_any_copy(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    # Home Assistant put the area in front when the device was renamed.
    fakes.update(target=target, ha=ha_with(states=["weather.living_room_home", "calendar.family", "light.sofa", "light.shelf"]))
    code, lines = plan_output(home, capsys)
    assert code == 0, "a plan reports; it does not fail"
    at = lines.index("missing-entity ramka.weather weather.home")
    assert lines[at + 1] == "did-you-mean weather.living_room_home"
    present = deploy.make_plan(home.config_obj(), home.lock, FakeTarget(home.target_dir), [])
    digest = next(line for line in lines if line.startswith("hash ")).removeprefix("hash ")
    assert digest != present.hash, "the hash covers the missing line"

    assert cli(home, "deploy", "staging", "--apply") == 1
    assert capsys.readouterr().out.splitlines()[-1] == "FAIL missing entities: 1"
    assert target.files_put == 0 and target.restarts == 0


def test_a_missing_optional_input_only_prints_the_line(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    services = [{"domain": "notify", "services": {"persistent_notification": {}}}]
    fakes.update(target=target, ha=ha_with(states=["weather.home", "light.sofa"], services=services))
    code, lines = plan_output(home, capsys)
    assert code == 0
    assert "missing-entity ramka.calendar calendar.family" in lines
    assert "missing-entity ramka.lamps[1] light.shelf" in lines
    assert "missing-action ramka.notify notify.mobile_app_phone" in lines
    assert not [line for line in lines if line.startswith("did-you-mean")], "nothing on the target shares a suffix"
    assert cli(home, "deploy", "staging", "--apply") == 0
    assert capsys.readouterr().out.splitlines()[-2].startswith("deployed ")


def test_the_json_plan_lists_what_is_missing(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path)
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_with(states=STATES[1:]))
    assert main_json(home, capsys)["data"][0]["plan"]["missing"] == [
        {"path": "ramka.weather", "kind": "entity", "value": "weather.home", "required": True, "suggestion": None},
    ]


def main_json(home, capsys) -> dict:
    from domosenso_cli.main import main
    assert main(["--home", str(home.root), "deploy", "staging", "--plan", "--json"]) == 0
    return json.loads(capsys.readouterr().out)


def test_a_component_whose_manifest_cannot_be_read_is_a_warning_not_a_stop(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path)
    (home.root / CACHE_DIR / "components" / "ramka" / "0.1.1" / "component.yaml").unlink()
    ha = Resources([]).ha()
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha)
    code, lines = plan_output(home, capsys)
    assert code == 0
    assert [line for line in lines if line.startswith("warning inputs not checked: ramka: ")]


def test_a_dev_render_is_read_from_its_catalog_working_tree(tmp_path):
    home = home_with_ramka(tmp_path)
    catalog = tmp_path / "catalog"
    (catalog / "components" / "ramka").mkdir(parents=True)
    newer = {**MANIFEST, "inputs": {**MANIFEST["inputs"], "player": {"type": "entity_id", "required": True}}}
    (catalog / "components" / "ramka" / "component.yaml").write_text(yaml.safe_dump(newer))
    inputs = home.root / "domosenso" / "ramka.inputs.yaml"
    inputs.write_text(yaml.safe_dump({**INPUTS, "player": "media_player.amp"}))
    dev_render.record(home.root, "ramka", "0.2.0", "abc-dirty", {}, [], catalog=catalog)
    from domosenso_cli.home import HomeConfig
    from domosenso_cli.lock import Lock
    wanted, unread = target_state.checks(HomeConfig.load(home.root), Lock.load(home.root))
    assert unread == []
    assert Check("ramka.player", "entity", "media_player.amp", True) in wanted


def test_home_inputs_entities_are_checked_as_optional(tmp_path, fakes, capsys):
    home = home_with_ramka(tmp_path)
    declaration = yaml.safe_load((home.root / "domosenso.yaml").read_text())
    declaration["home_inputs"] = "domosenso/home.inputs.yaml"
    (home.root / "domosenso.yaml").write_text(yaml.safe_dump(declaration))
    (home.root / "domosenso" / "home.inputs.yaml").write_text(yaml.safe_dump({
        "rooms": [{"id": "living", "name": "Living room", "lights": ["light.sofa", {"entity": "light.gone", "name": "Shelf"}]}],
        "weather": "weather.home",
    }))
    fakes.update(target=FakeTarget(home.target_dir, check_output=CLEAN), ha=ha_with())
    code, lines = plan_output(home, capsys)
    assert code == 0
    assert [line for line in lines if line.startswith("missing-")] == ["missing-entity home.rooms[0].lights[1].entity light.gone"]
    assert cli(home, "deploy", "staging", "--apply") == 0


@pytest.mark.parametrize("known, suggestion", [
    ({"sensor.hall_tablet_battery"}, "sensor.hall_tablet_battery"),
    ({"sensor.hall_tablet_battery", "sensor.office_tablet_battery"}, None),  # two: which one is not known
    ({"binary_sensor.hall_tablet_battery"}, None),  # another domain
    ({"sensor.tablet_battery_level"}, None),  # not a suffix
])
def test_did_you_mean_needs_exactly_one_id_with_the_suffix(known, suggestion):
    found = target_state.missing([Check("x.y", "entity", "sensor.tablet_battery", False)], {"entity": known, "action": set()})
    assert found[0].suggestion == suggestion
