"""SPEC-117: meters that several devices share, and what each room draws and uses."""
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
    pkg = package(tmp_path, [STRIP], devices, [{"id": "lounge", "name": "Living room", "area": "living"}])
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
    ([STRIP, change(INNER, behind="absent")], [], "meters[1].behind absent is not a meter with the role shared"),
    ([STRIP], [d("tv", "living", behind="absent")], "devices of the home inputs: tv.behind absent is not a meter with the role shared"),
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
    wrong, right = ({"sensor.energy_meter_strip_power": ("1000", W), "sensor.energy_meter_device_tv_power": (w, W)} for w in ("1100", "900"))
    ask = lambda states, id: evaluate(condition["value_template"], states, trigger={"id": id}) == "True"
    assert ask(wrong, "over")
    assert ask({**wrong, warned: ("on", {})}, "hourly")
    assert not ask({**wrong, warned: ("off", {})}, "hourly") and not ask({**right, warned: ("on", {})}, "hourly")


def test_only_a_meter_with_something_measured_behind_it_can_be_wrong(tmp_path):
    assert mismatch(package(tmp_path, [STRIP], [d("tv", "living", None, "strip")])) is None
    pkg = package(tmp_path, [STRIP, INNER], [])
    assert mismatch(pkg) and mismatch(pkg, "inner") is None


# ---- What a room has used: a counter of its own

def reading(s=None, unit=KWH, **more):
    """One pass: the strip's counter and those of the devices behind it, None while silent."""
    values = {"sensor.energy_meter_strip_energy": s, **{f"sensor.energy_meter_device_{k}_energy": v for k, v in more.items()}}
    return {e: ("unavailable", {}) if v is None else (str(v), unit) for e, v in values.items()}


def step(pkg, states, before=None, area="living", own=None, **more):
    """What the sensor says after a pass, as Home Assistant keeps it: {"state", "attributes"}. own: its entity id, else that of the area."""
    own = own or f"sensor.energy_meter_area_{area}_energy"
    s, block = sensors(pkg)[own]
    world = {**states, own: (before["state"], before["attributes"])} if before else states
    if not all(evaluate(c["value_template"], world) == "True" for c in block["conditions"]):
        return before
    now = native(evaluate(block["variables"]["count"], world, **more))
    return {"state": evaluate(s["state"], world, count=now),
            "attributes": {k: native(evaluate(v, world, count=now)) if isinstance(v, str) else v for k, v in s["attributes"].items()}}


def count(pkg, passes, before=None, area="living", own=None):
    out = []
    for states in passes:
        before = step(pkg, states, before, area, own)
        out.append(float(before["state"]))
    return out


K = lambda id, area, behind="strip": d(id, area, energy=f"sensor.{id}_kwh", behind=behind)


@pytest.fixture
def strip(tmp_path):
    return package(tmp_path, [STRIP], [K("tv", "living")])


@pytest.fixture
def across(tmp_path):
    return package(tmp_path, [STRIP], [K("fan", "bath")])


def test_a_new_meter_brings_none_of_its_past(strip):
    assert count(strip, [reading(12345), reading(12345.4)]) == [0, 0.4]


def test_a_reset_adds_nothing(strip):
    assert count(strip, [reading(50), reading(51), reading(0), reading(0.2)]) == [0, 1, 1, 1.2]


def test_a_moment_of_zero_is_no_jump(strip):
    assert count(strip, [reading(50), reading(51), reading(0), reading(51.1), reading(51.3)]) == [0, 1, 1, 1.1, 1.3]


def test_silence_is_made_up_for(strip):
    assert count(strip, [reading(50), reading(None), reading(52)]) == [0, 0, 2]


def test_the_plug_behind_does_not_stand_in(strip):
    assert count(strip, [reading(50, tv=5), reading(None, tv=6), reading(52, tv=6)]) == [0, 0, 2]


def test_a_device_of_another_room_is_taken_off(across):
    passes = [reading(50, fan=5), reading(51, fan=5.4)]
    assert (count(across, passes), count(across, passes, area="bath")) == ([0, 0.6], [0, 0.4])


def test_what_it_reports_late_makes_the_room_wait(across):
    assert count(across, [reading(50, fan=5), reading(51, fan=None), reading(51.2, fan=6), reading(52, fan=6), reading(52.5, fan=6)]) == [0, 1, 1, 1, 1.5]


def test_a_corrected_description_keeps_the_sum(tmp_path):
    behind, beside = package(tmp_path, [STRIP], [K("tv", "living")]), package(tmp_path, [STRIP], [K("tv", "living", None)])
    seen, before = [], None
    for pkg, states in ((behind, reading(50, tv=5)), (behind, reading(53, tv=6)), (beside, reading(53, tv=6)), (beside, reading(54, tv=6.5)), (behind, reading(54, tv=6.5)), (behind, reading(55, tv=7))):
        before = step(pkg, states, before)
        seen.append(float(before["state"]))
    assert seen == [0, 3, 3, 4.5, 4.5, 5.5]


def test_the_outer_meter_without_a_counter_leaves_it_to_those_behind(tmp_path):
    bare = change(STRIP, "source.entities.energy")
    pkg = package(tmp_path, [bare], [K("tv", "living"), K("fan", "bath")])
    passes = [reading(tv=5, fan=1), reading(tv=6, fan=3)]
    assert (count(pkg, passes), count(pkg, passes, area="bath")) == ([0, 1], [0, 2])


def test_watt_hours_and_a_unit_that_is_none(strip):
    assert count(strip, [reading(50000, {"unit_of_measurement": "Wh"}), reading(50400, {"unit_of_measurement": "Wh"})]) == [0, 0.4]
    assert count(strip, [reading(50), reading(90, W), reading(51)]) == [0, 0, 1]


def test_the_counter_stands_and_says_so_while_a_meter_is_silent(strip):
    first = step(strip, reading(50))
    silent = step(strip, reading(None), first)
    assert (float(silent["state"]), silent["attributes"]["complete"], first["attributes"]["complete"]) == (0, False, True)
    assert float(step(strip, reading(None))["state"]) == 0                       # never unavailable: it would lose its memory


def test_a_restart_goes_on_from_the_memory(strip):
    kept = step(strip, reading(51), step(strip, reading(50)))
    # Home Assistant restores the state as a text and the attributes as JSON
    again = yaml.safe_load(yaml.safe_dump(kept))
    assert float(step(strip, reading(None), again)["state"]) == 1 and float(step(strip, reading(51.5), again)["state"]) == 1.5


def test_the_first_pass_has_nothing_behind_it(strip):
    assert step(strip, reading(50), {"state": "unknown", "attributes": {}})["state"] in ("0", "0.0")


def test_the_counter_is_one_of_energy(tmp_path):
    pkg = package(tmp_path, [], [d("ac", "den", energy="sensor.ac_kwh"), d("cooker", "den")])
    s, block = sensors(pkg)["sensor.energy_meter_area_den_energy"]
    assert (s["device_class"], s["state_class"], s["unit_of_measurement"], s["name"], "availability" in s) == ("energy", "total_increasing", "kWh", "den energy", False)
    assert block["triggers"] == [{"trigger": "homeassistant", "event": "start"}, {"trigger": "state", "entity_id": ["sensor.energy_meter_device_ac_energy"]}]
    assert areas_of(pkg) == {} and areas_of(pkg, "energy") == {"den": "sensor.energy_meter_area_den_energy"}
    assert step(pkg, {}, area="den")["attributes"]["unmeasured"] == ["cooker"]


def test_a_pass_before_the_memory_is_back_counts_nothing(strip):
    """After a reload Home Assistant shows the sensor as unavailable until it is restored: a pass then would begin at 0."""
    lost = {"state": "unavailable", "attributes": {"restored": True}}
    assert step(strip, reading(51), lost) is lost


def test_small_steps_are_not_rounded_away(strip):
    wh = {"unit_of_measurement": "Wh"}
    assert count(strip, [reading(50000 + n * 0.4, wh) for n in range(11)])[-1] == 0.004


def test_a_debt_of_a_device_that_is_gone_is_forgotten(tmp_path):
    across, alone = package(tmp_path, [STRIP], [K("fan", "bath")]), package(tmp_path, [STRIP], [])
    before = None
    for pkg, states in ((across, reading(50, fan=5)), (across, reading(50, fan=9)), (alone, reading(50)), (alone, reading(51))):
        before = step(pkg, states, before)
    assert float(before["state"]) == 1


WH = {"unit_of_measurement": "Wh"}


def test_steps_of_any_size_go_on_counting(strip):
    assert count(strip, [reading(12.345678), reading(12.355638), reading(12.365678), reading(13.345678)]) == [0, 0.01, 0.02, 1]
    assert count(strip, [reading(50000, WH), reading(50001.04, WH), reading(50002.04, WH)]) == [0, 0.001, 0.002]


def test_a_moment_of_zero_after_a_real_reset_is_no_jump(strip, across):
    fall = [1000, 0, 200, 0, 200, 0, 200.1]
    assert count(strip, [reading(v) for v in fall]) == [0, 0, 200, 200, 200, 200, 200.1]
    # The same of what is taken off: the room does not wait for a use that never was.
    assert count(across, [reading(50, fan=v) for v in fall] + [reading(260, fan=200.1)])[-1] == 9.9


def test_a_counter_that_begins_each_day_anew(strip):
    assert count(strip, [reading(v) for v in (5, 6, 0, 2, 4, 0, 3, 0, 1)]) == [0, 1, 1, 3, 5, 5, 8, 8, 9]


def test_readings_that_tremble_do_not_add_up(strip):
    assert count(strip, [reading(v) for v in (51, 50.9, 50.95, 50.9, 50.95, 50.9, 50.95)])[-1] == 0.05


def test_a_first_reading_of_zero_does_not_bring_the_meters_past(strip):
    assert count(strip, [reading(0), reading(12345), reading(12345.4)]) == [0, 0, 0.4]


def test_the_unit_chosen_for_the_room_in_home_assistant_changes_nothing(strip):
    before = step(strip, reading(51), step(strip, reading(50)))
    shown = {"state": "1000", "attributes": {**before["attributes"], "unit_of_measurement": "Wh"}}
    assert float(step(strip, reading(51.1), shown)["state"]) == 1.1


def test_a_debt_ends_with_the_description_that_made_it(tmp_path):
    wrong = package(tmp_path, [STRIP], [K("fan", "bath"), K("heater", "bath")])
    right = package(tmp_path, [STRIP], [K("fan", "bath"), K("heater", "bath", None)])
    before = None
    for pkg, states in ((wrong, reading(50, fan=5, heater=1)), (wrong, reading(51, fan=5, heater=101)), (right, reading(51, fan=5, heater=101)), (right, reading(71, fan=5, heater=101))):
        before = step(pkg, states, before)
    assert float(before["state"]) == 20


def test_a_counter_in_megawatt_hours(strip):
    mwh = {"unit_of_measurement": "MWh"}
    assert count(strip, [reading(1.5, mwh), reading(1.501, mwh)]) == [0, 1]


def test_the_memory_stays_small(strip):
    last = None
    for v in range(60, 10, -1):
        last = step(strip, reading(v), last)
    assert len(str(last["attributes"]["memory"])) < 200


def test_a_room_reads_the_virtual_meters(tmp_path):
    pkg = package(tmp_path, [STRIP], [d("tv", "living", "sensor.tv", "strip", "sensor.tv_kwh"), K("lamp", "living", None)])
    _, block = sensors(pkg)["sensor.energy_meter_area_living_energy"]
    assert block["triggers"][1]["entity_id"] == ["sensor.energy_meter_strip_energy", "sensor.energy_meter_device_lamp_energy"]
    assert "sensor.energy_meter_device_tv_power" in sensors(pkg)["sensor.energy_meter_area_living_power"][0]["state"] and "'sensor.tv'" not in sensors(pkg)["sensor.energy_meter_area_living_power"][0]["state"]


def test_a_silent_shared_meter_makes_the_room_incomplete(strip):
    own, seen, before = "sensor.energy_meter_strip_energy", [], None
    for value, complete in ((1, True), (2, True), (2, False), (3, True)):
        before = step(strip, {own: (str(value), {**KWH, "complete": complete})}, before)
        seen.append((float(before["state"]), before["attributes"]["complete"]))
    assert seen == [(0, True), (1, True), (1, False), (2, True)]


def test_the_room_hears_that_a_meter_went_silent(strip):
    """Its number stays then, and only an attribute changes: a trigger with `to` would not fire."""
    assert all("to" not in t for t in sensors(strip)["sensor.energy_meter_area_living_energy"][1]["triggers"])


def test_the_room_goes_on_when_its_sources_change_their_names(tmp_path):
    pkg = package(tmp_path, [], [K("tv", "living", None)])
    before = {"state": "3.2", "attributes": {"memory": {"raw": 3.2, "top": 3.2, "last": {"sensor.tv_kwh": [50, []]}}}}
    assert count(pkg, [reading(tv=0.4), reading(tv=0.9)], before) == [3.2, 3.7]
    assert step(pkg, reading(tv=0.4), before)["attributes"]["since"] is None
