"""awnings 0.5.0, the ESPHome radio node (SPEC-058): the device file and the package per firmware."""
from __future__ import annotations

import copy
from pathlib import Path

import pytest
import yaml

from domosenso_render import RenderError, render_component, render_device_files

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "awnings"
DEMO = yaml.safe_load((REPO / "examples/demo-home/inputs/awnings.yaml").read_text())
ESPSOMFY = {"node_id": "espsomfy_a1b2c3", "covers": [{"name": "Awning Living room", "shade_id": 1}],
            "wind_sensor": "binary_sensor.awnings_wind", "notify": "notify.mobile_app_alex_phone"}


def package(inputs: dict, tmp_path: Path) -> str:
    render_component(COMP, inputs, tmp_path, langs=["en"])
    return (tmp_path / "package.yaml").read_text()


def test_the_demo_homes_device_file_is_the_rendered_one():
    rendered = dict(render_device_files(COMP, DEMO))
    assert list(rendered) == ["awning-node.yaml"]
    assert rendered["awning-node.yaml"] == (REPO / "examples/demo-home/esphome/awning-node.yaml").read_text()


def test_each_cover_is_one_shade_package_with_its_vars():
    text = dict(render_device_files(COMP, DEMO))["awning-node.yaml"]
    loader = type("Loader", (yaml.SafeLoader,), {})
    loader.add_constructor("!secret", lambda loader, node: loader.construct_scalar(node))
    data = yaml.load(text, Loader=loader)
    shades = {k: v for k, v in data["packages"].items() if k.startswith("shade_")}
    assert sorted(shades) == ["shade_1", "shade_2"]
    one = shades["shade_1"]["files"][0]
    assert one["path"] == "components/awnings/esphome/shade.yaml"
    assert shades["shade_1"]["ref"] == "awnings/0.5.0"
    assert one["vars"] == {"shade_id": "1", "address": "0x1A0001", "open_duration": "30s",
                           "close_duration": "31s", "handsets": "{0xB0A001, 0xB0A004}", "wind_retract": "true"}
    assert shades["shade_2"]["files"][0]["vars"]["wind_retract"] == "false"
    assert data["substitutions"]["wind_sensor_address"] == "0x0C0101"


def test_a_cover_without_a_handset_or_wind_sensor():
    inputs = copy.deepcopy(DEMO)
    inputs["esphome_nodes"][0].pop("wind_sensor_address")
    for cover in inputs["covers"]:
        cover.pop("handsets")
        cover.pop("wind_retract", None)
    text = dict(render_device_files(COMP, inputs))["awning-node.yaml"]
    assert 'handsets: "{}"' in text
    assert 'wind_retract: "true"' not in text
    assert "wind_sensor_address" not in text


@pytest.mark.parametrize("key", ["address", "open_duration", "close_duration"])
def test_a_cover_needs_its_address_and_travel_times(key):
    inputs = copy.deepcopy(DEMO)
    inputs["covers"][1].pop(key)
    with pytest.raises(RenderError, match=rf"covers\[1\]\.{key} is required"):
        render_device_files(COMP, inputs)


def test_a_home_on_espsomfy_gets_no_device_file():
    assert render_device_files(COMP, ESPSOMFY) == []


def test_espsomfy_is_the_default_firmware(tmp_path):
    default = package(ESPSOMFY, tmp_path / "a")
    assert default == package({**ESPSOMFY, "firmware": "espsomfy-rts"}, tmp_path / "b")
    assert "availability_topic: espsomfy/bridge/status" in default
    assert "manufacturer: rstrouse" in default


def test_on_esphome_the_wind_sensor_goes_unavailable_with_the_node(tmp_path):
    text = package(DEMO, tmp_path)
    data = yaml.safe_load(text)
    wind = data["mqtt"]["binary_sensor"][0]
    assert wind["availability_topic"] == "espsomfy/status"
    assert wind["state_topic"] == "espsomfy/wind_sensor/state"
    device = data["mqtt"]["cover"][0]["device"]
    assert (device["manufacturer"], device["model"]) == ("domosenso", "awnings")
    # The HA contract is unchanged: the same unique ids and topics as on ESPSomfy.
    assert [c["unique_id"] for c in data["mqtt"]["cover"]] == ["espsomfy_a1b2c3_shade1", "espsomfy_a1b2c3_shade2"]
    assert data["mqtt"]["cover"][1]["command_topic"] == "espsomfy/shades/2/direction/set"
