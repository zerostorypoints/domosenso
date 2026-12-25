"""SPEC-100: whether now is a good moment for a load.

The advice is one variable of the package's trigger-based sensor. It is evaluated here as rendered,
against the component's own entities, so a test names a time, prices, sun and battery and reads the verdict.
"""
import time
from datetime import datetime, timedelta

import pytest
from domosenso_render import RenderError
from test_energy_render import AHEAD, FULL, HOME, PRICE, ZONE, evaluate, native, render

DAY = datetime(2026, 6, 15, tzinfo=ZONE)
LOAD = {"id": "dishwasher", "label": "Dishwasher", "kwh": 1.0, "hours": 2}
FORECAST = {"entity": "sensor.forecast", "attribute": "watts", "shape": "map", "unit": "W"}
KEEP = object()


def two_zones(hour):
    return 0.65 if hour >= 22 or hour < 6 or 13 <= hour < 15 else 1.10


def flat(hour):
    return 1.0


def sunny(hour):
    """kW left over at an hour of the day: 08:00 to 16:00 with a peak of 3 kW at noon."""
    return max(0.0, 3 * (1 - ((hour - 12) / 4) ** 2))


def cloudy(hour):
    return 0.0


def hour_of(t):
    return t.hour + t.minute / 60


def at(text, day=DAY):
    hours, minutes = map(int, text.split(":"))
    return day.replace(hour=hours, minute=minutes)


def advise(tmp_path, now, price=flat, sun=cloudy, forecast=True, known=48, battery=None, selling=None, loads=None,
           previous=None, pkg=None, measured=None, states=None, **advice):
    """The advice at `now`. `known`: hours of the price list from midnight; None: no list (one price)."""
    if pkg is None:
        inputs = {"price": {**PRICE, **({"ahead": AHEAD} if known is not None else {})},
                  "advice": {"loads": loads or [LOAD], **advice}}
        if forecast:
            inputs["forecast"] = FORECAST
        if selling:
            inputs["selling"] = selling
        pkg = render(tmp_path, HOME, **inputs)
    midnight = now.replace(hour=0, minute=0)
    steps = [midnight + timedelta(minutes=15 * i) for i in range(4 * 48)]
    left = sun(hour_of(now)) if measured is None else measured
    p = price(hour_of(now))
    world = {
        "sensor.energy_price_now": (str(p), {}),
        "sensor.energy_sell_value": (str(0.30 if selling and selling["mode"] == "price" else 0), {}),
        "sensor.energy_home_power": ("400", {}), "sensor.energy_solar_power": (str(400 + 1000 * left), {}),
        "sensor.energy_battery_power": ("0", {}), "sensor.energy_grid_power": ("0", {}),
        "sensor.energy_battery_level": (str(battery or 0), {}),
        "sensor.energy_surplus_15min": (str(1000 * left), {}), "sensor.energy_home_average_24h": ("400", {}),
        "sensor.forecast": ("10", {"watts": {t.isoformat(): 400 + 1000 * sun(hour_of(t)) for t in steps}}),
        "sun.sun": ("above_horizon" if 4 <= now.hour < 20 else "below_horizon", {"next_setting": at("16:00", now).isoformat()}),
    }
    if known is not None:
        end = midnight + timedelta(hours=known)
        world["sensor.energy_price_ahead"] = ("1", {"prices": [
            {"start": t.isoformat(), "end": min(t + timedelta(hours=1), end).isoformat(), "price": price(t.hour)}
            for t in (midnight + timedelta(hours=h) for h in range(48)) if t < end and t + timedelta(hours=1) > now]})
    if previous is not None:
        world["sensor.energy_advice"] = ("now", {"loads": previous})
    world.update(states or {})
    block = next(b for b in pkg["template"] if any(s["unique_id"] == "energy_advice" for s in b["sensor"]))
    loads = native(evaluate(block["variables"]["advice"], world, now=now))
    assert isinstance(loads, list), loads
    state = evaluate(block["sensor"][0]["state"], world, now=now, advice=loads)
    return state, loads


def named(load, now):
    if load["start"] is None:
        return None
    start = datetime.fromisoformat(load["start"]).astimezone(ZONE)
    return ("+1 " if start.date() > now.date() else "") + start.strftime("%H:%M")


ONE = {"known": None}
TWO = {"price": two_zones}


@pytest.mark.parametrize("name, now, world, verdict, start", [
    ("one price, cloudy", "10:00", ONE, "any", None),
    ("one price, sun, no forecast", "12:00", {**ONE, "sun": sunny, "forecast": False}, "now", None),
    ("one price, sun tomorrow", "19:00", {**ONE, "sun": sunny}, "wait", "+1 08:00"),
    ("net metering, sun", "12:00", {**ONE, "sun": sunny, "selling": {"mode": "net_metering", "factor": 0.8}}, "now", None),
    ("two zones, cloudy", "08:00", TWO, "wait", "12:30"),
    ("two zones, cloudy", "13:00", TWO, "now", None),
    ("two zones, battery 90", "17:00", {**TWO, "battery": 90}, "wait", "21:30"),
    ("two zones, battery 90", "22:15", {**TWO, "battery": 90}, "now", None),
    ("two zones, a cheap night", "23:30", TWO, "now", None),
    ("two zones, a cheap night, sun tomorrow", "01:00", {**TWO, "sun": sunny}, "wait", "08:15"),
    ("two zones, sold at 0.30, sun", "11:30", {**TWO, "sun": sunny, "selling": {"mode": "price", "price": "sensor.rce"}}, "now", None),
])
def test_worked_examples(tmp_path, name, now, world, verdict, start):
    now = at(now)
    state, [load] = advise(tmp_path, now, **world)
    assert (load["verdict"], named(load, now)) == (verdict, start)
    assert state == verdict
    assert (load["id"], load["label"]) == ("dishwasher", "Dishwasher")


@pytest.mark.parametrize("now, world, reason", [
    ("12:00", {**ONE, "sun": sunny}, "sun"), ("13:00", TWO, "cheap_zone"), ("17:00", TWO, "dear_zone"),
    ("19:00", {**ONE, "sun": sunny}, "sun"), ("23:30", TWO, "cheap_zone"), ("10:00", ONE, "flat"),
    ("10:00", {**ONE, "battery": 90}, "battery")])
def test_reasons(tmp_path, now, world, reason):
    assert advise(tmp_path, at(now), **world)[1][0]["reason"] == reason


def test_savings(tmp_path):
    # what the named 21:30 saves (two steps at 1.10, six at 0.65), not what the cheapest start would
    assert advise(tmp_path, at("17:00"), price=two_zones)[1][0]["saving"] == pytest.approx(0.34)
    assert advise(tmp_path, at("23:30"), price=two_zones)[1][0]["saving"] == pytest.approx(0.45)
    small = {**LOAD, "kwh": 0.1}
    [load] = advise(tmp_path, at("17:00"), price=two_zones, loads=[small])[1]
    assert (load["verdict"], load["saving"]) == ("wait", None)    # 0.045: below five hundredths


def test_threshold_is_a_share_of_the_average_cost(tmp_path):
    assert advise(tmp_path, at("08:00"), price=two_zones, worth_waiting=50)[0] == "any"


def before(minutes, now, verdict, start=None, reason="cheap_zone"):
    return [{"id": "dishwasher", "label": "Dishwasher", "verdict": verdict, "start": start, "saving": None,
             "reason": reason, "since": (now - timedelta(minutes=minutes)).isoformat()}]


def test_verdict_holds_15_minutes(tmp_path):
    now = at("17:00")
    held = advise(tmp_path, now, price=two_zones, previous=before(10, now, "now"))[1][0]
    assert (held["verdict"], held["reason"]) == ("now", "cheap_zone")
    assert datetime.fromisoformat(held["since"]) == now - timedelta(minutes=10)
    changed = advise(tmp_path, now, price=two_zones, previous=before(16, now, "now"))[1][0]
    assert changed["verdict"] == "wait"
    assert datetime.fromisoformat(changed["since"]) == now


def test_the_same_verdict_keeps_its_since(tmp_path):
    now = at("17:00")
    same = advise(tmp_path, now, price=two_zones, previous=before(200, now, "wait", at("21:00").isoformat()))[1][0]
    assert datetime.fromisoformat(same["since"]) == now - timedelta(minutes=200)
    assert named(same, now) == "21:30"


def test_hold_ends_for_unknown_and_at_the_named_start(tmp_path):
    now = at("13:00")
    assert advise(tmp_path, now, price=two_zones, previous=before(5, now, "wait", now.isoformat()))[0] == "now"
    assert advise(tmp_path, now, price=two_zones, previous=before(5, now, "now"),
                  states={"sensor.energy_price_now": ("unavailable", {})})[0] == "unknown"
    assert advise(tmp_path, now, price=two_zones, previous=before(5, now, "unknown", reason="missing"))[0] == "now"


@pytest.mark.parametrize("previous", [None, [], "loads", [{"id": "dishwasher"}], [{"id": "other", "verdict": "now"}],
                                      [{"id": "dishwasher", "verdict": "now", "since": "never", "start": 3}]])
def test_a_previous_state_of_another_shape_is_ignored(tmp_path, previous):
    assert advise(tmp_path, at("17:00"), price=two_zones, states={"sensor.energy_advice": ("now", {"loads": previous})})[0] == "wait"


@pytest.mark.parametrize("missing", [
    {"sensor.energy_price_ahead": ("0", {"prices": []})}, {"sensor.energy_price_ahead": ("unavailable", {})},
    {"sensor.energy_price_now": ("unknown", {})}, {"sensor.energy_solar_power": ("unavailable", {})},
    {"sensor.energy_battery_level": ("unavailable", {})}, {"sensor.energy_surplus_15min": ("unknown", {})}])
def test_a_missing_value_is_unknown(tmp_path, missing):
    state, [load] = advise(tmp_path, at("10:00"), price=two_zones, states=missing)
    assert state == load["verdict"] == "unknown"
    assert (load["reason"], load["start"], load["saving"]) == ("missing", None, None)


def test_a_missing_forecast_leaves_the_measured_sun(tmp_path):
    gone = {"sensor.forecast": ("unavailable", {})}
    assert advise(tmp_path, at("12:00"), known=None, sun=sunny, states=gone)[0] == "now"
    assert advise(tmp_path, at("19:00"), known=None, sun=sunny, states=gone)[0] == "any"


def test_list_ending_tonight_uses_its_last_price(tmp_path):
    now = at("21:30")
    state, [load] = advise(tmp_path, now, price=two_zones, known=24)
    assert state in ("now", "any", "wait")
    assert load["start"] is None or named(load, now)[0] != "+"


@pytest.mark.parametrize("day", [datetime(2027, 3, 27, tzinfo=ZONE), datetime(2027, 10, 30, tzinfo=ZONE)])
def test_days_of_23_and_25_hours(tmp_path, day):
    """The clocks change in the night after `day`: the named start is still a local 08:00."""
    now = at("19:00", day)
    midnight = at("00:00", day).timestamp()
    steps = [datetime.fromtimestamp(midnight + 900 * i, ZONE) for i in range(4 * 48)]
    watts = {t.isoformat(): 400 + 1000 * sunny(hour_of(t)) for t in steps}
    [load] = advise(tmp_path, now, known=None, states={"sensor.forecast": ("10", {"watts": watts})})[1]
    assert (load["verdict"], named(load, now)) == ("wait", "+1 08:00")


def test_second_load_gets_the_rest_of_the_sun(tmp_path):
    loads = [{**LOAD, "id": "one"}, {**LOAD, "id": "two"}]
    one, two = advise(tmp_path, at("10:00"), known=None, forecast=False, measured=0.6, loads=loads)[1]
    assert (one["verdict"], one["reason"]) == ("now", "sun")
    assert two["reason"] != "sun"


def test_a_cloud_now_does_not_promise_sun_in_a_quarter(tmp_path):
    """The next hour goes by what is measured, for every start, so the card does not say 'wait 15 minutes' all noon."""
    now = at("11:00")
    [load] = advise(tmp_path, now, known=None, sun=sunny, measured=0.0)[1]
    assert load["start"] is None or datetime.fromisoformat(load["start"]) >= now + timedelta(minutes=30)


def test_no_hour_of_the_day_is_ruled_out(tmp_path):
    """One price and no sun: nothing speaks for waiting, at night no more than at noon."""
    for hour in ("01:00", "05:30", "12:00", "23:30"):
        [load] = advise(tmp_path, at(hour), known=48)[1]
        assert (load["verdict"], load["start"]) == ("any", None), hour


def test_state_is_the_best_verdict(tmp_path):
    loads = [{**LOAD, "id": "long", "hours": 6}, LOAD]
    state, both = advise(tmp_path, at("13:00"), price=two_zones, loads=loads)
    assert [x["verdict"] for x in both] == ["wait", "now"]
    assert state == "now"


@pytest.mark.parametrize("shape, unit, entry", [
    ("map", "Wh", None), ("list", "kW", lambda t, kw: {"period_start": t, "pv_estimate": kw}),
    ("list", "kWh", lambda t, kw: {"period_start": t, "pv_estimate": kw / 2})])
def test_forecast_shapes(tmp_path, shape, unit, entry):
    """Half-hour steps, today's entity and tomorrow's: as energy of the step or as power."""
    now = at("19:00")
    kw = lambda t: 0.4 + sunny(hour_of(t))
    halves = lambda day: [at("00:00", DAY + timedelta(days=day)) + timedelta(minutes=30 * i) for i in range(48)]
    write = (lambda ts: {t.isoformat(): kw(t) * 500 for t in ts}) if shape == "map" else (lambda ts: [entry(t.isoformat(), kw(t)) for t in ts])
    forecast = {"entity": "sensor.today", "tomorrow": "sensor.tomorrow", "attribute": "steps", "shape": shape, "unit": unit}
    if shape == "list":
        forecast |= {"time": "period_start", "value": "pv_estimate"}
    pkg = render(tmp_path, HOME, price=PRICE, forecast=forecast, advice={"loads": [LOAD]})
    states = {"sensor.today": ("9", {"steps": write(halves(0))}), "sensor.tomorrow": ("9", {"steps": write(halves(1))})}
    [load] = advise(tmp_path, now, known=None, pkg=pkg, states=states)[1]
    assert (load["verdict"], load["reason"]) == ("wait", "sun")
    assert named(load, now) in ("+1 08:00", "+1 08:15")


def test_no_more_than_six_changes_a_day(tmp_path):
    cloud = lambda h: 0.0 if 11 <= h < 11.34 else sunny(h)
    pkg = render(tmp_path, HOME, price={**PRICE, "ahead": AHEAD}, forecast=FORECAST, advice={"loads": [LOAD]})
    previous, verdicts = None, []
    for i in range(96):
        now = DAY + timedelta(minutes=15 * i)
        # what is measured lags: the average of the last quarter of an hour
        _, previous = advise(tmp_path, now, price=two_zones, sun=sunny, pkg=pkg, previous=previous, measured=cloud(max(0, hour_of(now) - 0.1)))
        verdicts.append(previous[0]["verdict"])
    assert sum(a != b for a, b in zip(verdicts, verdicts[1:])) <= 6, verdicts


def test_four_loads_are_quick(tmp_path):
    pkg = render(tmp_path, HOME, price={**PRICE, "ahead": AHEAD}, forecast=FORECAST,
                 advice={"loads": [{**LOAD, "id": f"load_{i}"} for i in range(4)]})
    begun = time.perf_counter()
    advise(tmp_path, at("17:00"), price=two_zones, sun=sunny, pkg=pkg)
    assert time.perf_counter() - begun < 0.5


def test_default_loads_and_a_label_with_braces(tmp_path):
    pkg = render(tmp_path, HOME, price=PRICE)
    loads = advise(tmp_path, at("10:00"), known=None, pkg=pkg)[1]
    assert [(x["id"], x["label"]) for x in loads] == [("dishwasher", None), ("washer", None)]    # the card names them in its language
    tricky = "Zmywarka {{ 1 }} „eco” 'x' 100 %"
    assert advise(tmp_path, at("10:00"), known=None, loads=[{**LOAD, "label": tricky}])[1][0]["label"] == tricky


@pytest.mark.parametrize("loads", [
    [{"id": "a"}], [{"id": "a", "kwh": 1, "hours": 0}], [LOAD, LOAD], [{**LOAD, "id": "A b"}], [{**LOAD, "hours": 30}],
    [{**LOAD, "start_between": ["07:00", "21:00"]}], [{**LOAD, "kwh": "one"}], "washer"])
def test_invalid_loads_fail_render(tmp_path, loads):
    with pytest.raises(RenderError, match="energy: advice.loads"):
        render(tmp_path, HOME, price=PRICE, advice={"loads": loads})


@pytest.mark.parametrize("bad", [
    {"entity": "sensor.f"}, {"entity": "sensor.f", "attribute": "x", "shape": "tree"}, {"entity": "sensor.f", "attribute": "x", "unit": "J", "shape": "map"},
    {"entity": "sensor.f", "attribute": "x", "shape": "list"}])
def test_invalid_forecast_fails_render(tmp_path, bad):
    with pytest.raises(RenderError, match="energy: forecast"):
        render(tmp_path, HOME, price=PRICE, forecast=bad)


def test_no_loads_no_advice(tmp_path):
    pkg = render(tmp_path, HOME, price=PRICE, advice={"loads": []})
    assert "energy_advice" not in str(pkg)


def test_the_averages_exist_only_with_their_reader(tmp_path):
    pkg = render(tmp_path, HOME, price=PRICE, forecast=FORECAST)
    platforms = {s["unique_id"]: s for s in pkg["sensor"]}
    assert set(platforms) == {"energy_surplus_15min", "energy_home_average_24h"}
    for s in platforms.values():
        assert (s["platform"], s["state_characteristic"], s["keep_last_sample"]) == ("statistics", "average_step", True)
    assert "sensor" not in render(tmp_path, HOME, price=PRICE, power={"grid": "sensor.grid"})
    assert "sensor" not in render(tmp_path, power=FULL)


def test_a_flat_without_sun_or_battery(tmp_path):
    pkg = render(tmp_path, HOME, price={**PRICE, "ahead": AHEAD}, power={"grid": "sensor.grid"}, advice={"loads": [LOAD]})
    gone = {f"sensor.energy_{k}": ("unknown", {}) for k in ("solar_power", "battery_power", "battery_level", "surplus_15min", "home_average_24h")}
    assert advise(tmp_path, at("13:00"), price=two_zones, pkg=pkg, states=gone)[0] == "now"


def test_the_sensor(tmp_path):
    pkg = render(tmp_path, HOME, price=PRICE)
    block = next(b for b in pkg["template"] if b["sensor"][0]["unique_id"] == "energy_advice")
    sensor = block["sensor"][0]
    assert sensor["default_entity_id"] == "sensor.energy_advice"
    assert sensor["attributes"]["component"] == "energy"
    assert {"trigger": "time_pattern", "minutes": "/5"} in block["triggers"]
    assert "sensor.energy_advice" in pkg["recorder"]["exclude"]["entities"]


def test_verdict_survives_a_restart(tmp_path):
    """At the start readings are still missing: no pass may run then and replace the restored verdict."""
    block = next(b for b in render(tmp_path, HOME, price=PRICE)["template"] if b["sensor"][0]["unique_id"] == "energy_advice")
    kinds = [t["trigger"] for t in block["triggers"]]
    assert "homeassistant" not in kinds and "event" not in kinds
    [price] = [t for t in block["triggers"] if t["trigger"] == "state"]
    assert set(price["not_from"]) == {"unknown", "unavailable"}
    now = at("13:10")
    [load] = advise(tmp_path, now, price=two_zones, previous=before(8, now, "now"))[1]
    assert load["verdict"] == "now" and datetime.fromisoformat(load["since"]) == now - timedelta(minutes=8)


def little_sun(hour):
    """0.2 kW left over from 10:00 to 14:00: less than half of what the load draws."""
    return 0.2 if 10 <= hour < 14 else 0.0


def test_a_little_sun_at_one_price_is_named_as_the_sun(tmp_path):
    _, [load] = advise(tmp_path, at("07:00"), sun=little_sun, worth_waiting=5)
    assert (load["verdict"], load["reason"], named(load, at("07:00"))) == ("wait", "sun", "09:45")


def test_a_little_sun_does_not_hide_the_cheaper_zone(tmp_path):
    _, [load] = advise(tmp_path, at("08:00"), price=two_zones, sun=little_sun, worth_waiting=5)
    assert (load["verdict"], load["reason"], named(load, at("08:00"))) == ("wait", "dear_zone", "11:45")
    _, [load] = advise(tmp_path, at("16:00"), price=two_zones, sun=little_sun, worth_waiting=5)
    assert (load["verdict"], load["reason"]) == ("wait", "dear_zone")
