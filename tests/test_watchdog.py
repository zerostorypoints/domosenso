"""SPEC-079: the watchdog's package, sensor.watchdog_notices.

The package renders from inputs; its Home Assistant templates are then evaluated over a fixture state
machine the way Home Assistant runs a trigger-based template sensor (the hub's harness in
test_notices_hub.py, with the state objects, device and integration functions the watchdog reads).
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

from domosenso_render import RenderError, render_component
from notices import load_notices, validate_notice
from test_notices_hub import NOW, entity, environment, parse

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "components/watchdog"
DEMO_INPUTS = ROOT / "examples/demo-home/inputs/watchdog.yaml"
STAMP = NOW.isoformat()
UTC = timezone.utc
PLANT = "a1b2c3d4e5f60718293a4b5c6d7e8f90"     # fictional device ids, as Home Assistant writes them
CLIMATE = "0f1e2d3c4b5a69788796a5b4c3d2e1f0"
BOOT = NOW - timedelta(hours=1)                 # the last start, an hour before NOW


# --- harness ---------------------------------------------------------------------------------------

class Entity(SimpleNamespace):
    """A Home Assistant state object: entity_id, state, attributes, last_reported, last_changed, domain."""


def state(entity_id, value, *, reported=None, changed=None, device=None, integration=None, **attributes):
    reported = reported if reported is not None else NOW - timedelta(minutes=1)
    return Entity(entity_id=entity_id, state=value, attributes=attributes,
                  last_reported=reported.astimezone(UTC), last_changed=(changed or reported).astimezone(UTC),
                  domain=entity_id.split(".")[0], object_id=entity_id.split(".")[1],
                  device=device, integration=integration)


class Domain:
    """`states.sensor`: iterable, and `states.sensor.x` the state object or None."""

    def __init__(self, items):
        self._items = items

    def __iter__(self):
        return iter(sorted(self._items, key=lambda s: s.entity_id))

    def __getattr__(self, name):
        return next((s for s in self._items if s.object_id == name), None)


class States:
    def __init__(self, items):
        self._items = items

    def __call__(self, entity_id):
        found = next((s for s in self._items if s.entity_id == entity_id), None)
        return found.state if found else "unknown"

    def __getattr__(self, domain):
        return Domain([s for s in self._items if s.domain == domain])


def functions(items, devices=None):
    by_id = {s.entity_id: s for s in items}
    devices = devices or {}
    return {
        "states": States(items),
        "state_attr": lambda e, a: by_id[e].attributes.get(a) if e in by_id else None,
        "device_id": lambda e: by_id[e].device if e in by_id else None,
        "device_attr": lambda d, a: devices.get(d, {}).get(a),
        "integration_entities": lambda name: [s.entity_id for s in items if s.integration == name],
    }


def evaluate(template, now, values):
    """The hub's evaluation, with the watchdog's state machine in place of the hub's `states`."""
    env, glob = environment(now, {})
    glob.update(values)
    return parse(env.from_string(template).render(**glob).strip())


def render(tmp_path, inputs=None):
    render_component(COMPONENT, inputs if inputs is not None else {}, tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text(encoding="utf-8"))


def producer(package):
    found = [(block, sensor) for block in package["template"] for sensor in block.get("sensor", [])
             if sensor.get("unique_id") == "watchdog_notices"]
    assert len(found) == 1
    return found[0]


def produce(package, items, this=None, trigger="time_pattern", now=NOW, devices=None):
    """One trigger: the sensor as Home Assistant stores it (state as text, attributes parsed)."""
    _, sensor = producer(package)
    values = dict(this=this if this is not None else entity(), stamp=now.isoformat(),
                  trigger=SimpleNamespace(platform=trigger), **functions(items, devices))
    attributes = {k: evaluate(v, now, values) for k, v in sensor["attributes"].items()}
    count = evaluate(sensor["state"], now, values)
    assert count == len(attributes["notices"])
    return entity(str(count), attributes)


def kinds():
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    return load_notices(COMPONENT, manifest, ROOT)


def by_kind(result, kind):
    return [n for n in result.attributes["notices"] if n["kind"] == kind]


def valid(result):
    known = kinds()
    for notice in result.attributes["notices"]:
        assert validate_notice(notice, known) == [], notice
    return result


def booted(memory=None):
    """`this` after a start an hour ago, the last full pass a minute after it."""
    memory = {"boot": BOOT.isoformat(), "checked": (BOOT + timedelta(minutes=1)).isoformat(),
              "silent": {}, "held": {}, "started": {}, **(memory or {})}
    return entity("0", {"component": "watchdog", "notices": [], "memory": memory})


def measurement(entity_id, age, **kw):
    return state(entity_id, "21.5", reported=NOW - age, state_class="measurement", **kw)


# --- rendering -------------------------------------------------------------------------------------

def test_renders_without_inputs(tmp_path):
    package = render(tmp_path)
    block, sensor = producer(package)
    assert sensor["default_entity_id"] == "sensor.watchdog_notices"
    assert {t["trigger"] for t in block["triggers"]} == {"homeassistant", "time_pattern"}
    assert valid(produce(package, [])).state == "0"


def test_renders_the_demo_inputs(tmp_path):
    produce(render(tmp_path, yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))), [])


def test_the_producer_is_kept_out_of_the_recorder(tmp_path):
    assert render(tmp_path)["recorder"]["exclude"]["entities"] == ["sensor.watchdog_notices"]


@pytest.mark.parametrize("inputs", [
    {"every": 10}, {"every": 1441}, {"every": "60"}, {"battery_below": 51}, {"unavailable_after": 0},
    {"silent": {"after": 0}}, {"silent": {"rules": [{"after": 3}]}},
    {"silent": {"rules": [{"entity": "sensor.x')|x", "after": 3}]}},
    {"silent": {"rules": [{"integration": "xiaomi-ble", "after": 3}]}},
    {"unknown": ["sensor.(a|b)"]}, {"unknown": "sensor.x"},
    {"ignore": [{"entity": "sensor.x", "integration": "esphome"}]}, {"ignore": [{"area": "kitchen"}]},
    {"ignore": [{"device": "ABC"}]},
    {"watch": [{"entity": "binary_sensor.x"}]}, {"watch": [{"entity": "x", "ok": "on"}]},
    {"watch": [{"entity": "binary_sensor.x'", "ok": "on"}]},
    {"watch": [{"entity": "binary_sensor.x", "ok": "on", "severity": "info"}]},
    {"watch": [{"entity": "binary_sensor.x", "ok": "on", "after": 0}]},
    {"watch": [{"entity": "binary_sensor.x", "ok": [1]}]},
    {"watch": [{"entity": "binary_sensor.x", "ok": "on", "label": "x" * 121}]},
])
def test_inputs_it_cannot_render_well_fail(tmp_path, inputs):
    with pytest.raises(RenderError, match="watchdog"):
        render(tmp_path, inputs)


# --- silent ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("age, silent", [
    (timedelta(0), False), (timedelta(hours=6), False), (timedelta(hours=6, minutes=1), True)])
def test_a_measurement_is_silent_after_six_hours(tmp_path, age, silent):
    result = valid(produce(render(tmp_path), [measurement("sensor.attic_temperature", age)]))
    assert bool(by_kind(result, "watchdog.silent")) is silent


def test_a_silent_notice(tmp_path):
    reading = NOW - timedelta(hours=7)
    items = [measurement("sensor.attic_temperature", timedelta(hours=7), device=CLIMATE, friendly_name="Attic temperature")]
    result = valid(produce(render(tmp_path), items, devices={CLIMATE: {"name": "Attic sensor"}}))
    (notice,) = result.attributes["notices"]
    assert notice["id"] == f"watchdog.silent/device:{CLIMATE}"
    assert notice["subject"] == {"type": "device", "key": CLIMATE}
    assert notice["group"] == "watchdog.silent"
    assert (notice["since"], notice["updated"]) == (STAMP, STAMP)
    assert notice["time"]["stale_after"] == (NOW + timedelta(minutes=120)).isoformat()
    assert notice["text"]["vars"] == {"device": "Attic sensor", "count": 1, "more": 0}
    assert notice["facts"] == [{"role": "reading", "entity": "sensor.attic_temperature", "value": "21.5",
                                "at": reading.astimezone(UTC).isoformat()}]


def test_a_sensor_without_state_class_and_a_binary_sensor_are_not_judged_silent(tmp_path):
    items = [state("sensor.firmware", "1.2", reported=NOW - timedelta(days=9)),
             state("binary_sensor.door", "off", reported=NOW - timedelta(days=9), state_class="measurement")]
    assert produce(render(tmp_path), items).state == "0"


def test_rules_first_match_wins_and_after_zero_turns_off(tmp_path):
    inputs = {"silent": {"rules": [
        {"integration": "xiaomi_ble", "device_class": "battery", "after": 26},
        {"integration": "xiaomi_ble", "after": 2},
        {"entity": "binary_sensor.leak_*", "after": 1},
        {"entity": "sensor.outdoor_*", "after": 0}]}}
    items = [state("sensor.plant_battery", "50", reported=NOW - timedelta(hours=20), device_class="battery", integration="xiaomi_ble"),
             state("sensor.plant_moisture", "33", reported=NOW - timedelta(hours=3), integration="xiaomi_ble"),
             state("binary_sensor.leak_kitchen", "off", reported=NOW - timedelta(hours=2)),
             measurement("sensor.outdoor_temperature", timedelta(days=3))]
    silent = by_kind(valid(produce(render(tmp_path, inputs), items)), "watchdog.silent")
    assert sorted(f["entity"] for n in silent for f in n["facts"]) == ["binary_sensor.leak_kitchen", "sensor.plant_moisture"]


def test_observed_at_wins_over_a_reset_last_reported(tmp_path):
    observed = (BOOT - timedelta(hours=10)).astimezone(UTC).isoformat()
    items = [state("sensor.plant_moisture", "33", reported=BOOT, state_class="measurement", observed_at=observed)]
    (notice,) = by_kind(valid(produce(render(tmp_path), items, booted())), "watchdog.silent")
    assert notice["facts"][0]["at"] == observed


def test_observed_at_without_a_zone_is_not_used(tmp_path):
    items = [state("sensor.plant_moisture", "33", reported=NOW - timedelta(minutes=5), state_class="measurement",
                   observed_at="2026-12-01T10:00:00")]
    assert produce(render(tmp_path), items).state == "0"


def test_the_remembered_reading_survives_a_restart(tmp_path):
    remembered = (BOOT - timedelta(hours=5, minutes=30)).isoformat()
    items = [measurement("sensor.attic_temperature", NOW - BOOT + timedelta(minutes=2))]   # restored at the start
    result = valid(produce(render(tmp_path), items, booted({"silent": {"sensor.attic_temperature": remembered}})))
    (notice,) = by_kind(result, "watchdog.silent")
    assert notice["facts"][0]["at"] == remembered
    assert result.attributes["memory"]["silent"] == {"sensor.attic_temperature": remembered}


def test_a_sensor_that_reported_after_the_start_leaves_the_memory(tmp_path):
    remembered = (BOOT - timedelta(hours=5, minutes=30)).isoformat()
    items = [measurement("sensor.attic_temperature", timedelta(minutes=10))]
    result = produce(render(tmp_path), items, booted({"silent": {"sensor.attic_temperature": remembered}}))
    assert result.state == "0"
    assert result.attributes["memory"]["silent"] == {}


def test_a_suspect_past_half_its_after_is_remembered(tmp_path):
    items = [measurement("sensor.attic_temperature", timedelta(hours=4)), measurement("sensor.hall_temperature", timedelta(hours=2))]
    memory = produce(render(tmp_path), items).attributes["memory"]
    assert list(memory["silent"]) == ["sensor.attic_temperature"]


def test_the_start_trigger_records_the_boot_and_runs_a_pass(tmp_path):
    items = [measurement("sensor.attic_temperature", timedelta(hours=7))]
    this = booted()
    this.attributes["memory"]["checked"] = (NOW - timedelta(minutes=5)).isoformat()   # not due on a timer
    result = produce(render(tmp_path), items, this, trigger="homeassistant")
    assert result.attributes["memory"]["boot"] == STAMP
    assert result.state == "1"


@pytest.mark.parametrize("stored", ["yesterday", 5, "2026-12-10T08:00:00", ["x"], None])
def test_a_wrong_memory_is_not_used(tmp_path, stored):
    items = [measurement("sensor.attic_temperature", NOW - BOOT + timedelta(minutes=2))]
    this = booted({"silent": {"sensor.attic_temperature": stored}, "started": {"x": stored}})
    assert produce(render(tmp_path), items, this).state == "0"


def test_a_memory_that_is_not_a_mapping_is_ignored(tmp_path):
    result = produce(render(tmp_path), [], entity("0", {"memory": "broken", "notices": "broken"}))
    assert result.state == "0"


# --- grouping --------------------------------------------------------------------------------------

def test_one_notice_per_device_at_most_twelve_facts(tmp_path):
    items = [measurement(f"sensor.climate_{n:02d}", timedelta(hours=8), device=CLIMATE) for n in range(15)]
    (notice,) = valid(produce(render(tmp_path), items)).attributes["notices"]
    assert len(notice["facts"]) == 12
    assert notice["text"]["vars"]["count"] == 15
    assert notice["text"]["vars"]["more"] == 3


def test_an_entity_without_a_device_gets_its_own_notice(tmp_path):
    items = [measurement("sensor.attic_temperature", timedelta(hours=8), friendly_name="Attic"),
             measurement("sensor.cellar_temperature", timedelta(hours=8))]
    notices = valid(produce(render(tmp_path), items)).attributes["notices"]
    assert [n["subject"]["key"] for n in notices] == ["sensor.attic_temperature", "sensor.cellar_temperature"]
    assert [n["text"]["vars"]["device"] for n in notices] == ["Attic", "sensor.cellar_temperature"]


def test_a_device_with_silent_and_unavailable_entities_gets_one_of_each(tmp_path):
    items = [measurement("sensor.climate_temperature", timedelta(hours=8), device=CLIMATE),
             state("sensor.climate_humidity", "unavailable", reported=NOW - timedelta(hours=8), device=CLIMATE)]
    notices = valid(produce(render(tmp_path), items)).attributes["notices"]
    assert sorted(n["kind"] for n in notices) == ["watchdog.silent", "watchdog.unavailable"]


def test_since_is_kept_through_started(tmp_path):
    earlier = (NOW - timedelta(hours=3)).isoformat()
    items = [measurement("sensor.attic_temperature", timedelta(hours=9))]
    this = booted({"started": {"watchdog.silent/device:sensor.attic_temperature": earlier}})
    (notice,) = produce(render(tmp_path), items, this).attributes["notices"]
    assert notice["since"] == earlier


# --- unavailable and unknown -----------------------------------------------------------------------

@pytest.mark.parametrize("hours, raised", [(5, False), (6, True)])
def test_unavailable_counts_after_six_hours(tmp_path, hours, raised):
    items = [state("sensor.plug_power", "unavailable", reported=NOW - timedelta(hours=hours))]
    notices = by_kind(valid(produce(render(tmp_path), items)), "watchdog.unavailable")
    assert bool(notices) is raised
    if raised:
        assert notices[0]["text"]["vars"]["hours"] == 6


def test_unavailable_since_survives_a_restart(tmp_path):
    held = (BOOT - timedelta(hours=6)).isoformat()
    items = [state("sensor.plug_power", "unavailable", reported=BOOT - timedelta(minutes=1))]
    result = produce(render(tmp_path), items, booted({"held": {"watchdog.unavailable/sensor.plug_power": held}}))
    (notice,) = by_kind(result, "watchdog.unavailable")
    assert notice["facts"][0]["at"] == held


def test_unknown_counts_only_for_listed_entities(tmp_path):
    items = [state("sensor.doorbell_event", "unknown", reported=NOW - timedelta(days=2), state_class="measurement"),
             state("sensor.boiler_power", "unknown", reported=NOW - timedelta(days=2), state_class="measurement")]
    notices = valid(produce(render(tmp_path, {"unknown": ["sensor.boiler_*"]}), items)).attributes["notices"]
    assert [(n["kind"], n["subject"]["key"]) for n in notices] == [("watchdog.unavailable", "sensor.boiler_power")]


# --- ignore ----------------------------------------------------------------------------------------

def test_ignore_by_integration_entity_and_device(tmp_path):
    old = timedelta(hours=9)
    items = [measurement("sensor.phone_battery_level", old, integration="mobile_app"),
             measurement("sensor.tv_update_available", old),
             measurement("sensor.plant_moisture", old, device=PLANT),
             measurement("sensor.attic_temperature", old)]
    inputs = {"ignore": [{"integration": "mobile_app"}, {"entity": "sensor.*_update_available"}, {"device": PLANT}]}
    notices = produce(render(tmp_path, inputs), items).attributes["notices"]
    assert [n["subject"]["key"] for n in notices] == ["sensor.attic_temperature"]


# --- battery ---------------------------------------------------------------------------------------

def test_a_low_battery(tmp_path):
    items = [state("sensor.plant_battery", "12", device_class="battery", device=PLANT),
             state("sensor.plant_battery_2", "9", device_class="battery", device=PLANT),
             state("sensor.hall_battery", "15", device_class="battery")]
    (notice,) = valid(produce(render(tmp_path), items, devices={PLANT: {"name": "Mi Flora", "name_by_user": "Fern"}})).attributes["notices"]
    assert notice["kind"] == "watchdog.battery_low"
    assert notice["text"]["vars"] == {"device": "Fern", "count": 2, "more": 0, "value": 9, "limit": 15}
    assert notice["facts"][1] == {"role": "battery", "entity": "sensor.plant_battery_2", "value": 9.0, "unit": "%"}


def test_battery_below_zero_turns_the_rule_off(tmp_path):
    items = [state("sensor.plant_battery", "3", device_class="battery")]
    assert produce(render(tmp_path, {"battery_below": 0}), items).state == "0"


# --- watch -----------------------------------------------------------------------------------------

WATCH = {"watch": [
    {"entity": "binary_sensor.ble_receiver_scanning", "ok": "on", "after": 10, "label": 'Receiver "east" {{ 1 + 1 }} 100% {% raw %}'},
    {"entity": "sensor.backup_state", "ok": ["ok", "running"], "severity": "critical"}]}


def test_a_watched_entity_out_of_its_good_state(tmp_path):
    items = [state("binary_sensor.ble_receiver_scanning", "off", reported=NOW - timedelta(minutes=11)),
             state("sensor.backup_state", "failed", reported=NOW - timedelta(minutes=30), friendly_name="Backup")]
    notices = valid(produce(render(tmp_path, WATCH), items)).attributes["notices"]
    assert [(n["subject"]["key"], n["severity"]) for n in notices] == [
        ("binary_sensor.ble_receiver_scanning", "warning"), ("sensor.backup_state", "critical")]
    assert notices[0]["text"]["vars"]["label"] == WATCH["watch"][0]["label"]
    assert notices[1]["text"]["vars"] == {"label": "Backup", "entity": "sensor.backup_state", "state": "failed"}


@pytest.mark.parametrize("value, minutes, raised", [("off", 9, False), ("on", 60, False), ("running", 60, False)])
def test_a_watched_entity_in_its_good_state_or_not_long_enough(tmp_path, value, minutes, raised):
    entity_id = "sensor.backup_state" if value == "running" else "binary_sensor.ble_receiver_scanning"
    items = [state(entity_id, value, reported=NOW - timedelta(minutes=minutes))]
    assert bool(produce(render(tmp_path, WATCH), items).attributes["notices"]) is raised


def test_a_missing_watched_entity_counts_as_unknown(tmp_path):
    inputs = {"watch": [{"entity": "binary_sensor.ble_receiver_scanning", "ok": "on"}]}
    first = produce(render(tmp_path, inputs), [])
    assert first.state == "0"   # out of its good state from now on
    later = produce(render(tmp_path, inputs), [], first, now=NOW + timedelta(minutes=10))
    (notice,) = later.attributes["notices"]
    assert notice["facts"][0]["value"] == "unknown"


# --- between passes --------------------------------------------------------------------------------

def test_between_passes_the_device_notices_stand_and_watch_is_judged(tmp_path):
    package = render(tmp_path, WATCH)
    items = [measurement("sensor.attic_temperature", timedelta(hours=9)),
             state("binary_sensor.ble_receiver_scanning", "on"), state("sensor.backup_state", "ok")]
    first = produce(package, items)
    assert first.state == "1"
    later = NOW + timedelta(minutes=20)
    items = [measurement("sensor.attic_temperature", timedelta(minutes=1)),   # reported again
             state("binary_sensor.ble_receiver_scanning", "off", reported=later - timedelta(minutes=15)),
             state("sensor.backup_state", "ok")]
    second = valid(produce(package, items, first, now=later))
    assert sorted(n["kind"] for n in second.attributes["notices"]) == ["watchdog.silent", "watchdog.watched"]
    assert second.attributes["memory"]["checked"] == STAMP
    third = produce(package, items, second, now=NOW + timedelta(minutes=60))
    assert [n["kind"] for n in third.attributes["notices"]] == ["watchdog.watched"]


@pytest.mark.parametrize("every, minutes, due", [(60, 55, False), (60, 59, True), (15, 15, True)])
def test_a_full_pass_every_n_minutes(tmp_path, every, minutes, due):
    package = render(tmp_path, {"every": every})
    first = produce(package, [])
    items = [measurement("sensor.attic_temperature", timedelta(hours=9))]
    later = produce(package, items, first, now=NOW + timedelta(minutes=minutes))
    assert (later.state == "1") is due
