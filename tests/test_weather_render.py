"""SPEC-056: the weather component's wind status.

The package renders; its Home Assistant templates are then evaluated here with a small stand-in for
Home Assistant's template functions (states, state_attr, is_state, now, as_datetime and the float,
is_number filters), so the judgement itself is tested: units, gusts, thresholds, the way down, the
official warning.
"""
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jinja2
import pytest
import yaml
from domosenso_render import render_component

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "components/weather"
NOW = datetime(2026, 11, 18, 0, 30, tzinfo=timezone.utc)


def render(tmp_path, **inputs):
    render_component(COMPONENT, {"weather": "weather.home", **inputs}, tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


class Entity(dict):
    """`this` as Home Assistant passes it: .state and .attributes."""

    def __init__(self, state, attributes=None):
        super().__init__(state=state, attributes=attributes or {})
        self.state, self.attributes = state, attributes or {}


def evaluate(template, states, this=None):
    """states: {entity_id: (state, {attributes})}."""
    env = jinja2.Environment(extensions=["jinja2.ext.loopcontrols"])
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
            float(value)
            return True
        except (TypeError, ValueError):
            return False

    env.filters.update(float=as_float, is_number=is_number)
    env.tests["number"] = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    glob = {
        "states": lambda e: states.get(e, ("unknown", {}))[0],
        "state_attr": lambda e, a: states.get(e, ("unknown", {}))[1].get(a),
        "is_state": lambda e, s: states.get(e, ("unknown", {}))[0] == s,
        "is_state_attr": lambda e, a, v: states.get(e, ("unknown", {}))[1].get(a) == v,
        "now": lambda: NOW,
        "as_datetime": datetime.fromisoformat,
        "none": None,
        "true": True,
        "false": False,
    }
    if this is not None:
        glob["this"] = this
    return env.from_string(template).render(**glob).strip()


@pytest.fixture
def pkg(tmp_path):
    return render(tmp_path, alerts="binary_sensor.meteoalarm", gusts="open_meteo")


def level_sensor(pkg):
    return pkg["template"][0]["sensor"][0]


def world(speed, unit="km/h", gust=None):
    states = {
        "weather.home": ("cloudy", {"wind_speed": speed, "wind_speed_unit": unit, "wind_bearing": 210}),
        "input_number.weather_wind_breezy": ("29.0", {}),
        "input_number.weather_wind_strong": ("39.0", {}),
        "input_number.weather_wind_gale": ("62.0", {}),
        "sensor.weather_wind_gust": (str(gust) if gust is not None else "unavailable", {}),
    }
    return states


def test_package_without_options(tmp_path):
    pkg = render(tmp_path)
    assert "rest" not in pkg
    assert set(pkg["input_number"]) == {"weather_wind_breezy", "weather_wind_strong", "weather_wind_gale"}
    sensor = level_sensor(pkg)
    assert sensor["default_entity_id"] == "sensor.weather_wind_level"
    warning = pkg["template"][1]["binary_sensor"][0]
    assert warning["default_entity_id"] == "binary_sensor.weather_warning"
    assert warning["delay_off"] == {"minutes": 15}


def test_unavailable_until_seeded(pkg):
    availability = level_sensor(pkg)["availability"]
    states = world(20)
    assert evaluate(availability, states) == "False"
    states["input_boolean.weather_wind_seeded"] = ("on", {})
    assert evaluate(availability, states) == "True"
    assert "input_boolean.weather_wind_seeded" in pkg["template"][0]["triggers"][2]["entity_id"]


def test_seed_takes_the_inputs(tmp_path):
    pkg = render(tmp_path, wind_strong=45)
    values = {a["target"]["entity_id"]: a["data"]["value"] for a in pkg["automation"][0]["actions"] if "data" in a}
    assert values == {"input_number.weather_wind_breezy": 29, "input_number.weather_wind_strong": 45,
                      "input_number.weather_wind_gale": 62}


def test_open_meteo_rest_sensor(pkg):
    (rest,) = pkg["rest"]
    assert "api.open-meteo.com" in rest["resource_template"] and "round(2)" in rest["resource_template"]
    assert rest["scan_interval"] == 900
    assert rest["sensor"][0]["unique_id"] == "weather_wind_gust"


@pytest.mark.parametrize("speed, unit, expected", [
    (10, "km/h", "calm"), (29, "km/h", "breezy"), (39, "km/h", "strong"), (62, "km/h", "gale"),
    (8.8, "m/s", "breezy"), (11, "m/s", "strong"), (20, "mph", "breezy"), (25, "mph", "strong"), (34, "kn", "gale"),
])
def test_level_by_speed_and_unit(pkg, speed, unit, expected):
    assert evaluate(level_sensor(pkg)["state"], world(speed, unit)) == expected


@pytest.mark.parametrize("speed, gust, expected", [
    (20, 48.6, "breezy"),   # 48.6 / 1.5 = 32.4
    (20, 58.5, "strong"),   # 39 * 1.5
    (20, 40, "calm"),
    (45, 30, "strong"),     # a lower gust never lowers the level
])
def test_gust_counts_at_one_and_a_half_times(pkg, speed, gust, expected):
    sensor = level_sensor(pkg)
    states = world(speed, gust=gust)
    assert evaluate(sensor["state"], states) == expected
    assert evaluate(sensor["attributes"]["gust"], states) == str(float(gust))


def test_the_entity_s_own_gust_wins(pkg):
    states = world(20, gust=30)
    states["weather.home"][1]["wind_gust_speed"] = 60
    assert evaluate(level_sensor(pkg)["attributes"]["gust"], states) == "60.0"


def test_rises_at_once(pkg):
    assert evaluate(level_sensor(pkg)["state"], world(65), Entity("breezy")) == "gale"


def test_falls_one_step_only_after_fifteen_minutes(pkg):
    sensor = level_sensor(pkg)
    states = world(20)  # under 39 * 0.9
    fresh = Entity("strong")
    assert evaluate(sensor["state"], states, fresh) == "strong"
    assert evaluate(sensor["attributes"]["below_since"], states, fresh) == NOW.isoformat()
    early = Entity("strong", {"below_since": (NOW - timedelta(minutes=14)).isoformat()})
    assert evaluate(sensor["state"], states, early) == "strong"
    late = Entity("gale", {"below_since": (NOW - timedelta(minutes=16)).isoformat()})
    assert evaluate(sensor["state"], states, late) == "strong"
    assert evaluate(sensor["attributes"]["below_since"], states, late) == "None"


def test_within_ten_percent_holds(pkg):
    sensor = level_sensor(pkg)
    held = Entity("strong", {"below_since": (NOW - timedelta(hours=1)).isoformat()})
    states = world(36)  # below 39, above 35.1
    assert evaluate(sensor["state"], states, held) == "strong"
    assert evaluate(sensor["attributes"]["below_since"], states, held) == "None"


def test_warning_is_wind_or_any_official_warning(tmp_path):
    pkg = render(tmp_path, warnings={"country": "switzerland", "region": "Basel"})
    state = pkg["template"][1]["binary_sensor"][0]["state"]
    assert pkg["template"][1]["binary_sensor"][0]["default_entity_id"] == "binary_sensor.weather_warning"
    def warn(level, count):
        return evaluate(state, {"sensor.weather_wind_level": (level, {}), "sensor.weather_warnings": (count, {})})
    assert warn("breezy", "0") == "False"
    assert warn("strong", "0") == "True"
    assert warn("calm", "2") == "True"
    assert warn("calm", "unknown") == "False"
    (sensor,) = pkg["command_line"]
    assert sensor["sensor"]["command"] == 'python3 /config/shell/weather_warnings.py "switzerland" "Basel" "en"'
    assert sensor["sensor"]["json_attributes"] == ["warnings"]


def test_without_warnings_no_feed(tmp_path):
    pkg = render(tmp_path)
    assert "command_line" not in pkg
    assert "weather_warnings" not in pkg["template"][1]["binary_sensor"][0]["state"]


@pytest.mark.parametrize("region", ['Ba"sel', "Basel$(x)", "Ba`sel`", "Ba\\sel"])
def test_warnings_refuse_shell_characters(tmp_path, region):
    with pytest.raises(Exception, match="must not contain"):
        render(tmp_path, warnings={"country": "switzerland", "region": region})


def test_direction(pkg):
    states = world(20)
    assert evaluate(level_sensor(pkg)["attributes"]["direction"], states) == "SW"
    states["weather.home"][1]["wind_bearing"] = 350
    assert evaluate(level_sensor(pkg)["attributes"]["direction"], states) == "N"


# --- the producer of home notices (SPEC-078): weather.warning and weather.wind ---------------------

from test_notices_hub import NOW as HUB_NOW, entity, evaluate as run_template  # noqa: E402  the hub's harness
from notices import load_notices, validate_notice  # noqa: E402

NOTICES = "sensor.weather_notices"
STAMP = HUB_NOW.isoformat()
FEED = {"warnings": {"country": "switzerland", "region": "Lakeside"}}
EARLIER = "2026-12-10T08:15:00+01:00"
STORM = {"type": "thunderstorm", "level": "orange", "severity": 3, "event": "Thunderstorm", "headline": "Thunderstorm",
         "onset": "2026-12-10T06:00:00+00:00", "expires": "2026-12-10T20:00:00+00:00"}
BREEZE = {"type": "wind", "level": "yellow", "severity": 2, "event": "Gale force wind", "headline": "Gale force wind",
          "onset": "2026-12-10T06:00:00+00:00", "expires": "2026-12-11T06:00:00+00:00"}


def _producer(package):
    found = [(block, sensor) for block in package["template"] for sensor in block.get("sensor", [])
             if sensor.get("unique_id") == "weather_notices"]
    assert len(found) == 1
    return found[0]


def _sky(level="calm", judged=12.0, count=None, warnings=()):
    """The weather component's own entities as the producer reads them."""
    states = {"sensor.weather_wind_level": (level, {"speed": judged, "gust": None, "judged": judged})}
    if count is not None:
        states["sensor.weather_warnings"] = (count, {"warnings": list(warnings)})
    return states


class Produced(tuple):
    """(state, notices, started, held), compared as a plain tuple; `.levels` is the fifth attribute."""
    levels = {}


def _produce(package, states, this=None, stamp=STAMP):
    """One evaluation: (state, notices, started, held) as Home Assistant stores them, `.levels` beside."""
    _, sensor = _producer(package)
    values = dict(this=this if this is not None else entity(), stamp=stamp)
    attrs = sensor["attributes"]
    *four, levels = (run_template(t, HUB_NOW, states, **values)
                     for t in (sensor["state"], attrs["notices"], attrs["started"], attrs["held"], attrs["levels"]))
    produced = Produced(four)
    produced.levels = levels
    return produced


def _after(previous):
    """`this` after an evaluation that returned `previous`."""
    state, notices, started, held = previous
    return entity(str(state), {"component": "weather", "notices": notices, "started": started, "held": held,
                               "levels": getattr(previous, "levels", {})})


def _at(minutes):
    return (HUB_NOW + timedelta(minutes=minutes)).isoformat()


def _kinds():
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    return load_notices(COMPONENT, manifest, ROOT)


def _valid(notices):
    kinds = _kinds()
    return all(validate_notice(n, kinds) == [] for n in notices)


def test_the_producer_exists_with_and_without_a_feed(tmp_path):
    for inputs, watched in (({}, {"sensor.weather_wind_level"}),
                            (FEED, {"sensor.weather_wind_level", "sensor.weather_warnings"})):
        out = tmp_path / str(len(watched))
        package = render(out, **inputs)
        block, sensor = _producer(package)
        assert sensor["default_entity_id"] == NOTICES and sensor["attributes"]["component"] == "weather"
        assert {"trigger": "homeassistant", "event": "start"} in block["triggers"]
        assert {"trigger": "time_pattern", "minutes": "/1"} in block["triggers"]
        (state_trigger,) = [t for t in block["triggers"] if t["trigger"] == "state"]
        assert set(state_trigger["entity_id"]) == watched
        # It reads only the weather component's own entities.
        named = set(re.findall(r"\b(?:sensor|binary_sensor|input_number|input_boolean|weather|automation|script)\.[a-z0-9_]+",
                               yaml.safe_dump(block)))
        assert named - {NOTICES, "weather.warning", "weather.wind"} == watched  # less its own kind ids
        assert _produce(package, _sky("breezy", count="0" if inputs else None)) == (0, [], {}, {})
    # Without a feed only the wind branch exists: a warnings sensor left over in Home Assistant is not read.
    package = render(tmp_path / "plain", **{})
    state, notices, _, _ = _produce(package, _sky("calm", count="2", warnings=[STORM]))
    assert (state, notices) == (0, [])


@pytest.mark.parametrize("level", ["strong", "gale"])
def test_strong_wind_or_a_gale_raises_weather_wind(tmp_path, level):
    package = render(tmp_path)
    state, notices, started, held = _produce(package, _sky(level, judged=47.6))
    assert state == 1 and started == {"weather.wind": STAMP} and held == {}
    (notice,) = notices
    assert notice["id"] == "weather.wind" and notice["subject"] == {"type": "home", "key": "home"}
    assert (notice["severity"], notice["attention"], notice["certainty"], notice["group"], notice["status"]) == (
        "warning", "glance", "observed", "weather.wind", "active")
    assert notice["because"] == [level]
    assert notice["text"]["vars"] == {"value": 48}
    assert notice["facts"] == [{"role": "wind", "quantity": "wind", "value": 47.6, "unit": "km/h",
                                "entity": "sensor.weather_wind_level"}]
    assert notice["actions"] == [{"id": "open", "type": "open", "page": "climate", "sheet": "warnings"}]
    assert notice["since"] == notice["updated"] == STAMP
    assert notice["time"] == {"stale_after": _at(10)}
    assert _valid(notices)


@pytest.mark.parametrize("level", ["calm", "breezy"])
def test_a_lighter_wind_raises_nothing(tmp_path, level):
    assert _produce(render(tmp_path), _sky(level, judged=30.0)) == (0, [], {}, {})


def test_a_warning_takes_the_most_severe_first(tmp_path):
    package = render(tmp_path, **FEED)
    state, notices, started, _ = _produce(package, _sky("strong", 41.0, "2", [STORM, BREEZE]))
    assert state == 2 and [n["id"] for n in notices] == ["weather.warning", "weather.wind"]
    warning = notices[0]
    assert warning["subject"] == {"type": "home", "key": "home"} and warning["severity"] == "warning"
    assert warning["text"]["vars"] == {"event": "Thunderstorm", "level": "orange"}
    assert warning["because"] == ["orange"]
    assert warning["time"] == {"stale_after": _at(10), "expires": "2026-12-10T20:00:00+00:00"}
    assert "facts" not in warning
    assert warning["actions"] == [{"id": "open", "type": "open", "page": "climate", "sheet": "warnings"}]
    assert started == {"weather.warning": STAMP, "weather.wind": STAMP}
    assert _valid(notices)


def test_a_red_warning_is_critical(tmp_path):
    package = render(tmp_path, **FEED)
    red = {**STORM, "level": "red", "severity": 4, "event": "Severe thunderstorm"}
    _, notices, _, _ = _produce(package, _sky("calm", count="2", warnings=[red, BREEZE]))
    assert [(n["id"], n["severity"]) for n in notices] == [("weather.warning", "critical")]
    assert notices[0]["text"]["vars"] == {"event": "Severe thunderstorm", "level": "red"}
    assert notices[0]["because"] == ["red"]
    assert _valid(notices)
    # Any other level, known or not, is a warning; `because` names only a level the kind declares.
    for level, because in (("yellow", ["yellow"]), ("orange", ["orange"]), ("purple", None), (None, None)):
        _, notices, _, _ = _produce(package, _sky("calm", count="1", warnings=[{**STORM, "level": level}]))
        assert notices[0]["severity"] == "warning" and notices[0].get("because") == because and _valid(notices)


def test_a_red_warning_interrupts(tmp_path):
    package = render(tmp_path, **FEED)
    red = {**STORM, "level": "red", "severity": 4, "event": "Severe thunderstorm"}
    _, notices, _, _ = _produce(package, _sky("gale", 75.0, "2", [red, BREEZE]))
    assert {n["id"]: n["attention"] for n in notices} == {"weather.warning": "interrupt", "weather.wind": "glance"}
    assert _valid(notices)
    for level in ("yellow", "orange", "purple"):
        _, notices, _, _ = _produce(package, _sky("calm", count="1", warnings=[{**STORM, "level": level}]))
        assert [n["attention"] for n in notices] == ["glance"]


def test_a_held_red_warning_is_glance(tmp_path):
    package = render(tmp_path, **FEED)
    red = _produce(package, _sky("calm", count="1", warnings=[{**STORM, "level": "red"}]))
    assert [n["attention"] for n in red[1]] == ["interrupt"]
    held = _produce(package, _sky("calm", count="0", warnings=[]), _after(red), stamp=_at(1))
    (notice,) = held[1]
    assert (notice["id"], notice["attention"], notice["severity"], notice["since"]) == (
        "weather.warning", "glance", "critical", STAMP)
    assert _valid(held[1])


def test_attention_follows_the_level_up_and_down(tmp_path):
    package = render(tmp_path, **FEED)
    red_warning = {**STORM, "level": "red"}
    orange = _produce(package, _sky("calm", count="1", warnings=[STORM]))
    red = _produce(package, _sky("calm", count="1", warnings=[red_warning]), _after(orange), stamp=_at(5))
    assert [(n["attention"], n["since"]) for n in red[1]] == [("interrupt", _at(5))]
    back = _produce(package, _sky("calm", count="1", warnings=[STORM]), _after(red), stamp=_at(9))
    assert [(n["attention"], n["since"]) for n in back[1]] == [("glance", _at(5))]
    # weather_warnings.py lists the most severe first, so the producer (which reads the first) gets
    # [red, orange] for two warnings in effect and raises an interrupt.
    both = _produce(package, _sky("calm", count="2", warnings=[red_warning, STORM]))
    assert [n["attention"] for n in both[1]] == ["interrupt"]


def test_the_warning_kind_allows_an_interrupt():
    kinds = {k["id"]: k for k in yaml.safe_load((COMPONENT / "notices.yaml").read_text(encoding="utf-8"))["kinds"]}
    assert (kinds["weather.warning"]["attention"], kinds["weather.warning"]["revision"]) == ("interrupt", 2)
    assert (kinds["weather.wind"]["attention"], kinds["weather.wind"]["revision"]) == ("glance", 1)


@pytest.mark.parametrize("first, event, expires", [
    ({**STORM, "event": None}, "Thunderstorm", "2026-12-10T20:00:00+00:00"),            # the headline
    ({**STORM, "event": None, "headline": None}, "thunderstorm", "2026-12-10T20:00:00+00:00"),  # the type
    ({**STORM, "expires": None}, "Thunderstorm", None),
    ({**STORM, "expires": "2026-12-10T20:00:00"}, "Thunderstorm", None),                 # no time zone
    ({**STORM, "expires": "tomorrow"}, "Thunderstorm", None),
    ({**STORM, "expires": "2026-12-10T07:00:00+00:00"}, "Thunderstorm", None),           # already past
    ({**STORM, "expires": "2026-12-10T08:00:00+00:00"}, "Thunderstorm", None),           # exactly now: past
    ({**STORM, "event": "x" * 300}, "x" * 200, "2026-12-10T20:00:00+00:00"),
    ("garbage", "", None),
])
def test_a_warning_s_text_and_end_come_from_the_first_warning_when_usable(tmp_path, first, event, expires):
    package = render(tmp_path, **FEED)
    _, notices, _, _ = _produce(package, _sky("calm", count="1", warnings=[first]))
    (notice,) = notices
    assert notice["text"]["vars"]["event"] == event
    assert notice["time"].get("expires") == expires
    assert _valid(notices)


def test_since_comes_from_started(tmp_path):
    package = render(tmp_path, **FEED)
    this = entity("2", {"started": {"weather.warning": EARLIER, "weather.wind": "2026-12-10T07:00:00+01:00"}})
    _, notices, started, held = _produce(package, _sky("gale", 70.0, "1", [STORM]), this)
    assert [(n["id"], n["since"], n["updated"]) for n in notices] == [
        ("weather.warning", EARLIER, STAMP), ("weather.wind", "2026-12-10T07:00:00+01:00", STAMP)]
    assert started == {"weather.warning": EARLIER, "weather.wind": "2026-12-10T07:00:00+01:00"} and held == {}


def _since(produced):
    return {n["id"]: n["since"] for n in produced[1]}


def test_a_rising_level_starts_a_new_since(tmp_path):
    """The hub keeps a dismissal while `since` is unchanged: a rise (yellow, orange, red; strong, gale)
    starts a new `since`, so a dismissed yellow warning does not hide an orange or a red one."""
    package = render(tmp_path, **FEED)
    yellow = _produce(package, _sky("strong", 45.0, "1", [BREEZE]))
    assert _since(yellow) == {"weather.warning": STAMP, "weather.wind": STAMP}
    assert yellow.levels == {"weather.warning": "yellow", "weather.wind": "strong"}
    orange = _produce(package, _sky("gale", 70.0, "1", [STORM]), _after(yellow), stamp=_at(5))
    assert _since(orange) == {"weather.warning": _at(5), "weather.wind": _at(5)}
    assert orange[2] == {"weather.warning": _at(5), "weather.wind": _at(5)}
    assert orange.levels == {"weather.warning": "orange", "weather.wind": "gale"}
    red = _produce(package, _sky("gale", 75.0, "1", [{**STORM, "level": "red"}]), _after(orange), stamp=_at(9))
    assert _since(red) == {"weather.warning": _at(9), "weather.wind": _at(5)}
    assert red.levels == {"weather.warning": "red", "weather.wind": "gale"} and _valid(red[1])


def test_a_falling_level_keeps_since(tmp_path):
    package = render(tmp_path, **FEED)
    red = _produce(package, _sky("gale", 70.0, "1", [{**STORM, "level": "red"}]))
    fell = _produce(package, _sky("strong", 45.0, "1", [BREEZE]), _after(red), stamp=_at(5))
    assert _since(fell) == {"weather.warning": STAMP, "weather.wind": STAMP}
    assert fell.levels == {"weather.warning": "yellow", "weather.wind": "strong"}
    # The last level is the one compared: up again from yellow is a rise.
    up = _produce(package, _sky("strong", 45.0, "1", [STORM]), _after(fell), stamp=_at(8))
    assert _since(up) == {"weather.warning": _at(8), "weather.wind": STAMP}
    # A level the kind does not declare keeps `since` and the last known level.
    odd = _produce(package, _sky("strong", 45.0, "1", [{**STORM, "level": "purple"}]), _after(up), stamp=_at(9))
    assert _since(odd)["weather.warning"] == _at(8) and odd.levels["weather.warning"] == "orange"


def test_a_rise_after_a_hold_starts_a_new_since(tmp_path):
    package = render(tmp_path, **FEED)
    strong = _produce(package, _sky("strong", 45.0, "1", [BREEZE]))
    calm = _sky("calm", 10.0, "0", [])
    held = _produce(package, calm, _after(strong), stamp=_at(1))
    assert held.levels == strong.levels and held[3] == {"weather.warning": _at(1), "weather.wind": _at(1)}
    # Back within the hold at the same level: the first since; at a higher one: a new since.
    same = _produce(package, _sky("strong", 45.0, "1", [BREEZE]), _after(held), stamp=_at(5))
    assert _since(same) == {"weather.warning": STAMP, "weather.wind": STAMP}
    higher = _produce(package, _sky("gale", 70.0, "1", [STORM]), _after(held), stamp=_at(5))
    assert _since(higher) == {"weather.warning": _at(5), "weather.wind": _at(5)} and higher[3] == {}
    # After the hold the level goes with the other entries.
    over = _produce(package, calm, _after(held), stamp=_at(16))
    assert over == (0, [], {}, {}) and over.levels == {}


@pytest.mark.parametrize("stored", [None, "garbage", ["a"], {"weather.wind": "hurricane"}, {"weather.wind": 2},
                                    {"weather.wind": "yellow"}])
def test_a_malformed_level_restored_keeps_since(tmp_path, stored):
    package = render(tmp_path)
    this = entity("1", {"started": {"weather.wind": EARLIER}, "levels": stored})
    produced = _produce(package, _sky("gale", 70.0), this)
    assert _since(produced) == {"weather.wind": EARLIER} and produced.levels == {"weather.wind": "gale"}


def test_a_notice_is_held_15_minutes_after_its_cause_ends(tmp_path):
    package = render(tmp_path, **FEED)
    _, sensor = _producer(package)
    assert "900" in sensor["attributes"]["notices"]
    active = _produce(package, _sky("gale", 70.0, "1", [STORM]))
    first_wind = active[1][1]
    # The causes end: both stay, held from now, with their last text and facts, still active.
    calm = _sky("calm", 10.0, "0", [])
    held = _produce(package, calm, _after(active), stamp=_at(1))
    assert held[0] == 2 and held[3] == {"weather.warning": _at(1), "weather.wind": _at(1)}
    assert held[2] == active[2]
    wind = held[1][1]
    assert wind["status"] == "active" and wind["since"] == STAMP and wind["updated"] == _at(1)
    assert wind["time"]["stale_after"] == _at(11)
    assert {k: wind[k] for k in ("because", "facts", "text", "severity")} == {
        k: first_wind[k] for k in ("because", "facts", "text", "severity")}
    assert "expires" not in held[1][0]["time"]  # a held notice carries no end of its own
    assert _valid(held[1])
    # 14 minutes after the cause ended: still there.
    later = _produce(package, calm, _after(held), stamp=_at(15))
    assert later[0] == 2 and later[3] == held[3] and _valid(later[1])
    # 15 minutes after: gone, and so is their bookkeeping.
    assert _produce(package, calm, _after(later), stamp=_at(16)) == (0, [], {}, {})
    # The cause back within the hold: the held entry goes and `since` is the original one.
    back = _produce(package, _sky("strong", 45.0, "1", [BREEZE]), _after(later), stamp=_at(15))
    assert back[3] == {} and [(n["since"], n["updated"]) for n in back[1]] == [(STAMP, _at(15))] * 2
    assert back[1][0]["text"]["vars"] == {"event": "Gale force wind", "level": "yellow"}
    assert back[1][1]["because"] == ["strong"]
    # ... and ends again: a fresh hold starts then, not at the first end.
    again = _produce(package, calm, _after(back), stamp=_at(20))
    assert again[0] == 2 and again[3] == {"weather.warning": _at(20), "weather.wind": _at(20)}
    assert _produce(package, calm, _after(again), stamp=_at(34))[0] == 2


def test_a_dropout_during_a_hold_does_not_extend_it(tmp_path):
    package = render(tmp_path, **FEED)
    active = _produce(package, _sky("gale", 70.0, "1", [STORM]))
    held = _produce(package, _sky("calm", 10.0, "0", []), _after(active), stamp=_at(1))
    gone = {"sensor.weather_wind_level": ("unavailable", {}), "sensor.weather_warnings": ("unknown", {})}
    dropout = _produce(package, gone, _after(held), stamp=_at(10))
    assert dropout[0] == 2 and dropout[3] == held[3] and dropout[2] == held[2]
    # Past the first hold: not shown, though the entries stay while the sources are unreadable.
    late = _produce(package, gone, _after(dropout), stamp=_at(16))
    assert late[:2] == (0, []) and late[3] == held[3]


def test_an_expired_warning_still_listed_keeps_the_notice_without_an_end(tmp_path):
    """The feed is read every 15 minutes: its first warning may have ended already. The notice stays,
    without `time.expires`, so the hub does not drop it while sensor.weather_warnings is above 0."""
    package = render(tmp_path, **FEED)
    ended = {**STORM, "expires": "2026-12-10T07:55:00+00:00"}  # 08:55 here, before NOW
    this = entity("1", {"started": {"weather.warning": EARLIER}})
    _, notices, _, _ = _produce(package, _sky("calm", count="2", warnings=[ended, BREEZE]), this)
    (notice,) = notices
    assert notice["since"] == EARLIER and "expires" not in notice["time"] and _valid(notices)


def test_a_hold_outlasts_the_warning_s_end(tmp_path):
    package = render(tmp_path, **FEED)
    short = {**STORM, "expires": _at(5)}
    active = _produce(package, _sky("calm", count="1", warnings=[short]))
    assert active[1][0]["time"]["expires"] == _at(5)
    held = _produce(package, _sky("calm", count="0", warnings=[]), _after(active), stamp=_at(1))
    later = _produce(package, _sky("calm", count="0", warnings=[]), _after(held), stamp=_at(12))
    (notice,) = later[1]
    assert notice["id"] == "weather.warning" and "expires" not in notice["time"] and _valid(later[1])


@pytest.mark.parametrize("dropout", [
    {"sensor.weather_wind_level": ("unavailable", {})},
    {"sensor.weather_wind_level": ("unknown", {})},
    {"sensor.weather_wind_level": ("gale", {"judged": None})},
    {"sensor.weather_warnings": ("unknown", {})},
    {"sensor.weather_warnings": ("unavailable", {"warnings": [STORM]})},
])
def test_an_unreadable_source_keeps_a_notice_no_longer_than_the_hold(tmp_path, dropout):
    """While a source is not readable no new judgement is made: `started` is kept; an active notice is
    held from the first unreadable evaluation and shown for at most the hold."""
    package = render(tmp_path, **FEED)
    readable = _sky("gale", 70.0, "1", [STORM])
    which = "weather.wind" if "sensor.weather_wind_level" in dropout else "weather.warning"
    other = ({"weather.warning", "weather.wind"} - {which}).pop()
    active = _produce(package, readable)
    gone = {**readable, **dropout}
    one = _produce(package, gone, _after(active), stamp=_at(1))
    assert {n["id"] for n in one[1]} == {which, other} and one[3] == {which: _at(1)}
    assert one[2] == active[2] and _valid(one[1])
    # Past the hold the notice leaves, but its start and hold are kept while the source stays unreadable.
    long = _produce(package, gone, _after(one), stamp=_at(30))
    assert [n["id"] for n in long[1]] == [other] and long[2] == active[2] and long[3] == {which: _at(1)}
    # Readable again and still active: the original since, no hold.
    again = _produce(package, readable, _after(long), stamp=_at(31))
    assert {n["id"]: n["since"] for n in again[1]} == {which: STAMP, other: STAMP} and again[3] == {}
    # Readable again and over, after the hold: its entries go (the other notice's own hold starts).
    over = _produce(package, {**readable, **_sky("calm", 10.0, "0", [])}, _after(long), stamp=_at(31))
    assert [n["id"] for n in over[1]] == [other] and over[2] == {other: STAMP} and over[3] == {other: _at(31)}


def test_an_unreadable_source_without_a_notice_raises_nothing(tmp_path):
    package = render(tmp_path, **FEED)
    states = {"sensor.weather_wind_level": ("unavailable", {}), "sensor.weather_warnings": ("unknown", {})}
    assert _produce(package, states) == (0, [], {}, {})


@pytest.mark.parametrize("stored", [None, "garbage", ["a"], {"weather.wind": "not a time"},
                                    {"weather.wind": "2026-12-10T08:15:00"}, {"weather.wind": 5}])
def test_nothing_restored_wrongly_fails_the_producer(tmp_path, stored):
    package = render(tmp_path)
    this = entity("1", {"started": stored, "held": stored, "notices": stored})
    _, notices, started, held = _produce(package, _sky("gale", 70.0), this)
    assert [n["since"] for n in notices] == [STAMP] and started == {"weather.wind": STAMP} and held == {}
    # A held entry that is no zoned time starts the hold afresh; one without its last notice shows nothing.
    this = entity("1", {"started": {"weather.wind": EARLIER}, "held": stored, "notices": stored})
    state, notices, started, held = _produce(package, _sky("calm"), this)
    assert (state, notices, started, held) == (0, [], {"weather.wind": EARLIER}, {"weather.wind": STAMP})


def test_the_producer_is_kept_out_of_the_recorder(tmp_path):
    assert NOTICES in render(tmp_path)["recorder"]["exclude"]["entities"]


def test_the_existing_blocks_are_unchanged(tmp_path):
    """The package as it was before the producer (0.3.0): the wind level, the warning binary sensor,
    the warnings sensor and the rest render as they did."""
    before = yaml.safe_load((ROOT / "tests/fixtures/weather-package-before.yaml").read_text(encoding="utf-8"))
    for name, inputs in (("plain", {}), ("full", {**FEED, "gusts": "open_meteo"})):
        package = render(tmp_path / name, **inputs)
        package.pop("recorder")
        package["template"] = [b for b in package["template"]
                               if not any(s.get("unique_id") == "weather_notices" for s in b.get("sensor", []))]
        assert package == before[name], name
