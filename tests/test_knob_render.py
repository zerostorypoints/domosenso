"""The knob component's thin ESPHome device file, rendered for the demo home (SPEC-058)."""
from pathlib import Path

import yaml

import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "knob"
DEMO_INPUTS = REPO / "examples" / "demo-home" / "inputs" / "knob.yaml"
PACKAGE = "github://zerostorypoints/domosenso/components/knob/esphome/knob.yaml@knob/0.1.0"


def demo_inputs() -> dict:
    return yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))


def parse(text: str) -> dict:
    """A device file as plain data: `!secret` is an ESPHome tag, read as None here."""
    class Loader(yaml.SafeLoader):
        pass
    Loader.add_multi_constructor("!", lambda loader, suffix, node: None)
    return yaml.load(text, Loader=Loader)


def test_demo_renders_the_committed_device_file():
    rendered = dict(dr.render_device_files(COMP, demo_inputs()))
    committed = {p.name: p.read_text(encoding="utf-8")
                 for p in (REPO / "examples/demo-home/esphome").glob("knob-*.yaml")}
    assert rendered and rendered == committed


def test_package_url_is_the_components_tag():
    (name, text), = dr.render_device_files(COMP, demo_inputs())
    assert parse(text)["packages"] == {"knob": PACKAGE}


def test_area_appears_only_when_given():
    files = dict(dr.render_device_files(COMP, {"nodes": [
        {"name": "knob-den", "area": "Den"},
        {"name": "knob-hall"},
    ]}))
    den, hall = parse(files["knob-den.yaml"]), parse(files["knob-hall.yaml"])
    assert den["esphome"] == {"area": "Den"}
    assert "esphome" not in hall
    assert hall["substitutions"] == {"name": "knob-hall", "friendly_name": "knob-hall"}


def test_secrets_are_the_manifests():
    (name, text), = dr.render_device_files(COMP, demo_inputs())
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    for secret in manifest["artifacts"]["esphome"]["secrets"]:
        assert f"!secret {secret}" in text
