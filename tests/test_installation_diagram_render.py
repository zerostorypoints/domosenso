"""SPEC-102: the installation diagram's package: the blocks' sensors, the description for the card, the checks."""
import copy
import json
import re
from pathlib import Path

import pytest
import yaml
from domosenso_render import RenderError, render_component
from test_energy_render import evaluate, native, sensors

COMPONENT = Path(__file__).resolve().parents[1] / "components/installation-diagram"
W, KW = {"unit_of_measurement": "W"}, {"unit_of_measurement": "kW"}


def one(entity, **more):
    return {"sum": [{"entity": entity, **more}]}


HOME = {
    "outage": {"entity": "binary_sensor.grid_there", "state": "off"},
    "blocks": [
        {"id": "grid", "kind": "grid", "at": [0, 1], "power": one("sensor.main")},
        {"id": "house", "kind": "junction", "at": [1, 1.5]},
        {"id": "string", "kind": "inverter", "at": [2, 0], "certainty": "estimated", "power": {"min": 0, "sum": [{"entity": "sensor.green_l1", "factor": 3}]}},
        {"id": "solar", "kind": "solar", "at": [3, 0], "certainty": "measured", "power": {"sum": [{"entity": "sensor.pv"}, {"block": "string"}]}},
        {"id": "hybrid", "kind": "inverter", "at": [3, 1], "backed_up": True, "readings": ["sensor.losses"]},
        {"id": "backed", "kind": "loads", "label": "On {in} an 'outage' 100 %", "items": ["boiler", "światło"], "backed_up": True, "at": [3, 2],
         "power": {"sum": [{"entity": "sensor.port"}, {"entity": "sensor.out", "factor": -1}]}},
    ],
    "lines": [
        {"from": "grid", "to": "house", "phases": {"l1": one("sensor.main_l1"), "l2": one("sensor.main_l2")}},
        {"from": "solar", "to": "hybrid", "power": one("sensor.pv"), "switch": "pv", "on_when": {"entity": "sensor.pv", "above": 50}},
        {"from": "solar", "to": "string", "power": {"sum": [{"block": "string"}]}, "switch": "pv", "on_when": {"block": "string", "above": 50}},
        {"from": "hybrid", "to": "house", "phases": {"l2": one("sensor.port", factor=-1)}, "via": [[2.5, 1.5]]},
    ],
}


def render(tmp_path, home=HOME):
    render_component(COMPONENT, copy.deepcopy(home), tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def found(tmp_path, home=HOME):
    return {k: s for k, (s, _) in sensors(render(tmp_path, home)).items()}


def test_a_block_with_a_power_is_a_sensor_in_watts(tmp_path):
    s = found(tmp_path)
    assert set(s) == {f"sensor.installation_{k}" for k in ("grid_power", "string_power", "solar_power", "backed_power", "diagram")}
    grid = s["sensor.installation_grid_power"]
    assert float(evaluate(grid["state"], {"sensor.main": ("-1.25", KW)})) == -1250
    assert float(evaluate(s["sensor.installation_backed_power"]["state"], {"sensor.port": ("208", W), "sensor.out": ("71", W)})) == 137
    assert (grid["unit_of_measurement"], grid["device_class"], grid["state_class"]) == ("W", "power", "measurement")


def test_a_lower_limit_and_a_missing_term(tmp_path):
    s = found(tmp_path)
    assert float(evaluate(s["sensor.installation_string_power"]["state"], {"sensor.green_l1": ("-4", W)})) == 0
    there = s["sensor.installation_solar_power"]["availability"]
    on = {"binary_sensor.grid_there": ("on", {}), "sensor.pv": ("0", W)}
    assert native(evaluate(there, {**on, "sensor.installation_string_power": ("0", W)})) is True
    assert native(evaluate(there, {**on, "sensor.installation_string_power": ("unavailable", {})})) is False


def test_in_an_outage_a_dead_block_counts_as_nothing(tmp_path):
    solar = found(tmp_path)["sensor.installation_solar_power"]
    for grid, there in (("off", True), ("on", False), ("unavailable", False)):
        states = {"binary_sensor.grid_there": (grid, {}), "sensor.pv": ("900", W), "sensor.installation_string_power": ("unavailable", {})}
        assert native(evaluate(solar["availability"], states)) is there
    assert float(evaluate(solar["state"], states)) == 900


@pytest.mark.parametrize("watts, wanted", [("2400", "estimated"), ("12", "measured")])
def test_an_estimate_stays_one_in_the_sum_it_counts_in(tmp_path, watts, wanted):
    s = found(tmp_path)
    states = {"sensor.installation_string_power": (watts, {**W, "certainty": "estimated"}), "sensor.pv": ("0", W)}
    assert evaluate(s["sensor.installation_solar_power"]["attributes"]["certainty"], states) == wanted
    assert evaluate(s["sensor.installation_string_power"]["attributes"]["certainty"], states) == "estimated"
    assert evaluate(s["sensor.installation_grid_power"]["attributes"]["certainty"], states) == "measured"
    assert evaluate(s["sensor.installation_backed_power"]["attributes"]["certainty"], states) == "calculated"


@pytest.mark.parametrize("grid, wanted", [("on", "on_grid"), ("off", "outage"), ("unavailable", "None"), ("unknown", "None")])
def test_an_outage_is_what_its_entity_says(tmp_path, grid, wanted):
    assert evaluate(found(tmp_path)["sensor.installation_diagram"]["state"], {"binary_sensor.grid_there": (grid, {})}).strip() == wanted


def test_the_card_gets_the_checked_description(tmp_path):
    pkg = render(tmp_path)
    text = sensors(pkg)["sensor.installation_diagram"][0]["attributes"]["diagram"]
    literal = re.fullmatch(r"\{\{ (\".*\") \| from_json \}\}", text)[1]
    assert not re.search(r"[{}%]", literal), "nothing in it may open a template"
    diagram = json.loads(json.loads(literal))
    assert diagram["lines"] == HOME["lines"]
    assert [b["id"] for b in diagram["blocks"] if b["powered"]] == ["grid", "string", "solar", "backed"]
    assert diagram["blocks"][5]["label"] == HOME["blocks"][5]["label"] and diagram["blocks"][5]["items"] == ["boiler", "światło"]
    assert all("power" not in b for b in diagram["blocks"])
    assert pkg["recorder"]["exclude"]["entities"] == ["sensor.installation_diagram"]


def changed(where, index, **values):
    home = copy.deepcopy(HOME)
    for k, v in values.items():
        if v is None:
            home[where][index].pop(k)
        else:
            home[where][index][k.rstrip("_")] = v
    return home


@pytest.mark.parametrize("home, says", [
    ({"blocks": []}, "must be a list"),
    (changed("blocks", 0, colour="red"), "not known"),
    (changed("lines", 0, wires="yes"), "wires must be true or false"),
    (changed("lines", 0, ct="l2"), "must be a phase of a line with wires"),
    (changed("lines", 0, wires=True, phases=None, power=one("sensor.grid")), "needs power or phases|wires needs phases"),
    (changed("blocks", 0, kind="windmill"), "must be grid or"),
    (changed("blocks", 0, id="Grid"), "small letters"),
    (changed("blocks", 1, id="grid"), "two blocks"),
    (changed("blocks", 1, at=[0, 1]), "place of another"),
    (changed("blocks", 1, at=[0.3, 1]), "quarter steps"),
    (changed("blocks", 1, certainty="measured"), "needs power"),
    (changed("blocks", 4, readings="sensor.losses"), "must be a list"),
    (changed("blocks", 0, power={"sum": [{"block": "solar"}]}), "listed above"),
    (changed("blocks", 0, power={"sum": [{"entity": "main"}]}), "entity id"),
    (changed("blocks", 0, power=one("sensor.main", factor="-1")), "must be a number"),
    (changed("blocks", 3, peak="5200"), "must be a number"),
    (changed("blocks", 3, peak=0), "above 0"),
    (changed("blocks", 0, peak=5200), "kind solar"),
    (changed("blocks", 3, peak=5200, power=None), "needs power"),
    (changed("blocks", 3, peak=5200, level="sensor.soc"), "level or peak"),
    (changed("lines", 0, to="garage"), "id of a block"),
    (changed("lines", 0, to="grid"), "to itself"),
    (changed("lines", 0, power=one("sensor.main")), "one of them"),
    (changed("lines", 0, phases={"l4": one("sensor.main")}), "not known"),
    (changed("lines", 1, on_when=None), "needs on_when"),
    (changed("lines", 1, on_when={"entity": "sensor.pv"}), "above or state"),
    (changed("lines", 1, on_when={"entity": "sensor.pv", "state": True}), "in quotes"),
    ({**HOME, "outage": {"state": "off"}}, "needs entity"),
])
def test_a_wrong_description_is_refused(tmp_path, home, says):
    with pytest.raises(RenderError, match=says):
        render(tmp_path, home)


def test_the_card_learns_a_blocks_peak(tmp_path):
    diagram = found(tmp_path, changed("blocks", 3, peak=5200))["sensor.installation_diagram"]["attributes"]["diagram"]
    assert '\\"peak\\": 5200' in diagram or '"peak": 5200' in diagram


def test_without_outage_its_state_is_unknown(tmp_path):
    home = {k: v for k, v in HOME.items() if k != "outage"}
    assert evaluate(found(tmp_path, home)["sensor.installation_diagram"]["state"], {}) == "None"


def placed(at=(2.5, 0), **line):
    """The home with its solar panels at the right and one changeover contact above the inverters."""
    home = copy.deepcopy(HOME)
    for b in home["blocks"]:
        b["at"] = {"string": [1, 1.25], "solar": [4, 0], "hybrid": [2.5, 1]}.get(b["id"], b["at"])
    home["lines"][2].update(line)
    return {**home, "switches": {"pv": {"at": list(at)}}}


TODAY = {"at": [0, 0], "used": "sensor.used", "zones": {"entity": "sensor.zones", "names": [{"zone": "dear", "name": "Day {{"}, {"zone": "cheap", "name": "Night"}]}}


def test_a_switch_with_a_place_and_the_day_reach_the_card(tmp_path):
    text = found(tmp_path, {**placed(), "today": TODAY})["sensor.installation_diagram"]["attributes"]["diagram"]
    diagram = json.loads(json.loads(re.fullmatch(r"\{\{ (\".*\") \| from_json \}\}", text)[1]))
    assert (diagram["switches"], diagram["today"]) == ({"pv": {"at": [2.5, 0]}}, TODAY)


@pytest.mark.parametrize("home, says", [
    (placed(at=(4, 0)), "place of a block"),
    (placed(at=(2.5, 0.5)), "a row or more above"),
    (placed(at=(3, 0)), "two of its lines lead left"),
    (placed(via=[[1, 0]]), "no via or phases"),
    ({**HOME, "switches": {"pump": {"at": [2.5, 0]}}}, "two lines or more"),
    ({**HOME, "today": {"at": [0, 0]}}, "today needs used"),
    ({**HOME, "today": {"used": "sensor.used"}}, "today needs at"),
    ({**HOME, "today": {**TODAY, "zones": {"entity": "sensor.zones"}}}, "zones needs entity and names"),
    ({**HOME, "today": {**TODAY, "zones": {"entity": "sensor.zones", "names": [{"zone": "dear"}]}}}, "each needs zone and name"),
    ({**HOME, "today": {**TODAY, "used": "used"}}, "must be an entity id"),
    ({**HOME, "today": {**TODAY, "at": HOME["blocks"][0]["at"]}}, "stands over the block"),
    ({**HOME, "today": {**TODAY, "zones": {"entity": "sensor.zones", "names": [{"zone": z, "name": z} for z in "abc"]}}}, "room for two zones"),
])
def test_a_place_that_does_not_fit_is_refused(tmp_path, home, says):
    with pytest.raises(RenderError, match=says):
        render(tmp_path, home)
