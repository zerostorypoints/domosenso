"""climate-air: comfort and air limit helpers per room from the home inputs, seeded once; the notices producer."""
import re
from datetime import timedelta
from pathlib import Path

import pytest
import yaml

from domosenso_render import RenderError, render_component
from notices import load_notices, validate_notice
from test_notices_hub import NOW, entity, evaluate  # the hub's Home Assistant template harness

ROOT = Path(__file__).resolve().parent.parent
COMPONENT = ROOT / "components/climate-air"
INPUTS = yaml.safe_load((ROOT / "examples/demo-home/inputs/climate-air.yaml").read_text(encoding="utf-8"))
HOME = yaml.safe_load((ROOT / "examples/demo-home/home.inputs.yaml").read_text(encoding="utf-8"))


def _render(tmp_path, home, inputs=INPUTS):
    render_component(COMPONENT, inputs, tmp_path, ["en"], home=home)
    return (tmp_path / "package.yaml").read_text(encoding="utf-8")


def _package(tmp_path, home=HOME, inputs=INPUTS) -> dict:
    return yaml.safe_load(_render(tmp_path, home, inputs))


def test_without_home_the_package_is_unchanged(tmp_path):
    expected = (ROOT / "tests/fixtures/climate-air-package-before.yaml").read_text(encoding="utf-8")
    assert _render(tmp_path, None) == expected


def test_comfort_helpers_per_climate_room(tmp_path):
    numbers = _package(tmp_path)["input_number"]
    for room in ("living_room", "bedroom"):
        for key in ("temp_low", "temp_high", "humidity_low", "humidity_high"):
            assert f"climate_air_{room}_{key}" in numbers
    assert not [k for k in numbers if k.startswith("climate_air_office_")]


def test_helper_ranges_and_no_initial(tmp_path):
    numbers = _package(tmp_path)["input_number"]
    for key, helper in numbers.items():
        assert "initial" not in helper, key
    temp = numbers["climate_air_living_room_temp_low"]
    assert (temp["min"], temp["max"], temp["step"]) == (10, 30, 0.5)
    humidity = numbers["climate_air_bedroom_humidity_high"]
    assert (humidity["min"], humidity["max"], humidity["step"]) == (20, 80, 1)


def test_air_limit_helpers_only_for_present_readings(tmp_path):
    numbers = _package(tmp_path)["input_number"]
    for reading in ("score", "co2"):
        assert f"climate_air_{reading}_fair" in numbers and f"climate_air_{reading}_poor" in numbers
    assert not [k for k in numbers if "pm2_5" in k or "voc" in k or "nox" in k]


def test_a_co2_only_room_gets_only_co2_limits(tmp_path):
    # An M5Stack Unit CO2L gives a room CO2 and nothing else (0.3.1 recommends it).
    home = {"rooms": [{"id": "bedroom", "name": "Bedroom", "air": {"co2": "sensor.bedroom_node_co2"}}]}
    numbers = _package(tmp_path, home)["input_number"]
    assert {"climate_air_co2_fair", "climate_air_co2_poor"} <= set(numbers)
    assert not [k for k in numbers if "score" in k or "pm2_5" in k or "voc" in k or "nox" in k]
    assert set(_groups(_seed(tmp_path, home))) == {"air.co2"}


def test_humidity_helpers_only_with_a_humidity_sensor(tmp_path):
    home = {"rooms": [{"id": "den", "name": "Den", "climate": {"temperature": "sensor.den_t"}}]}
    numbers = _package(tmp_path, home)["input_number"]
    assert "climate_air_den_temp_low" in numbers and "climate_air_den_humidity_low" not in numbers
    assert not [k for k in numbers if "score" in k or "co2" in k]


def _seed(tmp_path, home=HOME, inputs=INPUTS) -> dict:
    package = _package(tmp_path, home, inputs)
    seed = [a for a in package["automation"] if a["id"] == "climate_air_thresholds_seed"]
    assert len(seed) == 1
    return seed[0]


def _groups(seed) -> dict:
    """token -> {helper: value} from the seed's `if` actions; the token is read from the condition."""
    groups = {}
    for action in seed["actions"]:
        if "if" not in action:
            continue
        condition = action["if"][0]["value_template"]
        assert "not in done" in condition
        groups[condition.split("'")[1]] = {
            a["target"]["entity_id"].removeprefix("input_number.climate_air_"): a["data"]["value"]
            for a in action["then"]
        }
    return groups


def test_seed_triggers(tmp_path):
    seed = _seed(tmp_path)
    assert {"trigger": "homeassistant", "event": "start"} in seed["triggers"]
    assert {"trigger": "event", "event_type": "automation_reloaded"} in seed["triggers"]


def test_seed_groups_and_defaults(tmp_path):
    assert _groups(_seed(tmp_path)) == {
        "living_room": {"living_room_temp_low": 20, "living_room_temp_high": 24},
        "living_room.humidity": {"living_room_humidity_low": 40, "living_room_humidity_high": 60},
        "bedroom": {"bedroom_temp_low": 20, "bedroom_temp_high": 24},
        "bedroom.humidity": {"bedroom_humidity_low": 40, "bedroom_humidity_high": 60},
        "outside": {"outside_temp_low": 20, "outside_temp_high": 24},
        "outside.humidity": {"outside_humidity_low": 40, "outside_humidity_high": 60},
        "air.score": {"score_fair": 80, "score_poor": 60},
        "air.co2": {"co2_fair": 800, "co2_poor": 1200},
    }


def test_reset_script_sets_every_helper(tmp_path):
    package = _package(tmp_path)
    steps = package["script"]["climate_air_thresholds_reset"]["sequence"]
    reset = {s["target"]["entity_id"]: s["data"]["value"] for s in steps}
    assert set(reset) == {f"input_number.{k}" for k in package["input_number"]}
    assert reset["input_number.climate_air_co2_poor"] == 1200


def test_seeded_list_is_input_text_with_max_255(tmp_path):
    assert _package(tmp_path)["input_text"]["climate_air_seeded"]["max"] == 255


def test_a_room_gaining_humidity_is_a_group_of_its_own(tmp_path):
    # A list stored before the sensor existed holds "den" only; "den.humidity" is the group not in it.
    home = {"rooms": [{"id": "den", "name": "Den", "climate": {"temperature": "sensor.t", "humidity": "sensor.h"}}]}
    groups = _groups(_seed(tmp_path, home))
    assert set(groups) == {"den", "den.humidity"}
    assert set(groups["den.humidity"]) == {"den_humidity_low", "den_humidity_high"}


def test_a_new_air_reading_is_a_group_of_its_own(tmp_path):
    home = {"rooms": [{"id": "den", "name": "Den", "air": {"co2": "sensor.c", "pm2_5": "sensor.p"}}]}
    assert set(_groups(_seed(tmp_path, home))) == {"air.co2", "air.pm2_5"}


def test_stored_list_is_pruned_to_known_tokens(tmp_path):
    seed = _seed(tmp_path)
    variables = seed["actions"][0]["variables"]
    assert "select('in', ids)" in variables["done"]
    assert "unknown" not in variables["done"]  # 'unknown' is not a token, so the filter drops it
    assert variables["ids"] == ["living_room", "living_room.humidity", "bedroom", "bedroom.humidity",
                                "outside", "outside.humidity", "air.score", "air.co2"]
    assert seed["actions"][-1]["data"]["value"].startswith("{{ (done + (ids | reject('in', done)")


def test_too_many_tokens_fail_the_render(tmp_path):
    rooms = [{"id": f"room_number_{n:02d}", "name": f"R{n}", "climate": {"temperature": "sensor.t", "humidity": "sensor.h"}} for n in range(10)]
    with pytest.raises(RenderError, match="255"):
        _render(tmp_path, {"rooms": rooms})


def test_partial_comfort_defaults_render(tmp_path):
    groups = _groups(_seed(tmp_path, HOME, {**INPUTS, "comfort_defaults": {"temp_low": 18}}))
    assert groups["living_room"] == {"living_room_temp_low": 18, "living_room_temp_high": 24}

def test_no_derived_entities(tmp_path):
    # The thresholds derive no flags; the one template entity of climate_air_ ids is the notices producer.
    package = _package(tmp_path)
    for block in package["template"]:
        for e in block.get("binary_sensor", []) + block.get("sensor", []):
            assert e.get("unique_id") == "climate_air_notices" or not e.get("unique_id", "").startswith("climate_air_")


def test_room_with_neither_climate_nor_air_leaves_no_null_keys(tmp_path):
    home = {"rooms": [{"id": "hall", "name": "Hall", "lights": "light.hall"}]}
    render_component(COMPONENT, INPUTS, tmp_path, ["en"], home=home)
    package = yaml.safe_load((tmp_path / "package.yaml").read_text(encoding="utf-8"))
    assert not _null_paths(package)
    assert all(b for b in package["template"])
    assert not {"input_text", "automation", "script"} & set(package)


def _null_paths(value, path=""):
    """Every path in a nested value that holds None."""
    if value is None:
        return [path]
    items = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else []
    return [p for k, v in items for p in _null_paths(v, f"{path}/{k}")]




def test_room_name_with_colon_and_hash_renders_valid_yaml(tmp_path):
    name = "Loft: east # wing"
    home = {"rooms": [{"id": "loft", "name": name, "climate": {"temperature": "sensor.t", "humidity": "sensor.h"}}]}
    render_component(COMPONENT, INPUTS, tmp_path, ["en"], home=home)
    package = yaml.safe_load((tmp_path / "package.yaml").read_text(encoding="utf-8"))
    assert package["input_number"]["climate_air_loft_temp_low"]["name"] == name + " comfort temperature low"
    assert package["input_number"]["climate_air_loft_humidity_high"]["name"] == name + " comfort humidity high"




def test_comfort_defaults_outside_helper_range_fail(tmp_path):
    from domosenso_render import RenderError
    for key, value in (("temp_high", 35), ("temp_low", 5), ("humidity_low", 10), ("humidity_high", 90)):
        with pytest.raises(RenderError, match=f"{key}.*{value}"):
            render_component(COMPONENT, {**INPUTS, "comfort_defaults": {key: value}}, tmp_path, ["en"], home=HOME)




def test_manifest_provides_every_rendered_entity(tmp_path):
    import re
    render_component(COMPONENT, INPUTS, tmp_path, ["en"], home=HOME)
    package = yaml.safe_load((tmp_path / "package.yaml").read_text(encoding="utf-8"))
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    patterns = [e["id"] for e in manifest["provides"]["entities"]]

    def matches(entity_id):
        for pattern in patterns:
            body = re.escape(pattern)
            body = re.sub(r"\\\{([^}]*)\\\}", lambda m: "(?:" + m.group(1).replace(",", "|") + ")", body)
            body = re.sub(r"<\w+>", "[a-z0-9_]+", body)
            if re.fullmatch(body, entity_id):
                return True
        return False

    rendered = [k for k in package["input_number"]]
    ids = [f"input_number.{k}" for k in rendered if k.startswith("climate_air_")]
    ids += [f"input_text.{k}" for k in package["input_text"]]
    ids += [f"automation.{a['id']}" for a in package["automation"]]
    ids += [f"script.{k}" for k in package["script"]]
    assert ids
    assert not [i for i in ids if not matches(i)]


# The outside comfort range: helpers like a room's, wider ranges, seeded from the Ramka's widget range.

def test_outside_helpers_with_humidity(tmp_path):
    numbers = _package(tmp_path)["input_number"]
    temp = numbers["climate_air_outside_temp_low"]
    assert temp["name"] == "Outside comfort temperature low"
    assert (temp["min"], temp["max"], temp["step"], temp["unit_of_measurement"]) == (-40, 50, 0.5, "°C")
    assert "climate_air_outside_temp_high" in numbers
    humidity = numbers["climate_air_outside_humidity_high"]
    assert (humidity["min"], humidity["max"], humidity["step"]) == (0, 100, 1)
    assert "climate_air_outside_humidity_low" in numbers


def test_outside_without_humidity_has_the_temperature_pair_only(tmp_path):
    home = {"rooms": [{"id": "den", "name": "Den"}], "outside": {"temperature": "sensor.out_t"}}
    package = _package(tmp_path, home)
    assert {k for k in package["input_number"]} == {"climate_air_outside_temp_low", "climate_air_outside_temp_high"}
    assert set(_groups(_seed(tmp_path / "seed", home))) == {"outside"}


def test_no_outside_no_outside_helpers(tmp_path):
    home = {"rooms": [{"id": "den", "name": "Den", "climate": {"temperature": "sensor.t"}}], "weather": "weather.home"}
    numbers = _package(tmp_path, home)["input_number"]
    assert not [k for k in numbers if "outside" in k]


def test_outside_comfort_defaults_and_reset(tmp_path):
    inputs = {**INPUTS, "outside_comfort_defaults": {"temp_low": -5, "humidity_high": 90}}
    groups = _groups(_seed(tmp_path, HOME, inputs))
    assert groups["outside"] == {"outside_temp_low": -5, "outside_temp_high": 24}
    assert groups["outside.humidity"] == {"outside_humidity_low": 40, "outside_humidity_high": 90}
    steps = _package(tmp_path / "reset", HOME, inputs)["script"]["climate_air_thresholds_reset"]["sequence"]
    reset = {s["target"]["entity_id"]: s["data"]["value"] for s in steps}
    assert reset["input_number.climate_air_outside_temp_low"] == -5
    assert reset["input_number.climate_air_outside_humidity_high"] == 90


def test_outside_comfort_defaults_outside_helper_range_fail(tmp_path):
    for key, value in (("temp_low", -45), ("temp_high", 55), ("humidity_low", -1), ("humidity_high", 101)):
        with pytest.raises(RenderError, match=f"outside_comfort_defaults.{key}.*{value}"):
            render_component(COMPONENT, {**INPUTS, "outside_comfort_defaults": {key: value}}, tmp_path, ["en"], home=HOME)


def test_component_defaults_match_the_ramka_widget_range():
    import re
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    widgets = (ROOT / "components/ramka/cards/lib/climate-widgets.js").read_text(encoding="utf-8")
    ramka = dict(re.findall(r"(\w+): (\d+)", re.search(r"export const COMFORT = \{([^}]*)\}", widgets).group(1)))
    given = manifest["inputs"]["outside_comfort_defaults"]["default"]
    assert given == {"temp_low": int(ramka["temp_low"]), "temp_high": int(ramka["temp_high"]),
                     "humidity_low": int(ramka["hum_low"]), "humidity_high": int(ramka["hum_high"])}


# The producer of home notices (SPEC-078): climate-air.co2_high per room whose CO2 is above the poor limit.

NOTICES = "sensor.climate_air_notices"
POOR = "input_number.climate_air_co2_poor"
AIR_HOME = {"rooms": [
    {"id": "living_room", "name": "Living room", "climate": {"temperature": "sensor.living_room_temperature"},
     "air": {"score": "sensor.living_room_air_quality_score", "co2": "sensor.living_room_co2"}},
    {"id": "workshop", "name": "Workshop", "air": {"co2": "sensor.workshop_co2"}},
]}
STAMP = NOW.isoformat()


def _producer(package):
    """The template block and the sensor whose unique id is climate_air_notices."""
    found = [(block, sensor) for block in package["template"] for sensor in block.get("sensor", [])
             if sensor.get("unique_id") == "climate_air_notices"]
    assert len(found) == 1
    return found[0]


def _produce(package, states, this=None, stamp=STAMP):
    """One evaluation of the producer: (state, notices, started) as Home Assistant stores them."""
    _, sensor = _producer(package)
    values = dict(this=this if this is not None else entity(), stamp=stamp)
    state = evaluate(sensor["state"], NOW, states, **values)
    notices = evaluate(sensor["attributes"]["notices"], NOW, states, **values)
    started = evaluate(sensor["attributes"]["started"], NOW, states, **values)
    return state, notices, started


def _kinds():
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    return load_notices(COMPONENT, manifest, ROOT)


def test_the_producer_judges_each_air_room_with_co2_against_the_poor_helper(tmp_path):
    block, sensor = _producer(_package(tmp_path, AIR_HOME))
    assert sensor["default_entity_id"] == NOTICES
    assert sensor["attributes"]["component"] == "climate-air"
    assert {"trigger": "homeassistant", "event": "start"} in block["triggers"]
    assert {"trigger": "time_pattern", "minutes": "/1"} in block["triggers"]
    watched = [t for t in block["triggers"] if t["trigger"] == "state"]
    assert len(watched) == 1
    assert set(watched[0]["entity_id"]) == {"sensor.living_room_co2", "sensor.workshop_co2", POOR}
    text = yaml.safe_dump(block)
    named = set(re.findall(r"\b(?:sensor|binary_sensor|input_number|input_text|input_boolean|plant|weather|"
                           r"automation|script|switch|light|cover)\.[a-z0-9_]+", text))
    assert named - {NOTICES} == {"sensor.living_room_co2", "sensor.workshop_co2", POOR}
    states = {"sensor.living_room_co2": ("1500", {}), "sensor.workshop_co2": ("900", {}), POOR: ("1200.0", {})}
    state, notices, started = _produce(_package(tmp_path, AIR_HOME), states)
    assert state == 1
    assert [n["id"] for n in notices] == ["climate-air.co2_high/room:living_room"]
    notice = notices[0]
    assert notice["subject"] == {"type": "room", "key": "living_room"}
    assert notice["text"]["vars"] == {"room": "Living room", "value": 1500, "limit": 1200}
    assert notice["group"] == "climate-air.co2_high"
    assert notice["updated"] == STAMP and notice["since"] == STAMP
    assert notice["time"]["stale_after"] == (NOW + timedelta(minutes=10)).isoformat()
    assert {f["role"]: f.get("entity") for f in notice["facts"]} == {"co2": "sensor.living_room_co2", "limit": POOR}
    assert started == {"climate-air.co2_high/room:living_room": STAMP}
    assert validate_notice(notice, _kinds()) == []


@pytest.mark.parametrize("reading", ["unavailable", "unknown", "high", ""])
def test_a_reading_that_is_not_a_number_raises_nothing(tmp_path, reading):
    states = {"sensor.living_room_co2": (reading, {}), "sensor.workshop_co2": ("1300", {}), POOR: ("1200", {})}
    state, notices, _ = _produce(_package(tmp_path, AIR_HOME), states)
    assert state == 1 and [n["subject"]["key"] for n in notices] == ["workshop"]


def test_without_a_number_for_the_limit_nothing_is_raised(tmp_path):
    states = {"sensor.living_room_co2": ("2500", {}), POOR: ("unavailable", {})}
    assert _produce(_package(tmp_path, AIR_HOME), states) == (0, [], {})


@pytest.mark.parametrize("home", [None, {"rooms": [{"id": "workshop", "name": "Workshop", "air": {"pm2_5": "sensor.workshop_pm2_5"}}]}],
                         ids=["no home inputs", "no co2 room"])
def test_the_producer_is_empty_without_thresholds(tmp_path, home):
    block, sensor = _producer(_package(tmp_path, home))
    assert sensor["default_entity_id"] == NOTICES
    assert sensor["attributes"]["notices"].strip() == "{{ [] }}"
    assert not [t for t in block["triggers"] if t["trigger"] == "state"]
    assert _produce(_package(tmp_path, home), {}) == (0, [], {})


def test_since_comes_from_started(tmp_path):
    package = _package(tmp_path, AIR_HOME)
    earlier = "2026-12-10T08:15:00+01:00"
    this = entity("1", {"started": {"climate-air.co2_high/room:living_room": earlier,
                                    "climate-air.co2_high/room:workshop": "2026-12-10T07:00:00+01:00"}})
    states = {"sensor.living_room_co2": ("1500", {}), "sensor.workshop_co2": ("700", {}), POOR: ("1200", {})}
    _, notices, started = _produce(package, states, this)
    assert [(n["subject"]["key"], n["since"], n["updated"]) for n in notices] == [("living_room", earlier, STAMP)]
    # The workshop's cause ended: its entry is dropped, and a new rise starts afresh.
    assert started == {"climate-air.co2_high/room:living_room": earlier}
    states["sensor.workshop_co2"] = ("1600", {})
    _, notices, started = _produce(package, states, entity("1", {"started": started}))
    assert started == {"climate-air.co2_high/room:living_room": earlier, "climate-air.co2_high/room:workshop": STAMP}


LIVING = "climate-air.co2_high/room:living_room"


@pytest.mark.parametrize("stored", [None, "garbage", ["a"], {LIVING: "not a time"}, {LIVING: "2026-12-10T08:15:00"},
                                    {LIVING: 5}, {LIVING: ["2026-12-10T08:15:00+01:00"]}],
                         ids=["none", "garbage", "list", "not a time", "naive time", "number", "list entry"])
def test_nothing_restored_wrongly_fails_the_producer(tmp_path, stored):
    # A restored start counts only as a time with a zone, as the notice schema requires; else it is now.
    states = {"sensor.living_room_co2": ("1500", {}), POOR: ("1200", {})}
    _, notices, started = _produce(_package(tmp_path, AIR_HOME), states, entity("1", {"started": stored}))
    assert [n["since"] for n in notices] == [STAMP] and started == {LIVING: STAMP}
    assert validate_notice(notices[0], _kinds()) == []


@pytest.mark.parametrize("earlier", ["2026-12-10T08:15:00+01:00", "2026-12-10T07:15:00Z", "2026-12-10T08:15:00.123456+01:00"])
def test_a_restored_zoned_time_is_kept(tmp_path, earlier):
    states = {"sensor.living_room_co2": ("1500", {}), POOR: ("1200", {})}
    _, notices, started = _produce(_package(tmp_path, AIR_HOME), states, entity("1", {"started": {LIVING: earlier}}))
    assert [n["since"] for n in notices] == [earlier] and started == {LIVING: earlier}


@pytest.mark.parametrize("reading", ["unavailable", "unknown"])
def test_started_survives_a_reading_that_is_not_a_number(tmp_path, reading):
    package = _package(tmp_path, AIR_HOME)
    earlier = "2026-12-10T08:15:00+01:00"
    this = entity("1", {"started": {LIVING: earlier}})
    # A dropout, or a sensor still unavailable at the first evaluation after a restart: no notice, the start stays.
    states = {"sensor.living_room_co2": (reading, {}), POOR: ("1200", {})}
    assert _produce(package, states, this) == (0, [], {LIVING: earlier})
    # Back above the limit: the notice comes back with its old since.
    states["sensor.living_room_co2"] = ("1500", {})
    _, notices, _ = _produce(package, states, entity("0", {"started": {LIVING: earlier}}))
    assert [n["since"] for n in notices] == [earlier]
    # A start that is not a time with a zone is not kept while the reading is not a number.
    states["sensor.living_room_co2"] = (reading, {})
    assert _produce(package, states, entity("1", {"started": {LIVING: "2026-12-10T08:15:00"}})) == (0, [], {})


@pytest.mark.parametrize("limit", ["unavailable", "unknown"])
def test_started_survives_a_limit_that_is_not_a_number(tmp_path, limit):
    package = _package(tmp_path, AIR_HOME)
    earlier = "2026-12-10T08:15:00+01:00"
    # The limit helper unavailable: nothing is raised, each room's valid start stays, a malformed one goes.
    states = {"sensor.living_room_co2": ("1500", {}), "sensor.workshop_co2": ("1400", {}), POOR: (limit, {})}
    this = entity("1", {"started": {LIVING: earlier, "climate-air.co2_high/room:workshop": "2026-12-10T08:15:00"}})
    assert _produce(package, states, this) == (0, [], {LIVING: earlier})
    # The limit back and the reading still above it: the old since.
    states[POOR] = ("1200", {})
    _, notices, started = _produce(package, states, entity("0", {"started": {LIVING: earlier}}))
    assert [(n["subject"]["key"], n["since"]) for n in notices] == [("living_room", earlier), ("workshop", STAMP)]
    assert started == {LIVING: earlier, "climate-air.co2_high/room:workshop": STAMP}


@pytest.mark.parametrize("reading", ["1200", "900"])
def test_a_numeric_reading_at_or_below_the_limit_drops_the_start(tmp_path, reading):
    states = {"sensor.living_room_co2": (reading, {}), POOR: ("1200", {})}
    this = entity("1", {"started": {LIVING: "2026-12-10T08:15:00+01:00"}})
    assert _produce(_package(tmp_path, AIR_HOME), states, this) == (0, [], {})


def test_the_producer_is_kept_out_of_the_recorder(tmp_path):
    assert NOTICES in _package(tmp_path, AIR_HOME)["recorder"]["exclude"]["entities"]


def test_a_room_name_cannot_open_a_template_of_its_own(tmp_path):
    name = 'Workshop "east" {{ 1 + 1 }} 100% {% raw %}'
    home = {"rooms": [{"id": "workshop", "name": name, "air": {"co2": "sensor.workshop_co2"}}]}
    states = {"sensor.workshop_co2": ("1300", {}), POOR: ("1200", {})}
    _, notices, _ = _produce(_package(tmp_path, home), states)
    assert notices[0]["text"]["vars"]["room"] == name
