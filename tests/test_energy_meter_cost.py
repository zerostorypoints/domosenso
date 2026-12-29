"""SPEC-115, stage 2: which supply a device hangs on, and what it, a shared meter and a room cost."""
import copy
from datetime import timedelta

import pytest
import yaml
from domosenso_render import RenderError, render_component
from test_energy_meter_render import COMPONENT, GRID, KWH, W, change
from test_energy_meter_rooms import INNER, STRIP, d
from test_energy_render import NOW, evaluate, live, native, sensors

PLN = {"unit_of_measurement": "PLN/kWh"}
DAY, NIGHT, SUNNY = 1.19, 0.59, 0.36
ISLE = {"id": "isle", "name": "Isle", "fed_by": [{"from": "solar", "power": {"sum": [{"entity": "sensor.s"}]}}]}
MAIN = {**ISLE, "id": "main", "name": "Main"}


def on(supply, thing):
    return {**thing, "supply": supply}


def package(tmp_path, meters=(), devices=(), supplies=(MAIN, ISLE), currency="PLN", price="sensor.price"):
    energy = {**({"price": price} if price else {}), **({"supplies": list(supplies)} if supplies else {})}
    inputs = {"meters": list(meters), **({"cost": {"currency": currency}} if currency else {})}
    render_component(COMPONENT, copy.deepcopy(inputs), tmp_path, ["en"], home={"rooms": [], "energy": energy, "devices": copy.deepcopy(list(devices))})
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def supply_of(pkg, id):
    return native(evaluate(sensors(pkg)[f"sensor.energy_meter_{id}_cost"][0]["attributes"]["supply"], {}))


TV = d("tv", "living", "sensor.tv", energy="sensor.tv_kwh")
BEHIND = d("tv", "living", "sensor.tv", "strip", energy="sensor.tv_kwh")


def test_behind_a_shared_meter_it_has_that_meters_supply(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP), INNER], [d("tv", "living", "sensor.tv", "inner", energy="sensor.tv_kwh")])
    assert supply_of(pkg, "strip") == supply_of(pkg, "device_tv") == "isle"
    assert supply_of(package(tmp_path, [on("isle", STRIP)], [on("isle", BEHIND)]), "device_tv") == "isle"


def test_with_one_supply_nothing_is_entered(tmp_path):
    assert supply_of(package(tmp_path, [], [TV], supplies=[ISLE]), "device_tv") == "isle"
    assert supply_of(package(tmp_path, [], [TV], supplies=None), "device_tv") == "home"


def test_with_several_and_none_named_there_is_no_cost(tmp_path):
    pkg = package(tmp_path, [STRIP], [BEHIND, d("fan", "bath", "sensor.f", energy="sensor.f_kwh")])
    assert not [e for e in sensors(pkg) if "cost" in e]


@pytest.mark.parametrize("meters, devices, text", [
    ([on("isle", STRIP)], [on("main", BEHIND)], "tv hangs on main, but the meter strip it is behind on isle"),
    ([on("isle", STRIP), on("main", INNER)], [], "inner hangs on main, but the meter strip it is behind on isle"),
    ([], [on("absent", TV)], "tv.supply absent is not in energy.supplies; use main, isle"),
    ([on("absent", STRIP)], [], "strip.supply absent is not in energy.supplies"),
    ([on("isle", GRID)], [], "supply is only for the role shared"),
])
def test_what_does_not_fit_is_refused(tmp_path, meters, devices, text):
    with pytest.raises(RenderError, match=text):
        package(tmp_path, meters, devices)


@pytest.mark.parametrize("more", [{"currency": None}, {"price": None, "supplies": None}])
def test_no_currency_or_no_price_no_cost(tmp_path, more):
    text = str(package(tmp_path, [STRIP], [BEHIND], **{"supplies": None, **more}))
    assert "cost" not in text and "supply" not in text


def test_the_currency_is_three_letters(tmp_path):
    with pytest.raises(RenderError, match="cost.currency"):
        package(tmp_path, [], [TV], currency="zł")


def test_the_grids_meter_has_no_cost(tmp_path):
    assert [e for e in sensors(package(tmp_path, [GRID], [TV], supplies=None)) if "cost" in e and "grid" in e] == []


# --- one device or shared meter -------------------------------------------------------------------------------------------------------------------------

OWN = "sensor.energy_meter_device_tv_cost"


def says(value, unit):
    return ("unavailable", {}) if value is None else (str(value), unit)


def world(kwh, watts=None, price=DAY, supply="home"):
    return {"sensor.energy_meter_device_tv_energy": says(kwh, KWH), "sensor.energy_meter_device_tv_power": says(watts, W), f"sensor.energy_supply_{supply}_price": says(price, PLN)}


def step(pkg, states, before=None, now=NOW, own=OWN):
    s, block = sensors(pkg)[own]
    seen = {**states, own: (before["state"], before["attributes"])} if before else states
    if not all(evaluate(c["value_template"], seen, now=now) == "True" for c in block["conditions"]):
        return before
    name = next(iter(block["variables"]))
    value = native(evaluate(block["variables"][name], seen, now=now))
    return {"state": evaluate(s["state"], seen, now=now, **{name: value}),
            "attributes": {k: native(evaluate(v, seen, now=now, **{name: value})) if isinstance(v, str) else v for k, v in s["attributes"].items()}}


class Meter:
    """A cost counter and its clock."""
    def __init__(self, pkg):
        self.pkg, self.now, self.said = pkg, NOW, None

    def go(self, minutes, *a, every=1, **kw):
        for _ in range(int(minutes / every)):
            self.now += timedelta(minutes=every)
            self.said = step(self.pkg, world(*a, **kw), self.said, self.now)
        return self

    @property
    def cost(self):
        return float(self.said["state"])

    def __getitem__(self, key):
        return self.said["attributes"][key]


@pytest.fixture
def tv(tmp_path):
    return Meter(package(tmp_path, [], [TV], supplies=None))


@pytest.fixture
def plain(tmp_path):
    return Meter(package(tmp_path, [], [d("tv", "living", energy="sensor.tv_kwh")], supplies=None))


def test_the_first_pass_begins_at_nothing(tv):
    assert tv.go(1, 1234.5, 1000).cost == 0


def test_a_step_costs_its_kwh_at_the_price(tv):
    assert tv.go(1, 10, 1000).go(60, 10, 1000).go(1, 11, 1000).cost == pytest.approx(1.19)
    assert tv["complete"] is True


def test_a_tariff_change_between_two_steps_is_averaged_by_power(tv):
    tv.go(1, 10, 1000).go(10, 10, 1000).go(10, 10, 2000, NIGHT)
    assert tv.go(1, 10.5, 0, NIGHT).cost == pytest.approx(0.395)


def test_without_a_power_by_time(plain):
    plain.go(1, 10).go(30, 10).go(10, 10, None, NIGHT)
    assert plain.go(1, 11, None, NIGHT).cost == pytest.approx((30 * DAY + 11 * NIGHT) / 41, abs=0.001)


def test_a_price_that_comes_back_within_an_hour_prices_what_waited(tv):
    tv.go(1, 10, 0).go(1, 10.1, 1000, None).go(1, 10.2, 1000, None)
    assert tv.cost == 0 and tv["complete"] is True
    assert tv.go(50, 10.2, 0, None).go(1, 10.2, 0).cost == pytest.approx(0.2 * DAY)
    assert tv["unpriced"] == 0


def test_after_an_hour_the_kwh_have_no_cost_and_it_says_so(tv):
    tv.go(1, 10, 0).go(1, 10.5, 1000, None).go(61, 10.5, 0, None)
    assert (tv.cost, tv["unpriced"], tv["complete"]) == (0, 0.5, False)
    assert tv.go(1, 11.5, 1000).cost == pytest.approx(DAY)
    assert tv["complete"] is False
    assert tv.go(1, 111.5, 1000)["complete"] is True                                    # less than a hundredth of all: no longer worth a mark


def test_off_for_three_hours_and_the_step_after_it_is_counted_once(tv):
    tv.go(1, 10, 1000).go(5, 10, 1000)
    assert tv.go(180, 13, 1000, NIGHT, every=180).cost == pytest.approx(3 * DAY)          # by what is known of the time before
    assert tv.go(3, 13, 1000, NIGHT).cost == pytest.approx(3 * DAY)


def test_a_fall_of_the_energy_costs_nothing(tv):
    assert tv.go(1, 10, 1000).go(1, 11, 1000).go(1, 0, 1000).cost == pytest.approx(DAY)
    assert tv.go(1, 0.5, 1000).cost == pytest.approx(1.5 * DAY)


def test_the_units_a_person_chose_change_nothing(tv):
    def states(kwh, unit, factor):
        return {**world(None), "sensor.energy_meter_device_tv_energy": (str(kwh * factor), {"unit_of_measurement": unit}), "sensor.energy_meter_device_tv_power": ("1", {"unit_of_measurement": "kW"})}
    said = None
    for i, (kwh, unit, factor) in enumerate([(10, "kWh", 1), (10, "Wh", 1000), (10.5, "Wh", 1000), (11, "MWh", 0.001), (11, "BTU", 3412)]):
        said = step(tv.pkg, states(kwh, unit, factor), said, NOW + timedelta(minutes=i))
    assert float(said["state"]) == pytest.approx(DAY) and said["attributes"]["memory"]["energy"] == pytest.approx(11)
    assert said["attributes"]["memory"]["w"] == pytest.approx(1000 / 60)


def test_a_price_below_nothing_gives_money_back(tv):
    assert tv.go(1, 10, 1000).go(1, 12, 1000).go(1, 13, 1000, -0.5).cost == pytest.approx(2 * DAY - 0.5, abs=0.02)


def test_at_rest_nothing_is_written(tv):
    tv.go(1, 10, 1000).go(5, 10.1, 1000).go(1, 10.1, 0)
    said = copy.deepcopy(tv.said)
    assert tv.go(10, 10.1, 0).said == said
    assert tv.go(1, 10.1, 0, NIGHT).said == said


def test_a_silent_source_keeps_what_was_counted(tv):
    tv.go(1, 10, 1000).go(1, 11, 1000).go(5, None, None)
    assert tv.cost == pytest.approx(DAY)
    assert tv.go(1, 11.5, 1000).cost == pytest.approx(1.5 * DAY)


def test_an_incomplete_energy_makes_an_incomplete_cost(tv):
    tv.go(1, 10, 1000)
    states = world(10, 1000)
    states["sensor.energy_meter_device_tv_energy"] = ("10", {**KWH, "complete": False})
    assert step(tv.pkg, states, tv.said, tv.now)["attributes"]["complete"] is False


def test_no_pass_before_it_is_restored(tv):
    tv.go(1, 10, 1000)
    tv.said = {"state": "unavailable", "attributes": {}}
    assert tv.go(1, 11, 1000).said["state"] == "unavailable"


def test_what_a_cost_says(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [BEHIND])
    for own, title in ((OWN, "tv cost"), ("sensor.energy_meter_strip_cost", "Strip cost")):
        s, block = sensors(pkg)[own]
        assert (s["name"], s["device_class"], s["state_class"], s["unit_of_measurement"]) == (title, "monetary", "total", "PLN")
        assert s["unique_id"] == own.removeprefix("sensor.") and block["triggers"] == [{"trigger": "time_pattern", "seconds": 5}]
    said = step(pkg, world(1, 0, supply="isle"))["attributes"]
    assert {k: said[k] for k in ("component", "id", "area", "behind", "supply")} == {"component": "energy-meter", "id": "tv", "area": "living", "behind": "strip", "supply": "isle"}


def test_the_rate(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [BEHIND])
    states = live(pkg, {"sensor.tv": ("1.8", {"unit_of_measurement": "kW"}), "sensor.s": ("2000", W), "sensor.energy_supply_isle_price": says(DAY, PLN)})
    assert states["sensor.energy_meter_device_tv_cost_rate"][0] == "2.142" and states["sensor.energy_meter_strip_cost_rate"][0] == "2.38"
    s, _ = sensors(pkg)["sensor.energy_meter_device_tv_cost_rate"]
    assert "state_class" not in s and s["unit_of_measurement"] == "PLN/h"
    kilo = {**live(pkg, {"sensor.tv": ("1800", W)}), "sensor.energy_meter_device_tv_power": ("1.8", {"unit_of_measurement": "kW"}), "sensor.energy_supply_isle_price": says(DAY, PLN)}
    assert evaluate(sensors(pkg)["sensor.energy_meter_device_tv_cost_rate"][0]["state"], kilo) == "2.142"
    assert live(pkg, {"sensor.tv": ("1", W)})["sensor.energy_meter_device_tv_cost_rate"][0] == "unavailable"
    assert live(pkg, {"sensor.energy_supply_isle_price": says(DAY, PLN)})["sensor.energy_meter_device_tv_cost_rate"][0] == "unavailable"
    assert {"sensor.energy_meter_device_tv_cost_rate", "sensor.energy_meter_area_living_cost_rate"} <= set(pkg["recorder"]["exclude"]["entities"])


def test_only_a_power_has_only_a_rate(tmp_path):
    pkg = package(tmp_path, [], [d("tv", "living", "sensor.tv")], supplies=None)
    assert sorted(e for e in sensors(pkg) if "cost" in e) == ["sensor.energy_meter_area_living_cost_rate", "sensor.energy_meter_device_tv_cost_rate"]


# --- a room ---------------------------------------------------------------------------------------------------------------------------------------------

FAN = d("fan", "bath", "sensor.f", "strip", energy="sensor.f_kwh")
LAMP = d("lamp", "living", "sensor.l", energy="sensor.l_kwh")
LOST = ("unavailable", False)
PRICES = {"sensor.energy_supply_main_price": says(DAY, PLN), "sensor.energy_supply_isle_price": says(SUNNY, PLN)}


def rate(pkg, watts, area="living", prices=PRICES):
    states = live(pkg, {**{e: says(v, W) for e, v in watts.items()}, **prices})
    state, attributes = states[f"sensor.energy_meter_area_{area}_cost_rate"]
    return native(state), attributes["complete"]


def test_a_room_on_two_supplies(tmp_path):
    pkg = package(tmp_path, [], [on("main", TV), on("isle", LAMP)])
    assert rate(pkg, {"sensor.tv": 1000, "sensor.l": 500}) == (1.37, True)
    assert rate(pkg, {"sensor.tv": 1000, "sensor.l": None}) == (1.19, False)
    assert rate(pkg, {"sensor.tv": 1000, "sensor.l": 500}, prices={"sensor.energy_supply_main_price": says(DAY, PLN)}) == (1.19, False)
    assert rate(pkg, {"sensor.tv": 1000, "sensor.l": 500}, prices={}) == LOST


def test_a_member_without_a_supply_makes_the_room_incomplete(tmp_path):
    assert rate(package(tmp_path, [], [on("main", TV), LAMP]), {"sensor.tv": 1000, "sensor.l": 500}) == (1.19, False)


def test_a_device_of_another_room_behind_the_meter_is_taken_off(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [FAN])
    assert rate(pkg, {"sensor.s": 2000, "sensor.f": 500}) == (0.54, True) and rate(pkg, {"sensor.s": 2000, "sensor.f": 500}, "bath") == (0.18, True)
    assert rate(pkg, {"sensor.s": 2000, "sensor.f": None}) == LOST


def test_a_silent_shared_meter_is_stood_in_for(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [BEHIND])
    assert rate(pkg, {"sensor.s": 2000, "sensor.tv": 500}) == (0.72, True)                 # once, not with the device behind it again
    assert rate(pkg, {"sensor.s": None, "sensor.tv": 500}) == (0.18, False)


def spent(pkg, passes, area="living"):
    own, before = f"sensor.energy_meter_area_{area}_cost", None
    for values in passes:
        before = step(pkg, {f"sensor.energy_meter_{k}_cost": says(v, {"unit_of_measurement": "PLN", "complete": True}) for k, v in values.items()}, before, own=own)
    return float(before["state"]), before["attributes"]["complete"]


def test_the_cost_of_a_room_is_that_of_its_meters(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [BEHIND, on("main", LAMP), FAN])
    first = {"strip": 5, "device_tv": 2, "device_lamp": 1, "device_fan": 3}
    assert spent(pkg, [first, {"strip": 7, "device_tv": 3, "device_lamp": 1.5, "device_fan": 3.5}]) == (2, True)
    assert spent(pkg, [first, {"strip": 7, "device_tv": 3, "device_lamp": 1.5, "device_fan": 3.5}], "bath") == (0.5, True)
    s, block = sensors(pkg)["sensor.energy_meter_area_living_cost"]
    assert (s["device_class"], s["state_class"], s["unit_of_measurement"], s["name"]) == ("monetary", "total", "PLN", "living cost")
    assert block["triggers"][-1] == {"trigger": "time_pattern", "seconds": 10}             # once a minute, after its members


def test_a_room_follows_its_only_device_when_the_price_is_below_nothing(tmp_path):
    pkg = package(tmp_path, [], [on("main", TV)])
    assert spent(pkg, [{"device_tv": v} for v in (0, 3, 2.5, 2, 1, 3, 5)]) == (5, True)
    assert spent(pkg, [{"device_tv": v} for v in (3, 2.5, 1)]) == (-2, True)
    assert rate(pkg, {"sensor.tv": 1000}, prices={"sensor.energy_supply_main_price": says(-0.5, PLN)}) == (-0.5, True)


def test_a_rooms_cost_begins_with_the_first_of_its_device(tmp_path):
    assert spent(package(tmp_path, [], [on("main", TV)]), [{"device_tv": 0}, {"device_tv": 0.05}]) == (0.05, True)


def test_a_device_that_begins_anew_takes_nothing_from_its_room(tmp_path):
    assert spent(package(tmp_path, [], [on("main", TV)]), [{"device_tv": v} for v in (3, 5, 0, 1)]) == (3, True)


def test_a_counted_member_without_a_supply_makes_the_cost_incomplete(tmp_path):
    pkg = package(tmp_path, [], [on("main", TV), LAMP])
    assert spent(pkg, [{"device_tv": 1}, {"device_tv": 2}]) == (1, False)
    assert "sensor.energy_meter_area_living_cost" not in sensors(package(tmp_path, [], [TV, LAMP]))


def test_a_silent_member_makes_the_cost_incomplete(tmp_path):
    pkg = package(tmp_path, [], [on("main", TV), on("main", LAMP)])
    assert spent(pkg, [{"device_tv": 1, "device_lamp": 1}, {"device_tv": 2, "device_lamp": None}]) == (1, False)


def test_what_a_battery_takes_costs_nothing_of_its_own(tmp_path):
    store = on("main", {**TV, "id": "store", "kind": "battery", "meter": {"power": "sensor.in", "energy": "sensor.in_kwh"}})
    assert [e for e in sensors(package(tmp_path, [], [TV, store], supplies=[MAIN])) if "store" in e and "cost" in e] == []
