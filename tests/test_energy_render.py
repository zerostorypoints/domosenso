"""SPEC-100: the energy component's package.

The package renders; its template sensors are then evaluated in the order Home Assistant would settle
them, with a small stand-in for its template functions, so a test names raw readings and reads the
entities a home gets: signs, units, the split by source, what is calculated and what is missing.
"""
import ast
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import jinja2
import pytest
import yaml
from domosenso_render import RenderError, render_component

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "components/energy"
ZONE = ZoneInfo("Europe/Warsaw")
NOW = datetime(2026, 6, 15, 12, 0, tzinfo=ZONE)

FULL = {"home": "sensor.load", "solar": "sensor.pv", "battery": "sensor.bat", "battery_level": "sensor.soc", "grid": "sensor.grid"}
W = {"unit_of_measurement": "W"}


def render(tmp_path, home=None, **inputs):
    render_component(COMPONENT, {"power": FULL, **inputs}, tmp_path, ["en"], home=home)
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def sensors(pkg):
    """{entity id: (its configuration, the block's variables)} of every template sensor."""
    return {s["default_entity_id"]: (s, block) for block in pkg["template"] for s in block.get("sensor", [])}


def _datetime(value, default=None):
    if isinstance(value, datetime):
        return value
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value, timezone.utc)
    try:
        return datetime.fromisoformat(str(value))
    except ValueError:
        return default


def _local(value):
    return value.replace(tzinfo=ZONE) if value.tzinfo is None else value.astimezone(ZONE)


def evaluate(template, states, this=None, now=NOW, areas=None, stands=None, **extra):
    """states: {entity_id: (state, {attributes}[, last_updated[, last_reported]])}. areas: {area id: name}. stands: {entity id: area id}. The rendered text, as Home Assistant's templates give it."""
    env = jinja2.Environment(extensions=["jinja2.ext.loopcontrols", "jinja2.ext.do"], undefined=jinja2.StrictUndefined)
    missing = object()

    def as_float(value, default=missing):
        try:
            return float(value)
        except (TypeError, ValueError):
            if default is missing:
                raise
            return default

    def is_number(value):
        try:
            return abs(float(value)) < float("inf")
        except (TypeError, ValueError):
            return False

    env.filters.update(float=as_float, is_number=is_number, as_datetime=_datetime, as_local=_local,
                       as_timestamp=lambda v, d=None: _local(_datetime(v)).timestamp() if _datetime(v) else d,
                       timestamp_custom=lambda v, f, local=True: datetime.fromtimestamp(v, ZONE).strftime(f))
    env.tests["number"] = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    env.tests["datetime"] = lambda v: isinstance(v, datetime)

    class States:
        """`states('a.b')`, `states['a.b'].last_changed` and `states.a.b.last_updated`, `.last_reported`."""
        def __call__(self, entity):
            return states.get(entity, ("unknown", {}))[0]

        def __getitem__(self, entity):
            return {"last_changed": states[entity][2]}

        def __getattr__(self, domain):
            return {e.split(".")[1]: {"last_updated": s[2], "last_reported": s[-1]} for e, s in states.items() if e.split(".")[0] == domain and len(s) > 2}

    areas, stands = areas or {}, stands or {}
    glob = {
        "states": States(),
        "areas": lambda: list(areas),
        "area_id": stands.get,
        "area_name": lambda lookup: areas.get(stands.get(lookup, lookup)),
        "state_attr": lambda e, a: states.get(e, ("unknown", {}))[1].get(a),
        "is_state": lambda e, s: states.get(e, ("unknown", {}))[0] == s,
        "has_value": lambda e: states.get(e, ("unknown", {}))[0] not in ("unknown", "unavailable"),
        "is_number": is_number,
        "now": lambda: now,
        "utcnow": lambda: now.astimezone(timezone.utc),
        "as_datetime": _datetime,
        "as_local": _local,
        "as_timestamp": env.filters["as_timestamp"],
        "today_at": lambda t="0:00": now.replace(hour=int(t.split(":")[0]), minute=int(t.split(":")[1]), second=0, microsecond=0),
        "timedelta": timedelta,
        "this": this,
        "none": None,
        "true": True,
        "false": False,
        **extra,
    }
    return env.from_string(str(template)).render(**glob).strip()


def native(text):
    """A rendered template as Home Assistant's native types."""
    try:
        value = ast.literal_eval(text)
    except (ValueError, SyntaxError):
        return text
    # A number in another notation than digits and a point (4e-05) stays a text; inside a list or a mapping it does not.
    if isinstance(value, (int, float, complex)) and not isinstance(value, bool) and not re.match(r"^[+-]?(?!0\d)\d*(?:\.\d*)?$", text):
        return text
    return value


def live(pkg, states, now=NOW):
    """The states after every state-based template sensor settled: {entity id: (state, attributes)}."""
    world = dict(states)
    for _ in range(5):
        before = dict(world)
        for eid, (sensor, block) in sensors(pkg).items():
            if "triggers" in block:
                continue
            attributes = {k: native(evaluate(v, world, now=now)) for k, v in sensor.get("attributes", {}).items()}
            attributes["unit_of_measurement"] = sensor.get("unit_of_measurement")
            ok = "availability" not in sensor or evaluate(sensor["availability"], world, now=now) == "True"
            world[eid] = (evaluate(sensor["state"], world, now=now) if ok else "unavailable", attributes)
        if world == before:
            return world
    raise AssertionError("the sensors never settle")


def readings(home=None, solar=None, battery=None, grid=None, level=None):
    given = {"sensor.load": home, "sensor.pv": solar, "sensor.bat": battery, "sensor.grid": grid}
    world = {e: (str(v), W) for e, v in given.items() if v is not None}
    if level is not None:
        world["sensor.soc"] = (str(level), {"unit_of_measurement": "%"})
    return world


def number(world, name):
    return float(world[f"sensor.energy_{name}"][0])


@pytest.mark.parametrize("home, solar, battery, expected", [
    (640, 2100, -900, (640, 0, 0)),    # the sun covers the home, the battery charges
    (1000, 300, 500, (300, 500, 200)),
    (500, 0, -2000, (0, 0, 500)),      # charging from the grid is not the home's use
    (0, 100, 0, (0, 0, 0)),
])
def test_split(tmp_path, home, solar, battery, expected):
    world = live(render(tmp_path), readings(home, solar, battery, grid=home - solar - battery, level=78))
    assert tuple(number(world, f"home_from_{s}") for s in ("solar", "battery", "grid")) == expected


def test_signs_and_units(tmp_path):
    pkg = render(tmp_path, power={**FULL, "battery_positive": "charging", "grid_positive": "selling"})
    world = live(pkg, {**readings(1000, 300, level=50),
                       "sensor.bat": ("-0.5", {"unit_of_measurement": "kW"}), "sensor.grid": ("0.3", {"unit_of_measurement": "kW"})})
    assert number(world, "battery_power") == 500
    assert number(world, "grid_power") == -300
    assert world["sensor.energy_battery_power"][1]["source"] == "sensor.bat"
    assert world["sensor.energy_battery_power"][1]["sign"] == -1
    assert world["sensor.energy_grid_power"][1]["sign"] == -1
    assert world["sensor.energy_home_power"][1]["sign"] == 1


def test_missing_grid_is_calculated(tmp_path):
    pkg = render(tmp_path, power={k: v for k, v in FULL.items() if k != "grid"})
    world = live(pkg, readings(1000, 300, 200, level=50))
    assert number(world, "grid_power") == 500
    assert world["sensor.energy_grid_power"][1]["basis"] == "calculated"
    assert world["sensor.energy_grid_power"][1]["source"] is None


def test_missing_home_is_calculated(tmp_path):
    pkg = render(tmp_path, power={k: v for k, v in FULL.items() if k != "home"})
    world = live(pkg, readings(None, 300, 200, 500, level=50))
    assert number(world, "home_power") == 1000
    assert world["sensor.energy_home_power"][1]["basis"] == "calculated"


def test_a_missing_reading_is_unavailable(tmp_path):
    world = live(render(tmp_path), {**readings(1000, None, 200, 500, level=50), "sensor.pv": ("unavailable", W)})
    for name in ("solar_power", "home_from_solar", "home_from_battery", "home_from_grid", "main_source"):
        assert world[f"sensor.energy_{name}"][0] == "unavailable", name
    assert number(world, "home_power") == 1000


def test_a_flat_with_one_meter(tmp_path):
    pkg = render(tmp_path, power={"grid": "sensor.grid"})
    assert set(sensors(pkg)) == {"sensor.energy_grid_power", "sensor.energy_home_power",
                                 "sensor.energy_home_from_grid", "sensor.energy_main_source"}
    world = live(pkg, readings(grid=350))
    assert number(world, "home_power") == number(world, "home_from_grid") == 350
    assert world["sensor.energy_main_source"][0] == "grid"


@pytest.mark.parametrize("home, solar, battery, main", [
    (0, 100, 0, "none"), (1000, 700, 300, "solar"), (1000, 100, 800, "battery"), (1000, 100, 100, "grid")])
def test_main_source(tmp_path, home, solar, battery, main):
    world = live(render(tmp_path), readings(home, solar, battery, home - solar - battery, level=50))
    assert world["sensor.energy_main_source"][0] == main


@pytest.mark.parametrize("power", [
    {}, {"solar": "sensor.pv"}, {"grid": "not an entity"},
    {**FULL, "battery_positive": "up"}, {**FULL, "grid_positive": "up"}])
def test_invalid_power_fails_render(tmp_path, power):
    with pytest.raises(RenderError, match="energy: power"):
        render(tmp_path, power=power)


def test_counters_of_the_day(tmp_path):
    pkg = render(tmp_path, today={"used": "sensor.used", "bought": "sensor.bought"})
    world = live(pkg, {**readings(1, 1, 1, 1, level=1), "sensor.used": ("8.4", {"unit_of_measurement": "kWh"}),
                       "sensor.bought": ("2500", {"unit_of_measurement": "Wh"})})
    assert number(world, "used_today") == 8.4
    assert number(world, "bought_today") == 2.5
    assert "sensor.energy_solar_today" not in world
    config = sensors(pkg)["sensor.energy_used_today"][0]
    assert (config["device_class"], config["state_class"], config["unit_of_measurement"]) == ("energy", "total_increasing", "kWh")


def test_every_entity_is_marked(tmp_path):
    pkg = render(tmp_path, today={"used": "sensor.used"})
    world = live(pkg, readings(1000, 300, 200, 500, level=50))
    for eid, (sensor, _) in sensors(pkg).items():
        assert eid == f"sensor.{sensor['unique_id']}", eid
        assert world[eid][1]["component"] == "energy", eid
        assert world[eid][1]["basis"] in ("measured", "calculated"), eid


def test_nothing_is_switched(tmp_path):
    pkg = render(tmp_path, today={"used": "sensor.used"})
    assert not {"automation", "script", "rest_command", "shell_command"} & set(pkg)

    def keys(node):
        if isinstance(node, dict):
            for k, v in node.items():
                yield k
                yield from keys(v)
        elif isinstance(node, list):
            for v in node:
                yield from keys(v)
    assert not {"action", "actions", "service", "sequence"} & set(keys(pkg["template"]))


# --- price, cost and what sold energy is worth ------------------------------------------------------

HOME = {"energy": {"price": "sensor.price"}}
PRICE = {"currency": "PLN"}
AHEAD = {"entity": "sensor.tariff", "attribute": "prices", "time": "time", "value": "price"}


def priced(price=1.0, unit="PLN/kWh", **power):
    given = {"home": 1000, "solar": 0, "battery": 0, "grid": 1000, "level": 50, **power}
    return {**readings(**given), "sensor.price": (str(price), {"unit_of_measurement": unit}), "sun.sun": ("above_horizon", {})}


@pytest.mark.parametrize("grid, rate", [(2000, 2.2), (-500, 0)])
def test_price_now_and_rate(tmp_path, grid, rate):
    pkg = render(tmp_path, HOME, price=PRICE)
    world = live(pkg, priced(1.10, grid=grid))
    assert number(world, "price_now") == 1.10
    assert number(world, "cost_rate") == rate
    config = sensors(pkg)
    assert config["sensor.energy_price_now"][0]["unit_of_measurement"] == "PLN/kWh"
    assert config["sensor.energy_cost_rate"][0]["unit_of_measurement"] == "PLN/h"


@pytest.mark.parametrize("price, unit, expected", [
    (450, "PLN/MWh", 0.45), (0.0012, "EUR/Wh", 1.2), (32.5, "ct/kWh", 0.325), (62, "gr/kWh", 0.62), (90, "øre/kWh", 0.9), (30, "p/kWh", 0.3),
    (30, "¢/kWh", 0.3), (30, "Cent/kWh", 0.3), (0.9, None, 0.9), (0.9, "PLN", 0.9)])
def test_price_units(tmp_path, price, unit, expected):
    world = live(render(tmp_path, HOME, price=PRICE), priced(price, unit))
    assert number(world, "price_now") == pytest.approx(expected)


def test_an_unknown_price_unit_is_unavailable(tmp_path):
    world = live(render(tmp_path, HOME, price=PRICE), priced(1, "PLN/m³"))
    assert world["sensor.energy_price_now"][0] == world["sensor.energy_cost_rate"][0] == "unavailable"


@pytest.mark.parametrize("selling, expected", [
    ({"mode": "none"}, 0), (None, 0), ({"mode": "net_metering", "factor": 0.8}, 0.8),
    ({"mode": "price", "price": "sensor.rce", "factor": 1.23}, 0.369)])
def test_sell_value(tmp_path, selling, expected):
    world = {**priced(1.0), "sensor.rce": ("300", {"unit_of_measurement": "PLN/MWh"})}
    pkg = render(tmp_path, HOME, price=PRICE, **({"selling": selling} if selling else {}))
    assert number(live(pkg, world), "sell_value") == pytest.approx(expected)


def slots(world):
    return world["sensor.energy_price_ahead"][1]["prices"]


def ahead(tmp_path, items, now=NOW, unit="PLN/kWh"):
    pkg = render(tmp_path, HOME, price={**PRICE, "ahead": AHEAD})
    return live(pkg, {**priced(), "sensor.tariff": ("1", {"prices": items, "unit_of_measurement": unit})}, now=now)


@pytest.mark.parametrize("write", [
    lambda t: t.isoformat(), lambda t: t.astimezone(timezone.utc).isoformat(),
    lambda t: t.replace(tzinfo=None).isoformat(sep=" "), lambda t: t])
@pytest.mark.parametrize("minutes", [15, 30, 60])
def test_price_ahead_shapes(tmp_path, write, minutes):
    items = [{"time": write(NOW + timedelta(minutes=minutes * i)), "price": 1 + i} for i in range(4)]
    world = ahead(tmp_path, items)
    got = slots(world)
    assert [s["price"] for s in got] == [1, 2, 3, 4]
    assert datetime.fromisoformat(got[0]["start"]) == NOW
    assert datetime.fromisoformat(got[0]["end"]) == NOW + timedelta(minutes=minutes)
    assert datetime.fromisoformat(got[-1]["end"]) == NOW + timedelta(minutes=4 * minutes)
    assert number(world, "price_ahead") == pytest.approx(4 * minutes / 60, abs=0.1)


def test_price_ahead_drops_past_slots_and_sorts(tmp_path):
    items = [{"time": (NOW + timedelta(hours=h)).isoformat(), "price": h} for h in (2, -3, 0, 1, -1)]
    assert [s["price"] for s in slots(ahead(tmp_path, items, now=NOW + timedelta(minutes=20)))] == [0, 1, 2]


@pytest.mark.parametrize("write", [
    lambda t: t.isoformat(), lambda t: t.astimezone(timezone.utc).isoformat(), lambda t: t])
@pytest.mark.parametrize("day, hours", [(datetime(2027, 3, 28, tzinfo=ZONE), 23), (datetime(2027, 10, 31, tzinfo=ZONE), 25)])
def test_price_ahead_keeps_every_hour_when_the_clocks_change(tmp_path, write, day, hours):
    first = day.timestamp()
    items = [{"time": write(datetime.fromtimestamp(first + 3600 * h, ZONE)), "price": h} for h in range(hours)]
    got = slots(ahead(tmp_path, items, now=day))
    assert [s["price"] for s in got] == list(range(hours))
    assert [datetime.fromisoformat(s["start"]).timestamp() for s in got] == [first + 3600 * h for h in range(hours)]
    assert datetime.fromisoformat(got[-1]["end"]).timestamp() == first + 3600 * hours


def test_price_ahead_uses_the_unit_of_its_list(tmp_path):
    assert slots(ahead(tmp_path, [{"time": NOW.isoformat(), "price": 450}], unit="PLN/MWh"))[0]["price"] == 0.45


@pytest.mark.parametrize("items", [[], None, [{"time": "soon", "price": 1}, {"price": 2}, {"time": NOW.isoformat(), "price": None}],
                                   [{"time": (NOW - timedelta(hours=30 - h)).isoformat(), "price": 1} for h in range(24)]])
def test_a_list_without_future_prices_is_empty(tmp_path, items):
    world = ahead(tmp_path, items)
    assert slots(world) == []
    assert number(world, "price_ahead") == 0


def test_constant_price_has_no_price_ahead(tmp_path):
    assert "sensor.energy_price_ahead" not in sensors(render(tmp_path, HOME, price=PRICE))


def test_cost_is_one_meter_per_sensor_then_a_sum(tmp_path):
    pkg = render(tmp_path, HOME, price=PRICE, cost={"bought": ["sensor.day_cost", "sensor.night_cost"], "sold": ["sensor.back"]})
    meters = pkg["utility_meter"]
    assert len(meters) == 9
    assert {(m["source"], m["cycle"]) for m in meters.values()} == {
        (s, c) for s in ("sensor.day_cost", "sensor.night_cost", "sensor.back") for c in ("daily", "weekly", "monthly")}
    today = [f"sensor.{k}" for k, m in meters.items() if m["cycle"] == "daily" and m["source"] != "sensor.back"]
    since = {"last_reset": "2026-06-15T00:00:00+02:00"}
    world = {**priced(), today[0]: ("1.5", since), today[1]: ("2.0", since)}
    assert number(live(pkg, world), "cost_today") == 3.5
    assert live(pkg, {**world, today[1]: ("unavailable", {})})["sensor.energy_cost_today"][0] == "unavailable"
    config = sensors(pkg)["sensor.energy_cost_today"][0]
    assert (config["state_class"], config["device_class"], config["unit_of_measurement"]) == ("total", "monetary", "PLN")
    assert evaluate(config["last_reset"], world) == since["last_reset"]
    assert "sensor.energy_sold_value_month" in sensors(pkg)


def test_without_a_price_no_cost_and_no_advice(tmp_path):
    pkg = render(tmp_path, cost={"bought": ["sensor.day_cost"]}, today={"bought": "sensor.b", "sold": "sensor.s"})
    assert "utility_meter" not in pkg
    names = {e.removeprefix("sensor.energy_") for e in sensors(pkg)}
    assert not {n for n in names if n.startswith(("price", "sell", "cost", "advice"))}
    assert {"bought_today", "sold_today"} <= names


def test_solar_offline_at_night_counts_as_zero(tmp_path):
    pkg = render(tmp_path)
    offline = {**readings(500, None, 200, 300, level=50), "sensor.pv": ("unavailable", W)}
    night = live(pkg, {**offline, "sun.sun": ("below_horizon", {})})
    assert number(night, "solar_power") == 0
    assert night["sensor.energy_solar_power"][1]["basis"] == "calculated"
    assert number(night, "home_from_battery") == 200
    # it stops before sunset and wakes after sunrise: a low sun counts as dark, a high one does not
    low, high = (live(pkg, {**offline, "sun.sun": ("above_horizon", {"elevation": e})}) for e in (4.2, 25))
    assert number(low, "solar_power") == 0 and low["sensor.energy_solar_power"][1]["basis"] == "calculated"
    assert high["sensor.energy_solar_power"][0] == "unavailable"
    assert live(pkg, {**offline, "sun.sun": ("above_horizon", {})})["sensor.energy_solar_power"][0] == "unavailable"


@pytest.mark.parametrize("bad, message", [
    ({"selling": {"mode": "price"}}, "selling.price"), ({"selling": {"mode": "swap"}}, "selling.mode"),
    ({"selling": {"mode": "net_metering", "factor": "most"}}, "selling.factor"),
    ({"price": {**PRICE, "ahead": {"entity": "sensor.p"}}}, "price.ahead"), ({"price": {}}, "price.currency"),
    ({"cost": {"bought": "sensor.cost"}}, "cost.bought"), ({"cost": {"bougth": []}}, "cost.bougth")])
def test_invalid_price_fails_render(tmp_path, bad, message):
    with pytest.raises(RenderError, match=f"energy: {message}"):
        render(tmp_path, HOME, **{"price": PRICE, **bad})


def test_lists_stay_out_of_the_recorder(tmp_path):
    pkg = render(tmp_path, HOME, price={**PRICE, "ahead": AHEAD})
    assert "sensor.energy_price_ahead" in pkg["recorder"]["exclude"]["entities"]


def test_every_id_is_used_once(tmp_path):
    """The full home: sold energy (kWh) and what it brought (money) are two entities."""
    pkg = render(tmp_path, HOME, price={**PRICE, "ahead": AHEAD}, cost={"bought": ["sensor.a"], "sold": ["sensor.b"]},
                 today={"used": "sensor.u", "solar": "sensor.s", "bought": "sensor.i", "sold": "sensor.e"})
    ids = [s["unique_id"] for b in pkg["template"] for s in b["sensor"]] + [s["unique_id"] for s in pkg["sensor"]] + list(pkg["utility_meter"])
    assert sorted(ids) == sorted(set(ids))
    config = {i: s for b in pkg["template"] for s in b["sensor"] for i in [s["unique_id"]]}
    assert config["energy_sold_today"]["unit_of_measurement"] == "kWh"
    assert config["energy_sold_value_today"]["unit_of_measurement"] == "PLN"


def test_a_measured_entity_names_its_source(tmp_path):
    """The charts read the source's history for the time before this component was installed."""
    pkg = render(tmp_path, HOME, price=PRICE, today={"used": "sensor.used"})
    given = {i: s["attributes"].get("source") for i, (s, _) in sensors(pkg).items()}
    assert given["sensor.energy_battery_level"] == "sensor.soc"
    assert given["sensor.energy_used_today"] == "sensor.used"


HOME_PRICE = {"energy": {"price": "sensor.tariff"}}


def test_fixed_price_levels_and_the_meter_are_attributes_the_cards_read(tmp_path):
    found = sensors(render(tmp_path, home=HOME_PRICE, measured_by="inverter", price={"currency": "PLN", "cheap_below": 0.8}))
    price = found["sensor.energy_price_now"][0]["attributes"]
    assert price["cheap_below"] == "{{ 0.8 }}" and "dear_from" not in price
    assert found["sensor.energy_home_power"][0]["attributes"]["measured_by"] == "inverter"
    assert sensors(render(tmp_path))["sensor.energy_home_power"][0]["attributes"]["measured_by"] == "meter"


@pytest.mark.parametrize("inputs", [
    {"measured_by": "guess"}, {"price": {"currency": "PLN", "dear_from": 1}}, {"price": {"currency": "PLN", "cheap_below": 2, "dear_from": 1}},
    {"price": {"currency": "PLN", "cheap_below": "0.8"}}])
def test_wrong_levels_or_meter_are_refused(tmp_path, inputs):
    with pytest.raises(RenderError):
        render(tmp_path, home=HOME_PRICE, **inputs)


WASHER = {"id": "washer", "entity": "sensor.washer", "unless": {"entity": "sensor.washer_phase", "states": ["anticrease"]}}
OVEN = {"id": "oven", "label": "Oven", "entity": "sensor.oven_power", "above": 50}


def appliances(pkg, world, before=None, now=NOW):
    """The trigger-based sensor of the appliances, as one pass writes it: (state, appliances)."""
    if before is not None:
        world = {**world, "sensor.energy_appliances": ("0", {"appliances": before})}
    block = next(b for b in pkg["template"] if any(s["unique_id"] == "energy_appliances" for s in b.get("sensor", [])))
    found = native(evaluate(block["variables"]["appliances"], world, now=now))
    return evaluate(block["sensor"][0]["state"], world, now=now, appliances=found), found


@pytest.mark.parametrize("washer, phase, oven, running", [
    ("running", "wash", "1800", ["washer", "oven"]), ("idle", "wash", "2", []), ("running", "anticrease", "50", []),
    ("unavailable", "unavailable", "unavailable", []), ("running", "unknown", "0", ["washer"])])
def test_which_appliances_run(tmp_path, washer, phase, oven, running):
    pkg = render(tmp_path, appliances=[WASHER, OVEN])
    state, found = appliances(pkg, {"sensor.washer": (washer, {}), "sensor.washer_phase": (phase, {}), "sensor.oven_power": (oven, W)})
    assert [a["id"] for a in found if a["running"]] == running
    assert int(state) == len(running)
    assert [a["label"] for a in found] == [None, "Oven"]


def test_since_when_an_appliance_runs_and_when_it_was_done(tmp_path):
    pkg = render(tmp_path, appliances=[{**WASHER, "stopped": ["idle"]}])
    found = None
    seen = []
    for minute, washer, phase in [(0, "running", "wash"), (20, "running", "spin"), (30, "unavailable", "unavailable"),
                                  (31, "running", "spin"), (50, "running", "anticrease"), (55, "end_of_cycle", "wash"), (80, "running", "wash"), (90, "idle", "wash")]:
        now = NOW + timedelta(minutes=minute)
        found = appliances(pkg, {"sensor.washer": (washer, {}), "sensor.washer_phase": (phase, {})}, found, now)[1]
        minutes = [None if found[0][k] is None else round((datetime.fromisoformat(found[0][k]) - NOW).total_seconds() / 60) for k in ("since", "finished")]
        seen.append((found[0]["running"], *minutes))
    assert seen == [(True, 0, None), (True, 0, None), (False, 0, None),   # lost for a minute: not an end
                    (True, 0, None), (False, None, 50), (False, None, 50), (True, 80, None),
                    (False, None, None)]                                   # stopped by hand: nothing is done


@pytest.mark.parametrize("bad", [
    {"id": "washer"}, {"id": "Washer!", "entity": "sensor.a"}, {**OVEN, "running": ["on"]}, {**OVEN, "above": "50"}, {**WASHER, "unless": {"entity": "sensor.a"}}, {**WASHER, "stopped": "idle"}])
def test_a_wrong_appliance_is_refused(tmp_path, bad):
    with pytest.raises(RenderError):
        render(tmp_path, appliances=[bad])


def test_the_phase_of_a_running_appliance(tmp_path):
    pkg = render(tmp_path, appliances=[{**WASHER, "phase": "sensor.washer_phase"}, OVEN])
    def phase(washer, value):
        return [a["phase"] for a in appliances(pkg, {"sensor.washer": (washer, {}), "sensor.washer_phase": (value, {}), "sensor.oven_power": ("2000", W)})[1]]
    assert phase("running", "rinse") == ["rinse", None]
    assert phase("running", "unknown") == [None, None]
    assert phase("idle", "spin") == [None, None], "it keeps its last phase after the end"


def test_when_a_running_appliance_will_be_done(tmp_path):
    pkg = render(tmp_path, appliances=[{**WASHER, "ends": "sensor.washer_end"}, OVEN])
    def ends(washer, value):
        return [a["ends"] for a in appliances(pkg, {"sensor.washer": (washer, {}), "sensor.washer_phase": ("wash", {}), "sensor.washer_end": (value, {}), "sensor.oven_power": ("2000", W)})[1]]
    assert ends("running", "2026-06-15T11:05:00+00:00") == ["2026-06-15T11:05:00+00:00", None]
    assert ends("running", "unknown") == [None, None]
    assert ends("idle", "2026-06-15T11:05:00+00:00") == [None, None]


def test_an_appliance_that_does_not_report_by_itself_is_asked_while_it_runs(tmp_path):
    asked = {**WASHER, "ends": "sensor.washer_end", "phase": "sensor.washer_phase", "refresh": True}
    auto, = render(tmp_path / "a", appliances=[asked, OVEN])["automation"]
    assert {"trigger": "time_pattern", "minutes": "/5"} in auto["triggers"]
    step, = auto["actions"]
    assert step["then"][0]["action"] == "homeassistant.update_entity"
    assert step["then"][0]["target"]["entity_id"] == "sensor.washer_end", "one reading is enough, the device answers with all"
    condition, = step["if"]
    for state, wanted in (("running", True), ("idle", False), ("unavailable", False)):
        assert native(evaluate(condition["value_template"], {"sensor.washer": (state, {}), "sensor.washer_phase": ("anticrease", {})})) is wanted
    assert "automation" not in render(tmp_path / "b", appliances=[WASHER, OVEN])


@pytest.mark.parametrize("bad", [{**WASHER, "refresh": "yes"}, {**OVEN, "refresh": True}])
def test_a_wrong_refresh_is_refused(tmp_path, bad):
    with pytest.raises(RenderError):
        render(tmp_path, appliances=[bad])


def test_without_appliances_there_is_no_entity(tmp_path):
    assert "sensor.energy_appliances" not in sensors(render(tmp_path))


GREEN = {"power": "sensor.green", "given_total": "sensor.green_out", "taken_total": "sensor.green_in", "phases": ["sensor.g1", "sensor.g2", "sensor.g3"]}
METERS = {"green": GREEN, "grid": {"bought_total": "sensor.grid_in", "sold_total": "sensor.grid_out", "voltages": ["sensor.u1"]}}


def test_the_green_meter_becomes_entities(tmp_path):
    pkg = render(tmp_path, meters=METERS)
    found = sensors(pkg)
    assert pkg["utility_meter"]["energy_meter_green_given_today"] == {
        "name": "Energy meter green given today", "unique_id": "energy_meter_green_given_today", "source": "sensor.green_out", "cycle": "daily"}
    power = found["sensor.energy_green_power"][0]
    assert power["attributes"]["source"] == "sensor.green"
    assert float(evaluate(power["state"], {"sensor.green": ("-0.4", {"unit_of_measurement": "kW"})})) == -400
    taken = found["sensor.energy_green_taken_today"][0]
    assert float(evaluate(taken["state"], {"sensor.energy_meter_green_taken_today": ("1500", {"unit_of_measurement": "Wh"})})) == 1.5
    refs = {k: native(evaluate(found["sensor.energy_meters"][0]["attributes"][k], {})) for k in ("grid", "green")}
    assert refs == {"grid": {"bought_total": "sensor.grid_in", "sold_total": "sensor.grid_out", "phases": [], "voltages": ["sensor.u1"]},
                    "green": {"given_total": "sensor.green_out", "taken_total": "sensor.green_in", "phases": GREEN["phases"], "voltages": []}}


def test_what_else_a_meter_reads_goes_to_its_tile(tmp_path):
    more = {**{k: [f"sensor.{k}_{i}" for i in (1, 2, 3)] for k in ("currents", "apparent", "reactive", "factors")},
            **{k: f"sensor.{k}" for k in ("apparent_total", "reactive_total", "factor_total", "frequency", "demand_max", "neutral_max", "reactive_in_total", "reactive_out_total")}}
    found = sensors(render(tmp_path, meters={"green": {**GREEN, **more}, "grid": more}))["sensor.energy_meters"][0]["attributes"]
    assert native(evaluate(found["grid"], {})) == {**more, "phases": [], "voltages": []}
    assert native(evaluate(found["green"], {})) == {**{k: v for k, v in GREEN.items() if k != "power"}, **more, "voltages": []}


def test_a_green_meter_wired_the_other_way_round(tmp_path):
    power = sensors(render(tmp_path, meters={"green": {**GREEN, "power_positive": "taking"}}))["sensor.energy_green_power"][0]
    assert float(evaluate(power["state"], {"sensor.green": ("-700", W)})) == 700
    assert power["attributes"]["sign"] == "{{ -1 }}"


@pytest.mark.parametrize("grid, green, active", [
    (1355, -167, "grid"), (-900, 1600, "green"), (90, 720, "green"), (720, 90, "grid"),
    (1800, -1790, "none"),          # the grid only charges the battery
    (-900, 890, "none"), (5, 3, "none"), ("unavailable", 700, "None"), (300, "unknown", "None")])
def test_which_meter_feeds_the_home(tmp_path, grid, green, active):
    state = sensors(render(tmp_path, meters=METERS))["sensor.energy_meters"][0]["state"]
    assert evaluate(state, {"sensor.energy_grid_power": (str(grid), W), "sensor.energy_green_power": (str(green), W)}).strip() == active


def test_without_a_second_meter_there_is_no_entity_of_it(tmp_path):
    pkg = render(tmp_path)
    assert not [i for i in sensors(pkg) if "green" in i or "meters" in i]
    assert "utility_meter" not in pkg


def test_the_meters_of_cost_and_of_the_green_meter_stand_together(tmp_path):
    pkg = render(tmp_path, home=HOME_PRICE, price={"currency": "PLN"}, cost={"bought": ["sensor.a"]}, meters=METERS)
    assert {"energy_meter_bought_1_today", "energy_meter_green_given_today", "energy_meter_green_taken_today"} <= set(pkg["utility_meter"])


@pytest.mark.parametrize("bad", [
    {"meters": {"grid": METERS["grid"]}}, {"meters": {"green": {"power": "sensor.green"}}}, {"meters": {"green": {**GREEN, "power_positive": "buying"}}},
    {"meters": {"green": {**GREEN, "phases": "sensor.g1"}}}, {"meters": {"green": {**GREEN, "phases": ["a.b"] * 4}}}, {"meters": {"green": {**GREEN, "volts": []}}},
    {"meters": {"green": {**GREEN, "currents": "sensor.i"}}}, {"meters": {"green": {**GREEN, "frequency": ["sensor.f"]}}},
    {"meters": METERS, "power": {"home": "sensor.load"}}])
def test_wrong_meters_are_refused(tmp_path, bad):
    with pytest.raises(RenderError):
        render(tmp_path, **bad)


# --- the solar forecast as one list (SPEC-107) --------------------------------------------------------

def forecast_of(tmp_path, states, now=NOW, **forecast):
    """(state, hours) of sensor.energy_solar_forecast, or None while it is unavailable."""
    pkg = render(tmp_path, forecast={"entity": "sensor.day0", "tomorrow": "sensor.day1", "later": ["sensor.day2"], "attribute": "steps", **forecast})
    sensor, block = sensors(pkg)["sensor.energy_solar_forecast"]
    hours = native(evaluate(block["variables"]["hours"], states, now=now))
    if evaluate(sensor["availability"], states, now=now, hours=hours) != "True":
        return None
    assert "sensor.energy_solar_forecast" in pkg["recorder"]["exclude"]["entities"]
    return native(evaluate(sensor["state"], states, now=now, hours=hours)), native(evaluate(sensor["attributes"]["hours"], states, hours=hours))


def moment(day, hour, minute=0):
    return NOW.replace(day=15 + day, hour=hour, minute=minute)


def test_the_forecasts_of_all_days_are_one_list(tmp_path):
    states = {f"sensor.day{d}": ("9", {"steps": {moment(d, h).isoformat(): 500 * (d + 1) * (h == 12) for h in (13, 12)}}) for d in range(3)}
    state, hours = forecast_of(tmp_path, states, shape="map", unit="Wh")
    assert state == 0.5
    assert [h["kwh"] for h in hours] == [0.5, 0, 1, 0, 1.5, 0]
    assert [h["start"] for h in hours] == [int(moment(d, h).timestamp()) for d in range(3) for h in (12, 13)]
    assert forecast_of(tmp_path, states, now=moment(1, 0, 1), shape="map", unit="Wh")[0] == 1     # the state is the day's


def test_a_missing_today_is_unknown_not_zero(tmp_path):
    states = {"sensor.day0": ("unavailable", {}), "sensor.day1": ("9", {"steps": {moment(1, 12).isoformat(): 500}})}
    state, hours = forecast_of(tmp_path, states, shape="map", unit="Wh")
    assert (state, [h["kwh"] for h in hours]) == (None, [0.5])


@pytest.mark.parametrize("unit, value, kwh", [("kW", 2, 1), ("W", 2000, 1), ("kWh", 2, 2)])
def test_a_forecast_as_a_list_of_half_hours(tmp_path, unit, value, kwh):
    steps = [{"at": moment(0, 12, m).isoformat(), "pv": value} for m in (0, 30)] + [{"at": moment(0, 13).isoformat(), "pv": 0}, {"at": "never", "pv": 1}, {"at": moment(0, 14).isoformat()}]
    # The same day in two lists counts once.
    states = {"sensor.day0": ("9", {"steps": steps}), "sensor.day1": ("9", {"steps": steps})}
    state, hours = forecast_of(tmp_path, states, unit=unit, time="at", value="pv")
    assert [h["kwh"] for h in hours] == [kwh, kwh, 0]
    assert state == 2 * kwh


def test_without_a_forecast_nothing_is_said(tmp_path):
    assert forecast_of(tmp_path, {"sensor.day0": ("unavailable", {})}, shape="map", unit="Wh") is None
    assert "sensor.energy_solar_forecast" not in sensors(render(tmp_path))
    for later in ("sensor.x", [], ["not an entity"]):
        with pytest.raises(RenderError, match="energy: forecast.later"):
            render(tmp_path, forecast={"entity": "sensor.a", "attribute": "x", "shape": "map", "later": later})


def test_the_forecast_leaves_the_other_sensors_as_they_were(tmp_path):
    """A comment or a line that slips into the template before it would become that sensor's state."""
    forecast = {"entity": "sensor.a", "tomorrow": "sensor.b", "attribute": "x", "shape": "map"}
    for given in ({}, {"advice": {"loads": []}}, {"appliances": [{"id": "washer", "entity": "sensor.washer", "running": ["run"]}]},
                  {"meters": {"green": {"power": "sensor.green", "power_positive": "giving", "given_total": "sensor.given", "taken_total": "sensor.taken"},
                              "grid": {"bought_total": "sensor.in", "sold_total": "sensor.out"}}}, {"today": {"used": "sensor.used"}}):
        without, with_it = sensors(render(tmp_path, HOME, price=PRICE, **given)), sensors(render(tmp_path, HOME, price=PRICE, forecast=forecast, **given))
        assert set(with_it) - set(without) == {"sensor.energy_solar_forecast", "sensor.energy_solar_forecast_so_far"}
        assert {k: with_it[k][0] for k in without} == {k: v[0] for k, v in without.items()}


def test_the_peak_power_of_the_panels(tmp_path):
    forecast = {"entity": "sensor.a", "attribute": "x", "shape": "map"}
    told = lambda **more: sensors(render(tmp_path, forecast={**forecast, **more}))["sensor.energy_solar_forecast"][0]["attributes"].get("peak_power")
    assert told(peak_power=6400) == 6400
    assert told() is None
    for bad in (0, -5, "6.4 kW", True):
        with pytest.raises(RenderError, match="energy: forecast.peak_power"):
            told(peak_power=bad)


def test_the_weather_and_the_provider_of_the_forecast(tmp_path):
    forecast = {"entity": "sensor.a", "attribute": "x", "shape": "map"}
    told = lambda **more: sensors(render(tmp_path, forecast={**forecast, **more}))["sensor.energy_solar_forecast"][0]["attributes"]
    full = told(weather="sensor.sky", provider="Open-Meteo: \"solar\"")
    assert (full["source"], full["weather"], full["provider"]) == ("sensor.a", "sensor.sky", "Open-Meteo: \"solar\"")
    assert not {"weather", "provider"} & set(told())
    for bad in ({"weather": "the sky"}, {"provider": ""}, {"provider": 5}, {"provider": "{{ 1 }}"}):
        with pytest.raises(RenderError, match="energy: forecast"):
            told(**bad)


# --- the forecast of the day's beginning, counted up for the statistics (SPEC-114) ----------------------

SO_FAR, SOLAR = "sensor.energy_solar_forecast_so_far", "sensor.energy_solar_forecast"


def so_far(tmp_path, now, solar=None, own=None):
    """(state, the kept rows) as the sensor would have them, or None while it is unavailable."""
    pkg = render(tmp_path, forecast={"entity": "sensor.day0", "attribute": "x", "shape": "map"})
    sensor, block = sensors(pkg)[SO_FAR]
    assert SO_FAR not in pkg["recorder"]["exclude"]["entities"]
    states = {e: ("1", {"hours": rows}) for e, rows in ((SOLAR, solar), (SO_FAR, own)) if rows is not None}
    kept = native(evaluate(block["variables"]["kept"], states, now=now))
    if evaluate(sensor["availability"], states, now=now, kept=kept) != "True":
        return None
    return float(evaluate(sensor["state"], states, now=now, kept=kept)), kept


def rows_of(day, **kwh):
    return [{"start": int(moment(day, int(h[1:])).timestamp()), "kwh": v} for h, v in kwh.items()]


def test_the_days_first_forecast_is_kept_and_counted_up(tmp_path):
    first, newer = rows_of(0, h10=0.5, h11=1, h12=0.25), rows_of(0, h10=0.1, h11=0.1, h12=0.1)
    assert so_far(tmp_path, moment(0, 0), first + rows_of(1, h10=9)) == (0, first)
    assert so_far(tmp_path, moment(0, 10), newer, first)[0] == 0.5          # the running hour counts from its start
    assert so_far(tmp_path, moment(0, 11, 59), newer, first)[0] == 1.5
    assert so_far(tmp_path, moment(0, 23), newer, first) == (1.75, first)


def test_rows_shorter_than_an_hour_count_in_their_own_hour(tmp_path):
    rows = [{"start": int(moment(0, h, m).timestamp()), "kwh": 1.0} for h in (10, 11) for m in (0, 30)]
    assert [so_far(tmp_path, moment(0, h), rows, rows)[0] for h in (9, 10, 11, 12)] == [0, 2, 4, 4]


def test_a_new_day_takes_a_new_forecast_and_nothing_is_invented(tmp_path):
    old, new = rows_of(0, h10=0.5), rows_of(1, h10=2)
    assert so_far(tmp_path, moment(1, 0), old + new, old) == (0, new)
    assert so_far(tmp_path, moment(1, 0), old, old) is None                 # tomorrow is not known yet
    assert so_far(tmp_path, moment(1, 9)) is None


def test_the_kept_forecast_is_a_counter_of_the_day(tmp_path):
    sensor, _ = sensors(render(tmp_path, forecast={"entity": "sensor.day0", "attribute": "x", "shape": "map"}))[SO_FAR]
    assert (sensor["state_class"], sensor["device_class"], sensor["unit_of_measurement"]) == ("total", "energy", "kWh")
    assert _datetime(evaluate(sensor["last_reset"], {}, now=moment(0, 15))) == moment(0, 0)


# ---- The home's tariffs (SPEC-116). The prices are invented.
RATE = {"from": "2026-01-01", "until": "2026-12-31", "price": {"dear": 1.0, "cheap": 0.5}, "on_all": 0.01, "fixed": 30}
ZONED = {"id": "two", "name": "Two \"zones\" {{ 1 }}", "source": "invented", "rates": [RATE],
         "zones": [{"id": "dear", "days": ["working"], "hours": [[6, 21]]}, {"id": "cheap"}]}
FLAT = {"id": "one", "name": "One", "source": "invented", "zones": [{"id": "all"}], "rates": [{**RATE, "price": {"all": 0.8}, "fixed": 10}]}
TARIFFS = {"meter": {"bought": "sensor.meter_in"}, "current": "two", "list": [ZONED, FLAT]}


def with_tariffs(tmp_path, **changes):
    return render(tmp_path, HOME, price=PRICE, tariffs={**TARIFFS, **changes})


def test_tariffs_reach_the_card(tmp_path):
    pkg = with_tariffs(tmp_path)
    state, attributes = live(pkg, {})["sensor.energy_tariffs"]
    assert (state, attributes["component"], attributes["current"], attributes["currency"]) == ("two", "energy", "two", "PLN")
    assert attributes["clock"] == "wall"
    assert attributes["selling"] == {"mode": "none"}
    assert attributes["meter"] == {"bought": "sensor.meter_in"}
    assert attributes["holidays"] == {"dates": [], "easter_days": []}
    assert attributes["list"] == [ZONED, FLAT]
    assert "sensor.energy_tariffs" in pkg["recorder"]["exclude"]["entities"]


def test_net_metering_with_its_store_reaches_the_card(tmp_path):
    selling = {"mode": "net_metering", "factor": 0.8, "period_months": 6,
               "store": {"as_of": "2026-06-30", "lots": [{"month": "2026-05", "zone": "dear", "kwh": 120}, {"month": "2026-06", "kwh": 80}]}}
    pkg = with_tariffs(tmp_path, selling=selling, meter={"bought": "sensor.meter_in", "sold": "sensor.meter_out"})
    assert live(pkg, {})["sensor.energy_tariffs"][1]["selling"] == selling


def test_no_tariffs_no_entity(tmp_path):
    pkg = render(tmp_path, HOME, price=PRICE)
    assert "sensor.energy_tariffs" not in live(pkg, {})
    assert "sensor.energy_tariffs" not in pkg["recorder"]["exclude"]["entities"]


def zoned(**changes):
    return {"list": [{**ZONED, **changes}, FLAT]}


def test_a_zone_may_have_other_hours_by_season(tmp_path):
    zones = [{"id": "dear", "months": [4, 5, 6, 7, 8, 9], "hours": [[6, 15], [17, 22]]}, {"id": "dear", "hours": [[6, 13], [15, 22]]}, {"id": "cheap"}]
    pkg = with_tariffs(tmp_path, **zoned(zones=zones))
    assert live(pkg, {})["sensor.energy_tariffs"][1]["list"][0]["zones"] == zones


def test_every_card_is_loaded():
    meta = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    named = set(re.findall(r"custom:(energy-[a-z]+-card)", str(meta["provides"])))
    loaded = {Path(c).stem for c in meta["artifacts"]["dashboard_cards"]}
    assert "energy-tariff-card" in named and named <= loaded


def rated(**changes):
    return zoned(rates=[{**RATE, **changes}])


NET = {"mode": "net_metering", "factor": 0.8, "period_months": 6}
BOTH = {"bought": "sensor.meter_in", "sold": "sensor.meter_out"}


@pytest.mark.parametrize("bad, message", [
    ({"current": "three"}, "tariffs.current"),
    ({"clock": "summer"}, "tariffs.clock"),
    ({"meter": {}}, "tariffs.meter needs bought"),
    ({"list": []}, "tariffs.list"),
    ({"list": [ZONED, {**FLAT, "id": "two"}]}, r"tariffs.list\[1\].id two is there twice"),
    (zoned(zones=[{"id": "dear", "hours": [[6, 21]]}, {"id": "cheap", "days": ["holiday"]}]), r"tariffs.list\[0\].zones: the last"),
    (zoned(zones=[{"id": "dear", "days": ["monday"]}, {"id": "cheap"}]), r"tariffs.list\[0\].zones\[0\].days"),
    (zoned(zones=[{"id": "dear", "hours": [[21, 6]]}, {"id": "cheap"}]), r"tariffs.list\[0\].zones\[0\].hours"),
    (zoned(zones=[{"id": "dear", "hours": [[6, 25]]}, {"id": "cheap"}]), r"tariffs.list\[0\].zones\[0\].hours"),
    (zoned(zones=[{"id": "dear", "months": [13]}, {"id": "cheap"}]), r"tariffs.list\[0\].zones\[0\].months"),
    (rated(price={"dear": 1.0}), r"tariffs.list\[0\].rates\[0\].price needs cheap"),
    (rated(price={"dear": 1.0, "cheap": 0.5, "night": 0.1}), r"tariffs.list\[0\].rates\[0\].price.night"),
    (rated(until="2025-12-31"), r"tariffs.list\[0\].rates\[0\].until"),
    (rated(until="31.12.2026"), r"tariffs.list\[0\].rates\[0\].until"),
    (rated(until="2026-02-30"), r"tariffs.list\[0\].rates\[0\].until"),
    (zoned(rates=[RATE, {**RATE, "from": "2026-12-01", "until": "2027-12-31"}]), r"tariffs.list\[0\].rates\[1\].from"),
    ({"selling": {"mode": "net_metering", "period_months": 6}, "meter": BOTH}, "tariffs.selling needs factor"),
    ({"selling": {**NET, "period_months": 5}, "meter": BOTH}, "tariffs.selling.period_months"),
    ({"selling": {**NET, "factor": 1.2}, "meter": BOTH}, "tariffs.selling.factor"),
    ({"selling": NET}, "tariffs.meter needs sold"),
    ({"selling": {**NET, "store": {"as_of": "2026-06-30", "lots": [{"month": "2026-06", "zone": "night", "kwh": 1}]}}, "meter": BOTH}, r"tariffs.selling.store.lots\[0\].zone"),
])
def test_wrong_tariffs_are_refused(tmp_path, bad, message):
    with pytest.raises(RenderError, match=f"energy: {message}"):
        with_tariffs(tmp_path, **bad)


def test_tariffs_need_a_currency(tmp_path):
    with pytest.raises(RenderError, match="energy: price.currency is needed"):
        render(tmp_path, tariffs=TARIFFS)


def test_what_the_battery_takes(tmp_path):
    pkg = render(tmp_path)
    for battery, takes in [(-900, 900), (900, 0), (0, 0)]:
        assert number(live(pkg, readings(1000, 0, battery, grid=1000 - battery, level=50)), "battery_charge_power") == takes
    s, _ = sensors(pkg)["sensor.energy_battery_charge_power"]
    assert (s["device_class"], s["state_class"], s["unit_of_measurement"]) == ("power", "measurement", "W")
    assert "sensor.energy_battery_charge_power" not in sensors(render(tmp_path, power={"solar": "sensor.sun", "grid": "sensor.grid"}))


# ---- What was bought in each zone since midnight.
ZONES = "sensor.energy_bought_by_zone_today"


def zone_pass(pkg, now, meter, before=None):
    """One pass, as Home Assistant keeps it: (state, attributes)."""
    sensor, block = sensors(pkg)[ZONES]
    states = {"sensor.meter_in": (str(meter), {"unit_of_measurement": "kWh"}), **({ZONES: before} if before else {})}
    if any(evaluate(c["value_template"], states, now=now) != "True" for c in block["conditions"]):
        return before
    bought = native(evaluate(block["variables"]["bought"], states, now=now))
    return evaluate(sensor["state"], states, now=now, bought=bought), {k: native(evaluate(v, states, now=now, bought=bought)) for k, v in sensor["attributes"].items()}


def at(*moment):
    return datetime(*moment, tzinfo=ZONE)


def test_each_zone_takes_what_came_in_its_hours(tmp_path):
    pkg = with_tariffs(tmp_path)
    said = zone_pass(pkg, at(2026, 12, 30, 5, 59), 100)
    assert said[1]["zones"] == {"dear": 0, "cheap": 0}, "the first pass only reads the meter"
    said = zone_pass(pkg, at(2026, 12, 30, 6, 0), 101, said)
    assert said[1]["zones"] == {"dear": 0, "cheap": 1}, "what came until the full hour is the ending zone's"
    said = zone_pass(pkg, at(2026, 12, 30, 6, 1), 101.5, said)
    said = zone_pass(pkg, at(2026, 12, 30, 21, 1), 101.75, said)
    assert (float(said[0]), said[1]["zones"], said[1]["zone"]) == (1.75, {"dear": 0.5, "cheap": 1.25}, "cheap")
    said = zone_pass(pkg, at(2026, 12, 31, 0, 0), 102, said)
    assert said[1]["zones"]["cheap"] == 1.5, "the last minute belongs to the day before"
    assert zone_pass(pkg, at(2026, 12, 31, 0, 1), 102.1, said)[1]["zones"] == {"dear": 0, "cheap": 0.1}


def test_a_silent_or_new_meter_and_a_reload_do_no_harm(tmp_path):
    pkg = with_tariffs(tmp_path)
    said = zone_pass(pkg, at(2026, 12, 30, 7, 1), 101, zone_pass(pkg, at(2026, 12, 30, 7, 0), 100))
    assert zone_pass(pkg, at(2026, 12, 30, 7, 2), "unavailable", said) == said
    assert zone_pass(pkg, at(2026, 12, 30, 7, 2), 3, said)[1]["zones"]["dear"] == 1
    gone = ("unavailable", {})
    assert zone_pass(pkg, at(2026, 12, 30, 7, 2), 102, gone) == gone


def test_a_false_zero_of_the_meter_adds_nothing(tmp_path):
    pkg = with_tariffs(tmp_path)
    said = zone_pass(pkg, at(2026, 12, 30, 7, 1), 20001, zone_pass(pkg, at(2026, 12, 30, 7, 0), 20000))
    said = zone_pass(pkg, at(2026, 12, 30, 7, 2), 0, said)
    assert zone_pass(pkg, at(2026, 12, 30, 7, 3), 20001.5, said)[1]["zones"] == {"dear": 1.5, "cheap": 0}


def test_a_gap_over_midnight_is_not_counted_as_today(tmp_path):
    pkg = with_tariffs(tmp_path)
    said = zone_pass(pkg, at(2026, 12, 29, 22, 1), 101, zone_pass(pkg, at(2026, 12, 29, 22, 0), 100))
    said = zone_pass(pkg, at(2026, 12, 30, 7, 0), 109, said)
    assert said[1]["zones"] == {"dear": 0, "cheap": 0}
    assert zone_pass(pkg, at(2026, 12, 30, 7, 1), 109.5, said)[1]["zones"] == {"dear": 0.5, "cheap": 0}


@pytest.mark.parametrize("moment, zone", [
    ((2026, 12, 30, 12), "dear"), ((2026, 12, 26, 12), "cheap"), ((2026, 12, 27, 12), "cheap"),
    ((2026, 11, 11, 12), "cheap"), ((2026, 4, 6, 12), "cheap"), ((2026, 6, 4, 12), "cheap"), ((2026, 6, 5, 12), "dear"),
])
def test_free_days_are_the_last_zones(tmp_path, moment, zone):
    pkg = with_tariffs(tmp_path, holidays={"dates": ["11-11"], "easter_days": [1, 60]})
    assert zone_pass(pkg, at(*moment, 30), 1)[1]["zone"] == zone


@pytest.mark.parametrize("clock, zone", [("wall", "dear"), ("winter", "cheap")])
def test_a_meter_that_keeps_winter_time_changes_an_hour_later_in_summer(tmp_path, clock, zone):
    assert zone_pass(with_tariffs(tmp_path, clock=clock), at(2026, 7, 1, 6, 30), 1)[1]["zone"] == zone
    assert zone_pass(with_tariffs(tmp_path, clock=clock), at(2026, 12, 30, 6, 30), 1)[1]["zone"] == "dear"
