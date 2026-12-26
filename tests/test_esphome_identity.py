"""tools/esphome_identity.py: which entities a new ESPHome build adds or loses, before it is flashed."""
import copy
import subprocess
import sys
from pathlib import Path

import yaml
from esphome_identity import identities

TOOL = Path(__file__).resolve().parents[1] / "tools/esphome_identity.py"


def entity(name, **more):
    return {"name": name, "disabled_by_default": False, **more}


BUILD = {
    "esphome": {"name": "gate", "devices": [{"id": "a", "name": "Main"}, {"id": "b", "name": "Shed"}]},
    "wifi": {"networks": [{"ssid": "home", "password": "s3cret"}]},
    "sensor": [entity("Power", platform="modbus_controller", device_id="a"), entity("Power", platform="modbus_controller", device_id="b"),
               entity("Wi-Fi", platform="wifi_signal"), entity("Hidden", internal=True)],
    "text_sensor": [{"platform": "wifi_info", "ip_address": entity("IP")}],
}


def run(tmp_path, new):
    paths = []
    for name, config in (("old", BUILD), ("new", new)):
        paths.append(tmp_path / f"{name}.yaml")
        paths[-1].write_text(yaml.safe_dump(config) + "\nextra: !lambda |-\n  return 1;\n")
    done = subprocess.run([sys.executable, TOOL, *paths], capture_output=True, text=True)
    assert "s3cret" not in done.stdout + done.stderr
    return done.returncode, done.stdout.splitlines()


def test_what_counts_as_an_identity():
    assert identities(BUILD) == {("device", "a", "Main"), ("device", "b", "Shed"), ("sensor", "a", "Power"), ("sensor", "b", "Power"),
                                 ("sensor", "", "Wi-Fi"), ("text_sensor", "", "IP")}


def test_equal_builds(tmp_path):
    new = copy.deepcopy(BUILD)
    new["sensor"].reverse()
    assert run(tmp_path, new) == (0, ["ok"])


def test_a_changed_device_id_shows_every_entity_of_it(tmp_path):
    new = yaml.safe_load(yaml.safe_dump(BUILD).replace("id: a", "id: c"))
    code, lines = run(tmp_path, new)
    assert code == 1 and lines[-1] == "FAIL 4 differences"
    assert {"gone sensor a Power", "new sensor c Power", "gone device a Main", "new device c Main"} == set(lines[:-1])


def test_a_changed_name(tmp_path):
    new = copy.deepcopy(BUILD)
    new["sensor"][2]["name"] = "Signal"
    assert run(tmp_path, new) == (1, ["gone sensor - Wi-Fi", "new sensor - Signal", "FAIL 2 differences"])


def test_a_file_without_entities_is_not_ok(tmp_path):
    code, lines = run(tmp_path, {"esphome": {"name": "gate"}})
    assert code == 1 and lines[-1].startswith("FAIL")
    empty = tmp_path / "empty.yaml"
    empty.write_text("INFO ESPHome\n")
    done = subprocess.run([sys.executable, TOOL, empty, empty], capture_output=True, text=True)
    assert done.returncode == 1 and "no entities" in done.stdout


def meters(one, two, **more):
    """Two meters whose readings have the same name, at these Modbus addresses."""
    def reading(controller, device):
        return entity("Power", platform="modbus_controller", modbus_controller_id=controller, device_id=device,
                      address=52, unit_of_measurement="W", state_class="measurement", **more)
    return {"esphome": BUILD["esphome"], "wifi": BUILD["wifi"], "modbus_controller": [{"id": "x", "address": one}, {"id": "y", "address": two}],
            "sensor": [reading("x", "a"), reading("y", "b")]}


def compare(tmp_path, old, new):
    paths = [tmp_path / "old.yaml", tmp_path / "new.yaml"]
    for path, config in zip(paths, (old, new)):
        path.write_text(yaml.safe_dump(config))
    done = subprocess.run([sys.executable, TOOL, *paths], capture_output=True, text=True)
    assert "s3cret" not in done.stdout + done.stderr
    return done.returncode, done.stdout.splitlines()


def test_two_meters_that_change_places(tmp_path):
    assert compare(tmp_path, meters(1, 2), meters(2, 1)) == (1, [
        "changed sensor a Power: meter 1 -> 2", "changed sensor b Power: meter 2 -> 1", "FAIL 2 differences"])


def test_other_names_inside_the_firmware_are_no_difference(tmp_path):
    new = yaml.safe_load(yaml.safe_dump(meters(1, 2)).replace("id: x", "id: modbus_a").replace("id: y", "id: modbus_b"))
    assert compare(tmp_path, meters(1, 2), new) == (0, ["ok"])


def test_a_reading_that_means_something_else(tmp_path):
    new = meters(1, 2)
    new["sensor"][0].update(address=12, unit_of_measurement="kW")
    del new["sensor"][1]["state_class"]
    assert compare(tmp_path, meters(1, 2), new) == (1, [
        "changed sensor a Power: address 52 -> 12", "changed sensor a Power: unit_of_measurement W -> kW",
        "changed sensor b Power: state_class measurement -> none", "FAIL 3 differences"])


def test_the_boards_name(tmp_path):
    new = meters(1, 2)
    new["esphome"] = {**new["esphome"], "name": "shed"}
    assert compare(tmp_path, meters(1, 2), new) == (1, ["changed board: name gate -> shed", "FAIL 1 differences"])
