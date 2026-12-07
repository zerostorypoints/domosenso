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
