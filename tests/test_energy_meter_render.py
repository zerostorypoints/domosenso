"""SPEC-103: the meters' package: the same entities for every meter, their signs and units, and the refusals."""
import copy
from pathlib import Path

import pytest
import yaml
from domosenso_render import RenderError, render_component
from test_energy_render import evaluate, native, sensors

COMPONENT = Path(__file__).resolve().parents[1] / "components/energy-meter"
W, KW, KWH, WH = ({"unit_of_measurement": u} for u in ("W", "kW", "kWh", "Wh"))
PHASES = ["sensor.a", "sensor.b", "sensor.c"]
GRID = {"id": "grid", "label": "Main", "role": "grid", "phases": 3,
        "source": {"entities": {"phase_power": PHASES, "energy": "sensor.in", "energy_returned": "sensor.out"}}}
PLUG = {"id": "plug", "label": "Plug", "role": "device", "phases": 1, "source": {"entities": {"power": "sensor.p"}}}
GATEWAY = {"name": "meters", "tx_pin": "GPIO17", "rx_pin": "GPIO16"}
MODBUS = {"id": "main", "label": "Main meter", "role": "grid", "phases": 3,
          "source": {"modbus": {"gateway": "meters", "model": "sdm630", "address": 1}}}
ALL = {"power": "sensor.x", "phase_power": PHASES, "energy": "sensor.in", "energy_returned": "sensor.out", "online": "binary_sensor.x"}


def change(meter, path=None, value=None, **more):
    """A copy of a meter with a value at a dotted path (None removes it), or with other top fields."""
    new = {**copy.deepcopy(meter), **more}
    if path:
        *way, last = path.split(".")
        at = new
        for k in way:
            at = at[k]
        at.pop(last, None)
        if value is not None:
            at[last] = value
    return new


def package(tmp_path, *meters, gateways=()):
    render_component(COMPONENT, copy.deepcopy({"meters": list(meters), "gateways": list(gateways)}), tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def world(pkg, states):
    """{entity id without its domain: state} for the sensors; `online` as on or off."""
    out = {}
    for eid, (s, _) in sensors(pkg).items():
        ok = evaluate(s["availability"], states) == "True"
        out[eid.split(".")[1].removeprefix("energy_meter_")] = native(evaluate(s["state"], states)) if ok else "unavailable"
    for block in pkg["template"]:
        for b in block.get("binary_sensor", []):
            out[b["default_entity_id"].split(".")[1].removeprefix("energy_meter_")] = evaluate(b["state"], states) == "True"
    return out


def grid(a="0", b="0", c="0", bought="1", sold="1"):
    return {"sensor.a": (a, W), "sensor.b": (b, W), "sensor.c": (c, W), "sensor.in": (bought, KWH), "sensor.out": (sold, KWH)}


def refused(tmp_path, *meters, gateways=()):
    with pytest.raises(RenderError) as error:
        package(tmp_path, *meters, gateways=gateways)
    return str(error.value)


def test_the_entities_of_a_meter(tmp_path):
    assert set(world(package(tmp_path, GRID, PLUG), {})) == {
        "grid_power", "grid_power_l1", "grid_power_l2", "grid_power_l3", "grid_energy", "grid_energy_returned", "grid_online",
        "plug_power", "plug_online"}


def test_no_meters_no_package(tmp_path):
    render_component(COMPONENT, {}, tmp_path, ["en"])
    assert not (tmp_path / "package.yaml").exists()


def test_the_total_is_the_sum_of_the_phases(tmp_path):
    states = {**grid(b="-200", c="50"), "sensor.a": ("1", KW)}
    now = world(package(tmp_path, GRID), states)
    assert (now["grid_power"], now["grid_power_l1"], now["grid_power_l2"]) == (850, 1000, -200)


def test_a_total_of_its_own_is_used(tmp_path):
    now = world(package(tmp_path, change(GRID, "source.entities.power", "sensor.t")), {**grid("1", "1", "1"), "sensor.t": ("7", W)})
    assert now["grid_power"] == 7


@pytest.mark.parametrize("lost", ["unavailable", "unknown"])
def test_a_missing_phase_makes_the_total_unavailable(tmp_path, lost):
    now = world(package(tmp_path, GRID), grid("100", lost, "100"))
    assert (now["grid_power"], now["grid_power_l1"], now["grid_power_l2"], now["grid_online"]) == ("unavailable", 100, "unavailable", False)


def test_units_are_converted_and_another_unit_is_not_guessed(tmp_path):
    pkg = package(tmp_path, change(PLUG, "source.entities.energy", "sensor.e"))
    assert world(pkg, {"sensor.p": ("1.5", KW), "sensor.e": ("2500", WH)}) == {"plug_power": 1500, "plug_energy": 2.5, "plug_online": True}
    wrong = world(pkg, {"sensor.p": ("1.5", {"unit_of_measurement": "VA"}), "sensor.e": ("2500", {})})
    assert wrong == {"plug_power": "unavailable", "plug_energy": "unavailable", "plug_online": False}


def test_a_lost_counter_is_unavailable_not_zero(tmp_path):
    now = world(package(tmp_path, GRID), grid(bought="unavailable", sold="12.345"))
    assert (now["grid_energy"], now["grid_energy_returned"]) == ("unavailable", 12.345)


def test_invert_turns_power_and_exchanges_the_energies(tmp_path):
    now = world(package(tmp_path, change(GRID, "source.invert", True)), grid("100", "0", "-30", "5", "8"))
    assert [now[f"grid_{k}"] for k in ("power", "power_l1", "power_l3", "energy", "energy_returned")] == [-70, -100, 30, 8, 5]
    assert str(now["grid_power_l2"]) == "0.0"       # no -0.0
    plug = change(PLUG, "source", {"invert": True, "entities": {"power": "sensor.p", "energy": "sensor.e"}})
    assert set(world(package(tmp_path, plug), {})) == {"plug_power", "plug_energy_returned", "plug_online"}


def test_online_follows_its_entity_else_the_power(tmp_path):
    assert world(package(tmp_path, PLUG), {"sensor.p": ("0", W)})["plug_online"] is True
    assert world(package(tmp_path, PLUG), {"sensor.p": ("unknown", W)})["plug_online"] is False
    pkg = package(tmp_path, change(PLUG, "source.entities.online", "binary_sensor.p"))
    for state, power in (("on", 9), ("off", "unavailable"), ("unavailable", "unavailable")):
        now = world(pkg, {"sensor.p": ("9", W), "binary_sensor.p": (state, {})})
        assert (now["plug_online"], now["plug_power"]) == (state == "on", power)    # a silent meter's last value is not shown


def test_attributes_and_classes(tmp_path):
    s = {k: v for k, (v, _) in sensors(package(tmp_path, GRID)).items()}
    power, energy = s["sensor.energy_meter_grid_power"], s["sensor.energy_meter_grid_energy"]
    assert {k: native(v) for k, v in power["attributes"].items()} == {"component": "energy-meter", "id": "grid", "role": "grid", "phases": 3}
    assert (power["unit_of_measurement"], power["device_class"], power["state_class"]) == ("W", "power", "measurement")
    assert (energy["unit_of_measurement"], energy["device_class"], energy["state_class"]) == ("kWh", "energy", "total_increasing")
    assert power["unique_id"] == "energy_meter_grid_power" and power["name"] == "Main power"


def test_attributes_keep_their_type(tmp_path):
    pkg = package(tmp_path, change(PLUG, id="on"))
    attributes = sensors(pkg)["sensor.energy_meter_on_power"][0]["attributes"]
    assert (attributes["id"], attributes["phases"]) == ("on", 1)
    assert all(e["attributes"]["id"] == "on" for block in pkg["template"] for e in [*block.get("sensor", []), *block.get("binary_sensor", [])])


def test_one_phase_with_a_total_may_name_it_twice(tmp_path):
    same = change(PLUG, "source.entities.phase_power", ["sensor.p"])
    assert world(package(tmp_path, same), {"sensor.p": ("5", W)})["plug_power"] == 5


def test_nothing_is_estimated_or_switched(tmp_path):
    pkg = package(tmp_path, GRID, PLUG)
    assert set(pkg) == {"template"}
    assert {k for block in pkg["template"] for k in block} == {"sensor", "binary_sensor"}


@pytest.mark.parametrize("meters, text", [
    ([PLUG, PLUG], "meters[1].id plug is there twice"),
    ([change(PLUG, id="Floor heating")], "meters[0].id"),
    ([change(PLUG, id="1_2")], "meters[0].id"),
    ([change(PLUG, id="a_")], "meters[0].id"),
    ([change(PLUG, "label")], "meters[0] needs label"),
    ([change(PLUG, label="{{ x }}")], "meters[0].label"),
    ([change(PLUG, role="house")], "meters[0].role must be grid or source or device"),
    ([change(PLUG, phases=2)], "meters[0].phases must be 1 or 3"),
    ([change(PLUG, source={})], "meters[0].source needs entities or modbus"),
    ([change(PLUG, "source.entities", {"energy": "sensor.e"})], "meters[0].source.entities needs power or phase_power"),
    ([change(GRID, "source.entities.phase_power", ["sensor.a", "sensor.b"])], "phase_power must list 3"),
    ([change(PLUG, "source.entities.power", "plug")], "source.entities.power must be a sensor's entity id"),
    ([change(PLUG, "source.entities.online", "sensor.p")], "source.entities.online must be a binary_sensor's entity id"),
    ([change(PLUG, "source.entities.enegry", "sensor.e")], "source.entities.enegry is not known"),
    ([change(GRID, "source.entities.phase_power", ["sensor.a", "sensor.b", "sensor.a"])], "source.entities names sensor.a twice"),
    ([change(GRID, "source.entities.energy_returned", "sensor.in")], "source.entities names sensor.in twice"),
    ([change(GRID, "source.entities.power", "sensor.a")], "source.entities names sensor.a twice"),
    ([change(PLUG, colour="red")], "meters[0].colour is not known"),
    ([change(PLUG, "source.invert", "yes")], "source.invert must be true or false"),
])
def test_refusals(tmp_path, meters, text):
    assert text in refused(tmp_path, *meters)


# Modbus: the entities of a gateway

def test_a_modbus_meter_reads_the_gateways_default_ids(tmp_path):
    pkg = package(tmp_path, MODBUS, gateways=[GATEWAY])
    states = {**{f"sensor.main_meter_power{s}": (v, W) for s, v in (("", "60"), ("_l1", "10"), ("_l2", "20"), ("_l3", "30"))},
              "sensor.main_meter_energy_imported": ("5", KWH), "sensor.main_meter_energy_exported": ("6", KWH),
              "binary_sensor.main_meter_online": ("on", {})}
    assert world(pkg, states) == {"main_power": 60, "main_power_l1": 10, "main_power_l2": 20, "main_power_l3": 30,
                                  "main_energy": 5, "main_energy_returned": 6, "main_online": True}
    assert sensors(pkg)["sensor.energy_meter_main_power"][0]["attributes"]["model"] == "sdm630"


def test_an_sdm120_is_a_meter_of_one_phase(tmp_path):
    one = change(MODBUS, "source.modbus.model", "sdm120", phases=1)
    pkg = package(tmp_path, one, gateways=[GATEWAY])
    assert set(world(pkg, {})) == {"main_power", "main_energy", "main_energy_returned", "main_online"}
    assert "power_l1" not in str(pkg)            # it has no such reading
    assert "phases must be 1 for sdm120" in refused(tmp_path, change(one, phases=3), gateways=[GATEWAY])


def test_entities_beside_modbus_replaces_only_what_it_names(tmp_path):
    text = yaml.safe_dump(package(tmp_path, change(MODBUS, "source.entities", {"energy": "sensor.bought"}), gateways=[GATEWAY]))
    assert "sensor.bought" in text and "sensor.main_meter_energy_imported" not in text and "sensor.main_meter_energy_exported" in text


def at(address, **more):
    return change(MODBUS, "source.modbus.address", address, id=f"m{address}", label=f"Meter {address}", **more)


@pytest.mark.parametrize("meters, gateways, text", [
    ([MODBUS], [], "source.modbus.gateway meters is not in gateways"),
    ([change(MODBUS, "source.modbus.model", "xyz")], [GATEWAY], "source.modbus.model xyz is not known; use sdm630"),
    ([at(0)], [GATEWAY], "source.modbus.address must be a whole number from 1 to 247"),
    ([at(248)], [GATEWAY], "source.modbus.address must be a whole number from 1 to 247"),
    ([MODBUS, change(at(2), "source.modbus.address", 1)], [GATEWAY], "address 1 is on the gateway meters twice"),
    ([change(MODBUS, phases=1)], [GATEWAY], "phases must be 3 for sdm630"),
    ([change(MODBUS, label="Zähler")], [GATEWAY], "name them under source.entities"),
    ([change(MODBUS, "source.entities", ALL, label="Main/meter")], [GATEWAY], "meters[0].label must have no /"),
    ([MODBUS, change(at(2), label="main-meter")], [GATEWAY], "gives the same entity ids as another"),
    ([MODBUS], [GATEWAY, GATEWAY], "gateways[1].name meters is there twice"),
    ([MODBUS], [{**GATEWAY, "name": "My meters"}], "gateways[0].name"),
    ([MODBUS], [{**GATEWAY, "rx_pin": "GPIO17"}], "tx_pin and rx_pin must differ"),
    ([MODBUS], [{**GATEWAY, "baud_rate": 9601}], "gateways[0].baud_rate"),
    ([MODBUS], [{**GATEWAY, "parity": "even"}], "gateways[0].parity must be NONE or EVEN or ODD"),
])
def test_modbus_refusals(tmp_path, meters, gateways, text):
    assert text in refused(tmp_path, *meters, gateways=gateways)


def test_an_address_may_repeat_on_another_gateway(tmp_path):
    other = change(at(2), "source.modbus", {"gateway": "shed", "model": "sdm630", "address": 1})
    assert "m2_power" in world(package(tmp_path, MODBUS, other, gateways=[GATEWAY, {**GATEWAY, "name": "shed"}]), {})


def test_a_label_home_assistant_would_spell_its_own_way_needs_its_ids(tmp_path):
    pkg = package(tmp_path, change(MODBUS, "source.entities", ALL, label="Zähler"), gateways=[GATEWAY])
    assert "sensor.x" in yaml.safe_dump(pkg)


def test_a_bus_is_not_overfilled(tmp_path):
    slow = {**GATEWAY, "baud_rate": 2400, "parity": "EVEN"}
    assert package(tmp_path, *map(at, range(1, 7)), gateways=[slow])
    text = refused(tmp_path, *map(at, range(1, 8)), gateways=[slow])
    assert "gateway meters" in text and "m1, m2, m3, m4, m5, m6, m7" in text
    assert package(tmp_path, *map(at, range(1, 8)), gateways=[GATEWAY])
