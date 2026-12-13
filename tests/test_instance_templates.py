"""A component's instance templates (templates/instance/) against the demo home's instance file.

`domosenso add` writes a component's instance files once from `templates/instance/`; `ha-check`
loads the demo home's committed copy (`artifacts.ha_instance`). Rendering the templates with the
demo home's inputs must give that copy, so the check covers the templates as well (SPEC-005).
"""
from pathlib import Path

import pytest
import yaml

from domosenso_render import render_component

REPO = Path(__file__).resolve().parent.parent
WITH_INSTANCE = sorted(p.parent.parent.name for p in (REPO / "components").glob("*/templates/instance"))


def test_some_component_has_instance_templates():
    assert "bermuda-presence" in WITH_INSTANCE


@pytest.mark.parametrize("component", WITH_INSTANCE)
def test_instance_renders_the_demo_homes_file(component, tmp_path):
    comp = REPO / "components" / component
    manifest = yaml.safe_load((comp / "component.yaml").read_text(encoding="utf-8"))
    committed = manifest["artifacts"].get("ha_instance")
    assert committed, f"{component} has templates/instance/ but no artifacts.ha_instance to compare with"
    inputs = yaml.safe_load((REPO / "examples/demo-home/inputs" / f"{component}.yaml").read_text(encoding="utf-8"))
    render_component(comp, inputs, tmp_path, ["en"])
    rendered = sorted((tmp_path / "instance").rglob("*.yaml"))
    assert [p.name for p in rendered] == [Path(committed).name]
    assert yaml.safe_load(rendered[0].read_text(encoding="utf-8")) == yaml.safe_load(
        (REPO / committed).read_text(encoding="utf-8")
    )


WITH_DEVICES = sorted(p.parent.parent.name for p in (REPO / "components").glob("*/esphome/device.yaml.j2"))


@pytest.mark.parametrize("component", [c for c in WITH_DEVICES if c == "audio-sensor"])
def test_device_template_renders_the_demo_homes_files(component):
    """The ESPHome device template (artifacts.esphome.devices) with the demo home's inputs gives the
    committed device files that esphome-check validates."""
    from domosenso_render import render_device_files

    comp = REPO / "components" / component
    manifest = yaml.safe_load((comp / "component.yaml").read_text(encoding="utf-8"))
    inputs = yaml.safe_load((REPO / "examples/demo-home/inputs" / f"{component}.yaml").read_text(encoding="utf-8"))
    # Alternative hardware fixtures exercise firmware without changing the HA demo's devices.
    variants = yaml.safe_load((REPO / "examples/demo-home/inputs/audio-sensor-pdm.yaml").read_text())
    inputs["sensors"].extend(variants["sensors"])
    rendered = dict(render_device_files(comp, inputs))
    committed_dir = REPO / Path(manifest["artifacts"]["esphome"]["instance"]).parent
    committed = {p.name: p.read_text(encoding="utf-8") for p in committed_dir.glob(f"{component}-*.yaml")}
    assert rendered and rendered == committed


def test_device_template_sets_name_gain_only_when_given():
    from domosenso_render import render_device_files

    comp = REPO / "components" / "audio-sensor"
    sensors = [
        {"room": "den", "area": "Den"},
        {"room": "hall", "area": "Hall", "name": "audio-sensor", "friendly_name": "Audio sensor", "mic_gain": "18DB"},
    ]
    files = dict(render_device_files(comp, {"sensors": sensors}))
    def substitutions(name):  # !secret is an ESPHome tag; read the file as plain data
        class Loader(yaml.SafeLoader):
            pass
        Loader.add_multi_constructor("!", lambda loader, suffix, node: None)
        return yaml.load(files[name], Loader=Loader)["substitutions"]

    plain = substitutions("audio-sensor-den.yaml")
    assert plain == {"room": "den", "area": "Den"}
    kept = substitutions("audio-sensor-hall.yaml")
    assert kept == {"room": "hall", "area": "Hall", "name": "audio-sensor",
                    "friendly_name": "Audio sensor", "mic_gain": "18DB"}


def test_device_template_names_a_labelled_board_by_its_label():
    """SPEC-080: boards sharing an area get their device name from the label; friendly_name still wins."""
    from domosenso_render import render_device_files

    comp = REPO / "components" / "audio-sensor"
    sensors = [
        {"room": "den-left", "area": "Den", "label": "Den left", "board": "esp32-s3-im73d122"},
        {"room": "den-right", "area": "Den", "label": "Den right", "friendly_name": "Right mic"},
    ]
    files = dict(render_device_files(comp, {"sensors": sensors}))

    class Loader(yaml.SafeLoader):
        pass
    Loader.add_multi_constructor("!", lambda loader, suffix, node: None)
    left = yaml.load(files["audio-sensor-den-left.yaml"], Loader=Loader)["substitutions"]
    right = yaml.load(files["audio-sensor-den-right.yaml"], Loader=Loader)["substitutions"]
    assert left == {"room": "den-left", "area": "Den", "friendly_name": "Audio sensor Den left"}
    assert right["friendly_name"] == "Right mic" and right["area"] == "Den"
    assert "(Den left)" in files["audio-sensor-den-left.yaml"].splitlines()[0]


# ---- the singleton form (SPEC-015, SPEC-084): a `devices` entry without `each` writes one file -----

def _device_component(tmp_path, devices, inputs_decl=None):
    comp = tmp_path / "comp"
    (comp / "esphome").mkdir(parents=True)
    (comp / "translations").mkdir()
    (comp / "translations" / "en.json").write_text('{"meta": {"description": "x"}}')
    manifest = {"id": "comp", "version": "0.1.0", "inputs": inputs_decl or {},
                "artifacts": {"esphome": {"devices": devices}}}
    (comp / "component.yaml").write_text(yaml.safe_dump(manifest))
    (comp / "esphome" / "device.yaml.j2").write_text(
        "# [[ component.id ]] [[ component.version ]]\nname: [[ item.gateway_name ]]\nbssid: [[ item.bssid ]]\n")
    return comp


def test_singleton_device_renders_one_file_named_from_the_inputs(tmp_path):
    from domosenso_render import render_device_files

    comp = _device_component(tmp_path, {"template": "esphome/device.yaml.j2", "file": "<gateway_name>.yaml"})
    files = render_device_files(comp, {"gateway_name": "gw-one", "bssid": "aa:bb:cc:dd:ee:01", "unused": None})
    assert files == [("gw-one.yaml", "# comp 0.1.0\nname: gw-one\nbssid: aa:bb:cc:dd:ee:01\n")]


@pytest.mark.parametrize("value", [None, "Not A Slug", 7])
def test_singleton_device_file_field_must_be_a_slug(tmp_path, value):
    from domosenso_render import RenderError, render_device_files

    comp = _device_component(tmp_path, {"template": "esphome/device.yaml.j2", "file": "<gateway_name>.yaml"})
    inputs = {"bssid": "aa:bb:cc:dd:ee:01"} | ({} if value is None else {"gateway_name": value})
    with pytest.raises(RenderError, match="gateway_name must be a slug"):
        render_device_files(comp, inputs)


def test_singleton_device_takes_the_manifest_defaults_for_missing_inputs(tmp_path):
    from domosenso_render import render_device_files

    decl = {"gateway_name": {"type": "slug", "default": "live-gw"}, "bssid": {"type": "mac"},
            "boards": {"type": "list", "default": []}, "port": {"type": "int", "default": None}}
    comp = _device_component(tmp_path, {"template": "esphome/device.yaml.j2", "file": "<gateway_name>.yaml"}, decl)
    files = render_device_files(comp, {"bssid": "aa:bb:cc:dd:ee:01"})
    assert files == [("live-gw.yaml", "# comp 0.1.0\nname: live-gw\nbssid: aa:bb:cc:dd:ee:01\n")]
    # the home's value wins over the default
    files = render_device_files(comp, {"gateway_name": "gw-two", "bssid": "aa:bb:cc:dd:ee:01"})
    assert files[0][0] == "gw-two.yaml"


def test_live_sound_gateway_file_without_gateway_name():
    from domosenso_render import render_device_files

    comp = Path(__file__).resolve().parents[1] / "components" / "live-sound"
    files = dict(render_device_files(comp, {"bssid": "aa:bb:cc:dd:ee:01"}))
    assert list(files) == ["live-sound-gateway.yaml"]
    assert 'gateway_name: "live-sound-gateway"' in files["live-sound-gateway.yaml"] or \
        "gateway_name: live-sound-gateway" in files["live-sound-gateway.yaml"]


def test_each_device_files_unchanged(tmp_path):
    from domosenso_render import RenderError, render_device_files

    comp = _device_component(tmp_path, {"template": "esphome/device.yaml.j2", "each": "gateways",
                                        "file": "gw-<gateway_name>.yaml"})
    files = render_device_files(comp, {"gateways": [{"gateway_name": "a", "bssid": "x"},
                                                    {"gateway_name": "b", "bssid": "y"}]})
    assert [name for name, _ in files] == ["gw-a.yaml", "gw-b.yaml"]
    with pytest.raises(RenderError, match="must be a list"):
        render_device_files(comp, {"gateways": {"gateway_name": "a"}})
    with pytest.raises(RenderError, match=r"gateways\[0\]\.gateway_name must be a slug"):
        render_device_files(comp, {"gateways": [{"gateway_name": "A B"}]})


def test_live_sound_device_template_renders_the_demo_homes_file():
    """live-sound's singleton device file (SPEC-084) with the demo home's inputs gives the committed
    gateway device file that esphome-check validates."""
    from domosenso_render import render_device_files

    comp = REPO / "components" / "live-sound"
    inputs = yaml.safe_load((REPO / "examples/demo-home/inputs/live-sound.yaml").read_text(encoding="utf-8"))
    rendered = dict(render_device_files(comp, inputs))
    assert list(rendered) == ["live-sound-gateway.yaml"]
    committed = REPO / "examples/demo-home/esphome/live-sound-gateway.yaml"
    assert rendered["live-sound-gateway.yaml"] == committed.read_text(encoding="utf-8")


@pytest.mark.parametrize("inputs, message", [
    ({"gateway_name": "gw"}, "bssid is required"),
    ({"gateway_name": "gw", "bssid": "aa:bb:cc:dd:ee"}, "bssid must be a MAC"),
    ({"gateway_name": "gw", "bssid": "aa:bb:cc:dd:ee:01", "boards": [{"name": "Sofa", "mac": "aa:bb:cc:dd:ee:zz"}]},
     r"boards\[0\]\.mac must be a MAC"),
    ({"gateway_name": "gw", "bssid": "aa:bb:cc:dd:ee:01", "boards": [{"mac": "aa:bb:cc:dd:ee:10"}]},
     r"boards\[0\]\.name is required"),
])
def test_live_sound_device_template_refuses_bad_inputs(inputs, message):
    from domosenso_render import RenderError, render_device_files

    with pytest.raises(RenderError, match=message):
        render_device_files(REPO / "components" / "live-sound", inputs)


def test_live_sound_device_template_without_boards_lowercases_the_bssid():
    from domosenso_render import render_device_files

    ((name, text),) = render_device_files(REPO / "components" / "live-sound",
                                          {"gateway_name": "gw-two", "bssid": "AA:BB:CC:DD:EE:0F"})
    assert name == "gw-two.yaml"
    data = yaml.safe_load(text.replace("!secret ", ""))
    assert data["substitutions"] == {"gateway_name": "gw-two", "bssid": "aa:bb:cc:dd:ee:0f", "boards": []}
