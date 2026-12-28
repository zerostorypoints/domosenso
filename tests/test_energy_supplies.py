"""SPEC-115, stage 2: what a kWh costs at each place where sources mix, and what is in the battery."""
from datetime import timedelta

import pytest
from domosenso_render import RenderError
from test_energy_render import NOW, PRICE, evaluate, live, native, readings, render, sensors

GRID, SUN = 1.19, 0
W, KW = {"unit_of_measurement": "W"}, {"unit_of_measurement": "kW"}
OWN = "sensor.energy_battery_content_price"
CONTENT = {"charged_from": "one", "power": "sensor.bat"}


def flow(source, *entities, factor=None):
    return {"from": source, "power": {"sum": [{"entity": f"sensor.{e}", **({"factor": factor} if factor else {})} for e in entities]}}


def supply(id, *fed_by):
    return {"id": id, "name": id.title(), "fed_by": list(fed_by)}


ONE = supply("one", flow("grid", "g"), flow("solar", "s"))
STORE = supply("two", flow("battery", "bat"))


def package(tmp_path, supplies=(ONE,), battery=None, **inputs):
    energy = {"price": "sensor.price", "supplies": list(supplies)}
    return render(tmp_path, {"energy": energy | ({"battery": battery} if battery else {})}, price=PRICE, **inputs)


def world(grid_price=GRID, **watts):
    says = {f"sensor.{k}": ("unavailable", {}) if v is None else v if isinstance(v, tuple) else (str(v), W) for k, v in watts.items()}
    return {"sensor.energy_price_now": ("unavailable", {}) if grid_price is None else (str(grid_price), {}), "sensor.energy_sell_value": (str(SUN), {}), **says}


def step(pkg, states, before=None, now=NOW):
    """One pass: {entity id: {"state", "attributes"}}, as Home Assistant keeps it."""
    block = next(b for _, b in sensors(pkg).values() if "supply" in b.get("variables", {}))
    seen = {**states, **{e: (s["state"], s["attributes"]) for e, s in (before or {}).items()}}
    if not all(evaluate(c["value_template"], seen, now=now) == "True" for c in block.get("conditions", [])):
        return before
    supply = native(evaluate(block["variables"]["supply"], seen, now=now))
    say = lambda text: evaluate(text, seen, now=now, supply=supply)
    return {s["default_entity_id"]: {
        "state": say(s["state"]) if say(s.get("availability", "True")) == "True" else "unavailable",
        "attributes": {k: native(say(v)) if isinstance(v, str) else v for k, v in s["attributes"].items()}} for s in block["sensor"]}


def price(pkg, states, id="one", before=None):
    said = step(pkg, states, before)[f"sensor.energy_supply_{id}_price"]
    return (None if said["state"] == "unavailable" else pytest.approx(float(said["state"])), said["attributes"]["mix"])


def mix(grid=0, solar=0, battery=0):
    return {"grid": grid, "solar": solar, "battery": battery}


@pytest.mark.parametrize("watts, want", [
    pytest.param({"g": 500, "s": 0}, (1.19, mix(100)), id="grid alone"),
    pytest.param({"g": 300, "s": 700}, (0.357, mix(30, 70)), id="mixed by power"),
    pytest.param({"g": -400, "s": 700}, (0, mix(0, 100)), id="what flows out is nothing"),
    pytest.param({"g": 0, "s": 0}, (1.19, mix(100)), id="nothing flows in: the grid's price"),
    pytest.param({"g": 300, "s": None}, (None, None), id="a missing reading has no price"),
    pytest.param({"g": ("0.5", KW), "s": 500}, (0.595, mix(50, 50)), id="kW and W"),
    pytest.param({"g": ("500", {"unit_of_measurement": "VA"}), "s": 500}, (None, None), id="another unit"),
    pytest.param({"g": 100, "s": 200}, (0.39667, mix(33, 67)), id="the shares make a hundred"),
])
def test_a_supply(tmp_path, watts, want):
    assert price(package(tmp_path), world(**watts)) == want


def test_the_grids_price_is_missing(tmp_path):
    pkg = package(tmp_path)
    assert price(pkg, world(None, g=300, s=700)) == (None, None)
    assert price(pkg, world(None, g=0, s=700)) == (0, mix(0, 100))


def test_a_factor_and_several_readings(tmp_path):
    pkg = package(tmp_path, [supply("one", flow("grid", "g"), flow("solar", "a", "b", factor=0.5))])
    assert price(pkg, world(g=300, a=600, b=800)) == (0.357, mix(30, 70))


def test_a_supply_fed_by_another(tmp_path):
    for order in (1, -1):
        pkg = package(tmp_path, [ONE, supply("two", flow("one", "x"), flow("solar", "p"))][::order])
        assert price(pkg, world(g=300, s=700, x=600, p=400), "two") == (0.2142, mix(18, 82))


def test_a_silent_supply_that_gives_nothing_does_no_harm(tmp_path):
    pkg = package(tmp_path, [ONE, supply("two", flow("one", "x"), flow("solar", "p"))])
    assert price(pkg, world(g=300, s=None, x=0, p=400), "two") == (0, mix(0, 100))
    assert price(pkg, world(g=300, s=None, x=10, p=400), "two") == (None, None)


def test_two_supplies_that_feed_each_other_take_the_larger_flow(tmp_path):
    pkg = package(tmp_path, [supply("one", flow("grid", "g"), flow("two", "back")), supply("two", flow("one", "x"), flow("solar", "p"))])
    states = world(g=500, back=50, x=600, p=0)
    assert price(pkg, states, "one") == (1.19, mix(100)) and price(pkg, states, "two") == (1.19, mix(100))
    states = world(g=500, back=500, x=50, p=900)
    assert price(pkg, states, "two") == (0, mix(0, 100)) and price(pkg, states, "one") == (0.595, mix(50, 50))
    states = world(g=0, back=100, x=100, p=0)                       # the same both ways, and nothing else
    assert None not in (price(pkg, states, "one")[0], price(pkg, states, "two")[0])


def test_what_a_supply_says(tmp_path):
    pkg = package(tmp_path, [{**ONE, "name": "Rest: {{ 1 }} \"x\""}])
    s, block = sensors(pkg)["sensor.energy_supply_one_price"]
    assert (s["unit_of_measurement"], s["state_class"], s["unique_id"]) == ("PLN/kWh", "measurement", "energy_supply_one_price")
    said = step(pkg, world(g=1, s=0))["sensor.energy_supply_one_price"]["attributes"]
    assert (said["component"], said["id"], said["name"]) == ("energy", "one", 'Rest: {{ 1 }} "x"')
    assert {"trigger": "time_pattern", "minutes": "/1"} in block["triggers"]


def test_a_home_without_supplies_is_one(tmp_path):
    pkg = render(tmp_path, {"energy": {"price": "sensor.price"}}, price=PRICE)
    states = live(pkg, {**readings(home=1000, solar=700, battery=0, grid=300, level=50), "sensor.price": ("1.19", {"unit_of_measurement": "PLN/kWh"}), "sun.sun": ("above_horizon", {})})
    assert price(pkg, states, "home") == (0.357, mix(30, 70))
    assert OWN in step(pkg, states)


def test_without_a_price_there_is_no_supply(tmp_path):
    pkg = render(tmp_path)
    assert not [e for e in sensors(pkg) if "supply" in e or e == OWN]
    with pytest.raises(RenderError, match="supplies needs price"):
        render(tmp_path, {"energy": {"supplies": [ONE]}})


@pytest.mark.parametrize("supplies, battery, text", [
    ([supply("one", flow("absent", "x"))], None, "one is fed by absent"),
    ([supply("one", flow("one", "x"))], None, "one is fed by itself"),
    ([ONE, ONE], None, "one is there twice"),
    ([ONE, supply("home", flow("grid", "g"))], None, "home is the name of the whole home's"),
    ([supply("grid", flow("solar", "g"))], None, "grid is the name of a source"),
    ([ONE, STORE], None, "two is fed by battery: energy.battery needs charged_from"),
    ([ONE, STORE], {**CONTENT, "charged_from": "absent"}, "battery.charged_from absent"),
    ([supply("a", flow("b", "x")), supply("b", flow("c", "x")), supply("c", flow("a", "x"))], None, "a, b, c feed each other in a ring"),
])
def test_what_does_not_fit_is_refused(tmp_path, supplies, battery, text):
    with pytest.raises(RenderError, match=text):
        package(tmp_path, supplies, battery)


# --- what is in the battery -----------------------------------------------------------------------------------------------------------------------------

def passes(pkg, states, minutes, before=None, now=NOW, every=1):
    for _ in range(int(minutes / every)):
        now += timedelta(minutes=every)
        before = step(pkg, states, before, now)
    return before, now


def held(said):
    a = said[OWN]["attributes"]
    return a["kwh"], a["money"]


@pytest.fixture
def store(tmp_path):
    return package(tmp_path, [ONE, STORE], CONTENT)


def test_a_night_charge_costs_the_night_price_and_its_losses(store):
    said, now = passes(store, world(0.59, g=5000, s=0, bat=0), 1)
    said, now = passes(store, world(0.59, g=5000, s=0, bat=-5000), 120, said, now, every=4)
    assert held(said) == (pytest.approx(10, abs=0.1), pytest.approx(5.9, abs=0.05))
    assert float(said[OWN]["state"]) == pytest.approx(0.694, abs=0.001) and said[OWN]["attributes"]["efficiency"] == 0.85
    said, now = passes(store, world(1.19, g=0, s=0, bat=1000), 1, said, now)
    assert price(store, world(1.19, g=0, s=0, bat=1000), "two", said) == (pytest.approx(0.694, abs=0.001), mix(battery=100))
    said, now = passes(store, world(1.19, g=0, s=0, bat=5000), 101, said, now)
    assert held(said) == (pytest.approx(0.08, abs=0.01), pytest.approx(0.046, abs=0.01))          # 8.43 kWh came out of 9.92


def test_a_sun_charge_is_free_and_a_mixed_one_is_not(store):
    said, now = passes(store, world(g=0, s=5000, bat=0), 1)
    said, now = passes(store, world(g=0, s=5000, bat=-5000), 60, said, now)
    assert held(said) == (pytest.approx(5), 0) and float(said[OWN]["state"]) == 0
    said, now = passes(store, world(g=2500, s=2500, bat=-5000), 60, said, now)
    assert held(said) == (pytest.approx(10), pytest.approx(5 * 1.19 / 2))


def test_the_battery_is_not_charged_from_itself(tmp_path):
    pkg = package(tmp_path, [supply("one", flow("grid", "g"), flow("battery", "noise"))], CONTENT)
    said, now = passes(pkg, world(1, g=1000, noise=1000, bat=0), 1)
    said, _ = passes(pkg, world(1, g=1000, noise=1000, bat=-1000), 60, said, now)
    assert held(said) == (pytest.approx(1), pytest.approx(1))


def test_ten_cycles_leave_nothing(store):
    said, now = passes(store, world(g=6000, s=0, bat=0), 1)
    for _ in range(10):
        said, now = passes(store, world(g=6000, s=0, bat=-6000), 60, said, now, every=5)
        said, now = passes(store, world(g=0, s=0, bat=6000), 55, said, now, every=5)
    assert held(said) == (0, 0)
    assert float(said[OWN]["state"]) == pytest.approx(1.19 / 0.85, abs=0.001)            # empty and giving: what the last one cost


def test_a_gap_over_five_minutes_adds_nothing(store):
    said, now = passes(store, world(g=6000, s=0, bat=0), 1)
    said, now = passes(store, world(g=6000, s=0, bat=-6000), 180, said, now, every=180)
    assert held(said) == (0, 0)
    said, _ = passes(store, world(g=6000, s=0, bat=-6000), 5, said, now, every=5)
    assert held(said)[0] == pytest.approx(0.5)


def test_a_silent_battery_and_a_price_unknown(store):
    said, now = passes(store, world(g=6000, s=0, bat=0), 1)
    said, now = passes(store, world(g=6000, s=0, bat=-6000), 60, said, now)
    before = held(said)
    said, now = passes(store, world(g=6000, s=0, bat=None), 5, said, now)
    assert held(said) == before and said["sensor.energy_supply_two_price"]["state"] == "unavailable"
    said, now = passes(store, world(None, g=6000, s=0, bat=-6000), 10, said, now)         # charged at a price nobody knows: the average stays
    assert held(said)[1] / held(said)[0] == pytest.approx(1.19)


LEVEL = {**CONTENT, "level": "sensor.soc", "capacity": 10}


def soc(percent):
    return {"sensor.soc": (str(percent), {"unit_of_measurement": "%"})}


def test_the_first_content_is_assumed_until_it_is_used_up(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], LEVEL)
    said, now = passes(pkg, {**world(g=0, s=0, bat=0), **soc(50)}, 1)
    assert held(said) == (5, pytest.approx(5 * 1.19)) and said[OWN]["attributes"]["assumed"] is True
    said, now = passes(pkg, {**world(g=0, s=0, bat=5000), **soc(20)}, 48, said, now)
    assert said[OWN]["attributes"]["assumed"] is True
    said, now = passes(pkg, {**world(g=0, s=0, bat=5000), **soc(0)}, 6, said, now)
    assert said[OWN]["attributes"]["assumed"] is False


def test_its_price_at_the_start_may_be_entered(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], {**LEVEL, "start_price": 0.8})
    assert held(passes(pkg, {**world(g=0, s=0, bat=0), **soc(50)}, 1)[0]) == (5, 4)


def test_the_level_corrects_the_kwh_once_a_day_and_not_the_price(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], LEVEL)
    said, now = passes(pkg, {**world(g=0, s=0, bat=0), **soc(50)}, 1)
    said, now = passes(pkg, {**world(g=0, s=0, bat=0), **soc(40)}, 60, said, now)
    assert held(said)[0] == 5
    said, _ = passes(pkg, {**world(g=0, s=0, bat=0), **soc(40)}, 1, said, now + timedelta(days=1))
    assert held(said) == (4, pytest.approx(4 * 1.19))
    said, _ = passes(pkg, {**world(g=0, s=0, bat=0), "sensor.soc": ("unavailable", {})}, 1, said, now + timedelta(days=2))
    assert held(said)[0] == 4


@pytest.mark.parametrize("into, out, want", [(99, 80, 0.85), (100, 80, 0.8), (1000, 990, 0.99), (1000, 1100, 1), (1000, 100, 0.6), (None, 80, 0.85)])
def test_the_efficiency_is_that_of_its_own_counters(tmp_path, into, out, want):
    pkg = package(tmp_path, [ONE, STORE], {**LEVEL, "charged_total": "sensor.into", "discharged_total": "sensor.out"})
    totals = {"sensor.into": (str(into) if into else "unavailable", {"unit_of_measurement": "kWh"}), "sensor.out": (str(out), {"unit_of_measurement": "kWh"})}
    assert step(pkg, {**world(g=0, s=0, bat=0), **soc(0), **totals})[OWN]["attributes"]["efficiency"] == want


def test_silent_counters_leave_the_efficiency_as_it_was(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], {**CONTENT, "start_price": 1, "charged_total": "sensor.into", "discharged_total": "sensor.out"})
    says = lambda into, out: {"sensor.into": (into, {"unit_of_measurement": "kWh"}), "sensor.out": (out, {"unit_of_measurement": "kWh"})}
    said, now = passes(pkg, {**world(g=0, s=0, bat=0), **says("1000", "950")}, 1)
    was = said[OWN]["state"]
    for pair in (("unavailable", "unavailable"), ("1000", "unavailable"), ("unknown", "950")):
        said, now = passes(pkg, {**world(g=0, s=0, bat=0), **says(*pair)}, 1, said, now)
        assert said[OWN]["state"] == was and said[OWN]["attributes"]["efficiency"] == 0.95


def test_a_battery_whose_power_above_zero_charges(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], {**CONTENT, "positive": "charging"})
    said, now = passes(pkg, world(g=6000, s=0, bat=0), 1)
    assert held(passes(pkg, world(g=6000, s=0, bat=6000), 60, said, now)[0])[0] == pytest.approx(6)


def test_no_pass_before_the_account_is_restored(store):
    said, now = passes(store, world(g=6000, s=0, bat=0), 1)
    lost = {**said, OWN: {"state": "unavailable", "attributes": {}}}
    assert step(store, world(g=6000, s=0, bat=0), lost, now) == lost


# ---- Stage 3: how much of a kWh came from the sun, directly or through the battery.
def green(pkg, states, id="one", before=None):
    said = step(pkg, states, before)[f"sensor.energy_supply_{id}_green"]["state"]
    return None if said == "unavailable" else pytest.approx(float(said), abs=0.01)


@pytest.mark.parametrize("watts, want", [
    pytest.param({"g": 500, "s": 0}, 0, id="grid alone"),
    pytest.param({"g": 300, "s": 700}, 70, id="mixed by power"),
    pytest.param({"g": -400, "s": 700}, 100, id="what flows out is nothing"),
    pytest.param({"g": 0, "s": 0}, 0, id="nothing flows in: the next kWh is the grid's"),
    pytest.param({"g": 300, "s": None}, None, id="a missing reading has no share"),
    pytest.param({"g": 100, "s": 200}, 66.67, id="two decimals"),
])
def test_how_green_a_supply_is(tmp_path, watts, want):
    assert green(package(tmp_path), world(**watts)) == want


def test_a_missing_price_does_not_hide_the_sun(tmp_path):
    assert green(package(tmp_path), world(None, g=300, s=700)) == 70


def test_a_supply_fed_by_another_takes_its_share(tmp_path):
    for order in (1, -1):
        pkg = package(tmp_path, [ONE, supply("two", flow("one", "x"), flow("solar", "p"))][::order])
        assert green(pkg, world(g=300, s=700, x=600, p=400), "two") == 82


def test_a_home_no_sun_feeds_has_no_share(tmp_path):
    pkg = package(tmp_path, [supply("one", flow("grid", "g"))])
    assert not [e for e in sensors(pkg) if e.endswith("_green")]


def test_what_a_share_says(tmp_path):
    s, _ = sensors(package(tmp_path))["sensor.energy_supply_one_green"]
    assert (s["unit_of_measurement"], s["state_class"], s["unique_id"]) == ("%", "measurement", "energy_supply_one_green")
    assert (s["attributes"]["component"], s["attributes"]["id"]) == ("energy", "one")


def share(said):
    return said[OWN]["attributes"]["green"]


def charge(pkg, minutes, before=None, now=NOW, **watts):
    """That long in a flow; the first pass only looks at the clock."""
    if before is None:
        before, now = passes(pkg, world(**{**watts, "bat": 0}), 1)
    return passes(pkg, world(**watts), minutes, before, now)


def test_a_battery_charged_half_by_the_sun(store):
    said, now = charge(store, 60, g=0, s=5000, bat=-5000)
    said, now = charge(store, 60, said, now, g=5000, s=0, bat=-5000)
    assert share(said) == pytest.approx(50)
    said, now = passes(store, world(g=0, s=0, bat=1000), 1, said, now)
    assert float(said["sensor.energy_supply_two_green"]["state"]) == pytest.approx(50)


def test_a_battery_charged_at_night_is_not_green(store):
    said, now = charge(store, 60, g=5000, s=0, bat=-5000)
    said, now = passes(store, world(g=0, s=9000, bat=1000), 1, said, now)
    assert share(said) == 0 and float(said["sensor.energy_supply_two_green"]["state"]) == 0


def test_a_battery_whose_content_nobody_knows_has_no_share(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], CONTENT)
    assert green(pkg, world(None, g=0, s=0, bat=1000), "two") is None


def test_ten_cycles_leave_nothing_green(store):
    said, now = None, NOW
    for _ in range(10):
        said, now = charge(store, 60, said, now, g=0, s=5000, bat=-5000)
        said, now = charge(store, 60, said, now, g=0, s=0, bat=6000)
    memory = said[OWN]["attributes"]["memory"]
    assert memory["kwh"] == memory["green"] == 0 and memory["share"] == pytest.approx(1)


def test_an_unknown_source_charges_at_the_batterys_own_share(store):
    said, now = charge(store, 60, g=0, s=5000, bat=-5000)
    said, _ = charge(store, 60, said, now, g=300, s=None, bat=-5000)
    assert share(said) == pytest.approx(100)


def test_an_account_from_before_goes_on(store):
    said, now = charge(store, 60, g=5000, s=0, bat=-5000)
    was = said[OWN]["attributes"]["memory"]
    said[OWN]["attributes"]["memory"] = {k: v for k, v in was.items() if k not in ("green", "share", "green_left")}
    after, now = passes(store, world(g=0, s=0, bat=0), 1, said, now)
    memory = after[OWN]["attributes"]["memory"]
    assert [memory[k] for k in ("kwh", "money", "avg")] == [was[k] for k in ("kwh", "money", "avg")]
    assert share(after) == 0 and after[OWN]["attributes"]["green_assumed"] is True
    after, _ = passes(store, world(g=0, s=0, bat=6000), 60, after, now)
    assert after[OWN]["attributes"]["green_assumed"] is False


def test_the_level_corrects_the_kwh_and_not_the_share(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], LEVEL)
    said, now = passes(pkg, {**world(g=0, s=5000, bat=0), **soc(0)}, 1)
    said, now = passes(pkg, {**world(g=0, s=5000, bat=-5000), **soc(0)}, 60, said, now)
    said, _ = passes(pkg, {**world(g=0, s=0, bat=0), **soc(20)}, 1, said, now + timedelta(days=1))
    assert held(said)[0] == 2 and share(said) == pytest.approx(100) and said[OWN]["attributes"]["memory"]["green"] == pytest.approx(2)


def home(pkg, states, before=None):
    said = step(pkg, states, before)["sensor.energy_home_green"]["state"]
    return None if said == "unavailable" else pytest.approx(float(said), abs=.02)


def test_the_homes_share_is_that_of_what_its_places_use(tmp_path):
    pkg = package(tmp_path, [ONE, supply("two", flow("grid", "g2"), flow("solar", "s2"))])
    assert home(pkg, world(g=0, s=1000, g2=1000, s2=0)) == 50
    assert home(pkg, world(g=0, s=0, g2=0, s2=0)) == 0
    assert home(pkg, world(g=0, s=1000, g2=None, s2=0)) is None
    assert home(pkg, world(g=-900, s=1000, g2=300, s2=0)) == 25          # 900 of the sun are sold


def test_what_charges_the_battery_is_not_the_homes_use(tmp_path):
    """The sun goes into the battery while the rest of the home buys: nothing the home uses comes from the sun."""
    isle = supply("isle", flow("solar", "s"), flow("battery", "bat"))
    pkg = package(tmp_path, [supply("rest", flow("grid", "g")), isle], {"charged_from": "isle", "power": "sensor.bat"})
    assert home(pkg, world(g=900, s=800, bat=-800)) == 0
    assert home(pkg, world(g=900, s=1100, bat=-800)) == 25
    assert home(pkg, world(g=900, s=1100, bat=("unavailable", {}))) is None


def test_what_one_place_gives_another_is_used_there(tmp_path):
    pkg = package(tmp_path, [supply("main", flow("grid", "g"), flow("isle", "x")), supply("isle", flow("solar", "s"))])
    assert home(pkg, world(g=500, s=1000, x=500)) == pytest.approx(66.67, abs=.02)          # 1000 of the sun and 500 bought, all used
    assert home(pkg, world(g=500, s=500, x=500)) == 50


def test_the_battery_gives_the_home_what_the_sun_had_charged(tmp_path):
    pkg = package(tmp_path, [ONE, STORE], CONTENT)
    memory = {"kwh": 5, "money": 2, "avg": .4, "left": 0, "green": 2.5, "share": .5, "green_left": 0, "at": NOW.timestamp() - 60, "day": NOW.date().isoformat(), "efficiency": .85}
    assert home(pkg, world(g=600, s=0, bat=400), {OWN: {"state": "0.5", "attributes": {"memory": memory}}}) == 20
