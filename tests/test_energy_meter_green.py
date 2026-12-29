"""SPEC-115, stage 3: how much of what a device, a shared meter and a room used came from the sun."""
import copy
from datetime import timedelta

import pytest
import yaml
from domosenso_render import RenderError, render_component
from test_energy_meter_cost import BEHIND, FAN, ISLE, LAMP, MAIN, TV, Meter, on, says, step
from test_energy_meter_render import COMPONENT, GRID, KWH, W
from test_energy_meter_rooms import STRIP, d
from test_energy_render import NOW, live, native, sensors

PERCENT = {"unit_of_measurement": "%"}
OWN = "sensor.energy_meter_device_tv_energy_green"


def package(tmp_path, meters=(), devices=(), supplies=(MAIN, ISLE), green=True, currency=None, price="sensor.price"):
    energy = {**({"price": price} if price else {}), **({"supplies": list(supplies)} if supplies else {})}
    inputs = {"meters": list(meters), **({"green": green} if green is not None else {}), **({"cost": {"currency": currency}} if currency else {})}
    render_component(COMPONENT, copy.deepcopy(inputs), tmp_path, ["en"], home={"rooms": [], "energy": energy, "devices": copy.deepcopy(list(devices))})
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def world(kwh, watts=None, share=70, supply="home"):
    return {"sensor.energy_meter_device_tv_energy": says(kwh, KWH), "sensor.energy_meter_device_tv_power": says(watts, W), f"sensor.energy_supply_{supply}_green": says(share, PERCENT)}


class Green(Meter):
    def go(self, minutes, *a, every=1, **kw):
        for _ in range(int(minutes / every)):
            self.now += timedelta(minutes=every)
            self.said = step(self.pkg, world(*a, **kw), self.said, self.now, own=OWN)
        return self

    kwh = Meter.cost


@pytest.fixture
def tv(tmp_path):
    return Green(package(tmp_path, [], [TV], supplies=None))


def test_a_step_is_green_by_the_share(tv):
    assert tv.go(1, 10, 1000).kwh == 0
    assert tv.go(60, 10, 1000).go(1, 11, 1000).kwh == pytest.approx(0.7)
    assert tv["complete"] is True


def test_the_sun_that_comes_between_two_steps_is_averaged_by_power(tv):
    tv.go(1, 10, 1000, 0).go(10, 10, 1000, 0).go(10, 10, 2000, 100)
    assert tv.go(1, 10.5, 0, 100).kwh == pytest.approx(0.333, abs=0.001)


def test_without_a_power_by_time(tmp_path):
    plain = Green(package(tmp_path, [], [d("tv", "living", energy="sensor.tv_kwh")], supplies=None))
    plain.go(1, 10, None, 0).go(30, 10, None, 0).go(10, 10, None, 100)
    assert plain.go(1, 11, None, 100).kwh == pytest.approx(11 / 41, abs=0.001)


def test_never_more_green_than_energy(tv):
    tv.go(1, 0, 1000, 100)
    for i in range(1, 60):
        tv.go(1, i / 10, 1000, 100)
    assert tv.kwh == pytest.approx(5.9) and tv.kwh <= 5.9


def test_night_is_a_share_and_not_unknown(tv):
    assert tv.go(1, 10, 1000, 0).go(1, 11, 1000, 0).kwh == 0
    assert (tv["unknown"], tv["complete"]) == (0, True)


def test_after_an_hour_without_a_share_the_kwh_are_unknown(tv):
    tv.go(1, 10, 0).go(1, 10.5, 1000, None).go(61, 10.5, 0, None)
    assert (tv.kwh, tv["unknown"], tv["complete"]) == (0, 0.5, False)
    assert tv.go(1, 11.5, 1000).kwh == pytest.approx(0.7)


def test_after_a_restart_it_goes_on(tv):
    tv.go(1, 10, 1000).go(1, 11, 1000)
    kept = tv.said
    tv.said = {"state": "unavailable", "attributes": {}}
    assert tv.go(1, 11, 1000).said["state"] == "unavailable"
    tv.said = kept
    assert tv.go(180, 13, 1000, every=180).kwh == pytest.approx(2.1)


def test_at_rest_nothing_is_written(tv):
    tv.go(1, 10, 1000).go(1, 11, 1000).go(1, 11, 0)
    said = copy.deepcopy(tv.said)
    assert tv.go(10, 11, 0, 20).said == said


def test_what_it_says(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [BEHIND])
    for own, title in ((OWN, "tv energy green"), ("sensor.energy_meter_strip_energy_green", "Strip energy green")):
        s, block = sensors(pkg)[own]
        assert (s["name"], s["device_class"], s["state_class"], s["unit_of_measurement"]) == (title, "energy", "total_increasing", "kWh")
        assert s["unique_id"] == own.removeprefix("sensor.") and block["triggers"] == [{"trigger": "time_pattern", "seconds": 5}]
    said = step(pkg, world(1, 0, supply="isle"), own=OWN)["attributes"]
    assert {k: said[k] for k in ("component", "id", "area", "behind", "supply")} == {"component": "energy-meter", "id": "tv", "area": "living", "behind": "strip", "supply": "isle"}
    assert "unpriced" not in said


def test_green_power_now(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [BEHIND])
    states = live(pkg, {"sensor.tv": ("1.8", {"unit_of_measurement": "kW"}), "sensor.s": ("2000", W), "sensor.energy_supply_isle_green": says(70, PERCENT)})
    assert float(states["sensor.energy_meter_device_tv_power_green"][0]) == 1260 and float(states["sensor.energy_meter_strip_power_green"][0]) == 1400
    s, _ = sensors(pkg)["sensor.energy_meter_device_tv_power_green"]
    assert "state_class" not in s and (s["unit_of_measurement"], s["device_class"]) == ("W", "power")
    assert live(pkg, {"sensor.tv": ("1", W)})["sensor.energy_meter_device_tv_power_green"][0] == "unavailable"
    assert {f"sensor.energy_meter_{k}_power_green" for k in ("device_tv", "strip", "area_living")} <= set(pkg["recorder"]["exclude"]["entities"])


@pytest.mark.parametrize("green", [None, False])
def test_off_by_default(tmp_path, green):
    assert "green" not in str(package(tmp_path, [on("isle", STRIP)], [BEHIND], green=green, currency="PLN"))


def test_green_without_a_currency_and_with_one(tmp_path):
    alone, both = package(tmp_path / "a", [on("isle", STRIP)], [BEHIND]), package(tmp_path / "b", [on("isle", STRIP)], [BEHIND], currency="PLN")
    costs = package(tmp_path / "c", [on("isle", STRIP)], [BEHIND], currency="PLN", green=None)
    assert not [e for e in sensors(alone) if "cost" in e]
    assert set(sensors(both)) == set(sensors(alone)) | set(sensors(costs))
    for e in sensors(costs):                                                               # a cost that is counting goes on as it was
        assert sensors(both)[e][0] == sensors(costs)[e][0] and sensors(both)[e][1].get("variables") == sensors(costs)[e][1].get("variables")


@pytest.mark.parametrize("more, text", [
    ({"green": "yes"}, "green must be true or false"),
    ({"price": None, "supplies": None}, "green needs energy.price"),
    ({"supplies": [{**ISLE, "fed_by": [{"from": "grid", "power": {"sum": [{"entity": "sensor.g"}]}}]}]}, "green: the sun feeds none of energy.supplies"),
])
def test_what_does_not_fit_is_refused(tmp_path, more, text):
    with pytest.raises(RenderError, match=text):
        package(tmp_path, [], [TV], **more)


def test_the_grids_meter_has_none(tmp_path):
    assert not [e for e in sensors(package(tmp_path, [GRID], [], supplies=[ISLE])) if "green" in e]


# --- a room ---------------------------------------------------------------------------------------------------------------------------------------------

SHARES = {"sensor.energy_supply_main_green": says(0, PERCENT), "sensor.energy_supply_isle_green": says(80, PERCENT)}


def now_green(pkg, watts, area="living", shares=SHARES):
    state, attributes = live(pkg, {**{e: says(v, W) for e, v in watts.items()}, **shares})[f"sensor.energy_meter_area_{area}_power_green"]
    return native(state), attributes["complete"]


def test_a_room_on_two_supplies(tmp_path):
    pkg = package(tmp_path, [], [on("main", TV), on("isle", LAMP)])
    assert now_green(pkg, {"sensor.tv": 1000, "sensor.l": 500}) == (400, True)
    assert now_green(pkg, {"sensor.tv": 1000, "sensor.l": None}) == (0, False)
    assert now_green(pkg, {"sensor.tv": 1000, "sensor.l": 500}, shares={}) == ("unavailable", False)


def test_a_device_of_another_room_is_taken_off(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [FAN])
    assert now_green(pkg, {"sensor.s": 2000, "sensor.f": 500}) == (1200, True) and now_green(pkg, {"sensor.s": 2000, "sensor.f": 500}, "bath") == (400, True)
    assert used(pkg, [{"strip": 5, "device_fan": 3}, {"strip": 7, "device_fan": 3.5}]) == (1.5, True)


def used(pkg, passes, area="living"):
    own, before, most = f"sensor.energy_meter_area_{area}_energy_green", None, 0
    for values in passes:
        before = step(pkg, {f"sensor.energy_meter_{k}_energy_green": says(v, {**KWH, "complete": True}) for k, v in values.items()}, before, own=own)
        assert float(before["state"]) >= most, "a counter that falls begins anew for Home Assistant"
        most = float(before["state"])
    return most, before["attributes"]["complete"]


def test_a_room_counts_with_its_only_device_from_the_first(tmp_path):
    pkg = package(tmp_path, [], [on("isle", TV)])
    assert used(pkg, [{"device_tv": v} for v in (0, 0.07, 0.2)]) == (0.2, True)
    s, block = sensors(pkg)["sensor.energy_meter_area_living_energy_green"]
    assert (s["device_class"], s["state_class"], s["unit_of_measurement"], s["name"]) == ("energy", "total_increasing", "kWh", "living energy green")
    assert block["triggers"] == [{"trigger": "time_pattern", "seconds": 10}]


def test_a_late_member_does_not_let_the_room_fall(tmp_path):
    pkg = package(tmp_path, [on("isle", STRIP)], [FAN])
    assert used(pkg, [{"strip": 5, "device_fan": 3}, {"strip": 7, "device_fan": 3}, {"strip": 7, "device_fan": 4}, {"strip": 8, "device_fan": 4}]) == (2, True)


def test_a_member_without_a_supply_makes_it_incomplete(tmp_path):
    pkg = package(tmp_path, [], [on("isle", TV), LAMP])
    assert used(pkg, [{"device_tv": 1}, {"device_tv": 2}]) == (1, False)
    assert now_green(pkg, {"sensor.tv": 1000, "sensor.l": 500}) == (800, False)


def test_no_member_with_a_share_no_green(tmp_path):
    assert not [e for e in sensors(package(tmp_path, [], [TV, LAMP])) if "green" in e]
