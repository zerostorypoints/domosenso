"""Ramka NG, the `ng` input: off means today's Ramka byte for byte; invalid screens are refused."""
import copy
from pathlib import Path

import pytest
import yaml

import catalog_check as cc
import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "ramka"
GOLDEN = REPO / "tests" / "fixtures" / "ramka_golden"
DEMO = REPO / "examples" / "demo-home" / "inputs" / "ramka.yaml"


def demo_inputs() -> dict:
    return yaml.safe_load(DEMO.read_text(encoding="utf-8"))


def render_files(tmp_path, inputs) -> dict[str, bytes]:
    out = tmp_path / "out"
    dr.render_component(COMP, inputs, out)
    return {p.name: p.read_bytes() for p in sorted(out.iterdir())}


def golden() -> dict[str, bytes]:
    return {p.name: p.read_bytes() for p in sorted(GOLDEN.iterdir())}


@pytest.mark.parametrize("ng", [None, {"enabled": False}, {"enabled": False, "screens": [{"id": "wall", "placement": "far"}]}])
def test_without_ng_render_is_unchanged(tmp_path, ng):
    inputs = demo_inputs()
    inputs.pop("ng", None)
    if ng is not None:
        inputs["ng"] = ng
    files = render_files(tmp_path, inputs)
    assert files == golden()
    assert not [n for n in files if n.startswith(("ramka-ng.", "ramka-start."))]


def screens(*items):
    return {"enabled": True, "screens": list(items)}


def wall(**kw):
    return {"id": "wall", "placement": "far", **kw}


def test_valid_ng_has_no_errors():
    assert cc.check_ramka_ng({"ng": screens(wall(tablet=True), {"id": "ipad", "placement": "hand", "stand": "sensor.ipad_battery_state"})}) == []
    assert cc.check_ramka_ng({}) == []


@pytest.mark.parametrize("ng, text", [
    (screens(wall(), wall()), "duplicate"),
    (screens(wall(placement="wall")), "placement"),
    (screens(wall(tablet=True), {"id": "b", "placement": "near", "tablet": True}), "tablet"),
    (screens(wall(id="Living Room")), "slug"),
    (screens(wall(stand="not an entity")), "stand"),
    (screens(wall(room="nowhere")), "room"),
])
def test_ng_screens_validated(ng, text):
    errors = cc.check_ramka_ng({"ng": ng}, rooms=["living_room"])
    assert errors and any(text in e for e in errors), errors


def test_demo_ng_is_valid():
    inputs = demo_inputs()
    assert inputs["ng"]["enabled"] is True
    assert cc.check_ramka_ng(inputs) == []


def test_ng_jinja_fills_defaults(tmp_path):
    comp = tmp_path / "c"
    (comp / "templates").mkdir(parents=True)
    (comp / "templates" / "_ng.jinja").write_text((COMP / "templates" / "_ng.jinja").read_text())
    (comp / "templates" / "x.yaml.j2").write_text(
        "[%- from '_ng.jinja' import ng_screens, ng_tablet with context -%]\n"
        "[[ ng_screens | map(attribute='label') | join(',') ]] [[ ng_tablet.id | default('none') ]] "
        "[[ ng_screens | rejectattr('tablet') | map(attribute='id') | join(',') ]]\n")
    inputs = {"ng": screens(wall(id="living_wall", tablet=True), {"id": "ipad", "placement": "hand"})}
    dr.render_component(comp, inputs, tmp_path / "o")
    assert (tmp_path / "o" / "x.yaml").read_text().strip() == "Living Wall,Ipad living_wall ipad"
    dr.render_component(comp, {"ng": {"enabled": False, "screens": [wall()]}}, tmp_path / "o2")
    assert (tmp_path / "o2" / "x.yaml").read_text().strip() == "none"


def ng_package(tmp_path, inputs) -> dict:
    out = tmp_path / "out"
    dr.render_component(COMP, inputs, out)
    return yaml.safe_load((out / "package.yaml").read_text(encoding="utf-8"))


def test_ng_helpers_per_screen(tmp_path):
    pkg = ng_package(tmp_path, demo_inputs())
    p = demo_inputs()["prefix"]
    ent = lambda dom, key: pkg[dom].get(f"{p}_ng_{key}")
    for s, tablet in (("wall", True), ("ipad", False)):
        for key, opts in (("ui", ["ambient", "dashboard"]), ("placement", ["far", "near", "hand"]),
                          ("back", ["30", "60", "300", "stand"]), ("approach", ["home", "controls", "stay"]),
                          ("theme", ["dark", "light"]), ("font", ["geist", "system", "own"])):
            assert ent("input_select", f"{s}_{key}")["options"] == opts, (s, key)
        assert (ent("input_select", f"{s}_frontend") is not None) is tablet
        if tablet:
            assert ent("input_select", f"{s}_frontend")["options"] == ["classic", "ng"]
        assert ent("input_text", f"{s}_page")["max"] == 64
        assert ent("input_text", f"{s}_rotation")["max"] == 255
        assert ent("input_text", f"{s}_devices")["max"] == 255
        assert ent("input_boolean", f"{s}_rotate") is not None
        assert ent("timer", f"{s}_back") is not None
    assert f"{p}_ng_seeded" in pkg["input_boolean"]
    # no first value is declared: the seed gives them
    for dom in ("input_select", "input_text", "input_boolean"):
        assert not [k for k, v in pkg[dom].items() if "_ng_" in k and "initial" in v]
    seed = next(a for a in pkg["automation"] if a["id"] == f"{p}_ng_seed")
    assert seed["conditions"][0]["entity_id"] == f"input_boolean.{p}_ng_seeded"
    values = {(a["target"]["entity_id"], a.get("data", {}).get("option", a.get("data", {}).get("value")))
              for a in seed["actions"] if "target" in a}
    assert (f"input_select.{p}_ng_ipad_back", "stand") in values
    assert (f"input_select.{p}_ng_wall_back", "60") in values
    assert (f"input_select.{p}_ng_ipad_placement", "hand") in values
    assert (f"input_text.{p}_ng_wall_rotation", "overview,climate,air,photos") in values
    devices = next(v for e, v in values if e == f"input_text.{p}_ng_wall_devices")
    assert "light.living_room" in devices and "cover.awning_kitchen" in devices and "media_player." in devices


def test_without_ng_no_helpers(tmp_path):
    inputs = demo_inputs()
    inputs.pop("ng")
    text = (lambda: (dr.render_component(COMP, inputs, tmp_path / "o"), (tmp_path / "o" / "package.yaml").read_text())[1])()
    assert "_ng_" not in text


@pytest.mark.parametrize("ng, text", [
    (screens(wall(), wall()), "duplicate"),
    (screens(wall(placement="wall")), "placement"),
    (screens(wall(tablet=True), {"id": "b", "placement": "near", "tablet": True}), "tablet"),
    (screens(wall(id="Living Room")), "slug"),
    (screens(wall(stand="not an entity")), "stand"),
])
def test_invalid_ng_fails_render(tmp_path, ng, text):
    inputs = demo_inputs()
    inputs["ng"] = ng
    with pytest.raises(Exception) as exc:
        dr.render_component(COMP, inputs, tmp_path / "o")
    assert text in str(exc.value)


def test_ng_helpers_are_in_the_contract():
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    ids = [e["id"] for e in manifest["provides"]["entities"]]
    assert any("ng_seeded" in i for i in ids)
    assert any("ng_<s>_ui" in i or "_ng_<screen>" in i or "ng_{" in i for i in ids)
