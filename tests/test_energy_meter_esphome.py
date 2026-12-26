"""SPEC-103: the ESP32 gateway: the registers of each model, and the device file that names every entity."""
import copy
import re
from pathlib import Path

import pytest
import yaml
from domosenso_render import _make_env, render_device_files

REPO = Path(__file__).resolve().parents[1]
COMP = REPO / "components/energy-meter"
DEMO = yaml.safe_load((REPO / "examples/demo-home/inputs/energy-meter.yaml").read_text())


class Loader(yaml.SafeLoader):
    """ESPHome's tags as plain text."""


Loader.add_multi_constructor("!", lambda loader, suffix, node: loader.construct_scalar(node))


def load(path):
    return yaml.load(Path(path).read_text(), Loader=Loader)


SDM = load(COMP / "esphome/models/sdm630.yaml")
FILES = {name: yaml.load(text, Loader=Loader) for name, text in render_device_files(COMP, DEMO)}
METERS = [f for file in FILES.values() for k, p in file["packages"].items() if k != "gateway" for f in p["files"]]


def seconds(text):
    number, unit = re.fullmatch(r"(\d+)(s|min)", text).groups()
    return int(number) * (60 if unit == "min" else 1)


def models():
    return _make_env(COMP, {}, "en", {}, {}).get_template("_models.jinja").module.MODELS


def test_the_demo_homes_device_file_is_the_rendered_one():
    rendered = dict(render_device_files(COMP, DEMO))
    assert list(rendered) == ["meter-gateway.yaml"]
    assert rendered["meter-gateway.yaml"] == (REPO / "examples/demo-home/esphome/meter-gateway.yaml").read_text()


def test_every_model_has_a_file_and_every_file_is_a_model():
    assert {p.stem for p in (COMP / "esphome/models").glob("*.yaml")} == set(models())


def test_the_sdm630s_registers():
    at = {s["name"]: s["address"] for s in SDM["sensor"]}
    assert len(at) == 48 == len(set(at.values()))
    assert all((s["register_type"], s["value_type"]) == ("read", "FP32") for s in SDM["sensor"])
    want = {"power_l1": 12, "power_l2": 14, "power_l3": 16, "power": 52, "energy_imported": 72, "energy_exported": 74, "voltage_l1": 0}
    assert {k: at[f"${{name_{k}}}"] for k in want} == want


def test_a_silent_meter_leaves_no_old_value():
    every = {c["id"]: seconds(c["update_interval"]) for c in SDM["modbus_controller"]}
    for s in SDM["sensor"]:
        timeout = [seconds(f["timeout"]) for f in s["filters"] if "timeout" in f]
        assert timeout and timeout[0] > every[s["modbus_controller_id"]], s["name"]


def test_the_bus_check_knows_what_the_file_reads():
    found = []
    for c in SDM["modbus_controller"]:
        at = sorted(s["address"] for s in SDM["sensor"] if s["modbus_controller_id"] == c["id"])
        found.append({"every": seconds(c["update_interval"]), "reads": 1 + sum(b - a != 2 for a, b in zip(at, at[1:])), "registers": 2 * len(at)})
    assert found == models()["sdm630"]["polls"]


def test_nothing_writes_to_a_meter():
    for path in COMP.glob("esphome/**/*.yaml"):
        assert not set(load(path)) & {"switch", "number", "select", "button", "output", "text", "script"}, path.name
        assert "write" not in re.sub(r"#.*", "", path.read_text()), path.name


def test_the_device_file_gives_every_name_the_model_asks_for():
    asked = set(re.findall(r"\$\{(\w+)\}", (COMP / "esphome/models/sdm630.yaml").read_text()))
    assert len(METERS) == 2
    for m in METERS:
        assert set(m["vars"]) == asked
        names = [v for k, v in m["vars"].items() if k.startswith("name_")]
        assert len(names) == 49 == len(set(names))


def test_the_default_names_give_the_ids_the_package_reads():
    names = METERS[0]["vars"]
    slug = {k: names[f"name_{k}"].lower().replace(" ", "_") for k in ("power", "power_l1", "power_l2", "power_l3", "energy_imported", "energy_exported", "online")}
    assert all(k == v for k, v in slug.items())


def test_each_meter_is_a_device_of_its_own():
    file = FILES["meter-gateway.yaml"]
    assert file["esphome"]["devices"] == [{"id": "meter_heat_pump", "name": "Heat pump", "relation": "via"},
                                          {"id": "meter_garage", "name": "Garage", "relation": "via"}]
    assert [m["vars"]["device"] for m in METERS] == ["meter_heat_pump", "meter_garage"]
    assert [m["vars"]["address"] for m in METERS] == [1, 2]
    assert len({m["vars"]["meter"] for m in METERS}) == 2


def test_a_gateway_gets_only_its_own_meters():
    inputs = copy.deepcopy(DEMO)
    inputs["gateways"].append({"name": "shed", "tx_pin": "GPIO4", "rx_pin": "GPIO5", "area": "Garden"})
    inputs["meters"][-1]["source"]["modbus"]["gateway"] = "shed"
    files = {n: yaml.load(t, Loader=Loader) for n, t in render_device_files(COMP, inputs)}
    assert [d["name"] for d in files["meter-gateway.yaml"]["esphome"]["devices"]] == ["Heat pump"]
    assert [d["name"] for d in files["shed.yaml"]["esphome"]["devices"]] == ["Garage"]
    assert files["shed.yaml"]["esphome"]["area"] == "Garden"
    assert files["shed.yaml"]["substitutions"]["friendly_name"] == "shed"


def test_a_meter_may_be_called_gateway():
    inputs = copy.deepcopy(DEMO)
    inputs["meters"][-1]["id"] = "gateway"
    (_, text), = render_device_files(COMP, inputs)
    assert len(yaml.load(text, Loader=Loader)["packages"]) == 3


@pytest.mark.parametrize("key, value", [("baud_rate", "9600"), ("parity", "NONE"), ("stop_bits", "1")])
def test_the_line_of_the_bus(key, value):
    assert str(FILES["meter-gateway.yaml"]["substitutions"][key]) == value
