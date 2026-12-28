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
