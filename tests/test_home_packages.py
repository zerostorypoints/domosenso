"""The packages a home copies into its local layer (examples/home-template/packages/)."""
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml
from test_energy_render import ZONE, evaluate, native

PACKAGES = Path(__file__).resolve().parents[1] / "examples/home-template/packages"


def load(name):
    return yaml.safe_load((PACKAGES / name).read_text())


def prices(now, **changes):
    """{(day of the month, hour): price} of the 48 hours the tariff's sensor lists, and its state."""
    block = load("home_tariff_zones.yaml")["template"][0]
    given = {**block["variables"], **changes}
    template = given.pop("hours")
    hours = native(evaluate(template, {}, now=now, strptime=datetime.strptime, **given))
    state = evaluate(block["sensor"][0]["state"], {}, now=now, hours=hours)
    return {(datetime.fromisoformat(h["start"]).day, datetime.fromisoformat(h["start"]).hour): h["price"] for h in hours}, float(state)


def at(*when):
    return datetime(*when, tzinfo=ZONE)


def test_a_working_day_is_dear_between_its_hours():
    day, now = prices(at(2026, 6, 15, 6, 30))  # a Monday
    assert len(day) == 48
    assert [day[15, h] for h in (5, 6, 20, 21)] == [0.15, 0.35, 0.35, 0.15]
    assert now == 0.35


def test_two_dear_blocks_leave_the_afternoon_cheap():
    day, _ = prices(at(2026, 6, 15, 12, 0), dear_hours=[[6, 13], [15, 22]])
    assert [day[15, h] for h in (12, 13, 14, 15, 21, 22)] == [0.35, 0.15, 0.15, 0.35, 0.35, 0.15]


@pytest.mark.parametrize("when", [(2026, 6, 13), (2026, 12, 25), (2026, 4, 6), (2027, 3, 29)])
def test_weekends_holidays_and_easter_monday_are_cheap(when):
    day, _ = prices(at(*when, 12, 0))
    assert {day[when[2], h] for h in range(24)} == {0.15}


def test_the_list_reaches_into_tomorrow_and_takes_its_rate():
    rates = [{"from": "2026-01-01", "dear": 0.35, "cheap": 0.15}, {"from": "2026-06-16", "dear": 0.5, "cheap": 0.2}]
    day, _ = prices(at(2026, 6, 15, 23, 0), rates=rates)
    assert (day[15, 12], day[16, 12], day[16, 0]) == (0.35, 0.5, 0.2)


COUNTERS = ("grid_bought", "grid_sold", "solar", "battery_given", "battery_taken")


def used(now, before, *values):
    """(state, day) of Home used today after one pass; `before` where a counter is silent."""
    block = load("home_energy_day.yaml")["template"][0]
    states = {f"sensor.home_{k}_today": (str(v), {}) for k, v in zip(COUNTERS, values)}
    if evaluate(block["conditions"][0]["value_template"], states, now=now) != "True":
        return before
    this = SimpleNamespace(state=before[0], attributes={"day": before[1]}) if before else None
    sensor = block["sensor"][0]
    return evaluate(sensor["state"], states, this=this, now=now), evaluate(sensor["attributes"]["day"], states, now=now)


def test_the_days_use_is_the_balance_of_the_sources():
    assert used(at(2026, 6, 15, 12, 0), None, 5, 1, 4, 2, 3)[0] == "7.0"


def test_the_days_use_never_falls_within_a_day_and_begins_again_after_it():
    noon = used(at(2026, 6, 15, 12, 0), None, 1, 0, 1, 0, 0)
    dip = used(at(2026, 6, 15, 12, 5), noon, 1, 0.5, 1, 0, 0)       # sold already counted, the sun not yet
    later = used(at(2026, 6, 15, 12, 10), dip, 1, 0.5, 1.8, 0, 0)
    assert [noon[0], dip[0], later[0]] == ["2.0", "2.0", "2.3"]
    assert used(at(2026, 6, 16, 0, 0), later, 0.1, 0, 0, 0, 0) == ("0.1", "2026-06-16")


def test_the_days_use_waits_until_every_counter_has_been_read():
    noon = used(at(2026, 6, 15, 12, 0), None, 1, 0, 1, 0, 0)
    assert used(at(2026, 6, 15, 12, 5), noon, 1.2, 0, "unknown", 0, 0) == noon


def test_every_counter_of_the_balance_starts_with_the_day():
    meters = load("home_energy_day.yaml")["utility_meter"]
    assert set(meters) == {f"home_{k}_today" for k in COUNTERS}
    assert {m["cycle"] for m in meters.values()} == {"daily"}


def test_a_counter_that_sleeps_neither_holds_the_day_nor_loses_what_was_used():
    for meter in load("home_energy_day.yaml")["utility_meter"].values():
        assert meter["always_available"] is True and meter["periodically_resetting"] is False


def test_the_last_minutes_of_the_day_are_counted():
    assert {"trigger": "time", "at": "23:59:50"} in load("home_energy_day.yaml")["template"][0]["triggers"]


def test_the_radars_stand_in_is_present_and_near_nobody():
    block = load("home_ramka_no_radar.yaml")["template"][0]
    assert evaluate(block["binary_sensor"][0]["state"], {}) == "True"
    assert evaluate(block["sensor"][0]["state"], {}) == "0"
    ids = {s["default_entity_id"] for kind in ("binary_sensor", "sensor") for s in block[kind]}
    assert ids == {"binary_sensor.home_ramka_presence", "sensor.home_ramka_distance"}
