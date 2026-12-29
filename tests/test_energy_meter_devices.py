"""SPEC-115: every measured device has a virtual meter, which outlives what really measures it."""
from datetime import datetime, timezone

import pytest
from test_energy_meter_render import KW, KWH, PLUG, W
from test_energy_meter_rooms import STRIP, change, count, d, package, refused, step
from test_energy_render import live, native, sensors

OWN = "sensor.energy_meter_device_washer_energy"
WASHER = d("washer", "bath", "sensor.plug_w", energy="sensor.plug_kwh")


def of_devices(pkg):
    return {e for e in sensors(pkg) if e.startswith("sensor.energy_meter_device_")}


def said(value, entity="sensor.plug_kwh", unit=KWH):
    return {entity: ("unavailable", {}) if value is None else (str(value), unit)}


def test_a_device_with_a_meter_has_a_virtual_one(tmp_path):
    assert of_devices(package(tmp_path, [], [WASHER, d("oven", "kitchen")])) == {OWN, "sensor.energy_meter_device_washer_power"}


def test_only_what_the_source_gives(tmp_path):
    assert of_devices(package(tmp_path, [], [d("ac", "den", energy="sensor.ac_kwh")])) == {"sensor.energy_meter_device_ac_energy"}


def test_the_power_is_that_of_the_source_in_watts(tmp_path):
    pkg, own = package(tmp_path, [STRIP], [d("washer", "bath", "sensor.plug_w", "strip")]), "sensor.energy_meter_device_washer_power"
    state, attributes = live(pkg, said(1.5, "sensor.plug_w", KW))[own]
    assert float(state) == 1500
    assert {k: attributes[k] for k in ("component", "id", "area", "behind", "source")} == {"component": "energy-meter", "id": "washer", "area": "bath", "behind": "strip", "source": "sensor.plug_w"}
    assert "role" not in attributes
    assert live(pkg, said(None, "sensor.plug_w"))[own][0] == "unavailable"
    s, _ = sensors(pkg)[own]
    assert (s["device_class"], s["state_class"], s["unit_of_measurement"]) == ("power", "measurement", "W")


def test_a_device_without_a_room_has_one_too(tmp_path):
    pkg = package(tmp_path, [], [d("washer", energy="sensor.plug_kwh")])
    first = step(pkg, said(50), own=OWN)
    assert (first["attributes"]["area"], first["attributes"]["behind"], first["attributes"]["source"]) == (None, None, "sensor.plug_kwh")


def test_the_energy_is_a_counter(tmp_path):
    s, block = sensors(package(tmp_path, [], [WASHER]))[OWN]
    assert (s["device_class"], s["state_class"], s["unit_of_measurement"], "availability" in s) == ("energy", "total_increasing", "kWh", False)
    assert {"trigger": "homeassistant", "event": "start"} in block["triggers"]


@pytest.mark.parametrize("then", [900, 2])
def test_another_plug_goes_on_with_the_count(tmp_path, then):
    old, new = package(tmp_path, [], [WASHER]), package(tmp_path, [], [d("washer", "bath", energy="sensor.new_kwh")])
    first = step(old, said(51), step(old, said(50), own=OWN), own=OWN)
    second = step(new, said(then, "sensor.new_kwh"), first, own=OWN)
    third = step(new, said(then + 0.5, "sensor.new_kwh"), second, own=OWN)
    assert [float(x["state"]) for x in (first, second, third)] == [1, 1, 1.5]


def test_the_count_is_kept_while_the_source_is_silent(tmp_path):
    pkg, seen, before = package(tmp_path, [], [WASHER]), [], None
    for value in (50, 51, None, 52):
        before = step(pkg, said(value), before, own=OWN)
        seen.append((float(before["state"]), before["attributes"]["complete"]))
    assert seen == [(0, True), (1, True), (1, False), (2, True)]


def test_since_is_the_first_pass_and_stays(tmp_path):
    pkg = package(tmp_path, [], [WASHER])
    first = step(pkg, said(50), own=OWN, now=datetime(2026, 1, 1, 8, tzinfo=timezone.utc))
    later = step(pkg, said(51), first, own=OWN, now=datetime(2026, 1, 2, 8, tzinfo=timezone.utc))
    assert first["attributes"]["since"] == later["attributes"]["since"] and str(first["attributes"]["since"]).startswith("2026-01-01")


def test_a_meter_called_as_a_devices_own_sensors_is_refused(tmp_path):
    meter = change(PLUG, "id", "device_washer") if "id" in PLUG else {**PLUG, "id": "device_washer"}
    assert "device_washer" in refused(tmp_path, [meter], [WASHER])
    package(tmp_path, [meter], [d("oven", "kitchen")])


def test_a_name_of_the_family_is_a_text(tmp_path):
    pkg = package(tmp_path, [], [{**WASHER, "name": "Washer: \"big\" one"}])
    assert sensors(pkg)[OWN][0]["name"] == 'Washer: "big" one energy'


def test_a_new_shared_meter_goes_on_with_the_count(tmp_path):
    own, before, seen = "sensor.energy_meter_strip_energy", None, []
    old, new = package(tmp_path, [STRIP], []), package(tmp_path, [change(STRIP, "source.entities.energy", "sensor.new_kwh")], [])
    for pkg, states in ((old, said(1200, "sensor.s_kwh")), (old, said(1201, "sensor.s_kwh")), (new, said(500, "sensor.new_kwh")), (new, said(501, "sensor.new_kwh"))):
        before = step(pkg, states, before, own=own)
        seen.append(float(before["state"]))
    assert seen == [0, 1, 1, 2]
    assert (before["attributes"]["id"], before["attributes"]["role"], before["attributes"]["complete"]) == ("strip", "shared", True)


def test_a_shared_meters_counter_is_one_entity_under_its_old_name(tmp_path):
    pkg = package(tmp_path, [STRIP], [])
    blocks = [s for block in pkg["template"] for s in block.get("sensor", []) if s["default_entity_id"] == "sensor.energy_meter_strip_energy"]
    assert [(s["unique_id"], s["name"]) for s in blocks] == [("energy_meter_strip_energy", "Strip energy")]


def test_the_grids_meter_is_still_passed_on(tmp_path):
    pkg = package(tmp_path, [{**STRIP, "role": "grid"} if "area" not in STRIP else {k: v for k, v in {**STRIP, "role": "grid"}.items() if k != "area"}], [])
    state, attributes = live(pkg, said(16617.051, "sensor.s_kwh"))["sensor.energy_meter_strip_energy"]
    assert state == "16617.051" and "memory" not in attributes


def test_what_a_shared_meter_gave_back_is_still_passed_on(tmp_path):
    pkg = package(tmp_path, [change(STRIP, "source.entities.energy_returned", "sensor.back_kwh")], [])
    assert live(pkg, said(7, "sensor.back_kwh"))["sensor.energy_meter_strip_energy_returned"][0] in ("7", "7.0")


@pytest.mark.parametrize("reports", ["off", "unavailable"])
def test_a_shared_meter_out_of_reach_that_keeps_its_last_reading_is_incomplete(tmp_path, reports):
    own, seen, before = "sensor.energy_meter_strip_energy", [], None
    pkg = package(tmp_path, [change(STRIP, "source.entities.online", "binary_sensor.s_online")], [])
    for value, online in ((50, "on"), (51, "on"), (51, reports), (52, "on")):
        before = step(pkg, {**said(value, "sensor.s_kwh"), "binary_sensor.s_online": (online, {})}, before, own=own)
        seen.append((float(before["state"]), before["attributes"]["complete"]))
    assert seen == [(0, True), (1, True), (1, False), (2, True)]
    assert "binary_sensor.s_online" in str(sensors(pkg)[own][1]["triggers"])


STORE = {**d("store", "living", "sensor.in", energy="sensor.in_kwh"), "kind": "battery"}


def test_a_battery_has_a_virtual_meter_and_is_in_no_room(tmp_path):
    tv = d("tv", "living", "sensor.tv", energy="sensor.tv_kwh")
    alone, both = package(tmp_path / "a", [], [tv]), package(tmp_path / "b", [], [tv, STORE])
    own = {"sensor.energy_meter_device_store_power", "sensor.energy_meter_device_store_energy"}
    assert set(sensors(both)) - set(sensors(alone)) == own
    # The room and all else are the same to the letter.
    assert {k: v[0] for k, v in sensors(both).items() if k not in own} == {k: v[0] for k, v in sensors(alone).items()}


def test_a_battery_alone_makes_no_room_and_without_a_meter_it_is_not_missed(tmp_path):
    assert [e for e in sensors(package(tmp_path, [], [STORE])) if "_area_" in e] == []
    tv = d("tv", "living", "sensor.tv")
    assert str(package(tmp_path, [], [tv, {**d("store", "living"), "kind": "battery"}])) == str(package(tmp_path, [], [tv]))


def test_a_battery_behind_a_shared_meter_is_refused(tmp_path):
    assert "store is a battery and cannot be behind the shared meter strip" in refused(tmp_path, [STRIP], [{**STORE, "behind": "strip"}])
