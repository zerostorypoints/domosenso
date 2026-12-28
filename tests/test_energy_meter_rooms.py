"""SPEC-113: meters that several devices share, and what each room draws and uses."""
import copy
from pathlib import Path

import pytest
import yaml
from domosenso_render import RenderError, render_component
from test_energy_meter_render import COMPONENT, GRID, KW, KWH, PLUG, W, change
from test_energy_render import evaluate, live, native, sensors

STRIP = {"id": "strip", "label": "Strip", "role": "shared", "phases": 1, "area": "living", "source": {"entities": {"power": "sensor.s", "energy": "sensor.s_kwh"}}}
OPEN = change(STRIP, "area")                                                      # a meter over several rooms
INNER = change(STRIP, "source.entities", {"power": "sensor.i"}, id="inner", label="Inner", behind="strip")


def d(id, area=None, power=None, behind=None, energy=None):
    meter = {k: v for k, v in (("power", power), ("energy", energy)) if v}
    return {"id": id, "kind": "other", **({"area": area} if area else {}), **({"behind": behind} if behind else {}), **({"meter": meter} if meter else {})}


def package(tmp_path, meters=(), devices=(), rooms=()):
    render_component(COMPONENT, copy.deepcopy({"meters": list(meters)}), tmp_path, ["en"], home={"rooms": list(rooms), "devices": copy.deepcopy(list(devices))})
    file = tmp_path / "package.yaml"
    return yaml.safe_load(file.read_text()) if file.exists() else {"template": []}


def areas_of(pkg, kind="power"):
    return {e.removeprefix("sensor.energy_meter_area_").removesuffix(f"_{kind}"): e for e in sensors(pkg) if e.startswith("sensor.energy_meter_area_") and e.endswith(f"_{kind}")}


def watts_of(values, unit=W):
    return {e: ("unavailable", {}) if v is None else (str(v), unit) for e, v in values.items()}


def now(pkg, states):
    """{area: (what the room draws, whether that is all of it)}"""
    world = live(pkg, states)
    return {a: (native(world[e][0]), world[e][1]["complete"]) for a, e in areas_of(pkg).items()}


def refused(tmp_path, meters=(), devices=()):
    with pytest.raises(RenderError) as error:
        package(tmp_path, meters, devices)
    return str(error.value)


TV, FAN = d("tv", "living", "sensor.tv", "strip"), d("fan", "bath", "sensor.f", "strip")
LOST = "unavailable"


@pytest.mark.parametrize("meters, devices, watts, want", [
    pytest.param([], [d("tv", "living", "sensor.tv")], {"sensor.tv": 80}, {"living": (80, True)}, id="a plug"),
    pytest.param([], [d("tv", "living", "sensor.tv"), d("amp", "living", "sensor.a")], {"sensor.tv": 80, "sensor.a": None}, {"living": (80, False)}, id="one of two plugs is silent"),
    pytest.param([STRIP], [d("tv", "living", None, "strip")], {"sensor.s": 90}, {"living": (90, True)}, id="a strip"),
    pytest.param([STRIP], [], {"sensor.s": 90}, {"living": (90, True)}, id="a strip with nothing named behind it"),
    pytest.param([STRIP], [TV], {"sensor.s": 90, "sensor.tv": 80}, {"living": (90, True)}, id="nested is counted once"),
    pytest.param([STRIP], [TV], {"sensor.s": None, "sensor.tv": 80}, {"living": (80, False)}, id="the strip is silent"),
    pytest.param([STRIP], [TV], {"sensor.s": 90, "sensor.tv": None}, {"living": (90, True)}, id="the plug behind it is silent"),
    pytest.param([STRIP], [TV], {"sensor.s": None, "sensor.tv": None}, {"living": (LOST, False)}, id="all silent"),
    pytest.param([STRIP], [FAN], {"sensor.s": 90, "sensor.f": 30}, {"living": (60, True), "bath": (30, True)}, id="another room's device"),
    pytest.param([STRIP], [FAN], {"sensor.s": 90, "sensor.f": None}, {"living": (LOST, False), "bath": (LOST, False)}, id="another room's device is silent"),
    pytest.param([STRIP], [FAN, TV], {"sensor.s": 90, "sensor.f": None, "sensor.tv": 50}, {"living": (50, False), "bath": (LOST, False)}, id="then the ones behind stand in"),
    pytest.param([STRIP], [FAN], {"sensor.s": 20, "sensor.f": 30}, {"living": (0, True), "bath": (30, True)}, id="never below 0"),
    pytest.param([OPEN], [FAN], {"sensor.s": 90, "sensor.f": 30}, {"bath": (30, True)}, id="a meter over several rooms"),
    pytest.param([OPEN], [FAN, TV], {"sensor.s": 90, "sensor.f": None, "sensor.tv": 50}, {"bath": (LOST, False), "living": (50, True)}, id="over several rooms, one silent"),
    pytest.param([STRIP, INNER], [d("tv", "living", "sensor.tv", "inner")], {"sensor.s": 90, "sensor.i": 85, "sensor.tv": 80}, {"living": (90, True)}, id="a strip behind a strip"),
    pytest.param([INNER, STRIP], [d("tv", "living", "sensor.tv", "inner")], {"sensor.s": None, "sensor.i": 85, "sensor.tv": 80}, {"living": (85, False)}, id="its outer one is silent, in any order"),
    pytest.param([STRIP, INNER], [d("fan", "bath", "sensor.f", "inner")], {"sensor.s": 90, "sensor.i": None, "sensor.f": 30}, {"living": (60, True), "bath": (30, True)}, id="taken off through a silent one"),
    pytest.param([STRIP], [d("lamp", None, "sensor.l", "strip")], {"sensor.s": 90, "sensor.l": 5}, {"living": (90, True)}, id="a device without a room is its meter's"),
    pytest.param([], [d("lamp", None, "sensor.l")], {"sensor.l": 5}, {}, id="a device without a room and a meter around it"),
    pytest.param([], [d("cooker", "living")], {}, {}, id="nothing measured"),
    pytest.param([], [d("ac", "living", energy="sensor.k")], {}, {}, id="only a counter"),
])
def test_the_sum_of_a_room(tmp_path, meters, devices, watts, want):
    assert now(package(tmp_path, meters, devices), watts_of(watts)) == want


def test_a_plug_in_kilowatts_and_one_in_another_unit(tmp_path):
    pkg = package(tmp_path, [], [d("tv", "living", "sensor.tv")])
    assert now(pkg, {"sensor.tv": ("0.08", KW)}) == {"living": (80, True)}
    assert now(pkg, {"sensor.tv": ("80", {"unit_of_measurement": "VA"})}) == {"living": (LOST, False)}


def test_a_room_says_what_it_is(tmp_path):
    devices = [TV, d("cooker", "living"), d("lamp", "living", None, "strip"), d("ac", "living", energy="sensor.k")]
    pkg = package(tmp_path, [STRIP], devices, [{"id": "salon", "name": "Living room", "area": "living"}])
    s, _ = sensors(pkg)["sensor.energy_meter_area_living_power"]
    assert (s["name"], s["unique_id"], s["device_class"], s["state_class"], s["unit_of_measurement"]) == ("Living room power", "energy_meter_area_living_power", "power", "measurement", "W")
    _, about = live(pkg, watts_of({"sensor.s": 1, "sensor.tv": 1}))["sensor.energy_meter_area_living_power"]
    assert {k: about[k] for k in ("component", "area", "unmeasured")} == {"component": "energy-meter", "area": "living", "unmeasured": ["cooker"]}


@pytest.mark.parametrize("name", ['Kid\'s "room": 1', "{{ 1 }}", "yes"])
def test_a_rooms_name_is_a_text(tmp_path, name):
    pkg = package(tmp_path, [], [d("tv", "living", "sensor.tv")], [{"id": "living", "name": name, "area": "living"}])
    assert sensors(pkg)["sensor.energy_meter_area_living_power"][0]["name"] == ("living power" if "{" in name else f"{name} power")


def test_a_shared_meter_says_what_is_around_it_also_when_silent(tmp_path):
    pkg = package(tmp_path, [STRIP, INNER], [TV])
    by = {b["default_entity_id"]: b for block in pkg["template"] for b in block.get("binary_sensor", [])}
    say = lambda id: {k: native(evaluate(v, {})) if isinstance(v, str) else v for k, v in by[f"binary_sensor.energy_meter_{id}_online"]["attributes"].items()}
    assert "availability" not in by["binary_sensor.energy_meter_strip_online"]
    assert say("strip") == {"component": "energy-meter", "id": "strip", "role": "shared", "label": "Strip", "area": "living", "behind": None,
                            "power": "sensor.energy_meter_strip_power", "energy": "sensor.energy_meter_strip_energy", "sources": ["sensor.s", "sensor.s_kwh"]}
    assert say("inner") == {"component": "energy-meter", "id": "inner", "role": "shared", "label": "Inner", "area": "living", "behind": "strip",
                            "power": "sensor.energy_meter_inner_power", "energy": None, "sources": ["sensor.i"]}


def test_a_home_without_rooms_renders_as_before(tmp_path):
    before = (Path(__file__).parent / "fixtures/energy_meter_without_rooms.yaml").read_text()
    for home in (None, {"rooms": [], "devices": [d("cooker", "living")]}):
        render_component(COMPONENT, {"meters": copy.deepcopy([GRID, PLUG])}, tmp_path, ["en"], home=home)
        assert (tmp_path / "package.yaml").read_text() == before


def test_meters_of_the_home_and_of_one_device_are_in_no_room(tmp_path):
    assert areas_of(package(tmp_path, [GRID, PLUG], [d("tv", "living", "sensor.tv")])) == {"living": "sensor.energy_meter_area_living_power"}


HEATING = change(PLUG, "source.entities.energy", "sensor.h_kwh", id="heating")


def test_a_device_may_name_the_meter_of_the_role_device(tmp_path):
    for power, energy in (("sensor.p", "sensor.h_kwh"), ("sensor.energy_meter_heating_power", "sensor.energy_meter_heating_energy")):
        assert list(areas_of(package(tmp_path, [HEATING], [d("floor", "bath", power, energy=energy)]))) == ["bath"]


@pytest.mark.parametrize("meters, devices, text", [
    ([STRIP, change(INNER, behind="gone")], [], "meters[1].behind gone is not a meter with the role shared"),
    ([STRIP], [d("tv", "living", behind="gone")], "devices of the home inputs: tv.behind gone is not a meter with the role shared"),
    ([HEATING], [d("tv", "living", behind="heating")], "tv.behind heating is not a meter with the role shared"),
    ([change(STRIP, behind="strip")], [], "strip is behind itself"),
    ([change(STRIP, behind="inner"), INNER], [], "is behind itself"),
    ([change(GRID, area="living")], [], "meters[0].area is only for the role shared"),
    ([STRIP, change(PLUG, behind="strip")], [], "meters[1].behind is only for the role shared"),
    ([change(STRIP, area="Living room")], [], "meters[0].area must be an area id"),
    ([], [d("tv", "living", "sensor.x"), d("amp", "living", "sensor.x")], "sensor.x is the meter of the device tv and of the device amp"),
    ([], [d("tv", "living", energy="sensor.x"), d("amp", "bath", energy="sensor.x")], "enter it as a meter with the role shared"),
    ([STRIP], [d("tv", "living", energy="sensor.s_kwh", behind="strip")], "sensor.s_kwh is the meter of the meter strip and of the device tv"),
    ([STRIP], [d("tv", "living", energy="sensor.energy_meter_strip_energy", behind="strip")], "sensor.s_kwh is the meter of the meter strip and of the device tv"),
    ([HEATING], [d("a", "living", energy="sensor.h_kwh"), d("b", "bath", energy="sensor.energy_meter_heating_energy")], "of the device a and of the device b"),
    ([STRIP, change(STRIP, "source.entities", {"power": "sensor.s"}, id="other", label="Other")], [], "sensor.s is the meter of the meter strip and of the meter other"),
    ([change(PLUG, id="area_living")], [d("tv", "living", "sensor.tv")], "id area_living"),
])
def test_refusals(tmp_path, meters, devices, text):
    assert text in refused(tmp_path, meters, devices)


# ---- A description that does not fit the wiring

def mismatch(pkg, id="strip"):
    return next((block for block in pkg["template"] for b in block.get("binary_sensor", []) if b["default_entity_id"] == f"binary_sensor.energy_meter_{id}_mismatch"), None)


@pytest.mark.parametrize("inner, outer, wrong", [(90, 80, False), (1100, 1000, True), (1040, 1000, False), (1100, None, False), (None, 1000, False)])
def test_what_is_behind_a_meter_cannot_draw_more_than_it(tmp_path, inner, outer, wrong):
    pkg = package(tmp_path, [STRIP], [TV])
    states = live(pkg, watts_of({"sensor.s": outer, "sensor.tv": inner}))
    over, hourly = mismatch(pkg)["triggers"]
    assert evaluate(over["value_template"], states) == str(wrong)
    assert (over["trigger"], over["for"], hourly["trigger"]) == ("template", {"minutes": 2}, "time_pattern")


def test_the_warning_stays_for_a_day_and_is_renewed_while_it_is_true(tmp_path):
    block = mismatch(package(tmp_path, [STRIP], [TV]))
    (sensor,), (condition,) = block["binary_sensor"], block["conditions"]
    assert (sensor["device_class"], sensor["state"], sensor["auto_off"]) == ("problem", "{{ true }}", {"hours": 24})
    warned = "binary_sensor.energy_meter_strip_mismatch"
    wrong, right = ({"sensor.energy_meter_strip_power": ("1000", W), "sensor.tv": (w, W)} for w in ("1100", "900"))
    ask = lambda states, id: evaluate(condition["value_template"], states, trigger={"id": id}) == "True"
    assert ask(wrong, "over")
    assert ask({**wrong, warned: ("on", {})}, "hourly")
    assert not ask({**wrong, warned: ("off", {})}, "hourly") and not ask({**right, warned: ("on", {})}, "hourly")


def test_only_a_meter_with_something_measured_behind_it_can_be_wrong(tmp_path):
    assert mismatch(package(tmp_path, [STRIP], [d("tv", "living", None, "strip")])) is None
    pkg = package(tmp_path, [STRIP, INNER], [])
    assert mismatch(pkg) and mismatch(pkg, "inner") is None
